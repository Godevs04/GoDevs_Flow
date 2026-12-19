/**
 * Salon & spa: the service menu (durations, commission rates), a stylist calendar on the shared
 * appointment book with no overlapping bookings per stylist, prepaid packages with session
 * redemption, memberships with a billing discount, visit checkout through the shared sales service
 * (services plus retail products with stock), commissions from real invoices, and client history.
 */
import { Router, type Request } from 'express';
import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, page } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Customer, Product, SalesInvoice } from '../../models/business';
import { Appointment, Employee } from '../../models/industry';
import { SalonClientProfile, SalonMembership, SalonMembershipPlan, SalonPackage, SalonPackagePlan, SalonServiceConfig } from '../../models/salon';
import { createSale, quoteSale, type SaleLineInput } from '../sales/sales.service';

export const salonRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const GST = z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800)], { message: 'Choose a GST rate' });
const SAC = z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4 to 8 digit SAC');
const PAYMENTS = z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]);
const minutesOf = (p: { attributes?: unknown }) => {
  const a = p.attributes instanceof Map ? Object.fromEntries(p.attributes) : (p.attributes as Record<string, string> | undefined);
  return Number(a?.minutes) || 30;
};
const isMenuService = { kind: 'service', status: 'active', 'attributes.salonType': { $exists: false }, 'attributes.clinicType': { $exists: false } };

async function resolveCustomer(session: ClientSession | undefined, input: { customerId?: string; customer?: { name?: string; phone?: string } }) {
  if (input.customerId) {
    const c = await Customer.findById(input.customerId, null, { session }).lean();
    if (!c) throw notFound('Customer');
    return c;
  }
  if (input.customer?.phone) {
    const c = await Customer.findOne({ phone: input.customer.phone }, null, { session }).lean();
    if (c) return c;
    if (!input.customer.name) throw new AppError('VALIDATION_FAILED', 'Enter the client name', { fields: { 'customer.name': 'Required' } });
    const [n] = await Customer.create([{ name: input.customer.name, phone: input.customer.phone }], { session });
    return n!.toObject();
  }
  throw new AppError('VALIDATION_FAILED', 'Choose the client or enter their name and phone', { fields: { customer: 'Required' } });
}

// ---------------------------------------------------------------- service menu

salonRouter.get('/salon/services', requireAnyPermission(['salon.service.view', 'services.appointment.view']), async (_req, res) => {
  const items = await Product.find(isMenuService, { name: 1, sku: 1, salePriceMinor: 1, taxRate: 1, hsn: 1, attributes: 1, categoryId: 1 }).sort({ name: 1 }).limit(500).lean();
  const cfg = new Map((await SalonServiceConfig.find({ productId: { $in: items.map((i) => i._id) } }).lean()).map((c) => [String(c.productId), c.commissionRate ?? 0]));
  res.json({ items: items.map((p) => ({ ...p, minutes: minutesOf(p), commissionRate: cfg.get(String(p._id)) ?? null })) });
});

salonRouter.post('/salon/services', requirePermission('salon.service.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(120), priceMinor: minor, minutes: z.number().int().min(5).max(600), taxRate: GST.default(1800), sac: SAC.default('999721'), commissionRate: rate.optional(), categoryId: objectId.optional() }), req.body);
  const n = await Product.countDocuments({ sku: /^SAL-/ });
  const p = await inTransaction(async (session) => {
    const [x] = await Product.create([{ name: input.name, sku: `SAL-${String(n + 1).padStart(4, '0')}`, kind: 'service', unit: 'svc', taxRate: input.taxRate, priceIncludesTax: true, salePriceMinor: input.priceMinor, trackInventory: false, tracking: 'none', hsn: input.sac, categoryId: input.categoryId, attributes: { minutes: String(input.minutes) } }], { session });
    if (input.commissionRate != null) await SalonServiceConfig.create([{ productId: x!._id, commissionRate: input.commissionRate }], { session });
    return x!;
  });
  await audit(req, { action: 'salon.service.created', entity: 'product', entityId: p._id, summary: `${input.name} · ${input.minutes} min · ₹${input.priceMinor / 100}` });
  res.status(201).json(p);
});

