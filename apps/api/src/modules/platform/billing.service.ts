import type { ClientSession, Types } from 'mongoose';
import { calculateDocument, divRound, financialYear, getModule, missingDependencies, requiredChain, stateCodeOf } from '@godevsflow/shared';
import { AppError, conflict, notFound } from '../../lib/errors';
import { inTransaction } from '../../lib/http';
import { subscriptionStanding } from '../../lib/subscription';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { AuditLog, Branch, ModuleDefinition, ModuleEntitlement, Organization, PlatformAuditLog, Subscription, SubscriptionPlan, User, Warehouse } from '../../models';
import {
  MarketplaceOrder, PlatformBillingSettings, PlatformSequence, SaasBillingAccount, SaasInvoice, type SaasInvoiceDoc,
} from '../../models/platform-billing';

/**
 * TeamGoDevs' SaaS billing: subscription invoices, lifecycle (trial → paid, renewal, plan changes
 * with proration, grace, suspension, reactivation, cancellation) and marketplace module orders.
 *
 * Money is integer paise throughout; GST is computed with the same `calculateDocument` the tenant
 * documents use. These records are TeamGoDevs' books: nothing here posts into a tenant ledger.
 */

export type Interval = 'monthly' | 'annual';
export const DAY_MS = 86_400_000;

export interface Actor {
  kind: 'tenant' | 'platform' | 'system';
  id?: Types.ObjectId;
  name: string;
}

// ---------------------------------------------------------------- small helpers

