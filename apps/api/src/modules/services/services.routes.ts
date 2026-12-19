import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Customer, Product, SalesInvoice, Serial } from '../../models/business';
import { Appointment, Employee, JobCard } from '../../models/industry';
import { createSale, quoteSale } from '../sales/sales.service';
import { afterWorkshopDelivery, chargeableEstimate, warrantyNote, workshopInvoiceLines, workshopStatusGuard } from '../automobile/workshop.service';

export const servicesRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

async function resolveCustomer(input: { customerId?: string; customer?: { name?: string; phone?: string } }) {
  if (input.customerId) {
    const c = await Customer.findById(input.customerId).lean();
    if (!c) throw notFound('Customer');
    return { id: c._id, name: c.name, phone: c.phone ?? undefined };
  }
  if (input.customer?.phone) {
    const c = await Customer.findOne({ phone: input.customer.phone }).lean();
    if (c) return { id: c._id, name: c.name, phone: c.phone ?? undefined };
    if (!input.customer.name) throw new AppError('VALIDATION_FAILED', 'Enter the customer name', { fields: { 'customer.name': 'Required' } });
    const [n] = await Customer.create([{ name: input.customer.name, phone: input.customer.phone }]);
    return { id: n!._id, name: n!.name, phone: n!.phone ?? undefined };
  }
  if (input.customer?.name) return { id: undefined, name: input.customer.name, phone: undefined };
  throw new AppError('VALIDATION_FAILED', 'Choose or enter a customer', { fields: { customer: 'Required' } });
}

// ---------------------------------------------------------------- job cards

const JOB_FLOW: Record<string, string[]> = {
  open: ['diagnosed', 'in_progress', 'cancelled'], diagnosed: ['awaiting_parts', 'in_progress', 'cancelled'], awaiting_parts: ['in_progress', 'cancelled'],
  in_progress: ['awaiting_parts', 'ready'], ready: ['in_progress', 'delivered'], delivered: [], cancelled: [],
};

const partSchema = z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor.optional() });
const labourSchema = z.object({ productId: objectId.optional(), name: z.string().trim().min(2).max(80), hoursMilli: qtyMilli.default(1000), unitPriceMinor: minor });

async function priceParts(parts: z.infer<typeof partSchema>[]) {
  const products = new Map((await Product.find({ _id: { $in: parts.map((p) => p.productId) } }).lean()).map((p) => [String(p._id), p]));
  return parts.map((p) => {
    const prod = products.get(p.productId);
    if (!prod) throw notFound('Part');
    return { productId: prod._id, name: prod.name, qtyMilli: p.qtyMilli, unitPriceMinor: p.unitPriceMinor ?? prod.salePriceMinor ?? 0 };
  });
}
// Lines marked as a warranty claim (workshop jobs) are not charged.
const estimate = (parts: { qtyMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null }[], labour: { hoursMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null }[]) => chargeableEstimate(parts, labour);

