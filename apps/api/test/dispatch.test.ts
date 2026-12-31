import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';
import { ADVANCED, agree, booksAgree, inTenant } from './pack-kit';

useDatabase();

const get = (t: string, p: string) => api().get(`/api/v1${p}`).set(auth(t));
const post = (t: string, p: string, b: unknown = {}) => api().post(`/api/v1${p}`).set({ ...auth(t), 'idempotency-key': randomUUID() }).send(b as object);

async function setup() {
  const o = await businessOrg();
  const rice = await product(o.token, { name: 'Ponni rice 25 kg', salePriceMinor: 145_000, taxRate: 500, priceIncludesTax: false, unit: 'bag' });
  const oil = await product(o.token, { name: 'Sunflower oil 15 L', salePriceMinor: 235_000, taxRate: 500, priceIncludesTax: false, unit: 'tin' });
  const labour = await product(o.token, { name: 'Loading charges', kind: 'service', salePriceMinor: 50_000, taxRate: 1800 });
  await openingStock(o.token, o.warehouseId, [{ productId: rice.id, qtyMilli: 500_000, unitCostMinor: 120_000 }, { productId: oil.id, qtyMilli: 100_000, unitCostMinor: 200_000 }]);
  const cust = await post(o.token, '/customers', { name: 'Pandian Super Market', phone: '9443211003', creditLimitMinor: 50_000_000 });
  const inv = await post(o.token, '/sales', {
    branchId: o.branchId, warehouseId: o.warehouseId, customerId: cust.body.id,
    lines: [{ productId: rice.id, qtyMilli: 40_000 }, { productId: oil.id, qtyMilli: 10_000 }, { productId: labour.id, qtyMilli: 1_000 }], payments: [],
  });
  expect(inv.status).toBe(201);
  return { o, inv: inv.body as { id: string; number: string; totalMinor: number } };
}

