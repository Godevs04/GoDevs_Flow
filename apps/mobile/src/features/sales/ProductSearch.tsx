import { ScanLine } from 'lucide-react-native';
import { effectivePrice, packPrice } from '@godevsflow/shared/billing';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useDebounced } from '@/api/hooks';
import type { Page, Product } from '@/api/types';
import { money, qty } from '@/lib/format';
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
  return <ListItem first={first} title={p.name} sub={p.sku} meta={p.trackInventory ? (out ? 'Out of stock' : `${qty(p.stockMilli ?? 0, p.unit)} in stock`) : null} value={price ? money(effectivePrice(p)) : undefined} badge={price && effectivePrice(p) !== p.salePriceMinor ? <StatusBadge label="Offer" tone="positive" /> : undefined} onPress={onPress} />;
}

/** Search box, scanner and results in one, used by billing and stock forms. */
export function ProductSearch({ onPick, sellable, price }: { onPick: (f: Found) => string | null | void; sellable?: boolean; price?: boolean }) {
  const [q, setQ] = useState('');
  const [scan, setScan] = useState(false);
  const [units, setUnits] = useState<Product | null>(null);
  const packs = (p: Product) => (sellable && p.tracking !== 'serial' ? (p.packs ?? []).filter((x) => x.forSale) : []);
  const tap = (p: Product) => (packs(p).length ? setUnits(p) : void onPick({ product: p }));
  const choose = (unitId?: string) => { if (units) onPick({ product: units, unitId }); setUnits(null); };
  const term = useDebounced(q.trim());
  const list = useApi<Page<Product>>('/products', { q: term, limit: 40, ...(sellable ? { sellable: true } : {}) }, { keep: true });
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
      <Scanner open={scan} keepOpen onClose={() => setScan(false)} onCode={async (code) => { const f = await lookup(code); return onPick(f) ?? `${f.product.name} added`; }} />
    </View>
  );
}
const s = StyleSheet.create({ fill: { flex: 1 }, head: { padding: space.lg, paddingBottom: space.md } });