salonRouter.patch('/salon/services/:id', requirePermission('salon.service.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Service');
  const input = parse(z.object({ priceMinor: minor.optional(), minutes: z.number().int().min(5).max(600).optional(), taxRate: GST.optional(), commissionRate: rate.nullable().optional() }), req.body);
  const p = await Product.findOne({ _id: id, ...isMenuService }).lean();
  if (!p) throw notFound('Service');
  const set: Record<string, unknown> = {};
  if (input.priceMinor != null) set.salePriceMinor = input.priceMinor;
  if (input.minutes != null) set['attributes.minutes'] = String(input.minutes);
  if (input.taxRate != null) set.taxRate = input.taxRate;
  if (Object.keys(set).length) await Product.updateOne({ _id: id }, { $set: set });
  if (input.commissionRate === null) await SalonServiceConfig.deleteOne({ productId: id });
  else if (input.commissionRate != null) await SalonServiceConfig.updateOne({ productId: id }, { $set: { commissionRate: input.commissionRate } }, { upsert: true });
  await audit(req, { action: 'salon.service.updated', entity: 'product', entityId: id, summary: `${p.name}: ${Object.keys(input).join(', ')} updated` });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- stylists & calendar

async function stylists(req: Request) {
  const branch = typeof req.query.branchId === 'string' && Types.ObjectId.isValid(req.query.branchId) ? new Types.ObjectId(req.query.branchId) : undefined;
  return Employee.find({ status: 'active', isCommissionEarner: true, ...(branch ? { $or: [{ branchId: branch }, { branchId: null }] } : {}) }, { name: 1, designation: 1, commissionRate: 1, branchId: 1 }).sort({ name: 1 }).lean();
}

salonRouter.get('/salon/calendar', requirePermission('services.appointment.view'), async (req, res) => {
  const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
  const from = new Date(`${day ?? new Date().toISOString().slice(0, 10)}T00:00:00`);
  const to = new Date(from.getTime() + 86_400_000);
  const [items, staff] = await Promise.all([Appointment.find({ ...branchScope(req), start: { $gte: from, $lt: to } }).sort({ start: 1 }).lean(), stylists(req)]);
  res.json({ items, staff, from, to });
});

/**
 * Books a stylist. The clash check and the insert run in one transaction that also writes the stylist's
 * employee record, so two desks booking the same stylist at once are serialised and cannot overlap.
 */
salonRouter.post('/salon/appointments', requirePermission('services.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, customerId: objectId.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(), serviceIds: z.array(objectId).min(1, 'Choose a service').max(10), staffId: objectId, start: z.string().min(10), note: optStr(300) }), req.body);
  const services = await Product.find({ _id: { $in: input.serviceIds }, kind: 'service' }).lean();
  if (services.length !== new Set(input.serviceIds).size) throw new AppError('VALIDATION_FAILED', 'Choose services from the service menu', { fields: { serviceIds: 'Unknown service' } });
  const ordered = input.serviceIds.map((id) => services.find((s) => String(s._id) === id)!);
  const start = new Date(input.start);
  if (isNaN(+start)) throw new AppError('VALIDATION_FAILED', 'Choose a valid time', { fields: { start: 'Invalid' } });
  const end = new Date(start.getTime() + ordered.reduce((a, s) => a + minutesOf(s), 0) * 60_000);
  const appt = await inTransaction(async (session) => {
    const e = await Employee.findOneAndUpdate({ _id: input.staffId, status: 'active' }, { $set: { updatedAt: new Date() } }, { session, returnDocument: 'after', projection: { name: 1 } }).lean();
    if (!e) throw notFound('Stylist');
    const clash = await Appointment.findOne({ staffId: e._id, status: { $in: ['booked', 'confirmed', 'arrived'] }, start: { $lt: end }, end: { $gt: start } }, null, { session }).lean();
    if (clash) throw new AppError('CONFLICT', `${e.name} is booked from ${clash.start.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} to ${clash.end.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`, { staffId: String(e._id) });
    const c = await resolveCustomer(session, input);
    const [a] = await Appointment.create([{ branchId: input.branchId, customerId: c._id, customer: { name: c.name, phone: c.phone }, serviceIds: ordered.map((s) => s._id), services: ordered.map((s) => ({ productId: s._id, name: s.name, minutes: minutesOf(s), priceMinor: s.salePriceMinor })), staffId: e._id, staffName: e.name, start, end, note: input.note }], { session });
    return a!;
  });
  await audit(req, { action: 'salon.appointment.booked', entity: 'appointment', entityId: appt._id, summary: `${(appt.customer as { name?: string } | undefined)?.name} with ${appt.staffName} at ${start.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` });
  res.status(201).json(appt);
});

// ---------------------------------------------------------------- packages

/** A plan or membership is sold through its own service product so it carries its own SAC and GST rate. */
async function sellableProduct(session: ClientSession, name: string, kind: 'package' | 'membership', priceMinor: number, taxRate: number, sac: string) {
  const n = await Product.countDocuments({ sku: new RegExp(`^SAL-${kind === 'package' ? 'PK' : 'MB'}-`) }, { session });
  const [p] = await Product.create([{ name, sku: `SAL-${kind === 'package' ? 'PK' : 'MB'}-${String(n + 1).padStart(3, '0')}`, kind: 'service', unit: kind === 'package' ? 'pack' : 'plan', taxRate, priceIncludesTax: true, salePriceMinor: priceMinor, trackInventory: false, tracking: 'none', hsn: sac, attributes: { salonType: kind } }], { session });
  return p!;
}

salonRouter.get('/salon/package-plans', requireAnyPermission(['salon.package.view', 'salon.package.create']), async (_req, res) => {
  const plans = await SalonPackagePlan.find({}).sort({ active: -1, name: 1 }).lean();
  const prices = new Map((await Product.find({ _id: { $in: plans.map((p) => p.productId) } }, { salePriceMinor: 1, taxRate: 1 }).lean()).map((p) => [String(p._id), p]));
  res.json({ items: plans.map((p) => ({ ...p, priceMinor: prices.get(String(p.productId))?.salePriceMinor ?? 0, taxRate: prices.get(String(p.productId))?.taxRate ?? 0 })) });
});

salonRouter.post('/salon/package-plans', requirePermission('salon.package.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(3).max(120), priceMinor: minor.refine((v) => v > 0, 'Enter the package price'), taxRate: GST.default(1800), sac: SAC.default('999722'), validityDays: z.number().int().min(7).max(1100).default(180), items: z.array(z.object({ serviceId: objectId, sessions: z.number().int().min(1).max(100) })).min(1).max(10) }), req.body);
  const svc = await Product.find({ _id: { $in: input.items.map((i) => i.serviceId) }, ...isMenuService }, { name: 1 }).lean();
  if (svc.length !== new Set(input.items.map((i) => i.serviceId)).size) throw new AppError('VALIDATION_FAILED', 'Packages contain services from the menu', { fields: { items: 'Unknown service' } });
  const plan = await inTransaction(async (session) => {
    const p = await sellableProduct(session, input.name, 'package', input.priceMinor, input.taxRate, input.sac);
    const [x] = await SalonPackagePlan.create([{ name: input.name, productId: p._id, validityDays: input.validityDays, items: input.items.map((i) => ({ serviceId: i.serviceId, sessions: i.sessions, name: svc.find((s) => String(s._id) === i.serviceId)!.name })) }], { session });
    return x!;
  });
  await audit(req, { action: 'salon.package_plan.created', entity: 'salonPackagePlan', entityId: plan._id, summary: `${input.name} at ₹${input.priceMinor / 100}` });
  res.status(201).json(plan);
});

salonRouter.patch('/salon/package-plans/:id', requirePermission('salon.package.manage'), async (req, res) => {
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  const p = await SalonPackagePlan.findOneAndUpdate({ _id: idParam(req, 'id', 'Package') }, { $set: { active } }, { returnDocument: 'after' }).lean();
  if (!p) throw notFound('Package');
  res.json(p);
});

salonRouter.get('/salon/packages', requirePermission('salon.package.view'), async (req, res) => {
  const { limit, skip, page: pg } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req) };
  if (typeof req.query.customerId === 'string' && Types.ObjectId.isValid(req.query.customerId)) filter.customerId = new Types.ObjectId(req.query.customerId);
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const [items, total] = await Promise.all([SalonPackage.find(filter).sort({ soldAt: -1 }).skip(skip).limit(limit).lean(), SalonPackage.countDocuments(filter)]);
  const now = Date.now();
  res.json({ items: items.map((p) => ({ ...p, expired: Boolean(p.expiresAt && +p.expiresAt < now) })), total, page: pg, limit });
});

