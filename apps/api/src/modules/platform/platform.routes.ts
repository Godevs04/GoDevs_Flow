import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  divRound, getModule, listQuerySchema, moduleDefinitionUpdateSchema, planSchema, platformLoginSchema, subscriptionAssignSchema,
} from '@godevsflow/shared';
import { featureDef, notForSale, type FeatureValues } from '@godevsflow/shared/entitlements';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import {
  clearRefreshCookie, createSession, REFRESH_COOKIE, revokeAllForSubject, revokeByRawToken, rotateSession, setRefreshCookie, signAccessToken,
} from '../../lib/auth-tokens';
import { clientIp, diff, platformAudit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { subscriptionStanding } from '../../lib/subscription';
import { UUID_RE } from '../../lib/z';
import { authenticatePlatform, requirePlatformRole, type PlatformAuth } from '../../middleware/auth';
import { authLimiter, requireClientHeader } from '../../middleware/security';
import { industryHistory } from '../core/industry-change.service';
import { applyPlanEntitlements, callOffChange, getAccount, grantPlanModules, inOrgTx, keptPlan, lockSubscription, planConflicts, refuseConflict, tenantAudit, tenantExists, withLimits } from './billing.service';
import { config } from '../../config';
import { sellerProblem } from './payment-adapters';
import { testMail } from './mail-templates';
import { mailConfigured, mailReport, sendSystemMail } from './system-mail';
import { refreshLiveAccess } from '../../realtime';
import { addedTo, copyOfPlan } from './plans';
import { catalogueRouter } from './catalogue.routes';
import { platformOpsRouter } from './platform-ops.routes';
import { gstRulesRouter } from './gst-rules.routes';
import { helpdeskRouter } from '../support/helpdesk.routes';
import { beginSetup, checkCode, checkPassword, finishSetup, renewRecoveryCodes } from './staff-mfa.service';

export const platformRouter = Router();

// ---- auth -------------------------------------------------------------------

/** Opens a session. Only the two-step checks call this. */
async function startSession(req: Request, res: Response, u: { id: string; name: string; email: string; role: PlatformAuth['role'] }, summary: string) {
  const { raw, session } = await createSession({ subjectType: 'platform', subjectId: u.id, req });
  setRefreshCookie(res, 'platform', raw);
  req.platform = { userId: u.id, name: u.name, email: u.email, role: u.role };
  await platformAudit(req, { action: 'platform.login', entity: 'platformUser', entityId: u.id, summary });
  return { accessToken: signAccessToken('platform', { sub: u.id, role: u.role, sid: session.id }), user: req.platform };
}

/** Keeps a record, with the address it came from, of every refused password or code. */
async function recorded<T>(req: Request, summary: string, check: () => Promise<T>): Promise<T> {
  try {
    return await check();
  } catch (e) {
    if (e instanceof AppError) await db().platformAuditLog.create({ data: { actorId: req.platform?.userId, action: 'platform.login_failed', summary: `${summary}: ${e.message}`.slice(0, 300), ip: clientIp(req), requestId: req.id as string } });
    throw e;
  }
}

const challenge = z.string().min(1).max(2000);
const code = z.string().trim().min(6, 'Enter the code').max(20);

/** Step one. A right password opens no session: it returns a ten-minute challenge for step two. */
platformRouter.post('/auth/login', authLimiter, async (req, res) => {
  const input = parse(platformLoginSchema, req.body);
  res.json(await recorded(req, `Failed sign-in for ${input.email}`, () => checkPassword(input.email, input.password)));
});

platformRouter.post('/auth/mfa/setup', authLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store').json(await beginSetup(parse(z.object({ challenge }), req.body).challenge));
});

platformRouter.post('/auth/mfa/enable', authLimiter, async (req, res) => {
  const input = parse(z.object({ challenge, code }), req.body);
  const { user, recoveryCodes } = await recorded(req, 'Two-step set-up refused', () => finishSetup(input.challenge, input.code));
  const session = await startSession(req, res, user, 'signed in');
  await platformAudit(req, { action: 'platform.mfa_enabled', entity: 'platformUser', entityId: user.id, summary: 'Two-step sign-in set up' });
  res.set('Cache-Control', 'no-store').json({ ...session, recoveryCodes });
});

