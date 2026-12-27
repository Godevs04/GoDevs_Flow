import { experienceFor, wordsFor, type InsightKey } from '@godevsflow/shared/industry';
import { WHOLESALE_REPORTS } from './wholesale-reports';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, Prisma, rawQuery } from '../../db/client';
import type { TenantAuth } from '../../middleware/auth';
import { isDesignSql } from '../catalog/designs';
import { costOf } from '../inventory/costing';
import { branchSql, n, orgOf, range, result, type ReportInput, type ReportResult } from './report-kit';
import { STOCK_TRADE_REPORTS } from './stock-trade-reports';

/** Reports a trade needs every day. They read the same bills, stock and serials as every other report, inside the person's branches. */

const NET = (col: string) => Prisma.raw(`SUM(CASE WHEN i.kind = 'credit_note' THEN -l."${col}" ELSE l."${col}" END)`);
const inDays = (d: Date) => Math.ceil((+d - Date.now()) / 86_400_000);

async function salesBy(input: ReportInput, name: string, label: string, group: Prisma.Sql, join: Prisma.Sql): Promise<ReportResult> {
  const { from, to } = range(input);
  const canCost = evaluate(input.auth, 'catalog.price.view').allowed;
  const rows = await rawQuery<{ name: string | null; bills: bigint; qty: bigint; taxable: bigint; total: bigint; cost: bigint }>(Prisma.sql`
    SELECT ${group} AS name, COUNT(DISTINCT i.id) FILTER (WHERE i.kind = 'invoice') AS bills, ${NET('qtyMilli')} AS qty, ${NET('taxableMinor')} AS taxable, ${NET('totalMinor')} AS total, ${NET('costMinor')} AS cost
    FROM sales_invoice_lines l
    JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
    LEFT JOIN products p ON p.id = l."productId" AND p."organizationId" = l."organizationId" ${join}
    WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(input, 'i')}
    GROUP BY 1 ORDER BY total DESC`);
  const all = rows.reduce((a, r) => a + n(r.total), 0);
  return result(name, [
    { key: 'name', label }, { key: 'bills', label: 'Bills' }, { key: 'qty', label: 'Qty', qty: true }, { key: 'taxable', label: 'Net sales', money: true }, { key: 'total', label: 'Incl. tax', money: true }, { key: 'share', label: 'Share %' },
    ...(canCost ? [{ key: 'margin', label: 'Margin', money: true }] : []),
  ], rows.map((r) => ({ name: r.name ?? `No ${label.toLowerCase()}`, bills: n(r.bills), qty: n(r.qty), taxable: n(r.taxable), total: n(r.total), share: all > 0 ? Math.round((n(r.total) * 1000) / all) / 10 : 0, ...(canCost ? { margin: n(r.taxable) - n(r.cost) } : {}) })), { from, to });
}
const buildDepartments = async (input: ReportInput) => salesBy(input, 'departments', wordsFor((await db().organization.findFirst({ select: { industry: true } }))?.industry).category, Prisma.sql`c.name`, Prisma.sql`LEFT JOIN categories c ON c.id = p."categoryId" AND c."organizationId" = p."organizationId"`);
const buildBrands = (input: ReportInput) => salesBy(input, 'brands', 'Brand', Prisma.sql`NULLIF(trim(p.brand), '')`, Prisma.empty);

