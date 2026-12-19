import { Router } from 'express';
import { z } from 'zod';
import { computePayslip, daysInMonth } from '@godevsflow/shared/payroll';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { minor, objectId, optStr, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Attendance, Employee, PayrollRun, PayrollSettings, Payslip, SalaryAdvance } from '../../models/industry';
import { ExitSettlement, Reimbursement } from '../../models/hr';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import '../hrm/hr-common';
import { paidDays, payrollSettings } from './payroll.service';

export const payrollRouter = Router();

const settings = payrollSettings;

const componentSchema = z.object({ code: z.string().trim().regex(/^[A-Z][A-Z0-9_]{1,15}$/, 'Use capitals, e.g. HRA'), name: z.string().trim().min(2).max(60), kind: z.enum(['earning', 'deduction']), calc: z.enum(['fixed', 'percent_of_basic', 'percent_of_ctc', 'balance']), amountMinor: minor.optional(), rate: rate.optional(), pfWage: z.boolean().optional(), prorate: z.boolean().optional() });
const statutorySchema = z.object({
  pf: z.object({ enabled: z.boolean(), employeeRate: rate, employerRate: rate, wageCeilingMinor: minor.nullable(), capAtCeiling: z.boolean() }),
  esi: z.object({ enabled: z.boolean(), employeeRate: rate, employerRate: rate, grossThresholdMinor: minor }),
  pt: z.object({ enabled: z.boolean(), slabs: z.array(z.object({ upToMinor: minor.nullable(), amountMinor: minor })).max(20) }),
});

payrollRouter.get('/payroll/settings', requirePermission('payroll.structure.view'), async (_req, res) => res.json(await settings()));

payrollRouter.put('/payroll/settings', requirePermission('payroll.structure.manage'), async (req, res) => {
  const input = parse(z.object({ components: z.array(componentSchema).min(1).max(30), statutory: statutorySchema, daysBasis: z.enum(['calendar', '30', '26']) }), req.body);
  if (!input.components.some((c) => c.code === 'BASIC')) throw new AppError('VALIDATION_FAILED', 'Keep a BASIC component; PF and HRA are computed from it');
  if (input.components.filter((c) => c.calc === 'balance').length > 1) throw new AppError('VALIDATION_FAILED', 'Only one component can take the balance');
  if (new Set(input.components.map((c) => c.code)).size !== input.components.length) throw new AppError('VALIDATION_FAILED', 'Component codes must be unique');
  const cur = await settings();
  const s = await PayrollSettings.findOneAndUpdate({}, { $set: { ...input, version: cur.version + 1 } }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: 'payroll.settings_changed', entity: 'payrollSettings', summary: `Payroll rules saved as version ${s!.version}`, changes: { statutory: { from: cur.statutory, to: input.statutory } } });
  res.json(s);
});

payrollRouter.get('/payroll/runs', requirePermission('payroll.run.view'), async (_req, res) => {
  res.json({ items: await PayrollRun.find({}).sort({ period: -1 }).limit(36).lean(), settings: await settings() });
});

payrollRouter.get('/payroll/runs/:id', requirePermission('payroll.run.view'), async (req, res) => {
  const run = await PayrollRun.findById(idParam(req, 'id', 'Payroll run')).lean();
  if (!run) throw notFound('Payroll run');
  res.json({ run, payslips: await Payslip.find({ runId: run._id }).sort({ 'employee.name': 1 }).lean() });
});

