/**
 * Salon & spa: the service menu (durations, commission rates), a stylist calendar on the shared
 * appointment book with no overlapping bookings per stylist, prepaid packages with session
 * redemption, memberships with a billing discount, visit checkout through the shared sales service
 * (services plus retail products with stock), commissions from real invoices, and client history.
 */
import { beautyRule, isBeautyService, knownGstRate, serviceRate } from '@godevsflow/shared/billing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { branchScope, page, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, uuid, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { productOut } from '../catalog/product-view';
import { createSale, quoteSale, type SaleLineInput } from '../sales/sales.service';
import { INVOICE_INCLUDE, invoiceOut } from '../sales/views';
import { APPOINTMENT_INCLUDE, appointmentOut } from '../services/views';
import { membershipOut, PACKAGE_INCLUDE, packageOut, PLAN_INCLUDE, planOut } from './views';

export const salonRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const orgId = () => currentTenant()!.organizationId;
const GST = z.number({ error: 'Choose a GST rate' }).int().refine(knownGstRate, 'Choose a GST rate');
const SAC = z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4 to 8 digit SAC');
const PAYMENTS = z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]);
const timeOf = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

type Attrs = Record<string, string> | null | undefined;
const attrsOf = (p: { attributes?: unknown }) => (p.attributes && typeof p.attributes === 'object' && !Array.isArray(p.attributes) ? (p.attributes as Record<string, string>) : null) as Attrs;
const minutesOf = (p: { attributes?: unknown }) => Number(attrsOf(p)?.minutes) || 30;
/** Menu services: active service products that are not a package, a membership or a clinic service. */
const isMenuService = (p: { kind: string; status: string; attributes?: unknown }) => {
  const a = attrsOf(p);
  return p.kind === 'service' && p.status === 'active' && a?.salonType === undefined && a?.clinicType === undefined;
};
const MENU_CANDIDATES = { kind: 'service', status: 'active' } as const;

async function resolveCustomer(input: { customerId?: string; customer?: { name?: string; phone?: string } }) {
  if (input.customerId) {
    const c = await db().customer.findUnique({ where: { id: input.customerId } });
    if (!c) throw notFound('Customer');
    return c;
  }
  if (input.customer?.phone) {
    const c = await db().customer.findFirst({ where: { phone: input.customer.phone } });
    if (c) return c;
    if (!input.customer.name) throw new AppError('VALIDATION_FAILED', 'Enter the client name', { fields: { 'customer.name': 'Required' } });
    return db().customer.create({ data: { name: input.customer.name, phone: input.customer.phone } });
  }
  throw new AppError('VALIDATION_FAILED', 'Choose the client or enter their name and phone', { fields: { customer: 'Required' } });
}

/** Holds a row lock on the customer until the transaction ends (one membership at a time per client). */
async function lockCustomer(customerId: string) {
  await rawQuery(Prisma.sql`SELECT id FROM customers WHERE "organizationId" = ${orgId()}::uuid AND id = ${customerId}::uuid FOR UPDATE`);
}

// ---------------------------------------------------------------- service menu

salonRouter.get('/salon/services', requireAnyPermission(['salon.service.view', 'services.appointment.view']), async (_req, res) => {
  const all = await db().product.findMany({
    where: MENU_CANDIDATES, select: { id: true, name: true, sku: true, salePriceMinor: true, taxRate: true, hsn: true, attributes: true, categoryId: true, kind: true, status: true },
    orderBy: { name: 'asc' },
  });
  const items = all.filter(isMenuService).slice(0, 500);
  const cfg = new Map((await db().salonServiceConfig.findMany({ where: { productId: { in: items.map((i) => i.id) } } })).map((c) => [c.productId, c.commissionRate]));
  res.json({ items: items.map(({ kind: _k, status: _s, ...p }) => ({ ...p, minutes: minutesOf(p), commissionRate: cfg.get(p.id) ?? null })) });
});

