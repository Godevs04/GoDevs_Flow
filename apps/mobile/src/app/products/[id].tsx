import { variantLabel } from '@godevsflow/shared/industry';
import { effectivePrice, followsPrice, GST_BY_PRICE_LABEL } from '@godevsflow/shared/billing';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { Product, ProductDetail, StockPage } from '@/api/types';
import { useCategories } from '@/features/items/CategoryField';
import { BatchSheet } from '@/features/batches';
import { detailRows } from '@/features/items/details';
import { KINDS } from '@/features/items/form';
import { ItemPhoto } from '@/features/items/ItemPhoto';
import { PacksPanel } from '@/features/items/PackSheet';
import { Thumb } from '@/features/items/Thumb';
import { freeAt, SizeStock, useGrid } from '@/features/sizes';
import { BATCH_STATUS, isDesign } from '@/features/trade';
import { date, humanize, money, percent, qty } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, Field, IconButton, ListItem, MetricSummary, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { QueryScreen } from '@/ui/screen';
import { ConfirmationDialog, toast } from '@/ui/sheet';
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
  const [batch, setBatch] = useState<string | null>(null);
  const places = useApi<StockPage>('/stock', { limit: 1 }, { enabled: can('inventory.stock.view') });
  // The server makes variants only from the main item.
  const mayAdd = (p: Product) => can('catalog.product.create') && p.kind !== 'service' && p.status !== 'archived' && (!p.variantGroupId || p.variantGroupId === p.id);
  const add = (main: string) => router.push({ pathname: '/products/variants/[id]', params: { id: main } });
  const cats = useCategories().data?.items;
  const edit = can('catalog.product.edit') && q.data?.product.status !== 'archived';
  return (
    <>
    <Stack.Screen options={{ headerRight: edit ? () => <IconButton icon={Pencil} label="Edit item" tint={color.brand} onPress={() => router.push({ pathname: '/products/edit/[id]', params: { id } })} /> : undefined }} />
    <QueryScreen query={q}>
      {({ product: p, stock, reserved, batches, serials, variants }) => {
        const held = stock.reduce((n, x) => n + x.qtyMilli, 0);
        const kept = reserved.reduce((n, x) => n + x.qtyMilli, 0);
        const byPlace = [...stock.reduce((m, x) => m.set(x.warehouseId, (m.get(x.warehouseId) ?? 0) + x.qtyMilli), new Map<string, number>())];
        const place = (w: string) => places.data?.warehouses.find((x) => x.id === w)?.name ?? 'Stock location';
        const qtyOf = (b: string) => stock.filter((x) => x.batchId === b).reduce((n, x) => n + x.qtyMilli, 0);
        const style = isDesign(p) && variants.length > 0;
        const sized = style && variants.some((x) => Object.keys(x.attributes ?? {}).length > 0);
        const live = batches.filter((b) => qtyOf(b.id) > 0);
        return (
          <>
            <View style={s.head}><Txt v="title">{p.name}</Txt><Txt v="small" c={color.ink3}>{p.sku}{p.brand ? ` · ${p.brand}` : ''}</Txt></View>
            <MetricSummary items={[{ label: effectivePrice(p) !== p.salePriceMinor ? `Offer price, usually ${money(p.salePriceMinor)}` : 'Selling price', value: money(effectivePrice(p)), note: p.priceIncludesTax ? 'Including GST' : 'Plus GST' }, ...(p.trackInventory && !(style && held <= 0) ? [{ label: 'In stock', value: qty(held, p.unit), ...stockNote(held, kept, p.reorderLevelMilli) }] : [])]} />
            {p.status === 'archived' ? <Notice tone="warning">This item is archived. It cannot be billed or received.</Notice> : null}
            <ItemPhoto product={p} />
            {p.drug?.schedule ? <Notice tone="warning">Schedule {p.drug.schedule} medicine. A prescription record is needed to sell it.</Notice> : null}
            {p.mrpMinor && !p.mrpExempt && effectivePrice(p) > p.mrpMinor ? <Notice tone="danger">{`The price is above the MRP of ${money(p.mrpMinor)}, so this cannot be sold. Correct the price or the MRP.`}</Notice> : null}
            <PacksPanel product={p} />
            {sized ? <Sizes id={p.id} /> : null}
            {byPlace.length && !(style && held <= 0) ? <Panel title="By location">{byPlace.map(([w, n], i) => <ListItem key={w} first={!i} title={place(w)} value={qty(n, p.unit)} />)}</Panel> : null}
            <Panel title="Details"><View style={s.pad}>
              <Field label="Type" value={KINDS.find((k) => k.value === p.kind)?.label ?? humanize(p.kind)} /><Field label="GST" value={followsPrice(p) ? GST_BY_PRICE_LABEL : percent(p.taxRate)} />{p.hsn ? <Field label="HSN" value={p.hsn} /> : null}{p.mrpMinor ? <Field label="MRP" value={money(p.mrpMinor)} /> : null}{p.barcode ? <Field label="Barcode" value={p.barcode} /> : null}
              {p.trackInventory ? <Field label="Reorder at" value={qty(p.reorderLevelMilli, p.unit)} /> : null}{p.categoryId ? <Field label="Category" value={cats?.find((c) => c.id === p.categoryId)?.name ?? '—'} /> : null}{p.wholesalePriceMinor ? <Field label="Wholesale" value={money(p.wholesalePriceMinor)} /> : null}{(p.avgCostMinor && !(style && held <= 0)) || p.purchasePriceMinor ? <Field label={p.avgCostMinor && !(style && held <= 0) ? 'Average cost' : 'Purchase price'} value={money((!(style && held <= 0) && p.avgCostMinor) || p.purchasePriceMinor)} /> : null}{p.warrantyMonths ? <Field label="Warranty" value={`${p.warrantyMonths} months`} /> : null}{p.nonReturnable ? <Field label="Returns" value="Not accepted" /> : null}{p.description ? <Field label="Description" value={p.description} /> : null}
              {detailRows(p.details, effectivePrice(p)).map(([k, v]) => <Field key={k} label={k} value={v} />)}
              {Object.entries(p.attributes ?? {}).map(([k, v]) => <Field key={k} label={humanize(k)} value={String(v)} />)}
            </View></Panel>
            {live.length ? <Panel title="Batches">{live.map((b, i) => <ListItem key={b.id} first={!i} title={b.batchNo} sub={b.expiryDate ? `Expires ${date(b.expiryDate)}` : b.bestBeforeDate ? `Best before ${date(b.bestBeforeDate)}` : 'No expiry date'} value={qty(qtyOf(b.id), p.unit)} badge={b.status && b.status !== 'active' ? <StatusBadge {...BATCH_STATUS[b.status]} /> : undefined} chevron={can('inventory.stock.view')} onPress={can('inventory.stock.view') ? () => setBatch(b.id) : undefined} />)}</Panel> : null}
            {serials.length ? <Panel title={`Serial numbers in stock (${serials.length})`}>{serials.slice(0, 50).map((x, i) => <ListItem key={x.id} first={!i} title={x.serialNo} sub={place(x.warehouseId)} />)}</Panel> : null}
            {variants.length ? <Panel title="Variants" action={mayAdd(p) ? <TextLink label="Add more" onPress={() => add(p.id)} /> : undefined}>{variants.map((x, i) => <ListItem key={x.id} first={!i} lead={<Thumb url={x.imageUrl} />} title={variantLabel(x)} sub={x.sku} meta={x.trackInventory === false ? null : `${qty(x.stockMilli ?? 0, x.unit)} in stock`} value={money(x.salePriceMinor)} chevron onPress={() => router.push({ pathname: '/products/[id]', params: { id: x.id } })} />)}</Panel>
              : mayAdd(p) ? <Button kind="secondary" label="Add sizes, colours or other variants" onPress={() => add(p.id)} /> : null}
            {p.trackInventory && can('inventory.stock.view') ? <Button kind="secondary" label="Stock movements" onPress={() => router.push({ pathname: '/stock/movements', params: { productId: p.id, name: p.name } })} /> : null}
            {can('catalog.product.delete') ? <Archive product={p} /> : null}
          </>
        );
      }}
    </QueryScreen>
    {batch ? <BatchSheet id={batch} onClose={() => setBatch(null)} /> : null}
    </>
  );
}

