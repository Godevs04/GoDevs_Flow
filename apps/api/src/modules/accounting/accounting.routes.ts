import { Router } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { dateRange, oid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { ACCOUNT_TYPES } from '../../models/business';
import { booksRouter } from './books.routes';
import { buildStatement, STATEMENT_KINDS } from './statements';
import { ensureChartOfAccounts, JOURNAL_INCLUDE, journalOut, METHOD_ACCOUNT, postJournal, reverseJournal, reverseSource } from './ledger.service';
import { expenseRecordedAfterCommit } from '../customization/hooks';

export const accountingRouter = Router();

/** All-time debit and credit totals per account. */
async function balances(orgId: string) {
  const rows = await rawQuery<{ accountId: string; dr: bigint; cr: bigint }>(Prisma.sql`
    SELECT "accountId", SUM("debitMinor") AS dr, SUM("creditMinor") AS cr FROM journal_lines WHERE "organizationId" = ${orgId}::uuid GROUP BY "accountId"`);
  return new Map(rows.map((r) => [r.accountId, { dr: Number(r.dr), cr: Number(r.cr) }]));
}

/** The customization hooks still type their actor the MongoDB way; they read only userId/userName. */
const hookActor = (ctx: { userId?: string; userName?: string }) => ctx as unknown as Parameters<typeof expenseRecordedAfterCommit>[0];

/** End of the given day, or of today: documents dated today (stamped at noon) are always included. */
const until = (d?: string) => { if (d) return new Date(`${d}T23:59:59.999`); const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999); };
const from = (d?: string) => (d ? new Date(`${d}T00:00:00`) : undefined);

accountingRouter.get('/accounts', requirePermission('accounting.account.view'), async (req, res) => {
  await ensureChartOfAccounts();
  const accounts = await db().account.findMany({ where: { archivedAt: null }, orderBy: { code: 'asc' } });
  const bal = await balances(req.auth!.organizationId);
  res.json({ items: accounts.map((a) => { const b = bal.get(a.id); const net = (b?.dr ?? 0) - (b?.cr ?? 0); return { ...a, debitMinor: b?.dr ?? 0, creditMinor: b?.cr ?? 0, balanceMinor: ['asset', 'expense'].includes(a.type) ? net : -net }; }) });
});

accountingRouter.post('/accounts', requirePermission('accounting.account.manage'), async (req, res) => {
  const input = parse(z.object({ code: z.string().trim().regex(/^\d{4,6}$/, 'Use a 4–6 digit code'), name: z.string().trim().min(2).max(80), type: z.enum(ACCOUNT_TYPES), subtype: optStr(30) }), req.body);
  if (['receivable', 'payable', 'inventory', 'cogs', 'tax'].includes(input.subtype ?? '')) throw new AppError('VALIDATION_FAILED', 'System account types are reserved', { fields: { subtype: 'Reserved' } });
  try {
    const a = await db().account.create({ data: input });
    await audit(req, { action: 'account.created', entity: 'account', entityId: a.id, summary: `Account ${input.code} ${input.name} created` });
    res.status(201).json(a);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'This code is in use', { fields: { code: 'Already exists' } });
    throw e;
  }
});

accountingRouter.patch('/accounts/:id', requirePermission('accounting.account.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(80) }), req.body);
  const id = idParam(req, 'id', 'Account');
  const r = await db().account.updateMany({ where: { id }, data: input });
  if (!r.count) throw notFound('Account');
  res.json(await db().account.findUnique({ where: { id } }));
});

