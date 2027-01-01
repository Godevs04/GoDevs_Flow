import { GST_RULE_KEYS, indiaDay, type GstRuleKey } from '@godevsflow/shared/billing';
import { Router } from 'express';
import { z } from 'zod';
import { db, inTransaction } from '../../db/client';
import { platformAudit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { loadGstRules } from '../../lib/gst-rules';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { requirePlatformRole } from '../../middleware/auth';

/**
 * The GST rules of the program. Everybody in the console may read them. A rule is proposed first and does nothing. Approving it needs
 * the notification or Act with its number, and is on record with the name. An approved rule is never edited: a newer one follows it.
 */
export const gstRulesRouter = Router();

const admins = requirePlatformRole('super_admin');
const rate = z.number().int().min(0).max(10_000);
const limit = z.number().int().min(100).max(1_000_000_000);
const VALUES = {
  rates: z.array(rate).min(2).max(20).refine((v) => v.includes(0), '0% must be one of the rates').transform((v) => [...new Set(v)].sort((a, b) => a - b)),
  by_price: z.object({ rate, upToMinor: limit, above: rate }).strict().refine((v) => v.above > v.rate, { message: 'The rate above the limit must be the higher one', path: ['above'] }),
  hotel_rooms: z.array(z.object({ upToMinor: limit.nullable(), taxRate: rate }).strict()).min(1).max(8)
    .refine((v) => v.every((x, i) => (i === v.length - 1 ? x.upToMinor === null : x.upToMinor !== null && (i === 0 || x.upToMinor > v[i - 1]!.upToMinor!))), 'Limits must rise, and the last line has none'),
  usual: z.object({ rate }).strict(),
  beauty: z.object({ rate }).strict(),
} satisfies Record<GstRuleKey, z.ZodType>;

const dayText = z.iso.date();
const day = (d: Date) => d.toISOString().slice(0, 10);
const instrument = z.string().trim().min(5, 'Enter the notification or Act with its number').max(200).regex(/\d/, 'Enter the notification or Act with its number');

gstRulesRouter.get('/gst-rules', async (_req, res) => {
  const rows = await db().gstRule.findMany({ orderBy: [{ key: 'asc' }, { from: 'desc' }, { createdAt: 'desc' }] });
  const today = indiaDay();
  const counts = rows.filter((r) => r.approvedAt && !r.withdrawnAt);
  res.json({
    today,
    items: rows.map((r) => {
      const from = day(r.from);
      const next = counts.filter((x) => x.key === r.key && x.from > r.from).at(-1);
      const state = r.withdrawnAt ? 'withdrawn' : !r.approvedAt ? 'proposed' : from > today ? 'approved' : next && day(next.from) <= today ? 'ended' : 'effective';
      return { ...r, from, until: next && r.approvedAt && !r.withdrawnAt ? day(new Date(next.from.getTime() - 86_400_000)) : null, state };
    }),
  });
});

gstRulesRouter.post('/gst-rules', admins, async (req, res) => {
  const { key, ...input } = parse(z.object({ key: z.enum(GST_RULE_KEYS), from: dayText, value: z.unknown(), note: z.string().trim().max(500).optional() }), req.body);
  const value = parse(z.object({ value: VALUES[key] as z.ZodType }), { value: input.value }).value as object;
  const r = await db().gstRule.create({ data: { key, from: new Date(input.from), value, note: input.note || null, proposedBy: req.platform!.name } });
  await platformAudit(req, { action: 'gst_rule.proposed', entity: 'gstRule', entityId: r.id, summary: `GST rule "${key}" proposed from ${input.from}`, changes: { value: { from: null, to: value } } });
  res.status(201).json({ ...r, from: input.from });
});

gstRulesRouter.post('/gst-rules/:id/approve', admins, async (req, res) => {
  const id = idParam(req, 'id', 'GST rule');
  const input = parse(z.object({ instrument, from: dayText }), req.body);
  const r = await inTransaction(async (tx) => {
    const rule = await tx.gstRule.findUnique({ where: { id } });
    if (!rule) throw notFound('GST rule');
    if (rule.approvedAt) throw new AppError('INVALID_STATE', 'This rule is already approved');
    const last = await tx.gstRule.findFirst({ where: { key: rule.key, approvedAt: { not: null }, withdrawnAt: null }, orderBy: { from: 'desc' } });
    if (last && day(last.from) >= input.from) throw new AppError('VALIDATION_FAILED', `The rule before it counts from ${day(last.from)}. This one must begin later.`, { fields: { from: 'Must be later' } });
    const done = await tx.gstRule.updateMany({ where: { id, approvedAt: null }, data: { from: new Date(input.from), instrument: input.instrument, approvedAt: new Date(), approvedBy: req.platform!.name } });
    if (done.count !== 1) throw conflict('Somebody else approved this rule just now');
    await platformAudit(req, { action: 'gst_rule.approved', entity: 'gstRule', entityId: id, summary: `GST rule "${rule.key}" approved from ${input.from}: ${input.instrument}` });
    return rule;
  }).catch((e: unknown) => { throw isDuplicateKey(e) ? conflict('There is already an approved rule for this day') : e; });
  await loadGstRules();
  res.json({ ok: true, id: r.id });
});

gstRulesRouter.post('/gst-rules/:id/withdraw', admins, async (req, res) => {
  const id = idParam(req, 'id', 'GST rule');
  const rule = await db().gstRule.findUnique({ where: { id } });
  if (!rule) throw notFound('GST rule');
  if (rule.approvedAt && day(rule.from) <= indiaDay()) throw new AppError('INVALID_STATE', 'This rule already counts, and bills may rest on it. Propose a newer rule instead.');
  // A proposal never did anything, so it may go. An approved rule stays on record as taken back.
  if (!rule.approvedAt) await db().gstRule.deleteMany({ where: { id, approvedAt: null } });
  else await db().gstRule.updateMany({ where: { id, withdrawnAt: null }, data: { withdrawnAt: new Date(), withdrawnBy: req.platform!.name } });
  await platformAudit(req, { action: 'gst_rule.withdrawn', entity: 'gstRule', entityId: id, summary: `GST rule "${rule.key}" from ${day(rule.from)} taken back` });
  await loadGstRules();
  res.json({ ok: true });
});
