import { Router, type Request } from 'express';
import { z } from 'zod';
import { getModule } from '@godevsflow/shared/modules';
import { audit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { requirePermission } from '../../middleware/auth';
import { ModuleDefinition, ModuleEntitlement, Organization, Subscription, SubscriptionPlan } from '../../models';
import { MarketplaceOrder, SaasInvoice, SupportGrant } from '../../models/platform-billing';
import {
  addInterval, cancelMarketplaceOrder, changePlan, createMarketplaceOrder, getAccount, getBillingSettings, marketplaceQuote, priceCharges, priceFor,
  quotePlanChange, setAddonRemoval, setCancelAtPeriodEnd, submitPayment, type Actor, type Charge, type Interval,
} from './billing.service';
import { PAYMENT_ADAPTERS, paymentMethods } from './payment-adapters';
import { activeGrant, MAX_SUPPORT_HOURS } from './support-access';

/**
 * The tenant's side of TeamGoDevs billing: subscription & invoices, marketplace checkout and
 * support-access grants. Runs after `authenticate`, so `req.auth` and the tenant context are bound.
 * TeamGoDevs' invoices are platform records: every query below filters on the caller's organisation.
 */
export const tenantBillingRouter = Router();

const actorOf = (req: Request): Actor => ({ kind: 'tenant', id: req.auth!.userId, name: req.auth!.userName });
const orgOf = (req: Request) => req.auth!.organizationId;

// ---- subscription overview ----------------------------------------------------------

tenantBillingRouter.get('/billing/overview', requirePermission('core.subscription.view'), async (req, res) => {
  const organizationId = orgOf(req);
  const [sub, account, plans, invoices, orders, settings] = await Promise.all([
    Subscription.findOne({}).lean(),
    getAccount(organizationId),
    SubscriptionPlan.find({ status: 'active' }).sort({ priceMonthlyMinor: 1 }).lean(),
    SaasInvoice.find({ organizationId }, { lines: 0, seller: 0, billTo: 0, bank: 0 }).sort({ issueDate: -1 }).limit(12).lean(),
    MarketplaceOrder.find({ organizationId, status: { $in: ['awaiting_payment', 'payment_submitted'] } }).sort({ _id: -1 }).lean(),
    getBillingSettings(),
  ]);
  const plan = sub ? plans.find((p) => String(p._id) === String(sub.planId)) ?? (await SubscriptionPlan.findById(sub.planId).lean()) : null;
  const addonDefs = await ModuleDefinition.find({ moduleId: { $in: account.addons.map((a) => a.moduleId) } }, { moduleId: 1, name: 1, priceMonthlyMinor: 1, priceAnnualMinor: 1 }).lean();
  const interval = (sub?.interval ?? 'monthly') as Interval;

  // What the next renewal will cost, so the owner is never surprised.
  let nextRenewal = null;
  if (sub && plan && (sub.status === 'active' || sub.status === 'past_due') && !account.cancelAtPeriodEnd) {
    const start = sub.currentPeriodEnd;
    const end = addInterval(start, interval);
    const charges: Charge[] = [{ kind: 'plan', description: `${plan.name} plan`, amountMinor: priceFor(plan, interval) }];
    for (const a of account.addons.filter((x) => !x.removeAtPeriodEnd)) {
      const d = addonDefs.find((x) => x.moduleId === a.moduleId);
      if (d && priceFor(d, interval) > 0) charges.push({ kind: 'module', description: `${d.name} add-on`, amountMinor: priceFor(d, interval) });
    }
    const priced = await priceCharges(organizationId, charges, account.creditMinor);
    nextRenewal = { on: start, periodEnd: end, charges, totalMinor: priced.calc?.totalMinor ?? 0, creditAppliedMinor: priced.creditApplied };
  }
  const now = new Date();
  res.json({
    subscription: sub,
    plan,
    standing: req.auth!.standing,
    account: {
      creditMinor: account.creditMinor, cancelAtPeriodEnd: account.cancelAtPeriodEnd, cancelRequestedAt: account.cancelRequestedAt, suspendedForNonPaymentAt: account.suspendedForNonPaymentAt,
      addons: account.addons.map((a) => {
        const d = addonDefs.find((x) => x.moduleId === a.moduleId);
        return { moduleId: a.moduleId, name: d?.name ?? getModule(a.moduleId)?.name ?? a.moduleId, since: a.since, removeAtPeriodEnd: a.removeAtPeriodEnd, priceMinor: d ? priceFor(d, interval) : 0 };
      }),
    },
    plans: plans.map((p) => ({ _id: p._id, code: p.code, name: p.name, description: p.description, priceMonthlyMinor: p.priceMonthlyMinor, priceAnnualMinor: p.priceAnnualMinor, setupFeeMinor: p.setupFeeMinor, includedModules: p.includedModules, limits: p.limits })),
    invoices,
    openOrders: orders,
    outstanding: invoices.filter((i) => i.status === 'due').map((i) => ({ _id: i._id, number: i.number, totalMinor: i.totalMinor, dueDate: i.dueDate, overdue: i.dueDate < now })),
    nextRenewal,
    graceDays: settings.graceDays,
    paymentMethods: paymentMethods(),
  });
});

// ---- invoices -----------------------------------------------------------------------

tenantBillingRouter.get('/billing/invoices', requirePermission('core.subscription.view'), async (req, res) => {
  const items = await SaasInvoice.find({ organizationId: orgOf(req) }, { lines: 0, seller: 0, billTo: 0, bank: 0 }).sort({ issueDate: -1 }).limit(200).lean();
  res.json({ items });
});

async function ownInvoice(req: Request) {
  const inv = await SaasInvoice.findOne({ _id: idParam(req, 'id', 'Invoice'), organizationId: orgOf(req) }).lean();
  if (!inv) throw notFound('Invoice');
  return inv;
}

tenantBillingRouter.get('/billing/invoices/:id', requirePermission('core.subscription.view'), async (req, res) => {
  res.json(await ownInvoice(req));
});

const paymentSchema = z.object({
  method: z.enum(['bank_transfer', 'upi']),
  reference: z.string().trim().min(6, 'Enter the full UTR / UPI reference').max(40).regex(/^[A-Za-z0-9/-]+$/, 'Letters, digits, / and - only'),
  paidOn: z.coerce.date().optional(),
});

tenantBillingRouter.post('/billing/invoices/:id/payments', requirePermission('core.subscription.manage'), async (req, res) => {
  const input = parse(paymentSchema, req.body);
  if (input.paidOn && input.paidOn.getTime() > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Payment date cannot be in the future', { fields: { paidOn: 'In the future' } });
  res.status(201).json(await submitPayment(orgOf(req), idParam(req, 'id', 'Invoice'), input, actorOf(req)));
});

/** Starts a checkout with a payment adapter. Manual returns bank/UPI instructions; Razorpay refuses until configured. */
tenantBillingRouter.post('/billing/invoices/:id/checkout', requirePermission('core.subscription.manage'), async (req, res) => {
  const { provider } = parse(z.object({ provider: z.enum(['manual', 'razorpay']) }), req.body);
  const inv = await ownInvoice(req);
  if (inv.status !== 'due') throw new AppError('INVALID_STATE', `Invoice is ${inv.status}`);
  res.json(await PAYMENT_ADAPTERS[provider].startCheckout(inv));
});

// ---- plan changes, conversion and cancellation -------------------------------------

const planChangeSchema = z.object({ planId: z.string().regex(/^[a-f0-9]{24}$/, 'Choose a plan'), interval: z.enum(['monthly', 'annual']) });

tenantBillingRouter.post('/billing/quote', requirePermission('core.subscription.view'), async (req, res) => {
  const input = parse(planChangeSchema.extend({ convert: z.boolean().default(false) }), req.body);
  const { quote } = await quotePlanChange(orgOf(req), input, new Date(), { convert: input.convert });
  res.json(quote);
});

/** Starts a paid subscription (from a trial, or after cancellation). */
tenantBillingRouter.post('/billing/subscribe', requirePermission('core.subscription.manage'), async (req, res) => {
  const input = parse(planChangeSchema, req.body);
  res.json(await changePlan(orgOf(req), input, actorOf(req), { convert: true }));
});

/** Upgrade / downgrade (prorated) or switch the trial's plan. */
tenantBillingRouter.post('/billing/change-plan', requirePermission('core.subscription.manage'), async (req, res) => {
  const input = parse(planChangeSchema, req.body);
  res.json(await changePlan(orgOf(req), input, actorOf(req)));
});

tenantBillingRouter.post('/billing/cancel', requirePermission('core.subscription.manage'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body);
  res.json(await setCancelAtPeriodEnd(orgOf(req), true, actorOf(req), reason));
});

tenantBillingRouter.post('/billing/resume', requirePermission('core.subscription.manage'), async (req, res) => {
  res.json(await setCancelAtPeriodEnd(orgOf(req), false, actorOf(req)));
});

tenantBillingRouter.post('/billing/addons/:moduleId/remove', requirePermission('core.subscription.manage'), async (req, res) => {
  res.json(await setAddonRemoval(orgOf(req), String(req.params.moduleId), true, actorOf(req)));
});

tenantBillingRouter.post('/billing/addons/:moduleId/keep', requirePermission('core.subscription.manage'), async (req, res) => {
  res.json(await setAddonRemoval(orgOf(req), String(req.params.moduleId), false, actorOf(req)));
});

// ---- marketplace --------------------------------------------------------------------

/** Every released module with its price, dependencies and what buying it would cost today. */
tenantBillingRouter.get('/marketplace', requirePermission('core.module.view'), async (req, res) => {
  const organizationId = orgOf(req);
  const [defs, ents, sub, orders] = await Promise.all([
    ModuleDefinition.find({ lifecycle: 'published' }).sort({ category: 1, name: 1 }).lean(),
    ModuleEntitlement.find({}).lean(),
    Subscription.findOne({}).lean(),
    MarketplaceOrder.find({ organizationId, status: { $in: ['awaiting_payment', 'payment_submitted'] } }).lean(),
  ]);
  const entBy = new Map(ents.map((e) => [e.moduleId, e]));
  const interval = (sub?.interval ?? 'monthly') as Interval;
  const items = [];
  for (const d of defs) {
    const code = getModule(d.moduleId);
    if (!code || code.alwaysOn || !code.implemented) continue;
    const ent = entBy.get(d.moduleId);
    let quote: { moduleIds: string[]; amountMinor: number; totalMinor: number } | null = null;
    let unavailableReason: string | null = null;
    if (!ent) {
      try {
        const q = await marketplaceQuote(organizationId, d.moduleId);
        const priced = await priceCharges(organizationId, q.charges, 0);
        quote = { moduleIds: q.moduleIds, amountMinor: q.charges.reduce((a, c) => a + c.amountMinor, 0), totalMinor: priced.calc?.totalMinor ?? 0 };
      } catch (e) {
        unavailableReason = e instanceof AppError ? e.message : 'Not available';
      }
    }
    const open = orders.find((o) => o.requestedModuleId === d.moduleId) ?? null;
    items.push({
      moduleId: d.moduleId, name: d.name, description: d.description, category: d.category, version: d.version,
      dependencies: d.dependencies ?? [], priceMonthlyMinor: d.priceMonthlyMinor, priceAnnualMinor: d.priceAnnualMinor, priceMinor: priceFor(d, interval),
      entitlement: ent ? { status: ent.status, source: ent.source } : null,
      quote, unavailableReason, openOrder: open ? { _id: open._id, number: open.number, status: open.status, invoiceId: open.invoiceId } : null,
    });
  }
  res.json({ interval, items, paymentMethods: paymentMethods() });
});

tenantBillingRouter.get('/marketplace/orders', requirePermission('core.module.view'), async (req, res) => {
  const items = await MarketplaceOrder.find({ organizationId: orgOf(req) }).sort({ _id: -1 }).limit(50).lean();
  const invoices = await SaasInvoice.find({ _id: { $in: items.map((o) => o.invoiceId).filter(Boolean) }, organizationId: orgOf(req) }, { number: 1, totalMinor: 1, status: 1, payments: 1, dueDate: 1 }).lean();
  const by = new Map(invoices.map((i) => [String(i._id), i]));
  res.json({ items: items.map((o) => ({ ...o, invoice: o.invoiceId ? by.get(String(o.invoiceId)) ?? null : null })) });
});

tenantBillingRouter.post('/marketplace/orders', requirePermission('core.subscription.manage'), async (req, res) => {
  const { moduleId } = parse(z.object({ moduleId: z.string().trim().min(2).max(40) }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80) || undefined;
  const r = await createMarketplaceOrder(orgOf(req), moduleId, actorOf(req), key);
  res.status(r.replayed ? 200 : 201).json(r);
});

tenantBillingRouter.post('/marketplace/orders/:id/cancel', requirePermission('core.subscription.manage'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).default('Cancelled by the customer') }), req.body ?? {});
  res.json(await cancelMarketplaceOrder(idParam(req, 'id', 'Order'), actorOf(req), reason || 'Cancelled by the customer', orgOf(req)));
});

