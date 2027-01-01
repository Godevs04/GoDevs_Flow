import { afterEach, describe, expect, it } from 'vitest';
import { beautyRule, billTitle, byPriceNotices, calculateDocument, ENDED_GST_RATES, FIRST_GST_RULES, gstByPriceLabel, gstRule, indiaDay, itemRateAt, knownGstRate, lineTax, mrpError, setGstRules, slabsWith, whyNoCredit } from '../src/billing';
import { productDetails } from '../src/industry';

const shoe = { taxRate: 500, details: { gstByPrice: true } };
const bill = (unitPriceMinor: number, o: object = {}) => calculateDocument([{ qtyMilli: 1000, unitPriceMinor, ...lineTax(shoe), priceIncludesTax: false, ...o }], { roundToRupee: false }).lines[0]!;

describe('GST rates of today', () => {
  it('offers 40%, no longer 12% and 28%, and keeps the one an item has', () => {
    expect(slabsWith()).toEqual([0, 25, 300, 500, 1800, 4000]);
    expect(slabsWith(1200)).toEqual([0, 25, 300, 500, 1200, 1800, 4000]);
    expect(slabsWith(500)).toEqual(slabsWith());
  });
});

describe('rules with their dates', () => {
  afterEach(() => setGstRules(FIRST_GST_RULES));
  const next = { key: 'by_price' as const, from: '2027-04-01', value: { rate: 300, upToMinor: 100_000, above: 4000 } };
  it('a new rule counts from its day: not the day before, and for ever after', () => {
    setGstRules([...FIRST_GST_RULES, next]);
    expect(gstRule('by_price', '2027-03-31')).toEqual({ rate: 500, upToMinor: 250_000, above: 1800 });
    for (const day of ['2027-04-01', '2027-04-02', '2031-01-01']) expect(gstRule('by_price', day)).toEqual(next.value);
    expect(lineTax(shoe, '2027-03-31')).not.toEqual(lineTax(shoe, '2027-04-01'));
    expect(calculateDocument([{ qtyMilli: 1000, unitPriceMinor: 200_000, priceIncludesTax: false, ...lineTax(shoe, '2027-04-01') }], { roundToRupee: false }).lines[0]).toMatchObject({ taxRate: 4000, taxableMinor: 200_000 });
    expect(calculateDocument([{ qtyMilli: 1000, unitPriceMinor: 200_000, priceIncludesTax: false, ...lineTax(shoe, '2027-03-31') }], { roundToRupee: false }).lines[0]).toMatchObject({ taxRate: 500 });
  });
  it('the order they arrive in does not matter, and a day before the first rule gets the first one', () => {
    setGstRules([next, ...FIRST_GST_RULES]);
    expect(gstRule('by_price', '2026-12-31').rate).toBe(500);
    expect(gstRule('by_price', '2020-01-01').rate).toBe(500);
  });
  it('a kind without a rule keeps the one of the program, and nothing at all changes nothing', () => {
    setGstRules([next]);
    expect(gstRule('usual')).toEqual({ rate: 1800 });
    expect(beautyRule()).toBeUndefined(); // waits for the approval of the team
    setGstRules(undefined);
    expect(gstRule('by_price', '2027-04-01').rate).toBe(300);
  });
  it('the words follow the rule', () => {
    const before = gstByPriceLabel();
    setGstRules([...FIRST_GST_RULES, { ...next, from: '2026-01-01' }]);
    expect(before).toContain('2,500');
    expect(gstByPriceLabel()).toContain('1,000');
  });
  it('a rate that ended is still known, an invented one is not', () => {
    for (const r of [0, 500, 1800, 4000, ...ENDED_GST_RATES]) expect(knownGstRate(r)).toBe(true);
    for (const r of [700, 1799, -500]) expect(knownGstRate(r)).toBe(false);
  });
  it('a day begins at midnight in India', () => {
    expect(indiaDay(Date.parse('2027-03-31T18:29:59Z'))).toBe('2027-03-31');
    expect(indiaDay(Date.parse('2027-03-31T18:30:00Z'))).toBe('2027-04-01');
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

describe('notices for an item whose rate follows its price', () => {
  const at = (salePriceMinor: number, over: object = {}, chargesGst = true) => byPriceNotices({ details: { gstByPrice: true }, taxRate: 500, priceIncludesTax: true, hsn: '6403', salePriceMinor, ...over }, { chargesGst });
  it('names the prices between the two clean ones, and only those', () => {
    expect(at(262_500)).toEqual([]);
    expect(at(262_501)).toHaveLength(1);
    expect(at(270_000)[0]).toMatch(/₹2,625 or less has 5%.*Above ₹2,950/);
    expect(at(295_000)).toHaveLength(1);
    expect(at(295_001)).toEqual([]);
    // What is billed does not change: 18% in the whole range.
    expect(itemRateAt({ details: { gstByPrice: true } }, 270_000)).toBe(1800);
  });
  it('is silent for a price before GST, a shop that charges none, and an item with a rate of its own', () => {
    expect(at(270_000, { priceIncludesTax: false })).toEqual([]);
    expect(at(270_000, {}, false)).toEqual([]);
    expect(at(270_000, { details: {}, hsn: '3405' })).toEqual([]);
  });
  it('asks to check an HSN the rule is not for', () => {
    for (const hsn of ['6109', '6203', '6302', '64', '6404', '', null, '6']) expect(at(100_000, { hsn }), String(hsn)).toEqual([]);
    for (const hsn of ['3405', '4203', '65']) expect(at(100_000, { hsn })[0]).toContain(`Check HSN ${hsn}`);
    expect(at(100_000, { hsn: '64069000' })[0]).toMatch(/insoles/);
    expect(at(270_000, { hsn: '3405' })).toHaveLength(2);
  });
});

/** The cases of docs/compliance/GST_REGRESSION_TEST_PLAN.md, Q1 and Q2. Rupees before GST, unless said otherwise. */
describe('test plan of the GST research', () => {
  const pair = (rupees: number, o: object = {}) => ({ qtyMilli: 1000, unitPriceMinor: Math.round(rupees * 100), ...lineTax(shoe), priceIncludesTax: false, ...o });
  const calc = (lines: Parameters<typeof calculateDocument>[0], o: object = {}) => calculateDocument(lines, { roundToRupee: false, ...o });
  const gst = (r: { taxMinor: number }) => r.taxMinor;
  it.each([
    ['F1', pair(2499.99), 500, 12_500], ['F2', pair(2500), 500, 12_500], ['F3', pair(2500.01), 1800, 45_000], ['F4', pair(2400, { qtyMilli: 2000 }), 500, 24_000],
    ['F5', pair(2625, { priceIncludesTax: true }), 500, 12_500], ['F6', pair(2625.01, { priceIncludesTax: true }), 1800, 40_042], ['F7', pair(2700, { priceIncludesTax: true }), 1800, 41_186],
    ['F8', pair(2950, { priceIncludesTax: true }), 1800, 45_000], ['F9', pair(2951, { priceIncludesTax: true }), 1800, 45_016], ['F10', pair(2400), 500, 12_000],
    ['F11', { qtyMilli: 1000, unitPriceMinor: 50_000, taxRate: 1800, priceIncludesTax: false }, 1800, 9_000],
    ['D1', pair(2600, { discountMinor: 10_000 }), 500, 12_500], ['D2', pair(2600, { discountMinor: 9_999 }), 1800, 45_000],
  ] as const)('%s', (_no, line, rate, tax) => {
    const r = calc([line]);
    expect(r.lines[0]!.taxRate).toBe(rate);
    // Halves of a paisa in CGST and SGST may differ from the figure of the paper by one.
    expect(Math.abs(gst(r) - tax)).toBeLessThanOrEqual(1);
  });
  it('D3 to D6: a discount on the bill is shared over the items, to the last paisa', () => {
    const d3 = calc([pair(2600), pair(1000)], { billDiscountMinor: 36_000 });
    expect(d3.lines.map((l) => [l.taxRate, l.taxableMinor])).toEqual([[500, 234_000], [500, 90_000]]);
    expect(gst(d3)).toBe(16_200);
    expect(gst(calc([pair(2600, { discountMinor: 26_000 }), pair(1000)]))).toBe(16_700);
    const fixed = (rate: number) => ({ qtyMilli: 1000, unitPriceMinor: 100_000, taxRate: rate, priceIncludesTax: false });
    expect(gst(calc([fixed(500), fixed(1800)], { billDiscountMinor: 20_000 }))).toBe(20_700);
    const d6 = calc([fixed(500), fixed(500), fixed(500)], { billDiscountMinor: 10_000 });
    expect(d6.lines.reduce((a, l) => a + l.taxableMinor, 0)).toBe(290_000);
  });
});

describe('the heading of a bill', () => {
  it('depends on the registration and the scheme', () => {
    expect(billTitle({})).toBe('Invoice');
    expect(billTitle({ composition: true })).toBe('Invoice');
    expect(billTitle({ gstin: '33AAKCA1234F1Z5' })).toBe('Tax invoice');
    expect(billTitle({ gstin: '33AAKCA1234F1Z5', composition: true })).toBe('Bill of supply');
  });
  it('why there is no credit is named by its real reason', () => {
    expect([whyNoCredit(false), whyNoCredit(false, 'regular'), whyNoCredit(false, 'composition'), whyNoCredit(true, 'no_credit')]).toEqual(['You have no GSTIN', 'You have no GSTIN', 'You are under the composition scheme', 'Your own GST rate allows no credit']);
  });
});
