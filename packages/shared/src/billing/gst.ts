import { RATE_SCALE } from '../money';

/** GST rates to choose from since 22 September 2025 (RATE_SCALE). An item or an old bill may still carry another one, such as 12% or 28%. */
export const GST_SLABS = [0, 25, 300, 500, 1800, 4000] as const;
/** The rates to offer, with the one already in use. */
export const slabsWith = (rate?: number | null) => [...new Set<number>([...GST_SLABS, ...(rate == null ? [] : [rate])])].sort((a, b) => a - b);

/** Shoes and clothes: 5% while a pair or piece is sold for up to ₹2,500 before GST, 18% above that. */
export const GST_BY_PRICE = { rate: 500, upToMinor: 250_000, above: 1800 } as const;

/** What an item says about its GST. `details.gstByPrice` is set for goods whose rate follows the price. */
export interface TaxedItem { taxRate?: number | null; cessRate?: number | null; priceIncludesTax?: boolean | null; details?: unknown }
export const followsPrice = (p: TaxedItem | null | undefined) => (p?.details as { gstByPrice?: boolean } | null | undefined)?.gstByPrice === true;

/** The rate of a line in the calculation: fixed, or with the price from which the higher rate counts. */
export interface LineTax { taxRate: number; taxAbove?: { upToMinor: number; rate: number } }
export const lineTax = (p: TaxedItem | null | undefined): LineTax =>
  (followsPrice(p) ? { taxRate: GST_BY_PRICE.rate, taxAbove: { upToMinor: GST_BY_PRICE.upToMinor, rate: GST_BY_PRICE.above } } : { taxRate: p?.taxRate ?? 0 });

/**
 * The rate for goods sold at `netMinor` in all, after every discount. What counts is the value of one piece before GST: for a price
 * that includes GST, what is left of it at the lower rate. So ₹2,625 with GST is still 5%, and ₹2,626 is 18%.
 */
export function rateAt(t: LineTax & { cessRate?: number; priceIncludesTax?: boolean }, netMinor: bigint | number, unitsMilli: bigint | number): number {
  if (!t.taxAbove) return t.taxRate;
  const scale = t.priceIncludesTax ? RATE_SCALE + BigInt(t.taxRate + (t.cessRate ?? 0)) : RATE_SCALE;
  return BigInt(netMinor) * 1000n * RATE_SCALE > BigInt(t.taxAbove.upToMinor) * BigInt(unitsMilli) * scale ? t.taxAbove.rate : t.taxRate;
}
/** The rate of one piece at a price written the way the item's prices are. */
export const itemRateAt = (p: TaxedItem | null | undefined, priceMinor: number, o: { priceIncludesTax?: boolean } = {}) =>
  rateAt({ ...lineTax(p), cessRate: p?.cessRate ?? 0, priceIncludesTax: o.priceIncludesTax ?? p?.priceIncludesTax ?? true }, priceMinor, 1000);
/** "5% up to ₹2,500, 18% above" */
export const GST_BY_PRICE_LABEL = '5% up to ₹2,500, 18% above';

/** For the list of rates in a form: the rate that follows the price is one of the choices. */
export const BY_PRICE = 'price';
export const gstChoice = (p: TaxedItem) => (followsPrice(p) ? BY_PRICE : String(p.taxRate ?? 0));
/** What an item gets when a choice is made. `false` is said only to undo the price rule; other items do not mention it. */
export function chooseGst<D extends { gstByPrice?: boolean }>(choice: string, details: D | null | undefined): { taxRate: number; details: D | null | undefined } {
  if (choice === BY_PRICE) return { taxRate: GST_BY_PRICE.rate, details: { ...(details as D), gstByPrice: true } };
  return { taxRate: Number(choice), details: details?.gstByPrice ? { ...details, gstByPrice: false } : details };
}
