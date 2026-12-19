/**
 * Financial statements built from posted journals: trial balance, profit & loss, balance sheet,
 * direct-method cash flow and the GST summary. Used by the statement endpoints and by background
 * CSV exports, so the numbers in a download are exactly the numbers on screen.
 */
import type { Types } from 'mongoose';
import { milliQty, rupees, toCsv, type CsvCell } from '../../lib/csv';
import { Account, JournalEntry, PurchaseReceipt, SalesInvoice } from '../../models/business';
import { ensureChartOfAccounts } from './ledger.service';

export const STATEMENT_KINDS = ['trial-balance', 'profit-loss', 'balance-sheet', 'cash-flow', 'gst'] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];
export const STATEMENT_LABEL: Record<StatementKind, string> = {
  'trial-balance': 'Trial balance', 'profit-loss': 'Profit & loss', 'balance-sheet': 'Balance sheet', 'cash-flow': 'Cash flow', gst: 'GST summary',
};
/** Point-in-time statements use only `to`. */
export const POINT_IN_TIME: readonly StatementKind[] = ['trial-balance', 'balance-sheet'];

export interface StatementQuery { from?: string; to?: string }

type Bal = { _id: Types.ObjectId; dr: number; cr: number };
async function balances(match: Record<string, unknown>) {
  return JournalEntry.aggregate<Bal>([
    { $match: match },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.accountId', dr: { $sum: '$lines.debitMinor' }, cr: { $sum: '$lines.creditMinor' } } },
  ]);
}

/** End of the given day, or of today: documents dated today (stamped at noon) are always included. */
const until = (d?: string) => { if (d) return new Date(`${d}T23:59:59.999`); const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999); };
const fromDate = (d?: string) => (d ? new Date(`${d}T00:00:00`) : undefined);
const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1);

async function trialBalance(q: StatementQuery) {
  const t = until(q.to);
  await ensureChartOfAccounts();
  const accounts = await Account.find({}).sort({ code: 1 }).lean();
  const bal = new Map((await balances({ date: { $lte: t } })).map((b) => [String(b._id), b]));
  const rows = accounts.map((a) => {
    const b = bal.get(String(a._id));
    const net = (b?.dr ?? 0) - (b?.cr ?? 0);
    return { code: a.code, name: a.name, type: a.type, accountId: a._id, debitMinor: net > 0 ? net : 0, creditMinor: net < 0 ? -net : 0 };
  }).filter((r) => r.debitMinor || r.creditMinor);
  const dr = rows.reduce((a, r) => a + r.debitMinor, 0);
  const cr = rows.reduce((a, r) => a + r.creditMinor, 0);
  return { asOf: t, rows, totals: { debitMinor: dr, creditMinor: cr, balanced: dr === cr } };
}

async function profitLoss(q: StatementQuery) {
  const f = fromDate(q.from) ?? monthStart();
  const t = until(q.to);
  const accounts = await Account.find({ type: { $in: ['income', 'expense'] } }).sort({ code: 1 }).lean();
  const bal = new Map((await balances({ date: { $gte: f, $lte: t }, 'source.kind': { $ne: 'year_close' } })).map((b) => [String(b._id), b]));
  const line = (a: (typeof accounts)[number]) => { const b = bal.get(String(a._id)); const net = (b?.cr ?? 0) - (b?.dr ?? 0); return { code: a.code, name: a.name, subtype: a.subtype, accountId: a._id, amountMinor: a.type === 'income' ? net : -net }; };
  const income = accounts.filter((a) => a.type === 'income').map(line).filter((l) => l.amountMinor);
  const cogs = accounts.filter((a) => a.type === 'expense' && a.subtype === 'cogs').map(line).filter((l) => l.amountMinor);
  const expenses = accounts.filter((a) => a.type === 'expense' && a.subtype !== 'cogs').map(line).filter((l) => l.amountMinor);
  const sum = (x: { amountMinor: number }[]) => x.reduce((a, l) => a + l.amountMinor, 0);
  const revenue = sum(income);
  const gross = revenue - sum(cogs);
  return { from: f, to: t, income, cogs, expenses, revenueMinor: revenue, grossProfitMinor: gross, netProfitMinor: gross - sum(expenses) };
}

