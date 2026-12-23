import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import { CLAIM, resultLabel, type Claim } from '@/features/electronics/claims';
import { date } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, StatusBadge } from '@/ui/base';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';

type Tab = 'open,sent,approved,rejected' | 'closed';
export default function SupplierClaims() {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Tab>('open,sent,approved,rejected');
  const list = useList<Claim>('/claims', { q: useDebounced(q.trim()), status: tab, branchId });
  return (
    <PagedList query={list} noun="claims"
      header={<>{can('electronics.claim.create') ? <Button label="New claim" onPress={() => router.push('/supplier-claims/new')} /> : null}<SearchInput value={q} onChange={setQ} placeholder="Search claim, serial, product or supplier" /><FilterChips label="Status" value={tab} onChange={setTab} options={[{ value: 'open,sent,approved,rejected', label: 'In progress' }, { value: 'closed', label: 'Closed' }]} /></>}
      empty={<EmptyState title="No claims here" body="Start one when a faulty unit goes back to the supplier or maker." />}
      render={(c) => <ListItem title={c.productName} sub={`${c.supplierName}, ${c.number}`} meta={c.result ? resultLabel(c.result) : c.expectedAt ? `Expected ${date(c.expectedAt)}` : c.problem} badge={<StatusBadge {...CLAIM[c.status]} />} chevron onPress={() => router.push({ pathname: '/supplier-claims/[id]', params: { id: c.id } })} />} />
  );
}
