import { router } from 'expo-router';
import { Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addToCart, clearCart, lineKey, lineUnit, setLineDiscount, setQty, setSerials, useCart, type CartLine } from '@/features/sales/cart';
import { OffersToday } from '@/features/sales/offers';
import { ProductSearch, type Found } from '@/features/sales/ProductSearch';
import { SerialSheet } from '@/features/sales/SerialSheet';
import { usePending } from '@/features/sales/submit';
import { money, qty, toMilli, toMinor } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, IconButton, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { NeedBranch, useBranch } from '@/ui/BranchPicker';
import { TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { BottomSheet, ConfirmationDialog, toast } from '@/ui/sheet';
import { useSidePadding } from '@/ui/sides';
import { EmptyState, PermissionDeniedState } from '@/ui/states';
import { color, space } from '@/ui/theme';

export default function Pos() {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const branch = useBranch();
  const { lines } = useCart();
  const pending = usePending((s) => s.pending);
  const { bottom } = useSafeAreaInsets();
  const edges = useSidePadding();
  const sides = useSidePadding(space.lg);
  const [serialFor, setSerialFor] = useState<Found['product'] | CartLine['product'] | null>(null);
  const [weigh, setWeigh] = useState<Found['product'] | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  if (!can('pos.sale.create')) return <Screen><PermissionDeniedState /></Screen>;
  if (pending) return <Screen><Notice tone="danger">The previous sale of {money(pending.totalMinor)} is not confirmed yet. Confirm it before starting another, so nothing is billed twice.</Notice><Button label="Check that sale" onPress={() => router.replace('/pos/checkout')} /></Screen>;
  if (!branchId) return <Screen><NeedBranch what="A sale is billed from one branch, which sets its stock and invoice number." /></Screen>;

  const pick = ({ product: p, qtyMilli, serialNo, unitId }: Found): string | null => {
    if (p.tracking === 'serial' && !serialNo) { setSerialFor(p); return 'Choose the serial number after closing the scanner'; }
    if (p.isWeighed && !qtyMilli) { setWeigh(p); return 'Enter the weight after closing the scanner'; }
    addToCart(p, { qtyMilli, serialNo, unitId });
    const pack = p.packs?.find((x) => x.id === unitId);
    toast(`${pack ? `One ${pack.name} of ${p.name}` : p.name} added`);
    return null;
  };
  const count = lines.reduce((n, l) => n + (l.product.isWeighed ? 1 : l.qtyMilli / 1000), 0);
  const chosen = serialFor ? lines.find((l) => l.product.id === serialFor.id)?.serialNos ?? [] : [];

  return (
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 96 : 0}>
      <View style={[s.where, sides]}><Txt v="small" c={color.ink3} style={s.flex}>Billing from {branch.name}</Txt><OffersToday branchId={branchId} /></View>
      <View style={[s.flex, edges]}><ProductSearch sellable price onPick={pick} /></View>
      {lines.length ? (
        <View style={[s.bar, sides, { paddingBottom: bottom + space.md }]}>
          <Button kind="secondary" label={`Cart, ${count.toLocaleString('en-IN')} ${count === 1 ? 'item' : 'items'}`} onPress={() => setCartOpen(true)} style={s.flex} />
          <Button label="Checkout" onPress={() => router.push('/pos/checkout')} style={s.flex} />
        </View>
      ) : null}
      <CartSheet open={cartOpen} onClose={() => setCartOpen(false)} onSerials={(p) => { setCartOpen(false); setSerialFor(p); }} />
      {serialFor ? <SerialSheet product={serialFor} chosen={chosen} onClose={() => setSerialFor(null)} onSave={(n) => {
        if (chosen.length) setSerials(serialFor.id, n);
        else n.forEach((serialNo) => addToCart(serialFor as Found['product'], { serialNo }));
        setSerialFor(null);
      }} /> : null}
      {weigh ? <QtySheet title={weigh.name} unit={weigh.unit} onClose={() => setWeigh(null)} onSave={(q) => { addToCart(weigh, { qtyMilli: q }); setWeigh(null); }} /> : null}
    </KeyboardAvoidingView>
  );
}

function QtySheet({ title, unit, initial, onClose, onSave }: { title: string; unit: string; initial?: number; onClose: () => void; onSave: (milli: number) => void }) {
  const [v, setV] = useState(initial ? String(initial / 1000) : '');
  const milli = toMilli(v);
  return (
    <BottomSheet open title={title} onClose={onClose} footer={<Button label="Set quantity" disabled={!milli} onPress={() => milli && onSave(milli)} />}>
      <TextInput label={`Quantity in ${unit}`} value={v} onChangeText={setV} keyboardType="decimal-pad" autoFocus error={v && !milli ? 'Enter a number above zero, with up to 3 decimals' : undefined} />
    </BottomSheet>
  );
}

