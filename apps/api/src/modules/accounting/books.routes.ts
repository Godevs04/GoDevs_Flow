/**
 * Books control: period locks and year-end close, bank reconciliation, and the fixed asset register
 * with monthly depreciation. All postings go through `postJournal`, so they balance, are numbered,
 * respect the lock date and can only be undone by reversal.
 */
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, signedMinor } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Account, JournalEntry } from '../../models/business';
import { BankStatementLine, BooksLock, DepreciationRun, FixedAsset, YearClose } from '../../models/finance';
import { ensureChartOfAccounts, METHOD_ACCOUNT, postJournal } from './ledger.service';

export const booksRouter = Router();

const endOfDay = (d: string) => new Date(`${d}T23:59:59.999`);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthEnd = (month: string) => { const [y, m] = month.split('-').map(Number) as [number, number]; return new Date(y, m, 0, 23, 59, 59, 999); };
const monthIndex = (month: string) => { const [y, m] = month.split('-').map(Number) as [number, number]; return y * 12 + (m - 1); };
const monthOf = (idx: number) => `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

/** Manual postings may not touch accounts that documents maintain. */
const DOCUMENT_SUBTYPES = ['receivable', 'payable', 'inventory'];

// ================================================================ locks and year-end close

function fiscalYear(startYear: number, fyStartMonth: number) {
  const start = new Date(startYear, fyStartMonth - 1, 1);
  const end = new Date(startYear + 1, fyStartMonth - 1, 0, 23, 59, 59, 999);
  const label = fyStartMonth === 1 ? `FY ${startYear}` : `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  return { start, end, label };
}

/** Income and expense balances for a year, excluding any closing entry already posted for it. */
async function profitAndLossLines(start: Date, end: Date) {
  await ensureChartOfAccounts();
  const accounts = await Account.find({ type: { $in: ['income', 'expense'] } }).sort({ code: 1 }).lean();
  const rows = await JournalEntry.aggregate<{ _id: Types.ObjectId; dr: number; cr: number }>([
    { $match: { date: { $gte: start, $lte: end }, 'source.kind': { $ne: 'year_close' } } },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.accountId', dr: { $sum: '$lines.debitMinor' }, cr: { $sum: '$lines.creditMinor' } } },
  ]);
  const bal = new Map(rows.map((r) => [String(r._id), r]));
  const lines = accounts.map((a) => { const b = bal.get(String(a._id)); return { code: a.code, name: a.name, type: a.type, netMinor: (b?.dr ?? 0) - (b?.cr ?? 0) }; }).filter((l) => l.netMinor !== 0);
  const netProfitMinor = -lines.reduce((s, l) => s + l.netMinor, 0);
  return { lines, netProfitMinor };
}

