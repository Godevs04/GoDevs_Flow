import { INDUSTRY_PACKS_READY } from '@godevsflow/shared/billing';
import { activeDependants, getModule, missingDependencies } from '@godevsflow/shared/modules';
import { db } from '../../db/client';
import { AppError, conflict, notFound } from '../../lib/errors';
import { subscriptionStanding } from '../../lib/subscription';
import { holdPlan } from './limits';

/** All functions here must run inside the organisation's tenant context. */

export async function listModulesForTenant() {
  const [defs, ents] = await Promise.all([
    db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    db().moduleEntitlement.findMany(),
  ]);
  const byId = new Map(ents.map((e) => [e.moduleId, e]));
  const active = ents.filter((e) => e.status === 'activated').map((e) => e.moduleId);
  return defs
    // A pack of another trade is shown only to a business that has it, until packs are sold.
    .filter((d) => !getModule(d.moduleId)?.alwaysOn && (INDUSTRY_PACKS_READY || d.category !== 'industry' || byId.has(d.moduleId)))
    .map((d) => {
      const e = byId.get(d.moduleId);
      return {
        moduleId: d.moduleId,
        name: d.name,
        description: d.description,
        category: d.category,
        version: d.version,
        dependencies: d.dependencies,
        priceMonthlyMinor: d.priceMonthlyMinor,
        entitlement: e ? { status: e.status, source: e.source, activatedAt: e.activatedAt } : null,
        missingDependencies: missingDependencies(d.moduleId, active),
      };
    });
}

async function activeModuleIds() {
  return (await db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } })).map((e) => e.moduleId);
}

/** Call inside inTransaction when it must be atomic with other writes. */
export async function activateModule(moduleId: string, actorId: string | undefined) {
  const def = await db().moduleDefinition.findUnique({ where: { moduleId } });
  const code = getModule(moduleId);
  if (!def || !code || def.lifecycle !== 'published' || !code.implemented) throw notFound('Module');
  if (code.alwaysOn) throw conflict('This module is always on');

  await holdPlan();
  const sub = await db().subscription.findFirst();
  if (subscriptionStanding(sub) === 'lapsed') throw new AppError('SUBSCRIPTION_INACTIVE', 'Renew your subscription before activating modules');
  const ent = await db().moduleEntitlement.findFirst({ where: { moduleId } });
  if (!ent) throw new AppError('FORBIDDEN', 'This module is not included in your plan. Purchase it from the marketplace.', { moduleId });
  if (ent.status === 'suspended') throw new AppError('FORBIDDEN', 'This module is suspended by TeamGoDevs for your organisation');
  if (ent.status === 'activated') return ent;

  const missing = missingDependencies(moduleId, await activeModuleIds());
  if (missing.length) throw conflict(`Activate ${missing.join(', ')} first`, { missingDependencies: missing });
  return db().moduleEntitlement.update({ where: { id: ent.id }, data: { status: 'activated', activatedAt: new Date(), activatedBy: actorId ?? null, deactivatedAt: null } });
}

/** Deactivation never deletes data; it only hides routes and navigation. */
export async function deactivateModule(moduleId: string) {
  const ent = await db().moduleEntitlement.findFirst({ where: { moduleId } });
  if (!ent || ent.status !== 'activated') throw conflict('Module is not active');
  const dependants = activeDependants(moduleId, await activeModuleIds());
  if (dependants.length) throw conflict(`Deactivate ${dependants.join(', ')} first`, { dependants });
  return db().moduleEntitlement.update({ where: { id: ent.id }, data: { status: 'deactivated', deactivatedAt: new Date() } });
}
