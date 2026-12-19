import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, oid, page, search } from '../../lib/list';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { RegisterShift, SalesInvoice } from '../../models/business';
import { createReturn, createSale, VOID_BLOCKED_SOURCES, voidSale } from './sales.service';
import { dispatchRouter } from './dispatch.routes';
import { quotationsRouter } from './quotations.routes';
import { customFromBody } from '../customization/custom-fields';
import { onSaleCreated, onSaleVoided } from '../customization/hooks';

export const salesRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

export const saleSchema = z.object({
  branchId: objectId,
  warehouseId: objectId.optional(),
  customerId: objectId.optional(),
  newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20), gstin: optStr(15) }).optional(),
  lines: z.array(z.object({
    productId: objectId, qtyMilli, unitPriceMinor: minor.optional(), discountRate: rate.optional(), discountMinor: minor.optional(),
    batchId: objectId.optional(), serialNos: z.array(z.string().trim().min(1).max(40)).max(500).optional(), note: optStr(200), staffId: objectId.optional(), name: optStr(160),
  })).min(1, 'Add at least one item').max(500),
  billDiscountMinor: minor.optional(),
  payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80), creditNoteId: objectId.optional() })).max(10).default([]),
  tenderedMinor: minor.optional(),
  prescription: z.object({ doctorName: optStr(120), rxNo: optStr(60), patientName: optStr(120) }).optional(),
  notes: optStr(500),
});

salesRouter.post('/sales', requirePermission('pos.sale.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(saleSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const custom = await customFromBody(req, 'sales_invoice');
  const replay = key ? await SalesInvoice.exists({ idempotencyKey: key }) : null;
  const inv = await inTransaction(async (session) => createSale(await ctxFrom(req, session), { ...input, idempotencyKey: key, custom }));
  await audit(req, { action: 'invoice.created', entity: 'salesInvoice', entityId: inv._id, branchId: inv.branchId as Types.ObjectId, summary: `Invoice ${inv.number} for ₹${(inv.totalMinor / 100).toFixed(2)}` });
  if (!replay) await onSaleCreated(req, inv);
  res.status(201).json(inv);
});

salesRouter.get('/sales', requirePermission('pos.sale.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'customer.name', 'customer.phone']) };
  if (typeof req.query.kind === 'string' && req.query.kind) filter.kind = req.query.kind;
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (oid(req.query.customerId)) filter.customerId = oid(req.query.customerId);
  if (typeof req.query.method === 'string' && /^[a-z_]{2,20}$/.test(req.query.method)) filter['payments.method'] = req.query.method;
  if (req.query.due === 'true') filter.balanceMinor = { $gt: 0 };
  const [items, total, sums] = await Promise.all([
    SalesInvoice.find(filter, { lines: 0, taxSummary: 0 }).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    SalesInvoice.countDocuments(filter),
    SalesInvoice.aggregate([{ $match: { ...filter, status: { $ne: 'void' } } }, { $group: { _id: '$kind', total: { $sum: '$totalMinor' }, n: { $sum: 1 }, due: { $sum: '$balanceMinor' } } }]),
  ]);
  res.json({ items, total, page: p, limit, sums });
});

salesRouter.get('/sales/:id', requirePermission('pos.sale.view'), async (req, res) => {
  const inv = await SalesInvoice.findOne({ _id: idParam(req, 'id', 'Invoice'), ...branchScope(req) }).lean();
  if (!inv) throw notFound('Invoice');
  const returns = inv.kind === 'invoice' ? await SalesInvoice.find({ originalInvoiceId: inv._id }, { number: 1, date: 1, totalMinor: 1, status: 1 }).lean() : [];
  res.json({ invoice: inv, returns });
});

salesRouter.post('/sales/:id/return', requirePermission('pos.sale.refund'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  const inv = await SalesInvoice.findOne({ _id: id, ...branchScope(req) }, { _id: 1 }).lean();
  if (!inv) throw notFound('Invoice');
  const input = parse(z.object({
    lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli })).min(1),
    refundMethod: z.enum(['cash', 'upi', 'card', 'bank', 'store_credit', 'adjust_balance']),
    reason: z.string().trim().min(3, 'Give a reason').max(300),
    restock: z.boolean().default(true),
  }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const cn = await inTransaction(async (session) => createReturn(await ctxFrom(req, session), id, { ...input, idempotencyKey: key }));
  await audit(req, { action: 'invoice.refunded', entity: 'salesInvoice', entityId: id, summary: `Credit note ${cn.number} for ₹${(cn.totalMinor / 100).toFixed(2)}: ${input.reason}` });
  res.status(201).json(cn);
});

salesRouter.post('/sales/:id/void', requirePermission('pos.sale.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const existing = await SalesInvoice.findOne({ _id: id, ...branchScope(req) }, { date: 1, source: 1 }).lean();
  if (!existing) throw notFound('Invoice');
  const from = VOID_BLOCKED_SOURCES[existing.source?.kind ?? ''];
  if (from) throw new AppError('INVALID_STATE', `This invoice was raised from ${from}, which has moved on since. Make a return (credit note) instead of voiding it.`);
  const inv = await inTransaction(async (session) => voidSale(await ctxFrom(req, session), id, input.reason));
  await audit(req, { action: 'invoice.voided', entity: 'salesInvoice', entityId: id, summary: `Invoice ${inv.number} voided: ${input.reason}` });
  await onSaleVoided(req, inv, input.reason);
  res.json(inv);
});

