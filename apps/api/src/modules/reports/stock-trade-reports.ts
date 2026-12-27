/** Reports for goods with sizes and colours, and for goods with batches. They read the same bills, receipts and stock movements as every other report. */
import { compareSizes, isColourAxis, isSizeAxis } from '@godevsflow/shared/industry';
import { evaluate } from '@godevsflow/shared/permissions';
import { Prisma, rawQuery } from '../../db/client';
import { AppError } from '../../lib/errors';
import { branchSql, n, orgOf, range, result, type ReportInput, type ReportResult } from './report-kit';

type Raw = { attributes: unknown; sold: bigint | null; total: bigint | null; qty: bigint | null; design: string; product: string };
const share = (part: number, all: number) => (all > 0 ? Math.round((part * 1000) / all) / 10 : 0);
const axisValue = (attributes: unknown, isAxis: (name: string) => boolean) => Object.entries((attributes ?? {}) as Record<string, string>).find(([k]) => isAxis(k))?.[1] ?? null;
const canValue = (input: ReportInput) => evaluate(input.auth, 'inventory.valuation.view').allowed;

/** Every variant with what it sold in the period (returns taken off) and what is in stock now. */
const variants = (input: ReportInput) => {
  const { from, to } = range(input);
  return rawQuery<Raw>(Prisma.sql`
    SELECT p.attributes, p.name AS product, COALESCE(d.name, p.name) AS design, s.sold, s.total, b.qty
    FROM products p LEFT JOIN products d ON d.id = p."variantGroupId" AND d."organizationId" = p."organizationId"
    LEFT JOIN (SELECT l."productId", SUM(CASE WHEN i.kind = 'credit_note' THEN -l."qtyMilli" ELSE l."qtyMilli" END) AS sold, SUM(CASE WHEN i.kind = 'credit_note' THEN -l."taxableMinor" ELSE l."taxableMinor" END) AS total
      FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
      WHERE l."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(input, 'i')} GROUP BY 1) s ON s."productId" = p.id
    LEFT JOIN (SELECT b."productId", SUM(b."qtyMilli") AS qty FROM stock_balances b WHERE b."organizationId" = ${orgOf(input)}::uuid ${branchSql(input, 'b')} GROUP BY 1) b ON b."productId" = p.id
    WHERE p."organizationId" = ${orgOf(input)}::uuid AND jsonb_typeof(p.attributes) = 'object' AND p.attributes <> '{}'::jsonb AND (s.sold IS NOT NULL OR b.qty <> 0)`);
};

async function byAxis(input: ReportInput, name: string, label: string, isAxis: (axis: string) => boolean, order: (a: string, b: string) => number): Promise<ReportResult> {
  const sums = new Map<string, { sold: number; total: number; qty: number }>();
  for (const r of await variants(input)) {
    const v = axisValue(r.attributes, isAxis);
    if (!v) continue;
    const s = sums.get(v) ?? { sold: 0, total: 0, qty: 0 };
    sums.set(v, { sold: s.sold + n(r.sold), total: s.total + n(r.total), qty: s.qty + n(r.qty) });
  }
  const rows = [...sums].sort((a, b) => order(a[0], b[0]));
  const sold = rows.reduce((a, [, r]) => a + r.sold, 0);
  const qty = rows.reduce((a, [, r]) => a + r.qty, 0);
  return result(name, [
    { key: 'name', label }, { key: 'sold', label: 'Sold', qty: true }, { key: 'soldShare', label: 'Share of sales %' }, { key: 'total', label: 'Net sales', money: true },
    { key: 'qty', label: 'In stock', qty: true }, { key: 'stockShare', label: 'Share of stock %' },
  ], rows.map(([v, r]) => ({ name: v, sold: r.sold, soldShare: share(r.sold, sold), total: r.total, qty: r.qty, stockShare: share(r.qty, qty) })), { ...range(input) });
}
const buildSizes = (input: ReportInput) => byAxis(input, 'sizes', 'Size', isSizeAxis, compareSizes);
const buildColours = (input: ReportInput) => byAxis(input, 'colours', 'Colour', isColourAxis, (a, b) => a.localeCompare(b));

