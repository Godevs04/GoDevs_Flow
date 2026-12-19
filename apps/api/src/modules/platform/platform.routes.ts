import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  divRound, getModule, listQuerySchema, moduleDefinitionUpdateSchema, planSchema, platformLoginSchema, subscriptionAssignSchema,
} from '@godevsflow/shared';
import {
  clearRefreshCookie, createSession, dummyVerify, REFRESH_COOKIE, revokeAllForSubject, revokeByRawToken, rotateSession,
  setRefreshCookie, signAccessToken, verifyPassword,
} from '../../lib/auth-tokens';
import { clientIp, diff, platformAudit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { escapeRegex, idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { subscriptionStanding } from '../../lib/subscription';
import { authenticatePlatform, requirePlatformRole } from '../../middleware/auth';
import { authLimiter, requireClientHeader } from '../../middleware/security';
import { platformOpsRouter } from './platform-ops.routes';
import {
  Branch, ModuleDefinition, ModuleEntitlement, Organization, PlatformAuditLog, PlatformUser, Subscription, SubscriptionPlan, User, Warehouse,
} from '../../models';

export const platformRouter = Router();

// ---- auth -------------------------------------------------------------------

platformRouter.post('/auth/login', authLimiter, async (req, res) => {
  const input = parse(platformLoginSchema, req.body);
  const u = await PlatformUser.findOne({ email: input.email }).select('+passwordHash');
  const ok = u && u.status === 'active' ? await verifyPassword(u.passwordHash, input.password) : await dummyVerify(input.password);
  if (!u || !ok) {
    await PlatformAuditLog.create({ action: 'platform.login_failed', summary: `Failed sign-in for ${input.email}`, ip: clientIp(req), requestId: req.id as string });
    throw new AppError('UNAUTHENTICATED', 'Email or password is incorrect');
  }
  u.lastLoginAt = new Date();
  await u.save();
  const { raw, session } = await createSession({ subjectType: 'platform', subjectId: u._id, req });
  setRefreshCookie(res, 'platform', raw);
  req.platform = { userId: u._id, name: u.name, email: u.email, role: u.role };
  await platformAudit(req, { action: 'platform.login', entity: 'platformUser', entityId: u._id, summary: "signed in" });
  res.json({
    accessToken: signAccessToken('platform', { sub: String(u._id), role: u.role, sid: String(session._id) }),
    user: req.platform,
  });
});

platformRouter.post('/auth/refresh', requireClientHeader, async (req, res) => {
  const raw = req.cookies?.[REFRESH_COOKIE.platform.name] as string | undefined;
  if (!raw) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  let rotated;
  try {
    rotated = await rotateSession(raw, 'platform', req);
  } catch (e) {
    clearRefreshCookie(res, 'platform');
    throw e;
  }
  const u = await PlatformUser.findById(rotated.previous.subjectId).lean();
  if (!u || u.status !== 'active') throw new AppError('UNAUTHENTICATED', 'Your account is not active');
  setRefreshCookie(res, 'platform', rotated.raw);
  res.json({
    accessToken: signAccessToken('platform', { sub: String(u._id), role: u.role, sid: String(rotated.session._id) }),
    user: { userId: u._id, name: u.name, email: u.email, role: u.role },
  });
});

platformRouter.post('/auth/logout', requireClientHeader, async (req, res) => {
  await revokeByRawToken(req.cookies?.[REFRESH_COOKIE.platform.name]);
  clearRefreshCookie(res, 'platform');
  res.status(204).end();
});

// Everything below requires a platform session.
platformRouter.use(authenticatePlatform);

platformRouter.get('/auth/me', (req, res) => {
  res.json({ user: req.platform });
});

// ---- overview ---------------------------------------------------------------

platformRouter.get('/overview', async (_req, res) => {
  const now = new Date();
  const soon = new Date(now.getTime() + 7 * 86_400_000);
  const [orgsByStatus, subs, plans] = await Promise.all([
    Organization.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    withoutTenant('platform overview: subscription metrics across tenants', () =>
      Subscription.find({}, { organizationId: 1, planId: 1, status: 1, interval: 1, trialEndsAt: 1, currentPeriodEnd: 1, graceEndsAt: 1 }).lean(),
    ),
    SubscriptionPlan.find({}, { priceMonthlyMinor: 1, priceAnnualMinor: 1, name: 1, code: 1 }).lean(),
  ]);
  const planById = new Map(plans.map((p) => [String(p._id), p]));
  let mrr = 0n;
  const byStatus: Record<string, number> = {};
  const byPlan: Record<string, number> = {};
  let trialsEndingSoon = 0;
  for (const s of subs) {
    byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
    const p = planById.get(String(s.planId));
    if (p) byPlan[p.name] = (byPlan[p.name] ?? 0) + 1;
    if (s.status === 'trialing' && s.trialEndsAt && s.trialEndsAt > now && s.trialEndsAt <= soon) trialsEndingSoon++;
    if (p && s.status === 'active' && subscriptionStanding(s, now) !== 'lapsed') {
      mrr += s.interval === 'annual' ? divRound(BigInt(p.priceAnnualMinor), 12n) : BigInt(p.priceMonthlyMinor);
    }
  }
  res.json({
    tenants: Object.fromEntries(orgsByStatus.map((o) => [o._id, o.n])),
    subscriptions: byStatus,
    subscriptionsByPlan: byPlan,
    trialsEndingSoon,
    mrrMinor: Number(mrr),
  });
});

// ---- tenants ----------------------------------------------------------------

platformRouter.get('/tenants', async (req, res) => {
  const { page, pageSize, q } = parse(listQuerySchema, req.query);
  const filter: Record<string, unknown> = {};
  if (q) filter.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, { slug: new RegExp(escapeRegex(q), 'i') }, { gstin: q.toUpperCase() }];
  if (req.query.status === 'active' || req.query.status === 'suspended') filter.status = req.query.status;
  if (typeof req.query.industry === 'string' && req.query.industry) filter.industry = req.query.industry;
  const [orgs, total] = await Promise.all([
    Organization.find(filter, { name: 1, slug: 1, industry: 1, status: 1, gstin: 1, createdAt: 1, address: 1 }).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    Organization.countDocuments(filter),
  ]);
  const ids = orgs.map((o) => o._id);
  const [subs, users] = await withoutTenant('platform tenant list: subscription + user counts', () =>
    Promise.all([
      Subscription.find({ organizationId: { $in: ids } }, { organizationId: 1, planCode: 1, status: 1, trialEndsAt: 1, currentPeriodEnd: 1 }).lean(),
      User.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { organizationId: { $in: ids }, status: 'active' } }, { $group: { _id: '$organizationId', n: { $sum: 1 } } }]),
    ]),
  );
  const subBy = new Map(subs.map((s) => [String(s.organizationId), s]));
  const usersBy = new Map(users.map((u) => [String(u._id), u.n]));
  res.json({
    items: orgs.map((o) => {
      const s = subBy.get(String(o._id));
      return { ...o, subscription: s ? { planCode: s.planCode, status: s.status, trialEndsAt: s.trialEndsAt, currentPeriodEnd: s.currentPeriodEnd, standing: subscriptionStanding(s) } : null, activeUsers: usersBy.get(String(o._id)) ?? 0 };
    }),
    page, pageSize, total,
  });
});

