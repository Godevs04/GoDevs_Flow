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
import { z } from 'zod';
import { db, Prisma, rawExecute, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, page, search, searchText, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, objectId, optStr, PAY_METHOD, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { loadPackSettings, savePackSettings } from '../projects/pack-settings';
import { employeesByIds } from '../realestate/employees';
import { createReturn, createSale, quoteSale } from '../sales/sales.service';
import { INVOICE_INCLUDE, invoiceOut } from '../sales/views';
import { COURSE_INCLUDE, courseOut, dayDate, dayStr, ENROLMENT_INCLUDE, enrolmentOut, findEnrolment, studentOut, type EnrolmentRow } from './views';

export const educationRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atNoon = (day: string) => new Date(`${day}T12:00:00`);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const rupees = (m: number) => `₹${(m / 100).toLocaleString('en-IN')}`;
/** Whole days between two YYYY-MM-DD local days. */
const daysBetween = (from: string, to: string) => Math.round((+atNoon(to) - +atNoon(from)) / 86_400_000);
const orgId = () => currentTenant()!.organizationId;
const csv = (v: unknown) => (typeof v === 'string' && v ? v.split(',').filter(Boolean) : undefined);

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

const gstCols = (g: { mode: 'exempt' | 'taxable'; rate: number; sac?: string }) => ({ gstMode: g.mode, gstRate: g.rate, gstSac: g.sac ?? null });
const planRows = (plan: { label: string; dueAfterDays: number; amountMinor: number }[]) => plan.map((p, lineNo) => ({ lineNo, ...p }));

/** Finds or creates the service product a course is invoiced on, and keeps its GST setting in step with the course. */
async function courseProduct(course: { id: string; code: string; name: string; feeMinor: number; gstMode: string; gstRate: number; gstSac: string | null; productId: string | null }) {
  const taxRate = course.gstMode === 'taxable' ? course.gstRate : 0;
  const set = { name: `Course fee — ${course.name}`, kind: 'service' as const, unit: 'nos', taxRate, priceIncludesTax: true, trackInventory: false, tracking: 'none' as const, hsn: course.gstSac || null, salePriceMinor: course.feeMinor, status: 'active' as const };
  const sku = `EDU-${course.code.toUpperCase()}`;
  const existing = course.productId
    ? await db().product.findFirst({ where: { id: course.productId }, select: { id: true } })
    : await db().product.findFirst({ where: { sku }, select: { id: true } });
  if (existing) {
    await db().product.update({ where: { id: existing.id }, data: set });
    if (!course.productId) await db().eduCourse.update({ where: { id: course.id }, data: { productId: existing.id } });
    return existing.id;
  }
  const p = await db().product.create({ data: { ...set, sku } });
  await db().eduCourse.update({ where: { id: course.id }, data: { productId: p.id } });
  return p.id;
}

educationRouter.get('/education/courses', requirePermission('education.batch.view'), async (req, res) => {
  const [items, strength] = await Promise.all([
    db().eduCourse.findMany({ where: { ...(req.query.all === 'true' ? {} : { status: 'active' as const }), ...search(req, ['name', 'code']) }, include: COURSE_INCLUDE, orderBy: { name: 'asc' } }),
    db().eduEnrolment.groupBy({ by: ['courseId'], where: { status: 'active' }, _count: { _all: true } }),
  ]);
  const n = new Map(strength.map((s) => [s.courseId, s._count._all]));
  res.json({ items: items.map((c) => ({ ...courseOut(c), activeStudents: n.get(c.id) ?? 0 })) });
});

educationRouter.post('/education/courses', requirePermission('education.batch.manage'), async (req, res) => {
  const input = parse(courseSchema, req.body);
  checkCourse(input);
  const { gst, plan, ...rest } = input;
  const c = await inTransaction(async () => {
    const created = await db().eduCourse.create({ data: { ...rest, code: input.code.toUpperCase(), ...gstCols(gst), plan: { create: planRows(plan) } } });
    await courseProduct(created);
    return created;
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another course has this code', { fields: { code: 'Already used' } });
    throw e;
  });
  await audit(req, { action: 'course.created', entity: 'course', entityId: c.id, summary: `Course ${c.name} (${gst.mode === 'exempt' ? 'GST exempt' : `GST ${gst.rate / 100}%`})` });
  res.status(201).json(courseOut((await db().eduCourse.findFirst({ where: { id: c.id }, include: COURSE_INCLUDE }))!));
});

educationRouter.patch('/education/courses/:id', requirePermission('education.batch.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Course');
  const input = parsePatch(courseSchema.omit({ code: true }).partial().extend({ status: z.enum(['active', 'archived']).optional() }), req.body);
  const before = await db().eduCourse.findFirst({ where: { id }, include: COURSE_INCLUDE });
  if (!before) throw notFound('Course');
  const merged = { feeMinor: input.feeMinor ?? before.feeMinor, gst: input.gst ?? { mode: before.gstMode, rate: before.gstRate }, plan: input.plan ?? before.plan };
  checkCourse(merged);
  const { gst, plan, ...rest } = input;
  const c = await inTransaction(async () => {
    if (plan) await db().eduCoursePlan.deleteMany({ where: { courseId: id } });
    const out = await db().eduCourse.update({ where: { id }, data: { ...rest, ...(gst ? gstCols(gst) : {}), ...(plan ? { plan: { create: planRows(plan) } } : {}) }, include: COURSE_INCLUDE });
    await courseProduct(out);
    return out;
  });
  await audit(req, { action: 'course.updated', entity: 'course', entityId: id, summary: `Course ${c.name} updated` });
  res.json(courseOut(c));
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
  const emps = await employeesByIds(ids);
  if (emps.length !== new Set(ids).size) throw new AppError('VALIDATION_FAILED', 'Choose faculty from the employee list', { fields: { facultyIds: 'Unknown employee' } });
  const byId = new Map(emps.map((e) => [e.id, e.name]));
  return ids.map((i) => byId.get(i)!);
}

/** Attendance per batch over a day range: sessions, marks, present (present or late) and absent marks. */
async function attendanceByBatch(batchIds: string[], from?: string, to?: string) {
  if (!batchIds.length) return new Map<string, { sessions: number; marked: number; present: number; absent: number }>();
  const rows = await rawQuery<{ batchId: string; sessions: number; marked: number; present: number; absent: number }>(Prisma.sql`
    SELECT s."batchId", count(DISTINCT s.id)::int AS sessions, count(m.id)::int AS marked,
           (count(*) FILTER (WHERE m.status IN ('present', 'late')))::int AS present,
           (count(*) FILTER (WHERE m.status = 'absent'))::int AS absent
    FROM edu_class_sessions s JOIN edu_attendance_marks m ON m."sessionId" = s.id AND m."organizationId" = s."organizationId"
    WHERE s."organizationId" = ${orgId()}::uuid AND s."batchId" = ANY(${batchIds}::uuid[])
      ${from ? Prisma.sql`AND s.date >= ${from}::date` : Prisma.empty} ${to ? Prisma.sql`AND s.date <= ${to}::date` : Prisma.empty}
    GROUP BY s."batchId"`);
  return new Map(rows.map((r) => [r.batchId, r]));
}

educationRouter.get('/education/batches', requirePermission('education.batch.view'), async (req, res) => {
  const q = searchText(req);
  // Faculty names are an array column: matched in SQL, the rest through the usual search.
  const byFaculty = q ? (await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM edu_batches WHERE "organizationId" = ${orgId()}::uuid AND array_to_string("facultyNames", ' ') ILIKE ${`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`}`)).map((r) => r.id) : [];
  const text = search(req, ['name', 'code', 'courseName']) as { OR?: Prisma.EduBatchWhereInput[] };
  const status = csv(req.query.status) as ('upcoming' | 'running' | 'completed' | 'cancelled')[] | undefined;
  const courseId = uid(req.query.courseId);
  const items = await db().eduBatch.findMany({
    where: { AND: [branchScope(req), text.OR ? { OR: [...text.OR, { id: { in: byFaculty } }] } : {}], ...(status ? { status: { in: status } } : {}), ...(courseId ? { courseId } : {}) },
    orderBy: [{ status: 'asc' }, { startTime: 'asc' }, { name: 'asc' }],
  });
  // Attendance % over the last 30 days, for the list's strength column.
  const att = await attendanceByBatch(items.map((b) => b.id), localDay(addDays(new Date(), -30)));
  res.json({ items: items.map((b) => { const a = att.get(b.id); return { ...b, attendanceRate30d: a?.marked ? Math.round((a.present * 10_000) / a.marked) : null }; }) });
});

educationRouter.get('/education/batches/:id', requirePermission('education.batch.view'), async (req, res) => {
  const b = await db().eduBatch.findFirst({ where: { id: idParam(req, 'id', 'Batch'), ...branchScope(req) } });
  if (!b) throw notFound('Batch');
  const roster = await db().eduEnrolment.findMany({ where: { batchId: b.id, status: 'active' }, select: { id: true, studentId: true, studentName: true, admissionNo: true, netFeeMinor: true, paidMinor: true }, orderBy: { studentName: 'asc' } });
  res.json({ batch: b, roster });
});

educationRouter.post('/education/batches', requirePermission('education.batch.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(batchSchema, req.body);
  const course = await db().eduCourse.findFirst({ where: { id: input.courseId, status: 'active' } });
  if (!course) throw notFound('Course');
  const b = await db().eduBatch.create({
    data: {
      ...input, code: input.code.toUpperCase(), courseName: course.name, facultyNames: await facultyNames(input.facultyIds),
      startDate: input.startDate ? atNoon(input.startDate) : null, endDate: input.endDate ? atNoon(input.endDate) : null,
    },
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another batch has this code', { fields: { code: 'Already used' } });
    throw e;
  });
  await audit(req, { action: 'batch.created', entity: 'batch', entityId: b.id, summary: `CourseBatch ${b.name} (${course.name}), ${input.capacity} seats` });
  res.status(201).json(b);
});

educationRouter.patch('/education/batches/:id', requirePermission('education.batch.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Batch');
  const input = parsePatch(batchSchema.omit({ branchId: true, courseId: true, code: true }).partial(), req.body);
  const b = await db().eduBatch.findFirst({ where: { id, ...branchScope(req) } });
  if (!b) throw notFound('Batch');
  if (input.capacity != null && input.capacity < b.enrolledCount) throw new AppError('VALIDATION_FAILED', `${b.enrolledCount} students are enrolled; capacity cannot be lower`, { fields: { capacity: 'Below current strength' } });
  const { startDate, endDate, ...rest } = input;
  const data: Prisma.EduBatchUpdateManyMutationInput = { ...rest };
  if (input.facultyIds) data.facultyNames = await facultyNames(input.facultyIds);
  if (startDate) data.startDate = atNoon(startDate);
  if (endDate) data.endDate = atNoon(endDate);
  // Guard on the count so a concurrent enrolment cannot slip past a capacity cut.
  const r = await db().eduBatch.updateMany({ where: { id, ...(input.capacity != null ? { enrolledCount: { lte: input.capacity } } : {}) }, data });
  if (r.count !== 1) throw new AppError('CONFLICT', 'The batch changed; reload');
  const out = (await db().eduBatch.findFirst({ where: { id } }))!;
  await audit(req, { action: 'batch.updated', entity: 'batch', entityId: id, summary: `CourseBatch ${out.name} updated` });
  res.json(out);
});

// ---------------------------------------------------------------- attendance

const MARK_SELECT = { studentId: true, enrolmentId: true, status: true } as const;

educationRouter.get('/education/batches/:id/attendance', requirePermission('education.attendance.view'), async (req, res) => {
  const b = await db().eduBatch.findFirst({ where: { id: idParam(req, 'id', 'Batch'), ...branchScope(req) } });
  if (!b) throw notFound('Batch');
  const date = typeof req.query.date === 'string' && DAY.test(req.query.date) ? req.query.date : localDay();
  const [roster, session] = await Promise.all([
    db().eduEnrolment.findMany({ where: { batchId: b.id, status: 'active', enrolledAt: { lte: new Date(`${date}T23:59:59.999`) } }, select: { id: true, studentId: true, studentName: true, admissionNo: true }, orderBy: { studentName: 'asc' } }),
    db().eduClassSession.findFirst({ where: { batchId: b.id, date: dayDate(date) }, include: { marks: { select: MARK_SELECT } } }),
  ]);
  const marks = new Map((session?.marks ?? []).map((m) => [m.studentId, m.status]));
  const window = (await loadPackSettings()).attendanceEditDays;
  const locked = daysBetween(date, localDay()) > window && !(await ctxFrom(req)).can('education.attendance.manage');
  res.json({
    batch: { id: b.id, name: b.name, courseName: b.courseName, days: b.days, startTime: b.startTime, endTime: b.endTime }, date, locked, editWindowDays: window,
    session: session ? { id: session.id, topic: session.topic, takenByName: session.takenByName, takenAt: session.takenAt } : null,
    students: roster.map((r) => ({ studentId: r.studentId, enrolmentId: r.id, name: r.studentName, admissionNo: r.admissionNo, status: marks.get(r.studentId) ?? null })),
  });
});

educationRouter.put('/education/batches/:id/attendance', requirePermission('education.attendance.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Batch');
  const input = parse(z.object({ date: z.string().regex(DAY, 'Use YYYY-MM-DD'), topic: optStr(160), marks: z.array(z.object({ studentId: objectId, status: z.enum(['present', 'absent', 'late', 'excused']) })).min(1, 'Mark at least one student').max(1000) }), req.body);
  if (input.date > localDay()) throw new AppError('VALIDATION_FAILED', 'Attendance cannot be marked for a future date', { fields: { date: 'In the future' } });
  const b = await db().eduBatch.findFirst({ where: { id, ...branchScope(req) } });
  if (!b) throw notFound('Batch');
  // Past days lock after the institute's window; changing them then needs attendance-manage rights.
  const window = (await loadPackSettings()).attendanceEditDays;
  const age = daysBetween(input.date, localDay());
  if (age > window && !(await ctxFrom(req)).can('education.attendance.manage')) {
    throw new AppError('FORBIDDEN', `Attendance older than ${window} day${window === 1 ? '' : 's'} is locked; ask someone who can manage attendance`, { permission: 'education.attendance.manage', lockedAfterDays: window });
  }
  const enrolments = await db().eduEnrolment.findMany({ where: { batchId: id, status: 'active', studentId: { in: input.marks.map((m) => m.studentId) } }, select: { id: true, studentId: true } });
  const byStudent = new Map(enrolments.map((e) => [e.studentId, e.id]));
  const stray = input.marks.find((m) => !byStudent.has(m.studentId));
  if (stray) throw new AppError('VALIDATION_FAILED', 'A marked student is not enrolled in this batch', { fields: { marks: stray.studentId } });
  const marks = [...new Map(input.marks.map((m) => [m.studentId, m])).values()].map((m) => ({ studentId: m.studentId, enrolmentId: byStudent.get(m.studentId)!, status: m.status }));
  const head = { branchId: b.branchId, topic: input.topic ?? null, takenBy: req.auth!.userId, takenByName: req.auth!.userName, takenAt: new Date() };
  const s = await inTransaction(async () => {
    const session = await db().eduClassSession.upsert({
      where: { organizationId_batchId_date: { organizationId: orgId(), batchId: id, date: dayDate(input.date) } },
      create: { batchId: id, date: dayDate(input.date), ...head },
      update: head,
    });
    await db().eduAttendanceMark.deleteMany({ where: { sessionId: session.id } });
    await db().eduAttendanceMark.createMany({ data: marks.map((m) => ({ sessionId: session.id, ...m })) });
    return session;
  });
  const present = marks.filter((m) => m.status === 'present' || m.status === 'late').length;
  await audit(req, { action: 'attendance.marked', entity: 'classSession', entityId: s.id, summary: `${b.name} ${input.date}: ${present}/${marks.length} present` });
  res.json({ ...s, date: dayStr(s.date), marks });
});

/** Month register: every session of the month with each student's mark (the paper register's grid). */
educationRouter.get('/education/batches/:id/register', requirePermission('education.attendance.view'), async (req, res) => {
  const b = await db().eduBatch.findFirst({ where: { id: idParam(req, 'id', 'Batch'), ...branchScope(req) } });
  if (!b) throw notFound('Batch');
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : localDay().slice(0, 7);
  const start = dayDate(`${month}-01`);
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const [sessions, roster] = await Promise.all([
    db().eduClassSession.findMany({ where: { batchId: b.id, date: { gte: start, lt: next } }, select: { date: true, topic: true, marks: { select: MARK_SELECT } }, orderBy: { date: 'asc' } }),
    db().eduEnrolment.findMany({ where: { batchId: b.id, status: 'active' }, select: { studentId: true, studentName: true, admissionNo: true }, orderBy: { studentName: 'asc' } }),
  ]);
  const rows = roster.map((r) => {
    const marks = sessions.map((s) => s.marks.find((m) => m.studentId === r.studentId)?.status ?? null);
    const counted = marks.filter(Boolean).length;
    const present = marks.filter((m) => m === 'present' || m === 'late').length;
    return { studentId: r.studentId, name: r.studentName, admissionNo: r.admissionNo, marks, rate: counted ? Math.round((present * 10_000) / counted) : null };
  });
  res.json({ month, dates: sessions.map((s) => dayStr(s.date)), topics: sessions.map((s) => s.topic ?? null), rows });
});

// ---------------------------------------------------------------- students & enrolments

const planSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('course') }),
  z.object({ kind: z.literal('one_time'), dueDate: z.string().regex(DAY).optional() }),
  z.object({ kind: z.literal('custom'), instalments: z.array(z.object({ label: z.string().trim().min(1).max(60), dueDate: z.string().regex(DAY, 'Use YYYY-MM-DD'), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero') })).min(1).max(24) }),
]);
const enrolSchema = z.object({ batchId: objectId, plan: planSchema.prefault({ kind: 'course' }) });

/** Enrols inside the caller's transaction. Capacity is enforced by a conditional increment on the batch. */
async function enrol(req: Request, student: { id: string; name: string; admissionNo: string; customerId: string }, input: z.infer<typeof enrolSchema>) {
  const batch = await db().eduBatch.findFirst({ where: { id: input.batchId, ...branchScope(req) } });
  if (!batch) throw notFound('Batch');
  if (!['upcoming', 'running'].includes(batch.status)) throw new AppError('INVALID_STATE', `CourseBatch ${batch.name} is ${batch.status}; it is not taking students`);
  const course = await db().eduCourse.findFirst({ where: { id: batch.courseId }, include: COURSE_INCLUDE });
  if (!course) throw notFound('Course');
  const seat = await rawExecute(Prisma.sql`
    UPDATE edu_batches SET "enrolledCount" = "enrolledCount" + 1, "updatedAt" = now()
    WHERE "organizationId" = ${orgId()}::uuid AND id = ${batch.id}::uuid AND "enrolledCount" < capacity`);
  if (seat !== 1) throw new AppError('CONFLICT', `CourseBatch ${batch.name} is full (${batch.capacity} seats)`, { capacity: batch.capacity });
  const today = new Date();
  const fee = course.feeMinor;
  let instalments: { label: string; dueDate: Date; amountMinor: number }[];
  if (input.plan.kind === 'one_time') instalments = [{ label: 'Full fee', dueDate: input.plan.dueDate ? atNoon(input.plan.dueDate) : addDays(today, 0), amountMinor: fee }];
  else if (input.plan.kind === 'custom') {
    instalments = input.plan.instalments.map((i) => ({ label: i.label, dueDate: atNoon(i.dueDate), amountMinor: i.amountMinor }));
    if (instalments.reduce((a, i) => a + i.amountMinor, 0) !== fee) throw new AppError('VALIDATION_FAILED', `Instalments must add up to the course fee of ${rupees(fee)}`, { fields: { 'plan.instalments': 'Does not add up' } });
  } else instalments = course.plan.length ? course.plan.map((p) => ({ label: p.label, dueDate: addDays(today, p.dueAfterDays), amountMinor: p.amountMinor })) : [{ label: 'Full fee', dueDate: addDays(today, 0), amountMinor: fee }];
  try {
    return await db().eduEnrolment.create({
      data: {
        studentId: student.id, studentName: student.name, admissionNo: student.admissionNo, customerId: student.customerId, branchId: batch.branchId,
        batchId: batch.id, batchName: batch.name, courseId: course.id, courseName: course.name, feeMinor: fee, netFeeMinor: fee, createdBy: req.auth!.userId,
        instalments: { create: instalments.map((i, lineNo) => ({ lineNo, ...i })) },
      },
      include: ENROLMENT_INCLUDE,
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError('CONFLICT', `${student.name} is already in ${batch.name}`);
    throw err;
  }
}

educationRouter.get('/education/students', requirePermission('education.student.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const batchId = uid(req.query.batchId);
  const where: Prisma.EduStudentWhereInput = {
    AND: [branchScope(req), search(req, ['name', 'admissionNo', 'phone', 'guardianName', 'guardianPhone'])],
    ...(typeof req.query.status === 'string' && ['active', 'completed', 'left'].includes(req.query.status) ? { status: req.query.status as 'active' | 'completed' | 'left' } : {}),
    ...(typeof req.query.batchId === 'string' ? { enrolments: { some: { batchId: batchId ?? '00000000-0000-0000-0000-000000000000', status: 'active' } } } : {}),
  };
  const [items, total] = await Promise.all([db().eduStudent.findMany({ where, orderBy: { name: 'asc' }, skip, take: limit }), db().eduStudent.count({ where })]);
  const enrols = await db().eduEnrolment.findMany({
    where: { studentId: { in: items.map((s) => s.id) }, status: { notIn: ['dropped', 'transferred'] } },
    select: { studentId: true, batchName: true, netFeeMinor: true, paidMinor: true, status: true, instalments: { select: { dueDate: true, amountMinor: true, paidMinor: true } } },
  });
  const now = new Date();
  const by = new Map<string, { batches: string[]; balanceMinor: number; overdueMinor: number }>();
  for (const e of enrols) {
    const x = by.get(e.studentId) ?? { batches: [], balanceMinor: 0, overdueMinor: 0 };
    if (e.status === 'active') x.batches.push(e.batchName ?? '');
    x.balanceMinor += e.netFeeMinor - e.paidMinor;
    x.overdueMinor += e.instalments.filter((i) => i.dueDate && i.dueDate <= now).reduce((a, i) => a + i.amountMinor - i.paidMinor, 0);
    by.set(e.studentId, x);
  }
  res.json({ items: items.map((s) => ({ ...studentOut(s), ...(by.get(s.id) ?? { batches: [], balanceMinor: 0, overdueMinor: 0 }) })), total, page: p, limit });
});

educationRouter.get('/education/students/:id', requirePermission('education.student.view'), async (req, res) => {
  const s = await db().eduStudent.findFirst({ where: { id: idParam(req, 'id', 'Student'), ...branchScope(req) } });
  if (!s) throw notFound('Student');
  const [enrolments, payer, marks] = await Promise.all([
    db().eduEnrolment.findMany({ where: { studentId: s.id }, include: ENROLMENT_INCLUDE, orderBy: [{ enrolledAt: 'desc' }, { id: 'desc' }] }),
    db().customer.findFirst({ where: { id: s.customerId }, select: { id: true, name: true, phone: true, balanceMinor: true } }),
    db().eduAttendanceMark.findMany({ where: { studentId: s.id }, select: { status: true, session: { select: { batchId: true, date: true, topic: true } } }, orderBy: { session: { date: 'desc' } }, take: 400 }),
  ]);
  const attendance = enrolments.map((e) => {
    const mine = marks.filter((x) => x.session.batchId === e.batchId);
    const present = mine.filter((x) => x.status === 'present' || x.status === 'late').length;
    return { batchId: e.batchId, batchName: e.batchName, sessions: mine.length, present, rate: mine.length ? Math.round((present * 10_000) / mine.length) : null, recent: mine.slice(0, 40).map((x) => ({ date: dayStr(x.session.date), status: x.status, topic: x.session.topic })) };
  });
  const invoiceIds = enrolments.flatMap((e) => e.receipts.map((r) => r.invoiceId));
  const invoices = await db().salesInvoice.findMany({
    where: { id: { in: invoiceIds } },
    select: { id: true, number: true, date: true, totalMinor: true, taxMinor: true, status: true, payments: { select: { method: true, amountMinor: true, reference: true }, orderBy: { lineNo: 'asc' } } },
  });
  res.json({ student: studentOut(s), payer, enrolments: enrolments.map(enrolmentOut), attendance, invoices });
});

const PHONE = z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined));
const studentSchema = z.object({
  branchId: objectId, name: z.string().trim().min(2, 'At least 2 characters').max(120), dob: z.string().regex(DAY).optional(), gender: z.enum(['female', 'male', 'other']).optional(),
  phone: PHONE,
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  school: optStr(120), address: optStr(300), notes: optStr(500),
  guardian: z.object({ name: optStr(120), relation: optStr(30), phone: PHONE }).prefault({}),
  customerId: objectId.optional(),
  enrol: enrolSchema.optional(),
});

const guardianCols = (g: { name?: string; relation?: string; phone?: string }) => ({ guardianName: g.name ?? null, guardianRelation: g.relation ?? null, guardianPhone: g.phone ?? null });

educationRouter.post('/education/students', requirePermission('education.student.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(studentSchema, req.body);
  const payerPhone = input.guardian.phone ?? input.phone;
  if (!input.customerId && !payerPhone) throw new AppError('VALIDATION_FAILED', "Enter the guardian's or student's phone, or choose the fee payer", { fields: { 'guardian.phone': 'Required to bill fees' } });
  const branch = await db().branch.findFirst({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    let customer = input.customerId
      ? await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null }, select: { id: true } })
      : await db().customer.findFirst({ where: { phone: payerPhone }, select: { id: true } });
    if (input.customerId && !customer) throw notFound('Fee payer');
    customer ??= await db().customer.create({ data: { name: input.guardian.name ?? input.name, phone: payerPhone, group: 'Parents & students' }, select: { id: true } });
    const admissionNo = await nextNumber('ADM', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth, pad: 4 });
    const { enrol: enrolInput, customerId: _c, dob, guardian, ...rest } = input;
    const s = await db().eduStudent.create({ data: { ...rest, ...guardianCols(guardian), dob: dob ? atNoon(dob) : null, admissionNo, customerId: customer.id, createdBy: req.auth!.userId } });
    const e = enrolInput ? await enrol(req, { id: s.id, name: s.name, admissionNo, customerId: customer.id }, enrolInput) : null;
    return { student: s, enrolment: e };
  });
  await audit(req, { action: 'student.admitted', entity: 'student', entityId: out.student.id, summary: `Admission ${out.student.admissionNo}: ${out.student.name}${out.enrolment ? ` into ${out.enrolment.batchName}` : ''}` });
  res.status(201).json({ student: studentOut(out.student), enrolment: out.enrolment ? enrolmentOut(out.enrolment) : null });
});

educationRouter.patch('/education/students/:id', requirePermission('education.student.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Student');
  const input = parsePatch(studentSchema.omit({ branchId: true, customerId: true, enrol: true }).partial().extend({ status: z.enum(['active', 'completed', 'left']).optional() }), req.body);
  const { guardian, dob, ...rest } = input;
  const r = await db().eduStudent.updateMany({ where: { id, ...branchScope(req) }, data: { ...rest, ...(guardian ? guardianCols(guardian) : {}), ...(dob ? { dob: atNoon(dob) } : {}) } });
  if (r.count !== 1) throw notFound('Student');
  const s = (await db().eduStudent.findFirst({ where: { id } }))!;
  await audit(req, { action: 'student.updated', entity: 'student', entityId: id, summary: `Student ${s.admissionNo} updated` });
  res.json(studentOut(s));
});

educationRouter.post('/education/enrolments', requirePermission('education.student.create'), async (req, res) => {
  const input = parse(enrolSchema.extend({ studentId: objectId }), req.body);
  const s = await db().eduStudent.findFirst({ where: { id: input.studentId, ...branchScope(req) } });
  if (!s) throw notFound('Student');
  if (s.status !== 'active') throw new AppError('INVALID_STATE', `${s.name} is marked ${s.status}`);
  const e = await inTransaction(() => enrol(req, { id: s.id, name: s.name, admissionNo: s.admissionNo, customerId: s.customerId }, input));
  await audit(req, { action: 'student.enrolled', entity: 'enrolment', entityId: e.id, summary: `${s.name} enrolled in ${e.batchName}` });
  res.status(201).json(enrolmentOut(e));
});

const outstanding = (i: { amountMinor: number; paidMinor: number }) => i.amountMinor - i.paidMinor;

/** Writes changed instalment amounts back, row by row (ids stay stable: receipts allocate to them). */
async function saveInstalments(before: { id: string; amountMinor: number; paidMinor: number }[], after: { id: string; amountMinor: number; paidMinor: number }[]) {
  for (const a of after) {
    const b = before.find((x) => x.id === a.id);
    if (b && b.amountMinor === a.amountMinor && b.paidMinor === a.paidMinor) continue;
    await db().eduInstalment.update({ where: { id: a.id }, data: { amountMinor: a.amountMinor, paidMinor: a.paidMinor } });
  }
}

/** One fewer student in the batch (never below zero). */
const freeSeat = (batchId: string) => db().eduBatch.updateMany({ where: { id: batchId, enrolledCount: { gt: 0 } }, data: { enrolledCount: { decrement: 1 } } });

educationRouter.post('/education/enrolments/:id/drop', requirePermission('education.student.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Enrolment');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const e = await findEnrolment({ id, ...branchScope(req) });
  if (!e) throw notFound('Enrolment');
  if (e.status !== 'active') throw new AppError('INVALID_STATE', 'This enrolment is not active');
  // Unbilled instalments are written down to what was paid: nothing is owed after leaving.
  const instalments = e.instalments.map((i) => ({ ...i, amountMinor: i.paidMinor }));
  const net = instalments.reduce((a, i) => a + i.amountMinor, 0);
  await inTransaction(async () => {
    const r = await db().eduEnrolment.updateMany({ where: { id, status: 'active', paidMinor: e.paidMinor }, data: { status: 'dropped', droppedAt: new Date(), dropReason: reason, netFeeMinor: net, concessionMinor: e.feeMinor - net } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The enrolment changed; reload');
    await saveInstalments(e.instalments, instalments);
    await freeSeat(e.batchId);
  });
  await audit(req, { action: 'student.dropped', entity: 'enrolment', entityId: id, summary: `${e.studentName} left ${e.batchName}: ${reason}` });
  res.json({ ok: true });
});

/** Concession or scholarship: lowers the unpaid instalments, latest first. Needs fee approval authority. */
educationRouter.post('/education/enrolments/:id/concession', requirePermission('education.fee.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Enrolment');
  const input = parse(z.object({ kind: z.enum(['concession', 'scholarship']), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const e = await findEnrolment({ id, ...branchScope(req) });
  if (!e) throw notFound('Enrolment');
  if (e.status !== 'active') throw new AppError('INVALID_STATE', 'Concessions apply to active enrolments only');
  const unpaid = e.instalments.reduce((a, i) => a + outstanding(i), 0);
  if (input.amountMinor > unpaid) throw new AppError('VALIDATION_FAILED', `Only ${rupees(unpaid)} is still unpaid`, { fields: { amountMinor: 'More than the unpaid fee' } });
  let left = input.amountMinor;
  const instalments = [...e.instalments].reverse().map((i) => {
    const cut = Math.min(left, outstanding(i));
    left -= cut;
    return { ...i, amountMinor: i.amountMinor - cut };
  }).reverse();
  await inTransaction(async () => {
    const r = await db().eduEnrolment.updateMany({ where: { id, paidMinor: e.paidMinor, netFeeMinor: e.netFeeMinor }, data: { netFeeMinor: e.netFeeMinor - input.amountMinor, concessionMinor: e.concessionMinor + input.amountMinor } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The fee changed; reload');
    await saveInstalments(e.instalments, instalments);
    await db().eduConcession.create({ data: { enrolmentId: id, ...input, at: new Date(), by: req.auth!.userName } });
  });
  await audit(req, { action: `fee.${input.kind}`, entity: 'enrolment', entityId: id, summary: `${input.kind === 'scholarship' ? 'Scholarship' : 'Concession'} of ${rupees(input.amountMinor)} for ${e.studentName} (${e.batchName}): ${input.reason}` });
  res.json(enrolmentOut((await findEnrolment({ id }))!));
});

// ---------------------------------------------------------------- refunds & batch transfers

/** Fee invoices behind an enrolment's money, newest first: its own receipts, then those of the batch it was transferred from. */
async function feeInvoices(e: EnrolmentRow) {
  const ids: string[] = [];
  let cur: EnrolmentRow | null = e;
  for (let hop = 0; cur && hop < 6; hop++) {
    ids.push(...[...cur.receipts].reverse().map((r) => r.invoiceId));
    cur = cur.transferFromEnrolmentId ? await findEnrolment({ id: cur.transferFromEnrolmentId }) : null;
  }
  const invs = await db().salesInvoice.findMany({
    where: { id: { in: ids }, kind: 'invoice', status: { not: 'void' } },
    select: { id: true, number: true, lines: { select: { lineNo: true, qtyMilli: true, returnedQtyMilli: true, totalMinor: true }, orderBy: { lineNo: 'asc' } } },
  });
  return ids.map((id) => invs.find((i) => i.id === id)).filter((i): i is NonNullable<typeof i> => Boolean(i));
}

type RefundNote = { creditNoteId: string; number: string; invoiceNumber: string; date: Date; amountMinor: number; method: string; reason: string; by: string | null };

/**
 * Refunds up to `amountMinor` of fees as credit notes against the fee invoices (latest first), paid out by
 * `method`. A part of an instalment line is refunded by quantity, so the refund can fall short of the amount
 * asked by less than one unit step of that line; the actual figure is returned and recorded.
 */
async function refundFees(ctx: Ctx, e: EnrolmentRow, input: { amountMinor: number; method: 'cash' | 'bank' | 'upi'; reason: string; key?: string }) {
  let left = input.amountMinor;
  const notes: RefundNote[] = [];
  for (const [n, inv] of (await feeInvoices(e)).entries()) {
    if (left <= 0) break;
    const lines: { index: number; qtyMilli: number }[] = [];
    let planned = 0;
    for (let k = inv.lines.length - 1; k >= 0 && planned < left; k--) {
      const l = inv.lines[k]!;
      const qtyLeft = l.qtyMilli - l.returnedQtyMilli;
      if (qtyLeft <= 0 || !l.qtyMilli) continue;
      const lineValue = Math.round((l.totalMinor * qtyLeft) / l.qtyMilli);
      const want = left - planned;
      const qty = lineValue <= want ? qtyLeft : Math.floor((qtyLeft * want) / Math.max(1, lineValue));
      if (qty <= 0) continue;
      lines.push({ index: l.lineNo - 1, qtyMilli: qty }); // lineNo is 1-based, index 0-based
      planned += Math.round((l.totalMinor * qty) / l.qtyMilli);
    }
    if (!lines.length) continue;
    const cn = await createReturn(ctx, inv.id, { lines, refundMethod: input.method, reason: `Fee refund — ${e.studentName} (${e.admissionNo}): ${input.reason}`, restock: false, idempotencyKey: input.key ? `${input.key}:${n}` : undefined });
    const amount = cn.totalMinor ?? 0;
    left -= amount;
    notes.push({ creditNoteId: cn.id, number: cn.number, invoiceNumber: inv.number, date: cn.date ?? new Date(), amountMinor: amount, method: input.method, reason: input.reason, by: ctx.userName ?? null });
  }
  const refunded = notes.reduce((a, x) => a + x.amountMinor, 0);
  if (refunded <= 0) throw new AppError('VALIDATION_FAILED', 'No fee receipt is left to refund against', { fields: { amountMinor: 'Nothing refundable' } });
  return { refunded, notes };
}

/** Lowers paid instalments by `amountMinor`, latest first; for a closed enrolment the plan comes down with them. */
function takeFromInstalments<T extends { amountMinor: number; paidMinor: number }>(instalments: T[], amountMinor: number, lowerPlan: boolean) {
  let left = amountMinor;
  return [...instalments].reverse().map((i) => {
    const cut = Math.min(left, i.paidMinor);
    left -= cut;
    return { ...i, paidMinor: i.paidMinor - cut, amountMinor: lowerPlan ? i.amountMinor - cut : i.amountMinor };
  }).reverse();
}

const refundSchema = z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount to refund'), method: z.enum(['cash', 'bank', 'upi']), reason: z.string().trim().min(3, 'Give a reason').max(300), preview: z.boolean().optional() });

/** Refund for a student who has left: credit notes against the fee invoices and the refund paid out; the instalments come down with it. */
educationRouter.post('/education/enrolments/:id/refund', requirePermission('education.fee.refund'), async (req, res) => {
  const input = parse(refundSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const e = await findEnrolment({ id: idParam(req, 'id', 'Enrolment'), ...branchScope(req) });
  if (!e) throw notFound('Enrolment');
  if (key && (await db().salesInvoice.findFirst({ where: { idempotencyKey: `${key}:0` }, select: { id: true } }))) { res.status(200).json(enrolmentOut(e)); return; }
  if (e.status !== 'dropped') throw new AppError('INVALID_STATE', e.status === 'active' ? 'Mark the student as leaving the batch before refunding fees' : `This enrolment is ${e.status}`);
  const refundable = e.paidMinor;
  if (input.amountMinor > refundable) throw new AppError('VALIDATION_FAILED', `Only ${rupees(refundable)} was paid on this enrolment`, { fields: { amountMinor: 'More than paid' } });
  if (input.preview) { res.json({ refundableMinor: refundable, amountMinor: input.amountMinor }); return; }
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const { refunded, notes } = await refundFees(ctx, e, { ...input, key });
    const r = await db().eduEnrolment.updateMany({ where: { id: e.id, status: 'dropped', paidMinor: e.paidMinor }, data: { netFeeMinor: e.netFeeMinor - refunded, paidMinor: { decrement: refunded } } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The enrolment changed; reload');
    await saveInstalments(e.instalments, takeFromInstalments(e.instalments, refunded, true));
    await db().eduRefund.createMany({ data: notes.map((x) => ({ enrolmentId: e.id, ...x })) });
    return { refunded, notes };
  });
  await audit(req, { action: 'fee.refunded', entity: 'enrolment', entityId: e.id, summary: `Refund ${rupees(out.refunded)} to ${e.studentName} (${e.batchName}) by ${input.method} — ${out.notes.map((n) => n.number).join(', ')}: ${input.reason}` });
  res.status(201).json(enrolmentOut((await findEnrolment({ id: e.id }))!));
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
  const e = await findEnrolment({ id: idParam(req, 'id', 'Enrolment'), ...branchScope(req) });
  if (!e) throw notFound('Enrolment');
  if (e.status !== 'active') throw new AppError('INVALID_STATE', 'Only an active enrolment can be transferred');
  if (e.batchId === input.toBatchId) throw new AppError('VALIDATION_FAILED', 'Choose a different batch', { fields: { toBatchId: 'Same batch' } });
  const target = await db().eduBatch.findFirst({ where: { id: input.toBatchId, ...branchScope(req) } });
  if (!target) throw notFound('Batch');
  const course = await db().eduCourse.findFirst({ where: { id: target.courseId } });
  if (!course) throw notFound('Course');
  const sameCourse = course.id === e.courseId;
  const concession = sameCourse ? Math.min(e.concessionMinor, course.feeMinor) : 0;
  const newNet = course.feeMinor - concession;
  const paid = e.paidMinor;
  const excess = Math.max(0, paid - newNet);
  const quote = { fromBatch: e.batchName, toBatch: target.name, newFeeMinor: course.feeMinor, concessionCarriedMinor: concession, newNetFeeMinor: newNet, paidMinor: paid, excessMinor: excess, dueAfterMinor: Math.max(0, newNet - paid) };
  if (input.preview) { res.json(quote); return; }
  if (excess > 0 && !input.refundMethod) throw new AppError('VALIDATION_FAILED', `${rupees(excess)} paid is more than the new fee; choose how to refund it`, { fields: { refundMethod: 'Required to refund the excess' }, ...quote });
  const student = await db().eduStudent.findFirst({ where: { id: e.studentId } });
  if (!student) throw notFound('Student');
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    let refunded = 0;
    let notes: RefundNote[] = [];
    if (excess > 0) ({ refunded, notes } = await refundFees(ctx, e, { amountMinor: excess, method: input.refundMethod!, reason: `Excess after moving to ${target.name}: ${input.reason}` }));
    const carried = paid - refunded;
    const fresh = await enrol(req, { id: student.id, name: student.name, admissionNo: student.admissionNo, customerId: student.customerId }, { batchId: input.toBatchId, plan: input.plan });
    // Concession comes off the latest instalments, money carried settles the earliest.
    let cut = concession;
    const lowered = [...fresh.instalments].reverse().map((i) => { const c = Math.min(cut, i.amountMinor); cut -= c; return { ...i, amountMinor: i.amountMinor - c, paidMinor: 0 }; }).reverse();
    let pay = Math.min(carried, newNet);
    const instalments = lowered.map((i) => { const p = Math.min(pay, i.amountMinor); pay -= p; return { ...i, paidMinor: p }; });
    const now = new Date();
    await saveInstalments(fresh.instalments, instalments);
    await db().eduEnrolment.update({
      where: { id: fresh.id },
      data: {
        concessionMinor: concession, netFeeMinor: newNet, paidMinor: Math.min(carried, newNet),
        transferFromEnrolmentId: e.id, transferFromBatchName: e.batchName, transferCarriedPaidMinor: carried, transferCarriedConcessionMinor: concession, transferAt: now, transferBy: req.auth!.userName, transferReason: input.reason,
        ...(concession ? { concessions: { create: { kind: 'concession', reason: `Carried from ${e.batchName}`, amountMinor: concession, at: now, by: req.auth!.userName } } } : {}),
      },
    });
    const r = await db().eduEnrolment.updateMany({
      where: { id: e.id, status: 'active', paidMinor: e.paidMinor },
      data: { status: 'transferred', netFeeMinor: carried, paidMinor: carried, transferToEnrolmentId: fresh.id, transferToBatchName: target.name, transferAt: now, transferBy: req.auth!.userName, transferReason: input.reason },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The enrolment changed; reload');
    await saveInstalments(e.instalments, takeFromInstalments(e.instalments, refunded, false).map((i) => ({ ...i, amountMinor: i.paidMinor })));
    if (notes.length) await db().eduRefund.createMany({ data: notes.map((x) => ({ enrolmentId: e.id, ...x })) });
    await freeSeat(e.batchId);
    return { enrolmentId: fresh.id, refunded };
  });
  await audit(req, { action: 'student.transferred', entity: 'enrolment', entityId: e.id, summary: `${e.studentName} moved ${e.batchName} → ${target.name}: ${rupees(paid - out.refunded)} carried${out.refunded ? `, ${rupees(out.refunded)} refunded` : ''}${quote.dueAfterMinor ? `, ${rupees(quote.dueAfterMinor)} more due` : ''} — ${input.reason}` });
  res.status(201).json({ ...quote, refundedMinor: out.refunded, enrolment: enrolmentOut((await findEnrolment({ id: out.enrolmentId }))!) });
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

function allocate(e: { instalments: { id: string; label: string; dueDate: Date | null; amountMinor: number; paidMinor: number }[] }, input: z.infer<typeof collectSchema>) {
  const open = [...e.instalments].filter((i) => outstanding(i) > 0).sort((a, b) => +(a.dueDate ?? 0) - +(b.dueDate ?? 0));
  if (input.allocations?.length) {
    return input.allocations.map((a) => {
      const i = e.instalments.find((x) => x.id === a.instalmentId);
      if (!i) throw new AppError('VALIDATION_FAILED', 'Unknown instalment', { fields: { allocations: a.instalmentId } });
      if (a.amountMinor > outstanding(i)) throw new AppError('VALIDATION_FAILED', `${i.label}: only ${rupees(outstanding(i))} is due`, { fields: { allocations: 'More than due' } });
      return { instalmentId: i.id, label: i.label || 'Fee', amountMinor: a.amountMinor };
    });
  }
  let left = input.amountMinor ?? 0;
  if (left <= 0) throw new AppError('VALIDATION_FAILED', 'Enter the amount being paid', { fields: { amountMinor: 'Required' } });
  const due = open.reduce((a, i) => a + outstanding(i), 0);
  if (left > due) throw new AppError('VALIDATION_FAILED', `Only ${rupees(due)} is due on this enrolment`, { fields: { amountMinor: 'More than the fee due' } });
  const out = [];
  for (const i of open) {
    if (left <= 0) break;
    const take = Math.min(left, outstanding(i));
    out.push({ instalmentId: i.id, label: i.label || 'Fee', amountMinor: take });
    left -= take;
  }
  return out;
}

/** Collects fees: one fully paid GST invoice to the payer, one line per instalment settled. `preview` quotes it. */
educationRouter.post('/education/fees/collect', requirePermission('education.fee.create'), async (req, res) => {
  const input = parse(collectSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (key && !input.preview) {
    const done = await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: INVOICE_INCLUDE });
    if (done) { res.status(200).json(invoiceOut(done)); return; }
  }
  const e = await findEnrolment({ id: input.enrolmentId, ...branchScope(req) });
  if (!e) throw notFound('Enrolment');
  if (e.status === 'dropped') throw new AppError('INVALID_STATE', 'This student has left the batch');
  if (e.status === 'transferred') throw new AppError('INVALID_STATE', `This student moved to ${e.transferToBatchName ?? 'another batch'}; collect against the new enrolment`);
  const course = await db().eduCourse.findFirst({ where: { id: e.courseId } });
  if (!course) throw notFound('Course');
  const alloc = allocate(e, input);
  const productId = await courseProduct(course);
  const lines = alloc.map((a) => ({ productId, qtyMilli: 1000, unitPriceMinor: a.amountMinor, name: `${e.courseName} — ${a.label} · ${e.studentName} (${e.admissionNo})`.slice(0, 160) }));
  const base = { branchId: e.branchId, customerId: e.customerId, lines };
  if (input.preview) {
    res.json({ ...(await quoteSale(await ctxFrom(req), base)), allocations: alloc });
    return;
  }
  const allocated = alloc.reduce((a, x) => a + x.amountMinor, 0);
  const sale = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const inv = await createSale(ctx, { ...base, payments: input.payments, idempotencyKey: key, source: { kind: 'education_fee', id: e.id, number: e.admissionNo ?? undefined }, trustedPrices: true, notes: `Fee receipt · ${e.studentName} (${e.admissionNo}) · ${e.batchName}` });
    if ((inv.balanceMinor ?? 0) > 0) throw new AppError('VALIDATION_FAILED', `Collect the full ${rupees(inv.totalMinor ?? 0)} for this receipt, or lower the amount`, { fields: { payments: 'Short' }, totalMinor: inv.totalMinor });
    const r = await db().eduEnrolment.updateMany({ where: { id: e.id, paidMinor: e.paidMinor, netFeeMinor: e.netFeeMinor }, data: { paidMinor: { increment: allocated } } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'Another collection was recorded for this student just now; reload');
    for (const a of alloc) await db().eduInstalment.update({ where: { id: a.instalmentId }, data: { paidMinor: { increment: a.amountMinor } } });
    await db().eduFeeReceipt.create({ data: { enrolmentId: e.id, invoiceId: inv.id, number: inv.number, date: inv.date ?? new Date(), amountMinor: allocated, allocations: { create: alloc } } });
    return inv;
  });
  await audit(req, { action: 'fee.collected', entity: 'enrolment', entityId: e.id, summary: `Fee ${rupees(allocated)} from ${e.studentName} (${e.batchName}) — invoice ${sale.number}` });
  res.status(201).json(sale);
});

// ---------------------------------------------------------------- dues & reports

const BUCKETS = [{ key: 'notDue', label: 'Not yet due' }, { key: 'd0_30', label: '0–30 days' }, { key: 'd31_60', label: '31–60 days' }, { key: 'd61_90', label: '61–90 days' }, { key: 'd90p', label: 'Over 90 days' }] as const;
const bucketOf = (days: number) => (days < 0 ? 'notDue' : days <= 30 ? 'd0_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90p');

educationRouter.get('/education/dues', requirePermission('education.fee.view'), async (req, res) => {
  const asOf = typeof req.query.asOf === 'string' && DAY.test(req.query.asOf) ? new Date(`${req.query.asOf}T23:59:59.999`) : new Date();
  const batchId = uid(req.query.batchId);
  const courseId = uid(req.query.courseId);
  const enrols = (await db().eduEnrolment.findMany({
    where: { ...branchScope(req), status: 'active', ...(batchId ? { batchId } : {}), ...(courseId ? { courseId } : {}) },
    include: { instalments: { orderBy: { lineNo: 'asc' } } },
  })).filter((e) => e.netFeeMinor > e.paidMinor);
  const students = new Map((await db().eduStudent.findMany({ where: { id: { in: enrols.map((e) => e.studentId) } }, select: { id: true, phone: true, guardianName: true, guardianPhone: true } })).map((s) => [s.id, s]));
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
    const st = students.get(e.studentId);
    const overdue = b.d0_30! + b.d31_60! + b.d61_90! + b.d90p!;
    return {
      enrolmentId: e.id, studentId: e.studentId, studentName: e.studentName, admissionNo: e.admissionNo, batchName: e.batchName, courseName: e.courseName,
      phone: st?.guardianPhone ?? st?.phone, guardianName: st?.guardianName, buckets: b, overdueMinor: overdue, balanceMinor: e.netFeeMinor - e.paidMinor,
      oldestDueDate: oldest as Date | null, daysOverdue: oldest ? Math.floor((+asOf - +(oldest as Date)) / 86_400_000) : null,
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
  const invoices = await db().salesInvoice.findMany({
    where: { ...branchScope(req), sourceKind: 'education_fee', kind: 'invoice', status: { not: 'void' }, date: { gte: from, lte: to } },
    select: { id: true, number: true, date: true, customerName: true, totalMinor: true, taxMinor: true, sourceId: true, payments: { select: { method: true, amountMinor: true }, orderBy: { lineNo: 'asc' } }, lines: { select: { productId: true, totalMinor: true, name: true }, orderBy: { lineNo: 'asc' } } },
    orderBy: { date: 'desc' },
  });
  const courses = new Map((await db().eduCourse.findMany({ where: { productId: { not: null } }, select: { name: true, productId: true } })).map((c) => [c.productId!, c.name]));
  const byDay = new Map<string, number>();
  const byCourse = new Map<string, number>();
  const byMethod = new Map<string, number>();
  for (const i of invoices) {
    const d = localDay(i.date);
    byDay.set(d, (byDay.get(d) ?? 0) + i.totalMinor);
    for (const l of i.lines) { const name = (l.productId && courses.get(l.productId)) || 'Other'; byCourse.set(name, (byCourse.get(name) ?? 0) + l.totalMinor); }
    for (const p of i.payments) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amountMinor);
  }
  const enrols = new Map((await db().eduEnrolment.findMany({ where: { id: { in: invoices.map((i) => i.sourceId).filter((x): x is string => Boolean(x)) } }, select: { id: true, studentName: true, admissionNo: true, batchName: true } })).map((e) => [e.id, e]));
  res.json({
    from, to, count: invoices.length, totalMinor: invoices.reduce((a, i) => a + i.totalMinor, 0), taxMinor: invoices.reduce((a, i) => a + i.taxMinor, 0),
    byDay: [...byDay.entries()].sort().map(([day, amountMinor]) => ({ day, amountMinor })),
    byCourse: [...byCourse.entries()].map(([name, amountMinor]) => ({ name, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor),
    byMethod: [...byMethod.entries()].map(([method, amountMinor]) => ({ method, amountMinor })),
    items: invoices.slice(0, 300).map((i) => { const e = i.sourceId ? enrols.get(i.sourceId) : undefined; return { id: i.id, number: i.number, date: i.date, payer: i.customerName, studentName: e?.studentName, admissionNo: e?.admissionNo, batchName: e?.batchName, totalMinor: i.totalMinor, methods: i.payments.map((p) => p.method) }; }),
  });
});

educationRouter.get('/education/reports/batches', requirePermission('education.report.view'), async (req, res) => {
  const { from, to } = period(req);
  const batches = await db().eduBatch.findMany({ where: { ...branchScope(req), status: { in: ['upcoming', 'running'] } }, orderBy: [{ courseName: 'asc' }, { name: 'asc' }] });
  const ids = batches.map((b) => b.id);
  const att = await attendanceByBatch(ids, localDay(from), localDay(to));
  const fees = ids.length ? await db().eduEnrolment.groupBy({ by: ['batchId'], where: { batchId: { in: ids }, status: 'active' }, _sum: { netFeeMinor: true, paidMinor: true } }) : [];
  const fee = new Map(fees.map((f) => [f.batchId, { net: Number(f._sum.netFeeMinor ?? 0), paid: Number(f._sum.paidMinor ?? 0) }]));
  res.json({
    from, to,
    items: batches.map((b) => {
      const a = att.get(b.id);
      const f = fee.get(b.id);
      return { id: b.id, name: b.name, courseName: b.courseName, facultyNames: b.facultyNames, timing: [b.startTime, b.endTime].filter(Boolean).join('–'), capacity: b.capacity, enrolled: b.enrolledCount, sessions: a?.sessions ?? 0, attendanceRate: a?.marked ? Math.round((a.present * 10_000) / a.marked) : null, absentMarks: a?.absent ?? 0, feeNetMinor: f?.net ?? 0, feePaidMinor: f?.paid ?? 0 };
    }),
  });
});