async function buildHours(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const rows = await rawQuery<{ hour: number; bills: bigint; sales: bigint; days: bigint }>(Prisma.sql`
    SELECT EXTRACT(HOUR FROM i.date AT TIME ZONE 'Asia/Kolkata')::int AS hour, COUNT(*) AS bills, SUM(i."totalMinor") AS sales,
           (SELECT COUNT(DISTINCT (i.date AT TIME ZONE 'Asia/Kolkata')::date) FROM sales_invoices i WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.kind = 'invoice' AND i.status <> 'void' AND i.date >= ${from} AND i.date <= ${to} ${branchSql(input, 'i')}) AS days
    FROM sales_invoices i
    WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.kind = 'invoice' AND i.status <> 'void' AND i.date >= ${from} AND i.date <= ${to} ${branchSql(input, 'i')}
    GROUP BY 1 ORDER BY 1`);
  const h = (x: number) => `${x % 12 || 12} ${x < 12 ? 'am' : 'pm'}`;
  return result('bills-by-hour', [{ key: 'hour', label: 'Hour' }, { key: 'bills', label: 'Bills' }, { key: 'perDay', label: 'Bills a day' }, { key: 'sales', label: 'Sales', money: true }, { key: 'average', label: 'Average bill', money: true }],
    rows.map((r) => ({ hour: `${h(r.hour)} to ${h((r.hour + 1) % 24)}`, bills: n(r.bills), perDay: Math.round((n(r.bills) * 10) / Math.max(1, n(r.days))) / 10, sales: n(r.sales), average: Math.round(n(r.sales) / n(r.bills)) })), { from, to });
}

/** Stock that is not moving: days since it last sold, or since it first came in when it never has. */
async function buildSlowStock(input: ReportInput): Promise<ReportResult> {
  const canValue = evaluate(input.auth, 'inventory.valuation.view').allowed;
  const rows = await rawQuery<{ name: string; sku: string; category: string | null; unit: string; qty: bigint; cost: bigint; fine: bigint | null; sold: Date | null; since: Date | null }>(Prisma.sql`
    SELECT p.name, p.sku, c.name AS category, p.unit, s.qty, p."avgCostMinor" AS cost, p."avgCostMilli" AS fine, sold.at AS sold, COALESCE(sold.at, came.at) AS since
    FROM (SELECT b."productId", SUM(b."qtyMilli") AS qty FROM stock_balances b WHERE b."organizationId" = ${orgOf(input)}::uuid ${branchSql(input, 'b')} GROUP BY 1 HAVING SUM(b."qtyMilli") > 0) s
    JOIN products p ON p.id = s."productId" AND p."organizationId" = ${orgOf(input)}::uuid AND p.status = 'active' AND p."trackInventory"
    LEFT JOIN categories c ON c.id = p."categoryId" AND c."organizationId" = p."organizationId"
    LEFT JOIN LATERAL (SELECT MAX(i.date) AS at FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
      WHERE l."organizationId" = p."organizationId" AND l."productId" = p.id AND i.kind = 'invoice' AND i.status <> 'void' ${branchSql(input, 'i')}) sold ON true
    LEFT JOIN LATERAL (SELECT MIN(m.date) AS at FROM stock_movements m WHERE m."organizationId" = p."organizationId" AND m."productId" = p.id AND m."qtyMilli" > 0 ${branchSql(input, 'm')}) came ON true
    WHERE COALESCE(sold.at, came.at) < now() - interval '30 days'
    ORDER BY since, p.name LIMIT 2000`);
  return result('slow-stock', [
    { key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'days', label: 'Days without a sale' }, { key: 'lastSold', label: 'Last sold' }, { key: 'qty', label: 'In stock', qty: true }, { key: 'unit', label: 'Unit' },
    ...(canValue ? [{ key: 'value', label: 'Value at cost', money: true }] : []),
  ], rows.map((r) => ({ name: r.name, sku: r.sku, category: r.category ?? '', days: r.since ? -inDays(r.since) : 0, lastSold: r.sold ?? 'Never', qty: n(r.qty), unit: r.unit, ...(canValue ? { value: costOf({ avgCostMinor: r.cost, avgCostMilli: r.fine }, n(r.qty)) } : {}) })));
}

