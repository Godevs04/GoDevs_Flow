import { useQuery, useQueryClient } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';

export interface Sum { count: number; amountMinor: number; openMinor: number }
export interface OpeningState {
  business: { name: string; gstin: string | null };
  status: 'not_started' | 'open' | 'finished'; startDate: string | null; bookedOn: string | null;
  finishedAt: string | null; differenceReason: string | null; reopenedAt: string | null; reopenReason: string | null;
  saved: { kind: Batch['kind']; count: number }[];
  customers: { bills: Sum; advances: Sum }; suppliers: { bills: Sum; advances: Sum };
  hints: { insideMonth: boolean; insideYear: boolean; ownBillsBefore: number };
  stockMinor: number;
}
export interface Batch { id: string; kind: 'customers' | 'suppliers' | 'bill' | 'accounts'; state: 'saved' | 'undone'; rowCount: number; createdCount: number; usedCount: number; leftOutCount: number; billsMinor: number; advancesMinor: number; createdAt: string; createdByName: string | null; undoneAt: string | null; undoReason: string | null; /** Of an entry by hand. */ partyName: string | null }

export const useOpening = () => useQuery({ queryKey: ['opening', 'state'], queryFn: () => tenantApi.get<OpeningState>('/opening') });

/** Opening balances change what customers and suppliers owe, the stock and every report. */
export function useOpeningChanged() {
  const qc = useQueryClient();
  return () => { for (const k of ['opening', 'customers', 'customer', 'customer-statement', 'suppliers', 'supplier', 'accounts', 'ledger', 'journals', 'financials', 'setup-guide']) void qc.invalidateQueries({ queryKey: [k] }); };
}
