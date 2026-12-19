import { describe, expect, it } from 'vitest';
import { computeGratuity, computeLeaveEncashment, computePayslip, DEFAULT_COMPONENTS, DEFAULT_FNF_POLICY, DEFAULT_STATUTORY, inclusiveDays, noticeShortfall, perDayAmount, serviceLength } from '../src/payroll';

const base = { components: DEFAULT_COMPONENTS, statutory: DEFAULT_STATUTORY, daysInMonth: 30, pfApplicable: true, esiApplicable: true, ptApplicable: true };

describe('payroll', () => {
  it('splits CTC into components that add back to CTC for a full month', () => {
    const r = computePayslip({ ...base, monthlyCtcMinor: 3_000_000, paidDaysMilli: 30_000 });
    expect(r.grossMinor).toBe(3_000_000);
    expect(r.earnings.find((e) => e.code === 'BASIC')!.amountMinor).toBe(1_500_000);
    expect(r.earnings.find((e) => e.code === 'HRA')!.amountMinor).toBe(600_000);
    expect(r.earnings.find((e) => e.code === 'SPECIAL')!.amountMinor).toBe(3_000_000 - 1_500_000 - 600_000 - 160_000);
  });
  it('caps PF at the configured wage ceiling and skips ESI above threshold', () => {
    const r = computePayslip({ ...base, monthlyCtcMinor: 4_000_000, paidDaysMilli: 30_000 });
    expect(r.deductions.find((d) => d.code === 'PF')!.amountMinor).toBe(180_000); // 12% of 15,000
    expect(r.deductions.find((d) => d.code === 'ESI')).toBeUndefined();
    expect(r.deductions.find((d) => d.code === 'PT')!.amountMinor).toBe(20_000);
    expect(r.netMinor).toBe(r.grossMinor - r.totalDeductionsMinor);
  });
  it('applies ESI below threshold, rounded up to the rupee', () => {
    const r = computePayslip({ ...base, monthlyCtcMinor: 1_800_000, paidDaysMilli: 30_000 });
    // 0.75% of 18,000 = 135.00
    expect(r.deductions.find((d) => d.code === 'ESI')!.amountMinor).toBe(13_500);
    expect(r.employer.find((d) => d.code === 'ESI_ER')!.amountMinor).toBe(58_500);
    expect(r.deductions.find((d) => d.code === 'PT')).toBeUndefined();
  });
  it('prorates for loss-of-pay days', () => {
    const r = computePayslip({ ...base, monthlyCtcMinor: 3_000_000, paidDaysMilli: 27_000 });
    expect(r.grossMinor).toBe(2_700_000);
    expect(r.lopDaysMilli).toBe(3000);
  });
  it('uses configuration, not hard-coded rates', () => {
    const r = computePayslip({ ...base, statutory: { ...DEFAULT_STATUTORY, pf: { ...DEFAULT_STATUTORY.pf, employeeRate: 1000 } }, monthlyCtcMinor: 2_000_000, paidDaysMilli: 30_000 });
    expect(r.deductions.find((d) => d.code === 'PF')!.amountMinor).toBe(100_000); // 10% of basic 10,000
  });
});

describe('reimbursements in payroll', () => {
  it('adds approved claims to net pay without touching gross, ESI or PT', () => {
    const without = computePayslip({ ...base, monthlyCtcMinor: 2_000_000, paidDaysMilli: 30_000 });
    const withClaim = computePayslip({ ...base, monthlyCtcMinor: 2_000_000, paidDaysMilli: 30_000, extras: [{ code: 'RMB', name: 'Travel claim RMB/1', kind: 'reimbursement', amountMinor: 250_000 }] });
    expect(withClaim.grossMinor).toBe(without.grossMinor);
    expect(withClaim.totalDeductionsMinor).toBe(without.totalDeductionsMinor);
    expect(withClaim.reimbursementMinor).toBe(250_000);
    expect(withClaim.netMinor).toBe(without.netMinor + 250_000);
    expect(withClaim.reimbursements).toEqual([{ code: 'RMB', name: 'Travel claim RMB/1', amountMinor: 250_000 }]);
  });
});

describe('full and final settlement helpers', () => {
  const g = DEFAULT_FNF_POLICY.gratuity;
  it('measures service in completed years, months and days', () => {
    expect(serviceLength('2019-07-01', '2026-12-12')).toEqual({ years: 7, months: 5, days: 12 });
    expect(serviceLength('2021-03-15', '2026-03-14')).toEqual({ years: 5, months: 0, days: 0 });
    expect(inclusiveDays('2026-12-01', '2026-12-12')).toBe(12);
  });
  it('pays gratuity only after the qualifying service, rounding a part-year over six months up', () => {
    expect(computeGratuity({ basisMonthlyMinor: 2_600_000, joinDate: '2022-01-01', lastWorkingDay: '2026-06-30', policy: g }).eligible).toBe(false);
    const r = computeGratuity({ basisMonthlyMinor: 2_600_000, joinDate: '2019-07-01', lastWorkingDay: '2026-02-15', policy: g });
    // 6 years 7.5 months -> 7 years; 26,000 x 15 / 26 x 7 = 1,05,000
    expect(r).toMatchObject({ eligible: true, serviceYears: 6, countedYears: 7, amountMinor: 10_500_000, capped: false });
    const six = computeGratuity({ basisMonthlyMinor: 2_600_000, joinDate: '2019-07-01', lastWorkingDay: '2025-12-31', policy: g });
    expect(six.countedYears).toBe(6);
    expect(computeGratuity({ basisMonthlyMinor: 2_600_000, joinDate: '2025-01-01', lastWorkingDay: '2026-03-31', policy: g, fixedTerm: true }).eligible).toBe(true);
    expect(computeGratuity({ basisMonthlyMinor: 1_000_000_000, joinDate: '1990-01-01', lastWorkingDay: '2026-01-01', policy: g })).toMatchObject({ capped: true, amountMinor: g.capMinor });
  });
  it('encashes leave up to the configured cap at the configured per-day rate', () => {
    expect(computeLeaveEncashment({ basisMonthlyMinor: 2_600_000, balanceMilli: 12_500, policy: DEFAULT_FNF_POLICY.leaveEncashment })).toEqual({ daysMilli: 12_500, amountMinor: 1_250_000 });
    expect(computeLeaveEncashment({ basisMonthlyMinor: 2_600_000, balanceMilli: 45_000, policy: DEFAULT_FNF_POLICY.leaveEncashment }).daysMilli).toBe(30_000);
    expect(computeLeaveEncashment({ basisMonthlyMinor: 2_600_000, balanceMilli: 10_000, policy: { ...DEFAULT_FNF_POLICY.leaveEncashment, enabled: false } }).amountMinor).toBe(0);
  });
  it('works out the notice shortfall from the day after notice to the last working day', () => {
    expect(noticeShortfall({ noticeDate: '2026-11-20', lastWorkingDay: '2026-12-12', noticeDays: 30 })).toEqual({ servedDays: 22, shortfallDays: 8 });
    expect(noticeShortfall({ noticeDate: '2026-11-01', lastWorkingDay: '2026-12-12', noticeDays: 30 }).shortfallDays).toBe(0);
    expect(perDayAmount(3_000_000, 8_000, 30)).toBe(800_000);
  });
});
