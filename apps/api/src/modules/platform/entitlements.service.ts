/**
 * What a business has, what it uses, and what would give it more. Read side of the entitlement engine for the
 * subscription page, the phone app and the "not in your plan" notes. Runs as the tenant.
 */
import {
  COLUMN_LIMITS, FEATURE_IDS, featureDef, isFeature, limitLevel, type AddonGrants, type FeatureId, type FeatureValues, type LimitLevel,
} from '@godevsflow/shared/entitlements';
import { db } from '../../db/client';
import { loadEntitlements, meantForUs, usagePeriod } from '../../lib/entitlements';
import { storedBytes } from '../documents/room';
import { getBillingSettings, gstRateOf } from './billing.service';
import { FOR_SALE } from './plans';

const MB = 1024 * 1024;

/** Use of every limit now, and of every allowance this month. */
export async function currentUsage(period = usagePeriod()): Promise<Partial<Record<FeatureId, number>>> {
  const [users, branches, warehouses, bytes, counters] = await Promise.all([
    db().user.count({ where: { status: 'active' } }), db().branch.count({ where: { archivedAt: null } }), db().warehouse.count({ where: { archivedAt: null } }),
    storedBytes(), db().usageCounter.findMany({ where: { period } }),
  ]);
  const by = Object.fromEntries(counters.map((c) => [c.meter, Number(c.quantity)]));
  return { ...by, users, branches, warehouses, 'storage.files_mb': Math.ceil(bytes / MB) };
}

const runningNow = (now: Date) => ({ OR: [{ endsAt: null }, { endsAt: { gt: now } }] });

/** The whole picture for the subscription page and for TeamGoDevs' page of a customer. */
export async function entitlementOverview() {
  const now = new Date();
  const [have, used, ours, plans, extras, addons, overrides] = await Promise.all([
    loadEntitlements(undefined, now), currentUsage(), meantForUs(),
    db().subscriptionPlan.findMany({ where: FOR_SALE, select: { features: true } }),
    db().addonDefinition.findMany({ where: ADDONS_FOR_SALE, select: { grants: true } }),
    db().addonSubscription.findMany({ where: runningNow(now), include: { addon: { select: { name: true, billing: true } } }, orderBy: { id: 'asc' } }),
    db().entitlementOverride.findMany({ where: runningNow(now), orderBy: { id: 'asc' } }),
  ]);
  // What nobody can buy today, because no published plan or add-on brings it, is shown only to a business that has it.
  const sold = (id: FeatureId) => featureDef(id).state === 'available' && (plans.some((p) => (p.features as FeatureValues)[id] === true) || extras.some((a) => (a.grants as AddonGrants)[id] === true));
  const shown = FEATURE_IDS.filter((id) => featureDef(id).state !== 'planned' && ours(id) && (featureDef(id).kind === 'switch' ? have.switches.includes(id) || sold(id) : have.limits[id] !== 0 || Boolean(used[id])));
  return {
    period: usagePeriod(now),
    features: shown.filter((id) => featureDef(id).kind === 'switch').map((id) => ({ id, name: featureDef(id).name, benefit: featureDef(id).benefit, group: featureDef(id).group, on: have.switches.includes(id), forSale: sold(id) })),
    limits: shown.filter((id) => featureDef(id).kind !== 'switch').map((id) => ({
      id, name: featureDef(id).name, unit: featureDef(id).unit!, kind: featureDef(id).kind, used: used[id] ?? 0, limit: have.limits[id] ?? null,
      level: limitLevel(used[id] ?? 0, have.limits[id]), atLimit: featureDef(id).atLimit ?? 'refuse',
    })),
    addons: addons.map((a) => ({ id: a.id, name: a.addon.name, quantity: a.quantity, billing: a.addon.billing, source: a.source, startsAt: a.startsAt, endsAt: a.endsAt, removeAtPeriodEnd: a.removeAtPeriodEnd })),
    exceptions: overrides.flatMap((o) => (isFeature(o.feature) ? [{ id: o.id, feature: o.feature, name: featureDef(o.feature).name, value: o.value, reason: o.reason, startsAt: o.startsAt, endsAt: o.endsAt }] : [])),
  };
}

export type Offer =
  | { kind: 'plan'; id: string; name: string; priceMonthlyMinor: number; priceAnnualMinor: number; gstRate: number }
  | { kind: 'addon'; id: string; name: string; billing: string; priceMonthlyMinor: number | null; priceAnnualMinor: number | null; priceOnceMinor: number | null; gstRate: number }
  /** Nothing on sale brings it: the team can help. */
  | { kind: 'contact' };