servicesRouter.get('/jobs', requirePermission('services.job.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['number', 'customer.name', 'customer.phone', 'asset.serialNo', 'asset.registrationNo', 'asset.model']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (typeof req.query.technician === 'string' && req.query.technician) filter.technician = req.query.technician;
  const [items, total, counts] = await Promise.all([
    JobCard.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    JobCard.countDocuments(filter),
    JobCard.aggregate([{ $match: { ...branchScope(req) } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const now = Date.now();
  res.json({ items: items.map((j) => ({ ...j, overdue: Boolean(j.promisedAt && +j.promisedAt < now && !['delivered', 'cancelled', 'ready'].includes(j.status)) })), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
});

servicesRouter.get('/jobs/:id', requirePermission('services.job.view'), async (req, res) => {
  const j = await JobCard.findOne({ _id: idParam(req, 'id', 'Job card'), ...branchScope(req) }).lean();
  if (!j) throw notFound('Job card');
  const history = j.asset?.serialNo || j.asset?.registrationNo ? await JobCard.find({ _id: { $ne: j._id }, $or: [j.asset?.serialNo ? { 'asset.serialNo': j.asset.serialNo } : null, j.asset?.registrationNo ? { 'asset.registrationNo': j.asset.registrationNo } : null].filter(Boolean) as object[] }, { number: 1, createdAt: 1, complaint: 1, status: 1, invoiceNumber: 1 }).sort({ createdAt: -1 }).limit(20).lean() : [];
  res.json({ job: j, history });
});

servicesRouter.post('/jobs', requirePermission('services.job.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, customerId: objectId.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
    asset: z.object({ kind: optStr(40), brand: optStr(60), model: optStr(80), serialNo: optStr(60), registrationNo: optStr(20), notes: optStr(300) }).prefault({}),
    complaint: z.string().trim().min(3, 'Describe the problem').max(1000), technician: optStr(80), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    promisedAt: z.string().optional(), slaHours: z.number().int().min(1).max(2000).optional(), advanceMinor: minor.default(0),
    parts: z.array(partSchema).max(100).default([]), labour: z.array(labourSchema).max(50).default([]),
  }), req.body);
  const customer = await resolveCustomer(input);
  const parts = await priceParts(input.parts);
  // Warranty: a serial sold by us with warranty still running.
  const serial = input.asset.serialNo ? await Serial.findOne({ serialNo: input.asset.serialNo.toUpperCase() }).lean() : null;
  const warranty = Boolean(serial?.warrantyUntil && serial.warrantyUntil > new Date());
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  const promised = input.promisedAt ? new Date(input.promisedAt) : input.slaHours ? new Date(Date.now() + input.slaHours * 3600_000) : undefined;
  const j = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'JOB', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await JobCard.create([{
      number, branchId: input.branchId, customerId: customer.id, customer: { name: customer.name, phone: customer.phone }, asset: { ...input.asset, serialNo: input.asset.serialNo?.toUpperCase(), registrationNo: input.asset.registrationNo?.toUpperCase() },
      complaint: input.complaint, technician: input.technician, priority: input.priority, promisedAt: promised, slaHours: input.slaHours, parts, labour: input.labour,
      estimateMinor: estimate(parts, input.labour), advanceMinor: input.advanceMinor, warranty, history: [{ status: 'open', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId,
    }], { session });
    return x!;
  });
  await audit(req, { action: 'job.created', entity: 'jobCard', entityId: j._id, summary: `Job card ${j.number} for ${customer.name}` });
  res.status(201).json(j);
});

servicesRouter.patch('/jobs/:id', requirePermission('services.job.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Job card');
  const input = parse(z.object({
    diagnosis: optStr(1000), technician: optStr(80), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), promisedAt: z.string().optional(),
    parts: z.array(partSchema).max(100).optional(), labour: z.array(labourSchema).max(50).optional(),
  }), req.body);
  const j = await JobCard.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!j) throw notFound('Job card');
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  if (j.vehicleId && (input.parts || input.labour)) throw new AppError('INVALID_STATE', 'Edit parts and labour of a workshop job from the workshop screen, so the estimate approval stays valid');
  const set: Record<string, unknown> = { ...input };
  if (input.parts) set.parts = await priceParts(input.parts);
  if (input.promisedAt) set.promisedAt = new Date(input.promisedAt);
  set.estimateMinor = estimate((set.parts as typeof j.parts) ?? j.parts, input.labour ?? j.labour);
  const out = await JobCard.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: 'after' }).lean();
  res.json(out);
});

servicesRouter.post('/jobs/:id/status', requirePermission('services.job.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Job card');
  const { status, note } = parse(z.object({ status: z.enum(['diagnosed', 'awaiting_parts', 'in_progress', 'ready', 'cancelled']), note: optStr(300) }), req.body);
  const j = await JobCard.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!j) throw notFound('Job card');
  if (!JOB_FLOW[j.status]?.includes(status)) throw new AppError('INVALID_STATE', `A ${j.status.replace('_', ' ')} job cannot move to ${status.replace('_', ' ')}`);
  workshopStatusGuard(j, status);
  const out = await JobCard.findOneAndUpdate({ _id: id, status: j.status }, { $set: { status }, $push: { history: { status, at: new Date(), by: req.auth!.userName, note } } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  await audit(req, { action: 'job.status', entity: 'jobCard', entityId: id, summary: `${j.number} → ${status.replace('_', ' ')}` });
  res.json(out);
});

