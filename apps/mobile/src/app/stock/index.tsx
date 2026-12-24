import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useDebounced, useList } from '@/api/hooks';
import type { StockPage, StockRow } from '@/api/types';
import { qty } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, MetricSummary } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { color, space } from '@/ui/theme';

type Filter = 'all' | 'low' | 'out';
export default function Stock() {
  const params = useLocalSearchParams<{ filter?: string }>();
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>(params.filter === 'low' || params.filter === 'out' ? params.filter : 'all');
  const list = useList<StockRow, StockPage>('/stock', { q: useDebounced(q.trim()), branchId, filter: filter === 'all' ? undefined : filter });
  const sum = (list.data?.pages[0] as StockPage | undefined)?.summary;
  return (
    <PagedList
      query={list} noun="items"
      header={(
        <>
          <BranchPicker />
          {sum ? <MetricSummary items={[{ label: 'Low stock', value: String(sum.low), tone: 'warning' }, { label: 'Out of stock', value: String(sum.out), tone: 'danger' }]} /> : null}
          <SearchInput value={q} onChange={setQ} placeholder="Search name or SKU" />
          <FilterChips label="Show" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'low', label: 'Low' }, { value: 'out', label: 'Out of stock' }]} />
          <View style={s.actions}>
            <Button kind="secondary" label="Movements" style={s.flex} onPress={() => router.push('/stock/movements')} />
            {can('inventory.adjustment.create') ? <Button kind="secondary" label="Adjust stock" style={s.flex} onPress={() => router.push('/stock/adjust')} /> : null}
          </View>
          {filter === 'low' && can('purchasing.order.create') ? <Button kind="secondary" label="See what to order" onPress={() => router.push({ pathname: '/reports/[key]', params: { key: 'reorder' } })} /> : null}
        </>
      )}
      empty={<EmptyState title={filter === 'all' ? 'No stock found' : 'Nothing in this list'} body={filter === 'low' ? 'No item is below its reorder level.' : undefined} />}
      render={(r) => <ListItem title={r.name} sub={r.sku} meta={r.reservedMilli ? `${qty(r.reservedMilli)} reserved` : null} value={qty(r.qtyMilli, r.unit)} valueTone={r.qtyMilli <= 0 ? color.danger : r.low ? color.warning : color.ink} badge={undefined} onPress={can('catalog.product.view') ? () => router.push({ pathname: '/products/[id]', params: { id: r.id } }) : undefined} />}
    />
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
