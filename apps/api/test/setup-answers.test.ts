/** The few questions of every trade at sign-up, and changing the answers later without losing a record. */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { api, auth, login, PASSWORD, roleId, useDatabase } from './helpers';
import { agree, get, inTenant, made, patch, post, read, refused, type Json } from './pack-kit';

useDatabase();
const mail = () => `q-${randomUUID().slice(0, 8)}@example.test`;
const start = async (industry: string, setup?: Json) => {
  const r = await api().post('/api/v1/auth/register').send({ organization: { name: `B ${randomUUID().slice(0, 4)}`, industry, city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Owner', email: mail(), password: PASSWORD }, ...(setup ? { setup } : {}) });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const token = r.body.accessToken as string;
  return { token, orgId: r.body.session.organization.id as string, modules: r.body.session.activeModules as string[], places: (await get(token, '/warehouses')).items.map((w: Json) => w.name).sort() as string[] };
};
const answers = async (t: string) => Object.fromEntries(((await get(t, '/setup/answers')).items as Json[]).map((q) => [q.key, q.value]));
const change = (t: string, b: Json) => patch(t, '/setup/answers', b);
const active = async (t: string) => (await get(t, '/auth/me')).activeModules as string[];
const growth = (data: Json) => db().subscriptionPlan.updateMany({ where: { code: 'growth' }, data });
/** The Growth plan as it will be when dealer functions are part of it. */
const withDealers = async <T>(fn: () => Promise<T>) => {
  const was = (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'growth' } })).includedModules;
  await growth({ includedModules: [...was, 'wholesale'] });
  try { return await fn(); } finally { await growth({ includedModules: was }); }
};
beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  await db().platformBillingSettings.upsert({ where: { key: 'default' }, update: { openIndustries: ['footwear', 'dairy'] }, create: { key: 'default', openIndustries: ['footwear', 'dairy'] } });
});

describe('at sign-up', () => {
  it('a boutique without alterations, with a stock room and several shops', async () => {
    const s = await start('boutique', { alterations: 'no', stock: 'stock_room', shops: 'several' });
    expect(s.places).toEqual(['Main store', 'Stock room']);
    expect(s.modules).not.toContain('retail');
    expect(s.modules).toContain('purchasing');
    expect((await get(s.token, '/setup/guide')).steps[1]).toMatchObject({ key: 'branches', title: 'Add your other shops', done: false });
    expect(await answers(s.token)).toEqual({ alterations: 'no', shops: 'several', stock: 'stock_room' });
  });
  it('without answers a boutique is set up as before', async () => {
    const s = await start('boutique');
    expect(s.modules).toContain('retail');
    expect(s.places).toEqual(['Main store']);
    expect(await answers(s.token)).toEqual({ alterations: 'yes', shops: 'one', stock: 'shop' });
  });
  it('a dairy says from when goods expire soon', async () => {
    const s = await start('dairy', { expiryDays: '7' });
    expect((await get(s.token, '/settings/business')).tradeConfig).toMatchObject({ nearExpiryDays: 7, sizeSystem: 'UK' });
  });
  it('a clinic is asked only about branches; anything else is ignored', async () => {
    const s = await start('healthcare', { shops: 'several', stock: 'stock_room', sells: 'retail_wholesale' });
    expect(s.places).toEqual(['Main store']);
    expect(s.modules).not.toContain('wholesale');
    expect(await answers(s.token)).toEqual({ shops: 'several' });
    expect((await get(s.token, '/setup/guide')).steps.find((x: Json) => x.key === 'branches')).toMatchObject({ title: 'Add your other branches' });
  });
  it('dealer functions come only when the plan has them, and the public list says so', async () => {
    const plan = async () => (await api().get('/api/v1/public/catalog')).body.plans.find((p: Json) => p.code === 'growth');
    expect((await plan()).dealers).toBe(false);
    expect((await start('pharmacy', { sells: 'retail_wholesale' })).modules).not.toContain('wholesale');
    await withDealers(async () => {
      expect((await plan()).dealers).toBe(true);
      expect((await start('pharmacy', { sells: 'retail_wholesale' })).modules).toContain('wholesale');
      expect((await start('supermarket', { sells: 'retail_wholesale' })).modules).toContain('wholesale');
      expect((await start('pharmacy', { sells: 'retail_only' })).modules).not.toContain('wholesale');
    });
  });
});

