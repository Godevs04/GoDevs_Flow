/**
 * Payroll calculation. Every legal rate, ceiling and slab is configuration supplied by the
 * organisation (seeded with commonly used values that must be verified); nothing statutory is
 * hard-coded here. Money is integer paise; rates use RATE_SCALE (10000 = 100%).
 */

export interface SalaryComponent {
  code: string;
  name: string;
  kind: 'earning' | 'deduction';
  /** fixed: amountMinor; percent_of_basic / percent_of_gross: rate; balance: CTC minus other earnings. */
  calc: 'fixed' | 'percent_of_basic' | 'percent_of_ctc' | 'balance';
  amountMinor?: number;
  rate?: number;
  /** Counts toward PF wage (basic + DA typically). */
  pfWage?: boolean;
  /** Reduced for loss-of-pay days. */
  prorate?: boolean;
}

export interface StatutoryConfig {
  pf: { enabled: boolean; employeeRate: number; employerRate: number; wageCeilingMinor: number | null; capAtCeiling: boolean };
  esi: { enabled: boolean; employeeRate: number; employerRate: number; grossThresholdMinor: number };
  /** Professional tax: monthly slabs on gross; first matching slab where gross <= upToMinor (null = no upper bound). */
  pt: { enabled: boolean; slabs: { upToMinor: number | null; amountMinor: number }[] };
}

export interface PayslipInput {
  monthlyCtcMinor: number;
  components: SalaryComponent[];
  statutory: StatutoryConfig;
  daysInMonth: number;
  /** Paid days in milli (e.g. 28.5 days = 28500). */
  paidDaysMilli: number;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  /**
   * Extra lines for this month. `reimbursement` lines (approved expense claims) are paid with the
   * salary but are not wages: they are added to net pay only, never to gross, PF, ESI or PT.
   */
  extras?: { code: string; name: string; kind: 'earning' | 'deduction' | 'reimbursement'; amountMinor: number }[];
  tdsMinor?: number;
}

export interface PayslipLine { code: string; name: string; amountMinor: number }
export interface PayslipResult {
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  employer: PayslipLine[];
  /** Non-taxable reimbursements paid with this salary (not part of gross). */
  reimbursements: PayslipLine[];
  grossMinor: number;
  totalDeductionsMinor: number;
  reimbursementMinor: number;
  netMinor: number;
  pfWageMinor: number;
  lopDaysMilli: number;
}

const divRound = (n: bigint, d: bigint) => {
  const q = n / d;
  const r = n % d;
  return Number(r * 2n >= d ? q + 1n : q);
};
const pct = (amount: number, rate: number) => divRound(BigInt(amount) * BigInt(rate), 10_000n);

