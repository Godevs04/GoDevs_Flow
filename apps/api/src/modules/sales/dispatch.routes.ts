/**
 * Wholesale dispatch: delivery challans against invoices. An invoice can go out in several loads;
 * the server keeps the loads within what was invoiced (less returns), asks for an e-way bill above
 * the organisation's configured value, and records proof of delivery. No stock or ledger effect:
 * the invoice already did both.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { uuid, optStr, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { sellerOf } from '../printing/seller';
import { CHALLAN_INCLUDE, challanOut, customerSnapshot } from './views';

export const dispatchRouter = Router();
const LIVE = ['prepared', 'dispatched', 'delivered'] as const;
const STATUSES = [...LIVE, 'cancelled'];
const VEHICLE = /^[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{0,3}[ -]?\d{1,4}$/;
/** Goods that physically go out (services and untracked items do not). */
const GOODS: Prisma.ProductWhereInput = { kind: { not: 'service' }, trackInventory: true };

/** What is still to go out on each invoice line: invoiced − returned − already on a live challan. */
async function remaining(invoiceId: string) {
  const inv = await db().salesInvoice.findFirst({ where: { id: invoiceId, kind: 'invoice' }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
  if (!inv) throw notFound('Invoice');
  const goods = new Set((await db().product.findMany({ where: { id: { in: inv.lines.flatMap((l) => (l.productId ? [l.productId] : [])) }, ...GOODS }, select: { id: true } })).map((p) => p.id));
  const sent = await db().deliveryChallanLine.groupBy({ by: ['lineIndex'], where: { challan: { invoiceId: inv.id, status: { in: [...LIVE] } } }, _sum: { qtyMilli: true } });
  const sentBy = new Map(sent.map((s) => [s.lineIndex, s._sum.qtyMilli ?? 0]));
  const lines = inv.lines.map((l, i) => {
    const net = l.qtyMilli - l.returnedQtyMilli;
    const dispatched = sentBy.get(i) ?? 0;
    return { lineIndex: i, productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, invoicedMilli: net, dispatchedMilli: dispatched, remainingMilli: Math.max(0, net - dispatched), totalMinor: l.totalMinor, qtyMilli: l.qtyMilli, goods: l.productId != null && goods.has(l.productId) };
  }).filter((l) => l.goods);
  return { inv, lines };
}

function stateOf(lines: { remainingMilli: number; dispatchedMilli: number }[]) {
  if (!lines.length || lines.every((l) => l.remainingMilli === 0)) return 'complete' as const;
  return lines.some((l) => l.dispatchedMilli > 0) ? ('partial' as const) : ('pending' as const);
}

/** A load of a cancelled bill goes nowhere. (Cancelling a bill cancels its prepared loads; older ones may still be open.) */
const billIsVoid = (c: { number: string }) => new AppError('INVALID_STATE', `The bill of ${c.number} was cancelled. Cancel this challan too; goods that still go out need a new bill.`);

const dispatchOf = (i: { dispatchState: string | null; dispatchSeq: number }) => (i.dispatchState || i.dispatchSeq ? { state: i.dispatchState ?? undefined, seq: i.dispatchSeq } : null);

/** Invoices with goods still to deliver. */
dispatchRouter.get('/dispatch/pending', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 45, 1), 365);
  const since = new Date(Date.now() - days * 86_400_000);
  const invs = await db().salesInvoice.findMany({
    where: {
      ...branchScope(req), ...search(req, ['number', 'customerName', 'customerPhone']), kind: 'invoice', status: { not: 'void' }, customerId: { not: null }, date: { gte: since },
      OR: [{ dispatchState: null }, { dispatchState: { notIn: ['complete', 'collected'] } }],
    },
    select: {
      id: true, number: true, date: true, customerId: true, customerName: true, customerPhone: true, customerGstin: true, customerAddress: true, customerStateCode: true,
      totalMinor: true, balanceMinor: true, status: true, dispatchState: true, dispatchSeq: true, branchId: true, lines: { select: { productId: true } },
    },
    orderBy: { date: 'asc' }, take: 200,
  });
  const goods = new Set((await db().product.findMany({ where: { id: { in: [...new Set(invs.flatMap((i) => i.lines.flatMap((l) => (l.productId ? [l.productId] : []))))] }, ...GOODS }, select: { id: true } })).map((p) => p.id));
  const items = invs
    .map(({ lines, customerName, customerPhone, customerGstin, customerAddress, customerStateCode, dispatchState, dispatchSeq, ...i }) => ({
      ...i, customer: customerSnapshot({ customerName, customerPhone, customerGstin, customerAddress, customerStateCode }), dispatch: dispatchOf({ dispatchState, dispatchSeq }),
      state: dispatchState ?? 'pending', items: lines.filter((l) => l.productId != null && goods.has(l.productId)).length, ageDays: Math.floor((Date.now() - i.date.getTime()) / 86_400_000),
    }))
    .filter((i) => i.items > 0);
  res.json({ items });
});

