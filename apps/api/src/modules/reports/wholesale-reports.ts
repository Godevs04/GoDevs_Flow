/** Reports about dealers and their orders. A dealer is a customer with wholesale prices, a price list, a class or a sales order; the figures come from the same bills and credit notes as every report. */
import { evaluate } from '@godevsflow/shared/permissions';
import { db, Prisma, rawQuery } from '../../db/client';
import { branchIdsFor } from '../../lib/list';
import { backOrders, leftValue } from '../sales/orders.service';
import { oldDuesSql } from '../opening/old-bills';
import { branchSql, n, orgOf, range, result, type ReportInput, type ReportResult } from './report-kit';

const rateOf = (part: number, all: number) => (all > 0 ? Math.round((part * 1000) / all) / 10 : 0);
const seesCost = (input: ReportInput) => evaluate(input.auth, 'catalog.price.view').allowed;
const signed = (column: string) => Prisma.raw(`SUM(CASE WHEN i.kind = 'credit_note' THEN -${column} ELSE ${column} END)`);
/** Bills and credit notes of dealers in the period, as `i` with the customer `c`. */
const dealerBills = (input: ReportInput, from: Date, to: Date) => Prisma.sql`
  sales_invoices i JOIN customers c ON c.id = i."customerId" AND c."organizationId" = i."organizationId"
  WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.status <> 'void' AND i.date >= ${from} AND i.date <= ${to} ${branchSql(input, 'i')}
    AND (COALESCE(i."sourceKind", '') = 'sales_order' OR c."priceTier" = 'wholesale' OR c."priceListId" IS NOT NULL OR c."dealerClassId" IS NOT NULL)`;
const dealerLines = (input: ReportInput, from: Date, to: Date) => Prisma.sql`(SELECT i.id, i.kind, i."organizationId" FROM ${dealerBills(input, from, to)}) i JOIN sales_invoice_lines l ON l."invoiceId" = i.id AND l."organizationId" = i."organizationId"`;
const costColumns = [{ key: 'margin', label: 'Gross margin', money: true }, { key: 'marginRate', label: 'Margin %' }];
const marginOf = (sales: number, cost: number) => ({ margin: sales - cost, marginRate: rateOf(sales - cost, sales) });

async function buildDealerSales(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const cost = seesCost(input);
  const rows = await rawQuery<{ id: string; name: string; cls: string | null; bills: bigint; taxable: bigint; back: bigint | null; cost: bigint; first: Date | null; last: Date | null }>(Prisma.sql`
    SELECT x.*, k.name AS cls FROM (SELECT c.id, c.name, c."dealerClassId", COUNT(*) FILTER (WHERE i.kind = 'invoice') AS bills, ${signed('i."taxableMinor"')} AS taxable, SUM(i."taxableMinor") FILTER (WHERE i.kind = 'credit_note') AS back,
      ${signed('i."costMinor"')} AS cost, MIN(i.date) FILTER (WHERE i.kind = 'invoice') AS first, MAX(i.date) FILTER (WHERE i.kind = 'invoice') AS last
      FROM ${dealerBills(input, from, to)} GROUP BY c.id, c.name, c."dealerClassId") x
    LEFT JOIN dealer_classes k ON k.id = x."dealerClassId" AND k."organizationId" = ${orgOf(input)}::uuid ORDER BY x.taxable DESC, x.name`);
  return result('dealer-sales', [{ key: 'name', label: 'Dealer' }, { key: 'class', label: 'Class' }, { key: 'bills', label: 'Bills' }, { key: 'taxable', label: 'Net sales', money: true }, { key: 'back', label: 'Returned', money: true }, { key: 'average', label: 'Average bill', money: true }, { key: 'every', label: 'Buys every (days)' }, { key: 'last', label: 'Last bill' }, ...(cost ? costColumns : [])],
    rows.map((r) => {
      const bills = n(r.bills);
      return { name: r.name, class: r.cls ?? '', bills, taxable: n(r.taxable), back: n(r.back), average: bills ? Math.round((n(r.taxable) + n(r.back)) / bills) : 0, every: bills > 1 ? Math.round((+r.last! - +r.first!) / 8_640_000 / (bills - 1)) / 10 : '', last: r.last ?? '', ...(cost ? marginOf(n(r.taxable), n(r.cost)) : {}) };
    }), { from, to });
}

