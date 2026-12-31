import { useState } from 'react';
import { chargesNoGst, packOf, rateNow, unitOf } from '@/features/receiving/draft';
import { GstField } from '@/features/receiving/GstField';
import { qty, toMilli } from '@/lib/format';
import { Button, Notice, TextLink } from '@/ui/base';
import { FilterChips, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { chooseOPack, orderLineErrors, removeOLine, setOLine, useOrder, type OLine } from './draft';

const LOOSE = 'loose';
/** One item of an order. Changes are kept as they are typed. */
export function OrderLineSheet({ lineKey, refused = {}, onClose }: { lineKey: string; refused?: Record<string, string>; onClose: () => void }) {
  const l = useOrder((d) => d.lines.find((x) => x.key === lineKey));
  const noGst = useOrder((d) => chargesNoGst(d.supplier));
  const [tried, setTried] = useState(false);
  if (!l) return null;
  const mine = orderLineErrors(l);
  const e = { ...refused, ...(tried ? mine : {}) };
  const set = (x: Partial<OLine>) => setOLine(l.key, x);
  const pack = packOf(l);
  const n = toMilli(l.qty);
  return (
    <BottomSheet open title={l.item.name} onClose={onClose} footer={<Button label="Done" onPress={() => { setTried(true); if (!Object.keys(mine).length) onClose(); }} />}>
      {e.unitId || e.productId ? <Notice tone="danger">{e.unitId ?? e.productId}</Notice> : null}
      {l.item.packs.length ? <FilterChips label="Ordered in" value={l.packId ?? LOOSE} onChange={(v: string) => chooseOPack(l, v === LOOSE ? null : v)} options={[{ value: LOOSE, label: l.item.unit }, ...l.item.packs.map((p) => ({ value: p.id, label: `${p.name} of ${qty(p.sizeMilli)}` }))]} /> : null}
      <TextInput label={`How many ${unitOf(l)} to order`} value={l.qty} onChangeText={(v) => set({ qty: v })} keyboardType="decimal-pad" selectTextOnFocus error={e.qtyMilli} hint={pack && n ? `${qty((n * pack.sizeMilli) / 1000, l.item.unit)} in all` : undefined} />
      <TextInput label={`Rate per ${unitOf(l)}, before GST`} prefix="₹" value={l.rate} onChangeText={(rate) => set({ rate })} keyboardType="decimal-pad" selectTextOnFocus error={e.unitPriceMinor} />
      <TextInput label="Discount % (optional)" value={l.discount} onChangeText={(discount) => set({ discount })} keyboardType="decimal-pad" error={e.discountRate} />
      <GstField item={l.item} chosen={l.taxRate} rate={rateNow(l, noGst)} noGst={noGst} onChange={(taxRate) => set({ taxRate })} error={e.taxRate} />
      <TextLink label="Remove this item" onPress={() => { removeOLine(l.key); onClose(); toast(`${l.item.name} left out`); }} />
    </BottomSheet>
  );
}
