import { describe, expect, it } from 'vitest';
import { computePayslip, DEFAULT_COMPONENTS, DEFAULT_STATUTORY } from '../src/payroll';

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
