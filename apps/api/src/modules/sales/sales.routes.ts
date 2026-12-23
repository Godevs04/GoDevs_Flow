import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Prisma } from '../../db/client';
import { db } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, dateRange, uid, page, search } from '../../lib/list';
import { minor, uuid, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { evaluate } from '@godevsflow/shared/permissions';
import { once } from '../../lib/once';
import { requirePermission } from '../../middleware/auth';
import { createExchange, exchangeNoteKey, createReturn, createSale, previewExchange, quoteSale, VOID_BLOCKED_SOURCES, voidSale } from './sales.service';
import { assertNotPaidTwice, closeShift, correctShift, SHIFT_INCLUDE, shiftDetail, shiftOut } from './cash-drawer';
import { INVOICE_INCLUDE, invoiceHead, invoiceOut } from './views';
import { dispatchRouter } from './dispatch.routes';
import { quotationsRouter } from './quotations.routes';
import { customFromBody } from '../customization/custom-fields';

export const salesRouter = Router();
const STATUSES = ['paid', 'partial', 'unpaid', 'void', 'refunded', 'store_credit'];
const METHODS = ['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other'];
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

export const saleSchema = z.object({
  branchId: uuid,
  warehouseId: uuid.optional(),
  customerId: uuid.optional(),
  newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20), gstin: optStr(15) }).optional(),
  lines: z.array(z.object({
    productId: uuid, qtyMilli, /** Sold in this pack: the quantity and price are in packs. */ unitId: uuid.optional(), unitPriceMinor: minor.optional(), discountRate: rate.optional(), discountMinor: minor.optional(),
    batchId: uuid.optional(), serialNos: z.array(z.string().trim().min(1).max(40)).max(500).optional(), note: optStr(200), staffId: uuid.optional(), name: optStr(160),
  })).min(1, 'Add at least one item').max(500),
  billDiscountMinor: minor.optional(),
  /** The total shown to the customer. If a price or an offer changed since, nothing is saved. */
  expectedTotalMinor: minor.optional(),
  payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80), creditNoteId: uuid.optional() })).max(10).default([]),
  tenderedMinor: minor.optional(),
  prescription: z.object({ doctorName: optStr(120), rxNo: optStr(60), patientName: optStr(120) }).optional(),
  notes: optStr(500),
});

salesRouter.post('/sales', requirePermission('pos.sale.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(saleSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const custom = await customFromBody(req, 'sales_invoice');
  // "Sale created" workflows fire from createSale itself (post-commit), once per new invoice.
  const inv = await inTransaction(async () => createSale(await ctxFrom(req), { ...input, idempotencyKey: key, custom, customChecked: true, applyAdvance: true, applyOffers: true }));
  await audit(req, { action: 'invoice.created', entity: 'salesInvoice', entityId: inv.id, branchId: inv.branchId, summary: `Invoice ${inv.number} for ₹${(inv.totalMinor / 100).toFixed(2)}` });
  res.status(201).json(inv);
});

/**
 * Prices a cart exactly as POST /sales would (tier, pack and offer prices, offers, MRP, GST, rounding) without saving anything,
 * so the amount a counter or a phone collects is the server's.
 */
const previewSchema = z.object({
  branchId: uuid,
  warehouseId: uuid.optional(),
  customerId: uuid.optional(),
  lines: z.array(z.object({ productId: uuid, qtyMilli, unitId: uuid.optional(), unitPriceMinor: minor.optional(), batchId: uuid.optional(), discountRate: rate.optional(), discountMinor: minor.optional() })).min(1, 'Add at least one item').max(500),
  billDiscountMinor: minor.optional(),
});

salesRouter.post('/sales/preview', requirePermission('pos.sale.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(previewSchema, req.body);
  res.json(await quoteSale(await ctxFrom(req), input, { applyOffers: true, checkPrices: true }).catch((e: unknown) => {
    // The calculator rejects impossible documents (e.g. a discount above the bill) with a RangeError.
    if (e instanceof RangeError) throw new AppError('VALIDATION_FAILED', e.message);
    throw e;
  }));
});

