/**
 * Calendar-day helpers and the API shapes of HR and payroll rows. Calendar days are stored as
 * PostgreSQL `date` (Prisma hands them over as UTC midnight) and returned as YYYY-MM-DD strings; value
 * objects stored as columns (bank details, IDs, snapshots, self/manager review parts) are returned
 * nested as before, and child-table lines under their old property names.
 */
import { daysInMonth } from '@godevsflow/shared/payroll';
import type { Prisma } from '../../db/client';
import { currentTenant } from '../../lib/tenant-context';

/** The current organisation, for compound unique keys that lead with organizationId. */
export function orgId() {
  const id = currentTenant()?.organizationId;
  if (!id) throw new Error('No tenant context');
  return id;
}

/** A YYYY-MM-DD string as the value of a `date` column. */
export const day = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
/** A `date` column as YYYY-MM-DD. */
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const ymdOrNull = (d: Date | null | undefined) => (d ? ymd(d) : null);

/** The days of a YYYY-MM month as a range on a `date` column. */
export function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { gte: day(`${month}-01`), lte: day(`${month}-${String(daysInMonth(y, m)).padStart(2, '0')}`) };
}

/** Drops keys whose value is undefined (so `{ a: undefined }` does not overwrite a column). */
export const defined = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

// ------------------------------------------------------------------ employees

export const EMPLOYEE_INCLUDE = {
  leaveBalances: { select: { leaveType: true, balanceMilli: true } },
  documents: { select: { name: true, kind: true, note: true, addedAt: true }, orderBy: { addedAt: 'asc' } },
} satisfies Prisma.EmployeeInclude;

type EmployeeCols = {
  bankAccountName: string | null; bankAccountNo: string | null; bankIfsc: string | null;
  pan: string | null; uan: string | null; esiNo: string | null;
  leaveBalances?: { leaveType: string; balanceMilli: number }[];
  documents?: { name: string; kind: string; note: string | null; addedAt: Date }[];
};

/** API shape of an employee: `bank`, `ids`, `leaveBalance` and `documents` nested as before. */
export function employeeOut<T extends EmployeeCols>(e: T) {
  const { bankAccountName, bankAccountNo, bankIfsc, pan, uan, esiNo, leaveBalances, documents, ...rest } = e;
  return {
    ...rest,
    bank: bankAccountName || bankAccountNo || bankIfsc ? { accountName: bankAccountName ?? undefined, accountNo: bankAccountNo ?? undefined, ifsc: bankIfsc ?? undefined } : undefined,
    ids: pan || uan || esiNo ? { pan: pan ?? undefined, uan: uan ?? undefined, esiNo: esiNo ?? undefined } : undefined,
    ...(leaveBalances ? { leaveBalance: Object.fromEntries(leaveBalances.map((b) => [b.leaveType, b.balanceMilli])) } : {}),
    ...(documents ? { documents } : {}),
  };
}
export type EmployeeOut = ReturnType<typeof employeeOut<EmployeeCols & Record<string, unknown>>>;

/** Columns for the API's `bank` and `ids` objects (an object sent replaces the whole group). */
export function bankAndIds(input: { bank?: { accountName?: string; accountNo?: string; ifsc?: string }; ids?: { pan?: string; uan?: string; esiNo?: string } }) {
  return {
    ...('bank' in input ? { bankAccountName: input.bank?.accountName ?? null, bankAccountNo: input.bank?.accountNo ?? null, bankIfsc: input.bank?.ifsc ?? null } : {}),
    ...('ids' in input ? { pan: input.ids?.pan ?? null, uan: input.ids?.uan ?? null, esiNo: input.ids?.esiNo ?? null } : {}),
  };
}

export const maskAccount = (no: string | null | undefined) => (no ? `••••${no.slice(-4)}` : undefined);

// ------------------------------------------------------------------ attendance, leave, holidays

