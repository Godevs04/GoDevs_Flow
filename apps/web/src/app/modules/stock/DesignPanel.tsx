import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { aboutTheSame, isSizeAxis, SIZE_NOTE, SIZE_SYSTEMS, USUAL_SIZES, type FootwearDetails, type SizeGroup, type SizeSystem } from '@godevsflow/shared/industry';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Button, Checkbox, Dialog, ErrorState, Field, Input, MoneyInput, Panel, QtyInput, Select, TableSkeleton, Tabs, qty, toast } from '../../../ui';
import { SizeTable, useGrid, type Grid, type GridItem } from './sizes';

const VIEWS = [{ value: 'free', label: 'Free' }, { value: 'onHand', label: 'In stock' }, { value: 'reserved', label: 'Kept' }, { value: 'quarantined', label: 'Quarantine' }, { value: 'inTransit', label: 'On the way' }, { value: 'price', label: 'Price' }] as const;
type View = (typeof VIEWS)[number]['value'];

/** A design with all its sizes: what is where, and prices and codes for many sizes at once. */
export function DesignPanel({ id }: { id: string }) {
  const can = useCan();
  const navigate = useNavigate();
  const q = useGrid(id);
  const [view, setView] = useState<View>('free');
  const [place, setPlace] = useState('');
  const [editing, setEditing] = useState(false);
  if (q.isLoading) return <Panel title="Sizes and colours"><TableSkeleton rows={2} /></Panel>;
  if (q.isError) return <Panel title="Sizes and colours"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const g = q.data!;
  if (!g.variants.length) return null;
  const at = (v: GridItem, k: Exclude<View, 'price'>) => (place ? v.stock.byPlace.find((p) => p.warehouseId === place)?.[k] ?? 0 : v.stock[k]);
  return (
    <Panel flush title="Sizes and colours" actions={can('catalog.product.edit') && <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>Prices and codes</Button>}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
        <Tabs value={view} onChange={(v) => setView(v as View)} items={[...VIEWS]} />
        {g.places.length > 1 && view !== 'price' && <Select aria-label="Location" className="ml-auto w-48" value={place} onChange={(e) => setPlace(e.target.value)}><option value="">All locations</option>{g.places.map((p) => <option key={p.id} value={p.id}>{p.name}{p.branch ? `, ${p.branch.name}` : ''}</option>)}</Select>}
      </div>
      <SizeTable grid={g} caption="Sizes and colours" sum={view === 'price' ? undefined : (r) => qty(r.reduce((a, v) => a + at(v, view), 0))} cell={(v) => {
        const n = view === 'price' ? 0 : at(v, view);
        return <button type="button" onClick={() => navigate(`/app/products/${v.id}`)} aria-label={`Open ${v.name}`} className={`min-h-9 min-w-12 rounded-[8px] px-2 font-medium tabular hover:bg-brand-soft focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none ${view === 'free' && n <= 0 ? 'text-danger' : view !== 'price' && n === 0 ? 'text-ink-3' : ''}`}>{view === 'price' ? money(v.salePriceMinor) : qty(n)}</button>;
      }} />
      {editing && <GridEditor grid={g} onClose={() => setEditing(false)} />}
    </Panel>
  );
}

