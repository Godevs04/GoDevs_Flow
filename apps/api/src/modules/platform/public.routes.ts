import { Router } from 'express';
import { getModule } from '@godevsflow/shared/modules';
import { db } from '../../db/client';
import { DEFAULT_PLAN_CODE } from '../core/onboarding.service';

/**
 * Session-less, read-only product information for the public homepage: the plans a visitor can start a trial on
 * and the modules on sale, with list prices as the platform admin published them. Nothing tenant-specific and no
 * draft or retired item is ever returned, so what the homepage shows is exactly what can be bought.
 */
export const publicRouter = Router();

publicRouter.get('/public/catalog', async (_req, res) => {
  const [plans, defs] = await Promise.all([
    db().subscriptionPlan.findMany({ where: { status: 'active' }, orderBy: { priceMonthlyMinor: 'asc' } }),
    db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
  ]);
  const modules = defs
    .filter((d) => {
      const code = getModule(d.moduleId);
      return code?.implemented && !code.alwaysOn;
    })
    .map((d) => ({
      moduleId: d.moduleId, name: d.name, description: d.description, category: d.category, industries: d.industries,
      dependencies: d.dependencies, priceMonthlyMinor: Number(d.priceMonthlyMinor), priceAnnualMinor: Number(d.priceAnnualMinor),
    }));
  const onSale = new Set(modules.map((m) => m.moduleId));
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    defaultPlan: DEFAULT_PLAN_CODE,
    plans: plans.map((p) => ({
      code: p.code, name: p.name, description: p.description,
      priceMonthlyMinor: Number(p.priceMonthlyMinor), priceAnnualMinor: Number(p.priceAnnualMinor), setupFeeMinor: Number(p.setupFeeMinor),
      trialDays: p.trialDays, usersLimit: p.usersLimit, branchesLimit: p.branchesLimit, warehousesLimit: p.warehousesLimit,
      // Only what a trial would actually switch on (unreleased modules are left out, as registration does).
      includedModules: p.includedModules.filter((m) => onSale.has(m)),
    })),
    modules,
  });
});
