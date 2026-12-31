import { Router } from 'express';
import { experienceFor, mayChoose } from '@godevsflow/shared/industry';
import { getModule, INDUSTRIES } from '@godevsflow/shared/modules';
import { INDUSTRY_PACKS_READY } from '@godevsflow/shared/billing';
import { FEATURE_IDS, featureDef, type FeatureValues } from '@godevsflow/shared/entitlements';
import { db } from '../../db/client';
import { DEFAULT_PLAN_CODE } from '../core/onboarding.service';
import { getBillingSettings, gstRateOf } from './billing.service';
import { FOR_SALE } from './plans';

/**
 * Session-less, read-only product information for the public homepage: the plans a visitor can start a trial on
 * and the modules on sale, with list prices as the platform admin published them. Nothing tenant-specific and no
 * draft or retired item is ever returned, nor a plan or industry pack that is not ready to be sold, so what the homepage shows is exactly what can be bought.
 */
export const publicRouter = Router();

publicRouter.get('/public/catalog', async (_req, res) => {
  const [plans, defs, seller] = await Promise.all([
    db().subscriptionPlan.findMany({ where: FOR_SALE, orderBy: { priceMonthlyMinor: 'asc' } }),
    db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    getBillingSettings(),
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
  const packs = INDUSTRY_PACKS_READY ? modules : modules.filter((m) => m.category !== 'industry');
  const onSale = new Set(packs.map((m) => m.moduleId));
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    defaultPlan: DEFAULT_PLAN_CODE,
    // Whether GST comes on top of the prices, in basis points.
    gstRate: gstRateOf(seller),
    plans: plans.map((p) => ({
      code: p.code, name: p.name, description: p.description,
      priceMonthlyMinor: Number(p.priceMonthlyMinor), priceAnnualMinor: Number(p.priceAnnualMinor), setupFeeMinor: Number(p.setupFeeMinor),
      trialDays: p.trialDays, usersLimit: p.usersLimit, branchesLimit: p.branchesLimit, warehousesLimit: p.warehousesLimit,
      // Only what works and may be sold; nothing planned is ever listed.
      features: FEATURE_IDS.filter((id) => featureDef(id).kind === 'switch' && featureDef(id).state === 'available' && (p.features as FeatureValues)[id] === true).map((id) => ({ id, name: featureDef(id).name, benefit: featureDef(id).benefit })),
      // Only what a trial would actually switch on (unreleased modules are left out, as registration does).
      includedModules: p.includedModules.filter((m) => onSale.has(m)),
      /** Whether the dealer functions can be switched on, so that sign-up asks about dealers only then. */
      dealers: p.includedModules.includes('wholesale') && modules.some((m) => m.moduleId === 'wholesale'),
    })),
    modules: packs,
    /** Kinds of business that can sign up now. */
    industries: INDUSTRIES.filter((i) => mayChoose(i, seller.openIndustries)).map((key) => ({ key, name: experienceFor(key)?.name ?? null, about: experienceFor(key)?.about ?? null })),
  });
});
