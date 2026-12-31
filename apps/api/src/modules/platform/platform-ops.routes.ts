import { Router, type Request } from 'express';
import { experienceFor, PILOT_INDUSTRIES } from '@godevsflow/shared/industry';
import { emailSchema } from '@godevsflow/shared/schemas';
import { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { diff, platformAudit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';
import { requirePlatformRole } from '../../middleware/auth';
import {
  cancelMarketplaceOrder, changePlan, getAccount, getBillingSettings, invoiceInclude, jsonValue, quotePlanChange, rejectPayment, runRenewals,
  tenantExists, voidInvoice, type Actor,
} from './billing.service';
import { refreshLiveAccess } from '../../realtime';
import { makeInvitation } from '../core/trade-invitation';
import { checkInvoice, settleAttention } from './online-payments.service';
import { paymentOffer } from './payment-adapters';
import { FOR_SALE } from './plans';
import { activeGrant, readSupportResource, SUPPORT_RESOURCES } from './support-access';

/**
 * Platform console: SaaS billing, marketplace orders, support access and dedicated deployments.
 * Mounted inside `platformRouter`, after `authenticatePlatform`.
 *
 * Billing records are row-level secured per tenant: console lists across tenants read them through
 * withoutTenant(...) (TeamGoDevs' own books, never tenant business data); everything about one tenant
 * runs as that tenant. Tenant business data is reachable only through an active support grant.
 */
export const platformOpsRouter = Router();

const operators = requirePlatformRole('super_admin', 'operator');
const actorOf = (req: Request): Actor => ({ kind: 'platform', id: req.platform!.userId, name: req.platform!.name });
const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });

// ---- billing settings (TeamGoDevs as the seller) -----------------------------------

const stateName = z.string().trim().min(2).max(60);
const billingSettingsSchema = z.object({
  /** One change of industry is free in this many months after the trial; `industryChangeExtra` decides about more. */
  industryChangeMonths: z.number().int().min(1).max(60).optional(),
  industryChangeExtra: z.enum(['never', 'granted', 'always']).optional(),
  /** Trades built but not yet offered, that may be chosen from now on. */
  openIndustries: z.array(z.enum(PILOT_INDUSTRIES)).max(20).transform((v) => [...new Set(v)]).optional(),
  legalName: z.string().trim().min(2).max(120),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Enter a valid GSTIN').optional().or(z.literal('').transform(() => null)),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN').optional().or(z.literal('').transform(() => null)),
  state: stateName,
  address: z.object({ line1: z.string().max(120).optional(), line2: z.string().max(120).optional(), city: z.string().max(60).optional(), state: z.string().max(60).optional(), postalCode: z.string().max(10).optional() }).optional(),
  email: z.email().optional().or(z.literal('').transform(() => null)),
  phone: z.string().trim().max(20).optional(),
  sac: z.string().trim().regex(/^\d{6}$/, 'SAC is 6 digits'),
  gstRate: z.number().int().min(0).max(2800),
  invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, '2–8 letters or digits'),
  paymentTermsDays: z.number().int().min(0).max(60),
  graceDays: z.number().int().min(0).max(60),
  bank: z.object({
    accountName: z.string().trim().max(120).optional(), bankName: z.string().trim().max(120).optional(),
    accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Digits only').optional().or(z.literal('').transform(() => undefined)),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC').optional().or(z.literal('').transform(() => undefined)),
    upiId: z.string().trim().regex(/^[\w.-]{2,}@[\w.-]{2,}$/, 'Enter a valid UPI ID').optional().or(z.literal('').transform(() => undefined)),
  }).optional(),
});

