import type { Tone } from '@/ui/theme';

export type ClaimStatus = 'open' | 'sent' | 'approved' | 'rejected' | 'closed';
export interface Claim {
  id: string; number: string; status: ClaimStatus; supplierName: string; productName: string; serialNo: string | null; jobNumber: string | null; problem: string; reference: string | null; expectedAt: string | null; createdAt: string;
  result: string | null; replacementSerialNo: string | null; creditMinor: number | null; next: ClaimStatus[]; history: { at: string; byName?: string; status: ClaimStatus; note?: string }[];
}
export const CLAIM: Record<ClaimStatus, { label: string; tone: Tone }> = { open: { label: 'Open', tone: 'warning' }, sent: { label: 'Sent to supplier', tone: 'info' }, approved: { label: 'Approved', tone: 'positive' }, rejected: { label: 'Rejected', tone: 'danger' }, closed: { label: 'Closed', tone: 'neutral' } };
export const RESULTS = [{ value: 'repaired', label: 'Repaired' }, { value: 'replaced', label: 'Replaced' }, { value: 'credit', label: 'Credit given' }, { value: 'refused', label: 'Refused' }];
export const resultLabel = (r: string | null) => RESULTS.find((x) => x.value === r)?.label;