export const attendanceOut = <T extends { date: Date }>(a: T) => ({ ...a, date: ymd(a.date) });
export const leaveOut = <T extends { from: Date; to: Date }>(l: T) => ({ ...l, from: ymd(l.from), to: ymd(l.to) });
export const holidayOut = <T extends { date: Date }>(h: T) => ({ ...h, date: ymd(h.date) });
export type LeaveOut = ReturnType<typeof leaveOut<{ id: string; employeeId: string; employeeName: string | null; type: string; from: Date; to: Date; halfDay: boolean; daysMilli: number; status: string }>>;

// ------------------------------------------------------------------ payroll

type Line = { kind: string; code: string; name: string; amountMinor: number; note?: string | null };
const byKind = (lines: Line[], kind: string) => lines.filter((l) => l.kind === kind).map(({ code, name, amountMinor, note }) => ({ code, name, amountMinor, ...(note ? { note } : {}) }));

export const LINES = { orderBy: [{ kind: 'asc' }, { lineNo: 'asc' }] } satisfies Prisma.PayslipLineFindManyArgs & Prisma.ExitSettlementLineFindManyArgs;

/** Payslip and settlement lines as rows: kind and position in their list. */
export function lineRows(lists: Partial<Record<'earning' | 'deduction' | 'employer' | 'reimbursement', { code: string; name: string; amountMinor: number }[]>>) {
  return Object.entries(lists).flatMap(([kind, list]) => (list ?? []).map((l, i) => ({ kind: kind as 'earning', lineNo: i + 1, code: l.code, name: l.name, amountMinor: l.amountMinor })));
}

type PayslipCols = { employeeCode: string | null; employeeName: string | null; designation: string | null; department: string | null; pan: string | null; uan: string | null; bankAccount: string | null; lines?: Line[] };
export function payslipOut<T extends PayslipCols>(p: T) {
  const { employeeCode, employeeName, designation, department, pan, uan, bankAccount, lines = [], ...rest } = p;
  return {
    ...rest,
    employee: { code: employeeCode, name: employeeName, designation, department, pan, uan, bankAccount },
    earnings: byKind(lines, 'earning'), deductions: byKind(lines, 'deduction'), employer: byKind(lines, 'employer'), reimbursements: byKind(lines, 'reimbursement'),
  };
}

// ------------------------------------------------------------------ reimbursements, reviews

export const claimOut = <T extends { expenseDate: Date }>(c: T) => ({ ...c, expenseDate: ymd(c.expenseDate) });

export const CYCLE_INCLUDE = { items: { orderBy: { lineNo: 'asc' } } } satisfies Prisma.ReviewCycleInclude;
type CycleCols = { periodFrom: Date; periodTo: Date; selfDue: Date | null; managerDue: Date | null; items?: { key: string; title: string; kind: string; description: string | null; weight: number | null }[] };
export function cycleOut<T extends CycleCols>(c: T) {
  return {
    ...c,
    periodFrom: ymd(c.periodFrom), periodTo: ymd(c.periodTo), selfDue: ymdOrNull(c.selfDue), managerDue: ymdOrNull(c.managerDue),
    items: (c.items ?? []).map(({ key, title, kind, description, weight }) => ({ key, title, kind, description, weight })),
  };
}

export const REVIEW_INCLUDE = { ratings: { orderBy: [{ part: 'asc' }, { lineNo: 'asc' }] } } satisfies Prisma.PerformanceReviewInclude;
type ReviewCols = {
  selfSummary: string | null; selfSubmittedAt: Date | null; selfSavedAt: Date | null;
  managerSummary: string | null; managerOverallRating: number | null; managerSubmittedAt: Date | null; managerSavedAt: Date | null;
  ratings: { part: string; key: string; rating: number | null; comment: string | null }[];
};
/** API shape of a review: the employee's and the reviewer's parts as `self` and `manager`. */
export function reviewOut<T extends ReviewCols>(r: T) {
  const { selfSummary, selfSubmittedAt, selfSavedAt, managerSummary, managerOverallRating, managerSubmittedAt, managerSavedAt, ratings, ...rest } = r;
  const part = (p: string) => ratings.filter((x) => x.part === p).map(({ key, rating, comment }) => ({ key, rating, comment }));
  return {
    ...rest,
    self: { ratings: part('self'), summary: selfSummary, submittedAt: selfSubmittedAt, savedAt: selfSavedAt },
    manager: { ratings: part('manager'), summary: managerSummary, overallRating: managerOverallRating, submittedAt: managerSubmittedAt, savedAt: managerSavedAt },
  };
}
export type ReviewOut = ReturnType<typeof reviewOut<ReviewCols & { id: string; employeeUserId: string | null; reviewerUserId: string; status: string; cycleId: string; employeeName: string | null; cycleName: string | null }>>;

