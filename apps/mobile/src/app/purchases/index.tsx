import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { PurchaseDoc } from '@/api/types';
import { date, money } from '@/lib/format';
import { useSession } from '@/session/store';
import { ListItem, StatusBadge } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';

export const dueBadge = (d: PurchaseDoc) => (d.status === 'void' ? { label: 'Cancelled', tone: 'danger' as const } : d.kind === 'return' ? { label: 'Return', tone: 'neutral' as const } : (d.balanceMinor ?? 0) > 0 ? { label: 'Unpaid', tone: 'warning' as const } : { label: 'Paid', tone: 'positive' as const });
export default function Purchases() {
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const list = useList<PurchaseDoc>('/purchases', { q: useDebounced(q.trim()), branchId });
  return <PagedList query={list} noun="receipts" header={<><BranchPicker /><SearchInput value={q} onChange={setQ} placeholder="Search number or supplier" /></>} empty={<EmptyState title="No goods received" />}
    render={(o) => <ListItem title={o.supplier.name ?? 'Supplier'} sub={o.number} meta={date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...dueBadge(o)} />} onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: o.id } })} />} />;
}
