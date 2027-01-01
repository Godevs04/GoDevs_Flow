import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import type { Prisma } from '../../generated/prisma/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { businessDay } from '../../lib/csv';
import { idParam, parse } from '../../lib/http';
import { page } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, optDay, optStr, rate, signedMinor, uuid } from '../../lib/z';
import { requireAllBranches, requireOwner, requirePermission } from '../../middleware/auth';
import { accountsBatch, confirmCredit, HEADS, openingAccounts, saveAccounts, unconfirmCredit } from './accounts';
import { capitalState, finish, type OldTotals, reconciliation, reopen, saveTotals, toCapital } from './finish';
import { checkImport, REASONS, sampleSheet, saveImport } from './party-import';
import { addBill, batchOut, findBatchByKey, openingState, setStartDate, undoBatch } from './opening.service';

export const openingRouter = Router();
/** Opening balances concern the whole business. */
const manage = [requirePermission('accounting.opening.manage'), requireAllBranches] as const;
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const day = optDay.refine((v) => Boolean(v), 'Enter a date').transform((v) => v!);

openingRouter.get('/opening', ...manage, async (req, res) => {
  res.json(await openingState(await ctxFrom(req)));
});

openingRouter.put('/opening', ...manage, async (req, res) => {
  const { startDate } = parse(z.object({ startDate: day }).strict(), req.body);
  const before = await db().openingSetup.findFirst({ select: { startDate: true } });
  await setStartDate(await ctxFrom(req), startDate);
  const was = before?.startDate.toISOString().slice(0, 10);
  if (was !== startDate) await audit(req, { action: 'opening.start_date', entity: 'opening', summary: `Start date for moving in: ${startDate}${was ? ` (was ${was})` : ''}` });
  res.json(await openingState(await ctxFrom(req)));
});

const billSchema = z.object({
  party: z.enum(['customer', 'supplier']), partyId: uuid, kind: z.enum(['bill', 'advance']).default('bill'),
  number: optStr(60), date: optDay, dueDate: optDay, amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'),
  /** GST in the old bill, or already paid on an advance. For information: it is in no GST report. */
  taxMinor: minor.optional(), taxRate: rate.optional(), creditTaken: z.boolean().optional(), branchId: uuid.optional(),
}).strict();

openingRouter.post('/opening/bills', ...manage, async (req, res) => {
  const input = parse(billSchema, req.body);
  const { row, replayed } = await once(req, async (key) => { const b = await findBatchByKey(key); return b && { batch: b, name: '', number: '' }; }, async (idempotencyKey) => addBill(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'opening.bill_added', entity: 'opening', entityId: row.batch.id, summary: `${input.kind === 'bill' ? 'Old bill' : 'Old advance'} ${row.number} of ${row.name}: ${rupees(input.amountMinor)}` });
  res.status(201).json(batchOut(row.batch));
});

const answer = z.string().max(40);
const importSchema = z.object({
  csv: z.string().min(1, 'The file is empty').max(900_000, 'The file is too large. Split it into smaller files.'), branchId: uuid.optional(), minus: z.enum(['advance', 'bill']).optional(),
  /** By line number, or for all lines with the same question: use, new, skip, or the id of the one to use. */
  decisions: z.record(z.string().regex(/^\d{1,5}$/), answer).optional(), all: z.partialRecord(z.enum(REASONS), answer).optional(),
  commit: z.boolean().default(false), /** From the check this save belongs to. */ token: z.string().length(64).optional(),
}).strict();

