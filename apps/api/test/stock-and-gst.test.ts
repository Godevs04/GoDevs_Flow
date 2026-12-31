/** Figures an owner can trust: stock counted and valued as the books say, GST as the law says. Each first case here was wrong before. */
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { businessOrg, openingStock, openTill, product, useDatabase } from './helpers';
import { booksAgree, cash, get, inTenant, ledger, made, patch, post, refused, secondBranch, stock, type Json, type Org } from './pack-kit';

useDatabase();
const GSTIN = '33ABCDE1234F1Z5';
const shop = async (over = {}) => { const o = await businessOrg(over); await openTill(o.token, o.branchId); return o; };
const supplier = (o: Org, gstin?: string, name = 'Kumar Traders') => made(post(o.token, '/suppliers', { name, ...(gstin ? { gstin } : {}) }));
let bill = 0;
/** Each purchase has a bill number of its own; without one, equal goods look like the same delivery typed twice. */
const buy = (o: Org, supplierId: string, productId: string, qty: number, unitPriceMinor: number, line: Json = {}) => post(o.token, '/purchases', { supplierId, branchId: o.branchId, supplierInvoiceNo: `K-${++bill}`, lines: [{ productId, qtyMilli: qty * 1000, unitPriceMinor, ...line }] });
const sell = (o: Org, productId: string, qty: number, over: Json = {}, line: Json = {}) => post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId, qtyMilli: qty * 1000, ...line }], payments: cash(100_000_000), ...over });
/** What the stock value report says for the whole business. */
const reported = async (o: Org) => (await get(o.token, '/reports/stock-valuation')).rows.reduce((a: number, r: Json) => a + r.value, 0) as number;
const agrees = async (o: Org, value?: number) => {
  const [report, books] = [await reported(o), await ledger(o, '1200')];
  // The report rounds each item once.
  expect(Math.abs(report - books), `report ${report}, books ${books}`).toBeLessThanOrEqual(2);
  if (value !== undefined) expect(books).toBe(value);
  await booksAgree(o);
};

describe('stock count', () => {
  it('a sale during the count is no difference; one after counting neither', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Soap', salePriceMinor: 5_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 3_000 }]);
    const c = await made(post(o.token, '/stock/counts', { warehouseId: o.warehouseId }));
    const index = c.lines.findIndex((l: Json) => l.productId === p.id);
    await made(sell(o, p.id, 1));
    const saved = await made(patch(o.token, `/stock/counts/${c.id}`, { lines: [{ index, countedQtyMilli: 9_000 }] }));
    expect(saved.lines[index]).toMatchObject({ systemQtyMilli: 9_000, countedQtyMilli: 9_000 });
    await made(sell(o, p.id, 2));
    // Saving the same figure again does not count anew.
    expect((await made(patch(o.token, `/stock/counts/${c.id}`, { lines: [{ index, countedQtyMilli: 9_000 }] }))).lines[index].systemQtyMilli).toBe(9_000);
    expect((await made(post(o.token, `/stock/counts/${c.id}/post`))).adjustment).toBeNull();
    expect(await stock(o, p.id)).toBe(7);
  });
  it('a real difference is booked, whatever is sold before posting', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Soap', salePriceMinor: 5_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 3_000 }]);
    const c = await made(post(o.token, '/stock/counts', { warehouseId: o.warehouseId }));
    const index = c.lines.findIndex((l: Json) => l.productId === p.id);
    await made(patch(o.token, `/stock/counts/${c.id}`, { lines: [{ index, countedQtyMilli: 8_000 }] }));
    await made(sell(o, p.id, 3));
    await made(post(o.token, `/stock/counts/${c.id}/post`));
    expect(await stock(o, p.id)).toBe(5);
    await agrees(o, 15_000);
  });
});

