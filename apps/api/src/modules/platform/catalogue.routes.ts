import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { addonGrantsSchema, FEATURE_IDS, FEATURES, featureDef, featureProblems, isFeature, notForSale, type FeatureId, type FeatureValues } from '@godevsflow/shared';
import { db, inTransaction, Prisma, rawExecute, rawQuery } from '../../db/client';
import { diff, platformAudit } from '../../lib/audit';
import { usagePeriod } from '../../lib/entitlements';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';
import { requirePlatformRole } from '../../middleware/auth';
import { refreshLiveAccess } from '../../realtime';
import { tenantAudit, tenantExists, type Actor } from './billing.service';
import { entitlementOverview } from './entitlements.service';

/** TeamGoDevs' side of the entitlement engine. Mounted after `authenticatePlatform`; every change is in the platform audit log. */
export const catalogueRouter = Router();
const superAdmin = requirePlatformRole('super_admin');
const operators = requirePlatformRole('super_admin', 'operator');
const actorOf = (req: Request): Actor => ({ kind: 'platform', id: req.platform!.userId, name: req.platform!.name });

/** Every feature a plan or an add-on can have. Features come with releases; what each plan includes is set here in the console. */
catalogueRouter.get('/features', (_req, res) => {
  res.json({ items: FEATURE_IDS.map((id) => ({ ...FEATURES[id], id })) });
});

// ---- add-ons -------------------------------------------------------------------------

const price = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
const addonSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,31}$/),
  name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).optional(),
  kind: z.enum(['capacity', 'feature', 'usage', 'enterprise']), billing: z.enum(['recurring', 'one_time', 'contract']),
  grants: addonGrantsSchema,
  priceMonthlyMinor: price.default(null), priceAnnualMinor: price.default(null), priceOnceMinor: price.default(null),
  validDays: z.number().int().min(1).max(3650).nullable().default(null), maxQuantity: z.number().int().min(1).max(1000).default(1),
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
});

