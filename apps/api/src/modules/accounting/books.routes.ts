/**
 * Books control: period locks and year-end close, bank reconciliation, and the fixed asset register
 * with monthly depreciation. All postings go through `postJournal`, so they balance, are numbered,
 * respect the lock date and can only be undone by reversal.
 */
import { createHash } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, uuid, optStr, signedMinor } from '../../lib/z';
import { requireAllBranches, requirePermission } from '../../middleware/auth';
import { startOf } from '../opening/opening.service';
import { ensureChartOfAccounts, METHOD_ACCOUNT, postJournal, reverseJournal } from './ledger.service';

export const booksRouter = Router();

const endOfDay = (d: string) => new Date(`${d}T23:59:59.999`);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthEnd = (month: string) => { const [y, m] = month.split('-').map(Number) as [number, number]; return new Date(y, m, 0, 23, 59, 59, 999); };
const monthIndex = (month: string) => { const [y, m] = month.split('-').map(Number) as [number, number]; return y * 12 + (m - 1); };
const monthOf = (idx: number) => `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const orgOf = (req: Request) => req.auth!.organizationId;

/** Manual postings may not touch accounts that documents maintain. */
const DOCUMENT_SUBTYPES = ['receivable', 'payable', 'inventory'];

// ================================================================ locks and year-end close

function fiscalYear(startYear: number, fyStartMonth: number) {
  const start = new Date(startYear, fyStartMonth - 1, 1);
  const end = new Date(startYear + 1, fyStartMonth - 1, 0, 23, 59, 59, 999);
  const label = fyStartMonth === 1 ? `FY ${startYear}` : `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  return { start, end, label };
}

/** Sets the organisation's single books-lock row (created on first use). */
async function setLock(orgId: string, data: { lockedThrough: Date | null; note?: string | null; updatedBy: string }) {
  await db().booksLock.upsert({ where: { organizationId: orgId }, create: data, update: data });
}

/** Income and expense balances for a year, excluding any closing entry already posted for it. */
async function profitAndLossLines(orgId: string, start: Date, end: Date) {
  await ensureChartOfAccounts();
  const accounts = await db().account.findMany({ where: { type: { in: ['income', 'expense'] } }, orderBy: { code: 'asc' } });
  const rows = await rawQuery<{ accountId: string; dr: bigint; cr: bigint }>(Prisma.sql`
    SELECT l."accountId", SUM(l."debitMinor") AS dr, SUM(l."creditMinor") AS cr
    FROM journal_lines l JOIN journal_entries e ON e."organizationId" = l."organizationId" AND e.id = l."entryId"
    WHERE l."organizationId" = ${orgId}::uuid AND e.date >= ${start} AND e.date <= ${end} AND e."sourceKind" IS DISTINCT FROM 'year_close'
    GROUP BY l."accountId"`);
  const bal = new Map(rows.map((r) => [r.accountId, Number(r.dr) - Number(r.cr)]));
  const lines = accounts.map((a) => ({ code: a.code, name: a.name, type: a.type, netMinor: bal.get(a.id) ?? 0 })).filter((l) => l.netMinor !== 0);
  const netProfitMinor = -lines.reduce((s, l) => s + l.netMinor, 0);
  return { lines, netProfitMinor };
}

booksRouter.get('/books/periods', requirePermission('accounting.period.view'), async (req, res) => {
  const ctx = await ctxFrom(req);
  const [lock, years, first] = await Promise.all([
    db().booksLock.findFirst(),
    db().yearClose.findMany({ orderBy: { start: 'desc' } }),
    db().journalEntry.findFirst({ select: { date: true }, orderBy: { date: 'asc' } }),
  ]);
  const fyStartMonth = ctx.settings.fyStartMonth;
  const now = new Date();
  const currentStart = now.getMonth() + 1 >= fyStartMonth ? now.getFullYear() : now.getFullYear() - 1;
  const firstStart = first ? (first.date.getMonth() + 1 >= fyStartMonth ? first.date.getFullYear() : first.date.getFullYear() - 1) : currentStart;
  const closed = new Set(years.filter((y) => y.status === 'closed').map((y) => y.start.getTime()));
  const closable = [];
  for (let y = firstStart; y < currentStart; y++) {
    const fy = fiscalYear(y, fyStartMonth);
    if (!closed.has(fy.start.getTime())) closable.push({ startYear: y, label: fy.label, start: fy.start, end: fy.end });
  }
  res.json({ lock: lock?.lockedThrough ? { lockedThrough: ymd(lock.lockedThrough), note: lock.note ?? undefined } : null, years: req.auth!.branchAccess.all ? years : years.map(({ netProfitMinor: _p, ...y }) => y), closable, fyStartMonth, current: fiscalYear(currentStart, fyStartMonth) });
});

