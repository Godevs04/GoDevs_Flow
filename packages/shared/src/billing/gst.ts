import { divRound, RATE_SCALE } from '../money';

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
/** What a price with GST in it is without it. For goods whose rate follows the price, the rate of this price. */
export function withoutGst(p: TaxedItem | null | undefined, priceMinor: number) {
  const rate = BigInt(itemRateAt(p, priceMinor, { priceIncludesTax: true }) + (p?.cessRate ?? 0));
  return Number(divRound(BigInt(priceMinor) * RATE_SCALE, RATE_SCALE + rate));
}
/**
 * What to look at again before an item whose rate follows the price is saved. The user decides; nothing is refused.
 * - A price with GST that is above the limit at the lower rate, but not at the higher one (₹2,625.01 to ₹2,950): it is billed at 18%.
 * - An HSN the rule is not for. It holds for clothes and made-up textiles (chapters 61 to 63) and for shoes (64), not for parts of shoes (6406).
 */
export function byPriceNotices(p: TaxedItem & { hsn?: string | null; salePriceMinor?: number | null }, o: { chargesGst: boolean }): string[] {
  if (!followsPrice(p)) return [];
  const out: string[] = [];
  const withTax = (rate: number) => (GST_BY_PRICE.upToMinor * (Number(RATE_SCALE) + rate + (p.cessRate ?? 0))) / Number(RATE_SCALE);
  const [low, high] = [withTax(GST_BY_PRICE.rate), withTax(GST_BY_PRICE.above)];
  const price = p.salePriceMinor ?? 0;
  const inr = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN')}`;
  if (o.chargesGst && (p.priceIncludesTax ?? true) && price > low && price <= high)
    out.push(`At this price the bill has 18% GST, although ${inr(GST_BY_PRICE.upToMinor)} or less is left before GST. ${inr(low)} or less has 5%. Above ${inr(high)} it is 18% in any case. Ask your accountant if you want to keep this price.`);
  const hsn = (p.hsn ?? '').replace(/\D/g, '');
  const part = hsn.startsWith('6406');
  if (hsn.length >= 2 && (part || !/^6[1-4]/.test(hsn)))
    out.push(`5% or 18% by price is for clothes (HSN 61, 62, 63) and shoes (HSN 64)${part ? ', not for parts of shoes such as insoles (6406)' : ''}. Check HSN ${hsn}, or choose the rate these goods have.`);
  return out;
}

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
