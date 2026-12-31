import { Router } from 'express';
import { z } from 'zod';
import { experienceFor, mayChoose, setupChangeSchema } from '@godevsflow/shared/industry';
import { INDUSTRIES } from '@godevsflow/shared/modules';
import { evaluate, SYSTEM_ROLES } from '@godevsflow/shared/permissions';
import { db, inTransaction } from '../../db/client';
import { audit } from '../../lib/audit';
import { parse } from '../../lib/http';
import { UUID_RE } from '../../lib/z';
import { AppError } from '../../lib/errors';
import { requireAnyPermission, requireOwner, requirePermission } from '../../middleware/auth';
import { refreshLiveAccess } from '../../realtime';
import { getBillingSettings } from '../platform/billing.service';
import { applyExperience, applyRoles, setupGuide, setupReview } from './experience.service';
import { changeIndustry, changeRule, industryHistory, previewIndustryChange } from './industry-change.service';
import { changeAnswers, setupAnswers } from './setup-answers.service';
import { assertCanGrant } from './users.routes';
import { activateModule, deactivateModule, listModulesForTenant } from './module.service';

export const adminRouter = Router();

adminRouter.get('/modules', requirePermission('core.module.view'), async (_req, res) => {
  res.json({ items: await listModulesForTenant() });
});

adminRouter.post('/modules/:moduleId/activate', requirePermission('core.module.configure'), async (req, res) => {
  const moduleId = String(req.params.moduleId);
  const ent = await inTransaction(async () => {
    const e = await activateModule(moduleId, req.auth!.userId);
    await audit(req, { action: 'module.activated', entity: 'module', entityId: moduleId, summary: `Module ${moduleId} activated` });
    return e;
  });
  res.json(ent);
});

adminRouter.post('/modules/:moduleId/deactivate', requirePermission('core.module.configure'), async (req, res) => {
  const moduleId = String(req.params.moduleId);
  const ent = await inTransaction(async () => {
    const e = await deactivateModule(moduleId);
    await audit(req, { action: 'module.deactivated', entity: 'module', entityId: moduleId, summary: `Module ${moduleId} deactivated (data retained)` });
    return e;
  });
  res.json(ent);
});

adminRouter.get('/subscription', requirePermission('core.subscription.view'), async (req, res) => {
  const sub = await db().subscription.findFirst();
  const p = sub ? await db().subscriptionPlan.findUnique({ where: { id: sub.planId } }) : null;
  const limits = (x: { usersLimit: number | null; branchesLimit: number | null; warehousesLimit: number | null }) => ({ users: x.usersLimit, branches: x.branchesLimit, warehouses: x.warehousesLimit });
  res.json({
    subscription: sub ? { ...sub, limits: limits(sub) } : null,
    plan: p ? { id: p.id, name: p.name, code: p.code, priceMonthlyMinor: p.priceMonthlyMinor, priceAnnualMinor: p.priceAnnualMinor, limits: limits(p) } : null,
    standing: req.auth!.standing,
  });
});

const auditQuery = z.object({
  before: z.string().regex(UUID_RE).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.string().trim().max(60).optional(),
  q: z.string().trim().max(100).optional(),
});

/** Cursor-paginated audit stream (UUIDv7 ids are time-ordered, so the id is a stable cursor). */
adminRouter.get('/audit-logs', requirePermission('core.audit.view'), async (req, res) => {
  const { before, limit, action, q } = parse(auditQuery, req.query);
  const items = await db().auditLog.findMany({
    where: {
      ...(before ? { id: { lt: before } } : {}),
      ...(action ? { action: { startsWith: action } } : {}),
      ...(q ? { OR: [{ summary: { contains: q, mode: 'insensitive' } }, { actorName: { contains: q, mode: 'insensitive' } }] } : {}),
    },
    orderBy: { id: 'desc' },
    take: limit + 1,
  });
  const hasMore = items.length > limit;
  res.json({ items: items.slice(0, limit), nextBefore: hasMore ? items[limit - 1]!.id : null });
});

// ---- setting a business up for its trade

adminRouter.get('/setup/guide', requireAnyPermission(['core.organization.configure', 'core.user.create', 'catalog.product.create', 'purchasing.receipt.create', 'pos.sale.create']), async (req, res) => {
  res.json(await setupGuide(req.auth!));
});

/** What applying the setup would add. Writes nothing. */
adminRouter.get('/setup/industry', requirePermission('core.module.configure'), async (_req, res) => {
  res.json(await setupReview());
});

/**
 * Applies the trade's setup to a business that signed up before it existed, or adds what a newer version brings: modules, starting
 * categories and missing built-in roles. An existing role is changed only when it is named here, and then only gains permissions.
 */
