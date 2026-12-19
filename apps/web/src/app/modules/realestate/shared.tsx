import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';
import type { Tone } from '../../../ui';

export interface Project {
  _id: string; code: string; name: string; branchId: string; kind: string; location?: string; city?: string; registrationNo?: string; blocks: string[];
  gst: { mode: 'exempt' | 'taxable'; rate: number; sac?: string }; milestones: { key: string; label: string; shareRate: number }[];
  defaultBookingAmountMinor: number; status: string; units?: Record<string, number>; totalUnits?: number; unsoldValueMinor?: number;
}
export type UnitStatus = 'available' | 'hold' | 'blocked' | 'booked' | 'sold';
export interface Unit {
  _id: string; projectId: string; block: string; floor: number; number: string; type: string; facing?: string; carpetSqft: number; superSqft: number; basePriceMinor: number;
  status: UnitStatus; hold?: { until: string; leadId?: string; name?: string; by?: string; at?: string }; blockedReason?: string; bookingId?: string; bookingNumber?: string; customerName?: string;
}
export interface Lead {
  _id: string; branchId: string; projectId?: string; name: string; phone?: string; email?: string; source: string; channelPartnerId?: string; assignedTo?: string; assignedName?: string;
  requirement?: string; budgetMinor?: number; stage: LeadStage; lostReason?: string; nextFollowUp?: string; followUpDue?: boolean; bookingId?: string; createdAt: string; updatedAt: string;
  visits: { _id: string; scheduledAt: string; status: 'scheduled' | 'done' | 'no_show' | 'cancelled'; doneAt?: string; withName?: string; feedback?: string }[];
  history: { at: string; by: string; stage: string; note?: string }[];
}
export type LeadStage = 'new' | 'contacted' | 'visit_scheduled' | 'visited' | 'negotiation' | 'booked' | 'lost';
export interface Partner { _id: string; name: string; firm?: string; rate: number; phone?: string }

export const STAGES: { key: LeadStage; label: string; tone: Tone }[] = [
  { key: 'new', label: 'New', tone: 'info' },
  { key: 'contacted', label: 'Contacted', tone: 'brand' },
  { key: 'visit_scheduled', label: 'Visit scheduled', tone: 'violet' },
  { key: 'visited', label: 'Visited', tone: 'accent' },
  { key: 'negotiation', label: 'Negotiation', tone: 'warning' },
  { key: 'booked', label: 'Booked', tone: 'positive' },
  { key: 'lost', label: 'Lost', tone: 'neutral' },
];
export const SOURCE_LABEL: Record<string, string> = { walk_in: 'Walk-in', website: 'Website', phone: 'Phone', referral: 'Referral', channel_partner: 'Channel partner', property_portal: 'Property portal', hoarding: 'Hoarding', social: 'Social media', other: 'Other' };

/** Status colours of the inventory grid (legend shown on screen). */
export const UNIT_STATUS: Record<UnitStatus, { label: string; cell: string; tone: Tone }> = {
  available: { label: 'Available', cell: 'bg-positive-soft border-positive/40 text-positive hover:bg-positive/15', tone: 'positive' },
  hold: { label: 'On hold', cell: 'bg-warning-soft border-warning/50 text-warning hover:bg-warning/15', tone: 'warning' },
  blocked: { label: 'Blocked', cell: 'bg-[#eceefa] border-ink-3/30 text-ink-3 hover:bg-[#e2e5f5]', tone: 'neutral' },
  booked: { label: 'Booked', cell: 'bg-info-soft border-info/40 text-info hover:bg-info/15', tone: 'info' },
  sold: { label: 'Sold', cell: 'bg-[#efe9ff] border-violet/40 text-violet hover:bg-violet/15', tone: 'violet' },
};

export const unitLabel = (u: Pick<Unit, 'block' | 'number'>) => `${u.block}-${u.number}`;
export const floorLabel = (f: number) => (f === 0 ? 'Ground' : `Floor ${f}`);
export const pct = (bp: number) => `${bp / 100}%`;
export const sqft = (n: number) => `${n.toLocaleString('en-IN')} sq ft`;

export function useProjects() {
  return useQuery({ queryKey: ['re-projects'], queryFn: () => tenantApi.get<{ items: Project[] }>('/re/projects') });
}

/** Commission stages: earned (accrued) as the buyer pays, approved for payment (payable), paid. */
export const COMMISSION_STAGE: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Not yet earned', tone: 'neutral' }, accrued: { label: 'Accrued', tone: 'info' }, payable: { label: 'Payable', tone: 'warning' },
  part_paid: { label: 'Part paid', tone: 'brand' }, paid: { label: 'Paid', tone: 'positive' }, reversed: { label: 'Reversed', tone: 'neutral' },
};
