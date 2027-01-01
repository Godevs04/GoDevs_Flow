/**
 * Financial statements built from posted journals: trial balance, profit & loss, balance sheet,
 * direct-method cash flow and the GST summary. Used by the statement endpoints and by background
 * CSV exports, so the numbers in a download are exactly the numbers on screen.
 */
import { db, Prisma, rawQuery } from '../../db/client';
import { milliQty, rupees, toCsv, type CsvCell } from '../../lib/csv';
import { creditFigures } from './gst-credit.service';
import { requireTenant } from '../../lib/tenant-context';
import { ensureChartOfAccounts } from './ledger.service';

export const STATEMENT_KINDS = ['trial-balance', 'profit-loss', 'balance-sheet', 'cash-flow', 'gst'] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];
export const STATEMENT_LABEL: Record<StatementKind, string> = {
  'trial-balance': 'Trial balance', 'profit-loss': 'Profit & loss', 'balance-sheet': 'Balance sheet', 'cash-flow': 'Cash flow', gst: 'GST summary',
};
/** Point-in-time statements use only `to`. */
export const POINT_IN_TIME: readonly StatementKind[] = ['trial-balance', 'balance-sheet'];

export interface StatementQuery {
  from?: string; to?: string;
  /** These branches instead of the whole business. Entries that belong to no branch are then left out. */
  branchIds?: string[];
}

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

const atBranches = (ids: string[] | undefined) => (ids ? Prisma.sql`AND e."branchId" = ANY(${ids}::uuid[])` : Prisma.empty);

/** Debit and credit totals per account over journal entries in [from, to], optionally excluding one source kind. */
async function balances(o: { from?: Date; to: Date; excludeSourceKind?: string; branchIds?: string[] }) {
  const org = requireTenant().organizationId;
  const rows = await rawQuery<{ accountId: string; dr: bigint; cr: bigint }>(Prisma.sql`
    SELECT l."accountId", SUM(l."debitMinor") AS dr, SUM(l."creditMinor") AS cr
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org}::uuid AND e.date <= ${o.to}
      ${atBranches(o.branchIds)}
      ${o.from ? Prisma.sql`AND e.date >= ${o.from}` : Prisma.empty}
      ${o.excludeSourceKind ? Prisma.sql`AND e."sourceKind" IS DISTINCT FROM ${o.excludeSourceKind}` : Prisma.empty}
    GROUP BY l."accountId"`);
  return new Map(rows.map((r) => [r.accountId, { dr: n(r.dr), cr: n(r.cr) }]));
}

/** End of the given day, or of today: documents dated today (stamped at noon) are always included. */
const until = (d?: string) => { if (d) return new Date(`${d}T23:59:59.999`); const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999); };
const fromDate = (d?: string) => (d ? new Date(`${d}T00:00:00`) : undefined);
const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1);

async function trialBalance(q: StatementQuery) {
  const t = until(q.to);
  await ensureChartOfAccounts();
  const accounts = await db().account.findMany({ orderBy: { code: 'asc' } });
  const bal = await balances({ to: t, branchIds: q.branchIds });
  const rows = accounts.map((a) => {
    const b = bal.get(a.id);
    const net = (b?.dr ?? 0) - (b?.cr ?? 0);
    return { code: a.code, name: a.name, type: a.type, accountId: a.id, debitMinor: net > 0 ? net : 0, creditMinor: net < 0 ? -net : 0 };
  }).filter((r) => r.debitMinor || r.creditMinor);
  const dr = rows.reduce((a, r) => a + r.debitMinor, 0);
  const cr = rows.reduce((a, r) => a + r.creditMinor, 0);
  return { asOf: t, rows, totals: { debitMinor: dr, creditMinor: cr, balanced: dr === cr } };
}

