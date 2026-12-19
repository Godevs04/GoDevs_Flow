/**
 * Employee exits and the full-and-final (F&F) settlement.
 *
 *   notice ──compute──▶ computed ──approve──▶ approved ──pay──▶ paid (employee exited)
 *      └──────────── cancel (resignation withdrawn) ────────────┘ (before approval only)
 *
 * The settlement pays salary for the days worked in the month of the last working day (earlier
 * months go through the normal payroll run), leave encashment, notice pay in lieu (termination) or
 * notice-shortfall recovery (resignation), gratuity, and approved claims not yet paid; it recovers
 * outstanding salary advances. Every rate comes from the organisation's settlement rules.
 * Approval posts the accrual; payment posts the bank entry and marks the employee exited, after
 * which no payroll run picks them up.
 */
import { Router, type Request } from 'express';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { computeGratuity, computeLeaveEncashment, computePayslip, daysInMonth, DEFAULT_FNF_POLICY, inclusiveDays, noticeShortfall, perDayAmount, serviceLength, type FnfPolicy, type PayslipLine } from '@godevsflow/shared/payroll';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Organization } from '../../models';
import { ExitSettlement, Reimbursement, SettlementPolicy } from '../../models/hr';
import { Attendance, Employee, Payslip, SalaryAdvance } from '../../models/industry';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { paidDays, payrollSettings } from '../payroll/payroll.service';
import { branchAllowed, branchFilter, DAY, idemKey, rupees, todayIST } from './hr-common';

export const exitsRouter = Router();

// ------------------------------------------------------------------ settlement rules

const basis = z.enum(['basic', 'gross']);
const policySchema = z.object({
  leaveEncashment: z.object({ enabled: z.boolean(), leaveTypes: z.array(z.enum(['casual', 'sick', 'earned', 'comp_off'])).max(4), maxDaysMilli: z.number().int().min(0).max(1_000_000).nullable(), basis, dayDivisor: z.number().int().min(1).max(31) }),
  noticePay: z.object({ defaultNoticeDays: z.number().int().min(0).max(365), basis, dayDivisor: z.number().int().min(1).max(31), recoverShortfall: z.boolean(), payInLieuOnTermination: z.boolean() }),
  gratuity: z.object({ enabled: z.boolean(), eligibilityYears: z.number().int().min(0).max(40), fixedTermEligibilityYears: z.number().int().min(0).max(40).nullable(), daysPerYear: z.number().int().min(1).max(60), dayDivisor: z.number().int().min(1).max(31), basis, roundUpAfterMonths: z.number().int().min(0).max(11), capMinor: minor.nullable() }),
});

export async function settlementPolicy(): Promise<{ policy: FnfPolicy; version: number; saved: boolean }> {
  const s = await SettlementPolicy.findOne({}).lean();
  return { policy: (s?.policy as FnfPolicy | undefined) ?? DEFAULT_FNF_POLICY, version: s?.version ?? 0, saved: Boolean(s) };
}

exitsRouter.get('/exits/policy', requirePermission('hrm.exit.view'), async (_req, res) => res.json(await settlementPolicy()));

exitsRouter.put('/exits/policy', requirePermission('payroll.structure.manage'), async (req, res) => {
  const policy = parse(policySchema, req.body);
  const cur = await settlementPolicy();
  const s = await SettlementPolicy.findOneAndUpdate({}, { $set: { policy, version: cur.version + 1, updatedBy: req.auth!.userId } }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: 'settlement_policy.changed', entity: 'settlementPolicy', summary: `Settlement rules saved as version ${s!.version}`, changes: { policy: { from: cur.policy, to: policy } } });
  res.json({ policy: s!.policy, version: s!.version, saved: true });
});

// ------------------------------------------------------------------ list / detail

async function loadExit(req: Request) {
  const x = await ExitSettlement.findById(idParam(req, 'id', 'Exit')).lean();
  if (!x || !branchAllowed(req, x.branchId)) throw notFound('Exit');
  return x;
}

