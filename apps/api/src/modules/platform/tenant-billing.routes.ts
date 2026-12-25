import { Router, type Request } from 'express';
import { z } from 'zod';
import { INDUSTRY_PACKS_READY } from '@godevsflow/shared/billing';
import { getModule } from '@godevsflow/shared/modules';
import { evaluate } from '@godevsflow/shared/permissions';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import {
  addInterval, addonCharges, addonQuote, callOffChange, cancelMarketplaceOrder, changePlan, createAddonOrder, createMarketplaceOrder, getAccount, getBillingSettings, gstRateOf, invoiceInclude, jsonValue, keptPlan, marketplaceQuote, priceCharges, priceFor,
  quotePlanChange, setAddonRemoval, setExtraRemoval, setCancelAtPeriodEnd, spendableCredit, waitingChange, withLimits, type Actor, type Charge,
} from './billing.service';
import { featureDef, isFeature } from '@godevsflow/shared/entitlements';
import { noteSignal } from '../../lib/entitlements';
import { idemKey } from '../../lib/once';
import { refreshLiveAccess } from '../../realtime';
import { entitlementOverview, offerNote, recommendations } from './entitlements.service';
import { isForSale } from './plans';
import { startCheckout, verifyCheckout } from './online-payments.service';
import { paymentOffer } from './payment-adapters';
import { activeGrant, MAX_SUPPORT_HOURS } from './support-access';

/**
 * The tenant's side of TeamGoDevs billing: subscription & invoices, marketplace checkout and
 * support-access grants. Runs after `authenticate`, so `req.auth` and the tenant context are bound:
 * every billing table is row-level secured, so each query below sees the caller's organisation only.
 */
export const tenantBillingRouter = Router();

const actorOf = (req: Request): Actor => ({ kind: 'tenant', id: req.auth!.userId, name: req.auth!.userName });
const orgOf = (req: Request) => req.auth!.organizationId;
/** What staff write down about a payment is not for the customer. */
const ownPayments = { ...invoiceInclude.payments, omit: { attentionNote: true, attentionDoneBy: true } };
const canPay = async () => { const { ready, test } = await paymentOffer(); return { ready, test }; };

// ---- subscription overview ----------------------------------------------------------