/** Sells a package: a GST invoice for the package product now, sessions redeemed at zero value on later visits. */
salonRouter.post('/salon/packages', requirePermission('salon.package.create', { branchFrom: bodyBranch }), requirePermission('pos.sale.create'), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, planId: objectId, customerId: objectId, payments: PAYMENTS, tenderedMinor: minor.optional(), preview: z.boolean().optional() }), req.body);
  const plan = await SalonPackagePlan.findOne({ _id: input.planId, active: true }).lean();
  if (!plan) throw notFound('Package');
  const lines = [{ productId: String(plan.productId), qtyMilli: 1000 }];
  if (input.preview) { res.json(await quoteSale(await ctxFrom(req), { branchId: input.branchId, customerId: input.customerId, lines })); return; }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const out = await inTransaction(async (session) => {
    if (key) {
      const done = await SalonPackage.findOne({ invoiceId: (await SalesInvoice.findOne({ idempotencyKey: key }, { _id: 1 }, { session }).lean())?._id ?? null }, null, { session }).lean();
      if (done) return done;
    }
    const ctx = await ctxFrom(req, session);
    const c = await Customer.findById(input.customerId, null, { session }).lean();
    if (!c) throw notFound('Customer');
    const branch = await Branch.findById(input.branchId, { code: 1 }, { session }).lean();
    const inv = await createSale(ctx, { branchId: input.branchId, customerId: input.customerId, lines, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: `Prepaid package: ${plan.name}`, idempotencyKey: key, source: { kind: 'salon_package', id: plan._id } });
    const taxable = inv.lines[0]?.taxableMinor ?? 0;
    const sessions = plan.items.reduce((a, i) => a + (i.sessions ?? 0), 0);
    const number = await nextNumber(session, 'PKG', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const now = new Date();
    const [pkg] = await SalonPackage.create([{
      number, planId: plan._id, name: plan.name, branchId: input.branchId, customerId: c._id, customer: { name: c.name, phone: c.phone },
      items: plan.items.map((i) => ({ serviceId: i.serviceId, name: i.name, sessions: i.sessions, used: 0, sessionValueMinor: Math.floor(taxable / Math.max(1, sessions)) })),
      priceMinor: inv.totalMinor, taxableMinor: taxable, invoiceId: inv._id, invoiceNumber: inv.number, soldAt: now, expiresAt: new Date(now.getTime() + (plan.validityDays ?? 180) * 86_400_000), createdBy: req.auth!.userId,
    }], { session });
    return pkg!;
  });
  await audit(req, { action: 'salon.package.sold', entity: 'salonPackage', entityId: out._id, summary: `${out.number} ${out.name} for ${(out.customer as { name?: string } | undefined)?.name} (${out.invoiceNumber})` });
  res.status(201).json(out);
});

