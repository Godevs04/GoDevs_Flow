import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';
import type { Tone } from '../../../ui';

export interface Course { _id: string; code: string; name: string; description?: string; durationMonths?: number; feeMinor: number; gst: { mode: 'exempt' | 'taxable'; rate: number; sac?: string }; plan: { label: string; dueAfterDays: number; amountMinor: number }[]; status: string; activeStudents?: number }
export interface Batch { _id: string; code: string; name: string; branchId: string; courseId: string; courseName: string; days: number[]; startTime?: string; endTime?: string; room?: string; facultyIds: string[]; facultyNames: string[]; capacity: number; enrolledCount: number; status: string; attendanceRate30d?: number | null; startDate?: string }
export interface Instalment { _id: string; label: string; dueDate: string; amountMinor: number; paidMinor: number }
export interface Enrolment {
  _id: string; studentId: string; studentName: string; admissionNo: string; batchId: string; batchName: string; courseId: string; courseName: string; status: 'active' | 'completed' | 'dropped' | 'transferred';
  enrolledAt: string; feeMinor: number; concessionMinor: number; netFeeMinor: number; paidMinor: number; instalments: Instalment[];
  concessions: { kind: string; reason: string; amountMinor: number; at: string; by: string }[];
  receipts: { invoiceId: string; number: string; date: string; amountMinor: number; allocations: { label: string; amountMinor: number }[] }[];
  dropReason?: string; droppedAt?: string;
  transfer?: { toEnrolmentId?: string; toBatchName?: string; fromEnrolmentId?: string; fromBatchName?: string; carriedPaidMinor?: number; at: string; by?: string; reason?: string };
  refunds?: { creditNoteId: string; number: string; invoiceNumber: string; date: string; amountMinor: number; method: string; reason: string; by?: string }[];
}
export interface Student { _id: string; admissionNo: string; name: string; branchId: string; phone?: string; email?: string; gender?: string; dob?: string; school?: string; guardian?: { name?: string; relation?: string; phone?: string }; address?: string; customerId: string; status: string; admittedAt: string; notes?: string }

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const daysLabel = (d: number[]) => (d.length === 7 ? 'Daily' : [1, 2, 3, 4, 5].every((x) => d.includes(x)) && d.length === 5 ? 'Mon–Fri' : [1, 2, 3, 4, 5, 6].every((x) => d.includes(x)) && d.length === 6 ? 'Mon–Sat' : d.map((x) => WEEKDAYS[x]).join(', '));
export const timing = (b: Pick<Batch, 'days' | 'startTime' | 'endTime'>) => `${daysLabel(b.days)}${b.startTime ? ` · ${b.startTime}–${b.endTime ?? ''}` : ''}`;
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const outstanding = (i: Pick<Instalment, 'amountMinor' | 'paidMinor'>) => i.amountMinor - i.paidMinor;
export const pctText = (rate?: number | null) => (rate == null ? '—' : `${(rate / 100).toFixed(rate % 100 ? 1 : 0)}%`);

export function instalmentState(i: Instalment, now = new Date()): { label: string; tone: Tone } {
  if (i.amountMinor === 0 && i.paidMinor === 0) return { label: 'Waived', tone: 'neutral' };
  if (outstanding(i) <= 0) return { label: 'Paid', tone: 'positive' };
  const due = new Date(i.dueDate);
  if (due < now) return { label: i.paidMinor > 0 ? 'Part paid · overdue' : 'Overdue', tone: 'danger' };
  return { label: i.paidMinor > 0 ? 'Part paid' : 'Due', tone: due.getTime() - now.getTime() < 7 * 86_400_000 ? 'warning' : 'neutral' };
}

export const MARK_TONE: Record<string, { short: string; cls: string; label: string }> = {
  present: { short: 'P', cls: 'bg-positive text-white', label: 'Present' },
  late: { short: 'L', cls: 'bg-warning text-white', label: 'Late' },
  absent: { short: 'A', cls: 'bg-danger text-white', label: 'Absent' },
  excused: { short: 'E', cls: 'bg-info text-white', label: 'Excused' },
};

export function useBatches(params: Record<string, string | undefined> = {}) {
  return useQuery({ queryKey: ['edu-batches', params], queryFn: () => tenantApi.get<{ items: Batch[] }>('/education/batches', params) });
}
export function useCourses(all = false) {
  return useQuery({ queryKey: ['edu-courses', all], queryFn: () => tenantApi.get<{ items: Course[] }>('/education/courses', all ? { all: 'true' } : undefined) });
}