booksRouter.get('/books/periods', requirePermission('accounting.period.view'), async (req, res) => {
  const ctx = await ctxFrom(req);
  const [lock, years, first] = await Promise.all([
    BooksLock.findOne({}).lean(),
    YearClose.find({}).sort({ start: -1 }).lean(),
    JournalEntry.findOne({}, { date: 1 }).sort({ date: 1 }).lean(),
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
  res.json({ lock: lock?.lockedThrough ? { lockedThrough: ymd(lock.lockedThrough), note: lock.note } : null, years, closable, fyStartMonth, current: fiscalYear(currentStart, fyStartMonth) });
});

booksRouter.put('/books/lock', requirePermission('accounting.period.manage'), async (req, res) => {
  const input = parse(z.object({ lockedThrough: dateStr.nullable(), note: optStr(200) }), req.body);
  const latestClose = await YearClose.findOne({ status: 'closed' }).sort({ end: -1 }).lean();
  const target = input.lockedThrough ? endOfDay(input.lockedThrough) : null;
  if (target && target > new Date()) throw new AppError('VALIDATION_FAILED', 'The lock date cannot be in the future', { fields: { lockedThrough: 'Must be today or earlier' } });
  if (latestClose && (!target || target < latestClose.end)) {
    throw new AppError('INVALID_STATE', `${latestClose.label} is closed, so the books stay locked at least to ${ymd(latestClose.end)}. Reopen the year first.`);
  }
  const before = await BooksLock.findOne({}).lean();
  await BooksLock.updateOne({}, { $set: { lockedThrough: target, note: input.note, updatedBy: req.auth!.userId } }, { upsert: true });
  await audit(req, {
    action: 'books.lock_changed', entity: 'booksLock',
    summary: target ? `Books locked through ${input.lockedThrough}${before?.lockedThrough ? ` (was ${ymd(before.lockedThrough)})` : ''}` : `Books unlocked (was ${before?.lockedThrough ? ymd(before.lockedThrough) : 'open'})`,
  });
  res.json({ lockedThrough: input.lockedThrough });
});

booksRouter.get('/books/year-close/preview', requirePermission('accounting.period.view'), async (req, res) => {
  const startYear = parse(z.coerce.number().int().min(2000).max(2100), req.query.startYear);
  const ctx = await ctxFrom(req);
  const fy = fiscalYear(startYear, ctx.settings.fyStartMonth);
  const pl = await profitAndLossLines(fy.start, fy.end);
  res.json({ ...fy, ...pl });
});

booksRouter.post('/books/year-close', requirePermission('accounting.period.manage'), async (req, res) => {
  const { startYear } = parse(z.object({ startYear: z.number().int().min(2000).max(2100) }), req.body);
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const fy = fiscalYear(startYear, ctx.settings.fyStartMonth);
    if (fy.end >= new Date()) throw new AppError('INVALID_STATE', `${fy.label} has not ended yet`);
    if (await YearClose.exists({ start: fy.start, status: 'closed' }).session(session)) throw new AppError('CONFLICT', `${fy.label} is already closed`);
    const pl = await profitAndLossLines(fy.start, fy.end);
    const attempt = await YearClose.countDocuments({ start: fy.start }).session(session);
    const je = await postJournal(ctx, {
      date: fy.end, memo: `Year-end close ${fy.label}: profit and loss transferred to retained earnings`, kind: 'auto', allowLocked: true,
      source: { kind: 'year_close', number: fy.label }, postingKey: `year_close:${ymd(fy.start)}:${attempt + 1}`,
      lines: [
        ...pl.lines.map((l) => ({ account: l.code, debit: l.netMinor < 0 ? -l.netMinor : 0, credit: l.netMinor > 0 ? l.netMinor : 0 })),
        { account: '3100', credit: pl.netProfitMinor > 0 ? pl.netProfitMinor : 0, debit: pl.netProfitMinor < 0 ? -pl.netProfitMinor : 0 },
      ],
    });
    const [yc] = await YearClose.create([{
      label: fy.label, start: fy.start, end: fy.end, netProfitMinor: pl.netProfitMinor, journalId: je?._id, journalNumber: je?.number, closedBy: req.auth!.userId, closedAt: new Date(),
    }], { session });
    const lock = await BooksLock.findOne({}, null, { session }).lean();
    if (!lock?.lockedThrough || lock.lockedThrough < fy.end) {
      await BooksLock.updateOne({}, { $set: { lockedThrough: fy.end, note: `${fy.label} closed`, updatedBy: req.auth!.userId } }, { upsert: true, session });
    }
    return yc!.toObject() as { _id: Types.ObjectId; label: string; netProfitMinor: number; journalNumber?: string };
  }).catch((e) => { if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'This year is already closed'); throw e; });
  await audit(req, { action: 'books.year_closed', entity: 'yearClose', entityId: result._id, summary: `${result.label} closed; net ${result.netProfitMinor >= 0 ? 'profit' : 'loss'} ₹${(Math.abs(result.netProfitMinor) / 100).toFixed(2)} moved to retained earnings${result.journalNumber ? ` (${result.journalNumber})` : ''}` });
  res.status(201).json(result);
});