exitsRouter.get('/exits', requirePermission('hrm.exit.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchFilter(req) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await ExitSettlement.find(filter, { salaryPeriods: 0, policy: 0 }).sort({ lastWorkingDay: -1 }).limit(200).lean();
  res.json({ items });
});

exitsRouter.get('/exits/:id', requirePermission('hrm.exit.view'), async (req, res) => {
  const x = await loadExit(req);
  const [org, branch] = await Promise.all([Organization.findById(req.auth!.organizationId, { name: 1, legalName: 1, address: 1, gstin: 1, phone: 1, logoUrl: 1 }).lean(), x.branchId ? Branch.findById(x.branchId, { name: 1, address: 1 }).lean() : null]);
  res.json({ exit: x, company: { name: org?.legalName ?? org?.name, tradeName: org?.name, address: branch?.address ?? org?.address, branchName: branch?.name, logoUrl: org?.logoUrl } });
});

// ------------------------------------------------------------------ record the exit

const startSchema = z.object({
  employeeId: objectId,
  type: z.enum(['resignation', 'termination', 'retirement']),
  noticeDate: z.string().regex(DAY, 'Choose the date notice was given'),
  lastWorkingDay: z.string().regex(DAY, 'Choose the last working day'),
  noticePeriodDays: z.number().int().min(0).max(365).optional(),
  reason: z.string().trim().min(3, 'Give the reason').max(300),
});

exitsRouter.post('/exits', requirePermission('hrm.exit.create'), async (req, res) => {
  const input = parse(startSchema, req.body);
  if (input.lastWorkingDay < input.noticeDate) throw new AppError('VALIDATION_FAILED', 'The last working day is before the notice date', { fields: { lastWorkingDay: 'Before notice' } });
  const e = await Employee.findById(input.employeeId).lean();
  if (!e || !branchAllowed(req, e.branchId)) throw notFound('Employee');
  if (e.status === 'exited') throw new AppError('INVALID_STATE', `${e.name} has already left`);
  const join = e.joinDate.toISOString().slice(0, 10);
  if (input.noticeDate < join) throw new AppError('VALIDATION_FAILED', `${e.name} joined on ${join}`, { fields: { noticeDate: 'Before joining' } });
  if (await ExitSettlement.exists({ employeeId: e._id, status: { $in: ['notice', 'computed', 'approved', 'paid'] } })) throw new AppError('CONFLICT', `An exit is already recorded for ${e.name}`);
  const { policy } = await settlementPolicy();
  const noticeDays = input.noticePeriodDays ?? e.noticePeriodDays ?? policy.noticePay.defaultNoticeDays;
  const n = noticeShortfall({ noticeDate: input.noticeDate, lastWorkingDay: input.lastWorkingDay, noticeDays });
  const x = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'FNF', { fyStartMonth: ctx.settings.fyStartMonth });
    const [doc] = await ExitSettlement.create([{
      number, employeeId: e._id, branchId: e.branchId ?? undefined, type: input.type, reason: input.reason, noticeDate: input.noticeDate, lastWorkingDay: input.lastWorkingDay,
      noticePeriodDays: noticeDays, noticeServedDays: n.servedDays, shortfallDays: n.shortfallDays, noticePayInLieu: input.type === 'termination' ? policy.noticePay.payInLieuOnTermination : false,
      employee: { code: e.code, name: e.name, designation: e.designation, department: e.department, joinDate: join, pan: e.ids?.pan, uan: e.ids?.uan, bankAccount: e.bank?.accountNo ? `••••${e.bank.accountNo.slice(-4)}` : undefined, employmentType: e.employmentType },
      createdBy: req.auth!.userId,
    }], { session });
    await Employee.updateOne({ _id: e._id }, { $set: { status: 'on_notice', exitDate: new Date(input.lastWorkingDay), exitReason: `${input.type}: ${input.reason}` } }, { session });
    return doc!;
  });
  await audit(req, { action: 'employee.exit_recorded', entity: 'exitSettlement', entityId: x._id, branchId: e.branchId ?? undefined, summary: `${e.name}: ${input.type}, notice ${input.noticeDate}, last working day ${input.lastWorkingDay}` });
  res.status(201).json(x);
});

