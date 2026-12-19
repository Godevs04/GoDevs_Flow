import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const get = (t: string, p: string) => api().get(`/api/v1${p}`).set(auth(t));
const post = (t: string, p: string, b: unknown = {}) => api().post(`/api/v1${p}`).set({ ...auth(t), 'idempotency-key': randomUUID() }).send(b as object);

async function setup() {
  const o = await businessOrg();
  const rice = await product(o.token, { name: 'Ponni rice 25 kg', salePriceMinor: 145_000, taxRate: 500, priceIncludesTax: false, unit: 'bag' });
  const oil = await product(o.token, { name: 'Sunflower oil 15 L', salePriceMinor: 235_000, taxRate: 500, priceIncludesTax: false, unit: 'tin' });
  const labour = await product(o.token, { name: 'Loading charges', kind: 'service', salePriceMinor: 50_000, taxRate: 1800 });
  await openingStock(o.token, o.warehouseId, [{ productId: rice._id, qtyMilli: 500_000, unitCostMinor: 120_000 }, { productId: oil._id, qtyMilli: 100_000, unitCostMinor: 200_000 }]);
  const cust = await post(o.token, '/customers', { name: 'Pandian Super Market', phone: '9443211003', creditLimitMinor: 50_000_000 });
  const inv = await post(o.token, '/sales', {
    branchId: o.branchId, warehouseId: o.warehouseId, customerId: cust.body._id,
    lines: [{ productId: rice._id, qtyMilli: 40_000 }, { productId: oil._id, qtyMilli: 10_000 }, { productId: labour._id, qtyMilli: 1_000 }], payments: [],
  });
  expect(inv.status).toBe(201);
  return { o, inv: inv.body as { _id: string; number: string; totalMinor: number } };
}

describe('dispatch', () => {
  it('splits an invoice across loads, never over-dispatches, enforces the e-way bill rule and records delivery', async () => {
    const { o, inv } = await setup();
    const pending = await get(o.token, '/dispatch/pending');
    expect(pending.body.items.map((i: { _id: string }) => i._id)).toContain(inv._id);
    const view = await get(o.token, `/dispatch/invoices/${inv._id}`);
    expect(view.body.lines).toHaveLength(2); // the service line has nothing to load
    const [rice, oil] = view.body.lines as { lineIndex: number; remainingMilli: number }[];
    expect(rice!.remainingMilli).toBe(40_000);

    expect((await post(o.token, '/dispatch', { invoiceId: inv._id, lines: [{ lineIndex: rice!.lineIndex, qtyMilli: 41_000 }] })).status).toBe(422);
    expect((await post(o.token, '/dispatch', { invoiceId: inv._id, lines: [{ lineIndex: 2, qtyMilli: 1_000 }] })).status).toBe(422);
    const first = await post(o.token, '/dispatch', { invoiceId: inv._id, lines: [{ lineIndex: rice!.lineIndex, qtyMilli: 30_000 }, { lineIndex: oil!.lineIndex, qtyMilli: 10_000 }], packages: 40 });
    expect(first.status).toBe(201);
    expect(first.body.number).toMatch(/^DC\//);
    expect(first.body.valueMinor).toBe(Math.floor((40 * 145_000 * 1.05 * 30) / 40) + 10 * 235_000 * 1.05);
    expect((await get(o.token, '/dispatch/pending')).body.items.find((i: { _id: string }) => i._id === inv._id).state).toBe('partial');

    // above ₹50,000 (the default) the vehicle cannot leave without an e-way bill or a reason
    expect((await post(o.token, `/dispatch/${first.body._id}/dispatch`, { vehicleNo: 'TN 59 AB 1234' })).status).toBe(422);
    expect((await post(o.token, `/dispatch/${first.body._id}/dispatch`, { vehicleNo: 'TN 59 AB 1234', ewayBillNo: '1234' })).status).toBe(422);
    expect((await post(o.token, `/dispatch/${first.body._id}/deliver`, { receivedBy: 'Store keeper' })).status).toBe(409);
    const out = await post(o.token, `/dispatch/${first.body._id}/dispatch`, { vehicleNo: 'tn 59 ab 1234', ewayBillNo: '331234567890', driverName: 'Jeyakumar' });
    expect(out.status).toBe(200);
    expect(out.body.vehicleNo).toBe('TN 59 AB 1234');

    // two clerks load the rest at once: only one of them gets it
    const rest = { invoiceId: inv._id, lines: [{ lineIndex: rice!.lineIndex, qtyMilli: 10_000 }] };
    const race = await Promise.all([post(o.token, '/dispatch', rest), post(o.token, '/dispatch', rest)]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 422]);
    const second = race.find((r) => r.status === 201)!.body;
    expect((await get(o.token, '/dispatch/pending')).body.items.find((i: { _id: string }) => i._id === inv._id)).toBeUndefined();

    // a small load leaves without an e-way bill; cancelling puts the quantity back to dispatch
    expect((await post(o.token, `/dispatch/${second._id}/cancel`, { reason: 'Lorry broke down' })).status).toBe(200);
    expect((await get(o.token, `/dispatch/invoices/${inv._id}`)).body.lines[0].remainingMilli).toBe(10_000);
    const third = await post(o.token, '/dispatch', rest);
    expect((await post(o.token, `/dispatch/${third.body._id}/dispatch`, { transporter: 'Sri Murugan Lorry Service' })).status).toBe(200);

    expect((await post(o.token, `/dispatch/${first.body._id}/deliver`, { receivedBy: '' })).status).toBe(422);
    const done = await post(o.token, `/dispatch/${first.body._id}/deliver`, { receivedBy: 'Murugan (store keeper)' });
    expect(done.body.status).toBe('delivered');
    expect((await post(o.token, `/dispatch/${first.body._id}/cancel`, { reason: 'mistake' })).status).toBe(409);
    const list = await get(o.token, '/dispatch');
    expect(list.body.counts).toMatchObject({ delivered: 1, dispatched: 1, cancelled: 1 });
    const print = await get(o.token, `/print/challans/${first.body._id}`);
    expect(print.body.challan.ewayBillNo).toBe('331234567890');
  });

  it('marks counter collection, respects roles, and isolates tenants', async () => {
    const { o, inv } = await setup();
    const email = `cs-${Date.now()}@example.test`;
    await post(o.token, '/users', { name: 'Cashier', email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } });
    const cashier = await login(email);
    expect((await get(cashier, '/dispatch/pending')).status).toBe(403);
    const wEmail = `wh-${Date.now()}@example.test`;
    await post(o.token, '/users', { name: 'Godown', email: wEmail, password: PASSWORD, roleIds: [await roleId(o.token, 'warehouse_manager')], branchAccess: { all: true, branchIds: [] } });
    const godown = await login(wEmail);
    expect((await post(godown, `/dispatch/invoices/${inv._id}/collected`)).status).toBe(200);
    expect((await get(godown, '/dispatch/pending')).body.items).toHaveLength(0);

    const other = await businessOrg();
    expect((await get(other.token, `/dispatch/invoices/${inv._id}`)).status).toBe(404);
    expect((await post(other.token, '/dispatch', { invoiceId: inv._id, lines: [{ lineIndex: 0, qtyMilli: 1_000 }] })).status).toBe(404);
  });
});
