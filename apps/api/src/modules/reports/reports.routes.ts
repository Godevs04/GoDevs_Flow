import { Router, type Request, type Response } from 'express';
import { db, Prisma, rawQuery } from '../../db/client';
import { requirePermission, type TenantAuth } from '../../middleware/auth';
import { branchScope, type ScopeSource } from '../../lib/list';
import { milliQty, rupees, toCsv } from '../../lib/csv';
import { evaluate } from '@godevsflow/shared/permissions';

export const reportsRouter = Router();

/** What a report needs: the user's permissions/branch access and the query. Requests and background jobs both provide it. */
export interface ReportInput {
  auth: TenantAuth;
  query: Record<string, unknown>;
}
export interface ReportColumn { key: string; label: string; money?: boolean; qty?: boolean }
export interface ReportResult {
  name: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  extra?: Record<string, unknown>;
}

function range(input: { query: Record<string, unknown> }) {
  const now = new Date();
  const q = input.query;
  const from = typeof q.from === 'string' && q.from ? new Date(`${q.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = typeof q.to === 'string' && q.to ? new Date(`${q.to}T23:59:59.999`) : now;
  return { from, to };
}

/** The export permission for row-level reports (either the POS or the accounting one). */
export const canExportReports = (auth: TenantAuth) => evaluate(auth, 'pos.report.export').allowed || evaluate(auth, 'accounting.report.export').allowed;

/** CSV text for a report result: amounts as exact rupees, quantities from milli-units. */
export function reportCsv(r: ReportResult) {
  const fmt = (c: ReportColumn, v: unknown) => (c.money && typeof v === 'number' ? rupees(v) : c.qty && typeof v === 'number' ? milliQty(v) : (v as string | number | Date | null | undefined));
  return toCsv([r.columns.map((c) => c.label), ...r.rows.map((row) => r.columns.map((c) => fmt(c, row[c.key])))]);
}

/** Sends JSON, or CSV when ?format=csv (export permission required). */
function send(req: Request, res: Response, r: ReportResult) {
  if (req.query.format === 'csv') {
    if (!canExportReports(req.auth!)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You cannot export reports', details: { permission: 'pos.report.export' } } });
      return;
    }
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${r.name}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(reportCsv(r));
    return;
  }
  res.json({ columns: r.columns, rows: r.rows, ...r.extra });
}

/** branchScope as a SQL condition on `alias."branchId"` (for raw reports). */
function branchSql(input: ScopeSource, alias: string) {
  const s = branchScope(input) as { branchId?: string | { in: string[] } };
  const col = Prisma.raw(`${alias}."branchId"`);
  if (s.branchId === undefined) return Prisma.empty;
  if (typeof s.branchId === 'string') return Prisma.sql`AND ${col} = ${s.branchId}::uuid`;
  return s.branchId.in.length ? Prisma.sql`AND ${col} = ANY(${s.branchId.in}::uuid[])` : Prisma.sql`AND false`;
}
const orgOf = (input: { auth?: TenantAuth }) => input.auth!.organizationId;
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);
const DAY_SQL = Prisma.sql`to_char(i.date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;
const SIGNED_TOTAL = Prisma.sql`CASE WHEN i.kind = 'credit_note' THEN -i."totalMinor" ELSE i."totalMinor" END`;

/** Owner/manager home: today vs yesterday, last 14 days, top items, payment mix, dues, low stock. Real data only. */
reportsRouter.get('/dashboard', requirePermission('pos.sale.view'), async (req, res) => {
  const org = orgOf(req);
  const scope = branchScope(req);
  const bsql = branchSql(req, 'i');
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const since = new Date(today.getTime() - 13 * 86_400_000);
  const live = Prisma.sql`i."organizationId" = ${org}::uuid AND i.status <> 'void' ${bsql}`;
  const [daily, top, mix, receivable, payable, lowStock, recent, openShifts] = await Promise.all([
    rawQuery<{ day: string; sales: bigint; bills: bigint; margin: bigint }>(Prisma.sql`
      SELECT ${DAY_SQL} AS day, SUM(${SIGNED_TOTAL}) AS sales, COUNT(*) FILTER (WHERE i.kind = 'invoice') AS bills,
             COALESCE(SUM(i."taxableMinor" - i."costMinor") FILTER (WHERE i.kind = 'invoice'), 0) AS margin
      FROM sales_invoices i WHERE ${live} AND i.date >= ${since} GROUP BY 1 ORDER BY 1`),
    rawQuery<{ id: string | null; name: string; qty: bigint; amount: bigint }>(Prisma.sql`
      SELECT l."productId" AS id, MIN(l.name) AS name, SUM(l."qtyMilli") AS qty, SUM(l."totalMinor") AS amount
      FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
      WHERE ${live} AND i.kind = 'invoice' AND i.date >= ${today} GROUP BY l."productId" ORDER BY amount DESC LIMIT 6`),
    rawQuery<{ id: string; amount: bigint }>(Prisma.sql`
      SELECT p.method::text AS id, SUM(p."amountMinor") AS amount
      FROM sales_invoice_payments p JOIN sales_invoices i ON i.id = p."invoiceId" AND i."organizationId" = p."organizationId"
      WHERE ${live} AND i.kind = 'invoice' AND i.date >= ${today} GROUP BY p.method`),
    db().customer.aggregate({ where: { balanceMinor: { gt: 0 } }, _sum: { balanceMinor: true }, _count: { _all: true } }),
    rawQuery<{ total: bigint | null; overdue: bigint | null }>(Prisma.sql`
      SELECT SUM("balanceMinor") AS total, SUM("balanceMinor") FILTER (WHERE "dueDate" < ${now}) AS overdue
      FROM purchase_receipts WHERE "organizationId" = ${org}::uuid AND kind = 'receipt' AND "balanceMinor" > 0`),
    (async () => {
      const prods = await db().product.findMany({ where: { status: 'active', reorderLevelMilli: { gt: 0 } }, select: { id: true, name: true, reorderLevelMilli: true, unit: true } });
      const bal = await db().stockBalance.groupBy({ by: ['productId'], where: { productId: { in: prods.map((p) => p.id) } }, _sum: { qtyMilli: true } });
      const m = new Map(bal.map((b) => [b.productId, n(b._sum.qtyMilli)]));
      return prods.map((p) => ({ id: p.id, name: p.name, unit: p.unit, qtyMilli: m.get(p.id) ?? 0, reorderLevelMilli: p.reorderLevelMilli })).filter((p) => p.qtyMilli <= p.reorderLevelMilli).sort((a, b) => a.qtyMilli - b.qtyMilli).slice(0, 8);
    })(),
    db().salesInvoice.findMany({ where: { ...scope, status: { not: 'void' } }, select: { id: true, number: true, date: true, totalMinor: true, kind: true, status: true, customerName: true, createdByName: true }, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 8 }),
    db().registerShift.findMany({ where: { ...scope, status: 'open' }, select: { id: true, register: true, openedByName: true, openedAt: true } }),
  ]);
  const key = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const byDay = new Map(daily.map((d) => [d.day, d]));
  // margin reveals cost: only for roles that may see costs
  const canCost = evaluate(req.auth!, 'catalog.price.view').allowed;
  const days = Array.from({ length: 14 }, (_, i) => { const d = key(new Date(since.getTime() + i * 86_400_000)); const r = byDay.get(d); return { date: d, salesMinor: n(r?.sales), bills: n(r?.bills), marginMinor: canCost ? n(r?.margin) : 0 }; });
  res.json({
    days, today: days[13], yesterday: days[12],
    topItems: top.map((t) => ({ id: t.id, name: t.name, qty: n(t.qty), amount: n(t.amount) })),
    // Group key as `id` (the API's grouping convention).
    paymentMix: mix.map((m) => ({ id: m.id, amount: n(m.amount) })),
    receivable: { total: n(receivable._sum.balanceMinor), n: receivable._count._all },
    payable: { total: n(payable[0]?.total), overdue: n(payable[0]?.overdue) },
    lowStock,
    recent: recent.map(({ customerName, ...r }) => ({ ...r, customer: customerName ? { name: customerName } : null })),
    openShifts,
  });
});

async function buildSalesRegister(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await db().salesInvoice.findMany({ where: { ...branchScope(req), date: { gte: from, lte: to } }, orderBy: [{ date: 'asc' }, { id: 'asc' }], take: 20000 });
  const out = rows.map((r) => {
    const sign = r.kind === 'credit_note' ? -1 : 1;
    const v = r.status === 'void' ? 0 : sign;
    return { date: r.date, number: r.number, kind: r.kind === 'credit_note' ? 'Credit note' : 'Invoice', customer: r.customerName ?? 'Walk-in', gstin: r.customerGstin ?? '', status: r.status, taxable: v * r.taxableMinor, cgst: v * r.cgstMinor, sgst: v * r.sgstMinor, igst: v * r.igstMinor, cess: v * r.cessMinor, total: v * r.totalMinor, balance: r.balanceMinor, cashier: r.createdByName };
  });
  const sum = (k: string) => out.reduce((a, r) => a + (r[k as keyof typeof r] as number), 0);
  return result('sales-register', [
    { key: 'date', label: 'Date' }, { key: 'number', label: 'Number' }, { key: 'kind', label: 'Type' }, { key: 'customer', label: 'Customer' }, { key: 'gstin', label: 'GSTIN' }, { key: 'status', label: 'Status' },
    { key: 'taxable', label: 'Taxable', money: true }, { key: 'cgst', label: 'CGST', money: true }, { key: 'sgst', label: 'SGST', money: true }, { key: 'igst', label: 'IGST', money: true }, { key: 'cess', label: 'Cess', money: true }, { key: 'total', label: 'Total', money: true }, { key: 'balance', label: 'Due', money: true }, { key: 'cashier', label: 'Billed by' },
  ], out, { totals: { taxable: sum('taxable'), tax: sum('cgst') + sum('sgst') + sum('igst') + sum('cess'), total: sum('total') }, from, to });
}
reportsRouter.get('/reports/sales-register', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildSalesRegister({ auth: req.auth!, query: req.query })));

async function buildItemSales(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const canCost = evaluate(req.auth!, 'catalog.price.view').allowed;
  const rows = await rawQuery<{ id: string | null; name: string; sku: string | null; category: string | null; qty: bigint; taxable: bigint; total: bigint; cost: bigint }>(Prisma.sql`
    SELECT l."productId" AS id, MIN(l.name) AS name, MIN(l.sku) AS sku, MIN(c.name) AS category,
           SUM(CASE WHEN i.kind = 'credit_note' THEN -l."qtyMilli" ELSE l."qtyMilli" END) AS qty,
           SUM(CASE WHEN i.kind = 'credit_note' THEN -l."taxableMinor" ELSE l."taxableMinor" END) AS taxable,
           SUM(CASE WHEN i.kind = 'credit_note' THEN -l."totalMinor" ELSE l."totalMinor" END) AS total,
           SUM(CASE WHEN i.kind = 'credit_note' THEN -l."costMinor" ELSE l."costMinor" END) AS cost
    FROM sales_invoice_lines l
    JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
    LEFT JOIN products p ON p.id = l."productId" AND p."organizationId" = l."organizationId"
    LEFT JOIN categories c ON c.id = p."categoryId" AND c."organizationId" = p."organizationId"
    WHERE i."organizationId" = ${orgOf(req)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(req, 'i')}
    GROUP BY l."productId" ORDER BY total DESC`);
  const out = rows.map((r) => {
    const taxable = n(r.taxable);
    const cost = n(r.cost);
    return { name: r.name, sku: r.sku, category: r.category ?? '', qty: n(r.qty), taxable, total: n(r.total), ...(canCost ? { cost, margin: taxable - cost, marginPct: taxable ? Math.round(((taxable - cost) * 1000) / taxable) / 10 : 0 } : {}) };
  });
  return result('item-sales', [
    { key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Qty', qty: true }, { key: 'taxable', label: 'Net sales', money: true }, { key: 'total', label: 'Incl. tax', money: true },
    ...(canCost ? [{ key: 'cost', label: 'Cost', money: true }, { key: 'margin', label: 'Margin', money: true }, { key: 'marginPct', label: 'Margin %' }] : []),
  ], out, { from, to });
}
reportsRouter.get('/reports/item-sales', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildItemSales({ auth: req.auth!, query: req.query })));

async function buildPayments(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await rawQuery<{ day: string; method: string; amount: bigint }>(Prisma.sql`
    SELECT ${DAY_SQL} AS day, p.method::text AS method, SUM(CASE WHEN i.kind = 'credit_note' THEN -p."amountMinor" ELSE p."amountMinor" END) AS amount
    FROM sales_invoice_payments p JOIN sales_invoices i ON i.id = p."invoiceId" AND i."organizationId" = p."organizationId"
    WHERE i."organizationId" = ${orgOf(req)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(req, 'i')}
    GROUP BY 1, 2 ORDER BY 1`);
  const days = new Map<string, Record<string, number | string>>();
  for (const r of rows) {
    const d: Record<string, number | string> = days.get(r.day) ?? { day: r.day, cash: 0, upi: 0, card: 0, bank: 0, credit_note: 0, loyalty: 0, other: 0, total: 0 };
    d[r.method] = ((d[r.method] as number) ?? 0) + n(r.amount);
    d.total = (d.total as number) + n(r.amount);
    days.set(r.day, d);
  }
  return result('collections', [{ key: 'day', label: 'Day' }, ...['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other'].map((m) => ({ key: m, label: m === 'credit_note' ? 'Credit note' : m.toUpperCase(), money: true })), { key: 'total', label: 'Total', money: true }], [...days.values()], { from, to });
}
reportsRouter.get('/reports/payments', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildPayments({ auth: req.auth!, query: req.query })));

async function buildCashiers(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await rawQuery<{ id: string | null; name: string | null; bills: bigint; sales: bigint; discounts: bigint; voids: bigint; returns: bigint }>(Prisma.sql`
    SELECT i."createdBy" AS id, MIN(i."createdByName") AS name,
           COUNT(*) FILTER (WHERE i.kind = 'invoice' AND i.status <> 'void') AS bills,
           COALESCE(SUM(${SIGNED_TOTAL}) FILTER (WHERE i.status <> 'void'), 0) AS sales,
           COALESCE(SUM(i."discountMinor") FILTER (WHERE i.kind = 'invoice'), 0) AS discounts,
           COUNT(*) FILTER (WHERE i.status = 'void') AS voids,
           COUNT(*) FILTER (WHERE i.kind = 'credit_note') AS returns
    FROM sales_invoices i
    WHERE i."organizationId" = ${orgOf(req)}::uuid AND i.date >= ${from} AND i.date <= ${to} ${branchSql(req, 'i')}
    GROUP BY i."createdBy" ORDER BY sales DESC`);
  const shifts = await db().registerShift.findMany({ where: { ...branchScope(req), openedAt: { gte: from, lte: to }, status: 'closed' }, select: { openedByName: true, differenceMinor: true } });
  const diff = new Map<string, number>();
  for (const s of shifts) diff.set(s.openedByName ?? '', (diff.get(s.openedByName ?? '') ?? 0) + (s.differenceMinor ?? 0));
  return result('cashiers', [{ key: 'name', label: 'Cashier' }, { key: 'bills', label: 'Bills' }, { key: 'sales', label: 'Net sales', money: true }, { key: 'discounts', label: 'Discounts', money: true }, { key: 'returns', label: 'Returns' }, { key: 'voids', label: 'Voids' }, { key: 'cashDiff', label: 'Cash over/short', money: true }],
    rows.map((r) => ({ id: r.id, name: r.name, bills: n(r.bills), sales: n(r.sales), discounts: n(r.discounts), voids: n(r.voids), returns: n(r.returns), cashDiff: diff.get(r.name ?? '') ?? 0 })), { from, to });
}
reportsRouter.get('/reports/cashiers', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildCashiers({ auth: req.auth!, query: req.query })));