tenantBillingRouter.get('/billing/overview', requirePermission('core.subscription.view'), async (req, res) => {
  const organizationId = orgOf(req);
  const [sub, account, plans, invoices, orders, settings] = await Promise.all([
    db().subscription.findFirst(),
    getAccount(organizationId),
    db().subscriptionPlan.findMany({ where: { status: 'active' }, orderBy: [{ priceMonthlyMinor: 'asc' }, { code: 'asc' }] }),
    db().saasInvoice.findMany({ omit: { seller: true, billTo: true, bank: true }, include: { payments: ownPayments }, orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], take: 12 }),
    db().marketplaceOrder.findMany({ where: { status: { in: ['awaiting_payment', 'payment_submitted'] } }, orderBy: { id: 'desc' } }),
    getBillingSettings(),
  ]);
  const plan = sub ? plans.find((p) => p.id === sub.planId) ?? (await db().subscriptionPlan.findUnique({ where: { id: sub.planId } })) : null;
  const addonDefs = await db().moduleDefinition.findMany({ where: { moduleId: { in: account.addons.map((a) => a.moduleId) } }, select: { moduleId: true, name: true, priceMonthlyMinor: true, priceAnnualMinor: true } });
  const interval = sub?.interval ?? 'monthly';

  // What the next renewal will cost, so the owner is never surprised.
  let nextRenewal = null;
  if (sub && plan && (sub.status === 'active' || sub.status === 'past_due') && !account.cancelAtPeriodEnd) {
    const start = sub.currentPeriodEnd;
    const end = addInterval(start, interval);
    const charges: Charge[] = [{ kind: 'plan', description: `${plan.name} plan`, amountMinor: priceFor(keptPlan(plan, sub), interval) }, ...(await addonCharges(organizationId, interval, start, end, keptPlan(plan, sub)))];
    const priced = await priceCharges(organizationId, charges, account.creditMinor);
    nextRenewal = { on: start, periodEnd: end, charges, totalMinor: priced.calc?.totalMinor ?? 0, creditAppliedMinor: priced.creditApplied };
  }
  const now = new Date();
  const waiting = await waitingChange();
  res.json({
    subscription: sub ? withLimits(sub) : null,
    plan: plan ? withLimits(plan) : null,
    standing: req.auth!.standing,
    account: {
      creditMinor: account.creditMinor, cancelAtPeriodEnd: account.cancelAtPeriodEnd, cancelRequestedAt: account.cancelRequestedAt, suspendedForNonPaymentAt: account.suspendedForNonPaymentAt,
      addons: account.addons.map((a) => {
        const d = addonDefs.find((x) => x.moduleId === a.moduleId);
        return { moduleId: a.moduleId, name: d?.name ?? getModule(a.moduleId)?.name ?? a.moduleId, since: a.since, removeAtPeriodEnd: a.removeAtPeriodEnd, priceMinor: d ? priceFor(d, interval) : 0 };
      }),
    },
    plans: plans.filter((p) => isForSale(p) || p.id === sub?.planId).map((p) => ({ id: p.id, code: p.code, name: p.name, description: p.description, priceMonthlyMinor: p.priceMonthlyMinor, priceAnnualMinor: p.priceAnnualMinor, setupFeeMinor: p.setupFeeMinor, includedModules: p.includedModules, limits: withLimits(p).limits })),
    invoices,
    openOrders: orders,
    outstanding: invoices.filter((i) => i.status === 'due').map((i) => ({ id: i.id, number: i.number, totalMinor: i.totalMinor, dueDate: i.dueDate, overdue: i.affectsStanding && i.dueDate < now })),
    waitingChange: waiting && {
      invoiceId: waiting.id, number: waiting.number, totalMinor: waiting.totalMinor, interval: waiting.interval, paymentOnItsWay: waiting.payments.some((p) => p.status === 'submitted'),
      planName: (await db().subscriptionPlan.findFirst({ where: { code: waiting.planCode! }, select: { name: true } }))?.name ?? waiting.planCode,
    },
    nextRenewal,
    graceDays: settings.graceDays,
    /** GST added to the prices, in basis points; 0 when the seller is not registered. */
    gstRate: gstRateOf(settings),
    onlinePayment: await canPay(),
  });
});

// ---- invoices -----------------------------------------------------------------------

tenantBillingRouter.get('/billing/invoices', requirePermission('core.subscription.view'), async (_req, res) => {
  const items = await db().saasInvoice.findMany({ omit: { seller: true, billTo: true, bank: true }, include: { payments: ownPayments }, orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], take: 200 });
  res.json({ items });
});

async function ownInvoice(req: Request) {
  const inv = await db().saasInvoice.findFirst({ where: { id: idParam(req, 'id', 'Invoice') }, omit: { bank: true }, include: { ...invoiceInclude, payments: ownPayments } });
  if (!inv) throw notFound('Invoice');
  return inv;
}

tenantBillingRouter.get('/billing/invoices/:id', requirePermission('core.subscription.view'), async (req, res) => {
  res.json(await ownInvoice(req));
});

/** Opens the online payment of an invoice. The amount is the server's; nothing is paid or started by this. */
tenantBillingRouter.post('/billing/invoices/:id/checkout', requirePermission('core.subscription.manage'), async (req, res) => {
  const r = await startCheckout(orgOf(req), idParam(req, 'id', 'Invoice'), actorOf(req));
  res.json(r.state === 'open' ? { ...r, prefill: { name: req.auth!.userName, email: req.auth!.email } } : r);
});

const checkoutAnswer = z.object({ razorpay_order_id: z.string().max(60), razorpay_payment_id: z.string().max(60), razorpay_signature: z.string().max(200) });