/** Sizes or colours that have run out while others of the same design are still on the shelf. */
async function buildSizeGaps(input: ReportInput): Promise<ReportResult> {
  const rows = await rawQuery<{ design: string; missing: string[]; left: string[]; qty: bigint; sold: bigint }>(Prisma.sql`
    WITH v AS (
      SELECT p.id, p."variantGroupId" AS g, (SELECT string_agg(a.value, ' / ' ORDER BY a.ord) FROM jsonb_each_text(p.attributes) WITH ORDINALITY AS a(key, value, ord)) AS label,
             COALESCE((SELECT SUM(b."qtyMilli") FROM stock_balances b WHERE b."organizationId" = p."organizationId" AND b."productId" = p.id ${branchSql(input, 'b')}), 0) AS qty,
             COALESCE((SELECT SUM(l."qtyMilli") FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
               WHERE l."organizationId" = p."organizationId" AND l."productId" = p.id AND i.kind = 'invoice' AND i.status <> 'void' AND i.date >= now() - interval '30 days' ${branchSql(input, 'i')}), 0) AS sold
      FROM products p WHERE p."organizationId" = ${orgOf(input)}::uuid AND p.status = 'active' AND p."variantGroupId" IS NOT NULL AND jsonb_typeof(p.attributes) = 'object' AND p.attributes <> '{}'::jsonb)
    SELECT MIN(d.name) AS design, array_agg(v.label ORDER BY v.label) FILTER (WHERE v.qty <= 0) AS missing, array_agg(v.label ORDER BY v.label) FILTER (WHERE v.qty > 0) AS left, SUM(GREATEST(v.qty, 0)) AS qty, SUM(v.sold) AS sold
    FROM v JOIN products d ON d.id = v.g AND d."organizationId" = ${orgOf(input)}::uuid
    GROUP BY v.g HAVING COUNT(*) FILTER (WHERE v.qty <= 0) > 0 AND COUNT(*) FILTER (WHERE v.qty > 0) > 0
    ORDER BY sold DESC, design LIMIT 2000`);
  return result('size-gaps', [{ key: 'name', label: 'Design' }, { key: 'missing', label: 'Out of stock' }, { key: 'gaps', label: 'Gaps' }, { key: 'left', label: 'Still in stock' }, { key: 'qty', label: 'Pieces left', qty: true }, { key: 'sold', label: 'Sold in 30 days', qty: true }],
    rows.map((r) => ({ name: r.design, missing: r.missing.join(', '), gaps: r.missing.length, left: r.left.join(', '), qty: n(r.qty), sold: n(r.sold) })));
}

/**
 * What to buy: items at or below their reorder level, less what is already on order.
 * An item's own reorder quantity is used in whole multiples; without one, enough to reach twice the level.
 */
export async function buildReorder(input: ReportInput): Promise<ReportResult> {
  const canBuy = evaluate(input.auth, 'purchasing.receipt.view').allowed;
  const rows = await rawQuery<{ id: string; name: string; sku: string; unit: string; level: bigint; lot: bigint; qty: bigint; coming: bigint; supplierId: string | null; supplier: string | null; price: bigint | null }>(Prisma.sql`
    SELECT x.*, last."supplierId", last."supplierName" AS supplier, last."unitPriceMinor" AS price FROM (
      SELECT p.id, p.name, p.sku, p.unit, p."organizationId", p."reorderLevelMilli" AS level, p."reorderQtyMilli" AS lot, ${isDesignSql} AS design,
        COALESCE((SELECT SUM(b."qtyMilli") FROM stock_balances b WHERE b."organizationId" = p."organizationId" AND b."productId" = p.id ${branchSql(input, 'b')}), 0) AS qty,
        COALESCE((SELECT SUM(GREATEST(ol."qtyMilli" - ol."receivedQtyMilli", 0)) FROM purchase_order_lines ol JOIN purchase_orders o ON o.id = ol."orderId" AND o."organizationId" = ol."organizationId"
          WHERE ol."organizationId" = p."organizationId" AND ol."productId" = p.id AND o.status IN ('pending_approval', 'approved', 'partially_received') ${branchSql(input, 'o')}), 0) AS coming
      FROM products p WHERE p."organizationId" = ${orgOf(input)}::uuid AND p.status = 'active' AND p."trackInventory" AND p."reorderLevelMilli" > 0) x
    LEFT JOIN LATERAL (SELECT r."supplierId", r."supplierName", rl."unitPriceMinor" FROM purchase_receipt_lines rl JOIN purchase_receipts r ON r.id = rl."receiptId" AND r."organizationId" = rl."organizationId"
      WHERE rl."organizationId" = x."organizationId" AND rl."productId" = x.id AND r.kind = 'receipt' AND r.status = 'posted' ${branchSql(input, 'r')} ORDER BY r.date DESC, r.id DESC LIMIT 1) last ON true
    WHERE x.qty + x.coming <= x.level AND NOT (x.design AND x.qty = 0 AND x.coming = 0) ORDER BY last."supplierName" NULLS LAST, x.name LIMIT 2000`);
  return result('reorder', [
    { key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'qty', label: 'In stock', qty: true }, { key: 'level', label: 'Reorder at', qty: true }, { key: 'coming', label: 'On order', qty: true }, { key: 'suggested', label: 'Buy', qty: true }, { key: 'unit', label: 'Unit' },
    ...(canBuy ? [{ key: 'supplier', label: 'Last supplier' }, { key: 'price', label: 'Last price', money: true }] : []),
  ], rows.map((r) => {
    const have = n(r.qty) + n(r.coming);
    const lot = n(r.lot);
    // The multiple that brings stock above the level, not merely back to it.
    const suggested = lot > 0 ? lot * (Math.floor((n(r.level) - have) / lot) + 1) : 2 * n(r.level) - have;
    return { productId: r.id, name: r.name, sku: r.sku, qty: n(r.qty), level: n(r.level), coming: n(r.coming), suggested, unit: r.unit, ...(canBuy ? { supplierId: r.supplierId, supplier: r.supplier ?? '', price: r.price === null ? null : n(r.price) } : {}) };
  }));
}

