import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { postOnceError, usePostOnce, useWrite, writeError } from '@/api/hooks';
import type { Invoice, SalesOrder, SalesOrderDetail, SalesOrderLine, SalesOrderStatus } from '@/api/types';
import { SerialSheet } from '@/features/sales/SerialSheet';
import { money, qty, toMilli, toMinor } from '@/lib/format';
import { Button, Notice, Panel, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet, ConfirmationDialog, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

export const ORDER_STATUS: Record<SalesOrderStatus, string> = { draft: 'Draft', confirmed: 'Confirmed', part_fulfilled: 'Partly delivered', fulfilled: 'Delivered', closed: 'Closed short', cancelled: 'Cancelled' };
export const leftOf = (l: SalesOrderLine) => l.qtyMilli - l.fulfilledQtyMilli;
/** What can leave now: kept for this order, and free to sell. */
export const canGo = (l: SalesOrderLine) => l.heldQtyMilli + Math.max(0, l.freeMilli);

/** Bills what leaves now, at the prices agreed on the order. Asking again after a lost reply never makes a second bill. */
export function DeliverSheet({ detail: { order: o, customer }, onClose }: { detail: SalesOrderDetail; onClose: () => void }) {
  const rows = o.lines.map((l, index) => ({ l, index })).filter(({ l }) => leftOf(l) > 0);
  const [texts, setTexts] = useState<Record<number, string>>(() => Object.fromEntries(rows.map(({ l, index }) => [index, l.tracking === 'serial' ? '' : String(Math.max(0, Math.min(leftOf(l), canGo(l))) / 1000)])));
  const [serials, setSerials] = useState<Record<number, string[]>>({});
  const [choosing, setChoosing] = useState<number | null>(null);
  const [paid, setPaid] = useState('');
  const [method, setMethod] = useState('cash');
  const typed = (i: number) => { const t = texts[i] ?? ''; return !t.trim() || Number(t) === 0 ? 0 : toMilli(t); };
  const amount = (l: SalesOrderLine, i: number) => (l.tracking === 'serial' ? (serials[i]?.length ?? 0) * 1000 : typed(i));
  const wrong = (l: SalesOrderLine, i: number) => { const n = amount(l, i); return n === null ? 'Enter a number' : n > leftOf(l) ? `Only ${qty(leftOf(l))} still open` : undefined; };
  const lines = rows.map(({ l, index }) => ({ index, qtyMilli: amount(l, index) ?? 0, ...(l.tracking === 'serial' ? { serialNos: serials[index] ?? [] } : {}) })).filter((l) => l.qtyMilli > 0);
  const paidMinor = paid.trim() ? toMinor(paid) : 0;
  const save = usePostOnce<{ order: SalesOrder; sale: Invoice }>(`/sales-orders/${o.id}/deliver`, (r) => {
    toast(`Bill ${r.sale.number} for ${money(r.sale.totalMinor)}`);
    onClose();
    router.push({ pathname: '/sales/[id]', params: { id: r.sale.id } });
  });
  const pick = choosing === null ? undefined : o.lines[choosing];
  return (
    <BottomSheet open title={`Deliver ${o.number}`} onClose={onClose} footer={<Button label="Make the bill" disabled={!lines.length || rows.some(({ l, index }) => wrong(l, index)) || paidMinor === null} loading={save.isPending} onPress={() => save.mutate({ lines, payments: paidMinor ? [{ method, amountMinor: paidMinor }] : [] })} />}>
      <Txt v="small" c={color.ink3}>Enter what leaves now. The rest stays on the order. The bill uses the prices agreed on the order.</Txt>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <Panel title="Leaves now"><View style={s.form}>{rows.map(({ l, index }) => (l.tracking === 'serial'
        ? <View key={index} style={s.line}><Txt v="label">{l.name}</Txt><Button kind="secondary" label={serials[index]?.length ? serials[index].join(', ') : 'Choose serial numbers'} onPress={() => setChoosing(index)} />{wrong(l, index) ? <Txt v="small" c={color.danger}>{wrong(l, index)}</Txt> : null}</View>
        : <TextInput key={index} label={l.name} hint={`${qty(leftOf(l), l.unit)} open, ${qty(canGo(l))} can go`} keyboardType="decimal-pad" selectTextOnFocus value={texts[index]} onChangeText={(t) => setTexts({ ...texts, [index]: t })} error={wrong(l, index)} />))}
      </View></Panel>
      <TextInput label="Paid now (optional)" prefix="₹" hint="The rest is added to what the customer owes" value={paid} onChangeText={setPaid} keyboardType="decimal-pad" error={paidMinor === null ? 'Enter an amount such as 500' : undefined} />
      {paidMinor ? <SelectField label="Paid by" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }]} /> : null}
      {customer ? <Txt v="small" c={color.ink3}>{`${customer.name} owes ${money(customer.balanceMinor)} now. Credit limit: ${customer.creditLimitMinor ? money(customer.creditLimitMinor) : 'none, so the bill must be paid'}.`}</Txt> : null}
      {pick && choosing !== null ? <SerialSheet product={{ id: pick.productId, name: pick.name }} chosen={serials[choosing] ?? []} onClose={() => setChoosing(null)} onSave={(n) => { setSerials({ ...serials, [choosing]: n }); setChoosing(null); }} /> : null}
    </BottomSheet>
  );
}

/** Cancels an order, or closes one of which a part was delivered. */
export function EndDialog({ o, onClose }: { o: SalesOrder; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const part = o.status === 'part_fulfilled';
  const end = useWrite(() => api.post<SalesOrder>(`/sales-orders/${o.id}/end`, { reason: reason.trim() }), (r) => { toast(`${r.number} ${r.status === 'closed' ? 'closed' : 'cancelled'}. Its goods are free again`); onClose(); });
  return (
    <ConfirmationDialog open danger title={part ? `Close the rest of ${o.number}?` : `Cancel ${o.number}?`} body="What was kept for this order is free to sell again. Bills already made stay as they are." confirm={part ? 'Close order' : 'Cancel order'} loading={end.isPending} onClose={onClose} onConfirm={() => { if (reason.trim().length >= 3) end.mutate(undefined); }}>
      {end.isError ? <Notice tone="danger">{writeError(end.error)}</Notice> : null}
      <TextInput label="Reason" hint="At least 3 letters" value={reason} onChangeText={setReason} maxLength={300} />
    </ConfirmationDialog>
  );
}
const s = StyleSheet.create({ form: { padding: space.lg, gap: space.lg }, line: { gap: space.sm } });