/** Calendar month/year addition that clamps to the month end (31 Jan + 1 month → 28/29 Feb). */
export function addInterval(d: Date, interval: Interval, count = 1): Date {
  const months = interval === 'annual' ? 12 * count : count;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const targetYear = y + Math.floor(m / 12);
  const targetMonth = ((m % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(d.getUTCDate(), lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}

/** amount × part / whole, rounded half-up, in integer paise. */
export function prorate(amountMinor: number, partMs: number, wholeMs: number): number {
  if (wholeMs <= 0 || partMs <= 0) return 0;
  const part = Math.min(partMs, wholeMs);
  return Number(divRound(BigInt(amountMinor) * BigInt(Math.round(part)), BigInt(Math.round(wholeMs))));
}

export const priceFor = (p: { priceMonthlyMinor?: number | null; priceAnnualMinor?: number | null }, interval: Interval) =>
  (interval === 'annual' ? p.priceAnnualMinor : p.priceMonthlyMinor) ?? 0;

const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const sessionOpt = (session?: ClientSession) => session ?? null;

export async function getBillingSettings(session?: ClientSession) {
  const s = await PlatformBillingSettings.findOneAndUpdate({ key: 'default' }, { $setOnInsert: { key: 'default' } }, { upsert: true, returnDocument: 'after', session: sessionOpt(session) }).lean();
  return s!;
}

async function nextPlatformNumber(series: string, date: Date, session?: ClientSession) {
  const fy = financialYear(date, 4);
  const fyShort = `${fy.slice(2, 4)}-${fy.slice(5)}`;
  const seq = await PlatformSequence.findOneAndUpdate({ key: `${series}:${fy}` }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session: sessionOpt(session) });
  return `${series}/${fyShort}/${String(seq!.value).padStart(5, '0')}`;
}

export async function getAccount(organizationId: Types.ObjectId, session?: ClientSession) {
  const a = await SaasBillingAccount.findOneAndUpdate({ organizationId }, { $setOnInsert: { organizationId } }, { upsert: true, returnDocument: 'after', session: sessionOpt(session) });
  return a!;
}

/** Writes an event into the tenant's own audit log (visible to the tenant). */
export async function tenantAudit(organizationId: Types.ObjectId, actor: Actor, entry: { action: string; entity?: string; entityId?: string; summary: string; changes?: unknown }, session?: ClientSession) {
  await runWithTenant({ organizationId }, () =>
    AuditLog.create([{ actorType: actor.kind === 'tenant' ? 'user' : actor.kind, actorId: actor.id, actorName: actor.name, ...entry }], { session }),
  );
}

export async function platformEvent(actor: Actor, entry: { action: string; entity?: string; entityId?: string; organizationId?: Types.ObjectId; summary: string }, session?: ClientSession) {
  await PlatformAuditLog.create([{ actorId: actor.kind === 'platform' ? actor.id : undefined, actorName: actor.name, ...entry }], { session });
}

function withTenant<T>(organizationId: Types.ObjectId, fn: () => Promise<T>) {
  return runWithTenant({ organizationId }, fn);
}

// ---------------------------------------------------------------- invoices

export interface Charge {
  kind: 'plan' | 'module' | 'setup_fee' | 'proration';
  code?: string;
  description: string;
  amountMinor: number;
  periodStart?: Date;
  periodEnd?: Date;
}

export interface IssueOptions {
  reason: 'conversion' | 'renewal' | 'plan_change' | 'module_purchase' | 'manual';
  charges: Charge[];
  issueDate?: Date;
  periodStart?: Date;
  periodEnd?: Date;
  planCode?: string;
  interval?: Interval;
  affectsStanding?: boolean;
  dedupeKey?: string;
  orderId?: Types.ObjectId;
  /** Apply the tenant's downgrade credit (default true). */
  applyCredit?: boolean;
}

/** Builds totals for a set of charges for a tenant (used for invoices and for previews). */
export async function priceCharges(organizationId: Types.ObjectId, charges: Charge[], creditMinor: number, session?: ClientSession) {
  const [settings, org] = await Promise.all([getBillingSettings(session), Organization.findById(organizationId).session(sessionOpt(session)).lean()]);
  if (!org) throw notFound('Tenant');
  const sellerCode = stateCodeOf(settings.gstin) ?? stateCodeOf(settings.state);
  const buyerCode = stateCodeOf(org.gstin) ?? stateCodeOf(org.address?.state) ?? sellerCode;
  const interState = Boolean(sellerCode && buyerCode && sellerCode !== buyerCode);
  const positive = charges.filter((c) => c.amountMinor > 0);
  const gross = positive.reduce((a, c) => a + c.amountMinor, 0);
  const creditApplied = Math.max(0, Math.min(creditMinor, gross));
  const calc = positive.length
    ? calculateDocument(positive.map((c) => ({ qtyMilli: 1000, unitPriceMinor: c.amountMinor, taxRate: settings.gstRate })), { interState, billDiscountMinor: creditApplied, roundToRupee: true })
    : null;
  return { settings, org, interState, sellerCode, buyerCode, creditApplied, positive, calc };
}

export async function issueInvoice(organizationId: Types.ObjectId, o: IssueOptions, session: ClientSession): Promise<SaasInvoiceDoc | null> {
  if (o.dedupeKey) {
    const existing = await SaasInvoice.findOne({ dedupeKey: o.dedupeKey }).session(session);
    if (existing) return existing;
  }
  const account = await getAccount(organizationId, session);
  const priced = await priceCharges(organizationId, o.charges, o.applyCredit === false ? 0 : account.creditMinor, session);
  const { settings, org, calc } = priced;
  if (!calc) return null;
  const issueDate = o.issueDate ?? new Date();
  const number = await nextPlatformNumber(settings.invoicePrefix || 'TGD', issueDate, session);
  const lines = priced.positive.map((c, i) => {
    const l = calc.lines[i]!;
    return {
      kind: c.kind, code: c.code, description: c.description, periodStart: c.periodStart, periodEnd: c.periodEnd, sac: settings.sac,
      amountMinor: c.amountMinor, discountMinor: l.discountMinor, taxableMinor: l.taxableMinor, taxRate: l.taxRate,
      cgstMinor: l.cgstMinor, sgstMinor: l.sgstMinor, igstMinor: l.igstMinor, totalMinor: l.totalMinor,
    };
  });
  const free = calc.totalMinor === 0;
  const [inv] = await SaasInvoice.create(
    [
      {
        organizationId, number, reason: o.reason, affectsStanding: o.affectsStanding ?? o.reason !== 'module_purchase',
        status: free ? 'paid' : 'due', paidAt: free ? issueDate : undefined,
        issueDate, dueDate: new Date(issueDate.getTime() + (settings.paymentTermsDays ?? 7) * DAY_MS),
        periodStart: o.periodStart, periodEnd: o.periodEnd, planCode: o.planCode, interval: o.interval,
        seller: { legalName: settings.legalName, gstin: settings.gstin, pan: settings.pan, state: settings.state, stateCode: priced.sellerCode, address: settings.address, email: settings.email, phone: settings.phone },
        billTo: { name: org.name, legalName: org.legalName, gstin: org.gstin, state: org.address?.state, stateCode: priced.buyerCode, address: org.address, email: org.email },
        placeOfSupply: priced.buyerCode, interState: priced.interState,
        lines, creditAppliedMinor: priced.creditApplied,
        subtotalMinor: calc.subtotalMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor,
        taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        orderId: o.orderId, dedupeKey: o.dedupeKey, bank: settings.bank,
      },
    ],
    { session },
  );
  if (priced.creditApplied > 0) await SaasBillingAccount.updateOne({ _id: account._id }, { $inc: { creditMinor: -priced.creditApplied } }, { session });
  return inv!;
}

// ---------------------------------------------------------------- plan & entitlement checks

async function usageOf(organizationId: Types.ObjectId, session?: ClientSession) {
  return withTenant(organizationId, async () => {
    const [users, branches, warehouses] = await Promise.all([
      User.countDocuments({ status: 'active' }).session(sessionOpt(session)),
      Branch.countDocuments({ archivedAt: null }).session(sessionOpt(session)),
      Warehouse.countDocuments({ archivedAt: null }).session(sessionOpt(session)),
    ]);
    return { users, branches, warehouses };
  });
}

type PlanLean = NonNullable<Awaited<ReturnType<typeof loadPlan>>>;
async function loadPlan(planId: Types.ObjectId | string, session?: ClientSession) {
  return SubscriptionPlan.findById(planId).session(sessionOpt(session)).lean();
}

/** Refuses a plan whose limits are below current usage, or that would drop modules still in use. */
async function assertPlanFits(organizationId: Types.ObjectId, plan: PlanLean, addonIds: string[], session?: ClientSession) {
  const usage = await usageOf(organizationId, session);
  for (const k of ['users', 'branches', 'warehouses'] as const) {
    const limit = plan.limits?.[k];
    if (limit != null && usage[k] > limit) {
      throw new AppError('LIMIT_REACHED', `The ${plan.name} plan allows ${limit} ${k}; you have ${usage[k]}. Reduce them first.`, { kind: k, limit, used: usage[k] });
    }
  }
  const included = new Set(plan.includedModules ?? []);
  const ents = await withTenant(organizationId, () => ModuleEntitlement.find({ source: 'plan' }).session(sessionOpt(session)).lean());
  const lostActive = ents.filter((e) => !included.has(e.moduleId) && !addonIds.includes(e.moduleId) && e.status === 'activated').map((e) => e.moduleId);
  if (lostActive.length) {
    throw conflict(`The ${plan.name} plan does not include ${lostActive.map((m) => getModule(m)?.name ?? m).join(', ')}. Deactivate ${lostActive.length > 1 ? 'them' : 'it'} or buy ${lostActive.length > 1 ? 'them' : 'it'} as add-ons first.`, { modules: lostActive });
  }
}

/** Aligns plan entitlements with `plan`: grants newly included modules, drops unused ones it no longer includes. */
async function applyPlanEntitlements(organizationId: Types.ObjectId, plan: PlanLean, session: ClientSession) {
  const included = new Set(plan.includedModules ?? []);
  const published = new Set((await ModuleDefinition.find({ lifecycle: 'published' }, { moduleId: 1 }).session(session).lean()).map((m) => m.moduleId));
  const account = await getAccount(organizationId, session);
  await withTenant(organizationId, async () => {
    await ModuleEntitlement.deleteMany({ source: 'plan', moduleId: { $nin: [...included] }, status: { $ne: 'activated' } }, { session });
    for (const moduleId of included) {
      if (!published.has(moduleId)) continue;
      await ModuleEntitlement.updateOne({ moduleId }, { $setOnInsert: { status: 'available', source: 'plan' } }, { upsert: true, session });
      // A module bought as an add-on that the new plan includes is no longer billed separately.
      await ModuleEntitlement.updateOne({ moduleId, source: 'addon' }, { $set: { source: 'plan' } }, { session });
    }
  });
  const kept = account.addons.filter((a) => !included.has(a.moduleId));
  if (kept.length !== account.addons.length) {
    account.set('addons', kept);
    await account.save({ session });
  }
}

async function addonCharges(organizationId: Types.ObjectId, interval: Interval, start: Date, end: Date, session?: ClientSession): Promise<Charge[]> {
  const account = await getAccount(organizationId, session);
  const ids = account.addons.map((a) => a.moduleId);
  if (!ids.length) return [];
  const defs = await ModuleDefinition.find({ moduleId: { $in: ids } }).session(sessionOpt(session)).lean();
  return defs
    .filter((d) => priceFor(d, interval) > 0)
    .map((d) => ({ kind: 'module' as const, code: d.moduleId, description: `${d.name} add-on (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`, amountMinor: priceFor(d, interval), periodStart: start, periodEnd: end }));
}

async function hasChargedSetupFee(organizationId: Types.ObjectId, session?: ClientSession) {
  return Boolean(await SaasInvoice.exists({ organizationId, status: { $ne: 'void' }, 'lines.kind': 'setup_fee' }).session(sessionOpt(session)));
}

// ---------------------------------------------------------------- subscribe / convert / change plan

export interface PlanChangeInput {
  planId: string;
  interval: Interval;
}

export interface PlanChangeQuote {
  mode: 'subscribe' | 'switch_trial' | 'change';
  charges: Charge[];
  creditToAddMinor: number;
  periodStart: Date;
  periodEnd: Date;
  totals: { taxableMinor: number; taxMinor: number; totalMinor: number; creditAppliedMinor: number };
}

/**
 * Works out what moving to `input` costs right now, without changing anything.
 *  - trial / cancelled / expired → a paid subscription starts today (plan + setup fee once + add-ons).
 *  - trialing and only switching plan → no charge, the trial continues on the new plan.
 *  - active, same interval → prorated difference for the rest of the period (upgrade charges, downgrade credits).
 *  - active, interval change → unused value credited, a new period starts today at the new price.
 */
export async function quotePlanChange(organizationId: Types.ObjectId, input: PlanChangeInput, now = new Date(), opts: { convert?: boolean } = {}, session?: ClientSession) {
  const plan = await loadPlan(input.planId, session);
  if (!plan || plan.status !== 'active') throw new AppError('VALIDATION_FAILED', 'Choose an active plan', { fields: { planId: 'Not available' } });
  const sub = await withTenant(organizationId, () => Subscription.findOne({}).session(sessionOpt(session)).lean());
  if (!sub) throw notFound('Subscription');
  const account = await getAccount(organizationId, session);
  const currentPlan = await loadPlan(sub.planId, session);
  const interval = input.interval;
  let mode: PlanChangeQuote['mode'];
  const charges: Charge[] = [];
  let creditToAdd = 0;
  let periodStart = sub.currentPeriodStart;
  let periodEnd = sub.currentPeriodEnd;

  if (sub.status === 'past_due' || sub.status === 'suspended') {
    throw new AppError('INVALID_STATE', 'Pay the overdue invoice before changing your plan');
  }
  if (sub.status === 'trialing' && !opts.convert) {
    if (String(sub.planId) === String(plan._id)) throw conflict('You are already trying this plan. Choose "Subscribe" to start paying for it.');
    mode = 'switch_trial';
  } else if (sub.status !== 'active') {
    mode = 'subscribe';
    periodStart = now;
    periodEnd = addInterval(now, interval);
    charges.push({ kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(periodStart)} – ${fmtDate(periodEnd)}`, amountMinor: priceFor(plan, interval), periodStart, periodEnd });
    if ((plan.setupFeeMinor ?? 0) > 0 && !(await hasChargedSetupFee(organizationId, session))) {
      charges.push({ kind: 'setup_fee', code: plan.code, description: `One-time setup fee (${plan.name})`, amountMinor: plan.setupFeeMinor! });
    }
    charges.push(...(await addonCharges(organizationId, interval, periodStart, periodEnd, session)));
  } else {
    mode = 'change';
    if (String(sub.planId) === String(plan._id) && sub.interval === interval) throw conflict('This is already your plan');
    const oldInterval = (sub.interval ?? 'monthly') as Interval;
    const whole = sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime();
    const remaining = Math.max(0, sub.currentPeriodEnd.getTime() - now.getTime());
    const oldPrice = currentPlan ? priceFor(currentPlan, oldInterval) : 0;
    if (oldInterval === interval) {
      const diffMinor = prorate(priceFor(plan, interval), remaining, whole) - prorate(oldPrice, remaining, whole);
      if (diffMinor > 0) {
        charges.push({ kind: 'proration', code: plan.code, description: `Upgrade ${currentPlan?.name ?? sub.planCode} → ${plan.name}, prorated ${fmtDate(now)} – ${fmtDate(sub.currentPeriodEnd)}`, amountMinor: diffMinor, periodStart: now, periodEnd: sub.currentPeriodEnd });
      } else creditToAdd = -diffMinor;
    } else {
      // New billing cycle from today: unused value of the old plan and add-ons becomes credit.
      creditToAdd = prorate(oldPrice, remaining, whole);
      const oldAddons = await addonCharges(organizationId, oldInterval, now, sub.currentPeriodEnd, session);
      for (const a of oldAddons) creditToAdd += prorate(a.amountMinor, remaining, whole);
      periodStart = now;
      periodEnd = addInterval(now, interval);
      charges.push({ kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(periodStart)} – ${fmtDate(periodEnd)}`, amountMinor: priceFor(plan, interval), periodStart, periodEnd });
      charges.push(...(await addonCharges(organizationId, interval, periodStart, periodEnd, session)));
    }
  }
  const creditAvailable = account.creditMinor + creditToAdd;
  const priced = await priceCharges(organizationId, charges, creditAvailable, session);
  const quote: PlanChangeQuote = {
    mode, charges, creditToAddMinor: creditToAdd, periodStart, periodEnd,
    totals: { taxableMinor: priced.calc?.taxableMinor ?? 0, taxMinor: priced.calc?.taxMinor ?? 0, totalMinor: priced.calc?.totalMinor ?? 0, creditAppliedMinor: priced.creditApplied },
  };
  return { plan, sub, quote };
}