// ---------------------------------------------------------------- memberships

salonRouter.get('/salon/membership-plans', requireAnyPermission(['salon.package.view', 'salon.package.create']), async (_req, res) => {
  const plans = await SalonMembershipPlan.find({}).sort({ active: -1, name: 1 }).lean();
  const prices = new Map((await Product.find({ _id: { $in: plans.map((p) => p.productId) } }, { salePriceMinor: 1, taxRate: 1 }).lean()).map((p) => [String(p._id), p]));
  res.json({ items: plans.map((p) => ({ ...p, feeMinor: prices.get(String(p.productId))?.salePriceMinor ?? 0, taxRate: prices.get(String(p.productId))?.taxRate ?? 0 })) });
});

salonRouter.post('/salon/membership-plans', requirePermission('salon.package.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(3).max(120), feeMinor: minor, taxRate: GST.default(1800), sac: SAC.default('999729'), discountRate: rate.refine((v) => v > 0 && v <= 5000, 'Between 0.01% and 50%'), appliesTo: z.enum(['services', 'all']).default('services'), validityDays: z.number().int().min(30).max(1100).default(365) }), req.body);
  const plan = await inTransaction(async (session) => {
    const p = await sellableProduct(session, `Membership: ${input.name}`, 'membership', input.feeMinor, input.taxRate, input.sac);
    const [x] = await SalonMembershipPlan.create([{ name: input.name, productId: p._id, discountRate: input.discountRate, appliesTo: input.appliesTo, validityDays: input.validityDays }], { session });
    return x!;
  });
  await audit(req, { action: 'salon.membership_plan.created', entity: 'salonMembershipPlan', entityId: plan._id, summary: `${input.name}: ${input.discountRate / 100}% off ${input.appliesTo}` });
  res.status(201).json(plan);
});

salonRouter.get('/salon/memberships', requirePermission('salon.package.view'), async (req, res) => {
  const { limit, skip, page: pg } = page(req);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.customerId === 'string' && Types.ObjectId.isValid(req.query.customerId)) filter.customerId = new Types.ObjectId(req.query.customerId);
  if (req.query.active === 'true') Object.assign(filter, { status: 'active', endsAt: { $gte: new Date() } });
  const [items, total] = await Promise.all([SalonMembership.find(filter).sort({ startsAt: -1 }).skip(skip).limit(limit).lean(), SalonMembership.countDocuments(filter)]);
  res.json({ items, total, page: pg, limit });
});

async function activeMembership(customerId: Types.ObjectId, session?: ClientSession) {
  const now = new Date();
  return SalonMembership.findOne({ customerId, status: 'active', startsAt: { $lte: now }, endsAt: { $gte: now } }, null, { session }).sort({ discountRate: -1 }).lean();
}

