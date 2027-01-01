import { divRound, RATE_SCALE } from '../money';
import { ENDED_GST_RATES, gstRule } from './gst-rules';

/** The rates to offer today, with the one already in use. An item or an old bill may still carry one that has ended. */
export const slabsWith = (rate?: number | null) => [...new Set<number>([...gstRule('rates'), ...(rate == null ? [] : [rate])])].sort((a, b) => a - b);
/** A rate that exists, or did until lately. */
export const knownGstRate = (rate: number) => gstRule('rates').includes(rate) || ENDED_GST_RATES.includes(rate);

const inr = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN')}`;
const pct = (rate: number) => `${rate / 100}%`;

/** What an item says about its GST. `details.gstByPrice` is set for goods whose rate follows the price. */
export interface TaxedItem { taxRate?: number | null; cessRate?: number | null; priceIncludesTax?: boolean | null; details?: unknown }
export const followsPrice = (p: TaxedItem | null | undefined) => (p?.details as { gstByPrice?: boolean } | null | undefined)?.gstByPrice === true;

/** The rate of a line in the calculation: fixed, or with the price from which the higher rate counts. */
export interface LineTax { taxRate: number; taxAbove?: { upToMinor: number; rate: number } }
/** `day`: the day of the bill (YYYY-MM-DD), today if left out. */
export function lineTax(p: TaxedItem | null | undefined, day?: string): LineTax {
  if (!followsPrice(p)) return { taxRate: p?.taxRate ?? 0 };
  const r = gstRule('by_price', day);
  return { taxRate: r.rate, taxAbove: { upToMinor: r.upToMinor, rate: r.above } };
}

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
 * - A price with GST that is above the limit at the lower rate, but not at the higher one (today ₹2,625.01 to ₹2,950): it is billed at the higher.
 * - An HSN the rule is not for. It holds for clothes and made-up textiles (chapters 61 to 63) and for shoes (64), not for parts of shoes (6406).
 */
export function byPriceNotices(p: TaxedItem & { hsn?: string | null; salePriceMinor?: number | null }, o: { chargesGst: boolean }): string[] {
  if (!followsPrice(p)) return [];
  const out: string[] = [];
  const r = gstRule('by_price');
  const withTax = (rate: number) => (r.upToMinor * (Number(RATE_SCALE) + rate + (p.cessRate ?? 0))) / Number(RATE_SCALE);
  const [low, high] = [withTax(r.rate), withTax(r.above)];
  const price = p.salePriceMinor ?? 0;
  if (o.chargesGst && (p.priceIncludesTax ?? true) && price > low && price <= high)
    out.push(`At this price the bill has ${pct(r.above)} GST, although ${inr(r.upToMinor)} or less is left before GST. ${inr(low)} or less has ${pct(r.rate)}. Above ${inr(high)} it is ${pct(r.above)} in any case. Ask your accountant if you want to keep this price.`);
  const hsn = (p.hsn ?? '').replace(/\D/g, '');
  const part = hsn.startsWith('6406');
  if (hsn.length >= 2 && (part || !/^6[1-4]/.test(hsn)))
    out.push(`${pct(r.rate)} or ${pct(r.above)} by price is for clothes (HSN 61, 62, 63) and shoes (HSN 64)${part ? ', not for parts of shoes such as insoles (6406)' : ''}. Check HSN ${hsn}, or choose the rate these goods have.`);
  return out;
}

/** "5% up to ₹2,500, 18% above" */
export const gstByPriceLabel = () => { const r = gstRule('by_price'); return `${pct(r.rate)} up to ${inr(r.upToMinor)}, ${pct(r.above)} above`; };
/** "5% / 18%" */
export const gstByPriceShort = () => { const r = gstRule('by_price'); return `${pct(r.rate)} / ${pct(r.above)}`; };

/** For the list of rates in a form: the rate that follows the price is one of the choices. */
export const BY_PRICE = 'price';
export const gstChoice = (p: TaxedItem) => (followsPrice(p) ? BY_PRICE : String(p.taxRate ?? 0));
/** What an item gets when a choice is made. `false` is said only to undo the price rule; other items do not mention it. */
export function chooseGst<D extends { gstByPrice?: boolean }>(choice: string, details: D | null | undefined): { taxRate: number; details: D | null | undefined } {
  if (choice === BY_PRICE) return { taxRate: gstRule('by_price').rate, details: { ...(details as D), gstByPrice: true } };
  return { taxRate: Number(choice), details: details?.gstByPrice ? { ...details, gstByPrice: false } : details };
}

/** How a registered business works with GST. `no_credit`: it charges GST, at a rate that allows no credit for its own purchases. */
export const GST_SCHEMES = ['regular', 'no_credit', 'composition'] as const;
export type GstScheme = (typeof GST_SCHEMES)[number];
/** Rule 5(1)(f) of the CGST Rules: these words, at the top of every bill of supply. */
export const COMPOSITION_WORDS = 'composition taxable person, not eligible to collect tax on supplies';
/** Only who charges GST may head a bill "Tax invoice" (section 31). Under composition it is a bill of supply. */
export const billTitle = (seller: { gstin?: string | null; composition?: boolean }) => (!seller.gstin ? 'Invoice' : seller.composition ? 'Bill of supply' : 'Tax invoice');
/**
 * Services the law taxes where they are done, wherever the customer lives (section 12(3) and (4) of the IGST Act): rooms, food and drink
 * (SAC 9963), health (9993), beauty and physical well-being (99972). The program takes the branch for that place.
 */
export const doneOnTheSpot = (p: { kind?: string | null; hsn?: string | null } | null | undefined) => p?.kind === 'menu_item' || /^(9963|9993|99972)/.test(p?.hsn?.trim() ?? '');
/** The PAN inside a GSTIN. One business has one PAN, and the composition scheme holds for all its registrations (section 10(2)). */
export const panOfGstin = (gstin: string) => gstin.trim().toUpperCase().slice(2, 12);
/** Why GST paid is no credit, as the beginning of a sentence. Only asked where there is none. */
export const whyNoCredit = (chargesGst: boolean, scheme?: GstScheme) => (scheme === 'composition' ? 'You are under the composition scheme' : chargesGst ? 'Your own GST rate allows no credit' : 'You have no GSTIN');