/** Prepares a draft run for the month from salaries, attendance, advances and the current rules. */
payrollRouter.post('/payroll/runs', requirePermission('payroll.run.create'), async (req, res) => {
  const { period } = parse(z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month') }), req.body);
  if (period > new Date().toISOString().slice(0, 7)) throw new AppError('VALIDATION_FAILED', 'Payroll cannot run for a future month');
  if (await PayrollRun.exists({ period, status: { $in: ['draft', 'approved', 'paid'] } })) throw new AppError('CONFLICT', `Payroll for ${period} already exists`);
  const cfg = await settings();
  const [y, m] = period.split('-').map(Number) as [number, number];
  const dim = daysInMonth(y, m);
  const monthStart = new Date(`${period}-01T00:00:00`);
  const monthEnd = new Date(y, m, 0, 23, 59, 59);
  // Employees whose last working day falls in or before this month are paid by their full and final settlement.
  const settled = await ExitSettlement.distinct('employeeId', { status: { $in: ['notice', 'computed', 'approved', 'paid'] }, lastWorkingDay: { $lte: `${period}-31` } });
  const employees = await Employee.find({ _id: { $nin: settled }, joinDate: { $lte: monthEnd }, $or: [{ exitDate: null }, { exitDate: { $gte: monthStart } }], monthlyCtcMinor: { $gt: 0 } }).lean();
  if (!employees.length) throw new AppError('VALIDATION_FAILED', 'No employees with a salary for this month. Set monthly CTC on employee profiles first.');
  const marks = await Attendance.find({ date: { $regex: `^${period}` } }, { employeeId: 1, date: 1, status: 1, note: 1 }).lean();
  const advances = await SalaryAdvance.find({ status: 'open' }).lean();
  // Approved expense claims marked "pay with payroll" go into the next run as non-taxable lines.
  const claims = await Reimbursement.find({ status: 'approved', payout: 'payroll', payrollRunId: null, exitId: null, employeeId: { $in: employees.map((e) => e._id) } }).sort({ number: 1 }).lean();
  const run = await inTransaction(async (session) => {
    const [r] = await PayrollRun.create([{ period, status: 'draft', settingsVersion: cfg.version, createdBy: req.auth!.userId }], { session });
    let gross = 0, ded = 0, net = 0, er = 0, reimb = 0;
    for (const e of employees) {
      const pd = paidDays(period, dim, cfg.daysBasis, marks.filter((x) => String(x.employeeId) === String(e._id)), e.joinDate, e.exitDate);
      const adv = advances.filter((a) => String(a.employeeId) === String(e._id)).map((a) => ({ code: 'ADV', name: 'Advance recovery', kind: 'deduction' as const, amountMinor: Math.min(a.monthlyRecoveryMinor, a.amountMinor - (a.recoveredMinor ?? 0)) }));
      const mine = claims.filter((c) => String(c.employeeId) === String(e._id));
      const rmb = mine.map((c) => ({ code: 'RMB', name: `Reimbursement ${c.number} · ${c.category.replace('_', ' ')}`, kind: 'reimbursement' as const, amountMinor: c.approvedMinor ?? c.amountMinor }));
      const slip = computePayslip({ monthlyCtcMinor: e.monthlyCtcMinor ?? 0, components: cfg.components, statutory: cfg.statutory, daysInMonth: pd.days, paidDaysMilli: pd.paid, pfApplicable: e.pfApplicable ?? true, esiApplicable: e.esiApplicable ?? true, ptApplicable: e.ptApplicable ?? true, tdsMinor: e.tdsMonthlyMinor ?? 0, extras: [...adv, ...rmb] });
      await Payslip.create([{ runId: r!._id, period, employeeId: e._id, employee: { code: e.code, name: e.name, designation: e.designation, department: e.department, pan: e.ids?.pan, uan: e.ids?.uan, bankAccount: e.bank?.accountNo ? `••••${e.bank.accountNo.slice(-4)}` : undefined }, daysInMonth: pd.days, paidDaysMilli: pd.paid, lopDaysMilli: slip.lopDaysMilli, earnings: slip.earnings, deductions: slip.deductions, employer: slip.employer, reimbursements: slip.reimbursements, reimbursementMinor: slip.reimbursementMinor, grossMinor: slip.grossMinor, totalDeductionsMinor: slip.totalDeductionsMinor, netMinor: slip.netMinor }], { session });
      if (mine.length) {
        const r2 = await Reimbursement.updateMany({ _id: { $in: mine.map((c) => c._id) }, status: 'approved', payrollRunId: null, exitId: null }, { $set: { payrollRunId: r!._id, payrollPeriod: period } }, { session });
        if (r2.modifiedCount !== mine.length) throw new AppError('CONFLICT', 'An expense claim changed while the run was being prepared; try again');
      }
      gross += slip.grossMinor; ded += slip.totalDeductionsMinor; net += slip.netMinor; er += slip.employer.reduce((a, x) => a + x.amountMinor, 0); reimb += slip.reimbursementMinor;
    }
    await PayrollRun.updateOne({ _id: r!._id }, { $set: { employeeCount: employees.length, grossMinor: gross, deductionsMinor: ded, netMinor: net, employerMinor: er, reimbursementMinor: reimb } }, { session });
    return r!;
  });
  await audit(req, { action: 'payroll.run_created', entity: 'payrollRun', entityId: run._id, summary: `Payroll draft for ${period}: ${employees.length} employees` });
  res.status(201).json(await PayrollRun.findById(run._id).lean());
});

payrollRouter.delete('/payroll/runs/:id', requirePermission('payroll.run.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Payroll run');
  const r = await PayrollRun.findOneAndUpdate({ _id: id, status: 'draft' }, { $set: { status: 'cancelled' } }).lean();
  if (!r) throw new AppError('INVALID_STATE', 'Only draft payroll can be discarded');
  await Payslip.deleteMany({ runId: id });
  await Reimbursement.updateMany({ payrollRunId: id, status: 'approved' }, { $unset: { payrollRunId: 1, payrollPeriod: 1 } });
  await audit(req, { action: 'payroll.run_discarded', entity: 'payrollRun', entityId: id, summary: `Payroll draft for ${r.period} discarded` });
  res.status(204).end();
});

