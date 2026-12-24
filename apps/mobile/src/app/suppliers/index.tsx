import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Party } from '@/api/types';
import { SupplierForm } from '@/features/suppliers/SupplierForm';
import { money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Avatar, Button, ListItem } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';

export default function Suppliers() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const list = useList<Party>('/suppliers', { q: useDebounced(q.trim()) });
  return <PagedList query={list} noun="suppliers" header={<><SearchInput value={q} onChange={setQ} placeholder="Search name or phone" />{can('purchasing.supplier.create') ? <Button kind="secondary" label="Add a supplier" onPress={() => setAdding(true)} /> : null}{adding ? <SupplierForm onClose={() => setAdding(false)} onSaved={(s) => router.push({ pathname: '/suppliers/[id]', params: { id: s.id } })} /> : null}</>} empty={<EmptyState title="No supplier found" />}
    render={(c) => <ListItem lead={<Avatar name={c.name} />} title={c.name} sub={c.phone ?? c.address?.city} value={c.balanceMinor > 0 ? `You owe ${money(c.balanceMinor)}` : undefined} onPress={() => router.push({ pathname: '/suppliers/[id]', params: { id: c.id } })} />} />;
}
