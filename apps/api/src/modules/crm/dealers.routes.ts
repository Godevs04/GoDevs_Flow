/** Dealer classes, the terms of one dealer, and what a dealer owes, has on order and buys. */
import { Router } from 'express';
import { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit, diff } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { branchIdsFor, branchScope } from '../../lib/list';
import { minor, optStr, rate, uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { dealerCredit } from '../sales/orders.service';
import { dealerDiscount, listsFor } from './dealer-terms';

export const dealersRouter = Router();
const view = requirePermission('wholesale.dealer.view'), manage = requirePermission('wholesale.dealer.manage');
const classSchema = z.object({ name: z.string().trim().min(2, 'At least 2 characters').max(60), note: optStr(300), discountRate: rate.default(0), creditLimitMinor: minor.nullable().default(null), creditDays: z.number().int().min(0).max(365).nullable().default(null) });
const sameName = (e: unknown): never => { throw isDuplicateKey(e) ? new AppError('VALIDATION_FAILED', 'A class with this name exists', { fields: { name: 'Already exists' } }) : e; };

dealersRouter.get('/dealer-classes', view, async (_req, res) => {
  const items = await db().dealerClass.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' }, include: { _count: { select: { customers: { where: { archivedAt: null } } } }, listAssignments: { where: { priceList: { archivedAt: null } }, select: { priceList: { select: { id: true, name: true } } } } } });
  res.json({ items: items.map(({ _count, listAssignments, ...c }) => ({ ...c, customerCount: _count.customers, priceLists: listAssignments.map((a) => a.priceList) })) });
});
dealersRouter.post('/dealer-classes', manage, async (req, res) => {
  const input = parse(classSchema, req.body);
  const c = await inTransaction(async (tx) => {
    const old = await tx.dealerClass.findFirst({ where: { name: input.name, archivedAt: { not: null } }, select: { id: true } });
    if (old) await tx.dealerClass.update({ where: { id: old.id }, data: { name: `${input.name}~${Date.now()}` } });
    return tx.dealerClass.create({ data: { ...input, note: input.note ?? null } });
  }).catch(sameName);
  await audit(req, { action: 'dealer_class.created', entity: 'dealerClass', entityId: c.id, summary: `Dealer class ${c.name} made` });
  res.status(201).json(c);
});
dealersRouter.put('/dealer-classes/:id', manage, async (req, res) => {
  const id = idParam(req, 'id', 'Dealer class');
  const input = parse(classSchema, req.body);
  const before = await db().dealerClass.findFirst({ where: { id, archivedAt: null } });
  if (!before) throw notFound('Dealer class');
  const c = await db().dealerClass.update({ where: { id }, data: { ...input, note: input.note ?? null } }).catch(sameName);
  await audit(req, { action: 'dealer_class.changed', entity: 'dealerClass', entityId: id, summary: `Dealer class ${c.name} changed`, changes: diff(before as never, c as never, ['name', 'discountRate', 'creditLimitMinor', 'creditDays']) });
  res.json(c);
});
dealersRouter.delete('/dealer-classes/:id', manage, async (req, res) => {
  const id = idParam(req, 'id', 'Dealer class');
  const using = await db().customer.count({ where: { dealerClassId: id, archivedAt: null } });
  if (using) throw new AppError('INVALID_STATE', `${using} ${using === 1 ? 'dealer is' : 'dealers are'} in this class. Move them first.`);
  const r = await inTransaction(async (tx) => {
    await tx.priceListAssignment.deleteMany({ where: { dealerClassId: id } });
    return tx.dealerClass.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: new Date() } });
  });
  if (!r.count) throw notFound('Dealer class');
  await audit(req, { action: 'dealer_class.removed', entity: 'dealerClass', entityId: id, summary: 'Dealer class removed' });
  res.status(204).end();
});