const ADDONS_FOR_SALE = { status: 'active', publishedAt: { not: null }, billing: { not: 'contract' } } as const;
const DATA_NOTE = 'Your existing records stay exactly as they are.';

/**
 * What on sale would bring `feature`, or more of it: the add-on first, because it changes less, then the least expensive plan.
 * Only published things are ever named.
 */
export async function offersFor(feature: FeatureId): Promise<Offer[]> {
  const f = featureDef(feature);
  const [sub, have, plans, addons, seller] = await Promise.all([
    db().subscription.findFirst({ select: { planId: true, status: true } }), loadEntitlements(),
    db().subscriptionPlan.findMany({ where: FOR_SALE, orderBy: [{ priceMonthlyMinor: 'asc' }, { code: 'asc' }] }),
    db().addonDefinition.findMany({ where: ADDONS_FOR_SALE, orderBy: { code: 'asc' } }), getBillingSettings(),
  ]);
  const more = (v: unknown) => (f.kind === 'switch' ? v === true : v === null || (typeof v === 'number' && have.limits[feature] !== null && v > (have.limits[feature] ?? 0)));
  const inPlan = (p: (typeof plans)[number]) => {
    const own: Partial<Record<string, number | null>> = { users: p.usersLimit, branches: p.branchesLimit, warehouses: p.warehousesLimit };
    return more((COLUMN_LIMITS as readonly string[]).includes(feature) ? own[feature] : (p.features as FeatureValues)[feature]);
  };
  const out: Offer[] = [];
  const gstRate = gstRateOf(seller);
  // Add-ons are bought on top of a running subscription, not during the trial.
  if (sub?.status === 'active' || sub?.status === 'past_due') {
    out.push(...addons.filter((a) => (a.grants as AddonGrants)[feature] !== undefined).map((a): Offer => ({ kind: 'addon', id: a.id, name: a.name, billing: a.billing, priceMonthlyMinor: a.priceMonthlyMinor, priceAnnualMinor: a.priceAnnualMinor, priceOnceMinor: a.priceOnceMinor, gstRate })));
  }
  const plan = plans.find((p) => p.id !== sub?.planId && inPlan(p));
  if (plan) out.push({ kind: 'plan', id: plan.id, name: plan.name, priceMonthlyMinor: plan.priceMonthlyMinor, priceAnnualMinor: plan.priceAnnualMinor, gstRate });
  return out.length ? out : [{ kind: 'contact' }];
}

/** For the note shown where a feature is missing: what it is, what it would bring, and the way to it. */
export async function offerNote(feature: FeatureId) {
  const f = featureDef(feature);
  return { feature, name: f.name, benefit: f.benefit, offers: await offersFor(feature), dataNote: DATA_NOTE };
}

export interface Recommendation {
  key: string;
  feature: FeatureId;
  /** Changes when the situation does; a closed recommendation then comes back. */
  state: string;
  reason: string;
  name: string;
  benefit: string;
  offers: Offer[];
  dataNote: string;
}

/** What this person sees: limits that fill up, and what the business asked for in the last 30 days and does not have. */
export async function recommendations(userId: string): Promise<Recommendation[]> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [o, signals, closed] = await Promise.all([
    entitlementOverview(), db().upgradeSignal.findMany({ where: { kind: { in: ['refused', 'limit'] }, at: { gt: since } }, select: { feature: true, kind: true }, distinct: ['feature', 'kind'] }), db().upgradeDismissal.findMany({ where: { userId } }),
  ]);
  const found: { feature: FeatureId; state: string; reason: string }[] = [];
  const words: Record<Exclude<LimitLevel, 'ok'>, string> = { near: 'You are close to the limit', full: 'You have reached the limit' };
  // One of one is how a small shop starts, not a sign of growth: then only after someone tried to add another.
  const tried = (id: string) => signals.some((x) => x.kind === 'limit' && x.feature === id);
  for (const l of o.limits) if (l.level !== 'ok' && (l.limit !== 1 || l.used > 1 || tried(l.id))) found.push({ feature: l.id, state: `${l.level}:${l.limit}`, reason: `${words[l.level]}: ${l.used} of ${l.limit} ${l.unit}.` });
  for (const { feature, kind } of signals) {
    if (kind !== 'refused') continue;
    const f = o.features.find((x) => x.id === feature);
    if (f && !f.on && f.forSale) found.push({ feature: f.id, state: 'missing', reason: `Someone in your business tried to use this. It is not part of your plan.` });
  }
  const open = found.filter((x) => !closed.some((c) => c.key === x.feature && c.state === x.state));
  return Promise.all(open.map(async (x) => ({ key: x.feature, ...x, ...(await offerNote(x.feature)) })));
}
