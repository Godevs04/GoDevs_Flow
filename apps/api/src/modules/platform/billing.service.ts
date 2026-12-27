import { calculateDocument, divRound, financialYear, getModule, includedModulesFor, INDUSTRY_PACKS_READY, missingDependencies, requiredChain, stateCodeOf } from '@godevsflow/shared';
import { db, inTransaction, isDuplicateKey, Prisma, rawExecute, rawQuery } from '../../db/client';
import { AppError, conflict, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { subscriptionStanding } from '../../lib/subscription';
import { currentTenant, currentTx, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { loadEntitlements, meantForUs } from '../../lib/entitlements';
import { featureDef, type AddonGrants, type FeatureId, type FeatureValues } from '@godevsflow/shared/entitlements';
import { openClosure } from '../core/account.service';
import { needsApproval } from '../customization/config.service';
import { copyOfPlan } from './plans';
import { mailBusiness } from './customer-mail';
import { invoiceIssuedMail, invoiceOverdueMail, planStartedMail, subscriptionEndedMail, suspendedMail } from './mail-templates';
import { switchOnDealers } from '../core/experience.service';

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
export async function lockSubscription(organizationId: string) {
  await rawQuery(Prisma.sql`SELECT id FROM subscriptions WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`);
}

export async function lockInvoice(organizationId: string, invoiceId: string) {
  const rows = await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM saas_invoices WHERE id = ${invoiceId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`);
  if (!rows.length) throw notFound('Invoice');
}

/** Which tenant an invoice / order belongs to (platform console actions name only the record). */
export async function ownerOfInvoice(invoiceId: string) {
  const inv = await withoutTenant('platform billing: resolve the tenant of a SaaS invoice', () => db().saasInvoice.findUnique({ where: { id: invoiceId }, select: { organizationId: true } }));
  if (!inv) throw notFound('Invoice');
  return inv.organizationId;
}

export const invoiceInclude = {
  lines: { orderBy: { lineNo: 'asc' } },
  payments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { refunds: { orderBy: { startedAt: 'asc' } } } },
} satisfies Prisma.SaasInvoiceInclude;

const accountInclude = { addons: { orderBy: { lineNo: 'asc' } } } satisfies Prisma.SaasBillingAccountInclude;

export async function getBillingSettings() {
  return db().platformBillingSettings.upsert({ where: { key: 'default' }, update: {}, create: { key: 'default' } });
}

/** GST on TeamGoDevs' own invoices. Without a GSTIN there is none, whatever rate is saved: only a registered seller may charge it. */
export const gstRateOf = (s: { gstin: string | null; gstRate: number }) => (s.gstin ? s.gstRate : 0);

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
  /** How many of it the amount is for, when more than one is possible. */
  quantity?: number;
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
  /** The plan that starts when this invoice is paid, and the credit its start will bring, already counted here. */
  planChange?: AskedChange;
}

/** A plan change that waits for its payment. Kept on its invoice; the dates are added when it starts. */
interface AskedChange {
  planId: string;
  interval: Interval;
  convert: boolean;
  mode: PlanChangeQuote['mode'];
  from: { planId: string; interval: Interval };
  /** Credit for the unused rest of the present plan that this invoice counts on. It exists only once the change starts. */
  expectedCreditMinor: number;
  /** How many of each thing the invoice charges. */
  items?: Record<string, number>;
  startedAt?: string;
  periodStart?: string;
  periodEnd?: string;
}

/** What an invoice took from the credit balance, which it gives back when it is voided. */
const creditTaken = (inv: { creditAppliedMinor: number; planChange: Prisma.JsonValue }) => inv.creditAppliedMinor - ((inv.planChange as AskedChange | null)?.expectedCreditMinor ?? 0);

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
    ? calculateDocument(positive.map((c) => ({ qtyMilli: 1000, unitPriceMinor: c.amountMinor, taxRate: gstRateOf(settings) })), { interState, billDiscountMinor: creditApplied, roundToRupee: true })
    : null;
  return { settings, org, orgAddress, interState, sellerCode, buyerCode, creditApplied, positive, calc };
}

export type SaasInvoiceRow = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>;

export function loadInvoice(id: string) {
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
    const expected = o.planChange?.expectedCreditMinor ?? 0;
    const priced = await priceCharges(organizationId, o.charges, (o.applyCredit === false ? 0 : account.creditMinor) + expected);
    const { settings, org, calc } = priced;
    if (!calc) return null;
    const planChange = o.planChange && { ...o.planChange, expectedCreditMinor: Math.min(expected, priced.creditApplied) };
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
        orderId: o.orderId, dedupeKey: o.dedupeKey, planChange: planChange && jsonValue(planChange), bank: settings.bank === null ? undefined : jsonValue(settings.bank),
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
    const used = creditTaken(inv);
    if (used > 0) await db().saasBillingAccount.update({ where: { id: account.id }, data: { creditMinor: { decrement: used } } });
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
export const entitlementsOn = (plan: PlanRow, without: string[] = []) => loadEntitlements(plan, new Date(), without);

export interface PlanConflict { code: 'limit' | 'orders' | 'approvals' | 'modules' | 'period'; message: string; details: Record<string, unknown> }

/** Everything that stands in the way of moving to `plan`, with the add-ons `without` gone. Nothing is ever deleted to make a plan fit. Runs as the tenant. */
export async function planConflicts(plan: PlanRow, addonIds: string[], without: string[] = []): Promise<PlanConflict[]> {
  const out: PlanConflict[] = [];
  const [usage, after] = await Promise.all([usageOf(), entitlementsOn(plan, without)]);
  for (const k of ['users', 'branches', 'warehouses'] as const) {
    const limit = after.limits[k];
    if (limit != null && usage[k] > limit) {
      out.push({ code: 'limit', message: `The ${plan.name} plan allows ${limit} ${k}; you have ${usage[k]}. Reduce them first.`, details: { kind: k, limit, used: usage[k] } });
    }
  }
  // What the plan leaves out must not be in use: its screens would disappear with work still open.
  // After a lapse nobody can open the orders to finish them; they stay stored and come back with a plan that has them.
  const lapsed = subscriptionStanding(await db().subscription.findFirst()) === 'lapsed';
  if (!after.switches.includes('purchasing.orders') && !lapsed) {
    const open = await db().purchaseOrder.count({ where: { status: { in: ['draft', 'pending_approval', 'approved', 'partially_received'] } } });
    if (open) out.push({ code: 'orders', message: `The ${plan.name} plan does not include purchase orders. Receive, close or cancel ${open === 1 ? 'the open one' : `the ${open} open ones`} first.`, details: { open } });
  }
  // An open order may keep stock, and only its own screen can let go of it.
  if (!after.switches.includes('wholesale.sales_orders') && !lapsed) {
    const open = await db().salesOrder.count({ where: { status: { in: ['draft', 'confirmed', 'part_fulfilled'] } } });
    if (open) out.push({ code: 'orders', message: `The ${plan.name} plan does not include sales orders. Deliver, close or cancel ${open === 1 ? 'the open one' : `the ${open} open ones`} first.`, details: { open } });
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

export function refuseConflict(first?: PlanConflict) {
  if (first) throw new AppError(first.code === 'limit' ? 'LIMIT_REACHED' : 'CONFLICT', first.message, first.details);
}

/** Makes the modules of a plan available to the business; nothing that is there changes. Returns how many are new. Runs as the tenant. */
export async function grantPlanModules(plan: { includedModules: string[] }) {
  const included = await planModulesOf(plan);
  const published = await db().moduleDefinition.findMany({ where: { lifecycle: 'published', moduleId: { in: included } }, select: { moduleId: true } });
  const { count } = await db().moduleEntitlement.createMany({ data: published.map(({ moduleId }) => ({ moduleId, status: 'available' as const, source: 'plan' as const })), skipDuplicates: true });
  return count;
}

/**
 * Aligns plan entitlements with `plan`: grants newly included modules, drops unused ones it no longer includes, and ends
 * the add-ons the plan now brings. What was charged for the rest of `period` comes back as credit; null when the caller
 * has already counted it. Runs as the tenant, in its transaction.
 */
export async function applyPlanEntitlements(organizationId: string, plan: PlanRow, period: Period | null) {
  if (period) {
    const back = await unusedValue(period, (await recurringAddons(organizationId, period.interval, plan)).filter((a) => a.covered));
    if (back) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: back } } });
  }
  const included = await planModulesOf(plan);
  const published = new Set((await db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, select: { moduleId: true } })).map((m) => m.moduleId));
  const account = await getAccount(organizationId);
  await db().moduleEntitlement.deleteMany({ where: { source: 'plan', moduleId: { notIn: included }, status: { notIn: ['activated', 'suspended'] } } });
  const grant = included.filter((m) => published.has(m));
  if (grant.length) {
    await grantPlanModules(plan);
    // A module bought as an add-on that the new plan includes is no longer billed separately.
    await db().moduleEntitlement.updateMany({ where: { moduleId: { in: grant }, source: 'addon' }, data: { source: 'plan' } });
  }
  await switchOnDealers(plan);
  if (account.addons.some((a) => included.includes(a.moduleId))) {
    await db().saasAddon.deleteMany({ where: { accountId: account.id, moduleId: { in: included } } });
  }
  // The same for the add-ons of the catalogue: nobody pays for what the plan now brings. Bought for good stays for good.
  const now = new Date();
  for (const a of await db().addonSubscription.findMany({ where: { source: 'purchase', addon: { billing: 'recurring' }, ...runningAddon(now) } })) {
    if (coveredBy(plan, a.grants as AddonGrants)) await db().addonSubscription.update({ where: { id: a.id }, data: { endsAt: now } });
  }
  // Orders nobody has paid are called off. When a payment was reported, the money may be on its way: see `deliverOrder`.
  for (const o of await db().marketplaceOrder.findMany({ where: { status: 'awaiting_payment' }, include: { addon: true } })) {
    const unneeded = o.addon ? o.addon.billing === 'recurring' && coveredBy(plan, termsOf(o, o.addon).grants) : o.moduleIds.length > 0 && o.moduleIds.every((m) => included.includes(m));
    if (unneeded) await cancelMarketplaceOrder(o.id, SYSTEM, `The ${plan.name} plan includes it`, organizationId);
  }
}

const SYSTEM: Actor = { kind: 'system', name: 'GoDevsFlow billing' };
const runningAddon = (now: Date) => ({ OR: [{ endsAt: null }, { endsAt: { gt: now } }] });

type Brings = Pick<PlanRow, 'features' | 'usersLimit' | 'branchesLimit' | 'warehousesLimit'>;
type Kept = Brings & { priceMonthlyMinor: number | null; priceAnnualMinor: number | null };
const valueIn = (p: Brings, id: FeatureId) => (id === 'users' ? p.usersLimit : id === 'branches' ? p.branchesLimit : id === 'warehouses' ? p.warehousesLimit : (p.features as FeatureValues)[id]);
/** An add-on that only switches on what the plan has, or adds to what is unlimited, brings nothing. */
const coveredBy = (plan: Brings, grants: AddonGrants) => (Object.entries(grants) as [FeatureId, true | number][]).every(([id, v]) => valueIn(plan, id) === (v === true ? true : null));

/** What was offered when it was ordered. */
const termsOf = (order: { addonTerms: Prisma.JsonValue }, def: { grants: Prisma.JsonValue; validDays: number | null }) =>
  (order.addonTerms ?? { grants: def.grants, validDays: def.validDays }) as { grants: AddonGrants; validDays: number | null };

/** Modules marked for removal that no other active module needs. Runs as the tenant. */
async function leavingModules(account: Awaited<ReturnType<typeof getAccount>>) {
  const active = (await db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } })).map((e) => e.moduleId);
  const leaving: string[] = [];
  for (const { moduleId } of account.addons.filter((a) => a.removeAtPeriodEnd)) {
    if (!active.some((id) => id !== moduleId && !leaving.includes(id) && getModule(id) && requiredChain(id).includes(moduleId))) leaving.push(moduleId);
  }
  return leaving;
}

interface RecurringAddon { kind: 'module' | 'addon'; code: string; name: string; priceMinor: number; quantity: number; subscriptionId?: string; covered: boolean; leaving: boolean }

/** Everything bought that is billed with each period: whether `plan` brings it, and whether it was asked to end. Runs as the tenant. */
async function recurringAddons(organizationId: string, interval: Interval, plan: PlanRow, at = new Date()): Promise<RecurringAddon[]> {
  const account = await getAccount(organizationId);
  const ids = account.addons.map((a) => a.moduleId);
  const [defs, extras, included, leaving] = await Promise.all([
    db().moduleDefinition.findMany({ where: { moduleId: { in: ids } } }),
    db().addonSubscription.findMany({ where: { source: 'purchase', addon: { billing: 'recurring' }, ...runningAddon(at) }, include: { addon: true }, orderBy: { id: 'asc' } }),
    planModulesOf(plan), leavingModules(account),
  ]);
  return [
    ...ids.flatMap((id): RecurringAddon[] => {
      const d = defs.find((x) => x.moduleId === id);
      return d ? [{ kind: 'module', code: id, name: `${d.name} add-on`, priceMinor: priceFor(d, interval), quantity: 1, covered: included.includes(id), leaving: leaving.includes(id) }] : [];
    }),
    ...extras.map((x): RecurringAddon => ({
      kind: 'addon', code: x.addon.code, name: `${x.quantity > 1 ? `${x.quantity} × ` : ''}${x.addon.name}`, priceMinor: priceFor(x.addon, interval) * x.quantity, quantity: x.quantity,
      subscriptionId: x.id, covered: coveredBy(plan, x.grants as AddonGrants), leaving: x.removeAtPeriodEnd,
    })),
  ];
}

type Period = Pick<Prisma.SubscriptionGetPayload<object>, 'interval' | 'currentPeriodStart' | 'currentPeriodEnd'>;

/** The part of the present period that was charged for these and is not used. What was never charged is worth nothing. */
async function unusedValue(period: Period, items: RecurringAddon[], now = new Date(), paidOnly = false) {
  const remaining = period.currentPeriodEnd.getTime() - now.getTime();
  if (!items.length || remaining <= 0) return 0;
  const whole = period.currentPeriodEnd.getTime() - period.currentPeriodStart.getTime();
  const lines = await db().saasInvoiceLine.findMany({
    where: {
      kind: { in: ['module', 'addon'] }, code: { in: items.map((i) => i.code) },
      OR: [
        { periodEnd: period.currentPeriodEnd, invoice: { status: paidOnly ? 'paid' : { not: 'void' } } },
        // Billed before the period was known: it began when the payment was confirmed.
        { periodEnd: null, invoice: { status: 'paid', planChange: { path: ['periodEnd'], equals: period.currentPeriodEnd.toISOString() } } },
      ],
    },
  });
  return items.reduce((sum, i) => {
    const charged = lines.filter((l) => l.kind === i.kind && l.code === i.code).map((l) => prorate(l.amountMinor, remaining, l.periodEnd ? l.periodEnd.getTime() - l.periodStart!.getTime() : whole));
    return sum + Math.min(prorate(i.priceMinor, remaining, whole), Math.max(0, ...charged));
  }, 0);
}

/**
 * What was charged for the plan itself and is not used, at most the rest of `listMinor`. A plan that was set by hand and
 * never billed is worth nothing. Runs as the tenant.
 */
async function unusedPlanValue(period: Period, listMinor: number, now: Date) {
  const left = Math.max(0, period.currentPeriodEnd.getTime() - now.getTime());
  const lines = await db().saasInvoiceLine.findMany({ where: { kind: { in: ['plan', 'proration'] }, invoice: { status: 'paid' } }, include: { invoice: { select: { planChange: true } } } });
  const charged = lines.reduce((sum, l) => {
    const change = l.invoice.planChange as AskedChange | null;
    if (change && !change.startedAt) return sum; // It became credit instead.
    const start = l.periodStart ?? (change?.periodStart ? new Date(change.periodStart) : null);
    const end = l.periodEnd ?? (change?.periodEnd ? new Date(change.periodEnd) : null);
    if (!start || !end || start > now || end <= now) return sum;
    return sum + prorate(l.amountMinor, end.getTime() - now.getTime(), end.getTime() - start.getTime());
  }, 0);
  return Math.min(prorate(listMinor, left, period.currentPeriodEnd.getTime() - period.currentPeriodStart.getTime()), charged);
}

/** Charges for the add-ons of a period under `plan`: not for those it brings, nor for those that end before. */
export async function addonCharges(organizationId: string, interval: Interval, start: Date, end: Date, plan: PlanRow): Promise<Charge[]> {
  return (await recurringAddons(organizationId, interval, plan, start)).filter((a) => !a.covered && !a.leaving && a.priceMinor > 0)
    .map((a) => ({ kind: a.kind, code: a.code, description: `${a.name} (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`, amountMinor: a.priceMinor, quantity: a.quantity, periodStart: start, periodEnd: end }));
}

/** The plan as this customer has it: its own copy may have more or less than the plan has today. */
export const keptPlan = (plan: PlanRow, sub: Kept): PlanRow => ({
  ...plan, features: sub.features, usersLimit: sub.usersLimit, branchesLimit: sub.branchesLimit, warehousesLimit: sub.warehousesLimit,
  priceMonthlyMinor: sub.priceMonthlyMinor ?? plan.priceMonthlyMinor, priceAnnualMinor: sub.priceAnnualMinor ?? plan.priceAnnualMinor,
});
export const loadKeptPlan = async (sub: Kept & { planId: string }) => {
  const plan = await loadPlan(sub.planId);
  return plan && keptPlan(plan, sub);
};

/** Credit that can pay for something new. While the subscription itself is unpaid there is none: it may stem from that very bill. */
export async function spendableCredit(organizationId: string) {
  const [account, unpaid] = await Promise.all([getAccount(organizationId), db().saasInvoice.count({ where: { status: 'due', affectsStanding: true } })]);
  return unpaid ? 0 : account.creditMinor;
}

async function hasChargedSetupFee() {
  // A request that still waits for payment can be called off, so its fee is not charged yet.
  return (await db().saasInvoice.count({ where: { lines: { some: { kind: 'setup_fee' } }, OR: [{ status: 'paid' }, { status: 'due', planChange: { equals: Prisma.DbNull } }] } })) > 0;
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
 * Only what was paid is worth credit, so the running period must be settled first. With `paid`, the money for the change
 * has arrived already; a new period then begins at `from`, if given.
 */
export async function quotePlanChange(organizationId: string, input: PlanChangeInput, now = new Date(), opts: { convert?: boolean; contract?: string; paid?: { from?: Date } } = {}) {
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
    const had = await recurringAddons(organizationId, sub.interval, plan, now);

    const replacesUnpaid = Boolean(opts.paid?.from);
    if ((sub.status === 'past_due' || sub.status === 'suspended') && !replacesUnpaid) {
      throw new AppError('INVALID_STATE', 'Pay the overdue invoice before changing your plan');
    }
    if ((sub.status === 'active' || sub.status === 'cancelled') && !opts.paid) {
      const unpaid = await db().saasInvoice.findFirst({ where: { status: 'due', affectsStanding: true }, orderBy: { id: 'asc' } });
      if (unpaid) throw new AppError('INVALID_STATE', `Pay invoice ${unpaid.number} first. Your plan can be changed after that.`);
    }
    const inTheWay: PlanConflict[] = [];
    if (sub.status === 'trialing' && !opts.convert) {
      if (sub.planId === plan.id) throw conflict('You are already trying this plan. Choose "Subscribe" to start paying for it.');
      mode = 'switch_trial';
    } else if (sub.status !== 'active' && !replacesUnpaid) {
      mode = 'subscribe';
      periodStart = now;
      periodEnd = addInterval(now, interval);
      charges.push({ kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(periodStart)} – ${fmtDate(periodEnd)}`, amountMinor: priceFor(plan, interval), periodStart, periodEnd });
      if (plan.setupFeeMinor > 0 && !(await hasChargedSetupFee())) {
        charges.push({ kind: 'setup_fee', code: plan.code, description: `One-time setup fee (${plan.name})`, amountMinor: plan.setupFeeMinor });
      }
      charges.push(...(await addonCharges(organizationId, interval, periodStart, periodEnd, plan)));
      // Modules can be bought in the trial, for its remaining days.
      if (sub.status === 'trialing') creditToAdd = await unusedValue(sub, had, now);
    } else {
      mode = 'change';
      if (sub.planId === plan.id && sub.interval === interval) throw conflict('This is already your plan');
      const oldInterval = sub.interval;
      const whole = sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime();
      const remaining = Math.max(0, sub.currentPeriodEnd.getTime() - now.getTime());
      const oldPrice = currentPlan ? priceFor(keptPlan(currentPlan, sub), oldInterval) : 0;
      if (oldInterval === interval) {
        const diffMinor = prorate(priceFor(plan, interval), remaining, whole) - prorate(oldPrice, remaining, whole);
        if (diffMinor > 0) {
          charges.push({ kind: 'proration', code: plan.code, description: `Upgrade ${currentPlan?.name ?? sub.planCode} → ${plan.name}, prorated ${fmtDate(now)} – ${fmtDate(sub.currentPeriodEnd)}`, amountMinor: diffMinor, periodStart: now, periodEnd: sub.currentPeriodEnd });
        } else creditToAdd = Math.max(0, (await unusedPlanValue(sub, oldPrice, now)) - prorate(priceFor(plan, interval), remaining, whole));
        // For a few hours a larger plan would cost next to nothing, and the next period would then start on it unpaid.
        if (priceFor(plan, interval) > oldPrice && remaining < DAY_MS && !opts.paid && !opts.contract) {
          inTheWay.push({ code: 'period', message: `Your present period ends on ${fmtDate(sub.currentPeriodEnd)}. Ask for the larger plan once the next one has begun.`, details: { periodEnd: sub.currentPeriodEnd } });
        }
        creditToAdd += await unusedValue(sub, had.filter((a) => a.covered), now);
      } else {
        // New billing cycle from today: unused value of the old plan and add-ons becomes credit.
        creditToAdd = await unusedPlanValue(sub, oldPrice, now);
        creditToAdd += await unusedValue(sub, had, now, true);
        periodStart = new Date(opts.paid?.from ?? now);
        periodEnd = addInterval(periodStart, interval);
        charges.push({ kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(periodStart)} – ${fmtDate(periodEnd)}`, amountMinor: priceFor(plan, interval), periodStart, periodEnd });
        charges.push(...(await addonCharges(organizationId, interval, periodStart, periodEnd, plan)));
      }
    }
    // A request that waits already is replaced by this one, which frees the credit it took.
    const waiting = await waitingChange();
    const creditAvailable = account.creditMinor + creditToAdd + (waiting ? creditTaken(waiting) : 0);
    const priced = await priceCharges(organizationId, charges, creditAvailable);
    // A new period starts without the add-ons that were to end with the old one.
    const newPeriod = periodStart !== sub.currentPeriodStart;
    const ending = newPeriod ? had.filter((a) => a.leaving && a.subscriptionId).map((a) => a.subscriptionId!) : [];
    const [ours, conflicts, have, will] = await Promise.all([meantForUs(), planConflicts(plan, account.addons.map((a) => a.moduleId), ending), loadEntitlements(sub), entitlementsOn(plan, ending)]);
    const only = (a: FeatureId[], b: FeatureId[]) => a.filter((id) => !b.includes(id) && ours(id)).map((id) => featureDef(id).name);
    const quote: PlanChangeQuote = {
      conflicts: [...inTheWay, ...conflicts], gains: only(will.switches, have.switches), losses: only(have.switches, will.switches),
      mode, charges, creditToAddMinor: creditToAdd, periodStart, periodEnd,
      totals: { taxableMinor: priced.calc?.taxableMinor ?? 0, taxMinor: priced.calc?.taxMinor ?? 0, totalMinor: priced.calc?.totalMinor ?? 0, creditAppliedMinor: priced.creditApplied },
    };
    return { plan, sub, quote };
  });
}

/** The plan change that waits for its payment, if any. There is one at a time. Runs as the tenant. */
export const waitingChange = () => db().saasInvoice.findFirst({ where: { status: 'due', planChange: { not: Prisma.DbNull } }, include: invoiceInclude });

/** Ends a request that nobody has paid. While a payment is on its way, it cannot be ended. */
export async function callOffChange(organizationId: string, actor: Actor, reason: string) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    const open = await waitingChange();
    if (!open) return false;
    await lockInvoice(organizationId, open.id);
    const inv = (await loadInvoice(open.id))!;
    if (inv.payments.some((p) => p.status === 'submitted')) throw conflict(`Your payment for ${inv.number} is on its way. The plan can be changed once it has arrived or failed.`);
    await makeVoid(inv, reason);
    await tenantAudit(organizationId, actor, { action: 'subscription.change_withdrawn', entity: 'saasInvoice', entityId: inv.id, summary: `${inv.number} is no longer needed: ${reason}` });
    await platformEvent(actor, { action: 'billing.change_withdrawn', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number}: ${reason}` });
    return true;
  });
}