/** Batches on the shelf that expire within 30 days, or already have. */
async function buildExpiring(input: ReportInput): Promise<ReportResult> {
  const canValue = evaluate(input.auth, 'inventory.valuation.view').allowed;
  const rows = await rawQuery<{ name: string; batch: string; expiry: Date; unit: string; qty: bigint; cost: bigint }>(Prisma.sql`
    SELECT p.name, t."batchNo" AS batch, t."expiryDate" AS expiry, p.unit, SUM(b."qtyMilli") AS qty, MIN(COALESCE(t."costMinor", p."avgCostMinor")) AS cost
    FROM stock_balances b JOIN batches t ON t.id = b."batchId" AND t."organizationId" = b."organizationId" JOIN products p ON p.id = b."productId" AND p."organizationId" = b."organizationId"
    WHERE b."organizationId" = ${orgOf(input)}::uuid AND t."expiryDate" < now() + interval '30 days' ${branchSql(input, 'b')}
    GROUP BY t.id, p.id HAVING SUM(b."qtyMilli") > 0 ORDER BY expiry, p.name LIMIT 2000`);
  return result('expiring', [{ key: 'name', label: 'Item' }, { key: 'batch', label: 'Batch' }, { key: 'expiry', label: 'Expires' }, { key: 'days', label: 'Days left' }, { key: 'qty', label: 'In stock', qty: true }, { key: 'unit', label: 'Unit' }, ...(canValue ? [{ key: 'value', label: 'Value at cost', money: true }] : [])],
    rows.map((r) => ({ name: r.name, batch: r.batch, expiry: r.expiry, days: inDays(r.expiry), qty: n(r.qty), unit: r.unit, ...(canValue ? { value: Math.round((n(r.cost) * n(r.qty)) / 1000) } : {}) })));
}