/** Approval books the salary expense and liabilities. */
payrollRouter.post('/payroll/runs/:id/approve', requirePermission('payroll.run.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Payroll run');
  const run = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await PayrollRun.findOneAndUpdate({ _id: id, status: 'draft' }, { $set: { status: 'approved', approvedBy: req.auth!.userName, approvedAt: new Date() } }, { session, returnDocument: 'after' }).lean();
    if (!r) throw new AppError('INVALID_STATE', 'Only draft payroll can be approved');
    const slips = await Payslip.find({ runId: id }, null, { session }).lean();
    const sum = (list: 'deductions' | 'employer', code: string) => slips.reduce((a, s) => a + (s[list].find((x) => x.code === code)?.amountMinor ?? 0), 0);
    const pf = sum('deductions', 'PF'), pfEr = sum('employer', 'PF_ER'), esi = sum('deductions', 'ESI'), esiEr = sum('employer', 'ESI_ER'), pt = sum('deductions', 'PT'), tds = sum('deductions', 'TDS'), adv = sum('deductions', 'ADV');
    const otherDed = (r.deductionsMinor ?? 0) - pf - esi - pt - tds - adv;
    await postJournal(ctx, {
      memo: `Payroll ${r.period}`, source: { kind: 'payroll_run', id: r._id, number: r.period }, postingKey: `payroll:${r._id}`,
      lines: [
        { account: '6000', debit: r.grossMinor ?? 0 }, { account: '6010', debit: pfEr }, { account: '6020', debit: esiEr }, { account: '6030', debit: r.reimbursementMinor ?? 0 },
        { account: '2310', credit: pf + pfEr }, { account: '2320', credit: esi + esiEr }, { account: '2330', credit: pt }, { account: '2340', credit: tds },
        { account: '1150', credit: adv }, { account: '4900', credit: otherDed }, { account: '2300', credit: r.netMinor ?? 0 },
      ],
    });
    // Recover advances
    for (const s of slips) {
      const a = s.deductions.find((d) => d.code === 'ADV')?.amountMinor ?? 0;
      if (!a) continue;
      const open = await SalaryAdvance.findOne({ employeeId: s.employeeId, status: 'open' }, null, { session }).lean();
      if (!open) continue;
      const rec = (open.recoveredMinor ?? 0) + a;
      await SalaryAdvance.updateOne({ _id: open._id }, { $set: { recoveredMinor: rec, status: rec >= open.amountMinor ? 'closed' : 'open' } }, { session });
    }
    return r;
  });
  await audit(req, { action: 'payroll.approved', entity: 'payrollRun', entityId: id, summary: `Payroll ${run.period} approved: net ₹${((run.netMinor ?? 0) / 100).toFixed(2)}` });
  res.json(run);
});