// ------------------------------------------------------------------ compute

const computeSchema = z.object({
  waiveNoticeRecovery: z.boolean().optional(),
  noticePayInLieu: z.boolean().optional(),
  adjustments: z.array(z.object({ name: z.string().trim().min(2).max(80), kind: z.enum(['earning', 'deduction']), amountMinor: minor.refine((v) => v > 0, 'More than zero') })).max(10).optional(),
});

const addLine = (list: PayslipLine[], line: PayslipLine) => {
  if (!line.amountMinor) return;
  const hit = list.find((l) => l.code === line.code);
  if (hit) hit.amountMinor += line.amountMinor;
  else list.push({ ...line });
};

const monthOf = (d: string) => d.slice(0, 7);
const prevMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 2, 1));
  return d.toISOString().slice(0, 7);
};

async function compute(x: Awaited<ReturnType<typeof loadExit>>, opts: z.infer<typeof computeSchema>) {
  const e = await Employee.findById(x.employeeId).lean();
  if (!e) throw notFound('Employee');
  const cfg = await payrollSettings();
  const { policy } = await settlementPolicy();
  const join = e.joinDate.toISOString().slice(0, 10);
  const lwd = x.lastWorkingDay;
  const lwdMonth = monthOf(lwd);
  const fixedTerm = e.employmentType === 'contract';
  const slipOf = (paidDaysMilli: number, days: number) => computePayslip({ monthlyCtcMinor: e.monthlyCtcMinor ?? 0, components: cfg.components, statutory: cfg.statutory, daysInMonth: days, paidDaysMilli, pfApplicable: e.pfApplicable ?? true, esiApplicable: e.esiApplicable ?? true, ptApplicable: e.ptApplicable ?? true });
  const full = slipOf(30_000, 30);
  const monthly = { basic: full.earnings.find((l) => l.code === 'BASIC')?.amountMinor ?? 0, gross: full.grossMinor };

  const earnings: PayslipLine[] = [];
  const deductions: PayslipLine[] = [];
  const employer: PayslipLine[] = [];
  const salaryPeriods = [];

  // Salary for the days worked in the final month (unless a payroll run already covers it).
  const slips = await Payslip.find({ employeeId: e._id }, { period: 1, runId: 1 }).lean();
  const coveredFinal = slips.some((p) => p.period >= lwdMonth);
  if (!coveredFinal) {
    const before = prevMonth(lwdMonth);
    const hadPayroll = slips.length > 0;
    if (hadPayroll && join.slice(0, 7) <= before && !slips.some((p) => p.period === before)) throw new AppError('INVALID_STATE', `Run payroll for ${before} first; the settlement pays only the final month`);
    const [y, m] = lwdMonth.split('-').map(Number) as [number, number];
    const dim = daysInMonth(y, m);
    const marks = await Attendance.find({ employeeId: e._id, date: { $regex: `^${lwdMonth}` } }, { date: 1, status: 1, note: 1 }).lean();
    const pd = paidDays(lwdMonth, dim, cfg.daysBasis, marks, join, lwd);
    const slip = slipOf(pd.paid, pd.days);
    const worked = inclusiveDays(pd.from, pd.to);
    salaryPeriods.push({ period: lwdMonth, from: pd.from, to: pd.to, daysInMonth: pd.days, paidDaysMilli: pd.paid, grossMinor: slip.grossMinor });
    addLine(earnings, { code: 'SALARY', name: `Salary ${pd.from} to ${pd.to} (${(pd.paid / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} of ${pd.days} paid days, ${worked} on roll)`, amountMinor: slip.grossMinor });
    for (const d of slip.deductions) addLine(deductions, d);
    for (const r of slip.employer) addLine(employer, r);
  }

  // Leave encashment
  const bal = (e.leaveBalance ?? {}) as unknown as Record<string, number>;
  const balance = policy.leaveEncashment.leaveTypes.reduce((a, t) => a + Math.max(0, Number(bal[t] ?? 0)), 0);
  const enc = computeLeaveEncashment({ basisMonthlyMinor: monthly[policy.leaveEncashment.basis], balanceMilli: balance, policy: policy.leaveEncashment });
  addLine(earnings, { code: 'LEAVE_ENC', name: `Leave encashment (${(enc.daysMilli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} days)`, amountMinor: enc.amountMinor });

  // Notice
  const waive = opts.waiveNoticeRecovery ?? x.waiveNoticeRecovery ?? false;
  const inLieu = opts.noticePayInLieu ?? x.noticePayInLieu ?? false;
  const shortfall = x.shortfallDays ?? 0;
  const noticeAmount = perDayAmount(monthly[policy.noticePay.basis], shortfall * 1000, policy.noticePay.dayDivisor);
  if (shortfall > 0 && x.type === 'resignation' && policy.noticePay.recoverShortfall && !waive) addLine(deductions, { code: 'NOTICE_REC', name: `Notice shortfall recovery (${shortfall} days)`, amountMinor: noticeAmount });
  if (shortfall > 0 && x.type === 'termination' && inLieu) addLine(earnings, { code: 'NOTICE_PAY', name: `Notice pay in lieu (${shortfall} days)`, amountMinor: noticeAmount });

  // Gratuity
  const g = computeGratuity({ basisMonthlyMinor: monthly[policy.gratuity.basis], joinDate: join, lastWorkingDay: lwd, policy: policy.gratuity, fixedTerm });
  addLine(earnings, { code: 'GRATUITY', name: `Gratuity (${g.countedYears} year${g.countedYears === 1 ? '' : 's'})${g.capped ? ' — capped' : ''}`, amountMinor: g.amountMinor });

  // Outstanding salary advances
  const advances = await SalaryAdvance.find({ employeeId: e._id, status: 'open' }).lean();
  const advOut = advances.reduce((a, v) => a + Math.max(0, v.amountMinor - (v.recoveredMinor ?? 0)), 0);
  addLine(deductions, { code: 'ADV', name: 'Salary advance outstanding', amountMinor: advOut });

  // Approved claims still waiting for a payroll run
  const claims = await Reimbursement.find({ employeeId: e._id, status: 'approved', payrollRunId: null, $or: [{ exitId: null }, { exitId: x._id }] }).sort({ number: 1 }).lean();
  const reimbursements = claims.map((c) => ({ code: 'RMB', name: `Reimbursement ${c.number}`, amountMinor: c.approvedMinor ?? c.amountMinor }));

  const adjustments = opts.adjustments ?? (x.adjustments as { name: string; kind: 'earning' | 'deduction'; amountMinor: number }[] | undefined) ?? [];
  for (const a of adjustments) (a.kind === 'earning' ? earnings : deductions).push({ code: a.kind === 'earning' ? 'ADJ_E' : 'ADJ_D', name: a.name, amountMinor: a.amountMinor });

  const grossMinor = earnings.reduce((a, l) => a + l.amountMinor, 0);
  const totalDeductionsMinor = deductions.reduce((a, l) => a + l.amountMinor, 0);
  const reimb = reimbursements.reduce((a, l) => a + l.amountMinor, 0);
  const netMinor = grossMinor - totalDeductionsMinor + reimb;
  if (netMinor < 0) throw new AppError('VALIDATION_FAILED', `Recoveries are ${rupees(-netMinor)} more than what is due. Waive the notice recovery or reduce a deduction; collect any balance separately.`);
  return {
    salaryPeriods, earnings, deductions, employer, reimbursements, reimbursementIds: claims.map((c) => c._id), advanceIds: advances.map((a) => a._id),
    leaveEncashment: { daysMilli: enc.daysMilli, perDayBasisMinor: monthly[policy.leaveEncashment.basis], amountMinor: enc.amountMinor },
    gratuity: { ...g, basisMinor: monthly[policy.gratuity.basis] }, service: serviceLength(join, lwd), adjustments,
    waiveNoticeRecovery: waive, noticePayInLieu: inLieu, grossMinor, totalDeductionsMinor, netMinor, policy,
  };
}

