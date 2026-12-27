/** What the internal security review of 27 December 2026 found, each kept closed by a test. */
import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { businessOrg, login, PASSWORD, product, roleId, useDatabase } from './helpers';
import { ADVANCED, agree, del, get, inTenant, made, patch, post, refused, secondBranch, trade, type Json, type Org } from './pack-kit';
import { db } from '../src/db/client';

useDatabase();
let o: Org; let two: Json; let shoe: Json; let milk: Json; let dealer: Json; let sales: string;
const person = async (role: string, branch?: string) => {
  const email = `r-${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: branch ? { all: false, branchIds: [branch] } : { all: true, branchIds: [] } }));
  return login(email);
};
const delivered = async (qty: number) => {
  const s = await made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer.id, lines: [{ productId: shoe.id, qtyMilli: qty * 1000 }] }));
  await made(post(o.token, `/sales-orders/${s.id}/confirm`));
  await made(post(o.token, `/sales-orders/${s.id}/deliver`, { lines: [{ index: 0, qtyMilli: qty * 1000 }] }));
  return s;
};
const back = (id: string, key: string, token = o.token) => made(post(token, `/sales-orders/${id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'store_credit', reason: 'Wrong size' }, key));

beforeAll(async () => {
  o = await businessOrg({ name: 'Review Traders' });
  await agree(o, ADVANCED);
  two = await secondBranch(o);
  shoe = await product(o.token, { name: 'Shoe', sku: 'SHOE', salePriceMinor: 100_000, taxRate: 0 });
  milk = await product(o.token, { name: 'Milk', sku: 'MILK', salePriceMinor: 5_000, taxRate: 0, tracking: 'batch' });
  await made(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'opening', lines: [{ productId: shoe.id, qtyMilli: 50_000, unitCostMinor: 50_000 }] }));
  dealer = await made(post(o.token, '/customers', { name: 'Dealer', phone: '9876501234', creditLimitMinor: 50_000_000, creditDays: 30 }));
  sales = await person('sales_executive');
});

it('a repeated return is known by its own order; no key brings up credit notes of others', async () => {
  const [a, b] = [await delivered(3), await delivered(3)];
  const first = await back(a.id, 'one');
  const [note] = first.creditNotes;
  // As the credit note of an exchange at the counter is stored.
  await inTenant(o, () => db().salesInvoice.update({ where: { id: note.id }, data: { idempotencyKey: 'exchange:abc' } }));
  for (const key of ['exchange', '%', 'one']) {
    const r = await back(b.id, key);
    expect(r.creditNotes.map((n: Json) => n.id), key).not.toContain(note.id);
    expect((await back(b.id, key)).creditNotes.map((n: Json) => n.id), key).toEqual(r.creditNotes.map((n: Json) => n.id));
  }
  expect((await get(o.token, `/sales-orders/${b.id}`)).order.lines[0].returnedQtyMilli).toBe(3000);
});

it('who may not approve credit cannot raise the limit instead', async () => {
  for (const x of [{ creditLimitMinor: 90_000_000 }, { creditDays: 365 }, { creditLimitMinor: 0 }]) expect((await refused(patch(sales, `/customers/${dealer.id}`, x), 403)).details.permission).toBe('wholesale.credit.approve');
  await refused(post(sales, '/customers', { name: 'Own dealer', creditLimitMinor: 1 }), 403);
  // The form sends every field; what stays the same is no change.
  await made(patch(sales, `/customers/${dealer.id}`, { creditLimitMinor: 50_000_000, creditDays: 30, notes: 'Calls on Monday' }));
  await made(post(sales, '/customers', { name: 'New dealer' }));
  await made(patch(o.token, `/customers/${dealer.id}`, { creditDays: 45 }));
});

it('without advanced wholesale the limit is set as before', async () => {
  await agree(o, { 'wholesale.advanced': false });
  const c = await made(post(sales, '/customers', { name: 'Plain customer', creditLimitMinor: 100_000 }));
  await made(patch(sales, `/customers/${c.id}`, { creditLimitMinor: 200_000 }));
  await agree(o, ADVANCED);
});

it('a person of one branch cannot release or stop a batch that lies at another', async () => {
  const into = (warehouseId: string, batchNo: string) => made(post(o.token, '/stock/adjustments', { warehouseId, reason: 'opening', lines: [{ productId: milk.id, qtyMilli: 10_000, unitCostMinor: 3_000, batchNo, expiryDate: '2030-01-01' }] }));
  await into(o.warehouseId, 'HERE'); await into(two.warehouseId, 'THERE');
  const batches = await inTenant(o, () => db().batch.findMany({ where: { productId: milk.id } }));
  const [here, there] = ['HERE', 'THERE'].map((n) => batches.find((b) => b.batchNo === n)!.id);
  const manager = await person('branch_manager', two.branchId);
  const set = (token: string, id: string, status: string) => post(token, `/stock/batches/${id}/status`, { status, reason: 'Checked' });
  await refused(set(manager, here!, 'quarantined'), 403);
  await made(set(o.token, here!, 'recalled'));
  await refused(set(manager, here!, 'active'), 403);
  await made(set(manager, there!, 'quarantined'));
  await made(set(manager, there!, 'active'));
});

it('what goods cost stays hidden on orders and quotations too', async () => {
  const s = await made(post(sales, '/sales-orders', { branchId: o.branchId, customerId: dealer.id, lines: [{ productId: shoe.id, qtyMilli: 1000 }] }));
  await made(post(sales, `/sales-orders/${s.id}/confirm`));
  const seen = await made(post(sales, `/sales-orders/${s.id}/deliver`, { lines: [{ index: 0, qtyMilli: 1000 }] }));
  expect(seen.sale.number).toBeTruthy();
  expect(JSON.stringify(seen)).not.toContain('costMinor');
});

it('where prices need an approval, a list is not simply removed; nor while a dealer uses it', async () => {
  const l = await made(post(o.token, '/price-lists', { name: 'Named', items: [{ productId: shoe.id, priceMinor: 90_000 }], customerIds: [dealer.id] }));
  await refused(del(o.token, `/price-lists/${l.id}`) as never, 409);
  const free = await made(post(o.token, '/price-lists', { name: 'Free', items: [{ productId: shoe.id, priceMinor: 95_000 }] }));
  await trade(o, { wholesale: { approvePrices: true } });
  const role = await made(post(o.token, '/roles', { name: 'Price clerk', permissions: ['wholesale.pricelist.view', 'wholesale.pricelist.manage', 'catalog.product.view'] }));
  const email = `r-${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: 'Clerk', email, password: PASSWORD, roleIds: [role.id], branchAccess: { all: true, branchIds: [] } }));
  await refused(del(await login(email), `/price-lists/${free.id}`) as never, 403);
  const r = await del(o.token, `/price-lists/${free.id}`);
  expect(r.status).toBe(204);
});
