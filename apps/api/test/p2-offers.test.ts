/** Offers: worked out by the server, shown before paying, saved with the bill, and undone with a return. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, openTill, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const get = async (t: string, p: string): Promise<Json> => { const r = await api().get(V + p).set(auth(t)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const status = async (r: ReturnType<typeof post>, code: number) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBe(code); return x.body.error; };
const cash = (amountMinor: number) => [{ method: 'cash', amountMinor }];

async function shop() {
  const o = await businessOrg();
  const soap = await product(o.token, { name: 'Soap', salePriceMinor: 4_000, taxRate: 1_800 });
  const brush = await product(o.token, { name: 'Brush', salePriceMinor: 6_000, taxRate: 1_800 });
  const rice = await product(o.token, { name: 'Rice', salePriceMinor: 5_000, taxRate: 500 });
  await openingStock(o.token, o.warehouseId, [soap, brush, rice].map((p) => ({ productId: p.id, qtyMilli: 100_000, unitCostMinor: 2_000 })));
  const start = async (body: object) => { const p = await made(post(o.token, '/promotions', body)); return made(post(o.token, `/promotions/${p.id}/status`, { status: 'active' })); };
  const line = (p: Json, qty: number, x: object = {}) => ({ productId: p.id, qtyMilli: qty * 1_000, ...x });
  const preview = (lines: object[], x: object = {}) => made(post(o.token, '/sales/preview', { branchId: o.branchId, lines, ...x }));
  const three = { name: '3 soaps', kind: 'multi_buy', buyQty: 3, priceMinor: 10_000, items: [{ productId: soap.id }] };
  return { ...o, soap, brush, rice, start, line, preview, three };
}
async function person(o: Json, roleKey: string, branchIds?: string[]) {
  const email = `p-${randomUUID().slice(0, 6)}@example.test`;
  await made(post(o.token, '/users', { name: 'Person', email, password: PASSWORD, roleIds: [await roleId(o.token, roleKey)], branchAccess: branchIds ? { all: false, branchIds } : { all: true, branchIds: [] } }));
  return login(email);
}

describe('offers on a bill', () => {
  it('shows, saves, posts and returns the offer; a cashier needs no discount right', async () => {
    const o = await shop();
    const p = await o.start(o.three);
    expect(p).toMatchObject({ state: 'running', text: 'Any 3 for ₹100' });
    const till = await person(o, 'cashier');
    await openTill(o.token, o.branchId);
    const lines = [o.line(o.soap, 3), o.line(o.rice, 1)];
    const q = await made(post(till, '/sales/preview', { branchId: o.branchId, lines }));
    expect(q).toMatchObject({ totalMinor: 15_000, discountMinor: 2_000, offers: [{ name: '3 soaps', times: 1, savingMinor: 2_000 }], lines: [{ offerDiscountMinor: 2_000 }, { offerDiscountMinor: 0 }] });
    const inv = await made(post(till, '/sales', { branchId: o.branchId, lines, expectedTotalMinor: q.totalMinor, payments: cash(15_000) }));
    expect(inv).toMatchObject({ totalMinor: 15_000, status: 'paid', offers: [{ promotionId: p.id, savingMinor: 2_000 }] });
    // GST is on what was paid: 100.00 at 18% (CGST and SGST 7.63 each) and 50.00 at 5% (1.19 each).
    expect(inv.taxMinor).toBe(1_526 + 238);
    const books = await runWithTenant({ organizationId: o.orgId }, () => db().journalLine.findMany({ where: { entry: { sourceId: inv.id } }, include: { account: true } }));
    const sum = (code: string) => books.filter((b) => b.account.code === code).reduce((a, b) => a + Number(b.creditMinor) - Number(b.debitMinor), 0);
    expect(sum('4000')).toBe(inv.taxableMinor);
    // One soap back: a third of what the three cost, not the shelf price.
    const cn = await made(post(o.token, `/sales/${inv.id}/return`, { lines: [{ index: 0, qtyMilli: 1_000 }], refundMethod: 'cash', reason: 'Torn' }));
    expect(cn.lines[0]).toMatchObject({ totalMinor: 3_333, offerDiscountMinor: 667 });
    expect((await get(o.token, '/reports/offers')).rows).toEqual([{ name: '3 soaps', bills: 1, times: 1, saving: 2_000, sales: 15_000 }]);
    expect((await get(o.token, `/promotions/${p.id}`)).given).toEqual({ bills: 1, savingMinor: 2_000 });
  });

  it('saves nothing when the total changed after it was shown', async () => {
    const o = await shop();
    const p = await o.start(o.three);
    const body = { branchId: o.branchId, lines: [o.line(o.soap, 3)], expectedTotalMinor: 10_000, payments: cash(10_000) };
    await made(post(o.token, `/promotions/${p.id}/status`, { status: 'paused' }));
    const e = await status(post(o.token, '/sales', body), 409);
    expect(e.details).toMatchObject({ totalChanged: true, totalMinor: 12_000 });
    expect((await get(o.token, '/sales')).total).toBe(0);
    expect((await get(o.token, `/products/${o.soap.id}`)).stock[0].qtyMilli).toBe(100_000);
    await made(post(o.token, `/promotions/${p.id}/status`, { status: 'active' }));
    await made(post(o.token, '/sales', body));
  });

  it('every kind works end to end', async () => {
    const o = await shop();
    const run = async (body: object, lines: object[], saving: number) => {
      const p = await o.start({ name: 'Offer', ...body });
      expect((await o.preview(lines)).offers, JSON.stringify(body)).toMatchObject(saving ? [{ savingMinor: saving }] : []);
      await made(post(o.token, `/promotions/${p.id}/status`, { status: 'ended' }));
    };
    await run({ kind: 'buy_get', buyQty: 2, getQty: 1, items: [{ productId: o.soap.id }] }, [o.line(o.soap, 3)], 4_000);
    await run({ kind: 'buy_get', buyQty: 1, getQty: 1, rate: 5_000, items: [{ productId: o.soap.id }, { role: 'get', productId: o.brush.id }] }, [o.line(o.soap, 1), o.line(o.brush, 1)], 3_000);
    await run({ kind: 'bundle', priceMinor: 12_000, items: [{ productId: o.soap.id, qty: 2 }, { productId: o.brush.id }] }, [o.line(o.soap, 2), o.line(o.brush, 1)], 2_000);
    await run({ kind: 'percent', rate: 1_000, items: [{ productId: o.rice.id }] }, [o.line(o.rice, 2), o.line(o.soap, 1)], 1_000);
    await run({ kind: 'amount', amountMinor: 500, items: [{ productId: o.rice.id }] }, [o.line(o.rice, 2)], 1_000);
    await run({ kind: 'percent', rate: 500, onBill: true, minBillMinor: 10_000 }, [o.line(o.rice, 2), o.line(o.soap, 1)], 700);
    await run({ kind: 'percent', rate: 500, onBill: true, minBillMinor: 15_000 }, [o.line(o.rice, 2), o.line(o.soap, 1)], 0);
  });

  it('follows categories, variants, customers and dates; leaves hand prices, packs, quotations and wholesale prices alone', async () => {
    const o = await shop();
    const top = await made(post(o.token, '/categories', { name: 'Home' }));
    const sub = await made(post(o.token, '/categories', { name: 'Bath', parentId: top.id }));
    await api().patch(`${V}/products/${o.soap.id}`).set(auth(o.token)).send({ categoryId: sub.id, wholesalePriceMinor: 3_500 });
    const p = await o.start({ name: 'Ten', kind: 'percent', rate: 1_000, items: [{ categoryId: top.id }] });
    expect((await o.preview([o.line(o.soap, 1)])).discountMinor).toBe(400);
    expect((await o.preview([o.line(o.soap, 1, { unitPriceMinor: 3_900 })])).discountMinor).toBe(0);
    expect((await o.preview([o.line(o.soap, 1, { discountMinor: 100 })])).discountMinor).toBe(100);
    const box = await made(post(o.token, `/products/${o.soap.id}/packs`, { name: 'Box', sizeMilli: 6_000 }));
    expect((await o.preview([o.line(o.soap, 1, { unitId: box.id })])).discountMinor).toBe(0);
    const trade = await made(post(o.token, '/customers', { name: 'Trader', phone: '9842211003', priceTier: 'wholesale' }));
    expect((await o.preview([o.line(o.soap, 1)], { customerId: trade.id })).totalMinor).toBe(3_500);
    const quote = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: trade.id, validUntil: '2099-12-31', lines: [o.line(o.rice, 1), o.line(o.soap, 1)] }));
    expect(quote.discountMinor).toBe(0);
    const put = (x: object) => api().put(`${V}/promotions/${p.id}`).set(auth(o.token)).send({ name: 'Ten', kind: 'percent', rate: 1_000, items: [{ categoryId: top.id }], ...x });
    expect((await put({ startsOn: '2099-01-01' })).body.state).toBe('scheduled');
    expect((await o.preview([o.line(o.soap, 1)])).discountMinor).toBe(0);
    expect((await put({ startsOn: '2020-01-01', endsOn: '2020-01-31' })).body).toMatchObject({ state: 'over', startsOn: '2020-01-01', endsOn: '2020-01-31' });
    expect((await o.preview([o.line(o.soap, 1)])).discountMinor).toBe(0);
    const today = new Date();
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    expect((await put({ startsOn: ymd, endsOn: ymd })).body.state).toBe('running');
    expect((await o.preview([o.line(o.soap, 1)])).discountMinor).toBe(400);
  });

  it('counts only hand-given discounts against the cashier limit', async () => {
    const o = await shop();
    await o.start({ name: 'Half', kind: 'percent', rate: 5_000, items: [{ productId: o.soap.id }] });
    const till = await person(o, 'cashier');
    await made(post(till, '/sales', { branchId: o.branchId, lines: [o.line(o.soap, 1)], payments: cash(2_000) }));
    await status(post(till, '/sales', { branchId: o.branchId, lines: [o.line(o.rice, 1, { discountMinor: 2_500 })], payments: cash(2_500) }), 403);
  });

  it('exchange gives today\'s offers on the new goods', async () => {
    const o = await shop();
    await openTill(o.token, o.branchId);
    const inv = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [o.line(o.brush, 1)], payments: cash(6_000) }));
    await o.start(o.three);
    const swap = { returned: [{ index: 0, qtyMilli: 1_000 }], reason: 'Changed mind', lines: [o.line(o.soap, 3)], payments: cash(4_000) };
    await status(post(o.token, `/sales/${inv.id}/exchange`, { ...swap, expectedTotalMinor: 12_000 }), 409);
    const r = await made(post(o.token, `/sales/${inv.id}/exchange`, { ...swap, expectedTotalMinor: 10_000 }));
    expect(r.sale).toMatchObject({ totalMinor: 10_000, offers: [{ savingMinor: 2_000 }] });
  });
});

describe('managing offers', () => {
  it('refuses offers that could never work', async () => {
    const o = await shop();
    const no = async (body: object) => status(post(o.token, '/promotions', { name: 'Bad', ...body }), 422);
    await no({ kind: 'multi_buy', buyQty: 3, items: [{ productId: o.soap.id }] });
    await no({ kind: 'multi_buy', buyQty: 3, priceMinor: 100 });
    await no({ kind: 'bundle', priceMinor: 100, items: [{ productId: o.soap.id }] });
    expect((await no({ kind: 'bundle', priceMinor: 8_000, items: [{ productId: o.soap.id }, { productId: o.rice.id }] })).message).toContain('GST rate');
    await no({ kind: 'percent', rate: 10_001 });
    await no({ kind: 'percent', rate: 100, onBill: true, items: [{ productId: o.soap.id }] });
    await no({ kind: 'percent', rate: 100, startsOn: '2026-02-02', endsOn: '2026-02-01' });
    await no({ kind: 'percent', rate: 100, fromMinute: 600 });
    await no({ kind: 'percent', rate: 100, items: [{ productId: randomUUID() }] });
  });

  it('an ended offer stays ended, and bills keep what they gave', async () => {
    const o = await shop();
    const p = await o.start(o.three);
    const inv = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [o.line(o.soap, 3)], payments: cash(10_000) }));
    await api().put(`${V}/promotions/${p.id}`).set(auth(o.token)).send({ ...o.three, name: 'New name', priceMinor: 11_000 });
    await made(post(o.token, `/promotions/${p.id}/status`, { status: 'ended' }));
    await status(post(o.token, `/promotions/${p.id}/status`, { status: 'active' }), 409);
    expect((await api().put(`${V}/promotions/${p.id}`).set(auth(o.token)).send(o.three)).status).toBe(409);
    expect((await get(o.token, `/sales/${inv.id}`)).invoice.offers).toEqual([{ promotionId: p.id, name: '3 soaps', times: 1, savingMinor: 2_000 }]);
  });

  it('keeps to the person\'s rights, branches and business', async () => {
    const o = await shop();
    const north = await made(post(o.token, '/branches', { name: 'North', code: 'NTH' }));
    const till = await person(o, 'cashier');
    await status(post(till, '/promotions', o.three), 403);
    expect((await api().get(`${V}/promotions`).set(auth(till))).status).toBe(403);
    const mgr = await person(o, 'branch_manager', [north.id]);
    await status(post(mgr, '/promotions', o.three), 403);
    await status(post(mgr, '/promotions', { ...o.three, branchIds: [north.id, o.branchId] }), 403);
    const theirs = await made(post(mgr, '/promotions', { ...o.three, branchIds: [north.id] }));
    await made(post(mgr, `/promotions/${theirs.id}/status`, { status: 'active' }));
    expect((await o.preview([o.line(o.soap, 3)])).discountMinor).toBe(0);
    const everywhere = await o.start({ ...o.three, name: 'All' });
    const main = await made(post(o.token, '/promotions', { ...o.three, name: 'Main', branchIds: [o.branchId] }));
    expect((await get(mgr, '/promotions')).items.map((x: Json) => x.name).sort()).toEqual(['3 soaps', 'All']);
    await status(post(mgr, `/promotions/${everywhere.id}/status`, { status: 'paused' }), 403);
    await status(post(mgr, `/promotions/${main.id}/status`, { status: 'active' }), 404);
    expect((await get(till, `/promotions/today?branchId=${o.branchId}`)).items.map((x: Json) => x.name)).toEqual(['All']);
    const other = await shop();
    expect((await get(other.token, '/promotions')).total).toBe(0);
    await status(post(other.token, `/promotions/${everywhere.id}/status`, { status: 'ended' }), 404);
    expect((await other.preview([other.line(other.soap, 3)])).discountMinor).toBe(0);
  });
});
