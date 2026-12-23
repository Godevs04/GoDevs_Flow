import { useState } from 'react';
import { useApi, useDebounced } from '@/api/hooks';
import type { Page, Party } from '@/api/types';
import { ListItem, Panel } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';

export function SupplierSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: { id: string; name: string }) => void }) {
  const [q, setQ] = useState('');
  const list = useApi<Page<Party>>('/suppliers', { q: useDebounced(q.trim()), limit: 30 }, { enabled: open, keep: true });
  return (
    <BottomSheet open={open} title="Supplier" onClose={onClose}>
      <SearchInput value={q} onChange={setQ} placeholder="Search name or phone" />
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.items.length ? <Panel>{list.data.items.map((x, i) => <ListItem key={x.id} first={!i} title={x.name} sub={x.phone} onPress={() => onPick({ id: x.id, name: x.name })} />)}</Panel> : <EmptyState title="No supplier found" body="Suppliers are added on the website." />}
    </BottomSheet>
  );
}
