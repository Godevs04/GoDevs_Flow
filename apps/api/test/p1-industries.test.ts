/** The three launch industries: what a new business gets, what its plan holds back, and its daily figures. */
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { experienceModules, INDUSTRY_EXPERIENCES, PILOT_INDUSTRIES } from '@godevsflow/shared/industry';
import { SYSTEM_ROLES } from '@godevsflow/shared/permissions';
import { db, Prisma } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, createPlatformUser, login, openingStock, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const post = (t: string, p: string, b: object = {}, h: Record<string, string> = {}) => api().post(V + p).set(auth(t)).set(h).send(b);
const ok = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const BASE = ['catalog', 'inventory', 'crm', 'pos', 'purchasing'];

beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  // Trades TeamGoDevs has not opened yet are tested as opened ones; staying closed is tested in pack-safety.
  await db().platformBillingSettings.upsert({ where: { key: 'default' }, update: { openIndustries: [...PILOT_INDUSTRIES] }, create: { key: 'default', openIndustries: [...PILOT_INDUSTRIES] } });
  await db().subscriptionPlan.updateMany({ where: { code: 'growth' }, data: { includedModules: [...BASE, 'accounting', 'hrm', 'documents'], usersLimit: 20 } });
  await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14, includedModules: ['catalog', 'inventory', 'crm', 'pos'], usersLimit: 20, branchesLimit: 2, warehousesLimit: 3 } });
});

async function shop(industry: string, planCode?: string) {
  const email = `o-${randomUUID().slice(0, 8)}@example.test`;
  const r = await api().post(`${V}/auth/register`).send({ planCode, organization: { name: `Shop ${industry}`, industry, city: 'Salem', state: 'Tamil Nadu' }, owner: { name: 'Owner', email, password: PASSWORD } });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const token = r.body.accessToken as string;
  const branchId = (await get(token, '/branches')).body.items[0].id as string;
  const warehouseId = (await get(token, '/warehouses')).body.items[0].id as string;
  return { token, session: r.body.session as Json, orgId: r.body.session.organization.id as string, branchId, warehouseId };
}
type Shop = Awaited<ReturnType<typeof shop>>;
async function staff(s: Shop, key: string, access: { all: boolean; branchIds: string[] } = { all: false, branchIds: [s.branchId] }) {
  const email = `s-${randomUUID().slice(0, 8)}@example.test`;
  await ok(post(s.token, '/users', { name: key, email, password: PASSWORD, roleIds: [await roleId(s.token, key)], branchAccess: access }));
  return login(email);
}
const sell = (t: string, s: Shop, lines: object[], extra: object = {}) => ok(post(t, '/sales', { branchId: s.branchId, lines, payments: [{ method: 'cash', amountMinor: 100_000_000 }], ...extra }));
const supplier = (t: string) => ok(post(t, '/suppliers', { name: 'Kovai Traders', phone: '9842200000' }));

describe('a new business of a launch industry', () => {
  it.each(INDUSTRY_EXPERIENCES.map((x) => [x.key, x] as const))('%s: starts ready on Starter, with its own industry included and basic purchasing', async (_k, x) => {
    const s = await shop(x.industries[0]!, 'starter');
    expect(s.session.activeModules).toEqual(expect.arrayContaining([...x.modules, 'pos', 'purchasing', 'inventory', 'crm', 'catalog']));
    expect(s.session.activeModules).not.toContain('accounting');
    expect(s.session.navigation.map((n: Json) => n.path)).toEqual(expect.arrayContaining(['/app/pos', '/app/purchases', '/app/suppliers']));
    expect(s.session.navigation.map((n: Json) => n.path)).not.toContain('/app/purchase-orders');
    expect((await get(s.token, '/categories')).body.items.map((c: Json) => c.name).sort()).toEqual([...x.categories].sort());
    expect((await get(s.token, '/marketplace')).body.items.filter((m: Json) => x.modules.includes(m.moduleId)).every((m: Json) => m.entitlement)).toBe(true);
    const guide = (await get(s.token, '/setup/guide')).body;
    expect(guide).toMatchObject({ canApply: false, complete: false, industry: { key: x.key } });
    expect(guide.steps.map((y: Json) => y.key)).toEqual(x.steps);
    expect(guide.steps.every((y: Json) => !y.done)).toBe(true);
    // Another trade's pack stays a paid extra.
    const other = INDUSTRY_EXPERIENCES.find((y) => y.key !== x.key)!.modules[0]!;
    expect((await post(s.token, `/modules/${other}/activate`)).status).toBe(403);
  });

  it('gets the modules of its plan on Growth, with purchase orders', async () => {
    const s = await shop('supermarket');
    expect(s.session.activeModules).toEqual(expect.arrayContaining(['supermarket', 'accounting', 'hrm', 'documents']));
    expect(s.session.navigation.map((n: Json) => n.path)).toContain('/app/purchase-orders');
  });

  it('of any other kind starts with everything in its plan, without the packs of a trade', async () => {
    const s = await shop('wholesale');
    expect([...s.session.activeModules].sort()).toEqual(['core', ...BASE, 'accounting', 'hrm', 'documents'].sort());
    const small = await shop('pharmacy', 'starter');
    expect([...small.session.activeModules].sort()).toEqual(['core', 'catalog', 'inventory', 'crm', 'pos'].sort());
    expect((await post(s.token, '/setup/industry')).status).toBe(409);
    expect((await get(s.token, '/setup/guide')).body.steps.map((y: Json) => y.key)).toEqual(['profile', 'branches', 'team', 'modules']);
  });
});

