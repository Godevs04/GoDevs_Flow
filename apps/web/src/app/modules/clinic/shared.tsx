import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { tenantApi } from '../../../lib/api';
import { EntityPicker } from '../../../ui';

export interface Doctor {
  id: string; name: string; employeeId: string; userId?: string; branchId: string; specialty?: string; qualification?: string; registrationNo?: string;
  consultationFeeMinor: number; followUpFeeMinor?: number; followUpDays?: number; slotMinutes: number; colour?: string; active: boolean;
  schedule: { weekday: number; start: string; end: string }[];
}
export interface Patient { id: string; mrn: string; name: string; phone?: string; gender?: string; dob?: string; bloodGroup?: string; allergies: string[]; address?: string; emergencyContact?: string; customerId: string; lastVisitAt?: string; visitCount?: number; createdAt?: string }
export type VisitStatus = 'booked' | 'arrived' | 'in_consultation' | 'completed' | 'no_show' | 'cancelled';
export interface Visit {
  id: string; number: string; branchId: string; patientId: string; patient: { name: string; mrn: string; phone?: string; allergies?: string[] }; doctorId: string; doctorName: string;
  kind: 'appointment' | 'walk_in'; day: string; start?: string; end?: string; token?: number; status: VisitStatus; purpose?: string; arrivedAt?: string; consultStartedAt?: string; completedAt?: string;
  orders: { productId: string; name: string; qtyMilli: number }[]; feeMinor?: number; invoiceId?: string; invoiceNumber?: string;
}
export interface ClinicService { id: string; name: string; sku: string; salePriceMinor: number; taxRate: number; hsn?: string; attributes?: Record<string, string> }

export const VISIT: Record<VisitStatus, { label: string; tone: 'info' | 'warning' | 'violet' | 'positive' | 'danger' | 'neutral'; cls: string }> = {
  booked: { label: 'Booked', tone: 'info', cls: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#a9c4f6]' },
  arrived: { label: 'Waiting', tone: 'warning', cls: 'bg-[#fff2e6] text-[#b54708] border-[#f6c18f]' },
  in_consultation: { label: 'With doctor', tone: 'violet', cls: 'bg-[#f0ebff] text-[#5b34c7] border-[#c3b2f5]' },
  completed: { label: 'Seen', tone: 'positive', cls: 'bg-[#e7f6ee] text-[#05663f] border-[#9ad9b8]' },
  no_show: { label: 'No-show', tone: 'danger', cls: 'bg-[#fef0ec] text-[#c4320a] border-[#f5bfae]' },
  cancelled: { label: 'Cancelled', tone: 'neutral', cls: 'bg-[#f5f6f7] text-[#6b727c] border-[#e0e3e7]' },
};

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hhmm = (v?: string) => (v ? new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');
export const age = (dob?: string) => {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) y--;
  return y;
};

export const NOT_EMR = 'For practice management only. GoDevsFlow is not a certified electronic medical record (EMR) system.';

/** Stated on every clinical screen so no one mistakes the record for a certified EMR. */
export function NotEmrNote({ className = '' }: { className?: string }) {
  return (
    <p className={`flex items-center gap-1.5 text-2xs text-ink-3 ${className}`}>
      <ShieldAlert className="size-3.5 shrink-0" aria-hidden />{NOT_EMR}
    </p>
  );
}

export function AllergyBadge({ allergies }: { allergies?: string[] }) {
  if (!allergies?.length) return null;
  return (
    <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-danger-soft px-2 text-[11.5px] font-semibold text-danger" title="Allergies">
      <AlertTriangle className="size-3" aria-hidden />Allergic: {allergies.join(', ')}
    </span>
  );
}

export function useDoctors(branchId: string | null, all = false) {
  return useQuery({ queryKey: ['clinic-doctors', branchId, all], queryFn: () => tenantApi.get<{ items: Doctor[] }>('/clinic/doctors', { branchId: branchId ?? undefined, all: all ? 'true' : undefined }) });
}

export function useClinicServices(enabled = true) {
  return useQuery({ queryKey: ['clinic-services'], queryFn: () => tenantApi.get<{ items: ClinicService[] }>('/clinic/services'), enabled });
}

export function PatientPicker({ value, onChange, id, invalid, footer }: { value: Patient | null; onChange: (p: Patient | null) => void; id?: string; invalid?: boolean; footer?: (q: string, close: () => void) => React.ReactNode }) {
  return (
    <EntityPicker<Patient> id={id} invalid={invalid} path="/clinic/patients" value={value} onChange={onChange} placeholder="Name, phone or MRN" footer={footer}
      label={(p) => `${p.name} · ${p.mrn}`}
      render={(p) => (
        <>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block text-2xs text-ink-3">{p.mrn}{p.phone ? ` · ${p.phone}` : ''}</span></span>
          {!!p.allergies?.length && <AlertTriangle className="size-3.5 text-danger" aria-label="Has allergies" />}
        </>
      )} />
  );
}
