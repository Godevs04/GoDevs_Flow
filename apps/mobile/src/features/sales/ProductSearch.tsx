import { ScanLine } from 'lucide-react-native';
import { effectivePrice, packPrice } from '@godevsflow/shared/billing';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useDebounced } from '@/api/hooks';
import type { Page, Product } from '@/api/types';
import { SizePickSheet, SizeQtySheet, type SizePick } from '@/features/sizes';
import { isDesign, needsSize, useNewItem } from '@/features/trade';
import { money, qty } from '@/lib/format';
import { useSession } from '@/session/store';
import { IconButton, ListItem, Panel, StatusBadge } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

/** `unitId` is the pack that was scanned or chosen; without it the item is counted in single units. */
export interface Found { product: Product; qtyMilli?: number; serialNo?: string; unitId?: string }
export const lookup = (code: string) => api.get<Found>('/products/lookup', { code });

export function ProductItem({ p, onPress, first, price = true }: { p: Product; onPress: () => void; first?: boolean; price?: boolean }) {
  const out = p.trackInventory && (p.stockMilli ?? 0) <= 0;
  return <ListItem first={first} title={p.name} sub={p.variantCount ? `${p.variantCount} sizes and colours` : p.sku} meta={p.trackInventory ? (out ? 'Out of stock' : `${qty(p.stockMilli ?? 0, p.unit)} in stock`) : null} value={price ? money(effectivePrice(p)) : undefined} badge={price && effectivePrice(p) !== p.salePriceMinor ? <StatusBadge label="Offer" tone="positive" /> : undefined} onPress={onPress} />;
}

export interface Many { /** What was entered before, by item. */ start?: Record<string, number>; action: string; onDone: (picks: SizePick[]) => void }
/** Sizes of a style: one to sell, or a quantity for each one. Items with serial numbers are always chosen one by one. */
export function SizeSheet({ product, many, branchId, onClose, onPick }: { product: Product; many?: Many; branchId?: string | null; onClose: () => void; onPick: (p: Product) => void }) {
  const here = useSession((s) => s.branchId);
  return many && product.tracking !== 'serial' ? <SizeQtySheet product={product} start={many.start} action={many.action} onClose={onClose} onDone={(x) => { onClose(); many.onDone(x); }} />
    : <SizePickSheet product={product} branchId={branchId === undefined ? here : branchId} onClose={onClose} onPick={(p) => { onClose(); onPick(p); }} />;
}

/** Search box, scanner and results in one, used by billing and stock forms. With `many`, a style asks for a quantity of each size. */
export function ProductSearch({ onPick, sellable, price, many }: { onPick: (f: Found) => string | null | void; sellable?: boolean; price?: boolean; many?: Many }) {
  const [style, setStyle] = useState<Product | null>(null);
  // A size or a colour is looked for among the single items, not among the styles.
  const styles = useNewItem()?.details === 'footwear';
  const sized = (p: Product) => (many ? isDesign(p) : needsSize(p));
  const [q, setQ] = useState('');
  const [scan, setScan] = useState(false);
  const [units, setUnits] = useState<Product | null>(null);
  const packs = (p: Product) => (sellable && p.tracking !== 'serial' ? (p.packs ?? []).filter((x) => x.forSale) : []);
  const tap = (p: Product) => (sized(p) ? setStyle(p) : packs(p).length ? setUnits(p) : void onPick({ product: p }));
  const choose = (unitId?: string) => { if (units) onPick({ product: units, unitId }); setUnits(null); };
  const term = useDebounced(q.trim());
  const list = useApi<Page<Product>>('/products', { q: term, limit: 40, ...(styles && !term ? { designs: true } : {}), ...(sellable ? { sellable: true } : {}) }, { keep: true });
  return (
    <View style={s.fill}>
      <View style={s.head}><SearchInput value={q} onChange={setQ} placeholder="Search name, SKU or barcode" end={<IconButton icon={ScanLine} label="Scan barcode" tint={color.brand} onPress={() => setScan(true)} />} /></View>
      <FlatList
        data={list.data?.items ?? []} keyExtractor={(p) => p.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" windowSize={7}
        renderItem={({ item }) => <ProductItem p={item} price={price} onPress={() => tap(item)} />}
        ListEmptyComponent={<View style={s.head}>{list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.isPending ? <Skeleton /> : <EmptyState title="No product found" body="Check the spelling, or scan the barcode." />}</View>}
      />
      {units ? (
        <BottomSheet open title={units.name} onClose={() => setUnits(null)}>
          <Panel>
            <ListItem first title={`1 ${units.unit}`} value={money(effectivePrice(units))} onPress={() => choose()} />
            {packs(units).map((x) => <ListItem key={x.id} title={`1 ${x.name}`} sub={qty(x.sizeMilli, units.unit)} value={money(packPrice(units, x))} onPress={() => choose(x.id)} />)}
          </Panel>
        </BottomSheet>
      ) : null}
      {style ? <SizeSheet product={style} many={many} onClose={() => setStyle(null)} onPick={(product) => void onPick({ product })} /> : null}
      <Scanner open={scan} keepOpen onClose={() => setScan(false)} onCode={async (code) => { const f = await lookup(code); if (sized(f.product)) { setStyle(f.product); return 'Choose the size after closing the scanner'; } return onPick(f) ?? `${f.product.name} added`; }} />
    </View>
  );
}
const s = StyleSheet.create({ fill: { flex: 1 }, head: { padding: space.lg, paddingBottom: space.md } });