/** For each design, which sizes went and which stayed on the shelf. */
async function buildSizeCurve(input: ReportInput): Promise<ReportResult> {
  const sums = new Map<string, { name: string; size: string; sold: number; qty: number }>();
  for (const r of await variants(input)) {
    const size = axisValue(r.attributes, isSizeAxis);
    if (!size) continue;
    const key = `${r.design}\n${size}`;
    const s = sums.get(key) ?? { name: r.design, size, sold: 0, qty: 0 };
    sums.set(key, { ...s, sold: s.sold + n(r.sold), qty: s.qty + n(r.qty) });
  }
  return result('size-curve', [{ key: 'name', label: 'Design' }, { key: 'size', label: 'Size' }, { key: 'sold', label: 'Sold', qty: true }, { key: 'qty', label: 'Left', qty: true }, { key: 'through', label: 'Sold of all %' }],
    [...sums.values()].sort((a, b) => a.name.localeCompare(b.name) || compareSizes(a.size, b.size)).slice(0, 5000).map((r) => ({ ...r, through: share(Math.max(0, r.sold), Math.max(0, r.sold) + Math.max(0, r.qty)) })), { ...range(input) });
}

/**
 * How long the goods on the shelf have been there. What is in stock now is taken to be the last that came in, as goods are sold
 * oldest first. Goods a customer brought back do not count as new; goods sent between branches do, when one branch is looked at.
 * Read in one pass: joining the parts instead makes the time grow with the square of the items.
 */
async function buildStockAgeing(input: ReportInput): Promise<ReportResult> {
  const branch = branchSql(input, 'm');
  const inward = branch === Prisma.empty ? Prisma.sql`AND m.type NOT IN ('sale_return', 'transfer_in')` : Prisma.sql`AND m.type <> 'sale_return'`;
  const rows = await rawQuery<{ name: string; sku: string; unit: string; qty: bigint; cost: bigint; a: bigint; b: bigint; c: bigint; d: bigint }>(Prisma.sql`
    WITH x AS (SELECT b."productId", b."qtyMilli" AS held, NULL::timestamptz AS date, NULL::uuid AS id, 0::bigint AS qty FROM stock_balances b WHERE b."organizationId" = ${orgOf(input)}::uuid ${branchSql(input, 'b')}
      UNION ALL SELECT m."productId", 0, m.date, m.id, m."qtyMilli" FROM stock_movements m WHERE m."organizationId" = ${orgOf(input)}::uuid AND m."qtyMilli" > 0 ${inward} ${branch}),
    w AS (SELECT x."productId", x.date, x.qty, SUM(x.held) OVER (PARTITION BY x."productId") AS held,
      COALESCE(SUM(x.qty) OVER (PARTITION BY x."productId" ORDER BY x.date DESC NULLS FIRST, x.id DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS later FROM x),
    k AS (SELECT w."productId", MAX(w.held) AS held, SUM(LEAST(w.qty, w.held - w.later)) FILTER (WHERE w.later < w.held AND w.date >= now() - interval '30 days') AS a,
      SUM(LEAST(w.qty, w.held - w.later)) FILTER (WHERE w.later < w.held AND w.date < now() - interval '30 days' AND w.date >= now() - interval '90 days') AS b,
      SUM(LEAST(w.qty, w.held - w.later)) FILTER (WHERE w.later < w.held AND w.date < now() - interval '90 days' AND w.date >= now() - interval '180 days') AS c,
      SUM(LEAST(w.qty, w.held - w.later)) FILTER (WHERE w.later < w.held AND w.date < now() - interval '180 days') AS d FROM w GROUP BY w."productId" HAVING MAX(w.held) > 0)
    SELECT p.name, p.sku, p.unit, k.held AS qty, p."avgCostMinor" AS cost, COALESCE(k.a, 0) AS a, COALESCE(k.b, 0) AS b, COALESCE(k.c, 0) AS c, COALESCE(k.d, 0) AS d
    FROM k JOIN products p ON p.id = k."productId" AND p."organizationId" = ${orgOf(input)}::uuid
    ORDER BY COALESCE(k.d, 0) DESC, COALESCE(k.c, 0) DESC, COALESCE(k.b, 0) DESC, p.name LIMIT 5000`);
  const value = canValue(input);
  return result('stock-ageing', [
    { key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'qty', label: 'In stock', qty: true }, { key: 'a', label: 'Up to 30 days', qty: true }, { key: 'b', label: '31 to 90 days', qty: true },
    { key: 'c', label: '91 to 180 days', qty: true }, { key: 'd', label: 'Over 180 days', qty: true }, { key: 'unit', label: 'Unit' }, ...(value ? [{ key: 'value', label: 'Value at cost', money: true }] : []),
  ], rows.map((r) => ({ name: r.name, sku: r.sku, qty: n(r.qty), a: n(r.a), b: n(r.b), c: n(r.c), d: n(r.d), unit: r.unit, ...(value ? { value: Math.round((n(r.cost) * n(r.qty)) / 1000) } : {}) })));
}