salesRouter.get('/sales', requirePermission('pos.sale.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.SalesInvoiceWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'customerName', 'customerPhone']) };
  const AND: Prisma.SalesInvoiceWhereInput[] = [];
  if (typeof req.query.kind === 'string' && req.query.kind) where.kind = ['invoice', 'credit_note'].includes(req.query.kind) ? (req.query.kind as 'invoice') : { in: [] };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((x) => STATUSES.includes(x)) as 'paid'[] };
  if (uid(req.query.customerId)) where.customerId = uid(req.query.customerId);
  if (typeof req.query.method === 'string' && /^[a-z_]{2,20}$/.test(req.query.method)) where.payments = METHODS.includes(req.query.method) ? { some: { method: req.query.method as 'cash' } } : { some: { id: { in: [] } } };
  if (req.query.due === 'true') where.balanceMinor = { gt: 0 };
  AND.push({ status: { not: 'void' } });
  const [items, total, sums] = await Promise.all([
    db().salesInvoice.findMany({ where, include: { payments: { orderBy: { lineNo: 'asc' } } }, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().salesInvoice.count({ where }),
    db().salesInvoice.groupBy({ by: ['kind'], where: { AND: [where, ...AND] }, _sum: { totalMinor: true, balanceMinor: true }, _count: { _all: true } }),
  ]);
  res.json({
    items: items.map(({ payments, ...i }) => ({ ...invoiceHead(i), payments: payments.map((x) => ({ method: x.method, amountMinor: x.amountMinor, reference: x.reference ?? undefined, creditNoteId: x.creditNoteId ?? undefined })) })),
    total, page: p, limit,
    // Group key as `id` (the API's grouping convention).
    sums: sums.map((g) => ({ id: g.kind, total: Number(g._sum.totalMinor ?? 0), n: g._count._all, due: Number(g._sum.balanceMinor ?? 0) })),
  });
});

salesRouter.get('/sales/:id', requirePermission('pos.sale.view'), async (req, res) => {
  const inv = await db().salesInvoice.findFirst({ where: { id: idParam(req, 'id', 'Invoice'), ...branchScope(req) }, include: INVOICE_INCLUDE });
  if (!inv) throw notFound('Invoice');
  const returns = inv.kind === 'invoice' ? await db().salesInvoice.findMany({ where: { originalInvoiceId: inv.id }, select: { id: true, number: true, date: true, totalMinor: true, status: true }, orderBy: { date: 'asc' } }) : [];
  res.json({ invoice: invoiceOut(inv), returns });
});

salesRouter.post('/sales/:id/return', requirePermission('pos.sale.refund'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  const inv = await db().salesInvoice.findFirst({ where: { id, ...branchScope(req) }, select: { id: true } });
  if (!inv) throw notFound('Invoice');
  const input = parse(z.object({
    lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli })).min(1),
    refundMethod: z.enum(['cash', 'upi', 'card', 'bank', 'store_credit', 'adjust_balance']),
    reason: z.string().trim().min(3, 'Give a reason').max(300),
    restock: z.boolean().default(true),
  }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const cn = await inTransaction(async () => createReturn(await ctxFrom(req), id, { ...input, idempotencyKey: key, atCounter: true }));
  await audit(req, { action: 'invoice.refunded', entity: 'salesInvoice', entityId: id, summary: `Credit note ${cn.number} for ₹${(cn.totalMinor / 100).toFixed(2)}: ${input.reason}` });
  res.status(201).json(cn);
});

const exchangeSchema = z.object({
  returned: z.array(z.object({ index: z.number().int().min(0), qtyMilli })).min(1, 'Choose the items coming back').max(500),
  lines: saleSchema.shape.lines,
  expectedTotalMinor: minor.optional(),
  reason: z.string().trim().min(3, 'Give a reason').max(300),
  restock: z.boolean().default(true),
  payments: z.array(z.object({ method: z.enum(['cash', 'upi', 'card', 'bank']), amountMinor: minor, reference: optStr(80) })).max(5).default([]),
  refundMethod: z.enum(['cash', 'upi', 'card', 'bank', 'store_credit']).default('cash'),
});
/** An exchange is a refund and a sale at once, so it needs both permissions. */
const mayExchange = [requirePermission('pos.sale.refund'), requirePermission('pos.sale.create')];
async function ownInvoiceId(req: Request) {
  const id = idParam(req, 'id', 'Invoice');
  if (!(await db().salesInvoice.findFirst({ where: { id, ...branchScope(req) }, select: { id: true } }))) throw notFound('Invoice');
  return id;
}

