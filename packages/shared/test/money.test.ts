import { describe, expect, it } from 'vitest';
import { allocate, applyRate, divRound, extend, formatMoney, parseDecimal, toDecimalString, toStored } from '../src/money';

describe('divRound', () => {
  it('rounds half up away from zero', () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(4n, 3n)).toBe(1n);
  });
  it('supports banker rounding', () => {
    expect(divRound(5n, 2n, 'half_even')).toBe(2n);
    expect(divRound(7n, 2n, 'half_even')).toBe(4n);
  });
  it('rejects non-positive divisors', () => expect(() => divRound(1n, 0n)).toThrow());
});

describe('rates and extension', () => {
  it('computes 18% GST on ₹999.99 exactly', () => {
    // 99999 paise * 18% = 17999.82 → 18000 paise
    expect(applyRate(99_999n, 1800)).toBe(18_000n);
  });
  it('splits CGST/SGST without losing a paisa', () => {
    const tax = applyRate(10_001n, 1800); // 1800.18 → 1800
    const [cgst, sgst] = allocate(tax, [1n, 1n]);
    expect(cgst! + sgst!).toBe(tax);
  });
  it('extends weighted quantity (1.255 kg @ ₹120.00)', () => {
    expect(extend(12_000n, 1255)).toBe(15_060n);
  });
  it('avoids float error that 0.1 + 0.2 would cause', () => {
    expect(parseDecimal('0.10') + parseDecimal('0.20')).toBe(parseDecimal('0.30'));
  });
});

describe('allocate', () => {
  it('always sums to the total', () => {
    const parts = allocate(100n, [1n, 1n, 1n]);
    expect(parts).toEqual([34n, 33n, 33n]);
    expect(allocate(-100n, [1n, 1n, 1n]).reduce((a, b) => a + b, 0n)).toBe(-100n);
  });
});

describe('parse/format', () => {
  it('parses and rejects excess precision', () => {
    expect(parseDecimal('1234.5')).toBe(123_450n);
    expect(parseDecimal('-0.05')).toBe(-5n);
    expect(() => parseDecimal('1.005')).toThrow();
    expect(() => parseDecimal('1e3')).toThrow();
  });
  it('formats with Indian grouping', () => {
    expect(formatMoney(123_456_789n)).toBe('₹12,34,567.89');
    expect(formatMoney(-5n)).toBe('−₹0.05');
    expect(formatMoney(123_456_789n, { grouping: 'intl', currency: 'USD' })).toBe('USD 1,234,567.89');
    expect(toDecimalString(7n)).toBe('0.07');
  });
  it('refuses unsafe storage', () => expect(() => toStored(2n ** 60n)).toThrow());
});
