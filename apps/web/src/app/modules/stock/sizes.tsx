import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { compareSizes, isSizeAxis } from '@godevsflow/shared/industry';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { Button, Dialog, ErrorState, Input, QtyInput, Select, Skeleton, qty, type ProductLite } from '../../../ui';

export interface Shelf { onHand: number; reserved: number; quarantined: number; inTransit: number; free: number }
export type GridItem = ProductLite & { attributes: Record<string, string>; sku: string; barcode?: string | null; purchasePriceMinor?: number; reorderLevelMilli?: number; minAdvertisedMinor?: number | null; stock: Shelf & { byPlace: (Shelf & { warehouseId: string })[] } };
export interface Grid { main: GridItem; places: { id: string; name: string; branchId: string; branch?: { name: string } }[]; axes: { name: string; values: string[] }[]; variants: GridItem[] }
export interface SizeRun { id: string; name: string; sizes: { size: string; qty: number }[] }

export const useGrid = (id: string | null | undefined, enabled = true) => useQuery({ queryKey: ['product', id, 'grid'], queryFn: () => tenantApi.get<Grid>(`/products/${id}/grid`), enabled: Boolean(id) && enabled });
export const useSizeRuns = (enabled = true) => useQuery({ queryKey: ['size-runs'], queryFn: () => tenantApi.get<{ items: SizeRun[] }>('/size-runs'), enabled, staleTime: 60_000 });
/** A design is only the heading of its sizes and colours. */
export const isDesign = (p: ProductLite | null | undefined) => Boolean(p && p.variantGroupId === p.id);
export const sizeOf = (v: { attributes?: Record<string, string> | null }) => Object.entries(v.attributes ?? {}).find(([k]) => isSizeAxis(k))?.[1] ?? null;

/** Rows and columns of a design: sizes go across, everything else goes down. */
export function layoutOf<T extends { attributes: Record<string, string> }>(axes: Grid['axes'], variants: T[]) {
  const across = axes.find((a) => isSizeAxis(a.name)) ?? axes.at(-1);
  if (!across) return { across: '', columns: [] as string[], rows: [] as { label: string; cells: Map<string, T> }[] };
  const rows = new Map<string, Map<string, T>>();
  for (const v of variants) {
    const label = axes.filter((a) => a !== across).map((a) => v.attributes[a.name]).filter(Boolean).join(' / ');
    const cells = rows.get(label) ?? new Map<string, T>();
    rows.set(label, cells);
    const at = v.attributes[across.name];
    if (at) cells.set(at, v);
  }
  return { across: across.name, columns: isSizeAxis(across.name) ? [...across.values].sort(compareSizes) : across.values, rows: [...rows].map(([label, cells]) => ({ label, cells })) };
}

