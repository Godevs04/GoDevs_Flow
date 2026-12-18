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
  extras?: { code: string; name: string; kind: 'earning' | 'deduction'; amountMinor: number }[];
  tdsMinor?: number;
}

export interface PayslipLine { code: string; name: string; amountMinor: number }
export interface PayslipResult {
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  employer: PayslipLine[];
  grossMinor: number;
  totalDeductionsMinor: number;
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
  return { earnings, deductions, employer, grossMinor: gross, totalDeductionsMinor: totalDed, netMinor: gross - totalDed, pfWageMinor: pfWage, lopDaysMilli: input.daysInMonth * 1000 - paid };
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
