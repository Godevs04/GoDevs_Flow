import { compareSizes, isSizeAxis } from '@godevsflow/shared/industry';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput as Input, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { Product } from '@/api/types';
import { money, qty, toMilli } from '@/lib/format';
import { Button, Notice, Panel, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, font, radius, space, TOUCH } from '@/ui/theme';

export interface Shelf { onHand: number; reserved: number; quarantined: number; inTransit: number; free: number }
export type GridItem = Product & { attributes: Record<string, string>; stock: Shelf & { byPlace: (Shelf & { warehouseId: string })[] } };
export interface Grid { main: GridItem; places: { id: string; name: string; branchId: string }[]; axes: { name: string; values: string[] }[]; variants: GridItem[] }
interface SizeRun { id: string; name: string; sizes: { size: string; qty: number }[] }

export const useGrid = (id: string, enabled = true) => useApi<Grid>(`/products/${id}/grid`, undefined, { enabled });

/** One group for each colour (and width, and finish), with its sizes in order. */
export function layoutOf(axes: Grid['axes'], variants: GridItem[]) {
  const across = axes.find((a) => isSizeAxis(a.name)) ?? axes.at(-1);
  const rows = new Map<string, { size: string; item: GridItem }[]>();
  for (const item of variants) {
    const label = axes.filter((a) => a !== across).map((a) => item.attributes[a.name]).filter(Boolean).join(' / ');
    rows.set(label, [...(rows.get(label) ?? []), { size: (across && item.attributes[across.name]) || item.name, item }]);
  }
  const place = (size: string) => across?.values.indexOf(size) ?? -1;
  return [...rows].map(([label, cells]) => ({ label, cells: cells.sort((a, b) => (across && isSizeAxis(across.name) ? compareSizes(a.size, b.size) : place(a.size) - place(b.size))) }));
}

/** Tiles wrap to the width of the phone, so nothing has to be scrolled sideways. */
export function SizeTiles({ grid, tile }: { grid: Grid; tile: (item: GridItem, size: string) => ReactNode }) {
  return <>{layoutOf(grid.axes, grid.variants).map((r) => <Panel key={r.label} title={r.label || undefined}><View style={s.tiles}>{r.cells.map((c) => <View key={c.item.id} style={s.cell}>{tile(c.item, c.size)}</View>)}</View></Panel>)}</>;
}

/** Free to sell in one branch, and in the others. Without a branch everything counts as here. */
export function freeAt(g: Grid, item: GridItem, branchId: string | null) {
  const here = new Set(g.places.filter((p) => !branchId || p.branchId === branchId).map((p) => p.id));
  const sum = (inside: boolean) => item.stock.byPlace.filter((p) => here.has(p.warehouseId) === inside).reduce((n, p) => n + p.free, 0);
  return { here: sum(true), other: sum(false) };
}

/** Sizes with what is free. With `onPick` each one can be chosen. */
export function SizeStock({ grid, branchId, onPick }: { grid: Grid; branchId: string | null; onPick?: (item: GridItem) => void }) {
  return (
    <SizeTiles grid={grid} tile={(item, size) => {
      const { here, other } = freeAt(grid, item, branchId);
      const said = `${item.name}, ${qty(here)} free here${other > 0 ? `, ${qty(other)} in other branches` : ''}, ${money(item.salePriceMinor)}`;
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={said} disabled={!onPick} onPress={() => onPick?.(item)} style={({ pressed }) => [s.tile, here <= 0 && s.none, pressed && s.on]}>
          <Txt v="heading" c={here > 0 ? color.ink : color.ink3}>{size}</Txt>
          <Txt v="small" c={here > 0 ? color.positive : color.ink3}>{here > 0 ? `${qty(here)} free` : 'None'}</Txt>
          {other > 0 ? <Txt v="caption" c={color.ink3}>{`+${qty(other)} other`}</Txt> : null}
        </Pressable>
      );
    }} />
  );
}

function Sheet({ id, title, onClose, footer, empty, children }: { id: string; title: string; onClose: () => void; footer?: (g: Grid) => ReactNode; /** For a style whose sizes are all archived. */ empty?: (g: Grid) => ReactNode; children: (g: Grid) => ReactNode }) {
  const q = useGrid(id);
  return (
    <BottomSheet open title={q.data?.main.name ?? title} onClose={onClose} footer={q.data && footer?.(q.data)}>
      {q.data ? (q.data.variants.length ? children(q.data) : (empty ?? children)(q.data)) : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton rows={4} />}
    </BottomSheet>
  );
}

/** Choose one size of a style, for the counter and for exchanges. */
export function SizePickSheet({ product, branchId, onClose, onPick }: { product: { id: string; name: string }; branchId: string | null; onClose: () => void; onPick: (item: GridItem) => void }) {
  return (
    <Sheet id={product.id} title={product.name} onClose={onClose} empty={(g) => <EmptyState title="No sizes in use" body="Add sizes and colours on the item's page, or use the item as it is." action={{ label: 'Use it without a size', onPress: () => onPick(g.main) }} />}>
      {(g) => (
        <>
          <Txt v="small" c={color.ink3}>{branchId ? 'The figure is what is free to sell at this branch. “Other” is free at your other branches.' : 'The figure is what is free to sell.'}</Txt>
          <SizeStock grid={g} branchId={branchId} onPick={onPick} />
        </>
      )}
    </Sheet>
  );
}