/** What dealers owe by how long it is overdue, by the days agreed with each (its own, or those of its class). */
async function buildDealerDues(input: ReportInput): Promise<ReportResult> {
  const rows = await rawQuery<{ name: string; phone: string | null; days: number; lim: bigint; total: bigint; notdue: bigint; d30: bigint; d60: bigint; more: bigint }>(Prisma.sql`
    SELECT x.name, x.phone, x.days, x.lim, SUM(x.balance) AS total, SUM(x.balance) FILTER (WHERE x.late <= 0) AS notdue, SUM(x.balance) FILTER (WHERE x.late > 0 AND x.late <= 30) AS d30, SUM(x.balance) FILTER (WHERE x.late > 30 AND x.late <= 60) AS d60, SUM(x.balance) FILTER (WHERE x.late > 60) AS more
    FROM (WITH open AS (SELECT i."customerId" AS party, i.date, NULL::timestamptz AS "dueDate", i."balanceMinor" AS balance, COALESCE(i."sourceKind", '') = 'sales_order' AS ordered
          FROM sales_invoices i WHERE i."organizationId" = ${orgOf(input)}::uuid AND i.kind = 'invoice' AND i.status <> 'void' AND i."balanceMinor" > 0 ${branchSql(input, 'i')}
        UNION ALL SELECT o.party, o.date, o."dueDate", o.balance, false FROM (${oldDuesSql(orgOf(input), 'customerId', branchIdsFor(input))}) o)
      SELECT c.id, c.name, c.phone, COALESCE(NULLIF(c."creditDays", 0), k."creditDays", 0) AS days, COALESCE(NULLIF(c."creditLimitMinor", 0), k."creditLimitMinor", 0) AS lim, i.balance,
        COALESCE(EXTRACT(EPOCH FROM now() - i."dueDate") / 86400, EXTRACT(EPOCH FROM now() - i.date) / 86400 - COALESCE(NULLIF(c."creditDays", 0), k."creditDays", 0)) AS late
      FROM open i JOIN customers c ON c.id = i.party AND c."organizationId" = ${orgOf(input)}::uuid LEFT JOIN dealer_classes k ON k.id = c."dealerClassId" AND k."organizationId" = c."organizationId" AND k."archivedAt" IS NULL
      WHERE (i.ordered OR c."priceTier" = 'wholesale' OR c."priceListId" IS NOT NULL OR c."dealerClassId" IS NOT NULL)) x
    GROUP BY x.id, x.name, x.phone, x.days, x.lim ORDER BY total DESC`);
  return result('dealer-dues', [{ key: 'name', label: 'Dealer' }, { key: 'phone', label: 'Phone' }, { key: 'days', label: 'Credit days' }, { key: 'limit', label: 'Credit limit', money: true }, { key: 'notDue', label: 'Not due yet', money: true }, { key: 'd30', label: '1 to 30 days late', money: true }, { key: 'd60', label: '31 to 60', money: true }, { key: 'more', label: 'Over 60', money: true }, { key: 'total', label: 'Owed', money: true }],
    rows.map((r) => ({ name: r.name, phone: r.phone ?? '', days: n(r.days), limit: n(r.lim), notDue: n(r.notdue), d30: n(r.d30), d60: n(r.d60), more: n(r.more), total: n(r.total) })));
}