async function buildPurchaseRegister(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await db().purchaseReceipt.findMany({ where: { ...branchScope(req), date: { gte: from, lte: to }, status: 'posted' }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
  return result('purchase-register', [{ key: 'date', label: 'Date' }, { key: 'number', label: 'GRN' }, { key: 'bill', label: 'Supplier bill' }, { key: 'supplier', label: 'Supplier' }, { key: 'gstin', label: 'GSTIN' }, { key: 'taxable', label: 'Taxable', money: true }, { key: 'tax', label: 'GST', money: true }, { key: 'total', label: 'Total', money: true }, { key: 'balance', label: 'Due', money: true }],
    rows.map((r) => { const s = r.kind === 'return' ? -1 : 1; return { date: r.date, number: r.number, bill: r.supplierInvoiceNo ?? '', supplier: r.supplierName, gstin: r.supplierGstin ?? '', taxable: s * r.taxableMinor, tax: s * r.taxMinor, total: s * r.totalMinor, balance: r.balanceMinor }; }), { from, to });
}
reportsRouter.get('/reports/purchase-register', requirePermission('purchasing.receipt.view'), async (req, res) => send(req, res, await buildPurchaseRegister({ auth: req.auth!, query: req.query })));

async function buildStockValuation(_input: ReportInput): Promise<ReportResult> {
  const products = await db().product.findMany({
    where: { status: 'active', trackInventory: true, kind: { notIn: ['service', 'menu_item'] } },
    select: { id: true, name: true, sku: true, unit: true, avgCostMinor: true, salePriceMinor: true, category: { select: { name: true } } },
  });
  const bal = await db().stockBalance.groupBy({ by: ['productId'], _sum: { qtyMilli: true } });
  const m = new Map(bal.map((b) => [b.productId, n(b._sum.qtyMilli)]));
  const rows = products.map((p) => { const q = m.get(p.id) ?? 0; return { name: p.name, sku: p.sku, category: p.category?.name ?? '', qty: q, unit: p.unit, avgCost: p.avgCostMinor, value: Math.round((p.avgCostMinor * q) / 1000), retailValue: Math.round(((p.salePriceMinor ?? 0) * q) / 1000) }; }).filter((r) => r.qty !== 0).sort((a, b) => b.value - a.value);
  return result('stock-valuation', [{ key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Qty', qty: true }, { key: 'unit', label: 'Unit' }, { key: 'avgCost', label: 'Avg cost', money: true }, { key: 'value', label: 'Value at cost', money: true }, { key: 'retailValue', label: 'Value at MRP/price', money: true }], rows, { totalMinor: rows.reduce((a, r) => a + r.value, 0) });
}
reportsRouter.get('/reports/stock-valuation', requirePermission('inventory.valuation.view'), async (req, res) => send(req, res, await buildStockValuation({ auth: req.auth!, query: req.query })));

async function buildReceivables(_input: ReportInput): Promise<ReportResult> {
  const now = Date.now();
  const inv = await db().salesInvoice.findMany({ where: { kind: 'invoice', balanceMinor: { gt: 0 }, status: { not: 'void' } }, select: { date: true, customerId: true, customerName: true, customerPhone: true, balanceMinor: true } });
  const by = new Map<string, Record<string, number | string>>();
  for (const i of inv) {
    const k = String(i.customerId);
    const r = by.get(k) ?? { customer: i.customerName ?? '', phone: i.customerPhone ?? '', d0: 0, d30: 0, d60: 0, d90: 0, total: 0 };
    const age = Math.floor((now - i.date.getTime()) / 86_400_000);
    const bucket = age <= 30 ? 'd0' : age <= 60 ? 'd30' : age <= 90 ? 'd60' : 'd90';
    r[bucket] = (r[bucket] as number) + i.balanceMinor;
    r.total = (r.total as number) + i.balanceMinor;
    by.set(k, r);
  }
  return result('receivables-ageing', [{ key: 'customer', label: 'Customer' }, { key: 'phone', label: 'Phone' }, { key: 'd0', label: '0–30 days', money: true }, { key: 'd30', label: '31–60', money: true }, { key: 'd60', label: '61–90', money: true }, { key: 'd90', label: '90+', money: true }, { key: 'total', label: 'Total due', money: true }], [...by.values()].sort((a, b) => (b.total as number) - (a.total as number)));
}
reportsRouter.get('/reports/receivables', requirePermission('crm.customer.view'), async (req, res) => send(req, res, await buildReceivables({ auth: req.auth!, query: req.query })));

async function buildBranches(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await rawQuery<{ id: string; sales: bigint; bills: bigint; tax: bigint }>(Prisma.sql`
    SELECT i."branchId" AS id, SUM(${SIGNED_TOTAL}) AS sales, COUNT(*) FILTER (WHERE i.kind = 'invoice') AS bills,
           SUM(CASE WHEN i.kind = 'credit_note' THEN -i."taxMinor" ELSE i."taxMinor" END) AS tax
    FROM sales_invoices i
    WHERE i."organizationId" = ${orgOf(req)}::uuid AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql(req, 'i')}
    GROUP BY i."branchId"`);
  const [exp, branchRows] = await Promise.all([
    db().expense.groupBy({ by: ['branchId'], where: { date: { gte: from, lte: to }, status: 'posted' }, _sum: { amountMinor: true } }),
    db().branch.findMany({ select: { id: true, name: true } }),
  ]);
  const branches = new Map(branchRows.map((b) => [b.id, b.name]));
  const em = new Map(exp.map((e) => [String(e.branchId), n(e._sum.amountMinor)]));
  return result('branches', [{ key: 'branch', label: 'Branch' }, { key: 'bills', label: 'Bills' }, { key: 'sales', label: 'Sales', money: true }, { key: 'avg', label: 'Avg bill', money: true }, { key: 'tax', label: 'GST', money: true }, { key: 'expenses', label: 'Expenses', money: true }],
    rows.map((r) => { const sales = n(r.sales); const bills = n(r.bills); return { branch: branches.get(r.id) ?? '—', bills, sales, avg: bills ? Math.round(sales / bills) : 0, tax: n(r.tax), expenses: em.get(r.id) ?? 0 }; }), { from, to });
}
reportsRouter.get('/reports/branches', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildBranches({ auth: req.auth!, query: req.query })));


function result(name: string, columns: ReportColumn[], rows: Record<string, unknown>[], extra?: Record<string, unknown>): ReportResult {
  return { name, columns, rows, extra };
}

/** Row-level reports that can also run as background exports (same builders, same permissions). */
export const REPORT_EXPORTS: Record<string, { label: string; permission: string; build: (input: ReportInput) => Promise<ReportResult> }> = {
  'sales-register': { label: 'Sales register', permission: 'pos.report.view', build: buildSalesRegister },
  'item-sales': { label: 'Item sales', permission: 'pos.report.view', build: buildItemSales },
  payments: { label: 'Collections', permission: 'pos.report.view', build: buildPayments },
  cashiers: { label: 'Cashiers', permission: 'pos.report.view', build: buildCashiers },
  'purchase-register': { label: 'Purchase register', permission: 'purchasing.receipt.view', build: buildPurchaseRegister },
  'stock-valuation': { label: 'Stock valuation', permission: 'inventory.valuation.view', build: buildStockValuation },
  receivables: { label: 'Receivables ageing', permission: 'crm.customer.view', build: buildReceivables },
  branches: { label: 'Branches', permission: 'pos.report.view', build: buildBranches },
};
