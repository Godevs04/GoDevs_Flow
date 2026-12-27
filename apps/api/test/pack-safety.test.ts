/** The packs open only when TeamGoDevs opens them, features come from the plan, and one business never sees another's goods. */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { db } from '../src/db/client';
import { api, auth, businessOrg, createPlatformUser, login, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';
import { agree, cash, daysOn, DEALERS, del, get, inTenant, made, patch, post, put, read, refused, secondBranch, stock, type Json, type Org } from './pack-kit';

useDatabase();
let shoes: Org; let dairy: Org;
let style: Json; let pair: Json; let ghee: Json; let batchId: string;
beforeAll(async () => {
  [shoes, dairy] = [await businessOrg({ name: 'Shoes' }), await businessOrg({ name: 'Dairy' })];
  await agree(shoes, DEALERS); await agree(dairy, DEALERS);
  style = await product(shoes.token, { name: 'Runner', sku: 'RUN', salePriceMinor: 100_000, taxRate: 0 });
  pair = (await made(post(shoes.token, `/products/${style.id}/variants`, { attributes: { Size: ['8', '9'] } }))).items[0];
  await made(post(shoes.token, '/stock/adjustments', { warehouseId: shoes.warehouseId, reason: 'opening', lines: [{ productId: pair.id, qtyMilli: 10_000, unitCostMinor: 50_000 }] }));
  ghee = await product(dairy.token, { name: 'Ghee', salePriceMinor: 30_000, taxRate: 0, tracking: 'batch' });
  await made(post(dairy.token, '/stock/adjustments', { warehouseId: dairy.warehouseId, reason: 'opening', lines: [{ productId: ghee.id, qtyMilli: 10_000, unitCostMinor: 20_000, batchNo: 'G1', expiryDate: daysOn(90) }] }));
  batchId = (await get(dairy.token, '/stock/batches?all=true')).items[0].batchId;
});

describe('one business and another', () => {
  it('cannot read, change or use anything of the other, by any new route', async () => {
    const customer = await made(post(shoes.token, '/customers', { name: 'Dealer', phone: '9876511111', priceTier: 'wholesale' }));
    const list = await made(post(shoes.token, '/price-lists', { name: 'List A', items: [{ productId: pair.id, priceMinor: 90_000 }] }));
    const order = await made(post(shoes.token, '/sales-orders', { branchId: shoes.branchId, customerId: customer.id, lines: [{ productId: pair.id, qtyMilli: 1000 }] }));
    const run = await made(post(shoes.token, '/size-runs', { name: 'Mix', sizes: [{ size: '8', qty: 2 }] }));
    const hold = await made(post(shoes.token, '/stock/holds', { warehouseId: shoes.warehouseId, productId: pair.id, qtyMilli: 1000, reason: 'Look at it' }));
    const bill = await made(post(shoes.token, '/sales', { branchId: shoes.branchId, lines: [{ productId: pair.id, qtyMilli: 1000 }], payments: cash(100_000) }));
    const t = dairy.token;
    for (const path of [`/products/${style.id}/grid`, `/price-lists/${list.id}`, `/sales-orders/${order.id}`, `/stock/holds/${hold.id}`, `/sales/for-return?number=${encodeURIComponent(bill.number)}`]) expect((await read(t, path)).status, path).toBe(404);
    expect((await read(shoes.token, `/stock/batches/${batchId}`)).status).toBe(404);
    expect((await read(t, `/products/lookup?code=${pair.barcode}`)).status).toBe(404);
    const lines = [{ productId: pair.id, qtyMilli: 1000 }];
    const own = await made(post(t, '/customers', { name: 'Own', phone: '9876522222' }));
    const tries: [string, ReturnType<typeof post>][] = [
      ['grid', patch(t, `/products/${style.id}/grid`, { items: [{ id: pair.id, salePriceMinor: 1 }] }) as never], ['copy', post(t, `/products/${style.id}/copy`, { name: 'Taken' })],
      ['list change', put(t, `/price-lists/${list.id}`, { name: 'List B', items: [] }) as never], ['list removal', del(t, `/price-lists/${list.id}`) as never], ['list item', post(t, '/price-lists', { name: 'List C', items: [{ productId: pair.id, priceMinor: 1 }] })],
      ['order item', post(t, '/sales-orders', { branchId: dairy.branchId, customerId: own.id, lines })], ['order customer', post(t, '/sales-orders', { branchId: dairy.branchId, customerId: customer.id, lines: [{ productId: ghee.id, qtyMilli: 1000 }] })],
      ['order branch', post(t, '/sales-orders', { branchId: shoes.branchId, customerId: own.id, lines: [{ productId: ghee.id, qtyMilli: 1000 }] })],
      ['confirm', post(t, `/sales-orders/${order.id}/confirm`)], ['deliver', post(t, `/sales-orders/${order.id}/deliver`, { lines: [{ index: 0, qtyMilli: 1000 }] })], ['end', post(t, `/sales-orders/${order.id}/end`, { reason: 'Not mine' })],
      ['hold', post(t, '/stock/holds', { warehouseId: shoes.warehouseId, productId: pair.id, qtyMilli: 1000, reason: 'Not mine' })], ['hold place', post(t, '/stock/holds', { warehouseId: dairy.warehouseId, productId: pair.id, qtyMilli: 1000, reason: 'Not mine' })],
      ['decide', post(t, `/stock/holds/${hold.id}/decide`, { action: 'release' })], ['batch', post(shoes.token, `/stock/batches/${batchId}/status`, { status: 'recalled', reason: 'Not mine' })],
      ['return', post(t, `/sales/${bill.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Not mine' })], ['exchange', post(t, `/sales/${bill.id}/exchange/preview`, { returned: [{ index: 0, qtyMilli: 1000 }], lines })],
      ['transfer', post(t, '/stock/transfers/request', { fromWarehouseId: shoes.warehouseId, toWarehouseId: dairy.warehouseId, lines })], ['customer list', patch(t, `/customers/${own.id}`, { priceListId: list.id }) as never],
      ['size mix', del(t, `/size-runs/${run.id}`) as never],
    ];
    for (const [what, call] of tries) { const r = await call; expect([403, 404, 422], `${what}: ${r.status} ${JSON.stringify(r.body)}`).toContain(r.status); }
    expect([await stock(shoes, pair.id), (await get(shoes.token, `/sales-orders/${order.id}`)).order.status, (await get(shoes.token, `/price-lists/${list.id}`)).items.length]).toEqual([9, 'draft', 1]);
  });
  it('a person of one branch sees and moves only the goods of that branch', async () => {
    const two = await secondBranch(shoes);
    const email = `b-${randomUUID().slice(0, 8)}@example.test`;
    await made(post(shoes.token, '/users', { name: 'Two', email, password: PASSWORD, roleIds: [await roleId(shoes.token, 'branch_manager')], branchAccess: { all: false, branchIds: [two.branchId] } }));
    const t = await login(email);
    expect((await get(t, `/products/${style.id}/grid`)).places.map((p: Json) => p.id)).toEqual([two.warehouseId]);
    expect((await get(t, '/stock/holds')).total).toBe(0);
    // It may ask the other branch for goods, so it sees the name of that place, and nothing about what lies there.
    expect((await get(t, '/stock/transfer-places')).items.map((p: Json) => [p.id, p.mine, Object.keys(p).sort().join()]).sort()).toEqual([[shoes.warehouseId, false, 'branchName,id,mine,name'], [two.warehouseId, true, 'branchName,id,mine,name']].sort());
    await refused(post(t, '/stock/holds', { warehouseId: shoes.warehouseId, productId: pair.id, qtyMilli: 1000, reason: 'Other branch' }), 404);
    const o = (await get(shoes.token, '/sales-orders')).items[0];
    expect([(await get(t, '/sales-orders')).total, (await read(t, `/sales-orders/${o.id}`)).status]).toEqual([0, 404]);
  });
});

describe('the plan decides', () => {
  it('price lists and sales orders come with Growth: on Starter every direct call is refused, and a list has no effect', async () => {
    const customer = await made(post(shoes.token, '/customers', { name: 'Listed', phone: '9876533333', priceListId: (await get(shoes.token, '/price-lists')).items[0].id }));
    const ask = { branchId: shoes.branchId, customerId: customer.id, lines: [{ productId: pair.id, qtyMilli: 1000 }] };
    expect((await made(post(shoes.token, '/sales/preview', ask))).totalMinor).toBe(90_000);
    const on = (plan: 'starter' | 'growth') => inTenant(shoes, () => db().subscription.updateMany({ data: { features: APPROVED_FEATURES[plan] } }));
    await on('starter');
    for (const r of [read(shoes.token, '/price-lists'), read(shoes.token, '/sales-orders'), post(shoes.token, '/sales-orders', ask), post(shoes.token, '/price-lists', { name: 'List X', items: [] })]) { const x = await r; expect([x.status, x.body.error.code]).toEqual([403, 'PLAN_REQUIRED']); }
    expect((await made(post(shoes.token, '/sales/preview', ask))).totalMinor).toBe(100_000);
    await on('growth');
    expect((await made(post(shoes.token, '/sales/preview', ask))).totalMinor).toBe(90_000);
    await made(post(shoes.token, '/sales-orders/preview', ask));
    expect((await get(shoes.token, '/price-lists')).items).not.toHaveLength(0);
  });
  it.each([
    ['suspended', { status: 'suspended' }],
    ['cancelled', { status: 'cancelled' }],
    ['trial over', { status: 'trialing', trialEndsAt: new Date(Date.now() - 1000) }],
  ] as const)('%s: every new route is closed for reading and writing, the account itself stays open, and paying opens all again', async (_what, data) => {
    const o = await businessOrg();
    await agree(o, DEALERS);
    const p = await product(o.token, { name: 'Pair', salePriceMinor: 1000 });
    const calls = () => [
      read(o.token, `/products/${p.id}/grid`), read(o.token, '/products/export'), read(o.token, '/size-runs'), read(o.token, '/stock/holds'), read(o.token, '/stock/transfer-places'), read(o.token, '/price-lists'), read(o.token, '/sales-orders'),
      post(o.token, '/size-runs', { name: 'Mix', sizes: [{ size: '8', qty: 1 }] }), post(o.token, `/products/${p.id}/copy`, { name: 'Copy' }), post(o.token, '/stock/holds', { warehouseId: o.warehouseId, productId: p.id, qtyMilli: 1000, reason: 'Look at it' }),
    ];
    await inTenant(o, () => db().subscription.updateMany({ data }));
    for (const call of calls()) { const r = await call; expect([r.status, r.body.error?.code], r.request.url).toEqual([402, 'SUBSCRIPTION_INACTIVE']); }
    expect((await read(o.token, '/auth/me')).status).toBe(200);
    await agree(o, DEALERS);
    await inTenant(o, () => db().subscription.updateMany({ data: { status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000) } }));
    expect((await read(o.token, `/products/${p.id}/grid`)).status).toBe(200);
    expect((await get(o.token, '/products')).items.map((x: Json) => x.name)).toEqual(['Pair']);
  });
});

describe('opening a trade', () => {
  const signUp = (industry: string) => api().post('/api/v1/auth/register').send({ organization: { name: `New ${industry}`, industry, city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'New', email: `n-${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD } });
  it('stays closed until TeamGoDevs opens it, and then sets the shop up', async () => {
    const offered = async () => (await api().get('/api/v1/public/catalog')).body.industries.map((i: Json) => i.key);
    expect(await offered()).not.toContain('footwear');
    expect((await signUp('footwear')).status).toBe(422);
    const staff = await createPlatformUser('super_admin');
    const s = (await api().get('/api/v1/platform/billing/settings').set(auth(staff))).body;
    const set = (openIndustries: string[]) => api().put('/api/v1/platform/billing/settings').set(auth(staff)).send({ legalName: s.legalName ?? 'TeamGoDevs', state: s.state ?? 'Tamil Nadu', sac: s.sac ?? '998315', gstRate: s.gstRate ?? 1800, invoicePrefix: s.invoicePrefix ?? 'GDF', paymentTermsDays: s.paymentTermsDays ?? 7, graceDays: s.graceDays ?? 7, openIndustries });
    expect((await set(['pharmacy'])).status).toBe(422);
    const ok = await set(['footwear']);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(await offered()).toEqual(expect.arrayContaining(['footwear', 'other']));
    expect((await signUp('dairy')).status).toBe(422);
    await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
    const r = await signUp('footwear');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await offered()).not.toContain('dairy');
    const cats = (await get(r.body.accessToken, '/categories')).items.map((c: Json) => c.name);
    expect(cats).toEqual(expect.arrayContaining(['Men', 'Women', 'Kids']));
  });
  it('a business in another trade keeps its trade and its settings', async () => {
    const o = await registerOrg({ industry: 'other' });
    expect((await get(o.token, '/settings/business')).tradeConfig).toMatchObject({ returns: { days: null, inspect: false, otherBranch: false }, minDaysOnReceipt: null });
    // Saving something else answers with the whole rules too: the website shows that answer.
    expect((await made(patch(o.token, '/settings/business', { invoiceTerms: 'Thank you' }))).tradeConfig).toMatchObject({ returns: { days: null }, expiryNotices: { enabled: false, days: expect.any(Array) }, wholesale: { approvePrices: false } });
  });
});
