/**
 * Education pack: courses and fee structures, batches with capacity, admissions linked to a CRM
 * payer, fee plans (one-time or instalments), fee collection, concessions, dues ageing, and
 * per-session attendance.
 *
 * Fee collection bills through createSale: each collection is one GST invoice to the payer, fully
 * paid, with one line per instalment it settles. The course's service product carries the GST
 * position the institute chose (exempt, or taxable at the rate it set); fee amounts are
 * customer-facing, i.e. GST-inclusive when taxable. Instalments not yet collected are a plan and
 * are not booked as receivables; concessions therefore only lower the plan.
 */
import { Router, type Request } from 'express';
import { Types, type ClientSession } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Customer, Product, SalesInvoice } from '../../models/business';
import { CourseBatch, ClassSession, Course, Enrolment, Student } from '../../models/education';
import { Employee } from '../../models/industry';
import { loadPackSettings, savePackSettings } from '../projects/pack-settings';
import { createReturn, createSale, quoteSale } from '../sales/sales.service';

export const educationRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atNoon = (day: string) => new Date(`${day}T12:00:00`);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const rupees = (m: number) => `₹${(m / 100).toLocaleString('en-IN')}`;
/** Whole days between two YYYY-MM-DD local days. */
const daysBetween = (from: string, to: string) => Math.round((+atNoon(to) - +atNoon(from)) / 86_400_000);

// ---------------------------------------------------------------- settings

educationRouter.get('/education/settings', requirePermission('education.attendance.view'), async (_req, res) => {
  res.json({ attendanceEditDays: (await loadPackSettings()).attendanceEditDays });
});
educationRouter.patch('/education/settings', requirePermission('education.batch.manage'), async (req, res) => {
  res.json({ attendanceEditDays: (await savePackSettings(req, ['attendanceEditDays'])).attendanceEditDays });
});

// ---------------------------------------------------------------- courses

const planRow = z.object({ label: z.string().trim().min(1).max(60), dueAfterDays: z.number().int().min(0).max(1500), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero') });
const courseSchema = z.object({
  code: z.string().trim().min(2).max(16).regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only'),
  name: z.string().trim().min(2).max(120),
  description: optStr(500),
  durationMonths: z.number().int().min(1).max(120).optional(),
  feeMinor: minor.refine((v) => v > 0, 'Enter the course fee'),
  gst: z.object({ mode: z.enum(['exempt', 'taxable']), rate: rate.default(0), sac: optStr(10) }),
  plan: z.array(planRow).max(24).default([]),
});

function checkCourse(input: { feeMinor: number; gst: { mode: string; rate: number }; plan: { amountMinor: number }[] }) {
  if (input.gst.mode === 'taxable' && input.gst.rate <= 0) throw new AppError('VALIDATION_FAILED', 'Enter the GST rate for a taxable course', { fields: { 'gst.rate': 'Required for taxable courses' } });
  if (input.plan.length && input.plan.reduce((a, p) => a + p.amountMinor, 0) !== input.feeMinor) throw new AppError('VALIDATION_FAILED', 'Instalments must add up to the course fee', { fields: { plan: 'Does not add up to the fee' } });
}

/** Finds or creates the service product a course is invoiced on, and keeps its GST setting in step with the course. */
async function courseProduct(course: { _id: Types.ObjectId; code: string; name: string; feeMinor: number; gst?: { mode?: string | null; rate?: number | null; sac?: string | null } | null; productId?: Types.ObjectId | null }) {
  const taxRate = course.gst?.mode === 'taxable' ? (course.gst.rate ?? 0) : 0;
  const set = { name: `Course fee — ${course.name}`, kind: 'service', unit: 'nos', taxRate, priceIncludesTax: true, trackInventory: false, tracking: 'none', hsn: course.gst?.sac || undefined, salePriceMinor: course.feeMinor, status: 'active' };
  const sku = `EDU-${course.code.toUpperCase()}`;
  const existing = course.productId ? await Product.findById(course.productId, { _id: 1 }).lean() : await Product.findOne({ sku }, { _id: 1 }).lean();
  if (existing) {
    await Product.updateOne({ _id: existing._id }, { $set: set });
    if (!course.productId) await Course.updateOne({ _id: course._id }, { $set: { productId: existing._id } });
    return existing._id;
  }
  const [p] = await Product.create([{ ...set, sku }]);
  await Course.updateOne({ _id: course._id }, { $set: { productId: p!._id } });
  return p!._id;
}

educationRouter.get('/education/courses', requirePermission('education.batch.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...(req.query.all === 'true' ? {} : { status: 'active' }), ...search(req, ['name', 'code']) };
  const [items, strength] = await Promise.all([
    Course.find(filter).sort({ name: 1 }).lean(),
    Enrolment.aggregate([{ $match: { status: 'active' } }, { $group: { _id: '$courseId', n: { $sum: 1 } } }]),
  ]);
  const n = new Map(strength.map((s) => [String(s._id), s.n as number]));
  res.json({ items: items.map((c) => ({ ...c, activeStudents: n.get(String(c._id)) ?? 0 })) });
});

educationRouter.post('/education/courses', requirePermission('education.batch.manage'), async (req, res) => {
  const input = parse(courseSchema, req.body);
  checkCourse(input);
  try {
    const [created] = await Course.create([{ ...input, code: input.code.toUpperCase() }]);
    const c = (await Course.findById(created!._id).lean())!;
    await courseProduct(c);
    await audit(req, { action: 'course.created', entity: 'course', entityId: c._id, summary: `Course ${c.name} (${input.gst.mode === 'exempt' ? 'GST exempt' : `GST ${input.gst.rate / 100}%`})` });
    res.status(201).json(await Course.findById(c._id).lean());
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another course has this code', { fields: { code: 'Already used' } });
    throw e;
  }
});

educationRouter.patch('/education/courses/:id', requirePermission('education.batch.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Course');
  const input = parsePatch(courseSchema.omit({ code: true }).partial().extend({ status: z.enum(['active', 'archived']).optional() }), req.body);
  const before = await Course.findById(id).lean();
  if (!before) throw notFound('Course');
  const merged = { feeMinor: input.feeMinor ?? before.feeMinor, gst: (input.gst ?? before.gst) as { mode: string; rate: number }, plan: (input.plan ?? before.plan) as { amountMinor: number }[] };
  checkCourse(merged);
  const c = await Course.findOneAndUpdate({ _id: id }, { $set: input }, { returnDocument: 'after' }).lean();
  await courseProduct(c!);
  await audit(req, { action: 'course.updated', entity: 'course', entityId: id, summary: `Course ${c!.name} updated` });
  res.json(c);
});

// ---------------------------------------------------------------- batches

const batchSchema = z.object({
  branchId: objectId, courseId: objectId, code: z.string().trim().min(2).max(20), name: z.string().trim().min(2).max(80),
  startDate: z.string().regex(DAY, 'Use YYYY-MM-DD').optional(), endDate: z.string().regex(DAY, 'Use YYYY-MM-DD').optional(),
  days: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7).default([1, 2, 3, 4, 5]),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM').optional(), endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM').optional(),
  room: optStr(40), facultyIds: z.array(objectId).max(6).default([]), capacity: z.number().int().min(1, 'At least one seat').max(1000),
  status: z.enum(['upcoming', 'running', 'completed', 'cancelled']).default('running'),
});

