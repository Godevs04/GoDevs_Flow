/** Changing the kind of business, and applying a setup to a business that already runs. */
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '@godevsflow/shared/permissions';
import { db, Prisma } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, createPlatformUser, login, openingStock, PASSWORD, product, roleId, testDb, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const ok = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };

beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14, includedModules: ['catalog', 'inventory', 'crm', 'pos'], usersLimit: 10 } });
});
beforeEach(() => db().platformBillingSettings.upsert({ where: { key: 'default' }, update: { industryChangeMonths: 12, industryChangeExtra: 'granted' }, create: { key: 'default' } }));

async function shop(industry: string) {
  const email = `o-${randomUUID().slice(0, 8)}@example.test`;
  const r = await api().post(`${V}/auth/register`).send({ planCode: 'starter', organization: { name: `Shop ${industry}`, industry, city: 'Salem', state: 'Tamil Nadu' }, owner: { name: 'Owner', email, password: PASSWORD } });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const token = r.body.accessToken as string;
  return { token, orgId: r.body.session.organization.id as string, branchId: (await get(token, '/branches')).body.items[0].id as string, warehouseId: (await get(token, '/warehouses')).body.items[0].id as string };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const inside = <T>(s: Shop, fn: () => Promise<T>) => runWithTenant({ organizationId: s.orgId }, fn);
const paid = (s: Shop) => inside(s, () => db().subscription.updateMany({ data: { status: 'active', trialEndsAt: null, currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } }));
const change = (s: Shop, from: string, industry: string, extra: object = {}) => post(s.token, '/setup/industry/change', { from, industry, confirm: true, ...extra });
const modules = async (s: Shop) => (await get(s.token, '/auth/me')).body.activeModules as string[];
async function staff(s: Shop, key: string) {
  const email = `s-${randomUUID().slice(0, 8)}@example.test`;
  await ok(post(s.token, '/users', { name: key, email, password: PASSWORD, roleIds: [await roleId(s.token, key)], branchAccess: { all: true, branchIds: [] } }));
  return login(email);
}
const plain = (v: unknown): Json => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x)));
const records = (s: Shop) => inside(s, async () => plain({
  bills: await db().salesInvoice.findMany({ select: { id: true, number: true, totalMinor: true, status: true, updatedAt: true }, orderBy: { id: 'asc' } }),
  moves: await db().stockMovement.count(), journals: await db().journalLine.findMany({ select: { id: true, debitMinor: true, creditMinor: true }, orderBy: { id: 'asc' } }),
  items: await db().product.count(), alterations: await db().alteration.count(), categories: await db().category.count(),
}));

