import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { diff, platformAudit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { escapeRegex, idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { requirePlatformRole } from '../../middleware/auth';
import { Organization } from '../../models';
import { DedicatedDeployment, MarketplaceOrder, PlatformBillingSettings, PlatformRelease, SaasInvoice, SupportGrant } from '../../models/platform-billing';
import {
  cancelMarketplaceOrder, changePlan, confirmPayment, getAccount, getBillingSettings, quotePlanChange, rejectPayment, runRenewals, voidInvoice, type Actor,
} from './billing.service';
import { activeGrant, readSupportResource, SUPPORT_RESOURCES } from './support-access';

/**
 * Platform console: SaaS billing, marketplace orders, support access and dedicated deployments.
 * Mounted inside `platformRouter`, after `authenticatePlatform`.
 */
export const platformOpsRouter = Router();

const operators = requirePlatformRole('super_admin', 'operator');
const actorOf = (req: Request): Actor => ({ kind: 'platform', id: req.platform!.userId, name: req.platform!.name });
const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id');
const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });

// ---- billing settings (TeamGoDevs as the seller) -----------------------------------

const stateName = z.string().trim().min(2).max(60);
const billingSettingsSchema = z.object({
  legalName: z.string().trim().min(2).max(120),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Enter a valid GSTIN').optional().or(z.literal('').transform(() => undefined)),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN').optional().or(z.literal('').transform(() => undefined)),
  state: stateName,
  address: z.object({ line1: z.string().max(120).optional(), line2: z.string().max(120).optional(), city: z.string().max(60).optional(), state: z.string().max(60).optional(), postalCode: z.string().max(10).optional() }).optional(),
  email: z.email().optional().or(z.literal('').transform(() => undefined)),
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

platformOpsRouter.get('/billing/settings', async (_req, res) => {
  res.json(await getBillingSettings());
});

platformOpsRouter.put('/billing/settings', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(billingSettingsSchema, req.body);
  const before = await getBillingSettings();
  const after = await PlatformBillingSettings.findOneAndUpdate({ key: 'default' }, { $set: input }, { returnDocument: 'after' }).lean();
  await platformAudit(req, { action: 'billing.settings_updated', entity: 'billingSettings', summary: 'SaaS billing settings updated', changes: diff(before as Record<string, unknown>, after as Record<string, unknown>, ['legalName', 'gstin', 'state', 'sac', 'gstRate', 'invoicePrefix', 'paymentTermsDays', 'graceDays']) });
  res.json(after);
});

// ---- invoices -----------------------------------------------------------------------