async function facultyNames(ids: string[]) {
  if (!ids.length) return [];
  const emps = await Employee.find({ _id: { $in: ids } }, { name: 1 }).lean();
  if (emps.length !== ids.length) throw new AppError('VALIDATION_FAILED', 'Choose faculty from the employee list', { fields: { facultyIds: 'Unknown employee' } });
  const byId = new Map(emps.map((e) => [String(e._id), e.name]));
  return ids.map((i) => byId.get(i)!);
}

educationRouter.get('/education/batches', requirePermission('education.batch.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['name', 'code', 'courseName', 'facultyNames']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (typeof req.query.courseId === 'string' && Types.ObjectId.isValid(req.query.courseId)) filter.courseId = new Types.ObjectId(req.query.courseId);
  const items = await CourseBatch.find(filter).sort({ status: 1, startTime: 1, name: 1 }).lean();
  // Attendance % over the last 30 days, for the list's strength column.
  const since = localDay(addDays(new Date(), -30));
  const att = await ClassSession.aggregate([
    { $match: { batchId: { $in: items.map((b) => b._id) }, date: { $gte: since } } }, { $unwind: '$marks' },
    { $group: { _id: '$batchId', total: { $sum: 1 }, present: { $sum: { $cond: [{ $in: ['$marks.status', ['present', 'late']] }, 1, 0] } } } },
  ]);
  const pct = new Map(att.map((a) => [String(a._id), a.total ? Math.round((a.present * 10_000) / a.total) : null]));
  res.json({ items: items.map((b) => ({ ...b, attendanceRate30d: pct.get(String(b._id)) ?? null })) });
});

educationRouter.get('/education/batches/:id', requirePermission('education.batch.view'), async (req, res) => {
  const b = await CourseBatch.findOne({ _id: idParam(req, 'id', 'Batch'), ...branchScope(req) }).lean();
  if (!b) throw notFound('Batch');
  const roster = await Enrolment.find({ batchId: b._id, status: 'active' }, { studentId: 1, studentName: 1, admissionNo: 1, netFeeMinor: 1, paidMinor: 1 }).sort({ studentName: 1 }).lean();
  res.json({ batch: b, roster });
});

educationRouter.post('/education/batches', requirePermission('education.batch.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(batchSchema, req.body);
  const course = await Course.findOne({ _id: input.courseId, status: 'active' }).lean();
  if (!course) throw notFound('Course');
  try {
    const [b] = await CourseBatch.create([{
      ...input, code: input.code.toUpperCase(), courseName: course.name, facultyNames: await facultyNames(input.facultyIds),
      startDate: input.startDate ? atNoon(input.startDate) : undefined, endDate: input.endDate ? atNoon(input.endDate) : undefined,
    }]);
    await audit(req, { action: 'batch.created', entity: 'batch', entityId: b!._id, summary: `CourseBatch ${b!.name} (${course.name}), ${input.capacity} seats` });
    res.status(201).json(b);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another batch has this code', { fields: { code: 'Already used' } });
    throw e;
  }
});

educationRouter.patch('/education/batches/:id', requirePermission('education.batch.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Batch');
  const input = parsePatch(batchSchema.omit({ branchId: true, courseId: true, code: true }).partial(), req.body);
  const b = await CourseBatch.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!b) throw notFound('Batch');
  if (input.capacity != null && input.capacity < (b.enrolledCount ?? 0)) throw new AppError('VALIDATION_FAILED', `${b.enrolledCount} students are enrolled; capacity cannot be lower`, { fields: { capacity: 'Below current strength' } });
  const set: Record<string, unknown> = { ...input };
  if (input.facultyIds) set.facultyNames = await facultyNames(input.facultyIds);
  if (input.startDate) set.startDate = atNoon(input.startDate);
  if (input.endDate) set.endDate = atNoon(input.endDate);
  // Guard on the count so a concurrent enrolment cannot slip past a capacity cut.
  const out = await CourseBatch.findOneAndUpdate({ _id: id, ...(input.capacity != null ? { enrolledCount: { $lte: input.capacity } } : {}) }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The batch changed; reload');
  await audit(req, { action: 'batch.updated', entity: 'batch', entityId: id, summary: `CourseBatch ${out.name} updated` });
  res.json(out);
});

// ---------------------------------------------------------------- attendance

educationRouter.get('/education/batches/:id/attendance', requirePermission('education.attendance.view'), async (req, res) => {
  const b = await CourseBatch.findOne({ _id: idParam(req, 'id', 'Batch'), ...branchScope(req) }).lean();
  if (!b) throw notFound('Batch');
  const date = typeof req.query.date === 'string' && DAY.test(req.query.date) ? req.query.date : localDay();
  const [roster, session] = await Promise.all([
    Enrolment.find({ batchId: b._id, status: 'active', enrolledAt: { $lte: new Date(`${date}T23:59:59.999`) } }, { studentId: 1, studentName: 1, admissionNo: 1 }).sort({ studentName: 1 }).lean(),
    ClassSession.findOne({ batchId: b._id, date }).lean(),
  ]);
  const marks = new Map((session?.marks ?? []).map((m) => [String(m.studentId), m.status]));
  const window = (await loadPackSettings()).attendanceEditDays;
  const locked = daysBetween(date, localDay()) > window && !(await ctxFrom(req)).can('education.attendance.manage');
  res.json({ batch: { _id: b._id, name: b.name, courseName: b.courseName, days: b.days, startTime: b.startTime, endTime: b.endTime }, date, locked, editWindowDays: window, session: session ? { _id: session._id, topic: session.topic, takenByName: session.takenByName, takenAt: session.takenAt } : null, students: roster.map((r) => ({ studentId: r.studentId, enrolmentId: r._id, name: r.studentName, admissionNo: r.admissionNo, status: marks.get(String(r.studentId)) ?? null })) });
});