async function buildWarrantyEnding(input: ReportInput): Promise<ReportResult> {
  const rows = await rawQuery<{ name: string; serial: string; until: Date; customer: string | null; phone: string | null; number: string; sold: Date }>(Prisma.sql`
    SELECT p.name, s."serialNo" AS serial, s."warrantyUntil" AS until, i."customerName" AS customer, i."customerPhone" AS phone, i.number, i.date AS sold
    FROM serials s JOIN products p ON p.id = s."productId" AND p."organizationId" = s."organizationId"
    JOIN sales_invoices i ON i."organizationId" = s."organizationId" AND i.id::text = s.sale->>'invoiceId'
    WHERE s."organizationId" = ${orgOf(input)}::uuid AND s.status = 'sold' AND s."warrantyUntil" >= now() AND s."warrantyUntil" < now() + interval '30 days' ${branchSql(input, 'i')}
    ORDER BY until, p.name LIMIT 2000`);
  return result('warranty-ending', [{ key: 'name', label: 'Product' }, { key: 'serial', label: 'Serial / IMEI' }, { key: 'until', label: 'Warranty ends' }, { key: 'days', label: 'Days left' }, { key: 'customer', label: 'Customer' }, { key: 'phone', label: 'Phone' }, { key: 'number', label: 'Bill' }, { key: 'sold', label: 'Sold on' }],
    rows.map((r) => ({ name: r.name, serial: r.serial, until: r.until, days: inDays(r.until), customer: r.customer ?? 'Walk-in', phone: r.phone ?? '', number: r.number, sold: r.sold })));
}

/** What each offer gave away, and the bills it was part of. */
async function buildOffers(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const rows = await rawQuery<{ name: string; bills: bigint; times: bigint; saving: bigint; sales: bigint }>(Prisma.sql`
    SELECT o.name, COUNT(*) AS bills, SUM(g.times) AS times, SUM(g."savingMinor") AS saving, SUM(i."totalMinor") AS sales
    FROM sales_invoice_promotions g JOIN sales_invoices i ON i.id = g."invoiceId" AND i."organizationId" = g."organizationId" JOIN promotions o ON o.id = g."promotionId" AND o."organizationId" = g."organizationId"
    WHERE g."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(input, 'i')}
    GROUP BY o.id, o.name ORDER BY saving DESC`);
  return result('offers', [{ key: 'name', label: 'Offer' }, { key: 'bills', label: 'Bills' }, { key: 'times', label: 'Times given' }, { key: 'saving', label: 'Given to customers', money: true }, { key: 'sales', label: 'Total of those bills', money: true }],
    rows.map((r) => ({ name: r.name, bills: n(r.bills), times: n(r.times), saving: n(r.saving), sales: n(r.sales) })), { from, to });
}

type TradeReport = { label: string; permission: string; build: (input: ReportInput) => Promise<ReportResult> };
export const TRADE_REPORTS = {
  departments: { label: 'Category sales', permission: 'pos.report.view', build: buildDepartments },
  brands: { label: 'Brand sales', permission: 'pos.report.view', build: buildBrands },
  hours: { label: 'Bills by hour', permission: 'pos.report.view', build: buildHours },
  offers: { label: 'Offers given', permission: 'pos.report.view', build: buildOffers },
  'slow-stock': { label: 'Slow stock', permission: 'inventory.stock.view', build: buildSlowStock },
  'size-gaps': { label: 'Size gaps', permission: 'inventory.stock.view', build: buildSizeGaps },
  reorder: { label: 'What to reorder', permission: 'inventory.stock.view', build: buildReorder },
  expiring: { label: 'Expiring stock', permission: 'inventory.stock.view', build: buildExpiring },
  'warranty-ending': { label: 'Warranty ending', permission: 'electronics.warranty.view', build: buildWarrantyEnding },
  ...STOCK_TRADE_REPORTS,
  ...WHOLESALE_REPORTS,
} satisfies Record<string, TradeReport>;

// ---------------------------------------------------------------- home figures

/** One figure, or one short list, drawn the same way on the website and the phone. */
export interface InsightRow { name: string; note?: string; value: number; kind: 'money' | 'qty' | 'count' | 'days'; unit?: string }
export interface Insight { key: InsightKey; title: string; value?: number; kind?: 'money' | 'count'; note?: string; rows?: InsightRow[]; empty?: string; /** The full report behind it. */ report?: string }
type Build = (input: ReportInput) => Promise<Omit<Insight, 'key'>>;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const since = (input: ReportInput, days: number): ReportInput => ({ auth: input.auth, query: { branchId: input.query.branchId, from: day(1 - days), to: day(0) } });
const TOP = 5;
const S = (r: Record<string, unknown>, k: string) => String(r[k] ?? '');
const N = (r: Record<string, unknown>, k: string) => Number(r[k] ?? 0);