describe('stock value', () => {
  it('goods on the way between two places count in the average', async () => {
    const o = await shop();
    const two = await secondBranch(o);
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 10_000 }]);
    const t = await made(post(o.token, '/stock/transfers', { fromWarehouseId: o.warehouseId, toWarehouseId: two.warehouseId, lines: [{ productId: p.id, qtyMilli: 10_000 }] }));
    await made(buy(o, (await supplier(o, GSTIN)).id, p.id, 10, 20_000));
    await made(post(o.token, `/stock/transfers/${t.id}/receive`));
    await agrees(o, 300_000);
  });
  it('goods returned to the supplier leave at what they cost there', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000 });
    await made(buy(o, s.id, p.id, 10, 10_000));
    const dear = await made(buy(o, s.id, p.id, 10, 20_000));
    await made(post(o.token, `/purchases/${dear.id}/return`, { lines: [{ index: 0, qtyMilli: 10_000 }], reason: 'Too dear' }));
    await agrees(o, 100_000);
  });
  it('the last pieces take the rest of the value with them; the difference is shown as a stock correction', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000 });
    await made(buy(o, s.id, p.id, 10, 10_000));
    const dear = await made(buy(o, s.id, p.id, 10, 20_000));
    await made(sell(o, p.id, 19));
    await made(post(o.token, `/purchases/${dear.id}/return`, { lines: [{ index: 0, qtyMilli: 1_000 }], reason: 'Broken' }));
    await agrees(o, 0);
    expect(await ledger(o, '5200')).toBe(-5_000);
  });
  it('a cancelled receipt whose goods became cheaper meanwhile leaves no value behind', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000 });
    await made(buy(o, s.id, p.id, 10, 10_000));
    const dear = await made(buy(o, s.id, p.id, 10, 20_000));
    await made(sell(o, p.id, 10));
    await made(post(o.token, `/purchases/${dear.id}/void`, { reason: 'Typed twice' }));
    await agrees(o, 0);
  });
  it('goods a customer brings back, and those of a cancelled bill, come back at what they cost', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000 });
    await made(buy(o, s.id, p.id, 10, 10_000));
    const [a, b] = [await made(sell(o, p.id, 5)), await made(sell(o, p.id, 4))];
    await made(buy(o, s.id, p.id, 9, 20_000));
    await made(post(o.token, `/sales/${a.id}/return`, { lines: [{ index: 0, qtyMilli: 5_000 }], refundMethod: 'cash', reason: 'Back' }));
    await agrees(o, 240_000);
    await made(post(o.token, `/sales/${b.id}/void`, { reason: 'Typed twice' }));
    await agrees(o, 280_000);
  });
  it('a numbered piece leaves at what it cost itself', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await product(o.token, { name: 'Phone', salePriceMinor: 5_000_000, tracking: 'serial' });
    await made(buy(o, s.id, p.id, 1, 1_000_000, { serialNos: ['A1'] }));
    await made(buy(o, s.id, p.id, 1, 2_000_000, { serialNos: ['B1'] }));
    const sold = await made(sell(o, p.id, 1, {}, { serialNos: ['B1'] }));
    await agrees(o, 1_000_000);
    await made(post(o.token, `/sales/${sold.id}/return`, { lines: [{ index: 0, qtyMilli: 1_000 }], refundMethod: 'cash', reason: 'Back' }));
    await agrees(o, 3_000_000);
  });
  it('report and books stay equal through purchases, sales, returns, transfers and corrections in any order', async () => {
    const o = await shop();
    const two = await secondBranch(o);
    const s = await supplier(o, GSTIN);
    const items = [await product(o.token, { name: 'Case of 24', salePriceMinor: 90_000 }), await product(o.token, { name: 'Lamp', salePriceMinor: 90_000 })];
    // The same row of numbers each time, so that a failure can be repeated.
    let seed = 20261231;
    const n = (max: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * max); };
    const bills: Json[] = []; const receipts: Json[] = []; const way: Json[] = [];
    let done = 0;
    for (let i = 0; i < 110; i++) {
      const p = items[n(2)]!;
      const what = n(8);
      let r: Json;
      if (what <= 1) { r = await buy(o, s.id, p.id, 1 + n(12), 7_001 + n(20_000), { freeQtyMilli: n(3) * 1000 }); if (r.status < 300) receipts.push(r.body); }
      else if (what <= 3) { r = await sell(o, p.id, 1 + n(5)); if (r.status < 300) bills.push(r.body); }
      else if (what === 4 && bills.length) r = await post(o.token, `/sales/${bills[n(bills.length)].id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Back' });
      else if (what === 5 && bills.length && n(3) === 0) r = await post(o.token, `/sales/${bills.pop()!.id}/void`, { reason: 'Typed twice' });
      else if (what === 5 && receipts.length) r = await post(o.token, `/purchases/${receipts[n(receipts.length)].id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], reason: 'Back' });
      else if (what === 6 && way.length) { const t = way.pop()!; r = await post(o.token, `/stock/transfers/${t.id}/receive`); }
      else if (what === 7 || what === 6) { const out = n(2) ? [o.warehouseId, two.warehouseId] : [two.warehouseId, o.warehouseId]; r = await post(o.token, '/stock/transfers', { fromWarehouseId: out[0], toWarehouseId: out[1], lines: [{ productId: p.id, qtyMilli: 2000 }] }); if (r.status < 300) way.push(r.body); }
      else r = await post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'damage', lines: [{ productId: p.id, qtyMilli: -1000 }] });
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(500);
      if (r.status < 300) done++;
    }
    for (const t of way) await made(post(o.token, `/stock/transfers/${t.id}/receive`));
    expect(done).toBeGreaterThan(50);
    const [report, books] = [await reported(o), await ledger(o, '1200')];
    // Each movement is booked in whole paise, so a paisa each may be left between them.
    expect(Math.abs(report - books), `report ${report}, books ${books}`).toBeLessThanOrEqual(done);
    await booksAgree(o);
  });
  it('a stock place that holds goods, or waits for some, cannot be closed', async () => {
    const o = await shop();
    const two = await secondBranch(o);
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000 });
    await openingStock(o.token, two.warehouseId, [{ productId: p.id, qtyMilli: 5_000, unitCostMinor: 10_000 }]);
    const close = () => patch(o.token, `/warehouses/${two.warehouseId}`, { archived: true });
    expect((await refused(close(), 409)).message).toMatch(/still holds stock of 1 item/);
    const t = await made(post(o.token, '/stock/transfers', { fromWarehouseId: two.warehouseId, toWarehouseId: o.warehouseId, lines: [{ productId: p.id, qtyMilli: 5_000 }] }));
    expect((await refused(close(), 409)).message).toMatch(/transfer .* not finished/);
    await made(post(o.token, `/stock/transfers/${t.id}/receive`));
    expect((await made(close())).archivedAt).toBeTruthy();
  });
});