/** Every size and colour with what is free here, and in the other branches. A size opens its own page. */
function Sizes({ id }: { id: string }) {
  const branchId = useSession((x) => x.branchId);
  const g = useGrid(id).data;
  if (!g?.variants.length) return null;
  const free = g.variants.reduce((a, v) => { const f = freeAt(g, v, branchId); return { here: a.here + f.here, other: a.other + f.other }; }, { here: 0, other: 0 });
  return (
    <>
      <View style={s.head}><Txt v="heading" accessibilityRole="header">Free to sell</Txt><Txt v="small" c={color.ink3}>{`${qty(free.here, g.main.unit)} ${branchId ? 'here' : 'in all'}${free.other > 0 ? `, ${qty(free.other)} in other branches` : ''}. Tap a size to open it.`}</Txt></View>
      <SizeStock grid={g} branchId={branchId} onPick={(v) => router.push({ pathname: '/products/[id]', params: { id: v.id } })} />
    </>
  );
}

/** Taking an item out of use, or back into it. Nothing already saved changes. */
function Archive({ product: p }: { product: Product }) {
  const [ask, setAsk] = useState(false);
  const back = p.status === 'archived';
  const go = useWrite(() => api.post(`/products/${p.id}/archive`, { restore: back }), () => { setAsk(false); toast(`${p.name} ${back ? 'is in use again' : 'archived'}`); });
  return (
    <>
      <Button kind={back ? 'secondary' : 'quiet'} label={back ? 'Use this item again' : 'Archive this item'} onPress={() => setAsk(true)} />
      <ConfirmationDialog open={ask} danger={!back} title={back ? `Use ${p.name} again?` : `Archive ${p.name}?`} body={back ? 'It comes back to billing and search.' : 'It disappears from billing and search. Past bills, stock history and reports keep it.'} confirm={back ? 'Use again' : 'Archive'} loading={go.isPending} onClose={() => { setAsk(false); go.reset(); }} onConfirm={() => go.mutate(undefined)}>
        {go.isError ? <Notice tone="danger">{writeError(go.error)}</Notice> : null}
      </ConfirmationDialog>
    </>
  );
}
const s = StyleSheet.create({ head: { gap: 4 }, pad: { paddingVertical: space.sm } });
