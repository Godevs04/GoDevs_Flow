import { Router, type Request } from 'express';
import { z } from 'zod';
import { computePayslip, daysInMonth } from '@godevsflow/shared/payroll';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { minor, uuid, optStr, rate } from '../../lib/z';
import { requireAllBranches, requirePermission } from '../../middleware/auth';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import '../hrm/hr-common';
import { lineRows, LINES, maskAccount, monthDays, orgId, payslipOut, ymd } from '../hrm/hr-out';
import { paidDays, payrollSettings } from './payroll.service';

export const payrollRouter = Router();

const settings = payrollSettings;

/** Pay is private to a branch: someone who works at particular branches sees the people of those, and nobody without a branch. */
const inOwnBranches = (req: Request) => (req.auth!.branchAccess.all ? {} : { branchId: { in: [...req.auth!.branchAccess.branchIds] } }) satisfies Prisma.EmployeeWhereInput;
async function ownPeople(req: Request): Promise<{ employeeId?: { in: string[] } }> {
  if (req.auth!.branchAccess.all) return {};
  return { employeeId: { in: (await db().employee.findMany({ where: inOwnBranches(req), select: { id: true } })).map((e) => e.id) } };
}
/** The run's totals over the payslips this person may see. */
async function ownTotals<T extends { id: string }>(req: Request, runs: T[]): Promise<T[]> {
  if (req.auth!.branchAccess.all || !runs.length) return runs;
  const mine = { runId: { in: runs.map((r) => r.id) }, ...(await ownPeople(req)) };
  const sums = await db().payslip.groupBy({ by: ['runId'], where: mine, _count: { _all: true }, _sum: { grossMinor: true, totalDeductionsMinor: true, netMinor: true, reimbursementMinor: true } });
  const employer = await db().payslipLine.findMany({ where: { kind: 'employer', payslip: mine }, select: { amountMinor: true, payslip: { select: { runId: true } } } });
  const by = new Map(sums.map((s) => [s.runId, s]));
  return runs.map((r) => {
    const s = by.get(r.id);
    return {
      ...r, employeeCount: s?._count._all ?? 0, grossMinor: Number(s?._sum.grossMinor ?? 0), deductionsMinor: Number(s?._sum.totalDeductionsMinor ?? 0), netMinor: Number(s?._sum.netMinor ?? 0),
      reimbursementMinor: Number(s?._sum.reimbursementMinor ?? 0), employerMinor: employer.filter((l) => l.payslip.runId === r.id).reduce((a, l) => a + l.amountMinor, 0),
    };
  });
}

const componentSchema = z.object({ code: z.string().trim().regex(/^[A-Z][A-Z0-9_]{1,15}$/, 'Use capitals, e.g. HRA'), name: z.string().trim().min(2).max(60), kind: z.enum(['earning', 'deduction']), calc: z.enum(['fixed', 'percent_of_basic', 'percent_of_ctc', 'balance']), amountMinor: minor.optional(), rate: rate.optional(), pfWage: z.boolean().optional(), prorate: z.boolean().optional() });
const statutorySchema = z.object({
  pf: z.object({ enabled: z.boolean(), employeeRate: rate, employerRate: rate, wageCeilingMinor: minor.nullable(), capAtCeiling: z.boolean() }),
  esi: z.object({ enabled: z.boolean(), employeeRate: rate, employerRate: rate, grossThresholdMinor: minor }),
  pt: z.object({ enabled: z.boolean(), slabs: z.array(z.object({ upToMinor: minor.nullable(), amountMinor: minor })).max(20) }),
});

payrollRouter.get('/payroll/settings', requirePermission('payroll.structure.view'), async (_req, res) => res.json(await settings()));

