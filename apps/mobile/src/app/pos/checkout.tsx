import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useDebounced, useScope, useWrite } from '@/api/hooks';
import type { Invoice, OfferGiven } from '@/api/types';
import { lineKey, lineUnit, needsPrescription, pricedBody, saleBody, useCart, type PayInput } from '@/features/sales/cart';
import { CustomerSheet } from '@/features/sales/CustomerSheet';
import { OffersGiven } from '@/features/sales/offers';
import { confirmPending, submitSale, usePending } from '@/features/sales/submit';
import { dateTime, money, qty, toMinor } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, Txt } from '@/ui/base';
import { useBranch } from '@/ui/BranchPicker';
import { FilterChips, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

export interface Preview { subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; roundOffMinor: number; totalMinor: number; offers?: OfferGiven[]; lines: { productId: string; unitPriceMinor: number; offerDiscountMinor?: number }[] }
type Method = PayInput['method'];
const METHODS: { value: Method; label: string }[] = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank' }, { value: 'credit', label: 'Pay later' }];
const done = (inv: Invoice) => { router.dismissTo('/'); router.push({ pathname: '/sales/[id]', params: { id: inv.id, fresh: '1' } }); };

export default function Checkout() {
  const phase = usePending((s) => s.phase);
  // Keep the form in place while its own request runs, so a refusal can be shown next to what was entered.
  const [own] = useState(phase === 'idle');
  const lines = useCart((s) => s.lines);
  const branch = useBranch();
  if (phase === 'unconfirmed' || (phase === 'sending' && !own)) return <Unconfirmed />;
  if (!lines.length || !branch.id) return <Screen><EmptyState title="The cart is empty" body="Add items first." action={{ label: 'Add items', onPress: () => router.replace('/pos') }} /></Screen>;
  return <Pay branchId={branch.id} branchName={branch.name} />;
}

/** The server never answered, or the app closed mid-way. The only action is to ask again with the same key. */
function Unconfirmed() {
  const { pending, phase } = usePending();
  const again = useWrite(confirmPending, done);
  if (!pending) return null;
  const sending = phase === 'sending';
  return (
    <Screen footer={sending ? undefined : <Button label="Check and finish this sale" loading={again.isPending} onPress={() => again.mutate()} />}>
      {sending ? <><Skeleton rows={1} /><Txt accessibilityLiveRegion="polite" style={s.center}>Saving the sale. Keep the app open.</Txt></> : (
        <>
          <Notice tone="warning">No clear reply came back for this sale, so it may or may not be saved. Do not bill it again. Checking is safe: the sale is saved once, however often you check.</Notice>
          <Panel><View style={s.pad}><Field label="Amount" value={money(pending.totalMinor)} strong /><Field label="Items" value={String(pending.body.lines.length)} /><Field label="Sent" value={dateTime(pending.at)} /></View></Panel>
          {again.isError ? <Notice tone="danger">{errorText(again.error)}</Notice> : null}
        </>
      )}
    </Screen>
  );
}

function Pay({ branchId, branchName }: { branchId: string; branchName: string }) {
  const cart = useCart();
  const can = useCan();
  const { key } = useScope();
  const [who, setWho] = useState(false);
  const [method, setMethod] = useState<Method>('cash');
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [discount, setDiscount] = useState(cart.billDiscountMinor ? String(cart.billDiscountMinor / 100) : '');
  const off = discount ? toMinor(discount) : 0;
  const body = pricedBody({ ...cart, billDiscountMinor: off ?? 0 }, branchId);
  const settled = useDebounced(JSON.stringify(body), 350);
  const price = useQuery({ queryKey: [...key, '/sales/preview', settled], queryFn: () => api.post<Preview>('/sales/preview', JSON.parse(settled)), staleTime: 0, retry: false });
  const sale = useWrite((v: { body: ReturnType<typeof saleBody>; total: number }) => submitSale(v.body, v.total), done);
  // Charge only a total the server gave for exactly this cart.
  const quote = settled === JSON.stringify(body) && off !== null && !price.isFetching ? price.data : undefined;
  const cash = tendered ? toMinor(tendered) : null;
  const short = method === 'cash' && !!tendered && (cash === null || (!!quote && cash < quote.totalMinor));
  const rx = needsPrescription(cart.lines);
  const rxMissing = rx && !(cart.prescription.doctorName.trim() && cart.prescription.rxNo.trim());
  const options = METHODS.filter((m) => m.value !== 'credit' || cart.customer);
  const setRx = (p: Partial<typeof cart.prescription>) => useCart.setState((x) => ({ prescription: { ...x.prescription, ...p } }));
  const pay = () => {
    if (!quote) return;
    const full = { ...cart, billDiscountMinor: off ?? 0 };
    sale.mutate({ body: saleBody(full, branchId, quote.totalMinor, { method, tenderedMinor: cash ?? undefined, reference: reference.trim() || undefined }), total: quote.totalMinor });
  };
  const failure = sale.error instanceof ApiError ? sale.error : null;
  return (
    <Screen footer={<Button label={quote ? `${method === 'credit' ? 'Bill' : 'Take'} ${money(quote.totalMinor)}` : 'Working out the total'} disabled={!quote || short || rxMissing} loading={sale.isPending} onPress={pay} />}>
      {failure ? <Notice tone="danger">{failure.details?.totalChanged ? 'A price or offer has changed. Check the new total below.' : failure.message}{failure.code === 'OFFLINE' ? '' : ' Nothing was billed.'}</Notice> : null}
      <Panel title="Customer">
        <ListItem first title={cart.customer?.name ?? 'Walk-in customer'} sub={cart.customer?.phone ?? (can('crm.customer.view') ? 'Tap to choose a customer' : null)} chevron={can('crm.customer.view')} onPress={can('crm.customer.view') ? () => setWho(true) : undefined} />
      </Panel>
      <Panel title="Items">
        {cart.lines.map((l, i) => {
          const unit = quote?.lines[i]?.unitPriceMinor;
          const offer = quote?.lines[i]?.offerDiscountMinor;
          return <ListItem key={lineKey(l)} first={!i} title={l.product.name} sub={l.serialNos.length ? l.serialNos.join(', ') : null} meta={[l.discountMinor ? `${money(l.discountMinor)} off` : '', offer ? `Offer: ${money(offer)} off` : ''].filter(Boolean).join(' · ') || null} value={qty(l.qtyMilli, lineUnit(l))} badge={unit !== undefined ? <Txt v="small" c={color.ink3}>{money(unit)} each</Txt> : undefined} />;
        })}
      </Panel>
      {rx ? (
        <Panel title="Prescription"><View style={s.form}>
          <Txt v="small" c={color.ink3}>A medicine in this sale needs a prescription record.</Txt>
          <TextInput label="Doctor" value={cart.prescription.doctorName} onChangeText={(v) => setRx({ doctorName: v })} maxLength={120} />
          <TextInput label="Prescription number" value={cart.prescription.rxNo} onChangeText={(v) => setRx({ rxNo: v })} maxLength={60} />
          <TextInput label="Patient (optional)" value={cart.prescription.patientName} onChangeText={(v) => setRx({ patientName: v })} maxLength={120} />
        </View></Panel>
      ) : null}
      <TextInput label="Discount on the bill (optional)" prefix="₹" value={discount} onChangeText={(v) => { setDiscount(v); useCart.setState({ billDiscountMinor: toMinor(v) ?? 0 }); }} keyboardType="decimal-pad" error={off === null ? 'Enter an amount such as 50 or 49.50' : undefined} />
      <View style={s.group}>
        <Txt v="heading">Payment</Txt>
        <FilterChips label="Payment method" value={method} options={options} onChange={setMethod} />
        {method === 'cash' ? <TextInput label="Cash received (optional)" prefix="₹" value={tendered} onChangeText={setTendered} keyboardType="decimal-pad" error={short ? 'Less than the total' : undefined} hint={quote && cash !== null && cash >= quote.totalMinor ? `Give back ${money(cash - quote.totalMinor)}` : undefined} />
          : method === 'credit' ? <Txt v="small" c={color.ink3}>The full amount is added to what {cart.customer?.name} owes. Their credit limit applies.</Txt>
          : <TextInput label="Reference (optional)" value={reference} onChangeText={setReference} maxLength={80} hint="Confirm that the money arrived before you continue. The app records the payment; it does not collect it." />}
      </View>
      {price.isError ? <ErrorState error={price.error} onRetry={() => void price.refetch()} /> : quote ? <><OffersGiven offers={quote.offers} /><Totals q={quote} /></> : off !== null ? <Skeleton rows={2} /> : null}
      <Txt v="small" c={color.ink3} style={s.center}>Billing from {branchName}</Txt>
      <CustomerSheet open={who} onClose={() => setWho(false)} onPick={(customer) => { useCart.setState({ customer }); if (!customer && method === 'credit') setMethod('cash'); setWho(false); }} />
    </Screen>
  );
}

export function Totals({ q }: { q: Omit<Preview, 'lines' | 'offers'> }) {
  const rows: [string, number][] = [['Subtotal', q.subtotalMinor], ['Discount', -q.discountMinor], ['Taxable value', q.taxableMinor], ['CGST', q.cgstMinor], ['SGST', q.sgstMinor], ['IGST', q.igstMinor], ['Cess', q.cessMinor], ['Round-off', q.roundOffMinor]];
  return <Panel><View style={s.pad}>{rows.filter(([l, v]) => v !== 0 || l === 'Subtotal').map(([l, v]) => <Field key={l} label={l} value={money(v)} />)}<Field label="Total" value={money(q.totalMinor)} strong /></View></Panel>;
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm }, form: { padding: space.lg, gap: space.md }, group: { gap: space.md }, center: { textAlign: 'center' } });
