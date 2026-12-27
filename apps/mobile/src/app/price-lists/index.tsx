import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { listState, type PriceList } from '@/features/price-lists';
import { useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, StatusBadge } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { QueryScreen, Screen } from '@/ui/screen';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, PermissionDeniedState } from '@/ui/states';

export default function PriceLists() {
  const can = useCan();
  const view = can('wholesale.pricelist.view');
  const q = useApi<{ items: PriceList[] }>('/price-lists', undefined, { enabled: view });
  const [name, setName] = useState<string | null>(null);
  const open = (id: string) => router.push({ pathname: '/price-lists/[id]', params: { id } });
  const make = useWrite((called: string) => api.post<{ id: string }>('/price-lists', { name: called, items: [] }), (r) => { setName(null); open(r.id); });
  if (!view) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <>
      <QueryScreen query={q} footer={can('wholesale.pricelist.manage') ? () => <Button label="New price list" onPress={() => setName('')} /> : undefined}>
        {({ items }) => (items.length ? <Panel>{items.map((l, i) => <ListItem key={l.id} first={!i} title={l.name} sub={`${l.itemCount} ${l.itemCount === 1 ? 'price' : 'prices'}, ${l.customerCount + l.assignedCount} given`} meta={l.note} badge={<StatusBadge {...(l.waiting ? { label: 'Waits for approval', tone: 'warning' as const } : listState(l))} />} chevron onPress={() => open(l.id)} />)}</Panel>
          : <EmptyState title="No price lists yet" body="Without a list a customer pays the retail or the wholesale price of the item." />)}
      </QueryScreen>
      {name !== null ? <BottomSheet open title="New price list" onClose={() => setName(null)} footer={<Button label="Make the list" disabled={name.trim().length < 2} loading={make.isPending} onPress={() => make.mutate(name.trim())} />}>
        {make.isError ? <Notice tone="danger">{writeError(make.error)}</Notice> : null}
        <TextInput label="Name" value={name} onChangeText={setName} maxLength={80} hint="Prices are added next" />
      </BottomSheet> : null}
    </>
  );
}
