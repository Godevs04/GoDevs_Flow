import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { PurchaseDoc } from '@/api/types';
import { startOrder, useOrder } from '@/features/orders/draft';
import { useOpenOrder } from '@/features/orders/open';
import { usePendingOrder } from '@/features/orders/submit';
import { date, money } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, Notice, Panel, StatusBadge } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

type Filter = 'all' | 'draft' | 'pending_approval' | 'approved' | 'received';
export default function PurchaseOrders() {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const pending = usePendingOrder((s) => s.pending);
  const d = useOrder();
  const { open, show, dialog } = useOpenOrder();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Filter>('all');
  const list = useList<PurchaseDoc>('/purchase-orders', { q: useDebounced(q.trim()), branchId, status: status === 'all' ? undefined : status });
  return <PagedList query={list} noun="orders"
    header={(
      <>
        {pending ? <Notice tone="danger" action={<Button kind="secondary" label="Check this order" onPress={show} />}>An order of {money(pending.totalMinor)} was not confirmed.</Notice> : null}
        {d.changed && !pending ? <Panel title="Not finished"><ListItem first title={d.edit ? `Change to ${d.edit.number}` : d.supplier?.name ?? 'New order'} sub={`${d.lines.length} ${d.lines.length === 1 ? 'item' : 'items'}, not saved yet`} chevron onPress={show} /></Panel> : null}
        <BranchPicker />
        {can('purchasing.order.create') ? <Button label="New order" onPress={() => open(() => startOrder(branchId))} /> : null}
        <SearchInput value={q} onChange={setQ} placeholder="Search number or supplier" /><FilterChips label="Status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'draft', label: 'Drafts' }, { value: 'pending_approval', label: 'To approve' }, { value: 'approved', label: 'Approved' }, { value: 'received', label: 'Received' }]} />
        {dialog}
      </>
    )}
    empty={<EmptyState title="No purchase orders" body="Agree prices and quantities with a supplier before the goods arrive." />}
    render={(o) => <ListItem title={o.supplier.name ?? 'Supplier'} sub={o.number} meta={date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...statusBadge(o.status)} />} onPress={() => router.push({ pathname: '/purchase-orders/[id]', params: { id: o.id } })} />} />;
}