booksRouter.put('/books/lock', requirePermission('accounting.period.manage'), requireAllBranches, async (req, res) => {
  const input = parse(z.object({ lockedThrough: dateStr.nullable(), note: optStr(200) }), req.body);
  const latestClose = await db().yearClose.findFirst({ where: { status: 'closed' }, orderBy: { end: 'desc' } });
  const target = input.lockedThrough ? endOfDay(input.lockedThrough) : null;
  if (target && target > new Date()) throw new AppError('VALIDATION_FAILED', 'The lock date cannot be in the future', { fields: { lockedThrough: 'Must be today or earlier' } });
  if (latestClose && (!target || target < latestClose.end)) {
    throw new AppError('INVALID_STATE', `${latestClose.label} is closed, so the books stay locked at least to ${ymd(latestClose.end)}. Reopen the year first.`);
  }
  const before = await db().booksLock.findFirst();
  await setLock(orgOf(req), { lockedThrough: target, note: input.note ?? null, updatedBy: req.auth!.userId });
  await audit(req, {
    action: 'books.lock_changed', entity: 'booksLock',
    summary: target ? `Books locked through ${input.lockedThrough}${before?.lockedThrough ? ` (was ${ymd(before.lockedThrough)})` : ''}` : `Books unlocked (was ${before?.lockedThrough ? ymd(before.lockedThrough) : 'open'})`,
  });
  res.json({ lockedThrough: input.lockedThrough });
});

booksRouter.get('/books/year-close/preview', requirePermission('accounting.period.view'), requireAllBranches, async (req, res) => {
  const startYear = parse(z.coerce.number().int().min(2000).max(2100), req.query.startYear);
  const ctx = await ctxFrom(req);
  const fy = fiscalYear(startYear, ctx.settings.fyStartMonth);
  const pl = await profitAndLossLines(orgOf(req), fy.start, fy.end);
  // A business that moved in during this year: the profit before that day is in the old program, not in this figure.
  const s = await db().openingSetup.findFirst({ select: { startDate: true, profitBeforeMinor: true } });
  const from = s && startOf({ id: '', startDate: s.startDate }).startsAt;
  const movedIn = from && from > fy.start && from <= fy.end ? { startDate: s.startDate.toISOString().slice(0, 10), profitBeforeMinor: s.profitBeforeMinor === null ? null : Number(s.profitBeforeMinor) } : null;
  res.json({ ...fy, ...pl, movedIn });
});

booksRouter.post('/books/year-close', requirePermission('accounting.period.manage'), requireAllBranches, async (req, res) => {
  const { startYear } = parse(z.object({ startYear: z.number().int().min(2000).max(2100) }), req.body);
  const result = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const fy = fiscalYear(startYear, ctx.settings.fyStartMonth);
    if (fy.end >= new Date()) throw new AppError('INVALID_STATE', `${fy.label} has not ended yet`);
    if (await tx.yearClose.findFirst({ where: { start: fy.start, status: 'closed' }, select: { id: true } })) throw new AppError('CONFLICT', `${fy.label} is already closed`);
    const pl = await profitAndLossLines(orgOf(req), fy.start, fy.end);
    const attempt = await tx.yearClose.count({ where: { start: fy.start } });
    const je = await postJournal(ctx, {
      date: fy.end, memo: `Year-end close ${fy.label}: profit and loss transferred to retained earnings`, kind: 'auto', allowLocked: true,
      source: { kind: 'year_close', number: fy.label }, postingKey: `year_close:${ymd(fy.start)}:${attempt + 1}`,
      lines: [
        ...pl.lines.map((l) => ({ account: l.code, debit: l.netMinor < 0 ? -l.netMinor : 0, credit: l.netMinor > 0 ? l.netMinor : 0 })),
        { account: '3100', credit: pl.netProfitMinor > 0 ? pl.netProfitMinor : 0, debit: pl.netProfitMinor < 0 ? -pl.netProfitMinor : 0 },
      ],
    });
    // A partial unique index allows one closed row per year: a concurrent close fails here.
    const yc = await tx.yearClose.create({
      data: { label: fy.label, start: fy.start, end: fy.end, netProfitMinor: pl.netProfitMinor, journalId: je?.id, journalNumber: je?.number, closedBy: req.auth!.userId, closedAt: new Date() },
    });
    const lock = await tx.booksLock.findFirst();
    if (!lock?.lockedThrough || lock.lockedThrough < fy.end) await setLock(orgOf(req), { lockedThrough: fy.end, note: `${fy.label} closed`, updatedBy: req.auth!.userId });
    return yc;
  }).catch((e: unknown) => { if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'This year is already closed'); throw e; });
  await audit(req, { action: 'books.year_closed', entity: 'yearClose', entityId: result.id, summary: `${result.label} closed; net ${result.netProfitMinor >= 0 ? 'profit' : 'loss'} ₹${(Math.abs(result.netProfitMinor) / 100).toFixed(2)} moved to retained earnings${result.journalNumber ? ` (${result.journalNumber})` : ''}` });
  res.status(201).json(result);
});

