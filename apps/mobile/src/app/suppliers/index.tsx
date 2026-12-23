import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Party } from '@/api/types';
import { money } from '@/lib/format';
import { Avatar, ListItem } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';

export default function Suppliers() {
  const [q, setQ] = useState('');
  const list = useList<Party>('/suppliers', { q: useDebounced(q.trim()) });
  return <PagedList query={list} noun="suppliers" header={<SearchInput value={q} onChange={setQ} placeholder="Search name or phone" />} empty={<EmptyState title="No supplier found" />}
    render={(c) => <ListItem lead={<Avatar name={c.name} />} title={c.name} sub={c.phone ?? c.address?.city} value={c.balanceMinor > 0 ? `You owe ${money(c.balanceMinor)}` : undefined} onPress={() => router.push({ pathname: '/suppliers/[id]', params: { id: c.id } })} />} />;
}
