/** The end of moving in: our balances beside those of the old program, "finished", and opening it again. */
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';
import { costOf, stockTotals } from '../inventory/costing';
import { postJournal, reverseJournal } from '../accounting/ledger.service';
import { accountsBatch, balancesAt, creditOf, usualSide } from './accounts';
import { lockStart, OPENING_EQUITY, startOf } from './opening.service';

/** As read off the old program, in paise. Accounts by code, positive on their usual side. */
export interface OldTotals {
  customersMinor?: number; customerAdvancesMinor?: number; suppliersMinor?: number; supplierAdvancesMinor?: number; stockMinor?: number; netWorthMinor?: number;
  accounts?: Record<string, number>;
}
export interface Line { key: string; name: string; oursMinor: number; oldMinor: number | null; differenceMinor: number | null; /** Contained in ours, but not from a list: booked here by hand before the start. */ otherMinor?: number; required: boolean }
interface Stored { totals?: OldTotals; /** The comparison as it was when moving in was finished. */ finishedWith?: Line[] }
const org = () => Prisma.sql`${requireTenant().organizationId}::uuid`;

/** What the lists say now against what the books say now. They must be the same, whatever happened since the start. */
async function listsAgree() {
  const [now, [people], [trial], held] = await Promise.all([
    balancesAt(new Date('9999-01-01')),
    rawQuery<{ c: bigint | null; s: bigint | null }>(Prisma.sql`SELECT (SELECT SUM("balanceMinor") FROM customers WHERE "organizationId" = ${org()}) AS c, (SELECT SUM("balanceMinor") FROM suppliers WHERE "organizationId" = ${org()}) AS s`),
    rawQuery<{ dr: bigint | null; cr: bigint | null }>(Prisma.sql`SELECT SUM("debitMinor") AS dr, SUM("creditMinor") AS cr FROM journal_lines WHERE "organizationId" = ${org()}`),
    stockTotals({}),
  ]);
  const items = await db().product.findMany({ where: { id: { in: [...held].filter(([, q]) => q).map(([id]) => id) } }, select: { id: true, avgCostMinor: true, avgCostMilli: true } });
  return {
    customers: Number(people?.c ?? 0) === (now.get('1100') ?? 0), suppliers: Number(people?.s ?? 0) === -(now.get('2000') ?? 0), debitEqualsCredit: Number(trial?.dr ?? 0) === Number(trial?.cr ?? 0),
    /** Value of the shelves against the stock account. Goods on the way between two places are in the account only. */
    stockDifferenceMinor: items.reduce((a, p) => a + costOf(p, held.get(p.id)!), 0) - (now.get('1200') ?? 0),
  };
}