/** Delivers the job: invoices parts (stock out) and labour, applies the advance, closes the job. Warranty jobs bill parts at zero. */
servicesRouter.post('/jobs/:id/deliver', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Job card');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), billDiscountMinor: minor.optional(), preview: z.boolean().optional() }), req.body);
  const j = await JobCard.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!j) throw notFound('Job card');
  // A retried delivery (same idempotency key) returns the invoice the first attempt created.
  const retryKey = req.get('idempotency-key')?.slice(0, 80);
  const prior = retryKey && !input.preview && j.invoiceId ? await SalesInvoice.findOne({ _id: j.invoiceId, idempotencyKey: retryKey }).lean() : null;
  if (prior) {
    res.status(201).json(prior);
    return;
  }
  if (j.status !== 'ready' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the job ready before delivering');
  const labourProducts = await Product.find({ _id: { $in: j.labour.map((l) => l.productId).filter(Boolean) } }).lean();
  let labourFallback: { _id: Types.ObjectId } | null = labourProducts[0] ?? (await Product.findOne({ kind: 'service', status: 'active' }, { _id: 1 }).lean());
  if (!labourFallback && j.labour.length) {
    const [p] = await Product.create([{ name: 'Labour charges', sku: 'SRV-LABOUR', kind: 'service', unit: 'hr', taxRate: 1800, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: '998714' }]);
    labourFallback = { _id: p!._id };
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const jobLines = j.vehicleId ? workshopInvoiceLines(j, String(labourFallback?._id ?? '')) : [
    ...j.parts.map((p) => ({ productId: String(p.productId), qtyMilli: p.qtyMilli!, unitPriceMinor: j.warranty ? 0 : p.unitPriceMinor ?? 0 })),
    ...j.labour.map((l) => ({ productId: String(l.productId ?? labourFallback?._id ?? ''), qtyMilli: l.hoursMilli!, unitPriceMinor: l.unitPriceMinor ?? 0, name: l.name ?? undefined })),
  ];
  if (input.preview) {
    res.json({ ...(await quoteSale(await ctxFrom(req), { branchId: String(j.branchId), customerId: j.customerId ? String(j.customerId) : undefined, lines: jobLines, billDiscountMinor: input.billDiscountMinor })), advanceMinor: j.advanceMinor ?? 0 });
    return;
  }
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const lines = jobLines;
    if (!lines.length) throw new AppError('VALIDATION_FAILED', 'Add parts or labour before delivering');
    const payments = [...input.payments];
    const sale = await createSale(ctx, {
      branchId: String(j.branchId), customerId: j.customerId ? String(j.customerId) : undefined, lines, payments, billDiscountMinor: input.billDiscountMinor,
      notes: [`Job ${j.number}${j.asset?.registrationNo ? ` · ${j.asset.registrationNo}` : ''}${j.asset?.model ? ` · ${j.asset.model}` : ''}${j.odometerKm ? ` · ${j.odometerKm.toLocaleString('en-IN')} km` : ''}`, j.insurance?.claimNo ? `Insurance claim ${j.insurance.claimNo}${j.insurance.insurer ? ` (${j.insurance.insurer})` : ''}` : '', j.vehicleId ? warrantyNote(j) : ''].filter(Boolean).join('\n'),
      idempotencyKey: key, source: { kind: 'job_card', id: j._id, number: j.number }, trustedPrices: true,
    });
    await JobCard.updateOne({ _id: id, status: 'ready' }, { $set: { status: 'delivered', invoiceId: sale._id, invoiceNumber: sale.number }, $push: { history: { status: 'delivered', at: new Date(), by: req.auth!.userName, note: `Invoice ${sale.number}` } } }, { session });
    await afterWorkshopDelivery(session, j);
    return sale;
  });
  await audit(req, { action: 'job.delivered', entity: 'jobCard', entityId: id, summary: `${j.number} delivered with invoice ${inv.number}` });
  res.status(201).json(inv);
});

// ---------------------------------------------------------------- appointments

servicesRouter.get('/appointments', requirePermission('services.appointment.view'), async (req, res) => {
  const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : new Date().toISOString().slice(0, 10);
  const days = Math.min(Number(req.query.days) || 1, 31);
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from.getTime() + days * 86_400_000);
  const [items, staff] = await Promise.all([
    Appointment.find({ ...branchScope(req), start: { $gte: from, $lt: to } }).sort({ start: 1 }).lean(),
    Employee.find({ status: 'active' }, { name: 1, designation: 1, department: 1 }).sort({ name: 1 }).lean(),
  ]);
  res.json({ items, staff, from, to });
});