/** Lets one owner sign up in a trade that is closed for everybody else, for a trial in a real shop. The link is shown once and sent by hand. */
platformOpsRouter.post('/trade-invitations', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(z.object({ industry: z.enum(PILOT_INDUSTRIES), email: emailSchema, days: z.number().int().min(1).max(30).default(7) }), req.body);
  if ((await getBillingSettings()).openIndustries.includes(input.industry)) throw conflict(`${experienceFor(input.industry)!.name} is open to everybody, so nobody needs an invitation`);
  const { invitation, until } = makeInvitation(input.industry, input.email, input.days);
  await platformAudit(req, { action: 'trade.invited', entity: 'billingSettings', summary: `One business invited to try ${experienceFor(input.industry)!.name}, until ${until.toISOString().slice(0, 10)}`, changes: { email: { from: null, to: input.email } } });
  res.status(201).json({ invitation, until, path: `/register?industry=${input.industry}#invitation=${invitation}` });
});

platformOpsRouter.get('/billing/settings', async (_req, res) => {
  res.json(await getBillingSettings());
});

platformOpsRouter.put('/billing/settings', requirePlatformRole('super_admin'), async (req, res) => {
  const { address, bank, ...input } = parse(billingSettingsSchema, req.body);
  const before = await getBillingSettings();
  // Fields left out keep their value. An emptied GSTIN, PAN or email is removed: a seller without GST registration has none.
  const after = await db().platformBillingSettings.update({
    where: { key: 'default' },
    data: { ...input, ...(address ? { address: jsonValue(address) } : {}), ...(bank ? { bank: jsonValue(bank) } : {}) },
  });
  await platformAudit(req, { action: 'billing.settings_updated', entity: 'billingSettings', summary: 'SaaS billing settings updated', changes: diff(before, after, ['openIndustries', 'legalName', 'gstin', 'state', 'sac', 'gstRate', 'invoicePrefix', 'paymentTermsDays', 'graceDays', 'industryChangeMonths', 'industryChangeExtra']) });
  res.json(after);
});

// ---- invoices -----------------------------------------------------------------------

/** What an order is for when it is not for modules. */
const addonName = { addon: { select: { name: true } } } as const;

const invoiceListQuery = z.object({
  status: z.enum(['due', 'paid', 'void', 'overdue', 'awaiting_confirmation']).optional(),
  organizationId: uuid.optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** Adds `organization: { name, slug }` to rows that name a tenant (tenant metadata only). */
async function withOrgNames<T extends { organizationId: string | null }>(rows: T[]) {
  const ids = [...new Set(rows.map((r) => r.organizationId).filter((x): x is string => Boolean(x)))];
  const orgs = ids.length ? await withoutTenant('platform console: tenant names for billing rows', () => db().organization.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, slug: true } })) : [];
  const by = new Map(orgs.map((o) => [o.id, { name: o.name, slug: o.slug }]));
  return rows.map((r) => ({ ...r, organization: (r.organizationId && by.get(r.organizationId)) || null }));
}