/** What each design or product earned: net sales less what the goods cost when they were sold. */
async function buildMargins(input: ReportInput): Promise<ReportResult> {
  if (!evaluate(input.auth, 'catalog.price.view').allowed) throw new AppError('FORBIDDEN', 'You cannot see cost prices', { permission: 'catalog.price.view' });
  const { from, to } = range(input);
  const rows = await rawQuery<{ name: string; brand: string | null; qty: bigint; taxable: bigint; cost: bigint }>(Prisma.sql`
    SELECT MIN(COALESCE(d.name, p.name, l.name)) AS name, MIN(COALESCE(d.brand, p.brand)) AS brand, SUM(CASE WHEN i.kind = 'credit_note' THEN -l."qtyMilli" ELSE l."qtyMilli" END) AS qty,
      SUM(CASE WHEN i.kind = 'credit_note' THEN -l."taxableMinor" ELSE l."taxableMinor" END) AS taxable, SUM(CASE WHEN i.kind = 'credit_note' THEN -l."costMinor" ELSE l."costMinor" END) AS cost
    FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
    LEFT JOIN products p ON p.id = l."productId" AND p."organizationId" = l."organizationId" LEFT JOIN products d ON d.id = p."variantGroupId" AND d."organizationId" = p."organizationId"
    WHERE l."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(input, 'i')}
    GROUP BY COALESCE(p."variantGroupId", l."productId") ORDER BY taxable DESC LIMIT 5000`);
  return result('margins', [{ key: 'name', label: 'Item' }, { key: 'brand', label: 'Brand' }, { key: 'qty', label: 'Sold', qty: true }, { key: 'taxable', label: 'Net sales', money: true }, { key: 'cost', label: 'Cost', money: true }, { key: 'margin', label: 'Margin', money: true }, { key: 'rate', label: 'Margin %' }],
    rows.map((r) => ({ name: r.name, brand: r.brand ?? '', qty: n(r.qty), taxable: n(r.taxable), cost: n(r.cost), margin: n(r.taxable) - n(r.cost), rate: share(n(r.taxable) - n(r.cost), n(r.taxable)) })), { from, to });
}