salonRouter.post('/salon/memberships', requirePermission('salon.package.create', { branchFrom: bodyBranch }), requirePermission('pos.sale.create'), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, planId: objectId, customerId: objectId, payments: PAYMENTS, tenderedMinor: minor.optional(), preview: z.boolean().optional() }), req.body);
  const plan = await SalonMembershipPlan.findOne({ _id: input.planId, active: true }).lean();
  if (!plan) throw notFound('Membership plan');
  const lines = [{ productId: String(plan.productId), qtyMilli: 1000 }];
  if (input.preview) { res.json(await quoteSale(await ctxFrom(req), { branchId: input.branchId, customerId: input.customerId, lines })); return; }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const out = await inTransaction(async (session) => {
    if (key) {
      const prior = await SalesInvoice.findOne({ idempotencyKey: key }, { _id: 1 }, { session }).lean();
      const done = prior ? await SalonMembership.findOne({ invoiceId: prior._id }, null, { session }).lean() : null;
      if (done) return done;
    }
    const ctx = await ctxFrom(req, session);
    const c = await Customer.findById(input.customerId, null, { session }).lean();
    if (!c) throw notFound('Customer');
    const current = await activeMembership(c._id, session);
    if (current) throw new AppError('CONFLICT', `${c.name} already has ${current.name} until ${current.endsAt!.toLocaleDateString('en-IN')}`);
    const inv = await createSale(ctx, { branchId: input.branchId, customerId: input.customerId, lines, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: `Membership: ${plan.name}`, idempotencyKey: key, source: { kind: 'salon_membership', id: plan._id } });
    const number = await nextNumber(session, 'MEM', { fyStartMonth: ctx.settings.fyStartMonth });
    const now = new Date();
    const [m] = await SalonMembership.create([{ number, planId: plan._id, name: plan.name, branchId: input.branchId, customerId: c._id, customer: { name: c.name, phone: c.phone }, discountRate: plan.discountRate, appliesTo: plan.appliesTo, startsAt: now, endsAt: new Date(now.getTime() + (plan.validityDays ?? 365) * 86_400_000), invoiceId: inv._id, invoiceNumber: inv.number, createdBy: req.auth!.userId }], { session });
    return m!;
  });
  await audit(req, { action: 'salon.membership.sold', entity: 'salonMembership', entityId: out._id, summary: `${out.number} ${out.name} for ${(out.customer as { name?: string } | undefined)?.name}` });
  res.status(201).json(out);
});

// ---------------------------------------------------------------- checkout (visit billing)

const checkoutSchema = z.object({
  branchId: objectId, appointmentId: objectId.optional(), customerId: objectId.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
  services: z.array(z.object({ productId: objectId, staffId: objectId.optional(), packageId: objectId.optional() })).max(20).default([]),
  products: z.array(z.object({ productId: objectId, qtyMilli, staffId: objectId.optional() })).max(30).default([]),
  payments: PAYMENTS, tenderedMinor: minor.optional(), billDiscountMinor: minor.optional(), preview: z.boolean().optional(),
});

