/** Boutique alterations/tailoring, pharmacy prescription register, electronics warranty lookup. */
import { Router, type Request } from 'express';
import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Customer, Product, SalesInvoice, Serial } from '../../models/business';
import { Alteration, JobCard } from '../../models/industry';
import { ADVANCE_METHODS, advanceLeft, postAdvanceReceipt, postAdvanceRefund, previewWithAdvance, saleWithAdvance } from '../sales/advances.service';

export const retailRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

// 'delivered' is reached only through POST /alterations/:id/deliver, which bills the work.
const ALT_FLOW: Record<string, string[]> = { received: ['in_progress', 'cancelled'], in_progress: ['ready', 'cancelled'], ready: ['in_progress', 'cancelled'], delivered: [], cancelled: [] };
const advanceChoice = z.enum([...ADVANCE_METHODS, 'keep']).default('keep');
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const kindLabel = (a: { kind?: string | null }) => (a.kind === 'stitching' ? 'stitching' : 'alteration');

async function loadAlteration(req: Request, session?: ClientSession) {
  const a = await Alteration.findOne({ _id: idParam(req, 'id', 'Alteration'), ...branchScope(req) }, null, { session }).lean();
  if (!a) throw notFound('Alteration');
  return a;
}
type AltDoc = Awaited<ReturnType<typeof loadAlteration>>;

/** Posts the advance as a customer receipt and records it on the job (idempotent on `key`). */
async function takeAltAdvance(ctx: Ctx, a: AltDoc, input: { amountMinor: number; method: string; reference?: string; key: string }) {
  if (['delivered', 'cancelled'].includes(a.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const posted = await postAdvanceReceipt(ctx, a, kindLabel(a), input);
  if (!posted) return null;
  const r = await Alteration.updateOne({ _id: a._id, status: { $nin: ['delivered', 'cancelled'] }, 'advances.key': { $ne: input.key } }, { $push: { advances: posted.entry }, $inc: { advanceMinor: input.amountMinor } }, { session: ctx.session });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This job changed; reload');
  return posted.receipt;
}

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
  res.json({ items: items.map((a) => ({ ...a, advanceLeftMinor: advanceLeft(a), overdue: Boolean(a.dueDate && a.dueDate < today && ['received', 'in_progress'].includes(a.status)) })), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
});

retailRouter.post('/alterations', requirePermission('retail.alteration.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, customerId: objectId, invoiceId: objectId.optional(), kind: z.enum(['alteration', 'stitching']).default('alteration'),
    items: z.array(z.object({ garment: z.string().trim().min(2).max(60), work: z.string().trim().min(2).max(300), measurements: z.record(z.string().max(30), z.string().max(30)).optional(), chargeMinor: minor.default(0) })).min(1).max(20),
    tailor: optStr(80), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a due date'), note: optStr(500), saveMeasurements: z.boolean().default(true),
    /** Taken at the counter as a customer receipt (cash unless `advanceMethod` says otherwise). */
    advanceMinor: minor.default(0), advanceMethod: z.enum(ADVANCE_METHODS).default('cash'), advanceReference: optStr(80),
  }), req.body);
  if (input.advanceMinor > 0 && !(await ctxFrom(req)).can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Collecting an advance needs billing access', { permission: 'pos.sale.create' });
  const key = req.get('idempotency-key')?.slice(0, 80);
  const c = await Customer.findById(input.customerId).lean();
  if (!c) throw notFound('Customer');
  const inv = input.invoiceId ? await SalesInvoice.findById(input.invoiceId, { number: 1 }).lean() : null;
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  const charge = input.items.reduce((a, i) => a + i.chargeMinor, 0);
  if (input.advanceMinor > charge && charge > 0) throw new AppError('VALIDATION_FAILED', 'Advance is more than the charge', { fields: { advanceMinor: 'Too high' } });
  const alt = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'ALT', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [a] = await Alteration.create([{ number, branchId: input.branchId, customerId: c._id, customer: { name: c.name, phone: c.phone }, invoiceId: inv?._id, invoiceNumber: inv?.number, kind: input.kind, items: input.items, tailor: input.tailor, dueDate: new Date(`${input.dueDate}T18:00:00`), chargeMinor: charge, advanceMinor: 0, note: input.note, history: [{ status: 'received', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId }], { session });
    if (input.advanceMinor > 0) await takeAltAdvance(ctx, (await Alteration.findById(a!._id, null, { session }).lean())!, { amountMinor: input.advanceMinor, method: input.advanceMethod, reference: input.advanceReference, key: `intake:${key ?? a!._id}` });
    if (input.saveMeasurements) {
      const merged = Object.assign({}, ...input.items.map((i) => i.measurements ?? {}));
      if (Object.keys(merged).length) await Customer.updateOne({ _id: c._id }, { $set: Object.fromEntries(Object.entries(merged).map(([k, v]) => [`measurements.${k.replace(/[.$]/g, '')}`, v])) }, { session });
    }
    return (await Alteration.findById(a!._id, null, { session }).lean())!;
  });
  await audit(req, { action: 'alteration.created', entity: 'alteration', entityId: alt._id, summary: `${input.kind === 'stitching' ? 'Stitching' : 'Alteration'} ${alt.number} for ${c.name}, due ${input.dueDate}${input.advanceMinor ? `, advance ${rupees(input.advanceMinor)}` : ''}` });
  res.status(201).json(alt);
});

