import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const V = '/api/v1';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const plus = (n: number) => {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const tb = async (token: string) => (await api().get(`${V}/financials/trial-balance`).set(auth(token))).body.totals.balanced as boolean;

/** A hotel org: one room type (₹3,000 + 12% GST, rate chosen by the test, not a legal default) with two rooms. */
async function hotel() {
  const o = await businessOrg();
  // No GST slab table: the room type's own rate applies (the slab defaults are tested separately).
  expect((await api().put(`${V}/hotel/settings`).set(auth(o.token)).send({ gstSlabs: [] })).status).toBe(200);
  const t = await api().post(`${V}/hotel/room-types`).set(auth(o.token)).send({ branchId: o.branchId, name: 'Deluxe', code: 'DLX', rateMinor: 300_000, extraBedRateMinor: 80_000, maxOccupancy: 2, maxExtraBeds: 1, taxRate: 1200 });
  expect(t.status).toBe(201);
  const rooms: string[] = [];
  for (const number of ['101', '102']) {
    const r = await api().post(`${V}/hotel/rooms`).set(auth(o.token)).send({ branchId: o.branchId, number, roomTypeId: t.body._id, floor: 'First' });
    expect(r.status).toBe(201);
    rooms.push(r.body._id);
  }
  return { ...o, typeId: t.body._id as string, rooms };
}

const book = (o: { token: string; branchId: string; typeId: string }, body: Record<string, unknown>, key?: string) => {
  const req = api().post(`${V}/hotel/reservations`).set(auth(o.token));
  if (key) req.set('idempotency-key', key);
  return req.send({ branchId: o.branchId, roomTypeId: o.typeId, checkIn: today(), checkOut: plus(2), adults: 2, ...body });
};

describe('hotel: reservation to GST invoice', () => {
  it('books with an advance, checks in, posts nights and extras, and checks out to one GST invoice with the advance adjusted', async () => {
    const o = await hotel();
    const water = await product(o.token, { name: 'Minibar water 1 L', salePriceMinor: 6_000, taxRate: 1800, priceIncludesTax: true });
    await openingStock(o.token, o.warehouseId, [{ productId: water._id, qtyMilli: 10_000, unitCostMinor: 2_000 }]);
    const laundry = await product(o.token, { name: 'Laundry — shirt', kind: 'service', salePriceMinor: 8_000, taxRate: 1800, priceIncludesTax: true, trackInventory: false });

    // Out-of-state guest with a GSTIN: accommodation is still billed CGST + SGST at the property.
    const res = await book(o, { roomId: o.rooms[0], customer: { name: 'Arvind Rao', phone: '9845012345', gstin: '29AAACR5055K1Z5' }, deposit: { amountMinor: 200_000, method: 'upi', reference: 'UPI-881' } }, 'book-1');
    expect(res.status).toBe(201);
    expect(res.body.depositMinor).toBe(200_000);
    const again = await book(o, { roomId: o.rooms[0], customer: { name: 'Arvind Rao', phone: '9845012345' }, deposit: { amountMinor: 200_000, method: 'upi' } }, 'book-1');
    expect(again.body._id).toBe(res.body._id);
    const cust = await api().get(`${V}/customers/${res.body.customerId}`).set(auth(o.token));
    expect(cust.body.customer.balanceMinor).toBe(-200_000);
    expect(cust.body.receipts).toHaveLength(1);

    // room 101 is taken for these nights; 102 is free; then the type is sold out
    expect((await book(o, { roomId: o.rooms[0], customer: { name: 'Clash Guest' }, checkIn: plus(1), checkOut: plus(3) })).status).toBe(409);
    const second = await book(o, { roomId: o.rooms[1], customer: { name: 'Meena K', phone: '9840000001' } });
    expect(second.status).toBe(201);
    expect((await book(o, { customer: { name: 'No Room' } })).status).toBe(409);
    expect((await book(o, { customer: { name: 'Past' }, checkIn: plus(-1), checkOut: plus(1) })).status).toBe(422);

    // check-in needs ID proof; then the room is occupied
    const id = res.body._id;
    expect((await api().post(`${V}/hotel/reservations/${id}/check-in`).set(auth(o.token)).send({})).status).toBe(422);
    const ci = await api().post(`${V}/hotel/reservations/${id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '1234 5678 9012' }, adults: 2 });
    expect(ci.status).toBe(200);
    expect(ci.body.status).toBe('checked_in');
    expect((await api().post(`${V}/hotel/reservations/${id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '1234 5678 9012' } })).status).toBe(409);
    const hk = await api().get(`${V}/hotel/housekeeping`).set(auth(o.token));
    expect(hk.body.rooms.find((r: { _id: string }) => r._id === o.rooms[0]).status).toBe('occupied');
    const list = await api().get(`${V}/hotel/reservations?q=Arvind`).set(auth(o.token));
    expect(list.body.items[0].idProof.number).toBe('•••• 9012');

    // extras, a stock check, a void
    expect((await api().post(`${V}/hotel/reservations/${id}/charges`).set(auth(o.token)).send({ kind: 'minibar', productId: water._id, qtyMilli: 2_000 })).status).toBe(201);
    expect((await api().post(`${V}/hotel/reservations/${id}/charges`).set(auth(o.token)).send({ kind: 'minibar', productId: water._id, qtyMilli: 9_000 })).status).toBe(409);
    const l1 = await api().post(`${V}/hotel/reservations/${id}/charges`).set(auth(o.token)).send({ kind: 'laundry', productId: laundry._id, qtyMilli: 3_000 });
    expect(l1.status).toBe(201);
    const wrong = await api().post(`${V}/hotel/reservations/${id}/charges`).set(auth(o.token)).send({ kind: 'laundry', productId: laundry._id, qtyMilli: 1_000 });
    const wrongId = wrong.body.charges.at(-1)._id;
    expect((await api().post(`${V}/hotel/reservations/${id}/charges/${wrongId}/void`).set(auth(o.token)).send({ reason: 'Posted to the wrong room' })).status).toBe(200);

    // night audit posts tonight once
    const na = await api().post(`${V}/hotel/night-audit`).set(auth(o.token)).send({ branchId: o.branchId });
    expect(na.body.posted).toBe(1);
    expect((await api().post(`${V}/hotel/night-audit`).set(auth(o.token)).send({ branchId: o.branchId })).body.posted).toBe(0);

    // preview: room 3,000 + 12% = 3,360; water 120 (incl. 18%); laundry 240 (incl.) → 3,720; advance 2,000
    const pv = await api().post(`${V}/hotel/reservations/${id}/check-out`).set(auth(o.token)).send({ preview: true });
    expect(pv.status).toBe(200);
    expect(pv.body.totalMinor).toBe(372_000);
    expect(pv.body.applyMinor).toBe(200_000);
    expect(pv.body.dueMinor).toBe(172_000);
    expect(pv.body.igstMinor).toBe(0);

    const co = await api().post(`${V}/hotel/reservations/${id}/check-out`).set(auth(o.token)).set('idempotency-key', 'co-1')
      .send({ payments: [{ method: 'card', amountMinor: 100_000, reference: 'AUTH-1' }, { method: 'cash', amountMinor: 80_000 }] });
    expect(co.status).toBe(201);
    const inv = co.body.invoice;
    expect(inv.totalMinor).toBe(372_000);
    expect(inv.balanceMinor).toBe(0);
    expect(inv.status).toBe('paid');
    expect(inv.igstMinor).toBe(0);
    expect(inv.cgstMinor).toBeGreaterThan(0);
    expect(co.body.change).toBe(8_000);
    expect(inv.lines.find((l: { name: string }) => l.name.startsWith('Room 101')).qtyMilli).toBe(1_000);
    expect(inv.lines.some((l: { name: string }) => l.name === 'Laundry — shirt' && true)).toBe(true);
    expect(inv.lines.filter((l: { name: string }) => l.name === 'Laundry — shirt')).toHaveLength(1);
    expect(co.body.reservation.status).toBe('checked_out');

    // idempotent retry returns the same invoice and changes nothing
    const retry = await api().post(`${V}/hotel/reservations/${id}/check-out`).set(auth(o.token)).set('idempotency-key', 'co-1').send({ payments: [{ method: 'card', amountMinor: 100_000 }, { method: 'cash', amountMinor: 80_000 }] });
    expect(retry.body.invoice._id).toBe(inv._id);
    expect((await api().post(`${V}/hotel/reservations/${id}/check-out`).set(auth(o.token)).send({ payments: [] })).status).toBe(409);
    expect((await api().post(`${V}/hotel/reservations/${id}/cancel`).set(auth(o.token)).send({ reason: 'Too late' })).status).toBe(409);

    // ledger, customer, stock, housekeeping
    expect(await tb(o.token)).toBe(true);
    const after = await api().get(`${V}/customers/${res.body.customerId}`).set(auth(o.token));
    expect(after.body.customer.balanceMinor).toBe(0);
    expect(after.body.receipts[0].allocations[0].amountMinor).toBe(200_000);
    const stock = await api().get(`${V}/products/${water._id}`).set(auth(o.token));
    expect(stock.body.stock.find((x: { warehouseId: string }) => x.warehouseId === o.warehouseId).qtyMilli).toBe(8_000);
    const room = (await api().get(`${V}/hotel/housekeeping`).set(auth(o.token))).body.rooms.find((r: { _id: string }) => r._id === o.rooms[0]);
    expect(room.status).toBe('vacant_dirty');
    expect((await api().post(`${V}/hotel/rooms/${o.rooms[0]}/status`).set(auth(o.token)).send({ status: 'vacant_clean' })).status).toBe(200);
    expect((await api().post(`${V}/hotel/rooms/${o.rooms[0]}/status`).set(auth(o.token)).send({ status: 'vacant_clean' })).status).toBe(409);

    // the early departure released tomorrow night: room 101 can be booked again
    expect((await book(o, { roomId: o.rooms[0], customer: { name: 'Next Guest' }, checkIn: plus(1), checkOut: plus(2) })).status).toBe(201);

    // occupancy and ADR come from the posted room night
    const rep = await api().get(`${V}/hotel/reports/occupancy?from=${today()}&to=${today()}`).set(auth(o.token));
    expect(rep.body.totals.sold).toBe(1);
    expect(rep.body.totals.available).toBe(2);
    expect(rep.body.totals.occupancyRate).toBe(5_000);
    expect(rep.body.totals.adrMinor).toBe(300_000);
  });

  it('cancels with a retention charge billed from the advance and refunds the rest', async () => {
    const o = await hotel();
    const r = await book(o, { roomId: o.rooms[0], customer: { name: 'Lakshmi Iyer', phone: '9884011122' }, checkIn: plus(5), checkOut: plus(7), deposit: { amountMinor: 500_000, method: 'bank', reference: 'NEFT-9' } });
    expect(r.status).toBe(201);
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/cancel`).set(auth(o.token)).send({ outcome: 'no_show', reason: 'Not yet due' })).status).toBe(409);
    const pv = await api().post(`${V}/hotel/reservations/${r.body._id}/cancel`).set(auth(o.token)).send({ reason: 'Plans changed', chargeMinor: 100_000, preview: true });
    expect(pv.body.totalMinor).toBe(112_000);
    expect(pv.body.excessDepositMinor).toBe(388_000);
    const c = await api().post(`${V}/hotel/reservations/${r.body._id}/cancel`).set(auth(o.token)).send({ reason: 'Plans changed', chargeMinor: 100_000, excessDeposit: 'bank' });
    expect(c.status).toBe(200);
    expect(c.body.invoice.number).toMatch(/^INV\//);
    expect(c.body.reservation.status).toBe('cancelled');
    expect(c.body.reservation.refundedMinor).toBe(388_000);
    const cust = await api().get(`${V}/customers/${r.body.customerId}`).set(auth(o.token));
    expect(cust.body.customer.balanceMinor).toBe(0);
    expect(await tb(o.token)).toBe(true);
    // released: the same room and nights can be sold again
    expect((await book(o, { roomId: o.rooms[0], customer: { name: 'Walk In' }, checkIn: plus(5), checkOut: plus(7) })).status).toBe(201);
  });

  it('never double-books a room under concurrent requests', async () => {
    const o = await hotel();
    const tries = await Promise.all(Array.from({ length: 6 }, (_, i) => book(o, { roomId: o.rooms[0], customer: { name: `Racer ${i}` }, checkIn: plus(3), checkOut: plus(5) })));
    expect(tries.filter((t) => t.status === 201)).toHaveLength(1);
    expect(tries.filter((t) => t.status === 409)).toHaveLength(5);
    // type-level: only two rooms exist, so at most one more booking fits for those nights
    const more = await Promise.all(Array.from({ length: 4 }, (_, i) => book(o, { customer: { name: `Type ${i}` }, checkIn: plus(4), checkOut: plus(5) })));
    expect(more.filter((t) => t.status === 201)).toHaveLength(1);
  });

  it('posts a restaurant order to the room and bills it with the stay', async () => {
    const o = await hotel();
    const dosa = await product(o.token, { name: 'Masala dosa', kind: 'menu_item', salePriceMinor: 12_000, taxRate: 500, priceIncludesTax: true, trackInventory: false, menu: { station: 'Kitchen', foodType: 'veg' } });
    const r = await book(o, { roomId: o.rooms[1], customer: { name: 'Farah Khan', phone: '9790011223' }, checkOut: plus(1) });
    await api().post(`${V}/hotel/reservations/${r.body._id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'passport', number: 'P1234567' } });
    const order = await api().post(`${V}/restaurant/orders`).set(auth(o.token)).send({ branchId: o.branchId, type: 'takeaway', customer: { name: 'Room 102' }, items: [{ productId: dosa._id, qtyMilli: 2000 }] });
    expect(order.status).toBe(201);
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/restaurant-orders`).set(auth(o.token)).send({ orderId: order.body._id })).status).toBe(409); // not sent to kitchen
    await api().post(`${V}/restaurant/orders/${order.body._id}/kot`).set(auth(o.token));
    const post = await api().post(`${V}/hotel/reservations/${r.body._id}/restaurant-orders`).set(auth(o.token)).send({ orderId: order.body._id });
    expect(post.status).toBe(201);
    expect(post.body.charges.filter((c: { kind: string }) => c.kind === 'fnb')).toHaveLength(1);
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/restaurant-orders`).set(auth(o.token)).send({ orderId: order.body._id })).status).toBe(409);
    const pv = await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(o.token)).send({ preview: true });
    const co = await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(o.token)).send({ payments: [{ method: 'upi', amountMinor: pv.body.dueMinor }] });
    expect(co.status).toBe(201);
    expect(co.body.invoice.lines.some((l: { name: string }) => l.name === 'Masala dosa')).toBe(true);
    const ord = await api().get(`${V}/restaurant/orders/${order.body._id}`).set(auth(o.token));
    expect(ord.body.status).toBe('billed');
    expect(ord.body.invoiceId).toBe(co.body.invoice._id);
    expect(await tb(o.token)).toBe(true);
  });

  it('refuses credit check-out without approval and enforces roles and tenant isolation', async () => {
    const o = await hotel();
    const r = await book(o, { roomId: o.rooms[0], customer: { name: 'Short Payer', phone: '9000000001' }, checkOut: plus(1) });
    await api().post(`${V}/hotel/reservations/${r.body._id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'driving_licence', number: 'TN0920190001234' } });

    // housekeeping supervisor: can work the board, cannot book or bill
    const email = `hk-${Date.now()}@example.test`;
    const u = await api().post(`${V}/users`).set(auth(o.token)).send({ name: 'HK Supervisor', email, password: PASSWORD, roleIds: [await roleId(o.token, 'housekeeping')], branchAccess: { all: true, branchIds: [] } });
    expect(u.status).toBe(201);
    const hk = await login(email);
    expect((await book({ ...o, token: hk }, { customer: { name: 'X' } })).status).toBe(403);
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(hk)).send({ payments: [] })).status).toBe(403);
    expect((await api().get(`${V}/hotel/housekeeping`).set(auth(hk))).status).toBe(200);
    expect((await api().post(`${V}/hotel/rooms/${o.rooms[1]}/status`).set(auth(hk)).send({ status: 'out_of_order', note: 'AC leaking' })).status).toBe(200);
    expect((await api().post(`${V}/hotel/rooms/${o.rooms[0]}/status`).set(auth(hk)).send({ status: 'vacant_clean' })).status).toBe(409); // occupied

    // front office cannot change the tariff
    const email2 = `fo-${Date.now()}@example.test`;
    await api().post(`${V}/users`).set(auth(o.token)).send({ name: 'Front Office', email: email2, password: PASSWORD, roleIds: [await roleId(o.token, 'front_office')], branchAccess: { all: true, branchIds: [] } });
    const fo = await login(email2);
    expect((await book({ ...o, token: fo }, { customer: { name: 'Rate Cut' }, checkIn: plus(10), checkOut: plus(11), rateMinor: 100 })).status).toBe(403);
    expect((await book({ ...o, token: fo }, { customer: { name: 'Fine' }, checkIn: plus(10), checkOut: plus(11) })).status).toBe(201);

    // no advance and no payment, no credit limit: refused, nothing written
    const short = await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(fo)).send({ payments: [] });
    expect(short.status).toBe(409);
    expect(short.body.error.code).toBe('CREDIT_LIMIT');
    expect((await api().get(`${V}/hotel/reservations/${r.body._id}`).set(auth(o.token))).body.reservation.status).toBe('checked_in');

    // another organisation sees nothing
    const other = await hotel();
    expect((await api().get(`${V}/hotel/reservations/${r.body._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get(`${V}/hotel/reservations`).set(auth(other.token))).body.total).toBe(0);
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/check-in`).set(auth(other.token)).send({ idProof: { type: 'pan', number: 'ABCDE1234F' } })).status).toBe(404);
    expect((await book(other, { roomId: o.rooms[0], customer: { name: 'Cross' } })).status).toBe(422);
  });
});

describe('hotel: GST slabs, discounts, room inventory and staff by branch', () => {
  /** A hotel with a ₹3,000 type and a ₹9,000 suite, using the seeded slab defaults. */
  async function slabbed() {
    const o = await businessOrg();
    const mk = async (name: string, code: string, rateMinor: number, numbers: string[]) => {
      const t = await api().post(`${V}/hotel/room-types`).set(auth(o.token)).send({ branchId: o.branchId, name, code, rateMinor, extraBedRateMinor: 100_000, maxOccupancy: 2, maxExtraBeds: 1, taxRate: 1200 });
      expect(t.status).toBe(201);
      const rooms: string[] = [];
      for (const number of numbers) rooms.push((await api().post(`${V}/hotel/rooms`).set(auth(o.token)).send({ branchId: o.branchId, number, roomTypeId: t.body._id })).body._id);
      return { typeId: t.body._id as string, rooms };
    };
    return { ...o, std: await mk('Standard', 'STD', 300_000, ['201', '202']), suite: await mk('Suite', 'STE', 900_000, ['301']) };
  }

  it('charges GST by the tariff per night against the slab table, which the hotel can edit', async () => {
    const o = await slabbed();
    const s = await api().get(`${V}/hotel/settings`).set(auth(o.token));
    expect(s.body.configured).toBe(false);
    expect(s.body.gstSlabs).toEqual([{ upToMinor: 750_000, taxRate: 500 }, { upToMinor: null, taxRate: 1800 }]);

    // ₹3,000 a night → 5%; ₹3,000 + ₹1,000 extra bed is still ≤ ₹7,500 → 5%
    const std = await book({ ...o, typeId: o.std.typeId }, { roomId: o.std.rooms[0], customer: { name: 'Slab Guest', phone: '9000011111' }, checkOut: plus(1) });
    expect(std.status).toBe(201);
    await api().post(`${V}/hotel/reservations/${std.body._id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '1111 2222 3333' }, extraBeds: 1 });
    const pv = await api().post(`${V}/hotel/reservations/${std.body._id}/check-out`).set(auth(o.token)).send({ preview: true });
    expect(pv.body.totalMinor).toBe(420_000);

    // ₹9,000 suite → 18%
    const ste = await book({ ...o, typeId: o.suite.typeId }, { roomId: o.suite.rooms[0], customer: { name: 'Suite Guest', phone: '9000022222' }, checkOut: plus(1) });
    await api().post(`${V}/hotel/reservations/${ste.body._id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '4444 5555 6666' } });
    expect((await api().post(`${V}/hotel/reservations/${ste.body._id}/check-out`).set(auth(o.token)).send({ preview: true })).body.totalMinor).toBe(1_062_000);

    // the table is a setting: validated, audited, and front office cannot change it
    expect((await api().put(`${V}/hotel/settings`).set(auth(o.token)).send({ gstSlabs: [{ upToMinor: 500_000, taxRate: 500 }, { upToMinor: 400_000, taxRate: 1200 }, { upToMinor: null, taxRate: 1800 }] })).status).toBe(422);
    expect((await api().put(`${V}/hotel/settings`).set(auth(o.token)).send({ gstSlabs: [{ upToMinor: 500_000, taxRate: 500 }] })).status).toBe(422);
    const put = await api().put(`${V}/hotel/settings`).set(auth(o.token)).send({ gstSlabs: [{ upToMinor: 100_000, taxRate: 0 }, { upToMinor: 1_000_000, taxRate: 1200 }, { upToMinor: null, taxRate: 1800 }] });
    expect(put.status).toBe(200);
    expect(put.body.configured).toBe(true);
    expect((await api().post(`${V}/hotel/reservations/${ste.body._id}/check-out`).set(auth(o.token)).send({ preview: true })).body.totalMinor).toBe(1_008_000);
    const email = `fo-slab-${Date.now()}@example.test`;
    await api().post(`${V}/users`).set(auth(o.token)).send({ name: 'Front Office', email, password: PASSWORD, roleIds: [await roleId(o.token, 'front_office')], branchAccess: { all: true, branchIds: [] } });
    const fo = await login(email);
    expect((await api().put(`${V}/hotel/settings`).set(auth(fo)).send({ gstSlabs: [] })).status).toBe(403);
    const log = await api().get(`${V}/audit-logs?action=hotel.settings.gst`).set(auth(o.token));
    if (log.status === 200) expect(JSON.stringify(log.body)).toContain('Room GST slabs');

    // the real invoice carries the slab rate per night, and the guest registration card prints it
    const co = await api().post(`${V}/hotel/reservations/${ste.body._id}/check-out`).set(auth(o.token)).send({ payments: [{ method: 'card', amountMinor: 1_008_000 }] });
    expect(co.status).toBe(201);
    expect(co.body.invoice.lines.find((l: { name: string }) => l.name.startsWith('Room 301')).taxRate).toBe(1200);
    const grc = await api().get(`${V}/hotel/reservations/${std.body._id}/registration-card`).set(auth(fo));
    expect(grc.status).toBe(200);
    expect(grc.body.reservation.idProof.number).toBe('•••• 3333'); // Aadhaar is never printed in full, even for front office
    expect(grc.body.gst).toMatchObject({ tariffMinor: 400_000, taxRate: 1200 });
    expect(grc.body.seller.name).toBeTruthy();
    const other = await businessOrg();
    expect((await api().get(`${V}/hotel/reservations/${std.body._id}/registration-card`).set(auth(other.token))).status).toBe(404);
  });

  it('applies a bill discount at check-out under the discount rules, with a reason', async () => {
    const o = await slabbed();
    const r = await book({ ...o, typeId: o.std.typeId }, { roomId: o.std.rooms[0], customer: { name: 'Regular Guest', phone: '9000033333' }, checkOut: plus(1) });
    await api().post(`${V}/hotel/reservations/${r.body._id}/check-in`).set(auth(o.token)).send({ idProof: { type: 'aadhaar', number: '7777 8888 9999' } });
    const pv = await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(o.token)).send({ preview: true, billDiscountMinor: 31_500 });
    expect(pv.body.totalMinor).toBeLessThan(315_000);
    const due = pv.body.totalMinor as number;
    expect((await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(o.token)).send({ billDiscountMinor: 31_500, payments: [{ method: 'cash', amountMinor: due }] })).status).toBe(422);
    // front office (no discount approval) cannot give more than the cashier limit
    const email = `fo-disc-${Date.now()}@example.test`;
    await api().post(`${V}/users`).set(auth(o.token)).send({ name: 'Front Office', email, password: PASSWORD, roleIds: [await roleId(o.token, 'front_office')], branchAccess: { all: true, branchIds: [] } });
    const fo = await login(email);
    const big = await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(fo)).send({ billDiscountMinor: 100_000, discountReason: 'Friend', payments: [{ method: 'cash', amountMinor: 215_000 }] });
    expect(big.status).toBe(403);
    const ok = await api().post(`${V}/hotel/reservations/${r.body._id}/check-out`).set(auth(o.token)).send({ billDiscountMinor: 31_500, discountReason: 'Corporate rate', payments: [{ method: 'cash', amountMinor: due }] });
    expect(ok.status).toBe(201);
    expect(ok.body.invoice.totalMinor).toBe(due);
    expect(await tb(o.token)).toBe(true);
  });

  it('takes out-of-order rooms out of availability and reports occupancy against the rooms of each night', async () => {
    const o = await slabbed();
    const avail = async () => (await api().get(`${V}/hotel/availability?branchId=${o.branchId}&from=${today()}&to=${plus(1)}`).set(auth(o.token))).body.types.find((t: { code: string }) => t.code === 'STD');
    expect((await avail()).free[today()]).toBe(2);
    expect((await api().post(`${V}/hotel/rooms/${o.std.rooms[1]}/status`).set(auth(o.token)).send({ status: 'out_of_order', note: 'Bathroom leak' })).status).toBe(200);
    const a = await avail();
    expect(a.sellable).toBe(1);
    expect(a.free[today()]).toBe(1);
    expect((await book({ ...o, typeId: o.std.typeId }, { customer: { name: 'First' }, checkOut: plus(1) })).status).toBe(201);
    expect((await book({ ...o, typeId: o.std.typeId }, { customer: { name: 'No room left' }, checkOut: plus(1) })).status).toBe(409);

    // tonight's audit records 3 rooms, 1 out of order → 2 available
    expect((await api().post(`${V}/hotel/night-audit`).set(auth(o.token)).send({ branchId: o.branchId })).status).toBe(200);
    // adding a room later does not change tonight's recorded inventory
    await api().post(`${V}/hotel/rooms`).set(auth(o.token)).send({ branchId: o.branchId, number: '203', roomTypeId: o.std.typeId });
    const rep = await api().get(`${V}/hotel/reports/occupancy?from=${today()}&to=${today()}`).set(auth(o.token));
    expect(rep.body.days[0].available).toBe(2);
    expect(rep.body.days[0].recorded).toBe(true);
    // a future night without a snapshot uses today's rooms in service: 4 − 1 out of order
    const fut = await api().get(`${V}/hotel/reports/occupancy?from=${plus(1)}&to=${plus(1)}`).set(auth(o.token));
    expect(fut.body.days[0].available).toBe(3);
  });

  it('lists and assigns housekeeping staff of the hotel branch only', async () => {
    const o = await slabbed();
    const north = await api().post(`${V}/branches`).set(auth(o.token)).send({ name: 'North', code: 'NRTH' });
    expect(north.status).toBe(201);
    const mine = await api().post(`${V}/employees`).set(auth(o.token)).send({ name: 'Selvi Housekeeping', joinDate: '2024-01-01', department: 'Housekeeping', designation: 'Room attendant', monthlyCtcMinor: 1_500_000, branchId: o.branchId });
    const theirs = await api().post(`${V}/employees`).set(auth(o.token)).send({ name: 'Ravi North', joinDate: '2024-01-01', department: 'Housekeeping', designation: 'Room attendant', monthlyCtcMinor: 1_500_000, branchId: north.body._id });
    expect(mine.status).toBe(201);
    expect(theirs.status).toBe(201);
    const hk = await api().get(`${V}/hotel/housekeeping?branchId=${o.branchId}`).set(auth(o.token));
    const names = hk.body.staff.map((e: { name: string }) => e.name);
    expect(names).toContain('Selvi Housekeeping');
    expect(names).not.toContain('Ravi North');
    expect((await api().post(`${V}/hotel/rooms/${o.std.rooms[0]}/assign`).set(auth(o.token)).send({ employeeId: theirs.body._id })).status).toBe(422);
    expect((await api().post(`${V}/hotel/rooms/${o.std.rooms[0]}/assign`).set(auth(o.token)).send({ employeeId: mine.body._id })).status).toBe(200);
  });
});