platformRouter.post('/auth/mfa/verify', authLimiter, async (req, res) => {
  const input = parse(z.object({ challenge, code }), req.body);
  const { user, usedRecoveryCode, recoveryCodesLeft } = await recorded(req, 'Two-step code refused', () => checkCode(input.challenge, input.code));
  const session = await startSession(req, res, user, usedRecoveryCode ? `signed in with a recovery code (${recoveryCodesLeft} left)` : 'signed in');
  res.json({ ...session, usedRecoveryCode, recoveryCodesLeft });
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
  const u = await db().platformUser.findUnique({ where: { id: rotated.previous.subjectId } });
  if (!u || u.status !== 'active' || !u.mfaEnabledAt) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  setRefreshCookie(res, 'platform', rotated.raw);
  res.json({
    accessToken: signAccessToken('platform', { sub: u.id, role: u.role, sid: rotated.session.id }),
    user: { userId: u.id, name: u.name, email: u.email, role: u.role },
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

platformRouter.post('/security/recovery-codes', authLimiter, async (req, res) => {
  const recoveryCodes = await recorded(req, 'New recovery codes refused', () => renewRecoveryCodes(req.platform!.userId, parse(z.object({ code }), req.body).code));
  await platformAudit(req, { action: 'platform.recovery_codes_renewed', entity: 'platformUser', entityId: req.platform!.userId, summary: 'New recovery codes; the old ones stopped working' });
  res.set('Cache-Control', 'no-store').json({ recoveryCodes });
});

// ---- email ------------------------------------------------------------------

/** Whether mail is set up and goes out. Holds no address and no text of any mail. */
platformRouter.get('/email', async (_req, res) => {
  res.json(await mailReport());
});

/** To the signed-in person's own address only, and once a minute: this can never write to anybody else. */
platformRouter.post('/email/test', authLimiter, async (req, res) => {
  if (!mailConfigured()) throw new AppError('INVALID_STATE', 'This server has no mail account yet, so nothing can be sent.');
  sendSystemMail(req.platform!.email, { ...testMail(), dedupeKey: `test:${req.platform!.userId}:${Math.floor(Date.now() / 60_000)}` });
  await platformAudit(req, { action: 'platform.test_mail', entity: 'platformUser', entityId: req.platform!.userId, summary: 'Asked for a test email to their own address' });
  res.status(202).json({ to: req.platform!.email });
});

// ---- overview ---------------------------------------------------------------

platformRouter.get('/overview', async (_req, res) => {
  const now = new Date();
  const soon = new Date(now.getTime() + 7 * 86_400_000);
  const [orgsByStatus, subs, plans] = await withoutTenant('platform overview: tenant and subscription metrics across tenants', () =>
    Promise.all([
      db().organization.groupBy({ by: ['status'], _count: { _all: true } }),
      db().subscription.findMany({ select: { planId: true, status: true, interval: true, trialEndsAt: true, currentPeriodEnd: true, graceEndsAt: true } }),
      db().subscriptionPlan.findMany({ select: { id: true, priceMonthlyMinor: true, priceAnnualMinor: true, name: true, code: true } }),
    ]),
  );
  const planById = new Map(plans.map((p) => [p.id, p]));
  let mrr = 0n;
  const byStatus: Record<string, number> = {};
  const byPlan: Record<string, number> = {};
  let trialsEndingSoon = 0;
  for (const s of subs) {
    byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
    const p = planById.get(s.planId);
    if (p) byPlan[p.name] = (byPlan[p.name] ?? 0) + 1;
    if (s.status === 'trialing' && s.trialEndsAt && s.trialEndsAt > now && s.trialEndsAt <= soon) trialsEndingSoon++;
    if (p && s.status === 'active' && subscriptionStanding(s, now) !== 'lapsed') {
      mrr += s.interval === 'annual' ? divRound(BigInt(p.priceAnnualMinor), 12n) : BigInt(p.priceMonthlyMinor);
    }
  }
  res.json({
    tenants: Object.fromEntries(orgsByStatus.map((o) => [o.status, o._count._all])),
    subscriptions: byStatus,
    subscriptionsByPlan: byPlan,
    trialsEndingSoon,
    mrrMinor: Number(mrr),
  });
});

// ---- tenants ----------------------------------------------------------------

platformRouter.get('/tenants', async (req, res) => {
  const { page, pageSize, q } = parse(listQuerySchema, req.query);
  const status = req.query.status === 'active' || req.query.status === 'suspended' ? req.query.status : undefined;
  const where: Prisma.OrganizationWhereInput = {
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q, mode: 'insensitive' } }, { gstin: q.toUpperCase() }] } : {}),
    ...(status ? { status } : {}),
    ...(typeof req.query.industry === 'string' && req.query.industry ? { industry: req.query.industry } : {}),
  };
  // Tenant metadata (name, plan, user count) only: no business records.
  const { orgs, total, subs, users } = await withoutTenant('platform tenant list: metadata, subscription and user counts across tenants', async () => {
    const [orgs, total] = await Promise.all([
      db().organization.findMany({ where, select: { id: true, name: true, slug: true, industry: true, status: true, gstin: true, createdAt: true, address: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
      db().organization.count({ where }),
    ]);
    const ids = orgs.map((o) => o.id);
    const [subs, users] = await Promise.all([
      db().subscription.findMany({ where: { organizationId: { in: ids } }, select: { organizationId: true, planCode: true, status: true, trialEndsAt: true, currentPeriodEnd: true, graceEndsAt: true } }),
      db().user.groupBy({ by: ['organizationId'], where: { organizationId: { in: ids }, status: 'active' }, _count: { _all: true } }),
    ]);
    return { orgs, total, subs, users };
  });
  const subBy = new Map(subs.map((s) => [s.organizationId, s]));
  const usersBy = new Map(users.map((u) => [u.organizationId, u._count._all]));
  res.json({
    items: orgs.map((o) => {
      const s = subBy.get(o.id);
      return { ...o, subscription: s ? { planCode: s.planCode, status: s.status, trialEndsAt: s.trialEndsAt, currentPeriodEnd: s.currentPeriodEnd, standing: subscriptionStanding(s) } : null, activeUsers: usersBy.get(o.id) ?? 0 };
    }),
    page, pageSize, total,
  });
});

/** Tenant metadata only — platform staff do not see tenant business records. */
platformRouter.get('/tenants/:id', async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const detail = await runWithTenant({ organizationId: id }, async () => {
    const org = await db().organization.findUnique({ where: { id } });
    if (!org) return null;
    const [sub, entitlements, users, branches, warehouses, owner] = await Promise.all([
      db().subscription.findFirst(),
      db().moduleEntitlement.findMany({ orderBy: { moduleId: 'asc' } }),
      db().user.count({ where: { status: 'active' } }),
      db().branch.count({ where: { archivedAt: null } }),
      db().warehouse.count({ where: { archivedAt: null } }),
      org.ownerUserId ? db().user.findUnique({ where: { id: org.ownerUserId }, select: { id: true, name: true, email: true } }) : null,
    ]);
    return { org, sub, entitlements, owner, usage: { users, branches, warehouses }, industryChanges: await industryHistory() };
  });
  if (!detail) throw notFound('Tenant');
  res.json({
    organization: detail.org,
    owner: detail.owner,
    subscription: detail.sub ? { ...withLimits(detail.sub), standing: subscriptionStanding(detail.sub) } : null,
    entitlements: detail.entitlements,
    usage: detail.usage,
    industryChanges: detail.industryChanges,
  });
});

const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });

platformRouter.post('/tenants/:id/suspend', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const { reason } = parse(reasonSchema, req.body);
  const { org, userIds } = await runWithTenant({ organizationId: id }, () =>
    inTransaction(async () => {
      const cur = await db().organization.findUnique({ where: { id } });
      if (!cur) throw notFound('Tenant');
      if (cur.status === 'suspended') throw conflict('Tenant is already suspended');
      const org = await db().organization.update({ where: { id }, data: { status: 'suspended', suspendedReason: reason } });
      const userIds = (await db().user.findMany({ select: { id: true } })).map((u) => u.id);
      return { org, userIds };
    }),
  );
  // End every active session of this tenant immediately.
  for (const u of userIds) await revokeAllForSubject(u, 'tenant_suspended');
  await refreshLiveAccess(id);
  await platformAudit(req, { action: 'tenant.suspended', entity: 'organization', entityId: id, organizationId: id, summary: `${org.name} suspended: ${reason}` });
  res.json(org);
});

platformRouter.post('/tenants/:id/reactivate', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const org = await runWithTenant({ organizationId: id }, () =>
    inTransaction(async () => {
      const cur = await db().organization.findUnique({ where: { id } });
      if (!cur) throw notFound('Tenant');
      if (cur.status === 'active') throw conflict('Tenant is already active');
      return db().organization.update({ where: { id }, data: { status: 'active', suspendedReason: null } });
    }),
  );
  await platformAudit(req, { action: 'tenant.reactivated', entity: 'organization', entityId: id, organizationId: id, summary: `${org.name} reactivated` });
  res.json(org);
});