educationRouter.put('/education/batches/:id/attendance', requirePermission('education.attendance.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Batch');
  const input = parse(z.object({ date: z.string().regex(DAY, 'Use YYYY-MM-DD'), topic: optStr(160), marks: z.array(z.object({ studentId: objectId, status: z.enum(['present', 'absent', 'late', 'excused']) })).min(1, 'Mark at least one student').max(1000) }), req.body);
  if (input.date > localDay()) throw new AppError('VALIDATION_FAILED', 'Attendance cannot be marked for a future date', { fields: { date: 'In the future' } });
  const b = await CourseBatch.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!b) throw notFound('Batch');
  // Past days lock after the institute's window; changing them then needs attendance-manage rights.
  const window = (await loadPackSettings()).attendanceEditDays;
  const age = daysBetween(input.date, localDay());
  if (age > window && !(await ctxFrom(req)).can('education.attendance.manage')) {
    throw new AppError('FORBIDDEN', `Attendance older than ${window} day${window === 1 ? '' : 's'} is locked; ask someone who can manage attendance`, { permission: 'education.attendance.manage', lockedAfterDays: window });
  }
  const enrolments = await Enrolment.find({ batchId: id, status: 'active', studentId: { $in: input.marks.map((m) => m.studentId) } }, { studentId: 1 }).lean();
  const byStudent = new Map(enrolments.map((e) => [String(e.studentId), e._id]));
  const stray = input.marks.find((m) => !byStudent.has(m.studentId));
  if (stray) throw new AppError('VALIDATION_FAILED', 'A marked student is not enrolled in this batch', { fields: { marks: stray.studentId } });
  const marks = input.marks.map((m) => ({ studentId: new Types.ObjectId(m.studentId), enrolmentId: byStudent.get(m.studentId), status: m.status }));
  const s = await ClassSession.findOneAndUpdate(
    { batchId: id, date: input.date },
    { $set: { branchId: b.branchId, topic: input.topic, marks, takenBy: req.auth!.userId, takenByName: req.auth!.userName, takenAt: new Date() } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  const present = marks.filter((m) => m.status === 'present' || m.status === 'late').length;
  await audit(req, { action: 'attendance.marked', entity: 'classSession', entityId: s!._id, summary: `${b.name} ${input.date}: ${present}/${marks.length} present` });
  res.json(s);
});

/** Month register: every session of the month with each student's mark (the paper register's grid). */
educationRouter.get('/education/batches/:id/register', requirePermission('education.attendance.view'), async (req, res) => {
  const b = await CourseBatch.findOne({ _id: idParam(req, 'id', 'Batch'), ...branchScope(req) }).lean();
  if (!b) throw notFound('Batch');
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : localDay().slice(0, 7);
  const [sessions, roster] = await Promise.all([
    ClassSession.find({ batchId: b._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }, { date: 1, marks: 1, topic: 1 }).sort({ date: 1 }).lean(),
    Enrolment.find({ batchId: b._id, status: 'active' }, { studentId: 1, studentName: 1, admissionNo: 1 }).sort({ studentName: 1 }).lean(),
  ]);
  const rows = roster.map((r) => {
    const marks = sessions.map((s) => s.marks.find((m) => String(m.studentId) === String(r.studentId))?.status ?? null);
    const counted = marks.filter(Boolean).length;
    const present = marks.filter((m) => m === 'present' || m === 'late').length;
    return { studentId: r.studentId, name: r.studentName, admissionNo: r.admissionNo, marks, rate: counted ? Math.round((present * 10_000) / counted) : null };
  });
  res.json({ month, dates: sessions.map((s) => s.date), topics: sessions.map((s) => s.topic ?? null), rows });
});

// ---------------------------------------------------------------- students & enrolments

const planSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('course') }),
  z.object({ kind: z.literal('one_time'), dueDate: z.string().regex(DAY).optional() }),
  z.object({ kind: z.literal('custom'), instalments: z.array(z.object({ label: z.string().trim().min(1).max(60), dueDate: z.string().regex(DAY, 'Use YYYY-MM-DD'), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero') })).min(1).max(24) }),
]);
const enrolSchema = z.object({ batchId: objectId, plan: planSchema.prefault({ kind: 'course' }) });

/** Enrols inside the caller's transaction. Capacity is enforced by a conditional increment on the batch. */
async function enrol(session: ClientSession, req: Request, student: { _id: Types.ObjectId; name: string; admissionNo: string; customerId: Types.ObjectId; branchId: Types.ObjectId }, input: z.infer<typeof enrolSchema>) {
  const batch = await CourseBatch.findOne({ _id: input.batchId, ...branchScope(req) }, null, { session }).lean();
  if (!batch) throw notFound('Batch');
  if (!['upcoming', 'running'].includes(batch.status)) throw new AppError('INVALID_STATE', `CourseBatch ${batch.name} is ${batch.status}; it is not taking students`);
  const course = await Course.findById(batch.courseId, null, { session }).lean();
  if (!course) throw notFound('Course');
  const seat = await CourseBatch.updateOne({ _id: batch._id, $expr: { $lt: ['$enrolledCount', '$capacity'] } }, { $inc: { enrolledCount: 1 } }, { session });
  if (seat.modifiedCount !== 1) throw new AppError('CONFLICT', `CourseBatch ${batch.name} is full (${batch.capacity} seats)`, { capacity: batch.capacity });
  const today = new Date();
  const fee = course.feeMinor;
  let instalments: { label: string; dueDate: Date; amountMinor: number }[];
  if (input.plan.kind === 'one_time') instalments = [{ label: 'Full fee', dueDate: input.plan.dueDate ? atNoon(input.plan.dueDate) : addDays(today, 0), amountMinor: fee }];
  else if (input.plan.kind === 'custom') {
    instalments = input.plan.instalments.map((i) => ({ label: i.label, dueDate: atNoon(i.dueDate), amountMinor: i.amountMinor }));
    if (instalments.reduce((a, i) => a + i.amountMinor, 0) !== fee) throw new AppError('VALIDATION_FAILED', `Instalments must add up to the course fee of ₹${(fee / 100).toLocaleString('en-IN')}`, { fields: { 'plan.instalments': 'Does not add up' } });
  } else instalments = course.plan.length ? course.plan.map((p) => ({ label: p.label!, dueDate: addDays(today, p.dueAfterDays ?? 0), amountMinor: p.amountMinor! })) : [{ label: 'Full fee', dueDate: addDays(today, 0), amountMinor: fee }];
  try {
    const [e] = await Enrolment.create([{
      studentId: student._id, studentName: student.name, admissionNo: student.admissionNo, customerId: student.customerId, branchId: batch.branchId,
      batchId: batch._id, batchName: batch.name, courseId: course._id, courseName: course.name, feeMinor: fee, netFeeMinor: fee, instalments, createdBy: req.auth!.userId,
    }], { session });
    return e!;
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError('CONFLICT', `${student.name} is already in ${batch.name}`);
    throw err;
  }
}

educationRouter.get('/education/students', requirePermission('education.student.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['name', 'admissionNo', 'phone', 'guardian.name', 'guardian.phone']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status;
  if (typeof req.query.batchId === 'string' && Types.ObjectId.isValid(req.query.batchId)) {
    filter._id = { $in: (await Enrolment.find({ batchId: new Types.ObjectId(req.query.batchId), status: 'active' }, { studentId: 1 }).lean()).map((e) => e.studentId) };
  }
  const [items, total] = await Promise.all([Student.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(), Student.countDocuments(filter)]);
  const enrols = await Enrolment.find({ studentId: { $in: items.map((s) => s._id) }, status: { $nin: ['dropped', 'transferred'] } }, { studentId: 1, batchName: 1, courseName: 1, netFeeMinor: 1, paidMinor: 1, instalments: 1, status: 1 }).lean();
  const now = new Date();
  const by = new Map<string, { batches: string[]; balanceMinor: number; overdueMinor: number }>();
  for (const e of enrols) {
    const x = by.get(String(e.studentId)) ?? { batches: [], balanceMinor: 0, overdueMinor: 0 };
    if (e.status === 'active') x.batches.push(e.batchName ?? '');
    x.balanceMinor += (e.netFeeMinor ?? 0) - (e.paidMinor ?? 0);
    x.overdueMinor += e.instalments.filter((i) => i.dueDate && i.dueDate <= now).reduce((a, i) => a + (i.amountMinor ?? 0) - (i.paidMinor ?? 0), 0);
    by.set(String(e.studentId), x);
  }
  res.json({ items: items.map((s) => ({ ...s, ...(by.get(String(s._id)) ?? { batches: [], balanceMinor: 0, overdueMinor: 0 }) })), total, page: p, limit });
});

educationRouter.get('/education/students/:id', requirePermission('education.student.view'), async (req, res) => {
  const s = await Student.findOne({ _id: idParam(req, 'id', 'Student'), ...branchScope(req) }).lean();
  if (!s) throw notFound('Student');
  const [enrolments, payer, sessions] = await Promise.all([
    Enrolment.find({ studentId: s._id }).sort({ enrolledAt: -1 }).lean(),
    Customer.findById(s.customerId, { name: 1, phone: 1, balanceMinor: 1 }).lean(),
    ClassSession.find({ 'marks.studentId': s._id }, { batchId: 1, date: 1, topic: 1, 'marks.$': 1 }).sort({ date: -1 }).limit(400).lean(),
  ]);
  const attendance = enrolments.map((e) => {
    const mine = sessions.filter((x) => String(x.batchId) === String(e.batchId));
    const present = mine.filter((x) => ['present', 'late'].includes(x.marks[0]?.status ?? '')).length;
    return { batchId: e.batchId, batchName: e.batchName, sessions: mine.length, present, rate: mine.length ? Math.round((present * 10_000) / mine.length) : null, recent: mine.slice(0, 40).map((x) => ({ date: x.date, status: x.marks[0]?.status, topic: x.topic })) };
  });
  const invoiceIds = enrolments.flatMap((e) => e.receipts.map((r) => r.invoiceId));
  const invoices = await SalesInvoice.find({ _id: { $in: invoiceIds } }, { number: 1, date: 1, totalMinor: 1, taxMinor: 1, status: 1, payments: 1 }).lean();
  res.json({ student: s, payer, enrolments, attendance, invoices });
});

const studentSchema = z.object({
  branchId: objectId, name: z.string().trim().min(2, 'At least 2 characters').max(120), dob: z.string().regex(DAY).optional(), gender: z.enum(['female', 'male', 'other']).optional(),
  phone: z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  school: optStr(120), address: optStr(300), notes: optStr(500),
  guardian: z.object({ name: optStr(120), relation: optStr(30), phone: z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)) }).prefault({}),
  customerId: objectId.optional(),
  enrol: enrolSchema.optional(),
});

educationRouter.post('/education/students', requirePermission('education.student.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(studentSchema, req.body);
  const payerPhone = input.guardian.phone ?? input.phone;
  if (!input.customerId && !payerPhone) throw new AppError('VALIDATION_FAILED', "Enter the guardian's or student's phone, or choose the fee payer", { fields: { 'guardian.phone': 'Required to bill fees' } });
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  if (!branch) throw notFound('Branch');
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    let customer = input.customerId ? await Customer.findOne({ _id: input.customerId, archivedAt: null }, { _id: 1 }, { session }).lean() : await Customer.findOne({ phone: payerPhone }, { _id: 1 }, { session }).lean();
    if (input.customerId && !customer) throw notFound('Fee payer');
    if (!customer) {
      const [c] = await Customer.create([{ name: input.guardian.name ?? input.name, phone: payerPhone, group: 'Parents & students' }], { session });
      customer = { _id: c!._id };
    }
    const admissionNo = await nextNumber(session, 'ADM', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth, pad: 4 });
    const { enrol: enrolInput, customerId: _c, dob, ...rest } = input;
    const [s] = await Student.create([{ ...rest, dob: dob ? atNoon(dob) : undefined, admissionNo, customerId: customer._id, createdBy: req.auth!.userId }], { session });
    const e = enrolInput ? await enrol(session, req, { _id: s!._id, name: input.name, admissionNo, customerId: customer._id, branchId: s!.branchId as Types.ObjectId }, enrolInput) : null;
    return { student: s!, enrolment: e };
  });
  await audit(req, { action: 'student.admitted', entity: 'student', entityId: out.student._id, summary: `Admission ${out.student.admissionNo}: ${out.student.name}${out.enrolment ? ` into ${out.enrolment.batchName}` : ''}` });
  res.status(201).json(out);
});

educationRouter.patch('/education/students/:id', requirePermission('education.student.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Student');
  const input = parsePatch(studentSchema.omit({ branchId: true, customerId: true, enrol: true }).partial().extend({ status: z.enum(['active', 'completed', 'left']).optional() }), req.body);
  const s = await Student.findOneAndUpdate({ _id: id, ...branchScope(req) }, { $set: { ...input, ...(input.dob ? { dob: atNoon(input.dob) } : {}) } }, { returnDocument: 'after' }).lean();
  if (!s) throw notFound('Student');
  await audit(req, { action: 'student.updated', entity: 'student', entityId: id, summary: `Student ${s.admissionNo} updated` });
  res.json(s);
});

educationRouter.post('/education/enrolments', requirePermission('education.student.create'), async (req, res) => {
  const input = parse(enrolSchema.extend({ studentId: objectId }), req.body);
  const s = await Student.findOne({ _id: input.studentId, ...branchScope(req) }).lean();
  if (!s) throw notFound('Student');
  if (s.status !== 'active') throw new AppError('INVALID_STATE', `${s.name} is marked ${s.status}`);
  const e = await inTransaction((session) => enrol(session, req, { _id: s._id, name: s.name, admissionNo: s.admissionNo, customerId: s.customerId as Types.ObjectId, branchId: s.branchId as Types.ObjectId }, input));
  await audit(req, { action: 'student.enrolled', entity: 'enrolment', entityId: e._id, summary: `${s.name} enrolled in ${e.batchName}` });
  res.status(201).json(e);
});

const outstanding = (i: { amountMinor?: number | null; paidMinor?: number | null }) => (i.amountMinor ?? 0) - (i.paidMinor ?? 0);

educationRouter.post('/education/enrolments/:id/drop', requirePermission('education.student.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Enrolment');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const e = await Enrolment.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!e) throw notFound('Enrolment');
  if (e.status !== 'active') throw new AppError('INVALID_STATE', 'This enrolment is not active');
  // Unbilled instalments are written down to what was paid: nothing is owed after leaving.
  const instalments = e.instalments.map((i) => ({ ...i, amountMinor: i.paidMinor ?? 0 }));
  const net = instalments.reduce((a, i) => a + (i.amountMinor ?? 0), 0);
  await inTransaction(async (session) => {
    const r = await Enrolment.updateOne({ _id: id, status: 'active', paidMinor: e.paidMinor }, { $set: { status: 'dropped', droppedAt: new Date(), dropReason: reason, instalments, netFeeMinor: net, concessionMinor: e.feeMinor - net } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The enrolment changed; reload');
    await CourseBatch.updateOne({ _id: e.batchId, enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 } }, { session });
  });
  await audit(req, { action: 'student.dropped', entity: 'enrolment', entityId: id, summary: `${e.studentName} left ${e.batchName}: ${reason}` });
  res.json({ ok: true });
});