// ------------------------------------------------------------------ exits

export const EXIT_INCLUDE = { lines: LINES, salaryPeriods: { orderBy: { lineNo: 'asc' } } } satisfies Prisma.ExitSettlementInclude;

type ExitCols = {
  employeeCode: string | null; employeeName: string | null; designation: string | null; department: string | null; employeeJoinDate: Date | null;
  pan: string | null; uan: string | null; bankAccount: string | null; employmentType: string | null;
  noticeDate: Date; lastWorkingDay: Date; computedAt: Date | null;
  leaveEncDaysMilli: number | null; leaveEncPerDayBasisMinor: number | null; leaveEncAmountMinor: number | null;
  gratuityEligible: boolean | null; gratuityServiceYears: number | null; gratuityCountedYears: number | null; gratuityBasisMinor: number | null; gratuityAmountMinor: number | null; gratuityCapped: boolean | null; gratuityReason: string | null;
  serviceYears: number | null; serviceMonths: number | null; serviceDays: number | null;
  lines?: Line[];
  salaryPeriods?: { period: string; from: Date; to: Date; daysInMonth: number; paidDaysMilli: number; grossMinor: number }[];
};

/** The adjustments HR entered, read back from their settlement lines. */
export const adjustmentsOf = (lines: Line[]) =>
  lines.filter((l) => l.code === 'ADJ_E' || l.code === 'ADJ_D').map((l) => ({ name: l.name, kind: (l.code === 'ADJ_E' ? 'earning' : 'deduction') as 'earning' | 'deduction', amountMinor: l.amountMinor }));

export function exitOut<T extends ExitCols>(x: T) {
  const {
    employeeCode, employeeName, designation, department, employeeJoinDate, pan, uan, bankAccount, employmentType,
    leaveEncDaysMilli, leaveEncPerDayBasisMinor, leaveEncAmountMinor,
    gratuityEligible, gratuityServiceYears, gratuityCountedYears, gratuityBasisMinor, gratuityAmountMinor, gratuityCapped, gratuityReason,
    serviceYears, serviceMonths, serviceDays, lines, salaryPeriods, ...rest
  } = x;
  const computed = x.computedAt != null;
  return {
    ...rest,
    noticeDate: ymd(x.noticeDate), lastWorkingDay: ymd(x.lastWorkingDay),
    employee: { code: employeeCode, name: employeeName, designation, department, joinDate: ymdOrNull(employeeJoinDate), pan, uan, bankAccount, employmentType },
    ...(lines ? { earnings: byKind(lines, 'earning'), deductions: byKind(lines, 'deduction'), employer: byKind(lines, 'employer'), reimbursements: byKind(lines, 'reimbursement'), adjustments: adjustmentsOf(lines) } : {}),
    ...(salaryPeriods ? { salaryPeriods: salaryPeriods.map((s) => ({ period: s.period, from: ymd(s.from), to: ymd(s.to), daysInMonth: s.daysInMonth, paidDaysMilli: s.paidDaysMilli, grossMinor: s.grossMinor })) } : {}),
    ...(computed
      ? {
          leaveEncashment: { daysMilli: leaveEncDaysMilli, perDayBasisMinor: leaveEncPerDayBasisMinor, amountMinor: leaveEncAmountMinor },
          gratuity: { eligible: gratuityEligible, serviceYears: gratuityServiceYears, countedYears: gratuityCountedYears, basisMinor: gratuityBasisMinor, amountMinor: gratuityAmountMinor, capped: gratuityCapped, ...(gratuityReason ? { reason: gratuityReason } : {}) },
          service: { years: serviceYears, months: serviceMonths, days: serviceDays },
        }
      : {}),
  };
}