async function profitLoss(q: StatementQuery) {
  const f = fromDate(q.from) ?? monthStart();
  const t = until(q.to);
  const accounts = await db().account.findMany({ where: { type: { in: ['income', 'expense'] } }, orderBy: { code: 'asc' } });
  const bal = await balances({ from: f, to: t, excludeSourceKind: 'year_close', branchIds: q.branchIds });
  const line = (a: (typeof accounts)[number]) => { const b = bal.get(a.id); const net = (b?.cr ?? 0) - (b?.dr ?? 0); return { code: a.code, name: a.name, subtype: a.subtype, accountId: a.id, amountMinor: a.type === 'income' ? net : -net }; };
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
  const accounts = await db().account.findMany({ orderBy: { code: 'asc' } });
  const bal = await balances({ to: t, branchIds: q.branchIds });
  const amount = (a: (typeof accounts)[number]) => { const b = bal.get(a.id); const net = (b?.dr ?? 0) - (b?.cr ?? 0); return a.type === 'asset' || a.type === 'expense' ? net : -net; };
  const pick = (type: string) => accounts.filter((a) => a.type === type).map((a) => ({ code: a.code, name: a.name, accountId: a.id, amountMinor: amount(a) })).filter((x) => x.amountMinor);
  const assets = pick('asset');
  const liabilities = pick('liability');
  const equity = pick('equity');
  const profit = accounts.filter((a) => a.type === 'income').reduce((s, a) => s + amount(a), 0) - accounts.filter((a) => a.type === 'expense').reduce((s, a) => s + amount(a), 0);
  const sum = (x: { amountMinor: number }[]) => x.reduce((a, l) => a + l.amountMinor, 0);
  const totalAssets = sum(assets);
  const totalLe = sum(liabilities) + sum(equity) + profit;
  const advances = await advancesInside(t, q.branchIds);
  return { asOf: t, assets, liabilities, equity, currentProfitMinor: profit, totalAssetsMinor: totalAssets, totalLiabilitiesEquityMinor: totalLe, balanced: totalAssets === totalLe, advances };
}

/**
 * Money paid ahead stands on the same accounts as the dues and lowers them. The sheet names it, because it is the opposite of a due:
 * customers whose account is in their favour, and suppliers who owe us.
 */
async function advancesInside(to: Date, branchIds?: string[]) {
  const org = requireTenant().organizationId;
  const rows = await rawQuery<{ code: string; n: bigint }>(Prisma.sql`
    SELECT code, SUM(ABS(net)) AS n FROM (
      SELECT l."accountCode" AS code, SUM(l."debitMinor" - l."creditMinor") AS net
      FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
      WHERE l."organizationId" = ${org}::uuid AND e.date <= ${to} AND l."accountCode" IN ('1100', '2000') AND l."partyId" IS NOT NULL ${atBranches(branchIds)}
      GROUP BY l."accountCode", l."partyId") p
    WHERE (code = '1100' AND net < 0) OR (code = '2000' AND net > 0) GROUP BY code`);
  const of = (code: string) => n(rows.find((r) => r.code === code)?.n);
  return { fromCustomersMinor: of('1100'), toSuppliersMinor: of('2000') };
}

const CASH_LABEL: Record<string, string> = { sales_invoice: 'Collections from sales', credit_note: 'Refunds to customers', customer_receipt: 'Receipts from customers', purchase_receipt: 'Paid on purchases', supplier_payment: 'Payments to suppliers', expense: 'Expenses', payroll_run: 'Salaries paid', manual: 'Manual journals', opening: 'Balances from before the start', sales_invoice_void: 'Voided sales' };

/** Direct-method cash flow from movements in cash and bank accounts, grouped by source document kind. */
async function cashFlow(q: StatementQuery) {
  const f = fromDate(q.from) ?? monthStart();
  const t = until(q.to);
  const org = requireTenant().organizationId;
  const cash = Prisma.sql`l."accountId" IN (SELECT id FROM accounts WHERE "organizationId" = ${org}::uuid AND subtype IN ('cash', 'bank'))`;
  const [opening] = await rawQuery<{ n: bigint | null }>(Prisma.sql`
    SELECT SUM(l."debitMinor" - l."creditMinor") AS n
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org}::uuid AND e.date < ${f} AND ${cash} ${atBranches(q.branchIds)}`);
  const rows = await rawQuery<{ kind: string; inflow: bigint; outflow: bigint }>(Prisma.sql`
    SELECT COALESCE(e."sourceKind", 'manual') AS kind, SUM(l."debitMinor") AS inflow, SUM(l."creditMinor") AS outflow
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org}::uuid AND e.date >= ${f} AND e.date <= ${t} AND ${cash} ${atBranches(q.branchIds)}
    GROUP BY 1`);
  const items = rows.map((r) => ({ kind: r.kind, label: CASH_LABEL[r.kind] ?? r.kind, inflowMinor: n(r.inflow), outflowMinor: n(r.outflow), netMinor: n(r.inflow) - n(r.outflow) })).sort((a, b) => b.netMinor - a.netMinor);
  const net = items.reduce((a, r) => a + r.netMinor, 0);
  const open = n(opening?.n);
  return { from: f, to: t, openingMinor: open, items, netMinor: net, closingMinor: open + net };
}

