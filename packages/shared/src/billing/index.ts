export * from './plans';
export * from './mrp';
export * from './offers';
export * from './barcode';
export * from './purchase';
export * from './gst';
export * from './gst-credit';
export * from './gst-credit-words';
/**
 * Document (invoice / bill / credit note) calculation for Indian GST.
 *
 * The API is the authority: it recomputes every document with this function and ignores
 * client-sent totals. The POS uses the same function only to preview totals while typing.
 * All amounts are integer minor units (paise), quantities milli-units, rates in RATE_SCALE (1800 = 18%).
 */
import { allocate, applyRate, divRound, extend, RATE_SCALE } from '../money';
import { rateAt, type LineTax } from './gst';

export interface CalcLineInput {
  qtyMilli: number;
  unitPriceMinor: number;
  /** Value before discounts, when it is not unitPrice × qty: part of a line that was sold in packs. */
  grossMinor?: number;
  /** Absolute line discount in minor units. */
  discountMinor?: number;
  /** Percentage discount (RATE_SCALE). Applied before the absolute discount. */
  discountRate?: number;
  taxRate: number;
  /** For goods whose rate follows the price of one piece: above this value the other rate counts. */
  taxAbove?: LineTax['taxAbove'];
  /** Pieces on the line, when it is sold in packs and qtyMilli counts those. */
  unitsMilli?: number;
  cessRate?: number;
  /** true when unitPrice already includes GST (typical retail MRP pricing). */
  priceIncludesTax?: boolean;
}

export interface CalcLine {
  grossMinor: number;
  discountMinor: number;
  taxableMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  cessMinor: number;
  totalMinor: number;
  taxRate: number;
}

export interface CalcOptions {
  /** Place of supply differs from the seller's state → IGST instead of CGST + SGST. */
  interState?: boolean;
  /** Bill-level discount spread across lines in proportion to their net value, before tax. */
  billDiscountMinor?: number;
  /** Round the grand total to the nearest rupee (100 minor units). Default true. */
  roundToRupee?: boolean;
}

export interface CalcResult {
  lines: CalcLine[];
  subtotalMinor: number;
  discountMinor: number;
  taxableMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  cessMinor: number;
  taxMinor: number;
  roundOffMinor: number;
  totalMinor: number;
  /** Per tax-rate summary for the invoice footer and GST returns. */
  taxSummary: { taxRate: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number }[];
}

const B = (n: number | undefined) => BigInt(n ?? 0);
const N = (b: bigint) => Number(b);