adminRouter.post('/setup/industry', requirePermission('core.module.configure'), async (req, res) => {
  const { updateRoles } = parse(z.object({ updateRoles: z.array(z.string().max(60)).max(60).default([]) }), req.body ?? {});
  const mayRoles = evaluate(req.auth!, 'core.role.manage').allowed;
  if (updateRoles.length && !mayRoles) throw new AppError('FORBIDDEN', 'You cannot change roles', { permission: 'core.role.manage' });
  const r = await inTransaction(async () => {
    const review = await setupReview();
    if (mayRoles) assertCanGrant(req, [...review.roles.missing.filter((m) => m.key !== 'owner').flatMap((m) => SYSTEM_ROLES.find((x) => x.key === m.key)!.permissions), ...review.roles.behind.filter((b) => updateRoles.includes(b.key)).flatMap((b) => b.adds)]);
    const applied = await applyExperience(req.auth!.userId);
    if (!applied && !review.roles.missing.length && !updateRoles.length) throw new AppError('INVALID_STATE', 'There is no ready-made setup for this kind of business yet');
    const roles = mayRoles ? await applyRoles(updateRoles) : { added: [], updated: [] };
    const base = applied ?? { key: null, version: 0, activated: [] as string[], changed: false };
    return { ...base, changed: base.changed || Boolean(roles.added.length || roles.updated.length), roles };
  });
  if (r.changed) {
    const did = [r.activated.length ? `${r.activated.join(', ')} switched on` : '', r.roles.added.length ? `roles added: ${r.roles.added.join(', ')}` : '', ...r.roles.updated.map((u) => `${u.name} may now also ${u.adds.join(', ')}`)].filter(Boolean).join('; ');
    await audit(req, { action: 'setup.industry_applied', entity: 'organization', entityId: req.auth!.organizationId, summary: `Setup${r.key ? ` for ${r.key}` : ''} applied${did ? `: ${did}` : ''}`.slice(0, 1000) });
    await refreshLiveAccess(req.auth!.organizationId);
  }
  res.json(r);
});

// ---- the questions of sign-up, answered again

adminRouter.get('/setup/answers', requirePermission('core.organization.configure'), async (req, res) => {
  res.json({ items: await setupAnswers(req.auth!) });
});

/** Changes only the answers that are sent, all or none. Nothing a business has recorded is removed. */
adminRouter.patch('/setup/answers', requirePermission('core.organization.configure'), async (req, res) => {
  const { items, changed } = await changeAnswers(req.auth!, parse(setupChangeSchema, req.body));
  if (changed.length) {
    await audit(req, { action: 'setup.answers_changed', entity: 'organization', entityId: req.auth!.organizationId, summary: `Answers about the business changed. ${changed.map((c) => c.text).join('; ')}`.slice(0, 1000), changes: Object.fromEntries(changed.map((c) => [c.key, { from: c.from, to: c.to }])) });
    await refreshLiveAccess(req.auth!.organizationId);
  }
  res.json({ items });
});

// ---- moving to another trade: the owner only, after seeing what changes

const industryBody = z.object({ industry: z.enum(INDUSTRIES) });

adminRouter.get('/setup/industry/change', requireOwner('core.organization.configure'), async (_req, res) => {
  const [rule, history, { openIndustries }] = await Promise.all([changeRule(), industryHistory(), getBillingSettings()]);
  res.json({ rule, history, choices: INDUSTRIES.filter((key) => mayChoose(key, openIndustries)).map((key) => ({ key, name: experienceFor(key)?.name ?? null, about: experienceFor(key)?.about ?? null, ready: Boolean(experienceFor(key)) })) });
});

adminRouter.post('/setup/industry/preview', requireOwner('core.organization.configure'), async (req, res) => {
  res.json(await previewIndustryChange(parse(industryBody, req.body).industry));
});

adminRouter.post('/setup/industry/change', requireOwner('core.organization.configure'), async (req, res) => {
  const input = parse(industryBody.extend({ from: z.string().max(40), confirm: z.literal(true, { error: 'Confirm that you have read what changes' }) }), req.body);
  const r = await changeIndustry({ userId: req.auth!.userId, userName: req.auth!.userName }, { from: input.from, to: input.industry });
  await audit(req, { action: 'organization.industry_changed', entity: 'organization', entityId: req.auth!.organizationId, summary: `Kind of business changed from ${r.from} to ${r.name}`, changes: { industry: { from: input.from, to: input.industry }, modulesOn: r.modulesOn, modulesOff: r.modulesOff } });
  await refreshLiveAccess(req.auth!.organizationId);
  res.json(r);
});
