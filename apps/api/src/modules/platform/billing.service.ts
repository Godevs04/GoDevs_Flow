import { calculateDocument, divRound, financialYear, getModule, includedModulesFor, missingDependencies, requiredChain, stateCodeOf } from '@godevsflow/shared';
import { db, inTransaction, isDuplicateKey, Prisma, rawExecute, rawQuery } from '../../db/client';
import { AppError, conflict, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { subscriptionStanding } from '../../lib/subscription';
import { currentTenant, currentTx, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { loadEntitlements } from '../../lib/entitlements';
import { featureDef, type AddonGrants, type FeatureId, type FeatureValues } from '@godevsflow/shared/entitlements';
import { needsApproval } from '../customization/config.service';
import { copyOfPlan } from './plans';

/**
 * TeamGoDevs' SaaS billing: subscription invoices, lifecycle (trial → paid, renewal, plan changes
 * with proration, grace, suspension, reactivation, cancellation) and marketplace module orders.
 *
 * Money is integer paise throughout; GST is computed with the same `calculateDocument` the tenant
 * documents use. These records are TeamGoDevs' books: nothing here posts into a tenant ledger.
 *
 * Billing records of a tenant are row-level secured like any tenant table, so every operation runs as
 * that tenant (`inOrg` / `inOrgTx`), whether a tenant user or a platform operator started it. Only the
 * renewal job's subscription scan and the lookup of which tenant an invoice/order belongs to read across
 * tenants (`withoutTenant`). Every mutation is one transaction that first locks the tenant's
 * subscription or the invoice/order row, so concurrent requests cannot double-bill.
 */

export type Interval = 'monthly' | 'annual';
export const DAY_MS = 86_400_000;

export interface Actor {
  kind: 'tenant' | 'platform' | 'system';
  id?: string;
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

/** Plans and subscriptions store their limits as columns; the API returns them as `limits` too. */
export function withLimits<T extends { usersLimit: number | null; branchesLimit: number | null; warehousesLimit: number | null }>(x: T) {
  return { ...x, limits: { users: x.usersLimit, branches: x.branchesLimit, warehouses: x.warehousesLimit } };
}

const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** A value for a JSON column (undefined fields dropped). */
export const jsonValue = (v: unknown) => JSON.parse(JSON.stringify(v ?? null)) as Prisma.InputJsonValue;

interface Addr {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

/** Runs `fn` as the tenant (reusing the open context, and its transaction, when it already is that tenant). */
export function inOrg<T>(organizationId: string, fn: () => Promise<T>): Promise<T> {
  if (currentTenant()?.organizationId === organizationId) return fn();
  return runWithTenant({ organizationId }, fn);
}

/** One transaction as the tenant; joins the open one when already inside it. */
export function inOrgTx<T>(organizationId: string, fn: () => Promise<T>): Promise<T> {
  return inOrg(organizationId, () => inTransaction(() => fn()));
}

/** Does the tenant exist? Organisations are row-level secured, so the platform looks one up as that tenant. */
export async function tenantExists(id: string) {
  return Boolean(await runWithTenant({ organizationId: id }, () => db().organization.findUnique({ where: { id }, select: { id: true } })));
}

/** Serialises billing changes of one tenant: row-locks its subscription until the transaction ends. */
async function lockSubscription(organizationId: string) {
  await rawQuery(Prisma.sql`SELECT id FROM subscriptions WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`);
}

async function lockInvoice(organizationId: string, invoiceId: string) {
  const rows = await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM saas_invoices WHERE id = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`);
  if (!rows.length) throw notFound('Invoice');
}

/** Which tenant an invoice / order belongs to (platform console actions name only the record). */
async function ownerOfInvoice(invoiceId: string) {
  const inv = await withoutTenant('platform billing: resolve the tenant of a SaaS invoice', () => db().saasInvoice.findUnique({ where: { id: invoiceId }, select: { organizationId: true } }));
  if (!inv) throw notFound('Invoice');
  return inv.organizationId;
}

export const invoiceInclude = {
  lines: { orderBy: { lineNo: 'asc' } },
  payments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.SaasInvoiceInclude;

const accountInclude = { addons: { orderBy: { lineNo: 'asc' } } } satisfies Prisma.SaasBillingAccountInclude;

export async function getBillingSettings() {
  return db().platformBillingSettings.upsert({ where: { key: 'default' }, update: {}, create: { key: 'default' } });
}

/** Gap-free TeamGoDevs numbering: the counter row stays locked until the issuing transaction ends. */
async function nextPlatformNumber(series: string, date: Date) {
  if (!currentTx()) throw new Error('nextPlatformNumber must run inside inTransaction');
  const fy = financialYear(date, 4);
  const fyShort = `${fy.slice(2, 4)}-${fy.slice(5)}`;
  const key = `${series}:${fy}`;
  const [row] = await rawQuery<{ value: number }>(Prisma.sql`
    INSERT INTO platform_sequences (key, value) VALUES (${key}, 1)
    ON CONFLICT (key) DO UPDATE SET value = platform_sequences.value + 1
    RETURNING value`);
  return `${series}/${fyShort}/${String(row!.value).padStart(5, '0')}`;
}

/** The tenant's billing account (created on first use) with its add-ons in purchase order. */
export async function getAccount(organizationId: string) {
  return inOrg(organizationId, async () => {
    await rawExecute(Prisma.sql`
      INSERT INTO saas_billing_accounts (id, "organizationId", "updatedAt") VALUES (${newId()}::uuid, ${organizationId}::uuid, now())
      ON CONFLICT ("organizationId") DO NOTHING`);
    return db().saasBillingAccount.findUniqueOrThrow({ where: { organizationId }, include: accountInclude });
  });
}

/** Writes an event into the tenant's own audit log (visible to the tenant). */
export async function tenantAudit(organizationId: string, actor: Actor, entry: { action: string; entity?: string; entityId?: string; summary: string; changes?: unknown }) {
  await inOrg(organizationId, () =>
    db().auditLog.create({
      data: {
        actorType: actor.kind === 'tenant' ? 'user' : actor.kind, actorId: actor.id ?? null, actorName: actor.name,
        action: entry.action, entity: entry.entity, entityId: entry.entityId, summary: entry.summary,
        changes: entry.changes === undefined ? undefined : jsonValue(entry.changes),
      },
    }),
  );
}

export async function platformEvent(actor: Actor, entry: { action: string; entity?: string; entityId?: string; organizationId?: string; summary: string }) {
  await db().platformAuditLog.create({ data: { actorId: actor.kind === 'platform' ? actor.id : undefined, actorName: actor.name, ...entry } });
}


// ---------------------------------------------------------------- invoices

export interface Charge {
  kind: 'plan' | 'module' | 'addon' | 'setup_fee' | 'proration';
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
  orderId?: string;
  /** Apply the tenant's downgrade credit (default true). */
  applyCredit?: boolean;
}

/** Builds totals for a set of charges for a tenant (used for invoices and for previews). */
export async function priceCharges(organizationId: string, charges: Charge[], creditMinor: number) {
  const [settings, org] = await inOrg(organizationId, () => Promise.all([getBillingSettings(), db().organization.findUnique({ where: { id: organizationId } })]));
  if (!org) throw notFound('Tenant');
  const orgAddress = (org.address ?? {}) as Addr;
  const sellerCode = stateCodeOf(settings.gstin ?? undefined) ?? stateCodeOf(settings.state);
  const buyerCode = stateCodeOf(org.gstin ?? undefined) ?? stateCodeOf(orgAddress.state) ?? sellerCode;
  const interState = Boolean(sellerCode && buyerCode && sellerCode !== buyerCode);
  const positive = charges.filter((c) => c.amountMinor > 0);
  const gross = positive.reduce((a, c) => a + c.amountMinor, 0);
  const creditApplied = Math.max(0, Math.min(creditMinor, gross));
  const calc = positive.length
    ? calculateDocument(positive.map((c) => ({ qtyMilli: 1000, unitPriceMinor: c.amountMinor, taxRate: settings.gstRate })), { interState, billDiscountMinor: creditApplied, roundToRupee: true })
    : null;
  return { settings, org, orgAddress, interState, sellerCode, buyerCode, creditApplied, positive, calc };
}

export type SaasInvoiceRow = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>;

function loadInvoice(id: string) {
  return db().saasInvoice.findFirst({ where: { id }, include: invoiceInclude });
}

/** Issues (or, for a known dedupeKey, returns) an invoice. Joins the caller's transaction. */
export async function issueInvoice(organizationId: string, o: IssueOptions): Promise<SaasInvoiceRow | null> {
  return inOrgTx(organizationId, async () => {
    if (o.dedupeKey) {
      const existing = await db().saasInvoice.findUnique({ where: { dedupeKey: o.dedupeKey }, include: invoiceInclude });
      if (existing) return existing;
    }
    const account = await getAccount(organizationId);
    const priced = await priceCharges(organizationId, o.charges, o.applyCredit === false ? 0 : account.creditMinor);
    const { settings, org, calc } = priced;
    if (!calc) return null;
    const issueDate = o.issueDate ?? new Date();
    const number = await nextPlatformNumber(settings.invoicePrefix || 'TGD', issueDate);
    const free = calc.totalMinor === 0;
    const inv = await db().saasInvoice.create({
      data: {
        organizationId, number, reason: o.reason, affectsStanding: o.affectsStanding ?? o.reason !== 'module_purchase',
        status: free ? 'paid' : 'due', paidAt: free ? issueDate : null,
        issueDate, dueDate: new Date(issueDate.getTime() + (settings.paymentTermsDays ?? 7) * DAY_MS),
        periodStart: o.periodStart, periodEnd: o.periodEnd, planCode: o.planCode, interval: o.interval,
        seller: jsonValue({ legalName: settings.legalName, gstin: settings.gstin, pan: settings.pan, state: settings.state, stateCode: priced.sellerCode, address: settings.address, email: settings.email, phone: settings.phone }),
        billTo: jsonValue({ name: org.name, legalName: org.legalName, gstin: org.gstin, state: priced.orgAddress.state, stateCode: priced.buyerCode, address: org.address, email: org.email }),
        placeOfSupply: priced.buyerCode, interState: priced.interState,
        creditAppliedMinor: priced.creditApplied,
        subtotalMinor: calc.subtotalMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor,
        taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        orderId: o.orderId, dedupeKey: o.dedupeKey, bank: settings.bank === null ? undefined : jsonValue(settings.bank),
        lines: {
          create: priced.positive.map((c, i) => {
            const l = calc.lines[i]!;
            return {
              lineNo: i + 1, kind: c.kind, code: c.code, description: c.description, periodStart: c.periodStart, periodEnd: c.periodEnd, sac: settings.sac,
              amountMinor: c.amountMinor, discountMinor: l.discountMinor, taxableMinor: l.taxableMinor, taxRate: l.taxRate,
              cgstMinor: l.cgstMinor, sgstMinor: l.sgstMinor, igstMinor: l.igstMinor, totalMinor: l.totalMinor,
            };
          }),
        },
      },
      include: invoiceInclude,
    });
    if (priced.creditApplied > 0) await db().saasBillingAccount.update({ where: { id: account.id }, data: { creditMinor: { decrement: priced.creditApplied } } });
    return inv;
  });
}

// ---------------------------------------------------------------- plan & entitlement checks

async function usageOf() {
  const [users, branches, warehouses] = await Promise.all([
    db().user.count({ where: { status: 'active' } }),
    db().branch.count({ where: { archivedAt: null } }),
    db().warehouse.count({ where: { archivedAt: null } }),
  ]);
  return { users, branches, warehouses };
}

type PlanRow = NonNullable<Awaited<ReturnType<typeof loadPlan>>>;
function loadPlan(planId: string) {
  return db().subscriptionPlan.findUnique({ where: { id: planId } });
}

/** What the plan includes for this business: the plan's modules, and the one industry experience in every plan. Runs as the tenant. */
export const planModulesFor = (plan: { includedModules: string[] }, industry: string) => includedModulesFor(plan.includedModules, industry);
export async function planModulesOf(plan: { includedModules: string[] }) {
  const org = await db().organization.findFirstOrThrow({ select: { industry: true } });
  return planModulesFor(plan, org.industry);
}

/** What the business may use on another plan, with the add-ons and exceptions it has now. Runs as the tenant. */
export const entitlementsOn = (plan: PlanRow) => loadEntitlements(plan);

export interface PlanConflict { code: 'limit' | 'orders' | 'approvals' | 'modules'; message: string; details: Record<string, unknown> }

/** Everything that stands in the way of moving to `plan`. Nothing is ever deleted to make a plan fit. Runs as the tenant. */
export async function planConflicts(plan: PlanRow, addonIds: string[]): Promise<PlanConflict[]> {
  const out: PlanConflict[] = [];
  const [usage, after] = await Promise.all([usageOf(), entitlementsOn(plan)]);
  for (const k of ['users', 'branches', 'warehouses'] as const) {
    const limit = after.limits[k];
    if (limit != null && usage[k] > limit) {
      out.push({ code: 'limit', message: `The ${plan.name} plan allows ${limit} ${k}; you have ${usage[k]}. Reduce them first.`, details: { kind: k, limit, used: usage[k] } });
    }
  }
  // What the plan leaves out must not be in use: its screens would disappear with work still open.
  if (!after.switches.includes('purchasing.orders')) {
    const open = await db().purchaseOrder.count({ where: { status: { in: ['draft', 'pending_approval', 'approved', 'partially_received'] } } });
    if (open) out.push({ code: 'orders', message: `The ${plan.name} plan does not include purchase orders. Receive or cancel ${open === 1 ? 'the open one' : `the ${open} open ones`} first.`, details: { open } });
  }
  if (!after.switches.includes('automation.approvals')) {
    // Switched off by a person, never silently: an approval rule is a control.
    const names = (await db().customConfig.findMany({ where: { kind: 'workflows', status: 'active' }, select: { key: true, data: true } })).filter((c) => needsApproval(c.data)).map((c) => String((c.data as { name?: string }).name ?? c.key));
    if (names.length) out.push({ code: 'approvals', message: `The ${plan.name} plan does not include approval workflows. Switch off ${names.join(', ')} first.`, details: { workflows: names } });
  }
  const included = new Set(await planModulesOf(plan));
  const ents = await db().moduleEntitlement.findMany({ where: { source: 'plan' } });
  const lost = ents.filter((e) => !included.has(e.moduleId) && !addonIds.includes(e.moduleId) && e.status === 'activated').map((e) => e.moduleId);
  if (lost.length) {
    out.push({ code: 'modules', message: `The ${plan.name} plan does not include ${lost.map((m) => getModule(m)?.name ?? m).join(', ')}. Deactivate ${lost.length > 1 ? 'them' : 'it'} or buy ${lost.length > 1 ? 'them' : 'it'} as add-ons first.`, details: { modules: lost } });
  }
  return out;
}

async function assertPlanFits(plan: PlanRow, addonIds: string[]) {
  const [first] = await planConflicts(plan, addonIds);
  if (first) throw new AppError(first.code === 'limit' ? 'LIMIT_REACHED' : 'CONFLICT', first.message, first.details);
}

/** Aligns plan entitlements with `plan`: grants newly included modules, drops unused ones it no longer includes. Runs as the tenant. */
export async function applyPlanEntitlements(organizationId: string, plan: PlanRow) {
  const included = await planModulesOf(plan);
  const published = new Set((await db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, select: { moduleId: true } })).map((m) => m.moduleId));
  const account = await getAccount(organizationId);
  await db().moduleEntitlement.deleteMany({ where: { source: 'plan', moduleId: { notIn: included }, status: { notIn: ['activated', 'suspended'] } } });
  const grant = included.filter((m) => published.has(m));
  if (grant.length) {
    await db().moduleEntitlement.createMany({ data: grant.map((moduleId) => ({ organizationId, moduleId, status: 'available' as const, source: 'plan' as const })), skipDuplicates: true });
    // A module bought as an add-on that the new plan includes is no longer billed separately.
    await db().moduleEntitlement.updateMany({ where: { moduleId: { in: grant }, source: 'addon' }, data: { source: 'plan' } });
  }
  if (account.addons.some((a) => included.includes(a.moduleId))) {
    await db().saasAddon.deleteMany({ where: { accountId: account.id, moduleId: { in: included } } });
  }
  // The same for the add-ons of the catalogue: nobody pays for what the plan now brings.
  const now = new Date();
  for (const a of await db().addonSubscription.findMany({ where: { source: 'purchase', ...runningAddon(now) } })) {
    if (coveredBy(plan.features as FeatureValues, a.grants as AddonGrants)) await db().addonSubscription.update({ where: { id: a.id }, data: { endsAt: now } });
  }
}

const runningAddon = (now: Date) => ({ OR: [{ endsAt: null }, { endsAt: { gt: now } }] });
/** An add-on that only switches on what the plan has brings nothing. One that adds an amount always does. */
const coveredBy = (plan: FeatureValues, grants: AddonGrants) => (Object.entries(grants) as [FeatureId, true | number][]).every(([id, v]) => (v === true ? plan[id] === true : plan[id] === null));

export async function addonCharges(organizationId: string, interval: Interval, start: Date, end: Date): Promise<Charge[]> {
  const account = await getAccount(organizationId);
  const ids = account.addons.map((a) => a.moduleId);
  const defs = new Map((await db().moduleDefinition.findMany({ where: { moduleId: { in: ids } } })).map((d) => [d.moduleId, d]));
  const extras = await db().addonSubscription.findMany({ where: { source: 'purchase', removeAtPeriodEnd: false, addon: { billing: 'recurring' }, ...runningAddon(start) }, include: { addon: true }, orderBy: { id: 'asc' } });
  return ids
    .map((id) => defs.get(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d) && priceFor(d!, interval) > 0)
    .map((d): Charge => ({ kind: 'module', code: d.moduleId, description: `${d.name} add-on (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`, amountMinor: priceFor(d, interval), periodStart: start, periodEnd: end }))
    .concat(extras.filter((x) => priceFor(x.addon, interval) > 0).map((x) => ({
      kind: 'addon' as const, code: x.addon.code, description: `${x.quantity > 1 ? `${x.quantity} × ` : ''}${x.addon.name} (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`,
      amountMinor: priceFor(x.addon, interval) * x.quantity, periodStart: start, periodEnd: end,
    })));
}

async function hasChargedSetupFee() {
  return (await db().saasInvoice.count({ where: { status: { not: 'void' }, lines: { some: { kind: 'setup_fee' } } } })) > 0;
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
  /** What stands in the way. The change is refused until this is empty. */
  conflicts: PlanConflict[];
  /** Features, by name, that the business gets and those it no longer has. Its data stays either way. */
  gains: string[];
  losses: string[];
}

/**
 * Works out what moving to `input` costs right now, without changing anything.
 *  - trial / cancelled / expired → a paid subscription starts today (plan + setup fee once + add-ons).
 *  - trialing and only switching plan → no charge, the trial continues on the new plan.
 *  - active, same interval → prorated difference for the rest of the period (upgrade charges, downgrade credits).
 *  - active, interval change → unused value credited, a new period starts today at the new price.
 */
export async function quotePlanChange(organizationId: string, input: PlanChangeInput, now = new Date(), opts: { convert?: boolean } = {}) {
  return inOrg(organizationId, async () => {
    const plan = await loadPlan(input.planId);
    if (!plan || plan.status !== 'active') throw new AppError('VALIDATION_FAILED', 'Choose an active plan', { fields: { planId: 'Not available' } });
    const sub = await db().subscription.findFirst();
    if (!sub) throw notFound('Subscription');
    const account = await getAccount(organizationId);
    const currentPlan = await loadPlan(sub.planId);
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
      if (sub.planId === plan.id) throw conflict('You are already trying this plan. Choose "Subscribe" to start paying for it.');
      mode = 'switch_trial';
    } else if (sub.status !== 'active') {
      mode = 'subscribe';
      periodStart = now;
      periodEnd = addInterval(now, interval);
      charges.push({ kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(periodStart)} – ${fmtDate(periodEnd)}`, amountMinor: priceFor(plan, interval), periodStart, periodEnd });
      if (plan.setupFeeMinor > 0 && !(await hasChargedSetupFee())) {
        charges.push({ kind: 'setup_fee', code: plan.code, description: `One-time setup fee (${plan.name})`, amountMinor: plan.setupFeeMinor });
      }
      charges.push(...(await addonCharges(organizationId, interval, periodStart, periodEnd)));
    } else {
      mode = 'change';
      if (sub.planId === plan.id && sub.interval === interval) throw conflict('This is already your plan');
      const oldInterval = sub.interval;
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
        const oldAddons = await addonCharges(organizationId, oldInterval, now, sub.currentPeriodEnd);
        for (const a of oldAddons) creditToAdd += prorate(a.amountMinor, remaining, whole);
        periodStart = now;
        periodEnd = addInterval(now, interval);
        charges.push({ kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(periodStart)} – ${fmtDate(periodEnd)}`, amountMinor: priceFor(plan, interval), periodStart, periodEnd });
        charges.push(...(await addonCharges(organizationId, interval, periodStart, periodEnd)));
      }
    }
    const creditAvailable = account.creditMinor + creditToAdd;
    const priced = await priceCharges(organizationId, charges, creditAvailable);
    const [conflicts, have, will] = await Promise.all([planConflicts(plan, account.addons.map((a) => a.moduleId)), loadEntitlements(sub), entitlementsOn(plan)]);
    const only = (a: FeatureId[], b: FeatureId[]) => a.filter((id) => !b.includes(id)).map((id) => featureDef(id).name);
    const quote: PlanChangeQuote = {
      conflicts, gains: only(will.switches, have.switches), losses: only(have.switches, will.switches),
      mode, charges, creditToAddMinor: creditToAdd, periodStart, periodEnd,
      totals: { taxableMinor: priced.calc?.taxableMinor ?? 0, taxMinor: priced.calc?.taxMinor ?? 0, totalMinor: priced.calc?.totalMinor ?? 0, creditAppliedMinor: priced.creditApplied },
    };
    return { plan, sub, quote };
  });
}

export async function changePlan(organizationId: string, input: PlanChangeInput, actor: Actor, opts: { convert?: boolean } = {}) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const now = new Date();
    const { plan, sub: before, quote } = await quotePlanChange(organizationId, input, now, opts);
    const account = await getAccount(organizationId);
    await assertPlanFits(plan, account.addons.map((a) => a.moduleId));
    if (quote.creditToAddMinor > 0) await db().saasBillingAccount.update({ where: { id: account.id }, data: { creditMinor: { increment: quote.creditToAddMinor } } });

    let invoice: SaasInvoiceRow | null = null;
    if (quote.charges.length) {
      invoice = await issueInvoice(organizationId, {
        reason: quote.mode === 'subscribe' ? 'conversion' : 'plan_change', charges: quote.charges, issueDate: now,
        periodStart: quote.periodStart, periodEnd: quote.periodEnd, planCode: plan.code, interval: input.interval,
      });
    }
    const sub = await db().subscription.update({
      where: { id: before.id },
      data: {
        planId: plan.id, planCode: plan.code, interval: input.interval, ...copyOfPlan(plan), graceEndsAt: null,
        ...(quote.mode === 'subscribe' ? { status: 'active' as const, currentPeriodStart: quote.periodStart, currentPeriodEnd: quote.periodEnd } : {}),
        ...(quote.mode === 'change' ? { currentPeriodStart: quote.periodStart, currentPeriodEnd: quote.periodEnd } : {}),
      },
    });
    await applyPlanEntitlements(organizationId, plan);
    if (quote.mode === 'subscribe') await db().saasBillingAccount.update({ where: { id: account.id }, data: { cancelAtPeriodEnd: false, cancelRequestedAt: null, cancelReason: null } });
    const verb = quote.mode === 'subscribe' ? 'Subscribed to' : quote.mode === 'switch_trial' ? 'Trial switched to' : 'Plan changed to';
    const summary = `${verb} ${plan.name} (${input.interval})${invoice ? `; invoice ${invoice.number}` : ''}${quote.creditToAddMinor > 0 ? `; credit ₹${(quote.creditToAddMinor / 100).toFixed(2)}` : ''}`;
    await tenantAudit(organizationId, actor, { action: quote.mode === 'subscribe' ? 'subscription.subscribed' : 'subscription.plan_changed', entity: 'subscription', entityId: sub.id, summary, changes: { plan: { from: before.planCode, to: plan.code }, interval: { from: before.interval, to: input.interval } } });
    await platformEvent(actor, { action: quote.mode === 'subscribe' ? 'billing.subscribed' : 'billing.plan_changed', entity: 'subscription', entityId: sub.id, organizationId, summary });
    return { subscription: withLimits(sub), invoice, quote };
  });
}

export async function setCancelAtPeriodEnd(organizationId: string, cancel: boolean, actor: Actor, reason?: string) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const sub = await db().subscription.findFirst();
    if (!sub) throw notFound('Subscription');
    if (sub.status !== 'active' && sub.status !== 'past_due') throw new AppError('INVALID_STATE', 'Only a paid subscription can be cancelled at the end of its period');
    const account = await getAccount(organizationId);
    if (account.cancelAtPeriodEnd === cancel) throw conflict(cancel ? 'Cancellation is already scheduled' : 'No cancellation is scheduled');
    const updated = await db().saasBillingAccount.update({
      where: { id: account.id },
      data: cancel ? { cancelAtPeriodEnd: true, cancelRequestedAt: new Date(), cancelReason: reason ?? null } : { cancelAtPeriodEnd: false, cancelRequestedAt: null, cancelReason: null },
      include: accountInclude,
    });
    const summary = cancel ? `Cancellation scheduled for ${fmtDate(sub.currentPeriodEnd)}${reason ? `: ${reason}` : ''}` : 'Scheduled cancellation withdrawn';
    await tenantAudit(organizationId, actor, { action: cancel ? 'subscription.cancel_scheduled' : 'subscription.cancel_withdrawn', entity: 'subscription', entityId: sub.id, summary });
    await platformEvent(actor, { action: cancel ? 'billing.cancel_scheduled' : 'billing.cancel_withdrawn', organizationId, summary });
    return updated;
  });
}

export async function setAddonRemoval(organizationId: string, moduleId: string, remove: boolean, actor: Actor) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const account = await getAccount(organizationId);
    const addon = account.addons.find((a) => a.moduleId === moduleId);
    if (!addon) throw notFound('Add-on');
    if (remove) {
      const active = (await db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } })).map((e) => e.moduleId);
      const dependants = active.filter((id) => id !== moduleId && getModule(id) && requiredChain(id).includes(moduleId));
      if (dependants.length) throw conflict(`${dependants.map((d) => getModule(d)?.name ?? d).join(', ')} depend${dependants.length === 1 ? 's' : ''} on this module`, { dependants });
    }
    await db().saasAddon.update({ where: { accountId_moduleId: { accountId: account.id, moduleId } }, data: { removeAtPeriodEnd: remove } });
    const name = getModule(moduleId)?.name ?? moduleId;
    await tenantAudit(organizationId, actor, { action: remove ? 'addon.removal_scheduled' : 'addon.removal_withdrawn', entity: 'module', entityId: moduleId, summary: remove ? `${name} add-on will end with the current period` : `${name} add-on kept` });
    return getAccount(organizationId);
  });
}

// ---------------------------------------------------------------- marketplace

export async function marketplaceQuote(organizationId: string, moduleId: string, now = new Date()) {
  return inOrg(organizationId, async () => {
    const code = getModule(moduleId);
    const def = await db().moduleDefinition.findUnique({ where: { moduleId } });
    if (!code || !def || def.lifecycle !== 'published' || !code.implemented || code.alwaysOn) throw notFound('Module');
    const [sub, ents] = await Promise.all([db().subscription.findFirst(), db().moduleEntitlement.findMany()]);
    if (!sub) throw notFound('Subscription');
    const entitled = new Map(ents.map((e) => [e.moduleId, e]));
    const own = entitled.get(moduleId);
    if (own) {
      throw conflict(own.status === 'suspended' ? 'This module is suspended by TeamGoDevs for your organisation. Contact support.' : 'This module is already part of your subscription');
    }
    const chain = [...requiredChain(moduleId).filter((m) => m !== 'core'), moduleId];
    const toBuy = chain.filter((m) => !entitled.has(m));
    const defs = await db().moduleDefinition.findMany({ where: { moduleId: { in: toBuy } } });
    const unavailable = toBuy.filter((m) => !defs.some((d) => d.moduleId === m && d.lifecycle === 'published'));
    if (unavailable.length) throw conflict(`Needs ${unavailable.map((m) => getModule(m)?.name ?? m).join(', ')}, which is not available to buy yet`);
    const suspendedDeps = chain.filter((m) => entitled.get(m)?.status === 'suspended');
    if (suspendedDeps.length) throw conflict(`Needs ${suspendedDeps.map((m) => getModule(m)?.name ?? m).join(', ')}, which TeamGoDevs has suspended for your organisation`);
    const interval = sub.interval;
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
  });
}

/** Activates the modules of a paid order in dependency order. Backend entitlements are the only source of truth. Runs as the tenant. */
async function activatePurchasedModules(organizationId: string, moduleIds: string[], requested: string, actorId: string | undefined) {
  const chain = [...requiredChain(requested).filter((m) => m !== 'core'), requested];
  const activated: string[] = [];
  const account = await getAccount(organizationId);
  let lineNo = account.addons.reduce((n, a) => Math.max(n, a.lineNo), 0);
  const newAddons = moduleIds.filter((m) => !account.addons.some((a) => a.moduleId === m));
  if (newAddons.length) {
    await db().saasAddon.createMany({ data: newAddons.map((moduleId) => ({ organizationId, accountId: account.id, moduleId, lineNo: ++lineNo, since: new Date(), removeAtPeriodEnd: false })) });
  }
  const active = (await db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } })).map((e) => e.moduleId);
  for (const m of chain) {
    const existing = await db().moduleEntitlement.findFirst({ where: { moduleId: m } });
    if (!existing && !moduleIds.includes(m)) continue;
    if (existing && (existing.status === 'suspended' || existing.status === 'activated')) continue;
    // A module whose dependencies are not active stays entitled ("available") for the tenant to activate later.
    const ready = missingDependencies(m, active).length === 0;
    if (!existing) {
      await db().moduleEntitlement.create({ data: { organizationId, moduleId: m, status: ready ? 'activated' : 'available', source: 'addon', ...(ready ? { activatedAt: new Date(), activatedBy: actorId ?? null } : {}) } });
    } else if (ready) {
      await db().moduleEntitlement.update({ where: { id: existing.id }, data: { status: 'activated', activatedAt: new Date(), activatedBy: actorId ?? null, deactivatedAt: null } });
    }
    if (!ready) continue;
    active.push(m);
    activated.push(m);
  }
  return activated;
}

async function replayOrder(idempotencyKey: string) {
  const prior = await db().marketplaceOrder.findFirst({ where: { idempotencyKey } });
  if (!prior) return null;
  return { order: prior, invoice: prior.invoiceId ? await loadInvoice(prior.invoiceId) : null, activated: [] as string[], replayed: true };
}

export async function createMarketplaceOrder(organizationId: string, moduleId: string, actor: Actor, idempotencyKey?: string) {
  return inOrg(organizationId, async () => {
    if (idempotencyKey) {
      const prior = await replayOrder(idempotencyKey);
      if (prior) return prior;
    }
    try {
      return await inTransaction(async () => {
        await lockSubscription(organizationId);
        const sub = await db().subscription.findFirst();
        if (subscriptionStanding(sub) === 'lapsed') throw new AppError('SUBSCRIPTION_INACTIVE', 'Renew your subscription before buying modules');
        const open = await db().marketplaceOrder.findFirst({ where: { requestedModuleId: moduleId, status: { in: ['awaiting_payment', 'payment_submitted'] } } });
        if (open) throw conflict(`Order ${open.number} for this module is already waiting for payment`);
        const q = await marketplaceQuote(organizationId, moduleId, new Date());
        const settings = await getBillingSettings();
        const number = await nextPlatformNumber(`${settings.invoicePrefix || 'TGD'}-ORD`, new Date());
        const created = await db().marketplaceOrder.create({
          data: { organizationId, number, moduleIds: q.moduleIds, requestedModuleId: moduleId, status: 'awaiting_payment', requestedBy: jsonValue({ id: actor.id, name: actor.name }), idempotencyKey: idempotencyKey ?? null },
        });
        const invoice = await issueInvoice(organizationId, { reason: 'module_purchase', charges: q.charges, orderId: created.id, affectsStanding: false, interval: q.interval });
        const names = q.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
        let activated: string[] = [];
        const paidNow = !invoice || invoice.status === 'paid';
        // Free modules (or fully covered by credit) activate straight away.
        if (paidNow) activated = await activatePurchasedModules(organizationId, q.moduleIds, moduleId, actor.id);
        const order = await db().marketplaceOrder.update({
          where: { id: created.id },
          data: { invoiceId: invoice?.id ?? null, ...(paidNow ? { status: 'paid' as const, activatedAt: new Date() } : {}) },
        });
        await tenantAudit(organizationId, actor, { action: 'marketplace.order_created', entity: 'marketplaceOrder', entityId: order.id, summary: `Ordered ${names} (${order.number})${invoice ? `; invoice ${invoice.number} ₹${(invoice.totalMinor / 100).toFixed(2)}` : ''}` });
        await platformEvent(actor, { action: 'marketplace.order_created', entity: 'marketplaceOrder', entityId: order.id, organizationId, summary: `${order.number}: ${names}` });
        return { order, invoice, activated, replayed: false };
      });
    } catch (e) {
      // The same idempotency key raced in from a concurrent request: return what it created.
      if (idempotencyKey && isDuplicateKey(e)) {
        const prior = await replayOrder(idempotencyKey);
        if (prior) return prior;
      }
      throw e;
    }
  });
}

// ---------------------------------------------------------------- add-ons of the catalogue (capacity, features, usage)

const PENDING = ['awaiting_payment', 'payment_submitted'] as const;

/** What an add-on costs today. A recurring one is charged for the rest of the period, then with every renewal. Runs as the tenant. */
export async function addonQuote(organizationId: string, addonId: string, quantity: number, now = new Date()) {
  return inOrg(organizationId, async () => {
    const [def, sub] = await Promise.all([db().addonDefinition.findUnique({ where: { id: addonId } }), db().subscription.findFirst()]);
    if (!def || def.status !== 'active' || !def.publishedAt || def.billing === 'contract') throw notFound('Add-on');
    if (!sub) throw notFound('Subscription');
    // Without a paid period there is nothing to bill it with; the trial already has what its plan brings.
    if (sub.status === 'trialing') throw new AppError('INVALID_STATE', 'Add-ons can be bought once your subscription has started. Subscribe first.');
    if (subscriptionStanding(sub, now) === 'lapsed') throw new AppError('SUBSCRIPTION_INACTIVE', 'Renew your subscription before buying add-ons');
    const have = await loadEntitlements(sub, now);
    const brings = Object.entries(def.grants as AddonGrants) as [FeatureId, true | number][];
    if (brings.every(([id, v]) => (v === true ? have.switches.includes(id) : have.limits[id] === null))) throw conflict(`You already have ${def.name}. There is nothing to buy.`);
    const running = await db().addonSubscription.aggregate({ where: { addonId, ...runningAddon(now) }, _sum: { quantity: true } });
    if ((running._sum.quantity ?? 0) + quantity > def.maxQuantity) throw new AppError('VALIDATION_FAILED', def.maxQuantity === 1 ? 'You already have this add-on' : `You can have at most ${def.maxQuantity} of this add-on`, { fields: { quantity: 'Too many' } });
    const times = quantity > 1 ? `${quantity} × ` : '';
    const price = def.billing === 'one_time' ? def.priceOnceMinor : sub.interval === 'annual' ? def.priceAnnualMinor : def.priceMonthlyMinor;
    if (price === null) throw new AppError('INVALID_STATE', `${def.name} has no price yet. Write to us and we will help.`);
    const charge: Charge = def.billing === 'one_time'
      ? { kind: 'addon', code: def.code, description: `${times}${def.name}${def.validDays ? ` · ${def.validDays} days` : ''}`, amountMinor: price * quantity }
      : {
        kind: 'addon', code: def.code, amountMinor: prorate(price * quantity, Math.max(DAY_MS, sub.currentPeriodEnd.getTime() - now.getTime()), sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime()),
        description: `${times}${def.name} · ${fmtDate(now)} – ${fmtDate(sub.currentPeriodEnd)} (part of the ${sub.interval} price)`, periodStart: now, periodEnd: sub.currentPeriodEnd,
      };
    return { def, sub, charge };
  });
}

/** Starts a paid add-on. One for each order, however often the payment is confirmed. Runs as the tenant, in its transaction. */
async function startAddon(order: { id: string; organizationId: string; addonId: string | null; addonQuantity: number }) {
  const def = await db().addonDefinition.findUniqueOrThrow({ where: { id: order.addonId! } });
  const now = new Date();
  await db().addonSubscription.createMany({
    data: [{ organizationId: order.organizationId, addonId: def.id, quantity: order.addonQuantity, source: 'purchase', grants: def.grants as Prisma.InputJsonValue, startsAt: now, endsAt: def.validDays ? new Date(now.getTime() + def.validDays * DAY_MS) : null, orderId: order.id }],
    skipDuplicates: true,
  });
}

/** Orders an add-on. It starts when TeamGoDevs has confirmed the payment, or at once when there is nothing to pay. */
export async function createAddonOrder(organizationId: string, input: { addonId: string; quantity: number }, actor: Actor, idempotencyKey?: string) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const prior = idempotencyKey ? await replayOrder(idempotencyKey) : null;
    if (prior) return prior;
    const open = await db().marketplaceOrder.findFirst({ where: { addonId: input.addonId, status: { in: [...PENDING] } } });
    if (open) throw conflict(`Order ${open.number} for this add-on is already waiting for payment`);
    const { def, sub, charge } = await addonQuote(organizationId, input.addonId, input.quantity);
    const settings = await getBillingSettings();
    const number = await nextPlatformNumber(`${settings.invoicePrefix || 'TGD'}-ORD`, new Date());
    const created = await db().marketplaceOrder.create({
      data: { organizationId, number, moduleIds: [], addonId: def.id, addonQuantity: input.quantity, status: 'awaiting_payment', requestedBy: jsonValue({ id: actor.id, name: actor.name }), idempotencyKey: idempotencyKey ?? null },
    });
    const invoice = await issueInvoice(organizationId, { reason: 'module_purchase', charges: [charge], orderId: created.id, affectsStanding: false, interval: sub.interval });
    const settled = !invoice || invoice.status === 'paid';
    if (settled) await startAddon(created);
    const order = await db().marketplaceOrder.update({ where: { id: created.id }, data: { invoiceId: invoice?.id ?? null, ...(settled ? { status: 'paid' as const, activatedAt: new Date() } : {}) } });
    const summary = `${order.number}: ${input.quantity > 1 ? `${input.quantity} × ` : ''}${def.name}${invoice ? `; invoice ${invoice.number}` : ''}`;
    await tenantAudit(organizationId, actor, { action: 'marketplace.order_created', entity: 'marketplaceOrder', entityId: order.id, summary: `Ordered ${summary}` });
    await platformEvent(actor, { action: 'marketplace.order_created', entity: 'marketplaceOrder', entityId: order.id, organizationId, summary });
    return { order, invoice, activated: [] as string[], replayed: false };
  });
}

/** Lets a recurring add-on end with the period, or keeps it after all. What it held stays readable. */
export async function setExtraRemoval(organizationId: string, id: string, remove: boolean, actor: Actor) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const a = await db().addonSubscription.findFirst({ where: { id, source: 'purchase', ...runningAddon(new Date()) }, include: { addon: true } });
    if (!a) throw notFound('Add-on');
    if (a.addon.billing !== 'recurring') throw new AppError('INVALID_STATE', a.endsAt ? `It ends by itself on ${fmtDate(a.endsAt)}` : 'It was paid once and is not renewed');
    await db().addonSubscription.update({ where: { id }, data: { removeAtPeriodEnd: remove } });
    await tenantAudit(organizationId, actor, { action: remove ? 'addon.removal_scheduled' : 'addon.removal_withdrawn', entity: 'addon', entityId: id, summary: remove ? `${a.addon.name} will end with the current period` : `${a.addon.name} kept` });
  });
}

export async function cancelMarketplaceOrder(orderId: string, actor: Actor, reason: string, organizationId?: string) {
  const orgId = organizationId ?? (await withoutTenant('platform billing: resolve the tenant of a marketplace order', () => db().marketplaceOrder.findUnique({ where: { id: orderId }, select: { organizationId: true } })))?.organizationId;
  if (!orgId) throw notFound('Order');
  return inOrgTx(orgId, async () => {
    const locked = await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM marketplace_orders WHERE id = ${orderId}::uuid AND "organizationId" = ${orgId}::uuid FOR UPDATE`);
    if (!locked.length) throw notFound('Order');
    const order = await db().marketplaceOrder.findFirstOrThrow({ where: { id: orderId } });
    if (order.status !== 'awaiting_payment' && order.status !== 'payment_submitted') throw new AppError('INVALID_STATE', `Order is ${order.status.replace('_', ' ')} and cannot be cancelled`);
    const updated = await db().marketplaceOrder.update({ where: { id: order.id }, data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason } });
    if (order.invoiceId) {
      const inv = await db().saasInvoice.findFirst({ where: { id: order.invoiceId }, select: { creditAppliedMinor: true } });
      const voided = await db().saasInvoice.updateMany({ where: { id: order.invoiceId, status: 'due' }, data: { status: 'void', voidReason: `Order cancelled: ${reason}` } });
      // Account credit used on the invoice goes back, as when the invoice itself is voided.
      if (voided.count && inv?.creditAppliedMinor) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: inv.creditAppliedMinor } } });
    }
    await tenantAudit(orgId, actor, { action: 'marketplace.order_cancelled', entity: 'marketplaceOrder', entityId: order.id, summary: `Order ${order.number} cancelled: ${reason}` });
    await platformEvent(actor, { action: 'marketplace.order_cancelled', entity: 'marketplaceOrder', entityId: order.id, organizationId: orgId, summary: `${order.number} cancelled: ${reason}` });
    return updated;
  });
}