dispatchRouter.get('/dispatch/invoices/:id', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  if (!(await db().salesInvoice.findFirst({ where: { id, kind: 'invoice', ...branchScope(req) }, select: { id: true } }))) throw notFound('Invoice');
  const { inv, lines } = await remaining(id);
  const challans = await db().deliveryChallan.findMany({ where: { invoiceId: inv.id }, include: CHALLAN_INCLUDE, orderBy: { date: 'asc' } });
  const customer = customerSnapshot(inv) ?? {};
  res.json({ invoice: { id: inv.id, number: inv.number, date: inv.date, totalMinor: inv.totalMinor, customer, branchId: inv.branchId, dispatch: dispatchOf(inv) }, lines, challans: challans.map(challanOut), shipTo: inv.customerAddress ?? '' });
});

/** Customer collected the goods at the counter: nothing to dispatch. */
dispatchRouter.post('/dispatch/invoices/:id/collected', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  const inv = await db().salesInvoice.findFirst({ where: { id, kind: 'invoice', ...branchScope(req) }, select: { number: true } });
  if (!inv) throw notFound('Invoice');
  await inTransaction(async (tx) => {
    // Same lock as a new challan (the dispatch counter), so a challan cannot slip in between the check and the flag.
    await tx.salesInvoice.update({ where: { id }, data: { dispatchSeq: { increment: 1 } } });
    const live = await tx.deliveryChallan.count({ where: { invoiceId: id, status: { in: [...LIVE] } } });
    if (live) throw new AppError('INVALID_STATE', 'Part of this invoice is already on a challan. Cancel the challan first or dispatch the rest.');
    await tx.salesInvoice.update({ where: { id }, data: { dispatchState: 'collected' } });
  });
  await audit(req, { action: 'dispatch.collected', entity: 'salesInvoice', entityId: id, summary: `${inv.number} marked collected at counter` });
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
    invoiceId: uuid,
    lines: z.array(z.object({ lineIndex: z.number().int().min(0), qtyMilli })).min(1, 'Choose what goes on this load').max(200),
    shipTo: optStr(300),
    note: optStr(300),
    ...transportSchema,
  }), req.body);
  const ch = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    // Serialises concurrent challans for the same invoice (row lock through the counter update).
    const lock = await tx.salesInvoice.updateMany({ where: { id: input.invoiceId, kind: 'invoice', status: { not: 'void' }, ...branchScope(req) }, data: { dispatchSeq: { increment: 1 } } });
    if (lock.count !== 1) throw notFound('Invoice');
    const { inv, lines } = await remaining(input.invoiceId);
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
    const branch = await tx.branch.findUnique({ where: { id: inv.branchId }, select: { code: true } });
    const number = await nextNumber('DC', { scope: branch?.code, date: new Date(), fyStartMonth: ctx.settings.fyStartMonth });
    const valueMinor = out.reduce((a, l) => a + l.valueMinor, 0);
    const doc = await tx.deliveryChallan.create({
      data: {
        number, date: new Date(), branchId: inv.branchId, invoiceId: inv.id, invoiceNumber: inv.number, customerId: inv.customerId,
        customerName: inv.customerName, customerPhone: inv.customerPhone, customerGstin: inv.customerGstin, shipTo: input.shipTo ?? inv.customerAddress,
        lines: { create: out }, valueMinor, packages: input.packages, weightKg: input.weightKg, transporter: input.transporter, vehicleNo: input.vehicleNo, driverName: input.driverName,
        driverPhone: input.driverPhone, lrNumber: input.lrNumber, ewayBillNo: input.ewayBillNo, ewayExemptReason: input.ewayExemptReason, note: input.note,
        createdBy: req.auth!.userId, createdByName: req.auth!.userName,
      },
      include: CHALLAN_INCLUDE,
    });
    const after = await remaining(input.invoiceId);
    await tx.salesInvoice.update({ where: { id: inv.id }, data: { dispatchState: stateOf(after.lines) } });
    const view = challanOut(doc);
    return { ...view, lines: view.lines ?? [] };
  });
  await audit(req, { action: 'dispatch.challan_created', entity: 'deliveryChallan', entityId: ch.id, summary: `Challan ${ch.number} for ${ch.invoiceNumber} — ${ch.lines.length} item(s)` });
  res.status(201).json(ch);
});

