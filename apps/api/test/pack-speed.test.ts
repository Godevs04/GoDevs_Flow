/**
 * How the footwear and dairy screens hold up in a large shop. Not part of the normal run:
 *   STYLES=2000 npx vitest run test/pack-speed.test.ts --silent=false
 * Each style has 3 colours in 10 sizes. There are 20 bills for each style in the last month and 5 batches for each style on
 * one more item. Everything is made in the test run's own throwaway database. It fails if an answer is wrong or takes a second.
 */
import { performance } from 'node:perf_hooks';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { PILOT_INDUSTRIES } from '@godevsflow/shared/industry';
import { db } from '../src/db/client';
import { api, auth, businessOrg, testDb, useDatabase } from './helpers';
import { ADVANCED, agree, secondBranch, type Json } from './pack-kit';

const STYLES = Number(process.env.STYLES ?? 0);
const TIMES = Number(process.env.TIMES ?? 9);
if (STYLES) useDatabase();

const FILL = [
  `INSERT INTO products (id, "organizationId", name, sku, barcode, brand, unit, "variantGroupId", attributes, "salePriceMinor", "purchasePriceMinor", "avgCostMinor", "taxRate", "reorderLevelMilli", "updatedAt")
   SELECT g.id, $1, 'Style ' || n, 'ST' || n, NULL, 'Brand ' || n % 20, 'pair', g.id, NULL, 129900, 70000, 70000, 500, 0, now() FROM generate_series(1, $2::int) n CROSS JOIN LATERAL (SELECT gen_random_uuid() AS id WHERE n > 0) g`,
  `INSERT INTO products (id, "organizationId", name, sku, barcode, brand, unit, "variantGroupId", attributes, "salePriceMinor", "purchasePriceMinor", "avgCostMinor", "taxRate", "reorderLevelMilli", "updatedAt")
   SELECT gen_random_uuid(), p."organizationId", p.name || ' — ' || c || ' / ' || s, p.sku || '-' || left(c, 3) || '-' || s, '29' || lpad((substr(p.sku, 3)::int * 100 + s + length(c) * 11)::text, 10, '0'), p.brand, 'pair', p.id, jsonb_build_object('Colour', c, 'Size', s::text), 129900, 70000, 70000, 500, 2000, now()
   FROM products p, unnest(ARRAY['Black','Tan','Blue']) c, generate_series(1, 10) s WHERE p."organizationId" = $1 AND p."variantGroupId" = p.id AND $2::int > 0`,
  `INSERT INTO products (id, "organizationId", name, sku, unit, tracking, "salePriceMinor", "purchasePriceMinor", "avgCostMinor", "taxRate", "updatedAt") SELECT gen_random_uuid(), $1, 'Ghee ' || n, 'GH' || n, 'pcs', 'batch', 60000, 50000, 50000, 500, now() FROM generate_series(1, $2::int / 20) n`,
  `INSERT INTO batches (id, "organizationId", "productId", "batchNo", "expiryDate", "updatedAt") SELECT gen_random_uuid(), $1, p.id, 'B' || n, now() + (n || ' days')::interval, now() FROM products p, generate_series(1, 100) n WHERE p."organizationId" = $1 AND p.sku LIKE 'GH%' AND $2::int > 0`,
  `INSERT INTO stock_balances (id, "organizationId", "productId", "warehouseId", "branchId", "batchId", "qtyMilli", "updatedAt")
   SELECT gen_random_uuid(), p."organizationId", p.id, w.id, w."branchId", b.id, 8000, now() FROM products p JOIN warehouses w ON w."organizationId" = p."organizationId" LEFT JOIN batches b ON b."productId" = p.id WHERE p."organizationId" = $1 AND (p.attributes IS NOT NULL OR b.id IS NOT NULL) AND $2::int > 0`,
  `INSERT INTO stock_movements (id, "organizationId", date, "productId", "warehouseId", "branchId", "batchId", type, "qtyMilli", "unitCostMinor", "valueMinor")
   SELECT gen_random_uuid(), "organizationId", now() - (abs(hashtext("productId"::text)) % 300 || ' days')::interval, "productId", "warehouseId", "branchId", "batchId", 'purchase', "qtyMilli", 70000, 560000 FROM stock_balances WHERE "organizationId" = $1 AND $2::int > 0`,
  'ANALYZE',
  `INSERT INTO sales_invoices (id, "organizationId", number, date, "branchId", "warehouseId", "totalMinor", "paidMinor", "updatedAt")
   SELECT gen_random_uuid(), $1, 'T' || n, now() - (n % 28 || ' days')::interval, w."branchId", w.id, 129900, 129900, now() FROM generate_series(1, $2::int * 20) n JOIN LATERAL (SELECT * FROM warehouses WHERE "organizationId" = $1 ORDER BY code OFFSET n % 2 LIMIT 1) w ON true`,
  'ANALYZE',
  `INSERT INTO sales_invoice_lines (id, "organizationId", "invoiceId", "lineNo", "productId", name, sku, unit, "qtyMilli", "unitPriceMinor", "taxRate", "grossMinor", "taxableMinor", "totalMinor", "costMinor")
   SELECT gen_random_uuid(), $1, i.id, 1, p.id, p.name, p.sku, 'pair', 1000, 129900, 500, 129900, 123714, 129900, 70000
   FROM sales_invoices i CROSS JOIN LATERAL (SELECT substr(i.number, 2)::int AS n) t
   JOIN products p ON p."organizationId" = $1 AND p.sku = 'ST' || (1 + t.n % $2::int) || '-' || (ARRAY['Bla','Tan','Blu'])[1 + t.n % 3] || '-' || (1 + t.n % 10) WHERE i."organizationId" = $1`,
];