/** One table for a design, with a cell for each size. Scrolls sideways on a narrow screen; the first column stays. */
export function SizeTable({ grid, cell, sum, caption }: { grid: Grid; cell: (v: GridItem) => ReactNode; sum?: (row: GridItem[]) => ReactNode; caption: string }) {
  const { across, columns, rows } = layoutOf(grid.axes, grid.variants);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead><tr className="bg-sunken/70 text-[12px] text-ink-3">
          <th scope="col" className="sticky left-0 z-[1] bg-sunken px-3 py-2 text-left font-medium">{across}</th>
          {columns.map((c) => <th key={c} scope="col" className="min-w-16 px-2 py-2 text-center font-semibold text-ink tabular">{c}</th>)}
          {sum && <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>}
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line">
              <th scope="row" className="sticky left-0 z-[1] bg-solid px-3 py-2 text-left font-medium whitespace-nowrap">{r.label || 'All'}</th>
              {columns.map((c) => <td key={c} className="px-1.5 py-1.5 text-center">{r.cells.get(c) ? cell(r.cells.get(c)!) : <span className="text-ink-3" aria-label="Not made">·</span>}</td>)}
              {sum && <td className="px-3 py-2 text-right font-semibold tabular">{sum([...r.cells.values()])}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface SizePick { product: GridItem; qtyMilli: number }
/**
 * Type how many of each size. Used for buying, orders and price labels.
 * A usual mix fills one row at a time, in whole cartons.
 */
export function SizeQtyDialog({ productId, title, action, stock = true, onClose, onDone }: { productId: string; title?: string; action: string; stock?: boolean; onClose: () => void; onDone: (picks: SizePick[], grid: Grid) => void }) {
  const q = useGrid(productId);
  const runs = useSizeRuns();
  const [qtys, setQtys] = useState<Record<string, number | null>>({});
  const [run, setRun] = useState('');
  const [cartons, setCartons] = useState('1');
  const [row, setRow] = useState('');
  const g = q.data;
  const picks = (g ? [...g.variants, g.main] : []).filter((v) => (qtys[v.id] ?? 0) > 0).map((product) => ({ product, qtyMilli: qtys[product.id]! }));
  const rows = g ? layoutOf(g.axes, g.variants).rows : [];
  const mix = runs.data?.items.find((r) => r.id === run);
  const [left, setLeft] = useState<string[]>([]);
  const fill = () => {
    if (!mix) return;
    const n = Math.max(1, Math.floor(Number(cartons) || 1));
    const next = { ...qtys };
    const missing = new Set<string>();
    for (const r of rows.filter((x) => !row || x.label === row)) for (const s of mix.sizes) {
      const v = [...r.cells.values()].find((x) => sizeOf(x) === s.size);
      if (v) next[v.id] = (next[v.id] ?? 0) + s.qty * n * 1000; else missing.add(s.size);
    }
    setLeft([...missing]);
    setQtys(next);
  };
  return (
    <Dialog open wide onClose={onClose} title={title ?? g?.main.name ?? 'Sizes'}
      footer={<><span className="mr-auto text-[13px] text-ink-2 tabular" aria-live="polite">{qty(picks.reduce((a, p) => a + p.qtyMilli, 0), g?.main.unit)}</span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!picks.length} onClick={() => onDone(picks, g!)}>{action}</Button></>}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !g ? <Skeleton className="h-40 w-full" /> : !g.variants.length ? <p className="text-[13.5px]">This item has no sizes or colours yet. Add them on its page first.</p> : (
        <>
          {!!runs.data?.items.length && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-control bg-sunken px-3 py-2">
              <Select aria-label="Usual mix" className="w-44" value={run} onChange={(e) => setRun(e.target.value)}><option value="">Usual mix…</option>{runs.data.items.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.sizes.reduce((a, s) => a + s.qty, 0)})</option>)}</Select>
              <Input aria-label="Cartons" type="number" min={1} className="w-20" value={cartons} onChange={(e) => setCartons(e.target.value)} /><span className="text-[13px] text-ink-2">cartons of</span>
              {rows.length > 1 && <Select aria-label="For" className="w-36" value={row} onChange={(e) => setRow(e.target.value)}><option value="">every row</option>{rows.map((r) => <option key={r.label}>{r.label}</option>)}</Select>}
              <Button size="sm" disabled={!mix} onClick={fill}>Add</Button>
              {!!left.length && <p role="status" className="w-full text-[12.5px] text-warning">Size {left.join(', ')} of this mix is not made in every row and was left out.</p>}
            </div>
          )}
          <SizeTable grid={g} caption="Quantity for each size" sum={(r) => qty(r.reduce((a, v) => a + (qtys[v.id] ?? 0), 0))} cell={(v) => (
            <label className="block">
              <span className="sr-only">{v.name}</span>
              <QtyInput aria-label={`Quantity of ${v.name}`} className="mx-auto w-16" value={qtys[v.id] ?? null} onChange={(x) => setQtys({ ...qtys, [v.id]: x })} />
              {stock && <span className="mt-0.5 block text-2xs text-ink-3 tabular">{qty(v.stock.free)} free</span>}
            </label>
          )} />
          <label className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-3">Without a size: <QtyInput aria-label={`Quantity of ${g.main.name} without a size`} className="w-20" value={qtys[g.main.id] ?? null} onChange={(x) => setQtys({ ...qtys, [g.main.id]: x })} /></label>
        </>
      )}
    </Dialog>
  );
}

/** Choose one size of a design, with what is free here and in the other branches. For the counter. */
export function SizePickDialog({ productId, branchId, onClose, onPick }: { productId: string; branchId: string | null; onClose: () => void; onPick: (p: GridItem) => void }) {
  const q = useGrid(productId);
  const g = q.data;
  const here = new Set((g?.places ?? []).filter((p) => !branchId || p.branchId === branchId).map((p) => p.id));
  const free = (v: GridItem, inside: boolean) => v.stock.byPlace.filter((p) => here.has(p.warehouseId) === inside).reduce((a, p) => a + p.free, 0);
  return (
    <Dialog open wide onClose={onClose} title={g?.main.name ?? 'Choose the size'}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !g ? <Skeleton className="h-40 w-full" /> : (
        <>
          <SizeTable grid={g} caption="Sizes and colours with free stock" cell={(v) => {
            const [mine, other] = [free(v, true), free(v, false)];
            return (
              <button type="button" onClick={() => onPick(v)} aria-label={`${v.name}, ${mine / 1000} free here${other > 0 ? `, ${other / 1000} in other branches` : ''}, ${money(v.salePriceMinor)}`}
                className={`min-h-12 w-full min-w-14 rounded-control border px-2 py-1.5 transition hover:border-brand focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none ${mine > 0 ? 'border-line-strong bg-solid' : 'border-line bg-sunken text-ink-3'}`}>
                <b className="block text-[14px] tabular">{qty(mine)}</b>{other > 0 && <span className="block text-2xs text-ink-3 tabular">+{qty(other)} other</span>}
              </button>
            );
          }} />
          <p className="mt-3 text-[12.5px] text-ink-3">The figure is what is free to sell at this branch. “Other” is free at your other branches.</p>
        </>
      )}
    </Dialog>
  );
}
