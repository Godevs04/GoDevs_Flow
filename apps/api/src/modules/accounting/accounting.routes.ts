import { Router } from 'express';
import { type Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { dateRange, oid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Account, ACCOUNT_TYPES, Expense, JournalEntry } from '../../models/business';
import { booksRouter } from './books.routes';
import { ensureChartOfAccounts, METHOD_ACCOUNT, postJournal, reverseJournal, reverseSource } from './ledger.service';
import { expenseRecordedAfterCommit } from '../customization/hooks';

export const accountingRouter = Router();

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
const from = (d?: string) => (d ? new Date(`${d}T00:00:00`) : undefined);

accountingRouter.get('/accounts', requirePermission('accounting.account.view'), async (_req, res) => {
  await ensureChartOfAccounts();
  const accounts = await Account.find({ archivedAt: null }).sort({ code: 1 }).lean();
  const bal = new Map((await balances({})).map((b) => [String(b._id), b]));
  res.json({ items: accounts.map((a) => { const b = bal.get(String(a._id)); const net = (b?.dr ?? 0) - (b?.cr ?? 0); return { ...a, debitMinor: b?.dr ?? 0, creditMinor: b?.cr ?? 0, balanceMinor: ['asset', 'expense'].includes(a.type) ? net : -net }; }) });
});

accountingRouter.post('/accounts', requirePermission('accounting.account.manage'), async (req, res) => {
  const input = parse(z.object({ code: z.string().trim().regex(/^\d{4,6}$/, 'Use a 4–6 digit code'), name: z.string().trim().min(2).max(80), type: z.enum(ACCOUNT_TYPES), subtype: optStr(30) }), req.body);
  if (['receivable', 'payable', 'inventory', 'cogs', 'tax'].includes(input.subtype ?? '')) throw new AppError('VALIDATION_FAILED', 'System account types are reserved', { fields: { subtype: 'Reserved' } });
  try {
    const [a] = await Account.create([input]);
    await audit(req, { action: 'account.created', entity: 'account', entityId: a!._id, summary: `Account ${input.code} ${input.name} created` });
    res.status(201).json(a);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'This code is in use', { fields: { code: 'Already exists' } });
    throw e;
  }
});

accountingRouter.patch('/accounts/:id', requirePermission('accounting.account.manage'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(80) }), req.body);
  const a = await Account.findOneAndUpdate({ _id: idParam(req, 'id', 'Account') }, { $set: input }, { returnDocument: 'after' }).lean();
  if (!a) throw notFound('Account');
  res.json(a);
});

/** Ledger for one account with opening balance and running balance. */
accountingRouter.get('/accounts/:id/ledger', requirePermission('accounting.journal.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Account');
  const account = await Account.findById(id).lean();
  if (!account) throw notFound('Account');
  const f = from(req.query.from as string);
  const t = until(req.query.to as string);
  const sign = ['asset', 'expense'].includes(account.type) ? 1 : -1;
  const [opening] = f ? await JournalEntry.aggregate([{ $match: { date: { $lt: f } } }, { $unwind: '$lines' }, { $match: { 'lines.accountId': id } }, { $group: { _id: null, dr: { $sum: '$lines.debitMinor' }, cr: { $sum: '$lines.creditMinor' } } }]) : [];
  const rows = await JournalEntry.aggregate([
    { $match: { date: { ...(f ? { $gte: f } : {}), $lte: t }, 'lines.accountId': id } },
    { $unwind: '$lines' }, { $match: { 'lines.accountId': id } }, { $sort: { date: 1, _id: 1 } }, { $limit: 2000 },
    { $project: { date: 1, number: 1, memo: 1, source: 1, kind: 1, debit: '$lines.debitMinor', credit: '$lines.creditMinor' } },
  ]);
  let run = sign * ((opening?.dr ?? 0) - (opening?.cr ?? 0));
  const openingMinor = run;
  res.json({ account, openingMinor, lines: rows.map((r) => ({ ...r, balance: (run += sign * ((r.debit ?? 0) - (r.credit ?? 0))) })), closingMinor: run });
});