/** Allows one more change of industry, beyond the free one. Each is used once. */
platformRouter.post('/tenants/:id/industry-changes', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const { reason } = parse(reasonSchema, req.body);
  const org = await runWithTenant({ organizationId: id }, async () => {
    if (!(await db().organization.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Tenant');
    const r = await db().organization.updateMany({ where: { id, extraIndustryChanges: { lt: 5 } }, data: { extraIndustryChanges: { increment: 1 } } });
    if (r.count !== 1) throw conflict('Five changes are already allowed and not used');
    return db().organization.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, extraIndustryChanges: true } });
  });
  await platformAudit(req, { action: 'tenant.industry_change_allowed', entity: 'organization', entityId: id, organizationId: id, summary: `${org.name} may change its industry once more: ${reason}` });
  res.json(org);
});

/** Sets plan, state and dates by hand, without an invoice. The rules of a change by the customer hold here too. */
platformRouter.put('/tenants/:id/subscription', requirePlatformRole('super_admin'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const input = parse(subscriptionAssignSchema, req.body);
  if (!(await tenantExists(id))) throw notFound('Tenant');
  const plan = await db().subscriptionPlan.findUnique({ where: { id: input.planId } });
  if (!plan) throw new AppError('VALIDATION_FAILED', 'Plan not found', { fields: { planId: 'Not found' } });
  if (plan.status === 'draft') throw conflict('This plan is a draft. Make it active before giving it to a customer.');

  const result = await inOrgTx(id, async () => {
    await lockSubscription(id);
    const before = await db().subscription.findFirst();
    if (!before) throw notFound('Subscription');
    const other = before.planId !== plan.id;
    await callOffChange(id, { kind: 'platform', id: req.platform!.userId, name: req.platform!.name }, 'TeamGoDevs set the subscription');
    if (other) refuseConflict((await planConflicts(plan, (await getAccount(id)).addons.map((a) => a.moduleId)))[0]);
    const sub = await db().subscription.update({
      where: { id: before.id },
      data: {
        planId: plan.id, planCode: plan.code, status: input.status, interval: input.interval, currentPeriodEnd: input.currentPeriodEnd,
        // On the same plan the customer keeps the copy it has, which may be better than the plan is today.
        ...(other ? copyOfPlan(plan) : {}), graceEndsAt: null,
        ...(input.status === 'trialing' ? { trialEndsAt: input.currentPeriodEnd } : {}),
        ...(other || before.status !== input.status ? { currentPeriodStart: new Date() } : {}),
      },
    });
    await applyPlanEntitlements(id, keptPlan(plan, sub), before);
    const changes = diff(before, sub, ['planCode', 'status', 'interval', 'currentPeriodEnd']);
    await tenantAudit(id, { kind: 'platform', id: req.platform!.userId, name: req.platform!.name }, { action: 'subscription.set_by_team', entity: 'subscription', entityId: sub.id, changes, summary: `TeamGoDevs set your subscription to ${plan.name} (${input.status.replace('_', ' ')}): ${input.reason}` });
    return { sub, changes };
  });
  await refreshLiveAccess(id);
  await platformAudit(req, { action: 'subscription.changed', entity: 'subscription', entityId: result.sub.id, organizationId: id, changes: result.changes, summary: `Subscription set to ${plan.name} (${input.status}): ${input.reason}` });
  res.json(withLimits(result.sub));
});