export function calculateDocument(input: readonly CalcLineInput[], opts: CalcOptions = {}): CalcResult {
  // 1. gross and line discounts
  const pre = input.map((l) => {
    if (!Number.isSafeInteger(l.qtyMilli) || l.qtyMilli <= 0) throw new RangeError('Quantity must be a positive number');
    if (!Number.isSafeInteger(l.unitPriceMinor) || l.unitPriceMinor < 0) throw new RangeError('Price cannot be negative');
    const gross = l.grossMinor != null ? B(l.grossMinor) : extend(B(l.unitPriceMinor), B(l.qtyMilli));
    let discount = l.discountRate ? applyRate(gross, B(l.discountRate)) : 0n;
    discount += B(l.discountMinor);
    if (discount < 0n) throw new RangeError('Discount cannot be negative');
    if (discount > gross) discount = gross;
    return { l, gross, discount };
  });

  // 2. bill-level discount allocated by net value
  const billDiscount = B(opts.billDiscountMinor);
  if (billDiscount > 0n) {
    const nets = pre.map((p) => p.gross - p.discount);
    const totalNet = nets.reduce((a, b) => a + b, 0n);
    if (billDiscount > totalNet) throw new RangeError('Bill discount exceeds the bill value');
    if (totalNet > 0n) allocate(billDiscount, nets).forEach((d, i) => (pre[i]!.discount += d));
  }

  // 3. tax per line
  const lines: CalcLine[] = pre.map(({ l, gross, discount }) => {
    const net = gross - discount;
    const taxRate = rateAt(l, net, l.unitsMilli ?? l.qtyMilli);
    const rate = B(taxRate);
    const cessRate = B(l.cessRate);
    let taxable: bigint;
    if (l.priceIncludesTax) taxable = divRound(net * RATE_SCALE, RATE_SCALE + rate + cessRate);
    else taxable = net;
    let cgst = 0n, sgst = 0n, igst = 0n;
    if (opts.interState) igst = applyRate(taxable, rate);
    else {
      cgst = divRound(taxable * rate, RATE_SCALE * 2n);
      sgst = cgst;
    }
    const cess = applyRate(taxable, cessRate);
    // Tax-inclusive prices must total exactly what the customer was quoted: absorb rounding in taxable.
    if (l.priceIncludesTax) taxable = net - cgst - sgst - igst - cess;
    const total = taxable + cgst + sgst + igst + cess;
    return {
      grossMinor: N(gross), discountMinor: N(discount), taxableMinor: N(taxable),
      cgstMinor: N(cgst), sgstMinor: N(sgst), igstMinor: N(igst), cessMinor: N(cess), totalMinor: N(total), taxRate,
    };
  });

  const sum = (k: keyof CalcLine) => lines.reduce((a, x) => a + B(x[k]), 0n);
  const exact = sum('totalMinor');
  const rounded = opts.roundToRupee === false ? exact : divRound(exact, 100n) * 100n;
  const summary = new Map<number, CalcResult['taxSummary'][number]>();
  for (const x of lines) {
    const s = summary.get(x.taxRate) ?? { taxRate: x.taxRate, taxableMinor: 0, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0 };
    s.taxableMinor += x.taxableMinor; s.cgstMinor += x.cgstMinor; s.sgstMinor += x.sgstMinor; s.igstMinor += x.igstMinor; s.cessMinor += x.cessMinor;
    summary.set(x.taxRate, s);
  }
  const cgst = sum('cgstMinor'), sgst = sum('sgstMinor'), igst = sum('igstMinor'), cess = sum('cessMinor');
  return {
    lines,
    subtotalMinor: N(sum('grossMinor')),
    discountMinor: N(sum('discountMinor')),
    taxableMinor: N(sum('taxableMinor')),
    cgstMinor: N(cgst), sgstMinor: N(sgst), igstMinor: N(igst), cessMinor: N(cess),
    taxMinor: N(cgst + sgst + igst + cess),
    roundOffMinor: N(rounded - exact),
    totalMinor: N(rounded),
    taxSummary: [...summary.values()].sort((a, b) => a.taxRate - b.taxRate),
  };
}

/** Indian states and union territories with GST state codes (first two digits of a GSTIN). */
export const INDIAN_STATES: { code: string; name: string }[] = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'],
  ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'],
  ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'],
].map(([code, name]) => ({ code: code!, name: name! }));

export function stateCodeOf(stateNameOrGstin?: string | null): string | undefined {
  if (!stateNameOrGstin) return undefined;
  if (/^\d{2}[A-Z]/.test(stateNameOrGstin)) return stateNameOrGstin.slice(0, 2);
  const s = stateNameOrGstin.trim().toLowerCase();
  return INDIAN_STATES.find((x) => x.name.toLowerCase() === s)?.code;
}

/** Amount in words, Indian system: "Rupees One Lakh Twenty Three Thousand and Paise Fifty Only". */
export function amountInWords(minor: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n: number) => (n < 20 ? ones[n]! : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`);
  const three = (n: number) => `${n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' : ''}` : ''}${n % 100 ? two(n % 100) : ''}`;
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 10_000_000); n %= 10_000_000;
    const lakh = Math.floor(n / 100_000); n %= 100_000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (n) parts.push(three(n));
    return parts.join(' ');
  };
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const rupees = Math.floor(abs / 100);
  const paise = abs % 100;
  return `${neg ? 'Minus ' : ''}Rupees ${words(rupees)}${paise ? ` and Paise ${two(paise)}` : ''} Only`;
}