dispatchRouter.get('/dispatch', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.DeliveryChallanWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'invoiceNumber', 'customerName', 'vehicleNo', 'ewayBillNo', 'lrNumber']) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((x) => STATUSES.includes(x)) as 'prepared'[] };
  const [items, total, counts] = await Promise.all([
    db().deliveryChallan.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().deliveryChallan.count({ where }),
    db().deliveryChallan.groupBy({ by: ['status'], where: { ...branchScope(req) }, _count: { _all: true } }),
  ]);
  res.json({ items: items.map(challanOut), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) });
});

dispatchRouter.get('/dispatch/:id', requirePermission('wholesale.dispatch.view'), async (req, res) => {
  const ch = await db().deliveryChallan.findFirst({ where: { id: idParam(req, 'id', 'Challan'), ...branchScope(req) }, include: CHALLAN_INCLUDE });
  if (!ch) throw notFound('Challan');
  res.json(challanOut(ch));
});

/** Loads the vehicle: records transport details and checks the e-way bill rule. */
dispatchRouter.post('/dispatch/:id/dispatch', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Challan');
  const input = parse(z.object(transportSchema), req.body);
  const found = await db().deliveryChallan.findFirst({ where: { id, ...branchScope(req) }, include: { invoice: { select: { status: true } } } });
  if (!found) throw notFound('Challan');
  const { invoice: bill, ...ch } = found;
  if (ch.status !== 'prepared') throw new AppError('INVALID_STATE', `This challan is already ${ch.status}`);
  if (bill.status === 'void') throw billIsVoid(ch);
  const given = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as Partial<typeof input>;
  const merged = { ...ch, ...given };
  if (!merged.vehicleNo && !merged.transporter) throw new AppError('VALIDATION_FAILED', 'Enter the vehicle number or the transporter', { fields: { vehicleNo: 'Required' } });
  const { settings } = await ctxFrom(req);
  if (settings.ewayBillThresholdMinor > 0 && ch.valueMinor > settings.ewayBillThresholdMinor && !merged.ewayBillNo && !merged.ewayExemptReason) {
    throw new AppError('VALIDATION_FAILED', `This load is worth more than ₹${(settings.ewayBillThresholdMinor / 100).toLocaleString('en-IN')}. Enter the e-way bill number, or note why it is exempt.`, { fields: { ewayBillNo: 'Required for this value' } });
  }
  const done = await db().deliveryChallan.updateMany({ where: { id, status: 'prepared' }, data: { ...given, status: 'dispatched', dispatchedAt: new Date(), dispatchedByName: req.auth!.userName } });
  if (done.count !== 1) throw new AppError('CONFLICT', 'This challan changed. Reload.');
  const r = (await db().deliveryChallan.findUnique({ where: { id }, include: CHALLAN_INCLUDE }))!;
  await audit(req, { action: 'dispatch.dispatched', entity: 'deliveryChallan', entityId: id, summary: `Challan ${r.number} left on ${r.vehicleNo ?? r.transporter}${r.ewayBillNo ? `, e-way bill ${r.ewayBillNo}` : ''}` });
  res.json(challanOut(r));
});

