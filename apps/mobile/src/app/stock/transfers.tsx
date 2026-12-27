import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useList } from '@/api/hooks';
import type { Page, Transfer, TransferStatus } from '@/api/types';
import { useWarehouses } from '@/features/stock';
import { TransferSheet } from '@/features/TransferSheet';
import { date, humanize } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, StatusBadge } from '@/ui/base';
import { FilterChips } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { space } from '@/ui/theme';

type Filter = 'all' | TransferStatus;
type Listed = Page<Transfer> & { open?: Partial<Record<TransferStatus, number>> };
const NAMES: Partial<Record<TransferStatus, string>> = { requested: 'Asked for', approved: 'To send', rejected: 'Refused' };
export const transferStatus = (t: TransferStatus) => ({ ...statusBadge(t), label: NAMES[t] ?? humanize(t) });
export default function Transfers() {
  const can = useCan();
  const places = useWarehouses();
  const name = (id: string, given?: string) => given ?? places.find((w) => w.id === id)?.name ?? 'Another location';
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Transfer | null>(null);
  const list = useList<Transfer, Listed>('/stock/transfers', { status: filter === 'all' ? undefined : filter });
  const waiting = list.data?.pages[0]?.open ?? {};
  const chip = (value: TransferStatus, label: string) => ({ value, label: waiting[value] ? `${label} (${waiting[value]})` : label });
  return (
    <>
      <PagedList query={list} noun="transfers"
        header={<>
          <FilterChips<Filter> label="Status" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, chip('requested', 'Asked for'), chip('approved', 'To send'), chip('in_transit', 'In transit'), { value: 'received', label: 'Received' }]} />
          {can('inventory.transfer.create') ? <View style={s.actions}><Button kind="secondary" label="New transfer" style={s.flex} onPress={() => router.push('/stock/transfer-new')} /><Button kind="secondary" label="Ask for stock" style={s.flex} onPress={() => router.push({ pathname: '/stock/transfer-new', params: { ask: '1' } })} /></View> : null}
        </>}
        empty={<EmptyState title="No transfers" body="Stock sent between your locations will show here." />}
        render={(t) => <ListItem title={`${name(t.fromWarehouseId, t.fromName)} to ${name(t.toWarehouseId, t.toName)}`} sub={`${t.number} · ${t.lines.length} ${t.lines.length === 1 ? 'item' : 'items'}`} meta={date(t.date)} badge={<StatusBadge {...transferStatus(t.status)} />} onPress={() => setOpen(t)} />} />
      {open ? <TransferSheet key={open.id} t={open} from={name(open.fromWarehouseId, open.fromName)} to={name(open.toWarehouseId, open.toName)} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
