import { describe, expect, it } from 'vitest';
import { amountInWords, calculateDocument, ean13, financialYear, grossWithWastage, parseWeighedBarcode, stateCodeOf } from '../src/billing';

describe('calculateDocument', () => {
  it('splits intra-state GST into equal CGST and SGST on exclusive prices', () => {
    const r = calculateDocument([{ qtyMilli: 2000, unitPriceMinor: 10_000, taxRate: 1800 }], { roundToRupee: false });
    expect(r.taxableMinor).toBe(20_000);
    expect(r.cgstMinor).toBe(1_800);
    expect(r.sgstMinor).toBe(1_800);
    expect(r.totalMinor).toBe(23_600);
  });

  it('inclusive MRP totals exactly the quoted price', () => {
    const r = calculateDocument([{ qtyMilli: 3000, unitPriceMinor: 9_999, taxRate: 1200, priceIncludesTax: true }], { roundToRupee: false });
    expect(r.totalMinor).toBe(29_997);
    expect(r.taxableMinor + r.taxMinor).toBe(29_997);
    expect(r.cgstMinor).toBe(r.sgstMinor);
  });

  it('uses IGST across states', () => {
    const r = calculateDocument([{ qtyMilli: 1000, unitPriceMinor: 100_000, taxRate: 500 }], { interState: true });
    expect(r.igstMinor).toBe(5_000);
    expect(r.cgstMinor + r.sgstMinor).toBe(0);
  });

  it('allocates bill discount without losing a paisa and rounds to the rupee', () => {
    const r = calculateDocument(
      [
        { qtyMilli: 1000, unitPriceMinor: 33_333, taxRate: 500 },
        { qtyMilli: 1000, unitPriceMinor: 33_333, taxRate: 1800 },
        { qtyMilli: 1000, unitPriceMinor: 33_334, taxRate: 0 },
      ],
      { billDiscountMinor: 1_000 },
    );
    expect(r.discountMinor).toBe(1_000);
    expect(r.taxableMinor).toBe(99_000);
    expect(r.totalMinor % 100).toBe(0);
    expect(r.totalMinor - r.roundOffMinor).toBe(r.taxableMinor + r.taxMinor);
    expect(r.taxSummary.map((s) => s.taxRate)).toEqual([0, 500, 1800]);
  });

  it('handles weighed quantities and percentage discounts', () => {
    const r = calculateDocument([{ qtyMilli: 1_250, unitPriceMinor: 8_000, discountRate: 1000, taxRate: 0 }], { roundToRupee: false });
    expect(r.subtotalMinor).toBe(10_000);
    expect(r.discountMinor).toBe(1_000);
    expect(r.totalMinor).toBe(9_000);
  });

  it('rejects invalid input', () => {
    expect(() => calculateDocument([{ qtyMilli: 0, unitPriceMinor: 1, taxRate: 0 }])).toThrow();
    expect(() => calculateDocument([{ qtyMilli: 1000, unitPriceMinor: 100, taxRate: 0 }], { billDiscountMinor: 101 })).toThrow();
  });
});

describe('helpers', () => {
  it('writes amounts in Indian words', () => {
    expect(amountInWords(12_345_650)).toBe('Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Paise Fifty Only');
    expect(amountInWords(100)).toBe('Rupees One Only');
  });
  it('derives financial year, state code, EAN-13 and weighed barcodes', () => {
    expect(financialYear(new Date('2026-12-19'))).toBe('2026-27');
    expect(financialYear(new Date('2027-02-01'))).toBe('2026-27');
    expect(stateCodeOf('Tamil Nadu')).toBe('33');
    expect(stateCodeOf('29ABCDE1234F1Z5')).toBe('29');
    expect(ean13('400638133393')).toBe('4006381333931');
    expect(parseWeighedBarcode('2001234012507')).toEqual({ itemCode: '001234', qtyMilli: 1250 });
  });
});

describe('recipe wastage', () => {
  it('grosses up the net quantity by the expected wastage share', () => {
    expect(grossWithWastage(200, 0)).toBe(200);
    expect(grossWithWastage(200, 2000)).toBe(250); // 20% peel: 250 g raw gives 200 g
    expect(grossWithWastage(100, 3300)).toBe(150); // 149.25 rounds up
    expect(grossWithWastage(100, 9999)).toBe(1000); // capped at 90%
  });
});