type Quoted = Awaited<ReturnType<typeof quotePlanChange>>;

/** Puts the business on the quoted plan. Runs as the tenant, in its transaction. */
async function startPlan(organizationId: string, { plan, sub: before, quote }: Quoted, interval: Interval, actor: Actor, now: Date, note = '') {
  const account = await getAccount(organizationId);
  const sub = await db().subscription.update({
    where: { id: before.id },
    data: {
      planId: plan.id, planCode: plan.code, interval, ...copyOfPlan(plan), graceEndsAt: null,
      ...(quote.mode === 'subscribe' ? { status: 'active' as const } : {}),
      ...(quote.mode === 'switch_trial' ? {} : { currentPeriodStart: quote.periodStart, currentPeriodEnd: quote.periodEnd }),
    },
  });
  if (quote.periodStart !== before.currentPeriodStart) await dropScheduledAddons(organizationId, now, SYSTEM);
  await applyPlanEntitlements(organizationId, plan, null);
  if (quote.mode === 'subscribe') await db().saasBillingAccount.update({ where: { id: account.id }, data: { cancelAtPeriodEnd: false, cancelRequestedAt: null, cancelReason: null } });
  const verb = quote.mode === 'subscribe' ? 'Subscribed to' : quote.mode === 'switch_trial' ? 'Trial switched to' : 'Plan changed to';
  const summary = `${verb} ${plan.name} (${interval})${note}`;
  await tenantAudit(organizationId, actor, { action: quote.mode === 'subscribe' ? 'subscription.subscribed' : 'subscription.plan_changed', entity: 'subscription', entityId: sub.id, summary, changes: { plan: { from: before.planCode, to: plan.code }, interval: { from: before.interval, to: interval } } });
  await platformEvent(actor, { action: quote.mode === 'subscribe' ? 'billing.subscribed' : 'billing.plan_changed', entity: 'subscription', entityId: sub.id, organizationId, summary });
  // A trial that moves to another plan has started nothing that is paid for.
  if (quote.mode !== 'switch_trial') await mailBusiness(organizationId, planStartedMail(`${sub.id}:${now.toISOString()}`, plan.name, sub.currentPeriodEnd));
  return sub;
}