export async function reconciliation(typed?: OldTotals) {
  const s = await db().openingSetup.findFirst();
  if (!s) throw new AppError('INVALID_STATE', 'Choose your start date first');
  const start = startOf(s);
  const totals = typed ?? (s.oldTotals as unknown as Stored | null)?.totals ?? {};
  const [at, bills, [stock], accounts, batch, lists] = await Promise.all([
    balancesAt(start.bookedAt),
    rawQuery<{ who: 'customer' | 'supplier'; kind: 'bill' | 'advance'; n: bigint }>(Prisma.sql`
      SELECT CASE WHEN "customerId" IS NULL THEN 'supplier' ELSE 'customer' END AS who, kind::text AS kind, SUM("amountMinor") AS n FROM opening_bills WHERE "organizationId" = ${org()} AND "undoneAt" IS NULL GROUP BY 1, 2`),
    rawQuery<{ n: bigint | null }>(Prisma.sql`SELECT SUM("valueMinor") AS n FROM stock_adjustments WHERE "organizationId" = ${org()} AND reason = 'opening' AND date <= ${start.bookedAt}`),
    db().account.findMany({ where: { type: { in: ['asset', 'liability'] } }, orderBy: { code: 'asc' } }), accountsBatch(), listsAgree(),
  ]);
  const bal = (code: string) => at.get(code) ?? 0;
  const list = (who: string, kind: string) => Number(bills.find((b) => b.who === who && b.kind === kind)?.n ?? 0);
  const line = (key: string, name: string, oursMinor: number, old: number | undefined, o: { otherMinor?: number; required?: boolean } = {}): Line =>
    ({ key, name, oursMinor, oldMinor: old ?? null, differenceMinor: old == null ? null : oursMinor - old, ...(o.otherMinor ? { otherMinor: o.otherMinor } : {}), required: Boolean(o.required) });
  // Entries of our own from before the start stand in the books beside the lists. They are counted with the dues and named.
  const cOther = bal('1100') - (list('customer', 'bill') - list('customer', 'advance'));
  const sOther = -bal('2000') - (list('supplier', 'bill') - list('supplier', 'advance'));
  const stockOther = bal('1200') - Number(stock?.n ?? 0);
  const lines = [
    line('customers', 'Customers owe you', list('customer', 'bill') + cOther, totals.customersMinor, { otherMinor: cOther, required: true }),
    line('customerAdvances', 'Advances from customers', list('customer', 'advance'), totals.customerAdvancesMinor),
    line('suppliers', 'You owe suppliers', list('supplier', 'bill') + sOther, totals.suppliersMinor, { otherMinor: sOther, required: true }),
    line('supplierAdvances', 'Advances to suppliers', list('supplier', 'advance'), totals.supplierAdvancesMinor),
    line('stock', 'Stock at cost', bal('1200'), totals.stockMinor, { otherMinor: stockOther, required: true }),
    ...accounts.filter((a) => !['receivable', 'payable', 'inventory'].includes(a.subtype ?? '') && (bal(a.code) || totals.accounts?.[a.code] != null))
      .map((a) => line(`account:${a.code}`, a.subtype === 'gst_before' && s.gstCreditConfirmedAt ? 'GST credit from before' : a.name, usualSide(a) === 'debit' ? bal(a.code) : -bal(a.code) || 0, totals.accounts?.[a.code])),
    line('netWorth', 'Net worth: capital and profit so far', -bal(OPENING_EQUITY) || 0, totals.netWorthMinor),
  // An advance or net worth of nothing, with nothing typed, is no question.
  ].filter((l) => l.required || l.oursMinor !== 0 || l.oldMinor !== null);
  return {
    startDate: start.day, bookedOn: start.bookedAt, status: s.status, lines,
    missing: lines.filter((l) => l.required && l.oldMinor === null).map((l) => l.key), notCompared: lines.filter((l) => !l.required && l.oldMinor === null).map((l) => l.key),
    different: lines.filter((l) => l.differenceMinor).map((l) => l.key),
    books: lists, profitBeforeMinor: s.profitBeforeMinor === null ? null : Number(s.profitBeforeMinor),
    gstCredit: creditOf(batch) ? { confirmedAt: s.gstCreditConfirmedAt } : null,
    differenceReason: s.differenceReason, finishedWith: s.status === 'finished' ? (s.oldTotals as unknown as Stored | null)?.finishedWith ?? null : null,
  };
}

const json = (v: Stored) => v as unknown as Prisma.InputJsonValue;

/** Keeps the figures of the old program, so that comparing can go on another day. */
export async function saveTotals(totals: OldTotals, profitBeforeMinor?: number | null) {
  await inTransaction(async (tx) => {
    const start = await lockStart();
    await tx.openingSetup.update({ where: { id: start.id }, data: { oldTotals: json({ totals }), ...(profitBeforeMinor === undefined ? {} : { profitBeforeMinor }) } });
  });
  return reconciliation();
}

/** Needs a comparison. What differs or was not compared needs a written reason, which stays visible. */
export async function finish(ctx: Ctx, input: { totals: OldTotals; profitBeforeMinor?: number | null; reason?: string }) {
  return inTransaction(async (tx) => {
    const start = await lockStart();
    const r = await reconciliation(input.totals);
    if (!r.books.customers || !r.books.suppliers || !r.books.debitEqualsCredit) throw new AppError('INVALID_STATE', 'The lists and the books do not agree. Please contact support before finishing.', { books: r.books });
    if (r.missing.length) throw new AppError('VALIDATION_FAILED', 'Enter the totals of your old program for customers, suppliers and stock. Enter 0 if there is nothing.', { missing: r.missing });
    const open = [...r.different, ...r.notCompared];
    if (open.length && (input.reason?.length ?? 0) < 5) throw new AppError('VALIDATION_FAILED', r.different.length ? 'The totals differ. Correct them, or write down why' : 'Some lines were not compared. Compare them, or write down why', { different: r.different, notCompared: r.notCompared, fields: { reason: 'Needed' } });
    await tx.openingSetup.update({
      where: { id: start.id },
      data: { status: 'finished', finishedAt: new Date(), finishedBy: ctx.userId, differenceReason: open.length ? input.reason : null, oldTotals: json({ totals: input.totals, finishedWith: r.lines }), ...(input.profitBeforeMinor === undefined ? {} : { profitBeforeMinor: input.profitBeforeMinor }) },
    });
    return { different: r.different, notCompared: r.notCompared };
  });
}

