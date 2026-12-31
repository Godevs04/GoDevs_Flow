import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchIdsFor, branchOrOrgWide, branchScope, dateRange, uid, page, search } from '../../lib/list';
import { once } from '../../lib/once';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, uuid, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { AccountType } from '../../generated/prisma/enums';
import { booksRouter } from './books.routes';
import { moneySummary } from './money-summary';
import { buildStatement, STATEMENT_KINDS } from './statements';
import { ensureChartOfAccounts, JOURNAL_INCLUDE, journalOut, METHOD_ACCOUNT, postJournal, reverseJournal, reverseSource } from './ledger.service';
import { expenseRecordedAfterCommit } from '../customization/hooks';
import { cashPaidOut, cashPutBack, drawerChoice, leftDrawer } from '../sales/cash-drawer';

export const accountingRouter = Router();

const atBranches = (ids: string[] | undefined) => (ids ? Prisma.sql`AND e."branchId" = ANY(${ids}::uuid[])` : Prisma.empty);

/** All-time debit and credit totals per account, of the whole business or of some branches. */
async function balances(orgId: string, branchIds?: string[]) {
  const rows = await rawQuery<{ accountId: string; dr: bigint; cr: bigint }>(Prisma.sql`
    SELECT l."accountId", SUM(l."debitMinor") AS dr, SUM(l."creditMinor") AS cr
    FROM journal_lines l ${branchIds ? Prisma.sql`JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"` : Prisma.empty}
    WHERE l."organizationId" = ${orgId}::uuid ${atBranches(branchIds)} GROUP BY l."accountId"`);
  return new Map(rows.map((r) => [r.accountId, { dr: Number(r.dr), cr: Number(r.cr) }]));
}


/** End of the given day, or of today: documents dated today (stamped at noon) are always included. */
const until = (d?: string) => { if (d) return new Date(`${d}T23:59:59.999`); const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999); };
const from = (d?: string) => (d ? new Date(`${d}T00:00:00`) : undefined);

accountingRouter.get('/accounts', requirePermission('accounting.account.view'), async (req, res) => {
  await ensureChartOfAccounts();
  const accounts = await db().account.findMany({ where: { archivedAt: null }, orderBy: { code: 'asc' } });
  const bal = await balances(req.auth!.organizationId, branchIdsFor(req));
  res.json({ items: accounts.map((a) => { const b = bal.get(a.id); const net = (b?.dr ?? 0) - (b?.cr ?? 0); return { ...a, debitMinor: b?.dr ?? 0, creditMinor: b?.cr ?? 0, balanceMinor: ['asset', 'expense'].includes(a.type) ? net : -net }; }) });
});

accountingRouter.post('/accounts', requirePermission('accounting.account.manage'), async (req, res) => {
  const input = parse(z.object({ code: z.string().trim().regex(/^\d{4,6}$/, 'Use a 4–6 digit code'), name: z.string().trim().min(2).max(80), type: z.enum(AccountType), subtype: optStr(30) }), req.body);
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
  const mine = atBranches(branchIdsFor(req));
  const join = Prisma.sql`FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"`;
  const [opening] = f
    ? await rawQuery<{ dr: bigint | null; cr: bigint | null }>(Prisma.sql`SELECT SUM(l."debitMinor") AS dr, SUM(l."creditMinor") AS cr ${join} WHERE l."organizationId" = ${org}::uuid AND l."accountId" = ${id}::uuid AND e.date < ${f} ${mine}`)
    : [];
  const rows = await rawQuery<{ id: string; date: Date; number: string; memo: string | null; kind: string; sourceKind: string | null; sourceId: string | null; sourceNumber: string | null; debit: bigint; credit: bigint }>(Prisma.sql`
    SELECT e.id, e.date, e.number, e.memo, e.kind::text AS kind, e."sourceKind", e."sourceId", e."sourceNumber", l."debitMinor" AS debit, l."creditMinor" AS credit
    ${join}
    WHERE l."organizationId" = ${org}::uuid AND l."accountId" = ${id}::uuid AND e.date <= ${t} ${f ? Prisma.sql`AND e.date >= ${f}` : Prisma.empty} ${mine}
    ORDER BY e.date, e.id, l."lineNo" LIMIT ${Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 2_000, 1), 50_000)}`);
  // The screen lists the first lines only, a file asks for more; the closing balance and the line count cover the whole period.
  const [whole] = await rawQuery<{ n: bigint; dr: bigint | null; cr: bigint | null }>(Prisma.sql`
    SELECT COUNT(*) AS n, SUM(l."debitMinor") AS dr, SUM(l."creditMinor") AS cr ${join}
    WHERE l."organizationId" = ${org}::uuid AND l."accountId" = ${id}::uuid AND e.date <= ${t} ${f ? Prisma.sql`AND e.date >= ${f}` : Prisma.empty} ${mine}`);
  let run = sign * (Number(opening?.dr ?? 0) - Number(opening?.cr ?? 0));
  const openingMinor = run;
  const lines = rows.map(({ sourceKind, sourceId, sourceNumber, debit, credit, ...r }) => ({
    ...r, source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : undefined,
    debit: Number(debit), credit: Number(credit), balance: (run += sign * (Number(debit) - Number(credit))),
  }));
  res.json({ account, openingMinor, lines, totalLines: Number(whole?.n ?? 0), closingMinor: openingMinor + sign * (Number(whole?.dr ?? 0) - Number(whole?.cr ?? 0)) });
});