const rupees = (minor: number) => `₹${(minor / 100).toFixed(2)}`;
const itemKey = (c: { kind: string; code?: string | null }) => `${c.kind}:${c.code ?? ''}`;
const itemsOf = (charges: Charge[]) => charges.reduce<Record<string, number>>((all, c) => ({ ...all, [itemKey(c)]: (all[itemKey(c)] ?? 0) + (c.quantity ?? 1) }), {});

/**
 * Moves a business to another plan. What costs nothing happens at once. When there is something to pay, only the invoice is
 * issued, and the plan starts when its payment is confirmed (`startPaidChange`). A `contract`, which only a super admin can
 * give, starts the plan at once and is billed on terms.
 */
export async function changePlan(organizationId: string, input: PlanChangeInput, actor: Actor, opts: { convert?: boolean; contract?: string; paid?: object } = {}) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    await callOffChange(organizationId, actor, 'Another plan was chosen');
    const now = new Date();
    const quoted = await quotePlanChange(organizationId, input, now, opts);
    const { plan, sub: before, quote } = quoted;
    refuseConflict(quote.conflicts[0]);
    const reason = quote.mode === 'subscribe' ? 'conversion' as const : 'plan_change' as const;

    if (quote.totals.totalMinor > 0 && !opts.contract) {
      // The new period is not known yet: it starts with the payment.
      const later = quote.periodStart !== before.currentPeriodStart;
      const dates = `${fmtDate(quote.periodStart)} – ${fmtDate(quote.periodEnd)}`;
      const invoice = (await issueInvoice(organizationId, {
        reason, issueDate: now, planCode: plan.code, interval: input.interval, affectsStanding: false,
        charges: later ? quote.charges.map((c) => ({ ...c, description: c.description.replace(dates, 'from the day the payment is confirmed'), periodStart: undefined, periodEnd: undefined })) : quote.charges,
        ...(later ? {} : { periodStart: quote.periodStart, periodEnd: quote.periodEnd }),
        planChange: { planId: plan.id, interval: input.interval, convert: opts.convert ?? false, mode: quote.mode, from: { planId: before.planId, interval: before.interval }, expectedCreditMinor: quote.creditToAddMinor, items: itemsOf(quote.charges) },
      }))!;
      const summary = `${plan.name} (${input.interval}) asked for; it starts when the payment of ${invoice.number} (${rupees(invoice.totalMinor)}) is confirmed`;
      await tenantAudit(organizationId, actor, { action: 'subscription.change_requested', entity: 'saasInvoice', entityId: invoice.id, summary });
      await platformEvent(actor, { action: 'billing.change_requested', entity: 'saasInvoice', entityId: invoice.id, organizationId, summary });
      return { subscription: withLimits(before), invoice, quote, waiting: true };
    }

    if (quote.creditToAddMinor > 0) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: quote.creditToAddMinor } } });
    const invoice = quote.charges.length
      ? await issueInvoice(organizationId, { reason, charges: quote.charges, issueDate: now, periodStart: quote.periodStart, periodEnd: quote.periodEnd, planCode: plan.code, interval: input.interval })
      : null;
    const note = `${opts.contract ? `; contract ${opts.contract}` : ''}${invoice ? `; invoice ${invoice.number}` : ''}${quote.creditToAddMinor > 0 ? `; credit ${rupees(quote.creditToAddMinor)}` : ''}`;
    const sub = await startPlan(organizationId, quoted, input.interval, actor, now, note);
    return { subscription: withLimits(sub), invoice, quote, waiting: false };
  });
}