servicesRouter.post('/appointments', requirePermission('services.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, customerId: objectId.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(), serviceIds: z.array(objectId).min(1, 'Choose a service').max(10), staffId: objectId.optional(), start: z.string().min(10), note: optStr(300) }), req.body);
  const customer = await resolveCustomer(input);
  const services = await Product.find({ _id: { $in: input.serviceIds }, kind: 'service' }).lean();
  if (services.length !== input.serviceIds.length) throw new AppError('VALIDATION_FAILED', 'Choose services from the service catalogue');
  const mins = (s: { attributes?: unknown }) => Number((s.attributes as Record<string, string> | undefined)?.minutes) || 30;
  const minutes = services.reduce((a, s) => a + mins(s), 0);
  const start = new Date(input.start);
  if (isNaN(+start)) throw new AppError('VALIDATION_FAILED', 'Choose a valid time', { fields: { start: 'Invalid' } });
  const end = new Date(start.getTime() + minutes * 60_000);
  let staffName: string | undefined;
  if (input.staffId) {
    const e = await Employee.findById(input.staffId, { name: 1 }).lean();
    if (!e) throw notFound('Staff member');
    staffName = e.name;
    const clash = await Appointment.findOne({ staffId: e._id, status: { $in: ['booked', 'confirmed', 'arrived'] }, start: { $lt: end }, end: { $gt: start } }).lean();
    if (clash) throw new AppError('CONFLICT', `${e.name} already has an appointment from ${clash.start.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`);
  }
  const [a] = await Appointment.create([{ branchId: input.branchId, customerId: customer.id, customer: { name: customer.name, phone: customer.phone }, serviceIds: input.serviceIds, services: services.map((s) => ({ productId: s._id, name: s.name, minutes: mins(s), priceMinor: s.salePriceMinor })), staffId: input.staffId, staffName, start, end, note: input.note }]);
  res.status(201).json(a);
});

servicesRouter.post('/appointments/:id/status', requirePermission('services.appointment.edit'), async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['confirmed', 'arrived', 'completed', 'cancelled', 'no_show']) }), req.body);
  const a = await Appointment.findOneAndUpdate({ _id: idParam(req, 'id', 'Appointment'), ...branchScope(req), status: { $nin: ['completed', 'cancelled', 'no_show'] } }, { $set: { status } }, { returnDocument: 'after' }).lean();
  if (!a) throw new AppError('INVALID_STATE', 'This appointment is closed');
  res.json(a);
});

/** Bills a completed appointment's services (with optional staff commission attribution). */
servicesRouter.post('/appointments/:id/bill', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Appointment');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), extraProductIds: z.array(z.object({ productId: objectId, qtyMilli })).max(30).default([]), preview: z.boolean().optional() }), req.body);
  const a = await Appointment.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!a) throw notFound('Appointment');
  if (a.invoiceId) throw new AppError('INVALID_STATE', 'Already billed');
  if (['cancelled', 'no_show'].includes(a.status)) throw new AppError('INVALID_STATE', 'This appointment was not attended');
  if (input.preview) {
    res.json(await quoteSale(await ctxFrom(req), { branchId: String(a.branchId), customerId: a.customerId ? String(a.customerId) : undefined, lines: [...a.services.map((s) => ({ productId: String(s.productId), qtyMilli: 1000 })), ...input.extraProductIds] }));
    return;
  }
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const sale = await createSale(ctx, {
      branchId: String(a.branchId), customerId: a.customerId ? String(a.customerId) : undefined,
      lines: [...a.services.map((s) => ({ productId: String(s.productId), qtyMilli: 1000, staffId: a.staffId ? String(a.staffId) : undefined })), ...input.extraProductIds],
      payments: input.payments, source: { kind: 'appointment', id: a._id }, notes: a.staffName ? `Served by ${a.staffName}` : undefined, idempotencyKey: req.get('idempotency-key')?.slice(0, 80),
    });
    await Appointment.updateOne({ _id: id }, { $set: { status: 'completed', invoiceId: sale._id } }, { session });
    return sale;
  });
  res.status(201).json(inv);
});

/** Staff commission from invoice lines attributed to a staff member (salon, spa, sales staff). */
servicesRouter.get('/commissions', requirePermission('pos.report.view'), async (req, res) => {
  const now = new Date();
  const from = typeof req.query.from === 'string' ? new Date(`${req.query.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = typeof req.query.to === 'string' ? new Date(`${req.query.to}T23:59:59.999`) : now;
  const rows = await SalesInvoice.aggregate([
    { $match: { ...branchScope(req), date: { $gte: from, $lte: to }, status: { $ne: 'void' } } }, { $unwind: '$lines' }, { $match: { 'lines.staffId': { $ne: null } } },
    { $group: { _id: '$lines.staffId', taxable: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$lines.taxableMinor', -1] }, '$lines.taxableMinor'] } }, services: { $sum: 1 } } },
  ]);
  const staff = new Map((await Employee.find({ _id: { $in: rows.map((r) => r._id) } }, { name: 1, commissionRate: 1 }).lean()).map((e) => [String(e._id), e]));
  res.json({ items: rows.map((r) => { const e = staff.get(String(r._id)); return { staffId: r._id, name: e?.name ?? '—', services: r.services, salesMinor: r.taxable, rate: e?.commissionRate ?? 0, commissionMinor: Math.round((r.taxable * (e?.commissionRate ?? 0)) / 10_000) }; }), from, to });
});

void Types;
