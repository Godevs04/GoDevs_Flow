import { Router, type Request, type Response } from 'express';
import { type Types } from 'mongoose';
import { requirePermission, type TenantAuth } from '../../middleware/auth';
import { branchScope } from '../../lib/list';
import { milliQty, rupees, toCsv } from '../../lib/csv';
import { Customer, Product, PurchaseReceipt, SalesInvoice, StockBalance, Expense, RegisterShift } from '../../models/business';
import { Branch } from '../../models';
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

const signedTotal = { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$totalMinor', -1] }, '$totalMinor'] };

/** Owner/manager home: today vs yesterday, last 14 days, top items, payment mix, dues, low stock. Real data only. */
reportsRouter.get('/dashboard', requirePermission('pos.sale.view'), async (req, res) => {
  const scope = branchScope(req);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const since = new Date(today.getTime() - 13 * 86_400_000);
  const base = { ...scope, status: { $ne: 'void' } };
  const [daily, top, mix, receivable, payable, lowStock, recent, openShifts] = await Promise.all([
    SalesInvoice.aggregate([{ $match: { ...base, date: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: 'Asia/Kolkata' } }, sales: { $sum: signedTotal }, bills: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, 1, 0] } }, margin: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, { $subtract: ['$taxableMinor', { $ifNull: ['$costMinor', 0] }] }, 0] } } } }, { $sort: { _id: 1 } }]),
    SalesInvoice.aggregate([{ $match: { ...base, kind: 'invoice', date: { $gte: today } } }, { $unwind: '$lines' }, { $group: { _id: '$lines.productId', name: { $first: '$lines.name' }, qty: { $sum: '$lines.qtyMilli' }, amount: { $sum: '$lines.totalMinor' } } }, { $sort: { amount: -1 } }, { $limit: 6 }]),
    SalesInvoice.aggregate([{ $match: { ...base, kind: 'invoice', date: { $gte: today } } }, { $unwind: '$payments' }, { $group: { _id: '$payments.method', amount: { $sum: '$payments.amountMinor' } } }]),
    Customer.aggregate([{ $match: { balanceMinor: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$balanceMinor' }, n: { $sum: 1 } } }]),
    PurchaseReceipt.aggregate([{ $match: { kind: 'receipt', balanceMinor: { $gt: 0 } } }, { $group: { _id: null, total: { $sum: '$balanceMinor' }, overdue: { $sum: { $cond: [{ $lt: ['$dueDate', now] }, '$balanceMinor', 0] } } } }]),
    (async () => {
      const prods = await Product.find({ status: 'active', reorderLevelMilli: { $gt: 0 } }, { name: 1, reorderLevelMilli: 1, unit: 1 }).lean();
      const bal = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { productId: { $in: prods.map((p) => p._id) } } }, { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]);
      const m = new Map(bal.map((b) => [String(b._id), b.q]));
      return prods.map((p) => ({ _id: p._id, name: p.name, unit: p.unit, qtyMilli: m.get(String(p._id)) ?? 0, reorderLevelMilli: p.reorderLevelMilli })).filter((p) => p.qtyMilli <= (p.reorderLevelMilli ?? 0)).sort((a, b) => a.qtyMilli - b.qtyMilli).slice(0, 8);
    })(),
    SalesInvoice.find(base, { number: 1, date: 1, totalMinor: 1, kind: 1, status: 1, 'customer.name': 1, createdByName: 1 }).sort({ date: -1 }).limit(8).lean(),
    RegisterShift.find({ ...scope, status: 'open' }, { register: 1, openedByName: 1, openedAt: 1 }).lean(),
  ]);
  const key = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const byDay = new Map(daily.map((d) => [d._id, d]));
  // margin reveals cost: only for roles that may see costs
  const canCost = evaluate(req.auth!, 'catalog.price.view').allowed;
  const days = Array.from({ length: 14 }, (_, i) => { const d = key(new Date(since.getTime() + i * 86_400_000)); const r = byDay.get(d); return { date: d, salesMinor: r?.sales ?? 0, bills: r?.bills ?? 0, marginMinor: canCost ? (r?.margin ?? 0) : 0 }; });
  res.json({ days, today: days[13], yesterday: days[12], topItems: top, paymentMix: mix, receivable: receivable[0] ?? { total: 0, n: 0 }, payable: payable[0] ?? { total: 0, overdue: 0 }, lowStock, recent, openShifts });
});