/**
 * Starts the plan whose invoice has just been paid. The paid period begins now. For a larger plan within the running
 * period, the days that passed since the request come back as credit.
 * What was paid for and is no longer there comes back as credit. When the business has changed in between so that the
 * request no longer fits, nothing is forced: what was paid becomes credit, and where the plan is still possible the change
 * is worked out again. Runs as the tenant, in its transaction.
 */
async function startPaidChange(organizationId: string, inv: SaasInvoiceRow, actor: Actor, now: Date) {
  const asked = inv.planChange as unknown as AskedChange;
  const input = { planId: asked.planId, interval: asked.interval };
  // A paid change to another interval takes the place of a renewal that came in between and was not paid. The new period
  // then begins with the one it replaces, so no day is free and none is paid twice.
  const replaced = asked.mode === 'change' && asked.interval !== asked.from.interval ? await unpaidRenewal(organizationId) : null;
  const add = async (minor: number) => { if (minor > 0) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: minor } } }); };
  let quoted: Quoted | null = null;
  let problem: string;
  try {
    quoted = await quotePlanChange(organizationId, input, now, { convert: asked.convert, paid: { from: replaced?.periodStart ?? undefined } });
    problem = quoted.quote.conflicts[0]?.message ?? '';
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    problem = e.message;
  }

  if (quoted && !problem) {
    const { sub, quote } = quoted;
    const upgrade = inv.lines.find((l) => l.kind === 'proration');
    // A setup fee is charged with the request or never; the difference between plans is judged by its period.
    const wanted = Object.entries(itemsOf(quote.charges)).filter(([key]) => !/^(setup_fee|proration):/.test(key));
    const items = asked.items ?? itemsOf(inv.lines.map((l) => ({ ...l, code: l.code ?? undefined, kind: l.kind as Charge['kind'] })) as Charge[]);
    // A few days pass before a payment is confirmed. After a week, the days used on the old plan count.
    const late = now.getTime() - inv.issueDate.getTime() > 7 * DAY_MS && quote.creditToAddMinor < asked.expectedCreditMinor;
    const same = quote.mode === asked.mode && !late
      && (asked.mode === 'subscribe' || (sub.planId === asked.from.planId && sub.interval === asked.from.interval))
      && (!upgrade || upgrade.periodEnd?.getTime() === sub.currentPeriodEnd.getTime())
      && wanted.every(([key, n]) => (items[key] ?? 0) >= n);
    if (same) {
      const still = new Map(wanted);
      const dropped = upgrade ? 0 : inv.lines.filter((l) => l.kind !== 'setup_fee').reduce((sum, l) => sum + l.amountMinor - Math.round((l.amountMinor * (still.get(itemKey(l)) ?? 0)) / items[itemKey(l)]!), 0);
      const waited = upgrade ? upgrade.amountMinor - prorate(upgrade.amountMinor, upgrade.periodEnd!.getTime() - now.getTime(), upgrade.periodEnd!.getTime() - upgrade.periodStart!.getTime()) : 0;
      if (replaced) {
        await makeVoid(replaced, `Replaced by ${inv.number}`);
        await tenantAudit(organizationId, actor, { action: 'billing.invoice_voided', entity: 'saasInvoice', entityId: replaced.id, summary: `Invoice ${replaced.number} is no longer needed: ${inv.number} is paid instead` });
        await platformEvent(actor, { action: 'billing.invoice_voided', entity: 'saasInvoice', entityId: replaced.id, organizationId, summary: `${replaced.number} replaced by ${inv.number}` });
        await reactivateIfSettled(organizationId, actor, now);
      }
      await add(waited + dropped + Math.max(0, quote.creditToAddMinor - asked.expectedCreditMinor));
      await startPlan(organizationId, quoted, asked.interval, actor, now, `; ${inv.number} paid`);
      await db().saasInvoice.update({ where: { id: inv.id }, data: { planChange: jsonValue({ ...asked, startedAt: now, periodStart: quote.periodStart, periodEnd: quote.periodEnd }) } });
      return;
    }
  }
  // The setup fee is not credited: it stays paid and is not charged again.
  const back = inv.lines.filter((l) => l.kind !== 'setup_fee').reduce((n, l) => n + l.amountMinor, 0) - asked.expectedCreditMinor;
  await add(back);
  const summary = `${inv.number} is paid, but the plan was not started: ${problem || 'your subscription changed after the request'}. ${rupees(back)} is now credit.`;
  await tenantAudit(organizationId, actor, { action: 'subscription.change_not_started', entity: 'saasInvoice', entityId: inv.id, summary });
  await platformEvent(actor, { action: 'billing.change_not_started', entity: 'saasInvoice', entityId: inv.id, organizationId, summary });
  if (quoted && !problem && (asked.convert || quoted.sub.status === 'active')) await changePlan(organizationId, input, actor, { convert: asked.convert, paid: {} });
}

