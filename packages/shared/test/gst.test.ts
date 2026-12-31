import { describe, expect, it } from 'vitest';
import { calculateDocument, GST_SLABS, itemRateAt, lineTax, mrpError, slabsWith } from '../src/billing';
import { productDetails } from '../src/industry';

const shoe = { taxRate: 500, details: { gstByPrice: true } };
const bill = (unitPriceMinor: number, o: object = {}) => calculateDocument([{ qtyMilli: 1000, unitPriceMinor, ...lineTax(shoe), priceIncludesTax: false, ...o }], { roundToRupee: false }).lines[0]!;

describe('GST rates of today', () => {
  it('offers 40%, no longer 12% and 28%, and keeps the one an item has', () => {
    expect([...GST_SLABS]).toEqual([0, 25, 300, 500, 1800, 4000]);
    expect(slabsWith(1200)).toEqual([0, 25, 300, 500, 1200, 1800, 4000]);
    expect(slabsWith(500)).toEqual([...GST_SLABS]);
  });
});

describe('shoes and clothes: the rate follows the price of a piece', () => {
  it('5% up to 2,500 before GST, 18% above', () => {
    expect(bill(250_000)).toMatchObject({ taxRate: 500, taxableMinor: 250_000, cgstMinor: 6_250, totalMinor: 262_500 });
    expect(bill(250_001)).toMatchObject({ taxRate: 1800 });
    expect(bill(300_000)).toMatchObject({ taxRate: 1800, totalMinor: 354_000 });
  });
  it('a price with GST counts by what is left at 5%', () => {
    expect(bill(262_500, { priceIncludesTax: true })).toMatchObject({ taxRate: 500, taxableMinor: 250_000, totalMinor: 262_500 });
    expect(bill(262_600, { priceIncludesTax: true })).toMatchObject({ taxRate: 1800, totalMinor: 262_600 });
  });
  it('a discount on the line or the bill can bring a pair under the limit', () => {
    expect(bill(300_000, { discountRate: 2000 })).toMatchObject({ taxRate: 500, taxableMinor: 240_000 });
    const r = calculateDocument([{ qtyMilli: 1000, unitPriceMinor: 260_000, ...lineTax(shoe) }, { qtyMilli: 1000, unitPriceMinor: 260_000, taxRate: 1800 }], { billDiscountMinor: 40_000, roundToRupee: false });
    expect(r.lines.map((l) => l.taxRate)).toEqual([500, 1800]);
    expect(r.taxSummary.map((t) => [t.taxRate, t.taxableMinor])).toEqual([[500, 240_000], [1800, 240_000]]);
  });
  it('counts pieces, not the line or the carton', () => {
    expect(bill(200_000, { qtyMilli: 3000 })).toMatchObject({ taxRate: 500, taxableMinor: 600_000 });
    expect(bill(1_200_000, { unitsMilli: 6000 })).toMatchObject({ taxRate: 500 });
    expect(bill(1_800_000, { unitsMilli: 6000 })).toMatchObject({ taxRate: 1800 });
  });
  it('other items keep their own rate at any price', () => {
    expect(itemRateAt({ taxRate: 500 }, 900_000)).toBe(500);
    expect(itemRateAt({ ...shoe, priceIncludesTax: false }, 900_000)).toBe(1800);
  });
  it('the MRP is compared with the price at the right rate', () => {
    const p = { name: 'Boot', mrpMinor: 320_000, priceIncludesTax: false, ...shoe };
    expect(mrpError(p, 250_000)).toBeNull();
    expect(mrpError(p, 280_000)).toMatch(/3304\.00 with GST/);
  });
  it('is a fact of the item, next to the others', () => {
    expect(productDetails.parse({ gstByPrice: true, footwear: { articleNo: 'A1' } })).toMatchObject({ gstByPrice: true });
  });
});
