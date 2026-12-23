import { router, Stack } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { PurchaseDoc } from '@/api/types';
import { date, money } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { IconButton, ListItem, StatusBadge } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { color } from '@/ui/theme';

export const dueBadge = (d: PurchaseDoc) => (d.status === 'void' ? { label: 'Cancelled', tone: 'danger' as const } : d.kind === 'return' ? { label: 'Return', tone: 'neutral' as const } : (d.balanceMinor ?? 0) > 0 ? { label: 'Unpaid', tone: 'warning' as const } : { label: 'Paid', tone: 'positive' as const });
export default function Purchases() {
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const list = useList<PurchaseDoc>('/purchases', { q: useDebounced(q.trim()), branchId });
  const add = useCan()('purchasing.receipt.create');
  return <><Stack.Screen options={{ headerRight: add ? () => <IconButton icon={Plus} label="Receive goods" tint={color.brand} onPress={() => router.push('/receiving')} /> : undefined }} /><PagedList query={list} noun="receipts" header={<><BranchPicker /><SearchInput value={q} onChange={setQ} placeholder="Search number, bill or supplier" /></>} empty={<EmptyState title="No goods received" />}
    render={(o) => <ListItem title={o.supplier.name ?? 'Supplier'} sub={[o.number, o.supplierInvoiceNo].filter(Boolean).join(' · ')} meta={date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...dueBadge(o)} />} onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: o.id } })} />} /></>;
}
