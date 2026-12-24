import { StyleSheet, View } from 'react-native';
import { isoDay } from '@/lib/format';
import { DatePicker, FilterChips } from './inputs';
import { space } from './theme';

export type Range = 'today' | '7d' | 'month' | 'last' | 'all';
const LABEL: Record<Range | 'own', string> = { today: 'Today', '7d': '7 days', month: 'This month', last: 'Last month', all: 'All', own: 'Own dates' };
export function rangeQuery(r: Range, now = new Date()): { from?: string; to?: string } {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (r === 'today') return { from: isoDay(now), to: isoDay(now) };
  if (r === '7d') return { from: isoDay(new Date(y, m, d - 6)), to: isoDay(now) };
  if (r === 'month') return { from: isoDay(new Date(y, m, 1)), to: isoDay(now) };
  if (r === 'last') return { from: isoDay(new Date(y, m - 1, 1)), to: isoDay(new Date(y, m, 0)) };
  return {};
}
export function RangeChips<T extends Range | 'own' = Range>({ value, onChange, options = ['today', '7d', 'month', 'last', 'all'] as T[] }: { value: T; onChange: (r: T) => void; options?: T[] }) {
  return <FilterChips label="Period" value={value} onChange={onChange} options={options.map((value) => ({ value, label: LABEL[value] }))} />;
}

export interface Days { from: string; to: string }
/** A period of the person's own choice, both days included. The two days can never be the wrong way round. */
export function OwnDates({ value, onChange }: { value: Days; onChange: (d: Days) => void }) {
  const today = isoDay();
  return (
    <View style={s.row}>
      <View style={s.flex}><DatePicker label="From" value={value.from} max={today} onChange={(from) => onChange({ from, to: value.to < from ? from : value.to })} /></View>
      <View style={s.flex}><DatePicker label="To" value={value.to} max={today} onChange={(to) => onChange({ from: value.from > to ? to : value.from, to })} /></View>
    </View>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
