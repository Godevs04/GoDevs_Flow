import { useState } from 'react';
import { useApi, useDebounced } from '@/api/hooks';
import type { Page, Party } from '@/api/types';
import { SupplierForm } from '@/features/suppliers/SupplierForm';
import { useCan } from '@/session/store';
import { Button, ListItem, Panel } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import type { From } from './draft';

export function SupplierSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: From) => void }) {
  const may = useCan()('purchasing.supplier.create');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const list = useApi<Page<Party>>('/suppliers', { q: useDebounced(q.trim()), limit: 30 }, { enabled: open, keep: true });
  return (
    <BottomSheet open={open} title="Supplier" onClose={onClose}>
      <SearchInput value={q} onChange={setQ} placeholder="Search name or phone" />
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.items.length ? <Panel>{list.data.items.map((x, i) => <ListItem key={x.id} first={!i} title={x.name} sub={x.phone} onPress={() => onPick({ id: x.id, name: x.name, gstin: x.gstin ?? null })} />)}</Panel> : <EmptyState title="No supplier found" body={may ? 'Check the spelling, or add the supplier.' : 'Ask someone who can add suppliers.'} />}
      {may ? <Button kind="secondary" label="Add a supplier" onPress={() => setAdding(true)} /> : null}
      {adding ? <SupplierForm onClose={() => setAdding(false)} onSaved={(s) => onPick({ id: s.id, name: s.name, gstin: s.gstin ?? null })} /> : null}
    </BottomSheet>
  );
}