/** 300 dealers in a class share the bills; one order in ten bills is still open, half of it kept. */
const DEALERS = [
  `INSERT INTO dealer_classes (id, "organizationId", name, "discountRate", "creditLimitMinor", "creditDays", "updatedAt") SELECT gen_random_uuid(), $1, 'Gold', 500, 50000000, 30, now() WHERE $2::int > 0`,
  `INSERT INTO customers (id, "organizationId", name, "priceTier", "dealerClassId", "updatedAt") SELECT gen_random_uuid(), $1, 'Dealer ' || n, 'wholesale', d.id, now() FROM dealer_classes d, generate_series(0, 299) n WHERE d."organizationId" = $1 AND $2::int > 0`,
  `UPDATE sales_invoices i SET "customerId" = c.id, "customerName" = c.name, "balanceMinor" = CASE WHEN substr(i.number, 2)::int % 5 = 0 THEN i."totalMinor" ELSE 0 END, status = CASE WHEN substr(i.number, 2)::int % 5 = 0 THEN 'unpaid' ELSE i.status END FROM customers c WHERE i."organizationId" = $1 AND c."organizationId" = $1 AND c.name = 'Dealer ' || substr(i.number, 2)::int % 300 AND $2::int > 0`,
  `INSERT INTO sales_orders (id, "organizationId", number, date, "branchId", "warehouseId", "customerId", "customerName", status, "confirmedAt", "updatedAt")
   SELECT gen_random_uuid(), $1, 'SO' || i.number, i.date, i."branchId", i."warehouseId", i."customerId", i."customerName", 'confirmed', i.date, now() FROM sales_invoices i WHERE i."organizationId" = $1 AND substr(i.number, 2)::int % 10 = 0 AND $2::int > 0`,
  `INSERT INTO sales_order_lines (id, "organizationId", "orderId", "lineNo", "productId", name, sku, unit, "qtyMilli", "heldQtyMilli", "unitPriceMinor", "totalMinor")
   SELECT gen_random_uuid(), $1, o.id, 1, l."productId", l.name, l.sku, 'pair', 4000, 2000, 120000, 480000 FROM sales_orders o JOIN sales_invoices i ON i."organizationId" = $1 AND 'SO' || i.number = o.number JOIN sales_invoice_lines l ON l."organizationId" = $1 AND l."invoiceId" = i.id WHERE o."organizationId" = $1 AND $2::int > 0`,
];