salesRouter.post('/sales/:id/exchange/preview', ...mayExchange, async (req, res) => {
  const input = parse(z.object({ returned: exchangeSchema.shape.returned, lines: z.array(saleSchema.shape.lines.element).max(500).default([]) }), req.body);
  res.json(await previewExchange(await ctxFrom(req), await ownInvoiceId(req), input));
});

salesRouter.post('/sales/:id/exchange', ...mayExchange, async (req, res) => {
  const input = parse(exchangeSchema, req.body);
  const id = await ownInvoiceId(req);
  const { row, replayed } = await once(req, async (key) => {
    const sale = await db().salesInvoice.findFirst({ where: { idempotencyKey: key, kind: 'invoice' }, include: INVOICE_INCLUDE });
    const cnId = sale?.payments.find((p) => p.creditNoteId)?.creditNoteId;
    const cn = sale ? await db().salesInvoice.findFirst({ where: cnId ? { id: cnId } : { idempotencyKey: exchangeNoteKey(key), kind: 'credit_note' }, include: INVOICE_INCLUDE }) : null;
    return sale && cn ? { creditNote: invoiceOut(cn), sale: invoiceOut(sale), givenBackMinor: cn.payments.filter((p) => p.method !== 'loyalty').reduce((a, p) => a + p.amountMinor, 0), storeCreditMinor: cn.balanceMinor } : null;
  }, async (idempotencyKey) => createExchange(await ctxFrom(req), id, { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'invoice.exchanged', entity: 'salesInvoice', entityId: id, branchId: row.sale.branchId, summary: `Exchange: credit note ${row.creditNote.number}, new bill ${row.sale.number} for ₹${(row.sale.totalMinor / 100).toFixed(2)}: ${input.reason}` });
  res.status(201).json(row);
});

salesRouter.post('/sales/:id/void', requirePermission('pos.sale.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const existing = await db().salesInvoice.findFirst({ where: { id, ...branchScope(req) }, select: { date: true, sourceKind: true } });
  if (!existing) throw notFound('Invoice');
  const from = VOID_BLOCKED_SOURCES[existing.sourceKind ?? ''];
  if (from) throw new AppError('INVALID_STATE', `This invoice was raised from ${from}, which has moved on since. Make a return (credit note) instead of voiding it.`);
  const inv = await inTransaction(async () => voidSale(await ctxFrom(req), id, input.reason));
  await audit(req, { action: 'invoice.voided', entity: 'salesInvoice', entityId: id, summary: `Invoice ${inv.number} voided: ${input.reason}` });
  res.json(inv);
});

// ---- cash registers / shifts

salesRouter.get('/registers', requirePermission('pos.register.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.RegisterShiftWhereInput = { AND: [branchScope(req), dateRange(req, 'openedAt')], ...(req.query.status === 'open' || req.query.status === 'closed' ? { status: req.query.status } : {}) };
  const [items, total, mine] = await Promise.all([
    db().registerShift.findMany({ where, include: SHIFT_INCLUDE, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().registerShift.count({ where }),
    db().registerShift.findFirst({ where: { status: 'open', openedBy: req.auth!.userId }, include: SHIFT_INCLUDE }),
  ]);
  res.json({ items: items.map(shiftOut), total, page: p, limit, mine: mine ? shiftOut(mine) : null });
});

async function loadShift(req: Request) {
  const s = await db().registerShift.findFirst({ where: { id: idParam(req, 'id', 'Shift'), ...branchScope(req) }, include: SHIFT_INCLUDE });
  if (!s) throw notFound('Shift');
  return s;
}
/** A drawer is handled by the person who opened it, or by someone who may manage registers. */
function assertOwnShift(req: Request, s: { openedBy: string | null }, what: string) {
  if (s.openedBy !== req.auth!.userId && !evaluate(req.auth!, 'pos.register.manage').allowed) throw new AppError('FORBIDDEN', `Only the cashier or a manager can ${what}`, { permission: 'pos.register.manage' });
}

salesRouter.get('/registers/:id', requirePermission('pos.register.view'), async (req, res) => {
  res.json(await shiftDetail(await loadShift(req)));
});

salesRouter.post('/registers/open', requirePermission('pos.register.view', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, register: z.string().trim().min(1).max(40).default('Counter 1'), openingFloatMinor: minor.default(0) }), req.body);
  if (await db().registerShift.findFirst({ where: { status: 'open', openedBy: req.auth!.userId }, select: { id: true } })) throw new AppError('INVALID_STATE', 'You already have an open shift. Close it first.');
  if (await db().registerShift.findFirst({ where: { status: 'open', branchId: input.branchId, register: input.register }, select: { id: true } })) throw new AppError('INVALID_STATE', `${input.register} is already open`);
  // Partial unique indexes (one open shift per user, per register) settle a race between two opens.
  const s = await db().registerShift.create({ data: { ...input, openedBy: req.auth!.userId, openedByName: req.auth!.userName }, include: SHIFT_INCLUDE }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('INVALID_STATE', `${input.register} or your shift is already open`);
    throw e;
  });
  await audit(req, { action: 'register.opened', entity: 'registerShift', entityId: s.id, branchId: input.branchId, summary: `${input.register} opened with float ₹${(input.openingFloatMinor / 100).toFixed(2)}` });
  res.status(201).json(shiftOut(s));
});