/** Tenant metadata only — platform staff do not see tenant business records. */
platformRouter.get('/tenants/:id', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const org = await Organization.findById(id).lean();
  if (!org) throw notFound('Tenant');
  const detail = await runWithTenant({ organizationId: id }, async () => {
    const [sub, entitlements, users, branches, warehouses] = await Promise.all([
      Subscription.findOne({}).lean(),
      ModuleEntitlement.find({}).lean(),
      User.countDocuments({ status: 'active' }),
      Branch.countDocuments({ archivedAt: null }),
      Warehouse.countDocuments({ archivedAt: null }),
    ]);
    return { sub, entitlements, usage: { users, branches, warehouses } };
  });
  const owner = org.ownerUserId
    ? await runWithTenant({ organizationId: id }, () => User.findById(org.ownerUserId, { name: 1, email: 1 }).lean())
    : null;
  res.json({
    organization: org,
    owner,
    subscription: detail.sub ? { ...detail.sub, standing: subscriptionStanding(detail.sub) } : null,
    entitlements: detail.entitlements,
    usage: detail.usage,
  });
});

const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });

platformRouter.post('/tenants/:id/suspend', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const { reason } = parse(reasonSchema, req.body);
  const org = await Organization.findById(id);
  if (!org) throw notFound('Tenant');
  if (org.status === 'suspended') throw conflict('Tenant is already suspended');
  org.status = 'suspended';
  org.suspendedReason = reason;
  await org.save();
  // End every active session of this tenant immediately.
  const userIds = await runWithTenant({ organizationId: id }, () => User.distinct('_id'));
  await Promise.all(userIds.map((u) => revokeAllForSubject(u as Types.ObjectId, 'tenant_suspended')));
  await platformAudit(req, { action: 'tenant.suspended', entity: 'organization', entityId: id, organizationId: id, summary: `${org.name} suspended: ${reason}` });
  res.json(org);
});