describe('dispatch', () => {
  it('splits an invoice across loads, never over-dispatches, enforces the e-way bill rule and records delivery', async () => {
    const { o, inv } = await setup();
    const pending = await get(o.token, '/dispatch/pending');
    expect(pending.body.items.map((i: { id: string }) => i.id)).toContain(inv.id);
    const view = await get(o.token, `/dispatch/invoices/${inv.id}`);
    expect(view.body.lines).toHaveLength(2); // the service line has nothing to load
    const [rice, oil] = view.body.lines as { lineIndex: number; remainingMilli: number }[];
    expect(rice!.remainingMilli).toBe(40_000);

    expect((await post(o.token, '/dispatch', { invoiceId: inv.id, lines: [{ lineIndex: rice!.lineIndex, qtyMilli: 41_000 }] })).status).toBe(422);
    expect((await post(o.token, '/dispatch', { invoiceId: inv.id, lines: [{ lineIndex: 2, qtyMilli: 1_000 }] })).status).toBe(422);
    const first = await post(o.token, '/dispatch', { invoiceId: inv.id, lines: [{ lineIndex: rice!.lineIndex, qtyMilli: 30_000 }, { lineIndex: oil!.lineIndex, qtyMilli: 10_000 }], packages: 40 });
    expect(first.status).toBe(201);
    expect(first.body.number).toMatch(/^DC\//);
    expect(first.body.valueMinor).toBe(Math.floor((40 * 145_000 * 1.05 * 30) / 40) + 10 * 235_000 * 1.05);
    expect((await get(o.token, '/dispatch/pending')).body.items.find((i: { id: string }) => i.id === inv.id).state).toBe('partial');

    // above ₹50,000 (the default) the vehicle cannot leave without an e-way bill or a reason
    expect((await post(o.token, `/dispatch/${first.body.id}/dispatch`, { vehicleNo: 'TN 59 AB 1234' })).status).toBe(422);
    expect((await post(o.token, `/dispatch/${first.body.id}/dispatch`, { vehicleNo: 'TN 59 AB 1234', ewayBillNo: '1234' })).status).toBe(422);
    expect((await post(o.token, `/dispatch/${first.body.id}/deliver`, { receivedBy: 'Store keeper' })).status).toBe(409);
    const out = await post(o.token, `/dispatch/${first.body.id}/dispatch`, { vehicleNo: 'tn 59 ab 1234', ewayBillNo: '331234567890', driverName: 'Jeyakumar' });
    expect(out.status).toBe(200);
    expect(out.body.vehicleNo).toBe('TN 59 AB 1234');

    // two clerks load the rest at once: only one of them gets it
    const rest = { invoiceId: inv.id, lines: [{ lineIndex: rice!.lineIndex, qtyMilli: 10_000 }] };
    const race = await Promise.all([post(o.token, '/dispatch', rest), post(o.token, '/dispatch', rest)]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 422]);
    const second = race.find((r) => r.status === 201)!.body;
    expect((await get(o.token, '/dispatch/pending')).body.items.find((i: { id: string }) => i.id === inv.id)).toBeUndefined();

    // a small load leaves without an e-way bill; cancelling puts the quantity back to dispatch
    expect((await post(o.token, `/dispatch/${second.id}/cancel`, { reason: 'Lorry broke down' })).status).toBe(200);
    expect((await get(o.token, `/dispatch/invoices/${inv.id}`)).body.lines[0].remainingMilli).toBe(10_000);
    const third = await post(o.token, '/dispatch', rest);
    expect((await post(o.token, `/dispatch/${third.body.id}/dispatch`, { transporter: 'Sri Murugan Lorry Service' })).status).toBe(200);

    expect((await post(o.token, `/dispatch/${first.body.id}/deliver`, { receivedBy: '' })).status).toBe(422);
    const done = await post(o.token, `/dispatch/${first.body.id}/deliver`, { receivedBy: 'Murugan (store keeper)' });
    expect(done.body.status).toBe('delivered');
    expect((await post(o.token, `/dispatch/${first.body.id}/cancel`, { reason: 'mistake' })).status).toBe(409);
    const list = await get(o.token, '/dispatch');
    expect(list.body.counts).toMatchObject({ delivered: 1, dispatched: 1, cancelled: 1 });
    const print = await get(o.token, `/print/challans/${first.body.id}`);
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
    expect((await post(godown, `/dispatch/invoices/${inv.id}/collected`)).status).toBe(200);
    expect((await get(godown, '/dispatch/pending')).body.items).toHaveLength(0);

    const other = await businessOrg();
    expect((await get(other.token, `/dispatch/invoices/${inv.id}`)).status).toBe(404);
    expect((await post(other.token, '/dispatch', { invoiceId: inv.id, lines: [{ lineIndex: 0, qtyMilli: 1_000 }] })).status).toBe(404);
  });
});

