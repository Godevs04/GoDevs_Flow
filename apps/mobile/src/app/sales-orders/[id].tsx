import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { SalesOrderDetail } from '@/api/types';
import { canComeBack, OrderReturnSheet } from '@/features/dealers';
import { DeliverSheet, EndDialog, leftOf, ORDER_STATUS } from '@/features/wholesale';
import { date, dateTime, money, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { QueryScreen, Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { color, space } from '@/ui/theme';

export default function SalesOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const view = can('wholesale.order.view');
  const q = useApi<SalesOrderDetail>(`/sales-orders/${id}`, undefined, { enabled: view });
  const [sheet, setSheet] = useState<'deliver' | 'end' | 'return' | null>(null);
  const act = useWrite((what: 'confirm' | 'hold') => api.post<SalesOrderDetail['order']>(`/sales-orders/${id}/${what}`), (o, what) => {
    const short = o.lines.filter((l) => l.heldQtyMilli < leftOf(l)).length;
    toast(`${what === 'confirm' ? 'Confirmed. ' : ''}${short ? `Stock is short for ${short} ${short === 1 ? 'item' : 'items'}; the rest is kept` : 'All goods are kept for it'}`);
  });
  if (!view) return <Screen><PermissionDeniedState /></Screen>;
  const may = can('wholesale.order.create');
  const o = q.data?.order;
  const live = o?.status === 'confirmed' || o?.status === 'part_fulfilled';
  const short = !!o?.lines.some((l) => l.heldQtyMilli < leftOf(l));
  const footer = !o || !may ? undefined : o.status === 'draft' ? <Button label="Confirm and keep stock" loading={act.isPending} onPress={() => act.mutate('confirm')} />
    : live && can('pos.sale.create') ? <Button label="Deliver and bill" onPress={() => setSheet('deliver')} /> : undefined;
  return (
    <>
      <QueryScreen query={q} footer={footer ? () => footer : undefined}>
        {({ order, bills, challans, credit, history }) => (
          <>
            {act.isError ? <Notice tone="danger">{writeError(act.error)}</Notice> : null}
            <View style={s.head}><Txt v="title">{order.customerName}</Txt><StatusBadge {...statusBadge(order.status)} label={ORDER_STATUS[order.status]} /><Txt v="small" c={color.ink3}>{`${order.number} · ${date(order.date)}`}</Txt></View>
            <Panel><View style={s.pad}>
              <Field strong label="Total" value={money(order.totalMinor)} />{order.discountMinor ? <Field label="Discount" value={money(order.discountMinor)} /> : null}{order.taxMinor ? <Field label="Tax" value={money(order.taxMinor)} /> : null}
              {order.promisedAt ? <Field label="Promised for" value={date(order.promisedAt)} /> : null}{order.customerRef ? <Field label="Their reference" value={order.customerRef} /> : null}{order.note ? <Field label="Note" value={order.note} /> : null}{order.endReason ? <Field label="Ended because" value={order.endReason} /> : null}
            </View></Panel>
            {credit && (live || order.status === 'draft') ? <Notice tone={order.status === 'draft' && credit.leftMinor !== null && credit.leftMinor < order.totalMinor ? 'warning' : 'info'}>{credit.leftMinor === null ? 'No credit limit: bills of this order must be paid at once.' : `Room for credit before this order: ${money(credit.leftMinor)} of ${money(credit.limitMinor)}.`}</Notice> : null}
            {order.creditApprovedByName ? <Txt v="small" c={color.ink3}>{`Over the credit limit, approved by ${order.creditApprovedByName}.`}</Txt> : null}
            <Panel title="Items">{order.lines.map((l, i) => {
              const missing = live && l.heldQtyMilli < leftOf(l);
              return <ListItem key={l.productId} first={!i} title={l.name} sub={`${qty(l.qtyMilli, l.unit)} at ${money(l.unitPriceMinor)}`} meta={order.status === 'draft' ? `${qty(l.freeMilli)} free` : `${qty(l.fulfilledQtyMilli)} delivered${l.returnedQtyMilli ? `, ${qty(l.returnedQtyMilli)} came back` : ''}${live ? `, ${qty(l.heldQtyMilli)} kept, ${qty(l.freeMilli)} free` : ''}`} value={money(l.totalMinor)} badge={missing ? <StatusBadge label={`${qty(leftOf(l) - l.heldQtyMilli)} short`} tone="warning" /> : undefined} />;
            })}</Panel>
            {bills.length ? <Panel title="Deliveries">{bills.map((b, i) => <ListItem key={b.id} first={!i} title={b.number} sub={date(b.date)} meta={b.status === 'void' ? 'Void' : b.balanceMinor > 0 ? `${money(b.balanceMinor)} still owed` : 'Paid'} value={money(b.totalMinor)} chevron={can('pos.sale.view')} onPress={can('pos.sale.view') ? () => router.push({ pathname: '/sales/[id]', params: { id: b.id } }) : undefined} />)}</Panel> : null}
            {challans?.length ? <Panel title="On the way">{challans.map((c, i) => <ListItem key={c.id} first={!i} title={c.number} sub={c.deliveredAt ? `Arrived ${date(c.deliveredAt)}` : c.dispatchedAt ? `Left ${date(c.dispatchedAt)}` : 'To be sent'} meta={[c.transporter, c.vehicleNo, c.receivedBy && `received by ${c.receivedBy}`].filter(Boolean).join(', ') || null} />)}</Panel> : null}
            {history?.length ? <Panel title="History">{history.map((h, i) => <ListItem key={h.id} first={!i} title={h.summary} sub={`${dateTime(h.at)}${h.actorName ? `, ${h.actorName}` : ''}`} />)}</Panel> : null}
            {can('wholesale.dealer.view') && can('pos.sale.refund') && order.lines.some(canComeBack) ? <Button kind="secondary" label="Goods came back" onPress={() => setSheet('return')} /> : null}
            {may && live && short ? <Button kind="secondary" label="Keep new stock for it" loading={act.isPending} onPress={() => act.mutate('hold')} /> : null}
            {may && (live || order.status === 'draft') ? <Button kind="quiet" label={order.status === 'part_fulfilled' ? 'Close the rest' : 'Cancel order'} onPress={() => setSheet('end')} /> : null}
          </>
        )}
      </QueryScreen>
      {q.data && sheet === 'deliver' ? <DeliverSheet detail={q.data} onClose={() => setSheet(null)} /> : null}
      {o && sheet === 'return' ? <OrderReturnSheet o={o} onClose={() => setSheet(null)} /> : null}
      {o && sheet === 'end' ? <EndDialog o={o} onClose={() => setSheet(null)} /> : null}
    </>
  );
}
const s = StyleSheet.create({ head: { gap: space.xs, alignItems: 'flex-start' }, pad: { paddingVertical: space.sm } });