describe('later, in the settings', () => {
  it('changes what is sent, keeps the rest, and writes it to the history once', async () => {
    const s = await start('dairy', {});
    await made(patch(s.token, '/settings/business', { tradeConfig: { ...(await get(s.token, '/settings/business')).tradeConfig, minDaysOnReceipt: 5 } }));
    await made(change(s.token, { stock: 'stock_room', shops: 'several', expiryDays: '15' }));
    expect(await answers(s.token)).toEqual({ expiryDays: '15', shops: 'several', stock: 'stock_room' });
    expect((await get(s.token, '/settings/business')).tradeConfig).toMatchObject({ nearExpiryDays: 15, minDaysOnReceipt: 5 });
    expect((await get(s.token, '/warehouses')).items).toHaveLength(2);
    await made(change(s.token, { stock: 'stock_room', expiryDays: '15' }));
    expect((await get(s.token, '/warehouses')).items).toHaveLength(2);
    const log = (await get(s.token, '/audit-logs?action=setup.answers')).items;
    expect(log).toHaveLength(1);
    expect(log[0].changes).toMatchObject({ expiryDays: { from: '30', to: '15' } });
  });
  it('alterations go and come back with their records; open work holds them', async () => {
    const s = await start('boutique', {});
    const branchId = (await get(s.token, '/branches')).items[0].id;
    const c = await made(post(s.token, '/customers', { name: 'Meena', phone: '9876500011' }));
    const a = await made(post(s.token, '/alterations', { branchId, customerId: c.id, items: [{ garment: 'Blouse', work: 'Shorten', chargeMinor: 10_000 }], dueDate: '2027-02-01' }));
    expect((await refused(change(s.token, { alterations: 'no', shops: 'several' }), 409)).message).toMatch(/^Finish these first: 1 alteration/);
    expect(await answers(s.token)).toMatchObject({ alterations: 'yes', shops: 'one' });
    await inTenant(s, () => db().alteration.updateMany({ data: { status: 'cancelled' } }));
    await made(change(s.token, { alterations: 'no' }));
    expect(await active(s.token)).not.toContain('retail');
    expect((await read(s.token, '/alterations')).status).toBe(403);
    await made(change(s.token, { alterations: 'yes' }));
    expect((await get(s.token, '/alterations')).items.map((x: Json) => x.id)).toEqual([a.id]);
  });
  it('a shoe shop starts to sell to dealers and stops; an order not finished holds it', async () => {
    const s = await start('footwear', {});
    await agree(s, { 'wholesale.sales_orders': true });
    await made(change(s.token, { sells: 'retail_wholesale' }));
    expect(await active(s.token)).toContain('wholesale');
    const branchId = (await get(s.token, '/branches')).items[0].id;
    const c = await made(post(s.token, '/customers', { name: 'Dealer', phone: '9876500012' }));
    const p = await made(post(s.token, '/products', { name: 'Runner', sku: 'R1', salePriceMinor: 50_000 }));
    await made(post(s.token, '/sales-orders', { branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: 1000 }] }));
    expect((await refused(change(s.token, { sells: 'retail_only' }), 409)).message).toMatch(/1 sales orders not finished/);
    await inTenant(s, () => db().salesOrder.updateMany({ data: { status: 'cancelled' } }));
    await made(change(s.token, { sells: 'retail_only' }));
    expect(await active(s.token)).not.toContain('wholesale');
    expect(await inTenant(s, () => db().salesOrder.count())).toBe(1);
  });
  it('what is there already is shown and cannot be answered away', async () => {
    const s = await start('retail', { stock: 'stock_room' });
    await made(post(s.token, '/branches', { name: 'North', code: 'NOR' }));
    const items = (await get(s.token, '/setup/answers')).items as Json[];
    expect(items.find((q) => q.key === 'shops')).toMatchObject({ value: 'several', locked: expect.stringContaining('You have 2') });
    expect(items.find((q) => q.key === 'stock')).toMatchObject({ value: 'stock_room', locked: expect.stringContaining('"Stock room"') });
    await refused(change(s.token, { stock: 'shop' }), 409);
    await refused(change(s.token, { shops: 'one', alterations: 'no' }), 409);
    expect(await active(s.token)).toContain('retail');
    expect((await get(s.token, '/warehouses')).items).toHaveLength(2);
  });
  it('asks nothing the plan has no room for, and refuses what is not asked', async () => {
    const s = await start('retail', {});
    await inTenant(s, () => db().subscription.updateMany({ data: { warehousesLimit: 1, branchesLimit: 1 } }));
    expect(await answers(s.token)).toEqual({ alterations: 'yes' });
    for (const b of [{ stock: 'stock_room' }, { sells: 'retail_wholesale' }, { sizeSystem: 'EU' }, {}, { plan: 'enterprise' }, { shops: 'many' }]) expect((await change(s.token, b)).status, JSON.stringify(b)).toBe(422);
    expect((await get(s.token, '/warehouses')).items).toHaveLength(1);
  });
  it('two at once make one stock room, and a used code is passed over', async () => {
    const s = await start('retail', {});
    const branchId = (await get(s.token, '/branches')).items[0].id;
    await made(post(s.token, '/warehouses', { name: 'Old', code: 'STOCK', branchId, type: 'store' }));
    const both = await Promise.all([change(s.token, { stock: 'stock_room' }), change(s.token, { stock: 'stock_room' })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await get(s.token, '/warehouses')).items.map((w: Json) => w.code).sort()).toEqual(['MAIN-ST', 'STOCK', 'STOCK2']);
  });
  it('only who may set up the business sees or changes them, and only in their own business', async () => {
    const [s, other] = [await start('boutique', {}), await start('boutique', {})];
    const email = mail();
    await made(post(s.token, '/users', { name: 'Cashier', email, password: PASSWORD, roleIds: [await roleId(s.token, 'cashier')], branchAccess: { all: true, branchIds: [] } }));
    const cashier = await login(email);
    expect((await read(cashier, '/setup/answers')).status).toBe(403);
    expect((await change(cashier, { alterations: 'no' })).status).toBe(403);
    expect((await api().patch('/api/v1/setup/answers').send({ alterations: 'no' })).status).toBe(401);
    await made(change(s.token, { alterations: 'no', stock: 'stock_room' }));
    expect(await answers(other.token)).toEqual({ alterations: 'yes', shops: 'one', stock: 'shop' });
    // May set up the business, but not switch modules or add places.
    await inTenant(s, async () => {
      const role = await db().role.findFirstOrThrow({ where: { key: 'cashier' }, select: { id: true } });
      await db().rolePermission.create({ data: { roleId: role.id, permission: 'core.organization.configure' } });
    });
    const helper = await login(email);
    const items = (await api().get('/api/v1/setup/answers').set(auth(helper))).body.items as Json[];
    expect(items.find((q) => q.key === 'alterations').locked).toMatch(/manages modules/);
    await refused(change(helper, { alterations: 'yes' }), 409);
    await made(change(helper, { shops: 'several' }));
  });
});
