import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CookingPot, Plus, Scale, Trash2 } from 'lucide-react';
import { grossWithWastage, MAX_WASTAGE_RATE } from '@godevsflow/shared/billing';
import { useMemo, useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, ProductPicker, QtyInput, SearchInput, StatTile, Table, TableSkeleton, Tabs, Td, Th, qty, toast, type ProductLite } from '../../../ui';

interface Line { productId: string; name?: string; unit?: string; qtyMilli: number; wastageRate?: number; grossQtyMilli?: number; costMinor: number }
interface Row { _id: string; name: string; station?: string; priceMinor: number; netPriceMinor: number; costMinor: number; foodCostPct: number | null; hasRecipe: boolean; ingredients: Line[] }

const pctTone = (p: number | null) => (p === null ? 'text-ink-3' : p > 40 ? 'text-danger' : p > 30 ? 'text-warning' : 'text-positive');

export function RecipesPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'missing' | 'high'>('all');
  const [editing, setEditing] = useState<Row | null>(null);
  const [view, setView] = useState<'dishes' | 'variance'>('dishes');
  const fc = useQuery({ queryKey: ['food-cost'], queryFn: () => tenantApi.get<{ items: Row[] }>('/restaurant/food-cost') });
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (fc.data?.items ?? []).filter((r) => (!s || r.name.toLowerCase().includes(s)) && (filter === 'all' || (filter === 'missing' ? !r.hasRecipe : (r.foodCostPct ?? 0) > 35)));
  }, [fc.data, q, filter]);
  const withRecipe = (fc.data?.items ?? []).filter((r) => r.hasRecipe && r.netPriceMinor);
  const avg = withRecipe.length ? withRecipe.reduce((a, r) => a + r.costMinor, 0) / withRecipe.reduce((a, r) => a + r.netPriceMinor, 0) : null;
  const missing = (fc.data?.items ?? []).filter((r) => !r.hasRecipe).length;

  return (
    <>
      <PageHeader title="Recipes & food cost" description="Map each dish to its ingredients and expected wastage. Every bill then deducts ingredient stock, and food cost is worked out from real purchase cost." />
      <div className="mb-4"><Tabs value={view} onChange={setView} items={[{ value: 'dishes', label: 'Dishes' }, { value: 'variance', label: 'Usage variance' }]} /></div>
      {view === 'variance' ? <Variance /> : <>
      {fc.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <StatTile label="Dishes with a recipe" value={`${withRecipe.length} of ${fc.data.items.length}`} tone="brand" icon={<CookingPot className="size-4" />} sub={missing ? `${missing} still deduct nothing from stock` : 'All dishes mapped'} />
          <StatTile label="Average food cost" value={avg === null ? '—' : `${(avg * 100).toFixed(1)}%`} tone={avg !== null && avg > 0.35 ? 'warning' : 'accent'} sub="Of menu price before GST" />
          <StatTile label="Dishes above 35%" value={String(withRecipe.filter((r) => (r.foodCostPct ?? 0) > 35).length)} tone="danger" sub="Review portion or price" />
        </div>
      )}
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={setQ} placeholder="Search dish" />
          <Tabs value={filter} onChange={setFilter} items={[{ value: 'all', label: 'All' }, { value: 'missing', label: 'No recipe', count: missing }, { value: 'high', label: 'High cost' }]} />
        </div>
        {fc.isLoading ? <TableSkeleton cols={6} /> : fc.isError ? <ErrorState error={fc.error} onRetry={() => fc.refetch()} /> : !rows.length ? (
          <EmptyState icon={<CookingPot className="size-6" />} title={fc.data?.items.length ? 'No dish matches' : 'No menu items yet'} body="Create products of type ‘Menu item’ first, then add their recipes here." />
        ) : (
          <Table>
            <thead><tr><Th>Dish</Th><Th>Station</Th><Th align="right">Menu price</Th><Th align="right">Net of GST</Th><Th align="right">Recipe cost</Th><Th align="right">Food cost</Th><Th align="right">Margin</Th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <motion.tr key={r._id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.012 }} onClick={() => setEditing(r)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setEditing(r)}
                  className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                  <Td><p className="font-medium">{r.name}</p><p className="text-2xs text-ink-3">{r.hasRecipe ? `${r.ingredients.length} ingredients` : <span className="text-warning">No recipe — stock not deducted</span>}</p></Td>
                  <Td className="text-ink-2">{r.station ?? '—'}</Td>
                  <Td align="right">{money(r.priceMinor)}</Td>
                  <Td align="right" className="text-ink-2">{money(r.netPriceMinor)}</Td>
                  <Td align="right">{r.hasRecipe ? money(r.costMinor) : '—'}</Td>
                  <Td align="right"><span className={cn('font-semibold', pctTone(r.hasRecipe ? r.foodCostPct : null))}>{r.hasRecipe && r.foodCostPct !== null ? `${r.foodCostPct}%` : '—'}</span></Td>
                  <Td align="right">{r.hasRecipe ? money(r.netPriceMinor - r.costMinor) : '—'}</Td>
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      </>}
      <RecipeDrawer row={editing} onClose={() => setEditing(null)} editable={can('restaurant.recipe.manage')} />
    </>
  );
}