booksRouter.post('/books/year-close/:id/reopen', requirePermission('accounting.period.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Closed year');
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Say why the year is being reopened').max(300) }), req.body);
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const yc = await YearClose.findOne({ _id: id, status: 'closed' }, null, { session }).lean();
    if (!yc) throw new AppError('INVALID_STATE', 'This year is not closed');
    if (await YearClose.exists({ status: 'closed', start: { $gt: yc.start } }).session(session)) throw new AppError('INVALID_STATE', 'Reopen the later closed years first');
    let reversal: Awaited<ReturnType<typeof postJournal>> = null;
    if (yc.journalId) {
      const je = await JournalEntry.findById(yc.journalId, null, { session }).lean();
      if (!je) throw notFound('Closing journal');
      reversal = await postJournal(ctx, {
        date: yc.end, memo: `Reopen ${yc.label}: closing entry ${je.number} reversed — ${reason}`, kind: 'reversal', reversalOf: je._id, allowLocked: true,
        source: { kind: 'year_close', number: yc.label },
        lines: je.lines.map((l) => ({ account: l.accountCode!, debit: l.creditMinor ?? 0, credit: l.debitMinor ?? 0 })),
      });
      await JournalEntry.updateOne({ _id: je._id }, { $set: { reversedBy: reversal!._id } }, { session });
    }
    await YearClose.updateOne({ _id: yc._id }, { $set: { status: 'reopened', reversalJournalId: reversal?._id, reopenedBy: req.auth!.userId, reopenedAt: new Date(), reopenReason: reason } }, { session });
    const previous = await YearClose.findOne({ status: 'closed', end: { $lt: yc.start } }, null, { session }).sort({ end: -1 }).lean();
    await BooksLock.updateOne({}, { $set: { lockedThrough: previous?.end ?? null, note: `${yc.label} reopened`, updatedBy: req.auth!.userId } }, { upsert: true, session });
    return { ...yc, status: 'reopened' as const };
  });
  await audit(req, { action: 'books.year_reopened', entity: 'yearClose', entityId: id, summary: `${result.label} reopened: ${reason}` });
  res.json(result);
});

// ================================================================ bank reconciliation

async function bankAccount(id: Types.ObjectId) {
  const a = await Account.findById(id).lean();
  if (!a || !['bank', 'cash'].includes(a.subtype ?? '')) throw new AppError('VALIDATION_FAILED', 'Choose a bank account');
  return a;
}

/** Net movement of each journal on one account (debit positive = money in), up to a date. */
async function bookItems(accountId: Types.ObjectId, to: Date) {
  return JournalEntry.aggregate<{ _id: Types.ObjectId; number: string; date: Date; memo?: string; source?: { kind?: string; number?: string }; kind: string; reversedBy?: Types.ObjectId; amountMinor: number }>([
    { $match: { 'lines.accountId': accountId, date: { $lte: to } } },
    { $project: { number: 1, date: 1, memo: 1, source: 1, kind: 1, reversedBy: 1, lines: { $filter: { input: '$lines', cond: { $eq: ['$$this.accountId', accountId] } } } } },
    { $project: { number: 1, date: 1, memo: 1, source: 1, kind: 1, reversedBy: 1, amountMinor: { $subtract: [{ $sum: '$lines.debitMinor' }, { $sum: '$lines.creditMinor' }] } } },
    { $match: { amountMinor: { $ne: 0 } } },
    { $sort: { date: 1, number: 1 } },
  ]);
}

booksRouter.get('/bank/accounts', requirePermission('accounting.bank.view'), async (_req, res) => {
  await ensureChartOfAccounts();
  const accounts = await Account.find({ subtype: 'bank', archivedAt: null }).sort({ code: 1 }).lean();
  const ids = accounts.map((a) => a._id);
  const [book, stmt] = await Promise.all([
    JournalEntry.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { 'lines.accountId': { $in: ids } } }, { $unwind: '$lines' }, { $match: { 'lines.accountId': { $in: ids } } }, { $group: { _id: '$lines.accountId', n: { $sum: { $subtract: ['$lines.debitMinor', '$lines.creditMinor'] } } } }]),
    BankStatementLine.aggregate<{ _id: { a: Types.ObjectId; s: string }; n: number; last: Date }>([{ $match: { accountId: { $in: ids } } }, { $group: { _id: { a: '$accountId', s: '$status' }, n: { $sum: 1 }, last: { $max: '$date' } } }]),
  ]);
  const bookBy = new Map(book.map((b) => [String(b._id), b.n]));
  res.json({
    items: accounts.map((a) => {
      const s = stmt.filter((x) => String(x._id.a) === String(a._id));
      const count = (k: string) => s.find((x) => x._id.s === k)?.n ?? 0;
      const last = s.reduce<Date | null>((m, x) => (!m || x.last > m ? x.last : m), null);
      return { _id: a._id, code: a.code, name: a.name, bookBalanceMinor: bookBy.get(String(a._id)) ?? 0, unmatched: count('unmatched'), matched: count('matched'), ignored: count('ignored'), lastStatementDate: last };
    }),
  });
});

