import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { page } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, optDay, optStr, rate, uuid } from '../../lib/z';
import { requireAllBranches, requirePermission } from '../../middleware/auth';
import { checkImport, REASONS, sampleSheet, saveImport } from './party-import';
import { addBill, batchOut, findBatchByKey, openingState, setStartDate, undoBatch } from './opening.service';

export const openingRouter = Router();
/** Opening balances concern the whole business. */
const manage = [requirePermission('accounting.opening.manage'), requireAllBranches] as const;
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const day = optDay.refine((v) => Boolean(v), 'Enter a date').transform((v) => v!);

openingRouter.get('/opening', ...manage, async (_req, res) => {
  res.json(await openingState());
});

openingRouter.put('/opening', ...manage, async (req, res) => {
  const { startDate } = parse(z.object({ startDate: day }).strict(), req.body);
  const before = await db().openingSetup.findFirst({ select: { startDate: true } });
  await setStartDate(await ctxFrom(req), startDate);
  const was = before?.startDate.toISOString().slice(0, 10);
  if (was !== startDate) await audit(req, { action: 'opening.start_date', entity: 'opening', summary: `Start date for moving in: ${startDate}${was ? ` (was ${was})` : ''}` });
  res.json(await openingState());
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
  openingRouter.get(`/opening/sample/${path}`, ...manage, (_req, res) => {
    res.type('text/csv').attachment(`${path}-sample.csv`).send(sampleSheet(who));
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
  const [items, total] = await Promise.all([db().migrationBatch.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit }), db().migrationBatch.count()]);
  res.json({ items: items.map(batchOut), total, page: p, limit });
});

openingRouter.post('/opening/batches/:id/undo', ...manage, async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }).strict(), req.body);
  const { batch, entries } = await undoBatch(await ctxFrom(req), idParam(req, 'id', 'File'), reason);
  await audit(req, { action: 'opening.undone', entity: 'opening', entityId: batch.id, summary: `Opening balances taken back (${batch.kind}, ${batch.rowCount} lines, ${entries} entries): ${reason}` });
  res.json(batchOut(batch));
});
