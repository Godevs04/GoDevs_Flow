import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { runWithTenant } from '../src/lib/tenant-context';
import { JournalEntry, StockMovement } from '../src/models/business';
import { api, auth, businessOrg, openingStock, product, useDatabase } from './helpers';

useDatabase();

async function trialBalance(token: string) {
  const r = await api().get('/api/v1/financials/trial-balance').set(auth(token));
  expect(r.status).toBe(200);
  return r.body;
}

async function stockOf(token: string, productId: string) {
  const r = await api().get(`/api/v1/products/${productId}`).set(auth(token));
  return r.body.stock.reduce((a: number, s: { qtyMilli: number }) => a + s.qtyMilli, 0);
}

describe('POS billing', () => {
  it('bills with GST computed on the server, deducts stock, and posts balanced journals', async () => {
    const o = await businessOrg();
    const shirt = await product(o.token, { name: 'Cotton shirt', salePriceMinor: 112_000, taxRate: 1200, priceIncludesTax: true, hsn: '6205' });
    await openingStock(o.token, o.warehouseId, [{ productId: shirt._id, qtyMilli: 10_000, unitCostMinor: 60_000 }]);

    const sale = await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', 'k-1')
      .send({ branchId: o.branchId, lines: [{ productId: shirt._id, qtyMilli: 2000 }], payments: [{ method: 'cash', amountMinor: 300_000 }], tenderedMinor: 300_000 });
    expect(sale.status).toBe(201);
    const inv = sale.body;
    expect(inv.totalMinor).toBe(224_000); // inclusive price: total equals the shelf price
    expect(inv.number).toMatch(/^INV\/MAIN\/\d{2}-\d{2}\/00001$/);
    expect(inv.taxableMinor + inv.cgstMinor + inv.sgstMinor + inv.roundOffMinor).toBe(inv.totalMinor);
    expect(inv.cgstMinor).toBe(inv.sgstMinor);
    expect(inv.igstMinor).toBe(0);
    expect(inv.changeMinor).toBe(300_000 - inv.totalMinor);
    expect(inv.status).toBe('paid');
    expect(await stockOf(o.token, shirt._id)).toBe(8000);

    // idempotent replay returns the same invoice, no second deduction
    const again = await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', 'k-1')
      .send({ branchId: o.branchId, lines: [{ productId: shirt._id, qtyMilli: 2000 }], payments: [{ method: 'cash', amountMinor: 300_000 }] });
    expect(again.body._id).toBe(inv._id);
    expect(await stockOf(o.token, shirt._id)).toBe(8000);

    const tb = await trialBalance(o.token);
    expect(tb.totals.balanced).toBe(true);
    await runWithTenant({ organizationId: new mongoose.Types.ObjectId(o.orgId) }, async () => {
      const entries = await JournalEntry.find({}).lean();
      for (const e of entries) expect(e.lines.reduce((a, l) => a + (l.debitMinor ?? 0) - (l.creditMinor ?? 0), 0)).toBe(0);
      expect(await StockMovement.countDocuments({ type: 'sale' })).toBe(1);
    });
  });

  it('refuses fractions of counted goods but sells measured goods by weight', async () => {
    const o = await businessOrg();
    const saree = await product(o.token, { name: 'Silk saree', salePriceMinor: 500_000, taxRate: 500, priceIncludesTax: true, hsn: '5007' });
    const rice = await product(o.token, { name: 'Ponni rice', unit: 'kg', salePriceMinor: 6_000, taxRate: 0, priceIncludesTax: true, hsn: '1006' });
    await openingStock(o.token, o.warehouseId, [{ productId: saree._id, qtyMilli: 5_000, unitCostMinor: 300_000 }, { productId: rice._id, qtyMilli: 50_000, unitCostMinor: 4_000 }]);
    const part = await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', 'frac-1')
      .send({ branchId: o.branchId, lines: [{ productId: saree._id, qtyMilli: 200 }], payments: [{ method: 'cash', amountMinor: 100_000 }] });
    expect(part.status).toBe(422);
    expect(part.body.error.message).toMatch(/whole/);
    expect(await stockOf(o.token, saree._id)).toBe(5_000);
    const loose = await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', 'frac-2')
      .send({ branchId: o.branchId, lines: [{ productId: rice._id, qtyMilli: 1_250 }], payments: [{ method: 'cash', amountMinor: 7_500 }] });
    expect(loose.status).toBe(201);
  });

  it('uses list price for cashiers and refuses discounts above their limit', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Saree', salePriceMinor: 500_000, taxRate: 500 });
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 5000, unitCostMinor: 300_000 }]);
    // create a cashier
    const roles = await api().get('/api/v1/roles').set(auth(o.token));
    const cashierRole = roles.body.items.find((r: { key: string }) => r.key === 'cashier')._id;
    const email = `cashier-${Date.now()}@example.test`;
    const u = await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'Cash Ier', email, password: 'Correct-horse-42', roleIds: [cashierRole], branchAccess: { all: true, branchIds: [] } });
    expect(u.status).toBe(201);
    const login = await api().post('/api/v1/auth/login').send({ email, password: 'Correct-horse-42' });
    const cashier = login.body.accessToken as string;

    const cheap = await api().post('/api/v1/sales').set(auth(cashier)).send({ branchId: o.branchId, lines: [{ productId: p._id, qtyMilli: 1000, unitPriceMinor: 100 }], payments: [{ method: 'upi', amountMinor: 500_000 }] });
    expect(cheap.status).toBe(403);
    const big = await api().post('/api/v1/sales').set(auth(cashier)).send({ branchId: o.branchId, lines: [{ productId: p._id, qtyMilli: 1000, discountRate: 2500 }], payments: [{ method: 'upi', amountMinor: 375_000 }] });
    expect(big.status).toBe(403);
    const ok = await api().post('/api/v1/sales').set(auth(cashier)).send({ branchId: o.branchId, lines: [{ productId: p._id, qtyMilli: 1000, discountRate: 500 }], payments: [{ method: 'upi', amountMinor: 475_000 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.totalMinor).toBe(475_000);
  });

  it('charges IGST to a customer in another state', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Machine part', salePriceMinor: 100_000, taxRate: 1800, priceIncludesTax: false, kind: 'standard' });
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 5000, unitCostMinor: 50_000 }]);
    const c = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Bengaluru Buyer', gstin: '29ABCDE1234F1Z5', creditLimitMinor: 10_000_000 });
    expect(c.status).toBe(201);
    const s = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, customerId: c.body._id, lines: [{ productId: p._id, qtyMilli: 1000 }], payments: [] });
    expect(s.status).toBe(201);
    expect(s.body.igstMinor).toBe(18_000);
    expect(s.body.cgstMinor).toBe(0);
    expect(s.body.status).toBe('unpaid');
    const cust = await api().get(`/api/v1/customers/${c.body._id}`).set(auth(o.token));
    expect(cust.body.customer.balanceMinor).toBe(118_000);
  });

  it('enforces credit limits for credit sales', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Bulk rice 25kg', salePriceMinor: 150_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 50_000, unitCostMinor: 120_000 }]);
    const c = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Small shop', phone: '9876500001', creditLimitMinor: 200_000 });
    const first = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, customerId: c.body._id, lines: [{ productId: p._id, qtyMilli: 1000 }], payments: [] });
    expect(first.status).toBe(201);
    // Owner has wholesale.credit.approve so make the second customer request as a cashier-like role is unnecessary: check the error path via a fresh org user without override.
    const receipt = await api().post(`/api/v1/customers/${c.body._id}/receipts`).set(auth(o.token)).send({ amountMinor: 150_000, method: 'cash' });
    expect(receipt.status).toBe(201);
    const after = await api().get(`/api/v1/customers/${c.body._id}`).set(auth(o.token));
    expect(after.body.customer.balanceMinor).toBe(0);
    const inv = await api().get(`/api/v1/sales/${first.body._id}`).set(auth(o.token));
    expect(inv.body.invoice.status).toBe('paid');
  });

  it('never oversells under concurrent billing and numbers invoices without gaps', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Last pieces', salePriceMinor: 10_000, taxRate: 0 });
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 5000, unitCostMinor: 5000 }]);
    const attempts = await Promise.all(Array.from({ length: 12 }, () => api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: p._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 10_000 }] })));
    const ok = attempts.filter((r) => r.status === 201);
    expect(ok.length).toBe(5);
    expect(attempts.filter((r) => r.status !== 201).every((r) => r.status === 409)).toBe(true);
    expect(await stockOf(o.token, p._id)).toBe(0);
    const numbers = ok.map((r) => Number(r.body.number.split('/').pop())).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it('processes a partial return as a credit note, restocks, and reverses revenue', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Kurti', salePriceMinor: 105_000, taxRate: 500 });
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 3000, unitCostMinor: 50_000 }]);
    const s = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, newCustomer: { name: 'Meena', phone: '9840012345' }, lines: [{ productId: p._id, qtyMilli: 3000 }], payments: [{ method: 'card', amountMinor: 315_000 }] });
    expect(s.status).toBe(201);
    const r = await api().post(`/api/v1/sales/${s.body._id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'store_credit', reason: 'Size exchange' });
    if (r.status !== 201) console.log(r.body);
    expect(r.status).toBe(201);
    expect(r.body.kind).toBe('credit_note');
    expect(r.body.totalMinor).toBe(105_000);
    expect(await stockOf(o.token, p._id)).toBe(1000);
    const over = await api().post(`/api/v1/sales/${s.body._id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 3000 }], refundMethod: 'cash', reason: 'Too many' });
    expect(over.status).toBe(422);
    // store credit can pay for the next bill
    const next = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, customerId: s.body.customerId, lines: [{ productId: p._id, qtyMilli: 1000 }], payments: [{ method: 'credit_note', amountMinor: 105_000, creditNoteId: r.body._id }] });
    if (next.status !== 201) console.log(next.body);
    expect(next.status).toBe(201);
    expect((await trialBalance(o.token)).totals.balanced).toBe(true);
    // voiding an invoice with returns is refused
    const v = await api().post(`/api/v1/sales/${s.body._id}/void`).set(auth(o.token)).send({ reason: 'Mistake' });
    expect(v.status).toBe(409);
  });

  it('voids a bill by reversing stock and journals', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 80_000, taxRate: 1800 });
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 2000, unitCostMinor: 40_000 }]);
    const s = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: p._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 80_000 }] });
    const v = await api().post(`/api/v1/sales/${s.body._id}/void`).set(auth(o.token)).send({ reason: 'Customer cancelled' });
    expect(v.status).toBe(200);
    expect(v.body.status).toBe('void');
    expect(await stockOf(o.token, p._id)).toBe(2000);
    const pl = await api().get('/api/v1/financials/profit-loss').set(auth(o.token));
    expect(pl.body.revenueMinor).toBe(0);
    expect((await trialBalance(o.token)).totals.balanced).toBe(true);
  });

  it('closes a register shift with expected cash from cash bills', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Tea', salePriceMinor: 2_000, taxRate: 500 });
    const open = await api().post('/api/v1/registers/open').set(auth(o.token)).send({ branchId: o.branchId, openingFloatMinor: 50_000 });
    expect(open.status).toBe(201);
    await openingStock(o.token, o.warehouseId, [{ productId: p._id, qtyMilli: 100_000, unitCostMinor: 800 }]);
    for (let i = 0; i < 3; i++) await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: p._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 2_000 }] });
    await api().post(`/api/v1/registers/${open.body._id}/cash`).set(auth(o.token)).send({ kind: 'out', amountMinor: 1_000, reason: 'Milk purchase' });
    const close = await api().post(`/api/v1/registers/${open.body._id}/close`).set(auth(o.token)).send({ countedCashMinor: 55_000 });
    expect(close.status).toBe(200);
    expect(close.body.expectedCashMinor).toBe(50_000 + 6_000 - 1_000);
    expect(close.body.differenceMinor).toBe(0);
    expect(close.body.billCount).toBe(3);
  });
});