/** The unpaid renewal of the running period, locked. A payment reported for it has to be looked at first. Runs as the tenant. */
async function unpaidRenewal(organizationId: string) {
  const sub = await db().subscription.findFirstOrThrow();
  const found = await db().saasInvoice.findFirst({ where: { status: 'due', reason: 'renewal', periodEnd: sub.currentPeriodEnd }, select: { id: true } });
  if (!found) return null;
  await lockInvoice(organizationId, found.id);
  const renewal = (await loadInvoice(found.id))!;
  if (renewal.status !== 'due') return null;
  if (renewal.payments.some((p) => p.status === 'submitted')) throw conflict(`The payment for ${renewal.number} is still on its way. It is for the period that this change replaces, so it has to be settled first.`);
  return renewal;
}

/** Voids an unpaid invoice and gives back the credit it took. Runs as the tenant, in its transaction. */
async function makeVoid(inv: SaasInvoiceRow, reason: string) {
  await db().saasInvoice.update({ where: { id: inv.id }, data: { status: 'void', voidReason: reason } });
  if (creditTaken(inv)) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: creditTaken(inv) } } });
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
    // Packs of other trades are not sold before they were proven with real businesses.
    if (!INDUSTRY_PACKS_READY) unavailable.push(...toBuy.filter((m) => getModule(m)?.category === 'industry' && !unavailable.includes(m)));
    // Without a price a module is not for sale by itself. It comes with a plan and is never given away.
    if (!unavailable.length && defs.some((d) => priceFor(d, 'monthly') <= 0 || priceFor(d, 'annual') <= 0)) throw conflict('Not sold separately. It comes with a larger plan.');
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
        const invoice = await issueInvoice(organizationId, { reason: 'module_purchase', charges: q.charges, orderId: created.id, affectsStanding: false, interval: q.interval, applyCredit: (await spendableCredit(organizationId)) > 0 });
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
async function startAddon(order: { id: string; organizationId: string; addonId: string | null; addonQuantity: number; addonTerms: Prisma.JsonValue }) {
  const def = await db().addonDefinition.findUniqueOrThrow({ where: { id: order.addonId! } });
  const { grants, validDays } = termsOf(order, def);
  const now = new Date();
  await db().addonSubscription.createMany({
    data: [{ organizationId: order.organizationId, addonId: def.id, quantity: order.addonQuantity, source: 'purchase', grants, startsAt: now, endsAt: validDays ? new Date(now.getTime() + validDays * DAY_MS) : null, orderId: order.id }],
    skipDuplicates: true,
  });
}