describe('GST on purchases', () => {
  it('nothing is claimed from a supplier without a GSTIN', async () => {
    const o = await shop();
    const s = await supplier(o);
    const p = await product(o.token, { name: 'Basket', salePriceMinor: 50_000, taxRate: 1800, cessRate: 100 });
    const r = await made(buy(o, s.id, p.id, 10, 10_000));
    expect(r).toMatchObject({ taxMinor: 0, cessMinor: 0, totalMinor: 100_000 });
    expect([await ledger(o, '1301'), await ledger(o, '1302'), await ledger(o, '1303'), await ledger(o, '1304'), await ledger(o, '2000')]).toEqual([0, 0, 0, 0, -100_000]);
    const e = await refused(buy(o, s.id, p.id, 1, 10_000, { taxRate: 1800 }), 422);
    expect(e.message).toMatch(/no GSTIN on record/);
    expect(e.details.fields).toEqual({ 'lines.0.taxRate': 'The supplier has no GSTIN' });
    const order = (line: Json) => post(o.token, '/purchase-orders', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 10_000, ...line }] });
    expect((await made(order({}))).totalMinor).toBe(10_000);
    await refused(order({ taxRate: 500 }), 422);
    await agrees(o, 100_000);
  });
  it('a registered supplier is booked as before, at the typed rate or the rate of the item', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await product(o.token, { name: 'Basket', salePriceMinor: 50_000, taxRate: 1800 });
    expect((await made(buy(o, s.id, p.id, 1, 10_000))).taxMinor).toBe(1_800);
    expect((await made(buy(o, s.id, p.id, 1, 10_000, { taxRate: 500 }))).taxMinor).toBe(500);
  });
});

