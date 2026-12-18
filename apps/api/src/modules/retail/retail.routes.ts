/** Boutique alterations/tailoring, pharmacy prescription register, electronics warranty lookup. */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Customer, Product, SalesInvoice, Serial } from '../../models/business';
import { Alteration, JobCard } from '../../models/industry';
import { createSale, quoteSale } from '../sales/sales.service';

export const retailRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

// 'delivered' is reached only through POST /alterations/:id/deliver, which bills the work.
const ALT_FLOW: Record<string, string[]> = { received: ['in_progress', 'cancelled'], in_progress: ['ready', 'cancelled'], ready: ['in_progress'], delivered: [], cancelled: [] };

retailRouter.get('/alterations', requirePermission('retail.alteration.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['number', 'customer.name', 'customer.phone', 'invoiceNumber']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const [items, total, counts] = await Promise.all([
    Alteration.find(filter).sort({ dueDate: 1 }).skip(skip).limit(limit).lean(),
    Alteration.countDocuments(filter),
    Alteration.aggregate([{ $match: branchScope(req) }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const today = new Date(new Date().toDateString());
  res.json({ items: items.map((a) => ({ ...a, overdue: Boolean(a.dueDate && a.dueDate < today && ['received', 'in_progress'].includes(a.status)) })), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
});

retailRouter.post('/alterations', requirePermission('retail.alteration.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, customerId: objectId, invoiceId: objectId.optional(), kind: z.enum(['alteration', 'stitching']).default('alteration'),
    items: z.array(z.object({ garment: z.string().trim().min(2).max(60), work: z.string().trim().min(2).max(300), measurements: z.record(z.string().max(30), z.string().max(30)).optional(), chargeMinor: minor.default(0) })).min(1).max(20),
    tailor: optStr(80), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a due date'), advanceMinor: minor.default(0), note: optStr(500), saveMeasurements: z.boolean().default(true),
  }), req.body);
  const c = await Customer.findById(input.customerId).lean();
  if (!c) throw notFound('Customer');
  const inv = input.invoiceId ? await SalesInvoice.findById(input.invoiceId, { number: 1 }).lean() : null;
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  const charge = input.items.reduce((a, i) => a + i.chargeMinor, 0);
  if (input.advanceMinor > charge && charge > 0) throw new AppError('VALIDATION_FAILED', 'Advance is more than the charge', { fields: { advanceMinor: 'Too high' } });
  const alt = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'ALT', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [a] = await Alteration.create([{ number, branchId: input.branchId, customerId: c._id, customer: { name: c.name, phone: c.phone }, invoiceId: inv?._id, invoiceNumber: inv?.number, kind: input.kind, items: input.items, tailor: input.tailor, dueDate: new Date(`${input.dueDate}T18:00:00`), chargeMinor: charge, advanceMinor: input.advanceMinor, note: input.note, history: [{ status: 'received', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId }], { session });
    if (input.saveMeasurements) {
      const merged = Object.assign({}, ...input.items.map((i) => i.measurements ?? {}));
      if (Object.keys(merged).length) await Customer.updateOne({ _id: c._id }, { $set: Object.fromEntries(Object.entries(merged).map(([k, v]) => [`measurements.${k.replace(/[.$]/g, '')}`, v])) }, { session });
    }
    return a!;
  });
  await audit(req, { action: 'alteration.created', entity: 'alteration', entityId: alt._id, summary: `${input.kind === 'stitching' ? 'Stitching' : 'Alteration'} ${alt.number} for ${c.name}, due ${input.dueDate}` });
  res.status(201).json(alt);
});

retailRouter.post('/alterations/:id/status', requirePermission('retail.alteration.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Alteration');
  const { status, note } = parse(z.object({ status: z.enum(['in_progress', 'ready', 'cancelled']), note: optStr(200) }), req.body);
  const a = await Alteration.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!a) throw notFound('Alteration');
  if (!ALT_FLOW[a.status]?.includes(status)) throw new AppError('INVALID_STATE', `Cannot move from ${a.status.replace('_', ' ')} to ${status.replace('_', ' ')}`);
  const out = await Alteration.findOneAndUpdate({ _id: id, status: a.status }, { $set: { status }, $push: { history: { status, at: new Date(), by: req.auth!.userName, ...(note ? {} : {}) } } }, { returnDocument: 'after' }).lean();
  await audit(req, { action: 'alteration.status', entity: 'alteration', entityId: id, summary: `${a.number} → ${status.replace('_', ' ')}${note ? `: ${note}` : ''}` });
  res.json(out);
});

/** The service line alteration work is billed on. Created once per organisation; its GST rate and SAC are editable in Products. */
async function alterationService() {
  const found = await Product.findOne({ sku: 'SRV-ALTER' }, { _id: 1 }).lean();
  if (found) return found._id;
  const [p] = await Product.create([{ name: 'Alteration & tailoring charges', sku: 'SRV-ALTER', kind: 'service', unit: 'pcs', taxRate: 500, priceIncludesTax: true, trackInventory: false, tracking: 'none', hsn: '998821' }]);
  return p!._id;
}

/**
 * Hands the garment over and bills the work as a GST invoice (charges are customer-facing, GST-inclusive amounts).
 * `preview: true` returns the exact amount without creating anything. Work with no charge is delivered without a bill.
 */