async function buildListSales(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const cost = seesCost(input);
  const rows = await rawQuery<{ name: string | null; buyers: bigint; bills: bigint; qty: bigint; taxable: bigint; cost: bigint }>(Prisma.sql`
    SELECT p.name, COUNT(DISTINCT i."customerId") AS buyers, COUNT(DISTINCT i.id) FILTER (WHERE i.kind = 'invoice') AS bills, ${signed('l."qtyMilli"')} AS qty, ${signed('l."taxableMinor"')} AS taxable, ${signed('l."costMinor"')} AS cost
    FROM (SELECT i.id, i.kind, i."organizationId", i."customerId", i."originalInvoiceId" FROM ${dealerBills(input, from, to)}) i JOIN sales_invoice_lines l ON l."invoiceId" = i.id AND l."organizationId" = i."organizationId"
    LEFT JOIN LATERAL (SELECT o."priceListId" FROM sales_invoice_lines o WHERE i.kind = 'credit_note' AND o."organizationId" = i."organizationId" AND o."invoiceId" = i."originalInvoiceId" AND o."productId" = l."productId" ORDER BY o."lineNo" LIMIT 1) s ON true
    LEFT JOIN price_lists p ON p.id = COALESCE(l."priceListId", s."priceListId") AND p."organizationId" = i."organizationId"
    GROUP BY p.id, p.name ORDER BY taxable DESC`);
  return result('price-list-sales', [{ key: 'name', label: 'Price list' }, { key: 'buyers', label: 'Dealers' }, { key: 'bills', label: 'Bills' }, { key: 'qty', label: 'Units', qty: true }, { key: 'taxable', label: 'Net sales', money: true }, ...(cost ? costColumns : [])],
    rows.map((r) => ({ name: r.name ?? 'Without a list', buyers: n(r.buyers), bills: n(r.bills), qty: n(r.qty), taxable: n(r.taxable), ...(cost ? marginOf(n(r.taxable), n(r.cost)) : {}) })), { from, to });
}

