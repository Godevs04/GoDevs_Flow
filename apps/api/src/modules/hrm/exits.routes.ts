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
import { z } from 'zod';
import { computeGratuity, computeLeaveEncashment, computePayslip, daysInMonth, DEFAULT_FNF_POLICY, inclusiveDays, noticeShortfall, perDayAmount, serviceLength, type FnfPolicy, type PayslipLine } from '@godevsflow/shared/payroll';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { nextNumber } from '../../lib/sequence';
import { minor, uuid, optStr } from '../../lib/z';
import { requireAllBranches, requirePermission } from '../../middleware/auth';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { paidDays, payrollSettings } from '../payroll/payroll.service';
import { addressOf } from '../printing/seller';
import { branchAllowed, branchFilter, DAY, idemKey, rupees, todayIST } from './hr-common';
import { day, EXIT_INCLUDE, exitOut, lineRows, maskAccount, monthDays, orgId, ymd } from './hr-out';

export const exitsRouter = Router();

// ------------------------------------------------------------------ settlement rules

const basis = z.enum(['basic', 'gross']);
const policySchema = z.object({
  leaveEncashment: z.object({ enabled: z.boolean(), leaveTypes: z.array(z.enum(['casual', 'sick', 'earned', 'comp_off'])).max(4), maxDaysMilli: z.number().int().min(0).max(1_000_000).nullable(), basis, dayDivisor: z.number().int().min(1).max(31) }),
  noticePay: z.object({ defaultNoticeDays: z.number().int().min(0).max(365), basis, dayDivisor: z.number().int().min(1).max(31), recoverShortfall: z.boolean(), payInLieuOnTermination: z.boolean() }),
  gratuity: z.object({ enabled: z.boolean(), eligibilityYears: z.number().int().min(0).max(40), fixedTermEligibilityYears: z.number().int().min(0).max(40).nullable(), daysPerYear: z.number().int().min(1).max(60), dayDivisor: z.number().int().min(1).max(31), basis, roundUpAfterMonths: z.number().int().min(0).max(11), capMinor: minor.nullable() }),
});

export async function settlementPolicy(): Promise<{ policy: FnfPolicy; version: number; saved: boolean }> {
  const s = await db().settlementPolicy.findFirst();
  return { policy: (s?.policy as unknown as FnfPolicy | undefined) ?? DEFAULT_FNF_POLICY, version: s?.version ?? 0, saved: Boolean(s) };
}

exitsRouter.get('/exits/policy', requirePermission('hrm.exit.view'), async (_req, res) => res.json(await settlementPolicy()));

exitsRouter.put('/exits/policy', requirePermission('payroll.structure.manage'), requireAllBranches, async (req, res) => {
  const policy = parse(policySchema, req.body);
  const s = await inTransaction(async (tx) => {
    const cur = await settlementPolicy();
    const data = { policy: policy as Prisma.InputJsonValue, version: cur.version + 1, updatedBy: req.auth!.userId };
    const row = await tx.settlementPolicy.upsert({ where: { organizationId: orgId() }, update: data, create: data });
    await audit(req, { action: 'settlement_policy.changed', entity: 'settlementPolicy', summary: `Settlement rules saved as version ${row.version}`, changes: { policy: { from: cur.policy, to: policy } } });
    return row;
  });
  res.json({ policy: s.policy, version: s.version, saved: true });
});

// ------------------------------------------------------------------ list / detail

const fetchExit = (id: string) => db().exitSettlement.findUnique({ where: { id }, include: EXIT_INCLUDE });
type ExitRow = NonNullable<Awaited<ReturnType<typeof fetchExit>>>;

async function loadExit(req: Request): Promise<ExitRow> {
  const x = await fetchExit(idParam(req, 'id', 'Exit'));
  if (!x || !branchAllowed(req, x.branchId)) throw notFound('Exit');
  return x;
}

const STATUSES = ['notice', 'computed', 'approved', 'paid', 'cancelled'] as const;

exitsRouter.get('/exits', requirePermission('hrm.exit.view'), async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.split(',').filter((s): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s)) : [];
  const items = await db().exitSettlement.findMany({ where: { ...branchFilter(req), ...(status.length ? { status: { in: status } } : {}) }, include: { lines: EXIT_INCLUDE.lines }, orderBy: { lastWorkingDay: 'desc' }, take: 200 });
  res.json({ items: items.map(({ policy: _p, ...x }) => exitOut(x)) });
});

