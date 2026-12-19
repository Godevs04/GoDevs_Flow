/**
 * Performance reviews. HR (`hrm.review.manage`) sets up a cycle — the period and a template of goals
 * and competencies — and assigns each employee a reviewer. The employee rates themselves (1–5 with
 * comments), the reviewer then rates and recommends an overall rating, and HR records the final one.
 *
 * Who sees a review: the employee (their own; the reviewer's part only once it is final), the assigned
 * reviewer (the self review only after it is submitted), and HR. Anyone else gets 404, like other
 * sensitive employee data.
 */
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { User } from '../../models';
import { PerformanceReview, ReviewCycle } from '../../models/hr';
import { Employee } from '../../models/industry';
import { can, DAY } from './hr-common';

export const reviewsRouter = Router();

type Review = NonNullable<Awaited<ReturnType<typeof loadRaw>>>;
const loadRaw = (id: Types.ObjectId) => PerformanceReview.findById(id).lean();

function roleIn(req: Request, r: Pick<Review, 'employeeUserId' | 'reviewerUserId'>) {
  const me = String(req.auth!.userId);
  return { hr: can(req, 'hrm.review.manage'), employee: String(r.employeeUserId ?? '') === me, reviewer: String(r.reviewerUserId) === me };
}

/** What each viewer may read of a review. */
function view(req: Request, r: Review) {
  const who = roleIn(req, r);
  if (who.hr) return { ...r, viewer: who };
  const out: Record<string, unknown> = { ...r, viewer: who };
  if (who.employee && !who.reviewer && r.status !== 'completed') {
    delete out.manager;
    delete out.finalRating;
    delete out.finalComment;
  }
  if (who.reviewer && !who.employee && !r.self?.submittedAt) delete out.self;
  return out;
}

async function loadVisible(req: Request) {
  const r = await loadRaw(idParam(req, 'id', 'Review'));
  if (!r) throw notFound('Review');
  const who = roleIn(req, r);
  if (!who.hr && !who.employee && !who.reviewer) throw notFound('Review');
  return { r, who };
}

const itemSchema = z.object({ title: z.string().trim().min(2).max(120), kind: z.enum(['goal', 'competency']), description: optStr(400), weight: z.number().int().min(0).max(100).optional() });
const cycleSchema = z.object({
  name: z.string().trim().min(3).max(80),
  periodFrom: z.string().regex(DAY), periodTo: z.string().regex(DAY),
  selfDue: z.string().regex(DAY).optional(), managerDue: z.string().regex(DAY).optional(),
  items: z.array(itemSchema).min(1, 'Add at least one goal or competency').max(30),
});

function withKeys(items: z.infer<typeof itemSchema>[]) {
  let g = 0, c = 0;
  return items.map((i) => ({ ...i, key: i.kind === 'goal' ? `g${++g}` : `c${++c}` }));
}

reviewsRouter.get('/reviews/cycles', requirePermission('hrm.review.manage'), async (_req, res) => {
  const cycles = await ReviewCycle.find({}).sort({ periodTo: -1 }).limit(50).lean();
  const counts = await PerformanceReview.aggregate<{ _id: { c: Types.ObjectId; s: string }; n: number }>([{ $group: { _id: { c: '$cycleId', s: '$status' }, n: { $sum: 1 } } }]);
  res.json({ items: cycles.map((c) => ({ ...c, counts: Object.fromEntries(counts.filter((x) => String(x._id.c) === String(c._id)).map((x) => [x._id.s, x.n])) })) });
});

