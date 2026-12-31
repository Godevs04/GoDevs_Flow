import { z } from 'zod';
import { SIZE_GROUPS, SIZE_SYSTEMS } from './sizes';

/**
 * Facts of an item that only some trades have. They describe the item; prices, the tax rate and stock have their own fields and are refused here.
 * Kept by section, so an item keeps its facts when the business changes its trade.
 */
const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

export const footwearDetails = z.strictObject({
  articleNo: text(40), model: text(60),
  type: text(40), group: z.enum(SIZE_GROUPS).optional(), sizeSystem: z.enum(SIZE_SYSTEMS).optional(),
  upper: text(60), sole: text(60), lining: text(60), finish: text(40), closure: text(40),
  season: text(40), collection: text(60),
});

/** Net content in the unit printed on the pack. Weight, volume and count are never turned into each other. */
export const CONTENT_UNITS = ['g', 'kg', 'ml', 'l', 'pcs'] as const;
export type ContentUnit = (typeof CONTENT_UNITS)[number];
const BASE: Record<ContentUnit, ['weight' | 'volume' | 'count', number]> = { g: ['weight', 1], kg: ['weight', 1000], ml: ['volume', 1], l: ['volume', 1000], pcs: ['count', 1] };

export const foodDetails = z.strictObject({
  manufacturer: text(120), packer: text(120),
  /** Thousandths of the unit: 500 g is 500000. */
  netMilli: z.number().int().positive().max(1_000_000_000).optional(), netUnit: z.enum(CONTENT_UNITS).optional(),
  storage: text(160), ingredients: text(500),
  /** As printed on the pack. We store it, we do not check it with any authority. */
  licenceNo: z.string().trim().regex(/^(\d{14})?$/, 'The licence number on the pack has 14 digits').optional().transform((v) => v || undefined),
  /** From the packing date, to work out a date the supplier left out. */
  shelfLifeDays: z.number().int().positive().max(3650).optional(),
}).refine((d) => (d.netMilli === undefined) === (d.netUnit === undefined), { message: 'Enter the amount and its unit', path: ['netUnit'] });

export const productDetails = z.strictObject({
  footwear: footwearDetails.optional(), food: foodDetails.optional(),
  /** Shoes and clothes: the GST rate follows the price of a piece (billing/gst.ts), whatever `taxRate` says. */
  gstByPrice: z.boolean().optional(),
});
export type FootwearDetails = Partial<z.infer<typeof footwearDetails>>;
export type FoodDetails = Partial<z.infer<typeof foodDetails>>;
export type ProductDetails = { footwear?: FootwearDetails; food?: FoodDetails; gstByPrice?: boolean };

/** The same amount in the other unit of its kind, or null when the two cannot be compared (500 g and 500 ml). */
export function convertContent(milli: number, from: ContentUnit, to: ContentUnit): number | null {
  const [a, b] = [BASE[from], BASE[to]];
  return a[0] === b[0] ? Math.round((milli * a[1]) / b[1]) : null;
}
/** Price of one kg, litre or piece in paise, for comparing pack sizes. */
export function pricePerUnit(priceMinor: number, d: Pick<FoodDetails, 'netMilli' | 'netUnit'> | null | undefined): { minor: number; unit: 'kg' | 'l' | 'pcs' } | null {
  if (!d?.netMilli || !d.netUnit) return null;
  const kind = BASE[d.netUnit][0];
  const unit = kind === 'weight' ? 'kg' : kind === 'volume' ? 'l' : 'pcs';
  const whole = convertContent(d.netMilli, d.netUnit, unit)!;
  return whole > 0 ? { minor: Math.round((priceMinor * 1000) / whole), unit } : null;
}
/** "500 g", "1 kg". */
export const contentLabel = (d: Pick<FoodDetails, 'netMilli' | 'netUnit'> | null | undefined) => (d?.netMilli && d.netUnit ? `${d.netMilli / 1000} ${d.netUnit}` : '');
