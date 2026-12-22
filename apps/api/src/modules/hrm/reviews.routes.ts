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
import { z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { uid } from '../../lib/list';
import { objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { can, DAY } from './hr-common';
import { CYCLE_INCLUDE, cycleOut, day, REVIEW_INCLUDE, reviewOut, type ReviewOut } from './hr-out';

export const reviewsRouter = Router();

const REVIEW_STATUSES = ['self_review', 'manager_review', 'hr_review', 'completed'] as const;

async function loadRaw(id: string) {
  const r = await db().performanceReview.findUnique({ where: { id }, include: REVIEW_INCLUDE });
  return r ? reviewOut(r) : null;
}

function roleIn(req: Request, r: Pick<ReviewOut, 'employeeUserId' | 'reviewerUserId'>) {
  const me = req.auth!.userId;
  return { hr: can(req, 'hrm.review.manage'), employee: (r.employeeUserId ?? '') === me, reviewer: r.reviewerUserId === me };
}

/** What each viewer may read of a review. */
function view(req: Request, r: ReviewOut) {
  const who = roleIn(req, r);
  if (who.hr) return { ...r, viewer: who };
  const out: Record<string, unknown> = { ...r, viewer: who };
  if (who.employee && !who.reviewer && r.status !== 'completed') {
    delete out.manager;
    delete out.finalRating;
    delete out.finalComment;
  }
  if (who.reviewer && !who.employee && !r.self.submittedAt) delete out.self;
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
  return items.map((i, n) => ({ ...i, lineNo: n + 1, key: i.kind === 'goal' ? `g${++g}` : `c${++c}` }));
}

const cycleData = (input: z.infer<typeof cycleSchema>) => ({
  name: input.name, periodFrom: day(input.periodFrom), periodTo: day(input.periodTo),
  selfDue: input.selfDue ? day(input.selfDue) : null, managerDue: input.managerDue ? day(input.managerDue) : null,
});

reviewsRouter.get('/reviews/cycles', requirePermission('hrm.review.manage'), async (_req, res) => {
  const cycles = await db().reviewCycle.findMany({ orderBy: { periodTo: 'desc' }, take: 50, include: CYCLE_INCLUDE });
  const counts = await db().performanceReview.groupBy({ by: ['cycleId', 'status'], where: { cycleId: { in: cycles.map((c) => c.id) } }, _count: { _all: true } });
  res.json({ items: cycles.map((c) => ({ ...cycleOut(c), counts: Object.fromEntries(counts.filter((x) => x.cycleId === c.id).map((x) => [x.status, x._count._all])) })) });
});

reviewsRouter.post('/reviews/cycles', requirePermission('hrm.review.manage'), async (req, res) => {
  const input = parse(cycleSchema, req.body);
  if (input.periodTo < input.periodFrom) throw new AppError('VALIDATION_FAILED', 'The period ends before it starts', { fields: { periodTo: 'Before start' } });
  try {
    const c = await inTransaction(async (tx) => {
      const row = await tx.reviewCycle.create({ data: { ...cycleData(input), createdBy: req.auth!.userId, items: { create: withKeys(input.items) } }, include: CYCLE_INCLUDE });
      await audit(req, { action: 'review_cycle.created', entity: 'reviewCycle', entityId: row.id, summary: `Review cycle ${input.name} created (${input.items.length} items)` });
      return row;
    });
    res.status(201).json(cycleOut(c));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A cycle with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

reviewsRouter.put('/reviews/cycles/:id', requirePermission('hrm.review.manage'), async (req, res) => {
  const input = parse(cycleSchema, req.body);
  const id = idParam(req, 'id', 'Cycle');
  try {
    const c = await inTransaction(async (tx) => {
      const r = await tx.reviewCycle.updateMany({ where: { id, status: 'draft' }, data: cycleData(input) });
      if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only a cycle that has not started can be changed');
      await tx.reviewCycleItem.deleteMany({ where: { cycleId: id } });
      await tx.reviewCycleItem.createMany({ data: withKeys(input.items).map((i) => ({ ...i, cycleId: id })) });
      return tx.reviewCycle.findUniqueOrThrow({ where: { id }, include: CYCLE_INCLUDE });
    });
    res.json(cycleOut(c));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A cycle with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

/** People HR can assign: current employees and the active logins that can act as reviewers. */
reviewsRouter.get('/reviews/assignable', requirePermission('hrm.review.manage'), async (req, res) => {
  const cycleId = uid(req.query.cycleId);
  const [employees, users, assigned] = await Promise.all([
    db().employee.findMany({ where: { status: { not: 'exited' } }, select: { id: true, name: true, code: true, designation: true, department: true, userId: true }, orderBy: { name: 'asc' }, take: 1000 }),
    db().user.findMany({ where: { status: 'active' }, select: { id: true, name: true, email: true }, orderBy: { name: 'asc' }, take: 1000 }),
    cycleId ? db().performanceReview.findMany({ where: { cycleId }, select: { employeeId: true, reviewerName: true } }) : [],
  ]);
  res.json({ employees, users, assigned });
});

/** Assigns reviewers and opens the reviews; the first assignment starts the cycle. */
reviewsRouter.post('/reviews/cycles/:id/assign', requirePermission('hrm.review.manage'), async (req, res) => {
  const { assignments } = parse(z.object({ assignments: z.array(z.object({ employeeId: objectId, reviewerUserId: objectId })).min(1).max(500) }), req.body);
  const cycle = await db().reviewCycle.findUnique({ where: { id: idParam(req, 'id', 'Cycle') } });
  if (!cycle) throw notFound('Cycle');
  if (cycle.status === 'closed') throw new AppError('INVALID_STATE', 'This cycle is closed');
  const emps = new Map((await db().employee.findMany({ where: { id: { in: assignments.map((a) => a.employeeId) }, status: { not: 'exited' } }, select: { id: true, name: true, code: true, designation: true, department: true, userId: true } })).map((e) => [e.id, e]));
  const users = new Map((await db().user.findMany({ where: { id: { in: assignments.map((a) => a.reviewerUserId) }, status: 'active' }, select: { id: true, name: true } })).map((u) => [u.id, u]));
  const docs: Prisma.PerformanceReviewCreateManyInput[] = [];
  for (const a of assignments) {
    const e = emps.get(a.employeeId);
    const u = users.get(a.reviewerUserId);
    if (!e) throw new AppError('VALIDATION_FAILED', 'One of the employees was not found or has left', { fields: { employeeId: a.employeeId } });
    if (!u) throw new AppError('VALIDATION_FAILED', `Choose an active user as ${e.name}'s reviewer`, { fields: { reviewerUserId: a.reviewerUserId } });
    if (e.userId && e.userId === a.reviewerUserId) throw new AppError('VALIDATION_FAILED', `${e.name} cannot review themselves`);
    docs.push({ cycleId: cycle.id, cycleName: cycle.name, employeeId: e.id, employeeName: e.name, employeeCode: e.code, designation: e.designation, department: e.department, employeeUserId: e.userId, reviewerUserId: u.id, reviewerName: u.name, status: e.userId ? 'self_review' : 'manager_review' });
  }
  const { created, skipped } = await inTransaction(async (tx) => {
    const existing = new Set((await tx.performanceReview.findMany({ where: { cycleId: cycle.id, employeeId: { in: docs.map((d) => d.employeeId) } }, select: { employeeId: true } })).map((r) => r.employeeId));
    const fresh = docs.filter((d, i) => !existing.has(d.employeeId) && docs.findIndex((x) => x.employeeId === d.employeeId) === i);
    if (fresh.length) await tx.performanceReview.createMany({ data: fresh });
    if (cycle.status === 'draft') await tx.reviewCycle.updateMany({ where: { id: cycle.id, status: 'draft' }, data: { status: 'active', launchedAt: new Date() } });
    await audit(req, { action: 'review_cycle.assigned', entity: 'reviewCycle', entityId: cycle.id, summary: `${cycle.name}: ${fresh.length} review(s) opened${existing.size ? `, ${existing.size} already open` : ''}` });
    return { created: fresh.length, skipped: existing.size };
  });
  res.json({ created, skipped });
});

reviewsRouter.post('/reviews/cycles/:id/close', requirePermission('hrm.review.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Cycle');
  const r = await db().reviewCycle.updateMany({ where: { id, status: 'active' }, data: { status: 'closed', closedAt: new Date() } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only an active cycle can be closed');
  const c = await db().reviewCycle.findUniqueOrThrow({ where: { id }, include: CYCLE_INCLUDE });
  const open = await db().performanceReview.count({ where: { cycleId: id, status: { not: 'completed' } } });
  await audit(req, { action: 'review_cycle.closed', entity: 'reviewCycle', entityId: id, summary: `${c.name} closed${open ? ` with ${open} review(s) unfinished` : ''}` });
  res.json(cycleOut(c));
});

/** Reviews the caller may see: own, assigned, or (HR) all. */
reviewsRouter.get('/reviews', requirePermission('hrm.review.view'), async (req, res) => {
  const me = req.auth!.userId;
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'mine';
  const where: Prisma.PerformanceReviewWhereInput = {};
  if (scope === 'all' && can(req, 'hrm.review.manage')) {
    /* everyone */
  } else if (scope === 'team') where.reviewerUserId = me;
  else where.employeeUserId = me;
  const cycleId = uid(req.query.cycleId);
  if (cycleId) where.cycleId = cycleId;
  const status = typeof req.query.status === 'string' ? req.query.status.split(',').filter((s): s is (typeof REVIEW_STATUSES)[number] => (REVIEW_STATUSES as readonly string[]).includes(s)) : [];
  if (status.length) where.status = { in: status };
  const items = await db().performanceReview.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 500, include: REVIEW_INCLUDE });
  const [mine, team] = await Promise.all([db().performanceReview.count({ where: { employeeUserId: me } }), db().performanceReview.count({ where: { reviewerUserId: me, status: 'manager_review' } })]);
  res.json({ items: items.map((r) => view(req, reviewOut(r))), counts: { mine, teamPending: team }, canManage: can(req, 'hrm.review.manage') });
});

reviewsRouter.get('/reviews/:id', requirePermission('hrm.review.view'), async (req, res) => {
  const { r } = await loadVisible(req);
  const cycle = await db().reviewCycle.findUnique({ where: { id: r.cycleId }, include: CYCLE_INCLUDE });
  res.json({ review: view(req, r), cycle: cycle ? cycleOut(cycle) : null });
});

const ratingsSchema = z.array(z.object({ key: z.string().max(10), rating: z.number().int().min(1, 'Rate 1 to 5').max(5, 'Rate 1 to 5').nullable().optional(), comment: optStr(1000) })).max(30);

async function activeCycle(r: ReviewOut) {
  const c = await db().reviewCycle.findUnique({ where: { id: r.cycleId }, include: CYCLE_INCLUDE });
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
  return ratings.map((x) => ({ key: x.key, rating: x.rating ?? null, comment: x.comment ?? null }));
}

/** Saves one part of a review (its ratings replace the earlier ones) while the review is still in `status`. */
async function savePart(id: string, part: 'self' | 'manager', status: 'self_review' | 'manager_review', ratings: ReturnType<typeof checkRatings>, data: Prisma.PerformanceReviewUncheckedUpdateManyInput) {
  return inTransaction(async (tx) => {
    const u = await tx.performanceReview.updateMany({ where: { id, status }, data });
    if (u.count !== 1) throw new AppError('CONFLICT', 'This review changed just now; reload');
    await tx.performanceRating.deleteMany({ where: { reviewId: id, part } });
    if (ratings.length) await tx.performanceRating.createMany({ data: ratings.map((r, i) => ({ ...r, reviewId: id, part, lineNo: i + 1 })) });
    return reviewOut(await tx.performanceReview.findUniqueOrThrow({ where: { id }, include: REVIEW_INCLUDE }));
  });
}

reviewsRouter.put('/reviews/:id/self', requirePermission('hrm.review.view'), async (req, res) => {
  const input = parse(z.object({ ratings: ratingsSchema, summary: optStr(2000), submit: z.boolean().default(false) }), req.body);
  const { r, who } = await loadVisible(req);
  if (!who.employee) throw new AppError('FORBIDDEN', 'Only the employee writes their self review');
  if (r.status !== 'self_review') throw new AppError('INVALID_STATE', 'The self review has already been submitted');
  const cycle = await activeCycle(r);
  const ratings = checkRatings(cycle, input.ratings, input.submit);
  const now = new Date();
  const out = await savePart(r.id, 'self', 'self_review', ratings, { selfSummary: input.summary ?? null, selfSavedAt: now, ...(input.submit ? { selfSubmittedAt: now, status: 'manager_review' } : {}) });
  if (input.submit) await audit(req, { action: 'review.self_submitted', entity: 'performanceReview', entityId: r.id, summary: `${r.employeeName} submitted the self review for ${r.cycleName}` });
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
  const now = new Date();
  const out = await savePart(r.id, 'manager', 'manager_review', ratings, { managerSummary: input.summary ?? null, managerOverallRating: input.overallRating ?? null, managerSavedAt: now, ...(input.submit ? { managerSubmittedAt: now, status: 'hr_review' } : {}) });
  if (input.submit) await audit(req, { action: 'review.manager_submitted', entity: 'performanceReview', entityId: r.id, summary: `${req.auth!.userName} reviewed ${r.employeeName} for ${r.cycleName}` });
  res.json(view(req, out));
});

reviewsRouter.post('/reviews/:id/finalize', requirePermission('hrm.review.manage'), async (req, res) => {
  const input = parse(z.object({ finalRating: z.number().int().min(1, 'Rate 1 to 5').max(5, 'Rate 1 to 5'), finalComment: optStr(2000) }), req.body);
  const { r } = await loadVisible(req);
  if (r.status !== 'hr_review') throw new AppError('INVALID_STATE', r.status === 'completed' ? 'This review is already final' : 'The reviewer has not submitted yet');
  await activeCycle(r);
  if ((r.employeeUserId ?? '') === req.auth!.userId) throw new AppError('FORBIDDEN', 'You cannot finalise your own review');
  const u = await db().performanceReview.updateMany({ where: { id: r.id, status: 'hr_review' }, data: { status: 'completed', finalRating: input.finalRating, finalComment: input.finalComment, finalizedBy: req.auth!.userId, finalizedByName: req.auth!.userName, finalizedAt: new Date() } });
  if (u.count !== 1) throw new AppError('CONFLICT', 'This review changed just now; reload');
  await audit(req, { action: 'review.finalized', entity: 'performanceReview', entityId: r.id, summary: `${r.employeeName}: final rating ${input.finalRating}/5 for ${r.cycleName}` });
  res.json(view(req, (await loadRaw(r.id))!));
});
