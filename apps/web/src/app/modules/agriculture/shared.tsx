import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';
import { Select, type Tone } from '../../../ui';

export interface Plot { id: string; code: string; name: string; branchId: string; village?: string; surveyNo?: string; areaMilliAcres: number; soil?: string; irrigation: string; tenure: string }
export interface Cycle {
  id: string; number: string; plotId: string; branchId: string; warehouseId: string; crop: string; variety?: string; season: string; areaMilliAcres: number; sowingDate: string; expectedHarvestDate?: string;
  expectedYieldMilli?: number; produceProductId?: string; produce?: { id: string; name: string; unit: string } | null; status: 'planned' | 'growing' | 'harvesting' | 'closed' | 'failed'; harvestedMilli: number; lastHarvest?: string | null; note?: string;
}
export interface Overview { plots: Plot[]; cycles: Cycle[]; warehouses: { id: string; name: string; code: string; branchId: string }[]; expenseHeads: { key: string; label: string }[] }

export const CYCLE_STATUS: Record<Cycle['status'], { label: string; tone: Tone; bar: string; soft: string }> = {
  planned: { label: 'Planned', tone: 'info', bar: 'bg-sky-300', soft: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#a9c4f6]' },
  growing: { label: 'Growing', tone: 'positive', bar: 'bg-emerald-400', soft: 'bg-[#e7f6ee] text-[#05663f] border-[#9ad9b8]' },
  harvesting: { label: 'Harvesting', tone: 'warning', bar: 'bg-amber-400', soft: 'bg-[#fff2e6] text-[#b54708] border-[#f6c18f]' },
  closed: { label: 'Closed', tone: 'neutral', bar: 'bg-slate-300', soft: 'bg-sunken text-ink-3 border-line-strong' },
  failed: { label: 'Failed', tone: 'danger', bar: 'bg-rose-300', soft: 'bg-[#fef0ec] text-[#c4320a] border-[#f5bfae]' },
};

export function useFarm() {
  return useQuery({ queryKey: ['farm', 'overview'], queryFn: () => tenantApi.get<Overview>('/agriculture/overview') });
}

/** Active (open) crop cycles for selectors. */
export function CycleSelect({ value, onChange, id, all, open = true, invalid }: { value: string; onChange: (id: string, c: Cycle | null) => void; id?: string; all?: string; open?: boolean; invalid?: boolean }) {
  const farm = useFarm();
  const plots = new Map((farm.data?.plots ?? []).map((p) => [p.id, p]));
  const items = (farm.data?.cycles ?? []).filter((c) => !open || ['planned', 'growing', 'harvesting'].includes(c.status));
  return (
    <Select id={id} invalid={invalid} value={value} disabled={farm.isLoading} onChange={(e) => onChange(e.target.value, items.find((c) => c.id === e.target.value) ?? null)}>
      <option value="">{farm.isLoading ? 'Loading…' : all ?? 'Choose a crop cycle'}</option>
      {items.map((c) => <option key={c.id} value={c.id}>{c.crop}{c.variety ? ` (${c.variety})` : ''} · {plots.get(c.plotId)?.code} · {c.number}</option>)}
    </Select>
  );
}

export const daysBetween = (a: string | Date, b: string | Date) => Math.round((+new Date(b) - +new Date(a)) / 86_400_000);