describe('changing the kind of business', () => {
  it('shows first what changes, then changes only the setup and no record', async () => {
    const s = await shop('boutique');
    const p = await product(s.token, { name: 'Kurti', salePriceMinor: 100_000 });
    await openingStock(s.token, s.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 50_000 }]);
    await ok(post(s.token, '/sales', { branchId: s.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 1_000_000 }] }));
    const before = await records(s);
    const preview = await ok(post(s.token, '/setup/industry/preview', { industry: 'electronics' }));
    expect(preview).toMatchObject({ canChange: true, blockers: [], rule: { allowed: true, basis: 'trial' }, records: { bills: 1, items: 1 } });
    expect(preview.modulesOff.map((m: Json) => m.id)).toEqual(['retail']);
    expect(preview.modulesOn.map((m: Json) => m.id).sort()).toEqual(['electronics', 'services']);
    expect(await modules(s)).toContain('retail');

    const r = await ok(change(s, 'boutique', 'electronics'));
    expect(r.modulesOff).toEqual(['retail']);
    expect([...r.modulesOn].sort()).toEqual(['electronics', 'services']);
    const now = await modules(s);
    expect(now).toEqual(expect.arrayContaining(['electronics', 'services', 'purchasing']));
    expect(now).not.toContain('retail');
    expect((await get(s.token, '/setup/guide')).body.industry.key).toBe('electronics');
    expect(await records(s)).toEqual(before);

    // Back again: the old module returns with everything in it.
    await ok(change(s, 'electronics', 'boutique'));
    expect(await modules(s)).toContain('retail');
    expect(await records(s)).toEqual(before);
    expect((await get(s.token, '/setup/industry/change')).body.history).toHaveLength(2);
  });

  it('needs confirmation, the current kind, and the owner', async () => {
    const s = await shop('boutique');
    expect((await change(s, 'boutique', 'electronics', { confirm: false })).status).toBe(422);
    expect((await change(s, 'supermarket', 'electronics')).status).toBe(409);
    expect((await change(s, 'boutique', 'boutique')).status).toBe(422);
    const manager = await staff(s, 'org_admin');
    for (const r of [await get(manager, '/setup/industry/change'), await post(manager, '/setup/industry/preview', { industry: 'electronics' }), await post(manager, '/setup/industry/change', { from: 'boutique', industry: 'electronics', confirm: true })]) expect(r.status).toBe(403);
    expect(await modules(s)).toContain('retail');
  });

  it('waits for open work in a module that would be hidden', async () => {
    const s = await shop('electronics');
    const c = await ok(post(s.token, '/customers', { name: 'Senthil' }));
    const j = await ok(post(s.token, '/jobs', { branchId: s.branchId, customerId: c.id, asset: { kind: 'Phone', brand: 'Acme', model: 'A1' }, complaint: 'Screen' }));
    const preview = await ok(post(s.token, '/setup/industry/preview', { industry: 'supermarket' }));
    expect(preview.canChange).toBe(false);
    expect(preview.blockers).toEqual([expect.objectContaining({ count: 1, message: 'job cards not delivered' })]);
    expect((await change(s, 'electronics', 'supermarket')).status).toBe(409);
    await ok(post(s.token, `/jobs/${j.id}/status`, { status: 'cancelled', note: 'Not needed' }));
    await ok(change(s, 'electronics', 'supermarket'));
    expect(await inside(s, () => db().jobCard.count())).toBe(1);
  });

  it('keeps a module that was bought, and never brings back one that TeamGoDevs suspended', async () => {
    const s = await shop('electronics');
    await inside(s, () => db().moduleEntitlement.updateMany({ where: { moduleId: 'services' }, data: { source: 'addon' } }));
    await inside(s, () => db().moduleEntitlement.updateMany({ where: { moduleId: 'electronics' }, data: { status: 'suspended' } }));
    await ok(change(s, 'electronics', 'supermarket'));
    expect(await modules(s)).toContain('services');
    expect((await change(s, 'supermarket', 'electronics')).status).toBe(409);
    expect(await modules(s)).not.toContain('electronics');
  });

  it('after the trial is free once in the period, then follows the policy, and a granted change is used once', async () => {
    const s = await shop('boutique');
    await ok(change(s, 'boutique', 'supermarket'));
    await paid(s);
    // Changes made during the trial do not count.
    expect((await get(s.token, '/setup/industry/change')).body.rule).toMatchObject({ allowed: true, basis: 'free' });
    await ok(change(s, 'supermarket', 'boutique'));
    const refused = await change(s, 'boutique', 'supermarket');
    expect(refused.status).toBe(403);
    expect(refused.body.error.message).toContain('TeamGoDevs');
    expect(refused.body.error.details.nextFreeAt).toBeTruthy();

    const op = await createPlatformUser('operator');
    const allow = (t: string) => api().post(`${V}/platform/tenants/${s.orgId}/industry-changes`).set(auth(t)).send({ reason: 'Moved into groceries' });
    expect((await allow(await createPlatformUser('support'))).status).toBe(403);
    const granted = await allow(op);
    expect(granted.status, JSON.stringify(granted.body)).toBe(200);
    expect(await ok(change(s, 'boutique', 'supermarket'))).toMatchObject({ basis: 'granted' });
    expect((await change(s, 'supermarket', 'boutique')).status).toBe(403);

    await db().platformBillingSettings.update({ where: { key: 'default' }, data: { industryChangeExtra: 'always' } });
    expect(await ok(change(s, 'supermarket', 'boutique'))).toMatchObject({ basis: 'policy' });
    await db().platformBillingSettings.update({ where: { key: 'default' }, data: { industryChangeExtra: 'never' } });
    expect((await allow(op)).status).toBe(200);
    expect((await change(s, 'boutique', 'supermarket')).status).toBe(403);
    // Twelve months after the free one.
    // The app itself may not rewrite this history, so the test does it as the database administrator.
    await expect(inside(s, () => db().industryChange.updateMany({ where: { basis: 'free' }, data: { at: new Date() } }))).rejects.toThrow('permission denied');
    const admin = new Client({ connectionString: testDb.adminUrl() });
    await admin.connect();
    await admin.query(`UPDATE industry_changes SET at = now() - interval '370 days' WHERE basis = 'free' AND "organizationId" = $1`, [s.orgId]);
    await admin.end();
    expect(await ok(change(s, 'boutique', 'supermarket'))).toMatchObject({ basis: 'free' });
  });

  it('sent twice at once uses the free change once', async () => {
    const s = await shop('boutique');
    await paid(s);
    const r = await Promise.all([change(s, 'boutique', 'supermarket'), change(s, 'boutique', 'electronics')]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await inside(s, () => db().industryChange.count())).toBe(1);
  });
});