booksRouter.post('/books/year-close/:id/reopen', requirePermission('accounting.period.manage'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Closed year');
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Say why the year is being reopened').max(300) }), req.body);
  const result = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const yc = await tx.yearClose.findFirst({ where: { id, status: 'closed' } });
    if (!yc) throw new AppError('INVALID_STATE', 'This year is not closed');
    if (await tx.yearClose.findFirst({ where: { status: 'closed', start: { gt: yc.start } }, select: { id: true } })) throw new AppError('INVALID_STATE', 'Reopen the later closed years first');
    // Flip first: of two concurrent reopens only one gets here with count 1.
    const flipped = await tx.yearClose.updateMany({ where: { id, status: 'closed' }, data: { status: 'reopened', reopenedBy: req.auth!.userId, reopenedAt: new Date(), reopenReason: reason } });
    if (flipped.count !== 1) throw new AppError('INVALID_STATE', 'This year is not closed');
    let reversal: Awaited<ReturnType<typeof postJournal>> = null;
    if (yc.journalId) {
      const je = await tx.journalEntry.findUnique({ where: { id: yc.journalId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
      if (!je) throw notFound('Closing journal');
      reversal = await postJournal(ctx, {
        date: yc.end, memo: `Reopen ${yc.label}: closing entry ${je.number} reversed — ${reason}`, kind: 'reversal', reversalOf: je.id, allowLocked: true,
        source: { kind: 'year_close', number: yc.label },
        lines: je.lines.map((l) => ({ account: l.accountCode, debit: l.creditMinor, credit: l.debitMinor })),
      });
      if (reversal) {
        const marked = await tx.journalEntry.updateMany({ where: { id: je.id, reversedBy: null }, data: { reversedBy: reversal.id } });
        if (marked.count !== 1) throw new AppError('CONFLICT', `${je.number} is already reversed`);
        await tx.yearClose.update({ where: { id }, data: { reversalJournalId: reversal.id } });
      }
    }
    const previous = await tx.yearClose.findFirst({ where: { status: 'closed', end: { lt: yc.start } }, orderBy: { end: 'desc' } });
    await setLock(orgOf(req), { lockedThrough: previous?.end ?? null, note: `${yc.label} reopened`, updatedBy: req.auth!.userId });
    return { ...yc, status: 'reopened' as const, reversalJournalId: reversal?.id ?? null, reopenReason: reason };
  });
  await audit(req, { action: 'books.year_reopened', entity: 'yearClose', entityId: id, summary: `${result.label} reopened: ${reason}` });
  res.json(result);
});

// ================================================================ bank reconciliation

async function bankAccount(id: string) {
  const a = await db().account.findUnique({ where: { id } });
  if (!a || !['bank', 'cash'].includes(a.subtype ?? '')) throw new AppError('VALIDATION_FAILED', 'Choose a bank account');
  return a;
}

type BookItem = { id: string; number: string; date: Date; memo?: string; source: { kind: string; number?: string } | null; kind: string; reversedBy?: string; amountMinor: number };

/** Net movement of each journal on one account (debit positive = money in), up to a date (all dates when omitted). */
async function bookItems(orgId: string, accountId: string, to?: Date): Promise<BookItem[]> {
  const rows = await rawQuery<{ id: string; number: string; date: Date; memo: string | null; sourceKind: string | null; sourceNumber: string | null; kind: string; reversedBy: string | null; amount: bigint }>(Prisma.sql`
    SELECT e.id, e.number, e.date, e.memo, e."sourceKind", e."sourceNumber", e.kind::text AS kind, e."reversedBy", SUM(l."debitMinor" - l."creditMinor") AS amount
    FROM journal_lines l JOIN journal_entries e ON e."organizationId" = l."organizationId" AND e.id = l."entryId"
    WHERE l."organizationId" = ${orgId}::uuid AND l."accountId" = ${accountId}::uuid ${to ? Prisma.sql`AND e.date <= ${to}` : Prisma.empty}
    GROUP BY e.id
    HAVING SUM(l."debitMinor" - l."creditMinor") <> 0
    ORDER BY e.date, e.number`);
  return rows.map((r) => ({
    id: r.id, number: r.number, date: r.date, memo: r.memo ?? undefined, kind: r.kind, reversedBy: r.reversedBy ?? undefined, amountMinor: Number(r.amount),
    source: r.sourceKind ? { kind: r.sourceKind, number: r.sourceNumber ?? undefined } : null,
  }));
}

booksRouter.get('/bank/accounts', requirePermission('accounting.bank.view'), requireAllBranches, async (_req, res) => {
  await ensureChartOfAccounts();
  const accounts = await db().account.findMany({ where: { subtype: 'bank', archivedAt: null }, orderBy: { code: 'asc' } });
  const ids = accounts.map((a) => a.id);
  const [book, stmt] = await Promise.all([
    db().journalLine.groupBy({ by: ['accountId'], where: { accountId: { in: ids } }, _sum: { debitMinor: true, creditMinor: true } }),
    db().bankStatementLine.groupBy({ by: ['accountId', 'status'], where: { accountId: { in: ids } }, _count: { _all: true }, _max: { date: true } }),
  ]);
  const bookBy = new Map(book.map((b) => [b.accountId, Number(b._sum.debitMinor ?? 0) - Number(b._sum.creditMinor ?? 0)]));
  res.json({
    items: accounts.map((a) => {
      const s = stmt.filter((x) => x.accountId === a.id);
      const count = (k: string) => s.find((x) => x.status === k)?._count._all ?? 0;
      const last = s.reduce<Date | null>((m, x) => (x._max.date && (!m || x._max.date > m) ? x._max.date : m), null);
      return { id: a.id, code: a.code, name: a.name, bookBalanceMinor: bookBy.get(a.id) ?? 0, unmatched: count('unmatched'), matched: count('matched'), ignored: count('ignored'), lastStatementDate: last };
    }),
  });
});

booksRouter.post('/bank/:accountId/import', requirePermission('accounting.bank.manage'), requireAllBranches, async (req, res) => {
  const accountId = idParam(req, 'accountId', 'Account');
  const account = await bankAccount(accountId);
  const { lines } = parse(z.object({
    lines: z.array(z.object({ date: dateStr, description: z.string().trim().min(1).max(300), reference: optStr(80), amountMinor: signedMinor.refine((v) => v !== 0, 'Amount cannot be zero') })).min(1, 'No statement lines found').max(2000, 'Import at most 2,000 lines at a time'),
  }), req.body);
  const batch = newId();
  const seen = new Map<string, number>();
  const docs = lines.map((l) => {
    const base = [accountId, l.date.slice(0, 10), l.amountMinor, l.description.toLowerCase().replace(/\s+/g, ' '), l.reference ?? ''].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return {
      accountId, date: new Date(`${l.date.slice(0, 10)}T12:00:00`), description: l.description, reference: l.reference, amountMinor: l.amountMinor,
      importBatch: batch, importedBy: req.auth!.userId, fingerprint: createHash('sha256').update(`${base}|${n}`).digest('hex'),
    };
  });
  // Lines already imported (same fingerprint) are skipped by the unique (account, fingerprint) index.
  const { count: imported } = await db().bankStatementLine.createMany({ data: docs, skipDuplicates: true });
  await audit(req, { action: 'bank.statement_imported', entity: 'account', entityId: accountId, summary: `${imported} statement line(s) imported into ${account.name}${docs.length - imported ? `; ${docs.length - imported} already imported were skipped` : ''}` });
  res.status(201).json({ imported, duplicates: docs.length - imported });
});

booksRouter.get('/bank/:accountId/workspace', requirePermission('accounting.bank.view'), requireAllBranches, async (req, res) => {
  const accountId = idParam(req, 'accountId', 'Account');
  const account = await bankAccount(accountId);
  const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? endOfDay(req.query.to) : endOfDay(ymd(new Date()));
  const [items, statement] = await Promise.all([
    bookItems(orgOf(req), accountId, to),
    db().bankStatementLine.findMany({ where: { accountId, date: { lte: to } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
  ]);
  const matchedJournals = new Set(statement.flatMap((s) => (s.journalId ? [s.journalId] : [])));
  // A voided entry and its reversal cancel out; unless either was matched, neither is an uncleared item.
  const reversedPairs = new Set<string>();
  for (const i of items) if (i.reversedBy && !matchedJournals.has(i.id) && !matchedJournals.has(i.reversedBy)) { reversedPairs.add(i.id); reversedPairs.add(i.reversedBy); }
  const uncleared = items.filter((i) => !matchedJournals.has(i.id) && !reversedPairs.has(i.id));
  const bookBalance = items.reduce((s, i) => s + i.amountMinor, 0);
  const unclearedIn = uncleared.filter((i) => i.amountMinor > 0).reduce((s, i) => s + i.amountMinor, 0);
  const unclearedOut = -uncleared.filter((i) => i.amountMinor < 0).reduce((s, i) => s + i.amountMinor, 0);
  const unmatched = statement.filter((s) => s.status === 'unmatched');
  const bankOnly = unmatched.reduce((s, l) => s + l.amountMinor, 0);

  // Suggestions: same amount, within five days, journal not yet matched.
  const DAY = 86_400_000;
  const suggestions: Record<string, { id: string; number: string; date: Date; memo?: string }[]> = {};
  for (const l of unmatched) {
    const c = uncleared.filter((i) => i.amountMinor === l.amountMinor && Math.abs(+i.date - +l.date) <= 5 * DAY);
    if (c.length) suggestions[l.id] = c.slice(0, 5).map((i) => ({ id: i.id, number: i.number, date: i.date, memo: i.memo }));
  }
  res.json({
    account: { id: account.id, code: account.code, name: account.name },
    to,
    statement,
    uncleared,
    suggestions,
    summary: {
      bookBalanceMinor: bookBalance,
      unclearedDepositsMinor: unclearedIn,
      unclearedPaymentsMinor: unclearedOut,
      bankOnlyMinor: bankOnly,
      /** What the bank statement should show if everything is accounted for. */
      expectedBankBalanceMinor: bookBalance - unclearedIn + unclearedOut + bankOnly,
    },
  });
});

async function lineFor(id: string) {
  const l = await db().bankStatementLine.findUnique({ where: { id } });
  if (!l) throw notFound('Statement line');
  return l;
}

const alreadyMatched = (number: string) => (e: unknown): never => { if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${number} is already matched to another statement line`); throw e; };

booksRouter.post('/bank/lines/:id/match', requirePermission('accounting.bank.manage'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const { journalId } = parse(z.object({ journalId: uuid }), req.body);
  const line = await lineFor(id);
  if (line.status !== 'unmatched') throw new AppError('INVALID_STATE', 'This line is already matched or ignored');
  const item = (await bookItems(orgOf(req), line.accountId)).find((i) => i.id === journalId);
  if (!item) throw new AppError('VALIDATION_FAILED', 'That journal does not touch this bank account');
  if (item.amountMinor !== line.amountMinor) throw new AppError('VALIDATION_FAILED', `Amounts differ: the statement shows ₹${(line.amountMinor / 100).toFixed(2)} but ${item.number} moved ₹${(item.amountMinor / 100).toFixed(2)}`);
  const r = await db().bankStatementLine.updateMany({ where: { id, status: 'unmatched' }, data: { status: 'matched', journalId: item.id, journalNumber: item.number, matchedBy: req.auth!.userId, matchedAt: new Date() } })
    .catch(alreadyMatched(item.number));
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'This line was matched by someone else');
  await audit(req, { action: 'bank.line_matched', entity: 'bankStatementLine', entityId: id, summary: `Statement line "${line.description}" matched to ${item.number}` });
  res.json({ ok: true });
});

booksRouter.post('/bank/lines/:id/unmatch', requirePermission('accounting.bank.manage'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const line = await lineFor(id);
  if (line.status === 'unmatched') throw new AppError('INVALID_STATE', 'This line is not matched');
  await db().bankStatementLine.update({ where: { id }, data: { status: 'unmatched', journalId: null, journalNumber: null, matchedBy: null, matchedAt: null } });
  await audit(req, { action: 'bank.line_unmatched', entity: 'bankStatementLine', entityId: id, summary: `Statement line "${line.description}" unmatched${line.journalNumber ? ` from ${line.journalNumber}` : ''}` });
  res.json({ ok: true });
});

booksRouter.post('/bank/lines/:id/ignore', requirePermission('accounting.bank.manage'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
  const r = await db().bankStatementLine.updateMany({ where: { id, status: 'unmatched' }, data: { status: 'ignored', journalNumber: null, matchedBy: req.auth!.userId, matchedAt: new Date() } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only unmatched lines can be ignored');
  await audit(req, { action: 'bank.line_ignored', entity: 'bankStatementLine', entityId: id, summary: `Statement line ignored: ${reason}` });
  res.json({ ok: true });
});

/** Books a bank-only item (charges, interest, a direct debit) and matches the line to it. */
booksRouter.post('/bank/lines/:id/post', requirePermission('accounting.bank.manage'), requireAllBranches, requirePermission('accounting.journal.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const input = parse(z.object({ accountId: uuid, memo: optStr(200) }), req.body);
  const line = await lineFor(id);
  if (line.status !== 'unmatched') throw new AppError('INVALID_STATE', 'This line is already matched or ignored');
  const bank = await bankAccount(line.accountId);
  const contra = await db().account.findUnique({ where: { id: input.accountId } });
  if (!contra || contra.id === bank.id) throw new AppError('VALIDATION_FAILED', 'Choose the other account', { fields: { accountId: 'Required' } });
  if (DOCUMENT_SUBTYPES.includes(contra.subtype ?? '')) throw new AppError('VALIDATION_FAILED', `${contra.name} is maintained by documents. Record a customer receipt or supplier payment instead, then match it.`);
  const je = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const amt = Math.abs(line.amountMinor);
    // Booked before and unmatched since: that entry is reversed, so the bank line is never in the books twice.
    const before = await tx.journalEntry.findMany({ where: { sourceKind: 'bank_statement', sourceId: line.id, kind: 'manual' }, select: { id: true, number: true, reversedBy: true } });
    for (const old of before.filter((x) => !x.reversedBy)) {
      if (await tx.bankStatementLine.findFirst({ where: { journalId: old.id }, select: { id: true } })) throw new AppError('INVALID_STATE', `${old.number}, booked from this line earlier, is matched to another statement line. Unmatch that one first.`);
      await reverseJournal(ctx, old.id, `Reversal of ${old.number}: bank line booked again`);
    }
    const posted = (await postJournal(ctx, {
      date: line.date, kind: 'manual', memo: input.memo ?? `Bank: ${line.description}`, source: { kind: 'bank_statement', id: line.id, number: line.reference ?? undefined }, postingKey: `bank_line:${line.id}${before.length ? `:${before.length + 1}` : ''}`,
      lines: line.amountMinor > 0 ? [{ account: bank.code, debit: amt }, { account: contra.code, credit: amt }] : [{ account: contra.code, debit: amt }, { account: bank.code, credit: amt }],
    }))!;
    const r = await tx.bankStatementLine.updateMany({ where: { id, status: 'unmatched' }, data: { status: 'matched', journalId: posted.id, journalNumber: posted.number, matchedBy: req.auth!.userId, matchedAt: new Date() } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This line was matched by someone else');
    return posted;
  });
  await audit(req, { action: 'bank.line_posted', entity: 'bankStatementLine', entityId: id, summary: `Bank-only item "${line.description}" booked to ${contra.name} as ${je.number}` });
  res.status(201).json(je);
});

/** Matches every unmatched line that has exactly one same-amount candidate within three days, and vice versa. */
booksRouter.post('/bank/:accountId/auto-match', requirePermission('accounting.bank.manage'), requireAllBranches, async (req, res) => {
  const accountId = idParam(req, 'accountId', 'Account');
  await bankAccount(accountId);
  const [items, statement] = await Promise.all([bookItems(orgOf(req), accountId), db().bankStatementLine.findMany({ where: { accountId } })]);
  const used = new Set(statement.flatMap((s) => (s.journalId ? [s.journalId] : [])));
  const free = items.filter((i) => !used.has(i.id));
  const unmatched = statement.filter((s) => s.status === 'unmatched');
  const DAY = 86_400_000;
  const near = (a: Date, b: Date) => Math.abs(+a - +b) <= 3 * DAY;
  let matched = 0;
  for (const l of unmatched) {
    const cands = free.filter((i) => i.amountMinor === l.amountMinor && near(i.date, l.date) && !used.has(i.id));
    if (cands.length !== 1) continue;
    const j = cands[0]!;
    const rivals = unmatched.filter((o) => o !== l && o.status === 'unmatched' && o.amountMinor === j.amountMinor && near(o.date, j.date));
    if (rivals.length) continue;
    const r = await db().bankStatementLine.updateMany({ where: { id: l.id, status: 'unmatched' }, data: { status: 'matched', journalId: j.id, journalNumber: j.number, matchedBy: req.auth!.userId, matchedAt: new Date() } })
      .catch((e: unknown) => { if (isDuplicateKey(e)) return { count: 0 }; throw e; });
    if (r.count === 1) { matched++; used.add(j.id); l.status = 'matched'; }
  }
  if (matched) await audit(req, { action: 'bank.auto_matched', entity: 'account', entityId: accountId, summary: `${matched} statement line(s) matched automatically` });
  res.json({ matched });
});

// ================================================================ fixed assets and depreciation

type AssetLike = { costMinor: number; salvageMinor?: number | null; accumulatedMinor?: number | null; method?: string | null; usefulLifeMonths?: number | null; wdvRateBps?: number | null; inUseFrom: Date };

/**
 * Depreciation for one month (full-month convention: an asset depreciates from the month it is put
 * to use). SLM spreads cost less salvage evenly over the useful life, with the last month taking the
 * rounding remainder. WDV charges a twelfth of the annual rate on the opening book value. Neither
 * takes the book value below salvage. Integer arithmetic throughout (BigInt for the WDV product).
 */
export function monthlyCharge(a: AssetLike, month: string, accumulated = a.accumulatedMinor ?? 0) {
  const salvage = a.salvageMinor ?? 0;
  const remaining = Math.max(0, a.costMinor - salvage - accumulated);
  if (!remaining) return 0;
  const k = monthIndex(month) - monthIndex(ym(a.inUseFrom)) + 1;
  if (k < 1) return 0;
  if (a.method === 'wdv') {
    const book = BigInt(a.costMinor - accumulated);
    const charge = Number((book * BigInt(a.wdvRateBps ?? 0) + 60_000n) / 120_000n);
    return Math.min(charge, remaining);
  }
  const life = a.usefulLifeMonths ?? 0;
  if (!life) return 0;
  if (k >= life) return remaining;
  return Math.min(Math.floor((a.costMinor - salvage) / life), remaining);
}

/** Charge for every month from the asset's next undepreciated month through `month`. */
function chargeThrough(a: AssetLike & { depreciatedThrough?: string | null }, month: string) {
  const startIdx = a.depreciatedThrough ? monthIndex(a.depreciatedThrough) + 1 : monthIndex(ym(a.inUseFrom));
  let acc = a.accumulatedMinor ?? 0;
  let total = 0;
  for (let i = startIdx; i <= monthIndex(month); i++) {
    const c = monthlyCharge(a, monthOf(i), acc);
    acc += c;
    total += c;
  }
  return total;
}

type AssetRow = {
  costMinor: number; accumulatedMinor: number; disposalDate: Date | null; disposalProceedsMinor: number | null; disposalMethod: string | null;
  disposalGainLossMinor: number | null; disposalJournalId: string | null; disposalNote: string | null;
};

/** Asset in the API shape: book value added, disposal columns nested as `disposal`. */
function assetView<T extends AssetRow>(a: T) {
  const { disposalDate, disposalProceedsMinor, disposalMethod, disposalGainLossMinor, disposalJournalId, disposalNote, ...rest } = a;
  return {
    ...(rest as Omit<T, keyof AssetRow> & Pick<AssetRow, 'costMinor' | 'accumulatedMinor'>),
    bookValueMinor: a.costMinor - a.accumulatedMinor,
    disposal: disposalDate ? { date: disposalDate, proceedsMinor: disposalProceedsMinor ?? 0, method: disposalMethod ?? undefined, gainLossMinor: disposalGainLossMinor ?? 0, journalId: disposalJournalId ?? undefined, note: disposalNote ?? undefined } : null,
  };
}

booksRouter.get('/assets', requirePermission('accounting.asset.view'), requireAllBranches, async (req, res) => {
  const where: Prisma.FixedAssetWhereInput = {};
  if (req.query.status === 'active' || req.query.status === 'disposed') where.status = req.query.status;
  const [items, runs] = await Promise.all([
    db().fixedAsset.findMany({ where, orderBy: { code: 'asc' } }),
    db().depreciationRun.findMany({ orderBy: { month: 'desc' }, take: 24, select: { id: true, month: true, totalMinor: true, journalNumber: true, _count: { select: { lines: true } } } }),
  ]);
  const active = items.filter((a) => a.status === 'active');
  res.json({
    items: items.map(assetView),
    runs: runs.map(({ _count, ...r }) => ({ ...r, assets: _count.lines })),
    totals: { costMinor: active.reduce((s, a) => s + a.costMinor, 0), accumulatedMinor: active.reduce((s, a) => s + a.accumulatedMinor, 0), bookValueMinor: active.reduce((s, a) => s + a.costMinor - a.accumulatedMinor, 0) },
  });
});

booksRouter.get('/assets/:id', requirePermission('accounting.asset.view'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Asset');
  const a = await db().fixedAsset.findUnique({ where: { id } });
  if (!a) throw notFound('Asset');
  const lines = await db().depreciationLine.findMany({ where: { assetId: id }, include: { run: { select: { month: true, journalNumber: true } } }, orderBy: { run: { month: 'asc' } } });
  res.json({ asset: assetView(a), schedule: lines.map((l) => ({ month: l.run.month, journalNumber: l.run.journalNumber, amountMinor: l.amountMinor, bookValueAfterMinor: l.bookValueAfterMinor })) });
});

const assetInput = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60).default('Furniture & equipment'),
  accountId: uuid.optional(),
  branchId: uuid.optional(),
  location: optStr(120),
  serialNo: optStr(80),
  purchaseDate: dateStr,
  inUseFrom: dateStr.optional(),
  costMinor: minor.refine((v) => v > 0, 'Enter the cost'),
  salvageMinor: minor.default(0),
  method: z.enum(['slm', 'wdv']),
  usefulLifeMonths: z.number().int().min(1).max(600).optional(),
  wdvRateBps: z.number().int().min(1).max(10_000).optional(),
  funding: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('paid'), method: z.enum(['cash', 'bank', 'upi', 'card']) }),
    z.object({ mode: z.literal('payable'), supplierId: uuid }),
    z.object({ mode: z.literal('existing') }),
  ]),
}).superRefine((v, ctx) => {
  if (v.salvageMinor >= v.costMinor) ctx.addIssue({ code: 'custom', path: ['salvageMinor'], message: 'Salvage value must be less than the cost' });
  if (v.method === 'slm' && !v.usefulLifeMonths) ctx.addIssue({ code: 'custom', path: ['usefulLifeMonths'], message: 'Enter the useful life' });
  if (v.method === 'wdv' && !v.wdvRateBps) ctx.addIssue({ code: 'custom', path: ['wdvRateBps'], message: 'Enter the annual rate' });
});

booksRouter.post('/assets', requirePermission('accounting.asset.create'), requireAllBranches, async (req, res) => {
  const input = parse(assetInput, req.body);
  await ensureChartOfAccounts();
  const account = input.accountId ? await db().account.findUnique({ where: { id: input.accountId } }) : await db().account.findFirst({ where: { code: '1500' } });
  if (!account || account.type !== 'asset' || account.subtype !== 'fixed') throw new AppError('VALIDATION_FAILED', 'Choose a fixed asset account', { fields: { accountId: 'Must be a fixed asset account' } });
  const asset = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const purchaseDate = new Date(`${input.purchaseDate}T12:00:00`);
    const code = await nextNumber('FA', { date: purchaseDate, plain: true }).then((n) => `FA-${n.padStart(4, '0')}`);
    const a = await tx.fixedAsset.create({
      data: {
        code, name: input.name, category: input.category, accountCode: account.code, branchId: input.branchId, location: input.location, serialNo: input.serialNo,
        supplierId: input.funding.mode === 'payable' ? input.funding.supplierId : undefined, purchaseDate, inUseFrom: input.inUseFrom ? new Date(`${input.inUseFrom}T12:00:00`) : purchaseDate,
        costMinor: input.costMinor, salvageMinor: input.salvageMinor, method: input.method, usefulLifeMonths: input.method === 'slm' ? input.usefulLifeMonths : undefined,
        wdvRateBps: input.method === 'wdv' ? input.wdvRateBps : undefined, createdBy: req.auth!.userId,
      },
    });
    if (input.funding.mode === 'existing') return a;
    const je = await postJournal(ctx, {
      date: purchaseDate, memo: `Asset ${code} acquired — ${input.name}`, source: { kind: 'fixed_asset', id: a.id, number: code }, postingKey: `asset_acquired:${a.id}`,
      lines: [
        { account: account.code, debit: input.costMinor },
        input.funding.mode === 'paid'
          ? { account: METHOD_ACCOUNT[input.funding.method]!, credit: input.costMinor }
          : { account: '2000', credit: input.costMinor, party: { type: 'supplier', id: input.funding.supplierId } },
      ],
    });
    return tx.fixedAsset.update({ where: { id: a.id }, data: { acquisitionJournalId: je?.id } });
  });
  await audit(req, { action: 'asset.created', entity: 'fixedAsset', entityId: asset.id, summary: `Asset ${asset.code} ${asset.name} added at ₹${(asset.costMinor / 100).toFixed(2)} (${input.method.toUpperCase()})` });
  res.status(201).json(assetView(asset));
});

async function depreciationPlan(month: string) {
  const end = monthEnd(month);
  const assets = await db().fixedAsset.findMany({ where: { status: 'active', inUseFrom: { lte: end } }, orderBy: { code: 'asc' } });
  return assets
    .filter((a) => !a.depreciatedThrough || a.depreciatedThrough < month)
    .map((a) => {
      const amountMinor = chargeThrough(a, month);
      return { assetId: a.id, code: a.code, name: a.name, accountCode: a.accountCode, amountMinor, bookValueAfterMinor: a.costMinor - a.accumulatedMinor - amountMinor, catchUp: Boolean(a.depreciatedThrough ? monthIndex(month) - monthIndex(a.depreciatedThrough) > 1 : monthIndex(month) > monthIndex(ym(a.inUseFrom))) };
    });
}

booksRouter.get('/assets/depreciation/preview', requirePermission('accounting.asset.view'), requireAllBranches, async (req, res) => {
  const month = parse(MONTH, req.query.month);
  const [plan, existing] = await Promise.all([depreciationPlan(month), db().depreciationRun.findFirst({ where: { month } })]);
  res.json({ month, posted: existing ? { journalNumber: existing.journalNumber, totalMinor: existing.totalMinor } : null, lines: plan, totalMinor: plan.reduce((s, l) => s + l.amountMinor, 0) });
});

booksRouter.post('/assets/depreciation', requirePermission('accounting.asset.manage'), requireAllBranches, async (req, res) => {
  const { month } = parse(z.object({ month: MONTH }), req.body);
  if (month > ym(new Date())) throw new AppError('VALIDATION_FAILED', 'Depreciation cannot be posted for a future month');
  const run = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    if (await tx.depreciationRun.findFirst({ where: { month: { gte: month } }, select: { id: true } })) throw new AppError('CONFLICT', `Depreciation is already posted for ${month} or a later month`);
    const plan = (await depreciationPlan(month)).filter((l) => l.amountMinor > 0);
    if (!plan.length) throw new AppError('INVALID_STATE', 'Nothing to depreciate for this month');
    const total = plan.reduce((s, l) => s + l.amountMinor, 0);
    const je = (await postJournal(ctx, {
      date: monthEnd(month), memo: `Depreciation for ${month}`, source: { kind: 'depreciation', number: month }, postingKey: `depreciation:${month}`,
      lines: [{ account: '6950', debit: total }, { account: '1590', credit: total }],
    }))!;
    for (const l of plan) await tx.fixedAsset.updateMany({ where: { id: l.assetId, status: 'active' }, data: { accumulatedMinor: { increment: l.amountMinor }, depreciatedThrough: month } });
    await tx.fixedAsset.updateMany({ where: { status: 'active', inUseFrom: { lte: monthEnd(month) }, OR: [{ depreciatedThrough: null }, { depreciatedThrough: { lt: month } }] }, data: { depreciatedThrough: month } });
    const r = await tx.depreciationRun.create({
      data: { month, totalMinor: total, journalId: je.id, journalNumber: je.number, postedBy: req.auth!.userId, lines: { create: plan.map(({ assetId, code, name, amountMinor, bookValueAfterMinor }) => ({ assetId, code, name, amountMinor, bookValueAfterMinor })) } },
      include: { lines: true },
    });
    return { ...r, lines: r.lines.map(({ assetId, code, name, amountMinor, bookValueAfterMinor }) => ({ assetId, code, name, amountMinor, bookValueAfterMinor })) };
  }).catch((e: unknown) => { if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Depreciation for ${month} is already posted`); throw e; });
  await audit(req, { action: 'asset.depreciation_posted', entity: 'depreciationRun', entityId: run.id, summary: `Depreciation for ${month}: ₹${(run.totalMinor / 100).toFixed(2)} across ${run.lines.length} asset(s) (${run.journalNumber})` });
  res.status(201).json(run);
});

