import { describe, expect, it } from 'vitest';
import { aboutTheSame, compareSizes, compareVariants, contentLabel, convertContent, experienceFor, isColourAxis, isSizeAxis, mayChoose, PILOT_INDUSTRIES, pricePerUnit, productDetails, readTradeConfig, SIZE_SYSTEMS, tradeConfigSchema, USUAL_SIZES, variantCodes, variantLabel } from '../src/industry';
import { LAUNCH_INDUSTRIES } from '../src/billing/plans';

describe('shoe sizes', () => {
  it('stand in their natural order, half sizes between', () => {
    expect(['10', '7', '6.5', '6', '7.5'].sort(compareSizes)).toEqual(['6', '6.5', '7', '7.5', '10']);
    expect(['XL', 'S', '3XL', 'M', 'XXS'].sort(compareSizes)).toEqual(['XXS', 'S', 'M', 'XL', '3XL']);
    expect(['Free', 'M', '8'].sort(compareSizes)).toEqual(['8', 'M', 'Free']);
  });
  it('puts the sizes of a design colour by colour, smallest first', () => {
    const mixed = [{ Size: '10', Colour: 'Black' }, { Size: '6', Colour: 'Blue' }, { Size: '9', Colour: 'Black' }, { Colour: 'Black', Size: '6' }];
    expect(mixed.sort(compareVariants).map((v) => `${v.Colour} ${v.Size}`)).toEqual(['Black 6', 'Black 9', 'Black 10', 'Blue 6']);
    expect([{ Storage: '256 GB' }, { Storage: '64 GB' }, {}].sort(compareVariants as never)).toEqual([{}, { Storage: '64 GB' }, { Storage: '256 GB' }]);
  });
  it('show about the same size in other systems, and keep what was typed', () => {
    const same = aboutTheSame('8', 'UK', 'men')!;
    expect(same).toMatchObject({ UK: '8', US: '9', EU: '42' });
    expect(aboutTheSame('6', 'UK', 'women')).toMatchObject({ US: '8', EU: '39' });
    for (const bad of ['', 'M', '0', '-3']) expect(aboutTheSame(bad, 'UK')).toBeNull();
  });
  it('are offered in every system and in order', () => {
    for (const s of SIZE_SYSTEMS) for (const list of Object.values(USUAL_SIZES[s])) expect([...list].sort(compareSizes)).toEqual([...list]);
  });
  it('are known by the name of the axis', () => {
    expect(['Size', 'uk', 'EU'].every(isSizeAxis)).toBe(true);
    expect(['Colour', 'color'].every(isColourAxis)).toBe(true);
    expect(isSizeAxis('Fabric') || isColourAxis('Size')).toBe(false);
  });
});

describe('codes of new variants', () => {
  it('say the colour and then the size, and never repeat', () => {
    expect(variantCodes([{ Size: '7', Colour: 'Black' }, { Size: '10', Colour: 'Black' }, { Size: '7.5', Colour: 'Tan' }], 'RUN')).toEqual(['RUN-BLK-07', 'RUN-BLK-10', 'RUN-TAN-07H']);
    expect(variantCodes([{ Colour: 'Sea blue' }, { Colour: 'Sea-blue' }], 'X', new Set(['X-SEABLU']))).toEqual(['X-SEABLU-2', 'X-SEABLU-3']);
  });
});

describe('facts of an item', () => {
  it('refuse what is not known and a wrong FSSAI number', () => {
    expect(productDetails.safeParse({ footwear: { articleNo: 'A1', wings: true } }).success).toBe(false);
    expect(productDetails.safeParse({ food: { licenceNo: '123' } }).success).toBe(false);
    expect(productDetails.safeParse({ food: { licenceNo: '1'.repeat(14) } }).success).toBe(true);
  });
  it('compare packs by weight or volume, never one with the other', () => {
    expect(convertContent(500_000, 'g', 'kg')).toBe(500);
    expect(convertContent(500_000, 'g', 'ml')).toBeNull();
    expect(pricePerUnit(32_500, { netMilli: 500_000, netUnit: 'g' })).toEqual({ minor: 65_000, unit: 'kg' });
    expect(pricePerUnit(3_000, { netMilli: 200_000, netUnit: 'ml' })).toEqual({ minor: 15_000, unit: 'l' });
    expect(pricePerUnit(3_000, {})).toBeNull();
    expect(contentLabel({ netMilli: 1_000, netUnit: 'kg' })).toBe('1 kg');
  });
});

describe('rules of the trade', () => {
  it('start without any limit, so nothing changes for a business that never opens them', () => {
    expect(readTradeConfig(null)).toMatchObject({ sizeSystem: 'UK', nearExpiryDays: 30, minDaysOnReceipt: null, returns: { days: null, inspect: false, otherBranch: false } });
  });
  it('keep the good parts of a stored value that is partly broken', () => {
    expect(readTradeConfig({ sizeSystem: 'EU', nearExpiryDays: -4, old: 1 })).toMatchObject({ sizeSystem: 'EU', nearExpiryDays: 30 });
    expect(tradeConfigSchema.safeParse({ returns: { methods: [] } }).success).toBe(false);
  });
});

describe('trades that are being tried', () => {
  it('can be chosen only when TeamGoDevs has opened them, and are not announced', () => {
    for (const k of PILOT_INDUSTRIES) {
      expect(experienceFor(k)?.status).toBe('pilot');
      expect(mayChoose(k)).toBe(false);
      expect(mayChoose(k, [k])).toBe(true);
      expect(LAUNCH_INDUSTRIES.join(' ').toLowerCase()).not.toContain(k);
    }
    expect(mayChoose('retail')).toBe(true);
  });

  it('promise nothing at sign-up that a plan on sale does not have', () => {
    for (const k of PILOT_INDUSTRIES) expect(`${experienceFor(k)!.name} ${experienceFor(k)!.about}`).not.toMatch(/dealer|wholesale|price list|sales order|branch/i);
  });
});

it('writes a size as the name does, whatever order the attributes come back in', () => {
  expect(variantLabel({ name: 'Runner — Black / 7', attributes: { Size: '7', Colour: 'Black' } })).toBe('Black / 7');
  expect(variantLabel({ name: 'Renamed', attributes: { Size: '7', Colour: 'Black' } })).toBe('Black / 7');
  expect(variantLabel({ name: 'Shoe polish' })).toBe('Shoe polish');
});
