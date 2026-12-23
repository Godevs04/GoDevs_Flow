import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '@/api/hooks';
import type { Report } from '@/api/types';
import { cell, REPORTS } from '@/features/reports';
import { useSession } from '@/session/store';
import { Field, Notice, Txt } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { RangeChips, rangeQuery, type Range } from '@/ui/DateRange';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, radius, space } from '@/ui/theme';

/** Each row becomes a card with its columns as labelled values, since wide tables do not fit a phone. */
export default function ReportScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const def = REPORTS.find((r) => r.key === key);
  const branchId = useSession((s) => s.branchId);
  const { bottom } = useSafeAreaInsets();
  const [range, setRange] = useState<Range>('7d');
  const q = useApi<Report>(`/reports/${def?.key}`, { branchId, ...(def?.ranged ? rangeQuery(range) : {}) }, { enabled: !!def, keep: true });
  if (!def) return <EmptyState title="Unknown report" />;
  const [head, ...rest] = q.data?.columns ?? [];
  return (
    <>
      <Stack.Screen options={{ title: def.label }} />
      <FlatList
        data={q.data?.rows ?? []} keyExtractor={(_, i) => String(i)} windowSize={7} initialNumToRender={8} contentContainerStyle={[s.list, { paddingBottom: bottom + space.xl }]}
        ListHeaderComponent={<View style={s.head}><BranchPicker />{def.ranged ? <RangeChips value={range} onChange={setRange} options={['today', '7d', 'month', 'last']} /> : null}{q.data && q.isError ? <Notice tone="warning">Could not refresh. These figures may be out of date.</Notice> : null}</View>}
        ListEmptyComponent={q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : q.isPending ? <Skeleton /> : <EmptyState title="Nothing in this period" />}
        renderItem={({ item }) => <View style={s.card}>{head ? <Txt v="label" style={s.title}>{cell(head, item[head.key])}</Txt> : null}{rest.map((c) => <Field key={c.key} label={c.label} value={cell(c, item[c.key])} />)}</View>}
      />
    </>
  );
}
const s = StyleSheet.create({
  list: { padding: space.lg, gap: space.md, width: '100%', maxWidth: 752, alignSelf: 'center' }, head: { gap: space.md },
  card: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, paddingVertical: space.sm }, title: { paddingHorizontal: space.lg, paddingVertical: space.xs },
});
