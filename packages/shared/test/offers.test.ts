import { describe, expect, it } from 'vitest';
import { applyOffers, calculateDocument, mrpError, offerRuns, offerText, priceWithTax, type OfferContext, type OfferLine, type OfferRule } from '../src/billing';

const NOW = new Date(2026, 11, 23, 18, 30); // a Wednesday
const ctx: OfferContext = { branchId: 'b1', customer: null, now: NOW };
let n = 0;
const offer = (o: Partial<OfferRule> & Pick<OfferRule, 'kind'>): OfferRule => ({ id: `o${++n}`, name: o.kind, onBill: false, customers: 'all', priority: 0, items: [], ...o });
const line = (productId: string, qty: number, price: number, o: Partial<OfferLine> = {}): OfferLine => ({ productId, categoryIds: [], qtyMilli: qty * 1000, unitPriceMinor: price, taxRate: 500, counted: true, takes: 'any', ...o });
const item = (productId: string, qty = 1, role: 'buy' | 'get' = 'buy') => ({ role, productId, qty });
const total = (r: { discounts: number[] }) => r.discounts.reduce((a, b) => a + b, 0);

describe('multi-buy', () => {
  const three = offer({ kind: 'multi_buy', buyQty: 3, priceMinor: 10_000, items: [{ role: 'buy', categoryId: 'snacks', qty: 1 }] });
  const snack = (id: string, qty: number, price: number) => line(id, qty, price, { categoryIds: ['snacks'] });

  it('prices each full group and leaves the rest alone', () => {
    const r = applyOffers([snack('a', 7, 4_000)], [three], ctx);
    expect(r.applied).toEqual([{ promotionId: three.id, name: 'multi_buy', kind: 'multi_buy', times: 2, savingMinor: 4_000 }]);
    expect(r.discounts).toEqual([4_000]);
  });
  it('mixes items, dearest first, and shares the saving by price', () => {
    const r = applyOffers([snack('a', 1, 3_000), snack('b', 2, 5_000), snack('c', 1, 4_000), line('d', 1, 9_000)], [three], ctx);
    // 5000 + 5000 + 4000 for 10000
    expect(r.discounts).toEqual([0, 2_857, 1_143, 0]);
    expect(total(r)).toBe(4_000);
  });
  it('is not given when the items are cheaper than the offer', () => {
    expect(applyOffers([snack('a', 3, 3_000)], [three], ctx)).toEqual({ applied: [], discounts: [0] });
  });
  it('stops at the most times per bill', () => {
    expect(applyOffers([snack('a', 9, 4_000)], [{ ...three, maxPerBill: 1 }], ctx).applied[0]).toMatchObject({ times: 1, savingMinor: 2_000 });
  });
  it('does not mix GST rates, or loose goods, in a group', () => {
    expect(applyOffers([snack('a', 2, 4_000), { ...snack('b', 1, 4_000), taxRate: 1200 }], [three], ctx).applied).toEqual([]);
    expect(applyOffers([{ ...snack('a', 3, 4_000), counted: false }], [three], ctx).applied).toEqual([]);
  });
  it('handles very large quantities at once', () => {
    const t = Date.now();
    expect(applyOffers([snack('a', 900_000, 4_000), snack('b', 900_001, 3_900)], [three], ctx).applied[0]!.times).toBe(600_000);
    expect(Date.now() - t).toBeLessThan(500);
  });
});

