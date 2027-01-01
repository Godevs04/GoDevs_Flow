/** What the item form holds and what it sends. The server checks everything again; this only catches typing mistakes early. */
import type { CustomFieldDef } from '@godevsflow/shared/customization';
import { BY_PRICE, chooseGst, gstRule } from '@godevsflow/shared/billing';
import { experienceFor } from '@godevsflow/shared/industry';
import type { Product } from '@/api/types';
import { toMilli, toMinor } from '@/lib/format';
import { detailForm, readDetails, type DetailForm } from './details';

export const KINDS = Object.entries({ standard: 'Stock item', service: 'Service', menu_item: 'Menu item', ingredient: 'Ingredient', raw_material: 'Raw material', finished_good: 'Finished good', semi_finished: 'Semi-finished', medicine: 'Medicine' }).map(([value, label]) => ({ value, label }));

export interface ItemForm {
  name: string; barcode: string; sku: string; kind: string; categoryId: string; brand: string; description: string;
  salePrice: string; mrp: string; mrpExempt: boolean; wholesale: string; cost: string; taxRate: number; priceIncludesTax: boolean; hsn: string;
  unit: string; trackInventory: boolean; tracking: 'none' | 'batch' | 'serial'; reorderLevel: string; reorderQty: string;
  isWeighed: boolean; pluCode: string; warrantyMonths: string; nonReturnable: boolean;
  generic: string; schedule: string; station: string; foodType: string;
  custom: Record<string, unknown>; details: DetailForm;
}
const money = (v?: number | null) => (v == null ? '' : String(v / 100));
const count = (v?: number | null) => (v ? String(v / 1000) : '');

/** The rate chosen in the form: a fixed one, or the one that follows the price. */
export const gstOf = (choice: string, details: DetailForm) => chooseGst(choice, details) as { taxRate: number; details: DetailForm };

export function blankItem(industry: string | undefined, start: Partial<ItemForm> = {}): ItemForm {
  return {
    name: '', barcode: '', sku: '', kind: industry === 'restaurant' ? 'menu_item' : 'standard', categoryId: '', brand: '', description: '', salePrice: '', mrp: '', mrpExempt: false, wholesale: '', cost: '', taxRate: gstRule('usual').rate, priceIncludesTax: true, hsn: '',
    unit: experienceFor(industry)?.newItem.unit ?? 'pcs', trackInventory: true, tracking: experienceFor(industry)?.newItem.tracking ?? (industry === 'pharmacy' ? 'batch' : 'none'), reorderLevel: '', reorderQty: '', isWeighed: false, pluCode: '', warrantyMonths: '', nonReturnable: false,
    generic: '', schedule: '', station: '', foodType: '', custom: {}, details: detailForm(null), ...(experienceFor(industry)?.newItem.details === 'footwear' ? gstOf(BY_PRICE, detailForm(null)) : {}), ...start,
  };
}
export function formOf(p: Product): ItemForm {
  return {
    name: p.name, barcode: p.barcode ?? '', sku: p.sku, kind: p.kind, categoryId: p.categoryId ?? '', brand: p.brand ?? '', description: p.description ?? '', salePrice: money(p.salePriceMinor), mrp: money(p.mrpMinor), mrpExempt: !!p.mrpExempt,
    wholesale: money(p.wholesalePriceMinor), cost: money(p.purchasePriceMinor), taxRate: p.taxRate, priceIncludesTax: p.priceIncludesTax, hsn: p.hsn ?? '', unit: p.unit, trackInventory: p.trackInventory, tracking: p.tracking, reorderLevel: count(p.reorderLevelMilli), reorderQty: count(p.reorderQtyMilli),
    isWeighed: p.isWeighed, pluCode: p.pluCode ?? '', warrantyMonths: p.warrantyMonths == null ? '' : String(p.warrantyMonths), nonReturnable: !!p.nonReturnable,
    generic: p.drug?.genericName ?? '', schedule: p.drug?.schedule ?? '', station: p.menu?.station ?? '', foodType: p.menu?.foodType ?? '', custom: { ...p.custom }, details: detailForm(p.details),
  };
}

