import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Plus, ScanLine, SlidersHorizontal } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { effectivePrice } from '@godevsflow/shared/billing';
import { ApiError } from '@/api/client';
import { useApi, useDebounced, useList } from '@/api/hooks';
import type { Product } from '@/api/types';
import { useWords } from '@/features/home/Trade';
import { categoryOptions, useCategories } from '@/features/items/CategoryField';
import { Thumb } from '@/features/items/Thumb';
import { lookup } from '@/features/sales/ProductSearch';
import { money, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, IconButton, ListItem, StatusBadge, Txt } from '@/ui/base';
import { FilterChips, SearchInput, SelectField } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { PagedList } from '@/ui/screen';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { color, space } from '@/ui/theme';

type Show = 'all' | 'low' | 'archived';
const SORTS = [{ value: 'name', label: 'Name' }, { value: 'newest', label: 'Newest first' }, { value: 'price', label: 'Price, low to high' }, { value: '-price', label: 'Price, high to low' }];
const plain = { categoryId: '', brand: '', sort: 'name' };

export default function Products() {
  const from = useLocalSearchParams<{ show?: Show }>();
  const can = useCan();
  const w = useWords();
  const noun = w.items.toLowerCase();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>(from.show ?? 'all');
  const [f, setF] = useState(plain);
  const [sheet, setSheet] = useState<'scan' | 'filter' | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const term = useDebounced(q.trim());
  const list = useList<Product>('/products', { q: term, categoryId: f.categoryId || undefined, brand: f.brand || undefined, sort: f.sort, low: show === 'low' || undefined, status: show === 'archived' ? 'archived' : undefined });
  const add = can('catalog.product.create');
  const used = [f.categoryId, f.brand, f.sort !== 'name'].filter(Boolean).length;
  const open = (id: string) => router.push({ pathname: '/products/[id]', params: { id } });
  const create = (barcode?: string) => router.push({ pathname: '/products/new', params: barcode ? { barcode } : {} });
  const scanned = async (code: string) => {
    try {
      open((await lookup(code)).product.id);
    } catch (e) {
      if (!add || !(e instanceof ApiError) || e.status !== 404) throw e;
      setUnknown(code);
    }
    return null;
  };
  return (
    <>
      <Stack.Screen options={{ title: w.items, headerRight: add ? () => <IconButton icon={Plus} label={`Add ${w.item.toLowerCase()}`} tint={color.brand} onPress={() => create()} /> : undefined }} />
      <PagedList query={list} noun={noun} render={(p) => <Row p={p} onPress={() => open(p.id)} />}
        header={(
          <>
            <SearchInput value={q} onChange={setQ} placeholder="Search name, SKU or barcode" end={<IconButton icon={ScanLine} label="Scan barcode" tint={color.brand} onPress={() => setSheet('scan')} />} />
            <View style={s.bar}>
              <View style={s.flex}><FilterChips label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'low', label: 'Low stock' }, { value: 'archived', label: 'Archived' }]} /></View>
              <IconButton icon={SlidersHorizontal} label="Filter and sort" badge={used || undefined} tint={color.brand} onPress={() => setSheet('filter')} />
            </View>
          </>
        )}
        empty={term || used || show !== 'all'
          ? <EmptyState title={show === 'low' ? 'Nothing is low on stock' : `No ${noun} found`} body={show === 'low' ? 'Only items with a reorder level are watched.' : 'Check the spelling, change the filter, or scan the barcode.'} />
          : <EmptyState title={`No ${noun} yet`} body="Scan a barcode or add the first one by hand." action={add ? { label: `Add ${w.item.toLowerCase()}`, onPress: () => create() } : undefined} />} />
      <Scanner open={sheet === 'scan'} onClose={() => setSheet(null)} onCode={scanned} />
      <FilterSheet open={sheet === 'filter'} f={f} set={setF} onClose={() => setSheet(null)} />
      <BottomSheet open={!!unknown} title="New barcode" onClose={() => setUnknown(null)} footer={<Button label={`Add ${w.item.toLowerCase()} with this barcode`} onPress={() => { setUnknown(null); create(unknown ?? undefined); }} />}>
        <Txt>{`Nothing here has the barcode ${unknown}.`}</Txt>
      </BottomSheet>
    </>
  );
}

function Row({ p, onPress }: { p: Product; onPress: () => void }) {
  const held = p.stockMilli ?? 0;
  const stock = !p.trackInventory ? null : held <= 0 ? { label: 'Out of stock', tone: 'danger' as const } : p.reorderLevelMilli && held <= p.reorderLevelMilli ? { label: 'Low', tone: 'warning' as const } : null;
  return <ListItem lead={<Thumb url={p.imageUrl} />} title={p.name} sub={[p.sku, p.brand].filter(Boolean).join(' · ')} meta={p.trackInventory ? `${qty(held, p.unit)} in stock` : null} value={money(effectivePrice(p))} badge={stock ? <StatusBadge {...stock} /> : undefined} onPress={onPress} />;
}

function FilterSheet({ open, f, set, onClose }: { open: boolean; f: typeof plain; set: (f: typeof plain) => void; onClose: () => void }) {
  const w = useWords();
  const cats = useCategories().data?.items ?? [];
  const brands = useApi<{ items: string[] }>('/products/brands', undefined, { enabled: open }).data?.items ?? [];
  return (
    <BottomSheet open={open} title="Filter and sort" onClose={onClose} footer={<View style={s.actions}><Button kind="secondary" label="Clear" style={s.flex} onPress={() => set(plain)} /><Button label="Show" style={s.flex} onPress={onClose} /></View>}>
      <SelectField label={w.category} value={f.categoryId} onChange={(categoryId) => set({ ...f, categoryId })} options={[{ value: '', label: 'All' }, ...categoryOptions(cats)]} />
      <SelectField label="Brand" value={f.brand} onChange={(brand) => set({ ...f, brand })} options={[{ value: '', label: 'All' }, ...brands.map((b) => ({ value: b, label: b }))]} />
      <SelectField label="Sort by" value={f.sort} onChange={(sort) => set({ ...f, sort })} options={SORTS} />
    </BottomSheet>
  );
}
const s = StyleSheet.create({ bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm }, flex: { flex: 1 }, actions: { flexDirection: 'row', gap: space.md } });