export function computePayslip(input: PayslipInput): PayslipResult {
  if (input.daysInMonth <= 0) throw new Error('daysInMonth must be positive');
  const paid = Math.max(0, Math.min(input.paidDaysMilli, input.daysInMonth * 1000));
  const prorate = (amount: number) => divRound(BigInt(amount) * BigInt(paid), BigInt(input.daysInMonth * 1000));

  // Full-month amounts first, then prorate.
  const full = new Map<string, number>();
  const basic = input.components.find((c) => c.code === 'BASIC');
  const basicFull = basic ? (basic.calc === 'fixed' ? basic.amountMinor ?? 0 : pct(input.monthlyCtcMinor, basic.rate ?? 0)) : 0;
  for (const c of input.components.filter((x) => x.kind === 'earning' && x.calc !== 'balance')) {
    const v = c.code === 'BASIC' ? basicFull : c.calc === 'fixed' ? c.amountMinor ?? 0 : c.calc === 'percent_of_basic' ? pct(basicFull, c.rate ?? 0) : pct(input.monthlyCtcMinor, c.rate ?? 0);
    full.set(c.code, v);
  }
  const balance = input.components.find((c) => c.kind === 'earning' && c.calc === 'balance');
  if (balance) {
    const used = [...full.values()].reduce((a, b) => a + b, 0);
    full.set(balance.code, Math.max(0, input.monthlyCtcMinor - used));
  }

  const earnings: PayslipLine[] = [];
  let pfWage = 0;
  for (const c of input.components.filter((x) => x.kind === 'earning')) {
    const v = c.prorate === false ? full.get(c.code) ?? 0 : prorate(full.get(c.code) ?? 0);
    if (v === 0) continue;
    earnings.push({ code: c.code, name: c.name, amountMinor: v });
    if (c.pfWage) pfWage += v;
  }
  for (const e of input.extras?.filter((x) => x.kind === 'earning') ?? []) if (e.amountMinor) earnings.push({ code: e.code, name: e.name, amountMinor: e.amountMinor });
  const gross = earnings.reduce((a, e) => a + e.amountMinor, 0);

  const deductions: PayslipLine[] = [];
  const employer: PayslipLine[] = [];
  const s = input.statutory;
  if (s.pf.enabled && input.pfApplicable && pfWage > 0) {
    const base = s.pf.capAtCeiling && s.pf.wageCeilingMinor ? Math.min(pfWage, s.pf.wageCeilingMinor) : pfWage;
    deductions.push({ code: 'PF', name: 'Provident fund (employee)', amountMinor: pct(base, s.pf.employeeRate) });
    employer.push({ code: 'PF_ER', name: 'Provident fund (employer)', amountMinor: pct(base, s.pf.employerRate) });
  }
  if (s.esi.enabled && input.esiApplicable && gross > 0 && gross <= s.esi.grossThresholdMinor) {
    // ESI contributions are rounded up to the next rupee.
    const up = (v: bigint) => Number(((v + 999_999n) / 1_000_000n) * 100n);
    deductions.push({ code: 'ESI', name: 'ESI (employee)', amountMinor: up(BigInt(gross) * BigInt(s.esi.employeeRate)) });
    employer.push({ code: 'ESI_ER', name: 'ESI (employer)', amountMinor: up(BigInt(gross) * BigInt(s.esi.employerRate)) });
  }
  if (s.pt.enabled && input.ptApplicable && gross > 0) {
    const slab = [...s.pt.slabs].sort((a, b) => (a.upToMinor ?? Infinity) - (b.upToMinor ?? Infinity)).find((x) => x.upToMinor === null || gross <= x.upToMinor);
    if (slab && slab.amountMinor > 0) deductions.push({ code: 'PT', name: 'Professional tax', amountMinor: slab.amountMinor });
  }
  if (input.tdsMinor) deductions.push({ code: 'TDS', name: 'Income tax (TDS)', amountMinor: input.tdsMinor });
  for (const c of input.components.filter((x) => x.kind === 'deduction')) {
    const v = c.calc === 'fixed' ? c.amountMinor ?? 0 : c.calc === 'percent_of_basic' ? pct(basicFull, c.rate ?? 0) : pct(input.monthlyCtcMinor, c.rate ?? 0);
    if (v) deductions.push({ code: c.code, name: c.name, amountMinor: v });
  }
  for (const e of input.extras?.filter((x) => x.kind === 'deduction') ?? []) if (e.amountMinor) deductions.push({ code: e.code, name: e.name, amountMinor: e.amountMinor });

  const totalDed = deductions.reduce((a, d) => a + d.amountMinor, 0);
  const reimbursements = (input.extras ?? []).filter((x) => x.kind === 'reimbursement' && x.amountMinor > 0).map(({ code, name, amountMinor }) => ({ code, name, amountMinor }));
  const reimb = reimbursements.reduce((a, r) => a + r.amountMinor, 0);
  return { earnings, deductions, employer, reimbursements, grossMinor: gross, totalDeductionsMinor: totalDed, reimbursementMinor: reimb, netMinor: gross - totalDed + reimb, pfWageMinor: pfWage, lopDaysMilli: input.daysInMonth * 1000 - paid };
}

