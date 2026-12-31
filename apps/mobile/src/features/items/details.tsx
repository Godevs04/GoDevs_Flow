import { CONTENT_UNITS, contentLabel, pricePerUnit, SIZE_SYSTEMS, type FoodDetails, type FootwearDetails, type ProductDetails } from '@godevsflow/shared/industry';
import { StyleSheet, View } from 'react-native';
import { useNewItem, useTradeRules } from '@/features/trade';
import { money, toMilli } from '@/lib/format';
import { Panel } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { space } from '@/ui/theme';

const GROUPS = { men: 'Men', women: 'Women', unisex: 'Everyone', kids: 'Children' } as const;
type Texts = Record<string, string>;
/** What was typed, by section. Everything is text until it is sent. */
export interface DetailForm { footwear: Texts; food: Texts; /** Shoes and clothes: the GST rate follows the price. False undoes it. */ gstByPrice?: boolean }
const str = (o: object | undefined): Texts => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
export const detailForm = (d: ProductDetails | null | undefined): DetailForm => {
  const { netMilli, ...food } = d?.food ?? {};
  return { footwear: str(d?.footwear), food: { ...str(food), ...(netMilli ? { net: String(netMilli / 1000) } : {}) }, ...(d?.gstByPrice ? { gstByPrice: true } : {}) };
};
/** Empty answers are left out, and a section without answers is not kept. */
export function readDetails(f: DetailForm): { details: ProductDetails | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const full = (t: Texts) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)) as Texts;
  const shoe = full(f.footwear);
  const { net, netUnit, shelfLifeDays, ...rest } = full(f.food);
  const netMilli = net ? toMilli(net) : null;
  if (net && !netMilli) errors['details.food.netMilli'] = 'Enter a number such as 500';
  const days = shelfLifeDays ? Number(shelfLifeDays) : null;
  if (days !== null && !(Number.isInteger(days) && days > 0 && days <= 3650)) errors['details.food.shelfLifeDays'] = 'Whole days, up to 3650';
  if (rest.licenceNo && !/^\d{14}$/.test(rest.licenceNo)) errors['details.food.licenceNo'] = 'The licence number on the pack has 14 digits';
  const food = { ...rest, ...(netMilli ? { netMilli, netUnit: netUnit ?? 'g' } : {}), ...(days ? { shelfLifeDays: days } : {}) };
  const out = { ...(Object.keys(shoe).length ? { footwear: shoe as FootwearDetails } : {}), ...(Object.keys(food).length ? { food: food as FoodDetails } : {}), ...(f.gstByPrice === undefined ? {} : { gstByPrice: f.gstByPrice }) };
  return { details: Object.keys(out).length ? out : null, errors };
}

/** Facts only some trades have. A section shows when the trade uses it, or when the item already has it. */
export function DetailFields({ value: f, onChange, errors, has }: { /** What is changed: a style that has sizes, or one of its sizes. */ has?: 'sizes' | 'style'; value: DetailForm; onChange: (f: DetailForm) => void; errors: Record<string, string> }) {
  const kind = useNewItem()?.details;
  const { sizeSystem } = useTradeRules();
  const shoe = kind === 'footwear' || Object.keys(f.footwear).length > 0;
  const food = kind === 'food' || Object.keys(f.food).length > 0;
  const text = (part: 'footwear' | 'food', key: string, label: string, more: Partial<Parameters<typeof TextInput>[0]> = {}) => <TextInput label={`${label} (optional)`} value={f[part][key] ?? ''} onChangeText={(v) => onChange({ ...f, [part]: { ...f[part], [key]: v } })} error={errors[`details.${part}.${key === 'net' ? 'netMilli' : key}`]} maxLength={60} {...more} />;
  const pick = (part: 'footwear' | 'food', key: string, label: string, options: { value: string; label: string }[], usual = '') => <SelectField label={label} value={f[part][key] ?? usual} options={options} onChange={(v) => onChange({ ...f, [part]: { ...f[part], [key]: v } })} />;
  return (
    <>
      {shoe ? (
        <Panel title="About the shoe"><View style={s.group}>
          {text('footwear', 'articleNo', 'Article number', { hint: 'As on the box', maxLength: 40, autoCapitalize: 'characters' })}
          {text('footwear', 'type', 'Kind of shoe', { placeholder: 'Sports, formal, sandal', maxLength: 40 })}
          {pick('footwear', 'group', 'For (optional)', [{ value: '', label: 'Not given' }, ...Object.entries(GROUPS).map(([value, label]) => ({ value, label }))])}
          <SelectField label="Sizes are in" value={f.footwear.sizeSystem ?? sizeSystem} options={SIZE_SYSTEMS.filter((x) => has !== 'style' || x === (f.footwear.sizeSystem ?? sizeSystem)).map((x) => ({ value: x, label: x }))} error={errors['details.footwear.sizeSystem']}
            hint={has === 'style' ? 'Set on the style' : has === 'sizes' ? 'For all its sizes. The numbers stay as they are' : undefined} onChange={(v) => onChange({ ...f, footwear: { ...f.footwear, sizeSystem: v } })} />
          {text('footwear', 'model', 'Model')}{text('footwear', 'upper', 'Upper', { placeholder: 'Leather, mesh, canvas' })}{text('footwear', 'sole', 'Sole', { placeholder: 'Rubber, PU, EVA' })}{text('footwear', 'season', 'Season', { maxLength: 40 })}{text('footwear', 'collection', 'Collection')}
        </View></Panel>
      ) : null}
      {food ? (
        <Panel title="On the pack"><View style={s.group}>
          {text('food', 'net', 'Net content', { hint: 'As printed on the pack', keyboardType: 'decimal-pad' })}
          {f.food.net?.trim() ? pick('food', 'netUnit', 'In', CONTENT_UNITS.map((x) => ({ value: x, label: x })), 'g') : null}
          {text('food', 'manufacturer', 'Manufacturer', { maxLength: 120 })}
          {text('food', 'licenceNo', 'FSSAI number on the pack', { hint: '14 digits. Kept as written, not checked', keyboardType: 'number-pad', maxLength: 14 })}
          {text('food', 'storage', 'Storage', { placeholder: 'Keep below 8 °C', maxLength: 160 })}
          {text('food', 'shelfLifeDays', 'Good for, in days from packing', { hint: 'Fills in the expiry date when you receive goods', keyboardType: 'number-pad', maxLength: 4 })}
        </View></Panel>
      ) : null}
    </>
  );
}

export function detailRows(d: ProductDetails | null | undefined, priceMinor: number): [string, string][] {
  const [x, f] = [d?.footwear, d?.food];
  const each = f && pricePerUnit(priceMinor, f);
  return ([
    ['Article number', x?.articleNo], ['Model', x?.model], ['Kind', x?.type], ['For', x?.group && GROUPS[x.group]], ['Sizes', x?.sizeSystem], ['Upper', x?.upper], ['Sole', x?.sole], ['Season', x?.season], ['Collection', x?.collection],
    ['Net content', contentLabel(f)], [`Price per ${each?.unit ?? ''}`, each ? money(each.minor) : ''], ['Manufacturer', f?.manufacturer], ['FSSAI no. on pack', f?.licenceNo], ['Storage', f?.storage],
  ] as [string, string | undefined][]).filter((r): r is [string, string] => !!r[1]);
}
const s = StyleSheet.create({ group: { padding: space.lg, gap: space.lg } });