/** What came back, in which state, and how much of it was exchanged. The credit note of an exchange carries the exchange's key. */
async function buildReturns(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const rows = await rawQuery<{ name: string; sold: bigint; back: bigint; exchanged: bigint; damaged: bigint; checking: bigint; total: bigint }>(Prisma.sql`
    SELECT MIN(COALESCE(p.name, l.name)) AS name, SUM(l."qtyMilli") FILTER (WHERE i.kind = 'invoice') AS sold, SUM(l."qtyMilli") FILTER (WHERE i.kind = 'credit_note') AS back,
      SUM(l."qtyMilli") FILTER (WHERE i.kind = 'credit_note' AND i."idempotencyKey" LIKE 'exchange:%') AS exchanged, SUM(l."qtyMilli") FILTER (WHERE l."returnCondition" = 'damaged') AS damaged,
      SUM(l."qtyMilli") FILTER (WHERE l."returnCondition" = 'quarantine') AS checking, SUM(l."totalMinor") FILTER (WHERE i.kind = 'credit_note') AS total
    FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId" LEFT JOIN products p ON p.id = l."productId" AND p."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(input, 'i')}
    GROUP BY l."productId" HAVING SUM(l."qtyMilli") FILTER (WHERE i.kind = 'credit_note') > 0 ORDER BY back DESC, name LIMIT 5000`);
  return result('returns', [{ key: 'name', label: 'Item' }, { key: 'sold', label: 'Sold', qty: true }, { key: 'back', label: 'Came back', qty: true }, { key: 'rate', label: 'Came back %' }, { key: 'exchanged', label: 'Exchanged', qty: true }, { key: 'damaged', label: 'Damaged', qty: true }, { key: 'checking', label: 'To be checked', qty: true }, { key: 'total', label: 'Value', money: true }],
    rows.map((r) => ({ name: r.name, sold: n(r.sold), back: n(r.back), rate: share(n(r.back), n(r.sold)), exchanged: n(r.exchanged), damaged: n(r.damaged), checking: n(r.checking), total: n(r.total) })), { from, to });
}

/** Dealers against the counter. A customer counts as a dealer by the wholesale price or a price list he has today. */
async function buildChannels(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const cost = evaluate(input.auth, 'catalog.price.view').allowed;
  const rows = await rawQuery<{ dealer: boolean; bills: bigint; buyers: bigint; taxable: bigint; cost: bigint; due: bigint }>(Prisma.sql`
    SELECT (COALESCE(i."sourceKind", '') = 'sales_order' OR COALESCE(c."priceTier"::text, '') = 'wholesale' OR c."priceListId" IS NOT NULL) AS dealer, COUNT(*) FILTER (WHERE i.kind = 'invoice') AS bills, COUNT(DISTINCT i."customerId") AS buyers,
      SUM(CASE WHEN i.kind = 'credit_note' THEN -i."taxableMinor" ELSE i."taxableMinor" END) AS taxable, SUM(CASE WHEN i.kind = 'credit_note' THEN -i."costMinor" ELSE i."costMinor" END) AS cost, COALESCE(SUM(i."balanceMinor") FILTER (WHERE i.kind = 'invoice'), 0) AS due
    FROM sales_invoices i LEFT JOIN customers c ON c.id = i."customerId" AND c."organizationId" = i."organizationId"
    WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(input, 'i')} GROUP BY 1 ORDER BY 1 DESC`);
  const all = rows.reduce((a, r) => a + n(r.taxable), 0);
  return result('channels', [{ key: 'name', label: 'Sold to' }, { key: 'bills', label: 'Bills' }, { key: 'buyers', label: 'Customers' }, { key: 'taxable', label: 'Net sales', money: true }, { key: 'share', label: 'Share %' }, { key: 'due', label: 'Still to be paid', money: true }, ...(cost ? [{ key: 'margin', label: 'Margin', money: true }] : [])],
    rows.map((r) => ({ name: r.dealer ? 'Dealers (wholesale)' : 'Counter (retail)', bills: n(r.bills), buyers: n(r.buyers), taxable: n(r.taxable), share: share(n(r.taxable), all), due: n(r.due), ...(cost ? { margin: n(r.taxable) - n(r.cost) } : {}) })), { from, to });
}

