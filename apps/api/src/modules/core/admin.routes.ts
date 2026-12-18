import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { escapeRegex, inTransaction, parse } from '../../lib/http';
import { requirePermission } from '../../middleware/auth';
import { AuditLog, Subscription, SubscriptionPlan } from '../../models';
import { activateModule, deactivateModule, listModulesForTenant } from './module.service';

export const adminRouter = Router();

adminRouter.get('/modules', requirePermission('core.module.view'), async (_req, res) => {
  res.json({ items: await listModulesForTenant() });
});

adminRouter.post('/modules/:moduleId/activate', requirePermission('core.module.configure'), async (req, res) => {
  const moduleId = String(req.params.moduleId);
  const ent = await inTransaction(async (session) => {
    const e = await activateModule(moduleId, req.auth!.userId, session);
    await audit(req, { action: 'module.activated', entity: 'module', entityId: moduleId, summary: `Module ${moduleId} activated` }, session);
    return e;
  });
  res.json(ent);
});

adminRouter.post('/modules/:moduleId/deactivate', requirePermission('core.module.configure'), async (req, res) => {
  const moduleId = String(req.params.moduleId);
  const ent = await inTransaction(async (session) => {
    const e = await deactivateModule(moduleId, session);
    await audit(req, { action: 'module.deactivated', entity: 'module', entityId: moduleId, summary: `Module ${moduleId} deactivated (data retained)` }, session);
    return e;
  });
  res.json(ent);
});

adminRouter.get('/subscription', requirePermission('core.subscription.view'), async (req, res) => {
  const sub = await Subscription.findOne({}).lean();
  const plan = sub ? await SubscriptionPlan.findById(sub.planId, { name: 1, code: 1, priceMonthlyMinor: 1, priceAnnualMinor: 1, limits: 1 }).lean() : null;
  res.json({ subscription: sub, plan, standing: req.auth!.standing });
});

const auditQuery = z.object({
  before: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.string().trim().max(60).optional(),
  q: z.string().trim().max(100).optional(),
});

/** Cursor-paginated audit stream (ObjectId cursor: stable even when timestamps collide). */
adminRouter.get('/audit-logs', requirePermission('core.audit.view'), async (req, res) => {
  const { before, limit, action, q } = parse(auditQuery, req.query);
  const filter: Record<string, unknown> = {};
  if (before) filter._id = { $lt: new Types.ObjectId(before) };
  if (action) filter.action = new RegExp(`^${escapeRegex(action)}`);
  if (q) filter.$or = [{ summary: new RegExp(escapeRegex(q), 'i') }, { actorName: new RegExp(escapeRegex(q), 'i') }];
  const items = await AuditLog.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
  const hasMore = items.length > limit;
  res.json({ items: items.slice(0, limit), nextBefore: hasMore ? items[limit - 1]!._id : null });
});
