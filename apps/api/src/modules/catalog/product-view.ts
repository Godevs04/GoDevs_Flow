/**
 * Products keep pharmacy, restaurant and offer attributes in columns (packs filter on them); the API keeps
 * the nested shape the web app reads: `offer: { priceMinor, from, to }`, `drug: { genericName, … }`,
 * `menu: { station, foodType, modifiers }`. `productOut` builds that shape from a row, `productIn` maps an
 * API body back to columns.
 */
import { Prisma, type DbClient } from '../../db/client';
import { photoUrl } from './photo';

export type ProductRow = NonNullable<Awaited<ReturnType<DbClient['product']['findFirst']>>>;

export interface OfferIn { priceMinor: number; from?: string | Date | null; to?: string | Date | null }
export interface DrugIn { genericName?: string; manufacturer?: string; schedule?: 'OTC' | 'H' | 'H1' | 'X' | 'G'; composition?: string; packSize?: string }
export interface MenuIn { station?: string; foodType?: 'veg' | 'non_veg' | 'egg'; modifiers?: { name: string; priceMinor: number }[] }

type Flat = 'offerPriceMinor' | 'offerFrom' | 'offerTo' | 'drugGenericName' | 'drugManufacturer' | 'drugSchedule' | 'drugComposition' | 'drugPackSize' | 'menuStation' | 'menuFoodType' | 'menuModifiers';

/** Columns that stay on the server. */
type Kept = 'imageKey' | 'imageMime' | 'imageBytes' | 'idempotencyKey';

/** The API view of a product row (or of any selection of its columns). */
export function productOut<T extends Partial<Pick<ProductRow, Flat | Kept | 'id' | 'organizationId'>>>(p: T) {
  const { offerPriceMinor, offerFrom, offerTo, drugGenericName, drugManufacturer, drugSchedule, drugComposition, drugPackSize, menuStation, menuFoodType, menuModifiers, imageKey, imageMime: _mime, imageBytes: _bytes, idempotencyKey: _key, ...rest } = p;
  const has = (...v: unknown[]) => v.some((x) => x !== null && x !== undefined);
  return {
    ...rest,
    imageUrl: imageKey && p.id && p.organizationId ? photoUrl({ organizationId: p.organizationId, id: p.id, imageKey }) : null,
    offer: offerPriceMinor != null ? { priceMinor: offerPriceMinor, from: offerFrom ?? null, to: offerTo ?? null } : null,
    drug: has(drugGenericName, drugManufacturer, drugSchedule, drugComposition, drugPackSize)
      ? { genericName: drugGenericName ?? undefined, manufacturer: drugManufacturer ?? undefined, schedule: drugSchedule ?? undefined, composition: drugComposition ?? undefined, packSize: drugPackSize ?? undefined }
      : null,
    menu: has(menuStation, menuFoodType) || (Array.isArray(menuModifiers) && menuModifiers.length)
      ? { station: menuStation ?? undefined, foodType: menuFoodType ?? undefined, modifiers: (menuModifiers as { name: string; priceMinor: number }[] | null) ?? [] }
      : null,
  };
}

const date = (v: string | Date | null | undefined) => (v ? new Date(v) : null);

/**
 * Column values for the nested API fields present in `input` (absent = unchanged, null = cleared).
 * Other fields are passed through untouched.
 */
export function productIn<T extends { offer?: OfferIn | null; drug?: DrugIn | null; menu?: MenuIn | null }>(input: T) {
  const { offer, drug, menu, ...rest } = input;
  const out: Record<string, unknown> = { ...rest };
  if (offer !== undefined) Object.assign(out, { offerPriceMinor: offer?.priceMinor ?? null, offerFrom: date(offer?.from), offerTo: date(offer?.to) });
  if (drug !== undefined) {
    Object.assign(out, {
      drugGenericName: drug?.genericName ?? null, drugManufacturer: drug?.manufacturer ?? null, drugSchedule: drug?.schedule ?? null,
      drugComposition: drug?.composition ?? null, drugPackSize: drug?.packSize ?? null,
    });
  }
  if (menu !== undefined) {
    Object.assign(out, { menuStation: menu?.station ?? null, menuFoodType: menu?.foodType ?? null, menuModifiers: menu?.modifiers ? (menu.modifiers as Prisma.InputJsonValue) : Prisma.DbNull });
  }
  return out as Omit<T, 'offer' | 'drug' | 'menu'> & Partial<Record<Flat, unknown>>;
}

/** A recipe with its ingredients as the `ingredients` array the API has always returned. */
export function recipeOut<T extends { ingredients: { productId: string; qtyMilli: number; wastageRate: number }[] }>(r: T) {
  return { ...r, ingredients: r.ingredients.map((i) => ({ productId: i.productId, qtyMilli: i.qtyMilli, wastageRate: i.wastageRate })) };
}

export const RECIPE_INCLUDE = { ingredients: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.RecipeInclude;

/** Which product column a unique violation names (sku, barcode or pluCode), or undefined. */
export function duplicateProductField(e: unknown): 'sku' | 'barcode' | 'pluCode' | undefined {
  const err = e as { meta?: unknown; message?: string };
  const text = `${JSON.stringify(err?.meta ?? {})} ${err?.message ?? ''}`;
  return (['pluCode', 'barcode', 'sku'] as const).find((k) => text.includes(k));
}
