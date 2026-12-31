/**
 * The sales register: one row for each bill and credit note of a period, however many there are.
 *
 * Totals always come from the database over the whole period, never from the rows that happen to be on the screen. The screen reads the
 * rows page by page; the background export reads all of them in blocks and compares what it wrote with those totals.
 */
import { inTransaction, Prisma, rawQuery } from '../../db/client';
import { AppError } from '../../lib/errors';
import { isUuid } from '../../lib/list';
import { branchSql, csvLines, n, orgOf, range, result, type ReportColumn, type ReportInput, type ReportResult } from './report-kit';

/** What one answer may hold when the caller does not ask for pages (the phone app up to 1.1.0, and CSV without a background job). */
export const WHOLE_LIMIT = 20_000;
const PAGE_MAX = 1_000;
const BLOCK = 2_000;

const COLUMNS: ReportColumn[] = [
  { key: 'date', label: 'Date' }, { key: 'number', label: 'Number' }, { key: 'kind', label: 'Type' }, { key: 'customer', label: 'Customer' }, { key: 'gstin', label: 'GSTIN' }, { key: 'status', label: 'Status' },
  { key: 'taxable', label: 'Taxable', money: true }, { key: 'cgst', label: 'CGST', money: true }, { key: 'sgst', label: 'SGST', money: true }, { key: 'igst', label: 'IGST', money: true }, { key: 'cess', label: 'Cess', money: true }, { key: 'total', label: 'Total', money: true }, { key: 'balance', label: 'Due', money: true }, { key: 'cashier', label: 'Billed by' },
];
const AMOUNTS = ['taxable', 'cgst', 'sgst', 'igst', 'cess', 'total', 'balance'] as const;
type Amounts = Record<(typeof AMOUNTS)[number], number>;
type Row = Amounts & { date: Date; number: string; kind: string; customer: string; gstin: string; status: string; cashier: string | null };
interface Place { date: Date; id: string }

/** A credit note counts against the sales, a void bill counts nothing. What is due is as it stands on the bill. */
const signed = (col: string) => Prisma.raw(`(CASE WHEN i.status = 'void' THEN 0 WHEN i.kind = 'credit_note' THEN -i."${col}" ELSE i."${col}" END)`);
const VALUE: Record<keyof Amounts, Prisma.Sql> = {
  taxable: signed('taxableMinor'), cgst: signed('cgstMinor'), sgst: signed('sgstMinor'), igst: signed('igstMinor'), cess: signed('cessMinor'), total: signed('totalMinor'), balance: Prisma.raw('i."balanceMinor"'),
};
const inPeriod = (input: ReportInput) => {
  const { from, to } = range(input);
  return Prisma.sql`i."organizationId" = ${orgOf(input)}::uuid AND i.date >= ${from} AND i.date <= ${to} ${branchSql(input, 'i')}`;
};
const amounts = (r: Record<string, unknown>) => Object.fromEntries(AMOUNTS.map((k) => [k, n(r[k] as bigint)])) as Amounts;

async function readTotals(input: ReportInput): Promise<Amounts & { count: number }> {
  const sums = Prisma.join(AMOUNTS.map((k) => Prisma.sql`COALESCE(SUM(${VALUE[k]}), 0) AS ${Prisma.raw(k)}`));
  const [r] = await rawQuery<Record<string, bigint>>(Prisma.sql`SELECT COUNT(*) AS count, ${sums} FROM sales_invoices i WHERE ${inPeriod(input)}`);
  return { ...amounts(r!), count: n(r!.count) };
}