describe('buy X get Y', () => {
  it('same items: the cheapest of each group are free, and the saving is spread over the group', () => {
    const o = offer({ kind: 'buy_get', buyQty: 2, getQty: 1, items: [item('a'), item('b')] });
    const r = applyOffers([line('a', 2, 6_000), line('b', 1, 3_000)], [o], ctx);
    expect(r.applied[0]).toMatchObject({ times: 1, savingMinor: 3_000 });
    expect(r.discounts).toEqual([2_400, 600]);
    expect(applyOffers([line('a', 2, 6_000)], [o], ctx).applied).toEqual([]);
  });
  it('another item, at part of the price', () => {
    const o = offer({ kind: 'buy_get', buyQty: 1, getQty: 1, rate: 5_000, items: [item('phone'), item('case', 1, 'get')] });
    const r = applyOffers([line('phone', 1, 1_000_000), line('case', 3, 50_000)], [o], ctx);
    expect(r.applied[0]).toMatchObject({ times: 1, savingMinor: 25_000 });
    expect(total(r)).toBe(25_000);
  });
  it('an item that counts on both sides is never used twice', () => {
    const o = offer({ kind: 'buy_get', buyQty: 1, getQty: 1, items: [item('a'), item('a', 1, 'get')] });
    expect(applyOffers([line('a', 1, 5_000)], [o], ctx).applied).toEqual([]);
    expect(applyOffers([line('a', 5, 5_000)], [o], ctx).applied[0]).toMatchObject({ times: 2, savingMinor: 10_000 });
  });
});

describe('bundle', () => {
  const o = offer({ kind: 'bundle', priceMinor: 20_000, items: [item('soap', 2), item('brush')] });
  it('needs the whole set, and counts how many are complete', () => {
    expect(applyOffers([line('soap', 3, 6_000), line('brush', 3, 12_000)], [o], ctx).applied[0]).toMatchObject({ times: 1, savingMinor: 4_000 });
    expect(applyOffers([line('soap', 4, 6_000), line('brush', 2, 12_000)], [o], ctx).applied[0]).toMatchObject({ times: 2, savingMinor: 8_000 });
    expect(applyOffers([line('soap', 4, 6_000)], [o], ctx).applied).toEqual([]);
  });
});

describe('percentage and amount off', () => {
  it('works on loose goods too, from a smallest quantity, up to a limit', () => {
    const o = offer({ kind: 'percent', rate: 1_000, items: [item('rice')] });
    expect(applyOffers([line('rice', 1.5, 6_000, { counted: false })], [o], ctx).discounts).toEqual([900]);
    expect(applyOffers([line('rice', 1.5, 6_000)], [{ ...o, minQty: 2 }], ctx).applied).toEqual([]);
    expect(applyOffers([line('rice', 10, 6_000)], [{ ...o, maxDiscountMinor: 2_500 }], ctx).discounts).toEqual([2_500]);
    expect(applyOffers([line('rice', 10, 6_000)], [{ ...o, maxPerBill: 2 }], ctx).discounts).toEqual([1_200]);
  });
  it('an amount never takes a price below zero', () => {
    expect(applyOffers([line('a', 2, 300)], [offer({ kind: 'amount', amountMinor: 500 })], ctx).discounts).toEqual([600]);
  });
  it('on the bill: counts after item offers, and gives way to a discount typed on the bill', () => {
    const items = offer({ kind: 'percent', rate: 1_000, items: [item('a')] });
    const bill = offer({ kind: 'amount', onBill: true, amountMinor: 5_000, minBillMinor: 95_000 });
    const lines = [line('a', 1, 50_000), line('b', 1, 50_000)];
    expect(applyOffers(lines, [items, bill], ctx).applied.map((x) => x.savingMinor)).toEqual([5_000, 5_000]);
    expect(applyOffers(lines, [items, { ...bill, minBillMinor: 95_001 }], ctx).applied).toHaveLength(1);
    expect(applyOffers(lines, [items, bill], { ...ctx, manualBillDiscount: true }).applied).toHaveLength(1);
  });
});