/**
 * Starts what a confirmed payment was for. Between order and payment things may have changed:
 *  - the plan now brings it: it is not billed as an add-on, and what was paid becomes credit;
 *  - another period has begun: what was paid for the old one becomes credit towards the present period. If that is not
 *    enough, the order waits for the rest; it never becomes a debt of the subscription.
 * Runs as the tenant, in its transaction.
 */
async function deliverOrder(organizationId: string, order: Prisma.MarketplaceOrderGetPayload<object>, inv: SaasInvoiceRow, now: Date) {
  const sub = await db().subscription.findFirstOrThrow();
  const plan = (await loadKeptPlan(sub))!;
  const def = order.addonId ? await db().addonDefinition.findUniqueOrThrow({ where: { id: order.addonId } }) : null;
  const included = await planModulesOf(plan);
  const covered = (code: string | null) => (def ? def.billing === 'recurring' && coveredBy(plan, termsOf(order, def).grants) : included.includes(code ?? ''));
  const lines = inv.lines.filter((l) => l.kind === 'module' || l.kind === 'addon');
  const old = lines.filter((l) => !covered(l.code) && l.periodEnd && l.periodEnd.getTime() !== sub.currentPeriodEnd.getTime());
  const back = [...lines.filter((l) => covered(l.code)), ...old].reduce((n, l) => n + l.amountMinor, 0);
  if (back) await db().saasBillingAccount.updateMany({ data: { creditMinor: { increment: back } } });

  if (old.length && sub.status !== 'trialing' && sub.status !== 'cancelled' && sub.currentPeriodEnd > now) {
    const whole = sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime();
    const defs = def ? [] : await db().moduleDefinition.findMany({ where: { moduleId: { in: old.map((l) => l.code!) } } });
    const rest = await issueInvoice(organizationId, {
      reason: 'module_purchase', affectsStanding: false, orderId: order.id, interval: sub.interval, issueDate: now,
      charges: old.map((l) => ({
        kind: l.kind, code: l.code!, amountMinor: prorate(def ? priceFor(def, sub.interval) * order.addonQuantity : priceFor(defs.find((d) => d.moduleId === l.code) ?? {}, sub.interval), sub.currentPeriodEnd.getTime() - now.getTime(), whole),
        description: `${def ? `${order.addonQuantity > 1 ? `${order.addonQuantity} × ` : ''}${def.name}` : `${getModule(l.code!)?.name ?? l.code} add-on`} · ${fmtDate(now)} – ${fmtDate(sub.currentPeriodEnd)} (part of the ${sub.interval} price)`,
        periodStart: now, periodEnd: sub.currentPeriodEnd,
      })),
    });
    if (rest?.status === 'due') {
      return { status: 'awaiting_payment' as const, invoiceId: rest.id, activated: [] as string[], text: `waits for ${rest.number} (${rupees(rest.totalMinor)}), because a new period has begun; ${rupees(back)} was counted` };
    }
  }
  const credited = back ? `; ₹${(back / 100).toFixed(2)} became credit` : '';
  if (def) {
    if (covered(null)) return { status: 'cancelled' as const, activated: [] as string[], text: `not started, because the plan includes it${credited}` };
    await startAddon(order);
    return { status: 'paid' as const, activated: [] as string[], text: `added${credited}` };
  }
  const activated = await activatePurchasedModules(organizationId, order.moduleIds.filter((m) => !covered(m)), order.requestedModuleId!, undefined);
  return { status: 'paid' as const, activated, text: `${activated.length ? `activated (${activated.map((m) => getModule(m)?.name ?? m).join(', ')})` : 'available to activate'}${credited}` };
}