export async function changePlan(organizationId: Types.ObjectId, input: PlanChangeInput, actor: Actor, opts: { convert?: boolean } = {}) {
  return inTransaction(async (session) => {
    const now = new Date();
    const { plan, sub: before, quote } = await quotePlanChange(organizationId, input, now, opts, session);
    const account = await getAccount(organizationId, session);
    await assertPlanFits(organizationId, plan, account.addons.map((a) => a.moduleId), session);
    if (quote.creditToAddMinor > 0) await SaasBillingAccount.updateOne({ organizationId }, { $inc: { creditMinor: quote.creditToAddMinor } }, { session });

    let invoice: SaasInvoiceDoc | null = null;
    if (quote.charges.length) {
      invoice = await issueInvoice(organizationId, {
        reason: quote.mode === 'subscribe' ? 'conversion' : 'plan_change', charges: quote.charges, issueDate: now,
        periodStart: quote.periodStart, periodEnd: quote.periodEnd, planCode: plan.code, interval: input.interval,
      }, session);
    }
    const sub = await withTenant(organizationId, async () => {
      const s = await Subscription.findOne({}).session(session);
      if (!s) throw notFound('Subscription');
      s.set({ planId: plan._id, planCode: plan.code, interval: input.interval, limits: plan.limits, graceEndsAt: undefined });
      if (quote.mode === 'subscribe') s.set({ status: 'active', currentPeriodStart: quote.periodStart, currentPeriodEnd: quote.periodEnd });
      else if (quote.mode === 'change') s.set({ currentPeriodStart: quote.periodStart, currentPeriodEnd: quote.periodEnd });
      await s.save({ session });
      return s;
    });
    await applyPlanEntitlements(organizationId, plan, session);
    if (quote.mode === 'subscribe') await SaasBillingAccount.updateOne({ organizationId }, { $set: { cancelAtPeriodEnd: false }, $unset: { cancelRequestedAt: 1, cancelReason: 1 } }, { session });
    const verb = quote.mode === 'subscribe' ? 'Subscribed to' : quote.mode === 'switch_trial' ? 'Trial switched to' : 'Plan changed to';
    const summary = `${verb} ${plan.name} (${input.interval})${invoice ? `; invoice ${invoice.number}` : ''}${quote.creditToAddMinor > 0 ? `; credit ₹${(quote.creditToAddMinor / 100).toFixed(2)}` : ''}`;
    await tenantAudit(organizationId, actor, { action: quote.mode === 'subscribe' ? 'subscription.subscribed' : 'subscription.plan_changed', entity: 'subscription', entityId: String(sub._id), summary, changes: { plan: { from: before.planCode, to: plan.code }, interval: { from: before.interval, to: input.interval } } }, session);
    await platformEvent(actor, { action: quote.mode === 'subscribe' ? 'billing.subscribed' : 'billing.plan_changed', entity: 'subscription', entityId: String(sub._id), organizationId, summary }, session);
    return { subscription: sub, invoice, quote };
  });
}

