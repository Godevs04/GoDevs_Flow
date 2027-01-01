/** GST credit on purchases: the list of what waits, GSTR-2B, claiming and giving back. */
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { branchScope, page, searchText, uid } from '../../lib/list';
import { idemKey } from '../../lib/once';
import { minor, uuid } from '../../lib/z';
import { requireAllBranches, requirePermission } from '../../middleware/auth';
import { claimAgain, claimCredits, creditDetail, CREDIT_LISTS, creditList, giveBackCredit, loseCredit, unclaimCredit } from './gst-credit.service';
import { saveStatement, statementDocuments, statements } from './gst-statement.service';

export const gstCreditRouter = Router();
const view = requirePermission('accounting.gst.view');
const manage = requirePermission('accounting.gst.manage');
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Choose a month');
const reasonText = z.string().trim().min(3, 'Write a short reason').max(300);

/** Credits of other branches do not exist for this person. */
async function mine(req: Request, id: string) {
  const c = await db().gstCredit.findFirst({ where: { id, ...branchScope({ auth: req.auth, query: {} }) }, select: { id: true } });
  if (!c) throw notFound('GST credit');
  return c.id;
}

gstCreditRouter.get('/gst-credits', view, async (req, res) => {
  const list = z.enum(CREDIT_LISTS).catch('waiting').parse(req.query.list);
  const p = page(req);
  const r = await creditList({ list, scope: branchScope(req), receiptId: uid(req.query.receiptId), search: searchText(req), onlyFound: req.query.found === '1' }, p);
  res.json({ ...r, page: p.page, limit: p.limit });
});

gstCreditRouter.get('/gst-credits/:id', view, async (req, res) => {
  res.json(await creditDetail(await mine(req, idParam(req, 'id', 'GST credit'))));
});

const claimSchema = z.object({
  /** With each the amount the person saw. If it is another one by now, nothing is claimed. */
  items: z.array(z.object({ creditId: uuid, amountMinor: minor.refine((v) => v > 0, 'Nothing to claim') }).strict()).min(1, 'Choose at least one purchase').max(200, 'Claim at most 200 purchases at a time'),
  returnMonth: month, received: z.boolean(), forBusiness: z.boolean(), seenOnPortal: z.boolean().default(false),
}).strict();
gstCreditRouter.post('/gst-credits/claim', manage, async (req, res) => {
  const input = parse(claimSchema, req.body);
  for (const i of input.items) await mine(req, i.creditId);
  const r = await claimCredits(await ctxFrom(req), { ...input, idempotencyKey: idemKey(req) });
  if (!r.replayed) await audit(req, { action: 'gst_credit.claimed', entity: 'gst_credit', entityId: input.items[0]!.creditId, summary: `GST of ${r.count} purchase${r.count === 1 ? '' : 's'} claimed for ${input.returnMonth}: ${rupees(r.totalMinor)}${input.seenOnPortal ? ' (seen on the portal)' : ''}` });
  res.status(201).json({ count: r.count, totalMinor: r.totalMinor, returnMonth: input.returnMonth });
});

