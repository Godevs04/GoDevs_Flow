import { CONTENT_UNITS, contentLabel, pricePerUnit, SIZE_SYSTEMS, type FoodDetails, type FootwearDetails, type ProductDetails } from '@godevsflow/shared/industry';
import { money } from '../../../lib/format';
import { Field, Input, QtyInput, Select } from '../../../ui';

const GROUPS = { men: 'Men', women: 'Women', unisex: 'Everyone', kids: 'Children' } as const;
type Errors = Record<string, string>;

/** Facts only some trades have. Each section shows when the trade uses it or when the item already has it. */
export function DetailFields({ kind, value, onChange, errors, sizeSystem, has }: { /** What is changed: a style that has sizes, or one of its sizes. */ has?: 'sizes' | 'style'; kind?: 'footwear' | 'food'; value: ProductDetails | null | undefined; onChange: (d: ProductDetails) => void; errors: Errors; sizeSystem: string }) {
  const err = (k: string) => errors[`details.${k}`];
  const shoe: FootwearDetails = value?.footwear ?? {};
  const food: FoodDetails = value?.food ?? {};
  const setShoe = (p: Partial<FootwearDetails>) => onChange({ ...value, footwear: { ...shoe, ...p } });
  const setFood = (p: Partial<FoodDetails>) => onChange({ ...value, food: { ...food, ...p } });
  const text = (k: keyof FootwearDetails & string, label: string, placeholder?: string) => <Field key={k} label={label} optional error={err(`footwear.${k}`)}>{(f) => <Input {...f} value={(shoe[k] as string | undefined) ?? ''} placeholder={placeholder} onChange={(e) => setShoe({ [k]: e.target.value })} />}</Field>;
  return (
    <>
      {(kind === 'footwear' || value?.footwear) && (
        <fieldset className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-3.5 border-t border-line pt-3.5">
          <legend className="sr-only">About the shoe</legend>
          {text('articleNo', 'Article number', 'As on the box')}{text('model', 'Model')}
          {text('type', 'Kind of shoe', 'Sports, formal, sandal')}
          <Field label="For" optional>{(f) => <Select {...f} value={shoe.group ?? ''} onChange={(e) => setShoe({ group: (e.target.value || undefined) as FootwearDetails['group'] })}><option value="">—</option>{Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          <Field label="Sizes are in" error={err('footwear.sizeSystem')} hint={has === 'style' ? 'Set on the style' : has === 'sizes' ? 'For all its sizes. The numbers stay as they are' : undefined}>{(f) => <Select {...f} disabled={has === 'style'} value={shoe.sizeSystem ?? sizeSystem} onChange={(e) => setShoe({ sizeSystem: e.target.value as FootwearDetails['sizeSystem'] })}>{SIZE_SYSTEMS.map((s) => <option key={s}>{s}</option>)}</Select>}</Field>
          {text('upper', 'Upper', 'Leather, mesh, canvas')}{text('sole', 'Sole', 'Rubber, PU, EVA')}{text('season', 'Season')}{text('collection', 'Collection')}
        </fieldset>
      )}
      {(kind === 'food' || value?.food) && (
        <fieldset className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-3.5 border-t border-line pt-3.5">
          <legend className="sr-only">On the pack</legend>
          <Field label="Net content" optional error={err('food.netMilli')} hint="As printed on the pack">{(f) => <QtyInput {...f} value={food.netMilli ?? null} onChange={(v) => setFood({ netMilli: v ?? undefined, netUnit: v ? food.netUnit ?? 'g' : undefined })} />}</Field>
          <Field label="In" error={err('food.netUnit')}>{(f) => <Select {...f} disabled={!food.netMilli} value={food.netUnit ?? 'g'} onChange={(e) => setFood({ netUnit: e.target.value as FoodDetails['netUnit'] })}>{CONTENT_UNITS.map((u) => <option key={u}>{u}</option>)}</Select>}</Field>
          <Field label="Manufacturer" optional>{(f) => <Input {...f} value={food.manufacturer ?? ''} onChange={(e) => setFood({ manufacturer: e.target.value })} />}</Field>
          <Field label="FSSAI number on the pack" optional error={err('food.licenceNo')} hint="14 digits. Kept as written, not checked.">{(f) => <Input {...f} inputMode="numeric" maxLength={14} className="font-mono" value={food.licenceNo ?? ''} onChange={(e) => setFood({ licenceNo: e.target.value.replace(/\D/g, '') })} />}</Field>
          <Field label="Storage" optional className="col-span-2">{(f) => <Input {...f} value={food.storage ?? ''} placeholder="Keep below 8 °C" onChange={(e) => setFood({ storage: e.target.value })} />}</Field>
          <Field label="Good for (days from packing)" optional error={err('food.shelfLifeDays')} hint="Fills in the expiry date when you receive goods">{(f) => <Input {...f} type="number" min={1} value={food.shelfLifeDays ?? ''} onChange={(e) => setFood({ shelfLifeDays: e.target.value ? Number(e.target.value) : undefined })} />}</Field>
        </fieldset>
      )}
    </>
  );
}

/** Empty answers are left out; a section without answers is not kept. */
export function cleanDetails(d: ProductDetails | null | undefined): ProductDetails | null {
  const part = (x: object | undefined) => { const e = Object.entries(x ?? {}).filter(([, v]) => v !== '' && v !== undefined && v !== null); return e.length ? Object.fromEntries(e) : undefined; };
  const out = { footwear: part(d?.footwear), food: part(d?.food) } as ProductDetails;
  const byPrice = d?.gstByPrice === undefined ? {} : { gstByPrice: d.gstByPrice };
  return out.footwear || out.food || 'gstByPrice' in byPrice ? { ...(out.footwear ? { footwear: out.footwear } : {}), ...(out.food ? { food: out.food } : {}), ...byPrice } : null;
}

export function detailRows(d: ProductDetails | null | undefined, priceMinor: number): [string, string][] {
  const [s, f] = [d?.footwear, d?.food];
  const each = f && pricePerUnit(priceMinor, f);
  return ([
    ['Article number', s?.articleNo], ['Model', s?.model], ['Kind', s?.type], ['For', s?.group && GROUPS[s.group]], ['Sizes', s?.sizeSystem], ['Upper', s?.upper], ['Sole', s?.sole], ['Season', s?.season], ['Collection', s?.collection],
    ['Net content', contentLabel(f)], ['Price per ' + (each?.unit ?? ''), each ? money(each.minor) : ''], ['Manufacturer', f?.manufacturer], ['FSSAI no. on pack', f?.licenceNo], ['Storage', f?.storage],
  ] as [string, string | undefined][]).filter((x): x is [string, string] => Boolean(x[1]));
}
