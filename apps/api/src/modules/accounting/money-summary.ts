/**
 * The simple money screen: what came in, what went out, what is owed, and GST, in plain words. Everything is read
 * from the same journals and documents as the full accounting screens, so the two can never disagree.
 */
import { db, Prisma, rawQuery } from '../../db/client';
import { requireTenant } from '../../lib/tenant-context';
import { oldDuesSql } from '../opening/old-bills';
import { buildStatement } from './statements';

const LABEL: Record<string, string> = {
  sales_invoice: 'Sales', credit_note: 'Refunds to customers', customer_receipt: 'Dues and advances collected', purchase_receipt: 'Purchases', purchase_return: 'Purchase returns',
  supplier_payment: 'Paid to suppliers', expense: 'Expenses', payroll_run: 'Salaries', manual: 'Other entries',
};
const plain = (kind: string) => LABEL[kind] ?? kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

export interface MoneySummaryQuery {
  from?: string; to?: string;
  /** Only these branches; undefined = the whole business, including entries that belong to no branch. */
  branchIds?: string[];
}

export async function moneySummary(q: MoneySummaryQuery) {
  const org = requireTenant().organizationId;
  const gst = await buildStatement('gst', q);
  const { from, to } = gst;
  const only = q.branchIds;
  const inBranches = (column: Prisma.Sql) => (only ? Prisma.sql`AND ${column} = ANY(${only}::uuid[])` : Prisma.empty);

  // Per entry, so cash paid into the bank is neither in nor out; and a cancellation takes away from the side it was on.
  const flows = await rawQuery<{ kind: string; side: 'in' | 'out'; n: bigint }>(Prisma.sql`
    SELECT kind, CASE WHEN (net > 0) <> reversal THEN 'in' ELSE 'out' END AS side, SUM(CASE WHEN reversal THEN -abs(net) ELSE abs(net) END) AS n
    FROM (SELECT COALESCE(e."sourceKind", 'manual') AS kind, e.kind = 'reversal' AS reversal, SUM(l."debitMinor" - l."creditMinor") AS net
      FROM journal_entries e JOIN journal_lines l ON l."entryId" = e.id AND l."organizationId" = e."organizationId"
      JOIN accounts a ON a.id = l."accountId" AND a."organizationId" = l."organizationId" AND a.subtype IN ('cash', 'bank')
      WHERE e."organizationId" = ${org}::uuid AND e.date >= ${from} AND e.date <= ${to} ${inBranches(Prisma.sql`e."branchId"`)}
      GROUP BY e.id) x
    WHERE net <> 0 GROUP BY 1, 2 ORDER BY 3 DESC`);
  const side = (s: 'in' | 'out') => flows.filter((f) => f.side === s && n(f.n) !== 0).map((f) => ({ kind: f.kind, label: plain(f.kind), amountMinor: n(f.n) }));
  const sum = (rows: { amountMinor: number }[]) => rows.reduce((a, r) => a + r.amountMinor, 0);
  const moneyIn = side('in');
  const moneyOut = side('out');

  // Cash and bank are held by the business as a whole, so they are shown only to people who see all of it.
  const balance = only ? null : await rawQuery<{ subtype: string; n: bigint }>(Prisma.sql`
    SELECT a.subtype, SUM(l."debitMinor" - l."creditMinor") AS n FROM journal_lines l
    JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    JOIN accounts a ON a.id = l."accountId" AND a."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org}::uuid AND a.subtype IN ('cash', 'bank') AND e.date <= ${to} GROUP BY 1`);
  const held = (subtype: string) => (balance ? n(balance.find((b) => b.subtype === subtype)?.n) : null);

  const expenses = await db().expense.aggregate({ where: { status: 'posted', date: { gte: from, lte: to }, ...(only ? { branchId: { in: only } } : {}) }, _sum: { amountMinor: true } });
  return {
    from, to, wholeBusiness: !only,
    moneyInMinor: sum(moneyIn), moneyOutMinor: sum(moneyOut), moneyIn, moneyOut,
    cashMinor: held('cash'), bankMinor: held('bank'),
    expensesMinor: n(expenses._sum.amountMinor),
    owedToYou: await dues('customers', only), youOwe: await dues('suppliers', only),
    gst: { outputTaxMinor: gst.outputTaxMinor, inputTaxMinor: gst.inputTaxMinor, netPayableMinor: gst.netPayableMinor, waitingTaxMinor: gst.waitingTaxMinor, expenseTaxMinor: gst.expenseTaxMinor },
  };
}

/** Unpaid amounts now: account balances for the whole business, unpaid bills for particular branches. */
async function dues(who: 'customers' | 'suppliers', only?: string[]) {
  const org = requireTenant().organizationId;
  const party = who === 'customers' ? Prisma.sql`customers` : Prisma.sql`suppliers`;
  const bills = who === 'customers'
    ? Prisma.sql`SELECT "customerId" AS id, "balanceMinor" AS n FROM sales_invoices WHERE "organizationId" = ${org}::uuid AND kind = 'invoice' AND status <> 'void' AND "branchId" = ANY(${only ?? []}::uuid[])
        UNION ALL SELECT o.party, o.balance FROM (${oldDuesSql(org, 'customerId', only)}) o`
    : Prisma.sql`SELECT "supplierId" AS id, "balanceMinor" AS n FROM purchase_receipts WHERE "organizationId" = ${org}::uuid AND kind = 'receipt' AND status = 'posted' AND "branchId" = ANY(${only ?? []}::uuid[])
        UNION ALL SELECT o.party, o.balance FROM (${oldDuesSql(org, 'supplierId', only)}) o`;
  const source = only ? bills : Prisma.sql`SELECT id, "balanceMinor" AS n FROM ${party} WHERE "organizationId" = ${org}::uuid`;
  const rows = await rawQuery<{ id: string; name: string; n: bigint; total: bigint; count: bigint }>(Prisma.sql`
    SELECT p.id, p.name, b.n, SUM(b.n) OVER () AS total, COUNT(*) OVER () AS count
    FROM (SELECT id, SUM(n) AS n FROM (${source}) s GROUP BY id HAVING SUM(n) > 0) b
    JOIN ${party} p ON p.id = b.id AND p."organizationId" = ${org}::uuid ORDER BY b.n DESC, p.name LIMIT 5`);
  return { totalMinor: n(rows[0]?.total), count: n(rows[0]?.count), top: rows.map((r) => ({ id: r.id, name: r.name, amountMinor: n(r.n) })) };
}