describe('which offers apply', () => {
  const ten = offer({ kind: 'percent', rate: 1_000 });
  const twenty = offer({ kind: 'percent', rate: 2_000 });
  it('one offer per unit: priority first, then the best for the customer', () => {
    expect(applyOffers([line('a', 1, 10_000)], [ten, twenty], ctx).discounts).toEqual([2_000]);
    expect(applyOffers([line('a', 1, 10_000)], [{ ...ten, priority: 1 }, twenty], ctx).discounts).toEqual([1_000]);
  });
  it('units left over by one offer may take another', () => {
    const two = offer({ kind: 'multi_buy', buyQty: 2, priceMinor: 10_000, priority: 1 });
    expect(applyOffers([line('a', 3, 10_000)], [ten, two], ctx).discounts).toEqual([11_000]);
  });
  it('skips hand-priced lines, and wholesale prices unless the offer is for wholesale customers', () => {
    expect(applyOffers([line('a', 1, 10_000, { takes: 'none' })], [ten], ctx).applied).toEqual([]);
    expect(applyOffers([line('a', 1, 10_000, { manualDiscountMinor: 100 })], [ten], ctx).applied).toEqual([]);
    const w: OfferContext = { ...ctx, customer: { tier: 'wholesale' } };
    expect(applyOffers([line('a', 1, 10_000, { takes: 'wholesale' })], [ten], w).applied).toEqual([]);
    expect(applyOffers([line('a', 1, 10_000, { takes: 'wholesale' })], [{ ...ten, customers: 'wholesale' }], w).discounts).toEqual([1_000]);
  });
  it('covers the sizes and colours of an item', () => {
    expect(applyOffers([line('a-red', 1, 10_000, { variantGroupId: 'a' })], [{ ...ten, items: [item('a')] }], ctx).applied).toHaveLength(1);
  });
  it('dates, days, hours, branch and customer', () => {
    const at = (h: number, m = 0, day = 23) => ({ ...ctx, now: new Date(2026, 11, day, h, m) });
    expect(offerRuns({ ...ten, startsAt: new Date(2026, 11, 24) }, ctx)).toBe(false);
    expect(offerRuns({ ...ten, endsAt: NOW }, ctx)).toBe(false);
    expect(offerRuns({ ...ten, days: [3] }, ctx)).toBe(true);
    expect(offerRuns({ ...ten, days: [4] }, ctx)).toBe(false);
    const evening = { ...ten, fromMinute: 18 * 60, toMinute: 20 * 60 };
    expect([17.99, 18, 19.99, 20].map((h) => offerRuns(evening, at(Math.floor(h), Math.floor((h % 1) * 60))))).toEqual([false, true, true, false]);
    const night = { ...ten, fromMinute: 22 * 60, toMinute: 2 * 60, days: [3] }; // Wednesday night
    expect([at(23), at(1, 0, 24), at(1), at(2, 0, 24)].map((c) => offerRuns(night, c))).toEqual([true, true, false, false]);
    expect(offerRuns({ ...ten, branchIds: ['b2'] }, ctx)).toBe(false);
    expect(offerRuns({ ...ten, customers: 'registered' }, ctx)).toBe(false);
    expect(offerRuns({ ...ten, customers: 'retail' }, { ...ctx, customer: { tier: 'wholesale' } })).toBe(false);
  });
});

it('a price without tax: the customer still pays the offer price', () => {
  const lines = [line('a', 3, 4_000, { priceIncludesTax: false, taxRate: 1800 })]; // 47.20 each with GST
  const r = applyOffers(lines, [offer({ kind: 'multi_buy', buyQty: 3, priceMinor: 10_000 })], ctx);
  const doc = calculateDocument([{ qtyMilli: 3_000, unitPriceMinor: 4_000, taxRate: 1800, priceIncludesTax: false, discountMinor: r.discounts[0] }]);
  expect(doc.totalMinor).toBe(10_000);
  expect(r.applied[0]!.savingMinor).toBe(4_160);
});