describe('applying a trade\'s setup', () => {
  it('to a business from before it existed is safe to repeat and keeps the customer\'s own choices', async () => {
    const s = await shop('boutique', 'starter');
    await runWithTenant({ organizationId: s.orgId }, async () => {
      await db().organization.update({ where: { id: s.orgId }, data: { industrySetup: Prisma.DbNull } });
      await db().moduleEntitlement.updateMany({ where: { moduleId: 'retail' }, data: { status: 'deactivated' } });
      await db().moduleEntitlement.updateMany({ where: { moduleId: 'purchasing' }, data: { status: 'available' } });
      await db().category.deleteMany({ where: { name: { not: 'Women' } } });
    });
    expect((await get(s.token, '/setup/guide')).body.canApply).toBe(true);
    const first = await ok(post(s.token, '/setup/industry'));
    expect(first).toMatchObject({ changed: true, activated: ['purchasing'] });
    expect(await ok(post(s.token, '/setup/industry'))).toMatchObject({ changed: false, activated: [] });
    const me = (await get(s.token, '/auth/me')).body;
    expect(me.activeModules).not.toContain('retail');
    expect((await get(s.token, '/categories')).body.items).toHaveLength(1);
  });

  it('is for people who manage modules', async () => {
    const s = await shop('retail', 'starter');
    expect((await post(await staff(s, 'cashier'), '/setup/industry')).status).toBe(403);
  });
});

