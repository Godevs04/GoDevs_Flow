/**
 * How item search and the stock lists hold up with a very large catalogue. Not part of the normal run:
 *   ITEMS=50000 npx vitest run test/items-speed.test.ts --silent=false
 * It makes one shop with that many items and four more shops with half as many each, in the test run's own throwaway
 * database, asks for what the screens ask for, and prints the times. It fails if an answer is wrong or takes a second.
 */
import { performance } from 'node:perf_hooks';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, testDb, useDatabase } from './helpers';

const ITEMS = Number(process.env.ITEMS ?? 0);
const TIMES = Number(process.env.TIMES ?? 15);
if (ITEMS) useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const fill = `
  INSERT INTO products (id, "organizationId", name, sku, barcode, brand, "salePriceMinor", "mrpMinor", "purchasePriceMinor", "avgCostMinor", "taxRate", "reorderLevelMilli", "updatedAt")
  SELECT gen_random_uuid(), $1, b.brand || ' ' || (ARRAY['Basmati Rice','Toor Dal','Sunflower Oil','Bath Soap','Shampoo','Notebook','LED Bulb','Cotton Shirt','Kurta','Mixer Grinder','Steel Bottle','Tea Powder','Biscuits','Face Cream','Phone Cover'])[1 + n % 15]
           || ' ' || (ARRAY['100 g','250 g','500 g','1 kg','5 kg','Small','Medium','Large','Red','Blue'])[1 + (n / 15) % 10] || ' ' || n,
         'SKU' || lpad(n::text, 7, '0'), '890' || lpad((n * 37 + $3)::text, 10, '0'), b.brand, 10000 + n % 5000, CASE WHEN n % 500 = 0 THEN 9000 ELSE 20000 END, 6000, 6000, 1800, CASE WHEN n % 2 = 0 THEN 5000 ELSE 0 END, now()
  FROM generate_series(1, $2::int) n CROSS JOIN LATERAL (SELECT (ARRAY['Aachi','Sakthi','Nirma','Prestige','Havells','Ramraj','Classmate','Himalaya','Britannia','Everest','Boat','Philips'])[1 + (n / 7) % 12] || CASE WHEN n % 3 = 0 THEN ' ' || (n % 40) ELSE '' END AS brand) b`;
const stock = `
  INSERT INTO stock_balances (id, "organizationId", "productId", "warehouseId", "branchId", "qtyMilli", "updatedAt")
  SELECT gen_random_uuid(), p."organizationId", p.id, w.id, w."branchId", CASE WHEN right(p.sku, 2) = '00' THEN 0 ELSE 8000 END, now()
  FROM products p JOIN warehouses w ON w."organizationId" = p."organizationId" WHERE p."organizationId" = $1 AND p.sku LIKE 'SKU0%'`;

describe.runIf(ITEMS > 0)(`a shop with ${ITEMS} items`, () => {
  it('answers searches and lists quickly', async () => {
    const o = await businessOrg();
    const others = await Promise.all([1, 2, 3, 4].map(() => businessOrg()));
    const c = new pg.Client({ connectionString: testDb.adminUrl() });
    await c.connect();
    for (const [i, s] of [o, ...others].entries()) {
      await c.query(fill, [s.orgId, i ? Math.round(ITEMS / 2) : ITEMS, i * 1_000_000_00]);
      await c.query(stock, [s.orgId]);
    }
    await c.query('VACUUM ANALYZE');
    const sizes = (await c.query(`SELECT pg_size_pretty(pg_total_relation_size('products')) AS products, pg_size_pretty(pg_indexes_size('products')) AS indexes`)).rows[0];
    await c.end();

    const mid = String(Math.floor(ITEMS / 2));
    const asks: [string, string, (b: Json) => void][] = [
      ['item list, first page', '/products?limit=50', (b) => expect(b.total).toBe(ITEMS)],
      ['item list, last page', `/products?limit=50&page=${ITEMS / 50}`, (b) => expect(b.items).toHaveLength(50)],
      ['newest first', '/products?limit=50&sort=newest', (b) => expect(b.items).toHaveLength(50)],
      ['search: a common word', '/products?q=rice&limit=40&sellable=true', (b) => expect(b.total).toBeGreaterThan(ITEMS / 20)],
      ['search: two words', '/products?q=prestige%20led&limit=40&sellable=true', (b) => expect(b.items.length).toBeGreaterThan(0)],
      ['search: one item', `/products?q=${mid}&limit=8&sellable=true`, (b) => expect(b.items.length).toBeGreaterThan(0)],
      ['search: two letters', '/products?q=aa&limit=8&sellable=true', (b) => expect(b.items).toHaveLength(8)],
      ['search: nothing found', '/products?q=zzqqxx&limit=40', (b) => expect(b.total).toBe(0)],
      ['scan: barcode', `/products/lookup?code=890${String(Number(mid) * 37).padStart(10, '0')}`, (b) => expect(b.product.sku).toBe(`SKU${mid.padStart(7, '0')}`)],
      ['brands', '/products/brands', (b) => expect(b.items.length).toBeGreaterThan(12)],
      ['one brand', '/products?brand=Prestige&limit=50', (b) => expect(b.items).toHaveLength(50)],
      ['low stock', '/products?low=true&limit=50', (b) => expect(b.total).toBe(ITEMS / 100)],
      ['above MRP', '/products?aboveMrp=true&limit=1', (b) => expect(b.total).toBe(ITEMS / 500)],
      ['stock list', '/stock?limit=50', (b) => expect(b.summary.items).toBe(ITEMS)],
      ['stock list, low only', '/stock?limit=50&filter=low', (b) => expect(b.total).toBe(ITEMS / 100)],
      ['home page', '/dashboard', (b) => expect(b.lowStock).toHaveLength(8)],
      ['report: stock valuation', '/reports/stock-valuation', (b) => expect(b.rows.length).toBeGreaterThan(ITEMS / 2)],
      ['report: slow stock', '/reports/slow-stock', (b) => expect(b.rows).toBeDefined()],
      ['stock search', '/stock?limit=50&q=kurta', (b) => expect(b.items).toHaveLength(50)],
    ];
    const out: string[] = [];
    const slow: string[] = [];
    for (const [name, path, check] of asks) {
      const ms: number[] = [];
      let status = 0, bytes = 0;
      for (let i = 0; i < TIMES; i++) {
        const t = performance.now();
        const r = await api().get(`/api/v1${path}`).set(auth(o.token));
        ms.push(performance.now() - t);
        status = r.status; bytes = r.text?.length ?? 0;
        if (status !== 200) { out.push(`${name.padEnd(26)} FAILED ${status} ${r.text.slice(0, 120)}`); slow.push(name); break; }
        if (!i) try { check(r.body); } catch (e) { slow.push(`${name}: ${(e as Error).message.split('\n')[0]}`); }
      }
      if (status !== 200) continue;
      ms.sort((a, b) => a - b);
      const at = (q: number) => ms[Math.min(ms.length - 1, Math.floor(ms.length * q))]!;
      out.push(`${name.padEnd(26)} typical ${at(0.5).toFixed(0).padStart(5)} ms   slowest ${at(1).toFixed(0).padStart(5)} ms   ${(bytes / 1024).toFixed(0).padStart(4)} KB`);
      if (at(0.5) > 1000) slow.push(`${name}: ${at(0.5).toFixed(0)} ms`);
    }
    console.log(`\n${ITEMS} items, ${ITEMS * 3} in the database, ${TIMES} requests each; products table ${sizes.products}, of which indexes ${sizes.indexes}\n${out.join('\n')}\n`);
    expect(slow).toEqual([]);
  }, 600_000);
});
