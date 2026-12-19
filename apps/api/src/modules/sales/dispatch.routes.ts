/**
 * Wholesale dispatch: delivery challans against invoices. An invoice can go out in several loads;
 * the server keeps the loads within what was invoiced (less returns), asks for an e-way bill above
 * the organisation's configured value, and records proof of delivery. No stock or ledger effect:
 * the invoice already did both.
 */
import { Router, type Request } from 'express';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { objectId, optStr, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Organization } from '../../models';
import { Product, SalesInvoice } from '../../models/business';
import { DeliveryChallan } from '../../models/dispatch';

export const dispatchRouter = Router();
type Session = ClientSession | undefined;
const LIVE = ['prepared', 'dispatched', 'delivered'];
const VEHICLE = /^[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{0,3}[ -]?\d{1,4}$/;

/** What is still to go out on each invoice line: invoiced − returned − already on a live challan. */
async function remaining(invoiceId: unknown, session?: Session) {
  const inv = await SalesInvoice.findOne({ _id: invoiceId, kind: 'invoice' }, null, { session }).lean();
  if (!inv) throw notFound('Invoice');
  const goods = new Set((await Product.find({ _id: { $in: inv.lines.map((l) => l.productId) }, kind: { $ne: 'service' }, trackInventory: { $ne: false } }, { _id: 1 }, { session }).lean()).map((p) => String(p._id)));
  const sent = await DeliveryChallan.aggregate([
    { $match: { invoiceId: inv._id, status: { $in: LIVE } } },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.lineIndex', qty: { $sum: '$lines.qtyMilli' } } },
  ]).session(session ?? null);
  const sentBy = new Map(sent.map((s) => [s._id as number, s.qty as number]));
  const lines = inv.lines.map((l, i) => {
    const net = (l.qtyMilli ?? 0) - (l.returnedQtyMilli ?? 0);
    const dispatched = sentBy.get(i) ?? 0;
    return { lineIndex: i, productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, invoicedMilli: net, dispatchedMilli: dispatched, remainingMilli: Math.max(0, net - dispatched), totalMinor: l.totalMinor ?? 0, qtyMilli: l.qtyMilli ?? 0, goods: goods.has(String(l.productId)) };
  }).filter((l) => l.goods);
  return { inv, lines };
}

function stateOf(lines: { remainingMilli: number; dispatchedMilli: number }[]) {
  if (!lines.length || lines.every((l) => l.remainingMilli === 0)) return 'complete';
  return lines.some((l) => l.dispatchedMilli > 0) ? 'partial' : 'pending';
}

/** Invoices with goods still to deliver. */
dispatchRouter.get('/dispatch/pending', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 45, 1), 365);
  const since = new Date(Date.now() - days * 86_400_000);
  const filter = {
    ...branchScope(req), ...search(req, ['number', 'customer.name', 'customer.phone']), kind: 'invoice', status: { $ne: 'void' }, customerId: { $ne: null }, date: { $gte: since },
    'dispatch.state': { $nin: ['complete', 'collected'] },
  };
  const invs = await SalesInvoice.find(filter, { number: 1, date: 1, customer: 1, customerId: 1, totalMinor: 1, balanceMinor: 1, status: 1, dispatch: 1, branchId: 1, lines: 1 }).sort({ date: 1 }).limit(200).lean();
  const goods = new Set((await Product.find({ _id: { $in: [...new Set(invs.flatMap((i) => i.lines.map((l) => String(l.productId))))] }, kind: { $ne: 'service' }, trackInventory: { $ne: false } }, { _id: 1 }).lean()).map((p) => String(p._id)));
  const items = invs
    .map(({ lines, ...i }) => ({ ...i, state: i.dispatch?.state ?? 'pending', items: lines.filter((l) => goods.has(String(l.productId))).length, ageDays: Math.floor((Date.now() - new Date(i.date!).getTime()) / 86_400_000) }))
    .filter((i) => i.items > 0);
  res.json({ items });
});

dispatchRouter.get('/dispatch/invoices/:id', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  if (!(await SalesInvoice.exists({ _id: id, kind: 'invoice', ...branchScope(req) }))) throw notFound('Invoice');
  const { inv, lines } = await remaining(id);
  const challans = await DeliveryChallan.find({ invoiceId: inv._id }).sort({ date: 1 }).lean();
  const customer = inv.customer ?? {};
  res.json({ invoice: { _id: inv._id, number: inv.number, date: inv.date, totalMinor: inv.totalMinor, customer, branchId: inv.branchId, dispatch: inv.dispatch }, lines, challans, shipTo: customer.address ?? '' });
});