booksRouter.post('/assets/:id/dispose', requirePermission('accounting.asset.manage'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Asset');
  const input = parse(z.object({ date: dateStr, proceedsMinor: minor.default(0), method: z.enum(['cash', 'bank', 'upi', 'card']).default('bank'), note: optStr(300) }), req.body);
  const result = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const a = await tx.fixedAsset.findFirst({ where: { id, status: 'active' } });
    if (!a) throw new AppError('INVALID_STATE', 'This asset is not in use (already disposed?)');
    const date = new Date(`${input.date}T12:00:00`);
    if (date < a.purchaseDate) throw new AppError('VALIDATION_FAILED', 'The disposal date is before the purchase date');
    const acc = a.accumulatedMinor;
    const book = a.costMinor - acc;
    const gain = input.proceedsMinor - book;
    const je = await postJournal(ctx, {
      date, memo: `Asset ${a.code} disposed — ${a.name}`, source: { kind: 'fixed_asset', id: a.id, number: a.code }, postingKey: `asset_disposed:${a.id}`,
      lines: [
        { account: METHOD_ACCOUNT[input.method]!, debit: input.proceedsMinor },
        { account: '1590', debit: acc },
        { account: a.accountCode, credit: a.costMinor },
        gain >= 0 ? { account: '4910', credit: gain } : { account: '6960', debit: -gain },
      ],
    });
    // Conditional on the asset being unchanged: a concurrent depreciation or disposal fails this and rolls back.
    const done = await tx.fixedAsset.updateMany({
      where: { id, status: 'active', accumulatedMinor: acc },
      data: { status: 'disposed', disposalDate: date, disposalProceedsMinor: input.proceedsMinor, disposalMethod: input.method, disposalGainLossMinor: gain, disposalJournalId: je?.id, disposalNote: input.note },
    });
    if (done.count !== 1) throw new AppError('CONFLICT', 'This asset changed while it was being disposed. Reload and try again.');
    return { code: a.code, gain, journalNumber: je?.number };
  });
  await audit(req, { action: 'asset.disposed', entity: 'fixedAsset', entityId: id, summary: `Asset ${result.code} disposed for ₹${(input.proceedsMinor / 100).toFixed(2)}; ${result.gain >= 0 ? 'gain' : 'loss'} ₹${(Math.abs(result.gain) / 100).toFixed(2)}` });
  res.json({ ok: true, gainLossMinor: result.gain, journalNumber: result.journalNumber });
});