/** The browser is back from Razorpay. The plan starts only if Razorpay, asked by the server, has the money. */
tenantBillingRouter.post('/billing/invoices/:id/checkout/verify', requirePermission('core.subscription.manage'), async (req, res) => {
  const a = parse(checkoutAnswer, req.body);
  const id = idParam(req, 'id', 'Invoice');
  const r = await verifyCheckout(orgOf(req), id, { orderId: a.razorpay_order_id, paymentId: a.razorpay_payment_id, signature: a.razorpay_signature });
  res.json(r);
});

// ---- plan changes, conversion and cancellation -------------------------------------

const planChangeSchema = z.object({ planId: uuid, interval: z.enum(['monthly', 'annual']) });

/** Plans sold by enquiry or not ready are assigned by TeamGoDevs. Paying for the one you already have is fine. */
async function assertPlanForSale(planId: string) {
  const [plan, sub] = await Promise.all([db().subscriptionPlan.findUnique({ where: { id: planId }, select: { name: true, status: true, publishedAt: true, selfService: true } }), db().subscription.findFirst({ select: { planId: true } })]);
  if (plan && !isForSale(plan) && sub?.planId !== planId) throw new AppError('INVALID_STATE', `${plan.name} is arranged with our team. Write to ${SUPPORT_EMAIL}.`);
}

tenantBillingRouter.post('/billing/quote', requirePermission('core.subscription.view'), async (req, res) => {
  const input = parse(planChangeSchema.extend({ convert: z.boolean().default(false) }), req.body);
  await assertPlanForSale(input.planId);
  const { quote } = await quotePlanChange(orgOf(req), input, new Date(), { convert: input.convert });
  res.json(quote);
});

/** Asks for a paid subscription (from a trial, or after cancellation). It starts when the payment has arrived. */
tenantBillingRouter.post('/billing/subscribe', requirePermission('core.subscription.manage'), async (req, res) => {
  const input = parse(planChangeSchema, req.body);
  await assertPlanForSale(input.planId);
  const r = await changePlan(orgOf(req), input, actorOf(req), { convert: true });
  await refreshLiveAccess(orgOf(req));
  res.json(r);
});

/** Upgrade / downgrade (prorated) or switch the trial's plan. What costs something starts when its payment is confirmed. */
tenantBillingRouter.post('/billing/change-plan', requirePermission('core.subscription.manage'), async (req, res) => {
  const input = parse(planChangeSchema, req.body);
  await assertPlanForSale(input.planId);
  const r = await changePlan(orgOf(req), input, actorOf(req));
  await refreshLiveAccess(orgOf(req));
  res.json(r);
});

