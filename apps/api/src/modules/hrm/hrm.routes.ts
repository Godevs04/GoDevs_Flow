import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { evaluate } from '@godevsflow/shared/permissions';
import { audit, diff } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { page, search } from '../../lib/list';
import { minor, objectId, optStr, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Attendance, Employee, Holiday, LEAVE_TYPES, LeaveRequest } from '../../models/industry';
import { Sequence, User } from '../../models';
import { customFromBody } from '../customization/custom-fields';
import { leaveHold, onLeaveRequested } from '../customization/hooks';
import { ExitSettlement } from '../../models/hr';
import { exitsRouter } from './exits.routes';
import { reimbursementsRouter } from './reimbursements.routes';
import { reviewsRouter } from './reviews.routes';

export const hrmRouter = Router();
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Pay, bank and ID details are visible only to people who can see payroll. */
function redact<T extends Record<string, unknown>>(e: T, canPay: boolean): T {
  if (canPay) return e;
  const { monthlyCtcMinor, bank, ids, tdsMonthlyMinor, commissionRate, ...rest } = e as Record<string, unknown>;
  void monthlyCtcMinor; void bank; void ids; void tdsMonthlyMinor; void commissionRate;
  return rest as T;
}

const employeeSchema = z.object({
  code: z.string().trim().max(20).optional(),
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: optStr(20), email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  gender: z.enum(['female', 'male', 'other']).optional(), dob: optStr(10),
  joinDate: z.string().regex(DAY, 'Choose the joining date'),
  department: optStr(60), designation: optStr(60), branchId: objectId.optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern']).default('full_time'),
  monthlyCtcMinor: minor.default(0), pfApplicable: z.boolean().default(true), esiApplicable: z.boolean().default(true), ptApplicable: z.boolean().default(true), tdsMonthlyMinor: minor.default(0),
  bank: z.object({ accountName: optStr(80), accountNo: z.string().trim().regex(/^\d{6,20}$/, 'Account number is 6–20 digits').optional().or(z.literal('').transform(() => undefined)), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC looks like HDFC0001234').optional().or(z.literal('').transform(() => undefined)) }).optional(),
  ids: z.object({ pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN looks like ABCDE1234F').optional().or(z.literal('').transform(() => undefined)), uan: optStr(12), esiNo: optStr(17) }).optional(),
  address: optStr(300), emergencyContact: optStr(120),
  weeklyOff: z.array(z.number().int().min(0).max(6)).max(3).default([0]),
  isCommissionEarner: z.boolean().default(false), commissionRate: rate.default(0),
  /** The staff login of this employee (for self-service claims and reviews); null unlinks. */
  userId: objectId.nullable().optional(),
  noticePeriodDays: z.number().int().min(0).max(365).nullable().optional(),
});

/** A login can belong to one employee only, and must be a user of this organisation. */
async function checkUserLink(userId: string | null | undefined, employeeId?: Types.ObjectId) {
  if (!userId) return;
  if (!(await User.exists({ _id: userId }))) throw new AppError('VALIDATION_FAILED', 'Choose a user of this organisation', { fields: { userId: 'Not found' } });
  const other = await Employee.findOne({ userId, ...(employeeId ? { _id: { $ne: employeeId } } : {}), status: { $ne: 'exited' } }, { name: 1 }).lean();
  if (other) throw new AppError('CONFLICT', `This login is already linked to ${other.name}`, { fields: { userId: 'Already linked' } });
}

hrmRouter.get('/employees', requirePermission('hrm.employee.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const filter: Record<string, unknown> = { ...search(req, ['name', 'code', 'phone', 'designation', 'department']) };
  filter.status = typeof req.query.status === 'string' && req.query.status ? { $in: req.query.status.split(',') } : { $in: ['active', 'on_notice'] };
  if (typeof req.query.department === 'string' && req.query.department) filter.department = req.query.department;
  const canPay = evaluate(req.auth!, 'payroll.run.view').allowed;
  const [items, total, departments] = await Promise.all([Employee.find(filter, { documents: 0 }).sort({ name: 1 }).skip(skip).limit(limit).lean(), Employee.countDocuments(filter), Employee.distinct('department', { status: { $ne: 'exited' } })]);
  res.json({ items: items.map((e) => redact(e as Record<string, unknown>, canPay)), total, page: p, limit, departments: departments.filter(Boolean).sort() });
});

hrmRouter.get('/employees/:id', requirePermission('hrm.employee.view'), async (req, res) => {
  const e = await Employee.findById(idParam(req, 'id', 'Employee')).lean();
  if (!e) throw notFound('Employee');
  const month = new Date().toISOString().slice(0, 7);
  const [attendance, leaves] = await Promise.all([Attendance.find({ employeeId: e._id, date: { $regex: `^${month}` } }).sort({ date: 1 }).lean(), LeaveRequest.find({ employeeId: e._id }).sort({ from: -1 }).limit(20).lean()]);
  res.json({ employee: redact(e as Record<string, unknown>, evaluate(req.auth!, 'payroll.run.view').allowed), attendance, leaves });
});

hrmRouter.post('/employees', requirePermission('hrm.employee.create'), async (req, res) => {
  const input = parse(employeeSchema, req.body);
  await checkUserLink(input.userId);
  const custom = await customFromBody(req, 'employee');
  let code = input.code?.toUpperCase();
  if (!code) {
    const s = await Sequence.findOneAndUpdate({ key: 'employee-code' }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
    code = `EMP${String(s!.value).padStart(4, '0')}`;
  }
  try {
    const [e] = await Employee.create([{ ...input, userId: input.userId ?? undefined, noticePeriodDays: input.noticePeriodDays ?? undefined, ...(custom && { custom }), code, joinDate: new Date(input.joinDate), dob: input.dob ? new Date(input.dob) : undefined, leaveBalance: { casual: 12000, sick: 12000, earned: 0 } }]);
    await audit(req, { action: 'employee.created', entity: 'employee', entityId: e!._id, summary: `Employee ${e!.name} (${code}) added` });
    res.status(201).json(e);
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError('VALIDATION_FAILED', 'Another employee has this code', { fields: { code: 'Already used' } });
    throw err;
  }
});

hrmRouter.patch('/employees/:id', requirePermission('hrm.employee.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Employee');
  const input = parsePatch(employeeSchema.partial(), req.body);
  const before = await Employee.findById(id).lean();
  if (!before) throw notFound('Employee');
  const payFields = ['monthlyCtcMinor', 'bank', 'ids', 'tdsMonthlyMinor', 'pfApplicable', 'esiApplicable', 'ptApplicable', 'commissionRate'] as const;
  if (payFields.some((f) => f in input) && !evaluate(req.auth!, 'payroll.structure.manage').allowed) throw new AppError('FORBIDDEN', 'Only payroll managers can change pay details', { permission: 'payroll.structure.manage' });
  if ('userId' in input) await checkUserLink(input.userId, id);
  const set: Record<string, unknown> = { ...input };
  const unset: Record<string, 1> = {};
  for (const k of ['userId', 'noticePeriodDays'] as const) if (k in input && input[k] == null) { delete set[k]; unset[k] = 1; }
  const custom = await customFromBody(req, 'employee', before);
  if (custom) set.custom = custom;
  if (input.joinDate) set.joinDate = new Date(input.joinDate);
  if (input.dob) set.dob = new Date(input.dob);
  if (input.code) set.code = input.code.toUpperCase();
  const e = await Employee.findOneAndUpdate({ _id: id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' }).lean();
  const changes = diff(before as never, e as never, ['name', 'designation', 'department', 'branchId', 'monthlyCtcMinor', 'employmentType', 'userId']);
  if (Object.keys(changes).length) await audit(req, { action: 'monthlyCtcMinor' in changes ? 'payroll.salary_changed' : 'employee.updated', entity: 'employee', entityId: id, changes, summary: `Employee ${e!.name} updated` });
  res.json(e);
});

hrmRouter.post('/employees/:id/exit', requirePermission('hrm.employee.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Employee');
  const input = parse(z.object({ exitDate: z.string().regex(DAY), reason: z.string().trim().min(3).max(300), notice: z.boolean().default(false) }), req.body);
  // When a full-and-final settlement is under way, it alone decides when the employee has exited.
  if (await ExitSettlement.exists({ employeeId: id, status: { $in: ['notice', 'computed', 'approved'] } })) throw new AppError('CONFLICT', 'A full and final settlement is in progress for this employee; finish it under Exits');
  const e = await Employee.findOneAndUpdate({ _id: id, status: { $ne: 'exited' } }, { $set: { status: input.notice ? 'on_notice' : 'exited', exitDate: new Date(input.exitDate), exitReason: input.reason } }, { returnDocument: 'after' }).lean();
  if (!e) throw new AppError('INVALID_STATE', 'This employee has already exited');
  await audit(req, { action: 'employee.exit', entity: 'employee', entityId: id, summary: `${e.name} ${input.notice ? 'on notice' : 'exited'} from ${input.exitDate}: ${input.reason}` });
  res.json(e);
});

hrmRouter.post('/employees/:id/documents', requirePermission('hrm.employee.edit'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(80), kind: z.enum(['id_proof', 'address_proof', 'offer_letter', 'certificate', 'other']), note: optStr(200) }), req.body);
  const e = await Employee.findOneAndUpdate({ _id: idParam(req, 'id', 'Employee') }, { $push: { documents: { ...input, addedAt: new Date() } } }, { returnDocument: 'after' }).lean();
  if (!e) throw notFound('Employee');
  res.status(201).json(e.documents);
});

// ---------------------------------------------------------------- attendance

hrmRouter.get('/attendance', requirePermission('hrm.attendance.view'), async (req, res) => {
  const date = typeof req.query.date === 'string' && DAY.test(req.query.date) ? req.query.date : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [employees, marks, holiday, leaves] = await Promise.all([
    Employee.find({ status: { $in: ['active', 'on_notice'] }, joinDate: { $lte: new Date(`${date}T23:59:59`) } }, { name: 1, code: 1, designation: 1, department: 1, weeklyOff: 1 }).sort({ name: 1 }).lean(),
    Attendance.find({ date }).lean(),
    Holiday.findOne({ date }).lean(),
    LeaveRequest.find({ status: 'approved', from: { $lte: date }, to: { $gte: date } }, { employeeId: 1, type: 1 }).lean(),
  ]);
  const dow = new Date(`${date}T12:00:00`).getDay();
  const byEmp = new Map(marks.map((m) => [String(m.employeeId), m]));
  const onLeave = new Map(leaves.map((l) => [String(l.employeeId), l.type]));
  res.json({
    date, holiday,
    rows: employees.map((e) => {
      const m = byEmp.get(String(e._id));
      const suggested = holiday ? 'holiday' : onLeave.has(String(e._id)) ? 'leave' : e.weeklyOff?.includes(dow) ? 'week_off' : null;
      return { employee: e, mark: m ?? null, suggested, leaveType: onLeave.get(String(e._id)) };
    }),
  });
});

hrmRouter.get('/attendance/month', requirePermission('hrm.attendance.view'), async (req, res) => {
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : new Date().toISOString().slice(0, 7);
  const [employees, marks, holidays] = await Promise.all([
    Employee.find({ status: { $in: ['active', 'on_notice'] } }, { name: 1, code: 1, designation: 1 }).sort({ name: 1 }).lean(),
    Attendance.find({ date: { $regex: `^${month}` } }, { employeeId: 1, date: 1, status: 1 }).lean(),
    Holiday.find({ date: { $regex: `^${month}` } }).lean(),
  ]);
  const grid: Record<string, Record<string, string>> = {};
  for (const m of marks) (grid[String(m.employeeId)] ??= {})[m.date] = m.status;
  res.json({ month, employees, grid, holidays });
});

hrmRouter.post('/attendance', requirePermission('hrm.attendance.create'), async (req, res) => {
  const input = parse(z.object({
    date: z.string().regex(DAY),
    entries: z.array(z.object({ employeeId: objectId, status: z.enum(['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off']), checkIn: z.string().regex(/^\d{2}:\d{2}$/).optional(), checkOut: z.string().regex(/^\d{2}:\d{2}$/).optional(), overtimeMinutes: z.number().int().min(0).max(960).default(0), note: optStr(140) })).min(1).max(1000),
  }), req.body);
  if (input.date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new AppError('VALIDATION_FAILED', 'Attendance cannot be marked for future dates');
  const left = await Employee.find({ _id: { $in: input.entries.map((e) => new Types.ObjectId(e.employeeId)) }, status: 'exited', exitDate: { $lt: new Date(`${input.date}T00:00:00Z`) } }, { name: 1 }).lean();
  if (left.length) throw new AppError('VALIDATION_FAILED', `${left.map((x) => x.name).join(', ')} left before ${input.date}; attendance cannot be marked after the last working day`);
  const existing = await Attendance.countDocuments({ date: input.date, employeeId: { $in: input.entries.map((e) => new Types.ObjectId(e.employeeId)) } });
  if (existing && !evaluate(req.auth!, 'hrm.attendance.edit').allowed) throw new AppError('FORBIDDEN', 'Attendance for this day is already marked; editing needs permission', { permission: 'hrm.attendance.edit' });
  for (const e of input.entries) await Attendance.updateOne({ employeeId: new Types.ObjectId(e.employeeId), date: input.date }, { $set: { status: e.status, checkIn: e.checkIn, checkOut: e.checkOut, overtimeMinutes: e.overtimeMinutes, note: e.note, markedBy: req.auth!.userName } }, { upsert: true });
  await audit(req, { action: 'attendance.marked', entity: 'attendance', summary: `Attendance for ${input.date}: ${input.entries.length} employee(s)` });
  res.json({ saved: input.entries.length });
});

// ---------------------------------------------------------------- leave

function leaveDays(from: string, to: string, half: boolean) {
  const d = Math.round((+new Date(`${to}T12:00:00`) - +new Date(`${from}T12:00:00`)) / 86_400_000) + 1;
  return half ? 500 : d * 1000;
}

hrmRouter.get('/leave', requirePermission('hrm.leave.view'), async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await LeaveRequest.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const balances = await Employee.find({ status: { $ne: 'exited' } }, { name: 1, code: 1, leaveBalance: 1 }).sort({ name: 1 }).lean();
  res.json({ items, balances });
});

hrmRouter.post('/leave', requirePermission('hrm.leave.create'), async (req, res) => {
  const input = parse(z.object({ employeeId: objectId, type: z.enum(LEAVE_TYPES), from: z.string().regex(DAY), to: z.string().regex(DAY), halfDay: z.boolean().default(false), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  if (input.to < input.from) throw new AppError('VALIDATION_FAILED', 'End date is before start date', { fields: { to: 'Before start' } });
  if (input.halfDay && input.from !== input.to) throw new AppError('VALIDATION_FAILED', 'A half day must be a single date');
  const e = await Employee.findById(input.employeeId, { name: 1, leaveBalance: 1 }).lean();
  if (!e) throw notFound('Employee');
  const overlap = await LeaveRequest.findOne({ employeeId: e._id, status: { $in: ['pending', 'approved'] }, from: { $lte: input.to }, to: { $gte: input.from } }).lean();
  if (overlap) throw new AppError('CONFLICT', `Overlaps leave already requested from ${overlap.from} to ${overlap.to}`);
  const days = leaveDays(input.from, input.to, input.halfDay);
  const [l] = await LeaveRequest.create([{ ...input, employeeName: e.name, daysMilli: days }]);
  await audit(req, { action: 'leave.requested', entity: 'leaveRequest', entityId: l!._id, summary: `${e.name}: ${days / 1000} day(s) ${input.type} leave from ${input.from}` });
  await onLeaveRequested(req, l!);
  res.status(201).json(l);
});

hrmRouter.post('/leave/:id/:decision', requirePermission('hrm.leave.view'), async (req, res) => {
  const decision = String(req.params.decision);
  if (!['approve', 'reject', 'cancel'].includes(decision)) throw notFound('Route');
  const perm = decision === 'approve' ? 'hrm.leave.approve' : decision === 'reject' ? 'hrm.leave.reject' : 'hrm.leave.create';
  if (!evaluate(req.auth!, perm).allowed) throw new AppError('FORBIDDEN', 'You cannot do this', { permission: perm });
  const id = idParam(req, 'id', 'Leave request');
  const { note } = parse(z.object({ note: optStr(200) }), req.body ?? {});
  const l = await LeaveRequest.findById(id).lean();
  if (!l) throw notFound('Leave request');
  const allowed = decision === 'cancel' ? ['pending', 'approved'] : ['pending'];
  if (!allowed.includes(l.status)) throw new AppError('INVALID_STATE', `This request is already ${l.status}`);
  const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'cancelled';
  if (decision === 'approve') {
    const hold = await leaveHold(req, l);
    if (hold) throw hold;
  }
  if (decision === 'approve' && l.type !== 'unpaid') {
    const r = await Employee.updateOne({ _id: l.employeeId, [`leaveBalance.${l.type}`]: { $gte: l.daysMilli } }, { $inc: { [`leaveBalance.${l.type}`]: -(l.daysMilli ?? 0) } });
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', `${l.employeeName} does not have enough ${l.type} leave. Approve it as unpaid instead.`);
  }
  if (decision === 'cancel' && l.status === 'approved' && l.type !== 'unpaid') await Employee.updateOne({ _id: l.employeeId }, { $inc: { [`leaveBalance.${l.type}`]: l.daysMilli ?? 0 } });
  const out = await LeaveRequest.findOneAndUpdate({ _id: id, status: l.status }, { $set: { status, decidedBy: req.auth!.userName, decidedAt: new Date(), decisionNote: note } }, { returnDocument: 'after' }).lean();
  // Approved leave is reflected in attendance day by day.
  if (status === 'approved' || (decision === 'cancel' && l.status === 'approved')) {
    const days: string[] = [];
    for (let d = new Date(`${l.from}T12:00:00`); d <= new Date(`${l.to}T12:00:00`); d = new Date(d.getTime() + 86_400_000)) days.push(d.toISOString().slice(0, 10));
    if (status === 'approved') for (const date of days) await Attendance.updateOne({ employeeId: l.employeeId, date }, { $set: { status: l.halfDay ? 'half_day' : 'leave', note: `${l.type} leave${l.type === 'unpaid' ? ' (unpaid)' : ''}`, markedBy: req.auth!.userName } }, { upsert: true });
    else await Attendance.deleteMany({ employeeId: l.employeeId, date: { $in: days }, status: { $in: ['leave', 'half_day'] } });
  }
  await audit(req, { action: `leave.${status}`, entity: 'leaveRequest', entityId: id, summary: `${l.employeeName}'s ${l.type} leave ${status}` });
  res.json(out);
});

// ---------------------------------------------------------------- holidays

hrmRouter.get('/holidays', requirePermission('hrm.holiday.view'), async (req, res) => {
  const year = typeof req.query.year === 'string' && /^\d{4}$/.test(req.query.year) ? req.query.year : String(new Date().getFullYear());
  res.json({ items: await Holiday.find({ date: { $regex: `^${year}` } }).sort({ date: 1 }).lean() });
});

hrmRouter.post('/holidays', requirePermission('hrm.holiday.manage'), async (req, res) => {
  const input = parse(z.object({ date: z.string().regex(DAY), name: z.string().trim().min(2).max(80), optional: z.boolean().default(false) }), req.body);
  try {
    const [h] = await Holiday.create([input]);
    res.status(201).json(h);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'There is already a holiday on this date', { fields: { date: 'Taken' } });
    throw e;
  }
});

hrmRouter.delete('/holidays/:id', requirePermission('hrm.holiday.manage'), async (req, res) => {
  await Holiday.deleteOne({ _id: idParam(req, 'id', 'Holiday') });
  res.status(204).end();
});

// ---------------------------------------------------------------- reimbursements, reviews, exits
hrmRouter.use(reimbursementsRouter, reviewsRouter, exitsRouter);