platformRouter.post('/tenants/:id/reactivate', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const org = await Organization.findById(id);
  if (!org) throw notFound('Tenant');
  if (org.status === 'active') throw conflict('Tenant is already active');
  org.status = 'active';
  org.suspendedReason = undefined;
  await org.save();
  await platformAudit(req, { action: 'tenant.reactivated', entity: 'organization', entityId: id, organizationId: id, summary: `${org.name} reactivated` });
  res.json(org);
});

platformRouter.put('/tenants/:id/subscription', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const input = parse(subscriptionAssignSchema, req.body);
  if (!(await Organization.exists({ _id: id }))) throw notFound('Tenant');
  const plan = await SubscriptionPlan.findById(input.planId).lean();
  if (!plan) throw new AppError('VALIDATION_FAILED', 'Plan not found', { fields: { planId: 'Not found' } });
  const published = new Set((await ModuleDefinition.find({ lifecycle: 'published' }, { moduleId: 1 }).lean()).map((m) => m.moduleId));

  const result = await inTransaction((session) =>
    runWithTenant({ organizationId: id }, async () => {
      const sub = await Subscription.findOne({}).session(session);
      if (!sub) throw notFound('Subscription');
      const before = sub.toObject();
      sub.set({
        planId: plan._id, planCode: plan.code, status: input.status, interval: input.interval,
        currentPeriodEnd: input.currentPeriodEnd, limits: plan.limits,
        ...(input.status === 'trialing' ? { trialEndsAt: input.currentPeriodEnd } : {}),
        graceEndsAt: undefined,
      });
      if (before.planCode !== plan.code || before.status !== input.status) sub.currentPeriodStart = new Date();
      await sub.save({ session });
      // Grant plan modules that are not yet entitled. Existing entitlements (incl. suspended) are left alone.
      for (const moduleId of plan.includedModules ?? []) {
        if (!published.has(moduleId)) continue;
        await ModuleEntitlement.updateOne({ moduleId }, { $setOnInsert: { status: 'available', source: 'plan' } }, { upsert: true, session });
      }
      return { sub, changes: diff(before, sub.toObject(), ['planCode', 'status', 'interval', 'currentPeriodEnd']) };
    }),
  );
  await platformAudit(req, { action: 'subscription.changed', entity: 'subscription', entityId: result.sub._id, organizationId: id, changes: result.changes, summary: `Subscription set to ${plan.name} (${input.status})` });
  res.json(result.sub);
});

const entitlementSchema = z.object({ status: z.enum(['available', 'suspended']) });

platformRouter.put('/tenants/:id/modules/:moduleId', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const moduleId = String(req.params.moduleId);
  const { status } = parse(entitlementSchema, req.body);
  const def = await ModuleDefinition.findOne({ moduleId, lifecycle: 'published' }).lean();
  if (!def || getModule(moduleId)?.alwaysOn) throw notFound('Module');
  if (!(await Organization.exists({ _id: id }))) throw notFound('Tenant');
  const ent = await runWithTenant({ organizationId: id }, async () => {
    const existing = await ModuleEntitlement.findOne({ moduleId });
    if (!existing) return ModuleEntitlement.create({ moduleId, status, source: 'manual' });
    // Re-granting a suspended module restores its previous activation state.
    if (status === 'available' && existing.status === 'suspended') existing.status = existing.activatedAt && !existing.deactivatedAt ? 'activated' : 'available';
    else if (status === 'suspended') existing.status = 'suspended';
    await existing.save();
    return existing;
  });
  await platformAudit(req, { action: status === 'suspended' ? 'entitlement.suspended' : 'entitlement.granted', entity: 'module', entityId: moduleId, organizationId: id, summary: `${def.name}: ${ent.status}` });
  res.json(ent);
});

// ---- plans ------------------------------------------------------------------