/** Takes back a plan change that still waits for payment. */
tenantBillingRouter.post('/billing/change-plan/withdraw', requirePermission('core.subscription.manage'), async (req, res) => {
  if (!(await callOffChange(orgOf(req), actorOf(req), 'Withdrawn by the customer'))) throw conflict('No plan change is waiting for payment');
  res.status(204).end();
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

// ---- what the business has, uses and could have ---------------------------------------

/** Features, limits with their use, add-ons and agreed exceptions. */
tenantBillingRouter.get('/billing/entitlements', requirePermission('core.subscription.view'), async (_req, res) => {
  res.json(await entitlementOverview());
});

const featureParam = (req: Request) => {
  const id = String(req.params.feature);
  // What cannot be bought yet is not described either.
  if (!isFeature(id) || featureDef(id).state !== 'available') throw notFound('Feature');
  return id;
};

/** Anyone who runs into a missing feature may learn what it is and where to get it. Prices only for those who see the subscription. */
tenantBillingRouter.get('/plan-offers/:feature', async (req, res) => {
  const note = await offerNote(featureParam(req));
  const seesPrices = evaluate(req.auth!, 'core.subscription.view').allowed;
  res.json({ ...note, canDecide: evaluate(req.auth!, 'core.subscription.manage').allowed, offers: seesPrices ? note.offers : note.offers.map((o) => ({ kind: o.kind, ...('name' in o ? { name: o.name } : {}) })) });
});

/** The person chose to look at the way to more. Counted for TeamGoDevs, once a day. */
tenantBillingRouter.post('/plan-offers/:feature/followed', async (req, res) => {
  noteSignal(req.auth!.userId, featureParam(req), 'followed');
  res.status(204).end();
});

tenantBillingRouter.get('/billing/recommendations', requirePermission('core.subscription.view'), async (req, res) => {
  res.json({ items: await recommendations(req.auth!.userId) });
});

/** Closes a recommendation for this person until the situation is a different one. */
tenantBillingRouter.post('/billing/recommendations/:feature/dismiss', requirePermission('core.subscription.view'), async (req, res) => {
  const key = featureParam(req);
  const { state } = parse(z.object({ state: z.string().max(60) }), req.body);
  const userId = req.auth!.userId;
  await db().upgradeDismissal.upsert({ where: { organizationId_userId_key: { organizationId: orgOf(req), userId, key } }, create: { userId, key, state }, update: { state, at: new Date() } });
  res.status(204).end();
});

/** Add-ons on sale: more users, branches, storage and so on. */
tenantBillingRouter.get('/billing/addon-catalogue', requirePermission('core.subscription.view'), async (_req, res) => {
  const items = await db().addonDefinition.findMany({
    where: { status: 'active', publishedAt: { not: null }, billing: { not: 'contract' } }, orderBy: { name: 'asc' },
    select: { id: true, name: true, description: true, kind: true, billing: true, grants: true, priceMonthlyMinor: true, priceAnnualMinor: true, priceOnceMinor: true, validDays: true, maxQuantity: true },
  });
  res.json({ items });
});

const addonOrder = z.object({ addonId: uuid, quantity: z.number().int().min(1).max(1000).default(1) });

tenantBillingRouter.post('/billing/addon-quote', requirePermission('core.subscription.view'), async (req, res) => {
  const input = parse(addonOrder, req.body);
  const [{ charge }, credit] = await Promise.all([addonQuote(orgOf(req), input.addonId, input.quantity), spendableCredit(orgOf(req))]);
  const priced = await priceCharges(orgOf(req), [charge], credit);
  res.json({ charge, totals: { taxMinor: priced.calc?.taxMinor ?? 0, creditAppliedMinor: priced.creditApplied, totalMinor: priced.calc?.totalMinor ?? 0 } });
});

tenantBillingRouter.post('/billing/addon-orders', requirePermission('core.subscription.manage'), async (req, res) => {
  const r = await createAddonOrder(orgOf(req), parse(addonOrder, req.body), actorOf(req), idemKey(req));
  res.status(r.replayed ? 200 : 201).json(r);
});

for (const action of ['remove', 'keep'] as const) {
  tenantBillingRouter.post(`/billing/extras/:id/${action}`, requirePermission('core.subscription.manage'), async (req, res) => {
    await setExtraRemoval(orgOf(req), idParam(req, 'id', 'Add-on'), action === 'remove', actorOf(req));
    res.status(204).end();
  });
}

// ---- marketplace --------------------------------------------------------------------

/** Every released module with its price, dependencies and what buying it would cost today. */
tenantBillingRouter.get('/marketplace', requirePermission('core.module.view'), async (req, res) => {
  const organizationId = orgOf(req);
  const [defs, ents, sub, orders] = await Promise.all([
    db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    db().moduleEntitlement.findMany(),
    db().subscription.findFirst(),
    db().marketplaceOrder.findMany({ where: { status: { in: ['awaiting_payment', 'payment_submitted'] } } }),
  ]);
  const entBy = new Map(ents.map((e) => [e.moduleId, e]));
  const interval = sub?.interval ?? 'monthly';
  const items = [];
  for (const d of defs) {
    const code = getModule(d.moduleId);
    if (!code || code.alwaysOn || !code.implemented) continue;
    const ent = entBy.get(d.moduleId);
    if (!INDUSTRY_PACKS_READY && code.category === 'industry' && !ent) continue;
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
      dependencies: d.dependencies, priceMonthlyMinor: d.priceMonthlyMinor, priceAnnualMinor: d.priceAnnualMinor, priceMinor: priceFor(d, interval),
      entitlement: ent ? { status: ent.status, source: ent.source } : null,
      quote, unavailableReason, openOrder: open ? { id: open.id, number: open.number, status: open.status, invoiceId: open.invoiceId } : null,
    });
  }
  res.json({ interval, items, onlinePayment: await canPay() });
});

