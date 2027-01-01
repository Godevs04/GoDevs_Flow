import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { OldBill, PurchaseDoc, Supplier } from '@/api/types';
import { startOrder } from '@/features/orders/draft';
import { OldBills, PaySupplierSheet } from '@/features/opening';
import { useOpenOrder } from '@/features/orders/open';
import { SupplierForm } from '@/features/suppliers/SupplierForm';
import { date, humanize, money } from '@/lib/format';
import { useCan, useIsOwner, useSession } from '@/session/store';
import { Avatar, Button, Field, IconButton, ListItem, MetricSummary, Panel, StatusBadge, Txt } from '@/ui/base';
import { ContactActions } from '@/ui/contact';
import { CancelSheet } from '@/ui/CancelSheet';
import { QueryScreen } from '@/ui/screen';
import { statusBadge } from '@/ui/status';
import { color, space } from '@/ui/theme';
import { dueBadge } from '../purchases/index';

type Detail = { supplier: Supplier; oldBills?: OldBill[]; receipts: PurchaseDoc[]; orders: PurchaseDoc[]; payments: { id: string; number: string; date: string; amountMinor: number; method: string; voidedAt?: string | null }[] };
export default function SupplierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const owner = useIsOwner();
  const q = useApi<Detail>(`/suppliers/${id}`);
  const [cancelling, setCancelling] = useState<Detail['payments'][number] | null>(null);
  const branchId = useSession((s) => s.branchId);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const { open, dialog } = useOpenOrder();
  const edit = !!q.data && can('purchasing.supplier.edit');
  return (
    <>
    <Stack.Screen options={{ headerRight: edit ? () => <IconButton icon={Pencil} label="Edit supplier" tint={color.brand} onPress={() => setEditing(true)} /> : undefined }} />
    {dialog}
    <QueryScreen query={q} footer={({ supplier: c }) => {
      const pay = can('purchasing.payment.create') && c.balanceMinor > 0;
      const order = can('purchasing.order.create');
      return pay || order ? <View style={s.gap}>{pay ? <Button label="Pay supplier" onPress={() => setPaying(true)} /> : null}{order ? <Button kind="secondary" label="New purchase order" onPress={() => open(() => startOrder(branchId, { id: c.id, name: c.name, gstin: c.gstin ?? null }))} /> : null}</View> : null;
    }}>
      {({ supplier: c, oldBills = [], receipts, orders, payments }) => (
        <>
          <View style={s.who}><Avatar name={c.name} size={52} /><Txt v="title" style={s.flex}>{c.name}</Txt></View>
          <ContactActions phone={c.phone} email={c.email} />
          <MetricSummary items={[{ label: 'You owe', value: money(c.balanceMinor) }, { label: 'Payment terms', value: `${c.paymentTermsDays} days` }]} />
          {editing ? <SupplierForm supplier={c} onClose={() => setEditing(false)} /> : null}
          {c.gstin || c.address?.city || c.notes ? <Panel title="Details"><View style={s.pad}>{c.gstin ? <Field label="GSTIN" value={c.gstin} /> : null}{c.address?.city ? <Field label="City" value={[c.address.city, c.address.state].filter(Boolean).join(', ')} /> : null}{c.notes ? <Field label="Notes" value={c.notes} /> : null}</View></Panel> : null}
          <OldBills rows={oldBills} onPay={can('purchasing.payment.create') ? () => setPaying(true) : undefined} />
          {orders.length ? <Panel title="Orders">{orders.slice(0, 10).map((o, i) => <ListItem key={o.id} first={!i} title={o.number} sub={date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...statusBadge(o.status)} />} onPress={can('purchasing.order.view') ? () => router.push({ pathname: '/purchase-orders/[id]', params: { id: o.id } }) : undefined} />)}</Panel> : null}
          {receipts.length ? <Panel title="Goods received">{receipts.slice(0, 10).map((r, i) => <ListItem key={r.id} first={!i} title={r.number} sub={date(r.date)} value={money(r.totalMinor)} badge={<StatusBadge {...dueBadge(r)} />} onPress={can('purchasing.receipt.view') ? () => router.push({ pathname: '/purchases/[id]', params: { id: r.id } }) : undefined} />)}</Panel> : null}
          {payments.length ? <Panel title="Payments made">{payments.slice(0, 10).map((p, i) => <ListItem key={p.id} first={!i} title={p.number} sub={`${date(p.date)} · ${p.method === 'upi' ? 'UPI' : humanize(p.method)}`} value={money(p.amountMinor)} badge={p.voidedAt ? <StatusBadge label="Cancelled" tone="danger" /> : undefined} {...(!p.voidedAt && owner ? { chevron: true, onPress: () => setCancelling(p) } : {})} />)}</Panel> : null}
          {paying ? <PaySupplierSheet id={id} name={c.name} balance={c.balanceMinor} onClose={() => setPaying(false)}
            bills={[...oldBills.filter((b) => b.kind === 'bill').map((b) => ({ ...b, number: `Old bill ${b.number}` })), ...receipts.filter((r) => r.kind !== 'return' && r.status !== 'void').map((r) => ({ id: r.id, number: r.number, date: r.date, balanceMinor: r.balanceMinor ?? 0 }))].filter((b) => b.balanceMinor > 0)} /> : null}
          {cancelling ? <CancelSheet path={`/suppliers/${id}/payments/${cancelling.id}/void`} title="Cancel this payment?" body={`${cancelling.number} for ${money(cancelling.amountMinor)} is cancelled, and the bills it paid become due again. This cannot be undone.`} confirm="Cancel payment" done={`Payment ${cancelling.number} cancelled`} onClose={() => setCancelling(null)} /> : null}
        </>
      )}
    </QueryScreen>
    </>
  );
}
const s = StyleSheet.create({ who: { flexDirection: 'row', gap: space.lg, alignItems: 'center' }, flex: { flex: 1 }, gap: { gap: space.sm }, pad: { paddingVertical: space.sm } });
