import { isoDay } from '@/lib/format';
import { FilterChips } from './inputs';

export type Range = 'today' | '7d' | 'month' | 'last' | 'all';
const LABEL: Record<Range, string> = { today: 'Today', '7d': '7 days', month: 'This month', last: 'Last month', all: 'All' };
export function rangeQuery(r: Range, now = new Date()): { from?: string; to?: string } {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (r === 'today') return { from: isoDay(now), to: isoDay(now) };
  if (r === '7d') return { from: isoDay(new Date(y, m, d - 6)), to: isoDay(now) };
  if (r === 'month') return { from: isoDay(new Date(y, m, 1)), to: isoDay(now) };
  if (r === 'last') return { from: isoDay(new Date(y, m - 1, 1)), to: isoDay(new Date(y, m, 0)) };
  return {};
}
export function RangeChips({ value, onChange, options = ['today', '7d', 'month', 'last', 'all'] }: { value: Range; onChange: (r: Range) => void; options?: Range[] }) {
  return <FilterChips label="Period" value={value} onChange={onChange} options={options.map((value) => ({ value, label: LABEL[value] }))} />;
}
