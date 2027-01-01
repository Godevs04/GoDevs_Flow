import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit, diff } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { db, Prisma, rawQuery } from '../../db/client';
import { emptied, idParam, parse, parsePatch } from '../../lib/http';
import { jsonValue } from '../../lib/json';
import { branchIdsFor, branchOrOrgWide, branchScope, page, search } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, uuid, optStr } from '../../lib/z';
import { requireOwner, requirePermission } from '../../middleware/auth';
import { findReceiptByKey, receivePayment, voidReceipt } from '../sales/sales.service';
import { receiptOut } from '../sales/views';
import { assertCredit, assertPriceList, createCustomer, customerSchema, dupPhone, stateOf } from './customers';
import { customFromBody } from '../customization/custom-fields';
import { OLD_BILLS, oldBillsOf } from '../opening/old-bills';

export const crmRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

crmRouter.get('/customers', requirePermission('crm.customer.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.CustomerWhereInput = { archivedAt: null, ...search(req, ['name', 'phone', 'email', 'gstin']) };
  if (req.query.due === 'true') where.balanceMinor = { gt: 0 };
  const orderBy: Prisma.CustomerOrderByWithRelationInput[] = req.query.sort === 'balance' ? [{ balanceMinor: 'desc' }, { name: 'asc' }] : [{ name: 'asc' }, { id: 'asc' }];
  const [items, total] = await Promise.all([db().customer.findMany({ where, orderBy, skip, take: limit }), db().customer.count({ where })]);
  res.json({ items, total, page: p, limit });
});

/** A payment settles the oldest bills wherever they are. Bills of branches this person cannot open are left out of it. */
async function receiptsFor<T extends Parameters<typeof receiptOut>[0] & { voidedAllocations: Prisma.JsonValue }>(req: Request, receipts: T[]) {
  // What a cancelled payment had settled is kept on it.
  const undone = (r: T) => (Array.isArray(r.voidedAllocations) ? (r.voidedAllocations as { invoiceId?: string; openingBillId?: string }[]) : []);
  const billOf = (a: { invoiceId?: string; openingBillId?: string }) => a.invoiceId ?? a.openingBillId ?? '';
  const ids = [...new Set(receipts.flatMap((r) => [...r.allocations, ...(r.oldBills ?? []), ...undone(r)].map(billOf)))];
  const where = { id: { in: ids }, ...branchScope({ auth: req.auth, query: {} }) };
  const seen = req.auth!.branchAccess.all || !ids.length ? null : new Set((await Promise.all([db().salesInvoice.findMany({ where, select: { id: true } }), db().openingBill.findMany({ where, select: { id: true } })])).flat().map((i) => i.id));
  return receipts.map((r) => receiptOut(seen ? { ...r, allocations: r.allocations.filter((a) => seen.has(a.invoiceId)), oldBills: r.oldBills?.filter((a) => seen.has(a.openingBillId)), voidedAllocations: r.voidedAllocations && undone(r).filter((a) => seen.has(billOf(a))) } : r));
}

/** Bills, payments and totals are those of the person's branches. What the customer owes in all stays: it decides whether to give more credit. */
crmRouter.get('/customers/:id', requirePermission('crm.customer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const customer = await db().customer.findUnique({ where: { id } });
  if (!customer) throw notFound('Customer');
  const mine = branchScope(req);
  const [invoices, receipts, stats, creditNotes, due, oldBills, oldDue] = await Promise.all([
    db().salesInvoice.findMany({
      where: { customerId: id, ...mine },
      select: { id: true, number: true, kind: true, date: true, totalMinor: true, balanceMinor: true, status: true, lines: { select: { name: true }, orderBy: { lineNo: 'asc' } } },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 50,
    }),
    db().customerReceipt.findMany({ where: { customerId: id, ...branchOrOrgWide(req) }, include: { allocations: true, ...OLD_BILLS }, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 20 }),
    db().salesInvoice.aggregate({ where: { customerId: id, kind: 'invoice', status: { not: 'void' }, ...mine }, _sum: { totalMinor: true }, _count: { _all: true }, _max: { date: true } }),
    db().salesInvoice.findMany({ where: { customerId: id, kind: 'credit_note', balanceMinor: { gt: 0 }, ...mine }, select: { id: true, number: true, balanceMinor: true, date: true } }),
    db().salesInvoice.aggregate({ where: { customerId: id, kind: 'invoice', status: { not: 'void' }, ...mine }, _sum: { balanceMinor: true } }),
    oldBillsOf({ customerId: id }, mine),
    db().openingBill.aggregate({ where: { customerId: id, kind: 'bill', undoneAt: null, ...mine }, _sum: { balanceMinor: true } }),
  ]);
  res.json({
    customer, invoices, oldBills, receipts: await receiptsFor(req, receipts), creditNotes,
    branches: { limited: branchIdsFor(req) !== undefined, dueMinor: Number(due._sum.balanceMinor ?? 0) + Number(oldDue._sum.balanceMinor ?? 0) },
    stats: stats._count._all ? { spent: Number(stats._sum.totalMinor ?? 0), visits: stats._count._all, last: stats._max.date } : { spent: 0, visits: 0 },
  });
});