async function balanceSheet(q: StatementQuery) {
  const t = until(q.to);
  const accounts = await Account.find({}).sort({ code: 1 }).lean();
  const bal = new Map((await balances({ date: { $lte: t } })).map((b) => [String(b._id), b]));
  const amount = (a: (typeof accounts)[number]) => { const b = bal.get(String(a._id)); const net = (b?.dr ?? 0) - (b?.cr ?? 0); return a.type === 'asset' || a.type === 'expense' ? net : -net; };
  const pick = (type: string) => accounts.filter((a) => a.type === type).map((a) => ({ code: a.code, name: a.name, accountId: a._id, amountMinor: amount(a) })).filter((x) => x.amountMinor);
  const assets = pick('asset');
  const liabilities = pick('liability');
  const equity = pick('equity');
  const profit = accounts.filter((a) => a.type === 'income').reduce((s, a) => s + amount(a), 0) - accounts.filter((a) => a.type === 'expense').reduce((s, a) => s + amount(a), 0);
  const sum = (x: { amountMinor: number }[]) => x.reduce((a, l) => a + l.amountMinor, 0);
  const totalAssets = sum(assets);
  const totalLe = sum(liabilities) + sum(equity) + profit;
  return { asOf: t, assets, liabilities, equity, currentProfitMinor: profit, totalAssetsMinor: totalAssets, totalLiabilitiesEquityMinor: totalLe, balanced: totalAssets === totalLe };
}

const CASH_LABEL: Record<string, string> = { sales_invoice: 'Collections from sales', credit_note: 'Refunds to customers', customer_receipt: 'Receipts from customers', purchase_receipt: 'Paid on purchases', supplier_payment: 'Payments to suppliers', expense: 'Expenses', payroll_run: 'Salaries paid', manual: 'Manual journals', sales_invoice_void: 'Voided sales' };

/** Direct-method cash flow from movements in cash and bank accounts, grouped by source document kind. */
async function cashFlow(q: StatementQuery) {
  const f = fromDate(q.from) ?? monthStart();
  const t = until(q.to);
  const cashAccounts = await Account.find({ subtype: { $in: ['cash', 'bank'] } }, { _id: 1 }).lean();
  const ids = cashAccounts.map((a) => a._id);
  const [opening] = await JournalEntry.aggregate<{ n: number }>([{ $match: { date: { $lt: f } } }, { $unwind: '$lines' }, { $match: { 'lines.accountId': { $in: ids } } }, { $group: { _id: null, n: { $sum: { $subtract: ['$lines.debitMinor', '$lines.creditMinor'] } } } }]);
  const rows = await JournalEntry.aggregate<{ _id: string; inflow: number; outflow: number }>([
    { $match: { date: { $gte: f, $lte: t } } }, { $unwind: '$lines' }, { $match: { 'lines.accountId': { $in: ids } } },
    { $group: { _id: { $ifNull: ['$source.kind', 'manual'] }, inflow: { $sum: '$lines.debitMinor' }, outflow: { $sum: '$lines.creditMinor' } } },
  ]);
  const items = rows.map((r) => ({ kind: r._id, label: CASH_LABEL[r._id] ?? r._id, inflowMinor: r.inflow, outflowMinor: r.outflow, netMinor: r.inflow - r.outflow })).sort((a, b) => b.netMinor - a.netMinor);
  const net = items.reduce((a, r) => a + r.netMinor, 0);
  return { from: f, to: t, openingMinor: opening?.n ?? 0, items, netMinor: net, closingMinor: (opening?.n ?? 0) + net };
}

type GstRow = { _id: { rate: number; kind: string; b2b?: string }; taxable: number; cgst: number; sgst: number; igst: number; cess: number };
type HsnRow = { _id: { hsn: string; rate: number }; qtyMilli: number; taxable: number; tax: number };