/** The next bills in order of date. The id decides between bills of the same moment, so none is left out or read twice. */
async function readRows(input: ReportInput, after: Place | null, take: number): Promise<{ rows: Row[]; places: Place[] }> {
  const values = Prisma.join(AMOUNTS.map((k) => Prisma.sql`${VALUE[k]} AS ${Prisma.raw(k)}`));
  const found = await rawQuery<{ id: string; date: Date; number: string; kind: string; status: string; customer: string | null; gstin: string | null; cashier: string | null }>(Prisma.sql`
    SELECT i.id, i.date, i.number, i.kind::text AS kind, i.status::text AS status, i."customerName" AS customer, i."customerGstin" AS gstin, i."createdByName" AS cashier, ${values}
    FROM sales_invoices i WHERE ${inPeriod(input)} ${after ? Prisma.sql`AND (i.date, i.id) > (${after.date}, ${after.id}::uuid)` : Prisma.empty}
    ORDER BY i.date, i.id LIMIT ${take}`);
  return {
    rows: found.map((r) => ({ date: r.date, number: r.number, kind: r.kind === 'credit_note' ? 'Credit note' : 'Invoice', customer: r.customer ?? 'Walk-in', gstin: r.gstin ?? '', status: r.status, ...amounts(r as never), cashier: r.cashier })),
    places: found.map(({ date, id }) => ({ date, id })),
  };
}

const toCursor = (p: Place) => `${p.date.toISOString()}_${p.id}`;
function fromCursor(v: unknown): Place | null {
  if (v === undefined || v === '') return null;
  const [at = '', id = ''] = String(v).split('_');
  const date = new Date(at);
  if (isNaN(+date) || !isUuid(id)) throw new AppError('VALIDATION_FAILED', 'This page of the report is not known. Open the report again.');
  return { date, id };
}

/**
 * With `limit`: one page, and `next` for the one after it. Without: everything up to 20,000 rows, and `truncated` says when that is not
 * all. The totals and the count are those of the whole period in both cases.
 */
export async function buildSalesRegister(input: ReportInput): Promise<ReportResult> {
  const { from, to } = range(input);
  const asked = Number(input.query.limit);
  const paged = Number.isInteger(asked) && asked > 0;
  const take = paged ? Math.min(asked, PAGE_MAX) : WHOLE_LIMIT;
  // One more than the page holds, to know whether there is another.
  const [{ count, ...t }, { rows, places }] = await Promise.all([readTotals(input), readRows(input, paged ? fromCursor(input.query.cursor) : null, take + 1)]);
  const more = rows.length > take;
  return result('sales-register', COLUMNS, rows.slice(0, take), {
    totals: { ...t, tax: t.cgst + t.sgst + t.igst + t.cess }, count, from, to,
    ...(paged ? { next: more ? toCursor(places[take - 1]!) : null } : { truncated: more }),
  });
}

/** All rows as a CSV file. The database shows this transaction one and the same moment, so bills made meanwhile change nothing. */
export async function salesRegisterFile(input: ReportInput, progress: (pct: number) => Promise<void>, block = BLOCK): Promise<{ data: Buffer; rows: number }> {
  return inTransaction(async () => {
    const want = await readTotals(input);
    const parts = [Buffer.from(`\ufeff${csvLines(COLUMNS, [], true)}`, 'utf8')];
    const have = { count: 0, ...(Object.fromEntries(AMOUNTS.map((k) => [k, 0])) as Amounts) };
    let after: Place | null = null;
    for (;;) {
      const { rows, places } = await readRows(input, after, block);
      if (!rows.length) break;
      parts.push(Buffer.from(`\r\n${csvLines(COLUMNS, rows)}`, 'utf8'));
      have.count += rows.length;
      for (const r of rows) for (const k of AMOUNTS) have[k] += r[k];
      after = places.at(-1)!;
      await progress(10 + (80 * have.count) / Math.max(1, want.count));
    }
    // A file that does not add up is worse than none.
    if (have.count !== want.count || AMOUNTS.some((k) => have[k] !== want[k])) throw new Error(`sales register: ${have.count} of ${want.count} rows, or their sums, do not agree with the totals`);
    return { data: Buffer.concat(parts), rows: have.count };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeoutMs: 10 * 60_000 });
}
