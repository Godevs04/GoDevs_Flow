import { useApi } from '@/api/hooks';
import { money } from '@/lib/format';
import { useCan } from '@/session/store';
import type { Tone } from '@/ui/theme';

/** A cash shift as the server returns it. The app never adds up the cash itself. */
export interface Shift {
  id: string; branchId: string; register: string; status: 'open' | 'closed'; openedByName?: string | null; openedAt: string; openingFloatMinor: number;
  closedByName?: string | null; closedAt?: string | null; expectedCashMinor?: number | null; countedCashMinor?: number | null; differenceMinor?: number | null; note?: string | null;
  finalCountedCashMinor?: number | null; finalDifferenceMinor?: number | null;
  corrections: { id: string; previousCountedCashMinor: number; countedCashMinor: number; reason: string; byName?: string | null; at: string }[];
  cashMovements: { id: string; kind: 'in' | 'out'; amountMinor: number; label: string; reason: string; at: string; by?: string }[];
}
export interface ShiftDetail { shift: Shift; expectedCashMinor: number; breakdown: { key: string; label: string; amountMinor: number }[]; totals: { byMethod: Record<string, number>; bills: number } }

export const result = (d: number): { label: string; tone: Tone } => (d === 0 ? { label: 'Balanced', tone: 'positive' } : d > 0 ? { label: `Over ${money(d)}`, tone: 'info' } : { label: `Short ${money(-d)}`, tone: 'danger' });

export const NO_SHIFT = 'You have no cash shift open at this branch, so cash cannot be given back here. Open one under Cash shift';

/** This person's cash shift at the branch: 'open', 'none', or 'unknown' while loading. The server decides; this only warns early. */
export function useShiftAt(branchId: string | null | undefined): 'open' | 'none' | 'unknown' {
  const can = useCan();
  const q = useApi<{ mine: { branchId: string } | null }>('/registers', undefined, { enabled: !!branchId && can('pos.register.view') });
  if (!branchId || !q.isSuccess || q.isFetching) return 'unknown';
  return q.data.mine?.branchId === branchId ? 'open' : 'none';
}
export const useNoShift = (branchId: string | undefined) => useShiftAt(branchId) === 'none';
