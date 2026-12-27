import { router } from 'expo-router';
import { useState } from 'react';
import { useApi, useDebounced } from '@/api/hooks';
import type { Customer, Page } from '@/api/types';
import { money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Panel } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import type { CartCustomer } from './cart';

export function CustomerSheet({ open, onClose, onPick, named }: { open: boolean; onClose: () => void; onPick: (c: CartCustomer | null) => void; /** A walk-in customer will not do, as on an order. */ named?: boolean }) {
  const can = useCan();
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const list = useApi<Page<Customer>>('/customers', { q: term, limit: 30 }, { enabled: open, keep: true });
  return (
    <BottomSheet open={open} title="Customer" onClose={onClose}>
      <SearchInput value={q} onChange={setQ} placeholder="Search name or phone" />
      {named ? null : <Button kind="secondary" label="Walk-in customer" onPress={() => onPick(null)} />}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.items.length ? (
        <Panel>{list.data.items.map((c, i) => <ListItem key={c.id} first={!i} title={c.name} sub={c.phone} value={c.balanceMinor > 0 ? `Owes ${money(c.balanceMinor)}` : undefined} onPress={() => onPick({ id: c.id, name: c.name, phone: c.phone })} />)}</Panel>
      ) : <EmptyState title="No customer found" />}
      {can('crm.customer.create') && !named ? <Button kind="quiet" label="Add a new customer" onPress={() => { onClose(); router.push({ pathname: '/customers/new', params: { forSale: '1' } }); }} /> : null}
    </BottomSheet>
  );
}