retailRouter.post('/alterations/:id/deliver', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Alteration');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), billDiscountMinor: minor.optional(), preview: z.boolean().optional() }), req.body);
  const a = await Alteration.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!a) throw notFound('Alteration');
  if (a.status !== 'ready' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the work ready before delivering');
  const charged = a.items.filter((i) => (i.chargeMinor ?? 0) > 0);
  const productId = charged.length ? String(await alterationService()) : '';
  const lines = charged.map((i) => ({ productId, qtyMilli: 1000, unitPriceMinor: i.chargeMinor!, name: `${i.garment} — ${i.work}`.slice(0, 120) }));
  const base = { branchId: String(a.branchId), customerId: a.customerId ? String(a.customerId) : undefined, lines, billDiscountMinor: input.billDiscountMinor };
  if (input.preview) {
    res.json(lines.length ? { ...(await quoteSale(await ctxFrom(req), base)), advanceMinor: a.advanceMinor ?? 0 } : { totalMinor: 0, lines: [], advanceMinor: a.advanceMinor ?? 0 });
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const sale = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const inv = lines.length
      ? await createSale(ctx, { ...base, payments: input.payments, notes: `${a.kind === 'stitching' ? 'Stitching' : 'Alteration'} ${a.number}`, idempotencyKey: key, source: { kind: 'alteration', id: a._id, number: a.number }, trustedPrices: true })
      : null;
    const done = await Alteration.updateOne({ _id: id, status: 'ready' }, {
      $set: { status: 'delivered', ...(inv ? { billInvoiceId: inv._id, billInvoiceNumber: inv.number } : {}) },
      $push: { history: { status: 'delivered', at: new Date(), by: req.auth!.userName } },
    }, { session });
    if (!done.modifiedCount) throw new AppError('CONFLICT', 'This job changed; reload');
    return inv;
  });
  await audit(req, { action: 'alteration.delivered', entity: 'alteration', entityId: id, summary: `${a.number} delivered${sale ? ` with invoice ${sale.number}` : ' (no charge)'}` });
  res.status(201).json(sale ?? { number: null });
});

// ---------------------------------------------------------------- pharmacy

retailRouter.get('/pharmacy/prescriptions', requirePermission('pharmacy.prescription.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter = { ...branchScope(req), ...dateRange(req), kind: 'invoice', 'prescription.rxNo': { $exists: true, $ne: null }, ...search(req, ['number', 'prescription.rxNo', 'prescription.doctorName', 'prescription.patientName', 'customer.name']) };
  const [items, total] = await Promise.all([
    SalesInvoice.find(filter, { number: 1, date: 1, customer: 1, prescription: 1, status: 1, totalMinor: 1, 'lines.name': 1, 'lines.qtyMilli': 1, 'lines.batches': 1, 'lines.productId': 1, createdByName: 1 }).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    SalesInvoice.countDocuments(filter),
  ]);
  const scheduled = new Map((await Product.find({ _id: { $in: items.flatMap((i) => i.lines.map((l) => l.productId)) } }, { 'drug.schedule': 1 }).lean()).map((x) => [String(x._id), x.drug?.schedule]));
  res.json({ items: items.map((i) => ({ ...i, lines: i.lines.map((l) => ({ ...l, schedule: scheduled.get(String(l.productId)) })) })), total, page: p, limit });
});

retailRouter.get('/pharmacy/substitutes/:productId', requirePermission('catalog.product.view'), async (req, res) => {
  const p = await Product.findById(idParam(req, 'productId', 'Product')).lean();
  if (!p?.drug?.genericName) { res.json({ items: [] }); return; }
  const items = await Product.find({ _id: { $ne: p._id }, status: 'active', 'drug.genericName': p.drug.genericName }, { name: 1, salePriceMinor: 1, mrpMinor: 1, 'drug.manufacturer': 1 }).limit(20).lean();
  res.json({ generic: p.drug.genericName, items });
});

// ---------------------------------------------------------------- electronics warranty

retailRouter.get('/warranty/:serialNo', requirePermission('electronics.warranty.view'), async (req, res) => {
  const serialNo = String(req.params.serialNo).trim().toUpperCase();
  const s = await Serial.findOne({ serialNo }).lean();
  if (!s) throw notFound(`Serial ${serialNo}`);
  const [product, invoice, jobs] = await Promise.all([
    Product.findById(s.productId, { name: 1, sku: 1, brand: 1, warrantyMonths: 1 }).lean(),
    s.sale?.invoiceId ? SalesInvoice.findById(s.sale.invoiceId, { number: 1, date: 1, customer: 1, totalMinor: 1 }).lean() : null,
    JobCard.find({ 'asset.serialNo': serialNo }, { number: 1, createdAt: 1, complaint: 1, status: 1, warranty: 1, invoiceNumber: 1 }).sort({ createdAt: -1 }).lean(),
  ]);
  const until = s.warrantyUntil;
  res.json({ serial: s, product, invoice, jobs, warranty: { until, active: Boolean(until && until > new Date()), daysLeft: until ? Math.ceil((+until - Date.now()) / 86_400_000) : null } });
});