async function buildDealerCategories(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const cost = seesCost(input);
  const rows = await rawQuery<{ category: string | null; name: string; qty: bigint; taxable: bigint; cost: bigint }>(Prisma.sql`
    SELECT g.name AS category, MAX(l.name) AS name, ${signed('l."qtyMilli"')} AS qty, ${signed('l."taxableMinor"')} AS taxable, ${signed('l."costMinor"')} AS cost
    FROM ${dealerLines(input, from, to)} LEFT JOIN products p ON p.id = l."productId" AND p."organizationId" = i."organizationId" LEFT JOIN categories g ON g.id = p."categoryId" AND g."organizationId" = i."organizationId"
    GROUP BY g.name, l."productId" ORDER BY taxable DESC`);
  return result('dealer-items', [{ key: 'name', label: 'Item' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Units', qty: true }, { key: 'taxable', label: 'Net sales', money: true }, ...(cost ? costColumns : [])],
    rows.map((r) => ({ name: r.name, category: r.category ?? '', qty: n(r.qty), taxable: n(r.taxable), ...(cost ? marginOf(n(r.taxable), n(r.cost)) : {}) })), { from, to });
}

/** Of what was ordered in the period, how much went out, and how much of it by the promised day. Drafts and orders cancelled before anything went out are left out. */
async function buildFulfilment(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const rows = await rawQuery<{ name: string; orders: bigint; full: bigint; ordered: bigint; sent: bigint; promised: bigint; ontime: bigint }>(Prisma.sql`
    SELECT MAX(o."customerName") AS name, COUNT(*) AS orders, COUNT(*) FILTER (WHERE o.status = 'fulfilled') AS full, SUM(q.ordered) AS ordered, SUM(q.sent) AS sent,
      COUNT(*) FILTER (WHERE o."promisedAt" + interval '1 day' < now() OR (o."promisedAt" IS NOT NULL AND o.status = 'fulfilled')) AS promised,
      COUNT(*) FILTER (WHERE o."promisedAt" IS NOT NULL AND o.status = 'fulfilled' AND b.last < o."promisedAt" + interval '1 day') AS ontime
    FROM sales_orders o JOIN (SELECT l."orderId", SUM(l."qtyMilli") AS ordered, SUM(l."fulfilledQtyMilli") AS sent FROM sales_order_lines l WHERE l."organizationId" = ${orgOf(input)}::uuid GROUP BY 1) q ON q."orderId" = o.id
    LEFT JOIN (SELECT i."sourceId", MAX(i.date) AS last FROM sales_invoices i WHERE i."organizationId" = ${orgOf(input)}::uuid AND i."sourceKind" = 'sales_order' AND i.kind = 'invoice' AND i.status <> 'void' GROUP BY 1) b ON b."sourceId"::text = o.id::text
    WHERE o."organizationId" = ${orgOf(input)}::uuid AND o.status IN ('confirmed', 'part_fulfilled', 'fulfilled', 'closed') AND o.date >= ${from} AND o.date <= ${to} ${branchSql(input, 'o')}
    GROUP BY o."customerId" ORDER BY ordered DESC`);
  return result('order-fulfilment', [{ key: 'name', label: 'Dealer' }, { key: 'orders', label: 'Orders' }, { key: 'full', label: 'Complete' }, { key: 'ordered', label: 'Units ordered', qty: true }, { key: 'sent', label: 'Units delivered', qty: true }, { key: 'rate', label: 'Fulfilled %' }, { key: 'onTime', label: 'On time %' }],
    rows.map((r) => ({ name: r.name, orders: n(r.orders), full: n(r.full), ordered: n(r.ordered), sent: n(r.sent), rate: rateOf(n(r.sent), n(r.ordered)), onTime: n(r.promised) ? rateOf(n(r.ontime), n(r.promised)) : '' })), { from, to });
}

async function buildOpenOrders(input: ReportInput): Promise<ReportResult> {
  const only = branchIdsFor(input);
  const orders = await db().salesOrder.findMany({ where: { status: { in: ['confirmed', 'part_fulfilled'] }, ...(only ? { branchId: { in: only } } : {}) }, include: { lines: { select: { qtyMilli: true, fulfilledQtyMilli: true, heldQtyMilli: true, totalMinor: true } }, branch: { select: { name: true } } }, orderBy: [{ promisedAt: { sort: 'asc', nulls: 'last' } }, { date: 'asc' }] });
  return result('open-orders', [{ key: 'number', label: 'Order' }, { key: 'name', label: 'Dealer' }, { key: 'branch', label: 'Branch' }, { key: 'date', label: 'Ordered' }, { key: 'promised', label: 'Promised' }, { key: 'left', label: 'Units to deliver', qty: true }, { key: 'kept', label: 'Kept in stock', qty: true }, { key: 'value', label: 'Value to deliver', money: true }],
    orders.map((o) => ({ number: o.number, name: o.customerName, branch: o.branch.name, date: o.date, promised: o.promisedAt ?? '', left: o.lines.reduce((a, l) => a + l.qtyMilli - l.fulfilledQtyMilli, 0), kept: o.lines.reduce((a, l) => a + l.heldQtyMilli, 0), value: o.lines.reduce((a, l) => a + leftValue(l), 0) })));
}

async function buildBackOrders(input: ReportInput): Promise<ReportResult> {
  const [rows, places] = await Promise.all([backOrders(branchIdsFor(input)), db().warehouse.findMany({ select: { id: true, name: true } })]);
  const names = new Map(places.map((w) => [w.id, w.name]));
  return result('back-orders', [{ key: 'name', label: 'Item' }, { key: 'sku', label: 'Code' }, { key: 'place', label: 'Stock location' }, { key: 'orders', label: 'Orders waiting' }, { key: 'missing', label: 'Missing', qty: true }, { key: 'free', label: 'Free now', qty: true }, { key: 'incoming', label: 'On the way', qty: true }],
    rows.map((r) => ({ name: r.name, sku: r.sku ?? '', place: names.get(r.warehouseId) ?? '', orders: r.orders.length, missing: r.missingMilli, free: r.freeMilli, incoming: r.incomingMilli })));
}

const permission = 'wholesale.report.view';
export const WHOLESALE_REPORTS = {
  'dealer-sales': { label: 'Sales by dealer', permission, build: buildDealerSales },
  'dealer-dues': { label: 'What dealers owe', permission, build: buildDealerDues },
  'price-list-sales': { label: 'Sales by price list', permission, build: buildListSales },
  'dealer-items': { label: 'Dealer sales by item', permission, build: buildDealerCategories },
  'order-fulfilment': { label: 'Orders fulfilled', permission, build: buildFulfilment },
  'open-orders': { label: 'Orders to deliver', permission, build: buildOpenOrders },
  'back-orders': { label: 'Back orders', permission, build: buildBackOrders },
};