payrollRouter.put('/payroll/settings', requirePermission('payroll.structure.manage'), requireAllBranches, async (req, res) => {
  const input = parse(z.object({ components: z.array(componentSchema).min(1).max(30), statutory: statutorySchema, daysBasis: z.enum(['calendar', '30', '26']) }), req.body);
  if (!input.components.some((c) => c.code === 'BASIC')) throw new AppError('VALIDATION_FAILED', 'Keep a BASIC component; PF and HRA are computed from it');
  if (input.components.filter((c) => c.calc === 'balance').length > 1) throw new AppError('VALIDATION_FAILED', 'Only one component can take the balance');
  if (new Set(input.components.map((c) => c.code)).size !== input.components.length) throw new AppError('VALIDATION_FAILED', 'Component codes must be unique');
  const s = await inTransaction(async (tx) => {
    const cur = await settings();
    const data = { components: input.components as Prisma.InputJsonValue, statutory: input.statutory as Prisma.InputJsonValue, daysBasis: input.daysBasis, version: cur.version + 1 };
    const row = await tx.payrollSettings.upsert({ where: { organizationId: orgId() }, update: data, create: data });
    await audit(req, { action: 'payroll.settings_changed', entity: 'payrollSettings', summary: `Payroll rules saved as version ${row.version}`, changes: { statutory: { from: cur.statutory, to: input.statutory } } });
    return row;
  });
  res.json(s);
});

payrollRouter.get('/payroll/runs', requirePermission('payroll.run.view'), async (req, res) => {
  res.json({ items: await ownTotals(req, await db().payrollRun.findMany({ orderBy: [{ period: 'desc' }, { createdAt: 'desc' }], take: 36 })), settings: await settings() });
});

payrollRouter.get('/payroll/runs/:id', requirePermission('payroll.run.view'), async (req, res) => {
  const run = await db().payrollRun.findUnique({ where: { id: idParam(req, 'id', 'Payroll run') } });
  if (!run) throw notFound('Payroll run');
  const payslips = await db().payslip.findMany({ where: { runId: run.id, ...(await ownPeople(req)) }, orderBy: { employeeName: 'asc' }, include: { lines: LINES } });
  res.json({ run: (await ownTotals(req, [run]))[0], payslips: payslips.map(payslipOut) });
});