booksRouter.post('/bank/:accountId/import', requirePermission('accounting.bank.manage'), async (req, res) => {
  const accountId = idParam(req, 'accountId', 'Account');
  const account = await bankAccount(accountId);
  const { lines } = parse(z.object({
    lines: z.array(z.object({ date: dateStr, description: z.string().trim().min(1).max(300), reference: optStr(80), amountMinor: signedMinor.refine((v) => v !== 0, 'Amount cannot be zero') })).min(1, 'No statement lines found').max(2000, 'Import at most 2,000 lines at a time'),
  }), req.body);
  const batch = new Types.ObjectId().toHexString();
  const seen = new Map<string, number>();
  const docs = lines.map((l) => {
    const base = [String(accountId), l.date.slice(0, 10), l.amountMinor, l.description.toLowerCase().replace(/\s+/g, ' '), l.reference ?? ''].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return {
      accountId, date: new Date(`${l.date.slice(0, 10)}T12:00:00`), description: l.description, reference: l.reference, amountMinor: l.amountMinor,
      importBatch: batch, importedBy: req.auth!.userId, fingerprint: createHash('sha256').update(`${base}|${n}`).digest('hex'),
    };
  });
  let imported: number;
  try {
    const r = await BankStatementLine.insertMany(docs, { ordered: false });
    imported = r.length;
  } catch (e) {
    const err = e as { insertedDocs?: unknown[]; writeErrors?: { code?: number; err?: { code?: number } }[] };
    const errs = err.writeErrors ?? [];
    if (!errs.length || errs.some((w) => (w.code ?? w.err?.code) !== 11000)) throw e;
    imported = err.insertedDocs?.length ?? docs.length - errs.length;
  }
  await audit(req, { action: 'bank.statement_imported', entity: 'account', entityId: accountId, summary: `${imported} statement line(s) imported into ${account.name}${docs.length - imported ? `; ${docs.length - imported} already imported were skipped` : ''}` });
  res.status(201).json({ imported, duplicates: docs.length - imported });
});