const entitlementSchema = z.object({ status: z.enum(['available', 'suspended']) });

platformRouter.put('/tenants/:id/modules/:moduleId', requirePlatformRole('super_admin', 'operator'), async (req, res) => {
  const id = idParam(req, 'id', 'Tenant');
  const moduleId = String(req.params.moduleId);
  const { status } = parse(entitlementSchema, req.body);
  const def = await db().moduleDefinition.findUnique({ where: { moduleId } });
  if (!def || def.lifecycle !== 'published' || getModule(moduleId)?.alwaysOn) throw notFound('Module');
  if (!(await tenantExists(id))) throw notFound('Tenant');
  const ent = await runWithTenant({ organizationId: id }, () =>
    inTransaction(async () => {
      const existing = await db().moduleEntitlement.findFirst({ where: { moduleId } });
      // Operators suspend what a customer has and give it back. Something new is an agreement.
      if (!existing && req.platform!.role !== 'super_admin') throw new AppError('FORBIDDEN', 'Only a super admin can give a customer a module that is not in the plan');
      if (!existing) return db().moduleEntitlement.create({ data: { organizationId: id, moduleId, status, source: 'manual' } });
      // Re-granting a suspended module restores its previous activation state.
      let next = existing.status;
      if (status === 'available' && existing.status === 'suspended') next = existing.activatedAt && !existing.deactivatedAt ? 'activated' : 'available';
      else if (status === 'suspended') next = 'suspended';
      return next === existing.status ? existing : db().moduleEntitlement.update({ where: { id: existing.id }, data: { status: next } });
    }),
  );
  await platformAudit(req, { action: status === 'suspended' ? 'entitlement.suspended' : 'entitlement.granted', entity: 'module', entityId: moduleId, organizationId: id, summary: `${def.name}: ${ent.status}` });
  res.json(ent);
});

// ---- plans ------------------------------------------------------------------

platformRouter.get('/plans', async (_req, res) => {
  const plans = await db().subscriptionPlan.findMany({ orderBy: [{ priceMonthlyMinor: 'asc' }, { code: 'asc' }] });
  const counts = await withoutTenant('platform: subscribers per plan', () => db().subscription.groupBy({ by: ['planId'], _count: { _all: true } }));
  const by = new Map(counts.map((c) => [c.planId, c._count._all]));
  res.json({ items: plans.map((p) => ({ ...withLimits(p), subscribers: by.get(p.id) ?? 0 })) });
});

async function assertModulesExist(ids: string[]) {
  const unknown = ids.filter((m) => !getModule(m));
  if (unknown.length) throw new AppError('VALIDATION_FAILED', `Unknown modules: ${unknown.join(', ')}`, { fields: { includedModules: 'Unknown module' } });
}

const limitColumns = (l: { users: number; branches: number; warehouses: number }) => ({ usersLimit: l.users, branchesLimit: l.branches, warehousesLimit: l.warehouses });

/** Saves a plan. It is never shown to customers by this: a new plan is a draft unless it is made active, and only `/publish` offers it. */
platformRouter.post('/plans', requirePlatformRole('super_admin'), async (req, res) => {
  const { limits, ...input } = parse(planSchema, req.body);
  await assertModulesExist(input.includedModules);
  try {
    const p = await db().subscriptionPlan.create({ data: { ...input, ...limitColumns(limits) } });
    await platformAudit(req, { action: 'plan.created', entity: 'plan', entityId: p.id, summary: `Plan ${p.name} created (${p.status}, not published)` });
    res.status(201).json(withLimits(p));
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict('Plan code already exists', { fields: { code: 'Already exists' } });
    throw e;
  }
});