/** Group keys are exposed as `id` (the API's grouping convention). */
type GstRow = { id: { rate: number; kind: string; b2b?: string }; taxable: number; cgst: number; sgst: number; igst: number; cess: number };
type HsnRow = { id: { hsn: string; rate: number }; qtyMilli: number; taxable: number; tax: number };
type RawGst = { rate: number; kind: string; b2b?: string | null; taxable: bigint; cgst: bigint; sgst: bigint; igst: bigint; cess: bigint };
const gstRow = (r: RawGst): GstRow => ({
  id: { rate: r.rate, kind: r.kind, ...(r.b2b ? { b2b: r.b2b } : {}) },
  taxable: n(r.taxable), cgst: n(r.cgst), sgst: n(r.sgst), igst: n(r.igst), cess: n(r.cess),
});

/** GST summary to plan with: outward supplies by rate (GSTR-1 style), GST on purchases, estimated tax to pay. GST that went into the cost is left out.
 * The purchases are what the shop entered. They are not compared with GSTR-2B, so the words must never call them credit. */
async function gst(q: StatementQuery) {
  const f = fromDate(q.from) ?? monthStart();
  const t = until(q.to);
  const org = requireTenant().organizationId;
  const at = (column: Prisma.Sql) => (q.branchIds ? Prisma.sql`AND ${column} = ANY(${q.branchIds}::uuid[])` : Prisma.empty);
  // Bills of supply under composition are not in GSTR-1. They are told apart below, never as sales at 0%.
  const supplyBill = Prisma.sql`(i."sellerScheme" IS NOT DISTINCT FROM 'composition' AND COALESCE(i."sellerGstin", '') <> '')`;
  const outward = (await rawQuery<RawGst>(Prisma.sql`
    SELECT x."taxRate" AS rate, i.kind::text AS kind, CASE WHEN length(COALESCE(i."customerGstin", '')) > 0 THEN 'B2B' ELSE 'B2C' END AS b2b,
      SUM(x."taxableMinor") AS taxable, SUM(x."cgstMinor") AS cgst, SUM(x."sgstMinor") AS sgst, SUM(x."igstMinor") AS igst, SUM(x."cessMinor") AS cess
    FROM sales_invoice_taxes x JOIN sales_invoices i ON i.id = x."invoiceId" AND i."organizationId" = x."organizationId"
    WHERE x."organizationId" = ${org}::uuid AND i.date >= ${f} AND i.date <= ${t} AND i.status <> 'void' AND NOT ${supplyBill} ${at(Prisma.sql`i."branchId"`)}
    GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`)).map(gstRow);
  const inward = (await rawQuery<RawGst>(Prisma.sql`
    SELECT x."taxRate" AS rate, r.kind::text AS kind,
      SUM(x."taxableMinor") AS taxable, SUM(x."cgstMinor") AS cgst, SUM(x."sgstMinor") AS sgst, SUM(x."igstMinor") AS igst, SUM(x."cessMinor") AS cess
    FROM purchase_receipt_taxes x JOIN purchase_receipts r ON r.id = x."receiptId" AND r."organizationId" = x."organizationId"
    WHERE x."organizationId" = ${org}::uuid AND r.date >= ${f} AND r.date <= ${t} AND r.status = 'posted' AND r."taxUse" = 'credit' ${at(Prisma.sql`r."branchId"`)}
    GROUP BY 1, 2 ORDER BY 1, 2`)).map(gstRow);
  const hsn: HsnRow[] = (await rawQuery<{ hsn: string; rate: number; qty: bigint; taxable: bigint; tax: bigint }>(Prisma.sql`
    SELECT COALESCE(l.hsn, '') AS hsn, l."taxRate" AS rate,
      SUM(CASE WHEN i.kind = 'credit_note' THEN -l."qtyMilli" ELSE l."qtyMilli" END)::bigint AS qty,
      SUM(CASE WHEN i.kind = 'credit_note' THEN -l."taxableMinor" ELSE l."taxableMinor" END) AS taxable,
      SUM((CASE WHEN i.kind = 'credit_note' THEN -1 ELSE 1 END) * (l."cgstMinor" + l."sgstMinor" + l."igstMinor" + l."cessMinor")) AS tax
    FROM sales_invoice_lines l JOIN sales_invoices i ON i.id = l."invoiceId" AND i."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org}::uuid AND i.date >= ${f} AND i.date <= ${t} AND i.status <> 'void' AND NOT ${supplyBill} ${at(Prisma.sql`i."branchId"`)}
    GROUP BY 1, 2 ORDER BY 1, 2`)).map((r) => ({ id: { hsn: r.hsn, rate: r.rate }, qtyMilli: n(r.qty), taxable: n(r.taxable), tax: n(r.tax) }));
  // GST entered on expenses, as booked in the ledger. Shown on its own and never claimed: which expenses qualify is for the
  // accountant to decide, and until those rules can be configured nothing here is taken off the tax payable.
  const [exp] = await rawQuery<{ n: bigint | null }>(Prisma.sql`
    SELECT SUM(l."debitMinor" - l."creditMinor") AS n
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org}::uuid AND e.date >= ${f} AND e.date <= ${t} AND l."accountCode" = '1300' ${at(Prisma.sql`e."branchId"`)}`);
  // Composition: the tax on the turnover is the owner's own and is not worked out here. Only the total of those bills is told.
  const [supply] = await rawQuery<{ n: bigint | null }>(Prisma.sql`
    SELECT SUM(CASE WHEN i.kind = 'credit_note' THEN -i."totalMinor" ELSE i."totalMinor" END) AS n FROM sales_invoices i
    WHERE i."organizationId" = ${org}::uuid AND i.date >= ${f} AND i.date <= ${t} AND i.status <> 'void' AND ${supplyBill} ${at(Prisma.sql`i."branchId"`)}`);
  const signed = (rows: GstRow[], neg: string) => rows.reduce((a, r) => a + (r.id.kind === neg ? -1 : 1) * (r.cgst + r.sgst + r.igst + r.cess), 0);
  const outputTax = signed(outward, 'credit_note');
  // Purchases from before the states of credit count as they were booked. Newer ones count once they are claimed.
  const [old] = await rawQuery<{ n: bigint | null }>(Prisma.sql`
    SELECT SUM((CASE WHEN r.kind = 'return' THEN -1 ELSE 1 END) * (x."cgstMinor" + x."sgstMinor" + x."igstMinor" + x."cessMinor")) AS n
    FROM purchase_receipt_taxes x JOIN purchase_receipts r ON r.id = x."receiptId" AND r."organizationId" = x."organizationId"
    WHERE x."organizationId" = ${org}::uuid AND r.date >= ${f} AND r.date <= ${t} AND r.status = 'posted' AND r."taxUse" = 'credit' ${at(Prisma.sql`r."branchId"`)}
      AND NOT EXISTS (SELECT 1 FROM gst_credits c WHERE c."organizationId" = r."organizationId" AND c."receiptId" = COALESCE(r."originalReceiptId", r.id))`);
  const credit = await creditFigures(f, t, q.branchIds);
  const inputTax = n(old?.n) + credit.claimedMinor;
  return { from: f, to: t, outward, inward, hsn, outputTaxMinor: outputTax, inputTaxMinor: inputTax, /** Of it, claimed bill by bill. The rest is older. */ claimedTaxMinor: credit.claimedMinor, /** Now, whatever the period. */ waitingTaxMinor: credit.waitingMinor, givenBackTaxMinor: credit.givenBackMinor, expenseTaxMinor: n(exp?.n), expenseTaxClaimed: false, netPayableMinor: outputTax - inputTax, supplyBillsMinor: n(supply?.n) };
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
        ...(d.advances.fromCustomersMinor ? [['Note', '1100', 'Advances from customers, taken off what customers owe', rupees(d.advances.fromCustomersMinor)]] : []),
        ...(d.advances.toSuppliersMinor ? [['Note', '2000', 'Advances to suppliers, taken off what you owe', rupees(d.advances.toSuppliersMinor)]] : []),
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
        ...d.outward.map((r) => ['Outward', pctOf(r.id.rate), `${KIND_LABEL[r.id.kind] ?? r.id.kind}${r.id.b2b ? ` ${r.id.b2b}` : ''}`, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst), rupees(r.cess)]),
        ...d.inward.map((r) => ['Inward', pctOf(r.id.rate), KIND_LABEL[r.id.kind] ?? r.id.kind, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst), rupees(r.cess)]),
        [], ['HSN', 'Rate %', 'Qty', 'Taxable', 'Tax'],
        ...d.hsn.map((h) => [h.id.hsn || '(none)', pctOf(h.id.rate), milliQty(h.qtyMilli), rupees(h.taxable), rupees(h.tax)]),
        [], ['Output tax', rupees(d.outputTaxMinor)], ['GST claimed on purchases', rupees(d.inputTaxMinor)], ['GST on purchases, waiting now (not taken off)', rupees(d.waitingTaxMinor)], ['Estimated GST to pay', rupees(d.netPayableMinor)], ['GST on expenses (not claimed; ask your accountant what qualifies)', rupees(d.expenseTaxMinor)],
        ...(d.supplyBillsMinor ? [['Bills of supply, less returns (composition: tax on turnover is not worked out here)', rupees(d.supplyBillsMinor)]] : []),
      ];
    }
  }
}

export function statementCsv(kind: StatementKind, data: StatementData<StatementKind>) {
  return toCsv(statementCsvRows(kind, data));
}