type Row = Pick<GridItem, 'id' | 'sku' | 'salePriceMinor'> & { barcode: string; mrpMinor: number | null; wholesalePriceMinor: number | null; reorderLevelMilli: number };
const rowOf = (v: GridItem): Row => ({ id: v.id, sku: v.sku, barcode: v.barcode ?? '', salePriceMinor: v.salePriceMinor, mrpMinor: v.mrpMinor ?? null, wholesalePriceMinor: v.wholesalePriceMinor ?? null, reorderLevelMilli: v.reorderLevelMilli ?? 0 });
function GridEditor({ grid, onClose }: { grid: Grid; onClose: () => void }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState(() => grid.variants.map(rowOf));
  const [ticked, setTicked] = useState(() => new Set(grid.variants.map((v) => v.id)));
  const [all, setAll] = useState<{ salePriceMinor: number | null; mrpMinor: number | null; wholesalePriceMinor: number | null; reorderLevelMilli: number | null }>({ salePriceMinor: null, mrpMinor: null, wholesalePriceMinor: null, reorderLevelMilli: null });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const before = new Map(grid.variants.map((v) => [v.id, rowOf(v)]));
  const changed = rows.flatMap((r) => {
    const b = before.get(r.id)!;
    const part = Object.fromEntries((Object.keys(r) as (keyof Row)[]).filter((k) => k !== 'id' && r[k] !== b[k]).map((k) => [k, r[k]]));
    return Object.keys(part).length ? [{ id: r.id, ...part }] : [];
  });
  const set = (id: string, patch: Partial<Row>) => setRows((x) => x.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const apply = () => {
    const patch = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null)) as Partial<Row>;
    setRows((x) => x.map((r) => (ticked.has(r.id) ? { ...r, ...patch } : r)));
  };
  const save = useMutation({
    mutationFn: () => tenantApi.patch<{ updated: number }>(`/products/${grid.main.id}/grid`, { items: changed }),
    onSuccess: (r) => { toast.success(`${r.updated} ${r.updated === 1 ? 'size' : 'sizes'} changed`); void qc.invalidateQueries({ queryKey: ['product'] }); void qc.invalidateQueries({ queryKey: ['products'] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const wrong = (id: string) => { const i = changed.findIndex((c) => c.id === id); return i < 0 ? [] : Object.entries(errors).filter(([k]) => k.startsWith(`items.${i}.`)).map(([, v]) => v); };
  const label = (id: string) => Object.values(grid.variants.find((v) => v.id === id)!.attributes).join(' / ');
  return (
    <Dialog open wide onClose={onClose} title={`Prices and codes of ${grid.main.name}`}
      footer={<><span className="mr-auto text-[13px] text-ink-2">{changed.length ? `${changed.length} changed` : 'Nothing changed yet'}</span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!changed.length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <fieldset className="mb-3 rounded-control bg-sunken p-3">
        <legend className="sr-only">For all ticked sizes</legend>
        <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-5">
          <Field label="Selling price">{(f) => <MoneyInput {...f} value={all.salePriceMinor} onChange={(v) => setAll({ ...all, salePriceMinor: v })} />}</Field>
          <Field label="MRP">{(f) => <MoneyInput {...f} value={all.mrpMinor} onChange={(v) => setAll({ ...all, mrpMinor: v })} />}</Field>
          <Field label="Wholesale">{(f) => <MoneyInput {...f} value={all.wholesalePriceMinor} onChange={(v) => setAll({ ...all, wholesalePriceMinor: v })} />}</Field>
          <Field label="Reorder at">{(f) => <QtyInput {...f} value={all.reorderLevelMilli} onChange={(v) => setAll({ ...all, reorderLevelMilli: v })} />}</Field>
          <Button disabled={!ticked.size || Object.values(all).every((v) => v === null)} onClick={apply}>Fill {ticked.size} ticked</Button>
        </div>
      </fieldset>
      <div className="max-h-[52vh] overflow-auto">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead className="sticky top-0 z-[1] bg-solid"><tr className="text-left text-[12px] text-ink-3">
            <th className="py-1.5"><Checkbox label={<span className="sr-only">All sizes</span>} checked={ticked.size === rows.length} onChange={(e) => setTicked(new Set(e.target.checked ? rows.map((r) => r.id) : []))} /></th>
            {['Size / colour', 'SKU', 'Barcode', 'Selling price', 'MRP', 'Wholesale', 'Reorder at'].map((h) => <th key={h} className="px-1 py-1.5 font-medium">{h}</th>)}
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-t border-line align-top">
              <td className="py-2"><Checkbox label={<span className="sr-only">Tick {label(r.id)}</span>} checked={ticked.has(r.id)} onChange={(e) => setTicked((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
              <td className="px-1 py-2 font-medium whitespace-nowrap">{label(r.id)}{wrong(r.id).map((e) => <span key={e} role="alert" className="block font-normal whitespace-normal text-danger">{e}</span>)}</td>
              <td className="p-1"><Input aria-label={`SKU of ${label(r.id)}`} className="font-mono uppercase" value={r.sku} onChange={(e) => set(r.id, { sku: e.target.value.toUpperCase() })} /></td>
              <td className="p-1"><Input aria-label={`Barcode of ${label(r.id)}`} className="font-mono" value={r.barcode} onChange={(e) => set(r.id, { barcode: e.target.value.trim() })} /></td>
              <td className="p-1"><MoneyInput aria-label={`Price of ${label(r.id)}`} value={r.salePriceMinor} onChange={(v) => set(r.id, { salePriceMinor: v ?? 0 })} /></td>
              <td className="p-1"><MoneyInput aria-label={`MRP of ${label(r.id)}`} value={r.mrpMinor} onChange={(v) => set(r.id, { mrpMinor: v })} /></td>
              <td className="p-1"><MoneyInput aria-label={`Wholesale price of ${label(r.id)}`} value={r.wholesalePriceMinor} onChange={(v) => set(r.id, { wholesalePriceMinor: v })} /></td>
              <td className="p-1"><QtyInput aria-label={`Reorder level of ${label(r.id)}`} value={r.reorderLevelMilli} onChange={(v) => set(r.id, { reorderLevelMilli: v ?? 0 })} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Dialog>
  );
}

export function CopyDialog({ product, articleNo, onClose }: { product: { id: string; name: string }; articleNo: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [d, setD] = useState({ name: '', sku: '', articleNo: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; variants: number }>(`/products/${product.id}/copy`, { name: d.name, sku: d.sku || undefined, articleNo: d.articleNo || undefined }),
    onSuccess: (p) => { toast.success(`Copied${p.variants ? ` with ${p.variants} sizes and colours` : ''}`); void qc.invalidateQueries({ queryKey: ['products'] }); onClose(); void navigate(`/app/products/${p.id}`); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title={`Copy ${product.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Copy className="size-4" />} disabled={d.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Make the copy</Button></>}>
      <p className="mb-3 text-[13px]">The new one gets the same details, prices, sizes and colours, with codes of its own. Stock, photo and bills stay with the old one.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New name" error={errors.name} className="sm:col-span-2">{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />}</Field>
        <Field label="SKU" optional hint="Blank = auto" error={errors.sku}>{(f) => <Input {...f} className="font-mono uppercase" value={d.sku} onChange={(e) => setD({ ...d, sku: e.target.value })} />}</Field>
        {articleNo && <Field label="Article number" optional error={errors.articleNo}>{(f) => <Input {...f} value={d.articleNo} onChange={(e) => setD({ ...d, articleNo: e.target.value })} />}</Field>}
      </div>
    </Dialog>
  );
}

/** Makes one item for each size and colour. Shoe sizes come from the system the design uses. */
export function VariantDialog({ open, onClose, productId, priceMinor, footwear, axes, sizeSystem = 'UK' }: { open: boolean; onClose: () => void; productId: string; priceMinor: number; footwear?: FootwearDetails | null; axes?: readonly string[]; sizeSystem?: SizeSystem }) {
  const qc = useQueryClient();
  const shoes = Boolean(footwear);
  const group: SizeGroup = footwear?.group ?? 'unisex';
  const system = footwear?.sizeSystem ?? sizeSystem;
  const [rows, setRows] = useState(() => (axes?.length ? axes.map((name) => ({ name, values: shoes && isSizeAxis(name) ? USUAL_SIZES[system][group].join(', ') : '' })) : [{ name: 'Size', values: 'S, M, L, XL' }, { name: 'Colour', values: '' }]));
  const attrs = Object.fromEntries(rows.filter((r) => r.name.trim() && r.values.trim()).map((r) => [r.name.trim(), [...new Set(r.values.split(',').map((v) => v.trim()).filter(Boolean))]]));
  const count = Object.values(attrs).reduce((a, v) => a * v.length, Object.keys(attrs).length ? 1 : 0);
  const values = [...new Set(Object.values(attrs).flat())];
  const [extra, setExtra] = useState<Record<string, number | null>>({});
  const priceDeltaMinor = Object.fromEntries(values.flatMap((v) => (extra[v] ? [[v, extra[v]]] : [])));
  const make = useMutation({
    mutationFn: () => tenantApi.post<{ items: unknown[] }>(`/products/${productId}/variants`, { attributes: attrs, ...(Object.keys(priceDeltaMinor).length ? { priceDeltaMinor } : {}) }),
    onSuccess: (r) => (toast.success(r.items.length ? `${r.items.length} variants created` : 'All of these exist already'), qc.invalidateQueries({ queryKey: ['product'] }), qc.invalidateQueries({ queryKey: ['products'] }), onClose()),
    onError: toast.error,
  });
  const sizes = Object.entries(attrs).find(([k]) => isSizeAxis(k))?.[1] ?? [];
  return (
    <Dialog open={open} onClose={onClose} title="Make variants" wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!count} loading={make.isPending} onClick={() => make.mutate()}>Create {count || ''} variants</Button></>}>
      <p className="mb-3 text-[13px]">One item is created for every combination, each with its own SKU and barcode. {shoes ? 'Those that exist already are left as they are.' : 'Use any attributes — size, colour, fabric, pack.'}</p>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[140px_1fr] gap-2">
            <Input aria-label="Attribute" value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Attribute" />
            <Input aria-label="Values" value={r.values} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, values: e.target.value } : x)))} placeholder={/colou?r/i.test(r.name) ? 'Black, Blue, Tan' : 'Comma separated values'} />
          </div>
        ))}
        {rows.length < 4 && <Button size="sm" variant="ghost" onClick={() => setRows([...rows, { name: '', values: '' }])}>Add attribute</Button>}
      </div>
      {shoes && sizes.length > 0 && (
        <details className="mt-4 rounded-control bg-sunken px-3 py-2 text-[13px]">
          <summary className="cursor-pointer font-medium">These are {system} sizes. Compare with other systems</summary>
          <table className="mt-2 w-full text-center tabular"><thead><tr>{SIZE_SYSTEMS.map((s) => <th key={s} className="py-1 font-medium text-ink-3">{s}</th>)}</tr></thead>
            <tbody>{sizes.map((s) => { const same = aboutTheSame(s, system, group); return same && <tr key={s} className="border-t border-line">{SIZE_SYSTEMS.map((x) => <td key={x} className={`py-1 ${x === system ? 'font-semibold' : 'text-ink-2'}`}>{same[x]}</td>)}</tr>; })}</tbody></table>
          <p className="mt-2 text-[12.5px] text-ink-3">{SIZE_NOTE}</p>
        </details>
      )}
      {values.length > 0 && values.length <= 30 && (
        <fieldset className="mt-4">
          <legend className="text-[13px] font-medium">Extra price, if any</legend>
          <p className="mb-2 text-[13px] text-ink-3">Added to {money(priceMinor)} for every variant with that value. You can change each variant later.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {values.map((v) => <Field key={v} label={v}>{(f) => <MoneyInput {...f} value={extra[v]} onChange={(m) => setExtra({ ...extra, [v]: m })} placeholder="0.00" />}</Field>)}
          </div>
        </fieldset>
      )}
    </Dialog>
  );
}