/** Orders an add-on. It starts when its payment has arrived, or at once when there is nothing to pay. */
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
      data: { organizationId, number, moduleIds: [], addonId: def.id, addonQuantity: input.quantity, addonTerms: { grants: def.grants, validDays: def.validDays } as Prisma.InputJsonValue, status: 'awaiting_payment', requestedBy: jsonValue({ id: actor.id, name: actor.name }), idempotencyKey: idempotencyKey ?? null },
    });
    const invoice = await issueInvoice(organizationId, { reason: 'module_purchase', charges: [charge], orderId: created.id, affectsStanding: false, interval: sub.interval, applyCredit: (await spendableCredit(organizationId)) > 0 });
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
    if (remove) {
      const plan = (await loadKeptPlan(await db().subscription.findFirstOrThrow()))!;
      const modules = (await getAccount(organizationId)).addons.map((m) => m.moduleId);
      const [now, after] = [await planConflicts(plan, modules), await planConflicts(plan, modules, [id])];
      // Only what the removal itself would cause.
      refuseConflict(after.find((c) => !now.some((n) => n.code === c.code && n.details.kind === c.details.kind)));
    }
    await db().addonSubscription.update({ where: { id }, data: { removeAtPeriodEnd: remove } });
    await tenantAudit(organizationId, actor, { action: remove ? 'addon.removal_scheduled' : 'addon.removal_withdrawn', entity: 'addon', entityId: id, summary: remove ? `${a.addon.name} will end with the current period` : `${a.addon.name} kept` });
  });
}

export async function cancelMarketplaceOrder(orderId: string, actor: Actor, reason: string, organizationId?: string) {
  const orgId = organizationId ?? (await withoutTenant('platform billing: resolve the tenant of a marketplace order', () => db().marketplaceOrder.findUnique({ where: { id: orderId }, select: { organizationId: true } })))?.organizationId;
  if (!orgId) throw notFound('Order');
  return inOrgTx(orgId, async () => {
    // The same order of locks as a payment: either the order is cancelled first, or the money is.
    await lockSubscription(orgId);
    const locked = await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM marketplace_orders WHERE id = ${orderId}::uuid AND "organizationId" = ${orgId}::uuid FOR UPDATE`);
    if (!locked.length) throw notFound('Order');
    const order = await db().marketplaceOrder.findFirstOrThrow({ where: { id: orderId } });
    if (order.status !== 'awaiting_payment' && order.status !== 'payment_submitted') throw new AppError('INVALID_STATE', `Order is ${order.status.replace('_', ' ')} and cannot be cancelled`);
    // The money may have arrived already.
    if (order.status === 'payment_submitted') throw conflict(`The payment for order ${order.number} is on its way. The order can be cancelled if it fails.`);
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

const METHOD = { bank_transfer: 'bank transfer', upi: 'UPI', razorpay: 'Razorpay', other: 'other' } as const;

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

/**
 * The only place where a payment starts something. It takes a recorded payment (`submitted`) whose money has arrived; the
 * caller has verified that (online-payments.service.ts). Doing it again changes nothing. Joins the caller's transaction.
 */
export async function confirmPayment(organizationId: string, invoiceId: string, paymentId: string, actor: Actor) {
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    const payment = inv.payments.find((p) => p.id === paymentId);
    if (inv.status === 'paid' && payment?.status === 'confirmed') return { invoice: inv, activated: [] as string[], replayed: true };
    if (inv.status !== 'due') throw new AppError('INVALID_STATE', `Invoice is ${inv.status}`);
    if (payment?.status !== 'submitted') throw notFound('Payment');
    if (payment.amountMinor !== inv.totalMinor - inv.amountPaidMinor) throw new AppError('INVALID_STATE', 'The payment is not for the amount of the invoice');
    const now = new Date();
    await db().saasPayment.update({ where: { id: paymentId }, data: { status: 'confirmed', confirmedBy: jsonValue({ id: actor.id, name: actor.name }), confirmedAt: now } });
    await db().saasInvoice.update({ where: { id: invoiceId }, data: { status: 'paid', amountPaidMinor: inv.totalMinor, paidAt: now } });

    let activated: string[] = [];
    if (inv.orderId) {
      const order = await db().marketplaceOrder.findFirst({ where: { id: inv.orderId } });
      if (order && order.status !== 'cancelled' && order.status !== 'paid') {
        const done = await deliverOrder(organizationId, order, inv, now);
        activated = done.activated;
        await db().marketplaceOrder.update({ where: { id: order.id }, data: done.status === 'paid' ? { status: 'paid', activatedAt: now } : done.status === 'awaiting_payment' ? { status: 'awaiting_payment', invoiceId: done.invoiceId } : { status: 'cancelled', cancelledAt: now, cancelReason: 'The plan includes it. The payment became credit.' } });
        const names = order.addonId ? (await db().addonDefinition.findUniqueOrThrow({ where: { id: order.addonId } })).name : order.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
        await tenantAudit(organizationId, actor, { action: 'marketplace.order_paid', entity: 'marketplaceOrder', entityId: order.id, summary: `${order.number} paid; ${names} ${done.text}` });
      }
    }
    await tenantAudit(organizationId, actor, { action: 'billing.payment_confirmed', entity: 'saasInvoice', entityId: inv.id, summary: `Payment for ${inv.number} received (${METHOD[payment.method]} ${payment.reference})` });
    await platformEvent(actor, { action: 'billing.payment_confirmed', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number} paid (₹${(inv.totalMinor / 100).toFixed(2)})` });
    if (inv.affectsStanding) await reactivateIfSettled(organizationId, actor, now);
    if (inv.planChange) await startPaidChange(organizationId, inv, actor, now);
    return { invoice: (await loadInvoice(invoiceId))!, activated, replayed: false };
  });
}