dispatchRouter.post('/dispatch/:id/deliver', requirePermission('wholesale.dispatch.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Challan');
  const input = parse(z.object({ receivedBy: z.string().trim().min(2, 'Who signed for it?').max(80), note: optStr(300) }), req.body);
  const done = await db().deliveryChallan.updateMany({ where: { id, status: 'dispatched', invoice: { status: { not: 'void' } }, ...branchScope(req) }, data: { status: 'delivered', deliveredAt: new Date(), receivedBy: input.receivedBy, deliveryNote: input.note } });
  if (done.count !== 1) {
    const ch = await db().deliveryChallan.findFirst({ where: { id, ...branchScope(req) }, select: { number: true, status: true } });
    if (!ch) throw notFound('Challan');
    if (ch.status === 'dispatched') throw billIsVoid(ch);
    throw new AppError('INVALID_STATE', ch.status === 'prepared' ? 'Dispatch the challan before marking it delivered' : `This challan is ${ch.status}`);
  }
  const r = (await db().deliveryChallan.findUnique({ where: { id }, include: CHALLAN_INCLUDE }))!;
  await audit(req, { action: 'dispatch.delivered', entity: 'deliveryChallan', entityId: id, summary: `Challan ${r.number} delivered, received by ${input.receivedBy}` });
  res.json(challanOut(r));
});

dispatchRouter.post('/dispatch/:id/cancel', requirePermission('wholesale.dispatch.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Challan');
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Say why').max(300) }), req.body);
  const r = await inTransaction(async (tx) => {
    const done = await tx.deliveryChallan.updateMany({ where: { id, status: { in: ['prepared', 'dispatched'] }, ...branchScope(req) }, data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: input.reason } });
    if (done.count !== 1) throw new AppError('INVALID_STATE', 'Only a challan that has not been delivered can be cancelled');
    const ch = (await tx.deliveryChallan.findUnique({ where: { id }, include: CHALLAN_INCLUDE }))!;
    await tx.salesInvoice.update({ where: { id: ch.invoiceId }, data: { dispatchSeq: { increment: 1 } } });
    const after = await remaining(ch.invoiceId);
    await tx.salesInvoice.update({ where: { id: ch.invoiceId }, data: { dispatchState: stateOf(after.lines) } });
    return challanOut(ch);
  });
  await audit(req, { action: 'dispatch.cancelled', entity: 'deliveryChallan', entityId: id, summary: `Challan ${r.number} cancelled: ${input.reason}` });
  res.json(r);
});

dispatchRouter.get('/print/challans/:id', requirePermission('wholesale.dispatch.view'), async (req: Request, res) => {
  const ch = await db().deliveryChallan.findFirst({ where: { id: idParam(req, 'id', 'Challan'), ...branchScope(req) }, include: CHALLAN_INCLUDE });
  if (!ch) throw notFound('Challan');
  const { seller } = await sellerOf(req, ch.branchId);
  res.json({
    challan: challanOut(ch),
    seller: { name: seller.name, tradeName: seller.tradeName, gstin: seller.gstin, phone: seller.phone, address: seller.address, branchName: seller.branchName },
  });
});
