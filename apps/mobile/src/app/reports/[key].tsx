import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReport } from '@/api/hooks';
import type { Report } from '@/api/types';
import { OrderFromList } from '@/features/orders/OrderFromList';
import type { ToBuy } from '@/features/orders/draft';
import { cell, REPORTS } from '@/features/reports';
import { money } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Field, Notice, Txt } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { OwnDates, RangeChips, rangeQuery, type Days, type Range } from '@/ui/DateRange';
import { useSidePadding } from '@/ui/sides';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, radius, space } from '@/ui/theme';

/** Each row becomes a card with its columns as labelled values, since wide tables do not fit a phone. */
export default function ReportScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const def = REPORTS.find((r) => r.key === key);
  const branchId = useSession((s) => s.branchId);
  const { bottom } = useSafeAreaInsets();
  const sides = useSidePadding();
  const can = useCan();
  const [range, setRange] = useState<Range | 'own'>('7d');
  const [own, setOwn] = useState<Days>({ from: '', to: '' });
  // Own dates start as the period shown before, so the figures stay until a day is changed.
  const pick = (r: Range | 'own') => { if (r === 'own' && range !== 'own') { const { from = '', to = '' } = rangeQuery(range); setOwn({ from, to }); } setRange(r); };
  const period = range === 'own' ? { ...own } : rangeQuery(range);
  const q = useReport<Report>(`/reports/${def?.key}`, { branchId, ...(def?.ranged ? period : {}) }, !!def, def?.key === 'sales-register');
  const last = q.data?.pages.at(-1);
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? [];
  // Added up on the server over the whole period, however many bills are on the screen.
  const count = last?.count ?? 0;
  const sums = count ? last?.totals : undefined;
  if (!def) return <EmptyState title="Unknown report" />;
  const [head, ...rest] = last?.columns ?? [];
  return (
    <View style={[s.fill, sides]}>
      <Stack.Screen options={{ title: def.label }} />
      <FlatList
        testID="report-rows" data={rows} onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage(); }} onEndReachedThreshold={0.6} keyExtractor={(_, i) => String(i)} windowSize={7} initialNumToRender={8} contentContainerStyle={[s.list, { paddingBottom: bottom + space.xl }]}
        ListHeaderComponent={<View style={s.head}><BranchPicker />{def.ranged ? <RangeChips value={range} onChange={pick} options={['today', '7d', 'month', 'last', 'own']} /> : null}{def.ranged && range === 'own' ? <OwnDates value={own} onChange={setOwn} /> : null}{def.key === 'reorder' && q.data && can('purchasing.order.create') ? <OrderFromList rows={rows as unknown as ToBuy[]} /> : null}{q.data && q.isError ? <Notice tone="warning">Could not refresh. These figures may be out of date.</Notice> : null}{sums ? <View style={s.card}><Txt v="label" style={s.title}>{`Whole period: ${count.toLocaleString('en-IN')} ${count === 1 ? 'bill' : 'bills'}`}</Txt>{[['Taxable', sums.taxable], ['GST', sums.tax], ['Total', sums.total], ['Due', sums.balance]].map(([label, v]) => <Field key={label} label={String(label)} value={money(Number(v ?? 0))} />)}</View> : null}</View>}
        ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={color.brand} /> : undefined}
        ListEmptyComponent={q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : q.isPending ? <Skeleton /> : <EmptyState title="Nothing in this period" />}
        renderItem={({ item }) => <View style={s.card}>{head ? <Txt v="label" style={s.title}>{cell(head, item[head.key])}</Txt> : null}{rest.map((c) => <Field key={c.key} label={c.label} value={cell(c, item[c.key])} />)}</View>}
      />
    </View>
  );
}
const s = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: space.lg, gap: space.md, width: '100%', maxWidth: 752, alignSelf: 'center' }, head: { gap: space.md },
  card: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, paddingVertical: space.sm }, title: { paddingHorizontal: space.lg, paddingVertical: space.xs },
});