/** GST summary for returns: outward supplies by rate (GSTR-1 style), inward tax credit, net payable. */
async function gst(q: StatementQuery) {
  const f = fromDate(q.from) ?? monthStart();
  const t = until(q.to);
  const outward = await SalesInvoice.aggregate<GstRow>([
    { $match: { date: { $gte: f, $lte: t }, status: { $ne: 'void' } } }, { $unwind: '$taxSummary' },
    { $group: { _id: { rate: '$taxSummary.taxRate', kind: '$kind', b2b: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$customer.gstin', ''] } }, 0] }, 'B2B', 'B2C'] } }, taxable: { $sum: '$taxSummary.taxableMinor' }, cgst: { $sum: '$taxSummary.cgstMinor' }, sgst: { $sum: '$taxSummary.sgstMinor' }, igst: { $sum: '$taxSummary.igstMinor' }, cess: { $sum: '$taxSummary.cessMinor' } } },
    { $sort: { '_id.rate': 1 } },
  ]);
  const inward = await PurchaseReceipt.aggregate<GstRow>([
    { $match: { date: { $gte: f, $lte: t }, status: 'posted' } }, { $unwind: '$taxSummary' },
    { $group: { _id: { rate: '$taxSummary.taxRate', kind: '$kind' }, taxable: { $sum: '$taxSummary.taxableMinor' }, cgst: { $sum: '$taxSummary.cgstMinor' }, sgst: { $sum: '$taxSummary.sgstMinor' }, igst: { $sum: '$taxSummary.igstMinor' }, cess: { $sum: '$taxSummary.cessMinor' } } },
    { $sort: { '_id.rate': 1 } },
  ]);
  const hsn = await SalesInvoice.aggregate<HsnRow>([
    { $match: { date: { $gte: f, $lte: t }, status: { $ne: 'void' } } }, { $unwind: '$lines' },
    { $group: { _id: { hsn: { $ifNull: ['$lines.hsn', ''] }, rate: '$lines.taxRate' }, qtyMilli: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$lines.qtyMilli', -1] }, '$lines.qtyMilli'] } }, taxable: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$lines.taxableMinor', -1] }, '$lines.taxableMinor'] } }, tax: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: [{ $add: ['$lines.cgstMinor', '$lines.sgstMinor', '$lines.igstMinor', '$lines.cessMinor'] }, -1] }, { $add: ['$lines.cgstMinor', '$lines.sgstMinor', '$lines.igstMinor', '$lines.cessMinor'] }] } } } },
    { $sort: { '_id.hsn': 1 } },
  ]);
  const signed = (rows: GstRow[], neg: string) => rows.reduce((a, r) => a + (r._id.kind === neg ? -1 : 1) * (r.cgst + r.sgst + r.igst + r.cess), 0);
  const outputTax = signed(outward, 'credit_note');
  const inputTax = signed(inward, 'return');
  return { from: f, to: t, outward, inward, hsn, outputTaxMinor: outputTax, inputTaxMinor: inputTax, netPayableMinor: outputTax - inputTax };
}

const BUILDERS = { 'trial-balance': trialBalance, 'profit-loss': profitLoss, 'balance-sheet': balanceSheet, 'cash-flow': cashFlow, gst } as const;
export type StatementData<K extends StatementKind> = Awaited<ReturnType<(typeof BUILDERS)[K]>>;

export function buildStatement<K extends StatementKind>(kind: K, q: StatementQuery): Promise<StatementData<K>> {
  return BUILDERS[kind](q) as Promise<StatementData<K>>;
}

const pctOf = (rate: number) => {
  // RATE_SCALE: 500 = 5% → "5", 1250 = 12.5% → "12.5" (exact, no float drift)
  const whole = Math.trunc(rate / 100);
  const frac = String(Math.abs(rate % 100)).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
};
const KIND_LABEL: Record<string, string> = { invoice: 'Sales', credit_note: 'Credit notes', receipt: 'Purchases', return: 'Purchase returns' };