exitsRouter.post('/exits/:id/compute', requirePermission('hrm.exit.create'), async (req, res) => {
  const opts = parse(computeSchema, req.body ?? {});
  const x = await loadExit(req);
  if (!['notice', 'computed'].includes(x.status)) throw new AppError('INVALID_STATE', `This settlement is already ${x.status}`);
  const c = await compute(x, opts);
  const out = await ExitSettlement.findOneAndUpdate({ _id: x._id, status: { $in: ['notice', 'computed'] } }, { $set: { ...c, status: 'computed', computedAt: new Date(), computedBy: req.auth!.userName } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'This settlement changed just now; reload');
  await audit(req, { action: 'exit.computed', entity: 'exitSettlement', entityId: x._id, branchId: x.branchId ?? undefined, summary: `F&F ${x.number} for ${x.employee?.name}: net ${rupees(c.netMinor)}` });
  res.json(out);
});

// ------------------------------------------------------------------ approve, pay, cancel

const sumCodes = (lines: { code?: string | null; amountMinor?: number | null }[], ...codes: string[]) => lines.filter((l) => codes.includes(l.code ?? '')).reduce((a, l) => a + (l.amountMinor ?? 0), 0);

exitsRouter.post('/exits/:id/approve', requirePermission('hrm.exit.approve'), async (req, res) => {
  const x = await loadExit(req);
  if (x.status !== 'computed') throw new AppError('INVALID_STATE', x.status === 'notice' ? 'Compute the settlement first' : `This settlement is already ${x.status}`);
  if (x.lastWorkingDay > todayIST()) throw new AppError('INVALID_STATE', `Approve the settlement after the last working day (${x.lastWorkingDay})`);
  // Recompute so the approved figures match today's attendance, balances and claims.
  const c = await compute(x, { waiveNoticeRecovery: x.waiveNoticeRecovery ?? false, noticePayInLieu: x.noticePayInLieu ?? false });
  if (c.netMinor !== x.netMinor) throw new AppError('CONFLICT', `The settlement changed since it was computed (now ${rupees(c.netMinor)}). Compute it again and review.`);
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await ExitSettlement.findOneAndUpdate({ _id: x._id, status: 'computed' }, { $set: { status: 'approved', approvedBy: req.auth!.userName, approvedAt: new Date() } }, { session, returnDocument: 'after' }).lean();
    if (!r) throw new AppError('CONFLICT', 'This settlement changed just now; reload');
    const e = r.earnings, d = r.deductions, er = r.employer;
    const reimb = r.reimbursements.reduce((a, l) => a + (l.amountMinor ?? 0), 0);
    const pf = sumCodes(d, 'PF'), pfEr = sumCodes(er, 'PF_ER'), esi = sumCodes(d, 'ESI'), esiEr = sumCodes(er, 'ESI_ER'), pt = sumCodes(d, 'PT'), tds = sumCodes(d, 'TDS'), adv = sumCodes(d, 'ADV');
    const otherDed = (r.totalDeductionsMinor ?? 0) - pf - esi - pt - tds - adv;
    await postJournal(ctx, {
      memo: `Full and final settlement ${r.number} — ${r.employee?.name}`, source: { kind: 'exit_settlement', id: r._id, number: r.number }, postingKey: `fnf:${r._id}`, branchId: (r.branchId as Types.ObjectId | undefined) ?? undefined,
      lines: [
        { account: '6000', debit: sumCodes(e, 'SALARY', 'NOTICE_PAY', 'ADJ_E') }, { account: '6040', debit: sumCodes(e, 'LEAVE_ENC') }, { account: '6050', debit: sumCodes(e, 'GRATUITY') },
        { account: '6010', debit: pfEr }, { account: '6020', debit: esiEr }, { account: '6030', debit: reimb },
        { account: '2310', credit: pf + pfEr }, { account: '2320', credit: esi + esiEr }, { account: '2330', credit: pt }, { account: '2340', credit: tds },
        { account: '1150', credit: adv }, { account: '4900', credit: otherDed }, { account: '2300', credit: r.netMinor ?? 0 },
      ],
    });
    if (r.advanceIds.length) {
      const advs = await SalaryAdvance.find({ _id: { $in: r.advanceIds }, status: 'open' }, null, { session }).lean();
      for (const a of advs) await SalaryAdvance.updateOne({ _id: a._id }, { $set: { recoveredMinor: a.amountMinor, status: 'closed', note: [a.note, `Recovered in F&F ${r.number}`].filter(Boolean).join(' · ') } }, { session });
    }
    if (r.reimbursementIds.length) {
      const u = await Reimbursement.updateMany({ _id: { $in: r.reimbursementIds }, status: 'approved', payrollRunId: null }, { $set: { exitId: r._id } }, { session });
      if (u.matchedCount !== r.reimbursementIds.length) throw new AppError('CONFLICT', 'An expense claim changed since the settlement was computed; compute again');
    }
    return r;
  });
  await audit(req, { action: 'exit.approved', entity: 'exitSettlement', entityId: x._id, branchId: x.branchId ?? undefined, summary: `F&F ${x.number} for ${x.employee?.name} approved: net ${rupees(out.netMinor ?? 0)}` });
  res.json(out);
});