describe.runIf(STYLES > 0)(`a shoe shop with ${STYLES} styles`, () => {
  it('answers the new screens and reports quickly', async () => {
    await db().platformBillingSettings.upsert({ where: { key: 'default' }, update: { openIndustries: [...PILOT_INDUSTRIES] }, create: { key: 'default', openIndustries: [...PILOT_INDUSTRIES] } });
    const [o, other] = [await businessOrg({ industry: 'footwear' } as never), await businessOrg()];
    await secondBranch(o); await secondBranch(other);
    const c = new pg.Client({ connectionString: testDb.adminUrl() });
    await c.connect();
    for (const s of [o, other]) for (const q of FILL) await c.query(q, q === 'ANALYZE' ? [] : [s.orgId, STYLES]);
    await c.query('ANALYZE');
    await agree(o, ADVANCED);
    for (const s of [o, other]) for (const q of DEALERS) await c.query(q, [s.orgId, STYLES]);
    await c.query('VACUUM ANALYZE');
    const dealer = (await c.query(`SELECT id FROM customers WHERE "organizationId" = $1 AND name = 'Dealer 7'`, [o.orgId])).rows[0].id as string;
    const one = (await c.query(`SELECT id FROM products WHERE "organizationId" = $1 AND sku = 'ST7'`, [o.orgId])).rows[0].id as string;
    const batch = (await c.query(`SELECT id FROM batches WHERE "organizationId" = $1 LIMIT 1`, [o.orgId])).rows[0].id as string;
    await c.end();
    const rows = (b: Json) => expect(b.rows.length).toBeGreaterThan(0);
    const asks: [string, string, (b: Json) => void][] = [
      ['list of styles', '/products?designs=true&limit=50', (b) => { expect(b.items[0].variantCount ?? 0).toBeGreaterThanOrEqual(0); expect(b.total).toBe(STYLES + STYLES / 20); }],
      ['one size in all styles', '/products?size=8&colour=black&limit=50', (b) => expect(b.total).toBe(STYLES)],
      ['size table of a style', `/products/${one}/grid`, (b) => expect(b.variants).toHaveLength(30)],
      ['batches, 90 days', '/stock/batches?days=90', (b) => expect(b.items.length).toBeGreaterThan(0)],
      ['one batch, traced', `/stock/batches/${batch}`, (b) => expect(b.batch.id).toBe(batch)],
      ['quarantine', '/stock/holds?status=open', (b) => expect(b.items).toEqual([])],
      ['transfers', '/stock/transfers?limit=30', (b) => expect(b.items).toEqual([])],
      ['back orders', '/back-orders', (b) => expect(b.items.length).toBeGreaterThan(0)],
      ['one dealer', `/customers/${dealer}/dealer`, (b) => expect(b.purchases.bills).toBeGreaterThan(0)],
      ['sales orders', '/sales-orders?limit=30', (b) => expect(b.items.length).toBe(30)],
      ...['sizes', 'colours', 'size-curve', 'stock-ageing', 'margins', 'channels', 'batches', 'buy-sell', 'dealer-sales', 'dealer-dues', 'price-list-sales', 'dealer-items', 'order-fulfilment', 'open-orders', 'back-orders'].map((k): [string, string, (b: Json) => void] => [`report: ${k}`, `/reports/${k}`, rows]),
    ];
    const out: string[] = [];
    const slow: string[] = [];
    for (const [name, path, check] of asks) {
      const ms: number[] = [];
      let bytes = 0;
      for (let i = 0; i < TIMES; i++) {
        const t = performance.now();
        const r = await api().get(`/api/v1${path}`).set(auth(o.token));
        ms.push(performance.now() - t);
        bytes = r.text?.length ?? 0;
        if (r.status !== 200) { slow.push(`${name}: ${r.status} ${r.text.slice(0, 160)}`); break; }
        if (!i) try { check(r.body); } catch (e) { slow.push(`${name}: ${(e as Error).message.split('\n')[0]}`); }
      }
      ms.sort((a, b) => a - b);
      const typical = ms[ms.length >> 1]!;
      out.push(`${name.padEnd(24)} typical ${typical.toFixed(0).padStart(5)} ms   slowest ${ms.at(-1)!.toFixed(0).padStart(5)} ms   ${(bytes / 1024).toFixed(0).padStart(5)} KB`);
      if (typical > 1000) slow.push(`${name}: ${typical.toFixed(0)} ms`);
    }
    console.log(`\n${STYLES} styles, ${STYLES * 30} sizes, ${STYLES * 20} bills, ${STYLES * 5} batches, twice in the database; ${TIMES} requests each\n${out.join('\n')}\n`);
    expect(slow).toEqual([]);
  }, 600_000);
});
