import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';

export interface SalonService { _id: string; name: string; sku: string; salePriceMinor: number; taxRate: number; hsn?: string; minutes: number; commissionRate: number | null }
export interface Stylist { _id: string; name: string; designation?: string; commissionRate?: number }
export interface Appt {
  _id: string; customerId?: string; customer: { name: string; phone?: string }; services: { productId: string; name: string; minutes: number; priceMinor: number }[];
  staffId?: string; staffName?: string; start: string; end: string; status: 'booked' | 'confirmed' | 'arrived' | 'completed' | 'cancelled' | 'no_show'; note?: string; invoiceId?: string;
}
export interface Pkg {
  _id: string; number: string; name: string; customerId: string; customer: { name: string; phone?: string }; status: 'active' | 'exhausted' | 'cancelled'; expired?: boolean;
  items: { serviceId: string; name: string; sessions: number; used: number; sessionValueMinor: number }[]; priceMinor: number; invoiceId: string; invoiceNumber: string; soldAt: string; expiresAt: string;
  redemptions: { at: string; name: string; staffName?: string; invoiceNumber?: string }[];
}
export interface Membership { _id: string; number: string; name: string; customerId: string; customer: { name: string; phone?: string }; discountRate: number; appliesTo: 'services' | 'all'; startsAt: string; endsAt: string; invoiceNumber: string; invoiceId: string; status: string }

export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hhmm = (v?: string) => (v ? new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');

export function useSalonServices() {
  return useQuery({ queryKey: ['salon-services'], queryFn: () => tenantApi.get<{ items: SalonService[] }>('/salon/services') });
}