// ---------------------------------------------------------------- payments

export interface PaymentInput {
  method: 'bank_transfer' | 'upi' | 'other';
  reference: string;
  paidOn?: Date;
}

/** Tenant reports a bank transfer / UPI payment; a platform admin confirms it against the bank statement. */
export async function submitPayment(organizationId: string, invoiceId: string, input: PaymentInput, actor: Actor) {
  return inOrgTx(organizationId, async () => {
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', `Invoice is ${inv.status}`);
    const same = inv.payments.find((p) => p.status === 'submitted' && p.reference === input.reference);
    if (same) return inv; // idempotent resubmission
    if (inv.payments.some((p) => p.status === 'submitted')) throw conflict('A payment for this invoice is already waiting for confirmation');
    await db().saasPayment.create({
      data: {
        organizationId, invoiceId, method: input.method, reference: input.reference, amountMinor: inv.totalMinor - inv.amountPaidMinor, paidOn: input.paidOn ?? new Date(),
        submittedBy: jsonValue({ kind: 'tenant', id: actor.id, name: actor.name }), submittedAt: new Date(), status: 'submitted',
      },
    });
    if (inv.orderId) await db().marketplaceOrder.updateMany({ where: { id: inv.orderId, status: 'awaiting_payment' }, data: { status: 'payment_submitted' } });
    await tenantAudit(organizationId, actor, { action: 'billing.payment_submitted', entity: 'saasInvoice', entityId: inv.id, summary: `Payment reference ${input.reference} submitted for ${inv.number}` });
    await platformEvent(actor, { action: 'billing.payment_submitted', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number}: ${input.method} ${input.reference}` });
    return (await loadInvoice(invoiceId))!;
  });
}

/** Restores a past-due or suspended subscription once no standing invoice is overdue. Runs as the tenant, in its transaction. */
async function reactivateIfSettled(organizationId: string, actor: Actor, now: Date) {
  const overdue = await db().saasInvoice.count({ where: { status: 'due', affectsStanding: true, dueDate: { lt: now } } });
  if (overdue) return false;
  const sub = await db().subscription.findFirst();
  if (!sub || (sub.status !== 'past_due' && sub.status !== 'suspended')) return false;
  const wasSuspended = sub.status === 'suspended';
  await db().subscription.update({ where: { id: sub.id }, data: { status: 'active', graceEndsAt: null } });
  await db().saasBillingAccount.updateMany({ data: { suspendedForNonPaymentAt: null } });
  const summary = wasSuspended ? 'Subscription reactivated after payment' : 'Overdue payment settled';
  await tenantAudit(organizationId, actor, { action: 'subscription.reactivated', entity: 'subscription', entityId: sub.id, summary });
  await platformEvent(actor, { action: 'billing.reactivated', organizationId, summary });
  return true;
}

export async function confirmPayment(invoiceId: string, input: { paymentId?: string } & Partial<PaymentInput>, actor: Actor) {
  const organizationId = await ownerOfInvoice(invoiceId);
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    if (inv.status === 'paid' && input.paymentId && inv.payments.some((p) => p.id === input.paymentId && p.status === 'confirmed')) {
      return { invoice: inv, activated: [] as string[], replayed: true };
    }
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', `Invoice is ${inv.status}`);
    const now = new Date();
    const by = jsonValue({ id: actor.id, name: actor.name });
    if (input.paymentId) {
      const p = inv.payments.find((x) => x.id === input.paymentId);
      if (!p || p.status !== 'submitted') throw notFound('Submitted payment');
      await db().saasPayment.update({ where: { id: p.id }, data: { status: 'confirmed', confirmedBy: by, confirmedAt: now } });
    } else {
      if (!input.method || !input.reference) throw new AppError('VALIDATION_FAILED', 'Enter the payment method and reference', { fields: { reference: 'Required' } });
      // A direct record supersedes any reference still waiting.
      await db().saasPayment.updateMany({ where: { invoiceId, status: 'submitted' }, data: { status: 'rejected', rejectReason: 'Superseded by a payment recorded by TeamGoDevs' } });
      await db().saasPayment.create({
        data: {
          organizationId, invoiceId, method: input.method, reference: input.reference, amountMinor: inv.totalMinor - inv.amountPaidMinor, paidOn: input.paidOn ?? now,
          submittedBy: jsonValue({ kind: 'platform', id: actor.id, name: actor.name }), submittedAt: now, status: 'confirmed', confirmedBy: by, confirmedAt: now,
        },
      });
    }
    await db().saasInvoice.update({ where: { id: invoiceId }, data: { status: 'paid', amountPaidMinor: inv.totalMinor, paidAt: now } });

    let activated: string[] = [];
    if (inv.orderId) {
      const order = await db().marketplaceOrder.findFirst({ where: { id: inv.orderId } });
      if (order && order.status !== 'cancelled' && order.status !== 'paid') {
        if (order.addonId) await startAddon(order);
        else activated = await activatePurchasedModules(organizationId, order.moduleIds, order.requestedModuleId!, undefined);
        await db().marketplaceOrder.update({ where: { id: order.id }, data: { status: 'paid', activatedAt: now } });
        const names = order.addonId ? (await db().addonDefinition.findUniqueOrThrow({ where: { id: order.addonId } })).name : order.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
        await tenantAudit(organizationId, actor, { action: 'marketplace.order_paid', entity: 'marketplaceOrder', entityId: order.id, summary: `${order.number} paid; ${names} ${order.addonId ? 'added' : activated.length ? `activated (${activated.map((m) => getModule(m)?.name ?? m).join(', ')})` : 'available to activate'}` });
      }
    }
    await tenantAudit(organizationId, actor, { action: 'billing.payment_confirmed', entity: 'saasInvoice', entityId: inv.id, summary: `Payment for ${inv.number} confirmed by TeamGoDevs` });
    await platformEvent(actor, { action: 'billing.payment_confirmed', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number} paid (₹${(inv.totalMinor / 100).toFixed(2)})` });
    if (inv.affectsStanding) await reactivateIfSettled(organizationId, actor, now);
    return { invoice: (await loadInvoice(invoiceId))!, activated, replayed: false };
  });
}