accountingRouter.get('/journals', requirePermission('accounting.journal.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...dateRange(req), ...search(req, ['number', 'memo', 'source.number']) };
  if (typeof req.query.kind === 'string' && req.query.kind) filter.kind = req.query.kind;
  if (oid(req.query.accountId)) filter['lines.accountId'] = oid(req.query.accountId);
  const [items, total] = await Promise.all([JournalEntry.find(filter).sort({ date: -1, _id: -1 }).skip(skip).limit(limit).lean(), JournalEntry.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

accountingRouter.post('/journals', requirePermission('accounting.journal.create'), async (req, res) => {
  const input = parse(z.object({
    date: dateStr, memo: z.string().trim().min(3, 'Describe the entry').max(300),
    lines: z.array(z.object({ accountId: objectId, debitMinor: minor.default(0), creditMinor: minor.default(0), note: optStr(200) })).min(2, 'A journal needs at least two lines').max(100),
  }), req.body);
  for (const l of input.lines) if ((l.debitMinor > 0) === (l.creditMinor > 0)) throw new AppError('VALIDATION_FAILED', 'Each line needs either a debit or a credit');
  const accounts = new Map((await Account.find({ _id: { $in: input.lines.map((l) => l.accountId) } }).lean()).map((a) => [String(a._id), a]));
  for (const l of input.lines) {
    const a = accounts.get(l.accountId);
    if (!a) throw notFound('Account');
    if (['receivable', 'payable', 'inventory'].includes(a.subtype ?? '')) throw new AppError('VALIDATION_FAILED', `${a.name} is maintained by documents. Use receipts, payments or stock adjustments.`);
  }
  const je = await inTransaction(async (session) => postJournal(await ctxFrom(req, session), {
    date: new Date(`${input.date}T12:00:00`), memo: input.memo, kind: 'manual', source: { kind: 'manual' },
    lines: input.lines.map((l) => ({ account: accounts.get(l.accountId)!.code, debit: l.debitMinor, credit: l.creditMinor, note: l.note })),
  }));
  await audit(req, { action: 'journal.posted', entity: 'journalEntry', entityId: je!._id, summary: `Manual journal ${je!.number}: ${input.memo}` });
  res.status(201).json(je);
});

accountingRouter.post('/journals/:id/reverse', requirePermission('accounting.journal.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Journal');
  const je = await JournalEntry.findById(id).lean();
  if (!je) throw notFound('Journal');
  if (je.kind !== 'manual') throw new AppError('INVALID_STATE', 'Automatic entries are reversed by voiding or returning their source document');
  const input = parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
  const rev = await inTransaction(async (session) => reverseJournal(await ctxFrom(req, session), id, `Reversal of ${je.number}: ${input.reason}`));
  await audit(req, { action: 'journal.reversed', entity: 'journalEntry', entityId: id, summary: `Journal ${je.number} reversed by ${rev!.number}` });
  res.json(rev);
});

// ---- expenses

accountingRouter.get('/expenses', requirePermission('accounting.expense.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter = { ...dateRange(req), ...search(req, ['number', 'payee', 'note']) };
  const [items, total, sum] = await Promise.all([
    Expense.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    Expense.countDocuments(filter),
    Expense.aggregate([{ $match: { ...filter, status: 'posted' } }, { $group: { _id: null, total: { $sum: '$amountMinor' } } }]),
  ]);
  const accounts = new Map((await Account.find({ _id: { $in: items.map((i) => i.accountId) } }, { name: 1, code: 1 }).lean()).map((a) => [String(a._id), a]));
  res.json({ items: items.map((i) => ({ ...i, account: accounts.get(String(i.accountId)) })), total, page: p, limit, totalMinor: sum[0]?.total ?? 0 });
});

accountingRouter.post('/expenses', requirePermission('accounting.expense.create'), async (req, res) => {
  const input = parse(z.object({
    date: dateStr, accountId: objectId, payee: optStr(120), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0),
    method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300), branchId: objectId.optional(),
  }), req.body);
  if (input.taxMinor >= input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Tax must be less than the amount', { fields: { taxMinor: 'Too high' } });
  const account = await Account.findById(input.accountId).lean();
  if (!account || account.type !== 'expense') throw new AppError('VALIDATION_FAILED', 'Choose an expense account', { fields: { accountId: 'Must be an expense account' } });
  const exp = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const date = new Date(`${input.date}T12:00:00`);
    const number = await nextNumber(session, 'EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
    const [e] = await Expense.create([{ ...input, date, number, createdBy: req.auth!.userId }], { session });
    await postJournal(ctx, {
      date, memo: `Expense ${number}${input.payee ? ` — ${input.payee}` : ''}`, source: { kind: 'expense', id: e!._id, number }, postingKey: `expense:${e!._id}`,
      lines: [{ account: account.code, debit: input.amountMinor - input.taxMinor }, { account: '1300', debit: input.taxMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
    });
    expenseRecordedAfterCommit(ctx, e!, account.name);
    return e!;
  });
  await audit(req, { action: 'expense.recorded', entity: 'expense', entityId: exp._id, summary: `Expense ${exp.number} of ₹${(input.amountMinor / 100).toFixed(2)} (${account.name})` });
  res.status(201).json(exp);
});

accountingRouter.post('/expenses/:id/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Expense');
  const e = await Expense.findOneAndUpdate({ _id: id, status: 'posted' }, { $set: { status: 'void' } }, { returnDocument: 'after' }).lean();
  if (!e) throw new AppError('INVALID_STATE', 'This expense is already void');
  await inTransaction(async (session) => reverseSource(await ctxFrom(req, session), id, `Void expense ${e.number}`));
  await audit(req, { action: 'expense.voided', entity: 'expense', entityId: id, summary: `Expense ${e.number} voided` });
  res.json(e);
});

// ---- statements

accountingRouter.get('/financials/trial-balance', requirePermission('accounting.report.view'), async (req, res) => {
  const t = until(req.query.to as string);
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
  res.json({ asOf: t, rows, totals: { debitMinor: dr, creditMinor: cr, balanced: dr === cr } });
});

accountingRouter.get('/financials/profit-loss', requirePermission('accounting.report.view'), async (req, res) => {
  const f = from(req.query.from as string) ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const t = until(req.query.to as string);
  const accounts = await Account.find({ type: { $in: ['income', 'expense'] } }).sort({ code: 1 }).lean();
  const bal = new Map((await balances({ date: { $gte: f, $lte: t }, 'source.kind': { $ne: 'year_close' } })).map((b) => [String(b._id), b]));
  const line = (a: (typeof accounts)[number]) => { const b = bal.get(String(a._id)); const net = (b?.cr ?? 0) - (b?.dr ?? 0); return { code: a.code, name: a.name, subtype: a.subtype, accountId: a._id, amountMinor: a.type === 'income' ? net : -net }; };
  const income = accounts.filter((a) => a.type === 'income').map(line).filter((l) => l.amountMinor);
  const cogs = accounts.filter((a) => a.type === 'expense' && a.subtype === 'cogs').map(line).filter((l) => l.amountMinor);
  const expenses = accounts.filter((a) => a.type === 'expense' && a.subtype !== 'cogs').map(line).filter((l) => l.amountMinor);
  const sum = (x: { amountMinor: number }[]) => x.reduce((a, l) => a + l.amountMinor, 0);
  const revenue = sum(income);
  const gross = revenue - sum(cogs);
  res.json({ from: f, to: t, income, cogs, expenses, revenueMinor: revenue, grossProfitMinor: gross, netProfitMinor: gross - sum(expenses) });
});

accountingRouter.get('/financials/balance-sheet', requirePermission('accounting.report.view'), async (req, res) => {
  const t = until(req.query.to as string);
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
  res.json({ asOf: t, assets, liabilities, equity, currentProfitMinor: profit, totalAssetsMinor: totalAssets, totalLiabilitiesEquityMinor: totalLe, balanced: totalAssets === totalLe });
});

/** Direct-method cash flow from movements in cash and bank accounts, grouped by source document kind. */
accountingRouter.get('/financials/cash-flow', requirePermission('accounting.report.view'), async (req, res) => {
  const f = from(req.query.from as string) ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const t = until(req.query.to as string);
  const cashAccounts = await Account.find({ subtype: { $in: ['cash', 'bank'] } }, { _id: 1 }).lean();
  const ids = cashAccounts.map((a) => a._id);
  const [opening] = await JournalEntry.aggregate([{ $match: { date: { $lt: f } } }, { $unwind: '$lines' }, { $match: { 'lines.accountId': { $in: ids } } }, { $group: { _id: null, n: { $sum: { $subtract: ['$lines.debitMinor', '$lines.creditMinor'] } } } }]);
  const rows = await JournalEntry.aggregate<{ _id: string; inflow: number; outflow: number }>([
    { $match: { date: { $gte: f, $lte: t } } }, { $unwind: '$lines' }, { $match: { 'lines.accountId': { $in: ids } } },
    { $group: { _id: { $ifNull: ['$source.kind', 'manual'] }, inflow: { $sum: '$lines.debitMinor' }, outflow: { $sum: '$lines.creditMinor' } } },
  ]);
  const LABEL: Record<string, string> = { sales_invoice: 'Collections from sales', credit_note: 'Refunds to customers', customer_receipt: 'Receipts from customers', purchase_receipt: 'Paid on purchases', supplier_payment: 'Payments to suppliers', expense: 'Expenses', payroll_run: 'Salaries paid', manual: 'Manual journals', sales_invoice_void: 'Voided sales' };
  const items = rows.map((r) => ({ kind: r._id, label: LABEL[r._id] ?? r._id, inflowMinor: r.inflow, outflowMinor: r.outflow, netMinor: r.inflow - r.outflow })).sort((a, b) => b.netMinor - a.netMinor);
  const net = items.reduce((a, r) => a + r.netMinor, 0);
  res.json({ from: f, to: t, openingMinor: opening?.n ?? 0, items, netMinor: net, closingMinor: (opening?.n ?? 0) + net });
});

/** GST summary for returns: outward supplies by rate (GSTR-1 style), inward tax credit, net payable. */
accountingRouter.get('/financials/gst', requirePermission('accounting.report.view'), async (req, res) => {
  const f = from(req.query.from as string) ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const t = until(req.query.to as string);
  const { SalesInvoice, PurchaseReceipt } = await import('../../models/business');
  const outward = await SalesInvoice.aggregate([
    { $match: { date: { $gte: f, $lte: t }, status: { $ne: 'void' } } }, { $unwind: '$taxSummary' },
    { $group: { _id: { rate: '$taxSummary.taxRate', kind: '$kind', b2b: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$customer.gstin', ''] } }, 0] }, 'B2B', 'B2C'] } }, taxable: { $sum: '$taxSummary.taxableMinor' }, cgst: { $sum: '$taxSummary.cgstMinor' }, sgst: { $sum: '$taxSummary.sgstMinor' }, igst: { $sum: '$taxSummary.igstMinor' }, cess: { $sum: '$taxSummary.cessMinor' } } },
    { $sort: { '_id.rate': 1 } },
  ]);
  const inward = await PurchaseReceipt.aggregate([
    { $match: { date: { $gte: f, $lte: t }, status: 'posted' } }, { $unwind: '$taxSummary' },
    { $group: { _id: { rate: '$taxSummary.taxRate', kind: '$kind' }, taxable: { $sum: '$taxSummary.taxableMinor' }, cgst: { $sum: '$taxSummary.cgstMinor' }, sgst: { $sum: '$taxSummary.sgstMinor' }, igst: { $sum: '$taxSummary.igstMinor' }, cess: { $sum: '$taxSummary.cessMinor' } } },
    { $sort: { '_id.rate': 1 } },
  ]);
  const hsn = await SalesInvoice.aggregate([
    { $match: { date: { $gte: f, $lte: t }, status: { $ne: 'void' } } }, { $unwind: '$lines' },
    { $group: { _id: { hsn: { $ifNull: ['$lines.hsn', ''] }, rate: '$lines.taxRate' }, qtyMilli: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$lines.qtyMilli', -1] }, '$lines.qtyMilli'] } }, taxable: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: ['$lines.taxableMinor', -1] }, '$lines.taxableMinor'] } }, tax: { $sum: { $cond: [{ $eq: ['$kind', 'credit_note'] }, { $multiply: [{ $add: ['$lines.cgstMinor', '$lines.sgstMinor', '$lines.igstMinor', '$lines.cessMinor'] }, -1] }, { $add: ['$lines.cgstMinor', '$lines.sgstMinor', '$lines.igstMinor', '$lines.cessMinor'] }] } } } },
    { $sort: { '_id.hsn': 1 } },
  ]);
  const signed = (rows: { _id: { kind: string }; cgst: number; sgst: number; igst: number; cess: number }[], neg: string) => rows.reduce((a, r) => a + (r._id.kind === neg ? -1 : 1) * (r.cgst + r.sgst + r.igst + r.cess), 0);
  const outputTax = signed(outward, 'credit_note');
  const inputTax = signed(inward, 'return');
  res.json({ from: f, to: t, outward, inward, hsn, outputTaxMinor: outputTax, inputTaxMinor: inputTax, netPayableMinor: outputTax - inputTax });
});

// period locks, year-end close, bank reconciliation, fixed assets
accountingRouter.use(booksRouter);