/** Concession or scholarship: lowers the unpaid instalments, latest first. Needs fee approval authority. */
educationRouter.post('/education/enrolments/:id/concession', requirePermission('education.fee.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Enrolment');
  const input = parse(z.object({ kind: z.enum(['concession', 'scholarship']), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const e = await Enrolment.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!e) throw notFound('Enrolment');
  if (e.status !== 'active') throw new AppError('INVALID_STATE', 'Concessions apply to active enrolments only');
  const unpaid = e.instalments.reduce((a, i) => a + outstanding(i), 0);
  if (input.amountMinor > unpaid) throw new AppError('VALIDATION_FAILED', `Only ₹${(unpaid / 100).toLocaleString('en-IN')} is still unpaid`, { fields: { amountMinor: 'More than the unpaid fee' } });
  let left = input.amountMinor;
  const instalments = [...e.instalments].reverse().map((i) => {
    const cut = Math.min(left, outstanding(i));
    left -= cut;
    return { ...i, amountMinor: (i.amountMinor ?? 0) - cut };
  }).reverse();
  const r = await Enrolment.updateOne({ _id: id, paidMinor: e.paidMinor, netFeeMinor: e.netFeeMinor }, {
    $set: { instalments, netFeeMinor: e.netFeeMinor - input.amountMinor, concessionMinor: (e.concessionMinor ?? 0) + input.amountMinor },
    $push: { concessions: { ...input, at: new Date(), by: req.auth!.userName } },
  });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The fee changed; reload');
  await audit(req, { action: `fee.${input.kind}`, entity: 'enrolment', entityId: id, summary: `${input.kind === 'scholarship' ? 'Scholarship' : 'Concession'} of ₹${(input.amountMinor / 100).toLocaleString('en-IN')} for ${e.studentName} (${e.batchName}): ${input.reason}` });
  res.json(await Enrolment.findById(id).lean());
});

// ---------------------------------------------------------------- refunds & batch transfers

type EnrolDoc = NonNullable<Awaited<ReturnType<typeof loadEnrolment>>>;
async function loadEnrolment(req: Request, id: Types.ObjectId | string, session?: ClientSession) {
  return Enrolment.findOne({ _id: id, ...branchScope(req) }, null, { session }).lean();
}

/** Fee invoices behind an enrolment's money, newest first: its own receipts, then those of the batch it was transferred from. */
async function feeInvoices(e: EnrolDoc, session?: ClientSession) {
  const ids: Types.ObjectId[] = [];
  let cur: EnrolDoc | null = e;
  for (let hop = 0; cur && hop < 6; hop++) {
    ids.push(...[...cur.receipts].reverse().map((r) => r.invoiceId as Types.ObjectId).filter(Boolean));
    cur = cur.transfer?.fromEnrolmentId ? await Enrolment.findById(cur.transfer.fromEnrolmentId, null, { session }).lean() : null;
  }
  const invs = await SalesInvoice.find({ _id: { $in: ids }, kind: 'invoice', status: { $ne: 'void' } }, null, { session }).lean();
  return ids.map((id) => invs.find((i) => String(i._id) === String(id))).filter((i): i is NonNullable<typeof i> => Boolean(i));
}

/**
 * Refunds up to `amountMinor` of fees as credit notes against the fee invoices (latest first), paid out by
 * `method`. A part of an instalment line is refunded by quantity, so the refund can fall short of the amount
 * asked by less than one unit step of that line; the actual figure is returned and recorded.
 */
async function refundFees(ctx: Ctx, e: EnrolDoc, input: { amountMinor: number; method: 'cash' | 'bank' | 'upi'; reason: string; key?: string }) {
  let left = input.amountMinor;
  const notes: { creditNoteId: Types.ObjectId; number: string; invoiceNumber: string; date: Date; amountMinor: number; method: string; reason: string; by?: string }[] = [];
  for (const [n, inv] of (await feeInvoices(e, ctx.session)).entries()) {
    if (left <= 0) break;
    const lines: { index: number; qtyMilli: number }[] = [];
    let planned = 0;
    for (let index = inv.lines.length - 1; index >= 0 && planned < left; index--) {
      const l = inv.lines[index]!;
      const qtyLeft = (l.qtyMilli ?? 0) - (l.returnedQtyMilli ?? 0);
      if (qtyLeft <= 0 || !(l.qtyMilli ?? 0)) continue;
      const lineValue = Math.round(((l.totalMinor ?? 0) * qtyLeft) / (l.qtyMilli ?? 1));
      const want = left - planned;
      const qty = lineValue <= want ? qtyLeft : Math.floor((qtyLeft * want) / Math.max(1, lineValue));
      if (qty <= 0) continue;
      lines.push({ index, qtyMilli: qty });
      planned += Math.round(((l.totalMinor ?? 0) * qty) / (l.qtyMilli ?? 1));
    }
    if (!lines.length) continue;
    const cn = await createReturn(ctx, inv._id, { lines, refundMethod: input.method, reason: `Fee refund — ${e.studentName} (${e.admissionNo}): ${input.reason}`, restock: false, idempotencyKey: input.key ? `${input.key}:${n}` : undefined });
    const amount = cn.totalMinor ?? 0;
    left -= amount;
    notes.push({ creditNoteId: cn._id, number: cn.number, invoiceNumber: inv.number, date: cn.date ?? new Date(), amountMinor: amount, method: input.method, reason: input.reason, by: ctx.userName });
  }
  const refunded = notes.reduce((a, x) => a + x.amountMinor, 0);
  if (refunded <= 0) throw new AppError('VALIDATION_FAILED', 'No fee receipt is left to refund against', { fields: { amountMinor: 'Nothing refundable' } });
  return { refunded, notes };
}

/** Lowers paid instalments by `amountMinor`, latest first; for a closed enrolment the plan comes down with them. */
function takeFromInstalments<T extends { amountMinor?: number | null; paidMinor?: number | null }>(instalments: T[], amountMinor: number, lowerPlan: boolean) {
  let left = amountMinor;
  return [...instalments].reverse().map((i) => {
    const cut = Math.min(left, i.paidMinor ?? 0);
    left -= cut;
    return { ...i, paidMinor: (i.paidMinor ?? 0) - cut, amountMinor: lowerPlan ? (i.amountMinor ?? 0) - cut : i.amountMinor };
  }).reverse();
}

const refundSchema = z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount to refund'), method: z.enum(['cash', 'bank', 'upi']), reason: z.string().trim().min(3, 'Give a reason').max(300), preview: z.boolean().optional() });

/** Refund for a student who has left: credit notes against the fee invoices and the refund paid out; the instalments come down with it. */
educationRouter.post('/education/enrolments/:id/refund', requirePermission('education.fee.refund'), async (req, res) => {
  const input = parse(refundSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const e = await loadEnrolment(req, idParam(req, 'id', 'Enrolment'));
  if (!e) throw notFound('Enrolment');
  if (key && (await SalesInvoice.exists({ idempotencyKey: `${key}:0` }))) { res.status(200).json(e); return; }
  if (e.status !== 'dropped') throw new AppError('INVALID_STATE', e.status === 'active' ? 'Mark the student as leaving the batch before refunding fees' : `This enrolment is ${e.status}`);
  const refundable = e.paidMinor ?? 0;
  if (input.amountMinor > refundable) throw new AppError('VALIDATION_FAILED', `Only ${rupees(refundable)} was paid on this enrolment`, { fields: { amountMinor: 'More than paid' } });
  if (input.preview) { res.json({ refundableMinor: refundable, amountMinor: input.amountMinor }); return; }
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const { refunded, notes } = await refundFees(ctx, e, { ...input, key });
    const r = await Enrolment.updateOne({ _id: e._id, status: 'dropped', paidMinor: e.paidMinor }, {
      $set: { instalments: takeFromInstalments(e.instalments, refunded, true), netFeeMinor: (e.netFeeMinor ?? 0) - refunded }, $inc: { paidMinor: -refunded }, $push: { refunds: { $each: notes } },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The enrolment changed; reload');
    return { refunded, notes };
  });
  await audit(req, { action: 'fee.refunded', entity: 'enrolment', entityId: e._id, summary: `Refund ${rupees(out.refunded)} to ${e.studentName} (${e.batchName}) by ${input.method} — ${out.notes.map((n) => n.number).join(', ')}: ${input.reason}` });
  res.status(201).json(await Enrolment.findById(e._id).lean());
});

/**
 * Moves a student to another batch. The old enrolment closes as `transferred` (owing nothing); a new one
 * opens in the target batch on its course fee and plan. Fees paid are carried over and applied to the new
 * instalments; a concession carries when the course is the same. When the new course costs less than what
 * was paid, the excess is refunded by credit note (`refundMethod` required); when it costs more, the
 * difference simply falls due on the new plan.
 */
educationRouter.post('/education/enrolments/:id/transfer', requirePermission('education.student.edit'), async (req, res) => {
  const input = parse(z.object({ toBatchId: objectId, reason: z.string().trim().min(3, 'Give a reason').max(300), refundMethod: z.enum(['cash', 'bank', 'upi']).optional(), plan: planSchema.prefault({ kind: 'course' }), preview: z.boolean().optional() }), req.body);
  const e = await loadEnrolment(req, idParam(req, 'id', 'Enrolment'));
  if (!e) throw notFound('Enrolment');
  if (e.status !== 'active') throw new AppError('INVALID_STATE', 'Only an active enrolment can be transferred');
  if (String(e.batchId) === input.toBatchId) throw new AppError('VALIDATION_FAILED', 'Choose a different batch', { fields: { toBatchId: 'Same batch' } });
  const target = await CourseBatch.findOne({ _id: input.toBatchId, ...branchScope(req) }).lean();
  if (!target) throw notFound('Batch');
  const course = await Course.findById(target.courseId).lean();
  if (!course) throw notFound('Course');
  const sameCourse = String(course._id) === String(e.courseId);
  const concession = sameCourse ? Math.min(e.concessionMinor ?? 0, course.feeMinor) : 0;
  const newNet = course.feeMinor - concession;
  const paid = e.paidMinor ?? 0;
  const excess = Math.max(0, paid - newNet);
  const quote = { fromBatch: e.batchName, toBatch: target.name, newFeeMinor: course.feeMinor, concessionCarriedMinor: concession, newNetFeeMinor: newNet, paidMinor: paid, excessMinor: excess, dueAfterMinor: Math.max(0, newNet - paid) };
  if (input.preview) { res.json(quote); return; }
  if (excess > 0 && !input.refundMethod) throw new AppError('VALIDATION_FAILED', `${rupees(excess)} paid is more than the new fee; choose how to refund it`, { fields: { refundMethod: 'Required to refund the excess' }, ...quote });
  const student = await Student.findById(e.studentId).lean();
  if (!student) throw notFound('Student');
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    let refunded = 0;
    let notes: Awaited<ReturnType<typeof refundFees>>['notes'] = [];
    if (excess > 0) ({ refunded, notes } = await refundFees(ctx, e, { amountMinor: excess, method: input.refundMethod!, reason: `Excess after moving to ${target.name}: ${input.reason}` }));
    const carried = paid - refunded;
    const fresh = await enrol(session, req, { _id: student._id, name: student.name, admissionNo: student.admissionNo, customerId: student.customerId as Types.ObjectId, branchId: student.branchId as Types.ObjectId }, { batchId: input.toBatchId, plan: input.plan });
    // Concession comes off the latest instalments, money carried settles the earliest.
    let cut = concession;
    const lowered = [...fresh.instalments].reverse().map((i) => { const c = Math.min(cut, i.amountMinor ?? 0); cut -= c; return { _id: i._id, label: i.label, dueDate: i.dueDate, amountMinor: (i.amountMinor ?? 0) - c, paidMinor: 0 }; }).reverse();
    let pay = Math.min(carried, newNet);
    const instalments = lowered.map((i) => { const p = Math.min(pay, i.amountMinor); pay -= p; return { ...i, paidMinor: p }; });
    const now = new Date();
    await Enrolment.updateOne({ _id: fresh._id }, {
      $set: { instalments, concessionMinor: concession, netFeeMinor: newNet, paidMinor: Math.min(carried, newNet), transfer: { fromEnrolmentId: e._id, fromBatchName: e.batchName, carriedPaidMinor: carried, carriedConcessionMinor: concession, at: now, by: req.auth!.userName, reason: input.reason } },
      ...(concession ? { $push: { concessions: { kind: 'concession', reason: `Carried from ${e.batchName}`, amountMinor: concession, at: now, by: req.auth!.userName } } } : {}),
    }, { session });
    const r = await Enrolment.updateOne({ _id: e._id, status: 'active', paidMinor: e.paidMinor }, {
      $set: { status: 'transferred', instalments: takeFromInstalments(e.instalments, refunded, false).map((i) => ({ ...i, amountMinor: i.paidMinor })), netFeeMinor: carried, paidMinor: carried, transfer: { toEnrolmentId: fresh._id, toBatchName: target.name, at: now, by: req.auth!.userName, reason: input.reason } },
      ...(notes.length ? { $push: { refunds: { $each: notes } } } : {}),
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The enrolment changed; reload');
    await CourseBatch.updateOne({ _id: e.batchId, enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 } }, { session });
    return { enrolmentId: fresh._id, refunded };
  });
  await audit(req, { action: 'student.transferred', entity: 'enrolment', entityId: e._id, summary: `${e.studentName} moved ${e.batchName} → ${target.name}: ${rupees(paid - out.refunded)} carried${out.refunded ? `, ${rupees(out.refunded)} refunded` : ''}${quote.dueAfterMinor ? `, ${rupees(quote.dueAfterMinor)} more due` : ''} — ${input.reason}` });
  res.status(201).json({ ...quote, refundedMinor: out.refunded, enrolment: await Enrolment.findById(out.enrolmentId).lean() });
});

// ---------------------------------------------------------------- fee collection

const collectSchema = z.object({
  enrolmentId: objectId,
  /** Explicit split across instalments; otherwise `amountMinor` settles the earliest-due instalments first. */
  allocations: z.array(z.object({ instalmentId: objectId, amountMinor: minor.refine((v) => v > 0) })).max(24).optional(),
  amountMinor: minor.optional(),
  payments: z.array(z.object({ method: PAY_METHOD.exclude(['credit_note', 'loyalty']), amountMinor: minor, reference: optStr(80) })).max(6).default([]),
  preview: z.boolean().optional(),
});

function allocate(e: { instalments: { _id: Types.ObjectId; label?: string | null; dueDate?: Date | null; amountMinor?: number | null; paidMinor?: number | null }[] }, input: z.infer<typeof collectSchema>) {
  const open = [...e.instalments].filter((i) => outstanding(i) > 0).sort((a, b) => +(a.dueDate ?? 0) - +(b.dueDate ?? 0));
  if (input.allocations?.length) {
    return input.allocations.map((a) => {
      const i = e.instalments.find((x) => String(x._id) === a.instalmentId);
      if (!i) throw new AppError('VALIDATION_FAILED', 'Unknown instalment', { fields: { allocations: a.instalmentId } });
      if (a.amountMinor > outstanding(i)) throw new AppError('VALIDATION_FAILED', `${i.label}: only ₹${(outstanding(i) / 100).toLocaleString('en-IN')} is due`, { fields: { allocations: 'More than due' } });
      return { instalmentId: i._id, label: i.label ?? 'Fee', amountMinor: a.amountMinor };
    });
  }
  let left = input.amountMinor ?? 0;
  if (left <= 0) throw new AppError('VALIDATION_FAILED', 'Enter the amount being paid', { fields: { amountMinor: 'Required' } });
  const due = open.reduce((a, i) => a + outstanding(i), 0);
  if (left > due) throw new AppError('VALIDATION_FAILED', `Only ₹${(due / 100).toLocaleString('en-IN')} is due on this enrolment`, { fields: { amountMinor: 'More than the fee due' } });
  const out = [];
  for (const i of open) {
    if (left <= 0) break;
    const take = Math.min(left, outstanding(i));
    out.push({ instalmentId: i._id, label: i.label ?? 'Fee', amountMinor: take });
    left -= take;
  }
  return out;
}

/** Collects fees: one fully paid GST invoice to the payer, one line per instalment settled. `preview` quotes it. */
educationRouter.post('/education/fees/collect', requirePermission('education.fee.create'), async (req, res) => {
  const input = parse(collectSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (key && !input.preview) {
    const done = await SalesInvoice.findOne({ idempotencyKey: key }).lean();
    if (done) { res.status(200).json(done); return; }
  }
  const e = await Enrolment.findOne({ _id: input.enrolmentId, ...branchScope(req) }).lean();
  if (!e) throw notFound('Enrolment');
  if (e.status === 'dropped') throw new AppError('INVALID_STATE', 'This student has left the batch');
  if (e.status === 'transferred') throw new AppError('INVALID_STATE', `This student moved to ${e.transfer?.toBatchName ?? 'another batch'}; collect against the new enrolment`);
  const course = await Course.findById(e.courseId).lean();
  if (!course) throw notFound('Course');
  const alloc = allocate(e, input);
  const productId = String(await courseProduct(course));
  const lines = alloc.map((a) => ({ productId, qtyMilli: 1000, unitPriceMinor: a.amountMinor, name: `${e.courseName} — ${a.label} · ${e.studentName} (${e.admissionNo})`.slice(0, 160) }));
  const base = { branchId: String(e.branchId), customerId: String(e.customerId), lines };
  if (input.preview) {
    res.json({ ...(await quoteSale(await ctxFrom(req), base)), allocations: alloc });
    return;
  }
  const allocated = alloc.reduce((a, x) => a + x.amountMinor, 0);
  const sale = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const inv = await createSale(ctx, { ...base, payments: input.payments, idempotencyKey: key, source: { kind: 'education_fee', id: e._id, number: e.admissionNo ?? undefined }, trustedPrices: true, notes: `Fee receipt · ${e.studentName} (${e.admissionNo}) · ${e.batchName}` });
    if ((inv.balanceMinor ?? 0) > 0) throw new AppError('VALIDATION_FAILED', `Collect the full ₹${((inv.totalMinor ?? 0) / 100).toLocaleString('en-IN')} for this receipt, or lower the amount`, { fields: { payments: 'Short' }, totalMinor: inv.totalMinor });
    const add = new Map(alloc.map((a) => [String(a.instalmentId), a.amountMinor]));
    const instalments = e.instalments.map((i) => ({ ...i, paidMinor: (i.paidMinor ?? 0) + (add.get(String(i._id)) ?? 0) }));
    const r = await Enrolment.updateOne({ _id: e._id, paidMinor: e.paidMinor, netFeeMinor: e.netFeeMinor }, {
      $set: { instalments }, $inc: { paidMinor: allocated },
      $push: { receipts: { invoiceId: inv._id, number: inv.number, date: inv.date, amountMinor: allocated, allocations: alloc } },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'Another collection was recorded for this student just now; reload');
    return inv;
  });
  await audit(req, { action: 'fee.collected', entity: 'enrolment', entityId: e._id, summary: `Fee ₹${(allocated / 100).toLocaleString('en-IN')} from ${e.studentName} (${e.batchName}) — invoice ${sale.number}` });
  res.status(201).json(sale);
});

// ---------------------------------------------------------------- dues & reports

const BUCKETS = [{ key: 'notDue', label: 'Not yet due' }, { key: 'd0_30', label: '0–30 days' }, { key: 'd31_60', label: '31–60 days' }, { key: 'd61_90', label: '61–90 days' }, { key: 'd90p', label: 'Over 90 days' }] as const;
const bucketOf = (days: number) => (days < 0 ? 'notDue' : days <= 30 ? 'd0_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90p');

educationRouter.get('/education/dues', requirePermission('education.fee.view'), async (req, res) => {
  const asOf = typeof req.query.asOf === 'string' && DAY.test(req.query.asOf) ? new Date(`${req.query.asOf}T23:59:59.999`) : new Date();
  const filter: Record<string, unknown> = { ...branchScope(req), status: 'active', $expr: { $gt: ['$netFeeMinor', '$paidMinor'] } };
  if (typeof req.query.batchId === 'string' && Types.ObjectId.isValid(req.query.batchId)) filter.batchId = new Types.ObjectId(req.query.batchId);
  if (typeof req.query.courseId === 'string' && Types.ObjectId.isValid(req.query.courseId)) filter.courseId = new Types.ObjectId(req.query.courseId);
  const enrols = await Enrolment.find(filter).lean();
  const students = new Map((await Student.find({ _id: { $in: enrols.map((e) => e.studentId) } }, { phone: 1, guardian: 1 }).lean()).map((s) => [String(s._id), s]));
  const totals: Record<string, number> = Object.fromEntries(BUCKETS.map((b) => [b.key, 0]));
  const includeNotDue = req.query.overdueOnly !== 'true';
  const rows = enrols.map((e) => {
    const b: Record<string, number> = Object.fromEntries(BUCKETS.map((x) => [x.key, 0]));
    let oldest: Date | null = null;
    for (const i of e.instalments) {
      const o = outstanding(i);
      if (o <= 0) continue;
      const days = Math.floor((+asOf - +(i.dueDate ?? asOf)) / 86_400_000);
      b[bucketOf(days)]! += o;
      if (days >= 0 && (!oldest || (i.dueDate && i.dueDate < oldest))) oldest = i.dueDate ?? null;
    }
    for (const k of Object.keys(b)) totals[k]! += b[k]!;
    const st = students.get(String(e.studentId));
    const overdue = b.d0_30! + b.d31_60! + b.d61_90! + b.d90p!;
    return {
      enrolmentId: e._id, studentId: e.studentId, studentName: e.studentName, admissionNo: e.admissionNo, batchName: e.batchName, courseName: e.courseName,
      phone: st?.guardian?.phone ?? st?.phone, guardianName: st?.guardian?.name, buckets: b, overdueMinor: overdue, balanceMinor: e.netFeeMinor - (e.paidMinor ?? 0),
      oldestDueDate: oldest, daysOverdue: oldest ? Math.floor((+asOf - +oldest) / 86_400_000) : null,
    };
  }).filter((r) => includeNotDue || r.overdueMinor > 0).sort((a, b) => (b.daysOverdue ?? -1) - (a.daysOverdue ?? -1) || b.overdueMinor - a.overdueMinor);
  res.json({ asOf, buckets: BUCKETS, totals, rows });
});

function period(req: Request) {
  const now = new Date();
  const from = typeof req.query.from === 'string' && DAY.test(req.query.from) ? new Date(`${req.query.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = typeof req.query.to === 'string' && DAY.test(req.query.to) ? new Date(`${req.query.to}T23:59:59.999`) : now;
  return { from, to };
}

educationRouter.get('/education/reports/collections', requirePermission('education.report.view'), async (req, res) => {
  const { from, to } = period(req);
  const invoices = await SalesInvoice.find({ ...branchScope(req), 'source.kind': 'education_fee', kind: 'invoice', status: { $ne: 'void' }, date: { $gte: from, $lte: to } }, { number: 1, date: 1, customer: 1, totalMinor: 1, taxMinor: 1, payments: 1, 'source.id': 1, 'lines.productId': 1, 'lines.totalMinor': 1, 'lines.name': 1 }).sort({ date: -1 }).lean();
  const courses = new Map((await Course.find({}, { name: 1, productId: 1 }).lean()).map((c) => [String(c.productId), c.name]));
  const byDay = new Map<string, number>();
  const byCourse = new Map<string, number>();
  const byMethod = new Map<string, number>();
  for (const i of invoices) {
    const d = localDay(i.date!);
    byDay.set(d, (byDay.get(d) ?? 0) + (i.totalMinor ?? 0));
    for (const l of i.lines) byCourse.set(courses.get(String(l.productId)) ?? 'Other', (byCourse.get(courses.get(String(l.productId)) ?? 'Other') ?? 0) + (l.totalMinor ?? 0));
    for (const p of i.payments) byMethod.set(p.method!, (byMethod.get(p.method!) ?? 0) + (p.amountMinor ?? 0));
  }
  const enrols = new Map((await Enrolment.find({ _id: { $in: invoices.map((i) => i.source?.id) } }, { studentName: 1, admissionNo: 1, batchName: 1 }).lean()).map((e) => [String(e._id), e]));
  res.json({
    from, to, count: invoices.length, totalMinor: invoices.reduce((a, i) => a + (i.totalMinor ?? 0), 0), taxMinor: invoices.reduce((a, i) => a + (i.taxMinor ?? 0), 0),
    byDay: [...byDay.entries()].sort().map(([day, amountMinor]) => ({ day, amountMinor })),
    byCourse: [...byCourse.entries()].map(([name, amountMinor]) => ({ name, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor),
    byMethod: [...byMethod.entries()].map(([method, amountMinor]) => ({ method, amountMinor })),
    items: invoices.slice(0, 300).map((i) => { const e = enrols.get(String(i.source?.id)); return { _id: i._id, number: i.number, date: i.date, payer: i.customer?.name, studentName: e?.studentName, admissionNo: e?.admissionNo, batchName: e?.batchName, totalMinor: i.totalMinor, methods: i.payments.map((p) => p.method) }; }),
  });
});

educationRouter.get('/education/reports/batches', requirePermission('education.report.view'), async (req, res) => {
  const { from, to } = period(req);
  const batches = await CourseBatch.find({ ...branchScope(req), status: { $in: ['upcoming', 'running'] } }).sort({ courseName: 1, name: 1 }).lean();
  const att = await ClassSession.aggregate([
    { $match: { batchId: { $in: batches.map((b) => b._id) }, date: { $gte: localDay(from), $lte: localDay(to) } } },
    { $project: { batchId: 1, marks: 1, n: { $size: '$marks' } } },
    { $unwind: '$marks' },
    { $group: { _id: '$batchId', sessions: { $addToSet: '$_id' }, marked: { $sum: 1 }, present: { $sum: { $cond: [{ $in: ['$marks.status', ['present', 'late']] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ['$marks.status', 'absent'] }, 1, 0] } } } },
  ]);
  const by = new Map(att.map((a) => [String(a._id), a]));
  const fees = await Enrolment.aggregate([{ $match: { batchId: { $in: batches.map((b) => b._id) }, status: 'active' } }, { $group: { _id: '$batchId', net: { $sum: '$netFeeMinor' }, paid: { $sum: '$paidMinor' } } }]);
  const fee = new Map(fees.map((f) => [String(f._id), f]));
  res.json({
    from, to,
    items: batches.map((b) => {
      const a = by.get(String(b._id));
      const f = fee.get(String(b._id));
      return { _id: b._id, name: b.name, courseName: b.courseName, facultyNames: b.facultyNames, timing: [b.startTime, b.endTime].filter(Boolean).join('–'), capacity: b.capacity, enrolled: b.enrolledCount, sessions: a?.sessions.length ?? 0, attendanceRate: a?.marked ? Math.round((a.present * 10_000) / a.marked) : null, absentMarks: a?.absent ?? 0, feeNetMinor: f?.net ?? 0, feePaidMinor: f?.paid ?? 0 };
    }),
  });
});
