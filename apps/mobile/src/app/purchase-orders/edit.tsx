import { router, Stack } from 'expo-router';
import { Plus, ScanLine } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { Product, PurchaseDoc } from '@/api/types';
import { clearOrder, orderBody, orderItem, orderLineErrors, orderTotal, setOrder, setOrderSizes, useOrder, type OLine, type Order, type OrderDraft } from '@/features/orders/draft';
import { OrderLineSheet } from '@/features/orders/OrderLineSheet';
import { confirmOrder, submitOrder, usePendingOrder } from '@/features/orders/submit';
import { chargesNoGst, enteredSizes, lineFields, packOf, unitOf } from '@/features/receiving/draft';
import { Estimate } from '@/features/receiving/Estimate';
import { SupplierSheet } from '@/features/receiving/SupplierSheet';
import { lookup, ProductSearch, SizeSheet, type Found, type Many } from '@/features/sales/ProductSearch';
import { isDesign } from '@/features/trade';
import { useWarehouses } from '@/features/stock';
import { isoDay, money, qty, toMilli } from '@/lib/format';
import { errorText, useCan, useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, TextLink } from '@/ui/base';
import { NeedBranch } from '@/ui/BranchPicker';
import { DatePicker, SelectField, TextInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { Screen } from '@/ui/screen';
import { BottomSheet, ConfirmationDialog, toast } from '@/ui/sheet';
import { EmptyState, PermissionDeniedState } from '@/ui/states';
import { Unconfirmed } from '@/ui/Unconfirmed';
import { space } from '@/ui/theme';

function showOrder(o: PurchaseDoc) {
  toast(`${o.number} ${o.status === 'draft' ? 'saved as a draft' : o.status === 'pending_approval' ? 'sent for approval' : 'saved'}`);
  router.dismissTo('/purchase-orders');
  router.push({ pathname: '/purchase-orders/[id]', params: { id: o.id } });
}

/** Writes a new order, or changes one that is not approved yet. */
export default function OrderForm() {
  const can = useCan();
  const phase = usePendingOrder((s) => s.phase);
  // Keep the form while its own request runs, so a refusal can be shown next to what was entered.
  const [own] = useState(phase === 'idle');
  const chosen = useSession((s) => s.branchId);
  const d = useOrder();
  const branchId = d.branchId ?? chosen;
  // The order stays with the branch it was started for, whatever is looked at in between.
  useEffect(() => { if (!d.branchId && chosen) useOrder.setState({ branchId: chosen }); }, [d.branchId, chosen]);
  if (phase === 'unconfirmed' || (phase === 'sending' && !own)) return <Unconfirmed use={usePendingOrder} confirm={confirmOrder} onDone={showOrder} noun="order" again="Do not enter it again." />;
  if (!can(d.edit ? 'purchasing.order.edit' : 'purchasing.order.create')) return <Screen><PermissionDeniedState /></Screen>;
  if (!branchId) return <Screen><NeedBranch what="An order is delivered to one branch." /></Screen>;
  return <Form d={d} branchId={branchId} />;
}

function Form({ d, branchId }: { d: OrderDraft; branchId: string }) {
  const { edit, supplier } = d;
  const branches = useSession((s) => s.session?.branches ?? []);
  const places = useWarehouses().filter((w) => w.branchId === branchId);
  const saved = useApi<Order>(`/purchase-orders/${edit?.id}`, undefined, { enabled: !!edit });
  // Newer than what was opened: someone else changed or approved it, or a save without a reply went through.
  const newer = (o?: Order) => !!edit && !!o && (o.updatedAt ?? '') > (edit.updatedAt ?? '');
  const moved = newer(saved.data);
  const [sheet, setSheet] = useState<'supplier' | 'scan' | 'search' | 'discard' | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const total = orderTotal(d.lines, chargesNoGst(supplier));
  const bad = d.lines.find((l) => Object.keys(orderLineErrors(l)).length);
  const save = useWrite(async (submit: boolean) => {
    const body = orderBody(d, supplier?.id ?? '', branchId, submit);
    if (!edit) return submitOrder(body, total?.totalMinor ?? 0);
    // A change replaces the whole order and the server does not compare, so look once more just before.
    const { data } = await saved.refetch({ throwOnError: true });
    if (newer(data)) throw new ApiError(409, 'CONFLICT', `${edit.number} changed meanwhile.`);
    return api.patch<PurchaseDoc>(`/purchase-orders/${edit.id}`, body);
  }, (o) => { if (edit) clearOrder(); showOrder(o); });
  const failure = save.error instanceof ApiError ? save.error : null;
  const fields = failure?.details?.fields ?? {};
  const refused = lineFields(fields, d.lines);
  const set = (x: Partial<OrderDraft>) => { setOrder(x); if (save.isError) save.reset(); };
  const [style, setStyle] = useState<Product | null>(null);
  const many: Many = { start: enteredSizes(d.lines), action: 'Put on the order', onDone: (picks) => { setOrderSizes(picks); if (save.isError) save.reset(); setSheet(null); } };
  const add = (f: Found, close: boolean) => {
    if (isDesign(f.product)) { setSheet(null); setStyle(f.product); return null; }
    const r = orderItem(f.product, f.unitId);
    if (typeof r === 'string') return r;
    if (!close) return r.text;
    setSheet(null);
    setLine(r.key);
    return null;
  };
  const off = !supplier || !d.lines.length || moved || save.isPending;
  return (
    <>
      <Stack.Screen options={{ title: edit ? `Change ${edit.number}` : 'New order' }} />
      <Screen footer={bad ? <Button label="Complete the items" onPress={() => setLine(bad.key)} /> : (
        <View style={s.row}>
          <Button kind="secondary" label="Save draft" style={s.flex} disabled={off} loading={save.isPending && save.variables === false} onPress={() => save.mutate(false)} />
          <Button label="Send for approval" style={s.flex} disabled={off} loading={save.isPending && save.variables === true} onPress={() => save.mutate(true)} />
        </View>
      )}>
        {save.isError ? <Notice tone="danger">{failure?.uncertain ? writeError(failure) : `${errorText(save.error)}${failure && failure.code !== 'OFFLINE' ? ' Nothing was saved.' : ''}`}</Notice> : null}
        {edit && moved ? <Notice tone="warning">{`${edit.number} was saved or approved since you opened it. Discard these changes, look at it as it is now, and change it again if you need to.`}</Notice> : edit?.status === 'pending_approval' ? <Notice>This order is waiting for approval. Once you change it, it has to be approved as it is then.</Notice> : null}
        <Panel><ListItem first title={supplier?.name ?? 'Choose the supplier'} sub={supplier ? 'Supplier' : 'Who you order from'} chevron onPress={() => setSheet('supplier')} /></Panel>
        {fields.supplierId ? <Notice tone="danger">{fields.supplierId}</Notice> : null}
        <View style={s.row}>
          <Button icon={ScanLine} label="Scan items" style={s.flex} onPress={() => setSheet('scan')} />
          <Button kind="secondary" icon={Plus} label="Find item" style={s.flex} onPress={() => { setProblem(null); setSheet('search'); }} />
        </View>
        {d.lines.length ? <Panel title={`Items (${d.lines.length})`}>{d.lines.map((l, i) => <OrderRow key={l.key} l={l} noGst={chargesNoGst(supplier)} first={!i} refused={refused[l.key]} onPress={() => setLine(l.key)} />)}</Panel>
          : <EmptyState title="Nothing on the order yet" body="Scan each item, or search for it. Every scan counts one." />}
        {fields.lines ? <Notice tone="danger">{fields.lines}</Notice> : null}
        <Panel title="Delivery"><View style={s.form}>
          {places.length > 1 ? <SelectField label="Deliver to" value={d.warehouseId} onChange={(warehouseId) => set({ warehouseId })} placeholder="The branch's store" options={places.map((w) => ({ value: w.id, label: w.name }))} error={fields.warehouseId ?? fields.branchId} /> : <Field label="Deliver to" value={places[0]?.name ?? branches.find((b) => b.id === branchId)?.name ?? '—'} />}
          <DatePicker label="Expected by (optional)" value={d.expected} min={isoDay()} onChange={(expected) => set({ expected })} error={fields.expectedDate} />
          {d.expected ? <TextLink label="Leave the date open" onPress={() => set({ expected: '' })} /> : null}
          <TextInput label="Note to the supplier (optional)" value={d.note} onChangeText={(note) => set({ note })} maxLength={500} multiline error={fields.note} />
        </View></Panel>
        <Estimate total={total} branchId={branchId} />
        {d.changed || moved ? <View style={s.center}><TextLink label={edit ? 'Discard these changes' : 'Discard this order'} onPress={() => setSheet('discard')} /></View> : null}
      </Screen>
      <SupplierSheet open={sheet === 'supplier'} onClose={() => setSheet(null)} onPick={(x) => { set({ supplier: x }); setSheet(null); }} />
      <Scanner open={sheet === 'scan'} keepOpen title="Scan items" onClose={() => setSheet(null)} onCode={async (c) => add(await lookup(c), false)} />
      <BottomSheet open={sheet === 'search'} title="Find item" scroll={false} onClose={() => setSheet(null)}>
        {problem ? <View style={s.pad}><Notice tone="danger">{problem}</Notice></View> : null}
        <ProductSearch price={false} many={many} onPick={(f) => { const r = add(f, true); setProblem(r); return r; }} />
      </BottomSheet>
      {style ? <SizeSheet product={style} many={many} onClose={() => setStyle(null)} onPick={(product) => { add({ product }, true); }} /> : null}
      {line ? <OrderLineSheet key={line} lineKey={line} refused={refused[line]} onClose={() => { setLine(null); if (save.isError) save.reset(); }} /> : null}
      <ConfirmationDialog open={sheet === 'discard'} danger title={edit ? 'Discard these changes?' : 'Discard this order?'} body={edit ? `${edit.number} stays as it was saved.` : 'What you entered is removed from this phone. Nothing has been saved.'} confirm="Discard" onClose={() => setSheet(null)} onConfirm={() => { setSheet(null); router.back(); clearOrder(); }} />
    </>
  );
}

function OrderRow({ l, noGst, first, refused, onPress }: { l: OLine; noGst: boolean; first: boolean; refused?: Record<string, string>; onPress: () => void }) {
  const wrong = Object.values({ ...refused, ...orderLineErrors(l) })[0];
  const pack = packOf(l);
  const est = orderTotal([l], noGst, { roundToRupee: false })?.lines[0]?.totalMinor;
  const units = pack ? `, ${qty(((toMilli(l.qty) ?? 0) * pack.sizeMilli) / 1000, l.item.unit)}` : '';
  return <ListItem first={first} title={l.item.name} sub={`${l.qty || '0'} ${unitOf(l)}${units}${l.rate ? ` at ₹${l.rate}` : ''}${l.discount.trim() ? `, ${l.discount}% off` : ''}`} value={est === undefined ? undefined : money(est)} badge={wrong ? <StatusBadge label={wrong} tone="warning" /> : undefined} chevron onPress={onPress} />;
}
const s = StyleSheet.create({ row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, form: { padding: space.lg, gap: space.lg }, center: { alignItems: 'center' }, pad: { padding: space.lg, paddingBottom: 0 } });