/** What was bought from whom, what was refused or sent back, and orders that came later than promised. */
async function buildSuppliers(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const rows = await rawQuery<{ name: string; bills: bigint; qty: bigint | null; refused: bigint | null; back: bigint | null; taxable: bigint | null; returned: bigint | null; due: bigint | null; orders: bigint; late: bigint }>(Prisma.sql`
    WITH r AS (SELECT r.id, r."supplierId", r.kind, r."taxableMinor", r."balanceMinor", r."purchaseOrderId", r.date FROM purchase_receipts r
        WHERE r."organizationId" = ${orgOf(input)}::uuid AND r.status = 'posted' AND r.date >= ${from} AND r.date <= ${to} ${branchSql(input, 'r')}),
      l AS (SELECT r."supplierId", SUM(l."qtyMilli" + l."freeQtyMilli") FILTER (WHERE r.kind = 'receipt') AS qty, SUM(l."rejectedQtyMilli") AS refused, SUM(l."qtyMilli") FILTER (WHERE r.kind <> 'receipt') AS back FROM purchase_receipt_lines l JOIN r ON r.id = l."receiptId" WHERE l."organizationId" = ${orgOf(input)}::uuid GROUP BY 1),
      o AS (SELECT x."supplierId", COUNT(*) AS orders, COUNT(*) FILTER (WHERE x.late) AS late FROM (SELECT o."supplierId", o.id, COALESCE(MAX(r.date) >= o."expectedDate" + interval '1 day', false) AS late FROM r JOIN purchase_orders o ON o.id = r."purchaseOrderId" AND o."organizationId" = ${orgOf(input)}::uuid WHERE r.kind = 'receipt' GROUP BY o.id, o."supplierId", o."expectedDate") x GROUP BY 1)
    SELECT s.name, COUNT(*) FILTER (WHERE r.kind = 'receipt') AS bills, MAX(l.qty) AS qty, MAX(l.refused) AS refused, MAX(l.back) AS back, SUM(r."taxableMinor") FILTER (WHERE r.kind = 'receipt') AS taxable, SUM(r."taxableMinor") FILTER (WHERE r.kind <> 'receipt') AS returned,
      SUM(r."balanceMinor") FILTER (WHERE r.kind = 'receipt') AS due, COALESCE(MAX(o.orders), 0) AS orders, COALESCE(MAX(o.late), 0) AS late
    FROM r JOIN suppliers s ON s.id = r."supplierId" AND s."organizationId" = ${orgOf(input)}::uuid LEFT JOIN l ON l."supplierId" = s.id LEFT JOIN o ON o."supplierId" = s.id
    GROUP BY s.id ORDER BY taxable DESC NULLS LAST, s.name LIMIT 5000`);
  return result('suppliers', [{ key: 'name', label: 'Supplier' }, { key: 'bills', label: 'Deliveries' }, { key: 'qty', label: 'Units received', qty: true }, { key: 'taxable', label: 'Bought', money: true }, { key: 'refused', label: 'Refused at the door', qty: true }, { key: 'back', label: 'Sent back', qty: true }, { key: 'returned', label: 'Value sent back', money: true }, { key: 'orders', label: 'Orders' }, { key: 'late', label: 'Orders late' }, { key: 'due', label: 'To be paid', money: true }],
    rows.map((r) => ({ name: r.name, bills: n(r.bills), qty: n(r.qty), taxable: n(r.taxable), refused: n(r.refused), back: n(r.back), returned: n(r.returned), orders: n(r.orders), late: n(r.late), due: n(r.due) })), { from, to });
}