payrollRouter.post('/payroll/runs/:id/pay', requirePermission('payroll.run.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Payroll run');
  const { method } = parse(z.object({ method: z.enum(['bank', 'cash', 'upi']) }), req.body);
  const run = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await PayrollRun.findOneAndUpdate({ _id: id, status: 'approved' }, { $set: { status: 'paid', paidAt: new Date(), paidVia: method } }, { session, returnDocument: 'after' }).lean();
    if (!r) throw new AppError('INVALID_STATE', 'Approve the payroll before marking it paid');
    await postJournal(ctx, { memo: `Salaries paid for ${r.period}`, source: { kind: 'payroll_run', id: r._id, number: r.period }, postingKey: `payroll-paid:${r._id}`, lines: [{ account: '2300', debit: r.netMinor ?? 0 }, { account: METHOD_ACCOUNT[method]!, credit: r.netMinor ?? 0 }] });
    await Reimbursement.updateMany({ payrollRunId: r._id, status: 'approved' }, { $set: { status: 'paid', paidAt: new Date(), paidVia: `payroll ${r.period}` } }, { session });
    return r;
  });
  await audit(req, { action: 'payroll.paid', entity: 'payrollRun', entityId: id, summary: `Salaries for ${run.period} paid by ${method}` });
  res.json(run);
});

payrollRouter.get('/payroll/payslips/:id', requirePermission('payroll.payslip.view'), async (req, res) => {
  const p = await Payslip.findById(idParam(req, 'id', 'Payslip')).lean();
  if (!p) throw notFound('Payslip');
  const run = await PayrollRun.findById(p.runId, { status: 1, period: 1 }).lean();
  res.json({ payslip: p, run });
});

payrollRouter.get('/payroll/advances', requirePermission('payroll.run.view'), async (_req, res) => {
  res.json({ items: await SalaryAdvance.find({}).sort({ date: -1 }).limit(200).lean() });
});

payrollRouter.post('/payroll/advances', requirePermission('payroll.run.create'), async (req, res) => {
  const input = parse(z.object({ employeeId: objectId, amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), monthlyRecoveryMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(['cash', 'bank', 'upi']), note: optStr(200) }), req.body);
  if (input.monthlyRecoveryMinor > input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Monthly recovery cannot exceed the advance', { fields: { monthlyRecoveryMinor: 'Too high' } });
  const e = await Employee.findById(input.employeeId, { name: 1 }).lean();
  if (!e) throw notFound('Employee');
  if (await SalaryAdvance.exists({ employeeId: e._id, status: 'open' })) throw new AppError('CONFLICT', `${e.name} already has an advance being recovered`);
  const adv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const [a] = await SalaryAdvance.create([{ ...input, employeeName: e.name }], { session });
    await postJournal(ctx, { memo: `Salary advance to ${e.name}`, source: { kind: 'salary_advance', id: a!._id }, postingKey: `advance:${a!._id}`, lines: [{ account: '1150', debit: input.amountMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }] });
    return a!;
  });
  await audit(req, { action: 'payroll.advance', entity: 'salaryAdvance', entityId: adv._id, summary: `Advance ₹${(input.amountMinor / 100).toFixed(2)} to ${e.name}` });
  res.status(201).json(adv);
});