platformOpsRouter.get('/billing/invoices', async (req, res) => {
  const q = parse(invoiceListQuery, req.query);
  const now = new Date();
  const { items, total, sums } = await withoutTenant('platform console: SaaS invoices across tenants', async () => {
    const orgIds = q.q ? (await db().organization.findMany({ where: { name: { contains: q.q, mode: 'insensitive' } }, select: { id: true }, take: 50 })).map((o) => o.id) : [];
    const where: Prisma.SaasInvoiceWhereInput = {
      ...(q.status === 'overdue' ? { status: 'due', dueDate: { lt: now } } : q.status === 'awaiting_confirmation' ? { status: 'due', payments: { some: { status: 'submitted' } } } : q.status ? { status: q.status } : {}),
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
      ...(q.q ? { OR: [{ number: { contains: q.q, mode: 'insensitive' } }, { organizationId: { in: orgIds } }] } : {}),
    };
    const [items, total, sums] = await Promise.all([
      db().saasInvoice.findMany({ where, omit: { seller: true, bank: true }, include: { payments: invoiceInclude.payments }, orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      db().saasInvoice.count({ where }),
      rawQuery<{ k: string; n: number; total: bigint }>(Prisma.sql`
        SELECT CASE WHEN status = 'paid' THEN 'paid' WHEN "dueDate" < ${now} THEN 'overdue' ELSE 'due' END AS k, count(*)::int AS n, coalesce(sum("totalMinor"), 0)::bigint AS total
          FROM saas_invoices WHERE status IN ('due', 'paid') GROUP BY 1`),
    ]);
    return { items, total, sums };
  });
  res.json({ items: await withOrgNames(items), total, page: q.page, pageSize: q.pageSize, summary: Object.fromEntries(sums.map((s) => [s.k, { count: s.n, totalMinor: Number(s.total) }])) });
});

platformOpsRouter.get('/billing/invoices/:id', async (req, res) => {
  const id = idParam(req, 'id', 'Invoice');
  const found = await withoutTenant('platform console: one SaaS invoice', async () => {
    const inv = await db().saasInvoice.findUnique({ where: { id }, include: invoiceInclude });
    const order = inv?.orderId ? await db().marketplaceOrder.findUnique({ where: { id: inv.orderId }, include: addonName }) : null;
    return inv ? { inv, order } : null;
  });
  if (!found) throw notFound('Invoice');
  res.json({ ...(await withOrgNames([found.inv]))[0], order: found.order });
});

/** Closes a bank transfer that was reported before online payment replaced it. No transfer can start a plan any more. */
platformOpsRouter.post('/billing/invoices/:id/reject-payment', operators, async (req, res) => {
  const input = parse(z.object({ paymentId: uuid, reason: z.string().trim().min(3).max(300) }), req.body);
  res.json(await rejectPayment(idParam(req, 'id', 'Invoice'), input.paymentId, input.reason, actorOf(req)));
});

// ---- online payments ------------------------------------------------------------------

/** What waits for a person: money that could not be used, and refunds after which access is to be decided. */
const NEEDS_ATTENTION = { attention: { not: null }, attentionDoneAt: null } satisfies Prisma.SaasPaymentWhereInput;

const onlineQuery = z.object({ show: z.enum(['attention', 'refunded', 'pending', 'failed', 'all']).default('all'), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });

platformOpsRouter.get('/billing/online-payments', async (req, res) => {
  const q = parse(onlineQuery, req.query);
  const where: Prisma.SaasPaymentWhereInput = {
    gatewayPaymentId: { not: null },
    ...{ attention: NEEDS_ATTENTION, refunded: { refunds: { some: {} } }, pending: { status: 'submitted' as const }, failed: { status: 'rejected' as const }, all: {} }[q.show],
  };
  const [items, total, attention] = await withoutTenant('platform console: online payments across tenants', () => Promise.all([
    db().saasPayment.findMany({ where, include: { refunds: { orderBy: { startedAt: 'asc' } }, invoice: { select: { id: true, number: true, status: true, totalMinor: true } }, onlineOrder: { select: { testMode: true } } }, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    db().saasPayment.count({ where }),
    db().saasPayment.count({ where: NEEDS_ATTENTION }),
  ]));
  // Messages that could not be worked on for a while mean that something is wrong with the connection.
  const stuckEvents = await db().gatewayEvent.count({ where: { handledAt: null, receivedAt: { lt: new Date(Date.now() - 15 * 60_000) } } });
  res.json({ items: await withOrgNames(items), total, page: q.page, pageSize: q.pageSize, attention, stuckEvents, gateway: await paymentOffer() });
});

/** Asks Razorpay again about everything opened for an invoice. */
platformOpsRouter.post('/billing/invoices/:id/check-online', operators, async (req, res) => {
  res.json(await checkInvoice(idParam(req, 'id', 'Invoice')));
});

platformOpsRouter.post('/billing/online-payments/:id/settle', operators, async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(3).max(300) }), req.body);
  res.json(await settleAttention(idParam(req, 'id', 'Payment'), note, actorOf(req)));
});

platformOpsRouter.post('/billing/invoices/:id/void', requirePlatformRole('super_admin'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  res.json(await voidInvoice(idParam(req, 'id', 'Invoice'), reason, actorOf(req)));
});

/** Runs the renewal/grace/suspension job now (it also runs on the job scheduler). */
platformOpsRouter.post('/billing/run-renewals', operators, async (req, res) => {
  const summary = await runRenewals(new Date());
  await platformAudit(req, { action: 'billing.renewals_run', summary: `Renewal run: ${summary.renewed} renewed, ${summary.pastDue} past due, ${summary.suspended} suspended, ${summary.cancelled} cancelled` });
  res.json(summary);
});

