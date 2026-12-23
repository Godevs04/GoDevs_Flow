import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { PurchaseDoc } from '@/api/types';
import { date, money } from '@/lib/format';
import { useSession } from '@/session/store';
import { ListItem, StatusBadge } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

type Filter = 'all' | 'pending_approval' | 'approved' | 'received';
export default function PurchaseOrders() {
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Filter>('all');
  const list = useList<PurchaseDoc>('/purchase-orders', { q: useDebounced(q.trim()), branchId, status: status === 'all' ? undefined : status });
  return <PagedList query={list} noun="orders"
    header={<><BranchPicker /><SearchInput value={q} onChange={setQ} placeholder="Search number or supplier" /><FilterChips label="Status" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'pending_approval', label: 'To approve' }, { value: 'approved', label: 'Approved' }, { value: 'received', label: 'Received' }]} /></>}
    empty={<EmptyState title="No purchase orders" body="Orders are created on the web and can be approved here." />}
    render={(o) => <ListItem title={o.supplier.name ?? 'Supplier'} sub={o.number} meta={date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...statusBadge(o.status)} />} onPress={() => router.push({ pathname: '/purchase-orders/[id]', params: { id: o.id } })} />} />;
}
