import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useList, useWrite, writeError } from '@/api/hooks';
import type { Transfer } from '@/api/types';
import { useWarehouses } from '@/features/stock';
import { date, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge } from '@/ui/base';
import { FilterChips } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { space } from '@/ui/theme';

type Filter = 'all' | 'in_transit' | 'received';
export default function Transfers() {
  const can = useCan();
  const places = useWarehouses();
  const name = (id: string) => places.find((w) => w.id === id)?.name ?? 'Another location';
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Transfer | null>(null);
  const list = useList<Transfer>('/stock/transfers', { status: filter === 'all' ? undefined : filter });
  const act = useWrite(({ id, a }: { id: string; a: 'receive' | 'cancel' }) => api.post(`/stock/transfers/${id}/${a}`), (_o, { a }) => { setOpen(null); toast(a === 'receive' ? 'Transfer received' : 'Transfer cancelled'); });
  return (
    <>
      <PagedList query={list} noun="transfers"
        header={<><FilterChips label="Status" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'in_transit', label: 'In transit' }, { value: 'received', label: 'Received' }]} />{can('inventory.transfer.create') ? <Button kind="secondary" label="New transfer" onPress={() => router.push('/stock/transfer-new')} /> : null}</>}
        empty={<EmptyState title="No transfers" body="Stock sent between your locations will show here." />}
        render={(t) => <ListItem title={`${name(t.fromWarehouseId)} to ${name(t.toWarehouseId)}`} sub={`${t.number} · ${t.lines.length} ${t.lines.length === 1 ? 'item' : 'items'}`} meta={date(t.date)} badge={<StatusBadge {...statusBadge(t.status)} />} onPress={() => { act.reset(); setOpen(t); }} />} />
      <BottomSheet open={!!open} title={open?.number ?? ''} onClose={() => setOpen(null)}
        footer={open?.status === 'in_transit' && can('inventory.transfer.approve') ? <View style={s.actions}><Button kind="secondary" label="Cancel transfer" style={s.flex} disabled={act.isPending} onPress={() => act.mutate({ id: open.id, a: 'cancel' })} /><Button label="Receive" style={s.flex} loading={act.isPending} onPress={() => act.mutate({ id: open.id, a: 'receive' })} /></View> : undefined}>
        {open ? (
          <>
            {act.isError ? <Notice tone="danger">{writeError(act.error)}</Notice> : null}
            <Panel><View style={s.pad}><Field label="From" value={name(open.fromWarehouseId)} /><Field label="To" value={name(open.toWarehouseId)} /><Field label="Sent" value={date(open.date)} />{open.note ? <Field label="Note" value={open.note} /> : null}</View></Panel>
            <Panel title="Items">{open.lines.map((l, i) => <ListItem key={i} first={!i} title={l.name ?? 'Item'} value={qty(l.qtyMilli)} />)}</Panel>
          </>
        ) : null}
      </BottomSheet>
    </>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
