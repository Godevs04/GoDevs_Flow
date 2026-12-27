/** Dealer classes, the terms of a dealer, goods that come back from an order: the parts of advanced wholesale on the phone. */
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { SalesOrder, SalesOrderLine } from '@/api/types';
import { ReasonInput, returnedLines, returning, ReturnInputs, type ReturnBill, type States, type Texts } from '@/features/sales/returning';
import { useReturnRules } from '@/features/trade';
import { date, money, qty, toMinor } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Field, ListItem, MetricSummary, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { Toggle } from '@/ui/Toggle';
import { color, space } from '@/ui/theme';

export interface Named { id: string; name: string }
export interface DealerClass extends Named { note?: string | null; discountRate: number; creditLimitMinor: number | null; creditDays: number | null; customerCount: number; priceLists: Named[] }
export const useDealerClasses = (enabled = true) => useApi<{ items: DealerClass[] }>('/dealer-classes', undefined, { enabled });

/** "5" or "2.5" percent as the server counts it; null when it is not a number from 0 to 100. */
export function toRate(text: string): number | null {
  if (!text.trim()) return 0;
  const n = Number(text.trim().replace('%', ''));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) : null;
}
export const percent = (rate: number) => `${(rate / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
const rateText = (rate: number) => (rate ? String(rate / 100) : '');

export function ClassSheet({ c, manage, onClose }: { c: DealerClass | null; manage: boolean; onClose: () => void }) {
  const [d, setD] = useState({ name: c?.name ?? '', note: c?.note ?? '', rate: rateText(c?.discountRate ?? 0), limit: c?.creditLimitMinor ? String(c.creditLimitMinor / 100) : '', days: c?.creditDays == null ? '' : String(c.creditDays) });
  const rate = toRate(d.rate);
  const limit = d.limit.trim() ? toMinor(d.limit) : null;
  const badLimit = !!d.limit.trim() && limit === null;
  const badDays = !!d.days.trim() && !/^\d{1,3}$/.test(d.days.trim());
  const save = useWrite(() => {
    const body = { name: d.name.trim(), note: d.note.trim() || undefined, discountRate: rate, creditLimitMinor: limit, creditDays: d.days.trim() ? Number(d.days) : null };
    return c ? api.put(`/dealer-classes/${c.id}`, body) : api.post('/dealer-classes', body);
  }, () => { toast('Class saved'); onClose(); });
  const remove = useWrite((id: string) => api.del(`/dealer-classes/${id}`), () => { toast('Class removed'); onClose(); });
  const error = save.error ?? remove.error;
  return (
    <BottomSheet open title={c?.name ?? 'New dealer class'} onClose={onClose} footer={manage ? <Button label="Save class" disabled={d.name.trim().length < 2 || rate === null || badLimit || badDays} loading={save.isPending} onPress={() => save.mutate(undefined)} /> : undefined}>
      {error ? <Notice tone="danger">{writeError(error)}</Notice> : null}
      <TextInput label="Name" editable={manage} value={d.name} onChangeText={(name) => setD({ ...d, name })} maxLength={60} />
      <TextInput label="Discount %" hint="Only for items without an agreed price" editable={manage} keyboardType="decimal-pad" value={d.rate} onChangeText={(r) => setD({ ...d, rate: r })} error={rate === null ? 'Enter a number up to 100' : undefined} />
      <TextInput label="Credit limit (optional)" prefix="₹" hint="For dealers without a limit of their own" editable={manage} keyboardType="decimal-pad" value={d.limit} onChangeText={(l) => setD({ ...d, limit: l })} error={badLimit ? 'Enter an amount such as 50000' : undefined} />
      <TextInput label="Credit days (optional)" editable={manage} keyboardType="number-pad" value={d.days} onChangeText={(days) => setD({ ...d, days })} error={badDays ? 'Enter a number of days' : undefined} />
      <TextInput label="Note (optional)" editable={manage} value={d.note} onChangeText={(note) => setD({ ...d, note })} maxLength={300} />
      {c?.priceLists.length ? <Txt v="small" c={color.ink3}>{`Price lists: ${c.priceLists.map((l) => l.name).join(', ')}`}</Txt> : null}
      {c && manage ? <Button kind="quiet" label="Remove class" loading={remove.isPending} onPress={() => remove.mutate(c.id)} /> : null}
    </BottomSheet>
  );
}

export interface DealerSummary {
  customer: { id: string; discountRate: number | null }; dealerClass: Named | null; branches: Named[];
  terms: { discountRate: number; lists: Named[]; limitMinor: number; creditDays: number };
  credit: { owedMinor: number; onOrderMinor: number; limitMinor: number; leftMinor: number | null }; overdueMinor: number;
  openOrders: { id: string; number: string; promisedAt: string | null; date: string; totalMinor: number }[];
  purchases: { bills: number; totalMinor: number; last: string | null; everyDays: number | null };
  topItems: { productId: string | null; name: string; qtyMilli: number; totalMinor: number }[];
}
/** Terms, room for credit, open orders and what the dealer buys, on the page of the customer. */
export function DealerPanels({ customerId }: { customerId: string }) {
  const can = useCan();
  const { data: s } = useApi<DealerSummary>(`/customers/${customerId}/dealer`);
  const [editing, setEditing] = useState(false);
  if (!s) return null;
  const { terms: t, credit: c } = s;
  return (
    <>
      <MetricSummary items={[{ label: 'Room for credit', value: c.leftMinor === null ? 'No limit' : money(c.leftMinor), note: c.leftMinor === null ? 'Paid at once' : 'After open orders', ...(c.leftMinor !== null && c.leftMinor < 0 ? { tone: 'danger' as const } : {}) }, { label: 'Overdue', value: money(s.overdueMinor), note: s.purchases.everyDays === null ? `${s.purchases.bills} ${s.purchases.bills === 1 ? 'bill' : 'bills'}` : `Buys every ${s.purchases.everyDays} days` }]} />
      <Panel title="Dealer terms" action={can('wholesale.dealer.manage') ? <TextLink label="Change" onPress={() => setEditing(true)} /> : undefined}><View style={st.pad}>
        <Field label="Class" value={s.dealerClass?.name ?? 'None'} /><Field label="Discount" value={t.discountRate ? percent(t.discountRate) : 'None'} /><Field label="Credit days" value={String(t.creditDays)} />
        <Field label="Price lists" value={t.lists.map((l) => l.name).join(', ') || 'None'} /><Field label="Served by" value={s.branches.map((b) => b.name).join(', ') || 'Every branch'} />
      </View></Panel>
      {s.openOrders.length ? <Panel title="Open orders">{s.openOrders.map((o, i) => <ListItem key={o.id} first={!i} title={o.number} sub={o.promisedAt ? `Promised for ${date(o.promisedAt)}` : date(o.date)} value={money(o.totalMinor)} chevron onPress={() => router.push({ pathname: '/sales-orders/[id]', params: { id: o.id } })} />)}</Panel> : null}
      {s.topItems.length ? <Panel title="Buys most">{s.topItems.map((x, i) => <ListItem key={x.productId ?? x.name} first={!i} title={x.name} sub={qty(x.qtyMilli)} value={money(x.totalMinor)} />)}</Panel> : null}
      {editing ? <TermsSheet s={s} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

function TermsSheet({ s, onClose }: { s: DealerSummary; onClose: () => void }) {
  const classes = useDealerClasses();
  const branches = useApi<{ items: Named[] }>('/branches');
  const [classId, setClassId] = useState(s.dealerClass?.id ?? '');
  const [own, setOwn] = useState(s.customer.discountRate !== null);
  const [text, setText] = useState(rateText(s.customer.discountRate ?? 0));
  const [at, setAt] = useState(s.branches.map((b) => b.id));
  const rate = toRate(text);
  const save = useWrite(() => api.put(`/customers/${s.customer.id}/dealer-terms`, { dealerClassId: classId || null, discountRate: own ? rate : null, branchIds: at }), () => { toast('Terms saved'); onClose(); });
  return (
    <BottomSheet open title="Dealer terms" onClose={onClose} footer={<Button label="Save terms" disabled={own && rate === null} loading={save.isPending} onPress={() => save.mutate(undefined)} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <SelectField label="Class" value={classId} onChange={setClassId} options={[{ value: '', label: 'No class' }, ...(classes.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
      <Toggle label="A discount of their own" hint="Instead of the discount of the class" value={own} onChange={setOwn} />
      {own ? <TextInput label="Discount %" keyboardType="decimal-pad" value={text} onChangeText={setText} error={rate === null ? 'Enter a number up to 100' : undefined} /> : null}
      {branches.data && branches.data.items.length > 1 ? <Panel title="Served by"><View style={st.form}>{branches.data.items.map((b) => <Toggle key={b.id} label={b.name} value={at.includes(b.id)} onChange={(on) => setAt(on ? [...at, b.id] : at.filter((x) => x !== b.id))} />)}<Txt v="small" c={color.ink3}>None chosen: every branch may take orders.</Txt></View></Panel> : null}
    </BottomSheet>
  );
}

const REFUND = [{ value: 'store_credit', label: 'Store credit' }, { value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }];
export const canComeBack = (l: SalesOrderLine) => l.fulfilledQtyMilli > (l.returnedQtyMilli ?? 0);
/** Goods of an order that come back, whichever delivery they were in. The server makes the credit notes, each only once. */
export function OrderReturnSheet({ o, onClose }: { o: SalesOrder & { lines: SalesOrderLine[] }; onClose: () => void }) {
  const rules = useReturnRules();
  const [qtys, setQtys] = useState<Texts>({});
  const [states, setStates] = useState<States>({});
  const [reason, setReason] = useState('');
  const ways = REFUND.filter((w) => rules.allows(w.value));
  const [method, setMethod] = useState(ways[0]?.value ?? 'store_credit');
  /** Once an answer is missing, only this exact request may be sent again. */
  const [frozen, setFrozen] = useState<{ key: string; body: unknown } | null>(null);
  const bill = { id: o.id, number: o.number, branchId: o.branchId, customerId: o.customerId, balanceMinor: 0, totalMinor: o.totalMinor, lines: o.lines.map((l) => ({ ...l, qtyMilli: l.fulfilledQtyMilli, serialNos: [] })) } as unknown as ReturnBill;
  const picked = returning(bill, qtys);
  const { lines, looked } = returnedLines(bill, qtys, states, rules);
  const valid = looked && picked.length > 0 && picked.every((p) => !p.bad) && reason.trim().length >= 3;
  const save = useWrite((r: { key: string; body: unknown }) => api.post<{ creditNotes: { number: string; totalMinor: number }[] }>(`/sales-orders/${o.id}/return`, r.body, { 'idempotency-key': r.key }), (r) => { toast(`Credit note ${r.creditNotes.map((n) => n.number).join(', ')} for ${money(r.creditNotes.reduce((a, n) => a + n.totalMinor, 0))}`); onClose(); });
  const submit = () => {
    const r = frozen ?? { key: Crypto.randomUUID(), body: { lines, refundMethod: method, reason: reason.trim() } };
    save.mutate(r, { onError: (e) => { if (e instanceof ApiError && e.uncertain) setFrozen(r); else setFrozen(null); } });
  };
  return (
    <BottomSheet open title={`Goods back from ${o.number}`} onClose={onClose} footer={<Button label={frozen ? 'Check and finish' : 'Take back'} disabled={!frozen && !valid} loading={save.isPending} onPress={submit} />}>
      <Txt v="small" c={color.ink3}>What is still owed on the bills goes down first. Only the rest is given back.</Txt>
      {frozen ? <Notice tone="warning">No clear reply came back, so this may already be saved. Checking again is safe: it is saved only once.</Notice> : save.isError ? <Notice tone="danger">{errorText(save.error)}</Notice> : null}
      <ReturnInputs v={bill} qtys={qtys} onChange={setQtys} locked={!!frozen} states={states} onState={setStates} each={rules.each} inspect={rules.inspect} />
      <FilterChips label="Give the rest back as" value={method} options={ways} onChange={(m) => !frozen && setMethod(m)} />
      <ReasonInput value={reason} onChange={setReason} reasons={rules.reasons} locked={!!frozen} />
    </BottomSheet>
  );
}
const st = StyleSheet.create({ pad: { paddingVertical: space.sm }, form: { padding: space.lg, gap: space.lg } });
