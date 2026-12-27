import { effectivePrice } from '@godevsflow/shared/billing';
import { compareSizes, experienceFor, isColourAxis, isSizeAxis, SIZE_GROUPS, USUAL_SIZES, variantLabel } from '@godevsflow/shared/industry';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { Product, ProductDetail } from '@/api/types';
import { readAttributes, signedMinor, type Attribute } from '@/features/items/form';
import { useNewItem, useTradeRules } from '@/features/trade';
import { money } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { FilterChips, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

export default function Variants() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const q = useApi<ProductDetail>(`/products/${id}`);
  if (!can('catalog.product.create')) return <Screen><PermissionDeniedState /></Screen>;
  if (q.isError) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  if (!q.data) return <Screen><Skeleton /></Screen>;
  return <Form detail={q.data} />;
}

function Form({ detail: { product: p, variants } }: { detail: ProductDetail }) {
  const industry = useSession((s) => s.session?.organization.industry);
  const [rows, setRows] = useState<Attribute[]>(() => {
    // The names already used on this item come first, so new sizes join the old ones.
    const names = [...new Set(variants.flatMap((v) => Object.keys(v.attributes ?? {})))];
    const usual = names.length ? names : experienceFor(industry)?.newItem.variants ?? [];
    return (usual.length ? usual : ['Size']).slice(0, 4).map((name) => ({ name, values: '' }));
  });
  const shoes = useNewItem()?.details === 'footwear';
  const rules = useTradeRules();
  const system = p.details?.footwear?.sizeSystem ?? rules.sizeSystem;
  const usual = SIZE_GROUPS.map((g) => ({ value: USUAL_SIZES[system][g].join(', '), label: `${{ men: 'Men', women: 'Women', unisex: 'Everyone', kids: 'Children' }[g]} ${USUAL_SIZES[system][g][0]} to ${USUAL_SIZES[system][g].at(-1)}` }));
  // Sizes and colours that are there already, to add a new colour in the same sizes.
  const known = (name: string) => [...new Set(variants.map((v) => v.attributes?.[name]).filter((v): v is string => !!v))].sort(isSizeAxis(name) ? compareSizes : undefined).join(', ');
  const [deltas, setDeltas] = useState<Record<string, string>>({});
  const [pricing, setPricing] = useState(false);
  const { attributes, combos, problem } = readAttributes(rows);
  const values = [...new Set(Object.values(attributes).flat())];
  const amounts: Record<string, number | null> = Object.fromEntries(values.map((v) => [v, signedMinor(deltas[v] ?? '')]));
  const badPrice = values.some((v) => amounts[v] === null);
  const priceOf = (c: string[]) => Math.max(0, p.salePriceMinor + c.reduce((a, v) => a + (amounts[v] ?? 0), 0));
  const upd = (i: number, x: Partial<Attribute>) => { setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r))); if (save.isError) save.reset(); };
  const save = useWrite((b: object) => api.post<{ created: number; items: Product[] }>(`/products/${p.id}/variants`, b), (r) => {
    toast(r.created ? `${r.created} ${r.created === 1 ? 'variant' : 'variants'} added` : 'All of these already exist. Nothing was added.');
    router.back();
  });
  const extra = Object.fromEntries(Object.entries(amounts).filter(([, v]) => v));
  return (
    <Screen footer={<Button label={combos.length ? `Add ${combos.length} ${combos.length === 1 ? 'variant' : 'variants'}` : 'Add variants'} disabled={!combos.length || !!problem || badPrice} loading={save.isPending} onPress={() => save.mutate({ attributes, ...(Object.keys(extra).length ? { priceDeltaMinor: extra } : {}) })} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <View><Txt v="heading">{p.name}</Txt><Txt v="small" c={color.ink3}>One item is made for every combination, with its own SKU, barcode, price and stock. The rest is copied from this item. Combinations you already have are left alone.</Txt></View>
      {rows.map((r, i) => (
        <Panel key={i}><View style={s.group}>
          <TextInput label="What differs" hint="Size, colour, storage" value={r.name} onChangeText={(name) => upd(i, { name })} maxLength={30} />
          <TextInput label="Values, with commas between" value={r.values} onChangeText={(v) => upd(i, { values: v })} placeholder={isColourAxis(r.name) ? 'Black, Brown' : shoes ? '6, 7, 8, 9, 10' : 'S, M, L'} autoCapitalize="words" />
          {shoes && isSizeAxis(r.name) ? <FilterChips label={`Usual sizes in ${system}`} value={r.values} onChange={(v: string) => upd(i, { values: v })} options={usual} /> : null}
          {known(r.name) && r.values !== known(r.name) ? <TextLink label={`Use the ones already there: ${known(r.name)}`} onPress={() => upd(i, { values: known(r.name) })} /> : null}
          {rows.length > 1 ? <TextLink label="Remove" onPress={() => setRows(rows.filter((_, j) => j !== i))} /> : null}
        </View></Panel>
      ))}
      {rows.length < 4 ? <Button kind="secondary" label="Add another difference" onPress={() => setRows([...rows, { name: '', values: '' }])} /> : null}
      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      {values.length ? pricing ? (
        <Panel title="Price difference"><View style={s.group}>
          <Txt v="small" c={color.ink3}>{`Added to ${money(p.salePriceMinor)}. Use a minus for less.`}</Txt>
          {values.map((v) => <TextInput key={v} label={v} prefix="₹" value={deltas[v] ?? ''} onChangeText={(t) => setDeltas({ ...deltas, [v]: t })} keyboardType="numbers-and-punctuation" placeholder="0" error={amounts[v] === null ? 'Enter an amount such as 50 or -20' : undefined} />)}
        </View></Panel>
      ) : <Button kind="secondary" label="Set different prices" onPress={() => setPricing(true)} /> : null}
      {combos.length && !problem ? <Panel title="What will be added">{combos.slice(0, 30).map((c, i) => <ListItem key={c.join('/')} first={!i} title={c.join(' / ')} value={money(priceOf(c))} />)}{combos.length > 30 ? <ListItem title={`and ${combos.length - 30} more`} /> : null}</Panel> : null}
      {variants.length ? <Panel title="Already there">{variants.slice(0, 30).map((v, i) => <ListItem key={v.id} first={!i} title={variantLabel(v)} value={money(effectivePrice(v))} />)}</Panel> : null}
    </Screen>
  );
}
const s = StyleSheet.create({ group: { padding: space.lg, gap: space.lg } });