// ---- marketplace orders -----------------------------------------------------------

platformOpsRouter.get('/billing/orders', async (req, res) => {
  const q = parse(z.object({ status: z.enum(['awaiting_payment', 'payment_submitted', 'paid', 'cancelled']).optional(), organizationId: uuid.optional() }), req.query);
  const items = await withoutTenant('platform console: marketplace orders across tenants', () =>
    db().marketplaceOrder.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.organizationId ? { organizationId: q.organizationId } : {}) },
      include: { ...addonName, invoice: { select: { id: true, number: true, totalMinor: true, status: true, payments: invoiceInclude.payments } } },
      orderBy: { id: 'desc' },
      take: 200,
    }),
  );
  res.json({ items: await withOrgNames(items) });
});

platformOpsRouter.post('/billing/orders/:id/cancel', operators, async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  res.json(await cancelMarketplaceOrder(idParam(req, 'id', 'Order'), actorOf(req), reason));
});

// ---- per-tenant billing view and plan changes with invoices -------------------------

platformOpsRouter.get('/tenants/:id/billing', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  if (!(await tenantExists(id))) throw notFound('Tenant');
  const data = await runWithTenant({ organizationId: id }, async () => {
    const [account, invoices, orders, grant, grants] = await Promise.all([
      getAccount(id),
      db().saasInvoice.findMany({ omit: { seller: true, bank: true, billTo: true }, include: { payments: invoiceInclude.payments }, orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], take: 50 }),
      db().marketplaceOrder.findMany({ include: addonName, orderBy: { id: 'desc' }, take: 20 }),
      activeGrant(),
      db().supportGrant.findMany({ orderBy: { id: 'desc' }, take: 10 }),
    ]);
    return { account, invoices, orders, supportGrant: grant, supportGrants: grants };
  });
  res.json(data);
});

const planChangeSchema = z.object({ planId: uuid, interval: z.enum(['monthly', 'annual']), convert: z.boolean().default(false), contract: z.string().trim().min(3).max(100).optional() });

platformOpsRouter.post('/tenants/:id/billing/quote', operators, async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const input = parse(planChangeSchema, req.body);
  if (!(await tenantExists(id))) throw notFound('Tenant');
  const { quote } = await quotePlanChange(id, input, new Date(), { convert: input.convert });
  res.json(quote);
});

/**
 * Operators sell what is on sale, and the plan starts when its online payment has arrived. Any other plan is a contract: a super
 * admin starts it at once with the reference of the contract.
 */
platformOpsRouter.post('/tenants/:id/billing/change-plan', operators, async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const input = parse(planChangeSchema, req.body);
  if (!(await tenantExists(id))) throw notFound('Tenant');
  const onSale = await db().subscriptionPlan.count({ where: { id: input.planId, ...FOR_SALE } });
  if (req.platform!.role !== 'super_admin' && (!onSale || input.contract)) throw new AppError('FORBIDDEN', input.contract ? 'Only a super admin can start a plan by contract' : 'Only a super admin can give a customer a plan that is not on sale');
  if (!onSale && !input.contract) throw new AppError('VALIDATION_FAILED', 'This plan is given by contract. Enter the reference of the contract.', { fields: { contract: 'Required' } });
  const r = await changePlan(id, input, actorOf(req), { convert: input.convert, contract: input.contract });
  await refreshLiveAccess(id);
  res.json(r);
});

// ---- support access -----------------------------------------------------------------

/** Active grants across tenants (metadata only: who granted, why, until when). */
platformOpsRouter.get('/support/grants', async (_req, res) => {
  const now = new Date();
  const items = await withoutTenant('platform console: active support grants across tenants', () =>
    db().supportGrant.findMany({ where: { revokedAt: null, expiresAt: { gt: now } }, orderBy: { expiresAt: 'asc' } }),
  );
  res.json({ items: await withOrgNames(items) });
});