/** Indian financial year label for a date: 2026-12-19 → "2026-27". */
export function financialYear(d: Date, startMonth = 4): string {
  const y = d.getMonth() + 1 >= startMonth ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** Parses supermarket variable-weight barcodes: prefix 2 + 5-digit item code + 5-digit weight in grams + check. */
export function parseWeighedBarcode(code: string): { itemCode: string; qtyMilli: number } | null {
  if (!/^2\d{12}$/.test(code)) return null;
  return { itemCode: code.slice(1, 7), qtyMilli: Number(code.slice(7, 12)) };
}

/** EAN-13 check digit for internally generated barcodes. */
export function ean13(base12: string): string {
  if (!/^\d{12}$/.test(base12)) throw new RangeError('EAN-13 base must be 12 digits');
  const sum = [...base12].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return base12 + ((10 - (sum % 10)) % 10);
}



/** Effective selling price: an active offer beats the wholesale tier, which beats the list price. Used by the server and the billing preview. */
export function effectivePrice(
  p: { salePriceMinor?: number | null; wholesalePriceMinor?: number | null; offer?: { priceMinor?: number | null; from?: Date | string | null; to?: Date | string | null } | null },
  tier?: string | null,
  at: Date = new Date(),
): number {
  const o = p.offer;
  if (o?.priceMinor != null && (!o.from || new Date(o.from) <= at) && (!o.to || new Date(o.to) >= at)) return o.priceMinor;
  if (tier === 'wholesale' && p.wholesalePriceMinor) return p.wholesalePriceMinor;
  return p.salePriceMinor ?? 0;
}

// ---- Recipe wastage (restaurant) ---------------------------------------------------------------

/** Highest expected wastage a recipe line may carry: 90% (RATE_SCALE units). */
export const MAX_WASTAGE_RATE = 9000;

/**
 * Quantity to take from stock so that `netMilli` is left after the expected wastage
 * (peel, trim, bones, spillage). Wastage is a share of the gross quantity, so
 * gross = net ÷ (1 − wastage), rounded up to the next milli-unit. 2000 = 20%.
 */
export function grossWithWastage(netMilli: number, wastageRate = 0): number {
  if (!wastageRate || wastageRate <= 0) return netMilli;
  const r = Math.min(wastageRate, MAX_WASTAGE_RATE);
  return Math.ceil((netMilli * 10_000) / (10_000 - r));
}

// ------------------------------------------------------------------ whole-unit quantities

/** Units that are measured (weight, volume, length, area, time) and may be sold or bought in fractions. */
export const MEASURED_UNITS: readonly string[] = ['kg', 'g', 'gm', 'gram', 'ltr', 'l', 'ml', 'mtr', 'm', 'cm', 'mm', 'ft', 'cft', 'sqft', 'sqm', 'hr', 'hrs', 'min', 'day'];

/**
 * Goods counted in pieces, boxes, strips, bottles… cannot be bought or sold in fractions (0.2 of a saree).
 * Services, menu items (half plates) and measured units are exempt. Internal consumption (recipes) is not
 * a sale or purchase and may still use part of a counted item.
 */
export function needsWholeQty(p: { unit?: string | null; kind?: string | null }): boolean {
  const kind = p.kind ?? 'standard';
  if (kind === 'service' || kind === 'menu_item') return false;
  return !MEASURED_UNITS.includes((p.unit ?? 'pcs').trim().toLowerCase());
}

/** Message for a fractional quantity of a counted item, or null when the quantity is fine. */
export function wholeQtyError(p: { name: string; unit?: string | null; kind?: string | null }, qtyMilli: number): string | null {
  return needsWholeQty(p) && qtyMilli % 1000 !== 0 ? `${p.name} is counted in whole ${p.unit ?? 'pcs'}; enter a whole number` : null;
}

/** Refusals the sale service gives only after looking for an existing invoice with the request's Idempotency-Key: no invoice exists. */
export const SALE_NOT_SAVED_CODES: ReadonlySet<string> = new Set(['VALIDATION_FAILED', 'INSUFFICIENT_STOCK', 'CREDIT_LIMIT', 'INVALID_STATE', 'NOT_FOUND', 'LIMIT_REACHED']);

/** What a pack of an item costs a customer: its own price, or the item's price for that many. */
export function packPrice(p: Parameters<typeof effectivePrice>[0], pack: { sizeMilli: number; salePriceMinor?: number | null }, tier?: string | null): number {
  return pack.salePriceMinor ?? Math.round((effectivePrice(p, tier) * pack.sizeMilli) / 1000);
}
export * from './gst-rules';