/** Class, discount and serving branches of one dealer. Limit, days and the price list are on the customer itself. */
dealersRouter.put('/customers/:id/dealer-terms', manage, async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const input = parse(z.object({ dealerClassId: uuid.nullable(), discountRate: rate.nullable(), branchIds: z.array(uuid).max(200).transform((a) => [...new Set(a)]) }), req.body);
  const before = await db().customer.findFirst({ where: { id, archivedAt: null }, include: { dealerBranches: { select: { branchId: true } } } });
  if (!before) throw notFound('Customer');
  if (input.dealerClassId && !(await db().dealerClass.findFirst({ where: { id: input.dealerClassId, archivedAt: null }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a dealer class', { fields: { dealerClassId: 'Not found' } });
  if ((await db().branch.count({ where: { id: { in: input.branchIds }, archivedAt: null } })) !== input.branchIds.length) throw new AppError('VALIDATION_FAILED', 'Choose a branch', { fields: { branchIds: 'Not found' } });
  await inTransaction(async (tx) => {
    await tx.customer.update({ where: { id }, data: { dealerClassId: input.dealerClassId, discountRate: input.discountRate } });
    await tx.dealerBranch.deleteMany({ where: { customerId: id } });
    if (input.branchIds.length) await tx.dealerBranch.createMany({ data: input.branchIds.map((branchId) => ({ customerId: id, branchId })) });
  });
  const was = { dealerClassId: before.dealerClassId, discountRate: before.discountRate, branchIds: before.dealerBranches.map((b) => b.branchId).sort().join(',') };
  await audit(req, { action: 'dealer.terms_changed', entity: 'customer', entityId: id, summary: `Dealer terms of ${before.name} changed`, changes: diff(was as never, { ...input, branchIds: [...input.branchIds].sort().join(',') } as never, ['dealerClassId', 'discountRate', 'branchIds']) });
  res.json({ id, ...input });
});

/** One dealer at a glance. Money owed is the whole business's; orders and purchases are those of the person's branches. */
dealersRouter.get('/customers/:id/dealer', view, async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const c = await db().customer.findFirst({ where: { id }, include: { dealerClass: true, priceList: { select: { id: true, name: true } }, dealerBranches: { select: { branch: { select: { id: true, name: true } } } } } });
  if (!c) throw notFound('Customer');
  const ctx = await ctxFrom(req);
  const org = req.auth!.organizationId;
  const only = branchIdsFor(req);
  const mine = only ? Prisma.sql`AND i."branchId" = ANY(${only}::uuid[])` : Prisma.empty;
  const [credit, lists, discountRate, openOrders, unpaid, bills, items] = await Promise.all([
    dealerCredit(ctx, id), listsFor(ctx, c), dealerDiscount(ctx, c),
    db().salesOrder.findMany({ where: { customerId: id, status: { in: ['confirmed', 'part_fulfilled'] }, ...branchScope(req) }, select: { id: true, number: true, date: true, status: true, promisedAt: true, totalMinor: true }, orderBy: { date: 'desc' }, take: 10 }),
    rawQuery<{ id: string; number: string; date: Date; due: Date | null; balance: bigint; old: boolean }>(Prisma.sql`SELECT i.id, i.number, i.date, NULL::timestamptz AS due, i."balanceMinor" AS balance, false AS old FROM sales_invoices i WHERE i."organizationId" = ${org}::uuid AND i."customerId" = ${id}::uuid AND i.kind = 'invoice' AND i.status IN ('unpaid', 'partial') ${mine}
      UNION ALL SELECT b.id, b.number, b.date, b."dueDate", b."balanceMinor", true FROM opening_bills b WHERE b."organizationId" = ${org}::uuid AND b."customerId" = ${id}::uuid AND b.kind = 'bill' AND b."undoneAt" IS NULL AND b."balanceMinor" > 0 ${only ? Prisma.sql`AND b."branchId" = ANY(${only}::uuid[])` : Prisma.empty}
      ORDER BY 3`),
    rawQuery<{ n: bigint; first: Date | null; last: Date | null; total: bigint | null }>(Prisma.sql`SELECT count(*) AS n, min(i.date) AS first, max(i.date) AS last, sum(i."totalMinor") AS total FROM sales_invoices i WHERE i."organizationId" = ${org}::uuid AND i."customerId" = ${id}::uuid AND i.kind = 'invoice' AND i.status <> 'void' ${mine}`),
    rawQuery<{ id: string | null; name: string; qty: bigint; total: bigint }>(Prisma.sql`SELECT l."productId" AS id, max(l.name) AS name, sum(l."qtyMilli" - l."returnedQtyMilli") AS qty, sum(l."totalMinor") AS total FROM sales_invoice_lines l JOIN sales_invoices i ON i."organizationId" = l."organizationId" AND i.id = l."invoiceId" WHERE i."organizationId" = ${org}::uuid AND i."customerId" = ${id}::uuid AND i.kind = 'invoice' AND i.status <> 'void' ${mine} GROUP BY 1 ORDER BY 4 DESC LIMIT 10`),
  ]);
  const due = (u: { date: Date; due: Date | null }) => u.due ?? new Date(u.date.getTime() + credit.days * 86_400_000);
  const overdue = unpaid.filter((u) => due(u) < new Date());
  const b = bills[0]!;
  const n = Number(b.n);
  const days = n > 1 ? (b.last!.getTime() - b.first!.getTime()) / 86_400_000 / (n - 1) : null;
  res.json({
    customer: { id: c.id, name: c.name, phone: c.phone, priceTier: c.priceTier, discountRate: c.discountRate, creditLimitMinor: c.creditLimitMinor, creditDays: c.creditDays },
    dealerClass: c.dealerClass, ownPriceList: c.priceList, branches: c.dealerBranches.map((x) => x.branch),
    terms: { discountRate, lists: lists.map((l) => ({ id: l.id, name: l.name })), limitMinor: credit.limitMinor, creditDays: credit.days },
    credit, openOrders,
    overdueMinor: overdue.reduce((a, u) => a + Number(u.balance), 0),
    unpaid: unpaid.slice(0, 20).map((u) => ({ id: u.id, number: u.number, date: u.date, dueDate: due(u), balanceMinor: Number(u.balance), ...(u.old ? { fromBefore: true } : {}) })),
    purchases: { bills: n, totalMinor: Number(b.total ?? 0), first: b.first, last: b.last, everyDays: days === null ? null : Math.round(days * 10) / 10 },
    topItems: items.map((i) => ({ productId: i.id, name: i.name, qtyMilli: Number(i.qty), totalMinor: Number(i.total) })),
  });
});