/** CSV rows for a statement — the same layout the screen shows, amounts as exact rupees. */
export function statementCsvRows(kind: StatementKind, data: StatementData<StatementKind>): CsvCell[][] {
  switch (kind) {
    case 'trial-balance': {
      const d = data as StatementData<'trial-balance'>;
      return [['Code', 'Account', 'Type', 'Debit', 'Credit'], ...d.rows.map((r) => [r.code, r.name, r.type, r.debitMinor ? rupees(r.debitMinor) : '', r.creditMinor ? rupees(r.creditMinor) : '']), ['', 'Total', '', rupees(d.totals.debitMinor), rupees(d.totals.creditMinor)]];
    }
    case 'profit-loss': {
      const d = data as StatementData<'profit-loss'>;
      return [
        ['Section', 'Code', 'Account', 'Amount'],
        ...d.income.map((r) => ['Income', r.code, r.name, rupees(r.amountMinor)]), ['', '', 'Revenue', rupees(d.revenueMinor)],
        ...d.cogs.map((r) => ['Cost of sales', r.code, r.name, rupees(r.amountMinor)]), ['', '', 'Gross profit', rupees(d.grossProfitMinor)],
        ...d.expenses.map((r) => ['Expenses', r.code, r.name, rupees(r.amountMinor)]), ['', '', 'Net profit', rupees(d.netProfitMinor)],
      ];
    }
    case 'balance-sheet': {
      const d = data as StatementData<'balance-sheet'>;
      return [
        ['Section', 'Code', 'Account', 'Amount'],
        ...d.assets.map((r) => ['Assets', r.code, r.name, rupees(r.amountMinor)]), ['', '', 'Total assets', rupees(d.totalAssetsMinor)],
        ...d.liabilities.map((r) => ['Liabilities', r.code, r.name, rupees(r.amountMinor)]),
        ...d.equity.map((r) => ['Equity', r.code, r.name, rupees(r.amountMinor)]), ['Equity', '', 'Profit to date', rupees(d.currentProfitMinor)],
        ['', '', 'Total liabilities & equity', rupees(d.totalLiabilitiesEquityMinor)],
      ];
    }
    case 'cash-flow': {
      const d = data as StatementData<'cash-flow'>;
      return [
        ['Activity', 'Inflow', 'Outflow', 'Net'], ['Opening cash & bank', '', '', rupees(d.openingMinor)],
        ...d.items.map((r) => [r.label, rupees(r.inflowMinor), rupees(r.outflowMinor), rupees(r.netMinor)]), ['Net change', '', '', rupees(d.netMinor)], ['Closing cash & bank', '', '', rupees(d.closingMinor)],
      ];
    }
    case 'gst': {
      const d = data as StatementData<'gst'>;
      return [
        ['Section', 'Rate %', 'Type', 'Taxable', 'CGST', 'SGST', 'IGST', 'Cess'],
        ...d.outward.map((r) => ['Outward', pctOf(r._id.rate), `${KIND_LABEL[r._id.kind] ?? r._id.kind}${r._id.b2b ? ` ${r._id.b2b}` : ''}`, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst), rupees(r.cess)]),
        ...d.inward.map((r) => ['Inward', pctOf(r._id.rate), KIND_LABEL[r._id.kind] ?? r._id.kind, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst), rupees(r.cess)]),
        [], ['HSN', 'Rate %', 'Qty', 'Taxable', 'Tax'],
        ...d.hsn.map((h) => [h._id.hsn || '(none)', pctOf(h._id.rate), milliQty(h.qtyMilli), rupees(h.taxable), rupees(h.tax)]),
        [], ['Output tax', rupees(d.outputTaxMinor)], ['Input tax credit', rupees(d.inputTaxMinor)], ['Net payable', rupees(d.netPayableMinor)],
      ];
    }
  }
}

export function statementCsv(kind: StatementKind, data: StatementData<StatementKind>) {
  return toCsv(statementCsvRows(kind, data));
}