salonRouter.post('/salon/services', requirePermission('salon.service.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(120), priceMinor: minor, minutes: z.number().int().min(5).max(600), taxRate: GST.optional(), sac: SAC.default('999721'), commissionRate: rate.optional(), categoryId: uuid.optional() }), req.body);
  if (input.categoryId && !(await db().category.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) throw notFound('Category');
  const n = await db().product.count({ where: { sku: { startsWith: 'SAL-' } } });
  const p = await inTransaction(async (tx) => {
    const x = await tx.product.create({ data: { name: input.name, sku: `SAL-${String(n + 1).padStart(4, '0')}`, kind: 'service', unit: 'svc', taxRate: input.taxRate ?? serviceRate(input.sac), priceIncludesTax: true, salePriceMinor: input.priceMinor, trackInventory: false, tracking: 'none', hsn: input.sac, categoryId: input.categoryId, attributes: { minutes: String(input.minutes) } } });
    if (input.commissionRate != null) await tx.salonServiceConfig.create({ data: { productId: x.id, commissionRate: input.commissionRate } });
    return x;
  });
  await audit(req, { action: 'salon.service.created', entity: 'product', entityId: p.id, summary: `${input.name} · ${input.minutes} min · ₹${input.priceMinor / 100}` });
  res.status(201).json(productOut(p));
});

salonRouter.patch('/salon/services/:id', requirePermission('salon.service.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Service');
  const input = parse(z.object({ priceMinor: minor.optional(), minutes: z.number().int().min(5).max(600).optional(), taxRate: GST.optional(), commissionRate: rate.nullable().optional() }), req.body);
  const p = await db().product.findFirst({ where: { id, ...MENU_CANDIDATES } });
  if (!p || !isMenuService(p)) throw notFound('Service');
  await inTransaction(async (tx) => {
    const data: Prisma.ProductUpdateInput = {};
    if (input.priceMinor != null) data.salePriceMinor = input.priceMinor;
    if (input.minutes != null) data.attributes = { ...(attrsOf(p) ?? {}), minutes: String(input.minutes) };
    if (input.taxRate != null) data.taxRate = input.taxRate;
    if (Object.keys(data).length) await tx.product.update({ where: { id }, data });
    if (input.commissionRate === null) await tx.salonServiceConfig.deleteMany({ where: { productId: id } });
    else if (input.commissionRate != null) {
      await tx.salonServiceConfig.upsert({ where: { organizationId_productId: { organizationId: orgId(), productId: id } }, create: { productId: id, commissionRate: input.commissionRate }, update: { commissionRate: input.commissionRate } });
    }
  });
  await audit(req, { action: 'salon.service.updated', entity: 'product', entityId: id, summary: `${p.name}: ${Object.keys(input).join(', ')} updated` });
  res.json({ ok: true });
});

/** Services, packages and memberships of group 99972 that do not carry the rate of the approved rule. */
async function beautyRateCheck() {
  const rule = beautyRule();
  if (!rule) return { rate: null, items: [] };
  const all = await db().product.findMany({ where: { kind: 'service', status: 'active', hsn: { startsWith: '99972' }, taxRate: { not: rule.rate } }, select: { id: true, name: true, hsn: true, taxRate: true }, orderBy: { name: 'asc' } });
  return { rate: rule.rate, items: all.filter((p) => isBeautyService(p.hsn)) };
}

salonRouter.get('/salon/gst-rate', requirePermission('salon.service.manage'), async (_req, res) => { res.json(await beautyRateCheck()); });

/** A person saw the list and confirms it. Only new bills change: every bill already made keeps the rate it was made with. */
salonRouter.post('/salon/gst-rate', requirePermission('salon.service.manage'), async (req, res) => {
  const { ids, rate: seen } = parse(z.object({ ids: z.array(uuid).min(1).max(2000), rate: GST }), req.body);
  const changed = await inTransaction(async (tx) => {
    const now = await beautyRateCheck();
    if (now.rate !== seen) throw new AppError('CONFLICT', 'The GST rule changed meanwhile. Load the page again.');
    const mine = now.items.filter((p) => ids.includes(p.id));
    for (const p of mine) await tx.product.updateMany({ where: { id: p.id, taxRate: p.taxRate }, data: { taxRate: seen } });
    return mine;
  });
  if (changed.length) await audit(req, { action: 'salon.gst_rate.updated', entity: 'product', entityId: changed[0]!.id, summary: `GST of ${changed.length} service${changed.length === 1 ? '' : 's'} set to ${seen / 100}%`, changes: Object.fromEntries(changed.slice(0, 200).map((p) => [p.name, { from: p.taxRate, to: seen }])) });
  res.json({ changed: changed.length, left: (await beautyRateCheck()).items.length });
});

// ---------------------------------------------------------------- stylists & calendar

async function stylists(req: Request) {
  const branch = uid(req.query.branchId);
  return db().employee.findMany({
    where: { status: 'active', isCommissionEarner: true, ...(branch ? { OR: [{ branchId: branch }, { branchId: null }] } : {}) },
    select: { id: true, name: true, designation: true, commissionRate: true, branchId: true },
    orderBy: { name: 'asc' },
  });
}

salonRouter.get('/salon/calendar', requirePermission('services.appointment.view'), async (req, res) => {
  const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
  const from = new Date(`${day ?? new Date().toISOString().slice(0, 10)}T00:00:00`);
  const to = new Date(from.getTime() + 86_400_000);
  const [items, staff] = await Promise.all([
    db().appointment.findMany({ where: { ...branchScope(req), start: { gte: from, lt: to } }, include: APPOINTMENT_INCLUDE, orderBy: { start: 'asc' } }),
    stylists(req),
  ]);
  res.json({ items: items.map(appointmentOut), staff, from, to });
});

/**
 * Books a stylist. The clash check and the insert run in one transaction that first locks the stylist's
 * employee row, so two desks booking the same stylist at once are serialised and cannot overlap.
 */