const invoiceListQuery = z.object({
  status: z.enum(['due', 'paid', 'void', 'overdue', 'awaiting_confirmation']).optional(),
  organizationId: objectId.optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

async function withOrgNames<T extends { organizationId: Types.ObjectId }>(rows: T[]) {
  const orgs = await Organization.find({ _id: { $in: rows.map((r) => r.organizationId) } }, { name: 1, slug: 1 }).lean();
  const by = new Map(orgs.map((o) => [String(o._id), o]));
  return rows.map((r) => ({ ...r, organization: by.get(String(r.organizationId)) ? { name: by.get(String(r.organizationId))!.name, slug: by.get(String(r.organizationId))!.slug } : null }));
}

platformOpsRouter.get('/billing/invoices', async (req, res) => {
  const q = parse(invoiceListQuery, req.query);
  const filter: Record<string, unknown> = {};
  const now = new Date();
  if (q.status === 'overdue') Object.assign(filter, { status: 'due', dueDate: { $lt: now } });
  else if (q.status === 'awaiting_confirmation') Object.assign(filter, { status: 'due', 'payments.status': 'submitted' });
  else if (q.status) filter.status = q.status;
  if (q.organizationId) filter.organizationId = new Types.ObjectId(q.organizationId);
  if (q.q) {
    const orgIds = (await Organization.find({ name: new RegExp(escapeRegex(q.q), 'i') }, { _id: 1 }).limit(50).lean()).map((o) => o._id);
    filter.$or = [{ number: new RegExp(escapeRegex(q.q), 'i') }, { organizationId: { $in: orgIds } }];
  }
  const [items, total, sums] = await Promise.all([
    SaasInvoice.find(filter, { lines: 0, seller: 0, bank: 0 }).sort({ issueDate: -1, _id: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    SaasInvoice.countDocuments(filter),
    SaasInvoice.aggregate<{ _id: string; n: number; total: number }>([
      { $match: { status: { $in: ['due', 'paid'] } } },
      { $group: { _id: { $cond: [{ $eq: ['$status', 'paid'] }, 'paid', { $cond: [{ $lt: ['$dueDate', now] }, 'overdue', 'due'] }] }, n: { $sum: 1 }, total: { $sum: '$totalMinor' } } },
    ]),
  ]);
  res.json({ items: await withOrgNames(items), total, page: q.page, pageSize: q.pageSize, summary: Object.fromEntries(sums.map((s) => [s._id, { count: s.n, totalMinor: s.total }])) });
});

platformOpsRouter.get('/billing/invoices/:id', async (req, res) => {
  const inv = await SaasInvoice.findById(idParam(req, 'id', 'Invoice')).lean();
  if (!inv) throw notFound('Invoice');
  const order = inv.orderId ? await MarketplaceOrder.findById(inv.orderId).lean() : null;
  res.json({ ...(await withOrgNames([inv]))[0], order });
});

const confirmSchema = z.union([
  z.object({ paymentId: objectId }),
  z.object({ method: z.enum(['bank_transfer', 'upi', 'other']), reference: z.string().trim().min(4).max(60), paidOn: z.coerce.date().optional() }),
]);

platformOpsRouter.post('/billing/invoices/:id/confirm-payment', operators, async (req, res) => {
  const input = parse(confirmSchema, req.body);
  const r = await confirmPayment(idParam(req, 'id', 'Invoice'), input, actorOf(req));
  res.json(r);
});

platformOpsRouter.post('/billing/invoices/:id/reject-payment', operators, async (req, res) => {
  const input = parse(z.object({ paymentId: objectId, reason: z.string().trim().min(3).max(300) }), req.body);
  res.json(await rejectPayment(idParam(req, 'id', 'Invoice'), input.paymentId, input.reason, actorOf(req)));
});

platformOpsRouter.post('/billing/invoices/:id/void', requirePlatformRole('super_admin'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  res.json(await voidInvoice(idParam(req, 'id', 'Invoice'), reason, actorOf(req)));
});

/** Runs the renewal/grace/suspension job now (it also runs on the server timer). */
platformOpsRouter.post('/billing/run-renewals', operators, async (req, res) => {
  const summary = await runRenewals(new Date());
  await platformAudit(req, { action: 'billing.renewals_run', summary: `Renewal run: ${summary.renewed} renewed, ${summary.pastDue} past due, ${summary.suspended} suspended, ${summary.cancelled} cancelled` });
  res.json(summary);
});

// ---- marketplace orders -----------------------------------------------------------

platformOpsRouter.get('/billing/orders', async (req, res) => {
  const q = parse(z.object({ status: z.enum(['awaiting_payment', 'payment_submitted', 'paid', 'cancelled']).optional(), organizationId: objectId.optional() }), req.query);
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  if (q.organizationId) filter.organizationId = new Types.ObjectId(q.organizationId);
  const items = await MarketplaceOrder.find(filter).sort({ _id: -1 }).limit(200).lean();
  const invoices = await SaasInvoice.find({ _id: { $in: items.map((o) => o.invoiceId).filter(Boolean) } }, { number: 1, totalMinor: 1, status: 1, payments: 1 }).lean();
  const invBy = new Map(invoices.map((i) => [String(i._id), i]));
  res.json({ items: (await withOrgNames(items)).map((o) => ({ ...o, invoice: o.invoiceId ? invBy.get(String(o.invoiceId)) ?? null : null })) });
});

platformOpsRouter.post('/billing/orders/:id/cancel', operators, async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  res.json(await cancelMarketplaceOrder(idParam(req, 'id', 'Order'), actorOf(req), reason));
});

// ---- per-tenant billing view and plan changes with invoices -------------------------

platformOpsRouter.get('/tenants/:id/billing', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  if (!(await Organization.exists({ _id: id }))) throw notFound('Tenant');
  const [account, invoices, orders, grant, grants] = await Promise.all([
    getAccount(id),
    SaasInvoice.find({ organizationId: id }, { lines: 0, seller: 0, bank: 0, billTo: 0 }).sort({ issueDate: -1 }).limit(50).lean(),
    MarketplaceOrder.find({ organizationId: id }).sort({ _id: -1 }).limit(20).lean(),
    activeGrant(id).lean(),
    SupportGrant.find({ organizationId: id }).sort({ _id: -1 }).limit(10).lean(),
  ]);
  res.json({ account: account.toObject(), invoices, orders, supportGrant: grant, supportGrants: grants });
});

const planChangeSchema = z.object({ planId: objectId, interval: z.enum(['monthly', 'annual']), convert: z.boolean().default(false) });

platformOpsRouter.post('/tenants/:id/billing/quote', operators, async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const input = parse(planChangeSchema, req.body);
  const { quote } = await quotePlanChange(id, input, new Date(), { convert: input.convert });
  res.json(quote);
});

platformOpsRouter.post('/tenants/:id/billing/change-plan', operators, async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const input = parse(planChangeSchema, req.body);
  if (!(await Organization.exists({ _id: id }))) throw notFound('Tenant');
  res.json(await changePlan(id, input, actorOf(req), { convert: input.convert }));
});

