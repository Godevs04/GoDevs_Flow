import { effectivePrice, packPrice } from '@godevsflow/shared/billing';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { ProductDetail, StockPage } from '@/api/types';
import { date, humanize, money, percent, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, MetricSummary, Notice, Panel, Txt } from '@/ui/base';
import { QueryScreen } from '@/ui/screen';
import { color, space } from '@/ui/theme';

function stockNote(held: number, kept: number, level: number) {
  if (held <= 0) return { note: 'Out of stock', tone: 'danger' as const };
  if (level > 0 && held <= level) return { note: 'Reorder now', tone: 'warning' as const };
  return kept ? { note: `${qty(kept)} reserved` } : {};
}

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const q = useApi<ProductDetail>(`/products/${id}`);
  const places = useApi<StockPage>('/stock', { limit: 1 }, { enabled: can('inventory.stock.view') });
  return (
    <QueryScreen query={q}>
      {({ product: p, stock, reserved, batches, serials, variants }) => {
        const held = stock.reduce((n, x) => n + x.qtyMilli, 0);
        const kept = reserved.reduce((n, x) => n + x.qtyMilli, 0);
        const byPlace = [...stock.reduce((m, x) => m.set(x.warehouseId, (m.get(x.warehouseId) ?? 0) + x.qtyMilli), new Map<string, number>())];
        const place = (w: string) => places.data?.warehouses.find((x) => x.id === w)?.name ?? 'Stock location';
        const qtyOf = (b: string) => stock.filter((x) => x.batchId === b).reduce((n, x) => n + x.qtyMilli, 0);
        const live = batches.filter((b) => qtyOf(b.id) > 0);
        return (
          <>
            <View style={s.head}><Txt v="title">{p.name}</Txt><Txt v="small" c={color.ink3}>{p.sku}{p.brand ? ` · ${p.brand}` : ''}</Txt></View>
            <MetricSummary items={[{ label: effectivePrice(p) !== p.salePriceMinor ? `Offer price, usually ${money(p.salePriceMinor)}` : 'Selling price', value: money(effectivePrice(p)), note: p.priceIncludesTax ? 'Including GST' : 'Plus GST' }, ...(p.trackInventory ? [{ label: 'In stock', value: qty(held, p.unit), ...stockNote(held, kept, p.reorderLevelMilli) }] : [])]} />
            {p.drug?.schedule ? <Notice tone="warning">Schedule {p.drug.schedule} medicine. A prescription record is needed to sell it.</Notice> : null}
            {p.mrpMinor && !p.mrpExempt && effectivePrice(p) > p.mrpMinor ? <Notice tone="danger">{`The price is above the MRP of ${money(p.mrpMinor)}, so this cannot be sold. Correct the price or the MRP on the website.`}</Notice> : null}
            {p.packs?.length ? <Panel title="Packs">{p.packs.map((x, i) => <ListItem key={x.id} first={!i} title={x.name} sub={`${qty(x.sizeMilli, p.unit)}${x.forSale ? '' : ', for buying only'}`} value={x.forSale ? money(packPrice(p, x)) : undefined} />)}</Panel> : null}
            {byPlace.length ? <Panel title="By location">{byPlace.map(([w, n], i) => <ListItem key={w} first={!i} title={place(w)} value={qty(n, p.unit)} />)}</Panel> : null}
            <Panel title="Details"><View style={s.pad}>
              <Field label="Type" value={humanize(p.kind)} /><Field label="GST" value={percent(p.taxRate)} />{p.hsn ? <Field label="HSN" value={p.hsn} /> : null}{p.mrpMinor ? <Field label="MRP" value={money(p.mrpMinor)} /> : null}{p.barcode ? <Field label="Barcode" value={p.barcode} /> : null}
              {p.trackInventory ? <Field label="Reorder at" value={qty(p.reorderLevelMilli, p.unit)} /> : null}{Object.entries(p.attributes ?? {}).map(([k, v]) => <Field key={k} label={humanize(k)} value={String(v)} />)}
            </View></Panel>
            {live.length ? <Panel title="Batches">{live.map((b, i) => <ListItem key={b.id} first={!i} title={b.batchNo} sub={b.expiryDate ? `Expires ${date(b.expiryDate)}` : 'No expiry date'} value={qty(qtyOf(b.id), p.unit)} />)}</Panel> : null}
            {serials.length ? <Panel title={`Serial numbers in stock (${serials.length})`}>{serials.slice(0, 50).map((x, i) => <ListItem key={x.id} first={!i} title={x.serialNo} sub={place(x.warehouseId)} />)}</Panel> : null}
            {variants.length ? <Panel title="Variants">{variants.map((x, i) => <ListItem key={x.id} first={!i} title={x.name} sub={x.sku} value={money(x.salePriceMinor)} chevron onPress={() => router.push({ pathname: '/products/[id]', params: { id: x.id } })} />)}</Panel> : null}
            {p.trackInventory && can('inventory.stock.view') ? <Button kind="secondary" label="Stock movements" onPress={() => router.push({ pathname: '/stock/movements', params: { productId: p.id, name: p.name } })} /> : null}
          </>
        );
      }}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { gap: 4 }, pad: { paddingVertical: space.sm } });
