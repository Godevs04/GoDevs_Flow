import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { packPrice } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Button, Checkbox, Dialog, EmptyState, Field, Input, MoneyInput, Panel, QtyInput, Table, Td, Th, Tr, qty, toast, type Pack } from '../../../ui';
import type { Product } from './ProductsPage';

/** The cases, boxes or bundles an item is bought and sold in. Stock is always kept in the item's own unit. */
export function PacksPanel({ product }: { product: Product }) {
  const edit = useCan()('catalog.product.edit');
  const [open, setOpen] = useState<Pack | 'new' | null>(null);
  const [removing, setRemoving] = useState<Pack | null>(null);
  const packs = product.packs ?? [];
  if (!packs.length && !edit) return null;
  return (
    <Panel title="Packs" flush actions={edit && packs.length < 10 && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setOpen('new')}>Add pack</Button>}>
      {!packs.length ? <EmptyState icon={<Package className="size-6" />} title={`Counted by ${product.unit} only`} body={`Add a pack if you buy or sell this by the case or box. Stock stays in ${product.unit}.`} /> : (
        <Table>
          <thead><tr><Th>Pack</Th><Th>Barcode</Th><Th>Used for</Th><Th align="right">Price</Th><Th align="right">MRP</Th>{edit && <Th />}</tr></thead>
          <tbody>{packs.map((x) => (
            <Tr key={x.id}>
              <Td><span className="font-medium">{x.name}</span><span className="block text-2xs text-ink-3">{qty(x.sizeMilli, product.unit)}</span></Td>
              <Td className="font-mono text-[12.5px]">{x.barcode ?? '—'}</Td>
              <Td className="text-ink-2">{[x.forPurchase && 'Buying', x.forSale && 'Selling'].filter(Boolean).join(' and ')}</Td>
              <Td align="right">{x.forSale ? <>{money(packPrice(product, x))}{x.salePriceMinor == null && <span className="block text-2xs text-ink-3">from the item price</span>}</> : '—'}</Td>
              <Td align="right">{x.mrpMinor ? money(x.mrpMinor) : '—'}</Td>
              {edit && <Td align="right"><Button size="sm" variant="ghost" aria-label={`Edit ${x.name}`} icon={<Pencil className="size-3.5" />} onClick={() => setOpen(x)} /><Button size="sm" variant="ghost" aria-label={`Remove ${x.name}`} icon={<Trash2 className="size-3.5" />} onClick={() => setRemoving(x)} /></Td>}
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {open && <PackDialog product={product} pack={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
      {removing && <RemoveDialog product={product} pack={removing} onClose={() => setRemoving(null)} />}
    </Panel>
  );
}

const useDone = (id: string, onClose: () => void) => {
  const qc = useQueryClient();
  return (text: string) => { toast.success(text); for (const k of ['product', 'products', '/products', 'pos-search', 'pos-quick']) void qc.invalidateQueries({ queryKey: k === 'product' ? ['product', id] : [k] }); onClose(); };
};

function PackDialog({ product, pack, onClose }: { product: Product; pack: Pack | null; onClose: () => void }) {
  const done = useDone(product.id, onClose);
  const [d, setD] = useState({ name: pack?.name ?? 'Case', sizeMilli: pack?.sizeMilli ?? null as number | null, barcode: pack?.barcode ?? '', salePriceMinor: pack?.salePriceMinor ?? null, mrpMinor: pack?.mrpMinor ?? null, forPurchase: pack?.forPurchase ?? true, forSale: pack?.forSale ?? false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof d>) => (setErrors({}), setD((x) => ({ ...x, ...p })));
  const save = useMutation({
    mutationFn: () => {
      const { sizeMilli, barcode, ...x } = d;
      const body = { ...x, barcode: barcode.trim() || (pack ? null : undefined) };
      return pack ? tenantApi.patch(`/products/${product.id}/packs/${pack.id}`, body) : tenantApi.post(`/products/${product.id}/packs`, { ...body, sizeMilli });
    },
    onSuccess: () => done(pack ? `${d.name} updated` : `${d.name} added`),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  return (
    <Dialog open onClose={onClose} title={pack ? `Edit ${pack.name}` : `Add a pack of ${product.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d.name.trim() || !d.sizeMilli} loading={save.isPending} onClick={() => save.mutate()}>Save pack</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" error={errors.name}>{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Case, box, dozen" />}</Field>
        <Field label={`${product.unit} in one pack`} error={errors.sizeMilli} hint={pack ? 'Cannot change. For another size, add another pack.' : undefined}>{(f) => (pack ? <Input id={f.id} aria-describedby={f['aria-describedby']} disabled value={qty(pack.sizeMilli, product.unit)} /> : <QtyInput {...f} unit={product.unit} value={d.sizeMilli} onChange={(sizeMilli) => set({ sizeMilli })} />)}</Field>
        <Checkbox checked={d.forPurchase} onChange={(e) => set({ forPurchase: e.target.checked })} label="Used when buying" />
        <Checkbox checked={d.forSale} onChange={(e) => set({ forSale: e.target.checked })} label="Used when selling" />
        <Field label="Barcode on the pack" optional className="col-span-2" error={errors.barcode}>{(f) => <Input {...f} className="font-mono" value={d.barcode} onChange={(e) => set({ barcode: e.target.value })} />}</Field>
        {d.forSale && <>
          <Field label="Price of the pack" optional error={errors.salePriceMinor} hint={d.salePriceMinor == null && d.sizeMilli ? `${money(packPrice(product, { sizeMilli: d.sizeMilli }))} from the item price` : undefined}>{(f) => <MoneyInput {...f} value={d.salePriceMinor} onChange={(salePriceMinor) => set({ salePriceMinor })} />}</Field>
          <Field label="MRP on the pack" optional error={errors.mrpMinor} hint={product.mrpExempt ? 'MRP does not apply to this item' : 'If it has its own'}>{(f) => <MoneyInput {...f} value={d.mrpMinor} onChange={(mrpMinor) => set({ mrpMinor })} />}</Field>
        </>}
        {errors.forSale && <p className="col-span-2 text-[12.5px] text-danger">{errors.forSale}</p>}
      </div>
    </Dialog>
  );
}

function RemoveDialog({ product, pack, onClose }: { product: Product; pack: Pack; onClose: () => void }) {
  const done = useDone(product.id, onClose);
  const go = useMutation({ mutationFn: () => tenantApi.del(`/products/${product.id}/packs/${pack.id}`), onSuccess: () => done(`${pack.name} removed`), onError: toast.error });
  return (
    <Dialog open onClose={onClose} tone="danger" title={`Remove ${pack.name}?`} footer={<><Button onClick={onClose}>Keep it</Button><Button variant="danger" loading={go.isPending} onClick={() => go.mutate()}>Remove pack</Button></>}>
      It can no longer be chosen on new bills. Old bills, orders and stock stay as they are.
    </Dialog>
  );
}
