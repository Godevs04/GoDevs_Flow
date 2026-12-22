import { Router } from 'express';
import { z } from 'zod';
import { db, inTransaction } from '../../db/client';
import { audit } from '../../lib/audit';
import { parse } from '../../lib/http';
import { UUID_RE } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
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