/** Ledger for one account with opening balance and running balance. */
accountingRouter.get('/accounts/:id/ledger', requirePermission('accounting.journal.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Account');
  const account = await db().account.findUnique({ where: { id } });
  if (!account) throw notFound('Account');
  const org = req.auth!.organizationId;
  const f = from(req.query.from as string);
  const t = until(req.query.to as string);
  const sign = ['asset', 'expense'].includes(account.type) ? 1 : -1;
  const join = Prisma.sql`FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"`;
  const [opening] = f
    ? await rawQuery<{ dr: bigint | null; cr: bigint | null }>(Prisma.sql`SELECT SUM(l."debitMinor") AS dr, SUM(l."creditMinor") AS cr ${join} WHERE l."organizationId" = ${org}::uuid AND l."accountId" = ${id}::uuid AND e.date < ${f}`)
    : [];
  const rows = await rawQuery<{ id: string; date: Date; number: string; memo: string | null; kind: string; sourceKind: string | null; sourceId: string | null; sourceNumber: string | null; debit: bigint; credit: bigint }>(Prisma.sql`
    SELECT e.id, e.date, e.number, e.memo, e.kind::text AS kind, e."sourceKind", e."sourceId", e."sourceNumber", l."debitMinor" AS debit, l."creditMinor" AS credit
    ${join}
    WHERE l."organizationId" = ${org}::uuid AND l."accountId" = ${id}::uuid AND e.date <= ${t} ${f ? Prisma.sql`AND e.date >= ${f}` : Prisma.empty}
    ORDER BY e.date, e.id, l."lineNo" LIMIT 2000`);
  let run = sign * (Number(opening?.dr ?? 0) - Number(opening?.cr ?? 0));
  const openingMinor = run;
  const lines = rows.map(({ sourceKind, sourceId, sourceNumber, debit, credit, ...r }) => ({
    ...r, source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : undefined,
    debit: Number(debit), credit: Number(credit), balance: (run += sign * (Number(debit) - Number(credit))),
  }));
  res.json({ account, openingMinor, lines, closingMinor: run });
});

