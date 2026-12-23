import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Customer } from '@/api/types';
import { money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Avatar, Button, ListItem } from '@/ui/base';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { color } from '@/ui/theme';

export const balanceText = (minor: number) => (minor > 0 ? `Owes ${money(minor)}` : minor < 0 ? `Advance ${money(-minor)}` : undefined);
export default function Customers() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'due'>('all');
  const list = useList<Customer>('/customers', { q: useDebounced(q.trim()), ...(show === 'due' ? { due: true, sort: 'balance' } : {}) });
  return <PagedList query={list} noun="customers"
    header={<><SearchInput value={q} onChange={setQ} placeholder="Search name or phone" /><FilterChips label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'due', label: 'With dues' }]} />{can('crm.customer.create') ? <Button kind="secondary" label="Add a customer" onPress={() => router.push('/customers/new')} /> : null}</>}
    empty={<EmptyState title={show === 'due' ? 'No one owes you money' : 'No customer found'} />}
    render={(c) => <ListItem lead={<Avatar name={c.name} />} title={c.name} sub={c.phone} value={balanceText(c.balanceMinor)} valueTone={c.balanceMinor > 0 ? color.danger : color.ink2} onPress={() => router.push({ pathname: '/customers/[id]', params: { id: c.id } })} />} />;
}