export async function setCancelAtPeriodEnd(organizationId: Types.ObjectId, cancel: boolean, actor: Actor, reason?: string) {
  return inTransaction(async (session) => {
    const sub = await withTenant(organizationId, () => Subscription.findOne({}).session(session).lean());
    if (!sub) throw notFound('Subscription');
    if (sub.status !== 'active' && sub.status !== 'past_due') throw new AppError('INVALID_STATE', 'Only a paid subscription can be cancelled at the end of its period');
    const account = await getAccount(organizationId, session);
    if (account.cancelAtPeriodEnd === cancel) throw conflict(cancel ? 'Cancellation is already scheduled' : 'No cancellation is scheduled');
    account.set(cancel ? { cancelAtPeriodEnd: true, cancelRequestedAt: new Date(), cancelReason: reason } : { cancelAtPeriodEnd: false, cancelRequestedAt: undefined, cancelReason: undefined });
    await account.save({ session });
    const summary = cancel ? `Cancellation scheduled for ${fmtDate(sub.currentPeriodEnd)}${reason ? `: ${reason}` : ''}` : 'Scheduled cancellation withdrawn';
    await tenantAudit(organizationId, actor, { action: cancel ? 'subscription.cancel_scheduled' : 'subscription.cancel_withdrawn', entity: 'subscription', entityId: String(sub._id), summary }, session);
    await platformEvent(actor, { action: cancel ? 'billing.cancel_scheduled' : 'billing.cancel_withdrawn', organizationId, summary }, session);
    return account;
  });
}

export async function setAddonRemoval(organizationId: Types.ObjectId, moduleId: string, remove: boolean, actor: Actor) {
  return inTransaction(async (session) => {
    const account = await getAccount(organizationId, session);
    const addon = account.addons.find((a) => a.moduleId === moduleId);
    if (!addon) throw notFound('Add-on');
    if (remove) {
      const active = await withTenant(organizationId, async () => (await ModuleEntitlement.find({ status: 'activated' }, { moduleId: 1 }).session(session).lean()).map((e) => e.moduleId));
      const dependants = active.filter((id) => id !== moduleId && getModule(id) && requiredChain(id).includes(moduleId));
      if (dependants.length) throw conflict(`${dependants.map((d) => getModule(d)?.name ?? d).join(', ')} depend${dependants.length === 1 ? 's' : ''} on this module`, { dependants });
    }
    addon.removeAtPeriodEnd = remove;
    await account.save({ session });
    const name = getModule(moduleId)?.name ?? moduleId;
    await tenantAudit(organizationId, actor, { action: remove ? 'addon.removal_scheduled' : 'addon.removal_withdrawn', entity: 'module', entityId: moduleId, summary: remove ? `${name} add-on will end with the current period` : `${name} add-on kept` }, session);
    return account;
  });
}

// ---------------------------------------------------------------- marketplace