gstCreditRouter.post('/gst-credits/:id/unclaim', manage, async (req, res) => {
  const id = await mine(req, idParam(req, 'id', 'GST credit'));
  const { entryId, reason } = parse(z.object({ entryId: uuid, reason: reasonText }).strict(), req.body);
  const r = await unclaimCredit(await ctxFrom(req), { creditId: id, entryId, reason });
  await audit(req, { action: 'gst_credit.unclaimed', entity: 'gst_credit', entityId: id, summary: `Claim of ${rupees(r.totalMinor)} for ${r.returnMonth} taken back: ${reason}` });
  res.json(await creditDetail(id));
});
gstCreditRouter.post('/gst-credits/:id/give-back', manage, async (req, res) => {
  const id = await mine(req, idParam(req, 'id', 'GST credit'));
  const { returnMonth } = parse(z.object({ returnMonth: month }).strict(), req.body);
  const r = await giveBackCredit(await ctxFrom(req), { creditId: id, returnMonth });
  await audit(req, { action: 'gst_credit.given_back', entity: 'gst_credit', entityId: id, summary: `GST given back for ${returnMonth}, not paid for 180 days: ${rupees(r.totalMinor)}` });
  res.json(await creditDetail(id));
});
gstCreditRouter.post('/gst-credits/:id/claim-again', manage, async (req, res) => {
  const id = await mine(req, idParam(req, 'id', 'GST credit'));
  const { returnMonth } = parse(z.object({ returnMonth: month }).strict(), req.body);
  const r = await claimAgain(await ctxFrom(req), { creditId: id, returnMonth });
  await audit(req, { action: 'gst_credit.claimed_again', entity: 'gst_credit', entityId: id, summary: `GST claimed again for ${returnMonth} after payment: ${rupees(r.totalMinor)}` });
  res.json(await creditDetail(id));
});
gstCreditRouter.post('/gst-credits/:id/lose', manage, async (req, res) => {
  const id = await mine(req, idParam(req, 'id', 'GST credit'));
  const input = parse(z.object({ why: z.enum(['late', 'goods']), reason: reasonText.optional() }).strict(), req.body);
  const r = await loseCredit(await ctxFrom(req), { creditId: id, ...input });
  await audit(req, { action: 'gst_credit.lost', entity: 'gst_credit', entityId: id, summary: `GST that cannot be claimed, now a cost: ${rupees(r.totalMinor)} (${input.why === 'late' ? 'last day passed' : input.reason})` });
  res.json(await creditDetail(id));
});

// ---- GSTR-2B. It lists the purchases of every branch under a GSTIN, so it is for people who see all of them.

/** The file as it is. Read only after the right was checked, so that nobody else can send big ones. */
const MAX_FILE = 10 * 1024 * 1024;
const fileText = (req: Request, res: Response, next: NextFunction) =>
  express.text({ type: () => true, limit: MAX_FILE })(req, res, (err?: unknown) => {
    if (!err) return next();
    next((err as { type?: string }).type === 'entity.too.large' ? new AppError('VALIDATION_FAILED', 'The file is larger than 10 MB. Download GSTR-2B from the portal in parts.', { fields: { file: 'Too large' } }) : err);
  });
gstCreditRouter.post('/gst-statements', manage, requireAllBranches, fileText, async (req, res) => {
  // The general parser has taken it already, with its own limit.
  if (req.is('application/json')) throw new AppError('VALIDATION_FAILED', 'Send the file as plain text', { fields: { file: 'Plain text' } });
  if (typeof req.body !== 'string' || !req.body.trim()) throw new AppError('VALIDATION_FAILED', 'The file is empty', { fields: { file: 'Empty' } });
  const r = await saveStatement(await ctxFrom(req), req.body);
  // How many, never whose.
  if (r.outcome !== 'same') await audit(req, { action: 'gst_statement.read', entity: 'gst_statement', entityId: r.id, summary: `GSTR-2B for ${r.month} read (${r.gstin}): ${r.added} bills and notes${r.outcome === 'replaced' ? ', in place of the one before' : r.outcome === 'part' ? ', a further part' : ''}` });
  res.status(r.outcome === 'same' ? 200 : 201).json(r);
});
gstCreditRouter.get('/gst-statements', view, requireAllBranches, async (_req, res) => {
  res.json({ items: await statements() });
});
gstCreditRouter.get('/gst-statements/:id/documents', view, requireAllBranches, async (req, res) => {
  const p = page(req);
  const show = z.enum(['unknown', 'unavailable', 'notes']).catch('unknown').parse(req.query.show);
  res.json({ ...(await statementDocuments(idParam(req, 'id', 'GSTR-2B'), show, p)), page: p.page, limit: p.limit });
});