describe('what Starter holds back', () => {
  it('refuses purchase orders to everyone, even the owner, while suppliers and receiving work', async () => {
    const s = await shop('supermarket', 'starter');
    const sup = await supplier(s.token);
    const p = await product(s.token, { name: 'Rice 5 kg', salePriceMinor: 35_000, taxRate: 500 });
    const order = { supplierId: sup.id, branchId: s.branchId, lines: [{ productId: p.id, qtyMilli: 10_000, unitPriceMinor: 28_000 }] };
    for (const r of [await get(s.token, '/purchase-orders'), await post(s.token, '/purchase-orders', order)]) {
      expect(r.status).toBe(403);
      expect(r.body.error).toMatchObject({ code: 'PLAN_REQUIRED', details: { feature: 'purchasing.orders' } });
    }
    const manager = await staff(s, 'store_manager');
    await ok(post(manager, '/purchases', order));
    expect((await get(s.token, '/setup/guide')).body.steps.filter((x: Json) => x.done).map((x: Json) => x.key)).toEqual(['items', 'suppliers', 'stock', 'team']);
  });

  it('moving down to Starter waits until open orders are finished, and the industry stays', async () => {
    const s = await shop('electronics');
    const sup = await supplier(s.token);
    const p = await product(s.token, { name: 'Mixer', salePriceMinor: 300_000, taxRate: 1800 });
    const po = await ok(post(s.token, '/purchase-orders', { supplierId: sup.id, branchId: s.branchId, lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 200_000 }] }));
    const starter = (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'starter' } })).id;
    for (const m of ['accounting', 'hrm', 'documents']) await ok(post(s.token, `/modules/${m}/deactivate`));
    const blocked = await post(s.token, '/billing/change-plan', { planId: starter, interval: 'monthly' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain('purchase orders');
    await ok(post(s.token, `/purchase-orders/${po.id}/cancel`));
    await ok(post(s.token, '/billing/change-plan', { planId: starter, interval: 'monthly' }));
    const me = (await get(s.token, '/auth/me')).body;
    expect(me.activeModules).toEqual(expect.arrayContaining(['electronics', 'services', 'purchasing']));
    // Price lists and sales orders begin with Growth.
    expect([...me.heldBack].sort()).toEqual(['purchasing.order.', 'wholesale.backorder.', 'wholesale.dealer.', 'wholesale.order.', 'wholesale.pricelist.', 'wholesale.pricelist.approve', 'wholesale.report.']);
  });

  it('a shop that also sells to dealers gets sales orders with Growth; moving down or changing the trade waits until open ones are finished', async () => {
    const s = await shop('footwear');
    const p = await product(s.token, { name: 'Sandal', salePriceMinor: 200_000, taxRate: 500 });
    const c = await ok(post(s.token, '/customers', { name: 'Salem Stores', phone: '9876512345', priceTier: 'wholesale' }));
    const order = await ok(post(s.token, '/sales-orders', { branchId: s.branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: 1000 }] }));
    const starter = (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'starter' } })).id;
    for (const m of ['accounting', 'hrm', 'documents']) await ok(post(s.token, `/modules/${m}/deactivate`));
    const q = await ok(post(s.token, '/billing/quote', { planId: starter, interval: 'monthly' }));
    expect(q.losses).toEqual(expect.arrayContaining(['Price lists', 'Sales orders']));
    const blocked = await post(s.token, '/billing/change-plan', { planId: starter, interval: 'monthly' });
    expect([blocked.status, blocked.body.error.message]).toEqual([409, expect.stringContaining('sales orders')]);
    expect((await ok(post(s.token, '/setup/industry/preview', { industry: 'boutique' }))).blockers).toMatchObject([{ count: 1, message: 'sales orders not finished' }]);
    await ok(post(s.token, `/sales-orders/${order.id}/end`, { reason: 'Not needed' }));
    await ok(post(s.token, '/billing/change-plan', { planId: starter, interval: 'monthly' }));
    expect((await get(s.token, '/sales-orders')).body.error).toMatchObject({ code: 'PLAN_REQUIRED', details: { feature: 'wholesale.sales_orders' } });
  });

  it('a trade without a wholesale part is not told about price lists and sales orders', async () => {
    const s = await shop('boutique', 'starter');
    const names = (await ok(get(s.token, '/billing/entitlements'))).features.map((f: Json) => f.name);
    expect(names).toContain('Purchase orders');
    expect(names).not.toContain('Sales orders');
    const growth = (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'growth' } })).id;
    expect((await ok(post(s.token, '/billing/quote', { planId: growth, interval: 'monthly' }))).gains).not.toContain('Price lists');
  });

  it('a plan set by TeamGoDevs keeps the industry too', async () => {
    const s = await shop('retail');
    const staffToken = await createPlatformUser();
    const starter = (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'starter' } })).id;
    await runWithTenant({ organizationId: s.orgId }, () => db().moduleEntitlement.deleteMany({ where: { moduleId: 'retail' } }));
    // What Starter does not have is switched off first, as for a change by the customer.
    await runWithTenant({ organizationId: s.orgId }, () => db().moduleEntitlement.updateMany({ where: { moduleId: { in: ['accounting', 'hrm', 'documents'] } }, data: { status: 'deactivated' } }));
    const r = await api().put(`${V}/platform/tenants/${s.orgId}/subscription`).set(auth(staffToken)).send({ planId: starter, status: 'active', interval: 'monthly', currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(), reason: 'Contract 1' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await runWithTenant({ organizationId: s.orgId }, () => db().moduleEntitlement.count({ where: { moduleId: 'retail' } }))).toBe(1);
  });
});

