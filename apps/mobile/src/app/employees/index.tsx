import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Employee } from '@/api/types';
import { Avatar, ListItem, StatusBadge } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

export default function Employees() {
  const [q, setQ] = useState('');
  const list = useList<Employee>('/employees', { q: useDebounced(q.trim()) });
  return <PagedList query={list} noun="employees" header={<SearchInput value={q} onChange={setQ} placeholder="Search name, code or phone" />} empty={<EmptyState title="No employee found" />}
    render={(e) => <ListItem lead={<Avatar name={e.name} />} title={e.name} sub={[e.designation, e.department].filter(Boolean).join(' · ')} meta={e.code} badge={e.status === 'active' ? undefined : <StatusBadge {...statusBadge(e.status)} />} onPress={() => router.push({ pathname: '/employees/[id]', params: { id: e.id } })} />} />;
}