/** Every batch in stock, with its dates and whether it may be sold. */
async function buildBatches(input: ReportInput): Promise<ReportResult> {
  const value = canValue(input);
  const rows = await rawQuery<{ name: string; batch: string; status: string; expiry: Date | null; best: Date | null; supplier: string | null; unit: string; qty: bigint; held: bigint | null; cost: bigint }>(Prisma.sql`
    SELECT p.name, t."batchNo" AS batch, t.status::text AS status, t."expiryDate" AS expiry, t."bestBeforeDate" AS best, s.name AS supplier, p.unit, SUM(b."qtyMilli") AS qty, MIN(COALESCE(t."costMinor", p."avgCostMinor")) AS cost,
      (SELECT SUM(h."qtyMilli") FROM stock_holds h WHERE h."organizationId" = t."organizationId" AND h."batchId" = t.id AND h.status = 'open' ${branchSql(input, 'h')}) AS held
    FROM stock_balances b JOIN batches t ON t.id = b."batchId" AND t."organizationId" = b."organizationId" JOIN products p ON p.id = b."productId" AND p."organizationId" = b."organizationId" LEFT JOIN suppliers s ON s.id = t."supplierId" AND s."organizationId" = t."organizationId"
    WHERE b."organizationId" = ${orgOf(input)}::uuid ${branchSql(input, 'b')} GROUP BY t.id, p.id, s.id HAVING SUM(b."qtyMilli") > 0 ORDER BY COALESCE(t."expiryDate", t."bestBeforeDate") NULLS LAST, p.name LIMIT 5000`);
  const state = (r: (typeof rows)[number]) => (r.status === 'recalled' ? 'Recalled' : r.status === 'quarantined' ? 'Quarantined' : r.expiry && +r.expiry < Date.now() ? 'Expired' : 'For sale');
  return result('batches', [{ key: 'name', label: 'Item' }, { key: 'batch', label: 'Batch' }, { key: 'state', label: 'State' }, { key: 'expiry', label: 'Expires' }, { key: 'best', label: 'Best before' }, { key: 'supplier', label: 'Supplier' }, { key: 'qty', label: 'In stock', qty: true }, { key: 'held', label: 'Set aside', qty: true }, { key: 'unit', label: 'Unit' }, ...(value ? [{ key: 'value', label: 'Value at cost', money: true }] : [])],
    rows.map((r) => ({ name: r.name, batch: r.batch, state: state(r), expiry: r.expiry ?? '', best: r.best ?? '', supplier: r.supplier ?? '', qty: n(r.qty), held: n(r.held), unit: r.unit, ...(value ? { value: Math.round((n(r.cost) * n(r.qty)) / 1000) } : {}) })));
}

const REASONS: Record<string, string> = { damage: 'Damaged', expiry: 'Expired', theft: 'Missing', wastage: 'Wasted', correction: 'Corrected', count: 'Stock count', other: 'Other' };
/** Goods that left or came without a sale or a purchase, by reason. */
async function buildLosses(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const value = canValue(input);
  const rows = await rawQuery<{ name: string; reason: string; times: bigint; qty: bigint; value: bigint }>(Prisma.sql`
    SELECT MIN(l.name) AS name, a.reason::text AS reason, COUNT(DISTINCT a.id) AS times, SUM(l."qtyMilli") AS qty, SUM(round(l."unitCostMinor" * l."qtyMilli" / 1000.0)) AS value
    FROM stock_adjustment_lines l JOIN stock_adjustments a ON a.id = l."adjustmentId" AND a."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${orgOf(input)}::uuid AND a.reason <> 'opening' AND a.date >= ${from} AND a.date <= ${to} ${branchSql(input, 'a')} GROUP BY l."productId", a.reason ORDER BY value, name LIMIT 5000`);
  return result('losses', [{ key: 'name', label: 'Item' }, { key: 'reason', label: 'Reason' }, { key: 'times', label: 'Times' }, { key: 'qty', label: 'Change', qty: true }, ...(value ? [{ key: 'value', label: 'Value at cost', money: true }] : [])],
    rows.map((r) => ({ name: r.name, reason: REASONS[r.reason] ?? r.reason, times: n(r.times), qty: n(r.qty), ...(value ? { value: n(r.value) } : {}) })), { from, to });
}

