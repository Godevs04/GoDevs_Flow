/** Bought by the case, sold by the piece or the box: stock, cost, tax, profit and the books all agree. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openTill, PASSWORD, product, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Org = Awaited<ReturnType<typeof businessOrg>>;
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const patch = (t: string, p: string, b: object) => api().patch(V + p).set(auth(t)).send(b);
const get = async (t: string, p: string): Promise<Json> => { const r = await api().get(V + p).set(auth(t)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const status = async (r: ReturnType<typeof post>, code: number) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBe(code); return x.body.error; };
const inTenant = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const ledger = (o: Org, code: string) => inTenant(o, async () => {
  const r = await db().journalLine.aggregate({ where: { account: { code } }, _sum: { debitMinor: true, creditMinor: true } });
  return Number(r._sum.debitMinor ?? 0) - Number(r._sum.creditMinor ?? 0);
});
const stock = (o: Org, id: string) => inTenant(o, async () => Number((await db().stockBalance.aggregate({ where: { productId: id }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0));
const cash = (amountMinor: number) => [{ method: 'cash', amountMinor }];

async function shop() {
  const o = await businessOrg();
  const p = await product(o.token, { name: 'Biscuit', salePriceMinor: 3_000, mrpMinor: 3_500, taxRate: 500 });
  const box = await made(post(o.token, `/products/${p.id}/packs`, { name: 'Box', sizeMilli: 6_000, salePriceMinor: 17_000, barcode: '8901234567894' }));
  const kase = await made(post(o.token, `/products/${p.id}/packs`, { name: 'Case', sizeMilli: 24_000, forSale: false }));
  const supplier = await made(post(o.token, '/suppliers', { name: 'Bakers' }));
  let bill = 0;
  const receive = (lines: object[], x: object = {}) => post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: `B-${++bill}`, lines, ...x });
  const sell = (line: object, amountMinor: number) => post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, ...line }], payments: cash(amountMinor) });
  return { ...o, p, box, kase, supplierId: supplier.id as string, receive, sell };
}

describe('packs', () => {
  it('order and receive two cases, sell the pieces: nothing is lost to rounding', async () => {
    const o = await shop();
    const line = { productId: o.p.id, unitId: o.kase.id, qtyMilli: 2_000, unitPriceMinor: 50_000 };
    const po = await made(post(o.token, '/purchase-orders', { supplierId: o.supplierId, branchId: o.branchId, lines: [line] }));
    expect(po).toMatchObject({ taxableMinor: 100_000, lines: [{ qtyMilli: 48_000, unitPriceMinor: 2_083, packName: 'Case', packSizeMilli: 24_000, packQtyMilli: 2_000, packPriceMinor: 50_000 }] });
    await made(post(o.token, `/purchase-orders/${po.id}/approve`));
    await status(o.receive([{ ...line, qtyMilli: 3_000 }], { purchaseOrderId: po.id }), 422);
    const rc = await made(o.receive([line], { purchaseOrderId: po.id }));
    expect(rc.lines[0]).toMatchObject({ qtyMilli: 48_000, packQtyMilli: 2_000, taxableMinor: 100_000 });
    expect((await get(o.token, `/purchase-orders/${po.id}`)).status).toBe('received');
    expect([await stock(o, o.p.id), await ledger(o, '1200')]).toEqual([48_000, 100_000]);
    // 100000 / 48 is 2083.33 paise: at whole paise the stock would be worth 99984.
    expect((await get(o.token, '/stock')).summary.valueMinor).toBe(100_000);
    expect((await get(o.token, '/reports/stock-valuation')).rows[0].value).toBe(100_000);
    const a = await made(o.sell({ qtyMilli: 47_000 }, 141_000));
    const b = await made(o.sell({ qtyMilli: 1_000 }, 3_000));
    expect([a.lines[0].costMinor, b.lines[0].costMinor]).toEqual([97_917, 2_083]);
    expect([await stock(o, o.p.id), await ledger(o, '1200'), await ledger(o, '5000')]).toEqual([0, 0, 100_000]);
  });

  it('free packs lower the cost of every piece', async () => {
    const o = await shop();
    await made(o.receive([{ productId: o.p.id, unitId: o.kase.id, qtyMilli: 10_000, freeQtyMilli: 1_000, unitPriceMinor: 50_000 }]));
    expect(await stock(o, o.p.id)).toBe(264_000);
    expect((await get(o.token, '/stock')).summary.valueMinor).toBe(500_000);
    expect((await get(o.token, `/products/${o.p.id}`)).product.avgCostMinor).toBe(1_894);
  });

  it('sells a box: its own price, six pieces out of stock, returns piece by piece add up', async () => {
    const o = await shop();
    await openTill(o.token, o.branchId);
    await made(o.receive([{ productId: o.p.id, unitId: o.kase.id, qtyMilli: 1_000, unitPriceMinor: 50_000 }]));
    const scan = await get(o.token, '/products/lookup?code=8901234567894');
    expect([scan.product.id, scan.unitId]).toEqual([o.p.id, o.box.id]);
    const q = await made(post(o.token, '/sales/preview', { branchId: o.branchId, lines: [{ productId: o.p.id, unitId: o.box.id, qtyMilli: 1_000 }] }));
    expect(q).toMatchObject({ totalMinor: 17_000, lines: [{ unitPriceMinor: 17_000, packName: 'Box', unitQtyMilli: 6_000 }] });
    const inv = await made(o.sell({ unitId: o.box.id, qtyMilli: 1_000 }, 17_000));
    expect(inv.totalMinor).toBe(17_000);
    expect(inv.lines[0]).toMatchObject({ qtyMilli: 6_000, unitPriceMinor: 2_833, packName: 'Box', packQtyMilli: 1_000, packPriceMinor: 17_000, grossMinor: 17_000, costMinor: 12_500 });
    expect(await stock(o, o.p.id)).toBe(18_000);
    let back = 0;
    let cost = 0;
    for (const qtyMilli of [1_000, 2_000, 3_000]) {
      const cn = await made(post(o.token, `/sales/${inv.id}/return`, { lines: [{ index: 0, qtyMilli }], refundMethod: 'cash', reason: 'Stale' }));
      back += cn.lines[0].totalMinor;
      cost += cn.lines[0].costMinor;
    }
    expect([back, cost, await stock(o, o.p.id), await ledger(o, '1200')]).toEqual([17_000, 12_500, 24_000, 50_000]);
  });

  it('returns part of a case to the supplier, and cancels a receipt, at what was paid', async () => {
    const o = await shop();
    const line = { productId: o.p.id, unitId: o.kase.id, qtyMilli: 1_000, unitPriceMinor: 50_000 };
    const first = await made(o.receive([line]));
    let sum = 0;
    for (const qtyMilli of [5_000, 7_000, 12_000]) sum += (await made(post(o.token, `/purchases/${first.id}/return`, { lines: [{ index: 0, qtyMilli }], reason: 'Damaged' }))).taxableMinor;
    expect([sum, await stock(o, o.p.id), await ledger(o, '1200')]).toEqual([50_000, 0, 0]);
    await made(o.receive([line]));
    const second = await made(o.receive([{ ...line, unitPriceMinor: 53_000 }]));
    await made(post(o.token, `/purchases/${second.id}/void`, { reason: 'Entered twice' }));
    expect((await get(o.token, '/stock')).summary.valueMinor).toBe(50_000);
    expect(await ledger(o, '1200')).toBe(50_000);
  });

  it('a quotation in boxes becomes a bill in boxes, even after the box was withdrawn', async () => {
    const o = await shop();
    await made(o.receive([{ productId: o.p.id, unitId: o.kase.id, qtyMilli: 1_000, unitPriceMinor: 50_000 }]));
    const c = await made(post(o.token, '/customers', { name: 'Devi', phone: '9842211003' }));
    const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: c.id, validUntil: '2099-12-31', lines: [{ productId: o.p.id, unitId: o.box.id, qtyMilli: 2_000, unitPriceMinor: 16_500 }] }));
    expect(q).toMatchObject({ totalMinor: 33_000, lines: [{ qtyMilli: 12_000, packQtyMilli: 2_000, packPriceMinor: 16_500 }] });
    const copy = await made(post(o.token, `/quotations/${q.id}/copy`));
    expect(copy).toMatchObject({ totalMinor: 33_000, lines: [{ packQtyMilli: 2_000 }] });
    expect((await api().delete(`${V}/products/${o.p.id}/packs/${o.box.id}`).set(auth(o.token))).status).toBe(204);
    for (const s of ['sent', 'accepted']) await made(post(o.token, `/quotations/${q.id}/status`, { status: s }));
    const inv = await made(post(o.token, `/quotations/${q.id}/convert`, { payments: cash(33_000) }));
    expect(inv).toMatchObject({ totalMinor: 33_000, lines: [{ qtyMilli: 12_000, packName: 'Box', packQtyMilli: 2_000 }] });
    await status(o.sell({ unitId: o.box.id, qtyMilli: 1_000 }, 17_000), 422);
  });

  it('counts serial numbers per piece, and refuses part packs and packs for the other use', async () => {
    const o = await shop();
    await status(o.sell({ unitId: o.kase.id, qtyMilli: 1_000 }, 72_000), 422);
    await status(o.sell({ unitId: o.box.id, qtyMilli: 1_500 }, 25_500), 422);
    const phone = await product(o.token, { name: 'Phone', salePriceMinor: 1_000_000, tracking: 'serial' });
    const two = await made(post(o.token, `/products/${phone.id}/packs`, { name: 'Pair', sizeMilli: 2_000 }));
    const line = { productId: phone.id, unitId: two.id, qtyMilli: 1_000, unitPriceMinor: 1_600_000 };
    await status(o.receive([{ ...line, serialNos: ['A1'] }]), 422);
    await made(o.receive([{ ...line, serialNos: ['A1', 'A2'] }]));
    const inv = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: phone.id, unitId: two.id, qtyMilli: 1_000, serialNos: ['A1', 'A2'] }], payments: cash(2_000_000) }));
    expect(inv.totalMinor).toBe(2_000_000);
  });

  it('keeps pack sizes, codes, prices and MRP right', async () => {
    const o = await shop();
    const path = `/products/${o.p.id}/packs`;
    await status(post(o.token, path, { name: 'One', sizeMilli: 1_000 }), 422);
    await status(post(o.token, path, { name: 'Half', sizeMilli: 2_500 }), 422);
    await status(post(o.token, path, { name: 'Box', sizeMilli: 12_000 }), 422);
    await status(post(o.token, path, { name: 'Dozen', sizeMilli: 12_000, barcode: o.p.barcode }), 422);
    await status(post(o.token, '/products', { name: 'Other', barcode: '8901234567894' }), 422);
    expect((await status(post(o.token, path, { name: 'Dozen', sizeMilli: 12_000, salePriceMinor: 42_001 }), 422)).message).toContain('MRP');
    await status(patch(o.token, `${path}/${o.box.id}`, { salePriceMinor: 21_001 }) as never, 422);
    await patch(o.token, `${path}/${o.box.id}`, { sizeMilli: 12_000 });
    expect((await get(o.token, `/products/${o.p.id}`)).product.packs).toMatchObject([{ name: 'Box', sizeMilli: 6_000 }, { name: 'Case', sizeMilli: 24_000 }]);
    // Lowering the item's MRP may not leave a pack above it.
    await status(patch(o.token, `/products/${o.p.id}`, { salePriceMinor: 2_000, mrpMinor: 2_500 }) as never, 422);
    // A removed pack frees its name and barcode.
    await api().delete(`${V}${path}/${o.box.id}`).set(auth(o.token));
    await made(post(o.token, path, { name: 'Box', sizeMilli: 10_000, barcode: '8901234567894' }));
  });

  it('needs the right to edit items and prices, and stays inside the business', async () => {
    const o = await shop();
    const role = await made(post(o.token, '/roles', { name: 'Editor', permissions: ['catalog.product.view', 'catalog.product.edit'] }));
    const email = `e-${randomUUID().slice(0, 6)}@example.test`;
    await made(post(o.token, '/users', { name: 'Ed', email, password: PASSWORD, roleIds: [role.id], branchAccess: { all: true, branchIds: [] } }));
    const ed = await login(email);
    await made(post(ed, `/products/${o.p.id}/packs`, { name: 'Dozen', sizeMilli: 12_000 }));
    await status(post(ed, `/products/${o.p.id}/packs`, { name: 'Ten', sizeMilli: 10_000, salePriceMinor: 28_000 }), 403);
    await status(patch(ed, `/products/${o.p.id}/packs/${o.box.id}`, { salePriceMinor: 16_000 }) as never, 403);
    const other = await shop();
    await status(patch(other.token, `/products/${o.p.id}/packs/${o.box.id}`, { name: 'Mine' }) as never, 404);
    await status(post(other.token, '/sales', { branchId: other.branchId, lines: [{ productId: other.p.id, unitId: o.box.id, qtyMilli: 1_000 }], payments: cash(17_000) }), 422);
  });
});