/** Builds the invoice lines for a visit: package sessions at zero, membership discount on the rest. */
async function buildCheckout(input: z.infer<typeof checkoutSchema>, session?: ClientSession) {
  const appt = input.appointmentId ? await Appointment.findOne({ _id: input.appointmentId, branchId: input.branchId }, null, { session }).lean() : null;
  if (input.appointmentId && !appt) throw notFound('Appointment');
  if (appt?.invoiceId) throw new AppError('INVALID_STATE', 'This visit is already billed');
  if (appt && ['cancelled', 'no_show'].includes(appt.status)) throw new AppError('INVALID_STATE', 'This appointment was not attended');
  const services = input.services.length ? input.services : (appt?.services ?? []).map((s) => ({ productId: String(s.productId), staffId: appt?.staffId ? String(appt.staffId) : undefined, packageId: undefined }));
  if (!services.length && !input.products.length) throw new AppError('VALIDATION_FAILED', 'Add a service or a product to bill');
  const customerId = appt?.customerId ? String(appt.customerId) : input.customerId;
  const products = new Map((await Product.find({ _id: { $in: [...services.map((s) => s.productId), ...input.products.map((p) => p.productId)] } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  for (const s of services) if (products.get(s.productId)?.kind !== 'service') throw new AppError('VALIDATION_FAILED', 'Services must come from the service menu', { fields: { services: 'Not a service' } });
  for (const p of input.products) if (!products.has(p.productId) || products.get(p.productId)!.kind === 'service') throw new AppError('VALIDATION_FAILED', 'Retail lines must be stocked products', { fields: { products: 'Not a product' } });
  const membership = customerId ? await activeMembership(new Types.ObjectId(customerId), session) : null;
  const staffIds = [...new Set([...services.map((s) => s.staffId), ...input.products.map((p) => p.staffId)].filter(Boolean) as string[])];
  const staff = new Map((await Employee.find({ _id: { $in: staffIds } }, { name: 1 }, { session }).lean()).map((e) => [String(e._id), e.name]));
  if (staff.size !== staffIds.length) throw notFound('Stylist');

  const pkgIds = [...new Set(services.map((s) => s.packageId).filter(Boolean) as string[])];
  const pkgs = new Map((await SalonPackage.find({ _id: { $in: pkgIds } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  const draw = new Map<string, Map<string, number>>(); // packageId → serviceId → sessions drawn on this bill
  const lines: SaleLineInput[] = [];
  const redemptions: { packageId: string; serviceId: string; name: string; staffId?: string }[] = [];
  for (const s of services) {
    const p = products.get(s.productId)!;
    if (s.packageId) {
      const pkg = pkgs.get(s.packageId);
      if (!pkg || String(pkg.customerId) !== customerId) throw new AppError('VALIDATION_FAILED', 'That package belongs to another client', { fields: { services: 'Wrong package' } });
      if (pkg.status !== 'active' || (pkg.expiresAt && +pkg.expiresAt < Date.now())) throw new AppError('INVALID_STATE', `Package ${pkg.number} is ${pkg.status === 'active' ? 'expired' : pkg.status}`);
      const item = pkg.items.find((i) => String(i.serviceId) === s.productId);
      if (!item) throw new AppError('VALIDATION_FAILED', `${p.name} is not part of ${pkg.name}`);
      const m = draw.get(s.packageId) ?? new Map<string, number>();
      const already = m.get(s.productId) ?? 0;
      if ((item.used ?? 0) + already + 1 > (item.sessions ?? 0)) throw new AppError('INVALID_STATE', `No ${p.name} sessions left on ${pkg.number}`);
      m.set(s.productId, already + 1);
      draw.set(s.packageId, m);
      lines.push({ productId: s.productId, qtyMilli: 1000, unitPriceMinor: 0, staffId: s.staffId, name: `${p.name} (package ${pkg.number}, session ${(item.used ?? 0) + already + 1}/${item.sessions})`, lineRef: `pkg:${s.packageId}` });
      redemptions.push({ packageId: s.packageId, serviceId: s.productId, name: p.name, staffId: s.staffId });
    } else {
      lines.push({ productId: s.productId, qtyMilli: 1000, staffId: s.staffId, ...(membership ? { discountRate: membership.discountRate ?? 0, note: `${membership.name} member ${(membership.discountRate ?? 0) / 100}% off` } : {}) });
    }
  }
  for (const r of input.products) lines.push({ productId: r.productId, qtyMilli: r.qtyMilli, staffId: r.staffId, ...(membership?.appliesTo === 'all' ? { discountRate: membership.discountRate ?? 0, note: `${membership.name} member ${(membership.discountRate ?? 0) / 100}% off` } : {}) });
  return { appt, customerId, lines, membership, redemptions, staff, pkgs };
}

/** Membership discounts are policy set by the owner, so they do not need a manager's approval at the desk. */
function withMembershipAuthority(ctx: Ctx, policy: boolean): Ctx {
  return policy ? { ...ctx, can: (p) => p === 'pos.discount.approve' || ctx.can(p) } : ctx;
}

salonRouter.post('/salon/checkout', requirePermission('pos.sale.create', { branchFrom: bodyBranch }), requirePermission('services.appointment.view'), async (req, res) => {
  const input = parse(checkoutSchema, req.body);
  if (input.preview) {
    const b = await buildCheckout(input);
    const q = await quoteSale(await ctxFrom(req), { branchId: input.branchId, customerId: b.customerId, lines: b.lines, billDiscountMinor: input.billDiscountMinor });
    res.json({ ...q, membership: b.membership ? { name: b.membership.name, discountRate: b.membership.discountRate, appliesTo: b.membership.appliesTo, endsAt: b.membership.endsAt } : null, lines: b.lines.map((l) => ({ productId: l.productId, name: l.name, discountRate: l.discountRate ?? 0, zero: l.unitPriceMinor === 0 })) });
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const inv = await inTransaction(async (session) => {
    if (key) {
      const done = await SalesInvoice.findOne({ idempotencyKey: key }, null, { session }).lean();
      if (done) return done; // a retry: never redeem sessions twice
    }
    const ctx = await ctxFrom(req, session);
    const b = await buildCheckout(input, session);
    let customerId = b.customerId;
    if (!customerId && input.customer?.name) customerId = String((await resolveCustomer(session, { customer: input.customer }))._id);
    const sale = await createSale(withMembershipAuthority(ctx, Boolean(b.membership) && !input.billDiscountMinor), {
      branchId: input.branchId, customerId, lines: b.lines, payments: input.payments, tenderedMinor: input.tenderedMinor, billDiscountMinor: input.billDiscountMinor,
      notes: [b.appt?.staffName ? `Stylist: ${b.appt.staffName}` : '', b.membership ? `${b.membership.name} member` : ''].filter(Boolean).join(' · ') || undefined,
      idempotencyKey: key, source: { kind: 'salon_visit', id: b.appt?._id }, trustedPrices: b.redemptions.length > 0,
    });
    // Draw the sessions; the version check on `used` makes a concurrent redemption fail instead of over-drawing.
    for (const [pkgId, pkg] of b.pkgs) {
      const mine = b.redemptions.filter((r) => r.packageId === pkgId);
      if (!mine.length) continue;
      const items = pkg.items.map((i) => ({ ...i, used: (i.used ?? 0) + mine.filter((r) => r.serviceId === String(i.serviceId)).length }));
      const exhausted = items.every((i) => i.used >= (i.sessions ?? 0));
      const r = await SalonPackage.updateOne({ _id: pkg._id, status: 'active', ...Object.fromEntries(pkg.items.map((i, k) => [`items.${k}.used`, i.used ?? 0])) }, {
        $set: { items, ...(exhausted ? { status: 'exhausted' } : {}) },
        $push: { redemptions: { $each: mine.map((m) => ({ at: new Date(), serviceId: new Types.ObjectId(m.serviceId), name: m.name, staffId: m.staffId ? new Types.ObjectId(m.staffId) : undefined, staffName: m.staffId ? b.staff.get(m.staffId) : undefined, invoiceId: sale._id, invoiceNumber: sale.number, appointmentId: b.appt?._id, sessionValueMinor: pkg.items.find((i) => String(i.serviceId) === m.serviceId)?.sessionValueMinor ?? 0 })) } },
      }, { session });
      if (!r.modifiedCount) throw new AppError('CONFLICT', `Package ${pkg.number} changed while billing; try again`);
    }
    if (b.appt) {
      const r = await Appointment.updateOne({ _id: b.appt._id, invoiceId: null }, { $set: { status: 'completed', invoiceId: sale._id } }, { session });
      if (!r.modifiedCount) throw new AppError('CONFLICT', 'This visit was billed by someone else');
    }
    return sale;
  });
  await audit(req, { action: 'salon.visit.billed', entity: 'salesInvoice', entityId: inv._id, summary: `Salon visit billed on ${inv.number}${input.appointmentId ? '' : ' (walk-in)'}` });
  res.status(201).json(inv);
});

// ---------------------------------------------------------------- commissions

/**
 * Commission per stylist from invoices in the period. Rate: the service's own rate, else the stylist's.
 * Paid lines earn on their taxable value; package sessions earn on the session's share of the package
 * value; returned quantities are left out; voided invoices are ignored.
 */
salonRouter.get('/salon/commissions', requirePermission('salon.commission.view'), async (req, res) => {
  const now = new Date();
  const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const invoices = await SalesInvoice.find({ ...branchScope(req), date: { $gte: new Date(`${from}T00:00:00`), $lte: new Date(`${to}T23:59:59.999`) }, kind: 'invoice', status: { $ne: 'void' }, 'lines.staffId': { $ne: null } }, { number: 1, date: 1, lines: 1 }).lean();
  const lines = invoices.flatMap((inv) => inv.lines.filter((l) => l.staffId).map((l) => ({ inv, l })));
  const productIds = [...new Set(lines.map((x) => String(x.l.productId)))];
  const [cfg, emps, prods, pkgs] = await Promise.all([
    SalonServiceConfig.find({ productId: { $in: productIds } }).lean(),
    Employee.find({ _id: { $in: [...new Set(lines.map((x) => String(x.l.staffId)))] } }, { name: 1, commissionRate: 1, designation: 1 }).lean(),
    Product.find({ _id: { $in: productIds } }, { kind: 1, name: 1 }).lean(),
    SalonPackage.find({ _id: { $in: [...new Set(lines.map((x) => x.l.lineRef?.startsWith('pkg:') ? x.l.lineRef.slice(4) : null).filter((v): v is string => Boolean(v && Types.ObjectId.isValid(v))))] } }, { items: 1 }).lean(),
  ]);
  const rateOf = new Map(cfg.map((c) => [String(c.productId), c.commissionRate ?? 0]));
  const kindOf = new Map(prods.map((p) => [String(p._id), p.kind]));
  const empOf = new Map(emps.map((e) => [String(e._id), e]));
  const sessionValue = (pkgId: string, productId: string) => pkgs.find((p) => String(p._id) === pkgId)?.items.find((i) => String(i.serviceId) === productId)?.sessionValueMinor ?? 0;
  const rows = new Map<string, { staffId: string; name: string; designation?: string; services: number; retail: number; redeemed: number; baseMinor: number; commissionMinor: number; byService: Map<string, { name: string; count: number; baseMinor: number; rate: number; commissionMinor: number }> }>();
  for (const { l } of lines) {
    const sid = String(l.staffId);
    const e = empOf.get(sid);
    const row = rows.get(sid) ?? { staffId: sid, name: e?.name ?? '—', designation: e?.designation ?? undefined, services: 0, retail: 0, redeemed: 0, baseMinor: 0, commissionMinor: 0, byService: new Map() };
    // Returned quantity (credit notes against this line) earns nothing.
    const kept = Math.max(0, (l.qtyMilli ?? 0) - (l.returnedQtyMilli ?? 0));
    if (!kept) continue;
    const sign = 1;
    const pid = String(l.productId);
    const redeemed = Boolean(l.lineRef?.startsWith('pkg:'));
    const base = redeemed ? sessionValue(l.lineRef!.slice(4), pid) : Math.round(((l.taxableMinor ?? 0) * kept) / Math.max(1, l.qtyMilli ?? 1));
    const r = rateOf.get(pid) ?? e?.commissionRate ?? 0;
    const commission = Math.round((base * r) / 10_000);
    if (kindOf.get(pid) === 'service') row.services += sign; else row.retail += sign;
    if (redeemed) row.redeemed += sign;
    row.baseMinor += base;
    row.commissionMinor += commission;
    const label = redeemed ? `${l.name?.replace(/ \(package.*$/, '')} (package)` : (l.name ?? '—');
    const bs = row.byService.get(label) ?? { name: label, count: 0, baseMinor: 0, rate: r, commissionMinor: 0 };
    bs.count += sign; bs.baseMinor += base; bs.commissionMinor += commission;
    row.byService.set(label, bs);
    rows.set(sid, row);
  }
  res.json({
    from, to,
    items: [...rows.values()].map((r) => ({ ...r, byService: [...r.byService.values()].sort((a, b) => b.baseMinor - a.baseMinor) })).sort((a, b) => b.commissionMinor - a.commissionMinor),
  });
});

// ---------------------------------------------------------------- clients

salonRouter.get('/salon/clients/:customerId', requireAnyPermission(['salon.client.view', 'pos.sale.create']), async (req, res) => {
  const id = idParam(req, 'customerId', 'Client');
  const c = await Customer.findById(id, { name: 1, phone: 1, email: 1, loyaltyPoints: 1, balanceMinor: 1, createdAt: 1 }).lean();
  if (!c) throw notFound('Client');
  const [profile, appointments, invoices, packages, memberships] = await Promise.all([
    SalonClientProfile.findOne({ customerId: id }).lean(),
    Appointment.find({ customerId: id, ...branchScope(req) }).sort({ start: -1 }).limit(60).lean(),
    SalesInvoice.find({ customerId: id, kind: 'invoice', status: { $ne: 'void' }, ...branchScope(req) }, { number: 1, date: 1, totalMinor: 1, lines: 1 }).sort({ date: -1 }).limit(60).lean(),
    SalonPackage.find({ customerId: id }).sort({ soldAt: -1 }).lean(),
    SalonMembership.find({ customerId: id }).sort({ startsAt: -1 }).lean(),
  ]);
  const staffIds = [...new Set(invoices.flatMap((i) => i.lines.map((l) => (l.staffId ? String(l.staffId) : null))).filter(Boolean) as string[])];
  const staff = new Map((await Employee.find({ _id: { $in: staffIds } }, { name: 1 }).lean()).map((e) => [String(e._id), e.name]));
  const kinds = new Map((await Product.find({ _id: { $in: [...new Set(invoices.flatMap((i) => i.lines.map((l) => String(l.productId))))] } }, { kind: 1, attributes: 1 }).lean()).map((p) => [String(p._id), p]));
  const history = invoices.flatMap((i) => i.lines.map((l) => {
    const p = kinds.get(String(l.productId));
    const attrs = p?.attributes instanceof Map ? Object.fromEntries(p.attributes) : (p?.attributes as Record<string, string> | undefined);
    return { invoiceId: i._id, number: i.number, date: i.date, name: l.name, kind: attrs?.salonType ?? (p?.kind === 'service' ? 'service' : 'retail'), staffName: l.staffId ? staff.get(String(l.staffId)) : undefined, totalMinor: l.totalMinor, packageSession: Boolean(l.lineRef?.startsWith('pkg:')) };
  }));
  const favourites = Object.entries(history.filter((h) => h.kind === 'service').reduce<Record<string, number>>((a, h) => ({ ...a, [h.name?.replace(/ \(package.*$/, '') ?? '']: (a[h.name?.replace(/ \(package.*$/, '') ?? ''] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));
  const now = Date.now();
  res.json({
    customer: c, profile, appointments, history, favourites,
    spentMinor: invoices.reduce((a, i) => a + (i.totalMinor ?? 0), 0), visits: invoices.length,
    packages: packages.map((p) => ({ ...p, expired: Boolean(p.expiresAt && +p.expiresAt < now) })),
    memberships, activeMembership: memberships.find((m) => m.status === 'active' && m.endsAt && +m.endsAt >= now && m.startsAt && +m.startsAt <= now) ?? null,
  });
});

salonRouter.put('/salon/clients/:customerId/profile', requirePermission('salon.client.edit'), async (req, res) => {
  const id = idParam(req, 'customerId', 'Client');
  const input = parse(z.object({ preferredStaffId: objectId.nullable().optional(), hairType: optStr(60), skinType: optStr(60), preferences: optStr(1000), sensitivities: optStr(500) }), req.body);
  if (!(await Customer.exists({ _id: id }))) throw notFound('Client');
  const staff = input.preferredStaffId ? await Employee.findById(input.preferredStaffId, { name: 1 }).lean() : null;
  if (input.preferredStaffId && !staff) throw notFound('Stylist');
  const p = await SalonClientProfile.findOneAndUpdate({ customerId: id }, { $set: { ...input, preferredStaffId: staff?._id ?? null, preferredStaffName: staff?.name ?? null, updatedByName: req.auth!.userName } }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: 'salon.client.profile', entity: 'customer', entityId: id, summary: 'Client preferences updated' });
  res.json(p);
});