/**
 * Starting values commonly used in India at the time of writing. They are defaults only; the
 * organisation must verify them and can change every value in Payroll settings.
 */
export const DEFAULT_STATUTORY: StatutoryConfig = {
  pf: { enabled: true, employeeRate: 1200, employerRate: 1200, wageCeilingMinor: 1_500_000, capAtCeiling: true },
  esi: { enabled: true, employeeRate: 75, employerRate: 325, grossThresholdMinor: 2_100_000 },
  pt: { enabled: true, slabs: [{ upToMinor: 2_100_000, amountMinor: 0 }, { upToMinor: null, amountMinor: 20_000 }] },
};

export const DEFAULT_COMPONENTS: SalaryComponent[] = [
  { code: 'BASIC', name: 'Basic', kind: 'earning', calc: 'percent_of_ctc', rate: 5000, pfWage: true, prorate: true },
  { code: 'HRA', name: 'House rent allowance', kind: 'earning', calc: 'percent_of_basic', rate: 4000, prorate: true },
  { code: 'CONV', name: 'Conveyance', kind: 'earning', calc: 'fixed', amountMinor: 160_000, prorate: true },
  { code: 'SPECIAL', name: 'Special allowance', kind: 'earning', calc: 'balance', prorate: true },
];

export function daysInMonth(year: number, month1: number) {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

// ------------------------------------------------------------------ exit / full and final settlement

/** Which monthly amount a per-day rate is taken from. */
export type FnfBasis = 'basic' | 'gross';

/**
 * Full-and-final settlement rules. Every number is the organisation's setting; nothing here is law.
 * Per-day rates are `monthly basis / dayDivisor`.
 */
export interface FnfPolicy {
  leaveEncashment: { enabled: boolean; leaveTypes: string[]; maxDaysMilli: number | null; basis: FnfBasis; dayDivisor: number };
  noticePay: { defaultNoticeDays: number; basis: FnfBasis; dayDivisor: number; recoverShortfall: boolean; payInLieuOnTermination: boolean };
  gratuity: {
    enabled: boolean;
    /** Completed years of continuous service needed. */
    eligibilityYears: number;
    /** Shorter qualifying service for contract / fixed-term staff (null = same as everyone). */
    fixedTermEligibilityYears: number | null;
    daysPerYear: number;
    dayDivisor: number;
    basis: FnfBasis;
    /** A final part-year longer than this many months counts as a full year. */
    roundUpAfterMonths: number;
    /** Upper limit on the gratuity amount (null = none). */
    capMinor: number | null;
  };
}

/**
 * Starting values commonly used in India at the time of writing (Payment of Gratuity Act, 1972 and
 * the Code on Social Security, 2020: 15 days' wages per completed year at monthly wages / 26, five
 * years' continuous service, one year for fixed-term employment, a ₹20 lakh ceiling, and a final
 * part-year over six months counted as a year; earned-leave encashment at basic / 26 up to 30 days;
 * 30 days' notice). THESE MUST BE CHECKED against the current law, state rules, the appointment
 * letter and the employer's own policy before any settlement is paid. They are settings, not law.
 */
export const DEFAULT_FNF_POLICY: FnfPolicy = {
  leaveEncashment: { enabled: true, leaveTypes: ['earned'], maxDaysMilli: 30_000, basis: 'basic', dayDivisor: 26 },
  noticePay: { defaultNoticeDays: 30, basis: 'gross', dayDivisor: 30, recoverShortfall: true, payInLieuOnTermination: true },
  gratuity: { enabled: true, eligibilityYears: 5, fixedTermEligibilityYears: 1, daysPerYear: 15, dayDivisor: 26, basis: 'basic', roundUpAfterMonths: 6, capMinor: 2_000_000_000 },
};

const ymd = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number) as [number, number, number];
  return { y, m, d };
};
const utc = (s: string) => {
  const { y, m, d } = ymd(s);
  return Date.UTC(y, m - 1, d);
};