async function week(input: ReportInput) {
  const { from, to } = range(since(input, 7));
  const [r] = await rawQuery<{ bills: bigint; sales: bigint; lines: bigint }>(Prisma.sql`
    SELECT COUNT(*) AS bills, SUM(i."totalMinor") AS sales, SUM((SELECT COUNT(*) FROM sales_invoice_lines l WHERE l."invoiceId" = i.id AND l."organizationId" = i."organizationId")) AS lines
    FROM sales_invoices i WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.kind = 'invoice' AND i.status <> 'void' AND i.date >= ${from} AND i.date <= ${to} ${branchSql(input, 'i')}`);
  return { bills: n(r?.bills), sales: n(r?.sales), lines: n(r?.lines) };
}
const branchWhere = (input: ReportInput) => branchSql(input, 'x');

const INSIGHTS: Record<InsightKey, { permission: string; build: Build }> = {
  average_bill: { permission: 'pos.report.view', build: async (i) => { const w = await week(i); return { title: 'Average bill', kind: 'money', value: w.bills ? Math.round(w.sales / w.bills) : 0, note: `${w.bills} ${w.bills === 1 ? 'bill' : 'bills'} in 7 days` }; } },
  items_per_bill: { permission: 'pos.report.view', build: async (i) => { const w = await week(i); return { title: 'Items on a bill', kind: 'count', value: w.bills ? Math.round((w.lines * 10) / w.bills) / 10 : 0, note: 'Average over 7 days' }; } },
  best_items: { permission: 'pos.report.view', build: async (i) => {
    const { from, to } = range(since(i, 30));
    const rows = await rawQuery<{ name: string; qty: bigint; total: bigint }>(Prisma.sql`
      SELECT MIN(COALESCE(g.name, p.name, l.name)) AS name, ${NET('qtyMilli')} AS qty, ${NET('totalMinor')} AS total
      FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
      LEFT JOIN products p ON p.id = l."productId" AND p."organizationId" = l."organizationId" LEFT JOIN products g ON g.id = p."variantGroupId" AND g."organizationId" = p."organizationId"
      WHERE i."organizationId" = ${orgOf(i)}::uuid AND i.status <> 'void' AND i.date >= ${from} AND i.date <= ${to} ${branchSql(i, 'i')}
      GROUP BY COALESCE(p."variantGroupId", l."productId") ORDER BY total DESC LIMIT ${TOP}`);
    return { title: 'Best sellers, 30 days', report: 'item-sales', empty: 'Your best sellers appear here after the first bills.', rows: rows.map((r) => ({ name: r.name, note: `${(n(r.qty) / 1000).toLocaleString('en-IN')} sold`, value: n(r.total), kind: 'money' })) };
  } },
  departments: { permission: 'pos.report.view', build: async (i) => ({ title: 'Sales by department, 7 days', report: 'departments', empty: 'Sales by department appear here after the first bills.', rows: (await buildDepartments(since(i, 7))).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: `${N(r, 'share')}% of sales`, value: N(r, 'total'), kind: 'money' })) }) },
  brands: { permission: 'pos.report.view', build: async (i) => ({ title: 'Sales by brand, 30 days', report: 'brands', empty: 'Enter the brand on your products to compare them here.', rows: (await buildBrands(since(i, 30))).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: `${N(r, 'share')}% of sales`, value: N(r, 'total'), kind: 'money' })) }) },
  bills_by_hour: { permission: 'pos.report.view', build: async (i) => ({ title: 'Busiest hours, 7 days', report: 'hours', empty: 'Your busy hours appear here after the first bills.', rows: (await buildHours(since(i, 7))).rows.sort((a, b) => N(b, 'bills') - N(a, 'bills')).slice(0, TOP).map((r) => ({ name: S(r, 'hour'), note: `${N(r, 'perDay')} a day`, value: N(r, 'bills'), kind: 'count' })) }) },
  slow_stock: { permission: 'inventory.stock.view', build: async (i) => ({ title: 'Not selling', report: 'slow-stock', empty: 'Everything in stock has sold in the last 30 days.', rows: (await buildSlowStock(i)).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: `${(N(r, 'qty') / 1000).toLocaleString('en-IN')} ${S(r, 'unit')} in stock`, value: N(r, 'days'), kind: 'days' })) }) },
  size_gaps: { permission: 'inventory.stock.view', build: async (i) => ({ title: 'Sizes out of stock', report: 'size-gaps', empty: 'No design has a missing size.', rows: (await buildSizeGaps(i)).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: S(r, 'missing'), value: N(r, 'gaps'), kind: 'count' })) }) },
  reorder: { permission: 'inventory.stock.view', build: async (i) => ({ title: 'Time to reorder', report: 'reorder', empty: 'Everything is above its reorder level.', rows: (await buildReorder(i)).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: `Buy ${(N(r, 'suggested') / 1000).toLocaleString('en-IN')} ${S(r, 'unit')}`, value: N(r, 'qty'), kind: 'qty', unit: S(r, 'unit') })) }) },
  expiring: { permission: 'inventory.stock.view', build: async (i) => ({ title: 'Expiring within 30 days', report: 'expiring', empty: 'No batch expires in the next 30 days.', rows: (await buildExpiring(i)).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: N(r, 'days') < 0 ? 'Expired' : `${N(r, 'days')} days left`, value: N(r, 'qty'), kind: 'qty', unit: S(r, 'unit') })) }) },
  warranty_ending: { permission: 'electronics.warranty.view', build: async (i) => ({ title: 'Warranty ending within 30 days', report: 'warranty-ending', empty: 'No warranty ends in the next 30 days.', rows: (await buildWarrantyEnding(i)).rows.slice(0, TOP).map((r) => ({ name: S(r, 'name'), note: `${S(r, 'customer')}, ${S(r, 'serial')}`, value: N(r, 'days'), kind: 'days' })) }) },
  open_repairs: { permission: 'services.job.view', build: async (i) => {
    const [r] = await rawQuery<{ open: bigint; late: bigint; ready: bigint }>(Prisma.sql`
      SELECT COUNT(*) AS open, COUNT(*) FILTER (WHERE x."promisedAt" < now() AND x.status <> 'ready') AS late, COUNT(*) FILTER (WHERE x.status = 'ready') AS ready
      FROM job_cards x WHERE x."organizationId" = ${orgOf(i)}::uuid AND x.status NOT IN ('delivered', 'cancelled') ${branchWhere(i)}`);
    return { title: 'Open repairs', kind: 'count', value: n(r?.open), note: `${n(r?.ready)} ready, ${n(r?.late)} late` };
  } },
  open_claims: { permission: 'electronics.claim.view', build: async (i) => {
    const [r] = await rawQuery<{ open: bigint; late: bigint }>(Prisma.sql`
      SELECT COUNT(*) AS open, COUNT(*) FILTER (WHERE x."expectedAt" < now()) AS late
      FROM supplier_claims x WHERE x."organizationId" = ${orgOf(i)}::uuid AND x.status <> 'closed' ${branchWhere(i)}`);
    return { title: 'Claims with suppliers', kind: 'count', value: n(r?.open), note: n(r?.late) ? `${n(r?.late)} past the expected date` : 'Waiting for an answer or a return' };
  } },
};
export const INSIGHT_PERMISSIONS = [...new Set(Object.values(INSIGHTS).map((x) => x.permission))];

export async function buildInsights(input: { auth: TenantAuth; query: Record<string, unknown> }): Promise<{ industry: string | null; items: Insight[] }> {
  const org = await db().organization.findFirstOrThrow({ select: { industry: true } });
  const x = experienceFor(org.industry);
  if (!x) return { industry: null, items: [] };
  const mine = x.insights.filter((k) => evaluate(input.auth, INSIGHTS[k].permission).allowed);
  return { industry: x.key, items: await Promise.all(mine.map(async (key) => ({ key, ...(await INSIGHTS[key].build(input)) }))) };
}