platformRouter.patch('/plans/:id', requirePlatformRole('super_admin'), async (req, res) => {
  const id = idParam(req, 'id', 'Plan');
  const { limits, ...input } = parsePatch(planSchema.omit({ code: true }).partial(), req.body);
  if (input.includedModules) await assertModulesExist(input.includedModules);
  const { before, p } = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM subscription_plans WHERE id = ${id}::uuid FOR UPDATE`);
    const before = await tx.subscriptionPlan.findUnique({ where: { id } });
    if (!before) throw notFound('Plan');
    if (input.status === 'draft' && before.status !== 'draft') throw conflict('A plan that has been in use cannot be a draft again. Archive it instead.');
    const p = await tx.subscriptionPlan.update({
      where: { id },
      // Archived plans leave the website at once; their customers keep them.
      data: { ...input, ...(limits ? limitColumns(limits) : {}), ...(input.status && input.status !== 'active' ? { publishedAt: null } : {}) },
    });
    // A published plan has to stay one that may be published.
    if (p.publishedAt) assertPublishable(p);
    return { before, p };
  });
  const changes = diff(withLimits(before), withLimits(p), ['name', 'description', 'priceMonthlyMinor', 'priceAnnualMinor', 'setupFeeMinor', 'trialDays', 'includedModules', 'limits', 'features', 'selfService', 'status', 'publishedAt']);
  await platformAudit(req, { action: 'plan.updated', entity: 'plan', entityId: p.id, changes, summary: `Plan ${p.name} updated` });
  res.json(withLimits(p));
});

function assertPublishable(p: { name: string; status: string; selfService: boolean; features: Prisma.JsonValue }) {
  if (p.status !== 'active') throw conflict('Only an active plan can be published');
  if (!p.selfService) throw conflict(`${p.name} is arranged with the team, so it is not offered on the website`);
  const waiting = notForSale(p.features as FeatureValues);
  if (waiting.length) throw conflict(`${p.name} includes ${waiting.map((f) => featureDef(f).name).join(', ')}, which ${waiting.length === 1 ? 'is' : 'are'} not approved for sale yet`, { features: waiting });
}

/** Offers a plan to customers. The only way a plan becomes public; the name is typed so that it is not done by accident. */
platformRouter.post('/plans/:id/publish', requirePlatformRole('super_admin'), async (req, res) => {
  const id = idParam(req, 'id', 'Plan');
  const { confirmName } = parse(z.object({ confirmName: z.string().trim().max(60) }), req.body);
  const plan = await db().subscriptionPlan.findUnique({ where: { id } });
  if (!plan) throw notFound('Plan');
  if (confirmName !== plan.name) throw new AppError('VALIDATION_FAILED', `Type ${plan.name} to publish it`, { fields: { confirmName: 'Does not match' } });
  if (plan.publishedAt) throw conflict('This plan is already published');
  assertPublishable(plan);
  // Choosing a plan makes an invoice, so the seller on it has to be real first.
  const seller = config.isProd ? await sellerProblem() : undefined;
  if (seller) throw conflict(`${seller}. Correct them under Billing, Seller settings, then publish ${plan.name}.`);
  // Only what was checked above is published: an edit in between makes this find nothing.
  const [p] = await db().subscriptionPlan.updateManyAndReturn({ where: { id, updatedAt: plan.updatedAt }, data: { publishedAt: new Date() } });
  if (!p) throw conflict('The plan was changed just now. Check it and publish again.');
  await platformAudit(req, { action: 'plan.published', entity: 'plan', entityId: id, summary: `Plan ${p.name} published: customers can see and buy it` });
  res.json(withLimits(p));
});

platformRouter.post('/plans/:id/unpublish', requirePlatformRole('super_admin'), async (req, res) => {
  const id = idParam(req, 'id', 'Plan');
  const [p] = await db().subscriptionPlan.updateManyAndReturn({ where: { id, publishedAt: { not: null } }, data: { publishedAt: null } });
  if (!p) throw conflict('This plan is not published');
  await platformAudit(req, { action: 'plan.unpublished', entity: 'plan', entityId: id, summary: `Plan ${p.name} taken off sale; its customers keep it` });
  res.json(withLimits(p));
});

/** Gives a plan's present customers what was added to it since they started. It never lowers or removes anything. */
platformRouter.post('/plans/:id/apply-additions', requirePlatformRole('super_admin'), async (req, res) => {
  const id = idParam(req, 'id', 'Plan');
  const plan = await db().subscriptionPlan.findUnique({ where: { id } });
  if (!plan) throw notFound('Plan');
  const orgs = await withoutTenant('platform: customers of one plan', () => db().subscription.findMany({ where: { planId: id }, select: { organizationId: true } }));
  let changed = 0;
  for (const { organizationId } of orgs) {
    const did = await runWithTenant({ organizationId }, () => inTransaction(async (tx) => {
      await rawQuery(Prisma.sql`SELECT id FROM subscriptions WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`);
      const s = await tx.subscription.findFirst({ where: { planId: id } });
      if (!s) return false;
      const next = addedTo(s, plan);
      if (next) await tx.subscription.update({ where: { id: s.id }, data: next });
      // Modules the plan has gained can be switched on by the customer; what they bought or switched off stays as it is.
      const granted = await grantPlanModules(plan);
      return Boolean(next) || granted > 0;
    }));
    if (did) { changed++; await refreshLiveAccess(organizationId); }
  }
  await platformAudit(req, { action: 'plan.additions_applied', entity: 'plan', entityId: id, summary: `Additions to ${plan.name} given to ${changed} of ${orgs.length} customers` });
  res.json({ customers: orgs.length, changed });
});

// ---- module catalogue -------------------------------------------------------

platformRouter.get('/modules', async (_req, res) => {
  const defs = await db().moduleDefinition.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] });
  const counts = await withoutTenant('platform: activations per module', () =>
    db().moduleEntitlement.groupBy({ by: ['moduleId'], where: { status: 'activated' }, _count: { _all: true } }),
  );
  const by = new Map(counts.map((c) => [c.moduleId, c._count._all]));
  res.json({ items: defs.map((d) => ({ ...d, activeTenants: by.get(d.moduleId) ?? 0 })) });
});

platformRouter.patch('/modules/:moduleId', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(moduleDefinitionUpdateSchema, req.body);
  const d = await db().moduleDefinition.findUnique({ where: { moduleId: String(req.params.moduleId) } });
  if (!d) throw notFound('Module');
  if (getModule(d.moduleId)?.alwaysOn && input.lifecycle && input.lifecycle !== 'published') throw conflict('The core module cannot be unpublished');
  if (input.lifecycle === 'published' && !d.implemented) {
    throw conflict('This module is not implemented in the current release and cannot be published');
  }
  const after = await db().moduleDefinition.update({ where: { id: d.id }, data: input });
  await platformAudit(req, { action: 'module.definition_updated', entity: 'module', entityId: d.moduleId, changes: diff(d, after, ['lifecycle', 'priceMonthlyMinor', 'priceAnnualMinor']), summary: `${d.name} updated` });
  res.json(after);
});

// ---- audit ------------------------------------------------------------------

/** Cursor-paginated platform audit stream (UUIDv7 ids are time-ordered, so the id is a stable cursor). */
platformRouter.get('/audit-logs', requirePlatformRole('super_admin'), async (req, res) => {
  const q = parse(z.object({ before: z.string().regex(UUID_RE).optional(), limit: z.coerce.number().int().min(1).max(100).default(50), action: z.string().max(60).optional() }), req.query);
  const items = await db().platformAuditLog.findMany({
    where: { ...(q.before ? { id: { lt: q.before.toLowerCase() } } : {}), ...(q.action ? { action: { startsWith: q.action } } : {}) },
    orderBy: { id: 'desc' },
    take: q.limit + 1,
  });
  res.json({ items: items.slice(0, q.limit), nextBefore: items.length > q.limit ? items[q.limit - 1]!.id : null });
});

// ---- SaaS billing, marketplace orders, support access, dedicated deployments --------
platformRouter.use(platformOpsRouter);
// ---- add-ons, exceptions, usage and upgrade figures --------------------------------
platformRouter.use(catalogueRouter);
// ---- customer support: conversations, calls, enquiries -----------------------------
platformRouter.use(helpdeskRouter);
// ---- GST rules with their dates -----------------------------------------------------
platformRouter.use(gstRulesRouter);