reviewsRouter.post('/reviews/cycles', requirePermission('hrm.review.manage'), async (req, res) => {
  const input = parse(cycleSchema, req.body);
  if (input.periodTo < input.periodFrom) throw new AppError('VALIDATION_FAILED', 'The period ends before it starts', { fields: { periodTo: 'Before start' } });
  try {
    const [c] = await ReviewCycle.create([{ ...input, items: withKeys(input.items), createdBy: req.auth!.userId }]);
    await audit(req, { action: 'review_cycle.created', entity: 'reviewCycle', entityId: c!._id, summary: `Review cycle ${input.name} created (${input.items.length} items)` });
    res.status(201).json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A cycle with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

reviewsRouter.put('/reviews/cycles/:id', requirePermission('hrm.review.manage'), async (req, res) => {
  const input = parse(cycleSchema, req.body);
  const c = await ReviewCycle.findOneAndUpdate({ _id: idParam(req, 'id', 'Cycle'), status: 'draft' }, { $set: { ...input, items: withKeys(input.items) } }, { returnDocument: 'after' }).lean();
  if (!c) throw new AppError('INVALID_STATE', 'Only a cycle that has not started can be changed');
  res.json(c);
});

/** People HR can assign: current employees and the active logins that can act as reviewers. */
reviewsRouter.get('/reviews/assignable', requirePermission('hrm.review.manage'), async (req, res) => {
  const cycleId = typeof req.query.cycleId === 'string' && Types.ObjectId.isValid(req.query.cycleId) ? new Types.ObjectId(req.query.cycleId) : null;
  const [employees, users, assigned] = await Promise.all([
    Employee.find({ status: { $ne: 'exited' } }, { name: 1, code: 1, designation: 1, department: 1, userId: 1 }).sort({ name: 1 }).limit(1000).lean(),
    User.find({ status: 'active' }, { name: 1, email: 1 }).sort({ name: 1 }).limit(1000).lean(),
    cycleId ? PerformanceReview.find({ cycleId }, { employeeId: 1, reviewerName: 1 }).lean() : [],
  ]);
  res.json({ employees, users: users.map((u) => ({ _id: u._id, name: u.name, email: u.email })), assigned: assigned.map((a) => ({ employeeId: a.employeeId, reviewerName: a.reviewerName })) });
});

/** Assigns reviewers and opens the reviews; the first assignment starts the cycle. */
reviewsRouter.post('/reviews/cycles/:id/assign', requirePermission('hrm.review.manage'), async (req, res) => {
  const { assignments } = parse(z.object({ assignments: z.array(z.object({ employeeId: objectId, reviewerUserId: objectId })).min(1).max(500) }), req.body);
  const cycle = await ReviewCycle.findById(idParam(req, 'id', 'Cycle')).lean();
  if (!cycle) throw notFound('Cycle');
  if (cycle.status === 'closed') throw new AppError('INVALID_STATE', 'This cycle is closed');
  const emps = new Map((await Employee.find({ _id: { $in: assignments.map((a) => a.employeeId) }, status: { $ne: 'exited' } }, { name: 1, code: 1, designation: 1, department: 1, userId: 1 }).lean()).map((e) => [String(e._id), e]));
  const users = new Map((await User.find({ _id: { $in: assignments.map((a) => a.reviewerUserId) }, status: 'active' }, { name: 1 }).lean()).map((u) => [String(u._id), u]));
  const docs = [];
  for (const a of assignments) {
    const e = emps.get(a.employeeId);
    const u = users.get(a.reviewerUserId);
    if (!e) throw new AppError('VALIDATION_FAILED', 'One of the employees was not found or has left', { fields: { employeeId: a.employeeId } });
    if (!u) throw new AppError('VALIDATION_FAILED', `Choose an active user as ${e.name}'s reviewer`, { fields: { reviewerUserId: a.reviewerUserId } });
    if (e.userId && String(e.userId) === a.reviewerUserId) throw new AppError('VALIDATION_FAILED', `${e.name} cannot review themselves`);
    docs.push({ cycleId: cycle._id, cycleName: cycle.name, employeeId: e._id, employeeName: e.name, employeeCode: e.code, designation: e.designation, department: e.department, employeeUserId: e.userId ?? undefined, reviewerUserId: u._id, reviewerName: u.name, status: e.userId ? 'self_review' : 'manager_review' });
  }
  const existing = new Set((await PerformanceReview.find({ cycleId: cycle._id, employeeId: { $in: docs.map((d) => d.employeeId) } }, { employeeId: 1 }).lean()).map((r) => String(r.employeeId)));
  const fresh = docs.filter((d) => !existing.has(String(d.employeeId)));
  if (fresh.length) await PerformanceReview.insertMany(fresh);
  if (cycle.status === 'draft') await ReviewCycle.updateOne({ _id: cycle._id }, { $set: { status: 'active', launchedAt: new Date() } });
  await audit(req, { action: 'review_cycle.assigned', entity: 'reviewCycle', entityId: cycle._id, summary: `${cycle.name}: ${fresh.length} review(s) opened${existing.size ? `, ${existing.size} already open` : ''}` });
  res.json({ created: fresh.length, skipped: existing.size });
});

reviewsRouter.post('/reviews/cycles/:id/close', requirePermission('hrm.review.manage'), async (req, res) => {
  const c = await ReviewCycle.findOneAndUpdate({ _id: idParam(req, 'id', 'Cycle'), status: 'active' }, { $set: { status: 'closed', closedAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!c) throw new AppError('INVALID_STATE', 'Only an active cycle can be closed');
  const open = await PerformanceReview.countDocuments({ cycleId: c._id, status: { $ne: 'completed' } });
  await audit(req, { action: 'review_cycle.closed', entity: 'reviewCycle', entityId: c._id, summary: `${c.name} closed${open ? ` with ${open} review(s) unfinished` : ''}` });
  res.json(c);
});

/** Reviews the caller may see: own, assigned, or (HR) all. */
reviewsRouter.get('/reviews', requirePermission('hrm.review.view'), async (req, res) => {
  const me = req.auth!.userId;
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'mine';
  const filter: Record<string, unknown> = {};
  if (scope === 'all' && can(req, 'hrm.review.manage')) {
    /* everyone */
  } else if (scope === 'team') filter.reviewerUserId = me;
  else filter.employeeUserId = me;
  if (typeof req.query.cycleId === 'string' && Types.ObjectId.isValid(req.query.cycleId)) filter.cycleId = new Types.ObjectId(req.query.cycleId);
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await PerformanceReview.find(filter).sort({ updatedAt: -1 }).limit(500).lean();
  const [mine, team] = await Promise.all([PerformanceReview.countDocuments({ employeeUserId: me }), PerformanceReview.countDocuments({ reviewerUserId: me, status: 'manager_review' })]);
  res.json({ items: items.map((r) => view(req, r)), counts: { mine, teamPending: team }, canManage: can(req, 'hrm.review.manage') });
});

reviewsRouter.get('/reviews/:id', requirePermission('hrm.review.view'), async (req, res) => {
  const { r } = await loadVisible(req);
  const cycle = await ReviewCycle.findById(r.cycleId).lean();
  res.json({ review: view(req, r), cycle });
});

const ratingsSchema = z.array(z.object({ key: z.string().max(10), rating: z.number().int().min(1, 'Rate 1 to 5').max(5, 'Rate 1 to 5').nullable().optional(), comment: optStr(1000) })).max(30);

async function activeCycle(r: Review) {
  const c = await ReviewCycle.findById(r.cycleId).lean();
  if (!c || c.status !== 'active') throw new AppError('INVALID_STATE', 'This review cycle is closed');
  return c;
}

function checkRatings(cycle: { items: { key: string }[] }, ratings: z.infer<typeof ratingsSchema>, submit: boolean) {
  const keys = new Set(cycle.items.map((i) => i.key));
  for (const x of ratings) if (!keys.has(x.key)) throw new AppError('VALIDATION_FAILED', 'Unknown review item');
  if (submit) {
    const missing = cycle.items.filter((i) => !ratings.some((x) => x.key === i.key && x.rating));
    if (missing.length) throw new AppError('VALIDATION_FAILED', `Rate every item before submitting (${missing.length} left)`, { fields: Object.fromEntries(missing.map((m) => [`ratings.${m.key}`, 'Rate 1 to 5'])) });
  }
  return ratings.map((x) => ({ key: x.key, rating: x.rating ?? undefined, comment: x.comment }));
}

reviewsRouter.put('/reviews/:id/self', requirePermission('hrm.review.view'), async (req, res) => {
  const input = parse(z.object({ ratings: ratingsSchema, summary: optStr(2000), submit: z.boolean().default(false) }), req.body);
  const { r, who } = await loadVisible(req);
  if (!who.employee) throw new AppError('FORBIDDEN', 'Only the employee writes their self review');
  if (r.status !== 'self_review') throw new AppError('INVALID_STATE', 'The self review has already been submitted');
  const cycle = await activeCycle(r);
  const ratings = checkRatings(cycle, input.ratings, input.submit);
  const set: Record<string, unknown> = { 'self.ratings': ratings, 'self.summary': input.summary, 'self.savedAt': new Date() };
  if (input.submit) Object.assign(set, { 'self.submittedAt': new Date(), status: 'manager_review' });
  const out = await PerformanceReview.findOneAndUpdate({ _id: r._id, status: 'self_review' }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'This review changed just now; reload');
  if (input.submit) await audit(req, { action: 'review.self_submitted', entity: 'performanceReview', entityId: r._id, summary: `${r.employeeName} submitted the self review for ${r.cycleName}` });
  res.json(view(req, out));
});

reviewsRouter.put('/reviews/:id/manager', requirePermission('hrm.review.view'), async (req, res) => {
  const input = parse(z.object({ ratings: ratingsSchema, summary: optStr(2000), overallRating: z.number().int().min(1).max(5).nullable().optional(), submit: z.boolean().default(false) }), req.body);
  const { r, who } = await loadVisible(req);
  if (!who.reviewer) throw new AppError('FORBIDDEN', 'Only the assigned reviewer writes this part');
  if (r.status === 'self_review') throw new AppError('INVALID_STATE', `Wait for ${r.employeeName} to submit the self review`);
  if (r.status !== 'manager_review') throw new AppError('INVALID_STATE', 'The reviewer’s part has already been submitted');
  const cycle = await activeCycle(r);
  const ratings = checkRatings(cycle, input.ratings, input.submit);
  if (input.submit && !input.overallRating) throw new AppError('VALIDATION_FAILED', 'Give an overall rating', { fields: { overallRating: 'Required' } });
  const set: Record<string, unknown> = { 'manager.ratings': ratings, 'manager.summary': input.summary, 'manager.overallRating': input.overallRating ?? undefined, 'manager.savedAt': new Date() };
  if (input.submit) Object.assign(set, { 'manager.submittedAt': new Date(), status: 'hr_review' });
  const out = await PerformanceReview.findOneAndUpdate({ _id: r._id, status: 'manager_review' }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'This review changed just now; reload');
  if (input.submit) await audit(req, { action: 'review.manager_submitted', entity: 'performanceReview', entityId: r._id, summary: `${req.auth!.userName} reviewed ${r.employeeName} for ${r.cycleName}` });
  res.json(view(req, out));
});

reviewsRouter.post('/reviews/:id/finalize', requirePermission('hrm.review.manage'), async (req, res) => {
  const input = parse(z.object({ finalRating: z.number().int().min(1, 'Rate 1 to 5').max(5, 'Rate 1 to 5'), finalComment: optStr(2000) }), req.body);
  const { r } = await loadVisible(req);
  if (r.status !== 'hr_review') throw new AppError('INVALID_STATE', r.status === 'completed' ? 'This review is already final' : 'The reviewer has not submitted yet');
  await activeCycle(r);
  if (String(r.employeeUserId ?? '') === String(req.auth!.userId)) throw new AppError('FORBIDDEN', 'You cannot finalise your own review');
  const out = await PerformanceReview.findOneAndUpdate({ _id: r._id, status: 'hr_review' }, { $set: { status: 'completed', finalRating: input.finalRating, finalComment: input.finalComment, finalizedBy: req.auth!.userId, finalizedByName: req.auth!.userName, finalizedAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'This review changed just now; reload');
  await audit(req, { action: 'review.finalized', entity: 'performanceReview', entityId: r._id, summary: `${r.employeeName}: final rating ${input.finalRating}/5 for ${r.cycleName}` });
  res.json(view(req, out));
});
