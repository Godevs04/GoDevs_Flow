import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';
import { Select, type Tone } from '../../../ui';

export interface Plot { _id: string; code: string; name: string; branchId: string; village?: string; surveyNo?: string; areaMilliAcres: number; soil?: string; irrigation: string; tenure: string }
export interface Cycle {
  _id: string; number: string; plotId: string; branchId: string; warehouseId: string; crop: string; variety?: string; season: string; areaMilliAcres: number; sowingDate: string; expectedHarvestDate?: string;
  expectedYieldMilli?: number; produceProductId?: string; produce?: { _id: string; name: string; unit: string } | null; status: 'planned' | 'growing' | 'harvesting' | 'closed' | 'failed'; harvestedMilli: number; lastHarvest?: string | null; note?: string;
}
export interface Overview { plots: Plot[]; cycles: Cycle[]; warehouses: { _id: string; name: string; code: string; branchId: string }[]; expenseHeads: { key: string; label: string }[] }

export const CYCLE_STATUS: Record<Cycle['status'], { label: string; tone: Tone; bar: string }> = {
  planned: { label: 'Planned', tone: 'info', bar: 'from-sky-300 to-sky-400' },
  growing: { label: 'Growing', tone: 'positive', bar: 'from-emerald-400 to-lime-400' },
  harvesting: { label: 'Harvesting', tone: 'warning', bar: 'from-amber-400 to-orange-400' },
  closed: { label: 'Closed', tone: 'neutral', bar: 'from-slate-300 to-slate-400' },
  failed: { label: 'Failed', tone: 'danger', bar: 'from-rose-300 to-rose-400' },
};

export function useFarm() {
  return useQuery({ queryKey: ['farm', 'overview'], queryFn: () => tenantApi.get<Overview>('/agriculture/overview') });
}

/** Active (open) crop cycles for selectors. */
export function CycleSelect({ value, onChange, id, all, open = true, invalid }: { value: string; onChange: (id: string, c: Cycle | null) => void; id?: string; all?: string; open?: boolean; invalid?: boolean }) {
  const farm = useFarm();
  const plots = new Map((farm.data?.plots ?? []).map((p) => [p._id, p]));
  const items = (farm.data?.cycles ?? []).filter((c) => !open || ['planned', 'growing', 'harvesting'].includes(c.status));
  return (
    <Select id={id} invalid={invalid} value={value} disabled={farm.isLoading} onChange={(e) => onChange(e.target.value, items.find((c) => c._id === e.target.value) ?? null)}>
      <option value="">{farm.isLoading ? 'Loading…' : all ?? 'Choose a crop cycle'}</option>
      {items.map((c) => <option key={c._id} value={c._id}>{c.crop}{c.variety ? ` (${c.variety})` : ''} · {plots.get(c.plotId)?.code} · {c.number}</option>)}
    </Select>
  );
}

export const daysBetween = (a: string | Date, b: string | Date) => Math.round((+new Date(b) - +new Date(a)) / 86_400_000);
