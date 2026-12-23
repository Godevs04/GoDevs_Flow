import { Router, type Request } from 'express';
import { z } from 'zod';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit, diff } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { page, search } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, uuid, optStr, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { customFromBody } from '../customization/custom-fields';
import { leaveHold, onLeaveRequested } from '../customization/hooks';
import { applyLeaveApproval, leaveDates, leaveForEvents, restoreLeaveBalance } from './leave.service';
import { branchAllowed, branchFilter } from './hr-common';
import { attendanceOut, bankAndIds, day, EMPLOYEE_INCLUDE, employeeOut, holidayOut, leaveOut, monthDays, orgId } from './hr-out';
import { exitsRouter } from './exits.routes';
import { reimbursementsRouter } from './reimbursements.routes';
import { reviewsRouter } from './reviews.routes';

export const hrmRouter = Router();
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid', 'comp_off'] as const;
const EMPLOYEE_STATUSES = ['active', 'on_notice', 'exited'] as const;
const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
/** Values of a comma-separated query parameter that belong to `allowed`. */
const listOf = <T extends string>(v: unknown, allowed: readonly T[]) => (typeof v === 'string' ? v.split(',').filter((x): x is T => (allowed as readonly string[]).includes(x)) : []);

/** Pay, bank and ID details are visible only to people who can see payroll. */
const seesPay = (req: Request) => evaluate(req.auth!, 'payroll.run.view').allowed;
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
  department: optStr(60), designation: optStr(60), branchId: uuid.optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'intern']).default('full_time'),
  monthlyCtcMinor: minor.default(0), pfApplicable: z.boolean().default(true), esiApplicable: z.boolean().default(true), ptApplicable: z.boolean().default(true), tdsMonthlyMinor: minor.default(0),
  bank: z.object({ accountName: optStr(80), accountNo: z.string().trim().regex(/^\d{6,20}$/, 'Account number is 6–20 digits').optional().or(z.literal('').transform(() => undefined)), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC looks like HDFC0001234').optional().or(z.literal('').transform(() => undefined)) }).optional(),
  ids: z.object({ pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN looks like ABCDE1234F').optional().or(z.literal('').transform(() => undefined)), uan: optStr(12), esiNo: optStr(17) }).optional(),
  address: optStr(300), emergencyContact: optStr(120),
  weeklyOff: z.array(z.number().int().min(0).max(6)).max(3).default([0]),
  isCommissionEarner: z.boolean().default(false), commissionRate: rate.default(0),
  /** The staff login of this employee (for self-service claims and reviews); null unlinks. */
  userId: uuid.nullable().optional(),
  noticePeriodDays: z.number().int().min(0).max(365).nullable().optional(),
});

/** A login can belong to one employee only, and must be a user of this organisation. */
async function checkUserLink(userId: string | null | undefined, employeeId?: string) {
  if (!userId) return;
  if (!(await db().user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a user of this organisation', { fields: { userId: 'Not found' } });
  const other = await db().employee.findFirst({ where: { userId, status: { not: 'exited' }, ...(employeeId ? { id: { not: employeeId } } : {}) }, select: { name: true } });
  if (other) throw new AppError('CONFLICT', `This login is already linked to ${other.name}`, { fields: { userId: 'Already linked' } });
}

/** One employee, if they work at a branch the user can access (or at no particular branch). */
async function employeeInScope(req: Request, id: string) {
  const e = await db().employee.findFirst({ where: { id, ...branchFilter(req) }, select: { id: true, name: true } });
  if (!e) throw notFound('Employee');
  return e;
}

async function checkBranch(req: Request, branchId: string | undefined) {
  if (!branchAllowed(req, branchId)) throw new AppError('FORBIDDEN', 'You do not have access to this branch', { branchId });
  if (branchId && !(await db().branch.findUnique({ where: { id: branchId }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a branch of this organisation', { fields: { branchId: 'Not found' } });
}

/** Next automatic employee code (EMP0001, EMP0002, … per organisation, never reset). */
async function nextEmployeeCode() {
  const [row] = await rawQuery<{ value: number }>(Prisma.sql`
    INSERT INTO sequences ("organizationId", key, value) VALUES (${orgId()}::uuid, 'employee-code', 1)
    ON CONFLICT ("organizationId", key) DO UPDATE SET value = sequences.value + 1
    RETURNING value`);
  return `EMP${String(row!.value).padStart(4, '0')}`;
}

const loadEmployee = async (id: string) => {
  const e = await db().employee.findUnique({ where: { id }, include: EMPLOYEE_INCLUDE });
  return e ? employeeOut(e) : null;
};

hrmRouter.get('/employees', requirePermission('hrm.employee.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const status = listOf(req.query.status, EMPLOYEE_STATUSES);
  const where: Prisma.EmployeeWhereInput = {
    AND: [search(req, ['name', 'code', 'phone', 'designation', 'department']), branchFilter(req)],
    status: { in: status.length ? status : ['active', 'on_notice'] },
    ...(typeof req.query.department === 'string' && req.query.department ? { department: req.query.department } : {}),
  };
  const canPay = seesPay(req);
  const [items, total, departments] = await Promise.all([
    db().employee.findMany({ where, orderBy: { name: 'asc' }, skip, take: limit, include: { leaveBalances: EMPLOYEE_INCLUDE.leaveBalances } }),
    db().employee.count({ where }),
    db().employee.findMany({ where: { status: { not: 'exited' }, department: { not: null }, ...branchFilter(req) }, distinct: ['department'], select: { department: true } }),
  ]);
  res.json({
    items: items.map((e) => redact(employeeOut(e) as Record<string, unknown>, canPay)), total, page: p, limit,
    departments: departments.map((d) => d.department!).filter(Boolean).sort(),
  });
});

hrmRouter.get('/employees/:id', requirePermission('hrm.employee.view'), async (req, res) => {
  const e = (await loadEmployee((await employeeInScope(req, idParam(req, 'id', 'Employee'))).id))!;
  const month = new Date().toISOString().slice(0, 7);
  const [attendance, leaves] = await Promise.all([
    db().attendance.findMany({ where: { employeeId: e.id, date: monthDays(month) }, orderBy: { date: 'asc' } }),
    db().leaveRequest.findMany({ where: { employeeId: e.id }, orderBy: { from: 'desc' }, take: 20 }),
  ]);
  res.json({ employee: redact(e as Record<string, unknown>, seesPay(req)), attendance: attendance.map(attendanceOut), leaves: leaves.map(leaveOut) });
});

hrmRouter.post('/employees', requirePermission('hrm.employee.create'), async (req, res) => {
  const input = parse(employeeSchema, req.body);
  await checkUserLink(input.userId);
  await checkBranch(req, input.branchId);
  const custom = await customFromBody(req, 'employee');
  const code = input.code?.toUpperCase() || (await nextEmployeeCode());
  const { bank: _b, ids: _i, joinDate, dob, userId, noticePeriodDays, code: _c, ...rest } = input;
  try {
    const e = await inTransaction(async (tx) => {
      const row = await tx.employee.create({
        data: {
          ...rest, ...bankAndIds(input), code, userId: userId ?? null, noticePeriodDays: noticePeriodDays ?? null,
          joinDate: day(joinDate), dob: dob ? day(dob) : null, ...(custom && { custom: custom as Prisma.InputJsonValue }),
          leaveBalances: { create: [{ leaveType: 'casual', balanceMilli: 12_000 }, { leaveType: 'sick', balanceMilli: 12_000 }, { leaveType: 'earned', balanceMilli: 0 }] },
        },
        include: EMPLOYEE_INCLUDE,
      });
      await audit(req, { action: 'employee.created', entity: 'employee', entityId: row.id, summary: `Employee ${row.name} (${code}) added` });
      return employeeOut(row);
    });
    res.status(201).json(redact(e, seesPay(req)));
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError('VALIDATION_FAILED', 'Another employee has this code', { fields: { code: 'Already used' } });
    throw err;
  }
});

hrmRouter.patch('/employees/:id', requirePermission('hrm.employee.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Employee');
  const input = parsePatch(employeeSchema.partial(), req.body);
  await employeeInScope(req, id);
  const before = (await loadEmployee(id))!;
  const payFields = ['monthlyCtcMinor', 'bank', 'ids', 'tdsMonthlyMinor', 'pfApplicable', 'esiApplicable', 'ptApplicable', 'commissionRate'] as const;
  if (payFields.some((f) => f in input) && !evaluate(req.auth!, 'payroll.structure.manage').allowed) throw new AppError('FORBIDDEN', 'Only payroll managers can change pay details', { permission: 'payroll.structure.manage' });
  if ('userId' in input) await checkUserLink(input.userId, id);
  await checkBranch(req, input.branchId);
  const custom = await customFromBody(req, 'employee', before);
  const { bank: _b, ids: _i, joinDate, dob, code, ...rest } = input;
  const data: Prisma.EmployeeUncheckedUpdateInput = {
    ...rest, ...bankAndIds(input),
    ...(custom && { custom: custom as Prisma.InputJsonValue }),
    ...(joinDate ? { joinDate: day(joinDate) } : {}),
    ...(dob ? { dob: day(dob) } : {}),
    ...(code ? { code: code.toUpperCase() } : {}),
  };
  try {
    const e = await inTransaction(async (tx) => {
      const row = employeeOut(await tx.employee.update({ where: { id }, data, include: EMPLOYEE_INCLUDE }));
      const changes = diff(before as never, row as never, ['name', 'designation', 'department', 'branchId', 'monthlyCtcMinor', 'employmentType', 'userId']);
      if (Object.keys(changes).length) await audit(req, { action: 'monthlyCtcMinor' in changes ? 'payroll.salary_changed' : 'employee.updated', entity: 'employee', entityId: id, changes, summary: `Employee ${row.name} updated` });
      return row;
    });
    res.json(redact(e, seesPay(req)));
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError('VALIDATION_FAILED', 'Another employee has this code', { fields: { code: 'Already used' } });
    throw err;
  }
});

hrmRouter.post('/employees/:id/exit', requirePermission('hrm.employee.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Employee');
  const input = parse(z.object({ exitDate: z.string().regex(DAY), reason: z.string().trim().min(3).max(300), notice: z.boolean().default(false) }), req.body);
  await employeeInScope(req, id);
  // When a full-and-final settlement is under way, it alone decides when the employee has exited.
  if (await db().exitSettlement.findFirst({ where: { employeeId: id, status: { in: ['notice', 'computed', 'approved'] } }, select: { id: true } })) throw new AppError('CONFLICT', 'A full and final settlement is in progress for this employee; finish it under Exits');
  const r = await db().employee.updateMany({ where: { id, status: { not: 'exited' } }, data: { status: input.notice ? 'on_notice' : 'exited', exitDate: day(input.exitDate), exitReason: input.reason } });
  if (r.count !== 1) {
    if (!(await db().employee.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Employee');
    throw new AppError('INVALID_STATE', 'This employee has already exited');
  }
  const e = (await loadEmployee(id))!;
  await audit(req, { action: 'employee.exit', entity: 'employee', entityId: id, summary: `${e.name} ${input.notice ? 'on notice' : 'exited'} from ${input.exitDate}: ${input.reason}` });
  res.json(redact(e, seesPay(req)));
});

hrmRouter.post('/employees/:id/documents', requirePermission('hrm.employee.edit'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(80), kind: z.enum(['id_proof', 'address_proof', 'offer_letter', 'certificate', 'other']), note: optStr(200) }), req.body);
  const id = idParam(req, 'id', 'Employee');
  await employeeInScope(req, id);
  await db().employeeDocument.create({ data: { ...input, employeeId: id } });
  res.status(201).json(await db().employeeDocument.findMany({ where: { employeeId: id }, ...EMPLOYEE_INCLUDE.documents }));
});

// ---------------------------------------------------------------- attendance

const ATT_STATUS = ['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off'] as const;

hrmRouter.get('/attendance', requirePermission('hrm.attendance.view'), async (req, res) => {
  const date = typeof req.query.date === 'string' && DAY.test(req.query.date) ? req.query.date : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [employees, marks, holiday, leaves] = await Promise.all([
    db().employee.findMany({ where: { status: { in: ['active', 'on_notice'] }, joinDate: { lte: day(date) }, ...branchFilter(req) }, select: { id: true, name: true, code: true, designation: true, department: true, weeklyOff: true }, orderBy: { name: 'asc' } }),
    db().attendance.findMany({ where: { date: day(date) } }),
    db().holiday.findUnique({ where: { organizationId_date: { organizationId: orgId(), date: day(date) } } }),
    db().leaveRequest.findMany({ where: { status: 'approved', from: { lte: day(date) }, to: { gte: day(date) } }, select: { employeeId: true, type: true } }),
  ]);
  const dow = new Date(`${date}T12:00:00`).getDay();
  const byEmp = new Map(marks.map((m) => [m.employeeId, attendanceOut(m)]));
  const onLeave = new Map(leaves.map((l) => [l.employeeId, l.type]));
  res.json({
    date, holiday: holiday ? holidayOut(holiday) : null,
    rows: employees.map((e) => {
      const m = byEmp.get(e.id);
      const suggested = holiday ? 'holiday' : onLeave.has(e.id) ? 'leave' : e.weeklyOff.includes(dow) ? 'week_off' : null;
      return { employee: e, mark: m ?? null, suggested, leaveType: onLeave.get(e.id) };
    }),
  });
});

hrmRouter.get('/attendance/month', requirePermission('hrm.attendance.view'), async (req, res) => {
  const month = typeof req.query.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month) ? req.query.month : new Date().toISOString().slice(0, 7);
  const [employees, marks, holidays] = await Promise.all([
    db().employee.findMany({ where: { status: { in: ['active', 'on_notice'] }, ...branchFilter(req) }, select: { id: true, name: true, code: true, designation: true }, orderBy: { name: 'asc' } }),
    db().attendance.findMany({ where: { date: monthDays(month), employee: branchFilter(req) }, select: { employeeId: true, date: true, status: true } }),
    db().holiday.findMany({ where: { date: monthDays(month) }, orderBy: { date: 'asc' } }),
  ]);
  const grid: Record<string, Record<string, string>> = {};
  for (const m of marks) (grid[m.employeeId] ??= {})[m.date.toISOString().slice(0, 10)] = m.status;
  res.json({ month, employees, grid, holidays: holidays.map(holidayOut) });
});

hrmRouter.post('/attendance', requirePermission('hrm.attendance.create'), async (req, res) => {
  const input = parse(z.object({
    date: z.string().regex(DAY),
    entries: z.array(z.object({ employeeId: uuid, status: z.enum(ATT_STATUS), checkIn: z.string().regex(/^\d{2}:\d{2}$/).optional(), checkOut: z.string().regex(/^\d{2}:\d{2}$/).optional(), overtimeMinutes: z.number().int().min(0).max(960).default(0), note: optStr(140) })).min(1).max(1000),
  }), req.body);
  if (input.date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new AppError('VALIDATION_FAILED', 'Attendance cannot be marked for future dates');
  const ids = [...new Set(input.entries.map((e) => e.employeeId))];
  const found = await db().employee.findMany({ where: { id: { in: ids }, ...branchFilter(req) }, select: { id: true, name: true, status: true, exitDate: true } });
  if (found.length !== ids.length) throw new AppError('VALIDATION_FAILED', 'One or more employees were not found', { fields: { entries: 'Unknown employee' } });
  const left = found.filter((x) => x.status === 'exited' && x.exitDate && x.exitDate < day(input.date));
  if (left.length) throw new AppError('VALIDATION_FAILED', `${left.map((x) => x.name).join(', ')} left before ${input.date}; attendance cannot be marked after the last working day`);
  const existing = await db().attendance.count({ where: { date: day(input.date), employeeId: { in: ids } } });
  if (existing && !evaluate(req.auth!, 'hrm.attendance.edit').allowed) throw new AppError('FORBIDDEN', 'Attendance for this day is already marked; editing needs permission', { permission: 'hrm.attendance.edit' });
  await inTransaction(async (tx) => {
    for (const e of input.entries) {
      const mark = { status: e.status, checkIn: e.checkIn ?? null, checkOut: e.checkOut ?? null, overtimeMinutes: e.overtimeMinutes, note: e.note ?? null, markedBy: req.auth!.userName };
      await tx.attendance.upsert({ where: { organizationId_employeeId_date: { organizationId: orgId(), employeeId: e.employeeId, date: day(input.date) } }, update: mark, create: { employeeId: e.employeeId, date: day(input.date), ...mark } });
    }
    await audit(req, { action: 'attendance.marked', entity: 'attendance', summary: `Attendance for ${input.date}: ${input.entries.length} employee(s)` });
  });
  res.json({ saved: input.entries.length });
});

// ---------------------------------------------------------------- leave

function leaveDays(from: string, to: string, half: boolean) {
  const d = Math.round((+new Date(`${to}T12:00:00`) - +new Date(`${from}T12:00:00`)) / 86_400_000) + 1;
  return half ? 500 : d * 1000;
}

hrmRouter.get('/leave', requirePermission('hrm.leave.view'), async (req, res) => {
  const status = listOf(req.query.status, LEAVE_STATUSES);
  const [items, balances] = await Promise.all([
    db().leaveRequest.findMany({ where: { ...(status.length ? { status: { in: status } } : {}), ...(req.auth!.branchAccess.all ? {} : { employeeId: { in: (await db().employee.findMany({ where: branchFilter(req), select: { id: true } })).map((e) => e.id) } }) }, orderBy: { createdAt: 'desc' }, take: 300 }),
    db().employee.findMany({ where: { status: { not: 'exited' }, ...branchFilter(req) }, select: { id: true, name: true, code: true, leaveBalances: EMPLOYEE_INCLUDE.leaveBalances }, orderBy: { name: 'asc' } }),
  ]);
  res.json({
    items: items.map(leaveOut),
    balances: balances.map(({ leaveBalances, ...b }) => ({ ...b, leaveBalance: Object.fromEntries(leaveBalances.map((x) => [x.leaveType, x.balanceMilli])) })),
  });
});

hrmRouter.post('/leave', requirePermission('hrm.leave.create'), async (req, res) => {
  const input = parse(z.object({ employeeId: uuid, type: z.enum(LEAVE_TYPES), from: z.string().regex(DAY), to: z.string().regex(DAY), halfDay: z.boolean().default(false), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  if (input.to < input.from) throw new AppError('VALIDATION_FAILED', 'End date is before start date', { fields: { to: 'Before start' } });
  if (input.halfDay && input.from !== input.to) throw new AppError('VALIDATION_FAILED', 'A half day must be a single date');
  const e = await employeeInScope(req, input.employeeId);
  const days = leaveDays(input.from, input.to, input.halfDay);
  const { row, replayed } = await once(req, (idempotencyKey) => db().leaveRequest.findFirst({ where: { idempotencyKey } }), async (idempotencyKey) => {
    const overlap = await db().leaveRequest.findFirst({ where: { employeeId: e.id, status: { in: ['pending', 'approved'] }, from: { lte: day(input.to) }, to: { gte: day(input.from) } } });
    if (overlap) throw new AppError('CONFLICT', `Overlaps leave already requested from ${leaveOut(overlap).from} to ${leaveOut(overlap).to}`);
    return db().leaveRequest.create({ data: { ...input, idempotencyKey, from: day(input.from), to: day(input.to), employeeName: e.name, daysMilli: days } });
  });
  const l = leaveOut(row);
  if (replayed) return void res.status(201).json(l);
  await audit(req, { action: 'leave.requested', entity: 'leaveRequest', entityId: l.id, summary: `${e.name}: ${days / 1000} day(s) ${input.type} leave from ${input.from}` });
  await onLeaveRequested(req, await leaveForEvents(l));
  res.status(201).json(l);
});

hrmRouter.post('/leave/:id/:decision', requirePermission('hrm.leave.view'), async (req, res) => {
  const decision = String(req.params.decision);
  if (!['approve', 'reject', 'cancel'].includes(decision)) throw notFound('Route');
  const perm = decision === 'approve' ? 'hrm.leave.approve' : decision === 'reject' ? 'hrm.leave.reject' : 'hrm.leave.create';
  if (!evaluate(req.auth!, perm).allowed) throw new AppError('FORBIDDEN', 'You cannot do this', { permission: perm });
  const id = idParam(req, 'id', 'Leave request');
  const { note } = parse(z.object({ note: optStr(200) }), req.body ?? {});
  const row = await db().leaveRequest.findUnique({ where: { id } });
  if (!row) throw notFound('Leave request');
  await employeeInScope(req, row.employeeId);
  const l = leaveOut(row);
  const allowed = decision === 'cancel' ? ['pending', 'approved'] : ['pending'];
  if (!allowed.includes(l.status)) throw new AppError('INVALID_STATE', `This request is already ${l.status}`);
  const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'cancelled';
  if (decision === 'approve') {
    const hold = await leaveHold(req, await leaveForEvents(l));
    if (hold) throw hold;
  }
  let out;
  if (decision === 'approve') {
    out = await applyLeaveApproval(l, { userName: req.auth!.userName }, note);
  } else {
    out = await inTransaction(async (tx) => {
      const u = await tx.leaveRequest.updateMany({ where: { id, status: l.status }, data: { status, decidedBy: req.auth!.userName, decidedAt: new Date(), decisionNote: note } });
      if (u.count !== 1) throw new AppError('CONFLICT', 'This leave request changed; reload');
      if (decision === 'cancel' && l.status === 'approved') {
        await restoreLeaveBalance(l);
        // Cancelled approved leave comes off attendance.
        await tx.attendance.deleteMany({ where: { employeeId: l.employeeId, date: { in: leaveDates(l).map(day) }, status: { in: ['leave', 'half_day'] } } });
      }
      return leaveOut(await tx.leaveRequest.findUniqueOrThrow({ where: { id } }));
    });
  }
  await audit(req, { action: `leave.${status}`, entity: 'leaveRequest', entityId: id, summary: `${l.employeeName}'s ${l.type} leave ${status}` });
  res.json(out);
});

// ---------------------------------------------------------------- holidays

hrmRouter.get('/holidays', requirePermission('hrm.holiday.view'), async (req, res) => {
  const year = typeof req.query.year === 'string' && /^\d{4}$/.test(req.query.year) ? req.query.year : String(new Date().getFullYear());
  const items = await db().holiday.findMany({ where: { date: { gte: day(`${year}-01-01`), lte: day(`${year}-12-31`) } }, orderBy: { date: 'asc' } });
  res.json({ items: items.map(holidayOut) });
});

hrmRouter.post('/holidays', requirePermission('hrm.holiday.manage'), async (req, res) => {
  const input = parse(z.object({ date: z.string().regex(DAY), name: z.string().trim().min(2).max(80), optional: z.boolean().default(false) }), req.body);
  try {
    res.status(201).json(holidayOut(await db().holiday.create({ data: { ...input, date: day(input.date) } })));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'There is already a holiday on this date', { fields: { date: 'Taken' } });
    throw e;
  }
});

hrmRouter.delete('/holidays/:id', requirePermission('hrm.holiday.manage'), async (req, res) => {
  await db().holiday.deleteMany({ where: { id: idParam(req, 'id', 'Holiday') } });
  res.status(204).end();
});

// ---------------------------------------------------------------- reimbursements, reviews, exits
hrmRouter.use(reimbursementsRouter, reviewsRouter, exitsRouter);