interface Draft { product: ProductLite | null; productId: string; name?: string; unit?: string; qtyMilli: number | null; wastage: string; unitCostMinor?: number }

/** Percentage text (e.g. "12.5") to RATE_SCALE (1250); blank is 0. */
const toRate = (s: string) => Math.round(Number(s || 0) * 100);

function RecipeDrawer({ row, onClose, editable }: { row: Row | null; onClose: () => void; editable: boolean }) {
  const qc = useQueryClient();
  const [lines, setLines] = useState<Draft[]>([]);
  const [note, setNote] = useState('');
  const [loaded, setLoaded] = useState<string | null>(null);
  if (row && row._id !== loaded) {
    setLoaded(row._id);
    setNote('');
    setLines(row.ingredients.map((l) => {
      const gross = l.grossQtyMilli ?? l.qtyMilli;
      return { product: null, productId: String(l.productId), name: l.name, unit: l.unit, qtyMilli: l.qtyMilli, wastage: l.wastageRate ? String(l.wastageRate / 100) : '', unitCostMinor: gross ? Math.round((l.costMinor * 1000) / gross) : 0 };
    }));
  }
  const lineCost = (l: Draft) => Math.round(((l.unitCostMinor ?? 0) * grossWithWastage(l.qtyMilli ?? 0, toRate(l.wastage))) / 1000);
  const cost = lines.reduce((a, l) => a + lineCost(l), 0);
  const pct = row?.netPriceMinor ? (cost * 100) / row.netPriceMinor : null;
  const save = useMutation({
    mutationFn: () => tenantApi.put(`/products/${row!._id}/recipe`, { ingredients: lines.filter((l) => l.productId && l.qtyMilli).map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, wastageRate: toRate(l.wastage) })), note: note || undefined }),
    onSuccess: () => (toast.success(`Recipe for ${row!.name} saved`), qc.invalidateQueries({ queryKey: ['food-cost'] }), onClose()),
    onError: toast.error,
  });
  const invalid = lines.some((l) => !l.productId || !l.qtyMilli || !(toRate(l.wastage) >= 0 && toRate(l.wastage) <= MAX_WASTAGE_RATE));
  return (
    <Drawer open={Boolean(row)} onClose={onClose} width={620} title={row ? `Recipe · ${row.name}` : ''} subtitle="Net quantity per portion, in the ingredient's stock unit. Wastage % is what is lost in cleaning and cooking; stock is reduced by the gross amount."
      footer={editable ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={invalid} loading={save.isPending} onClick={() => save.mutate()}>Save recipe</Button></> : <Button onClick={onClose}>Close</Button>}>
      {row && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-[14px] bg-gradient-to-br from-brand-soft to-accent-soft p-3 text-center">
            <div><p className="text-2xs text-ink-3">Net price</p><p className="text-[16px] font-semibold tabular">{money(row.netPriceMinor)}</p></div>
            <div><p className="text-2xs text-ink-3">Portion cost</p><p className="text-[16px] font-semibold tabular">{money(cost)}</p></div>
            <div><p className="text-2xs text-ink-3">Food cost</p><p className={cn('text-[16px] font-semibold tabular', pctTone(pct))}>{pct === null ? '—' : `${pct.toFixed(1)}%`}</p></div>
          </div>
          {!lines.length && <EmptyState title="No ingredients yet" body="Add what goes into one plate. Selling this dish will then reduce these from stock." />}
          <ul className="space-y-2">
            {lines.map((l, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_110px_80px_80px_32px] items-center gap-2">
                {l.name && !l.product ? (
                  <div className="truncate rounded-control border border-line bg-sunken/60 px-3 py-2 text-[13px]">{l.name}</div>
                ) : (
                  <ProductPicker kinds="ingredient,raw_material,standard,semi_finished" value={l.product} placeholder="Ingredient"
                    onChange={(p) => setLines(lines.map((x, j) => (j === i ? { ...x, product: p, productId: p?._id ?? '', name: undefined, unit: p?.unit, unitCostMinor: p?.avgCostMinor || p?.purchasePriceMinor || 0 } : x)))} />
                )}
                <QtyInput aria-label="Net quantity per portion" unit={l.unit ?? l.product?.unit} value={l.qtyMilli} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, qtyMilli: v } : x)))} />
                <span className="relative">
                  <Input aria-label="Expected wastage percent" inputMode="decimal" disabled={!editable} className="pr-6 text-right" placeholder="0" value={l.wastage}
                    invalid={toRate(l.wastage) > MAX_WASTAGE_RATE} title={l.qtyMilli ? `Takes ${qty(grossWithWastage(l.qtyMilli, toRate(l.wastage)), l.unit ?? l.product?.unit)} from stock` : undefined}
                    onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, wastage: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) } : x)))} />
                  <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[12px] text-ink-3" aria-hidden>%</span>
                </span>
                <span className="text-right text-[12.5px] text-ink-2 tabular">{money(lineCost(l))}</span>
                {editable ? <button aria-label="Remove ingredient" className="rounded p-1 text-ink-3 hover:text-danger" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button> : <span />}
              </li>
            ))}
          </ul>
          {editable && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, { product: null, productId: '', qtyMilli: null, wastage: '' }])}>Add ingredient</Button>}
          {editable && <Field label="Method / note" optional>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Garnish, plating, batch notes" />}</Field>}
          <p className="text-[12px] text-ink-3">Cost uses each ingredient's moving average purchase cost{lines.some((l) => !l.unitCostMinor) && <> — <Badge tone="warning">some ingredients have no cost yet</Badge></>}. Current stock: {lines.filter((l) => l.product?.stockMilli !== undefined).map((l) => `${l.product!.name} ${qty(l.product!.stockMilli, l.product!.unit)}`).join(', ') || 'shown when picked'}.</p>
        </div>
      )}
    </Drawer>
  );
}

