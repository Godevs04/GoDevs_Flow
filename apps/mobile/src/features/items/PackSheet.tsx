import { packPrice } from '@godevsflow/shared/billing';
import { useState } from 'react';
import { api, ApiError } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import type { Pack, Product } from '@/api/types';
import { money, qty, toMilli, toMinor } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { BottomSheet, ConfirmationDialog, toast } from '@/ui/sheet';
import { Toggle } from '@/ui/Toggle';
import { color, space } from '@/ui/theme';
import { BarcodeField } from './BarcodeField';

/** The cases, boxes or bundles an item is bought and sold in. Stock is always kept in the item's own unit. */
export function PacksPanel({ product: p }: { product: Product }) {
  const can = useCan();
  const edit = can('catalog.product.edit') && p.status !== 'archived';
  const [open, setOpen] = useState<Pack | 'new' | null>(null);
  const packs = p.packs ?? [];
  if (p.kind === 'service' || p.kind === 'menu_item' || (!packs.length && !edit)) return null;
  return (
    <Panel title="Packs" action={edit && packs.length < 10 ? <TextLink label="Add pack" onPress={() => setOpen('new')} /> : undefined}>
      {packs.length ? packs.map((x, i) => <ListItem key={x.id} first={!i} title={x.name} sub={`${qty(x.sizeMilli, p.unit)}${x.forSale ? (x.forPurchase ? '' : ', for selling only') : ', for buying only'}`} value={x.forSale ? money(packPrice(p, x)) : undefined} chevron={edit} onPress={edit ? () => setOpen(x) : undefined} />)
        : <Txt v="small" c={color.ink3} style={{ padding: space.lg }}>{`Counted by ${p.unit} only. Add a pack if you buy or sell this by the case or box.`}</Txt>}
      {open ? <PackSheet product={p} pack={open === 'new' ? null : open} onClose={() => setOpen(null)} /> : null}
    </Panel>
  );
}

function PackSheet({ product: p, pack, onClose }: { product: Product; pack: Pack | null; onClose: () => void }) {
  const can = useCan();
  const prices = can(['catalog.price.edit', 'catalog.product.create']);
  const [f, setF] = useState({ name: pack?.name ?? 'Case', size: pack ? String(pack.sizeMilli / 1000) : '', barcode: pack?.barcode ?? '', price: pack?.salePriceMinor != null ? String(pack.salePriceMinor / 100) : '', mrp: pack?.mrpMinor != null ? String(pack.mrpMinor / 100) : '', forPurchase: pack?.forPurchase ?? true, forSale: pack?.forSale ?? false });
  const [removing, setRemoving] = useState<Pack | null>(null);
  const set = (x: Partial<typeof f>) => { setF((v) => ({ ...v, ...x })); if (save.isError) save.reset(); };
  const save = useWrite((b: object) => (pack ? api.patch(`/products/${p.id}/packs/${pack.id}`, b) : api.post(`/products/${p.id}/packs`, b)), () => { toast(`${f.name.trim()} ${pack ? 'updated' : 'added'}`); onClose(); });
  const remove = useWrite((x: Pack) => api.del(`/products/${p.id}/packs/${x.id}`), (_o, x) => { toast(`${x.name} removed`); onClose(); });
  const errors = save.error instanceof ApiError ? save.error.details?.fields ?? {} : {};
  const size = toMilli(f.size);
  const price = f.price.trim() ? toMinor(f.price) : null;
  const mrp = f.mrp.trim() ? toMinor(f.mrp) : null;
  const bad = { price: !!f.price.trim() && price === null, mrp: !!f.mrp.trim() && mrp === null };
  const body = { name: f.name.trim(), barcode: f.barcode.trim(), forPurchase: f.forPurchase, forSale: f.forSale, ...(prices ? { salePriceMinor: price, mrpMinor: mrp } : {}), ...(pack ? {} : { sizeMilli: size }) };
  if (removing) return <ConfirmationDialog open danger title={`Remove ${removing.name}?`} body="It can no longer be chosen on new bills. Old bills, orders and stock stay as they are." confirm="Remove pack" loading={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => remove.mutate(removing)}>{remove.isError ? <Notice tone="danger">{writeError(remove.error)}</Notice> : null}</ConfirmationDialog>;
  return (
    <BottomSheet open title={pack ? `Edit ${pack.name}` : 'Add a pack'} onClose={onClose} footer={<Button label="Save pack" disabled={f.name.trim().length < 2 || !size || bad.price || bad.mrp || (!f.forSale && !f.forPurchase)} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <TextInput label="Name" hint="Case, box, bundle" value={f.name} onChangeText={(name) => set({ name })} maxLength={40} error={errors.name} />
      {pack ? <Txt v="small" c={color.ink3}>{`Holds ${qty(pack.sizeMilli, p.unit)}. The size cannot change, because old bills use it. Add another pack for a different size.`}</Txt>
        : <TextInput label={`How many ${p.unit} are in it`} value={f.size} onChangeText={(v) => set({ size: v })} keyboardType="decimal-pad" error={errors.sizeMilli ?? (f.size && !size ? 'Enter a number above zero' : undefined)} />}
      <Toggle label="I buy it this way" value={f.forPurchase} onChange={(forPurchase) => set({ forPurchase })} />
      <Toggle label="I sell it this way" value={f.forSale} onChange={(forSale) => set({ forSale })} />
      {f.forSale && prices ? (
        <>
          <TextInput label="Selling price of the pack (optional)" hint={size ? `Left empty: ${money(packPrice(p, { sizeMilli: size }))}` : 'Left empty, the item price is used'} prefix="₹" keyboardType="decimal-pad" value={f.price} onChangeText={(v) => set({ price: v })} error={errors.salePriceMinor ?? (bad.price ? 'Enter an amount' : undefined)} />
          <TextInput label="MRP of the pack (optional)" prefix="₹" keyboardType="decimal-pad" value={f.mrp} onChangeText={(v) => set({ mrp: v })} error={errors.mrpMinor ?? (bad.mrp ? 'Enter an amount' : undefined)} />
        </>
      ) : null}
      {f.barcode.trim() === (pack?.barcode ?? '') && pack ? <TextInput label="Barcode (optional)" value={f.barcode} onChangeText={(barcode) => set({ barcode })} maxLength={32} error={errors.barcode} /> : <BarcodeField value={f.barcode} onChange={(barcode) => set({ barcode })} error={errors.barcode} />}
      {pack ? <Button kind="quiet" label="Remove this pack" onPress={() => setRemoving(pack)} /> : null}
    </BottomSheet>
  );
}