for (const [path, who] of [['customers', 'customer'], ['suppliers', 'supplier']] as const) {
  openingRouter.get(`/opening/sample/${path}`, ...manage, async (req, res) => {
    const { startDate } = await openingState(await ctxFrom(req));
    res.type('text/csv').attachment(`${path}-sample.csv`).send(sampleSheet(who, startDate ?? new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)));
  });
  openingRouter.post(`/opening/import/${path}`, ...manage, async (req, res) => {
    const { commit, token, ...input } = parse(importSchema, req.body);
    const ctx = await ctxFrom(req);
    if (!commit) return void res.json({ ...(await checkImport(ctx, who, input)), saved: false });
    if (!token) throw new AppError('VALIDATION_FAILED', 'Check the file before saving it', { fields: { token: 'Missing' } });
    type Saved = { batch: Awaited<ReturnType<typeof saveImport>>['batch']; report: Awaited<ReturnType<typeof saveImport>>['report'] | null; fingerprint: string };
    const { row, replayed } = await once<Saved>(req, async (key) => { const batch = await findBatchByKey(key); return batch && { batch, report: null, fingerprint: batch.fingerprint }; }, (idempotencyKey) => saveImport(ctx, who, { ...input, token, idempotencyKey }), { timeoutMs: 120_000 });
    const b = batchOut(row.batch);
    // How many and how much, never who.
    if (!replayed) await audit(req, { action: 'opening.imported', entity: 'opening', entityId: b.id, summary: `${path === 'customers' ? 'Customers' : 'Suppliers'} from a list: ${b.createdCount} new, ${b.usedCount} known, ${b.leftOutCount} lines left out; open ${rupees(b.billsMinor)}, advances ${rupees(b.advancesMinor)}; file ${row.fingerprint.slice(0, 12)}` });
    res.status(201).json({ ...row.report, saved: true, batch: b });
  });
}

openingRouter.get('/opening/batches', ...manage, async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const { for: step } = parse(z.object({ for: z.enum(['customers', 'suppliers', 'accounts']).optional() }), req.query);
  // Entries by hand have one kind for both sides: whose bill it is decides where they belong.
  const byHand = { customers: { customerId: { not: null } }, suppliers: { supplierId: { not: null } } };
  const where: Prisma.MigrationBatchWhereInput = !step ? {} : step === 'accounts' ? { kind: 'accounts' } : { OR: [{ kind: step }, { kind: 'bill', bills: { some: byHand[step] } }] };
  const [items, total] = await Promise.all([db().migrationBatch.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit }), db().migrationBatch.count({ where })]);
  const hand = items.filter((b) => b.kind === 'bill').map((b) => b.id);
  const bills = hand.length ? await db().openingBill.findMany({ where: { batchId: { in: hand } }, select: { batchId: true, customer: { select: { name: true } }, supplier: { select: { name: true } } } }) : [];
  const names = new Map(bills.map((b) => [b.batchId, b.customer?.name ?? b.supplier?.name]));
  res.json({ items: items.map((b) => ({ ...batchOut(b), partyName: names.get(b.id) ?? null })), total, page: p, limit });
});

openingRouter.post('/opening/batches/:id/undo', ...manage, async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }).strict(), req.body);
  const { batch, entries } = await undoBatch(await ctxFrom(req), idParam(req, 'id', 'File'), reason);
  await audit(req, { action: 'opening.undone', entity: 'opening', entityId: batch.id, summary: `Opening balances taken back (${batch.kind}, ${batch.rowCount} lines, ${entries} entries): ${reason}` });
  res.json(batchOut(batch));
});

// ---- the other balances

const reasonOf = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }).strict();

openingRouter.get('/opening/accounts', ...manage, async (_req, res) => {
  res.json(await openingAccounts());
});

const accountsSchema = z.object({
  accounts: z.array(z.object({ code: z.string().regex(/^\d{4,6}$/).optional(), /** A new account, such as a loan: its name, and whether it is something you own or owe. */ name: optStr(80), side: z.enum(['own', 'owe']).optional(), amountMinor: signedMinor }).strict()
    .refine((l) => Boolean(l.code) !== Boolean(l.name && l.name.length > 1 && l.side), 'Choose an account, or give a new one a name and a kind')).max(200),
  gstCredit: z.object(Object.fromEntries(HEADS.map((h) => [h, minor.default(0)])) as Record<(typeof HEADS)[number], z.ZodDefault<typeof minor>>).strict().optional(), branchId: uuid.optional(),
}).strict();