// ---- cash registers / shifts

salesRouter.get('/registers', requirePermission('pos.register.view'), async (req, res) => {
  const items = await RegisterShift.find({ ...branchScope(req) }).sort({ openedAt: -1 }).limit(60).lean();
  const mine = await RegisterShift.findOne({ status: 'open', openedBy: req.auth!.userId }).lean();
  res.json({ items, mine });
});

async function shiftTotals(shiftId: Types.ObjectId) {
  const rows = await SalesInvoice.aggregate<{ _id: string; amount: number }>([
    { $match: { shiftId, status: { $ne: 'void' } } },
    { $unwind: '$payments' },
    { $group: { _id: '$payments.method', amount: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$payments.amountMinor', -1] }, '$payments.amountMinor'] } } } },
  ]);
  const bills = await SalesInvoice.countDocuments({ shiftId, kind: 'invoice', status: { $ne: 'void' } });
  return { byMethod: Object.fromEntries(rows.map((r) => [r._id, r.amount])), bills };
}

salesRouter.get('/registers/:id', requirePermission('pos.register.view'), async (req, res) => {
  const s = await RegisterShift.findOne({ _id: idParam(req, 'id', 'Shift'), ...branchScope(req) }).lean();
  if (!s) throw notFound('Shift');
  const t = await shiftTotals(s._id);
  const cashOut = (s.cashMovements ?? []).reduce((a, m) => a + (m.kind === 'in' ? 1 : -1) * (m.amountMinor ?? 0), 0);
  res.json({ shift: s, totals: t, expectedCashMinor: (s.openingFloatMinor ?? 0) + (t.byMethod.cash ?? 0) + cashOut });
});

salesRouter.post('/registers/open', requirePermission('pos.register.view', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, register: z.string().trim().min(1).max(40).default('Counter 1'), openingFloatMinor: minor.default(0) }), req.body);
  if (await RegisterShift.exists({ status: 'open', openedBy: req.auth!.userId })) throw new AppError('INVALID_STATE', 'You already have an open shift. Close it first.');
  if (await RegisterShift.exists({ status: 'open', branchId: input.branchId, register: input.register })) throw new AppError('INVALID_STATE', `${input.register} is already open`);
  const [s] = await RegisterShift.create([{ ...input, openedBy: req.auth!.userId, openedByName: req.auth!.userName }]);
  await audit(req, { action: 'register.opened', entity: 'registerShift', entityId: s!._id, branchId: new Types.ObjectId(input.branchId), summary: `${input.register} opened with float ₹${(input.openingFloatMinor / 100).toFixed(2)}` });
  res.status(201).json(s);
});

salesRouter.post('/registers/:id/cash', requirePermission('pos.register.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Shift');
  const input = parse(z.object({ kind: z.enum(['in', 'out']), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), reason: z.string().trim().min(3).max(120) }), req.body);
  const s = await RegisterShift.findOneAndUpdate({ _id: id, status: 'open' }, { $push: { cashMovements: { ...input, at: new Date(), by: req.auth!.userName } } }, { returnDocument: 'after' }).lean();
  if (!s) throw new AppError('INVALID_STATE', 'The shift is not open');
  await audit(req, { action: `register.cash_${input.kind}`, entity: 'registerShift', entityId: id, summary: `Cash ${input.kind} ₹${(input.amountMinor / 100).toFixed(2)}: ${input.reason}` });
  res.json(s);
});

salesRouter.post('/registers/:id/close', requirePermission('pos.register.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Shift');
  const input = parse(z.object({ countedCashMinor: minor, note: optStr(300) }), req.body);
  const s = await RegisterShift.findOne({ _id: id, status: 'open' }).lean();
  if (!s) throw new AppError('INVALID_STATE', 'The shift is already closed');
  if (String(s.openedBy) !== String(req.auth!.userId) && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'pos.register.manage').allowed) throw new AppError('FORBIDDEN', 'Only the cashier or a manager can close this shift', { permission: 'pos.register.manage' });
  const t = await shiftTotals(s._id);
  const cashIo = (s.cashMovements ?? []).reduce((a, m) => a + (m.kind === 'in' ? 1 : -1) * (m.amountMinor ?? 0), 0);
  const expected = (s.openingFloatMinor ?? 0) + (t.byMethod.cash ?? 0) + cashIo;
  const closed = await RegisterShift.findOneAndUpdate({ _id: id, status: 'open' }, { $set: { status: 'closed', closedAt: new Date(), closedBy: req.auth!.userId, closedByName: req.auth!.userName, countedCashMinor: input.countedCashMinor, expectedCashMinor: expected, differenceMinor: input.countedCashMinor - expected, totals: t.byMethod, billCount: t.bills, note: input.note } }, { returnDocument: 'after' }).lean();
  await audit(req, { action: 'register.closed', entity: 'registerShift', entityId: id, summary: `${s.register} closed. Expected ₹${(expected / 100).toFixed(2)}, counted ₹${(input.countedCashMinor / 100).toFixed(2)}` });
  res.json(closed);
});

// quotations (estimates) and their conversion to invoices
salesRouter.use(quotationsRouter);
// wholesale dispatch (delivery challans)
salesRouter.use(dispatchRouter);
