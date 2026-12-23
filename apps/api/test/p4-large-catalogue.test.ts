/** A very large catalogue does not break the item and stock lists, and a search finds every word. */
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, testDb, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const get = async (t: string, p: string): Promise<Json> => { const r = await api().get(`/api/v1${p}`).set(auth(t)); expect(r.status, `${p} ${r.text.slice(0, 200)}`).toBe(200); return r.body; };
const post = async (t: string, p: string, b: object): Promise<Json> => { const r = await api().post(`/api/v1${p}`).set(auth(t)).send(b); expect(r.status, r.text).toBeLessThan(300); return r.body; };

it('lists 70,000 items, more than PostgreSQL takes as values in one query', async () => {
  const o = await businessOrg();
  const c = new pg.Client({ connectionString: testDb.adminUrl() });
  await c.connect();
  await c.query(`INSERT INTO products (id, "organizationId", name, sku, "salePriceMinor", "mrpMinor", "avgCostMinor", "reorderLevelMilli", "updatedAt")
    SELECT gen_random_uuid(), $1, 'Item ' || lpad(n::text, 6, '0'), 'S' || n, 100, CASE WHEN n % 2 = 0 THEN 90 ELSE 200 END, 10, 5000, now() FROM generate_series(1, 70000) n`, [o.orgId]);
  await c.query(`INSERT INTO stock_balances (id, "organizationId", "productId", "warehouseId", "branchId", "qtyMilli", "updatedAt")
    SELECT gen_random_uuid(), $1, p.id, $2, $3, 1000, now() FROM products p WHERE p."organizationId" = $1`, [o.orgId, o.warehouseId, o.branchId]);
  await c.end();
  const s = await get(o.token, '/stock?limit=2&page=2');
  expect(s.summary).toEqual({ items: 70_000, valueMinor: 700_000, low: 70_000, out: 0 });
  expect(s.items.map((x: Json) => x.name)).toEqual(['Item 000003', 'Item 000004']);
  expect(s.items[0]).toMatchObject({ qtyMilli: 1000, reservedMilli: 0, availableMilli: 1000, valueMinor: 10, low: true, byWarehouse: { [o.warehouseId]: 1000 } });
  expect((await get(o.token, '/stock?limit=1&filter=out')).total).toBe(0);
  expect((await get(o.token, '/products?low=true&limit=1')).total).toBe(70_000);
  const above = await get(o.token, '/products?aboveMrp=true&limit=2&page=2');
  expect([above.total, ...above.items.map((x: Json) => x.name)]).toEqual([35_000, 'Item 000006', 'Item 000008']);
  expect((await get(o.token, '/products?aboveMrp=true&low=true&q=000006&limit=2')).total).toBe(1);
  expect((await get(o.token, '/dashboard')).lowStock).toHaveLength(8);
  expect((await get(o.token, '/reports/stock-valuation')).rows).toHaveLength(70_000);
}, 60_000);

describe('searching items', () => {
  it('finds every word in any order and any field, and takes % and _ as they are', async () => {
    const o = await businessOrg();
    await product(o.token, { name: 'LED Bulb 9 W', brand: 'Prestige', sku: 'BULB-9', salePriceMinor: 100 });
    await product(o.token, { name: 'LED Bulb 12 W', brand: 'Havells', sku: 'BULB-12', salePriceMinor: 100 });
    await product(o.token, { name: 'Juice 100% mango', salePriceMinor: 100 });
    const names = async (path: string, q: string) => (await get(o.token, `${path}?q=${encodeURIComponent(q)}`)).items.map((x: Json) => x.name);
    for (const path of ['/products', '/stock']) {
      expect(await names(path, 'prestige led'), path).toEqual(['LED Bulb 9 W']);
      expect(await names(path, 'bulb  led'), path).toHaveLength(2);
      expect(await names(path, 'bulb 12'), path).toEqual(['LED Bulb 12 W']);
      expect(await names(path, 'led mango'), path).toEqual([]);
      expect(await names(path, "o'neil \\ \" ;"), path).toEqual([]);
    }
    expect(await names('/stock', '100%')).toEqual(['Juice 100% mango']);
    expect(await names('/stock', '_')).toEqual([]);
  });

  it('values and warns about the stock of a person\'s own branches only', async () => {
    const o = await businessOrg();
    const b2 = await post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' });
    const w2 = (await get(o.token, '/warehouses')).items.find((w: Json) => w.branchId === b2.id) ?? (await post(o.token, '/warehouses', { name: 'W2', code: 'W2', branchId: b2.id }));
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 200, reorderLevelMilli: 5_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 9_000, unitCostMinor: 100 }]);
    await openingStock(o.token, w2.id, [{ productId: p.id, qtyMilli: 2_000, unitCostMinor: 100 }]);
    await post(o.token, '/users', { name: 'Two', email: 'two@example.test', password: PASSWORD, roleIds: [await roleId(o.token, 'accountant')], branchAccess: { all: false, branchIds: [b2.id] } });
    const t = await login('two@example.test');
    expect((await get(t, '/dashboard')).lowStock).toMatchObject([{ name: 'Lamp', qtyMilli: 2_000 }]);
    expect((await get(o.token, '/dashboard')).lowStock).toEqual([]);
    expect((await get(t, '/reports/stock-valuation')).rows).toMatchObject([{ qty: 2_000, value: 200 }]);
    expect((await get(o.token, '/reports/stock-valuation')).rows).toMatchObject([{ qty: 11_000, value: 1_100 }]);
  });
});