async function buildSalesRegister(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await SalesInvoice.find({ ...branchScope(req), date: { $gte: from, $lte: to } }, { lines: 0, taxSummary: 0, payments: 0 }).sort({ date: 1 }).limit(20000).lean();
  const out = rows.map((r) => {
    const sign = r.kind === 'credit_note' ? -1 : 1;
    const v = r.status === 'void' ? 0 : sign;
    return { date: r.date, number: r.number, kind: r.kind === 'credit_note' ? 'Credit note' : 'Invoice', customer: r.customer?.name ?? 'Walk-in', gstin: r.customer?.gstin ?? '', status: r.status, taxable: v * (r.taxableMinor ?? 0), cgst: v * (r.cgstMinor ?? 0), sgst: v * (r.sgstMinor ?? 0), igst: v * (r.igstMinor ?? 0), cess: v * (r.cessMinor ?? 0), total: v * (r.totalMinor ?? 0), balance: r.balanceMinor ?? 0, cashier: r.createdByName };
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
  const rows = await SalesInvoice.aggregate([
    { $match: { ...branchScope(req), date: { $gte: from, $lte: to }, status: { $ne: 'void' } } }, { $unwind: '$lines' },
    { $project: { sign: { $cond: [{ $eq: ['$kind', 'credit_note'] }, -1, 1] }, l: '$lines' } },
    { $group: { _id: '$l.productId', name: { $first: '$l.name' }, sku: { $first: '$l.sku' }, qty: { $sum: { $multiply: ['$sign', '$l.qtyMilli'] } }, taxable: { $sum: { $multiply: ['$sign', '$l.taxableMinor'] } }, total: { $sum: { $multiply: ['$sign', '$l.totalMinor'] } }, cost: { $sum: { $multiply: ['$sign', { $ifNull: ['$l.costMinor', 0] }] } } } },
    { $sort: { total: -1 } },
  ]);
  const categories = new Map((await Product.find({ _id: { $in: rows.map((r) => r._id) } }, { categoryId: 1 }).populate<{ categoryId: { name: string } | null }>('categoryId', 'name').lean()).map((p) => [String(p._id), p.categoryId?.name ?? '']));
  const out = rows.map((r) => ({ name: r.name, sku: r.sku, category: categories.get(String(r._id)) ?? '', qty: r.qty, taxable: r.taxable, total: r.total, ...(canCost ? { cost: r.cost, margin: r.taxable - r.cost, marginPct: r.taxable ? Math.round(((r.taxable - r.cost) * 1000) / r.taxable) / 10 : 0 } : {}) }));
  return result('item-sales', [
    { key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Qty', qty: true }, { key: 'taxable', label: 'Net sales', money: true }, { key: 'total', label: 'Incl. tax', money: true },
    ...(canCost ? [{ key: 'cost', label: 'Cost', money: true }, { key: 'margin', label: 'Margin', money: true }, { key: 'marginPct', label: 'Margin %' }] : []),
  ], out, { from, to });
}
reportsRouter.get('/reports/item-sales', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildItemSales({ auth: req.auth!, query: req.query })));

async function buildPayments(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await SalesInvoice.aggregate([
    { $match: { ...branchScope(req), date: { $gte: from, $lte: to }, status: { $ne: 'void' } } }, { $unwind: '$payments' },
    { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: 'Asia/Kolkata' } }, method: '$payments.method' }, amount: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$payments.amountMinor', -1] }, '$payments.amountMinor'] } } } },
    { $sort: { '_id.day': 1 } },
  ]);
  const days = new Map<string, Record<string, number | string>>();
  for (const r of rows) {
    const d: Record<string, number | string> = days.get(r._id.day) ?? { day: r._id.day as string, cash: 0, upi: 0, card: 0, bank: 0, credit_note: 0, loyalty: 0, other: 0, total: 0 };
    const mk = String(r._id.method); d[mk] = ((d[mk] as number) ?? 0) + (r.amount as number);
    d.total = (d.total as number) + (r.amount as number);
    days.set(r._id.day, d);
  }
  return result('collections', [{ key: 'day', label: 'Day' }, ...['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other'].map((m) => ({ key: m, label: m === 'credit_note' ? 'Credit note' : m.toUpperCase(), money: true })), { key: 'total', label: 'Total', money: true }], [...days.values()], { from, to });
}
reportsRouter.get('/reports/payments', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildPayments({ auth: req.auth!, query: req.query })));