/** Statement: receivable ledger lines for the customer with a running balance, both of the person's branches (and of no branch). */
crmRouter.get('/customers/:id/statement', requirePermission('crm.customer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const customer = await db().customer.findUnique({ where: { id }, select: { id: true, name: true, balanceMinor: true, phone: true } });
  if (!customer) throw notFound('Customer');
  const orgId = req.auth!.organizationId;
  const only = branchIdsFor(req);
  // Opening balances of many customers share one entry; the line says which old bill it is.
  const rows = await rawQuery<{ id: string; date: Date; number: string; memo: string | null; sourceKind: string | null; sourceId: string | null; sourceNumber: string | null; debit: bigint; credit: bigint }>(Prisma.sql`
    SELECT e.id, e.date, e.number, CASE WHEN e."sourceKind" = 'opening' THEN COALESCE(l.note, e.memo) ELSE e.memo END AS memo, e."sourceKind", e."sourceId", e."sourceNumber", l."debitMinor" AS debit, l."creditMinor" AS credit
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${orgId}::uuid AND l."partyId" = ${id}::uuid AND l."accountCode" = '1100'
      ${only ? Prisma.sql`AND (e."branchId" = ANY(${only}::uuid[]) OR e."branchId" IS NULL)` : Prisma.empty}
    ORDER BY e.date, e.id, l."lineNo"`);
  let running = 0;
  res.json({
    customer, limited: only !== undefined,
    lines: rows.map(({ sourceKind, sourceId, sourceNumber, debit, credit, ...r }) => {
      const d = Number(debit), c = Number(credit);
      return { ...r, source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : undefined, debit: d, credit: c, balance: (running += d - c) };
    }),
  });
});

crmRouter.post('/customers', requirePermission('crm.customer.create'), async (req, res) => {
  res.status(201).json(await createCustomer(req, parse(customerSchema, req.body)));
});

crmRouter.patch('/customers/:id', requirePermission('crm.customer.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const input = parsePatch(customerSchema.partial(), req.body);
  const before = await db().customer.findUnique({ where: { id } });
  if (!before) throw notFound('Customer');
  assertCredit(req, input, before);
  await assertPriceList(req, input.priceListId, before.priceListId);
  const stateCode = stateOf({ gstin: 'gstin' in input ? input.gstin : before.gstin, address: 'address' in input ? input.address : before.address });
  const custom = await customFromBody(req, 'customer', before);
  const { address, measurements, ...rest } = input;
  const c = await db().customer
    .update({ where: { id }, data: { ...rest, ...emptied(rest, ['phone', 'email', 'gstin', 'group', 'notes']), address: jsonValue(address), measurements: jsonValue(measurements), ...(custom && { custom: custom as Prisma.InputJsonValue }), stateCode } })
    .catch(dupPhone);
  const changes = diff(before as never, c as never, ['name', 'phone', 'gstin', 'creditLimitMinor', 'creditDays', 'priceTier', 'priceListId']);
  if (Object.keys(changes).length) await audit(req, { action: 'customer.updated', entity: 'customer', entityId: id, changes, summary: `Customer ${c.name} updated` });
  res.json(c);
});

crmRouter.delete('/customers/:id', requirePermission('crm.customer.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const c = await db().customer.findUnique({ where: { id } });
  if (!c) throw notFound('Customer');
  if (c.balanceMinor !== 0) throw new AppError('INVALID_STATE', 'Settle the outstanding balance before archiving');
  // Only archive while the balance is still zero (a sale on account may land in between).
  const r = await db().customer.updateMany({ where: { id, balanceMinor: 0 }, data: { archivedAt: new Date() } });
  if (!r.count) throw new AppError('INVALID_STATE', 'Settle the outstanding balance before archiving');
  await audit(req, { action: 'customer.archived', entity: 'customer', entityId: id, summary: `Customer ${c.name} archived` });
  res.status(204).end();
});

crmRouter.post('/customers/:id/receipts', requirePermission('crm.receipt.create', { branchFrom: bodyBranch }), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(['cash', 'upi', 'card', 'bank', 'other']), reference: optStr(80), note: optStr(300), branchId: uuid.optional(), /** A bill from before the start to settle first. */ openingBillId: uuid.optional() }), req.body);
  const { row: rc, replayed } = await once(req, findReceiptByKey, async (idempotencyKey) => receivePayment(await ctxFrom(req), { ...input, customerId: id, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'customer.receipt', entity: 'customer', entityId: id, summary: `Receipt ${rc.number} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json((await receiptsFor(req, [rc]))[0]);
});

crmRouter.post('/customers/:id/receipts/:receiptId/void', requireOwner('crm.receipt.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const receiptId = idParam(req, 'receiptId', 'Receipt');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  if (!(await db().customerReceipt.findFirst({ where: { id: receiptId, ...branchOrOrgWide(req) }, select: { id: true } }))) throw notFound('Receipt');
  const { receipt, reopened } = await voidReceipt(await ctxFrom(req), id, receiptId, reason);
  await audit(req, { action: 'customer.receipt_voided', entity: 'customer', entityId: id, summary: `Receipt ${receipt.number} of ₹${(receipt.amountMinor / 100).toFixed(2)} cancelled: ${reason}${reopened.length ? ` (due again: ${reopened.join(', ')})` : ''}` });
  res.json(receipt);
});