accountingRouter.get('/journals', requirePermission('accounting.journal.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.JournalEntryWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'memo', 'sourceNumber']) };
  if (typeof req.query.kind === 'string' && req.query.kind) where.kind = ['auto', 'manual', 'reversal'].includes(req.query.kind) ? (req.query.kind as 'auto') : { in: [] };
  if (uid(req.query.accountId)) where.lines = { some: { accountId: uid(req.query.accountId) } };
  const [items, total] = await Promise.all([
    db().journalEntry.findMany({ where, include: JOURNAL_INCLUDE, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().journalEntry.count({ where }),
  ]);
  res.json({ items: items.map(journalOut), total, page: p, limit });
});

accountingRouter.post('/journals', requirePermission('accounting.journal.create', { branchFrom: (r) => bodyBranch(r) }), async (req, res) => {
  const input = parse(z.object({
    date: dateStr, memo: z.string().trim().min(3, 'Describe the entry').max(300),
    /** Left out: the whole business, or the only branch of someone who works at one. */
    branchId: uuid.optional(),
    lines: z.array(z.object({ accountId: uuid, debitMinor: minor.default(0), creditMinor: minor.default(0), note: optStr(200) })).min(2, 'A journal needs at least two lines').max(100),
  }), req.body);
  const mine = req.auth!.branchAccess;
  const branchId = input.branchId ?? (mine.all || mine.branchIds.length !== 1 ? undefined : mine.branchIds[0]);
  if (!branchId && !mine.all) throw new AppError('VALIDATION_FAILED', 'Choose the branch this entry belongs to', { fields: { branchId: 'Required' } });
  if (branchId && !(await db().branch.findUnique({ where: { id: branchId }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a branch of this business', { fields: { branchId: 'Unknown branch' } });
  for (const l of input.lines) if ((l.debitMinor > 0) === (l.creditMinor > 0)) throw new AppError('VALIDATION_FAILED', 'Each line needs either a debit or a credit');
  const accounts = new Map((await db().account.findMany({ where: { id: { in: input.lines.map((l) => l.accountId) } } })).map((a) => [a.id, a]));
  for (const l of input.lines) {
    const a = accounts.get(l.accountId);
    if (!a) throw notFound('Account');
    if (['receivable', 'payable', 'inventory'].includes(a.subtype ?? '')) throw new AppError('VALIDATION_FAILED', `${a.name} is maintained by documents. Use receipts, payments or stock adjustments.`);
  }
  const je = await inTransaction(async () => postJournal(await ctxFrom(req), {
    date: new Date(`${input.date}T12:00:00`), memo: input.memo, kind: 'manual', source: { kind: 'manual' }, branchId,
    lines: input.lines.map((l) => ({ account: accounts.get(l.accountId)!.code, debit: l.debitMinor, credit: l.creditMinor, note: l.note })),
  }));
  await audit(req, { action: 'journal.posted', entity: 'journalEntry', entityId: je!.id, branchId: branchId, summary: `Manual journal ${je!.number}: ${input.memo}` });
  res.status(201).json(je);
});

accountingRouter.post('/journals/:id/reverse', requirePermission('accounting.journal.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Journal');
  const je = await db().journalEntry.findFirst({ where: { id, ...branchScope({ auth: req.auth, query: {} }) } });
  if (!je) throw notFound('Journal');
  if (je.kind !== 'manual') throw new AppError('INVALID_STATE', 'Automatic entries are reversed by voiding or returning their source document');
  const input = parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
  const rev = await inTransaction(async () => reverseJournal(await ctxFrom(req), id, `Reversal of ${je.number}: ${input.reason}`));
  await audit(req, { action: 'journal.reversed', entity: 'journalEntry', entityId: id, summary: `Journal ${je.number} reversed by ${rev!.number}` });
  res.json(rev);
});

// ---- expenses

const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

accountingRouter.get('/expenses', requirePermission('accounting.expense.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.ExpenseWhereInput = { AND: [branchOrOrgWide(req), dateRange(req), search(req, ['number', 'payee', 'note'])] };
  const [items, total, sum] = await Promise.all([
    db().expense.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().expense.count({ where }),
    db().expense.aggregate({ where: { AND: [where, { status: 'posted' }] }, _sum: { amountMinor: true } }),
  ]);
  const accounts = new Map((await db().account.findMany({ where: { id: { in: [...new Set(items.map((i) => i.accountId))] } }, select: { id: true, name: true, code: true } })).map((a) => [a.id, a]));
  res.json({ items: items.map((i) => ({ ...i, account: accounts.get(i.accountId) })), total, page: p, limit, totalMinor: Number(sum._sum.amountMinor ?? 0) });
});

/** What an expense can be booked to: names only, so recording one does not open the books. */
accountingRouter.get('/expenses/categories', requirePermission('accounting.expense.create'), async (_req, res) => {
  await ensureChartOfAccounts();
  const items = await db().account.findMany({ where: { type: 'expense', archivedAt: null, OR: [{ subtype: null }, { subtype: { notIn: ['cogs', 'payroll'] } }] }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
  res.json({ items });
});

/** The simple money screen, for people who do not use the accounting screens. */
accountingRouter.get('/money/summary', requirePermission('accounting.summary.view', { branchFrom: (req) => uid(req.query.branchId) }), async (req, res) => {
  const q = parse(z.object({ from: dateStr.optional(), to: dateStr.optional(), branchId: uuid.optional() }), req.query);
  const mine = req.auth!.branchAccess;
  res.json(await moneySummary({ from: q.from, to: q.to, branchIds: q.branchId ? [q.branchId] : mine.all ? undefined : [...mine.branchIds] }));
});

accountingRouter.post('/expenses', requirePermission('accounting.expense.create', { branchFrom: bodyBranch }), async (req, res) => {
  const body = parse(z.object({
    date: dateStr, accountId: uuid, payee: optStr(120), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0),
    method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300), branchId: uuid.optional(),
    /** Paid from the open cash drawer. `fromDrawer` left out: yes for cash spent today at the branch where this person's shift is open. */
    ...drawerChoice,
  }), req.body);
  // Someone who works at particular branches records expenses for one of them, never for the whole business.
  const mine = req.auth!.branchAccess;
  const { fromDrawer, cashMovementId, separateCash, ...expense } = body;
  const input = { ...expense, branchId: body.branchId ?? (mine.all ? undefined : mine.branchIds[0]) };
  if (input.taxMinor >= input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Tax must be less than the amount', { fields: { taxMinor: 'Too high' } });
  const account = await db().account.findUnique({ where: { id: input.accountId } });
  if (!account || account.type !== 'expense') throw new AppError('VALIDATION_FAILED', 'Choose an expense account', { fields: { accountId: 'Must be an expense account' } });
  const { row: exp, replayed } = await once(req, (idempotencyKey) => db().expense.findFirst({ where: { idempotencyKey } }), async (idempotencyKey) => {
    const ctx = await ctxFrom(req);
    const date = new Date(`${input.date}T12:00:00`);
    const number = await nextNumber('EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
    const e = await db().expense.create({ data: { ...input, idempotencyKey, date, number, createdBy: req.auth!.userId } });
    await postJournal(ctx, {
      date, memo: `Expense ${number}${input.payee ? ` — ${input.payee}` : ''}`, source: { kind: 'expense', id: e.id, number }, postingKey: `expense:${e.id}`,
      branchId: e.branchId,
      lines: [{ account: account.code, debit: input.amountMinor - input.taxMinor }, { account: '1300', debit: input.taxMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
    });
    await cashPaidOut(ctx, e.branchId, input.method, { source: 'expense', amountMinor: e.amountMinor, reason: `Expense ${number}: ${input.payee ?? account.name}`, ref: { id: e.id, number } },
      { fromDrawer: fromDrawer ?? (input.date === new Date().toLocaleDateString('en-CA') ? undefined : false), cashMovementId, separateCash });
    expenseRecordedAfterCommit(ctx, e, account.name);
    return e;
  });
  if (!replayed) await audit(req, { action: 'expense.recorded', entity: 'expense', entityId: exp.id, summary: `Expense ${exp.number} of ₹${(input.amountMinor / 100).toFixed(2)} (${account.name})` });
  res.status(201).json({ ...exp, fromDrawer: await leftDrawer(exp.id) });
});

accountingRouter.post('/expenses/:id/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Expense');
  // An expense without a branch belongs to the whole business: only its author or an all-branch user cancels it.
  const mine = req.auth!.branchAccess;
  if (!(await db().expense.findFirst({ where: { id, ...(mine.all ? {} : { OR: [{ branchId: { in: [...mine.branchIds] } }, { branchId: null, createdBy: req.auth!.userId }] }) }, select: { id: true } }))) throw notFound('Expense');
  // Status flip and reversal commit together: a failed reversal leaves the expense posted.
  const e = await inTransaction(async (tx) => {
    const r = await tx.expense.updateMany({ where: { id, status: 'posted' }, data: { status: 'void' } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This expense is already void');
    const voided = (await tx.expense.findUnique({ where: { id } }))!;
    const ctx = await ctxFrom(req);
    await reverseSource(ctx, id, `Void expense ${voided.number}`);
    await cashPutBack(ctx, 'expense', { id, number: voided.number }, `Cancelled expense ${voided.number}`);
    return voided;
  });
  await audit(req, { action: 'expense.voided', entity: 'expense', entityId: id, summary: `Expense ${e.number} voided` });
  res.json(e);
});

// ---- statements (built in statements.ts, shared with background CSV exports)

for (const kind of STATEMENT_KINDS) {
  accountingRouter.get(`/financials/${kind}`, requirePermission('accounting.report.view'), async (req, res) => {
    res.json(await buildStatement(kind, { from: req.query.from as string | undefined, to: req.query.to as string | undefined, branchIds: branchIdsFor(req) }));
  });
}

// period locks, year-end close, bank reconciliation, fixed assets
accountingRouter.use(booksRouter);