export interface SizePick { product: GridItem; qtyMilli: number }
/**
 * Type how many of each size. `start` is what was entered before, so opening the style again shows it.
 * Every size is given back, also those set to nothing, so an entry can be taken back here too.
 */
export function SizeQtySheet({ product, start = {}, action, onClose, onDone }: { product: { id: string; name: string }; start?: Record<string, number>; action: string; onClose: () => void; onDone: (picks: SizePick[]) => void }) {
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(start).filter(([, n]) => n > 0).map(([k, n]) => [k, String(n / 1000)])));
  const milli = (id: string) => toMilli(texts[id] ?? '') ?? 0;
  const bad = (id: string) => !!texts[id]?.trim() && Number(texts[id]) !== 0 && !milli(id);
  return (
    <Sheet id={product.id} title={product.name} onClose={onClose}
      footer={(g) => {
        const all = [...g.variants, g.main];
        const total = all.reduce((n, v) => n + milli(v.id), 0);
        return <Button label={total ? `${action}, ${qty(total, g.main.unit)}` : action} disabled={all.some((v) => bad(v.id)) || (!total && !Object.keys(start).length)} onPress={() => onDone(all.map((v) => ({ product: v, qtyMilli: milli(v.id) })))} />;
      }}>
      {(g) => (
        <>
          <Mix grid={g} onAdd={(add) => setTexts((t) => ({ ...t, ...Object.fromEntries(Object.entries(add).map(([id, n]) => [id, String(((toMilli(t[id] ?? '') ?? 0) + n) / 1000)])) }))} />
          <SizeTiles grid={g} tile={(v, size) => (
            <View style={s.entry}>
              <Txt v="label">{size}</Txt>
              <Input accessibilityLabel={`Quantity of ${v.name}`} keyboardType="decimal-pad" selectTextOnFocus maxFontSizeMultiplier={1.6} placeholder="0" placeholderTextColor={color.ink3} value={texts[v.id] ?? ''} onChangeText={(t) => setTexts({ ...texts, [v.id]: t })} style={[s.input, bad(v.id) && s.bad]} />
              <Txt v="caption" c={color.ink3}>{`${qty(v.stock.free)} free`}</Txt>
            </View>
          )} />
          <TextInput label="Without a size (optional)" value={texts[g.main.id] ?? ''} onChangeText={(t) => setTexts({ ...texts, [g.main.id]: t })} keyboardType="decimal-pad" error={bad(g.main.id) ? 'Enter a number' : undefined} />
        </>
      )}
    </Sheet>
  );
}

/** Cartons of a usual mix, such as 1-2-3-2-1. */
function Mix({ grid, onAdd }: { grid: Grid; onAdd: (add: Record<string, number>) => void }) {
  const runs = useApi<{ items: SizeRun[] }>('/size-runs').data?.items ?? [];
  const rows = layoutOf(grid.axes, grid.variants);
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState('');
  const [row, setRow] = useState('*');
  const [cartons, setCartons] = useState('1');
  const [left, setLeft] = useState<string[]>([]);
  if (!runs.length) return null;
  if (!open) return <Button kind="secondary" label="Fill with cartons of a usual mix" onPress={() => setOpen(true)} />;
  const mix = runs.find((r) => r.id === run);
  const n = /^\d+$/.test(cartons.trim()) ? Number(cartons) : 0;
  const fill = () => {
    if (!mix) return;
    const add: Record<string, number> = {};
    const missing = new Set<string>();
    for (const r of rows.filter((x) => row === '*' || x.label === row)) for (const z of mix.sizes) {
      const at = r.cells.find((c) => c.size === z.size);
      if (at) add[at.item.id] = (add[at.item.id] ?? 0) + z.qty * n * 1000; else missing.add(z.size);
    }
    setLeft([...missing]);
    onAdd(add);
  };
  return (
    <Panel title="Usual mix"><View style={s.form}>
      <SelectField label="Mix" value={run} onChange={setRun} options={runs.map((r) => ({ value: r.id, label: r.name, sub: r.sizes.map((z) => `${z.size}: ${z.qty}`).join(', ') }))} />
      <TextInput label="Cartons" value={cartons} onChangeText={setCartons} keyboardType="number-pad" error={n ? undefined : 'Enter a whole number'} />
      {rows.length > 1 ? <SelectField label="For" value={row} onChange={setRow} options={[{ value: '*', label: 'Every colour' }, ...rows.map((r) => ({ value: r.label, label: r.label }))]} /> : null}
      <Button kind="secondary" label="Add these cartons" disabled={!mix || !n} onPress={fill} />
      {left.length ? <Notice tone="warning">{`Size ${left.join(', ')} of this mix is not made in every colour and was left out.`}</Notice> : null}
    </View></Panel>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', padding: space.md, gap: space.sm }, cell: { flexBasis: 84, flexGrow: 1, maxWidth: 140 },
  tile: { minHeight: 72, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.lineStrong, borderRadius: radius.md, backgroundColor: color.surface, padding: space.xs }, none: { backgroundColor: color.sunken, borderColor: color.line }, on: { borderColor: color.brand, backgroundColor: color.brandSoft },
  entry: { alignItems: 'center', gap: 2 }, input: { alignSelf: 'stretch', minHeight: TOUCH, textAlign: 'center', borderWidth: 1, borderColor: color.lineStrong, borderRadius: radius.md, backgroundColor: color.surface, color: color.ink, fontFamily: font.medium, fontSize: 17 }, bad: { borderColor: color.danger },
  form: { padding: space.lg, gap: space.lg },
});