async function buildCashiers(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await SalesInvoice.aggregate([
    { $match: { ...branchScope(req), date: { $gte: from, $lte: to } } },
    { $group: { _id: '$createdBy', name: { $first: '$createdByName' }, bills: { $sum: { $cond: [{ $and: [{ $eq: ['$kind', 'invoice'] }, { $ne: ['$status', 'void'] }] }, 1, 0] } }, sales: { $sum: { $cond: [{ $ne: ['$status', 'void'] }, signedTotal, 0] } }, discounts: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, '$discountMinor', 0] } }, voids: { $sum: { $cond: [{ $eq: ['$status', 'void'] }, 1, 0] } }, returns: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, 1, 0] } } } },
    { $sort: { sales: -1 } },
  ]);
  const shifts = await RegisterShift.find({ ...branchScope(req), openedAt: { $gte: from, $lte: to }, status: 'closed' }, { openedByName: 1, differenceMinor: 1 }).lean();
  const diff = new Map<string, number>();
  for (const s of shifts) diff.set(s.openedByName ?? '', (diff.get(s.openedByName ?? '') ?? 0) + (s.differenceMinor ?? 0));
  return result('cashiers', [{ key: 'name', label: 'Cashier' }, { key: 'bills', label: 'Bills' }, { key: 'sales', label: 'Net sales', money: true }, { key: 'discounts', label: 'Discounts', money: true }, { key: 'returns', label: 'Returns' }, { key: 'voids', label: 'Voids' }, { key: 'cashDiff', label: 'Cash over/short', money: true }], rows.map((r) => ({ ...r, cashDiff: diff.get(r.name ?? '') ?? 0 })), { from, to });
}
reportsRouter.get('/reports/cashiers', requirePermission('pos.report.view'), async (req, res) => send(req, res, await buildCashiers({ auth: req.auth!, query: req.query })));

async function buildPurchaseRegister(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await PurchaseReceipt.find({ ...branchScope(req), date: { $gte: from, $lte: to }, status: 'posted' }, { lines: 0, taxSummary: 0 }).sort({ date: 1 }).lean();
  return result('purchase-register', [{ key: 'date', label: 'Date' }, { key: 'number', label: 'GRN' }, { key: 'bill', label: 'Supplier bill' }, { key: 'supplier', label: 'Supplier' }, { key: 'gstin', label: 'GSTIN' }, { key: 'taxable', label: 'Taxable', money: true }, { key: 'tax', label: 'GST', money: true }, { key: 'total', label: 'Total', money: true }, { key: 'balance', label: 'Due', money: true }],
    rows.map((r) => { const s = r.kind === 'return' ? -1 : 1; return { date: r.date, number: r.number, bill: r.supplierInvoiceNo ?? '', supplier: r.supplier?.name, gstin: r.supplier?.gstin ?? '', taxable: s * (r.taxableMinor ?? 0), tax: s * (r.taxMinor ?? 0), total: s * (r.totalMinor ?? 0), balance: r.balanceMinor ?? 0 }; }), { from, to });
}
reportsRouter.get('/reports/purchase-register', requirePermission('purchasing.receipt.view'), async (req, res) => send(req, res, await buildPurchaseRegister({ auth: req.auth!, query: req.query })));

