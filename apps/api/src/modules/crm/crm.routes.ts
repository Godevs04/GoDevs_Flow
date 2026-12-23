import { Router, type Request } from 'express';
import { z } from 'zod';
import { stateCodeOf } from '@godevsflow/shared/billing';
import { audit, diff } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { db, Prisma, rawQuery } from '../../db/client';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { jsonValue } from '../../lib/json';
import { branchOrOrgWide, page, search } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, uuid, optStr } from '../../lib/z';
import { requireOwner, requirePermission } from '../../middleware/auth';
import { findReceiptByKey, receivePayment, voidReceipt } from '../sales/sales.service';
import { receiptOut } from '../sales/views';
import { customFromBody } from '../customization/custom-fields';

export const crmRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const customerSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'GSTIN format is invalid').optional().or(z.literal('').transform(() => undefined)),
  address: z.object({ line1: optStr(160), line2: optStr(160), city: optStr(80), state: optStr(80), postalCode: optStr(12) }).optional(),
  group: optStr(60),
  priceTier: z.enum(['retail', 'wholesale']).default('retail'),
  creditLimitMinor: minor.default(0),
  creditDays: z.number().int().min(0).max(365).default(0),
  measurements: z.record(z.string().trim().max(40), z.string().trim().max(40)).optional(),
  notes: optStr(1000),
});

const stateOf = (c: { gstin?: string | null; address?: unknown }) => stateCodeOf(c.gstin ?? undefined) ?? stateCodeOf((c.address as { state?: string } | null | undefined)?.state) ?? null;

function dupPhone(e: unknown): never {
  if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another customer has this phone number', { fields: { phone: 'Already registered' } });
  throw e;
}

crmRouter.get('/customers', requirePermission('crm.customer.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.CustomerWhereInput = { archivedAt: null, ...search(req, ['name', 'phone', 'email', 'gstin']) };
  if (req.query.due === 'true') where.balanceMinor = { gt: 0 };
  const orderBy: Prisma.CustomerOrderByWithRelationInput[] = req.query.sort === 'balance' ? [{ balanceMinor: 'desc' }, { name: 'asc' }] : [{ name: 'asc' }, { id: 'asc' }];
  const [items, total] = await Promise.all([db().customer.findMany({ where, orderBy, skip, take: limit }), db().customer.count({ where })]);
  res.json({ items, total, page: p, limit });
});

crmRouter.get('/customers/:id', requirePermission('crm.customer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const customer = await db().customer.findUnique({ where: { id } });
  if (!customer) throw notFound('Customer');
  const [invoices, receipts, stats, creditNotes] = await Promise.all([
    db().salesInvoice.findMany({
      where: { customerId: id },
      select: { id: true, number: true, kind: true, date: true, totalMinor: true, balanceMinor: true, status: true, lines: { select: { name: true }, orderBy: { lineNo: 'asc' } } },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 50,
    }),
    db().customerReceipt.findMany({ where: { customerId: id }, include: { allocations: true }, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 20 }),
    db().salesInvoice.aggregate({ where: { customerId: id, kind: 'invoice', status: { not: 'void' } }, _sum: { totalMinor: true }, _count: { _all: true }, _max: { date: true } }),
    db().salesInvoice.findMany({ where: { customerId: id, kind: 'credit_note', balanceMinor: { gt: 0 } }, select: { id: true, number: true, balanceMinor: true, date: true } }),
  ]);
  res.json({
    customer, invoices, receipts: receipts.map(receiptOut), creditNotes,
    stats: stats._count._all ? { spent: Number(stats._sum.totalMinor ?? 0), visits: stats._count._all, last: stats._max.date } : { spent: 0, visits: 0 },
  });
});

/** Statement: receivable ledger lines for the customer with a running balance. */
crmRouter.get('/customers/:id/statement', requirePermission('crm.customer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const customer = await db().customer.findUnique({ where: { id }, select: { id: true, name: true, balanceMinor: true, phone: true } });
  if (!customer) throw notFound('Customer');
  const orgId = req.auth!.organizationId;
  const rows = await rawQuery<{ id: string; date: Date; number: string; memo: string | null; sourceKind: string | null; sourceId: string | null; sourceNumber: string | null; debit: bigint; credit: bigint }>(Prisma.sql`
    SELECT e.id, e.date, e.number, e.memo, e."sourceKind", e."sourceId", e."sourceNumber", l."debitMinor" AS debit, l."creditMinor" AS credit
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${orgId}::uuid AND l."partyId" = ${id}::uuid AND l."accountCode" = '1100'
    ORDER BY e.date, e.id, l."lineNo"`);
  let running = 0;
  res.json({
    customer,
    lines: rows.map(({ sourceKind, sourceId, sourceNumber, debit, credit, ...r }) => {
      const d = Number(debit), c = Number(credit);
      return { ...r, source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : undefined, debit: d, credit: c, balance: (running += d - c) };
    }),
  });
});

crmRouter.post('/customers', requirePermission('crm.customer.create'), async (req, res) => {
  const input = parse(customerSchema, req.body);
  const custom = await customFromBody(req, 'customer');
  const { address, measurements, ...rest } = input;
  const c = await db().customer
    .create({ data: { ...rest, address: jsonValue(address), measurements: jsonValue(measurements), stateCode: stateOf(input), ...(custom && { custom: custom as Prisma.InputJsonValue }) } })
    .catch(dupPhone);
  await audit(req, { action: 'customer.created', entity: 'customer', entityId: c.id, summary: `Customer ${c.name} added` });
  res.status(201).json(c);
});

crmRouter.patch('/customers/:id', requirePermission('crm.customer.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Customer');
  const input = parsePatch(customerSchema.partial(), req.body);
  const before = await db().customer.findUnique({ where: { id } });
  if (!before) throw notFound('Customer');
  if ('creditLimitMinor' in input && input.creditLimitMinor !== before.creditLimitMinor && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'crm.customer.edit').allowed) throw new AppError('FORBIDDEN', 'Not allowed');
  const stateCode = stateOf({ gstin: 'gstin' in input ? input.gstin : before.gstin, address: 'address' in input ? input.address : before.address });
  const custom = await customFromBody(req, 'customer', before);
  const { address, measurements, ...rest } = input;
  const c = await db().customer
    .update({ where: { id }, data: { ...rest, address: jsonValue(address), measurements: jsonValue(measurements), ...(custom && { custom: custom as Prisma.InputJsonValue }), stateCode } })
    .catch(dupPhone);
  const changes = diff(before as never, c as never, ['name', 'phone', 'gstin', 'creditLimitMinor', 'priceTier']);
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
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(['cash', 'upi', 'card', 'bank', 'other']), reference: optStr(80), note: optStr(300), branchId: uuid.optional() }), req.body);
  const { row: rc, replayed } = await once(req, findReceiptByKey, async (idempotencyKey) => receivePayment(await ctxFrom(req), { ...input, customerId: id, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'customer.receipt', entity: 'customer', entityId: id, summary: `Receipt ${rc.number} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json(rc);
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