/** Customer collected the goods at the counter: nothing to dispatch. */
dispatchRouter.post('/dispatch/invoices/:id/collected', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  if (!(await SalesInvoice.exists({ _id: id, kind: 'invoice', ...branchScope(req) }))) throw notFound('Invoice');
  const live = await DeliveryChallan.countDocuments({ invoiceId: id, status: { $in: LIVE } });
  if (live) throw new AppError('INVALID_STATE', 'Part of this invoice is already on a challan. Cancel the challan first or dispatch the rest.');
  const r = await SalesInvoice.findOneAndUpdate({ _id: id, kind: 'invoice', ...branchScope(req) }, { $set: { 'dispatch.state': 'collected' } }, { returnDocument: 'after' }).lean();
  if (!r) throw notFound('Invoice');
  await audit(req, { action: 'dispatch.collected', entity: 'salesInvoice', entityId: id, summary: `${r.number} marked collected at counter` });
  res.json({ ok: true });
});

const transportSchema = {
  packages: z.number().int().min(1).max(100_000).optional(),
  weightKg: z.number().min(0).max(100_000).optional(),
  transporter: optStr(120),
  vehicleNo: z.string().trim().toUpperCase().max(16).optional().refine((v) => !v || VEHICLE.test(v), 'Enter a vehicle number like TN 59 AB 1234'),
  driverName: optStr(80),
  driverPhone: optStr(20),
  lrNumber: optStr(40),
  ewayBillNo: z.string().trim().max(14).optional().refine((v) => !v || /^\d{12}$/.test(v), 'An e-way bill number has 12 digits'),
  ewayExemptReason: optStr(200),
};

dispatchRouter.post('/dispatch', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const input = parse(z.object({
    invoiceId: objectId,
    lines: z.array(z.object({ lineIndex: z.number().int().min(0), qtyMilli })).min(1, 'Choose what goes on this load').max(200),
    shipTo: optStr(300),
    note: optStr(300),
    ...transportSchema,
  }), req.body);
  const ch = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    // Serialises concurrent challans for the same invoice (write conflict on the counter).
    const lock = await SalesInvoice.findOneAndUpdate({ _id: input.invoiceId, kind: 'invoice', status: { $ne: 'void' }, ...branchScope(req) }, { $inc: { 'dispatch.seq': 1 } }, { session, returnDocument: 'after' }).lean();
    if (!lock) throw notFound('Invoice');
    const { inv, lines } = await remaining(input.invoiceId, session);
    const byIndex = new Map(lines.map((l) => [l.lineIndex, l]));
    const seen = new Set<number>();
    const out = input.lines.map((x, i) => {
      const l = byIndex.get(x.lineIndex);
      if (!l || seen.has(x.lineIndex)) throw new AppError('VALIDATION_FAILED', `Line ${i + 1} is not a deliverable item on ${inv.number}`);
      seen.add(x.lineIndex);
      if (x.qtyMilli > l.remainingMilli) throw new AppError('VALIDATION_FAILED', `Only ${l.remainingMilli / 1000} ${l.unit ?? ''} of ${l.name} is left to dispatch`, { fields: { [`lines.${i}.qtyMilli`]: 'More than what is left' } });
      const valueMinor = l.qtyMilli ? Math.floor((l.totalMinor * x.qtyMilli) / l.qtyMilli) : 0;
      return { lineIndex: l.lineIndex, productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: x.qtyMilli, valueMinor };
    });
    const number = await nextNumber(session, 'DC', { scope: (await Branch.findById(inv.branchId, { code: 1 }, { session }).lean())?.code, date: new Date(), fyStartMonth: ctx.settings.fyStartMonth });
    const valueMinor = out.reduce((a, l) => a + l.valueMinor, 0);
    const [doc] = await DeliveryChallan.create([{
      number, date: new Date(), branchId: inv.branchId, invoiceId: inv._id, invoiceNumber: inv.number, customerId: inv.customerId,
      customer: { name: inv.customer?.name, phone: inv.customer?.phone, gstin: inv.customer?.gstin }, shipTo: input.shipTo ?? inv.customer?.address,
      lines: out, valueMinor, packages: input.packages, weightKg: input.weightKg, transporter: input.transporter, vehicleNo: input.vehicleNo, driverName: input.driverName,
      driverPhone: input.driverPhone, lrNumber: input.lrNumber, ewayBillNo: input.ewayBillNo, ewayExemptReason: input.ewayExemptReason, note: input.note,
      createdBy: req.auth!.userId, createdByName: req.auth!.userName,
    }], { session });
    const after = await remaining(input.invoiceId, session);
    await SalesInvoice.updateOne({ _id: inv._id }, { $set: { 'dispatch.state': stateOf(after.lines) } }, { session });
    return (await DeliveryChallan.findById(doc!._id, null, { session }).lean())!;
  });
  await audit(req, { action: 'dispatch.challan_created', entity: 'deliveryChallan', entityId: ch._id, summary: `Challan ${ch.number} for ${ch.invoiceNumber} — ${ch.lines.length} item(s)` });
  res.status(201).json(ch);
});

