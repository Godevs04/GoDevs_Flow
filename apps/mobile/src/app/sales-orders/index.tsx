import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Page, SalesOrderRow, SalesOrderStatus } from '@/api/types';
import { ORDER_STATUS } from '@/features/wholesale';
import { date, money, qty } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, StatusBadge } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList, Screen } from '@/ui/screen';
import { EmptyState, PermissionDeniedState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

type Filter = 'open' | 'fulfilled' | 'closed,cancelled' | 'all';
/** Orders of dealers: agreed first, kept in stock, delivered in one or more parts. */
export default function SalesOrders() {
  const can = useCan();
  const may = can('wholesale.order.view');
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const list = useList<SalesOrderRow, Page<SalesOrderRow> & { counts: Partial<Record<SalesOrderStatus, number>> }>('/sales-orders', { q: useDebounced(q.trim()), branchId, status: filter === 'all' ? undefined : filter === 'open' ? 'draft,confirmed,part_fulfilled' : filter }, may);
  if (!may) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <PagedList query={list} noun="orders"
      header={<>
        <BranchPicker /><SearchInput value={q} onChange={setQ} placeholder="Search order, customer or phone" />
        <FilterChips<Filter> label="Status" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Open' }, { value: 'fulfilled', label: 'Delivered' }, { value: 'closed,cancelled', label: 'Closed' }, { value: 'all', label: 'All' }]} />
        {can('wholesale.order.create') ? <Button kind="secondary" label="New order" onPress={() => router.push('/sales-orders/new')} /> : null}
      </>}
      empty={<EmptyState title={filter === 'open' && !q ? 'No open orders' : 'No orders found'} body="Orders of dealers are kept here until everything is delivered." />}
      render={(o) => <ListItem title={o.customerName} sub={`${o.number} · ${date(o.date)}${o.customerRef ? ` · ${o.customerRef}` : ''}`} meta={`${qty(o.deliveredMilli)} of ${qty(o.orderedMilli)} delivered${o.promisedAt ? `, promised for ${date(o.promisedAt)}` : ''}`} value={money(o.totalMinor)} badge={<StatusBadge {...statusBadge(o.status)} label={ORDER_STATUS[o.status]} />} onPress={() => router.push({ pathname: '/sales-orders/[id]', params: { id: o.id } })} />} />
  );
}