/** Days from `from` to `to`, both inclusive (0 when `to` is before `from`). */
export function inclusiveDays(from: string, to: string) {
  return Math.max(0, Math.round((utc(to) - utc(from)) / 86_400_000) + 1);
}

/** Completed years, months and days of service from the joining date to the last working day (inclusive). */
export function serviceLength(joinDate: string, lastWorkingDay: string) {
  const a = ymd(joinDate);
  const endExclusive = new Date(utc(lastWorkingDay) + 86_400_000);
  const b = { y: endExclusive.getUTCFullYear(), m: endExclusive.getUTCMonth() + 1, d: endExclusive.getUTCDate() };
  let years = b.y - a.y;
  let months = b.m - a.m;
  let days = b.d - a.d;
  if (days < 0) {
    months -= 1;
    days += new Date(Date.UTC(b.y, b.m - 1, 0)).getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return { years: 0, months: 0, days: 0 };
  return { years, months, days };
}

/** monthly × daysMilli / (divisor × 1000), rounded to the paisa. */
export function perDayAmount(monthlyMinor: number, daysMilli: number, divisor: number) {
  if (divisor <= 0) throw new Error('divisor must be positive');
  return divRound(BigInt(monthlyMinor) * BigInt(daysMilli), BigInt(divisor) * 1000n);
}

export interface GratuityResult { eligible: boolean; serviceYears: number; countedYears: number; amountMinor: number; capped: boolean; reason?: string }

export function computeGratuity(i: { basisMonthlyMinor: number; joinDate: string; lastWorkingDay: string; policy: FnfPolicy['gratuity']; fixedTerm?: boolean }): GratuityResult {
  const len = serviceLength(i.joinDate, i.lastWorkingDay);
  const need = i.fixedTerm && i.policy.fixedTermEligibilityYears != null ? i.policy.fixedTermEligibilityYears : i.policy.eligibilityYears;
  if (!i.policy.enabled) return { eligible: false, serviceYears: len.years, countedYears: 0, amountMinor: 0, capped: false, reason: 'Gratuity is switched off in the settlement rules' };
  if (len.years < need) return { eligible: false, serviceYears: len.years, countedYears: 0, amountMinor: 0, capped: false, reason: `Needs ${need} completed year(s) of service; has ${len.years}` };
  const roundUp = len.months > i.policy.roundUpAfterMonths || (len.months === i.policy.roundUpAfterMonths && len.days > 0);
  const counted = len.years + (roundUp ? 1 : 0);
  const raw = divRound(BigInt(i.basisMonthlyMinor) * BigInt(i.policy.daysPerYear) * BigInt(counted), BigInt(i.policy.dayDivisor));
  const capped = i.policy.capMinor != null && raw > i.policy.capMinor;
  return { eligible: true, serviceYears: len.years, countedYears: counted, amountMinor: capped ? i.policy.capMinor! : raw, capped };
}

export function computeLeaveEncashment(i: { basisMonthlyMinor: number; balanceMilli: number; policy: FnfPolicy['leaveEncashment'] }) {
  if (!i.policy.enabled || i.balanceMilli <= 0) return { daysMilli: 0, amountMinor: 0 };
  const daysMilli = i.policy.maxDaysMilli != null ? Math.min(i.balanceMilli, i.policy.maxDaysMilli) : i.balanceMilli;
  return { daysMilli, amountMinor: perDayAmount(i.basisMonthlyMinor, daysMilli, i.policy.dayDivisor) };
}

/** Notice served counts from the day after notice is given up to the last working day. */
export function noticeShortfall(i: { noticeDate: string; lastWorkingDay: string; noticeDays: number }) {
  const served = Math.max(0, inclusiveDays(i.noticeDate, i.lastWorkingDay) - 1);
  return { servedDays: served, shortfallDays: Math.max(0, i.noticeDays - served) };
}