dispatchRouter.get('/dispatch', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'invoiceNumber', 'customer.name', 'vehicleNo', 'ewayBillNo', 'lrNumber']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const [items, total, counts] = await Promise.all([
    DeliveryChallan.find(filter, { lines: 0 }).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    DeliveryChallan.countDocuments(filter),
    DeliveryChallan.aggregate([{ $match: { ...branchScope(req) } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  res.json({ items, total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
});

dispatchRouter.get('/dispatch/:id', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const ch = await DeliveryChallan.findOne({ _id: idParam(req, 'id', 'Challan'), ...branchScope(req) }).lean();
  if (!ch) throw notFound('Challan');
  res.json(ch);
});

/** Loads the vehicle: records transport details and checks the e-way bill rule. */
dispatchRouter.post('/dispatch/:id/dispatch', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Challan');
  const input = parse(z.object(transportSchema), req.body);
  const ch = await DeliveryChallan.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!ch) throw notFound('Challan');
  if (ch.status !== 'prepared') throw new AppError('INVALID_STATE', `This challan is already ${ch.status}`);
  const merged = { ...ch, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
  if (!merged.vehicleNo && !merged.transporter) throw new AppError('VALIDATION_FAILED', 'Enter the vehicle number or the transporter', { fields: { vehicleNo: 'Required' } });
  const { settings } = await ctxFrom(req);
  if (settings.ewayBillThresholdMinor > 0 && (ch.valueMinor ?? 0) > settings.ewayBillThresholdMinor && !merged.ewayBillNo && !merged.ewayExemptReason) {
    throw new AppError('VALIDATION_FAILED', `This load is worth more than ₹${(settings.ewayBillThresholdMinor / 100).toLocaleString('en-IN')}. Enter the e-way bill number, or note why it is exempt.`, { fields: { ewayBillNo: 'Required for this value' } });
  }
  const r = await DeliveryChallan.findOneAndUpdate({ _id: id, status: 'prepared' }, { $set: { ...input, status: 'dispatched', dispatchedAt: new Date(), dispatchedByName: req.auth!.userName } }, { returnDocument: 'after' }).lean();
  if (!r) throw new AppError('CONFLICT', 'This challan changed. Reload.');
  await audit(req, { action: 'dispatch.dispatched', entity: 'deliveryChallan', entityId: id, summary: `Challan ${r.number} left on ${r.vehicleNo ?? r.transporter}${r.ewayBillNo ? `, e-way bill ${r.ewayBillNo}` : ''}` });
  res.json(r);
});

dispatchRouter.post('/dispatch/:id/deliver', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Challan');
  const input = parse(z.object({ receivedBy: z.string().trim().min(2, 'Who signed for it?').max(80), note: optStr(300) }), req.body);
  const r = await DeliveryChallan.findOneAndUpdate({ _id: id, status: 'dispatched', ...branchScope(req) }, { $set: { status: 'delivered', deliveredAt: new Date(), receivedBy: input.receivedBy, deliveryNote: input.note } }, { returnDocument: 'after' }).lean();
  if (!r) {
    const ch = await DeliveryChallan.findOne({ _id: id, ...branchScope(req) }).lean();
    if (!ch) throw notFound('Challan');
    throw new AppError('INVALID_STATE', ch.status === 'prepared' ? 'Dispatch the challan before marking it delivered' : `This challan is ${ch.status}`);
  }
  await audit(req, { action: 'dispatch.delivered', entity: 'deliveryChallan', entityId: id, summary: `Challan ${r.number} delivered, received by ${input.receivedBy}` });
  res.json(r);
});

dispatchRouter.post('/dispatch/:id/cancel', requirePermission('wholesale.dispatch.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Challan');
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Say why').max(300) }), req.body);
  const r = await inTransaction(async (session) => {
    const ch = await DeliveryChallan.findOneAndUpdate({ _id: id, status: { $in: ['prepared', 'dispatched'] }, ...branchScope(req) }, { $set: { status: 'cancelled', cancelledAt: new Date(), cancelReason: input.reason } }, { session, returnDocument: 'after' }).lean();
    if (!ch) throw new AppError('INVALID_STATE', 'Only a challan that has not been delivered can be cancelled');
    await SalesInvoice.updateOne({ _id: ch.invoiceId }, { $inc: { 'dispatch.seq': 1 } }, { session });
    const after = await remaining(ch.invoiceId, session);
    await SalesInvoice.updateOne({ _id: ch.invoiceId }, { $set: { 'dispatch.state': stateOf(after.lines) } }, { session });
    return ch;
  });
  await audit(req, { action: 'dispatch.cancelled', entity: 'deliveryChallan', entityId: id, summary: `Challan ${r.number} cancelled: ${input.reason}` });
  res.json(r);
});

dispatchRouter.get('/print/challans/:id', requirePermission('wholesale.dispatch.view'), async (req: Request, res) => {
  const ch = await DeliveryChallan.findOne({ _id: idParam(req, 'id', 'Challan'), ...branchScope(req) }).lean();
  if (!ch) throw notFound('Challan');
  const [org, branch] = await Promise.all([Organization.findById(req.auth!.organizationId).lean(), Branch.findById(ch.branchId).lean()]);
  res.json({
    challan: ch,
    seller: { name: org?.legalName ?? org?.name, tradeName: org?.name, gstin: branch?.gstin ?? org?.gstin, phone: branch?.phone ?? org?.phone, address: branch?.address ?? org?.address, branchName: branch?.name },
  });
});