/** Bought against sold in the period: what builds up on the shelf and what runs out. */
async function buildBuySell(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const rows = await rawQuery<{ name: string; unit: string; bought: bigint | null; spent: bigint | null; sold: bigint | null; earned: bigint | null; qty: bigint | null }>(Prisma.sql`
    SELECT p.name, p.unit, b.qty AS bought, b.total AS spent, s.qty AS sold, s.total AS earned, k.qty
    FROM products p
    LEFT JOIN (SELECT l."productId", SUM(CASE WHEN r.kind = 'receipt' THEN l."qtyMilli" + l."freeQtyMilli" ELSE -l."qtyMilli" END) AS qty, SUM(CASE WHEN r.kind = 'receipt' THEN l."taxableMinor" ELSE -l."taxableMinor" END) AS total
      FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.id = l."receiptId" AND r."organizationId" = l."organizationId" WHERE l."organizationId" = ${orgOf(input)}::uuid AND r.status = 'posted' AND r.date >= ${from} AND r.date <= ${to} ${branchSql(input, 'r')} GROUP BY 1) b ON b."productId" = p.id
    LEFT JOIN (SELECT l."productId", SUM(CASE WHEN i.kind = 'credit_note' THEN -l."qtyMilli" ELSE l."qtyMilli" END) AS qty, SUM(CASE WHEN i.kind = 'credit_note' THEN -l."taxableMinor" ELSE l."taxableMinor" END) AS total
      FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId" WHERE l."organizationId" = ${orgOf(input)}::uuid AND i.status <> 'void' AND i.date >= ${from} AND i.date <= ${to} ${branchSql(input, 'i')} GROUP BY 1) s ON s."productId" = p.id
    LEFT JOIN (SELECT b."productId", SUM(b."qtyMilli") AS qty FROM stock_balances b WHERE b."organizationId" = ${orgOf(input)}::uuid ${branchSql(input, 'b')} GROUP BY 1) k ON k."productId" = p.id
    WHERE p."organizationId" = ${orgOf(input)}::uuid AND (b.qty IS NOT NULL OR s.qty IS NOT NULL) ORDER BY COALESCE(b.qty, 0) - COALESCE(s.qty, 0) DESC, p.name LIMIT 5000`);
  return result('buy-sell', [{ key: 'name', label: 'Item' }, { key: 'bought', label: 'Bought', qty: true }, { key: 'spent', label: 'Bought for', money: true }, { key: 'sold', label: 'Sold', qty: true }, { key: 'earned', label: 'Sold for', money: true }, { key: 'more', label: 'Bought more than sold', qty: true }, { key: 'qty', label: 'In stock now', qty: true }, { key: 'unit', label: 'Unit' }],
    rows.map((r) => ({ name: r.name, bought: n(r.bought), spent: n(r.spent), sold: n(r.sold), earned: n(r.earned), more: n(r.bought) - n(r.sold), qty: n(r.qty), unit: r.unit })), { from, to });
}

export const STOCK_TRADE_REPORTS = {
  sizes: { label: 'Sales and stock by size', permission: 'pos.report.view', build: buildSizes },
  colours: { label: 'Sales and stock by colour', permission: 'pos.report.view', build: buildColours },
  'size-curve': { label: 'Sizes sold and left', permission: 'pos.report.view', build: buildSizeCurve },
  'stock-ageing': { label: 'Age of stock', permission: 'inventory.stock.view', build: buildStockAgeing },
  margins: { label: 'Margin by item', permission: 'pos.report.view', build: buildMargins },
  returns: { label: 'Returns and exchanges', permission: 'pos.report.view', build: buildReturns },
  channels: { label: 'Wholesale and retail', permission: 'pos.report.view', build: buildChannels },
  suppliers: { label: 'Suppliers compared', permission: 'purchasing.receipt.view', build: buildSuppliers },
  batches: { label: 'Stock by batch', permission: 'inventory.stock.view', build: buildBatches },
  losses: { label: 'Damaged, expired and corrected', permission: 'inventory.stock.view', build: buildLosses },
  'buy-sell': { label: 'Bought against sold', permission: 'purchasing.receipt.view', build: buildBuySell },
};