export async function rejectPayment(invoiceId: string, paymentId: string, reason: string, actor: Actor) {
  const organizationId = await ownerOfInvoice(invoiceId);
  return inOrgTx(organizationId, async () => {
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    const p = inv.payments.find((x) => x.id === paymentId);
    if (!p || p.status !== 'submitted') throw notFound('Submitted payment');
    await db().saasPayment.update({ where: { id: p.id }, data: { status: 'rejected', rejectReason: reason, confirmedBy: jsonValue({ id: actor.id, name: actor.name }), confirmedAt: new Date() } });
    if (inv.orderId) await db().marketplaceOrder.updateMany({ where: { id: inv.orderId, status: 'payment_submitted' }, data: { status: 'awaiting_payment' } });
    await tenantAudit(organizationId, actor, { action: 'billing.payment_rejected', entity: 'saasInvoice', entityId: inv.id, summary: `Payment reference ${p.reference} for ${inv.number} was not found: ${reason}` });
    await platformEvent(actor, { action: 'billing.payment_rejected', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number}: ${p.reference} rejected (${reason})` });
    return (await loadInvoice(invoiceId))!;
  });
}

export async function voidInvoice(invoiceId: string, reason: string, actor: Actor) {
  const organizationId = await ownerOfInvoice(invoiceId);
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', 'Only unpaid invoices can be voided');
    await db().saasInvoice.update({ where: { id: invoiceId }, data: { status: 'void', voidReason: reason } });
    if (inv.creditAppliedMinor) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: inv.creditAppliedMinor } } });
    if (inv.orderId) await db().marketplaceOrder.updateMany({ where: { id: inv.orderId, status: { in: ['awaiting_payment', 'payment_submitted'] } }, data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: `Invoice voided: ${reason}` } });
    await tenantAudit(organizationId, actor, { action: 'billing.invoice_voided', entity: 'saasInvoice', entityId: inv.id, summary: `Invoice ${inv.number} voided by TeamGoDevs: ${reason}` });
    await platformEvent(actor, { action: 'billing.invoice_voided', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number} voided: ${reason}` });
    if (inv.affectsStanding) await reactivateIfSettled(organizationId, actor, new Date());
    return (await loadInvoice(invoiceId))!;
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

/** Ends add-ons the tenant asked to drop, unless another active module still depends on them. Runs as the tenant. */
async function dropScheduledAddons(organizationId: string, at: Date) {
  const account = await getAccount(organizationId);
  const leaving = account.addons.filter((a) => a.removeAtPeriodEnd).map((a) => a.moduleId);
  let removed = 0;
  for (const a of await db().addonSubscription.findMany({ where: { removeAtPeriodEnd: true, endsAt: null }, include: { addon: { select: { name: true } } } })) {
    await db().addonSubscription.update({ where: { id: a.id }, data: { endsAt: at } });
    removed++;
    await tenantAudit(organizationId, JOB, { action: 'addon.removed', entity: 'addon', entityId: a.id, summary: `${a.addon.name} ended with the billing period (data kept)` });
  }
  for (const moduleId of leaving) {
    const active = (await db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } })).map((e) => e.moduleId);
    if (active.some((id) => id !== moduleId && getModule(id) && requiredChain(id).includes(moduleId))) continue;
    await db().moduleEntitlement.deleteMany({ where: { moduleId, source: 'addon' } });
    await db().saasAddon.delete({ where: { accountId_moduleId: { accountId: account.id, moduleId } } });
    removed++;
    await tenantAudit(organizationId, JOB, { action: 'addon.removed', entity: 'module', entityId: moduleId, summary: `${getModule(moduleId)?.name ?? moduleId} add-on ended with the billing period (data kept)` });
  }
  return removed;
}

