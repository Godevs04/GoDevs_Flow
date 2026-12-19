import { describe, expect, it } from 'vitest';
import { defaultSettings, moveColumn, normalizeColumnOrder, ORDERABLE_COLUMNS, templateSettingsSchema } from '../src/printing';

describe('item column order', () => {
  it('defaults to the standard order and repairs saved orders', () => {
    expect(templateSettingsSchema.parse({}).columnOrder).toEqual([...ORDERABLE_COLUMNS]);
    const fixed = normalizeColumnOrder(['amount', 'bogus', 'amount', 'item']);
    expect(fixed.slice(0, 2)).toEqual(['amount', 'item']);
    expect(fixed).toHaveLength(ORDERABLE_COLUMNS.length);
    expect(new Set(fixed).size).toBe(ORDERABLE_COLUMNS.length);
  });
  it('moves a column one step and refuses to move past either end', () => {
    expect(moveColumn(ORDERABLE_COLUMNS, 'item', -1).slice(0, 2)).toEqual(['item', 'sno']);
    expect(moveColumn(ORDERABLE_COLUMNS, 'sno', -1)).toEqual([...ORDERABLE_COLUMNS]);
    expect(moveColumn(ORDERABLE_COLUMNS, 'amount', 1)).toEqual([...ORDERABLE_COLUMNS]);
  });
  it('titles each document type', () => {
    expect(defaultSettings('A4', 'delivery_challan').header.title).toBe('Delivery Challan');
    expect(defaultSettings('80mm', 'receipt').header.title).toBe('Payment Receipt');
    expect(defaultSettings('A4', 'purchase_order').header.title).toBe('Purchase Order');
  });
});
