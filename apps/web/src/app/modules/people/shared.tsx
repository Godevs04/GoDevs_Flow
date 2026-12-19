import { cn } from '../../../lib/cn';

export interface Employee {
  _id: string;
  code: string;
  name: string;
  phone?: string;
  email?: string;
  gender?: 'female' | 'male' | 'other';
  dob?: string;
  joinDate: string;
  exitDate?: string;
  exitReason?: string;
  department?: string;
  designation?: string;
  branchId?: string;
  status: 'active' | 'on_notice' | 'exited';
  employmentType: 'full_time' | 'part_time' | 'contract' | 'intern';
  monthlyCtcMinor?: number;
  pfApplicable?: boolean;
  esiApplicable?: boolean;
  ptApplicable?: boolean;
  tdsMonthlyMinor?: number;
  bank?: { accountName?: string; accountNo?: string; ifsc?: string };
  ids?: { pan?: string; uan?: string; esiNo?: string };
  address?: string;
  emergencyContact?: string;
  weeklyOff?: number[];
  leaveBalance?: Record<string, number>;
  documents?: { name: string; kind: string; note?: string; addedAt: string }[];
  isCommissionEarner?: boolean;
  commissionRate?: number;
  custom?: Record<string, unknown>;
  /** The login linked to this record (for self-service claims and reviews). */
  userId?: string | null;
  noticePeriodDays?: number | null;
}

export type AttStatus = 'present' | 'absent' | 'half_day' | 'leave' | 'holiday' | 'week_off';

export const ATT: Record<AttStatus, { short: string; label: string; cls: string }> = {
  present: { short: 'P', label: 'Present', cls: 'bg-positive-soft text-positive border-positive/25' },
  absent: { short: 'A', label: 'Absent', cls: 'bg-danger-soft text-danger border-danger/25' },
  half_day: { short: '½', label: 'Half day', cls: 'bg-warning-soft text-warning border-warning/25' },
  leave: { short: 'L', label: 'Leave', cls: 'bg-info-soft text-info border-info/25' },
  holiday: { short: 'H', label: 'Holiday', cls: 'bg-[#efe9ff] text-violet border-violet/25' },
  week_off: { short: 'WO', label: 'Week off', cls: 'bg-[#eceefa] text-ink-3 border-line-strong' },
};
export const ATT_CYCLE: AttStatus[] = ['present', 'absent', 'half_day', 'leave', 'week_off'];

export function AttChip({ status, className }: { status: AttStatus | null | undefined; className?: string }) {
  if (!status) return <span className={cn('inline-flex size-7 items-center justify-center rounded-[7px] border border-dashed border-line-strong text-2xs text-ink-3', className)}>·</span>;
  const a = ATT[status];
  return <span title={a.label} className={cn('inline-flex size-7 items-center justify-center rounded-[7px] border text-[11px] font-bold', a.cls, className)}>{a.short}</span>;
}

export const LEAVE_LABEL: Record<string, string> = { casual: 'Casual', sick: 'Sick', earned: 'Earned', unpaid: 'Unpaid', comp_off: 'Comp-off' };
export const EMP_TYPE: Record<Employee['employmentType'], string> = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern' };
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => isoDate(new Date());
export const thisMonth = () => todayISO().slice(0, 7);
export const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export function shiftMonth(m: string, by: number) {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(y, mo - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export const days = (milli?: number) => (milli == null ? '—' : (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 }));

/** A fresh idempotency key for one payment attempt. */
export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const CLAIM_CATEGORY: Record<string, string> = {
  travel: 'Travel', local_conveyance: 'Local conveyance', fuel: 'Fuel', food: 'Food', lodging: 'Lodging', medical: 'Medical',
  phone_internet: 'Phone & internet', office_supplies: 'Office supplies', training: 'Training', other: 'Other',
};