async function advanceOne(organizationId: string, now: Date, out: RenewalSummary) {
  await inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const settings = await getBillingSettings();
    let sub = await db().subscription.findFirst();
    if (!sub || (sub.status !== 'active' && sub.status !== 'past_due')) return;
    const account = await getAccount(organizationId);

    // 1. Period end: cancel or renew.
    if (sub.currentPeriodEnd <= now) {
      if (account.cancelAtPeriodEnd) {
        await db().subscription.update({ where: { id: sub.id }, data: { status: 'cancelled', graceEndsAt: null } });
        await db().saasBillingAccount.update({ where: { id: account.id }, data: { cancelAtPeriodEnd: false } });
        out.cancelled++;
        await tenantAudit(organizationId, JOB, { action: 'subscription.cancelled', entity: 'subscription', entityId: sub.id, summary: 'Subscription ended at the close of the billing period as requested. Your data is kept.' });
        await platformEvent(JOB, { action: 'billing.cancelled', organizationId, summary: 'Cancelled at period end' });
        return;
      }
      out.addonsRemoved += await dropScheduledAddons(organizationId, now);
      const interval = sub.interval;
      let start = sub.currentPeriodEnd;
      // After a long gap (e.g. reactivated after suspension) start a fresh period today instead of back-billing.
      if (addInterval(start, interval) <= now) start = now;
      const end = addInterval(start, interval);
      const plan = await loadPlan(sub.planId);
      if (!plan) throw new Error(`Plan ${sub.planCode} not found`);
      const charges: Charge[] = [
        { kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`, amountMinor: priceFor(plan, interval), periodStart: start, periodEnd: end },
        ...(await addonCharges(organizationId, interval, start, end)),
      ];
      const inv = await issueInvoice(organizationId, {
        reason: 'renewal', charges, issueDate: now, periodStart: start, periodEnd: end, planCode: plan.code, interval,
        dedupeKey: `renewal:${organizationId}:${start.toISOString()}`,
      });
      sub = await db().subscription.update({ where: { id: sub.id }, data: { currentPeriodStart: start, currentPeriodEnd: end } });
      out.renewed++;
      if (inv) {
        out.invoices.push(inv.number);
        await tenantAudit(organizationId, JOB, { action: 'billing.invoice_issued', entity: 'saasInvoice', entityId: inv.id, summary: `Renewal invoice ${inv.number} for ${fmtDate(start)} – ${fmtDate(end)}, due ${fmtDate(inv.dueDate)}` });
        await platformEvent(JOB, { action: 'billing.renewed', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number} issued` });
      }
    }

    // 2. Overdue subscription invoices: grace period, then suspension (data is kept).
    const overdue = await db().saasInvoice.findMany({ where: { status: 'due', affectsStanding: true, dueDate: { lt: now } }, orderBy: { dueDate: 'asc' }, select: { number: true, dueDate: true } });
    if (!overdue.length) return;
    const graceEnd = new Date(overdue[0]!.dueDate.getTime() + (settings.graceDays ?? 7) * DAY_MS);
    if (graceEnd <= now) {
      await db().subscription.update({ where: { id: sub.id }, data: { status: 'suspended', graceEndsAt: graceEnd } });
      await db().saasBillingAccount.update({ where: { id: account.id }, data: { suspendedForNonPaymentAt: now } });
      out.suspended++;
      const summary = `Subscription suspended: invoice ${overdue[0]!.number} unpaid after the grace period. Data is kept; paying restores access.`;
      await tenantAudit(organizationId, JOB, { action: 'subscription.suspended', entity: 'subscription', entityId: sub.id, summary });
      await platformEvent(JOB, { action: 'billing.suspended', organizationId, summary });
    } else if (sub.status === 'active' || !sub.graceEndsAt) {
      await db().subscription.update({ where: { id: sub.id }, data: { status: 'past_due', graceEndsAt: graceEnd } });
      out.pastDue++;
      await tenantAudit(organizationId, JOB, { action: 'subscription.past_due', entity: 'subscription', entityId: sub.id, summary: `Invoice ${overdue[0]!.number} is overdue. Pay by ${fmtDate(graceEnd)} to avoid suspension.` });
    }
  });
}

/**
 * Advances every paid subscription: renewals at period end (or cancellation when scheduled),
 * past-due marking, and suspension after the grace period. Idempotent: running it twice for the
 * same `now` issues no duplicate invoices. Each tenant is its own transaction.
 */
export async function runRenewals(now = new Date()): Promise<RenewalSummary> {
  const out: RenewalSummary = { checked: 0, renewed: 0, invoices: [], cancelled: 0, pastDue: 0, suspended: 0, addonsRemoved: 0, errors: [] };
  const [subs, suspended] = await withoutTenant('renewal job: paid subscriptions across tenants', () =>
    Promise.all([
      db().subscription.findMany({ where: { status: { in: ['active', 'past_due'] } }, select: { organizationId: true }, orderBy: { organizationId: 'asc' } }),
      db().organization.findMany({ where: { status: 'suspended' }, select: { id: true } }),
    ]),
  );
  const suspendedOrgs = new Set(suspended.map((o) => o.id));
  for (const s of subs) {
    if (suspendedOrgs.has(s.organizationId)) continue; // manual tenant suspension: billing paused
    out.checked++;
    try {
      await advanceOne(s.organizationId, now, out);
    } catch (e) {
      out.errors.push({ organizationId: s.organizationId, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
