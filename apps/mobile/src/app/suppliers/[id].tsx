import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { Party, PurchaseDoc } from '@/api/types';
import { date, humanize, money } from '@/lib/format';
import { useCan, useIsOwner } from '@/session/store';
import { Avatar, Field, ListItem, MetricSummary, Panel, StatusBadge, Txt } from '@/ui/base';
import { ContactActions } from '@/ui/contact';
import { CancelSheet } from '@/ui/CancelSheet';
import { QueryScreen } from '@/ui/screen';
import { statusBadge } from '@/ui/status';
import { space } from '@/ui/theme';
import { dueBadge } from '../purchases/index';

type Detail = { supplier: Party & { paymentTermsDays: number }; receipts: PurchaseDoc[]; orders: PurchaseDoc[]; payments: { id: string; number: string; date: string; amountMinor: number; method: string; voidedAt?: string | null }[] };
export default function SupplierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const owner = useIsOwner();
  const q = useApi<Detail>(`/suppliers/${id}`);
  const [cancelling, setCancelling] = useState<Detail['payments'][number] | null>(null);
  return (
    <QueryScreen query={q}>
      {({ supplier: c, receipts, orders, payments }) => (
        <>
          <View style={s.who}><Avatar name={c.name} size={52} /><Txt v="title" style={s.flex}>{c.name}</Txt></View>
          <ContactActions phone={c.phone} email={c.email} />
          <MetricSummary items={[{ label: 'You owe', value: money(c.balanceMinor) }, { label: 'Payment terms', value: `${c.paymentTermsDays} days` }]} />
          {c.gstin || c.address?.city ? <Panel title="Details"><View style={s.pad}>{c.gstin ? <Field label="GSTIN" value={c.gstin} /> : null}{c.address?.city ? <Field label="City" value={[c.address.city, c.address.state].filter(Boolean).join(', ')} /> : null}</View></Panel> : null}
          {orders.length ? <Panel title="Orders">{orders.slice(0, 10).map((o, i) => <ListItem key={o.id} first={!i} title={o.number} sub={date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...statusBadge(o.status)} />} onPress={can('purchasing.order.view') ? () => router.push({ pathname: '/purchase-orders/[id]', params: { id: o.id } }) : undefined} />)}</Panel> : null}
          {receipts.length ? <Panel title="Goods received">{receipts.slice(0, 10).map((r, i) => <ListItem key={r.id} first={!i} title={r.number} sub={date(r.date)} value={money(r.totalMinor)} badge={<StatusBadge {...dueBadge(r)} />} onPress={can('purchasing.receipt.view') ? () => router.push({ pathname: '/purchases/[id]', params: { id: r.id } }) : undefined} />)}</Panel> : null}
          {payments.length ? <Panel title="Payments made">{payments.slice(0, 10).map((p, i) => <ListItem key={p.id} first={!i} title={p.number} sub={`${date(p.date)} · ${p.method === 'upi' ? 'UPI' : humanize(p.method)}`} value={money(p.amountMinor)} badge={p.voidedAt ? <StatusBadge label="Cancelled" tone="danger" /> : undefined} {...(!p.voidedAt && owner ? { chevron: true, onPress: () => setCancelling(p) } : {})} />)}</Panel> : null}
          {cancelling ? <CancelSheet path={`/suppliers/${id}/payments/${cancelling.id}/void`} title="Cancel this payment?" body={`${cancelling.number} for ${money(cancelling.amountMinor)} is cancelled, and the bills it paid become due again. This cannot be undone.`} confirm="Cancel payment" done={`Payment ${cancelling.number} cancelled`} onClose={() => setCancelling(null)} /> : null}
        </>
      )}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ who: { flexDirection: 'row', gap: space.lg, alignItems: 'center' }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