platformOpsRouter.get('/tenants/:id/support', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const found = await runWithTenant({ organizationId: id }, async () => {
    const org = await db().organization.findUnique({ where: { id }, select: { id: true, name: true } });
    return org ? { org, grant: await activeGrant() } : null;
  });
  if (!found) throw notFound('Tenant');
  res.json({ organization: found.org, grant: found.grant, resources: Object.entries(SUPPORT_RESOURCES).map(([key, d]) => ({ key, label: d.label, columns: d.columns })) });
});

const supportQuery = z.object({ q: z.string().trim().max(60).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });

/** Read-only view of a tenant's records, only while the tenant's support grant is active. */
platformOpsRouter.get('/tenants/:id/support/data/:resource', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const resource = String(req.params.resource);
  if (!Object.hasOwn(SUPPORT_RESOURCES, resource)) throw notFound('Resource');
  const q = parse(supportQuery, req.query);
  const data = await readSupportResource(req, id, resource, q.q, q.page, q.pageSize);
  await platformAudit(req, { action: 'support.data_viewed', entity: 'supportGrant', entityId: data.grant.id, organizationId: id, summary: `Viewed ${SUPPORT_RESOURCES[resource]!.label.toLowerCase()} (page ${q.page})` });
  res.json({ ...data, page: q.page, pageSize: q.pageSize });
});

// ---- releases & dedicated deployments ---------------------------------------------

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Semantic-version compare; a pre-release sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a.replace(/^v/, ''));
  const pb = SEMVER.exec(b.replace(/^v/, ''));
  if (!pa || !pb) return a.localeCompare(b);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return d;
  }
  if (pa[4] && !pb[4]) return -1;
  if (!pa[4] && pb[4]) return 1;
  return (pa[4] ?? '').localeCompare(pb[4] ?? '');
}

const versionSchema = z.string().trim().regex(SEMVER, 'Use a version like 1.4.0');
const releaseSchema = z.object({ version: versionSchema, title: z.string().trim().min(3).max(120), notes: z.string().trim().max(5000).optional(), releasedAt: z.coerce.date() });

platformOpsRouter.get('/releases', async (_req, res) => {
  const items = (await db().platformRelease.findMany()).sort((a, b) => compareVersions(b.version, a.version));
  res.json({ items, latest: items[0]?.version ?? null });
});

platformOpsRouter.post('/releases', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(releaseSchema, req.body);
  try {
    const r = await db().platformRelease.create({ data: input });
    await platformAudit(req, { action: 'release.created', entity: 'release', entityId: r.id, summary: `Release ${r.version} recorded` });
    res.status(201).json(r);
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict(`Release ${input.version} already exists`, { fields: { version: 'Already exists' } });
    throw e;
  }
});

platformOpsRouter.patch('/releases/:id', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parsePatch(releaseSchema.omit({ version: true }), req.body);
  const id = idParam(req, 'id', 'Release');
  const before = await db().platformRelease.findUnique({ where: { id } });
  if (!before) throw notFound('Release');
  const r = await db().platformRelease.update({ where: { id }, data: input });
  await platformAudit(req, { action: 'release.updated', entity: 'release', entityId: r.id, summary: `Release ${r.version} updated`, changes: diff(before, r, ['title', 'notes', 'releasedAt']) });
  res.json(r);
});

const httpsUrl = z.url({ protocol: /^https$/, error: 'Use an https:// address' }).refine((u) => {
  const p = new URL(u);
  return !p.username && !p.password;
}, 'The address must not contain a user name or password');
const dbHostLabel = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/, 'Enter a label such as pg-prod-blr-1 — never a connection string or password');
const deploymentSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  organizationId: uuid.optional(),
  environment: z.enum(['production', 'staging', 'uat']).default('production'),
  url: httpsUrl,
  region: z.string().trim().min(2).max(60),
  appVersion: versionSchema,
  dbHostLabel,
  notes: z.string().trim().max(1000).optional(),
});

