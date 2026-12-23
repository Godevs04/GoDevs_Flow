import { describe, expect, it } from 'vitest';
import { barcodeForms, barcodeProblem, inPacks, rateIn } from '../src/billing';

describe('product codes', () => {
  it('knows the two ways one label is reported', () => {
    expect(barcodeForms('036000291452')).toEqual(['036000291452', '0036000291452']);
    expect(barcodeForms(' 0036000291452 ')).toEqual(['0036000291452', '036000291452']);
    expect(barcodeForms('4006381333931')).toEqual(['4006381333931']);
    expect(barcodeForms('SHOP-1')).toEqual(['SHOP-1']);
  });
  it('checks the last digit of standard codes only', () => {
    for (const ok of ['4006381333931', '96385074', '036000291452', '10614141000415', 'SHOP-1', '12345']) expect(barcodeProblem(ok), ok).toBeNull();
    for (const bad of ['4006381333932', '96385075', '036000291453']) expect(barcodeProblem(bad), bad).toMatch(/last digit/);
  });
});

describe('what is left of an order line', () => {
  const packs = [{ id: 'case', sizeMilli: 24_000, forPurchase: true }, { id: 'old', sizeMilli: 6_000, forPurchase: false }];
  const line = { packUnitId: 'case', packPriceMinor: 48_000, unitPriceMinor: 2_000 };
  it('stays in cases while whole cases are left, else counts pieces', () => {
    expect(inPacks(packs, line, 48_000)).toEqual({ pack: packs[0], qtyMilli: 2_000, unitPriceMinor: 48_000 });
    expect(inPacks(packs, line, 30_000)).toEqual({ pack: null, qtyMilli: 30_000, unitPriceMinor: 2_000 });
    expect(inPacks(packs, { ...line, packUnitId: 'old' }, 6_000).pack).toBeNull();
    expect(inPacks(undefined, line, 24_000).pack).toBeNull();
  });
  it('changes the rate with the pack', () => {
    expect(rateIn(2_000, null, packs[0])).toBe(48_000);
    expect(rateIn(48_000, packs[0], null)).toBe(2_000);
  });
});