// ---- support access -----------------------------------------------------------------

/** Active grants across tenants (metadata only). */
platformOpsRouter.get('/support/grants', async (_req, res) => {
  const now = new Date();
  const items = await SupportGrant.find({ revokedAt: null, expiresAt: { $gt: now } }).sort({ expiresAt: 1 }).lean();
  res.json({ items: await withOrgNames(items) });
});

platformOpsRouter.get('/tenants/:id/support', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const org = await Organization.findById(id, { name: 1 }).lean();
  if (!org) throw notFound('Tenant');
  const grant = await activeGrant(id).lean();
  res.json({ organization: org, grant, resources: Object.entries(SUPPORT_RESOURCES).map(([key, d]) => ({ key, label: d.label, columns: d.columns })) });
});

const supportQuery = z.object({ q: z.string().trim().max(60).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });

/** Read-only view of a tenant's records, only while the tenant's support grant is active. */
platformOpsRouter.get('/tenants/:id/support/data/:resource', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const resource = String(req.params.resource);
  if (!Object.hasOwn(SUPPORT_RESOURCES, resource)) throw notFound('Resource');
  const q = parse(supportQuery, req.query);
  const grant = await activeGrant(id);
  if (!grant) throw new AppError('FORBIDDEN', 'This tenant has not granted TeamGoDevs support access, or the grant has expired or been revoked.');
  const data = await readSupportResource(req, id, grant._id, resource, q.q, q.page, q.pageSize);
  await SupportGrant.updateOne({ _id: grant._id }, { $inc: { accessCount: 1 }, $set: { lastAccessAt: new Date() } });
  await platformAudit(req, { action: 'support.data_viewed', entity: 'supportGrant', entityId: grant._id, organizationId: id, summary: `Viewed ${SUPPORT_RESOURCES[resource]!.label.toLowerCase()} (page ${q.page})` });
  res.json({ ...data, page: q.page, pageSize: q.pageSize, grant: { _id: grant._id, expiresAt: grant.expiresAt } });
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
  const items = (await PlatformRelease.find({}).lean()).sort((a, b) => compareVersions(b.version, a.version));
  res.json({ items, latest: items[0]?.version ?? null });
});

platformOpsRouter.post('/releases', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(releaseSchema, req.body);
  try {
    const r = await PlatformRelease.create(input);
    await platformAudit(req, { action: 'release.created', entity: 'release', entityId: r._id, summary: `Release ${r.version} recorded` });
    res.status(201).json(r);
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict(`Release ${input.version} already exists`, { fields: { version: 'Already exists' } });
    throw e;
  }
});

