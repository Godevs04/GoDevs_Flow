/**
 * Public homepage data and plan choice at sign-up: only active plans and released modules are shown, the
 * catalogue needs no session, and a visitor who picks a plan on the homepage starts the trial on that plan.
 */
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { api, auth, PASSWORD, useDatabase } from './helpers';

useDatabase();

async function setupCatalogue() {
  await db().moduleDefinition.updateMany({ where: { moduleId: { in: ['inventory', 'pos', 'restaurant'] } }, data: { lifecycle: 'published', priceMonthlyMinor: 49_900, priceAnnualMinor: 499_000 } });
  await db().moduleDefinition.updateMany({ where: { moduleId: 'payroll' }, data: { lifecycle: 'retired', priceMonthlyMinor: 39_900 } });
  await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14, includedModules: ['inventory', 'pos', 'payroll'], usersLimit: 3, branchesLimit: 1, warehousesLimit: 2 } });
  await db().subscriptionPlan.create({ data: { code: 'legacy', name: 'Legacy', priceMonthlyMinor: 50_000, priceAnnualMinor: 500_000, status: 'archived' } });
}

describe('public catalogue', () => {
  it('lists active plans and released modules without a session, and never drafts, retired modules or the core', async () => {
    await setupCatalogue();
    const r = await api().get('/api/v1/public/catalog');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toContain('max-age');
    expect(r.body.defaultPlan).toBe('growth');
    // cheapest first; archived plans are hidden
    expect(r.body.plans.map((p: { code: string }) => p.code)).toEqual(['starter', 'growth']);
    const starter = r.body.plans[0];
    expect(starter).toMatchObject({ name: 'Starter', priceMonthlyMinor: 99_900, trialDays: 14, usersLimit: 3 });
    // a retired module in a plan is not advertised as included
    expect(starter.includedModules.sort()).toEqual(['inventory', 'pos']);
    const ids = r.body.modules.map((m: { moduleId: string }) => m.moduleId).sort();
    // industry packs are not advertised until they are ready, even when published for existing customers
    expect(ids).toEqual(['inventory', 'pos']);
    expect(JSON.stringify(r.body)).not.toMatch(/organizationId|passwordHash/);
  });

  it('starts the trial on the plan chosen on the homepage, and refuses a plan that is not on offer', async () => {
    const body = (planCode?: string) => ({
      ...(planCode ? { planCode } : {}),
      organization: { name: `Plan pick ${Math.random().toString(36).slice(2, 6)}`, industry: 'restaurant' },
      owner: { name: 'Owner', email: `pick-${Math.random().toString(36).slice(2, 8)}@example.test`, password: PASSWORD },
    });
    const ok = await api().post('/api/v1/auth/register').send(body('starter'));
    expect(ok.status).toBe(201);
    expect(ok.body.session.subscription).toMatchObject({ planCode: 'starter', status: 'trialing' });
    const billing = await api().get('/api/v1/billing/overview').set(auth(ok.body.accessToken));
    expect(billing.status).toBe(200);

    const archived = await api().post('/api/v1/auth/register').send(body('legacy'));
    expect(archived.status).toBe(422);
    expect(archived.body.error.details.fields.planCode).toBeTruthy();
    expect((await api().post('/api/v1/auth/register').send(body('no such plan!'))).status).toBe(422);

    const fallback = await api().post('/api/v1/auth/register').send(body());
    expect(fallback.body.session.subscription.planCode).toBe('growth');
  });
});