it('random baskets: never below zero, never more than a line is worth, and the parts add up', () => {
  let seed = 7;
  const rnd = (m: number) => { // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % m;
  };
  const ids = ['a', 'b', 'c', 'd'];
  let given = 0;
  const kinds = new Set<string>();
  for (let i = 0; i < 3_000; i++) {
    const lines = Array.from({ length: 1 + rnd(5) }, () => line(ids[rnd(4)]!, 1 + rnd(8), 100 + rnd(20_000), { taxRate: [0, 500, 1800][rnd(3)]!, counted: rnd(6) > 0, manualDiscountMinor: rnd(8) ? 0 : 50 }));
    const offers = Array.from({ length: 1 + rnd(4) }, () => {
      const kind = (['multi_buy', 'buy_get', 'bundle', 'percent', 'amount'] as const)[rnd(5)]!;
      return offer({
        kind, buyQty: 1 + rnd(3), getQty: 1 + rnd(2), rate: 1 + rnd(10_000), priceMinor: rnd(30_000), amountMinor: 1 + rnd(5_000), priority: rnd(3), onBill: ['percent', 'amount'].includes(kind) && rnd(3) === 0,
        maxPerBill: rnd(3) ? null : 1 + rnd(3), maxDiscountMinor: rnd(4) ? null : 1 + rnd(4_000), items: rnd(3) ? [item(ids[rnd(4)]!, 1 + rnd(2)), item(ids[rnd(4)]!, 1, rnd(2) ? 'get' : 'buy')] : kind === 'bundle' ? [item('a')] : [],
      });
    });
    const r = applyOffers(lines, offers, ctx);
    r.discounts.forEach((d, j) => {
      expect(Number.isInteger(d)).toBe(true);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d + (lines[j]!.manualDiscountMinor ?? 0)).toBeLessThanOrEqual(Math.max(lines[j]!.manualDiscountMinor ?? 0, (lines[j]!.qtyMilli / 1000) * lines[j]!.unitPriceMinor));
    });
    expect(total(r)).toBe(r.applied.reduce((a, x) => a + x.savingMinor, 0));
    given += r.applied.length;
    r.applied.forEach((x) => kinds.add(x.kind));
  }
  expect(given).toBeGreaterThan(3_000);
  expect([...kinds].sort()).toEqual(['amount', 'bundle', 'buy_get', 'multi_buy', 'percent']);
});

describe('MRP', () => {
  const rice = { name: 'Rice', mrpMinor: 10_000, taxRate: 500, cessRate: 0, priceIncludesTax: true };
  it('is the most a customer pays, tax included', () => {
    expect(mrpError(rice, 10_000)).toBeNull();
    expect(mrpError(rice, 10_001)).toContain('MRP is ₹100.00');
    const plus = { ...rice, priceIncludesTax: false };
    expect(priceWithTax(plus, 9_524)).toBe(10_000);
    expect(mrpError(plus, 9_524)).toBeNull();
    expect(mrpError(plus, 9_600)).toContain('₹100.80 with GST');
  });
  it('leaves out services, dishes, exempt items and items without one', () => {
    for (const x of [{ kind: 'service' }, { kind: 'menu_item' }, { mrpExempt: true }, { mrpMinor: null }, { mrpMinor: 0 }]) expect(mrpError({ ...rice, ...x }, 99_999)).toBeNull();
    expect(mrpError(rice, 10_500, 11_000)).toBeNull();
    expect(mrpError(rice, 9_500, 9_000)).toBeTruthy();
  });
});

it('describes an offer', () => {
  expect(offerText(offer({ kind: 'multi_buy', buyQty: 3, priceMinor: 10_000 }))).toBe('Any 3 for ₹100');
  expect(offerText(offer({ kind: 'buy_get', buyQty: 2, getQty: 1 }))).toBe('Buy 2, get 1 free');
  expect(offerText(offer({ kind: 'percent', rate: 1_250, onBill: true, minBillMinor: 100_000, maxDiscountMinor: 20_050 }))).toBe('12.5% off the bill, up to ₹200.50 on bills from ₹1,000');
});