async function buildStockValuation(_input: ReportInput): Promise<ReportResult> {
  const products = await Product.find({ status: 'active', trackInventory: { $ne: false }, kind: { $nin: ['service', 'menu_item'] } }, { name: 1, sku: 1, unit: 1, avgCostMinor: 1, salePriceMinor: 1, categoryId: 1 }).populate<{ categoryId: { name: string } | null }>('categoryId', 'name').lean();
  const bal = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]);
  const m = new Map(bal.map((b) => [String(b._id), b.q]));
  const rows = products.map((p) => { const q = m.get(String(p._id)) ?? 0; return { name: p.name, sku: p.sku, category: p.categoryId?.name ?? '', qty: q, unit: p.unit, avgCost: p.avgCostMinor ?? 0, value: Math.round(((p.avgCostMinor ?? 0) * q) / 1000), retailValue: Math.round(((p.salePriceMinor ?? 0) * q) / 1000) }; }).filter((r) => r.qty !== 0).sort((a, b) => b.value - a.value);
  return result('stock-valuation', [{ key: 'name', label: 'Item' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Qty', qty: true }, { key: 'unit', label: 'Unit' }, { key: 'avgCost', label: 'Avg cost', money: true }, { key: 'value', label: 'Value at cost', money: true }, { key: 'retailValue', label: 'Value at MRP/price', money: true }], rows, { totalMinor: rows.reduce((a, r) => a + r.value, 0) });
}
reportsRouter.get('/reports/stock-valuation', requirePermission('inventory.valuation.view'), async (req, res) => send(req, res, await buildStockValuation({ auth: req.auth!, query: req.query })));

async function buildReceivables(_input: ReportInput): Promise<ReportResult> {
  const now = Date.now();
  const inv = await SalesInvoice.find({ kind: 'invoice', balanceMinor: { $gt: 0 }, status: { $ne: 'void' } }, { number: 1, date: 1, customerId: 1, 'customer.name': 1, 'customer.phone': 1, balanceMinor: 1 }).lean();
  const by = new Map<string, Record<string, number | string>>();
  for (const i of inv) {
    const k = String(i.customerId);
    const r = by.get(k) ?? { customer: i.customer?.name ?? '', phone: i.customer?.phone ?? '', d0: 0, d30: 0, d60: 0, d90: 0, total: 0 };
    const age = Math.floor((now - new Date(i.date!).getTime()) / 86_400_000);
    const bucket = age <= 30 ? 'd0' : age <= 60 ? 'd30' : age <= 90 ? 'd60' : 'd90';
    r[bucket] = (r[bucket] as number) + (i.balanceMinor ?? 0);
    r.total = (r.total as number) + (i.balanceMinor ?? 0);
    by.set(k, r);
  }
  return result('receivables-ageing', [{ key: 'customer', label: 'Customer' }, { key: 'phone', label: 'Phone' }, { key: 'd0', label: '0–30 days', money: true }, { key: 'd30', label: '31–60', money: true }, { key: 'd60', label: '61–90', money: true }, { key: 'd90', label: '90+', money: true }, { key: 'total', label: 'Total due', money: true }], [...by.values()].sort((a, b) => (b.total as number) - (a.total as number)));
}
reportsRouter.get('/reports/receivables', requirePermission('crm.customer.view'), async (req, res) => send(req, res, await buildReceivables({ auth: req.auth!, query: req.query })));

async function buildBranches(req: ReportInput): Promise<ReportResult> {
  const { from, to } = range(req);
  const rows = await SalesInvoice.aggregate([{ $match: { ...branchScope(req), date: { $gte: from, $lte: to }, status: { $ne: 'void' } } }, { $group: { _id: '$branchId', sales: { $sum: signedTotal }, bills: { $sum: { $cond: [{ $eq: ['$kind', 'invoice'] }, 1, 0] } }, tax: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$taxMinor', -1] }, '$taxMinor'] } } } }]);
  const exp = await Expense.aggregate([{ $match: { date: { $gte: from, $lte: to }, status: 'posted' } }, { $group: { _id: '$branchId', total: { $sum: '$amountMinor' } } }]);
  const branches = new Map((await Branch.find({}, { name: 1 }).lean()).map((b) => [String(b._id), b.name]));
  const em = new Map(exp.map((e) => [String(e._id), e.total]));
  return result('branches', [{ key: 'branch', label: 'Branch' }, { key: 'bills', label: 'Bills' }, { key: 'sales', label: 'Sales', money: true }, { key: 'avg', label: 'Avg bill', money: true }, { key: 'tax', label: 'GST', money: true }, { key: 'expenses', label: 'Expenses', money: true }], rows.map((r) => ({ branch: branches.get(String(r._id)) ?? '—', bills: r.bills, sales: r.sales, avg: r.bills ? Math.round(r.sales / r.bills) : 0, tax: r.tax, expenses: em.get(String(r._id)) ?? 0 })), { from, to });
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
