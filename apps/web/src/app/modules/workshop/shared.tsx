import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { useCan } from '../../../lib/session';
import type { Tone } from '../../../ui';
import type { AdvanceFields } from '../ops/advances';

export interface Vehicle {
  _id: string; registrationNo: string; make: string; model: string; variant?: string; fuel?: string; year?: number; colour?: string; vin?: string; engineNo?: string;
  odometerKm: number; odometerAt?: string; customerId: string; customer: { name: string; phone?: string }; insurer?: string; insuranceExpiry?: string;
  lastServiceAt?: string; nextServiceDate?: string; nextServiceKm?: number; lastReminder?: { at: string; by: string; outcome: string; note?: string }; notes?: string;
  openJob?: { _id: string; number: string; status: string } | null; visits?: number;
}

export interface PartLine { productId: string; name: string; qtyMilli: number; unitPriceMinor: number; warrantyCovered?: boolean; warrantyMonths?: number; warrantyKm?: number; issuedAt?: string; issuedBy?: string }
export interface LabourLine { productId?: string; name: string; hoursMilli: number; unitPriceMinor: number; technicianId?: string; technician?: string; warrantyCovered?: boolean; warrantyMonths?: number; warrantyKm?: number }
export interface EstimateLog { action: string; at: string; by: string; amountMinor?: number; note?: string }
export interface WorkshopJob extends AdvanceFields {
  _id: string; number: string; branchId: string; status: string; customerId?: string; customer: { name: string; phone?: string }; vehicleId: string;
  asset: { brand?: string; model?: string; registrationNo?: string; notes?: string }; odometerKm: number; fuelLevel?: string; complaint: string; diagnosis?: string;
  complaints: { text: string; resolved: boolean }[]; inspection: { item: string; result: 'ok' | 'attention' | 'replace' | 'na'; note?: string }[];
  technicians: { employeeId: string; name: string }[]; priority: string; promisedAt?: string; parts: PartLine[]; labour: LabourLine[]; estimateMinor: number;
  estimate: { status: 'draft' | 'sent' | 'approved' | 'rejected'; revision?: number; sentAt?: string; decidedAt?: string; decidedBy?: string; via?: string; note?: string; approvedMinor?: number; log: EstimateLog[] };
  insurance?: { insurer?: string; policyNo?: string; claimNo?: string; surveyor?: string; approvedMinor?: number; status?: string };
  nextService?: { dueDate?: string; dueKm?: number }; invoiceId?: string; invoiceNumber?: string; history: { status: string; at: string; by: string; note?: string }[]; createdAt: string;
}
export interface WorkshopSettings { serviceIntervalMonths: number; serviceIntervalKm: number; labourWarrantyMonths: number; labourWarrantyKm: number; labourRateMinor: number; inspectionItems: string[] }
export interface Warranty { jobId: string; jobNumber: string; invoiceNumber?: string; item: string; kind: 'part' | 'labour'; until?: string; untilKm?: number }

export const STATUS_LABEL: Record<string, string> = { open: 'Received', diagnosed: 'Estimate', awaiting_parts: 'Awaiting parts', in_progress: 'In repair', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' };
/** Allowed moves (mirrors the API; the API enforces them and the estimate approval). */
export const FLOW: Record<string, string[]> = {
  open: ['diagnosed', 'in_progress', 'cancelled'], diagnosed: ['awaiting_parts', 'in_progress', 'cancelled'], awaiting_parts: ['in_progress', 'cancelled'],
  in_progress: ['awaiting_parts', 'ready', 'cancelled'], ready: ['in_progress', 'cancelled'], delivered: [], cancelled: [],
};
export const ESTIMATE: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Estimate draft', tone: 'neutral' }, sent: { label: 'Awaiting approval', tone: 'warning' }, approved: { label: 'Approved', tone: 'positive' }, rejected: { label: 'Rejected', tone: 'danger' },
};
export const INSPECTION_TONE: Record<string, string> = { ok: 'bg-positive-soft text-positive', attention: 'bg-warning-soft text-warning', replace: 'bg-danger-soft text-danger', na: 'bg-sunken text-ink-3' };
export const FUELS = ['petrol', 'diesel', 'cng', 'lpg', 'electric', 'hybrid'];
export const km = (n?: number | null) => (n == null ? '—' : `${n.toLocaleString('en-IN')} km`);

/** Number plate chip (TN39AK4521 → TN 39 AK 4521). */
export function Plate({ reg, className }: { reg?: string; className?: string }) {
  const m = reg?.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/);
  const text = m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ') : reg ?? '—';
  return <span className={cn('inline-flex shrink-0 items-center whitespace-nowrap rounded-[6px] border border-ink/70 bg-white px-1.5 font-mono text-[12px] font-semibold tracking-wide text-ink shadow-[inset_0_0_0_1px_rgb(255_255_255)]', className)}>{text}</span>;
}

/** Technicians who work at the branch (and staff not tied to a branch). */
export function useTechnicians(branchId?: string | null) {
  const can = useCan();
  return useQuery({ queryKey: ['workshop', 'technicians', branchId ?? 'all'], queryFn: () => tenantApi.get<{ items: { _id: string; name: string; designation?: string; department?: string }[] }>('/workshop/technicians', { branchId: branchId ?? undefined }), enabled: can('automobile.job.view'), staleTime: 300_000 });
}

export function useWorkshopSettings() {
  return useQuery({ queryKey: ['workshop', 'settings'], queryFn: () => tenantApi.get<WorkshopSettings>('/workshop/settings'), staleTime: 300_000 });
}

export const waLink = (phone: string | undefined, text: string) => {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}` : null;
};