function CartSheet({ open, onClose, onSerials }: { open: boolean; onClose: () => void; onSerials: (p: CartLine['product']) => void }) {
  const lines = useCart((s) => s.lines);
  const [edit, setEdit] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const line = lines.find((l) => lineKey(l) === edit);
  return (
    <BottomSheet open={open} title="Cart" onClose={onClose} footer={<Button label="Checkout" disabled={!lines.length} onPress={() => { onClose(); router.push('/pos/checkout'); }} />}>
      {lines.length ? <Panel>{lines.map((l, i) => <CartRow key={lineKey(l)} line={l} first={!i} onEdit={() => (l.product.tracking === 'serial' ? onSerials(l.product) : setEdit(lineKey(l)))} />)}</Panel> : <EmptyState title="The cart is empty" body="Search or scan an item to add it." />}
      {lines.length ? <Button kind="quiet" label="Empty the cart" onPress={() => setClearing(true)} /> : null}
      {line ? <LineSheet key={lineKey(line)} line={line} onClose={() => setEdit(null)} /> : null}
      <ConfirmationDialog open={clearing} title="Empty the cart?" body="All items are removed. Nothing has been billed." confirm="Empty cart" danger onClose={() => setClearing(false)} onConfirm={() => { clearCart(); setClearing(false); onClose(); }} />
    </BottomSheet>
  );
}

function CartRow({ line: l, first, onEdit }: { line: CartLine; first: boolean; onEdit: () => void }) {
  const stepper = l.product.tracking !== 'serial' && !l.product.isWeighed;
  return (
    <View style={[s.row, !first && s.divider]}>
      <Pressable style={s.flex} onPress={onEdit} accessibilityRole="button" accessibilityLabel={`${l.product.name}, ${qty(l.qtyMilli, lineUnit(l))}. Edit`}>
        <Txt v="label" numberOfLines={2}>{l.product.name}</Txt>
        <Txt v="small" c={color.ink3} numberOfLines={2}>{l.serialNos.length ? l.serialNos.join(', ') : `${money(l.product.salePriceMinor)} ${l.pack ? `a ${l.pack.name} of ${qty(l.pack.sizeMilli, l.product.unit)}` : 'each'}`}{l.discountMinor ? ` · ${money(l.discountMinor)} off` : ''}</Txt>
      </Pressable>
      {stepper ? (
        <View style={s.stepper}>
          <IconButton icon={Minus} label={`One less ${l.product.name}`} onPress={() => setQty(lineKey(l), l.qtyMilli - 1000)} />
          <Txt v="label" style={s.qty}>{qty(l.qtyMilli)}</Txt>
          <IconButton icon={Plus} label={`One more ${l.product.name}`} onPress={() => setQty(lineKey(l), l.qtyMilli + 1000)} />
        </View>
      ) : <TextLink label={qty(l.qtyMilli, lineUnit(l))} onPress={onEdit} />}
    </View>
  );
}

function LineSheet({ line, onClose }: { line: CartLine; onClose: () => void }) {
  const [q, setQ] = useState(String(line.qtyMilli / 1000));
  const [d, setD] = useState(line.discountMinor ? String(line.discountMinor / 100) : '');
  const milli = toMilli(q);
  const off = d ? toMinor(d) : 0;
  const id = lineKey(line);
  return (
    <BottomSheet open title={line.product.name} onClose={onClose} footer={<View style={s.actions}><Button kind="secondary" label="Remove" style={s.flex} onPress={() => { setQty(id, 0); onClose(); }} /><Button label="Update" style={s.flex} disabled={!milli || off === null} onPress={() => { if (milli && off !== null) { setQty(id, milli); setLineDiscount(id, off); onClose(); } }} /></View>}>
      <TextInput label={`Quantity in ${lineUnit(line)}`} value={q} onChangeText={setQ} keyboardType="decimal-pad" error={milli ? undefined : 'Enter a number above zero, with up to 3 decimals'} />
      <TextInput label="Discount on this line (optional)" prefix="₹" value={d} onChangeText={setD} keyboardType="decimal-pad" error={off === null ? 'Enter an amount such as 50 or 49.50' : undefined} hint="Larger discounts may need approval. The server checks the limit." />
    </BottomSheet>
  );
}
const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.canvas }, flex: { flex: 1 }, where: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.md },
  bar: { flexDirection: 'row', gap: space.md, paddingTop: space.md, backgroundColor: color.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.lineStrong },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.sm, minHeight: 64 }, divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.lineStrong },
  stepper: { flexDirection: 'row', alignItems: 'center' }, qty: { minWidth: 28, textAlign: 'center' }, actions: { flexDirection: 'row', gap: space.md },
});
