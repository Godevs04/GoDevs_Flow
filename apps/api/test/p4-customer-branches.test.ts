/** Someone limited to some branches sees a customer's bills of those branches only, however they ask. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const made = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };

/** A customer with bills, dues, a payment and a credit note at two branches, and someone who works at the second only. */
async function shop() {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  const w2 = (await made(get(o.token, '/warehouses'))).items.find((w: Json) => w.branchId === b2.id) ?? (await made(post(o.token, '/warehouses', { name: 'W2', code: 'W2', branchId: b2.id })));
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 10_000, taxRate: 0 });
  for (const w of [o.warehouseId, w2.id]) await openingStock(o.token, w, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 5_000 }]);
  const c = await made(post(o.token, '/customers', { name: 'Asha', phone: '9876500001', creditLimitMinor: 10_000_000 }));
  const sale = (branchId: string, qty: number, paid = 0) => made(post(o.token, '/sales', { branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: qty * 1000 }], payments: paid ? [{ method: 'upi', amountMinor: paid }] : [] }));
  const a1 = await sale(o.branchId, 3);
  const a2 = await sale(o.branchId, 2, 20_000);
  await made(post(o.token, `/sales/${a2.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], reason: 'Broken', refundMethod: 'store_credit' }));
  const b1 = await sale(b2.id, 1);
  const role = await made(post(o.token, '/roles', { name: 'Counter', permissions: ['crm.customer.view', 'crm.receipt.view', 'crm.receipt.create', 'pos.sale.view', 'purchasing.supplier.view'] }));
  const email = `u${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: 'Counter', email, password: PASSWORD, roleIds: [role.id], branchAccess: { all: false, branchIds: [b2.id] } }));
  return { ...o, b2: b2.id as string, c, a1, a2, b1, t: await login(email) };
}

describe('the customer page of someone limited to one branch', () => {
  it('has the bills, credit notes and totals of that branch, and still the whole amount owed', async () => {
    const o = await shop();
    const d = await made(get(o.t, `/customers/${o.c.id}`));
    expect(d.invoices.map((i: Json) => i.id)).toEqual([o.b1.id]);
    expect(d.creditNotes).toEqual([]);
    expect(d.stats).toMatchObject({ spent: 10_000, visits: 1 });
    // What they owe the business decides whether to give more credit, so it stays. Where it is owed is not said.
    expect(d.customer.balanceMinor).toBe(40_000);
    expect(d.branches).toEqual({ limited: true, dueMinor: 10_000 });
    for (const x of [o.a1, o.a2]) for (const secret of [x.id, x.number]) expect(JSON.stringify(d)).not.toContain(secret);

    const all = await made(get(o.token, `/customers/${o.c.id}`));
    expect(all.invoices).toHaveLength(4);
    expect(all.creditNotes).toHaveLength(1);
    expect(all.stats).toMatchObject({ spent: 60_000, visits: 3 });
    expect(all.branches).toEqual({ limited: false, dueMinor: 40_000 });
  });

  it('cannot be widened by asking for another branch', async () => {
    const o = await shop();
    for (const p of [`/customers/${o.c.id}?branchId=${o.branchId}`, `/customers/${o.c.id}/statement?branchId=${o.branchId}`]) {
      const text = JSON.stringify(await made(get(o.t, p)));
      for (const x of [o.a1, o.a2]) expect(text, p).not.toContain(x.number);
    }
    expect((await get(o.t, `/sales/${o.a1.id}`)).status).toBe(404);
    expect((await made(get(o.t, `/sales?customerId=${o.c.id}`))).items.map((i: Json) => i.id)).toEqual([o.b1.id]);
    expect((await made(get(o.t, `/sales?customerId=${o.c.id}&branchId=${o.branchId}`))).items).toEqual([]);
  });

  it('has a statement of that branch only', async () => {
    const o = await shop();
    const s = await made(get(o.t, `/customers/${o.c.id}/statement`));
    expect(s.limited).toBe(true);
    expect(s.lines.map((l: Json) => l.source.number)).toEqual([o.b1.number]);
    expect(s.lines.at(-1).balance).toBe(10_000);
    const all = await made(get(o.token, `/customers/${o.c.id}/statement`));
    expect(all.limited).toBe(false);
    expect(all.lines.at(-1).balance).toBe(40_000);
  });

  it('does not name the bills of other branches a payment settled', async () => {
    const o = await shop();
    // The oldest bills are settled first, wherever they are: this pays the whole of a1 and 5,000 of b1.
    const r = await made(post(o.t, `/customers/${o.c.id}/receipts`, { amountMinor: 35_000, method: 'upi', branchId: o.b2 }));
    expect(r.allocations).toEqual([{ invoiceId: o.b1.id, number: o.b1.number, amountMinor: 5_000 }]);
    const elsewhere = await made(post(o.token, `/customers/${o.c.id}/receipts`, { amountMinor: 1_000, method: 'upi', branchId: o.branchId }));
    const d = await made(get(o.t, `/customers/${o.c.id}`));
    expect(d.receipts.map((x: Json) => x.id)).toEqual([r.id]);
    expect(d.receipts[0].allocations).toEqual(r.allocations);
    expect(d.receipts[0].amountMinor).toBe(35_000);
    expect(JSON.stringify(d)).not.toContain(o.a1.number);
    const all = await made(get(o.token, `/customers/${o.c.id}`));
    expect(all.receipts.map((x: Json) => x.id)).toEqual([elsewhere.id, r.id]);
    expect(all.receipts[1].allocations).toHaveLength(2);
  });

  it('has the same limit in the report of who owes', async () => {
    const o = await shop();
    expect((await made(get(o.t, '/reports/receivables'))).rows).toMatchObject([{ customer: 'Asha', total: 10_000 }]);
    expect((await made(get(o.t, `/reports/receivables?branchId=${o.branchId}`))).rows).toEqual([]);
    expect((await made(get(o.token, '/reports/receivables'))).rows).toMatchObject([{ customer: 'Asha', total: 40_000 }]);
  });

  it('does not open a customer of another business', async () => {
    const o = await shop();
    const stranger = await businessOrg();
    for (const p of ['', '/statement']) expect((await get(stranger.token, `/customers/${o.c.id}${p}`)).status).toBe(404);
  });
});