exitsRouter.post('/exits/:id/pay', requirePermission('hrm.exit.approve'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['bank', 'cash', 'upi']), reference: optStr(60) }), req.body);
  const key = idemKey(req);
  const x = await loadExit(req);
  if (key && x.status === 'paid' && x.paymentKey === key) { res.json(x); return; }
  if (x.status !== 'approved') throw new AppError('INVALID_STATE', x.status === 'paid' ? 'This settlement is already paid' : 'Approve the settlement before paying it');
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await ExitSettlement.findOneAndUpdate({ _id: x._id, status: 'approved' }, { $set: { status: 'paid', paidAt: new Date(), paidVia: input.method, paymentReference: input.reference, paymentKey: key } }, { session, returnDocument: 'after' }).lean();
    if (!r) throw new AppError('CONFLICT', 'This settlement changed just now; reload');
    await postJournal(ctx, { memo: `F&F ${r.number} paid to ${r.employee?.name}`, source: { kind: 'exit_settlement', id: r._id, number: r.number }, postingKey: `fnf-paid:${r._id}`, branchId: (r.branchId as Types.ObjectId | undefined) ?? undefined, lines: [{ account: '2300', debit: r.netMinor ?? 0 }, { account: METHOD_ACCOUNT[input.method]!, credit: r.netMinor ?? 0 }] });
    await Reimbursement.updateMany({ exitId: r._id, status: 'approved' }, { $set: { status: 'paid', paidAt: new Date(), paidVia: `settlement ${r.number}` } }, { session });
    await Employee.updateOne({ _id: r.employeeId }, { $set: { status: 'exited', exitDate: new Date(r.lastWorkingDay), exitReason: `${r.type}: ${r.reason ?? ''}`.trim() } }, { session });
    return r;
  });
  await audit(req, { action: 'exit.paid', entity: 'exitSettlement', entityId: x._id, branchId: x.branchId ?? undefined, summary: `F&F ${x.number} paid ${rupees(out.netMinor ?? 0)} by ${input.method}; ${x.employee?.name} exited` });
  res.json(out);
});

exitsRouter.post('/exits/:id/cancel', requirePermission('hrm.exit.create'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give the reason').max(300) }), req.body);
  const x = await loadExit(req);
  const out = await inTransaction(async (session) => {
    const r = await ExitSettlement.findOneAndUpdate({ _id: x._id, status: { $in: ['notice', 'computed'] } }, { $set: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason } }, { session, returnDocument: 'after' }).lean();
    if (!r) throw new AppError('INVALID_STATE', 'An approved or paid settlement cannot be cancelled');
    await Employee.updateOne({ _id: r.employeeId, status: 'on_notice' }, { $set: { status: 'active' }, $unset: { exitDate: 1, exitReason: 1 } }, { session });
    return r;
  });
  await audit(req, { action: 'exit.cancelled', entity: 'exitSettlement', entityId: x._id, branchId: x.branchId ?? undefined, summary: `Exit ${x.number} for ${x.employee?.name} withdrawn: ${reason}` });
  res.json(out);
});