describe('roles of each trade', () => {
  it('exist, and name only roles every business has', () => {
    for (const x of INDUSTRY_EXPERIENCES) for (const r of x.roles) expect(SYSTEM_ROLES.map((y) => y.key), `${x.key}: ${r}`).toContain(r);
    expect(experienceModules('supermarket')).toEqual(expect.arrayContaining(['pos', 'purchasing', 'supermarket']));
  });

  it('a technician works on repairs and claims but cannot bill, buy or see money', async () => {
    const s = await shop('electronics', 'starter');
    const t = await staff(s, 'technician');
    expect((await get(t, `/jobs?branchId=${s.branchId}`)).status).toBe(200);
    expect((await get(t, '/claims')).status).toBe(200);
    expect((await get(t, '/insights')).body.items.map((i: Json) => i.key)).toEqual(['warranty_ending', 'open_repairs', 'open_claims', 'slow_stock']);
    for (const p of ['/sales', '/registers', '/purchases', '/reports/brands', '/money/summary']) expect((await get(t, p)).status, p).toBe(403);
  });

  it('a tailor sees alterations only', async () => {
    const s = await shop('boutique', 'starter');
    const t = await staff(s, 'tailor');
    expect((await get(t, '/alterations')).status).toBe(200);
    for (const p of ['/sales', '/insights', '/stock', '/customers']) expect((await get(t, p)).status, p).toBe(403);
  });
});

