import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { postOnceError, useApi, usePostOnce } from '@/api/hooks';
import type { CustomerDetail, OldBill } from '@/api/types';
import { DealerPanels } from '@/features/dealers';
import { OldBills } from '@/features/opening';
import { date, humanize, money, toMinor } from '@/lib/format';
import { useCan, useIsOwner, useSession } from '@/session/store';
import { Avatar, Button, Field, ListItem, MetricSummary, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { ContactActions } from '@/ui/contact';
import { FilterChips, TextInput } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { CancelSheet } from '@/ui/CancelSheet';
import { BottomSheet, toast } from '@/ui/sheet';
import { statusBadge } from '@/ui/status';
import { color, space } from '@/ui/theme';

export default function CustomerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const owner = useIsOwner();
  const q = useApi<CustomerDetail>(`/customers/${id}`);
  const [paying, setPaying] = useState<true | OldBill | null>(null);
  const [cancelling, setCancelling] = useState<CustomerDetail['receipts'][number] | null>(null);
  return (
    <QueryScreen query={q} footer={() => (can('crm.receipt.create') ? <Button label="Record a payment" onPress={() => setPaying(true)} /> : null)}>
      {({ customer: c, invoices, oldBills, receipts, stats, branches }) => (
        <>
          <View style={s.who}><Avatar name={c.name} size={52} /><View style={s.flex}><Txt v="title">{c.name}</Txt>{c.phone ? <Txt v="small" c={color.ink3}>{c.phone}</Txt> : null}</View></View>
          <ContactActions phone={c.phone} email={c.email} />
          <MetricSummary items={[{ label: c.balanceMinor < 0 ? 'Advance held' : 'Owes you', value: money(Math.abs(c.balanceMinor)), ...(c.creditLimitMinor ? { note: `Limit ${money(c.creditLimitMinor)}` } : {}) }, { label: branches?.limited ? 'Spent at your branches' : 'Total spent', value: money(stats.spent), note: `${stats.visits} ${stats.visits === 1 ? 'visit' : 'visits'}` }]} />
          {branches?.limited ? <Notice>{`Bills and payments here are from your branches only. ${money(branches.dueMinor)} is due at your branches.`}</Notice> : null}
          <Panel title="Details"><View style={s.pad}>{c.email ? <Field label="Email" value={c.email} /> : null}{c.gstin ? <Field label="GSTIN" value={c.gstin} /> : null}{c.address ? <Field label="Address" value={[c.address.line1, c.address.city, c.address.state].filter(Boolean).join(', ') || '—'} /> : null}<Field label="Price list" value={humanize(c.priceTier)} /><Field label="Loyalty points" value={String(c.loyaltyPoints)} /></View></Panel>
          {can('wholesale.dealer.view') ? <DealerPanels customerId={id} /> : null}
          <OldBills rows={oldBills} onPay={can('crm.receipt.create') ? setPaying : undefined} />
          {invoices.length ? <Panel title="Recent bills">{invoices.slice(0, 15).map((v, i) => <ListItem key={v.id} first={!i} title={v.number} sub={date(v.date)} value={money(v.totalMinor)} badge={<StatusBadge {...statusBadge(v.kind === 'credit_note' ? 'return' : v.status)} />} onPress={can('pos.sale.view') ? () => router.push({ pathname: '/sales/[id]', params: { id: v.id } }) : undefined} />)}</Panel> : null}
          {receipts.length ? <Panel title="Payments received">{receipts.slice(0, 15).map((r, i) => <ListItem key={r.id} first={!i} title={r.number} sub={`${date(r.date)} · ${r.method === 'upi' ? 'UPI' : humanize(r.method)}`} value={money(r.amountMinor)} badge={r.voidedAt ? <StatusBadge label="Cancelled" tone="danger" /> : undefined} {...(!r.voidedAt && owner ? { chevron: true, onPress: () => setCancelling(r) } : {})} />)}</Panel> : null}
          {cancelling ? <CancelSheet path={`/customers/${id}/receipts/${cancelling.id}/void`} title="Cancel this receipt?" body={`${cancelling.number} for ${money(cancelling.amountMinor)} is cancelled, and the bills it settled become due again. This cannot be undone.`} confirm="Cancel receipt" done={`Receipt ${cancelling.number} cancelled`} onClose={() => setCancelling(null)} /> : null}
          {paying ? <ReceiptSheet id={id} name={c.name} balance={paying === true ? c.balanceMinor : paying.balanceMinor} oldBill={paying === true ? undefined : paying} onClose={() => setPaying(null)} /> : null}
        </>
      )}
    </QueryScreen>
  );
}

type Method = 'cash' | 'upi' | 'card' | 'bank';
function ReceiptSheet({ id, name, balance, oldBill, onClose }: { id: string; name: string; balance: number; /** This bill from before the start is settled first. */ oldBill?: OldBill; onClose: () => void }) {
  const branchId = useSession((s) => s.branchId);
  const [amount, setAmount] = useState(balance > 0 ? String(balance / 100) : '');
  const [method, setMethod] = useState<Method>('cash');
  const [reference, setReference] = useState('');
  const minor = toMinor(amount);
  const body = { ...(oldBill ? { openingBillId: oldBill.id } : {}), amountMinor: minor, method, reference: reference.trim() || undefined, branchId: branchId ?? undefined };
  const save = usePostOnce<{ number: string }>(`/customers/${id}/receipts`, (r) => { toast(`Receipt ${r.number} saved`); onClose(); });
  return (
    <BottomSheet open title={`Payment from ${name}`} onClose={onClose} footer={<Button label={minor ? `Record ${money(minor)}` : 'Record payment'} disabled={!minor} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      {oldBill ? <Txt v="small" c={color.ink3}>{`Settles the old bill ${oldBill.number} first, then the oldest unpaid bills.`}</Txt> : null}
      <TextInput label="Amount" prefix="₹" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} error={amount && minor === null ? 'Enter an amount such as 500 or 499.50' : undefined} hint={minor && minor > Math.max(balance, 0) ? (oldBill ? 'More than this bill. The rest settles other bills or is kept as an advance.' : 'More than they owe. The rest is kept as an advance.') : undefined} />
      <FilterChips label="Method" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank' }]} />
      <TextInput label="Reference (optional)" value={reference} onChangeText={setReference} maxLength={80} />
    </BottomSheet>
  );
}
const s = StyleSheet.create({ who: { flexDirection: 'row', gap: space.lg, alignItems: 'center' }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