export async function marketplaceQuote(organizationId: Types.ObjectId, moduleId: string, now = new Date(), session?: ClientSession) {
  const code = getModule(moduleId);
  const def = await ModuleDefinition.findOne({ moduleId }).session(sessionOpt(session)).lean();
  if (!code || !def || def.lifecycle !== 'published' || !code.implemented || code.alwaysOn) throw notFound('Module');
  const [sub, ents] = await withTenant(organizationId, () => Promise.all([
    Subscription.findOne({}).session(sessionOpt(session)).lean(),
    ModuleEntitlement.find({}).session(sessionOpt(session)).lean(),
  ]));
  if (!sub) throw notFound('Subscription');
  const entitled = new Map(ents.map((e) => [e.moduleId, e]));
  const own = entitled.get(moduleId);
  if (own) {
    throw conflict(own.status === 'suspended' ? 'This module is suspended by TeamGoDevs for your organisation. Contact support.' : 'This module is already part of your subscription');
  }
  const chain = [...requiredChain(moduleId).filter((m) => m !== 'core'), moduleId];
  const toBuy = chain.filter((m) => !entitled.has(m));
  const defs = await ModuleDefinition.find({ moduleId: { $in: toBuy } }).session(sessionOpt(session)).lean();
  const unavailable = toBuy.filter((m) => !defs.some((d) => d.moduleId === m && d.lifecycle === 'published'));
  if (unavailable.length) throw conflict(`Needs ${unavailable.map((m) => getModule(m)?.name ?? m).join(', ')}, which is not available to buy yet`);
  const suspendedDeps = chain.filter((m) => entitled.get(m)?.status === 'suspended');
  if (suspendedDeps.length) throw conflict(`Needs ${suspendedDeps.map((m) => getModule(m)?.name ?? m).join(', ')}, which TeamGoDevs has suspended for your organisation`);
  const interval = (sub.interval ?? 'monthly') as Interval;
  const whole = sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime();
  // Charge for the rest of the current period (at least one day); renewals bill the full price.
  const remaining = Math.max(DAY_MS, sub.currentPeriodEnd.getTime() - now.getTime());
  const charges: Charge[] = toBuy.map((m) => {
    const d = defs.find((x) => x.moduleId === m)!;
    const full = priceFor(d, interval);
    return {
      kind: 'module', code: m, amountMinor: prorate(full, remaining, whole),
      description: `${d.name} add-on · ${fmtDate(now)} – ${fmtDate(sub.currentPeriodEnd)} (prorated from ${interval} price)`,
      periodStart: now, periodEnd: sub.currentPeriodEnd,
    };
  });
  return { moduleIds: toBuy, chain, charges, interval, sub, defs };
}

/** Activates the modules of a paid order in dependency order. Backend entitlements are the only source of truth. */
async function activatePurchasedModules(organizationId: Types.ObjectId, moduleIds: string[], requested: string, actorId: Types.ObjectId | undefined, session: ClientSession) {
  const chain = [...requiredChain(requested).filter((m) => m !== 'core'), requested];
  const activated: string[] = [];
  const account = await getAccount(organizationId, session);
  for (const m of moduleIds) if (!account.addons.some((a) => a.moduleId === m)) account.addons.push({ moduleId: m, since: new Date(), removeAtPeriodEnd: false });
  await account.save({ session });
  await withTenant(organizationId, async () => {
    const active = (await ModuleEntitlement.find({ status: 'activated' }, { moduleId: 1 }).session(session).lean()).map((e) => e.moduleId);
    for (const m of chain) {
      const existing = await ModuleEntitlement.findOne({ moduleId: m }).session(session);
      if (!existing && !moduleIds.includes(m)) continue;
      if (existing && (existing.status === 'suspended' || existing.status === 'activated')) continue;
      // A module whose dependencies are not active stays entitled ("available") for the tenant to activate later.
      const ready = missingDependencies(m, active).length === 0;
      if (!existing) {
        await ModuleEntitlement.create([{ moduleId: m, status: ready ? 'activated' : 'available', source: 'addon', ...(ready ? { activatedAt: new Date(), activatedBy: actorId } : {}) }], { session });
      } else if (ready) {
        existing.set({ status: 'activated', activatedAt: new Date(), activatedBy: actorId, deactivatedAt: undefined });
        await existing.save({ session });
      }
      if (!ready) continue;
      active.push(m);
      activated.push(m);
    }
  });
  return activated;
}

export async function createMarketplaceOrder(organizationId: Types.ObjectId, moduleId: string, actor: Actor, idempotencyKey?: string) {
  if (idempotencyKey) {
    const prior = await MarketplaceOrder.findOne({ organizationId, idempotencyKey }).lean();
    if (prior) return { order: prior, invoice: prior.invoiceId ? await SaasInvoice.findById(prior.invoiceId).lean() : null, replayed: true };
  }
  return inTransaction(async (session) => {
    const sub = await withTenant(organizationId, () => Subscription.findOne({}).session(session).lean());
    if (subscriptionStanding(sub) === 'lapsed') throw new AppError('SUBSCRIPTION_INACTIVE', 'Renew your subscription before buying modules');
    const open = await MarketplaceOrder.findOne({ organizationId, requestedModuleId: moduleId, status: { $in: ['awaiting_payment', 'payment_submitted'] } }).session(session).lean();
    if (open) throw conflict(`Order ${open.number} for this module is already waiting for payment`);
    const q = await marketplaceQuote(organizationId, moduleId, new Date(), session);
    const settings = await getBillingSettings(session);
    const number = await nextPlatformNumber(`${settings.invoicePrefix || 'TGD'}-ORD`, new Date(), session);
    const [order] = await MarketplaceOrder.create([{
      organizationId, number, moduleIds: q.moduleIds, requestedModuleId: moduleId, status: 'awaiting_payment',
      requestedBy: { id: actor.id, name: actor.name }, idempotencyKey,
    }], { session });
    const invoice = await issueInvoice(organizationId, { reason: 'module_purchase', charges: q.charges, orderId: order!._id, affectsStanding: false, interval: q.interval }, session);
    const names = q.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
    let activated: string[] = [];
    if (!invoice || invoice.status === 'paid') {
      // Free modules (or fully covered by credit) activate straight away.
      activated = await activatePurchasedModules(organizationId, q.moduleIds, moduleId, actor.id, session);
      order!.set({ status: 'paid', activatedAt: new Date() });
    }
    if (invoice) order!.invoiceId = invoice._id;
    await order!.save({ session });
    await tenantAudit(organizationId, actor, { action: 'marketplace.order_created', entity: 'marketplaceOrder', entityId: String(order!._id), summary: `Ordered ${names} (${order!.number})${invoice ? `; invoice ${invoice.number} ₹${(invoice.totalMinor / 100).toFixed(2)}` : ''}` }, session);
    await platformEvent(actor, { action: 'marketplace.order_created', entity: 'marketplaceOrder', entityId: String(order!._id), organizationId, summary: `${order!.number}: ${names}` }, session);
    return { order: order!.toObject(), invoice: invoice?.toObject() ?? null, activated, replayed: false };
  });
}