salesRouter.post('/registers/:id/cash', requirePermission('pos.register.view'), async (req, res) => {
  const input = parse(z.object({ kind: z.enum(['in', 'out']), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), reason: z.string().trim().min(3).max(120), separateCash: z.boolean().optional() }), req.body);
  const { separateCash, ...entry } = input;
  const head = await loadShift(req);
  assertOwnShift(req, head, 'move cash in this drawer');
  const { replayed } = await once(req, (idempotencyKey) => db().registerCashMovement.findFirst({ where: { idempotencyKey } }), async (idempotencyKey) => {
    // Touch the shift row while it is open: a concurrent close waits, then sees this movement.
    const r = await db().registerShift.updateMany({ where: { id: head.id, status: 'open' }, data: { updatedAt: new Date() } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'The shift is not open');
    if (entry.kind === 'out' && !separateCash) await assertNotPaidTwice(head.id, entry.amountMinor);
    return db().registerCashMovement.create({ data: { shiftId: head.id, ...entry, idempotencyKey, at: new Date(), by: req.auth!.userName } });
  });
  if (!replayed) await audit(req, { action: `register.cash_${input.kind}`, entity: 'registerShift', entityId: head.id, branchId: head.branchId, summary: `Cash ${input.kind} ₹${(input.amountMinor / 100).toFixed(2)}: ${input.reason}` });
  res.json(shiftOut(await loadShift(req)));
});

salesRouter.post('/registers/:id/close', requirePermission('pos.register.view'), async (req, res) => {
  const input = parse(z.object({ countedCashMinor: minor, note: optStr(300) }), req.body);
  const head = await loadShift(req);
  if (head.status !== 'open') throw new AppError('INVALID_STATE', 'The shift is already closed');
  assertOwnShift(req, head, 'close this shift');
  const s = await closeShift(await ctxFrom(req), head.id, input);
  await audit(req, { action: 'register.closed', entity: 'registerShift', entityId: s.id, branchId: s.branchId, summary: `${s.register} closed. Expected ₹${((s.expectedCashMinor ?? 0) / 100).toFixed(2)}, counted ₹${(input.countedCashMinor / 100).toFixed(2)}${input.note ? `: ${input.note}` : ''}` });
  res.json(shiftOut(s));
});

/** Recount of a closed shift, with a reason. The first count and the ledger stay as they are. */
salesRouter.post('/registers/:id/corrections', requirePermission('pos.register.view'), async (req, res) => {
  const head = await loadShift(req);
  if (!evaluate(req.auth!, 'pos.register.manage').allowed) throw new AppError('FORBIDDEN', 'Only a manager can correct a closed shift', { permission: 'pos.register.manage' });
  const input = parse(z.object({ countedCashMinor: minor, reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const { shift, previous } = await correctShift(await ctxFrom(req), head.id, input);
  await audit(req, { action: 'register.corrected', entity: 'registerShift', entityId: head.id, branchId: head.branchId, summary: `${head.register} recounted: ₹${(previous / 100).toFixed(2)} → ₹${(input.countedCashMinor / 100).toFixed(2)}: ${input.reason}` });
  res.status(201).json(shiftOut(shift));
});

// quotations (estimates) and their conversion to invoices
salesRouter.use(quotationsRouter);
// wholesale dispatch (delivery challans)
salesRouter.use(dispatchRouter);
