import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite } from '@/api/hooks';
import type { PurchaseDoc, PurchaseLine } from '@/api/types';
import { fillChange, useOpenOrder } from '@/features/orders/open';
import { lineText } from '@/features/sales/offers';
import { date, money, qty } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Field, IconButton, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { QueryScreen } from '@/ui/screen';
import { ConfirmationDialog, toast } from '@/ui/sheet';
import { statusBadge } from '@/ui/status';
import { color, space, type } from '@/ui/theme';

type Action = 'approve' | 'reject' | 'cancel' | 'close';
const COPY: Record<Action, { title: string; body: string; confirm: string; done: string }> = {
  approve: { title: 'Approve this order?', body: 'It can then be sent to the supplier and received.', confirm: 'Approve', done: 'Order approved' },
  reject: { title: 'Send this order back?', body: 'It returns to draft so the buyer can change it.', confirm: 'Send back', done: 'Order sent back' },
  cancel: { title: 'Cancel this order?', body: 'It can no longer be received.', confirm: 'Cancel order', done: 'Order cancelled' },
  close: { title: 'Close this order?', body: 'What was received stays as it is. The rest can no longer be received on this order.', confirm: 'Close order', done: 'Order closed' },
};
export default function PurchaseOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const q = useApi<PurchaseDoc & { lines: PurchaseLine[] }>(`/purchase-orders/${id}`);
  const [ask, setAsk] = useState<Action | null>(null);
  const act = useWrite((a: Action) => api.post(`/purchase-orders/${id}/${a}`), (_o, a) => { setAsk(null); toast(COPY[a].done); });
  const { open, busy, dialog } = useOpenOrder();
  const edit = !!q.data && ['draft', 'pending_approval'].includes(q.data.status) && can('purchasing.order.edit');
  return (
    <>
    <Stack.Screen options={{ headerRight: edit ? () => <IconButton icon={Pencil} label="Change this order" tint={color.brand} disabled={busy} onPress={() => open(() => fillChange(id), id)} /> : undefined }} />
    {dialog}
    <QueryScreen query={q} footer={(o) => {
      const waiting = ['draft', 'pending_approval'].includes(o.status);
      const approve = waiting && can('purchasing.order.approve');
      const reject = o.status === 'pending_approval' && can('purchasing.order.reject');
      if (['approved', 'partially_received'].includes(o.status) && can('purchasing.receipt.create')) return <Button label={o.status === 'approved' ? 'Receive goods' : 'Receive the rest'} onPress={() => router.push({ pathname: '/receiving', params: { orderId: o.id } })} />;
      return approve || reject ? <View style={s.actions}>{reject ? <Button kind="secondary" label="Send back" style={s.flex} onPress={() => setAsk('reject')} /> : null}{approve ? <Button label="Approve" style={s.flex} onPress={() => setAsk('approve')} /> : null}</View> : null;
    }}>
      {(o) => (
        <>
          <View style={s.head}><Txt style={type.figure}>{money(o.totalMinor)}</Txt><StatusBadge {...statusBadge(o.status)} /><Txt v="small" c={color.ink3}>{o.number} · {date(o.date)}</Txt></View>
          <Panel><View style={s.pad}><Field label="Supplier" value={o.supplier.name ?? '—'} />{o.supplier.phone ? <Field label="Phone" value={o.supplier.phone} /> : null}<Field label="Expected" value={date(o.expectedDate)} />{o.note ? <Field label="Note" value={o.note} /> : null}</View></Panel>
          <Panel title="Items">{o.lines.map((l, i) => <ListItem key={i} first={!i} title={l.name} sub={lineText(l)} meta={l.receivedQtyMilli ? `${qty(l.receivedQtyMilli, l.unit)} received` : null} value={money(l.totalMinor)} />)}</Panel>
          <Panel><View style={s.pad}><Field label="Taxable value" value={money(o.taxableMinor)} /><Field label="GST" value={money(o.taxMinor)} /><Field label="Total" value={money(o.totalMinor)} strong /></View></Panel>
          {['draft', 'pending_approval', 'approved'].includes(o.status) && can('purchasing.order.edit') ? <Button kind="quiet" label="Cancel this order" onPress={() => setAsk('cancel')} /> : null}
          {o.status === 'partially_received' && can('purchasing.order.edit') ? <Button kind="quiet" label="Close: nothing more is coming" onPress={() => setAsk('close')} /> : null}
          <ConfirmationDialog open={!!ask} title={ask ? COPY[ask].title : ''} body={ask ? `${o.number}, ${money(o.totalMinor)}. ${COPY[ask].body}` : ''} confirm={ask ? COPY[ask].confirm : ''} danger={ask === 'cancel'} loading={act.isPending} onClose={() => { setAsk(null); act.reset(); }} onConfirm={() => ask && act.mutate(ask)}>
            {act.isError ? <Notice tone="danger">{errorText(act.error)}</Notice> : null}
          </ConfirmationDialog>
        </>
      )}
    </QueryScreen>
    </>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, head: { gap: space.sm }, pad: { paddingVertical: space.sm } });