/** Prepares a draft run for the month from salaries, attendance, advances and the current rules. */
payrollRouter.post('/payroll/runs', requirePermission('payroll.run.create'), requireAllBranches, async (req, res) => {
  const { period } = parse(z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month') }), req.body);
  if (period > new Date().toISOString().slice(0, 7)) throw new AppError('VALIDATION_FAILED', 'Payroll cannot run for a future month');
  if (await db().payrollRun.findFirst({ where: { period, status: { not: 'cancelled' } }, select: { id: true } })) throw new AppError('CONFLICT', `Payroll for ${period} already exists`);
  const cfg = await settings();
  const [y, m] = period.split('-').map(Number) as [number, number];
  const dim = daysInMonth(y, m);
  const month = monthDays(period);
  // Employees whose last working day falls in or before this month are paid by their full and final settlement.
  const settled = (await db().exitSettlement.findMany({ where: { status: { not: 'cancelled' }, lastWorkingDay: { lte: month.lte } }, select: { employeeId: true }, distinct: ['employeeId'] })).map((x) => x.employeeId);
  const employees = await db().employee.findMany({ where: { id: { notIn: settled }, joinDate: { lte: month.lte }, OR: [{ exitDate: null }, { exitDate: { gte: month.gte } }], monthlyCtcMinor: { gt: 0 } }, orderBy: { name: 'asc' } });
  if (!employees.length) throw new AppError('VALIDATION_FAILED', 'No employees with a salary for this month. Set monthly CTC on employee profiles first.');
  const marks = (await db().attendance.findMany({ where: { date: month, employeeId: { in: employees.map((e) => e.id) } }, select: { employeeId: true, date: true, status: true, note: true } })).map((x) => ({ ...x, date: ymd(x.date) }));
  const advances = await db().salaryAdvance.findMany({ where: { status: 'open', employeeId: { in: employees.map((e) => e.id) } } });
  // Approved expense claims marked "pay with payroll" go into the next run as non-taxable lines.
  const claims = await db().reimbursement.findMany({ where: { status: 'approved', payout: 'payroll', payrollRunId: null, exitId: null, employeeId: { in: employees.map((e) => e.id) } }, orderBy: { number: 'asc' } });
  let run;
  try {
    run = await inTransaction(async (tx) => {
      const r = await tx.payrollRun.create({ data: { period, status: 'draft', settingsVersion: cfg.version, createdBy: req.auth!.userId } });
      let gross = 0, ded = 0, net = 0, er = 0, reimb = 0;
      for (const e of employees) {
        const pd = paidDays(period, dim, cfg.daysBasis, marks.filter((x) => x.employeeId === e.id), e.joinDate, e.exitDate);
        const adv = advances.filter((a) => a.employeeId === e.id).map((a) => ({ code: 'ADV', name: 'Advance recovery', kind: 'deduction' as const, amountMinor: Math.min(a.monthlyRecoveryMinor, a.amountMinor - a.recoveredMinor) }));
        const mine = claims.filter((c) => c.employeeId === e.id);
        const rmb = mine.map((c) => ({ code: 'RMB', name: `Reimbursement ${c.number} · ${c.category.replace('_', ' ')}`, kind: 'reimbursement' as const, amountMinor: c.approvedMinor ?? c.amountMinor }));
        const slip = computePayslip({ monthlyCtcMinor: e.monthlyCtcMinor, components: cfg.components, statutory: cfg.statutory, daysInMonth: pd.days, paidDaysMilli: pd.paid, pfApplicable: e.pfApplicable, esiApplicable: e.esiApplicable, ptApplicable: e.ptApplicable, tdsMinor: e.tdsMonthlyMinor, extras: [...adv, ...rmb] });
        await tx.payslip.create({
          data: {
            runId: r.id, period, employeeId: e.id, employeeCode: e.code, employeeName: e.name, designation: e.designation, department: e.department, pan: e.pan, uan: e.uan, bankAccount: maskAccount(e.bankAccountNo),
            daysInMonth: pd.days, paidDaysMilli: pd.paid, lopDaysMilli: slip.lopDaysMilli, reimbursementMinor: slip.reimbursementMinor, grossMinor: slip.grossMinor, totalDeductionsMinor: slip.totalDeductionsMinor, netMinor: slip.netMinor,
            lines: { create: lineRows({ earning: slip.earnings, deduction: slip.deductions, employer: slip.employer, reimbursement: slip.reimbursements }) },
          },
        });
        if (mine.length) {
          const r2 = await tx.reimbursement.updateMany({ where: { id: { in: mine.map((c) => c.id) }, status: 'approved', payrollRunId: null, exitId: null }, data: { payrollRunId: r.id, payrollPeriod: period } });
          if (r2.count !== mine.length) throw new AppError('CONFLICT', 'An expense claim changed while the run was being prepared; try again');
        }
        gross += slip.grossMinor; ded += slip.totalDeductionsMinor; net += slip.netMinor; er += slip.employer.reduce((a, x) => a + x.amountMinor, 0); reimb += slip.reimbursementMinor;
      }
      const done = await tx.payrollRun.update({ where: { id: r.id }, data: { employeeCount: employees.length, grossMinor: gross, deductionsMinor: ded, netMinor: net, employerMinor: er, reimbursementMinor: reimb } });
      await audit(req, { action: 'payroll.run_created', entity: 'payrollRun', entityId: r.id, summary: `Payroll draft for ${period}: ${employees.length} employees` });
      return done;
    });
  } catch (e) {
    // Two runs prepared at once for the same month: the partial unique index lets only one through.
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Payroll for ${period} already exists`);
    throw e;
  }
  res.status(201).json(run);
});

payrollRouter.delete('/payroll/runs/:id', requirePermission('payroll.run.create'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Payroll run');
  await inTransaction(async (tx) => {
    const r = await tx.payrollRun.updateMany({ where: { id, status: 'draft' }, data: { status: 'cancelled' } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only draft payroll can be discarded');
    const run = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
    await tx.payslip.deleteMany({ where: { runId: id } });
    await tx.reimbursement.updateMany({ where: { payrollRunId: id, status: 'approved' }, data: { payrollRunId: null, payrollPeriod: null } });
    await audit(req, { action: 'payroll.run_discarded', entity: 'payrollRun', entityId: id, summary: `Payroll draft for ${run.period} discarded` });
  });
  res.status(204).end();
});

/** Approval books the salary expense and liabilities. */
payrollRouter.post('/payroll/runs/:id/approve', requirePermission('payroll.run.approve'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Payroll run');
  const run = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const u = await tx.payrollRun.updateMany({ where: { id, status: 'draft' }, data: { status: 'approved', approvedBy: req.auth!.userName, approvedAt: new Date() } });
    if (u.count !== 1) throw new AppError('INVALID_STATE', 'Only draft payroll can be approved');
    const r = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
    const slips = (await tx.payslip.findMany({ where: { runId: id }, include: { lines: LINES } })).map(payslipOut);
    const below = slips.filter((s) => s.netMinor < 0);
    if (below.length) throw new AppError('INVALID_STATE', `Deductions are more than the pay of ${below.slice(0, 5).map((s) => s.employee.name).join(', ')}${below.length > 5 ? ` and ${below.length - 5} more` : ''}. Discard this draft, lower the TDS or advance recovery, and prepare it again.`);
    const sum = (list: 'deductions' | 'employer', code: string) => slips.reduce((a, s) => a + (s[list].find((x) => x.code === code)?.amountMinor ?? 0), 0);
    const pf = sum('deductions', 'PF'), pfEr = sum('employer', 'PF_ER'), esi = sum('deductions', 'ESI'), esiEr = sum('employer', 'ESI_ER'), pt = sum('deductions', 'PT'), tds = sum('deductions', 'TDS'), adv = sum('deductions', 'ADV');
    const otherDed = r.deductionsMinor - pf - esi - pt - tds - adv;
    // The cost belongs to the month worked: its last day, unless that is still ahead or the books are locked for it.
    const [y, m] = r.period.split('-').map(Number) as [number, number];
    const monthEnd = new Date(y, m, 0, 12);
    const lock = await tx.booksLock.findFirst({ select: { lockedThrough: true } });
    const date = monthEnd > new Date() || (lock?.lockedThrough && monthEnd <= lock.lockedThrough) ? new Date() : monthEnd;
    await postJournal(ctx, {
      date, memo: `Payroll ${r.period}`, source: { kind: 'payroll_run', id: r.id, number: r.period }, postingKey: `payroll:${r.id}`,
      lines: [
        { account: '6000', debit: r.grossMinor }, { account: '6010', debit: pfEr }, { account: '6020', debit: esiEr }, { account: '6030', debit: r.reimbursementMinor },
        { account: '2310', credit: pf + pfEr }, { account: '2320', credit: esi + esiEr }, { account: '2330', credit: pt }, { account: '2340', credit: tds },
        { account: '1150', credit: adv }, { account: '4900', credit: otherDed }, { account: '2300', credit: r.netMinor },
      ],
    });
    // Recover advances
    for (const s of slips) {
      const a = s.deductions.find((d) => d.code === 'ADV')?.amountMinor ?? 0;
      if (!a) continue;
      const open = await tx.salaryAdvance.findFirst({ where: { employeeId: s.employeeId, status: 'open' } });
      if (!open) continue;
      const rec = open.recoveredMinor + a;
      await tx.salaryAdvance.update({ where: { id: open.id }, data: { recoveredMinor: rec, status: rec >= open.amountMinor ? 'closed' : 'open' } });
    }
    await audit(req, { action: 'payroll.approved', entity: 'payrollRun', entityId: id, summary: `Payroll ${r.period} approved: net ₹${(r.netMinor / 100).toFixed(2)}` });
    return r;
  });
  res.json(run);
});

payrollRouter.post('/payroll/runs/:id/pay', requirePermission('payroll.run.approve'), requireAllBranches, async (req, res) => {
  const id = idParam(req, 'id', 'Payroll run');
  const { method } = parse(z.object({ method: z.enum(['bank', 'cash', 'upi']) }), req.body);
  const run = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const u = await tx.payrollRun.updateMany({ where: { id, status: 'approved' }, data: { status: 'paid', paidAt: new Date(), paidVia: method } });
    if (u.count !== 1) throw new AppError('INVALID_STATE', 'Approve the payroll before marking it paid');
    const r = await tx.payrollRun.findUniqueOrThrow({ where: { id } });
    await postJournal(ctx, { memo: `Salaries paid for ${r.period}`, source: { kind: 'payroll_run', id: r.id, number: r.period }, postingKey: `payroll-paid:${r.id}`, lines: [{ account: '2300', debit: r.netMinor }, { account: METHOD_ACCOUNT[method]!, credit: r.netMinor }] });
    await tx.reimbursement.updateMany({ where: { payrollRunId: r.id, status: 'approved' }, data: { status: 'paid', paidAt: new Date(), paidVia: `payroll ${r.period}` } });
    await audit(req, { action: 'payroll.paid', entity: 'payrollRun', entityId: id, summary: `Salaries for ${r.period} paid by ${method}` });
    return r;
  });
  res.json(run);
});

payrollRouter.get('/payroll/payslips/:id', requirePermission('payroll.payslip.view'), async (req, res) => {
  const p = await db().payslip.findFirst({ where: { id: idParam(req, 'id', 'Payslip'), ...(await ownPeople(req)) }, include: { lines: LINES } });
  if (!p) throw notFound('Payslip');
  const run = await db().payrollRun.findUnique({ where: { id: p.runId }, select: { id: true, status: true, period: true } });
  res.json({ payslip: payslipOut(p), run });
});

payrollRouter.get('/payroll/advances', requirePermission('payroll.run.view'), async (req, res) => {
  res.json({ items: await db().salaryAdvance.findMany({ where: await ownPeople(req), orderBy: { date: 'desc' }, take: 200 }) });
});

payrollRouter.post('/payroll/advances', requirePermission('payroll.run.create'), async (req, res) => {
  const input = parse(z.object({ employeeId: uuid, amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), monthlyRecoveryMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(['cash', 'bank', 'upi']), note: optStr(200) }), req.body);
  if (input.monthlyRecoveryMinor > input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Monthly recovery cannot exceed the advance', { fields: { monthlyRecoveryMinor: 'Too high' } });
  const e = await db().employee.findFirst({ where: { id: input.employeeId, ...inOwnBranches(req) }, select: { id: true, name: true, branchId: true } });
  if (!e) throw notFound('Employee');
  const busy = () => new AppError('CONFLICT', `${e.name} already has an advance being recovered`);
  if (await db().salaryAdvance.findFirst({ where: { employeeId: e.id, status: 'open' }, select: { id: true } })) throw busy();
  try {
    const adv = await inTransaction(async (tx) => {
      const ctx = await ctxFrom(req);
      const a = await tx.salaryAdvance.create({ data: { ...input, employeeName: e.name } });
      await postJournal(ctx, { memo: `Salary advance to ${e.name}`, source: { kind: 'salary_advance', id: a.id }, postingKey: `advance:${a.id}`, branchId: e.branchId, lines: [{ account: '1150', debit: input.amountMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }] });
      await audit(req, { action: 'payroll.advance', entity: 'salaryAdvance', entityId: a.id, summary: `Advance ₹${(input.amountMinor / 100).toFixed(2)} to ${e.name}` });
      return a;
    });
    res.status(201).json(adv);
  } catch (err) {
    if (isDuplicateKey(err)) throw busy();
    throw err;
  }
});