export async function cancelMarketplaceOrder(orderId: Types.ObjectId, actor: Actor, reason: string, organizationId?: Types.ObjectId) {
  return inTransaction(async (session) => {
    const order = await MarketplaceOrder.findOne({ _id: orderId, ...(organizationId ? { organizationId } : {}) }).session(session);
    if (!order) throw notFound('Order');
    if (order.status !== 'awaiting_payment' && order.status !== 'payment_submitted') throw new AppError('INVALID_STATE', `Order is ${order.status.replace('_', ' ')} and cannot be cancelled`);
    order.set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: reason });
    await order.save({ session });
    if (order.invoiceId) await SaasInvoice.updateOne({ _id: order.invoiceId, status: 'due' }, { $set: { status: 'void', voidReason: `Order cancelled: ${reason}` } }, { session });
    await tenantAudit(order.organizationId, actor, { action: 'marketplace.order_cancelled', entity: 'marketplaceOrder', entityId: String(order._id), summary: `Order ${order.number} cancelled: ${reason}` }, session);
    await platformEvent(actor, { action: 'marketplace.order_cancelled', entity: 'marketplaceOrder', entityId: String(order._id), organizationId: order.organizationId, summary: `${order.number} cancelled: ${reason}` }, session);
    return order;
  });
}

// ---------------------------------------------------------------- payments

export interface PaymentInput {
  method: 'bank_transfer' | 'upi' | 'other';
  reference: string;
  paidOn?: Date;
}

/** Tenant reports a bank transfer / UPI payment; a platform admin confirms it against the bank statement. */
export async function submitPayment(organizationId: Types.ObjectId, invoiceId: Types.ObjectId, input: PaymentInput, actor: Actor) {
  return inTransaction(async (session) => {
    const inv = await SaasInvoice.findOne({ _id: invoiceId, organizationId }).session(session);
    if (!inv) throw notFound('Invoice');
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', `Invoice is ${inv.status}`);
    const same = inv.payments.find((p) => p.status === 'submitted' && p.reference === input.reference);
    if (same) return inv; // idempotent resubmission
    if (inv.payments.some((p) => p.status === 'submitted')) throw conflict('A payment for this invoice is already waiting for confirmation');
    inv.payments.push({
      method: input.method, reference: input.reference, amountMinor: inv.totalMinor - inv.amountPaidMinor, paidOn: input.paidOn ?? new Date(),
      submittedBy: { kind: 'tenant', id: actor.id, name: actor.name }, submittedAt: new Date(), status: 'submitted',
    });
    await inv.save({ session });
    if (inv.orderId) await MarketplaceOrder.updateOne({ _id: inv.orderId, status: 'awaiting_payment' }, { $set: { status: 'payment_submitted' } }, { session });
    await tenantAudit(organizationId, actor, { action: 'billing.payment_submitted', entity: 'saasInvoice', entityId: String(inv._id), summary: `Payment reference ${input.reference} submitted for ${inv.number}` }, session);
    await platformEvent(actor, { action: 'billing.payment_submitted', entity: 'saasInvoice', entityId: String(inv._id), organizationId, summary: `${inv.number}: ${input.method} ${input.reference}` }, session);
    return inv;
  });
}

/** Restores a past-due or suspended subscription once no standing invoice is overdue. */
async function reactivateIfSettled(organizationId: Types.ObjectId, actor: Actor, now: Date, session: ClientSession) {
  const overdue = await SaasInvoice.exists({ organizationId, status: 'due', affectsStanding: true, dueDate: { $lt: now } }).session(session);
  if (overdue) return false;
  const sub = await withTenant(organizationId, () => Subscription.findOne({}).session(session));
  if (!sub || (sub.status !== 'past_due' && sub.status !== 'suspended')) return false;
  const wasSuspended = sub.status === 'suspended';
  sub.set({ status: 'active', graceEndsAt: undefined });
  await withTenant(organizationId, () => sub.save({ session }));
  await SaasBillingAccount.updateOne({ organizationId }, { $unset: { suspendedForNonPaymentAt: 1 } }, { session });
  const summary = wasSuspended ? 'Subscription reactivated after payment' : 'Overdue payment settled';
  await tenantAudit(organizationId, actor, { action: 'subscription.reactivated', entity: 'subscription', entityId: String(sub._id), summary }, session);
  await platformEvent(actor, { action: 'billing.reactivated', organizationId, summary }, session);
  return true;
}