openingRouter.put('/opening/accounts', ...manage, async (req, res) => {
  const { batch, changed } = await saveAccounts(await ctxFrom(req), parse(accountsSchema, req.body));
  if (changed) await audit(req, { action: 'opening.accounts_saved', entity: 'opening', entityId: batch?.id, summary: batch ? `Opening balances of ${batch.rowCount} account(s) booked` : 'Opening balances of accounts taken back' });
  res.json(await openingAccounts());
});

openingRouter.post('/opening/gst-credit/confirm', ...manage, async (req, res) => {
  const { checkedOn } = parse(z.object({ checkedOn: day.refine((d) => d <= businessDay(), 'This day has not come yet') }).strict(), req.body);
  const { totalMinor } = await confirmCredit(await ctxFrom(req), checkedOn);
  await audit(req, { action: 'opening.gst_credit_confirmed', entity: 'opening', entityId: (await accountsBatch())?.id, summary: `GST credit from before the start, ${rupees(totalMinor)}, compared with the portal on ${checkedOn}` });
  res.json(await openingAccounts());
});
openingRouter.post('/opening/gst-credit/unconfirm', ...manage, async (req, res) => {
  const { reason } = parse(reasonOf, req.body);
  await unconfirmCredit(await ctxFrom(req), reason);
  await audit(req, { action: 'opening.gst_credit_unconfirmed', entity: 'opening', entityId: (await accountsBatch())?.id, summary: `Confirmation of the old GST credit taken back: ${reason}` });
  res.json(await openingAccounts());
});

// ---- comparison and end

const totalsSchema = z.object({
  customersMinor: signedMinor.optional(), customerAdvancesMinor: minor.optional(), suppliersMinor: signedMinor.optional(), supplierAdvancesMinor: minor.optional(), stockMinor: signedMinor.optional(), netWorthMinor: signedMinor.optional(),
  accounts: z.record(z.string().regex(/^\d{4,6}$/), signedMinor).optional(),
}).strict();
const profitBeforeMinor = signedMinor.nullable().optional();

openingRouter.get('/opening/reconciliation', ...manage, async (req, res) => {
  const { setupId: _s, date: _d, ...capital } = await capitalState(await ctxFrom(req));
  res.json({ ...(await reconciliation()), capital });
});
openingRouter.put('/opening/reconciliation', ...manage, async (req, res) => {
  const input = parse(z.object({ totals: totalsSchema, profitBeforeMinor }).strict(), req.body);
  res.json(await saveTotals(input.totals as OldTotals, input.profitBeforeMinor));
});

openingRouter.post('/opening/finish', ...manage, async (req, res) => {
  const input = parse(z.object({ totals: totalsSchema, profitBeforeMinor, reason: optStr(1000) }).strict(), req.body);
  const ctx = await ctxFrom(req);
  const r = await finish(ctx, input as Parameters<typeof finish>[1]);
  await audit(req, { action: 'opening.finished', entity: 'opening', summary: `Moving in finished${r.different.length ? `, ${r.different.length} total(s) differ` : ''}${r.notCompared.length ? `, ${r.notCompared.length} not compared` : ''}${r.different.length || r.notCompared.length ? `: ${input.reason}` : ''}` });
  res.json(await openingState(ctx));
});
openingRouter.post('/opening/reopen', requireOwner('accounting.opening.manage'), requireAllBranches, async (req, res) => {
  const { reason } = parse(reasonOf, req.body);
  const ctx = await ctxFrom(req);
  await reopen(ctx, reason);
  await audit(req, { action: 'opening.reopened', entity: 'opening', summary: `Moving in opened again: ${reason}` });
  res.json(await openingState(ctx));
});

openingRouter.post('/opening/to-capital', ...manage, async (req, res) => {
  const { amountMinor } = parse(z.object({ amountMinor: signedMinor }).strict(), req.body);
  const je = await toCapital(await ctxFrom(req), amountMinor);
  await audit(req, { action: 'opening.moved_to_capital', entity: 'opening', summary: `Net worth at the start, ${rupees(amountMinor)}, moved to the owner's capital with ${je.number}` });
  res.status(201).json({ number: je.number, amountMinor });
});
