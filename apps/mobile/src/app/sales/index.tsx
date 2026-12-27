import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import { BillForReturn } from '@/features/sales/BillForReturn';
import type { Invoice, Page } from '@/api/types';
import { dateTime, money } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, StatusBadge } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { RangeChips, rangeQuery, type Range } from '@/ui/DateRange';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

type SalesPage = Page<Invoice> & { sums: { id: string; total: number; n: number }[] };
export default function Sales() {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const [back, setBack] = useState(false);
  const [range, setRange] = useState<Range>('month');
  const list = useList<Invoice, SalesPage>('/sales', { q: useDebounced(q.trim()), branchId, ...rangeQuery(range) });
  return (
    <>
    <PagedList
      query={list} noun="bills and returns"
      header={<><BranchPicker /><SearchInput value={q} onChange={setQ} placeholder="Search bill, customer or phone" /><RangeChips value={range} onChange={setRange} />{can('pos.sale.refund') ? <Button kind="secondary" label="Return or exchange by bill number" onPress={() => setBack(true)} /> : null}</>}
      empty={<EmptyState title="No sales found" body="Try another period or search." action={can('pos.sale.create') ? { label: 'New sale', onPress: () => router.push('/pos') } : undefined} />}
      render={(v) => <ListItem title={v.customer?.name ?? 'Walk-in customer'} sub={v.number} meta={dateTime(v.date)} value={money(v.kind === 'credit_note' ? -v.totalMinor : v.totalMinor)} badge={<StatusBadge {...statusBadge(v.kind === 'credit_note' ? 'return' : v.status)} />} onPress={() => router.push({ pathname: '/sales/[id]', params: { id: v.id } })} />}
    />
    {back ? <BillForReturn onClose={() => setBack(false)} /> : null}
    </>
  );
}