interface VarianceRow { productId: string; name: string; unit?: string; theoreticalMilli: number; wastageMilli: number; countMilli: number; adjustmentMilli: number; actualMilli: number; varianceMilli: number; theoreticalMinor: number; actualMinor: number; varianceMinor: number; variancePct: number | null }

/** Theoretical (recipes × dishes sold) against actual usage (plus wastage entries, count differences and adjustments). */
function Variance() {
  const today = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const q = useQuery({ queryKey: ['food-cost-variance', from, to], queryFn: () => tenantApi.get<{ items: VarianceRow[]; totals: { theoreticalMinor: number; actualMinor: number; varianceMinor: number; variancePct: number | null } }>('/restaurant/food-cost/variance', { from, to }), placeholderData: (p) => p });
  const signed = (m: number, unit?: string) => `${m > 0 ? '+' : m < 0 ? '−' : ''}${qty(Math.abs(m), unit)}`;
  return (
    <>
      {q.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <StatTile label="Theoretical usage" value={money(q.data.totals.theoreticalMinor)} tone="brand" icon={<CookingPot className="size-4" />} sub="What recipes say the dishes sold should use" />
          <StatTile label="Actual usage" value={money(q.data.totals.actualMinor)} tone="accent" icon={<Scale className="size-4" />} sub="Including wastage entries and count differences" />
          <StatTile label="Variance" value={money(q.data.totals.varianceMinor)} tone={q.data.totals.varianceMinor > 0 ? 'danger' : 'neutral'} sub={q.data.totals.variancePct === null ? 'No sales in this period' : `${q.data.totals.variancePct}% over theoretical`} />
        </div>
      )}
      <Panel flush>
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
          <Field label="From">{(f) => <Input {...f} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="To">{(f) => <Input {...f} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />}</Field>
          <p className="max-w-md pb-2 text-[12px] text-ink-3">Record spoilage as a stock adjustment with reason ‘Wastage’, and run stock counts regularly, so the actual figure reflects the kitchen.</p>
        </div>
        {q.isLoading ? <TableSkeleton cols={7} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
          <EmptyState icon={<Scale className="size-6" />} title="No ingredient usage in this period" body="Usage appears once dishes with recipes are sold." />
        ) : (
          <Table>
            <thead><tr><Th>Ingredient</Th><Th align="right">Theoretical</Th><Th align="right">Wastage entries</Th><Th align="right">Count difference</Th><Th align="right">Other adjustments</Th><Th align="right">Actual</Th><Th align="right">Variance</Th></tr></thead>
            <tbody>
              {q.data.items.map((r) => (
                <tr key={r.productId} className="border-b border-line/60">
                  <Td className="font-medium">{r.name}</Td>
                  <Td align="right" className="tabular">{qty(r.theoreticalMilli, r.unit)}<span className="block text-2xs text-ink-3">{money(r.theoreticalMinor)}</span></Td>
                  <Td align="right" className="tabular text-ink-2">{r.wastageMilli ? signed(r.wastageMilli, r.unit) : '—'}</Td>
                  <Td align="right" className="tabular text-ink-2">{r.countMilli ? signed(r.countMilli, r.unit) : '—'}</Td>
                  <Td align="right" className="tabular text-ink-2">{r.adjustmentMilli ? signed(r.adjustmentMilli, r.unit) : '—'}</Td>
                  <Td align="right" className="tabular">{qty(r.actualMilli, r.unit)}<span className="block text-2xs text-ink-3">{money(r.actualMinor)}</span></Td>
                  <Td align="right" className={cn('font-semibold tabular', r.varianceMinor > 0 ? 'text-danger' : r.varianceMinor < 0 ? 'text-positive' : 'text-ink-3')}>
                    {money(r.varianceMinor)}<span className="block text-2xs font-normal">{r.variancePct === null ? 'no recipe usage' : `${r.variancePct > 0 ? '+' : ''}${r.variancePct}%`}</span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