describe('daily figures and reports', () => {
  const rows = async (t: string, key: string, q = '') => (await get(t, `/reports/${key}${q}`)).body.rows as Json[];

  it('retail: size gaps and best sellers count a design once', async () => {
    const s = await shop('boutique', 'starter');
    const base = await product(s.token, { name: 'Kurti', salePriceMinor: 90_000, taxRate: 500 });
    const { items } = await ok(post(s.token, `/products/${base.id}/variants`, { attributes: { Size: ['M', 'L', 'XL'] } }));
    const [m, l] = items;
    await openingStock(s.token, s.warehouseId, [{ productId: m.id, qtyMilli: 5000, unitCostMinor: 50_000 }, { productId: l.id, qtyMilli: 1000, unitCostMinor: 50_000 }]);
    expect((await rows(s.token, 'size-gaps'))[0]).toMatchObject({ name: 'Kurti', missing: 'XL', left: 'L, M' });
    await sell(s.token, s, [{ productId: m.id, qtyMilli: 1000 }, { productId: l.id, qtyMilli: 1000 }]);
    expect((await rows(s.token, 'size-gaps'))[0]).toMatchObject({ missing: 'L, XL', gaps: 2, qty: 4000, sold: 2000 });
    const by = Object.fromEntries((await get(s.token, '/insights')).body.items.map((i: Json) => [i.key, i]));
    expect(by.best_items.rows).toEqual([expect.objectContaining({ name: 'Kurti', note: '2 sold', value: 180_000 })]);
    expect(by.average_bill).toMatchObject({ value: 180_000, kind: 'money' });
    expect(by.items_per_bill.value).toBe(2);
  });

  it('supermarket: departments, expiring batches, busy hours and what to reorder', async () => {
    const s = await shop('supermarket');
    const cats = (await get(s.token, '/categories')).body.items;
    const dairy = cats.find((c: Json) => c.name.startsWith('Dairy')).id;
    const milk = await product(s.token, { name: 'Milk', salePriceMinor: 3000, categoryId: dairy, tracking: 'batch' });
    const rice = await product(s.token, { name: 'Rice', salePriceMinor: 6000, reorderLevelMilli: 20_000, reorderQtyMilli: 25_000 });
    const salt = await product(s.token, { name: 'Salt', salePriceMinor: 2000, reorderLevelMilli: 10_000 });
    const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    await openingStock(s.token, s.warehouseId, [{ productId: milk.id, qtyMilli: 10_000, unitCostMinor: 2500, batchNo: 'A1', expiryDate: iso(5) }, { productId: milk.id, qtyMilli: 10_000, unitCostMinor: 2500, batchNo: 'B1', expiryDate: iso(90) }, { productId: rice.id, qtyMilli: 20_000, unitCostMinor: 5000 }]);
    await sell(s.token, s, [{ productId: milk.id, qtyMilli: 2000 }, { productId: rice.id, qtyMilli: 1000 }]);
    expect(await rows(s.token, 'departments')).toEqual([expect.objectContaining({ name: 'Dairy and bakery', total: 6000, share: 50 }), expect.objectContaining({ name: 'No department', total: 6000 })].sort());
    expect(await rows(s.token, 'expiring')).toEqual([expect.objectContaining({ name: 'Milk', batch: 'A1', qty: 8000 })]);
    expect((await rows(s.token, 'hours')).reduce((a, r) => a + r.bills, 0)).toBe(1);
    const sup = await supplier(s.token);
    let need = await rows(s.token, 'reorder');
    expect(need.find((r) => r.name === 'Rice')).toMatchObject({ qty: 19_000, suggested: 25_000, coming: 0 });
    expect(need.find((r) => r.name === 'Salt')).toMatchObject({ qty: 0, suggested: 20_000 });
    // What is already on order is not suggested again.
    await ok(post(s.token, '/purchase-orders', { supplierId: sup.id, branchId: s.branchId, submit: true, lines: [{ productId: rice.id, qtyMilli: 25_000, unitPriceMinor: 5000 }] }));
    need = await rows(s.token, 'reorder');
    expect(need.map((r) => r.name)).toEqual(['Salt']);
    expect(salt.id).toBeTruthy();
  });

  it('electronics: brands, warranties ending and slow stock', async () => {
    const s = await shop('electronics', 'starter');
    const tv = await product(s.token, { name: 'TV 43', brand: 'Acme', salePriceMinor: 3_000_000, taxRate: 1800, tracking: 'serial', warrantyMonths: 1 });
    const cable = await product(s.token, { name: 'Cable', salePriceMinor: 20_000 });
    const sup = await supplier(s.token);
    await ok(post(s.token, '/purchases', { supplierId: sup.id, branchId: s.branchId, lines: [{ productId: tv.id, qtyMilli: 2000, unitPriceMinor: 2_000_000, serialNos: ['TV001', 'TV002'] }, { productId: cable.id, qtyMilli: 5000, unitPriceMinor: 8000 }] }));
    await sell(s.token, s, [{ productId: tv.id, qtyMilli: 1000, serialNos: ['TV001'] }]);
    await runWithTenant({ organizationId: s.orgId }, () => db().serial.updateMany({ where: { serialNo: 'TV001' }, data: { warrantyUntil: new Date(Date.now() + 10 * 86_400_000) } }));
    expect((await rows(s.token, 'brands'))[0]).toMatchObject({ name: 'Acme', bills: 1, total: 3_000_000 });
    expect(await rows(s.token, 'warranty-ending')).toEqual([expect.objectContaining({ serial: 'TV001', days: 10 })]);
    expect(await rows(s.token, 'slow-stock')).toEqual([]);
    const card = (await get(s.token, '/warranty/tv001/card')).body;
    expect(card).toMatchObject({ serialNo: 'TV001', product: { name: 'TV 43', warrantyMonths: 1 }, seller: { tradeName: 'Shop electronics' } });
    expect((await get(s.token, '/warranty/TV002/card')).status).toBe(404);
  });

  it('keep to the branches a person works at, and to one business', async () => {
    const a = await shop('supermarket');
    const b = await shop('supermarket');
    const second = await ok(post(a.token, '/branches', { name: 'North', code: 'NORTH' }));
    const p = await product(a.token, { name: 'Oil', salePriceMinor: 15_000, reorderLevelMilli: 5000 });
    await openingStock(a.token, a.warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 12_000 }]);
    await sell(a.token, a, [{ productId: p.id, qtyMilli: 1000 }]);
    const north = await staff(a, 'branch_manager', { all: false, branchIds: [second.id] });
    expect(await rows(north, 'departments')).toEqual([]);
    expect(await rows(north, 'departments', `?branchId=${a.branchId}`)).toEqual([]);
    // Plenty in the main branch, none here.
    expect((await rows(north, 'reorder'))[0]).toMatchObject({ name: 'Oil', qty: 0 });
    expect(await rows(a.token, 'reorder', `?branchId=${a.branchId}`)).toEqual([]);
    expect((await get(north, '/insights')).body.items.find((i: Json) => i.key === 'average_bill').value).toBe(0);
    for (const k of ['departments', 'reorder', 'slow-stock']) expect(await rows(b.token, k)).toEqual([]);
  });

  it('hide cost from roles that may not see it', async () => {
    const s = await shop('retail', 'starter');
    const mgr = await staff(s, 'store_manager');
    const cols = (await get(mgr, '/reports/slow-stock')).body.columns.map((c: Json) => c.key);
    expect(cols).not.toContain('value');
  });
});

describe('legacy sign-ups', () => { it('still register through the shared helper', async () => { expect((await registerOrg({ industry: 'other' })).session.activeModules).toEqual(expect.arrayContaining(['core', ...BASE])); }); });
