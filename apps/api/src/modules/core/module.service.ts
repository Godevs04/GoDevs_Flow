import type { ClientSession, Types } from 'mongoose';
import { activeDependants, getModule, missingDependencies } from '@godevsflow/shared/modules';
import { AppError, conflict, notFound } from '../../lib/errors';
import { subscriptionStanding } from '../../lib/subscription';
import { ModuleDefinition, ModuleEntitlement, Subscription } from '../../models';

/** All functions here must run inside the organisation's tenant context. */

export async function listModulesForTenant() {
  const [defs, ents] = await Promise.all([
    ModuleDefinition.find({ lifecycle: 'published' }).sort({ category: 1, name: 1 }).lean(),
    ModuleEntitlement.find({}).lean(),
  ]);
  const byId = new Map(ents.map((e) => [e.moduleId, e]));
  const active = ents.filter((e) => e.status === 'activated').map((e) => e.moduleId);
  return defs
    .filter((d) => !getModule(d.moduleId)?.alwaysOn)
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

export async function activateModule(moduleId: string, actorId: Types.ObjectId | undefined, session?: ClientSession) {
  const def = await ModuleDefinition.findOne({ moduleId }).session(session ?? null).lean();
  const code = getModule(moduleId);
  if (!def || !code || def.lifecycle !== 'published' || !code.implemented) throw notFound('Module');
  if (code.alwaysOn) throw conflict('This module is always on');

  const sub = await Subscription.findOne({}).session(session ?? null).lean();
  if (subscriptionStanding(sub) === 'lapsed') {
    throw new AppError('SUBSCRIPTION_INACTIVE', 'Renew your subscription before activating modules');
  }
  const ent = await ModuleEntitlement.findOne({ moduleId }).session(session ?? null);
  if (!ent) throw new AppError('FORBIDDEN', 'This module is not included in your plan. Purchase it from the marketplace.', { moduleId });
  if (ent.status === 'suspended') throw new AppError('FORBIDDEN', 'This module is suspended by TeamGoDevs for your organisation');
  if (ent.status === 'activated') return ent;

  const active = (await ModuleEntitlement.find({ status: 'activated' }, { moduleId: 1 }).session(session ?? null).lean()).map((e) => e.moduleId);
  const missing = missingDependencies(moduleId, active);
  if (missing.length) {
    throw conflict(`Activate ${missing.join(', ')} first`, { missingDependencies: missing });
  }
  ent.status = 'activated';
  ent.activatedAt = new Date();
  ent.activatedBy = actorId;
  ent.deactivatedAt = undefined;
  await ent.save({ session });
  return ent;
}

/** Deactivation never deletes data; it only hides routes and navigation. */
export async function deactivateModule(moduleId: string, session?: ClientSession) {
  const ent = await ModuleEntitlement.findOne({ moduleId }).session(session ?? null);
  if (!ent || ent.status !== 'activated') throw conflict('Module is not active');
  const active = (await ModuleEntitlement.find({ status: 'activated' }, { moduleId: 1 }).session(session ?? null).lean()).map((e) => e.moduleId);
  const dependants = activeDependants(moduleId, active);
  if (dependants.length) throw conflict(`Deactivate ${dependants.join(', ')} first`, { dependants });
  ent.status = 'deactivated';
  ent.deactivatedAt = new Date();
  await ent.save({ session });
  return ent;
}
