import { GST_SLABS } from '@godevsflow/shared/billing';
import { ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { percent, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { DatePicker, FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';
import { addBatch, addSerial, choosePack, expiryFrom, lineErrors, packOf, removeLine, setLine, unitOf, unitsOf, useDraft, type RLine } from './draft';

const LOOSE = 'loose';
/** Everything about one item received. Changes are kept as they are typed. */
export function LineSheet({ lineKey, refused = {}, onClose, onOpen }: { lineKey: string; refused?: Record<string, string>; onClose: () => void; onOpen: (key: string) => void }) {
  const l = useDraft((d) => d.lines.find((x) => x.key === lineKey));
  const order = useDraft((d) => d.order);
  const [tried, setTried] = useState(false);
  if (!l) return null;
  const mine = lineErrors(l);
  const e = { ...refused, ...(tried ? mine : {}) };
  const set = (x: Partial<RLine>) => setLine(l.key, x);
  const done = () => { setTried(true); if (!Object.keys(mine).length) onClose(); };
  const asked = order?.lines.find((o) => o.productId === l.item.id);
  const { unit, tracking } = l.item;
  return (
    <BottomSheet open title={l.item.name} onClose={onClose} footer={<Button label="Done" onPress={done} />}>
      {asked ? <Notice>{`Ordered ${qty(asked.orderedMilli, unit)}. ${asked.beforeMilli ? `${qty(asked.beforeMilli)} came before. ` : ''}${qty(Math.max(0, asked.orderedMilli - asked.beforeMilli), unit)} still to come.`}</Notice> : order ? <Notice tone="warning">This item is not on the order. It is added to the receipt as an extra.</Notice> : null}
      {tracking !== 'serial' && l.item.packs.length ? <FilterChips label="Counted in" value={l.packId ?? LOOSE} onChange={(v: string) => choosePack(l, v === LOOSE ? null : v)} options={[{ value: LOOSE, label: unit }, ...l.item.packs.map((p) => ({ value: p.id, label: `${p.name} of ${qty(p.sizeMilli)}` }))]} /> : null}
      {tracking === 'serial' ? <Serials l={l} error={e.serialNos} /> : (
        <TextInput label={`How many ${unitOf(l)} came`} value={l.qty} onChangeText={(v) => set({ qty: v })} keyboardType="decimal-pad" selectTextOnFocus error={e.qtyMilli} hint={packOf(l) && unitsOf(l) ? `${qty(unitsOf(l), unit)} into stock` : undefined} />
      )}
      {tracking === 'batch' ? (
        <>
          <TextInput label="Batch number" value={l.batchNo} onChangeText={(v) => set({ batchNo: v })} autoCapitalize="characters" autoCorrect={false} maxLength={40} error={e.batchNo} />
          <DatePicker label="Packed on (optional)" value={l.packed ?? ''} onChange={(packed) => set({ packed, ...(l.expiry ? {} : { expiry: expiryFrom(packed, l.item.shelfLifeDays) }) })} error={e.packedDate} />
          <DatePicker label={l.item.kind === 'medicine' ? 'Expiry date' : 'Expiry date (optional)'} value={l.expiry} onChange={(v) => set({ expiry: v })} error={e.expiryDate} />
          {l.item.kind === 'medicine' ? null : <DatePicker label="Best before (optional)" value={l.bestBefore ?? ''} onChange={(bestBefore) => set({ bestBefore })} error={e.bestBeforeDate} />}
        </>
      ) : null}
      <TextInput label={`Rate per ${unitOf(l)}, before GST`} prefix="₹" value={l.rate} onChangeText={(v) => set({ rate: v })} keyboardType="decimal-pad" selectTextOnFocus error={e.unitPriceMinor} />
      <Refused l={l} e={e} set={set} />
      <More l={l} e={e} set={set} />
      <View style={s.links}>
        {tracking === 'batch' ? <TextLink label="Add another batch of this item" onPress={() => { setTried(true); if (!Object.keys(mine).length) onOpen(addBatch(l)); }} /> : null}
        <TextLink label={asked ? 'This did not come' : 'Remove this item'} onPress={() => { removeLine(l.key); onClose(); toast(`${l.item.name} left out`); }} />
      </View>
    </BottomSheet>
  );
}

/** Damaged, short-dated or wrong goods that go straight back with the driver. */
function Refused({ l, e, set }: { l: RLine; e: Record<string, string>; set: (x: Partial<RLine>) => void }) {
  const [open, setOpen] = useState(!!l.refused);
  if (!open && !e.rejectedQtyMilli && !e.rejectReason) return <TextLink label="Some of it was not accepted" onPress={() => setOpen(true)} />;
  return (
    <>
      <TextInput label={`Not accepted, in ${unitOf(l)}`} hint="Not in the quantity above. It is not added to stock and stays open on the order" value={l.refused ?? ''} onChangeText={(refused) => set({ refused })} keyboardType="decimal-pad" error={e.rejectedQtyMilli} />
      <TextInput label="Why" placeholder="Damaged, wrong size, short date" value={l.refusedWhy ?? ''} onChangeText={(refusedWhy) => set({ refusedWhy })} maxLength={200} error={e.rejectReason} />
    </>
  );
}

function More({ l, e, set }: { l: RLine; e: Record<string, string>; set: (x: Partial<RLine>) => void }) {
  const prices = useCan()('catalog.price.edit') && l.item.tracking === 'batch';
  const [open, setOpen] = useState(!!(l.free || l.discount || l.mrp || l.price));
  if (!open && !['freeQtyMilli', 'discountRate', 'mrpMinor', 'salePriceMinor'].some((k) => e[k])) return <TextLink label={`Free goods, discount, GST ${percent(l.taxRate)}`} onPress={() => setOpen(true)} />;
  return (
    <>
      <TextInput label={l.item.tracking === 'serial' ? 'How many of these were free (optional)' : `Free ${unitOf(l)} (optional)`} value={l.free} onChangeText={(free) => set({ free })} keyboardType="decimal-pad" error={e.freeQtyMilli} />
      <TextInput label="Discount % (optional)" value={l.discount} onChangeText={(discount) => set({ discount })} keyboardType="decimal-pad" error={e.discountRate} />
      <SelectField label="GST rate" value={String(l.taxRate)} onChange={(v) => set({ taxRate: Number(v) })} options={[...new Set([...GST_SLABS, l.taxRate])].sort((a, b) => a - b).map((r) => ({ value: String(r), label: percent(r) }))} error={e.taxRate} />
      {prices ? (
        <>
          <TextInput label={`New MRP per ${l.item.unit} (optional)`} prefix="₹" value={l.mrp} onChangeText={(mrp) => set({ mrp })} keyboardType="decimal-pad" error={e.mrpMinor} hint="Left empty, the MRP stays as it is" />
          <TextInput label={`New selling price per ${l.item.unit} (optional)`} prefix="₹" value={l.price} onChangeText={(price) => set({ price })} keyboardType="decimal-pad" error={e.salePriceMinor} />
        </>
      ) : null}
    </>
  );
}

function Serials({ l, error }: { l: RLine; error?: string }) {
  const [scan, setScan] = useState(false);
  const [typed, setTyped] = useState('');
  const add = (v: string) => { const said = addSerial(l.key, v); setTyped(''); return said; };
  return (
    <>
      <Button icon={ScanLine} label={l.serials.length ? 'Scan more units' : 'Scan each unit'} onPress={() => setScan(true)} />
      <TextInput label="Or type a serial or IMEI number" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} maxLength={40} returnKeyType="done" submitBehavior="submit" onSubmitEditing={() => typed.trim() && toast(add(typed))} error={error} end={typed.trim() ? <View style={s.end}><TextLink label="Add" onPress={() => toast(add(typed))} /></View> : undefined} />
      {l.serials.length ? (
        <Panel title={`${l.serials.length} ${l.serials.length === 1 ? 'unit' : 'units'}`}>
          {l.serials.map((n, i) => <ListItem key={n} first={!i} title={n} badge={<TextLink label="Remove" onPress={() => setLine(l.key, { serials: l.serials.filter((x) => x !== n) })} />} />)}
        </Panel>
      ) : <Txt v="small" c={color.ink3}>The quantity is the number of units you scan.</Txt>}
      <Scanner open={scan} keepOpen title={l.item.name} onClose={() => setScan(false)} onCode={(c) => Promise.resolve(add(c))} />
    </>
  );
}
const s = StyleSheet.create({ links: { gap: space.lg, paddingVertical: space.sm }, end: { paddingHorizontal: space.md } });
