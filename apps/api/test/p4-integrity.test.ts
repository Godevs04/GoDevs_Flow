/** Defects found when everything not yet pushed was reviewed: each could make stock, dues or a price wrong. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}, h: Record<string, string> = {}) => api().post(V + p).set(auth(t)).set(h).send(b);
const get = async (t: string, p: string): Promise<Json> => { const r = await api().get(V + p).set(auth(t)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const made = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
type Org = Awaited<ReturnType<typeof businessOrg>>;
const inTenant = <T>(o: Org, f: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, f);
const stock = async (o: Org, id: string) => (await get(o.token, `/products/${id}`)).stock.reduce((a: number, x: Json) => a + x.qtyMilli, 0);
const balanced = (o: Org) => inTenant(o, async () => { const s = await db().journalLine.aggregate({ _sum: { debitMinor: true, creditMinor: true } }); expect(s._sum.debitMinor).toBe(s._sum.creditMinor); });
const key = () => ({ 'idempotency-key': randomUUID() });
const customer = (o: Org) => made(post(o.token, '/customers', { name: 'Devi', phone: '9842211003', creditLimitMinor: 100_000_00 }));

describe('a pack of an item kept in batches', () => {
  it('is sold at its own price, and never above what the batch allows', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Tablet', tracking: 'batch', salePriceMinor: 1_100, mrpMinor: 1_200, taxRate: 0 });
    const strip = await made(post(o.token, `/products/${p.id}/packs`, { name: 'Strip', sizeMilli: 10_000, salePriceMinor: 10_000 }));
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 100_000, unitCostMinor: 500, batchNo: 'T1', expiryDate: '2099-01-01' }]);
    const bill = { branchId: o.branchId, lines: [{ productId: p.id, unitId: strip.id, qtyMilli: 1_000 }] };
    expect((await made(post(o.token, '/sales/preview', bill))).totalMinor).toBe(10_000);
    await made(post(o.token, '/sales', { ...bill, payments: [{ method: 'upi', amountMinor: 10_000 }] }));
    expect(await stock(o, p.id)).toBe(90_000);
    // The batch's own MRP is lower than the item's: ten at 9 may not cost more than 90, already in the preview.
    await inTenant(o, () => db().batch.updateMany({ where: { productId: p.id }, data: { mrpMinor: 900 } }));
    for (const path of ['/sales/preview', '/sales']) {
      const r = await post(o.token, path, { ...bill, payments: [{ method: 'upi', amountMinor: 10_000 }] });
      expect([path, r.status, r.body.error?.details?.mrp]).toEqual([path, 422, true]);
    }
  });
});

describe('an exchange sent again after a lost reply', () => {
  it('returns the goods once when the bill was not paid yet', async () => {
    const o = await businessOrg();
    const [shirt, cap] = [await product(o.token, { name: 'Shirt', salePriceMinor: 100_000, taxRate: 0 }), await product(o.token, { name: 'Cap', salePriceMinor: 40_000, taxRate: 0 })];
    await openingStock(o.token, o.warehouseId, [shirt, cap].map((p) => ({ productId: p.id, qtyMilli: 10_000, unitCostMinor: 1_000 })));
    const c = await customer(o);
    const inv = await made(post(o.token, '/sales', { branchId: o.branchId, customerId: c.id, lines: [{ productId: shirt.id, qtyMilli: 3_000 }], payments: [] }));
    const swap = { returned: [{ index: 0, qtyMilli: 1_000 }], reason: 'Wrong size', lines: [{ productId: cap.id, qtyMilli: 1_000 }], payments: [], refundMethod: 'store_credit' };
    const k = key();
    const first = await made(post(o.token, `/sales/${inv.id}/exchange`, swap, k));
    const again = await Promise.all([1, 2].map(() => made(post(o.token, `/sales/${inv.id}/exchange`, swap, k))));
    for (const x of again) expect(x).toEqual(first);
    expect([await stock(o, shirt.id), await stock(o, cap.id)]).toEqual([8_000, 9_000]);
    expect((await get(o.token, `/customers/${c.id}`)).customer.balanceMinor).toBe(240_000);
    await balanced(o);
  });
});

describe('cancelling while goods go back', () => {
  it('leaves a bill either cancelled or returned, never both', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 10_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 1_000 }]);
    for (let i = 0; i < 6; i++) {
      const inv = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 2_000 }], payments: [{ method: 'upi', amountMinor: 20_000 }] }));
      const back = () => post(o.token, `/sales/${inv.id}/return`, { lines: [{ index: 0, qtyMilli: 2_000 }], refundMethod: 'upi', reason: 'Broken' });
      const cancel = () => post(o.token, `/sales/${inv.id}/void`, { reason: 'Entered twice' });
      const both = await Promise.all(i % 2 ? [back(), cancel()] : [cancel(), back()]);
      expect(both.filter((r) => r.status < 300), JSON.stringify(both.map((r) => r.body))).toHaveLength(1);
    }
    expect(await stock(o, p.id)).toBe(50_000);
    await balanced(o);
  });

  it('does the same for goods sent back to the supplier', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 10_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 1_000 }]);
    const s = await made(post(o.token, '/suppliers', { name: 'Lights' }));
    for (let i = 0; i < 6; i++) {
      const rc = await made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: `L-${i}`, lines: [{ productId: p.id, qtyMilli: 2_000, unitPriceMinor: 1_000 }] }));
      const back = () => post(o.token, `/purchases/${rc.id}/return`, { lines: [{ index: 0, qtyMilli: 2_000 }], reason: 'Broken' });
      const cancel = () => post(o.token, `/purchases/${rc.id}/void`, { reason: 'Entered twice' });
      const both = await Promise.all(i % 2 ? [back(), cancel()] : [cancel(), back()]);
      expect(both.filter((r) => r.status < 300), JSON.stringify(both.map((r) => r.body))).toHaveLength(1);
    }
    expect(await stock(o, p.id)).toBe(50_000);
    await balanced(o);
  });
});

it('a copied quotation gives its bill discount once', async () => {
  const o = await businessOrg();
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000, taxRate: 0 });
  const c = await customer(o);
  for (const line of [{}, { discountRate: 1_000 }, { discountMinor: 5_000 }]) {
    const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: c.id, validUntil: '2099-12-31', billDiscountMinor: 10_000, lines: [{ productId: p.id, qtyMilli: 1_000, unitPriceMinor: 50_000 }, { productId: p.id, qtyMilli: 1_000, unitPriceMinor: 50_000, ...line }] }));
    const copy = await made(post(o.token, `/quotations/${q.id}/copy`));
    expect([copy.totalMinor, copy.discountMinor]).toEqual([q.totalMinor, q.discountMinor]);
  }
});

it('a cancelled payment does not name bills of a branch the person cannot open', async () => {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 10_000, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 5_000, unitCostMinor: 1_000 }]);
  const c = await customer(o);
  const inv = await made(post(o.token, '/sales', { branchId: o.branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: 1_000 }], payments: [] }));
  const rc = await made(post(o.token, `/customers/${c.id}/receipts`, { amountMinor: 10_000, method: 'upi', branchId: b2.id }));
  await made(post(o.token, `/customers/${c.id}/receipts/${rc.id}/void`, { reason: 'Wrong customer' }));
  const email = `u${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: 'Second', email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: false, branchIds: [b2.id] } }));
  const page = await get(await login(email), `/customers/${c.id}`);
  expect(page.receipts).toHaveLength(1);
  expect(JSON.stringify(page)).not.toContain(inv.number);
  expect(JSON.stringify(page)).not.toContain(inv.id);
  expect(JSON.stringify(await get(o.token, `/customers/${c.id}`))).toContain(inv.number);
});