platformOpsRouter.patch('/releases/:id', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parsePatch(releaseSchema.omit({ version: true }), req.body);
  const r = await PlatformRelease.findById(idParam(req, 'id', 'Release'));
  if (!r) throw notFound('Release');
  const before = r.toObject();
  r.set(input);
  await r.save();
  await platformAudit(req, { action: 'release.updated', entity: 'release', entityId: r._id, summary: `Release ${r.version} updated`, changes: diff(before, r.toObject(), ['title', 'notes', 'releasedAt']) });
  res.json(r);
});

const httpsUrl = z.url({ protocol: /^https$/, error: 'Use an https:// address' }).refine((u) => {
  const p = new URL(u);
  return !p.username && !p.password;
}, 'The address must not contain a user name or password');
const dbHostLabel = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/, 'Enter a label such as mongo-prod-blr-1 — never a connection string or password');
const deploymentSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  organizationId: objectId.optional(),
  environment: z.enum(['production', 'staging', 'uat']).default('production'),
  url: httpsUrl,
  region: z.string().trim().min(2).max(60),
  appVersion: versionSchema,
  dbHostLabel,
  notes: z.string().trim().max(1000).optional(),
});

async function assertRelease(version: string) {
  if (!(await PlatformRelease.exists({ version }))) throw new AppError('VALIDATION_FAILED', `Version ${version} is not in the release list`, { fields: { appVersion: 'Unknown release' } });
}

platformOpsRouter.get('/deployments', async (_req, res) => {
  const [items, releases] = await Promise.all([DedicatedDeployment.find({}).sort({ customerName: 1 }).lean(), PlatformRelease.find({}, { version: 1 }).lean()]);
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
  if (input.organizationId && !(await Organization.exists({ _id: input.organizationId }))) throw new AppError('VALIDATION_FAILED', 'Tenant not found', { fields: { organizationId: 'Not found' } });
  const d = await DedicatedDeployment.create({ ...input, lastDeployedAt: new Date(), history: [{ version: input.appVersion, at: new Date(), by: req.platform!.name }] });
  await platformAudit(req, { action: 'deployment.created', entity: 'deployment', entityId: d._id, organizationId: input.organizationId ? new Types.ObjectId(input.organizationId) : undefined, summary: `Dedicated deployment for ${d.customerName} (${d.environment}, ${d.region}) on ${d.appVersion}` });
  res.status(201).json(d);
});

platformOpsRouter.patch('/deployments/:id', operators, async (req, res) => {
  const input = parsePatch(deploymentSchema.omit({ appVersion: true }).extend({ status: z.enum(['active', 'decommissioned']) }), req.body);
  const d = await DedicatedDeployment.findById(idParam(req, 'id', 'Deployment'));
  if (!d) throw notFound('Deployment');
  const before = d.toObject();
  d.set(input);
  await d.save();
  await platformAudit(req, { action: 'deployment.updated', entity: 'deployment', entityId: d._id, summary: `Deployment ${d.customerName} updated`, changes: diff(before, d.toObject(), ['customerName', 'environment', 'url', 'region', 'dbHostLabel', 'status', 'notes']) });
  res.json(d);
});

/** Records that a deployment now runs `version` (the rollout itself happens outside this console). */
platformOpsRouter.post('/deployments/:id/version', operators, async (req, res) => {
  const { version } = parse(z.object({ version: versionSchema }), req.body);
  const d = await DedicatedDeployment.findById(idParam(req, 'id', 'Deployment'));
  if (!d) throw notFound('Deployment');
  if (d.status !== 'active') throw new AppError('INVALID_STATE', 'This deployment is decommissioned');
  await assertRelease(version);
  if (d.appVersion === version) throw conflict(`Already on ${version}`);
  const from = d.appVersion;
  d.set({ appVersion: version, lastDeployedAt: new Date() });
  d.history.push({ version, at: new Date(), by: req.platform!.name });
  await d.save();
  await platformAudit(req, { action: 'deployment.version_recorded', entity: 'deployment', entityId: d._id, summary: `${d.customerName}: ${from} → ${version}`, changes: { appVersion: { from, to: version } } });
  res.json(d);
});