// ---- support access grants ----------------------------------------------------------

tenantBillingRouter.get('/support-access', requirePermission('core.support.view'), async (req, res) => {
  const organizationId = orgOf(req);
  const [active, items, org] = await Promise.all([
    activeGrant(organizationId).lean(),
    SupportGrant.find({ organizationId }).sort({ _id: -1 }).limit(20).lean(),
    Organization.findById(organizationId, { ownerUserId: 1 }).lean(),
  ]);
  res.json({ active, items, maxHours: MAX_SUPPORT_HOURS, isOwner: String(org?.ownerUserId) === String(req.auth!.userId) });
});

const grantSchema = z.object({ hours: z.number().int().min(1).max(MAX_SUPPORT_HOURS), reason: z.string().trim().min(5).max(300) });

tenantBillingRouter.post('/support-access', requirePermission('core.support.manage'), async (req, res) => {
  const input = parse(grantSchema, req.body);
  const organizationId = orgOf(req);
  const org = await Organization.findById(organizationId, { ownerUserId: 1 }).lean();
  if (String(org?.ownerUserId) !== String(req.auth!.userId)) throw new AppError('FORBIDDEN', 'Only the organisation owner can grant TeamGoDevs access to your data');
  const grant = await inTransaction(async (session) => {
    if (await activeGrant(organizationId).session(session)) throw conflict('Support access is already granted. Revoke it before granting again.');
    const now = new Date();
    const [g] = await SupportGrant.create([{
      organizationId, reason: input.reason, hours: input.hours, grantedBy: { id: req.auth!.userId, name: req.auth!.userName },
      startsAt: now, expiresAt: new Date(now.getTime() + input.hours * 3_600_000),
    }], { session });
    await audit(req, { action: 'support.granted', entity: 'supportGrant', entityId: g!._id, summary: `TeamGoDevs support granted read-only access for ${input.hours} hour${input.hours === 1 ? '' : 's'}: ${input.reason}` }, session);
    return g!;
  });
  res.status(201).json(grant);
});

tenantBillingRouter.post('/support-access/:id/revoke', requirePermission('core.support.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Grant');
  const grant = await inTransaction(async (session) => {
    const g = await SupportGrant.findOne({ _id: id, organizationId: orgOf(req) }).session(session);
    if (!g) throw notFound('Grant');
    if (g.revokedAt || g.expiresAt <= new Date()) throw new AppError('INVALID_STATE', 'This grant has already ended');
    g.set({ revokedAt: new Date(), revokedBy: { id: req.auth!.userId, name: req.auth!.userName } });
    await g.save({ session });
    await audit(req, { action: 'support.revoked', entity: 'supportGrant', entityId: g._id, summary: 'TeamGoDevs support access revoked early' }, session);
    return g;
  });
  res.json(grant);
});