salonRouter.post('/salon/appointments', requirePermission('services.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, customerId: uuid.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(), serviceIds: z.array(uuid).min(1, 'Choose a service').max(10), staffId: uuid, start: z.string().min(10), note: optStr(300) }), req.body);
  const services = await db().product.findMany({ where: { id: { in: input.serviceIds }, kind: 'service' } });
  if (services.length !== new Set(input.serviceIds).size) throw new AppError('VALIDATION_FAILED', 'Choose services from the service menu', { fields: { serviceIds: 'Unknown service' } });
  const ordered = input.serviceIds.map((id) => services.find((s) => s.id === id)!);
  const start = new Date(input.start);
  if (isNaN(+start)) throw new AppError('VALIDATION_FAILED', 'Choose a valid time', { fields: { start: 'Invalid' } });
  const end = new Date(start.getTime() + ordered.reduce((a, s) => a + minutesOf(s), 0) * 60_000);
  if (!(await db().branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) throw notFound('Branch');
  const appt = await inTransaction(async (tx) => {
    const [e] = await rawQuery<{ id: string; name: string }>(Prisma.sql`
      SELECT id, name FROM employees WHERE "organizationId" = ${orgId()}::uuid AND id = ${input.staffId}::uuid AND status = 'active' FOR UPDATE`);
    if (!e) throw notFound('Stylist');
    const clash = await tx.appointment.findFirst({ where: { staffId: e.id, status: { in: ['booked', 'confirmed', 'arrived'] }, start: { lt: end }, end: { gt: start } }, select: { start: true, end: true } });
    if (clash) throw new AppError('CONFLICT', `${e.name} is booked from ${timeOf(clash.start)} to ${timeOf(clash.end)}`, { staffId: e.id });
    const c = await resolveCustomer(input);
    return tx.appointment.create({
      data: {
        branchId: input.branchId, customerId: c.id, customerName: c.name, customerPhone: c.phone, staffId: e.id, staffName: e.name, start, end, note: input.note,
        services: { create: ordered.map((s, lineNo) => ({ lineNo, productId: s.id, name: s.name, minutes: minutesOf(s), priceMinor: s.salePriceMinor })) },
      },
      include: APPOINTMENT_INCLUDE,
    });
  });
  await audit(req, { action: 'salon.appointment.booked', entity: 'appointment', entityId: appt.id, summary: `${appt.customerName} with ${appt.staffName} at ${timeOf(start)}` });
  res.status(201).json(appointmentOut(appt));
});

// ---------------------------------------------------------------- packages

/** A plan or membership is sold through its own service product so it carries its own SAC and GST rate. */
async function sellableProduct(name: string, kind: 'package' | 'membership', priceMinor: number, taxRate: number | undefined, sac: string) {
  const prefix = `SAL-${kind === 'package' ? 'PK' : 'MB'}-`;
  const n = await db().product.count({ where: { sku: { startsWith: prefix } } });
  return db().product.create({ data: { name, sku: `${prefix}${String(n + 1).padStart(3, '0')}`, kind: 'service', unit: kind === 'package' ? 'pack' : 'plan', taxRate: taxRate ?? serviceRate(sac), priceIncludesTax: true, salePriceMinor: priceMinor, trackInventory: false, tracking: 'none', hsn: sac, attributes: { salonType: kind } } });
}

async function pricesOf(productIds: string[]) {
  return new Map((await db().product.findMany({ where: { id: { in: productIds } }, select: { id: true, salePriceMinor: true, taxRate: true } })).map((p) => [p.id, p]));
}

salonRouter.get('/salon/package-plans', requireAnyPermission(['salon.package.view', 'salon.package.create']), async (_req, res) => {
  const plans = await db().salonPackagePlan.findMany({ include: PLAN_INCLUDE, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  const prices = await pricesOf(plans.map((p) => p.productId));
  res.json({ items: plans.map((p) => ({ ...planOut(p), priceMinor: prices.get(p.productId)?.salePriceMinor ?? 0, taxRate: prices.get(p.productId)?.taxRate ?? 0 })) });
});

salonRouter.post('/salon/package-plans', requirePermission('salon.package.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(3).max(120), priceMinor: minor.refine((v) => v > 0, 'Enter the package price'), taxRate: GST.optional(), sac: SAC.default('999722'), validityDays: z.number().int().min(7).max(1100).default(180), items: z.array(z.object({ serviceId: uuid, sessions: z.number().int().min(1).max(100) })).min(1).max(10) }), req.body);
  const svc = (await db().product.findMany({ where: { id: { in: input.items.map((i) => i.serviceId) }, ...MENU_CANDIDATES } })).filter(isMenuService);
  if (svc.length !== new Set(input.items.map((i) => i.serviceId)).size) throw new AppError('VALIDATION_FAILED', 'Packages contain services from the menu', { fields: { items: 'Unknown service' } });
  const plan = await inTransaction(async (tx) => {
    const p = await sellableProduct(input.name, 'package', input.priceMinor, input.taxRate, input.sac);
    return tx.salonPackagePlan.create({
      data: { name: input.name, productId: p.id, validityDays: input.validityDays, items: { create: input.items.map((i, lineNo) => ({ lineNo, serviceId: i.serviceId, sessions: i.sessions, name: svc.find((s) => s.id === i.serviceId)!.name })) } },
      include: PLAN_INCLUDE,
    });
  });
  await audit(req, { action: 'salon.package_plan.created', entity: 'salonPackagePlan', entityId: plan.id, summary: `${input.name} at ₹${input.priceMinor / 100}` });
  res.status(201).json(planOut(plan));
});

salonRouter.patch('/salon/package-plans/:id', requirePermission('salon.package.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Package');
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  if (!(await db().salonPackagePlan.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Package');
  res.json(planOut(await db().salonPackagePlan.update({ where: { id }, data: { active }, include: PLAN_INCLUDE })));
});

const PACKAGE_STATUS = ['active', 'exhausted', 'cancelled'] as const;

salonRouter.get('/salon/packages', requirePermission('salon.package.view'), async (req, res) => {
  const { limit, skip, page: pg } = page(req);
  const customerId = uid(req.query.customerId);
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status.split(',').filter((s): s is (typeof PACKAGE_STATUS)[number] => (PACKAGE_STATUS as readonly string[]).includes(s)) : undefined;
  const where: Prisma.SalonPackageWhereInput = { ...branchScope(req), ...(customerId ? { customerId } : {}), ...(status ? { status: { in: status } } : {}) };
  const [items, total] = await Promise.all([
    db().salonPackage.findMany({ where, include: PACKAGE_INCLUDE, orderBy: [{ soldAt: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().salonPackage.count({ where }),
  ]);
  const now = Date.now();
  res.json({ items: items.map((p) => packageOut(p, now)), total, page: pg, limit });
});

/** Sells a package: a GST invoice for the package product now, sessions redeemed at zero value on later visits. */
salonRouter.post('/salon/packages', requirePermission('salon.package.create', { branchFrom: bodyBranch }), requirePermission('pos.sale.create'), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, planId: uuid, customerId: uuid, payments: PAYMENTS, tenderedMinor: minor.optional(), preview: z.boolean().optional() }), req.body);
  const plan = await db().salonPackagePlan.findFirst({ where: { id: input.planId, active: true }, include: PLAN_INCLUDE });
  if (!plan) throw notFound('Package');
  const lines = [{ productId: plan.productId, qtyMilli: 1000 }];
  if (input.preview) { res.json(await quoteSale(await ctxFrom(req), { branchId: input.branchId, customerId: input.customerId, lines })); return; }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const out = await inTransaction(async (tx) => {
    if (key) {
      const prior = await tx.salesInvoice.findFirst({ where: { idempotencyKey: key }, select: { id: true } });
      const done = prior ? await tx.salonPackage.findFirst({ where: { invoiceId: prior.id }, include: PACKAGE_INCLUDE }) : null;
      if (done) return done;
    }
    const ctx = await ctxFrom(req);
    const c = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!c) throw notFound('Customer');
    const branch = await tx.branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
    if (!branch) throw notFound('Branch');
    const inv = await createSale(ctx, { branchId: input.branchId, customerId: input.customerId, lines, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: `Prepaid package: ${plan.name}`, idempotencyKey: key, source: { kind: 'salon_package', id: plan.id } });
    const taxable = inv.lines[0]?.taxableMinor ?? 0;
    const sessions = plan.items.reduce((a, i) => a + i.sessions, 0);
    const number = await nextNumber('PKG', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const now = new Date();
    return tx.salonPackage.create({
      data: {
        number, planId: plan.id, name: plan.name, branchId: input.branchId, customerId: c.id, customerName: c.name, customerPhone: c.phone,
        items: { create: plan.items.map((i, lineNo) => ({ lineNo, serviceId: i.serviceId, name: i.name, sessions: i.sessions, used: 0, sessionValueMinor: Math.floor(taxable / Math.max(1, sessions)) })) },
        priceMinor: inv.totalMinor, taxableMinor: taxable, invoiceId: inv.id, invoiceNumber: inv.number, soldAt: now, expiresAt: new Date(now.getTime() + plan.validityDays * 86_400_000), createdBy: req.auth!.userId,
      },
      include: PACKAGE_INCLUDE,
    });
  });
  await audit(req, { action: 'salon.package.sold', entity: 'salonPackage', entityId: out.id, summary: `${out.number} ${out.name} for ${out.customerName} (${out.invoiceNumber})` });
  res.status(201).json(packageOut(out));
});

// ---------------------------------------------------------------- memberships

salonRouter.get('/salon/membership-plans', requireAnyPermission(['salon.package.view', 'salon.package.create']), async (_req, res) => {
  const plans = await db().salonMembershipPlan.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  const prices = await pricesOf(plans.map((p) => p.productId));
  res.json({ items: plans.map((p) => ({ ...p, feeMinor: prices.get(p.productId)?.salePriceMinor ?? 0, taxRate: prices.get(p.productId)?.taxRate ?? 0 })) });
});

salonRouter.post('/salon/membership-plans', requirePermission('salon.package.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(3).max(120), feeMinor: minor, taxRate: GST.optional(), sac: SAC.default('999729'), discountRate: rate.refine((v) => v > 0 && v <= 5000, 'Between 0.01% and 50%'), appliesTo: z.enum(['services', 'all']).default('services'), validityDays: z.number().int().min(30).max(1100).default(365) }), req.body);
  const plan = await inTransaction(async (tx) => {
    const p = await sellableProduct(`Membership: ${input.name}`, 'membership', input.feeMinor, input.taxRate, input.sac);
    return tx.salonMembershipPlan.create({ data: { name: input.name, productId: p.id, discountRate: input.discountRate, appliesTo: input.appliesTo, validityDays: input.validityDays } });
  });
  await audit(req, { action: 'salon.membership_plan.created', entity: 'salonMembershipPlan', entityId: plan.id, summary: `${input.name}: ${input.discountRate / 100}% off ${input.appliesTo}` });
  res.status(201).json(plan);
});

salonRouter.get('/salon/memberships', requirePermission('salon.package.view'), async (req, res) => {
  const { limit, skip, page: pg } = page(req);
  const customerId = uid(req.query.customerId);
  const where: Prisma.SalonMembershipWhereInput = { ...(customerId ? { customerId } : {}), ...(req.query.active === 'true' ? { status: 'active', endsAt: { gte: new Date() } } : {}) };
  const [items, total] = await Promise.all([
    db().salonMembership.findMany({ where, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().salonMembership.count({ where }),
  ]);
  res.json({ items: items.map(membershipOut), total, page: pg, limit });
});

async function activeMembership(customerId: string) {
  const now = new Date();
  return db().salonMembership.findFirst({ where: { customerId, status: 'active', startsAt: { lte: now }, endsAt: { gte: now } }, orderBy: { discountRate: 'desc' } });
}

salonRouter.post('/salon/memberships', requirePermission('salon.package.create', { branchFrom: bodyBranch }), requirePermission('pos.sale.create'), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, planId: uuid, customerId: uuid, payments: PAYMENTS, tenderedMinor: minor.optional(), preview: z.boolean().optional() }), req.body);
  const plan = await db().salonMembershipPlan.findFirst({ where: { id: input.planId, active: true } });
  if (!plan) throw notFound('Membership plan');
  const lines = [{ productId: plan.productId, qtyMilli: 1000 }];
  if (input.preview) { res.json(await quoteSale(await ctxFrom(req), { branchId: input.branchId, customerId: input.customerId, lines })); return; }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const out = await inTransaction(async (tx) => {
    if (key) {
      const prior = await tx.salesInvoice.findFirst({ where: { idempotencyKey: key }, select: { id: true } });
      const done = prior ? await tx.salonMembership.findFirst({ where: { invoiceId: prior.id } }) : null;
      if (done) return done;
    }
    const ctx = await ctxFrom(req);
    const c = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!c) throw notFound('Customer');
    await lockCustomer(c.id);
    const current = await activeMembership(c.id);
    if (current) throw new AppError('CONFLICT', `${c.name} already has ${current.name} until ${current.endsAt.toLocaleDateString('en-IN')}`);
    const inv = await createSale(ctx, { branchId: input.branchId, customerId: input.customerId, lines, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: `Membership: ${plan.name}`, idempotencyKey: key, source: { kind: 'salon_membership', id: plan.id } });
    const number = await nextNumber('MEM', { fyStartMonth: ctx.settings.fyStartMonth });
    const now = new Date();
    return tx.salonMembership.create({
      data: {
        number, planId: plan.id, name: plan.name, branchId: input.branchId, customerId: c.id, customerName: c.name, customerPhone: c.phone, discountRate: plan.discountRate, appliesTo: plan.appliesTo,
        startsAt: now, endsAt: new Date(now.getTime() + plan.validityDays * 86_400_000), invoiceId: inv.id, invoiceNumber: inv.number, createdBy: req.auth!.userId,
      },
    });
  });
  await audit(req, { action: 'salon.membership.sold', entity: 'salonMembership', entityId: out.id, summary: `${out.number} ${out.name} for ${out.customerName}` });
  res.status(201).json(membershipOut(out));
});

// ---------------------------------------------------------------- checkout (visit billing)

const checkoutSchema = z.object({
  branchId: uuid, appointmentId: uuid.optional(), customerId: uuid.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
  services: z.array(z.object({ productId: uuid, staffId: uuid.optional(), packageId: uuid.optional() })).max(20).default([]),
  products: z.array(z.object({ productId: uuid, qtyMilli, staffId: uuid.optional() })).max(30).default([]),
  payments: PAYMENTS, tenderedMinor: minor.optional(), billDiscountMinor: minor.optional(), preview: z.boolean().optional(),
});

/** Builds the invoice lines for a visit: package sessions at zero, membership discount on the rest. */
async function buildCheckout(input: z.infer<typeof checkoutSchema>) {
  const appt = input.appointmentId ? await db().appointment.findFirst({ where: { id: input.appointmentId, branchId: input.branchId }, include: APPOINTMENT_INCLUDE }) : null;
  if (input.appointmentId && !appt) throw notFound('Appointment');
  if (appt?.invoiceId) throw new AppError('INVALID_STATE', 'This visit is already billed');
  if (appt && ['cancelled', 'no_show'].includes(appt.status)) throw new AppError('INVALID_STATE', 'This appointment was not attended');
  const services = input.services.length ? input.services : (appt?.services ?? []).map((s) => ({ productId: s.productId, staffId: appt?.staffId ?? undefined, packageId: undefined as string | undefined }));
  if (!services.length && !input.products.length) throw new AppError('VALIDATION_FAILED', 'Add a service or a product to bill');
  const customerId = appt?.customerId ?? input.customerId;
  const products = new Map((await db().product.findMany({ where: { id: { in: [...services.map((s) => s.productId), ...input.products.map((p) => p.productId)] } } })).map((p) => [p.id, p]));
  for (const s of services) if (products.get(s.productId)?.kind !== 'service') throw new AppError('VALIDATION_FAILED', 'Services must come from the service menu', { fields: { services: 'Not a service' } });
  for (const p of input.products) if (!products.has(p.productId) || products.get(p.productId)!.kind === 'service') throw new AppError('VALIDATION_FAILED', 'Retail lines must be stocked products', { fields: { products: 'Not a product' } });
  const membership = customerId ? await activeMembership(customerId) : null;
  const staffIds = [...new Set([...services.map((s) => s.staffId), ...input.products.map((p) => p.staffId)].filter((x): x is string => Boolean(x)))];
  const staff = new Map((await db().employee.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } })).map((e) => [e.id, e.name]));
  if (staff.size !== staffIds.length) throw notFound('Stylist');

  const pkgIds = [...new Set(services.map((s) => s.packageId).filter((x): x is string => Boolean(x)))];
  const pkgs = new Map((await db().salonPackage.findMany({ where: { id: { in: pkgIds } }, include: { items: { orderBy: { lineNo: 'asc' } } } })).map((p) => [p.id, p]));
  const draw = new Map<string, Map<string, number>>(); // packageId → serviceId → sessions drawn on this bill
  const lines: SaleLineInput[] = [];
  const redemptions: { packageId: string; serviceId: string; name: string; staffId?: string }[] = [];
  const discount = membership ? { discountRate: membership.discountRate, note: `${membership.name} member ${membership.discountRate / 100}% off` } : {};
  for (const s of services) {
    const p = products.get(s.productId)!;
    if (s.packageId) {
      const pkg = pkgs.get(s.packageId);
      if (!pkg || pkg.customerId !== customerId) throw new AppError('VALIDATION_FAILED', 'That package belongs to another client', { fields: { services: 'Wrong package' } });
      if (pkg.status !== 'active' || (pkg.expiresAt && +pkg.expiresAt < Date.now())) throw new AppError('INVALID_STATE', `Package ${pkg.number} is ${pkg.status === 'active' ? 'expired' : pkg.status}`);
      const item = pkg.items.find((i) => i.serviceId === s.productId);
      if (!item) throw new AppError('VALIDATION_FAILED', `${p.name} is not part of ${pkg.name}`);
      const m = draw.get(s.packageId) ?? new Map<string, number>();
      const already = m.get(s.productId) ?? 0;
      if (item.used + already + 1 > item.sessions) throw new AppError('INVALID_STATE', `No ${p.name} sessions left on ${pkg.number}`);
      m.set(s.productId, already + 1);
      draw.set(s.packageId, m);
      lines.push({ productId: s.productId, qtyMilli: 1000, unitPriceMinor: 0, staffId: s.staffId, name: `${p.name} (package ${pkg.number}, session ${item.used + already + 1}/${item.sessions})`, lineRef: `pkg:${s.packageId}` });
      redemptions.push({ packageId: s.packageId, serviceId: s.productId, name: p.name, staffId: s.staffId });
    } else {
      lines.push({ productId: s.productId, qtyMilli: 1000, staffId: s.staffId, ...discount });
    }
  }
  for (const r of input.products) lines.push({ productId: r.productId, qtyMilli: r.qtyMilli, staffId: r.staffId, ...(membership?.appliesTo === 'all' ? discount : {}) });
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
  const inv = await inTransaction(async (tx) => {
    if (key) {
      const done = await tx.salesInvoice.findFirst({ where: { idempotencyKey: key }, include: INVOICE_INCLUDE });
      if (done) return invoiceOut(done); // a retry: never redeem sessions twice
    }
    const ctx = await ctxFrom(req);
    const b = await buildCheckout(input);
    let customerId = b.customerId;
    if (!customerId && input.customer?.name) customerId = (await resolveCustomer({ customer: input.customer })).id;
    const sale = await createSale(withMembershipAuthority(ctx, Boolean(b.membership) && !input.billDiscountMinor), {
      branchId: input.branchId, customerId, lines: b.lines, payments: input.payments, tenderedMinor: input.tenderedMinor, billDiscountMinor: input.billDiscountMinor,
      notes: [b.appt?.staffName ? `Stylist: ${b.appt.staffName}` : '', b.membership ? `${b.membership.name} member` : ''].filter(Boolean).join(' · ') || undefined,
      idempotencyKey: key, source: { kind: 'salon_visit', id: b.appt?.id }, trustedPrices: b.redemptions.length > 0,
    });
    // Draw the sessions. The package row is claimed first; each item's `used` is checked against the value
    // the bill was priced on, so a concurrent redemption fails instead of over-drawing.
    const at = new Date();
    for (const [pkgId, pkg] of b.pkgs) {
      const mine = b.redemptions.filter((r) => r.packageId === pkgId);
      if (!mine.length) continue;
      const claimed = await tx.salonPackage.updateMany({ where: { id: pkgId, status: 'active' }, data: { updatedAt: at } });
      if (!claimed.count) throw new AppError('CONFLICT', `Package ${pkg.number} changed while billing; try again`);
      let exhausted = true;
      for (const item of pkg.items) {
        const k = mine.filter((r) => r.serviceId === item.serviceId && pkg.items.find((i) => i.serviceId === r.serviceId) === item).length;
        if (k) {
          const r = await tx.salonPackageItem.updateMany({ where: { id: item.id, used: item.used }, data: { used: { increment: k } } });
          if (!r.count) throw new AppError('CONFLICT', `Package ${pkg.number} changed while billing; try again`);
        }
        if (item.used + k < item.sessions) exhausted = false;
      }
      await tx.salonPackageRedemption.createMany({
        data: mine.map((m) => ({
          packageId: pkgId, at, serviceId: m.serviceId, name: m.name, staffId: m.staffId ?? null, staffName: m.staffId ? b.staff.get(m.staffId) : null,
          invoiceId: sale.id, invoiceNumber: sale.number, appointmentId: b.appt?.id ?? null, sessionValueMinor: pkg.items.find((i) => i.serviceId === m.serviceId)?.sessionValueMinor ?? 0,
        })),
      });
      if (exhausted) await tx.salonPackage.update({ where: { id: pkgId }, data: { status: 'exhausted' } });
    }
    if (b.appt) {
      const r = await tx.appointment.updateMany({ where: { id: b.appt.id, invoiceId: null }, data: { status: 'completed', invoiceId: sale.id } });
      if (!r.count) throw new AppError('CONFLICT', 'This visit was billed by someone else');
    }
    return sale;
  });
  await audit(req, { action: 'salon.visit.billed', entity: 'salesInvoice', entityId: inv.id, summary: `Salon visit billed on ${inv.number}${input.appointmentId ? '' : ' (walk-in)'}` });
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
  const lines = await db().salesInvoiceLine.findMany({
    where: { staffId: { not: null }, invoice: { ...branchScope(req), date: { gte: new Date(`${from}T00:00:00`), lte: new Date(`${to}T23:59:59.999`) }, kind: 'invoice', status: { not: 'void' } } },
    select: { productId: true, staffId: true, qtyMilli: true, returnedQtyMilli: true, taxableMinor: true, name: true, lineRef: true },
    orderBy: [{ invoiceId: 'asc' }, { lineNo: 'asc' }],
  });
  const productIds = [...new Set(lines.map((l) => l.productId).filter((x): x is string => Boolean(x)))];
  const pkgIds = [...new Set(lines.map((l) => uid(l.lineRef?.startsWith('pkg:') ? l.lineRef.slice(4) : null)).filter((v): v is string => Boolean(v)))];
  const [cfg, emps, prods, pkgs] = await Promise.all([
    db().salonServiceConfig.findMany({ where: { productId: { in: productIds } } }),
    db().employee.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.staffId!))] } }, select: { id: true, name: true, commissionRate: true, designation: true } }),
    db().product.findMany({ where: { id: { in: productIds } }, select: { id: true, kind: true } }),
    db().salonPackageItem.findMany({ where: { packageId: { in: pkgIds } }, select: { packageId: true, serviceId: true, sessionValueMinor: true }, orderBy: { lineNo: 'asc' } }),
  ]);
  const rateOf = new Map(cfg.map((c) => [c.productId, c.commissionRate]));
  const kindOf = new Map(prods.map((p) => [p.id, p.kind]));
  const empOf = new Map(emps.map((e) => [e.id, e]));
  const sessionValue = (pkgId: string, productId: string) => pkgs.find((i) => i.packageId === pkgId && i.serviceId === productId)?.sessionValueMinor ?? 0;
  const rows = new Map<string, { staffId: string; name: string; designation?: string; services: number; retail: number; redeemed: number; baseMinor: number; commissionMinor: number; byService: Map<string, { name: string; count: number; baseMinor: number; rate: number; commissionMinor: number }> }>();
  for (const l of lines) {
    const sid = l.staffId!;
    const e = empOf.get(sid);
    const row = rows.get(sid) ?? { staffId: sid, name: e?.name ?? '—', designation: e?.designation ?? undefined, services: 0, retail: 0, redeemed: 0, baseMinor: 0, commissionMinor: 0, byService: new Map() };
    // Returned quantity (credit notes against this line) earns nothing.
    const kept = Math.max(0, l.qtyMilli - l.returnedQtyMilli);
    if (!kept) continue;
    const pid = l.productId ?? '';
    const redeemed = Boolean(l.lineRef?.startsWith('pkg:'));
    const base = redeemed ? sessionValue(l.lineRef!.slice(4), pid) : Math.round((l.taxableMinor * kept) / Math.max(1, l.qtyMilli));
    const r = rateOf.get(pid) ?? e?.commissionRate ?? 0;
    const commission = Math.round((base * r) / 10_000);
    if (kindOf.get(pid) === 'service') row.services += 1; else row.retail += 1;
    if (redeemed) row.redeemed += 1;
    row.baseMinor += base;
    row.commissionMinor += commission;
    const label = redeemed ? `${l.name.replace(/ \(package.*$/, '')} (package)` : l.name;
    const bs = row.byService.get(label) ?? { name: label, count: 0, baseMinor: 0, rate: r, commissionMinor: 0 };
    bs.count += 1; bs.baseMinor += base; bs.commissionMinor += commission;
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
  const c = await db().customer.findUnique({ where: { id }, select: { id: true, name: true, phone: true, email: true, loyaltyPoints: true, balanceMinor: true, createdAt: true } });
  if (!c) throw notFound('Client');
  const [profile, appointments, invoices, packages, memberships] = await Promise.all([
    db().salonClientProfile.findFirst({ where: { customerId: id } }),
    db().appointment.findMany({ where: { customerId: id, ...branchScope(req) }, include: APPOINTMENT_INCLUDE, orderBy: { start: 'desc' }, take: 60 }),
    db().salesInvoice.findMany({
      where: { customerId: id, kind: 'invoice', status: { not: 'void' }, ...branchScope(req) },
      select: { id: true, number: true, date: true, totalMinor: true, lines: { select: { productId: true, name: true, staffId: true, totalMinor: true, lineRef: true }, orderBy: { lineNo: 'asc' } } },
      orderBy: { date: 'desc' }, take: 60,
    }),
    db().salonPackage.findMany({ where: { customerId: id }, include: PACKAGE_INCLUDE, orderBy: { soldAt: 'desc' } }),
    db().salonMembership.findMany({ where: { customerId: id }, orderBy: { startsAt: 'desc' } }),
  ]);
  const allLines = invoices.flatMap((i) => i.lines);
  const staffIds = [...new Set(allLines.map((l) => l.staffId).filter((x): x is string => Boolean(x)))];
  const staff = new Map((await db().employee.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } })).map((e) => [e.id, e.name]));
  const kinds = new Map((await db().product.findMany({ where: { id: { in: [...new Set(allLines.map((l) => l.productId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, kind: true, attributes: true } })).map((p) => [p.id, p]));
  const history = invoices.flatMap((i) => i.lines.map((l) => {
    const p = l.productId ? kinds.get(l.productId) : undefined;
    return { invoiceId: i.id, number: i.number, date: i.date, name: l.name, kind: (p && attrsOf(p)?.salonType) ?? (p?.kind === 'service' ? 'service' : 'retail'), staffName: l.staffId ? staff.get(l.staffId) : undefined, totalMinor: l.totalMinor, packageSession: Boolean(l.lineRef?.startsWith('pkg:')) };
  }));
  const plain = (name: string) => name.replace(/ \(package.*$/, '');
  const favourites = Object.entries(history.filter((h) => h.kind === 'service').reduce<Record<string, number>>((a, h) => ({ ...a, [plain(h.name)]: (a[plain(h.name)] ?? 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));
  const now = Date.now();
  const ms = memberships.map(membershipOut);
  res.json({
    customer: c, profile, appointments: appointments.map(appointmentOut), history, favourites,
    spentMinor: invoices.reduce((a, i) => a + i.totalMinor, 0), visits: invoices.length,
    packages: packages.map((p) => packageOut(p, now)),
    memberships: ms, activeMembership: ms.find((m) => m.status === 'active' && +m.endsAt >= now && +m.startsAt <= now) ?? null,
  });
});

salonRouter.put('/salon/clients/:customerId/profile', requirePermission('salon.client.edit'), async (req, res) => {
  const id = idParam(req, 'customerId', 'Client');
  const input = parse(z.object({ preferredStaffId: uuid.nullable().optional(), hairType: optStr(60), skinType: optStr(60), preferences: optStr(1000), sensitivities: optStr(500) }), req.body);
  if (!(await db().customer.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Client');
  const staff = input.preferredStaffId ? await db().employee.findUnique({ where: { id: input.preferredStaffId }, select: { id: true, name: true } }) : null;
  if (input.preferredStaffId && !staff) throw notFound('Stylist');
  const data = { ...input, preferredStaffId: staff?.id ?? null, preferredStaffName: staff?.name ?? null, updatedByName: req.auth!.userName };
  const p = await db().salonClientProfile.upsert({ where: { organizationId_customerId: { organizationId: orgId(), customerId: id } }, create: { customerId: id, ...data }, update: data });
  await audit(req, { action: 'salon.client.profile', entity: 'customer', entityId: id, summary: 'Client preferences updated' });
  res.json(p);
});