/** Closes a bank transfer that a customer reported while that was possible. Online payments are settled by Razorpay's answer. */
export async function rejectPayment(invoiceId: string, paymentId: string, reason: string, actor: Actor) {
  const organizationId = await ownerOfInvoice(invoiceId);
  return inOrgTx(organizationId, async () => {
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    const p = inv.payments.find((x) => x.id === paymentId);
    if (!p || p.status !== 'submitted' || p.gatewayPaymentId) throw notFound('Reported bank transfer');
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
    if (inv.payments.some((p) => p.status === 'submitted')) throw conflict('A payment for this invoice is on its way. The invoice can be voided if it fails.');
    await makeVoid(inv, reason);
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
async function dropScheduledAddons(organizationId: string, at: Date, actor: Actor) {
  const account = await getAccount(organizationId);
  let removed = 0;
  for (const a of await db().addonSubscription.findMany({ where: { removeAtPeriodEnd: true, ...runningAddon(at) }, include: { addon: { select: { name: true } } } })) {
    await db().addonSubscription.update({ where: { id: a.id }, data: { endsAt: at } });
    removed++;
    await tenantAudit(organizationId, actor, { action: 'addon.removed', entity: 'addon', entityId: a.id, summary: `${a.addon.name} ended with the billing period (data kept)` });
  }
  for (const moduleId of await leavingModules(account)) {
    await db().moduleEntitlement.deleteMany({ where: { moduleId, source: 'addon' } });
    await db().saasAddon.delete({ where: { accountId_moduleId: { accountId: account.id, moduleId } } });
    removed++;
    await tenantAudit(organizationId, actor, { action: 'addon.removed', entity: 'module', entityId: moduleId, summary: `${getModule(moduleId)?.name ?? moduleId} add-on ended with the billing period (data kept)` });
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

    // 1. Period end: cancel or renew. A business that is being closed gets no new bill, but works until the day it is erased,
    // as the owner was told. If the owner keeps it after all, the next run renews it from the day the paid period ended.
    const closing = sub.currentPeriodEnd <= now && !account.cancelAtPeriodEnd ? await openClosure() : null;
    if (closing) {
      if (sub.status === 'active' && sub.graceEndsAt?.getTime() !== closing.dueAt.getTime()) sub = await db().subscription.update({ where: { id: sub.id }, data: { graceEndsAt: closing.dueAt } });
    } else if (sub.currentPeriodEnd <= now) {
      out.addonsRemoved += await dropScheduledAddons(organizationId, now, JOB);
      if (account.cancelAtPeriodEnd) {
        await db().subscription.update({ where: { id: sub.id }, data: { status: 'cancelled', graceEndsAt: null } });
        await db().saasBillingAccount.update({ where: { id: account.id }, data: { cancelAtPeriodEnd: false } });
        out.cancelled++;
        await tenantAudit(organizationId, JOB, { action: 'subscription.cancelled', entity: 'subscription', entityId: sub.id, summary: 'Subscription ended at the close of the billing period as requested. Your data is kept.' });
        await platformEvent(JOB, { action: 'billing.cancelled', organizationId, summary: 'Cancelled at period end' });
        await mailBusiness(organizationId, subscriptionEndedMail(`${sub.id}:${sub.currentPeriodEnd.toISOString()}`));
        return;
      }
      // Credit held by a request that nobody has paid belongs to the plan that runs.
      const waiting = await waitingChange();
      if (waiting && creditTaken(waiting) > 0 && !waiting.payments.some((p) => p.status === 'submitted')) await callOffChange(organizationId, JOB, 'The next period began before it was paid');
      const interval = sub.interval;
      let start = sub.currentPeriodEnd;
      // After a long gap (e.g. reactivated after suspension) start a fresh period today instead of back-billing.
      if (addInterval(start, interval) <= now) start = now;
      const end = addInterval(start, interval);
      const plan = await loadKeptPlan(sub);
      if (!plan) throw new Error(`Plan ${sub.planCode} not found`);
      const charges: Charge[] = [
        { kind: 'plan', code: plan.code, description: `${plan.name} plan (${interval}) · ${fmtDate(start)} – ${fmtDate(end)}`, amountMinor: priceFor(plan, interval), periodStart: start, periodEnd: end },
        ...(await addonCharges(organizationId, interval, start, end, plan)),
      ];
      const inv = await issueInvoice(organizationId, {
        reason: 'renewal', charges, issueDate: now, periodStart: start, periodEnd: end, planCode: plan.code, interval,
        dedupeKey: `renewal:${organizationId}:${start.toISOString()}`,
      });
      sub = await db().subscription.update({ where: { id: sub.id }, data: { currentPeriodStart: start, currentPeriodEnd: end, ...(sub.status === 'active' ? { graceEndsAt: null } : {}) } });
      out.renewed++;
      if (inv) {
        out.invoices.push(inv.number);
        await tenantAudit(organizationId, JOB, { action: 'billing.invoice_issued', entity: 'saasInvoice', entityId: inv.id, summary: `Renewal invoice ${inv.number} for ${fmtDate(start)} – ${fmtDate(end)}, due ${fmtDate(inv.dueDate)}` });
        await platformEvent(JOB, { action: 'billing.renewed', entity: 'saasInvoice', entityId: inv.id, organizationId, summary: `${inv.number} issued` });
        await mailBusiness(organizationId, invoiceIssuedMail(inv, rupees(inv.totalMinor), inv.dueDate));
      }
    }

    // 2. Overdue subscription invoices: grace period, then suspension (data is kept).
    const overdue = await db().saasInvoice.findMany({ where: { status: 'due', affectsStanding: true, dueDate: { lt: now } }, orderBy: { dueDate: 'asc' }, select: { id: true, number: true, dueDate: true } });
    if (!overdue.length) return;
    const graceEnd = new Date(overdue[0]!.dueDate.getTime() + (settings.graceDays ?? 7) * DAY_MS);
    if (graceEnd <= now) {
      await db().subscription.update({ where: { id: sub.id }, data: { status: 'suspended', graceEndsAt: graceEnd } });
      await db().saasBillingAccount.update({ where: { id: account.id }, data: { suspendedForNonPaymentAt: now } });
      out.suspended++;
      const summary = `Subscription suspended: invoice ${overdue[0]!.number} unpaid after the grace period. Data is kept; paying restores access.`;
      await tenantAudit(organizationId, JOB, { action: 'subscription.suspended', entity: 'subscription', entityId: sub.id, summary });
      await platformEvent(JOB, { action: 'billing.suspended', organizationId, summary });
      await mailBusiness(organizationId, suspendedMail(overdue[0]!));
    } else if (sub.status === 'active' || !sub.graceEndsAt) {
      await db().subscription.update({ where: { id: sub.id }, data: { status: 'past_due', graceEndsAt: graceEnd } });
      out.pastDue++;
      await tenantAudit(organizationId, JOB, { action: 'subscription.past_due', entity: 'subscription', entityId: sub.id, summary: `Invoice ${overdue[0]!.number} is overdue. Pay by ${fmtDate(graceEnd)} to avoid suspension.` });
      await mailBusiness(organizationId, invoiceOverdueMail(overdue[0]!, graceEnd));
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
