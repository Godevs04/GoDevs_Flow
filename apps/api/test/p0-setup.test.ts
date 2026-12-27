/** The production setup command: an empty database becomes usable, running it again changes nothing, and nothing has a default. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { withoutTenant } from '../src/lib/tenant-context';
import { runSetup, setupState } from '../src/modules/platform/setup.service';
import { api, auth, platformSignIn, registerOrg, useDatabase } from './helpers';

useDatabase();

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const example = (): Json => JSON.parse(readFileSync(new URL('../setup/catalogue.example.json', import.meta.url), 'utf8'));
/** The example with test values in place of what the owner has to decide. */
function filled(): Json {
  const c = example();
  for (const x of [...c.plans, ...Object.values<Json>(c.modules)]) Object.assign(x, { priceMonthlyMinor: 100, priceAnnualMinor: 1000 });
  for (const p of c.plans) p.limits = { users: 3, branches: 2, warehouses: 2 };
  return c;
}
const admin = { email: 'Owner@Example.test', name: 'First Admin', password: 'quiet-river-stone-7' };
const snapshot = async () => JSON.stringify([
  await db().platformUser.findMany({ orderBy: { id: 'asc' } }), await db().subscriptionPlan.findMany({ orderBy: { code: 'asc' } }),
  await db().moduleDefinition.findMany({ orderBy: { moduleId: 'asc' }, omit: { updatedAt: true } }),
], (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v));

beforeEach(async () => {
  await withoutTenant('test: start from an empty platform', async () => {
    await db().subscription.deleteMany();
    await db().subscriptionPlan.deleteMany();
    await db().platformUser.deleteMany();
    await db().moduleDefinition.updateMany({ data: { lifecycle: 'draft', priceMonthlyMinor: 0, priceAnnualMinor: 0 } });
  });
});

describe('production setup', () => {
  it('makes an empty database usable: the administrator signs in and a business can register and bill', async () => {
    expect(await runSetup({ admin, catalogue: filled(), publish: true })).toEqual({ adminCreated: true, catalogueCreated: true });
    const token = await platformSignIn('owner@example.test', admin.password);
    expect((await api().get('/api/v1/platform/overview').set(auth(token))).status).toBe(200);
    const o = await registerOrg({ industry: 'supermarket' });
    for (const m of ['catalog', 'crm', 'inventory', 'accounting', 'pos', 'purchasing']) {
      const r = await api().post(`/api/v1/modules/${m}/activate`).set(auth(o.token)).send({});
      if (r.status >= 300 && r.body.error?.code !== 'CONFLICT') throw new Error(`${m}: ${r.status} ${JSON.stringify(r.body)}`);
    }
    expect((await api().get('/api/v1/registers').set(auth(o.token))).status).toBe(200);
    expect((await db().moduleDefinition.findUnique({ where: { moduleId: 'hotel' } }))!.lifecycle).toBe('draft');
  });

  it('keeps the new plans hidden until someone publishes them', async () => {
    await runSetup({ admin, catalogue: filled() });
    expect((await api().get('/api/v1/public/catalog')).body.plans).toEqual([]);
    await expect(registerOrg()).rejects.toThrow(/register failed/);
    const starter = (await db().subscriptionPlan.findUnique({ where: { code: 'starter' } }))!;
    expect(starter.features).not.toHaveProperty(['mobile.access']);
  });

  it('changes nothing when run again, even with other values', async () => {
    await runSetup({ admin, catalogue: filled() });
    await db().subscriptionPlan.update({ where: { code: 'starter' }, data: { priceMonthlyMinor: 777 } });
    await db().moduleDefinition.update({ where: { moduleId: 'hrm' }, data: { lifecycle: 'retired' } });
    const before = await snapshot();
    const other = filled();
    other.plans[0].name = 'Renamed';
    expect(await runSetup({ admin: { ...admin, email: 'second@example.test' }, catalogue: other })).toEqual({ adminCreated: false, catalogueCreated: false });
    expect(await runSetup({})).toEqual({ adminCreated: false, catalogueCreated: false });
    expect(await snapshot()).toBe(before);
  });

  it('creates one administrator and one set of plans when two people run it at once', async () => {
    const both = await Promise.all([runSetup({ admin, catalogue: filled() }), runSetup({ admin: { ...admin, email: 'other@example.test' }, catalogue: filled() })]);
    expect(both.filter((r) => r.adminCreated)).toHaveLength(1);
    expect(await db().platformUser.count()).toBe(1);
    expect(await db().subscriptionPlan.count()).toBe(3);
  });

  it('has no default password or price, and leaves nothing half done', async () => {
    await expect(runSetup({ catalogue: filled() })).rejects.toThrow(/no administrator/);
    await expect(runSetup({ admin })).rejects.toThrow(/no plans/);
    await expect(runSetup({ admin, catalogue: example() })).rejects.toThrow(/Set a price/);
    for (const password of ['short-1', 'GoDevs-demo-2026', 'onlyletterslong', 'owner-river-stone-7']) await expect(runSetup({ admin: { ...admin, password }, catalogue: filled() })).rejects.toThrow(/password/i);
    expect(await setupState()).toEqual({ needsAdmin: true, needsCatalogue: true });
  });

  it('refuses plans that could not work or are not ready for sale', async () => {
    const withPlan = (fn: (c: Json) => void) => { const c = filled(); fn(c); return runSetup({ admin, catalogue: c }); };
    await expect(withPlan((c) => { c.plans[0].includedModules = ['catalog', 'crm', 'pos']; })).rejects.toThrow(/"pos" does not work without "inventory"/);
    await expect(withPlan((c) => { c.plans.push({ ...c.plans[1], code: 'enterprise', name: 'Enterprise' }); })).rejects.toThrow(/Only starter, growth and professional/);
    await expect(withPlan((c) => { c.plans.pop(); })).rejects.toThrow(/"professional" plan/);
    await expect(withPlan((c) => { delete c.modules.pos; })).rejects.toThrow(/not listed under modules/);
    expect(await db().subscriptionPlan.count()).toBe(0);
  });
});