export async function confirmPayment(invoiceId: Types.ObjectId, input: { paymentId?: string } & Partial<PaymentInput>, actor: Actor) {
  return inTransaction(async (session) => {
    const inv = await SaasInvoice.findById(invoiceId).session(session);
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'paid' && input.paymentId && inv.payments.some((p) => String(p._id) === input.paymentId && p.status === 'confirmed')) {
      return { invoice: inv, activated: [] as string[], replayed: true };
    }
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', `Invoice is ${inv.status}`);
    const now = new Date();
    if (input.paymentId) {
      const p = inv.payments.find((x) => String(x._id) === input.paymentId);
      if (!p || p.status !== 'submitted') throw notFound('Submitted payment');
      p.set({ status: 'confirmed', confirmedBy: { id: actor.id, name: actor.name }, confirmedAt: now });
    } else {
      if (!input.method || !input.reference) throw new AppError('VALIDATION_FAILED', 'Enter the payment method and reference', { fields: { reference: 'Required' } });
      // A direct record supersedes any reference still waiting.
      for (const p of inv.payments) if (p.status === 'submitted') p.set({ status: 'rejected', rejectReason: 'Superseded by a payment recorded by TeamGoDevs' });
      inv.payments.push({
        method: input.method, reference: input.reference, amountMinor: inv.totalMinor - inv.amountPaidMinor, paidOn: input.paidOn ?? now,
        submittedBy: { kind: 'platform', id: actor.id, name: actor.name }, submittedAt: now, status: 'confirmed', confirmedBy: { id: actor.id, name: actor.name }, confirmedAt: now,
      });
    }
    inv.set({ status: 'paid', amountPaidMinor: inv.totalMinor, paidAt: now });
    await inv.save({ session });

    let activated: string[] = [];
    if (inv.orderId) {
      const order = await MarketplaceOrder.findById(inv.orderId).session(session);
      if (order && order.status !== 'cancelled' && order.status !== 'paid') {
        activated = await activatePurchasedModules(inv.organizationId, order.moduleIds, order.requestedModuleId, undefined, session);
        order.set({ status: 'paid', activatedAt: now });
        await order.save({ session });
        const names = order.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
        await tenantAudit(inv.organizationId, actor, { action: 'marketplace.order_paid', entity: 'marketplaceOrder', entityId: String(order._id), summary: `${order.number} paid; ${names} ${activated.length ? `activated (${activated.map((m) => getModule(m)?.name ?? m).join(', ')})` : 'available to activate'}` }, session);
      }
    }
    await tenantAudit(inv.organizationId, actor, { action: 'billing.payment_confirmed', entity: 'saasInvoice', entityId: String(inv._id), summary: `Payment for ${inv.number} confirmed by TeamGoDevs` }, session);
    await platformEvent(actor, { action: 'billing.payment_confirmed', entity: 'saasInvoice', entityId: String(inv._id), organizationId: inv.organizationId, summary: `${inv.number} paid (₹${(inv.totalMinor / 100).toFixed(2)})` }, session);
    if (inv.affectsStanding) await reactivateIfSettled(inv.organizationId, actor, now, session);
    return { invoice: inv, activated, replayed: false };
  });
}

export async function rejectPayment(invoiceId: Types.ObjectId, paymentId: string, reason: string, actor: Actor) {
  return inTransaction(async (session) => {
    const inv = await SaasInvoice.findById(invoiceId).session(session);
    if (!inv) throw notFound('Invoice');
    const p = inv.payments.find((x) => String(x._id) === paymentId);
    if (!p || p.status !== 'submitted') throw notFound('Submitted payment');
    p.set({ status: 'rejected', rejectReason: reason, confirmedBy: { id: actor.id, name: actor.name }, confirmedAt: new Date() });
    await inv.save({ session });
    if (inv.orderId) await MarketplaceOrder.updateOne({ _id: inv.orderId, status: 'payment_submitted' }, { $set: { status: 'awaiting_payment' } }, { session });
    await tenantAudit(inv.organizationId, actor, { action: 'billing.payment_rejected', entity: 'saasInvoice', entityId: String(inv._id), summary: `Payment reference ${p.reference} for ${inv.number} was not found: ${reason}` }, session);
    await platformEvent(actor, { action: 'billing.payment_rejected', entity: 'saasInvoice', entityId: String(inv._id), organizationId: inv.organizationId, summary: `${inv.number}: ${p.reference} rejected (${reason})` }, session);
    return inv;
  });
}

export async function voidInvoice(invoiceId: Types.ObjectId, reason: string, actor: Actor) {
  return inTransaction(async (session) => {
    const inv = await SaasInvoice.findById(invoiceId).session(session);
    if (!inv) throw notFound('Invoice');
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', 'Only unpaid invoices can be voided');
    inv.set({ status: 'void', voidReason: reason });
    await inv.save({ session });
    if (inv.creditAppliedMinor) await SaasBillingAccount.updateOne({ organizationId: inv.organizationId }, { $inc: { creditMinor: inv.creditAppliedMinor } }, { session });
    if (inv.orderId) await MarketplaceOrder.updateOne({ _id: inv.orderId, status: { $in: ['awaiting_payment', 'payment_submitted'] } }, { $set: { status: 'cancelled', cancelledAt: new Date(), cancelReason: `Invoice voided: ${reason}` } }, { session });
    await tenantAudit(inv.organizationId, actor, { action: 'billing.invoice_voided', entity: 'saasInvoice', entityId: String(inv._id), summary: `Invoice ${inv.number} voided by TeamGoDevs: ${reason}` }, session);
    await platformEvent(actor, { action: 'billing.invoice_voided', entity: 'saasInvoice', entityId: String(inv._id), organizationId: inv.organizationId, summary: `${inv.number} voided: ${reason}` }, session);
    if (inv.affectsStanding) await reactivateIfSettled(inv.organizationId, actor, new Date(), session);
    return inv;
  });
}

// ---------------------------------------------------------------- renewals job

export interface RenewalSummary {
  checked: number;
  renewed: number;
  invoices: string[];
  cancelled: number;
  pastDue: number;
  suspended: number;
  addonsRemoved: number;
  errors: { organizationId: string; message: string }[];
}

const JOB: Actor = { kind: 'system', name: 'Subscription renewal job' };

/** Ends add-ons the tenant asked to drop, unless another active module still depends on them. */
async function dropScheduledAddons(organizationId: Types.ObjectId, session: ClientSession) {
  const account = await getAccount(organizationId, session);
  const leaving = account.addons.filter((a) => a.removeAtPeriodEnd).map((a) => a.moduleId);
  if (!leaving.length) return 0;
  let removed = 0;
  await withTenant(organizationId, async () => {
    for (const moduleId of leaving) {
      const active = (await ModuleEntitlement.find({ status: 'activated' }, { moduleId: 1 }).session(session).lean()).map((e) => e.moduleId);
      if (active.some((id) => id !== moduleId && getModule(id) && requiredChain(id).includes(moduleId))) continue;
      await ModuleEntitlement.deleteOne({ moduleId, source: 'addon' }, { session });
      account.set('addons', account.addons.filter((a) => a.moduleId !== moduleId));
      removed++;
      await AuditLog.create([{ actorType: 'system', actorName: JOB.name, action: 'addon.removed', entity: 'module', entityId: moduleId, summary: `${getModule(moduleId)?.name ?? moduleId} add-on ended with the billing period (data kept)` }], { session });
    }
  });
  await account.save({ session });
  return removed;
}

