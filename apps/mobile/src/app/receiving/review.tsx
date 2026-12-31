import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/client';
import { useApi, useDebounced, useWrite } from '@/api/hooks';
import type { Page, PurchaseDoc } from '@/api/types';
import { againstOrder, chargesNoGst, estimate, isEmpty, isOpen, lineErrors, receiptBody, serverLineErrors, setPay, useDraft, type OpenDraft, type Pay } from '@/features/receiving/draft';
import { Estimate } from '@/features/receiving/Estimate';
import { LineSheet } from '@/features/receiving/LineSheet';
import { lookAlikes, SameDelivery, type SeparateFrom } from '@/features/receiving/SameDelivery';
import { showReceipt } from '@/features/receiving/saved';
import { confirmReceipt, submitReceipt, usePendingReceipt } from '@/features/receiving/submit';
import { CashQuestion, cashQuestion } from '@/features/sales/cash';
import { useShiftAt } from '@/features/sales/shift';
import { useWarehouses } from '@/features/stock';
import { date, isoDay, money, qty, toMinor } from '@/lib/format';
import { errorText, useCan, useGstScheme, useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel } from '@/ui/base';
import { DatePicker, FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { Toggle } from '@/ui/Toggle';
import { Unconfirmed } from '@/ui/Unconfirmed';
import { space } from '@/ui/theme';
import { LineRow } from './items';

const METHODS: { value: Pay['method']; label: string }[] = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank', label: 'Bank' }, { value: 'card', label: 'Card' }, { value: 'other', label: 'Other' }];

export default function ReviewReceipt() {
  const phase = usePendingReceipt((s) => s.phase);
  // Keep the form while its own request runs, so a refusal can be shown next to what was entered.
  const [own] = useState(phase === 'idle');
  const d = useDraft();
  if (phase === 'unconfirmed' || (phase === 'sending' && !own)) return <Unconfirmed use={usePendingReceipt} confirm={confirmReceipt} onDone={showReceipt} noun="receipt" again="Do not enter it again." />;
  if (!isOpen(d) || !d.lines.length) return <Screen><EmptyState title="No receipt is open" action={{ label: 'Receive goods', onPress: () => router.replace('/receiving') }} /></Screen>;
  return <Review d={d} />;
}

function Review({ d }: { d: OpenDraft }) {
  const can = useCan();
  const branches = useSession((s) => s.session?.branches ?? []);
  const places = useWarehouses().filter((w) => w.branchId === d.branchId);
  const drawer = useShiftAt(d.branchId) === 'open';
  const [shortInNote, setShortInNote] = useState(true);
  const [line, setLine] = useState<string | null>(null);
  const bill = useDebounced(d.billNo.trim());
  const twin = useApi<Page<PurchaseDoc>>('/purchases', { q: bill, supplierId: d.supplier.id, kind: 'receipt' }, { enabled: bill.length > 1 && can('purchasing.receipt.view') }).data?.items
    .find((r) => r.status !== 'void' && r.supplierInvoiceNo?.trim().toLowerCase() === d.billNo.trim().toLowerCase());
  type Said = { cash?: object; separateFrom?: SeparateFrom };
  const save = useWrite((v: { body: ReturnType<typeof receiptBody>; total: number; said: Said }) => submitReceipt({ ...v.body, separateFrom: v.said.separateFrom }, v.total), showReceipt);
  const said = save.variables?.said ?? {};
  const mayPay = can('purchasing.payment.create');
  const { over, short, extra } = againstOrder(d);
  const total = estimate(d.lines, chargesNoGst(d.supplier));
  const set = useDraft.setState;
  const noCreditTrade = useGstScheme() === 'no_credit' && !chargesNoGst(d.supplier);
  const paid = d.pay.on ? toMinor(d.pay.amount) : 0;
  const badPay = mayPay && d.pay.on && (!paid || (!!total && paid > total.totalMinor));
  const failure = save.error instanceof ApiError ? save.error : null;
  const fields = failure?.details?.fields ?? {};
  const refused = serverLineErrors(fields, d.lines);
  const ready = d.lines.some((l) => !isEmpty(l)) && d.lines.every((l) => !Object.keys(lineErrors(l)).length) && !over.size;
  const send = (now: Said = {}) => {
    const body = receiptBody(d, { prices: can('catalog.price.edit'), mayPay, drawer, shortInNote, noCreditTrade });
    save.mutate({ body: { ...body, ...(body.paid ? { paid: { ...body.paid, ...now.cash } } : {}) }, total: total?.totalMinor ?? 0, said: now });
  };
  const place = d.warehouseId ?? '';
  return (
    <Screen footer={<Button label={total ? `Save receipt, about ${money(total.totalMinor)}` : 'Save receipt'} disabled={!ready || badPay} loading={save.isPending} onPress={() => send()} />}>
      {save.isError && !cashQuestion(save.error) && !lookAlikes(save.error) ? <Notice tone="danger">{`${errorText(save.error)}${failure && !failure.uncertain && failure.code !== 'OFFLINE' ? ' Nothing was saved.' : ''}`}</Notice> : null}
      <SameDelivery error={save.error} named={said.separateFrom?.receiptIds ?? []} onSeparate={(separateFrom) => send({ ...said, separateFrom })} />
      <CashQuestion error={save.error} onAnswer={(cash) => send({ ...said, cash })} onDrop={() => { setPay({ on: false }); save.reset(); }} />
      <Panel title="Items">{d.lines.map((l, i) => <LineRow key={l.key} l={l} noGst={chargesNoGst(d.supplier)} first={!i} over={over.has(l.item.id)} extra={extra.has(l.item.id)} onPress={() => setLine(l.key)} />)}</Panel>
      {short.length ? (
        <Panel title="Still to come">
          {short.map((x, i) => <ListItem key={x.name + i} first={!i} title={x.name} value={qty(x.leftMilli, x.unit)} />)}
          <View style={s.pad}><Toggle label="Write this in the note" hint="The order stays open for the rest either way" value={shortInNote} onChange={setShortInNote} /></View>
        </Panel>
      ) : null}
      <Panel title="Supplier's bill"><View style={s.form}>
        <Field label="Supplier" value={d.supplier.name} />
        <TextInput label="Bill number (optional)" value={d.billNo} onChangeText={(billNo) => set({ billNo })} autoCapitalize="characters" autoCorrect={false} maxLength={40} error={fields.supplierInvoiceNo} />
        {twin ? <Notice tone="warning">{`${twin.number} of ${date(twin.date)} already has this bill number from this supplier, for ${money(twin.totalMinor)}. Check that these goods are not entered twice.`}</Notice> : null}
        <DatePicker label="Bill date" value={d.billDate} max={isoDay()} onChange={(billDate) => set({ billDate })} error={fields.supplierInvoiceDate} />
        {places.length > 1 ? <SelectField label="Put the goods in" value={place} onChange={(warehouseId) => set({ warehouseId })} placeholder="The branch's store" options={places.map((w) => ({ value: w.id, label: w.name }))} error={fields.warehouseId} /> : <Field label="Received at" value={places[0]?.name ?? branches.find((b) => b.id === d.branchId)?.name ?? '—'} />}
        <TextInput label="Note (optional)" hint="Damage, e-way bill, vehicle, who received it" value={d.note} onChangeText={(note) => set({ note })} maxLength={400} multiline error={fields.note} />
      </View></Panel>
      {noCreditTrade ? <Panel title="GST"><View style={s.form}><Toggle label="Only goods that I sell on as they are, at their own GST rate" hint="Then this GST is kept as credit. Leave it off for anything you use in your service, also in part." value={!!d.gstForResale} onChange={(gstForResale) => set({ gstForResale })} /></View></Panel> : null}
      <Estimate total={total} branchId={d.branchId} credit={noCreditTrade && !!d.gstForResale} />
      {mayPay ? (
        <Panel title="Payment"><View style={s.form}>
          <Toggle label="Paid at delivery" hint="Otherwise the bill is added to what you owe them" value={d.pay.on} onChange={(on) => setPay({ on, ...(on && !d.pay.amount && total ? { amount: String(total.totalMinor / 100) } : {}) })} />
          {d.pay.on ? (
            <>
              <TextInput label="Amount paid" prefix="₹" value={d.pay.amount} onChangeText={(amount) => setPay({ amount })} keyboardType="decimal-pad" error={fields['paid.amountMinor'] ?? (d.pay.amount && badPay ? 'Enter an amount up to the bill total' : undefined)} />
              <FilterChips label="Paid by" value={d.pay.method} options={METHODS} onChange={(method) => setPay({ method })} />
              {d.pay.method === 'cash' && drawer ? <FilterChips label="Cash taken from" value={d.pay.fromDrawer ? 'drawer' : 'elsewhere'} onChange={(v) => setPay({ fromDrawer: v === 'drawer' })} options={[{ value: 'drawer', label: 'My open drawer' }, { value: 'elsewhere', label: 'Somewhere else' }]} /> : null}
              <TextInput label="Reference (optional)" value={d.pay.reference} onChangeText={(reference) => setPay({ reference })} maxLength={80} />
            </>
          ) : null}
        </View></Panel>
      ) : null}
      {line ? <LineSheet key={line} lineKey={line} refused={refused[line]} onClose={() => { setLine(null); if (save.isError) save.reset(); }} onOpen={setLine} /> : null}
    </Screen>
  );
}
const s = StyleSheet.create({ form: { padding: space.lg, gap: space.lg }, pad: { paddingHorizontal: space.lg, paddingVertical: space.sm } });