tenantBillingRouter.get('/marketplace/orders', requirePermission('core.module.view'), async (_req, res) => {
  const items = await db().marketplaceOrder.findMany({
    include: { invoice: { select: { id: true, number: true, totalMinor: true, status: true, dueDate: true, payments: invoiceInclude.payments } } },
    orderBy: { id: 'desc' },
    take: 50,
  });
  res.json({ items });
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
  const [active, items, org] = await Promise.all([
    activeGrant(),
    db().supportGrant.findMany({ orderBy: { id: 'desc' }, take: 20 }),
    db().organization.findUnique({ where: { id: orgOf(req) }, select: { ownerUserId: true } }),
  ]);
  res.json({ active, items, maxHours: MAX_SUPPORT_HOURS, isOwner: Boolean(org?.ownerUserId) && org!.ownerUserId === req.auth!.userId });
});

const grantSchema = z.object({ hours: z.number().int().min(1).max(MAX_SUPPORT_HOURS), reason: z.string().trim().min(5).max(300) });

tenantBillingRouter.post('/support-access', requirePermission('core.support.manage'), async (req, res) => {
  const input = parse(grantSchema, req.body);
  const organizationId = orgOf(req);
  const grant = await inTransaction(async () => {
    // Locks the organisation row so two grants cannot be created at once.
    const [org] = await rawQuery<{ ownerUserId: string | null }>(Prisma.sql`SELECT "ownerUserId" FROM organizations WHERE id = ${organizationId}::uuid FOR UPDATE`);
    if (!org?.ownerUserId || org.ownerUserId !== req.auth!.userId) throw new AppError('FORBIDDEN', 'Only the organisation owner can grant TeamGoDevs access to your data');
    if (await activeGrant()) throw conflict('Support access is already granted. Revoke it before granting again.');
    const now = new Date();
    const g = await db().supportGrant.create({
      data: {
        organizationId, reason: input.reason, hours: input.hours, grantedBy: jsonValue({ id: req.auth!.userId, name: req.auth!.userName }),
        startsAt: now, expiresAt: new Date(now.getTime() + input.hours * 3_600_000),
      },
    });
    await audit(req, { action: 'support.granted', entity: 'supportGrant', entityId: g.id, summary: `TeamGoDevs support granted read-only access for ${input.hours} hour${input.hours === 1 ? '' : 's'}: ${input.reason}` });
    return g;
  });
  res.status(201).json(grant);
});

tenantBillingRouter.post('/support-access/:id/revoke', requirePermission('core.support.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Grant');
  const grant = await inTransaction(async () => {
    const locked = await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM support_grants WHERE id = ${id}::uuid AND "organizationId" = ${orgOf(req)}::uuid FOR UPDATE`);
    if (!locked.length) throw notFound('Grant');
    const g = await db().supportGrant.findFirstOrThrow({ where: { id } });
    if (g.revokedAt || g.expiresAt <= new Date()) throw new AppError('INVALID_STATE', 'This grant has already ended');
    const updated = await db().supportGrant.update({ where: { id }, data: { revokedAt: new Date(), revokedBy: jsonValue({ id: req.auth!.userId, name: req.auth!.userName }) } });
    await audit(req, { action: 'support.revoked', entity: 'supportGrant', entityId: g.id, summary: 'TeamGoDevs support access revoked early' });
    return updated;
  });
  res.json(grant);
});