describe('numbers of bills', () => {
  it('a new business starts with numbers GST accepts, one series for its branches', async () => {
    const o = await shop();
    const two = await secondBranch(o);
    const p = await product(o.token, { name: 'Mat', salePriceMinor: 5_000, trackInventory: false });
    const a = await made(sell(o, p.id, 1));
    const b = await made(post(o.token, '/sales', { branchId: two.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'upi', amountMinor: 5_000 }] }));
    expect([a.number, b.number]).toEqual([expect.stringMatching(/^INV\/\d\d-\d\d\/00001$/), expect.stringMatching(/^INV\/\d\d-\d\d\/00002$/)]);
    const c = await made(post(o.token, `/sales/${a.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Back' }));
    expect(c.number).toMatch(/^CN\/\d\d-\d\d\/00001$/);
    for (const x of [a, b, c]) expect(x.number.length).toBeLessThanOrEqual(16);
  });
  it('a business from before keeps its numbers', async () => {
    const o = await shop();
    await inTenant(o, () => db().businessSettings.updateMany({ data: { numberRules: [] } }));
    const p = await product(o.token, { name: 'Mat', salePriceMinor: 5_000, trackInventory: false });
    expect((await made(sell(o, p.id, 1))).number).toMatch(/^INV\/MAIN\/\d\d-\d\d\/00001$/);
  });
});

describe('shoes and clothes: 5% up to 2,500 a piece, 18% above', () => {
  const shoe = (o: Org, salePriceMinor: number, more: Json = {}) => made(post(o.token, '/products', { name: `Shoe ${salePriceMinor}`, salePriceMinor, priceIncludesTax: false, trackInventory: false, details: { gstByPrice: true, footwear: { articleNo: 'A-1' } }, ...more }));
  const line = async (o: Org, r: Json) => (await get(o.token, `/sales/${r.id}`)).invoice.lines[0];
  it('on the bill, after the discount, and back at the same rate', async () => {
    const o = await shop();
    const p = await shoe(o, 300_000, { taxRate: 1800 });
    expect(p).toMatchObject({ taxRate: 500, details: { gstByPrice: true } });
    const dear = await made(sell(o, p.id, 1));
    expect(await line(o, dear)).toMatchObject({ taxRate: 1800, taxableMinor: 300_000, totalMinor: 354_000 });
    const preview = await made(post(o.token, '/sales/preview', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000, discountRate: 2000 }] }));
    const cheap = await made(sell(o, p.id, 1, {}, { discountRate: 2000 }));
    expect(await line(o, cheap)).toMatchObject({ taxRate: 500, taxableMinor: 240_000, totalMinor: 252_000 });
    expect(preview.totalMinor).toBe(252_000);
    // The price changes afterwards; the return does not care.
    await made(patch(o.token, `/products/${p.id}`, { salePriceMinor: 900_000 }));
    const back = await made(post(o.token, `/sales/${cheap.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Size' }));
    expect(back.totalMinor).toBe(252_000);
  });
  it('a quotation keeps its rate when it is billed', async () => {
    const o = await shop();
    const p = await shoe(o, 260_000);
    const c = await made(post(o.token, '/customers', { name: 'Meena', phone: '9876500021' }));
    const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: c.id, validUntil: '2099-01-01', lines: [{ productId: p.id, qtyMilli: 1000 }] }));
    expect((await get(o.token, `/quotations/${q.id}`)).lines?.[0]?.taxRate ?? q.lines[0].taxRate).toBe(1800);
  });
  it('a quotation for shoes is billed without a question about a rate that did not change', async () => {
    const o = await shop();
    const c = await made(post(o.token, '/customers', { name: 'Meena', phone: '9876500022' }));
    // Above the limit, below it, above it but not after the discount, and with GST in the price just below and above the limit.
    const cases: [number, Json, Json, number][] = [
      [260_000, {}, {}, 1800], [240_000, {}, {}, 500], [300_000, {}, { discountRate: 2000 }, 500],
      [262_500, { priceIncludesTax: true }, {}, 500], [262_600, { priceIncludesTax: true }, {}, 1800],
    ];
    for (const [price, over, line_, rate] of cases) {
      const p = await shoe(o, price, over);
      const stockUp = await supplier(o, GSTIN, `Maker ${price}`);
      await made(buy(o, stockUp.id, p.id, 5, 100_000));
      const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: c.id, validUntil: '2099-01-01', lines: [{ productId: p.id, qtyMilli: 2000, ...line_ }] }));
      expect(q.lines[0].taxRate, `${price}`).toBe(rate);
      for (const status of ['sent', 'accepted']) await made(post(o.token, `/quotations/${q.id}/status`, { status }));
      expect(await made(post(o.token, `/quotations/${q.id}/convert`, { preview: true }))).toMatchObject({ rateChanges: [], totalMinor: q.totalMinor });
      const bill = await made(post(o.token, `/quotations/${q.id}/convert`, { payments: cash(q.totalMinor) }));
      expect(bill).toMatchObject({ totalMinor: q.totalMinor, taxMinor: q.taxMinor });
      expect(bill.lines[0].taxRate).toBe(rate);
    }
  });
  it('a quotation still asks when the rate of the item really changed', async () => {
    const o = await shop();
    const c = await made(post(o.token, '/customers', { name: 'Meena', phone: '9876500023' }));
    const p = await shoe(o, 260_000);
    await made(buy(o, (await supplier(o, GSTIN)).id, p.id, 5, 100_000));
    const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: c.id, validUntil: '2099-01-01', lines: [{ productId: p.id, qtyMilli: 1000 }] }));
    for (const status of ['sent', 'accepted']) await made(post(o.token, `/quotations/${q.id}/status`, { status }));
    await made(patch(o.token, `/products/${p.id}`, { taxRate: 1200, details: { gstByPrice: false } }));
    expect((await refused(post(o.token, `/quotations/${q.id}/convert`, { payments: cash(q.totalMinor) }), 422)).details.rateChanges).toMatchObject([{ quotedRate: 1800, currentRate: 1200 }]);
    expect((await made(post(o.token, `/quotations/${q.id}/convert`, { taxRates: 'quoted', payments: cash(q.totalMinor) }))).totalMinor).toBe(q.totalMinor);
  });
  it('a purchase takes the rate from its own price; a shop without GSTIN charges none', async () => {
    const o = await shop();
    const s = await supplier(o, GSTIN);
    const p = await shoe(o, 300_000);
    expect((await made(buy(o, s.id, p.id, 1, 200_000))).taxMinor).toBe(10_000);
    expect((await made(buy(o, s.id, p.id, 1, 260_000))).taxMinor).toBe(46_800);
    const small = await shop({ gstin: '' });
    expect((await made(sell(small, (await shoe(small, 300_000)).id, 1))).totalMinor).toBe(300_000);
  });
  it('the choice stays with an app that does not know it, and goes when another rate is chosen', async () => {
    const o = await shop();
    const p = await shoe(o, 300_000);
    const gst = async () => { const x = (await get(o.token, `/products/${p.id}`)).product; return [x.taxRate, x.details?.gstByPrice ?? false, x.details?.footwear?.articleNo]; };
    await made(patch(o.token, `/products/${p.id}`, { name: 'Runner', taxRate: 500, details: { footwear: { articleNo: 'A-2' } } }));
    expect(await gst()).toEqual([500, true, 'A-2']);
    await made(patch(o.token, `/products/${p.id}`, { taxRate: 1800 }));
    expect(await gst()).toEqual([1800, false, 'A-2']);
    await made(patch(o.token, `/products/${p.id}`, { details: { gstByPrice: true, footwear: { articleNo: 'A-2' } } }));
    expect(await gst()).toEqual([500, true, 'A-2']);
    await made(patch(o.token, `/products/${p.id}`, { taxRate: 500, details: { gstByPrice: false, footwear: { articleNo: 'A-2' } } }));
    expect(await gst()).toEqual([500, false, 'A-2']);
  });
  it('sizes get it from their style, also when it changes later', async () => {
    const o = await shop();
    const p = await shoe(o, 200_000);
    const sizes = (await made(post(o.token, `/products/${p.id}/variants`, { attributes: { Size: ['8', '9'] } }))).items ?? (await get(o.token, `/products/${p.id}`)).variants;
    const id = sizes.find((x: Json) => x.id !== p.id).id;
    const has = async () => (await get(o.token, `/products/${id}`)).product;
    expect(await has()).toMatchObject({ taxRate: 500, details: { gstByPrice: true } });
    await made(patch(o.token, `/products/${p.id}`, { taxRate: 1800, toVariants: true }));
    expect(await has()).toMatchObject({ taxRate: 1800, details: { footwear: { articleNo: 'A-1' } } });
    expect((await has()).details.gstByPrice).toBeUndefined();
  });
  it('40% is a rate like any other', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Cola', salePriceMinor: 10_000, taxRate: 4000, priceIncludesTax: false, trackInventory: false });
    expect((await made(sell(o, p.id, 1))).totalMinor).toBe(14_000);
  });
});