catalogueRouter.get('/addons', async (_req, res) => {
  const now = new Date();
  const [items, counts] = await Promise.all([
    db().addonDefinition.findMany({ orderBy: { code: 'asc' } }),
    withoutTenant('platform: customers per add-on', () => db().addonSubscription.groupBy({ by: ['addonId'], where: { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, _count: { _all: true } })),
  ]);
  const by = new Map(counts.map((c) => [c.addonId, c._count._all]));
  res.json({ items: items.map((a) => ({ ...a, customers: by.get(a.id) ?? 0 })) });
});

catalogueRouter.post('/addons', superAdmin, async (req, res) => {
  const input = parse(addonSchema, req.body);
  try {
    const a = await db().addonDefinition.create({ data: input });
    await platformAudit(req, { action: 'addon.created', entity: 'addon', entityId: a.id, summary: `Add-on ${a.name} created (${a.status}, not published)` });
    res.status(201).json(a);
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict('Add-on code already exists', { fields: { code: 'Already exists' } });
    throw e;
  }
});

type AddonRow = NonNullable<Awaited<ReturnType<typeof loadAddon>>>;
const loadAddon = (id: string) => db().addonDefinition.findUnique({ where: { id } });
function assertSellable(a: AddonRow) {
  if (a.status !== 'active') throw conflict('Only an active add-on can be published');
  if (a.billing === 'contract') throw conflict(`${a.name} is agreed in a contract, so it is not offered to customers`);
  const missing = a.billing === 'one_time' ? a.priceOnceMinor === null : a.priceMonthlyMinor === null || a.priceAnnualMinor === null;
  if (missing) throw conflict(a.billing === 'one_time' ? 'Set a price first' : 'Set the monthly and the annual price first');
  const waiting = notForSale(a.grants as FeatureValues);
  if (waiting.length) throw conflict(`${a.name} includes ${waiting.map((f) => featureDef(f).name).join(', ')}, not approved for sale yet`, { features: waiting });
}

catalogueRouter.patch('/addons/:id', superAdmin, async (req, res) => {
  const id = idParam(req, 'id', 'Add-on');
  const input = parsePatch(addonSchema.omit({ code: true }).partial(), req.body);
  const { before, after } = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM addon_definitions WHERE id = ${id}::uuid FOR UPDATE`);
    const before = await loadAddon(id);
    if (!before) throw notFound('Add-on');
    if (input.status === 'draft' && before.status !== 'draft') throw conflict('An add-on that has been in use cannot be a draft again. Archive it instead.');
    if (input.billing && input.billing !== before.billing && (await withoutTenant('platform: is an add-on in use', async () => (await db().addonSubscription.count({ where: { addonId: id } })) + (await db().marketplaceOrder.count({ where: { addonId: id } })))))
      throw conflict('Customers have ordered this add-on, so the way it is paid cannot change. Archive it and create another one.', { fields: { billing: 'In use' } });
    const after = await tx.addonDefinition.update({ where: { id }, data: { ...input, ...(input.status && input.status !== 'active' ? { publishedAt: null } : {}) } });
    if (after.publishedAt) assertSellable(after);
    return { before, after };
  });
  await platformAudit(req, { action: 'addon.updated', entity: 'addon', entityId: id, summary: `Add-on ${after.name} updated`, changes: diff(before, after, ['name', 'description', 'kind', 'billing', 'grants', 'priceMonthlyMinor', 'priceAnnualMinor', 'priceOnceMinor', 'validDays', 'maxQuantity', 'status', 'publishedAt']) });
  res.json(after);
});

catalogueRouter.post('/addons/:id/publish', superAdmin, async (req, res) => {
  const id = idParam(req, 'id', 'Add-on');
  const a = await loadAddon(id);
  if (!a) throw notFound('Add-on');
  const { confirmName } = parse(z.object({ confirmName: z.string().trim().max(60) }), req.body);
  if (confirmName !== a.name) throw new AppError('VALIDATION_FAILED', `Type ${a.name} to publish it`, { fields: { confirmName: 'Does not match' } });
  if (a.publishedAt) throw conflict('This add-on is already published');
  assertSellable(a);
  const [p] = await db().addonDefinition.updateManyAndReturn({ where: { id, updatedAt: a.updatedAt }, data: { publishedAt: new Date() } });
  if (!p) throw conflict('The add-on was changed just now. Check it and publish again.');
  await platformAudit(req, { action: 'addon.published', entity: 'addon', entityId: id, summary: `Add-on ${a.name} published: customers can buy it` });
  res.json(p);
});

catalogueRouter.post('/addons/:id/unpublish', superAdmin, async (req, res) => {
  const id = idParam(req, 'id', 'Add-on');
  const [p] = await db().addonDefinition.updateManyAndReturn({ where: { id, publishedAt: { not: null } }, data: { publishedAt: null } });
  if (!p) throw conflict('This add-on is not published');
  await platformAudit(req, { action: 'addon.unpublished', entity: 'addon', entityId: id, summary: `Add-on ${p.name} taken off sale; its customers keep it` });
  res.json(p);
});

// ---- one customer ----------------------------------------------------------------------

const asCustomer = async <T>(req: Request, fn: (organizationId: string) => Promise<T>): Promise<T> => {
  const organizationId = idParam(req, 'id', 'Tenant');
  if (!(await tenantExists(organizationId))) throw notFound('Tenant');
  return runWithTenant({ organizationId }, () => fn(organizationId));
};

/** Features and use in figures only: no record of the business is read. */
catalogueRouter.get('/tenants/:id/entitlements', async (req, res) => {
  res.json(await asCustomer(req, () => entitlementOverview()));
});

const until = z.coerce.date().refine((d) => d > new Date(), 'Choose a day in the future');
const exceptionSchema = z.object({ feature: z.string(), value: z.union([z.boolean(), z.number().int(), z.null()]), reason: z.string().trim().min(3).max(300), endsAt: until.nullable().default(null) });

/** An exception for one customer: a contract, a trial of something more, or something switched off. Replaces plan and add-ons for that feature. */
catalogueRouter.post('/tenants/:id/exceptions', superAdmin, async (req, res) => {
  const input = parse(exceptionSchema, req.body);
  if (!isFeature(input.feature)) throw new AppError('VALIDATION_FAILED', 'There is no such feature', { fields: { feature: 'Not found' } });
  const feature: FeatureId = input.feature;
  const column = feature === 'users' || feature === 'branches' || feature === 'warehouses';
  const problem = column ? (input.value === null || (typeof input.value === 'number' && input.value >= 1) ? null : 'Enter a whole number, or leave it empty for unlimited') : featureProblems({ [feature]: input.value })[feature];
  if (problem) throw new AppError('VALIDATION_FAILED', problem, { fields: { value: problem } });
  const by = { id: req.platform!.userId, name: req.platform!.name };
  const row = await asCustomer(req, async (org) => {
    const o = await inTransaction(async (tx) => {
      const now = new Date();
      await rawQuery(Prisma.sql`SELECT id FROM subscriptions WHERE "organizationId" = ${org}::uuid FOR UPDATE`);
      // One at a time for each feature: the new one takes the place of the old.
      await tx.entitlementOverride.updateMany({ where: { feature, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, data: { endsAt: now, endedBy: by } });
      const created = await tx.entitlementOverride.create({ data: { feature, value: input.value === null ? Prisma.JsonNull : input.value, reason: input.reason, startsAt: now, endsAt: input.endsAt, createdBy: by } });
      await tenantAudit(org, actorOf(req), { action: 'entitlement.exception_added', entity: 'entitlement', entityId: created.id, summary: `TeamGoDevs changed ${featureDef(feature).name} for your business: ${input.reason}` });
      return created;
    });
    await refreshLiveAccess(org);
    return o;
  });
  await platformAudit(req, { action: 'entitlement.exception_added', entity: 'entitlement', entityId: row.id, organizationId: row.organizationId, summary: `${featureDef(feature).name} set to ${input.value === null ? 'unlimited' : String(input.value)}: ${input.reason}` });
  res.status(201).json(row);
});

catalogueRouter.post('/tenants/:id/exceptions/:exceptionId/end', superAdmin, async (req, res) => {
  const exceptionId = idParam(req, 'exceptionId', 'Exception');
  const org = await asCustomer(req, async (org) => {
    const now = new Date();
    const r = await db().entitlementOverride.updateMany({ where: { id: exceptionId, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, data: { endsAt: now, endedBy: { id: req.platform!.userId, name: req.platform!.name } } });
    if (r.count !== 1) throw notFound('Exception');
    await tenantAudit(org, actorOf(req), { action: 'entitlement.exception_ended', entity: 'entitlement', entityId: exceptionId, summary: 'An exception TeamGoDevs had made for your business ended' });
    await refreshLiveAccess(org);
    return org;
  });
  await platformAudit(req, { action: 'entitlement.exception_ended', entity: 'entitlement', entityId: exceptionId, organizationId: org, summary: 'Exception ended' });
  res.status(204).end();
});

const contractSchema = z.object({ addonId: uuid, quantity: z.number().int().min(1).max(1000).default(1), endsAt: until.nullable().default(null), note: z.string().trim().min(3).max(300) });

/** Gives a customer an add-on agreed in a contract. It is not added to invoices by the system. */
catalogueRouter.post('/tenants/:id/addons', superAdmin, async (req, res) => {
  const input = parse(contractSchema, req.body);
  const def = await loadAddon(input.addonId);
  if (!def || def.status !== 'active') throw new AppError('VALIDATION_FAILED', 'Choose an active add-on', { fields: { addonId: 'Not available' } });
  const row = await asCustomer(req, async (org) => {
    const a = await db().addonSubscription.create({ data: { addonId: def.id, quantity: input.quantity, source: 'contract', grants: def.grants as Prisma.InputJsonValue, startsAt: new Date(), endsAt: input.endsAt, note: input.note } });
    await tenantAudit(org, actorOf(req), { action: 'addon.given', entity: 'addon', entityId: a.id, summary: `TeamGoDevs added ${def.name} to your business: ${input.note}` });
    await refreshLiveAccess(org);
    return a;
  });
  await platformAudit(req, { action: 'addon.given', entity: 'addon', entityId: row.id, organizationId: row.organizationId, summary: `${input.quantity} × ${def.name}: ${input.note}` });
  res.status(201).json(row);
});

catalogueRouter.post('/tenants/:id/addons/:addonId/end', superAdmin, async (req, res) => {
  const addonId = idParam(req, 'addonId', 'Add-on');
  const org = await asCustomer(req, async (org) => {
    const now = new Date();
    const r = await db().addonSubscription.updateMany({ where: { id: addonId, source: 'contract', OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, data: { endsAt: now } });
    if (r.count !== 1) throw notFound('Contract add-on');
    await tenantAudit(org, actorOf(req), { action: 'addon.ended', entity: 'addon', entityId: addonId, summary: 'An add-on from your contract ended. Your data is kept.' });
    await refreshLiveAccess(org);
    return org;
  });
  await platformAudit(req, { action: 'addon.ended', entity: 'addon', entityId: addonId, organizationId: org, summary: 'Contract add-on ended' });
  res.status(204).end();
});

const correction = z.object({ meter: z.string(), period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), quantity: z.number().int().min(-1_000_000_000).max(1_000_000_000).refine((n) => n !== 0, 'Enter an amount'), reason: z.string().trim().min(3).max(300) });

/** Corrects a month's count. The count so far and the correction both stay on record. */
catalogueRouter.post('/tenants/:id/usage-corrections', superAdmin, async (req, res) => {
  const input = parse(correction, req.body);
  if (!isFeature(input.meter) || featureDef(input.meter).kind !== 'allowance') throw new AppError('VALIDATION_FAILED', 'Choose a monthly allowance', { fields: { meter: 'Not found' } });
  const org = await asCustomer(req, async (org) => {
    await inTransaction(async (tx) => {
      const n = await rawExecute(Prisma.sql`UPDATE usage_counters SET quantity = quantity + ${input.quantity}, "updatedAt" = now() WHERE "organizationId" = ${org}::uuid AND meter = ${input.meter} AND period = ${input.period} AND quantity + ${input.quantity} >= 0`);
      if (n !== 1) throw new AppError('VALIDATION_FAILED', 'Nothing was counted in that month, or the result would be below zero', { fields: { quantity: 'Not possible' } });
      await tx.usageEvent.create({ data: { meter: input.meter, period: input.period, key: `correction:${randomUUID()}`, quantity: input.quantity, reason: input.reason, actor: { id: req.platform!.userId, name: req.platform!.name } } });
      await tenantAudit(org, actorOf(req), { action: 'usage.corrected', summary: `TeamGoDevs corrected ${featureDef(input.meter as FeatureId).name} for ${input.period} by ${input.quantity}: ${input.reason}` });
    });
    return org;
  });
  await platformAudit(req, { action: 'usage.corrected', organizationId: org, summary: `${input.meter} ${input.period} ${input.quantity > 0 ? '+' : ''}${input.quantity}: ${input.reason}` });
  res.status(204).end();
});

// ---- figures for TeamGoDevs --------------------------------------------------------------

/**
 * How customers move between plans and what they run into. Totals over all customers only, never one by name.
 * Conversions are read from paid invoices, so a plan that was chosen but not paid for does not count.
 */
catalogueRouter.get('/upgrade-insights', operators, async (req, res) => {
  const { days } = parse(z.object({ days: z.coerce.number().int().min(7).max(365).default(90) }), req.query);
  const since = new Date(Date.now() - days * 86_400_000);
  const r = await withoutTenant('platform: totals of upgrades, refusals and use across customers', async () => {
    const [signals, [trials], moves, addons, usage, [left]] = await Promise.all([
      rawQuery<{ feature: string; kind: string; customers: number }>(Prisma.sql`SELECT feature, kind::text AS kind, count(DISTINCT "organizationId")::int AS customers FROM upgrade_signals WHERE at > ${since} GROUP BY 1, 2`),
      rawQuery<{ started: number; paid: number }>(Prisma.sql`
        SELECT count(*)::int AS started, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM saas_invoices i WHERE i."organizationId" = o.id AND i.reason = 'conversion' AND i.status = 'paid'))::int AS paid
        FROM organizations o WHERE o."createdAt" > ${since}`),
      rawQuery<{ from: string; to: string; customers: number }>(Prisma.sql`
        WITH paid AS (SELECT "organizationId", "planCode", "issueDate", lag("planCode") OVER (PARTITION BY "organizationId" ORDER BY "issueDate", id) AS before
                      FROM saas_invoices WHERE status = 'paid' AND "affectsStanding" AND "planCode" IS NOT NULL)
        SELECT before AS "from", "planCode" AS "to", count(DISTINCT "organizationId")::int AS customers FROM paid WHERE before IS NOT NULL AND before <> "planCode" AND "issueDate" > ${since} GROUP BY 1, 2 ORDER BY 3 DESC`),
      rawQuery<{ name: string; customers: number }>(Prisma.sql`SELECT d.name, count(DISTINCT s."organizationId")::int AS customers FROM addon_subscriptions s JOIN addon_definitions d ON d.id = s."addonId" WHERE s."endsAt" IS NULL OR s."endsAt" > now() GROUP BY 1 ORDER BY 2 DESC`),
      rawQuery<{ meter: string; quantity: bigint; customers: number }>(Prisma.sql`SELECT meter, sum(quantity)::bigint AS quantity, count(*)::int AS customers FROM usage_counters WHERE period = ${usagePeriod()} GROUP BY 1`),
      rawQuery<{ customers: number }>(Prisma.sql`SELECT count(*)::int AS customers FROM subscriptions WHERE status = 'cancelled' AND "updatedAt" > ${since}`),
    ]);
    return { signals, trials, moves, addons, usage, left };
  });
  const features = [...new Set(r.signals.map((s) => s.feature))].filter(isFeature).map((id) => {
    const n = (kind: string) => r.signals.find((s) => s.feature === id && s.kind === kind)?.customers ?? 0;
    return { id, name: featureDef(id).name, refused: n('refused'), limit: n('limit'), followed: n('followed') };
  }).sort((a, b) => b.refused + b.limit - a.refused - a.limit);
  res.json({ days, trials: { started: r.trials!.started, paid: r.trials!.paid }, moves: r.moves, cancelled: r.left!.customers, features, addons: r.addons, usage: r.usage.filter((u) => isFeature(u.meter)).map((u) => ({ id: u.meter, name: featureDef(u.meter as FeatureId).name, quantity: Number(u.quantity), customers: u.customers })) });
});