describe('cancelling a bill with delivery challans', () => {
  type Shop = Awaited<ReturnType<typeof setup>>;
  const load = async ({ o, inv }: Shop, qty = 10_000, x: object = {}) => {
    const r = await post(o.token, '/dispatch', { invoiceId: inv.id, lines: [{ lineIndex: 0, qtyMilli: qty }], ...x });
    expect(r.status).toBe(201);
    return r.body as { id: string; number: string };
  };
  const leave = (s: Shop, id: string) => post(s.o.token, `/dispatch/${id}/dispatch`, { vehicleNo: 'TN 59 AB 1234', ewayExemptReason: 'Within the city' });
  const cancelBill = (s: Shop) => post(s.o.token, `/sales/${s.inv.id}/void`, { reason: 'Customer cancelled' });
  /** Everything a refused cancellation must leave as it was. */
  const picture = (s: Shop) => inTenant(s.o, async () => ({
    bill: await db().salesInvoice.findUnique({ where: { id: s.inv.id }, select: { status: true, voidedAt: true, balanceMinor: true, dispatchState: true, dispatchSeq: true } }),
    loads: await db().deliveryChallan.findMany({ where: { invoiceId: s.inv.id }, select: { number: true, status: true, cancelReason: true, updatedAt: true }, orderBy: { number: 'asc' } }),
    stock: await db().stockBalance.findMany({ select: { productId: true, qtyMilli: true }, orderBy: { id: 'asc' } }),
    journals: await db().journalEntry.count(),
    moves: await db().stockMovement.count(),
  }));

  it('a load that has not left is cancelled with the bill', async () => {
    const s = await setup();
    const [a, b] = [await load(s, 10_000, { ewayBillNo: '331234567890' }), await load(s, 5_000)];
    const before = await picture(s);
    const r = await cancelBill(s);
    expect(r.status).toBe(200);
    expect(r.body.cancelledChallans).toEqual([{ id: a.id, number: a.number, ewayBillNo: '331234567890' }, { id: b.id, number: b.number, ewayBillNo: null }]);
    const after = await picture(s);
    expect(after.bill).toMatchObject({ status: 'void', dispatchState: null });
    expect(after.loads.map((l) => [l.status, l.cancelReason])).toEqual(Array(2).fill(['cancelled', 'Bill cancelled: Customer cancelled']));
    expect(after.stock.map((x) => x.qtyMilli).sort()).toEqual([100_000, 500_000]);
    expect(after.stock).not.toEqual(before.stock);
    await booksAgree(s.o);
    const trail = await inTenant(s.o, () => db().auditLog.findMany({ where: { action: 'dispatch.cancelled' }, select: { entityId: true, summary: true } }));
    expect(trail.map((t) => t.entityId).sort()).toEqual([a.id, b.id].sort());
    // Neither of them can leave any more, and no new load can be made.
    expect((await leave(s, a.id)).status).toBe(409);
    expect((await post(s.o.token, '/dispatch', { invoiceId: s.inv.id, lines: [{ lineIndex: 0, qtyMilli: 1_000 }] })).status).toBe(404);
    // Cancelled once, not twice.
    expect((await cancelBill(s)).status).toBe(409);
  });

  it('once goods are on the road the bill stays, and so does everything else', async () => {
    const s = await setup();
    const [gone, waiting] = [await load(s), await load(s, 5_000)];
    expect((await leave(s, gone.id)).status).toBe(200);
    const before = await picture(s);
    const r = await cancelBill(s);
    expect(r.status).toBe(409);
    expect(r.body.error.details).toEqual({ reason: 'goods_on_the_road', challans: [{ id: gone.id, number: gone.number, status: 'dispatched' }] });
    expect(r.body.error.message).toContain(gone.number);
    expect(r.body.error.message).toMatch(/cancel that challan under Dispatch first/);
    expect(JSON.stringify(await picture(s))).toBe(JSON.stringify(before));
    // The way the message names: the goods are back, their challan is cancelled, then the bill.
    expect((await post(s.o.token, `/dispatch/${gone.id}/cancel`, { reason: 'Lorry came back' })).status).toBe(200);
    const done = await cancelBill(s);
    expect(done.status).toBe(200);
    expect(done.body.cancelledChallans.map((c: { id: string }) => c.id)).toEqual([waiting.id]);
    await booksAgree(s.o);
  });

  it('delivered goods come back by a return', async () => {
    const s = await setup();
    const c = await load(s);
    await leave(s, c.id);
    expect((await post(s.o.token, `/dispatch/${c.id}/deliver`, { receivedBy: 'Murugan' })).status).toBe(200);
    const before = await picture(s);
    const r = await cancelBill(s);
    expect(r.status).toBe(409);
    expect(r.body.error.details).toMatchObject({ reason: 'goods_delivered', challans: [{ status: 'delivered' }] });
    expect(r.body.error.message).toMatch(/make a return/);
    expect(JSON.stringify(await picture(s))).toBe(JSON.stringify(before));
    expect((await post(s.o.token, `/sales/${s.inv.id}/return`, { lines: [{ index: 0, qtyMilli: 10_000 }], refundMethod: 'store_credit', reason: 'Not wanted' })).status).toBe(201);
    await booksAgree(s.o);
  });

  it('a bill without a challan is cancelled as before', async () => {
    const s = await setup();
    const r = await cancelBill(s);
    expect([r.status, r.body.cancelledChallans]).toEqual([200, []]);
    await booksAgree(s.o);
  });

  it('a lorry that leaves at the same moment: either the bill is cancelled or the goods leave, never both', async () => {
    const s = await setup();
    const { o } = s;
    const { customerId, lines } = (await inTenant(o, () => db().salesInvoice.findUnique({ where: { id: s.inv.id }, include: { lines: { orderBy: { lineNo: 'asc' } } } })))!;
    const line = { productId: lines[0]!.productId, qtyMilli: 1_000 };
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const inv = await post(o.token, '/sales', { branchId: o.branchId, warehouseId: o.warehouseId, customerId, lines: [line], payments: [] });
      const one = { o, inv: inv.body };
      const c = await load(one, 1_000);
      const wait = (ms: number) => new Promise((f) => setTimeout(f, ms));
      const [v, l] = await Promise.all([wait(i % 4 === 1 ? 4 : 0).then(() => cancelBill(one)), wait(i % 4 === 3 ? 8 : 0).then(() => leave(one, c.id))]);
      const p = await picture(one);
      expect([v.status, l.status].sort()).toEqual([200, 409]);
      expect([p.bill!.status, p.loads[0]!.status]).toEqual(v.status === 200 ? ['void', 'cancelled'] : [p.bill!.status, 'dispatched']);
      if (v.status !== 200) expect(p.bill!.status).not.toBe('void');
      seen.add(p.loads[0]!.status);
    }
    await booksAgree(o);
    console.info('outcomes:', [...seen].join(', '));
  }, 60_000);

  it('a challan made at the same moment never outlives the bill', async () => {
    const s = await setup();
    const [v, c] = await Promise.all([cancelBill(s), post(s.o.token, '/dispatch', { invoiceId: s.inv.id, lines: [{ lineIndex: 0, qtyMilli: 1_000 }] })]);
    expect(v.status).toBe(200);
    expect([201, 404]).toContain(c.status);
    expect((await picture(s)).loads.filter((l) => l.status !== 'cancelled')).toEqual([]);
  });

  it('an open challan of a bill that was cancelled before this rule cannot leave or be delivered, only cancelled', async () => {
    const s = await setup();
    const [ready, road] = [await load(s), await load(s, 5_000)];
    await leave(s, road.id);
    await inTenant(s.o, () => db().salesInvoice.update({ where: { id: s.inv.id }, data: { status: 'void', voidedAt: new Date(), voidReason: 'Older version', balanceMinor: 0 } }));
    for (const r of [await leave(s, ready.id), await post(s.o.token, `/dispatch/${road.id}/deliver`, { receivedBy: 'Murugan' })]) {
      expect(r.status).toBe(409);
      expect(r.body.error.message).toMatch(/was cancelled/);
    }
    for (const c of [ready, road]) expect((await post(s.o.token, `/dispatch/${c.id}/cancel`, { reason: 'Bill was cancelled' })).status).toBe(200);
  });

  it('the bill of an order: the goods are to be delivered again', async () => {
    const s = await setup();
    await agree(s.o, ADVANCED);
    const customerId = (await inTenant(s.o, () => db().salesInvoice.findUnique({ where: { id: s.inv.id } })))!.customerId;
    const productId = (await inTenant(s.o, () => db().salesInvoiceLine.findFirst({ where: { invoiceId: s.inv.id }, orderBy: { lineNo: 'asc' } })))!.productId;
    const order = await post(s.o.token, '/sales-orders', { branchId: s.o.branchId, customerId, lines: [{ productId, qtyMilli: 4_000 }] });
    expect(order.status).toBe(201);
    if (order.body.status === 'draft') await post(s.o.token, `/sales-orders/${order.body.id}/confirm`);
    const d = await post(s.o.token, `/sales-orders/${order.body.id}/deliver`, { lines: [{ index: 0, qtyMilli: 4_000 }] });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    const bill = { o: s.o, inv: d.body.sale };
    const c = await load(bill, 4_000);
    expect((await cancelBill(bill)).status).toBe(200);
    expect((await get(s.o.token, `/dispatch/${c.id}`)).body.status).toBe('cancelled');
    const again = await get(s.o.token, `/sales-orders/${order.body.id}`);
    expect(again.body.status ?? again.body.order.status).toBe('confirmed');
  });
});
