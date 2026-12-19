import { describe, expect, it } from 'vitest';
import { needsWholeQty, wholeQtyError } from '../src/billing';

describe('whole-unit quantities', () => {
  it('counted goods need whole numbers; measured units, services and menu items do not', () => {
    expect(needsWholeQty({ unit: 'pcs', kind: 'standard' })).toBe(true);
    expect(needsWholeQty({ unit: 'Strip', kind: 'medicine' })).toBe(true);
    expect(needsWholeQty({ unit: 'kg', kind: 'ingredient' })).toBe(false);
    expect(needsWholeQty({ unit: 'mtr' })).toBe(false);
    expect(needsWholeQty({ unit: 'hr', kind: 'service' })).toBe(false);
    expect(needsWholeQty({ unit: 'plate', kind: 'menu_item' })).toBe(false);
    expect(needsWholeQty({})).toBe(true); // defaults to pcs
  });
  it('explains a fractional quantity of a counted item', () => {
    expect(wholeQtyError({ name: 'Silk saree', unit: 'pcs' }, 2_000)).toBeNull();
    expect(wholeQtyError({ name: 'Silk saree', unit: 'pcs' }, 200)).toBe('Silk saree is counted in whole pcs; enter a whole number');
    expect(wholeQtyError({ name: 'Rice', unit: 'kg' }, 1_250)).toBeNull();
  });
});