accountingRouter.get('/journals', requirePermission('accounting.journal.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.JournalEntryWhereInput = { ...dateRange(req), ...search(req, ['number', 'memo', 'sourceNumber']) };
  if (typeof req.query.kind === 'string' && req.query.kind) where.kind = ['auto', 'manual', 'reversal'].includes(req.query.kind) ? (req.query.kind as 'auto') : { in: [] };
  if (oid(req.query.accountId)) where.lines = { some: { accountId: oid(req.query.accountId) } };
  const [items, total] = await Promise.all([
    db().journalEntry.findMany({ where, include: JOURNAL_INCLUDE, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().journalEntry.count({ where }),
  ]);
  res.json({ items: items.map(journalOut), total, page: p, limit });
});

accountingRouter.post('/journals', requirePermission('accounting.journal.create'), async (req, res) => {
  const input = parse(z.object({
    date: dateStr, memo: z.string().trim().min(3, 'Describe the entry').max(300),
    lines: z.array(z.object({ accountId: objectId, debitMinor: minor.default(0), creditMinor: minor.default(0), note: optStr(200) })).min(2, 'A journal needs at least two lines').max(100),
  }), req.body);
  for (const l of input.lines) if ((l.debitMinor > 0) === (l.creditMinor > 0)) throw new AppError('VALIDATION_FAILED', 'Each line needs either a debit or a credit');
  const accounts = new Map((await db().account.findMany({ where: { id: { in: input.lines.map((l) => l.accountId) } } })).map((a) => [a.id, a]));
  for (const l of input.lines) {
    const a = accounts.get(l.accountId);
    if (!a) throw notFound('Account');
    if (['receivable', 'payable', 'inventory'].includes(a.subtype ?? '')) throw new AppError('VALIDATION_FAILED', `${a.name} is maintained by documents. Use receipts, payments or stock adjustments.`);
  }
  const je = await inTransaction(async () => postJournal(await ctxFrom(req), {
    date: new Date(`${input.date}T12:00:00`), memo: input.memo, kind: 'manual', source: { kind: 'manual' },
    lines: input.lines.map((l) => ({ account: accounts.get(l.accountId)!.code, debit: l.debitMinor, credit: l.creditMinor, note: l.note })),
  }));
  await audit(req, { action: 'journal.posted', entity: 'journalEntry', entityId: je!.id, summary: `Manual journal ${je!.number}: ${input.memo}` });
  res.status(201).json(je);
});

accountingRouter.post('/journals/:id/reverse', requirePermission('accounting.journal.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Journal');
  const je = await db().journalEntry.findUnique({ where: { id } });
  if (!je) throw notFound('Journal');
  if (je.kind !== 'manual') throw new AppError('INVALID_STATE', 'Automatic entries are reversed by voiding or returning their source document');
  const input = parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
  const rev = await inTransaction(async () => reverseJournal(await ctxFrom(req), id, `Reversal of ${je.number}: ${input.reason}`));
  await audit(req, { action: 'journal.reversed', entity: 'journalEntry', entityId: id, summary: `Journal ${je.number} reversed by ${rev!.number}` });
  res.json(rev);
});

// ---- expenses

accountingRouter.get('/expenses', requirePermission('accounting.expense.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.ExpenseWhereInput = { ...dateRange(req), ...search(req, ['number', 'payee', 'note']) };
  const [items, total, sum] = await Promise.all([
    db().expense.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().expense.count({ where }),
    db().expense.aggregate({ where: { AND: [where, { status: 'posted' }] }, _sum: { amountMinor: true } }),
  ]);
  const accounts = new Map((await db().account.findMany({ where: { id: { in: [...new Set(items.map((i) => i.accountId))] } }, select: { id: true, name: true, code: true } })).map((a) => [a.id, a]));
  res.json({ items: items.map((i) => ({ ...i, account: accounts.get(i.accountId) })), total, page: p, limit, totalMinor: Number(sum._sum.amountMinor ?? 0) });
});

accountingRouter.post('/expenses', requirePermission('accounting.expense.create'), async (req, res) => {
  const input = parse(z.object({
    date: dateStr, accountId: objectId, payee: optStr(120), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0),
    method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300), branchId: objectId.optional(),
  }), req.body);
  if (input.taxMinor >= input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Tax must be less than the amount', { fields: { taxMinor: 'Too high' } });
  const account = await db().account.findUnique({ where: { id: input.accountId } });
  if (!account || account.type !== 'expense') throw new AppError('VALIDATION_FAILED', 'Choose an expense account', { fields: { accountId: 'Must be an expense account' } });
  const exp = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const date = new Date(`${input.date}T12:00:00`);
    const number = await nextNumber('EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
    const e = await tx.expense.create({ data: { ...input, date, number, createdBy: req.auth!.userId } });
    await postJournal(ctx, {
      date, memo: `Expense ${number}${input.payee ? ` — ${input.payee}` : ''}`, source: { kind: 'expense', id: e.id, number }, postingKey: `expense:${e.id}`,
      branchId: e.branchId,
      lines: [{ account: account.code, debit: input.amountMinor - input.taxMinor }, { account: '1300', debit: input.taxMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
    });
    expenseRecordedAfterCommit(hookActor(ctx), { ...e, _id: e.id }, account.name);
    return e;
  });
  await audit(req, { action: 'expense.recorded', entity: 'expense', entityId: exp.id, summary: `Expense ${exp.number} of ₹${(input.amountMinor / 100).toFixed(2)} (${account.name})` });
  res.status(201).json(exp);
});

accountingRouter.post('/expenses/:id/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Expense');
  // Status flip and reversal commit together: a failed reversal leaves the expense posted.
  const e = await inTransaction(async (tx) => {
    const r = await tx.expense.updateMany({ where: { id, status: 'posted' }, data: { status: 'void' } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This expense is already void');
    const voided = (await tx.expense.findUnique({ where: { id } }))!;
    await reverseSource(await ctxFrom(req), id, `Void expense ${voided.number}`);
    return voided;
  });
  await audit(req, { action: 'expense.voided', entity: 'expense', entityId: id, summary: `Expense ${e.number} voided` });
  res.json(e);
});

// ---- statements (built in statements.ts, shared with background CSV exports)

for (const kind of STATEMENT_KINDS) {
  accountingRouter.get(`/financials/${kind}`, requirePermission('accounting.report.view'), async (req, res) => {
    res.json(await buildStatement(kind, { from: req.query.from as string | undefined, to: req.query.to as string | undefined }));
  });
}

// period locks, year-end close, bank reconciliation, fixed assets
accountingRouter.use(booksRouter);