platformRouter.get('/plans', async (_req, res) => {
  const plans = await SubscriptionPlan.find({}).sort({ priceMonthlyMinor: 1 }).lean();
  const counts = await withoutTenant('platform: subscribers per plan', () =>
    Subscription.aggregate<{ _id: Types.ObjectId; n: number }>([{ $group: { _id: '$planId', n: { $sum: 1 } } }]),
  );
  const by = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: plans.map((p) => ({ ...p, subscribers: by.get(String(p._id)) ?? 0 })) });
});

async function assertModulesExist(ids: string[]) {
  const unknown = ids.filter((m) => !getModule(m));
  if (unknown.length) throw new AppError('VALIDATION_FAILED', `Unknown modules: ${unknown.join(', ')}`, { fields: { includedModules: 'Unknown module' } });
}

platformRouter.post('/plans', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(planSchema, req.body);
  await assertModulesExist(input.includedModules);
  try {
    const p = await SubscriptionPlan.create(input);
    await platformAudit(req, { action: 'plan.created', entity: 'plan', entityId: p._id, summary: `Plan ${p.name} created` });
    res.status(201).json(p);
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict('Plan code already exists', { fields: { code: 'Already exists' } });
    throw e;
  }
});

platformRouter.patch('/plans/:id', requirePlatformRole('super_admin'), async (req, res) => {
  const id = idParam(req, 'id', 'Plan');
  const input = parsePatch(planSchema.omit({ code: true }).partial(), req.body);
  if (input.includedModules) await assertModulesExist(input.includedModules);
  const p = await SubscriptionPlan.findById(id);
  if (!p) throw notFound('Plan');
  const before = p.toObject();
  p.set(input);
  await p.save();
  const changes = diff(before, p.toObject(), ['name', 'description', 'priceMonthlyMinor', 'priceAnnualMinor', 'setupFeeMinor', 'trialDays', 'includedModules', 'limits', 'status']);
  await platformAudit(req, { action: 'plan.updated', entity: 'plan', entityId: p._id, changes, summary: `Plan ${p.name} updated` });
  res.json(p);
});

// ---- module catalogue -------------------------------------------------------

platformRouter.get('/modules', async (_req, res) => {
  const defs = await ModuleDefinition.find({}).sort({ category: 1, name: 1 }).lean();
  const counts = await withoutTenant('platform: activations per module', () =>
    ModuleEntitlement.aggregate<{ _id: string; n: number }>([{ $match: { status: 'activated' } }, { $group: { _id: '$moduleId', n: { $sum: 1 } } }]),
  );
  const by = new Map(counts.map((c) => [c._id, c.n]));
  res.json({ items: defs.map((d) => ({ ...d, activeTenants: by.get(d.moduleId) ?? 0 })) });
});

platformRouter.patch('/modules/:moduleId', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(moduleDefinitionUpdateSchema, req.body);
  const d = await ModuleDefinition.findOne({ moduleId: String(req.params.moduleId) });
  if (!d) throw notFound('Module');
  if (getModule(d.moduleId)?.alwaysOn && input.lifecycle && input.lifecycle !== 'published') throw conflict('The core module cannot be unpublished');
  if (input.lifecycle === 'published' && !d.implemented) {
    throw conflict('This module is not implemented in the current release and cannot be published');
  }
  const before = d.toObject();
  d.set(input);
  await d.save();
  await platformAudit(req, { action: 'module.definition_updated', entity: 'module', entityId: d.moduleId, changes: diff(before, d.toObject(), ['lifecycle', 'priceMonthlyMinor', 'priceAnnualMinor']), summary: `${d.name} updated` });
  res.json(d);
});

// ---- audit ------------------------------------------------------------------

platformRouter.get('/audit-logs', requirePlatformRole('super_admin'), async (req, res) => {
  const q = parse(z.object({ before: z.string().regex(/^[a-f0-9]{24}$/).optional(), limit: z.coerce.number().int().min(1).max(100).default(50), action: z.string().max(60).optional() }), req.query);
  const filter: Record<string, unknown> = {};
  if (q.before) filter._id = { $lt: new Types.ObjectId(q.before) };
  if (q.action) filter.action = new RegExp(`^${escapeRegex(q.action)}`);
  const items = await PlatformAuditLog.find(filter).sort({ _id: -1 }).limit(q.limit + 1).lean();
  res.json({ items: items.slice(0, q.limit), nextBefore: items.length > q.limit ? items[q.limit - 1]!._id : null });
});

// ---- SaaS billing, marketplace orders, support access, dedicated deployments --------
platformRouter.use(platformOpsRouter);