exitsRouter.get('/exits/:id', requirePermission('hrm.exit.view'), async (req, res) => {
  const x = await loadExit(req);
  const [org, branch] = await Promise.all([
    db().organization.findUnique({ where: { id: req.auth!.organizationId }, select: { name: true, legalName: true, address: true, gstin: true, phone: true, logoUrl: true } }),
    x.branchId ? db().branch.findUnique({ where: { id: x.branchId }, select: { name: true, address: true } }) : null,
  ]);
  res.json({ exit: exitOut(x), company: { name: org?.legalName ?? org?.name, tradeName: org?.name, address: addressOf(branch, org), branchName: branch?.name, logoUrl: org?.logoUrl } });
});

// ------------------------------------------------------------------ record the exit

const startSchema = z.object({
  employeeId: uuid,
  type: z.enum(['resignation', 'termination', 'retirement']),
  noticeDate: z.string().regex(DAY, 'Choose the date notice was given'),
  lastWorkingDay: z.string().regex(DAY, 'Choose the last working day'),
  noticePeriodDays: z.number().int().min(0).max(365).optional(),
  reason: z.string().trim().min(3, 'Give the reason').max(300),
});

exitsRouter.post('/exits', requirePermission('hrm.exit.create'), async (req, res) => {
  const input = parse(startSchema, req.body);
  if (input.lastWorkingDay < input.noticeDate) throw new AppError('VALIDATION_FAILED', 'The last working day is before the notice date', { fields: { lastWorkingDay: 'Before notice' } });
  const e = await db().employee.findUnique({ where: { id: input.employeeId } });
  if (!e || !branchAllowed(req, e.branchId)) throw notFound('Employee');
  if (e.status === 'exited') throw new AppError('INVALID_STATE', `${e.name} has already left`);
  const join = ymd(e.joinDate);
  if (input.noticeDate < join) throw new AppError('VALIDATION_FAILED', `${e.name} joined on ${join}`, { fields: { noticeDate: 'Before joining' } });
  const already = () => new AppError('CONFLICT', `An exit is already recorded for ${e.name}`);
  if (await db().exitSettlement.findFirst({ where: { employeeId: e.id, status: { not: 'cancelled' } }, select: { id: true } })) throw already();
  const { policy } = await settlementPolicy();
  const noticeDays = input.noticePeriodDays ?? e.noticePeriodDays ?? policy.noticePay.defaultNoticeDays;
  const n = noticeShortfall({ noticeDate: input.noticeDate, lastWorkingDay: input.lastWorkingDay, noticeDays });
  try {
    const x = await inTransaction(async (tx) => {
      const ctx = await ctxFrom(req);
      const number = await nextNumber('FNF', { fyStartMonth: ctx.settings.fyStartMonth });
      const row = await tx.exitSettlement.create({
        data: {
          number, employeeId: e.id, branchId: e.branchId, type: input.type, reason: input.reason, noticeDate: day(input.noticeDate), lastWorkingDay: day(input.lastWorkingDay),
          noticePeriodDays: noticeDays, noticeServedDays: n.servedDays, shortfallDays: n.shortfallDays, noticePayInLieu: input.type === 'termination' ? policy.noticePay.payInLieuOnTermination : false,
          employeeCode: e.code, employeeName: e.name, designation: e.designation, department: e.department, employeeJoinDate: e.joinDate, pan: e.pan, uan: e.uan, bankAccount: maskAccount(e.bankAccountNo), employmentType: e.employmentType,
          createdBy: req.auth!.userId,
        },
        include: EXIT_INCLUDE,
      });
      await tx.employee.update({ where: { id: e.id }, data: { status: 'on_notice', exitDate: day(input.lastWorkingDay), exitReason: `${input.type}: ${input.reason}` } });
      await audit(req, { action: 'employee.exit_recorded', entity: 'exitSettlement', entityId: row.id, branchId: e.branchId, summary: `${e.name}: ${input.type}, notice ${input.noticeDate}, last working day ${input.lastWorkingDay}` });
      return row;
    });
    res.status(201).json(exitOut(x));
  } catch (err) {
    if (isDuplicateKey(err)) throw already();
    throw err;
  }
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

async function compute(x: ExitRow, opts: z.infer<typeof computeSchema>) {
  const e = await db().employee.findUnique({ where: { id: x.employeeId }, include: { leaveBalances: true } });
  if (!e) throw notFound('Employee');
  const cfg = await payrollSettings();
  const { policy } = await settlementPolicy();
  const join = ymd(e.joinDate);
  const lwd = ymd(x.lastWorkingDay);
  const lwdMonth = monthOf(lwd);
  const fixedTerm = e.employmentType === 'contract';
  const slipOf = (paidDaysMilli: number, days: number) => computePayslip({ monthlyCtcMinor: e.monthlyCtcMinor, components: cfg.components, statutory: cfg.statutory, daysInMonth: days, paidDaysMilli, pfApplicable: e.pfApplicable, esiApplicable: e.esiApplicable, ptApplicable: e.ptApplicable });
  const full = slipOf(30_000, 30);
  const monthly = { basic: full.earnings.find((l) => l.code === 'BASIC')?.amountMinor ?? 0, gross: full.grossMinor };

  const earnings: PayslipLine[] = [];
  const deductions: PayslipLine[] = [];
  const employer: PayslipLine[] = [];
  const salaryPeriods: { lineNo: number; period: string; from: Date; to: Date; daysInMonth: number; paidDaysMilli: number; grossMinor: number }[] = [];

  // Salary for the days worked in the final month (unless a payroll run already covers it).
  const slips = await db().payslip.findMany({ where: { employeeId: e.id, run: { status: { not: 'cancelled' } } }, select: { period: true, runId: true } });
  const coveredFinal = slips.some((p) => p.period >= lwdMonth);
  if (!coveredFinal) {
    const before = prevMonth(lwdMonth);
    const hadPayroll = slips.length > 0;
    if (hadPayroll && join.slice(0, 7) <= before && !slips.some((p) => p.period === before)) throw new AppError('INVALID_STATE', `Run payroll for ${before} first; the settlement pays only the final month`);
    const [y, m] = lwdMonth.split('-').map(Number) as [number, number];
    const dim = daysInMonth(y, m);
    const marks = (await db().attendance.findMany({ where: { employeeId: e.id, date: monthDays(lwdMonth) }, select: { date: true, status: true, note: true } })).map((a) => ({ ...a, date: ymd(a.date) }));
    const pd = paidDays(lwdMonth, dim, cfg.daysBasis, marks, join, lwd);
    const slip = slipOf(pd.paid, pd.days);
    const worked = inclusiveDays(pd.from, pd.to);
    salaryPeriods.push({ lineNo: 1, period: lwdMonth, from: day(pd.from), to: day(pd.to), daysInMonth: pd.days, paidDaysMilli: pd.paid, grossMinor: slip.grossMinor });
    addLine(earnings, { code: 'SALARY', name: `Salary ${pd.from} to ${pd.to} (${(pd.paid / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} of ${pd.days} paid days, ${worked} on roll)`, amountMinor: slip.grossMinor });
    for (const d of slip.deductions) addLine(deductions, d);
    for (const r of slip.employer) addLine(employer, r);
  }

  // Leave encashment
  const bal = Object.fromEntries(e.leaveBalances.map((b) => [b.leaveType, b.balanceMilli])) as Record<string, number>;
  const balance = policy.leaveEncashment.leaveTypes.reduce((a, t) => a + Math.max(0, Number(bal[t] ?? 0)), 0);
  const enc = computeLeaveEncashment({ basisMonthlyMinor: monthly[policy.leaveEncashment.basis], balanceMilli: balance, policy: policy.leaveEncashment });
  addLine(earnings, { code: 'LEAVE_ENC', name: `Leave encashment (${(enc.daysMilli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} days)`, amountMinor: enc.amountMinor });

  // Notice
  const waive = opts.waiveNoticeRecovery ?? x.waiveNoticeRecovery;
  const inLieu = opts.noticePayInLieu ?? x.noticePayInLieu;
  const shortfall = x.shortfallDays ?? 0;
  const noticeAmount = perDayAmount(monthly[policy.noticePay.basis], shortfall * 1000, policy.noticePay.dayDivisor);
  if (shortfall > 0 && x.type === 'resignation' && policy.noticePay.recoverShortfall && !waive) addLine(deductions, { code: 'NOTICE_REC', name: `Notice shortfall recovery (${shortfall} days)`, amountMinor: noticeAmount });
  if (shortfall > 0 && x.type === 'termination' && inLieu) addLine(earnings, { code: 'NOTICE_PAY', name: `Notice pay in lieu (${shortfall} days)`, amountMinor: noticeAmount });

  // Gratuity
  const g = computeGratuity({ basisMonthlyMinor: monthly[policy.gratuity.basis], joinDate: join, lastWorkingDay: lwd, policy: policy.gratuity, fixedTerm });
  addLine(earnings, { code: 'GRATUITY', name: `Gratuity (${g.countedYears} year${g.countedYears === 1 ? '' : 's'})${g.capped ? ' — capped' : ''}`, amountMinor: g.amountMinor });

  // Outstanding salary advances
  const advances = await db().salaryAdvance.findMany({ where: { employeeId: e.id, status: 'open' } });
  const advOut = advances.reduce((a, v) => a + Math.max(0, v.amountMinor - v.recoveredMinor), 0);
  addLine(deductions, { code: 'ADV', name: 'Salary advance outstanding', amountMinor: advOut });

  // Approved claims still waiting for a payroll run
  const claims = await db().reimbursement.findMany({ where: { employeeId: e.id, status: 'approved', payrollRunId: null, OR: [{ exitId: null }, { exitId: x.id }] }, orderBy: { number: 'asc' } });
  const reimbursements = claims.map((c) => ({ code: 'RMB', name: `Reimbursement ${c.number}`, amountMinor: c.approvedMinor ?? c.amountMinor }));

  const prior = x.lines.filter((l) => l.code === 'ADJ_E' || l.code === 'ADJ_D').map((l) => ({ name: l.name, kind: (l.code === 'ADJ_E' ? 'earning' : 'deduction') as 'earning' | 'deduction', amountMinor: l.amountMinor }));
  const adjustments = opts.adjustments ?? prior;
  for (const a of adjustments) (a.kind === 'earning' ? earnings : deductions).push({ code: a.kind === 'earning' ? 'ADJ_E' : 'ADJ_D', name: a.name, amountMinor: a.amountMinor });

  const grossMinor = earnings.reduce((a, l) => a + l.amountMinor, 0);
  const totalDeductionsMinor = deductions.reduce((a, l) => a + l.amountMinor, 0);
  const reimb = reimbursements.reduce((a, l) => a + l.amountMinor, 0);
  const netMinor = grossMinor - totalDeductionsMinor + reimb;
  if (netMinor < 0) throw new AppError('VALIDATION_FAILED', `Recoveries are ${rupees(-netMinor)} more than what is due. Waive the notice recovery or reduce a deduction; collect any balance separately.`);
  const service = serviceLength(join, lwd);
  return {
    lines: lineRows({ earning: earnings, deduction: deductions, employer, reimbursement: reimbursements }),
    salaryPeriods,
    fields: {
      reimbursementIds: claims.map((c) => c.id), advanceIds: advances.map((a) => a.id),
      leaveEncDaysMilli: enc.daysMilli, leaveEncPerDayBasisMinor: monthly[policy.leaveEncashment.basis], leaveEncAmountMinor: enc.amountMinor,
      gratuityEligible: g.eligible, gratuityServiceYears: g.serviceYears, gratuityCountedYears: g.countedYears, gratuityBasisMinor: monthly[policy.gratuity.basis], gratuityAmountMinor: g.amountMinor, gratuityCapped: g.capped, gratuityReason: g.reason ?? null,
      serviceYears: service.years, serviceMonths: service.months, serviceDays: service.days,
      waiveNoticeRecovery: waive, noticePayInLieu: inLieu, grossMinor, totalDeductionsMinor, netMinor, policy: policy as unknown as Prisma.InputJsonValue,
    },
  };
}

exitsRouter.post('/exits/:id/compute', requirePermission('hrm.exit.create'), async (req, res) => {
  const opts = parse(computeSchema, req.body ?? {});
  const x = await loadExit(req);
  if (!['notice', 'computed'].includes(x.status)) throw new AppError('INVALID_STATE', `This settlement is already ${x.status}`);
  const c = await compute(x, opts);
  const out = await inTransaction(async (tx) => {
    const u = await tx.exitSettlement.updateMany({ where: { id: x.id, status: { in: ['notice', 'computed'] } }, data: { ...c.fields, status: 'computed', computedAt: new Date(), computedBy: req.auth!.userName } });
    if (u.count !== 1) throw new AppError('CONFLICT', 'This settlement changed just now; reload');
    await tx.exitSettlementLine.deleteMany({ where: { exitId: x.id } });
    await tx.exitSalaryPeriod.deleteMany({ where: { exitId: x.id } });
    if (c.lines.length) await tx.exitSettlementLine.createMany({ data: c.lines.map((l) => ({ ...l, exitId: x.id })) });
    if (c.salaryPeriods.length) await tx.exitSalaryPeriod.createMany({ data: c.salaryPeriods.map((s) => ({ ...s, exitId: x.id })) });
    await audit(req, { action: 'exit.computed', entity: 'exitSettlement', entityId: x.id, branchId: x.branchId, summary: `F&F ${x.number} for ${x.employeeName}: net ${rupees(c.fields.netMinor)}` });
    return tx.exitSettlement.findUniqueOrThrow({ where: { id: x.id }, include: EXIT_INCLUDE });
  });
  res.json(exitOut(out));
});

// ------------------------------------------------------------------ approve, pay, cancel

const sumCodes = (lines: { code: string; amountMinor: number }[], ...codes: string[]) => lines.filter((l) => codes.includes(l.code)).reduce((a, l) => a + l.amountMinor, 0);

exitsRouter.post('/exits/:id/approve', requirePermission('hrm.exit.approve'), async (req, res) => {
  const x = await loadExit(req);
  if (x.status !== 'computed') throw new AppError('INVALID_STATE', x.status === 'notice' ? 'Compute the settlement first' : `This settlement is already ${x.status}`);
  if (ymd(x.lastWorkingDay) > todayIST()) throw new AppError('INVALID_STATE', `Approve the settlement after the last working day (${ymd(x.lastWorkingDay)})`);
  // Recompute so the approved figures match today's attendance, balances and claims.
  const c = await compute(x, { waiveNoticeRecovery: x.waiveNoticeRecovery, noticePayInLieu: x.noticePayInLieu });
  if (c.fields.netMinor !== x.netMinor) throw new AppError('CONFLICT', `The settlement changed since it was computed (now ${rupees(c.fields.netMinor)}). Compute it again and review.`);
  const out = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const u = await tx.exitSettlement.updateMany({ where: { id: x.id, status: 'computed' }, data: { status: 'approved', approvedBy: req.auth!.userName, approvedAt: new Date() } });
    if (u.count !== 1) throw new AppError('CONFLICT', 'This settlement changed just now; reload');
    const r = exitOut(await tx.exitSettlement.findUniqueOrThrow({ where: { id: x.id }, include: EXIT_INCLUDE }));
    const e = r.earnings!, d = r.deductions!, er = r.employer!;
    const reimb = r.reimbursements!.reduce((a, l) => a + l.amountMinor, 0);
    const pf = sumCodes(d, 'PF'), pfEr = sumCodes(er, 'PF_ER'), esi = sumCodes(d, 'ESI'), esiEr = sumCodes(er, 'ESI_ER'), pt = sumCodes(d, 'PT'), tds = sumCodes(d, 'TDS'), adv = sumCodes(d, 'ADV');
    const otherDed = (r.totalDeductionsMinor ?? 0) - pf - esi - pt - tds - adv;
    await postJournal(ctx, {
      memo: `Full and final settlement ${r.number} — ${r.employee.name}`, source: { kind: 'exit_settlement', id: r.id, number: r.number }, postingKey: `fnf:${r.id}`, branchId: r.branchId ?? undefined,
      lines: [
        { account: '6000', debit: sumCodes(e, 'SALARY', 'NOTICE_PAY', 'ADJ_E') }, { account: '6040', debit: sumCodes(e, 'LEAVE_ENC') }, { account: '6050', debit: sumCodes(e, 'GRATUITY') },
        { account: '6010', debit: pfEr }, { account: '6020', debit: esiEr }, { account: '6030', debit: reimb },
        { account: '2310', credit: pf + pfEr }, { account: '2320', credit: esi + esiEr }, { account: '2330', credit: pt }, { account: '2340', credit: tds },
        { account: '1150', credit: adv }, { account: '4900', credit: otherDed }, { account: '2300', credit: r.netMinor ?? 0 },
      ],
    });
    if (r.advanceIds.length) {
      const advs = await tx.salaryAdvance.findMany({ where: { id: { in: r.advanceIds }, status: 'open' } });
      for (const a of advs) await tx.salaryAdvance.update({ where: { id: a.id }, data: { recoveredMinor: a.amountMinor, status: 'closed', note: [a.note, `Recovered in F&F ${r.number}`].filter(Boolean).join(' · ') } });
    }
    if (r.reimbursementIds.length) {
      const u2 = await tx.reimbursement.updateMany({ where: { id: { in: r.reimbursementIds }, status: 'approved', payrollRunId: null }, data: { exitId: r.id } });
      if (u2.count !== r.reimbursementIds.length) throw new AppError('CONFLICT', 'An expense claim changed since the settlement was computed; compute again');
    }
    await audit(req, { action: 'exit.approved', entity: 'exitSettlement', entityId: x.id, branchId: x.branchId, summary: `F&F ${x.number} for ${x.employeeName} approved: net ${rupees(r.netMinor ?? 0)}` });
    return r;
  });
  res.json(out);
});