booksRouter.get('/bank/:accountId/workspace', requirePermission('accounting.bank.view'), async (req, res) => {
  const accountId = idParam(req, 'accountId', 'Account');
  const account = await bankAccount(accountId);
  const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? endOfDay(req.query.to) : endOfDay(ymd(new Date()));
  const [items, statement] = await Promise.all([
    bookItems(accountId, to),
    BankStatementLine.find({ accountId, date: { $lte: to } }).sort({ date: 1, _id: 1 }).lean(),
  ]);
  const matchedJournals = new Set(statement.filter((s) => s.journalId).map((s) => String(s.journalId)));
  // A voided entry and its reversal cancel out; unless either was matched, neither is an uncleared item.
  const reversedPairs = new Set<string>();
  for (const i of items) if (i.reversedBy && !matchedJournals.has(String(i._id)) && !matchedJournals.has(String(i.reversedBy))) { reversedPairs.add(String(i._id)); reversedPairs.add(String(i.reversedBy)); }
  const uncleared = items.filter((i) => !matchedJournals.has(String(i._id)) && !reversedPairs.has(String(i._id)));
  const bookBalance = items.reduce((s, i) => s + i.amountMinor, 0);
  const unclearedIn = uncleared.filter((i) => i.amountMinor > 0).reduce((s, i) => s + i.amountMinor, 0);
  const unclearedOut = -uncleared.filter((i) => i.amountMinor < 0).reduce((s, i) => s + i.amountMinor, 0);
  const unmatched = statement.filter((s) => s.status === 'unmatched');
  const bankOnly = unmatched.reduce((s, l) => s + l.amountMinor, 0);

  // Suggestions: same amount, within five days, journal not yet matched.
  const DAY = 86_400_000;
  const suggestions: Record<string, { _id: string; number: string; date: Date; memo?: string }[]> = {};
  for (const l of unmatched) {
    const c = uncleared.filter((i) => i.amountMinor === l.amountMinor && Math.abs(+i.date - +l.date) <= 5 * DAY);
    if (c.length) suggestions[String(l._id)] = c.slice(0, 5).map((i) => ({ _id: String(i._id), number: i.number, date: i.date, memo: i.memo }));
  }
  res.json({
    account: { _id: account._id, code: account.code, name: account.name },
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

async function lineFor(id: Types.ObjectId) {
  const l = await BankStatementLine.findById(id).lean();
  if (!l) throw notFound('Statement line');
  return l;
}

booksRouter.post('/bank/lines/:id/match', requirePermission('accounting.bank.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const { journalId } = parse(z.object({ journalId: objectId }), req.body);
  const line = await lineFor(id);
  if (line.status !== 'unmatched') throw new AppError('INVALID_STATE', 'This line is already matched or ignored');
  const [item] = (await bookItems(line.accountId, new Date(8.64e15))).filter((i) => String(i._id) === journalId);
  if (!item) throw new AppError('VALIDATION_FAILED', 'That journal does not touch this bank account');
  if (item.amountMinor !== line.amountMinor) throw new AppError('VALIDATION_FAILED', `Amounts differ: the statement shows ₹${(line.amountMinor / 100).toFixed(2)} but ${item.number} moved ₹${(item.amountMinor / 100).toFixed(2)}`);
  const r = await BankStatementLine.updateOne({ _id: id, status: 'unmatched' }, { $set: { status: 'matched', journalId: item._id, journalNumber: item.number, matchedBy: req.auth!.userId, matchedAt: new Date() } })
    .catch((e) => { if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${item.number} is already matched to another statement line`); throw e; });
  if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'This line was matched by someone else');
  await audit(req, { action: 'bank.line_matched', entity: 'bankStatementLine', entityId: id, summary: `Statement line "${line.description}" matched to ${item.number}` });
  res.json({ ok: true });
});

booksRouter.post('/bank/lines/:id/unmatch', requirePermission('accounting.bank.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const line = await lineFor(id);
  if (line.status === 'unmatched') throw new AppError('INVALID_STATE', 'This line is not matched');
  await BankStatementLine.updateOne({ _id: id }, { $set: { status: 'unmatched' }, $unset: { journalId: 1, journalNumber: 1, matchedBy: 1, matchedAt: 1 } });
  await audit(req, { action: 'bank.line_unmatched', entity: 'bankStatementLine', entityId: id, summary: `Statement line "${line.description}" unmatched${line.journalNumber ? ` from ${line.journalNumber}` : ''}` });
  res.json({ ok: true });
});

booksRouter.post('/bank/lines/:id/ignore', requirePermission('accounting.bank.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
  const r = await BankStatementLine.updateOne({ _id: id, status: 'unmatched' }, { $set: { status: 'ignored', journalNumber: undefined, matchedBy: req.auth!.userId, matchedAt: new Date() } });
  if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'Only unmatched lines can be ignored');
  await audit(req, { action: 'bank.line_ignored', entity: 'bankStatementLine', entityId: id, summary: `Statement line ignored: ${reason}` });
  res.json({ ok: true });
});

/** Books a bank-only item (charges, interest, a direct debit) and matches the line to it. */
booksRouter.post('/bank/lines/:id/post', requirePermission('accounting.bank.manage'), requirePermission('accounting.journal.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Statement line');
  const input = parse(z.object({ accountId: objectId, memo: optStr(200) }), req.body);
  const line = await lineFor(id);
  if (line.status !== 'unmatched') throw new AppError('INVALID_STATE', 'This line is already matched or ignored');
  const bank = await bankAccount(line.accountId);
  const contra = await Account.findById(input.accountId).lean();
  if (!contra || String(contra._id) === String(bank._id)) throw new AppError('VALIDATION_FAILED', 'Choose the other account', { fields: { accountId: 'Required' } });
  if (DOCUMENT_SUBTYPES.includes(contra.subtype ?? '')) throw new AppError('VALIDATION_FAILED', `${contra.name} is maintained by documents. Record a customer receipt or supplier payment instead, then match it.`);
  const je = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const amt = Math.abs(line.amountMinor);
    const posted = await postJournal(ctx, {
      date: line.date, kind: 'manual', memo: input.memo ?? `Bank: ${line.description}`, source: { kind: 'bank_statement', id: line._id, number: line.reference ?? undefined }, postingKey: `bank_line:${line._id}`,
      lines: line.amountMinor > 0 ? [{ account: bank.code, debit: amt }, { account: contra.code, credit: amt }] : [{ account: contra.code, debit: amt }, { account: bank.code, credit: amt }],
    });
    const r = await BankStatementLine.updateOne({ _id: id, status: 'unmatched' }, { $set: { status: 'matched', journalId: posted!._id, journalNumber: posted!.number, matchedBy: req.auth!.userId, matchedAt: new Date() } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'This line was matched by someone else');
    return posted!;
  });
  await audit(req, { action: 'bank.line_posted', entity: 'bankStatementLine', entityId: id, summary: `Bank-only item "${line.description}" booked to ${contra.name} as ${je.number}` });
  res.status(201).json(je);
});

/** Matches every unmatched line that has exactly one same-amount candidate within three days, and vice versa. */
booksRouter.post('/bank/:accountId/auto-match', requirePermission('accounting.bank.manage'), async (req, res) => {
  const accountId = idParam(req, 'accountId', 'Account');
  await bankAccount(accountId);
  const [items, statement] = await Promise.all([bookItems(accountId, new Date(8.64e15)), BankStatementLine.find({ accountId }).lean()]);
  const used = new Set(statement.filter((s) => s.journalId).map((s) => String(s.journalId)));
  const free = items.filter((i) => !used.has(String(i._id)));
  const unmatched = statement.filter((s) => s.status === 'unmatched');
  const DAY = 86_400_000;
  const near = (a: Date, b: Date) => Math.abs(+a - +b) <= 3 * DAY;
  let matched = 0;
  for (const l of unmatched) {
    const cands = free.filter((i) => i.amountMinor === l.amountMinor && near(i.date, l.date) && !used.has(String(i._id)));
    if (cands.length !== 1) continue;
    const j = cands[0]!;
    const rivals = unmatched.filter((o) => o !== l && o.status === 'unmatched' && o.amountMinor === j.amountMinor && near(o.date, j.date));
    if (rivals.length) continue;
    const r = await BankStatementLine.updateOne({ _id: l._id, status: 'unmatched' }, { $set: { status: 'matched', journalId: j._id, journalNumber: j.number, matchedBy: req.auth!.userId, matchedAt: new Date() } }).catch((e) => { if (isDuplicateKey(e)) return { modifiedCount: 0 }; throw e; });
    if (r.modifiedCount === 1) { matched++; used.add(String(j._id)); (l as { status: string }).status = 'matched'; }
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

const assetView = <T extends { costMinor: number; accumulatedMinor?: number | null }>(a: T) => ({ ...a, bookValueMinor: a.costMinor - (a.accumulatedMinor ?? 0) });

booksRouter.get('/assets', requirePermission('accounting.asset.view'), async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (req.query.status === 'active' || req.query.status === 'disposed') filter.status = req.query.status;
  const [items, runs] = await Promise.all([FixedAsset.find(filter).sort({ code: 1 }).lean(), DepreciationRun.aggregate([{ $sort: { month: -1 } }, { $limit: 24 }, { $project: { month: 1, totalMinor: 1, journalNumber: 1, assets: { $size: '$lines' } } }])]);
  const active = items.filter((a) => a.status === 'active');
  res.json({
    items: items.map(assetView),
    runs,
    totals: { costMinor: active.reduce((s, a) => s + a.costMinor, 0), accumulatedMinor: active.reduce((s, a) => s + (a.accumulatedMinor ?? 0), 0), bookValueMinor: active.reduce((s, a) => s + a.costMinor - (a.accumulatedMinor ?? 0), 0) },
  });
});

booksRouter.get('/assets/:id', requirePermission('accounting.asset.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Asset');
  const a = await FixedAsset.findById(id).lean();
  if (!a) throw notFound('Asset');
  const runs = await DepreciationRun.find({ 'lines.assetId': id }, { month: 1, journalNumber: 1, lines: { $elemMatch: { assetId: id } } }).sort({ month: 1 }).lean();
  res.json({ asset: assetView(a), schedule: runs.map((r) => ({ month: r.month, journalNumber: r.journalNumber, amountMinor: r.lines[0]?.amountMinor ?? 0, bookValueAfterMinor: r.lines[0]?.bookValueAfterMinor ?? 0 })) });
});

const assetInput = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60).default('Furniture & equipment'),
  accountId: objectId.optional(),
  branchId: objectId.optional(),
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
    z.object({ mode: z.literal('payable'), supplierId: objectId }),
    z.object({ mode: z.literal('existing') }),
  ]),
}).superRefine((v, ctx) => {
  if (v.salvageMinor >= v.costMinor) ctx.addIssue({ code: 'custom', path: ['salvageMinor'], message: 'Salvage value must be less than the cost' });
  if (v.method === 'slm' && !v.usefulLifeMonths) ctx.addIssue({ code: 'custom', path: ['usefulLifeMonths'], message: 'Enter the useful life' });
  if (v.method === 'wdv' && !v.wdvRateBps) ctx.addIssue({ code: 'custom', path: ['wdvRateBps'], message: 'Enter the annual rate' });
});

booksRouter.post('/assets', requirePermission('accounting.asset.create'), async (req, res) => {
  const input = parse(assetInput, req.body);
  await ensureChartOfAccounts();
  const account = input.accountId ? await Account.findById(input.accountId).lean() : await Account.findOne({ code: '1500' }).lean();
  if (!account || account.type !== 'asset' || account.subtype !== 'fixed') throw new AppError('VALIDATION_FAILED', 'Choose a fixed asset account', { fields: { accountId: 'Must be a fixed asset account' } });
  const asset = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const purchaseDate = new Date(`${input.purchaseDate}T12:00:00`);
    const code = await nextNumber(session, 'FA', { date: purchaseDate, plain: true }).then((n) => `FA-${n.padStart(4, '0')}`);
    const [a] = await FixedAsset.create([{
      code, name: input.name, category: input.category, accountCode: account.code, branchId: input.branchId, location: input.location, serialNo: input.serialNo,
      supplierId: input.funding.mode === 'payable' ? input.funding.supplierId : undefined, purchaseDate, inUseFrom: input.inUseFrom ? new Date(`${input.inUseFrom}T12:00:00`) : purchaseDate,
      costMinor: input.costMinor, salvageMinor: input.salvageMinor, method: input.method, usefulLifeMonths: input.method === 'slm' ? input.usefulLifeMonths : undefined,
      wdvRateBps: input.method === 'wdv' ? input.wdvRateBps : undefined, createdBy: req.auth!.userId,
    }], { session });
    if (input.funding.mode !== 'existing') {
      const je = await postJournal(ctx, {
        date: purchaseDate, memo: `Asset ${code} acquired — ${input.name}`, source: { kind: 'fixed_asset', id: a!._id, number: code }, postingKey: `asset_acquired:${a!._id}`,
        lines: [
          { account: account.code, debit: input.costMinor },
          input.funding.mode === 'paid'
            ? { account: METHOD_ACCOUNT[input.funding.method]!, credit: input.costMinor }
            : { account: '2000', credit: input.costMinor, party: { type: 'supplier', id: new Types.ObjectId(input.funding.supplierId) } },
        ],
      });
      await FixedAsset.updateOne({ _id: a!._id }, { $set: { acquisitionJournalId: je!._id } }, { session });
    }
    return a!.toObject() as { _id: Types.ObjectId; code: string; name: string; costMinor: number; accumulatedMinor?: number };
  });
  await audit(req, { action: 'asset.created', entity: 'fixedAsset', entityId: asset._id, summary: `Asset ${asset.code} ${asset.name} added at ₹${(asset.costMinor / 100).toFixed(2)} (${input.method.toUpperCase()})` });
  res.status(201).json(assetView(asset));
});

async function depreciationPlan(month: string) {
  const end = monthEnd(month);
  const assets = await FixedAsset.find({ status: 'active', inUseFrom: { $lte: end } }).sort({ code: 1 }).lean();
  return assets
    .filter((a) => !a.depreciatedThrough || a.depreciatedThrough < month)
    .map((a) => {
      const amountMinor = chargeThrough(a, month);
      return { assetId: a._id, code: a.code, name: a.name, accountCode: a.accountCode ?? '1500', amountMinor, bookValueAfterMinor: a.costMinor - (a.accumulatedMinor ?? 0) - amountMinor, catchUp: Boolean(a.depreciatedThrough ? monthIndex(month) - monthIndex(a.depreciatedThrough) > 1 : monthIndex(month) > monthIndex(ym(a.inUseFrom))) };
    });
}

booksRouter.get('/assets/depreciation/preview', requirePermission('accounting.asset.view'), async (req, res) => {
  const month = parse(MONTH, req.query.month);
  const [plan, existing] = await Promise.all([depreciationPlan(month), DepreciationRun.findOne({ month }).lean()]);
  res.json({ month, posted: existing ? { journalNumber: existing.journalNumber, totalMinor: existing.totalMinor } : null, lines: plan, totalMinor: plan.reduce((s, l) => s + l.amountMinor, 0) });
});

booksRouter.post('/assets/depreciation', requirePermission('accounting.asset.manage'), async (req, res) => {
  const { month } = parse(z.object({ month: MONTH }), req.body);
  if (month > ym(new Date())) throw new AppError('VALIDATION_FAILED', 'Depreciation cannot be posted for a future month');
  const run = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    if (await DepreciationRun.exists({ month: { $gte: month } }).session(session)) throw new AppError('CONFLICT', `Depreciation is already posted for ${month} or a later month`);
    const plan = (await depreciationPlan(month)).filter((l) => l.amountMinor > 0);
    if (!plan.length) throw new AppError('INVALID_STATE', 'Nothing to depreciate for this month');
    const total = plan.reduce((s, l) => s + l.amountMinor, 0);
    const je = await postJournal(ctx, {
      date: monthEnd(month), memo: `Depreciation for ${month}`, source: { kind: 'depreciation', number: month }, postingKey: `depreciation:${month}`,
      lines: [{ account: '6950', debit: total }, { account: '1590', credit: total }],
    });
    for (const l of plan) await FixedAsset.updateOne({ _id: l.assetId, status: 'active' }, { $inc: { accumulatedMinor: l.amountMinor }, $set: { depreciatedThrough: month } }, { session });
    await FixedAsset.updateMany({ status: 'active', inUseFrom: { $lte: monthEnd(month) }, $or: [{ depreciatedThrough: null }, { depreciatedThrough: { $lt: month } }] }, { $set: { depreciatedThrough: month } }, { session });
    const [r] = await DepreciationRun.create([{ month, totalMinor: total, lines: plan.map(({ assetId, code, name, amountMinor, bookValueAfterMinor }) => ({ assetId, code, name, amountMinor, bookValueAfterMinor })), journalId: je!._id, journalNumber: je!.number, postedBy: req.auth!.userId }], { session });
    return r!.toObject() as { _id: Types.ObjectId; totalMinor: number; lines: unknown[]; journalNumber: string };
  }).catch((e) => { if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Depreciation for ${month} is already posted`); throw e; });
  await audit(req, { action: 'asset.depreciation_posted', entity: 'depreciationRun', entityId: run._id, summary: `Depreciation for ${month}: ₹${(run.totalMinor / 100).toFixed(2)} across ${run.lines.length} asset(s) (${run.journalNumber})` });
  res.status(201).json(run);
});

booksRouter.post('/assets/:id/dispose', requirePermission('accounting.asset.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Asset');
  const input = parse(z.object({ date: dateStr, proceedsMinor: minor.default(0), method: z.enum(['cash', 'bank', 'upi', 'card']).default('bank'), note: optStr(300) }), req.body);
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const a = await FixedAsset.findOne({ _id: id, status: 'active' }, null, { session }).lean();
    if (!a) throw new AppError('INVALID_STATE', 'This asset is not in use (already disposed?)');
    const date = new Date(`${input.date}T12:00:00`);
    if (date < a.purchaseDate) throw new AppError('VALIDATION_FAILED', 'The disposal date is before the purchase date');
    const acc = a.accumulatedMinor ?? 0;
    const book = a.costMinor - acc;
    const gain = input.proceedsMinor - book;
    const je = await postJournal(ctx, {
      date, memo: `Asset ${a.code} disposed — ${a.name}`, source: { kind: 'fixed_asset', id: a._id, number: a.code }, postingKey: `asset_disposed:${a._id}`,
      lines: [
        { account: METHOD_ACCOUNT[input.method]!, debit: input.proceedsMinor },
        { account: '1590', debit: acc },
        { account: a.accountCode ?? '1500', credit: a.costMinor },
        gain >= 0 ? { account: '4910', credit: gain } : { account: '6960', debit: -gain },
      ],
    });
    await FixedAsset.updateOne({ _id: a._id }, { $set: { status: 'disposed', disposal: { date, proceedsMinor: input.proceedsMinor, method: input.method, gainLossMinor: gain, journalId: je?._id, note: input.note } } }, { session });
    return { ...a, gain, journalNumber: je?.number };
  });
  await audit(req, { action: 'asset.disposed', entity: 'fixedAsset', entityId: id, summary: `Asset ${result.code} disposed for ₹${(input.proceedsMinor / 100).toFixed(2)}; ${result.gain >= 0 ? 'gain' : 'loss'} ₹${(Math.abs(result.gain) / 100).toFixed(2)}` });
  res.json({ ok: true, gainLossMinor: result.gain, journalNumber: result.journalNumber });
});
