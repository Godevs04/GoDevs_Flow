import { describe, expect, it } from 'vitest';
import { dealersFor, hintOf, INDUSTRIES, modulesToActivate, onlyAsked, setupChangeSchema, setupQuestions, tradeSetupSchema } from '../src/index';

const keys = (i: string, room = {}) => setupQuestions(i, room).map((q) => q.key);

describe('the questions of a trade', () => {
  it('asks each trade only what its answer changes', () => {
    expect(keys('footwear', { dealers: true })).toEqual(['sells', 'sizeSystem', 'shops', 'stock']);
    expect(keys('boutique')).toEqual(['alterations', 'shops', 'stock']);
    expect(keys('dairy')).toEqual(['expiryDays', 'shops', 'stock']);
    expect(keys('pharmacy', { dealers: true })).toEqual(['sells', 'shops', 'stock']);
    expect(keys('wholesale', { dealers: true })).toEqual(['shops', 'stock']);
    for (const i of ['healthcare', 'salon', 'hotel', 'education', 'logistics', 'real-estate', 'services']) expect(keys(i, { dealers: true }), i).toEqual(['shops']);
    expect(keys('')).toEqual([]);
  });
  it('never more than four, each with its start value among the answers, and none the plan has no room for', () => {
    const start = tradeSetupSchema.parse({});
    for (const i of INDUSTRIES) {
      const all = setupQuestions(i, { dealers: true, branches: 5, places: null });
      expect(all.length, i).toBeLessThanOrEqual(4);
      for (const q of all) expect(q.options.map((o) => o.value), `${i} ${q.key}`).toContain(start[q.key]);
      const small = keys(i, { branches: 1, places: 1 });
      expect(small).not.toContain('shops');
      expect(small).not.toContain('stock');
      expect(small).not.toContain('sells');
    }
  });
  it('keeps only what was asked, and a change carries no start values', () => {
    expect(onlyAsked(setupQuestions('salon'), tradeSetupSchema.parse({ shops: 'several', stock: 'stock_room' }))).toEqual({ shops: 'several' });
    expect(setupChangeSchema.parse({ stock: 'stock_room' })).toEqual({ stock: 'stock_room' });
    expect(setupChangeSchema.safeParse({}).success).toBe(false);
    expect(setupChangeSchema.safeParse({ plan: 'enterprise' }).success).toBe(false);
  });
  it('shows the hint of the chosen answer, or the one for all', () => {
    const [sells, sizes] = setupQuestions('footwear', { dealers: true });
    expect(hintOf(sells!, 'retail_only')).toBeUndefined();
    expect(hintOf(sells!, 'retail_wholesale')).toMatch(/depends on your plan/);
    expect(hintOf(sizes!, 'EU')).toBe('Each style can have its own');
  });
  it('switches dealer functions and alterations on as answered, never beyond the plan', () => {
    expect(modulesToActivate([], 'boutique')).toContain('retail');
    expect(modulesToActivate([], 'boutique', { alterations: 'no' })).not.toContain('retail');
    expect(modulesToActivate([], 'boutique', { alterations: 'no' })).toContain('purchasing');
    expect(modulesToActivate([], 'dairy', { sells: 'retail_wholesale' })).not.toContain('wholesale');
    expect(modulesToActivate(['wholesale'], 'dairy', { sells: 'retail_wholesale' })).toContain('wholesale');
    expect(modulesToActivate(['wholesale'], 'dairy')).not.toContain('wholesale');
    expect(dealersFor([], 'footwear')).toBe(true);
    expect(dealersFor([], 'dairy')).toBe(false);
  });
});
