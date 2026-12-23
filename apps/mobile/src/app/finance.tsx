import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { Account } from '@/api/types';
import { date, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Field, ListItem, MetricSummary, Panel, Txt } from '@/ui/base';
import { RangeChips, rangeQuery, type Range } from '@/ui/DateRange';
import { QueryScreen } from '@/ui/screen';
import { color, space } from '@/ui/theme';

type Row = { code: string; name: string; amountMinor: number };
type ProfitLoss = { from: string; to: string; income: Row[]; cogs: Row[]; expenses: Row[]; revenueMinor: number; grossProfitMinor: number; netProfitMinor: number };
export default function Finance() {
  const can = useCan();
  const [range, setRange] = useState<Range>('month');
  const pl = useApi<ProfitLoss>('/financials/profit-loss', rangeQuery(range), { keep: true });
  const accounts = useApi<{ items: Account[] }>('/accounts', undefined, { enabled: can('accounting.account.view') });
  const cash = (accounts.data?.items ?? []).filter((a) => ['cash', 'bank'].includes(a.subtype ?? '') && !a.archivedAt);
  return (
    <QueryScreen query={pl}>
      {(d) => (
        <>
          <RangeChips value={range} onChange={setRange} options={['today', '7d', 'month', 'last']} />
          <Txt v="small" c={color.ink3}>{date(d.from)} to {date(d.to)}, all branches</Txt>
          <MetricSummary items={[{ label: 'Revenue', value: money(d.revenueMinor) }, { label: 'Gross profit', value: money(d.grossProfitMinor) }, { label: 'Net profit', value: money(d.netProfitMinor), ...(d.netProfitMinor < 0 ? { note: 'Loss', tone: 'danger' as const } : {}) }]} />
          {cash.length ? <Panel title="Cash and bank now">{cash.map((a, i) => <ListItem key={a.id} first={!i} title={a.name} value={money(a.balanceMinor)} />)}</Panel> : null}
          {([['Income', d.income], ['Cost of goods', d.cogs], ['Expenses', d.expenses]] as const).map(([t, rows]) => rows.length ? <Panel key={t} title={t}><View style={s.pad}>{rows.map((r) => <Field key={r.code} label={r.name} value={money(r.amountMinor)} />)}</View></Panel> : null)}
        </>
      )}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm } });
