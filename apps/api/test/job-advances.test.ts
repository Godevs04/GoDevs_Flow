import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openTill, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const V = '/api/v1';
const tb = async (token: string) => (await api().get(`${V}/financials/trial-balance`).set(auth(token))).body.totals.balanced as boolean;
const balance = async (token: string, id: string) => (await api().get(`${V}/customers/${id}`).set(auth(token))).body.customer.balanceMinor as number;

async function userWith(ownerToken: string, roleIds: string[], branchAccess: { all: boolean; branchIds: string[] } = { all: true, branchIds: [] }) {
  const email = `u-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const res = await api().post(`${V}/users`).set(auth(ownerToken)).send({ name: 'Staff', email, password: PASSWORD, roleIds, branchAccess });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return login(email);
}
const addUser = async (ownerToken: string, key: string, branchAccess?: { all: boolean; branchIds: string[] }) => userWith(ownerToken, [await roleId(ownerToken, key)], branchAccess);

/** A workshop with three brake-pad sets in stock and one car in the register. */
async function workshop() {
  const o = await businessOrg();
  const pads = await product(o.token, { name: 'Brake pad set', salePriceMinor: 180_000, taxRate: 2800, priceIncludesTax: false });
  await openingStock(o.token, o.warehouseId, [{ productId: pads.id, qtyMilli: 3_000, unitCostMinor: 110_000 }]);
  const v = await api().post(`${V}/workshop/vehicles`).set(auth(o.token)).send({ registrationNo: 'TN 39 AK 4521', make: 'Maruti Suzuki', model: 'Swift', odometerKm: 41_000, customer: { name: 'Senthil Kumar', phone: '9842211001' } });
  expect(v.status).toBe(201);
  return { o, pads, vehicle: v.body };
}

/** Opens a job for the car, adds one pad set and labour, gets approval and starts work. */
async function startedJob(o: { token: string; branchId: string }, vehicleId: string, padsId: string, body: Record<string, unknown> = {}) {
  const job = await api().post(`${V}/workshop/jobs`).set(auth(o.token)).send({ branchId: o.branchId, vehicleId, odometerKm: 45_000, complaints: ['Brake noise'], ...body });
  expect(job.status).toBe(201);
  const id = job.body.id as string;
  expect((await api().post(`${V}/workshop/jobs/${id}/parts`).set(auth(o.token)).send({ productId: padsId, qtyMilli: 1_000 })).status).toBe(201);
  expect((await api().patch(`${V}/workshop/jobs/${id}`).set(auth(o.token)).send({ labour: [{ name: 'Brake service', hoursMilli: 1_000, unitPriceMinor: 50_000 }] })).status).toBe(200);
  await api().post(`${V}/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'send' });
  expect((await api().post(`${V}/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'approve', decidedBy: 'Senthil', via: 'phone' })).status).toBe(200);
  expect((await api().post(`${V}/jobs/${id}/status`).set(auth(o.token)).send({ status: 'in_progress' })).status).toBe(200);
  return { id, job: job.body };
}

const sell = (o: { token: string; branchId: string }, productId: string, qtyMilli: number) =>
  api().post(`${V}/sales`).set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId, qtyMilli }], payments: [{ method: 'cash', amountMinor: 10_000_000 }], tenderedMinor: 10_000_000 });

describe('workshop: advances, reserved parts and cancellation', () => {
  it('takes the advance as a receipt, reserves issued parts against the counter, and applies the advance at delivery', async () => {
    const { o, pads, vehicle } = await workshop();
    const { id, job } = await startedJob(o, vehicle.id, pads.id, { advanceMinor: 100_000, advanceMethod: 'upi', advanceReference: 'UPI-77' });
    expect(job.advanceMinor).toBe(100_000);
    expect(job.advances[0]).toMatchObject({ amountMinor: 100_000, method: 'upi' });
    expect(job.advances[0].number).toMatch(/^RCT/);
    expect(await balance(o.token, job.customerId)).toBe(-100_000);

    // a further advance, retried with the same key, is taken once
    const more = () => api().post(`${V}/jobs/${id}/advances`).set(auth(o.token)).set('idempotency-key', 'adv-2').send({ amountMinor: 50_000, method: 'cash' });
    expect((await more()).status).toBe(201);
    const again = await more();
    expect(again.body.advanceMinor).toBe(150_000);
    expect(again.body.advances).toHaveLength(2);
    expect(await balance(o.token, job.customerId)).toBe(-150_000);

    // the issued pad set is reserved: the counter can sell only the other two
    expect((await api().post(`${V}/workshop/jobs/${id}/parts/0/issue`).set(auth(o.token))).status).toBe(200);
    const tooMany = await sell(o, pads.id, 3_000);
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(tooMany.body.error.message).toContain('job');
    expect((await sell(o, pads.id, 2_000)).status).toBe(201);
    expect((await sell(o, pads.id, 1_000)).status).toBe(409);

    // cashier: opens the job and delivers it, but cannot edit it or move its stage
    const cashier = await addUser(o.token, 'cashier');
    expect((await api().get(`${V}/workshop/jobs/${id}`).set(auth(cashier))).status).toBe(200);
    expect((await api().get(`${V}/workshop/board`).set(auth(cashier))).status).toBe(200);
    expect((await api().patch(`${V}/workshop/jobs/${id}`).set(auth(cashier)).send({ labour: [] })).status).toBe(403);
    expect((await api().post(`${V}/jobs/${id}/status`).set(auth(cashier)).send({ status: 'ready' })).status).toBe(403);
    // store manager moves the stage
    const sm = await addUser(o.token, 'store_manager');
    expect((await api().post(`${V}/jobs/${id}/status`).set(auth(sm)).send({ status: 'ready' })).status).toBe(200);

    const pv = await api().post(`${V}/jobs/${id}/deliver`).set(auth(cashier)).send({ preview: true });
    expect(pv.status).toBe(200);
    expect(pv.body.applyMinor).toBe(150_000);
    expect(pv.body.dueMinor).toBe(pv.body.totalMinor - 150_000);
    const inv = await api().post(`${V}/jobs/${id}/deliver`).set(auth(cashier)).set('idempotency-key', `d-${id}`).send({ payments: [{ method: 'card', amountMinor: pv.body.dueMinor }] });
    expect(inv.status).toBe(201);
    expect(inv.body.balanceMinor).toBe(0);
    const j = (await api().get(`${V}/jobs/${id}`).set(auth(o.token))).body.job;
    expect(j.status).toBe('delivered');
    expect(j.advanceAppliedMinor).toBe(150_000);
    expect(await balance(o.token, job.customerId)).toBe(0);
    // the reservation became the sale: nothing on hand, nothing reserved
    const p = (await api().get(`${V}/products/${pads.id}`).set(auth(o.token))).body;
    expect(p.stock.reduce((a: number, s: { qtyMilli: number }) => a + s.qtyMilli, 0)).toBe(0);
    expect(await tb(o.token)).toBe(true);
  });

  it('cancels a job in repair or ready with a reason: parts back on the shelf, no labour billed, advance refunded or kept', async () => {
    const { o, pads, vehicle } = await workshop();
    const { id, job } = await startedJob(o, vehicle.id, pads.id, { advanceMinor: 80_000 });
    await api().post(`${V}/workshop/jobs/${id}/parts/0/issue`).set(auth(o.token));
    expect((await sell(o, pads.id, 3_000)).status).toBe(409);

    expect((await api().post(`${V}/jobs/${id}/status`).set(auth(o.token)).send({ status: 'cancelled' })).status).toBe(422);
    const cashier = await addUser(o.token, 'cashier');
    expect((await api().post(`${V}/jobs/${id}/status`).set(auth(cashier)).send({ status: 'cancelled', note: 'Customer took the car away' })).status).toBe(403);
    await openTill(o.token, o.branchId); // cash is given back from an open drawer
    const c = await api().post(`${V}/jobs/${id}/status`).set(auth(o.token)).send({ status: 'cancelled', note: 'Customer took the car away', advance: 'cash' });
    expect(c.status).toBe(200);
    expect(c.body.status).toBe('cancelled');
    expect(c.body.cancelReason).toBe('Customer took the car away');
    expect(c.body.advanceRefundedMinor).toBe(80_000);
    expect(c.body.parts[0].issuedAt).toBeFalsy();
    expect(await balance(o.token, job.customerId)).toBe(0);
    // the pads are free again; nothing was invoiced
    expect((await sell(o, pads.id, 3_000)).status).toBe(201);
    expect((await api().get(`${V}/sales`).set(auth(o.token))).body.items).toHaveLength(1);
    expect(await tb(o.token)).toBe(true);

    // a second job, cancelled from Ready, keeps its advance as customer credit
    await openingStock(o.token, o.warehouseId, [{ productId: pads.id, qtyMilli: 1_000, unitCostMinor: 110_000 }]);
    const two = await startedJob(o, vehicle.id, pads.id, { advanceMinor: 40_000 });
    await api().post(`${V}/workshop/jobs/${two.id}/parts/0/issue`).set(auth(o.token));
    expect((await api().post(`${V}/jobs/${two.id}/status`).set(auth(o.token)).send({ status: 'ready' })).status).toBe(200);
    const kept = await api().post(`${V}/jobs/${two.id}/status`).set(auth(o.token)).send({ status: 'cancelled', note: 'Will come back next month' });
    expect(kept.status).toBe(200);
    expect(kept.body.advanceKeptMinor).toBe(40_000);
    expect(await balance(o.token, two.job.customerId)).toBe(-40_000);
    expect((await sell(o, pads.id, 1_000)).status).toBe(201);
    const audit = await api().get(`${V}/audit-logs?action=job.cancelled`).set(auth(o.token));
    if (audit.status === 200) expect(JSON.stringify(audit.body)).toContain('kept on account');
  });

  it('lets a store manager record estimate approval, scopes technicians and the vehicle register to branches, and prints the job card', async () => {
    const { o, pads, vehicle } = await workshop();
    const job = await api().post(`${V}/workshop/jobs`).set(auth(o.token)).send({ branchId: o.branchId, vehicleId: vehicle.id, odometerKm: 45_000, complaints: ['Service'] });
    const id = job.body.id as string;
    await api().post(`${V}/workshop/jobs/${id}/parts`).set(auth(o.token)).send({ productId: pads.id, qtyMilli: 1_000 });
    await api().post(`${V}/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'send' });
    const sm = await addUser(o.token, 'store_manager');
    expect((await api().post(`${V}/workshop/jobs/${id}/estimate`).set(auth(sm)).send({ action: 'approve', decidedBy: 'Senthil', via: 'phone' })).status).toBe(200);

    const north = await api().post(`${V}/branches`).set(auth(o.token)).send({ name: 'North', code: 'NRTH' });
    expect(north.status).toBe(201);
    const here = await api().post(`${V}/employees`).set(auth(o.token)).send({ name: 'Murugan', joinDate: '2024-01-01', department: 'Workshop', designation: 'Technician', monthlyCtcMinor: 2_000_000, branchId: o.branchId });
    const there = await api().post(`${V}/employees`).set(auth(o.token)).send({ name: 'Arun North', joinDate: '2024-01-01', department: 'Workshop', designation: 'Technician', monthlyCtcMinor: 2_000_000, branchId: north.body.id });
    const techs = await api().get(`${V}/workshop/technicians?branchId=${o.branchId}`).set(auth(o.token));
    expect(techs.body.items.map((t: { name: string }) => t.name)).toContain('Murugan');
    expect(techs.body.items.map((t: { name: string }) => t.name)).not.toContain('Arun North');
    expect((await api().patch(`${V}/workshop/jobs/${id}`).set(auth(o.token)).send({ technicianIds: [there.body.id] })).status).toBe(422);
    expect((await api().patch(`${V}/workshop/jobs/${id}`).set(auth(o.token)).send({ technicianIds: [here.body.id] })).status).toBe(200);

    const northCar = await api().post(`${V}/workshop/vehicles`).set(auth(o.token)).send({ registrationNo: 'TN 01 ZZ 9999', make: 'Hyundai', model: 'Creta', branchId: north.body.id, customer: { name: 'North Owner', phone: '9000099999' } });
    expect(northCar.status).toBe(201);
    const mainOnly = await addUser(o.token, 'store_manager', { all: false, branchIds: [o.branchId] });
    const list = await api().get(`${V}/workshop/vehicles`).set(auth(mainOnly));
    expect(list.body.items.map((v: { registrationNo: string }) => v.registrationNo)).toEqual(['TN39AK4521']); // no branch: shared
    expect((await api().get(`${V}/workshop/vehicles/${northCar.body.id}`).set(auth(mainOnly))).status).toBe(404);
    expect((await api().post(`${V}/workshop/jobs`).set(auth(mainOnly)).send({ branchId: o.branchId, vehicleId: northCar.body.id, odometerKm: 10, complaints: ['x y'] })).status).toBe(404);

    const pr = await api().get(`${V}/jobs/${id}/print`).set(auth(o.token));
    expect(pr.status).toBe(200);
    expect(pr.body.job.number).toBe(job.body.number);
    expect(pr.body.vehicle.registrationNo).toBe('TN39AK4521');
    expect(pr.body.lines[0]).toMatchObject({ kind: 'part', name: 'Brake pad set', qtyMilli: 1_000 });
    expect(pr.body.totals.totalMinor).toBe(230_400);
    const other = await businessOrg();
    expect((await api().get(`${V}/jobs/${id}/print`).set(auth(other.token))).status).toBe(404);
    expect((await api().post(`${V}/jobs/${id}/advances`).set(auth(other.token)).send({ amountMinor: 100, method: 'cash' })).status).toBe(404);
  });
});

describe('service desk: price overrides and advances', () => {
  it('needs price-edit permission to change a part price, and refunds excess advance at delivery', async () => {
    const o = await businessOrg();
    const part = await product(o.token, { name: 'Compressor relay', salePriceMinor: 45_000, taxRate: 1800, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: part.id, qtyMilli: 5_000, unitCostMinor: 25_000 }]);
    const role = await api().post(`${V}/roles`).set(auth(o.token)).send({ name: 'Service desk', permissions: ['services.job.view', 'services.job.create', 'services.job.edit', 'catalog.product.view', 'crm.customer.view', 'crm.customer.create'] });
    expect(role.status).toBe(201);
    const desk = await userWith(o.token, [role.body.id]);
    const base = { branchId: o.branchId, customer: { name: 'Ravi', phone: '9443300011' }, complaint: 'Not cooling' };
    expect((await api().post(`${V}/jobs`).set(auth(desk)).send({ ...base, parts: [{ productId: part.id, qtyMilli: 1_000, unitPriceMinor: 30_000 }] })).status).toBe(403);
    // an advance needs billing access
    expect((await api().post(`${V}/jobs`).set(auth(desk)).send({ ...base, advanceMinor: 10_000 })).status).toBe(403);
    const ok = await api().post(`${V}/jobs`).set(auth(desk)).send({ ...base, parts: [{ productId: part.id, qtyMilli: 1_000 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.parts[0].unitPriceMinor).toBe(45_000);
    expect((await api().patch(`${V}/jobs/${ok.body.id}`).set(auth(desk)).send({ parts: [{ productId: part.id, qtyMilli: 2_000, unitPriceMinor: 40_000 }] })).status).toBe(403);
    // the owner agrees a lower price; the desk may keep it while editing other lines
    expect((await api().patch(`${V}/jobs/${ok.body.id}`).set(auth(o.token)).send({ parts: [{ productId: part.id, qtyMilli: 1_000, unitPriceMinor: 40_000 }] })).status).toBe(200);
    expect((await api().patch(`${V}/jobs/${ok.body.id}`).set(auth(desk)).send({ parts: [{ productId: part.id, qtyMilli: 1_000, unitPriceMinor: 40_000 }], labour: [{ name: 'Gas refill', hoursMilli: 1_000, unitPriceMinor: 10_000 }] })).status).toBe(200);

    // advance of ₹1,000 on a ₹590 bill: the excess is refunded at delivery
    const adv = await api().post(`${V}/jobs/${ok.body.id}/advances`).set(auth(o.token)).send({ amountMinor: 100_000, method: 'cash' });
    expect(adv.status).toBe(201);
    for (const s of ['diagnosed', 'in_progress', 'ready']) await api().post(`${V}/jobs/${ok.body.id}/status`).set(auth(o.token)).send({ status: s });
    const pv = await api().post(`${V}/jobs/${ok.body.id}/deliver`).set(auth(o.token)).send({ preview: true });
    expect(pv.body.totalMinor).toBe(59_000);
    expect(pv.body.excessAdvanceMinor).toBe(41_000);
    await openTill(o.token, o.branchId);
    const inv = await api().post(`${V}/jobs/${ok.body.id}/deliver`).set(auth(o.token)).send({ excessAdvance: 'cash' });
    expect(inv.status).toBe(201);
    expect(inv.body.balanceMinor).toBe(0);
    const j = (await api().get(`${V}/jobs/${ok.body.id}`).set(auth(o.token))).body.job;
    expect(j.advanceRefundedMinor).toBe(41_000);
    expect(await balance(o.token, j.customerId)).toBe(0);
    expect(await tb(o.token)).toBe(true);
  });
});

describe('alterations: advances and cancellation', () => {
  it('takes the advance as a receipt, applies it at delivery and refunds or keeps it on cancellation', async () => {
    const o = await businessOrg();
    const cust = await api().post(`${V}/customers`).set(auth(o.token)).send({ name: 'Meera', phone: '9790023456' });
    const make = (key: string) => api().post(`${V}/alterations`).set(auth(o.token)).set('idempotency-key', key).send({
      branchId: o.branchId, customerId: cust.body.id, kind: 'stitching', dueDate: '2030-01-10', advanceMinor: 30_000, advanceMethod: 'upi',
      items: [{ garment: 'Blouse', work: 'Boat neck', chargeMinor: 75_000 }],
    });
    const a = await make('alt-1');
    expect(a.status).toBe(201);
    expect(a.body.advances[0]).toMatchObject({ amountMinor: 30_000, method: 'upi' });
    expect(await balance(o.token, cust.body.id)).toBe(-30_000);
    expect((await api().post(`${V}/alterations/${a.body.id}/advances`).set(auth(o.token)).set('idempotency-key', 'x1').send({ amountMinor: 20_000, method: 'cash' })).status).toBe(201);
    expect((await api().post(`${V}/alterations/${a.body.id}/advances`).set(auth(o.token)).set('idempotency-key', 'x1').send({ amountMinor: 20_000, method: 'cash' })).body.advanceMinor).toBe(50_000);
    for (const s of ['in_progress', 'ready']) await api().post(`${V}/alterations/${a.body.id}/status`).set(auth(o.token)).send({ status: s });
    const pv = await api().post(`${V}/alterations/${a.body.id}/deliver`).set(auth(o.token)).send({ preview: true });
    expect(pv.body).toMatchObject({ totalMinor: 75_000, applyMinor: 50_000, dueMinor: 25_000 });
    const inv = await api().post(`${V}/alterations/${a.body.id}/deliver`).set(auth(o.token)).send({ payments: [{ method: 'cash', amountMinor: 25_000 }] });
    expect(inv.status).toBe(201);
    expect(inv.body.balanceMinor).toBe(0);
    expect(await balance(o.token, cust.body.id)).toBe(0);

    // cancelled with a refund, then another kept as credit
    const b = await make('alt-2');
    expect((await api().post(`${V}/alterations/${b.body.id}/status`).set(auth(o.token)).send({ status: 'cancelled' })).status).toBe(422);
    const rb = await api().post(`${V}/alterations/${b.body.id}/status`).set(auth(o.token)).send({ status: 'cancelled', note: 'Fabric not available', advance: 'upi' });
    expect(rb.status).toBe(200);
    expect(rb.body.advanceRefundedMinor).toBe(30_000);
    expect(await balance(o.token, cust.body.id)).toBe(0);
    const c = await make('alt-3');
    const kc = await api().post(`${V}/alterations/${c.body.id}/status`).set(auth(o.token)).send({ status: 'cancelled', note: 'Customer will use it later' });
    expect(kc.body.advanceKeptMinor).toBe(30_000);
    expect(await balance(o.token, cust.body.id)).toBe(-30_000);
    // a store manager (who may refund) can refund an advance on cancelling
    const d = await make('alt-4');
    const sm = await addUser(o.token, 'store_manager');
    await api().post(`${V}/registers/open`).set(auth(sm)).send({ branchId: o.branchId, register: 'Counter 2' });
    expect((await api().post(`${V}/alterations/${d.body.id}/status`).set(auth(sm)).send({ status: 'cancelled', note: 'Changed mind', advance: 'cash' })).status).toBe(200);
    expect(await tb(o.token)).toBe(true);
    const other = await businessOrg();
    expect((await api().post(`${V}/alterations/${d.body.id}/advances`).set(auth(other.token)).send({ amountMinor: 100, method: 'cash' })).status).toBe(404);
  });
});
