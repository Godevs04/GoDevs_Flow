import type { OfferKind } from '@godevsflow/shared/billing';

export interface Target { role: 'buy' | 'get'; productId?: string | null; categoryId?: string | null; qty: number; name: string }
export type State = 'draft' | 'paused' | 'ended' | 'over' | 'scheduled' | 'running';
export interface Offer {
  id: string; name: string; kind: OfferKind; onBill: boolean; buyQty: number | null; getQty: number | null; minQty: number | null; maxPerBill: number | null; priceMinor: number | null; amountMinor: number | null;
  maxDiscountMinor: number | null; minBillMinor: number | null; rate: number | null; startsOn: string | null; endsOn: string | null; days: number[]; fromMinute: number | null; toMinute: number | null;
  branchIds: string[]; customers: 'all' | 'registered' | 'retail' | 'wholesale'; priority: number; status: 'draft' | 'active' | 'paused' | 'ended'; state: State; text: string; items: Target[];
  given?: { bills: number; savingMinor: number };
}

export const CUSTOMERS = { all: 'Everyone', registered: 'Customers on the bill by name', retail: 'Named customers with retail prices', wholesale: 'Wholesale customers' } as const;
/** 1110 is 18:30. */
export const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