exitsRouter.post('/exits/:id/pay', requirePermission('hrm.exit.approve'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['bank', 'cash', 'upi']), reference: optStr(60) }), req.body);
  const key = idemKey(req);
  const x = await loadExit(req);
  if (key && x.status === 'paid' && x.paymentKey === key) { res.json(exitOut(x)); return; }
  if (x.status !== 'approved') throw new AppError('INVALID_STATE', x.status === 'paid' ? 'This settlement is already paid' : 'Approve the settlement before paying it');
  const out = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const u = await tx.exitSettlement.updateMany({ where: { id: x.id, status: 'approved' }, data: { status: 'paid', paidAt: new Date(), paidVia: input.method, paymentReference: input.reference, paymentKey: key } });
    if (u.count !== 1) throw new AppError('CONFLICT', 'This settlement changed just now; reload');
    const r = await tx.exitSettlement.findUniqueOrThrow({ where: { id: x.id }, include: EXIT_INCLUDE });
    const net = r.netMinor ?? 0;
    await postJournal(ctx, { memo: `F&F ${r.number} paid to ${r.employeeName}`, source: { kind: 'exit_settlement', id: r.id, number: r.number }, postingKey: `fnf-paid:${r.id}`, branchId: r.branchId ?? undefined, lines: [{ account: '2300', debit: net }, { account: METHOD_ACCOUNT[input.method]!, credit: net }] });
    await tx.reimbursement.updateMany({ where: { exitId: r.id, status: 'approved' }, data: { status: 'paid', paidAt: new Date(), paidVia: `settlement ${r.number}` } });
    await tx.employee.update({ where: { id: r.employeeId }, data: { status: 'exited', exitDate: r.lastWorkingDay, exitReason: `${r.type}: ${r.reason ?? ''}`.trim() } });
    await audit(req, { action: 'exit.paid', entity: 'exitSettlement', entityId: x.id, branchId: x.branchId, summary: `F&F ${x.number} paid ${rupees(net)} by ${input.method}; ${x.employeeName} exited` });
    return r;
  });
  res.json(exitOut(out));
});

exitsRouter.post('/exits/:id/cancel', requirePermission('hrm.exit.create'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give the reason').max(300) }), req.body);
  const x = await loadExit(req);
  const out = await inTransaction(async (tx) => {
    const u = await tx.exitSettlement.updateMany({ where: { id: x.id, status: { in: ['notice', 'computed'] } }, data: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason } });
    if (u.count !== 1) throw new AppError('INVALID_STATE', 'An approved or paid settlement cannot be cancelled');
    await tx.employee.updateMany({ where: { id: x.employeeId, status: 'on_notice' }, data: { status: 'active', exitDate: null, exitReason: null } });
    await audit(req, { action: 'exit.cancelled', entity: 'exitSettlement', entityId: x.id, branchId: x.branchId, summary: `Exit ${x.number} for ${x.employeeName} withdrawn: ${reason}` });
    return tx.exitSettlement.findUniqueOrThrow({ where: { id: x.id }, include: EXIT_INCLUDE });
  });
  res.json(exitOut(out));
});