/** Field names in `errors` are the server's, so its own messages land beside the same inputs. */
export function readItem(f: ItemForm, defs: readonly Pick<CustomFieldDef, 'key'>[] = [], was?: Product) {
  const errors: Record<string, string> = {};
  const price = (key: string, text: string, empty: number | null) => {
    const v = text.trim() ? toMinor(text) : empty;
    if (v === null && text.trim()) errors[key] = 'Enter an amount such as 120 or 99.50';
    return v;
  };
  const number = (key: string, text: string) => {
    const v = !text.trim() || Number(text) === 0 ? 0 : toMilli(text);
    if (v === null) errors[key] = 'Enter a number such as 10';
    return v ?? 0;
  };
  const service = f.kind === 'service';
  if (f.name.trim().length < 2) errors.name = 'At least 2 characters';
  if (!f.unit.trim()) errors.unit = 'Enter a unit such as pcs or kg';
  if (f.hsn.trim() && !/^(\d{4}|\d{6}|\d{8})$/.test(f.hsn.trim())) errors.hsn = 'HSN/SAC is 4, 6 or 8 digits';
  if (f.isWeighed && f.pluCode.trim() && !/^\d{6}$/.test(f.pluCode.trim())) errors.pluCode = 'PLU code is 6 digits';
  const months = f.warrantyMonths.trim() ? Number(f.warrantyMonths) : null;
  if (months !== null && !(Number.isInteger(months) && months >= 0 && months <= 240)) errors.warrantyMonths = 'Whole months, up to 240';
  const facts = readDetails(f.details);
  Object.assign(errors, facts.errors);
  const body = {
    name: f.name.trim(), barcode: f.barcode.trim(), sku: f.sku.trim() || undefined, kind: f.kind, categoryId: f.categoryId || null, brand: f.brand.trim(), description: f.description.trim(),
    salePriceMinor: price('salePriceMinor', f.salePrice, 0), mrpMinor: price('mrpMinor', f.mrp, null), mrpExempt: f.mrpExempt, wholesalePriceMinor: price('wholesalePriceMinor', f.wholesale, null), purchasePriceMinor: price('purchasePriceMinor', f.cost, 0),
    taxRate: f.taxRate, priceIncludesTax: f.priceIncludesTax, hsn: f.hsn.trim(), unit: f.unit.trim(), trackInventory: !service && (f.tracking !== 'none' || f.trackInventory), tracking: service ? 'none' : f.tracking,
    reorderLevelMilli: number('reorderLevelMilli', f.reorderLevel), reorderQtyMilli: number('reorderQtyMilli', f.reorderQty), isWeighed: !service && f.isWeighed, pluCode: (!service && f.isWeighed && f.pluCode.trim()) || null, warrantyMonths: months, nonReturnable: f.nonReturnable,
    drug: f.generic.trim() || f.schedule || was?.drug ? { ...was?.drug, genericName: f.generic.trim() || undefined, schedule: f.schedule || undefined } : null,
    menu: f.kind === 'menu_item' ? { station: f.station.trim() || undefined, foodType: f.foodType || undefined, modifiers: was?.menu?.modifiers ?? [] } : null,
    custom: customBody(defs, f.custom), details: facts.details,
  };
  return { body, errors };
}

/** The business's own fields as the server takes them; an emptied one is null. */
export const customBody = (defs: readonly Pick<CustomFieldDef, 'key'>[], values: Record<string, unknown>) =>
  (defs.length ? Object.fromEntries(defs.map(({ key }) => { const v = values[key]; return [key, v === undefined || v === '' || (Array.isArray(v) && !v.length) ? null : v]; })) : undefined);

/** Only what the person changed, so an edit never writes back an older value of something else. */
export function changesOf<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof T]))) as Partial<T>;
}

/** "Size: S, M" and "Colour: Red" → every combination, in the order the server makes them. */
export interface Attribute { name: string; values: string }
export function readAttributes(rows: Attribute[]) {
  const attributes: Record<string, string[]> = {};
  for (const r of rows) {
    const values = [...new Set(r.values.split(',').map((v) => v.trim()).filter(Boolean))];
    if (r.name.trim() && values.length) attributes[r.name.trim()] = values;
  }
  const lists = Object.values(attributes);
  const combos = lists.length ? lists.reduce<string[][]>((all, vs) => all.flatMap((c) => vs.map((v) => [...c, v])), [[]]) : [];
  const names = rows.filter((r) => r.values.trim()).map((r) => r.name.trim().toLowerCase());
  const problem = names.includes('') ? 'Give every row a name, such as Size' : new Set(names).size !== names.length ? 'Two rows have the same name' : lists.flat().some((v) => v.length > 30) ? 'A value can have at most 30 characters' : combos.length > 200 ? `That makes ${combos.length} variants. The most at once is 200.` : null;
  return { attributes, combos, problem };
}

/** "+50" or "-20.50" in rupees → paise. Empty is no difference; null is not a number. */
export function signedMinor(text: string): number | null {
  const t = text.replace(/\s/g, '').replace('−', '-');
  if (!t) return 0;
  const v = toMinor(t.replace(/^[+-]/, ''));
  return v === null ? null : t.startsWith('-') ? -v : v;
}