async function advanceOne(organizationId: Types.ObjectId, now: Date, out: RenewalSummary) {
  await inTransaction(async (session) => {
    const settings = await getBillingSettings(session);
    const sub = await withTenant(organizationId, () => Subscription.findOne({}).session(session));
    if (!sub || (sub.status !== 'active' && sub.status !== 'past_due')) return;
    const account = await getAccount(organizationId, session);

    // 1. Period end: cancel or renew.
    if (sub.currentPeriodEnd <= now) {
      if (account.cancelAtPeriodEnd) {
        sub.set({ status: 'cancelled', graceEndsAt: undefined });
        await withTenant(organizationId, () => sub.save({ session }));
        account.set({ cancelAtPeriodEnd: false });
        await account.save({ session });
        out.cancelled++;
        await tenantAudit(organizationId, JOB, { action: 'subscription.cancelled', entity: 'subscription', entityId: String(sub._id), summary: 'Subscription ended at the close of the billing period as requested. Your data is kept.' }, session);
        await platformEvent(JOB, { action: 'billing.cancelled', organizationId, summary: 'Cancelled at period end' }, session);
        return;
      }
      out.addonsRemoved += await dropScheduledAddons(organizationId, session);
      const interval = (sub.interval ?? 'monthly') as Interval;
      let start = sub.currentPeriodEnd;
      // After a long gap (e.g. reactivated after suspension) start a fresh period today instead of back-billing.
      if (addInterval(start, interval) <= now) start = now;
      const end = addInterval(start, interval);
      const plan = await loadPlan(sub.planId, session);
      if (!plan) throw new Error(`Plan ${sub.planCode} not found`);
      const charges: Charge[] = [
        { kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`, amountMinor: priceFor(plan, interval), periodStart: start, periodEnd: end },
        ...(await addonCharges(organizationId, interval, start, end, session)),
      ];
      const inv = await issueInvoice(organizationId, {
        reason: 'renewal', charges, issueDate: now, periodStart: start, periodEnd: end, planCode: plan.code, interval,
        dedupeKey: `renewal:${String(organizationId)}:${start.toISOString()}`,
      }, session);
      sub.set({ currentPeriodStart: start, currentPeriodEnd: end });
      await withTenant(organizationId, () => sub.save({ session }));
      out.renewed++;
      if (inv) {
        out.invoices.push(inv.number);
        await tenantAudit(organizationId, JOB, { action: 'billing.invoice_issued', entity: 'saasInvoice', entityId: String(inv._id), summary: `Renewal invoice ${inv.number} for ${fmtDate(start)} – ${fmtDate(end)}, due ${fmtDate(inv.dueDate)}` }, session);
        await platformEvent(JOB, { action: 'billing.renewed', entity: 'saasInvoice', entityId: String(inv._id), organizationId, summary: `${inv.number} issued` }, session);
      }
    }

    // 2. Overdue subscription invoices: grace period, then suspension (data is kept).
    const overdue = await SaasInvoice.find({ organizationId, status: 'due', affectsStanding: true, dueDate: { $lt: now } }).sort({ dueDate: 1 }).session(session).lean();
    if (!overdue.length) return;
    const graceEnd = new Date(overdue[0]!.dueDate.getTime() + (settings.graceDays ?? 7) * DAY_MS);
    if (graceEnd <= now) {
      sub.set({ status: 'suspended', graceEndsAt: graceEnd });
      await withTenant(organizationId, () => sub.save({ session }));
      await SaasBillingAccount.updateOne({ organizationId }, { $set: { suspendedForNonPaymentAt: now } }, { session });
      out.suspended++;
      const summary = `Subscription suspended: invoice ${overdue[0]!.number} unpaid after the grace period. Data is kept; paying restores access.`;
      await tenantAudit(organizationId, JOB, { action: 'subscription.suspended', entity: 'subscription', entityId: String(sub._id), summary }, session);
      await platformEvent(JOB, { action: 'billing.suspended', organizationId, summary }, session);
    } else if (sub.status === 'active' || !sub.graceEndsAt) {
      sub.set({ status: 'past_due', graceEndsAt: graceEnd });
      await withTenant(organizationId, () => sub.save({ session }));
      out.pastDue++;
      await tenantAudit(organizationId, JOB, { action: 'subscription.past_due', entity: 'subscription', entityId: String(sub._id), summary: `Invoice ${overdue[0]!.number} is overdue. Pay by ${fmtDate(graceEnd)} to avoid suspension.` }, session);
    }
  });
}

/**
 * Advances every paid subscription: renewals at period end (or cancellation when scheduled),
 * past-due marking, and suspension after the grace period. Idempotent: running it twice for the
 * same `now` issues no duplicate invoices. A plain function so it can move onto a queue later.
 */
export async function runRenewals(now = new Date()): Promise<RenewalSummary> {
  const out: RenewalSummary = { checked: 0, renewed: 0, invoices: [], cancelled: 0, pastDue: 0, suspended: 0, addonsRemoved: 0, errors: [] };
  const subs = await withoutTenant('renewal job: paid subscriptions across tenants', () =>
    Subscription.find({ status: { $in: ['active', 'past_due'] } }, { organizationId: 1 }).lean(),
  );
  const suspendedOrgs = new Set((await Organization.find({ status: 'suspended' }, { _id: 1 }).lean()).map((o) => String(o._id)));
  for (const s of subs) {
    if (suspendedOrgs.has(String(s.organizationId))) continue; // manual tenant suspension: billing paused
    out.checked++;
    try {
      await advanceOne(s.organizationId, now, out);
    } catch (e) {
      out.errors.push({ organizationId: String(s.organizationId), message: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** Starts the in-process renewal timer. Returns a stop function. */
export function startRenewalTimer(intervalMinutes: number, log: { info: (o: object, m: string) => void; error: (o: object, m: string) => void }) {
  if (!intervalMinutes || intervalMinutes <= 0) return () => undefined;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await runRenewals(new Date());
      if (r.renewed || r.suspended || r.pastDue || r.cancelled || r.errors.length) log.info({ renewals: r }, 'subscription renewals advanced');
    } catch (err) {
      log.error({ err }, 'subscription renewal run failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMinutes * 60_000);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}

export type { SaasInvoiceDoc };