const capitalEntry = (setupId: string) => db().journalEntry.findFirst({ where: { sourceKind: 'opening_capital', sourceId: setupId, reversedBy: null, kind: { not: 'reversal' } }, select: { id: true, number: true, totalMinor: true } });

/** The owner opens it again. A transfer to capital is taken back, because it was made from these balances. */
export async function reopen(ctx: Ctx, reason: string) {
  return inTransaction(async (tx) => {
    const start = await lockStart({ finished: true });
    const s = await tx.openingSetup.findUniqueOrThrow({ where: { id: start.id } });
    if (s.status !== 'finished') throw new AppError('INVALID_STATE', 'Moving in is not finished');
    const moved = await capitalEntry(start.id);
    if (moved) await reverseJournal(ctx, moved.id, `Transfer to capital taken back: ${reason}`, { sameDate: true });
    await tx.openingSetup.update({ where: { id: start.id }, data: { status: 'open', finishedAt: null, finishedBy: null, differenceReason: null, reopenedAt: new Date(), reopenedBy: ctx.userId, reopenReason: reason } });
  });
}

/**
 * Whether the net worth may go to the owner's capital now. In the middle of a year it also holds the profit made before the start,
 * so it waits until that year is closed here. Only a start on the first day of a financial year may do it at once.
 */
export async function capitalState(ctx: Ctx) {
  const s = await db().openingSetup.findFirst();
  if (!s) throw new AppError('INVALID_STATE', 'Choose your start date first');
  const start = startOf(s);
  const [at, moved, closed] = await Promise.all([balancesAt(new Date('9999-01-01')), capitalEntry(s.id), db().yearClose.findFirst({ where: { status: 'closed', start: { lte: start.startsAt }, end: { gte: start.startsAt } }, select: { label: true } })]);
  const firstDay = start.startsAt.getDate() === 1 && start.startsAt.getMonth() + 1 === ctx.settings.fyStartMonth;
  const amountMinor = -(at.get(OPENING_EQUITY) ?? 0) || 0;
  const why = moved ? null
    : s.status !== 'finished' ? 'Finish moving in first'
      : !firstDay && !closed ? 'You started inside a financial year. This amount also holds the profit you made before, so it stays here until the annual accounts are done and the year is closed.'
        : !amountMinor ? 'There is nothing to move' : null;
  return { amountMinor, allowed: !moved && !why, why, moved: moved ? { number: moved.number, amountMinor: Number(moved.totalMinor) } : null, date: firstDay ? start.bookedAt : null, setupId: s.id };
}

export async function toCapital(ctx: Ctx, amountMinor: number) {
  return inTransaction(async () => {
    await lockStart({ finished: true });
    const c = await capitalState(ctx);
    if (c.moved) throw new AppError('INVALID_STATE', `This was moved to capital already, with entry ${c.moved.number}`);
    if (!c.allowed) throw new AppError('INVALID_STATE', c.why!);
    if (c.amountMinor !== amountMinor) throw new AppError('CONFLICT', 'The amount changed meanwhile. Look at it again', { amountMinor: c.amountMinor });
    return (await postJournal(ctx, { ...(c.date ? { date: c.date } : {}), memo: "Net worth at the start moved to the owner's capital", source: { kind: 'opening_capital', id: c.setupId }, lines: [{ account: OPENING_EQUITY, debit: amountMinor }, { account: '3000', credit: amountMinor }] }))!;
  });
}