async function assertRelease(version: string) {
  if (!(await db().platformRelease.findUnique({ where: { version }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', `Version ${version} is not in the release list`, { fields: { appVersion: 'Unknown release' } });
}

const historyInclude = { history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } satisfies Prisma.DedicatedDeploymentInclude;

platformOpsRouter.get('/deployments', async (_req, res) => {
  const [items, releases] = await Promise.all([
    db().dedicatedDeployment.findMany({ include: historyInclude, orderBy: [{ customerName: 'asc' }, { id: 'asc' }] }),
    db().platformRelease.findMany({ select: { version: true } }),
  ]);
  const versions = releases.map((r) => r.version).sort((a, b) => compareVersions(b, a));
  const latest = versions[0] ?? null;
  res.json({
    latest,
    items: items.map((d) => {
      const behindBy = latest ? versions.filter((v) => compareVersions(v, d.appVersion) > 0).length : 0;
      return { ...d, behind: d.status === 'active' && behindBy > 0, releasesBehind: behindBy };
    }),
  });
});

platformOpsRouter.post('/deployments', operators, async (req, res) => {
  const input = parse(deploymentSchema, req.body);
  await assertRelease(input.appVersion);
  if (input.organizationId && !(await tenantExists(input.organizationId))) throw new AppError('VALIDATION_FAILED', 'Tenant not found', { fields: { organizationId: 'Not found' } });
  const now = new Date();
  const d = await db().dedicatedDeployment.create({
    data: { ...input, lastDeployedAt: now, history: { create: [{ version: input.appVersion, at: now, by: req.platform!.name }] } },
    include: historyInclude,
  });
  await platformAudit(req, { action: 'deployment.created', entity: 'deployment', entityId: d.id, organizationId: input.organizationId, summary: `Dedicated deployment for ${d.customerName} (${d.environment}, ${d.region}) on ${d.appVersion}` });
  res.status(201).json(d);
});

platformOpsRouter.patch('/deployments/:id', operators, async (req, res) => {
  const input = parsePatch(deploymentSchema.omit({ appVersion: true }).extend({ status: z.enum(['active', 'decommissioned']) }), req.body);
  const id = idParam(req, 'id', 'Deployment');
  const before = await db().dedicatedDeployment.findUnique({ where: { id } });
  if (!before) throw notFound('Deployment');
  if (input.organizationId && !(await tenantExists(input.organizationId))) throw new AppError('VALIDATION_FAILED', 'Tenant not found', { fields: { organizationId: 'Not found' } });
  const d = await db().dedicatedDeployment.update({ where: { id }, data: input, include: historyInclude });
  await platformAudit(req, { action: 'deployment.updated', entity: 'deployment', entityId: d.id, summary: `Deployment ${d.customerName} updated`, changes: diff(before, d, ['customerName', 'environment', 'url', 'region', 'dbHostLabel', 'status', 'notes']) });
  res.json(d);
});

/** Records that a deployment now runs `version` (the rollout itself happens outside this console). */
platformOpsRouter.post('/deployments/:id/version', operators, async (req, res) => {
  const { version } = parse(z.object({ version: versionSchema }), req.body);
  const id = idParam(req, 'id', 'Deployment');
  const { d, from } = await inTransaction(async () => {
    const locked = await rawQuery<{ appVersion: string; status: string }>(Prisma.sql`SELECT "appVersion", status::text AS status FROM dedicated_deployments WHERE id = ${id}::uuid FOR UPDATE`);
    const cur = locked[0];
    if (!cur) throw notFound('Deployment');
    if (cur.status !== 'active') throw new AppError('INVALID_STATE', 'This deployment is decommissioned');
    await assertRelease(version);
    if (cur.appVersion === version) throw conflict(`Already on ${version}`);
    const now = new Date();
    const d = await db().dedicatedDeployment.update({
      where: { id },
      data: { appVersion: version, lastDeployedAt: now, history: { create: [{ version, at: now, by: req.platform!.name }] } },
      include: historyInclude,
    });
    return { d, from: cur.appVersion };
  });
  await platformAudit(req, { action: 'deployment.version_recorded', entity: 'deployment', entityId: d.id, summary: `${d.customerName}: ${from} → ${version}`, changes: { appVersion: { from, to: version } } });
  res.json(d);
});