/** Takes (more) advance on an open alteration or stitching job. */
retailRouter.post('/alterations/:id/advances', requirePermission('retail.alteration.view'), async (req, res) => {
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(ADVANCE_METHODS), reference: optStr(80) }), req.body);
  const a0 = await loadAlteration(req);
  const key = req.get('idempotency-key')?.slice(0, 80) ?? String(new Types.ObjectId());
  const rc = await inTransaction(async (session) => takeAltAdvance(await ctxFrom(req, session), await loadAlteration(req, session), { ...input, key }));
  if (rc) await audit(req, { action: 'alteration.advance', entity: 'alteration', entityId: a0._id, summary: `Advance ${rc.number} of ${rupees(input.amountMinor)} (${input.method}) for ${a0.number}` });
  res.status(201).json(await loadAlteration(req));
});

/** Moves the work along. Cancelling needs a reason; any unused advance is refunded (`pos.sale.refund`) or kept on account. */
retailRouter.post('/alterations/:id/status', requirePermission('retail.alteration.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Alteration');
  const { status, note, advance } = parse(z.object({ status: z.enum(['in_progress', 'ready', 'cancelled']), note: optStr(200), advance: advanceChoice }), req.body);
  const a = await loadAlteration(req);
  if (!ALT_FLOW[a.status]?.includes(status)) throw new AppError('INVALID_STATE', `Cannot move from ${a.status.replace('_', ' ')} to ${status.replace('_', ' ')}`);
  if (status === 'cancelled' && (!note || note.length < 3)) throw new AppError('VALIDATION_FAILED', 'Give the reason for cancelling', { fields: { note: 'Required' } });
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const set: Record<string, unknown> = { status };
    const inc: Record<string, number> = {};
    const push: Record<string, unknown> = { history: { status, at: new Date(), by: req.auth!.userName, note } };
    const left = status === 'cancelled' ? advanceLeft(a) : 0;
    if (status === 'cancelled') set.cancelReason = note;
    if (left > 0 && advance === 'keep') inc.advanceKeptMinor = left;
    if (left > 0 && advance !== 'keep') {
      push.advanceRefunds = await postAdvanceRefund(ctx, a, kindLabel(a), { amountMinor: left, method: advance, key: 'cancel', note: `Cancelled: ${note}` });
      inc.advanceRefundedMinor = left;
    }
    const x = await Alteration.findOneAndUpdate({ _id: id, status: a.status }, { $set: set, $push: push, ...(Object.keys(inc).length ? { $inc: inc } : {}) }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('CONFLICT', 'This job changed; reload');
    return x;
  });
  const left = status === 'cancelled' ? advanceLeft(a) : 0;
  await audit(req, { action: status === 'cancelled' ? 'alteration.cancelled' : 'alteration.status', entity: 'alteration', entityId: id, summary: `${a.number} → ${status.replace('_', ' ')}${note ? `: ${note}` : ''}${left ? `; advance ${rupees(left)} ${advance === 'keep' ? 'kept on account' : `refunded by ${advance}`}` : ''}` });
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
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), billDiscountMinor: minor.optional(), preview: z.boolean().optional(), excessAdvance: advanceChoice }), req.body);
  const a = await loadAlteration(req);
  if (a.status !== 'ready' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the work ready before delivering');
  const charged = a.items.filter((i) => (i.chargeMinor ?? 0) > 0);
  const productId = charged.length ? String(await alterationService()) : '';
  const lines = charged.map((i) => ({ productId, qtyMilli: 1000, unitPriceMinor: i.chargeMinor!, name: `${i.garment} — ${i.work}`.slice(0, 120) }));
  const base = { branchId: String(a.branchId), customerId: a.customerId ? String(a.customerId) : undefined, lines, billDiscountMinor: input.billDiscountMinor };
  if (input.preview) {
    const left = advanceLeft(a);
    res.json(lines.length ? await previewWithAdvance(await ctxFrom(req), a, base) : { totalMinor: 0, lines: [], advanceMinor: left, applyMinor: 0, dueMinor: 0, excessAdvanceMinor: left });
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const sale = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const fresh = await loadAlteration(req, session);
    if (fresh.status !== 'ready') throw new AppError('INVALID_STATE', 'Mark the work ready before delivering');
    const billed = lines.length
      ? await saleWithAdvance(ctx, fresh, { ...base, payments: input.payments, notes: `${a.kind === 'stitching' ? 'Stitching' : 'Alteration'} ${a.number}`, idempotencyKey: key, source: { kind: 'alteration', id: a._id, number: a.number }, trustedPrices: true })
      : null;
    const inv = billed?.invoice ?? null;
    const apply = billed?.plan.apply ?? 0;
    const excess = advanceLeft(fresh) - apply;
    const inc: Record<string, number> = { advanceAppliedMinor: apply };
    const push: Record<string, unknown> = { history: { status: 'delivered', at: new Date(), by: req.auth!.userName, note: inv ? `Invoice ${inv.number}${apply ? ` · advance ${rupees(apply)} adjusted` : ''}` : 'No charge' } };
    if (excess > 0 && input.excessAdvance === 'keep') inc.advanceKeptMinor = excess;
    if (excess > 0 && input.excessAdvance !== 'keep') {
      push.advanceRefunds = await postAdvanceRefund(ctx, fresh, kindLabel(fresh), { amountMinor: excess, method: input.excessAdvance, key: 'deliver', note: 'Advance beyond the bill refunded at delivery' });
      inc.advanceRefundedMinor = excess;
    }
    const done = await Alteration.updateOne({ _id: id, status: 'ready' }, {
      $set: { status: 'delivered', ...(inv ? { billInvoiceId: inv._id, billInvoiceNumber: inv.number } : {}) }, $inc: inc, $push: push,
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