describe('Apply setup on a business that already runs', () => {
  const perms = (s: Shop, key: string) => inside(s, async () => (await db().role.findFirstOrThrow({ where: { key }, include: { permissions: true } })).permissions.map((p) => p.permission).sort());
  const older = async () => {
    const s = await shop('supermarket');
    await inside(s, async () => {
      await db().organization.update({ where: { id: s.orgId }, data: { industrySetup: Prisma.DbNull } });
      await db().role.deleteMany({ where: { key: 'store_manager' } });
      for (const key of ['cashier', 'branch_manager']) {
        const role = await db().role.findFirstOrThrow({ where: { key } });
        await db().rolePermission.deleteMany({ where: { roleId: role.id } });
        await db().rolePermission.createMany({ data: ['pos.sale.create', 'crm.customer.view'].map((permission) => ({ roleId: role.id, permission })) });
        await db().role.update({ where: { id: role.id }, data: { name: `My ${key}` } });
      }
    });
    return s;
  };

  it('adds missing roles and leaves a changed role exactly as it is', async () => {
    const s = await older();
    const review = (await get(s.token, '/setup/industry')).body;
    expect(review.roles.missing.map((r: Json) => r.key)).toEqual(['store_manager']);
    expect(review.roles.behind.map((r: Json) => r.key).sort()).toEqual(['branch_manager', 'cashier']);
    const r = await ok(post(s.token, '/setup/industry'));
    expect(r.roles).toMatchObject({ added: ['Store Manager'], updated: [] });
    expect(await perms(s, 'cashier')).toEqual(['crm.customer.view', 'pos.sale.create']);
    expect(await perms(s, 'store_manager')).toEqual([...new Set(SYSTEM_ROLES.find((x) => x.key === 'store_manager')!.permissions)].sort());
    expect(await ok(post(s.token, '/setup/industry'))).toMatchObject({ changed: false });
  });

  it('adds permissions only to the roles ticked, and keeps their names', async () => {
    const s = await older();
    const adds = (await get(s.token, '/setup/industry')).body.roles.behind.find((r: Json) => r.key === 'cashier').adds as string[];
    await ok(post(s.token, '/setup/industry', { updateRoles: ['cashier'] }));
    expect(await perms(s, 'cashier')).toEqual([...new Set(['pos.sale.create', 'crm.customer.view', ...adds])].sort());
    expect(await perms(s, 'branch_manager')).toHaveLength(2);
    expect((await inside(s, () => db().role.findFirstOrThrow({ where: { key: 'cashier' } }))).name).toBe('My cashier');
  });

  it('refuses people who do not manage modules', async () => {
    const s = await shop('supermarket');
    const t = await staff(s, 'cashier');
    expect((await get(t, '/setup/industry')).status).toBe(403);
    expect((await post(t, '/setup/industry', { updateRoles: ['cashier'] })).status).toBe(403);
  });
});
