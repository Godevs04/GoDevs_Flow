import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;
const onHand = async (token: string, id: string) => (await api().get(`/api/v1/products/${id}`).set(auth(token))).body.stock.reduce((a: number, s: { qtyMilli: number }) => a + s.qtyMilli, 0);

async function addUser(ownerToken: string, roleKey: string) {
  const email = `${roleKey}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(ownerToken)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return login(email);
}

async function workshop() {
  const o = await businessOrg();
  const pads = await product(o.token, { name: 'Brake pad set (front)', salePriceMinor: 180_000, purchasePriceMinor: 110_000, taxRate: 2800, priceIncludesTax: false, warrantyMonths: 6 });
  const oil = await product(o.token, { name: 'Engine oil 5W-30 (1 L)', unit: 'ltr', salePriceMinor: 65_000, purchasePriceMinor: 42_000, taxRate: 1800, priceIncludesTax: false });
  await openingStock(o.token, o.warehouseId, [{ productId: pads._id, qtyMilli: 3_000, unitCostMinor: 110_000 }, { productId: oil._id, qtyMilli: 20_000, unitCostMinor: 42_000 }]);
  const v = await api().post('/api/v1/workshop/vehicles').set(auth(o.token)).send({
    registrationNo: 'TN 39 AK 4521', make: 'Maruti Suzuki', model: 'Swift', variant: 'VXi', fuel: 'petrol', year: 2021, vin: 'MA3EWDE1S00123456', engineNo: 'K12MN1234567', odometerKm: 41_200,
    customer: { name: 'Senthil Kumar', phone: '9842211001' },
  });
  expect(v.status).toBe(201);
  return { o, pads, oil, vehicle: v.body };
}

describe('automobile workshop', () => {
  it('runs a vehicle from intake to approved estimate, parts issue, GST invoice and next-service reminder', async () => {
    const { o, pads, oil, vehicle } = await workshop();
    expect(vehicle.registrationNo).toBe('TN39AK4521');
    const dup = await api().post('/api/v1/workshop/vehicles').set(auth(o.token)).send({ registrationNo: 'tn-39-ak-4521', make: 'Hyundai', model: 'i20', customer: { name: 'Someone', phone: '9000000001' } });
    expect(dup.status).toBe(409);

    const tech = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Murugan P', joinDate: '2024-03-01', designation: 'Senior technician', department: 'Workshop', monthlyCtcMinor: 2_600_000 });
    expect(tech.status).toBe(201);

    const low = await api().post('/api/v1/workshop/jobs').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: vehicle._id, odometerKm: 40_000, complaints: ['Brake noise'] });
    expect(low.status).toBe(422);
    const job = await api().post('/api/v1/workshop/jobs').set(auth(o.token)).send({
      branchId: o.branchId, vehicleId: vehicle._id, odometerKm: 45_310, fuelLevel: 'half', complaints: ['Squeal from front brakes', 'Periodic service due'],
      inspection: [{ item: 'Front brake pads', result: 'replace', note: '2 mm left' }, { item: 'Tyres & tread depth', result: 'ok' }], technicianIds: [tech.body._id],
    });
    expect(job.status).toBe(201);
    expect(job.body.estimate.status).toBe('draft');
    expect(job.body.technician).toBe('Murugan P');
    const again = await api().post('/api/v1/workshop/jobs').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: vehicle._id, odometerKm: 45_310, complaints: ['Duplicate'] });
    expect(again.status).toBe(409);
    const id = job.body._id as string;

    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts`).set(auth(o.token)).send({ productId: pads._id, qtyMilli: 1_000 })).status).toBe(201);
    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts`).set(auth(o.token)).send({ productId: oil._id, qtyMilli: 3_500 })).status).toBe(201);
    const lab = await api().patch(`/api/v1/workshop/jobs/${id}`).set(auth(o.token)).send({ labour: [{ name: 'Brake overhaul & periodic service', hoursMilli: 2_500, unitPriceMinor: 60_000, technicianId: tech.body._id, warrantyMonths: 1, warrantyKm: 1_000 }] });
    expect(lab.status).toBe(200);
    expect(lab.body.estimateMinor).toBe(180_000 + Math.round((65_000 * 3_500) / 1000) + 150_000);
    expect(lab.body.labour[0].technician).toBe('Murugan P');

    // work cannot start before the customer approves
    expect((await api().post(`/api/v1/jobs/${id}/status`).set(auth(o.token)).send({ status: 'in_progress' })).status).toBe(409);
    // the generic job-card editor may not bypass the estimate
    expect((await api().patch(`/api/v1/jobs/${id}`).set(auth(o.token)).send({ labour: [] })).status).toBe(409);
    expect((await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'approve', decidedBy: 'Senthil', via: 'phone' })).status).toBe(409);
    const sent = await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'send' });
    expect(sent.status).toBe(200);
    expect(sent.body.status).toBe('diagnosed');

    // a service advisor without approval rights cannot record the approval
    const advisor = await addUser(o.token, 'sales_executive');
    expect((await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(advisor)).send({ action: 'approve', decidedBy: 'Senthil', via: 'phone' })).status).toBe(403);
    expect((await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'approve' })).status).toBe(422);
    const ok = await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'approve', decidedBy: 'Senthil Kumar', via: 'whatsapp' });
    expect(ok.status).toBe(200);
    expect(ok.body.estimate.approvedMinor).toBe(lab.body.estimateMinor);

    // parts are issued only once work starts; availability is checked against stock
    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts/0/issue`).set(auth(o.token))).status).toBe(409);
    expect((await api().post(`/api/v1/jobs/${id}/status`).set(auth(o.token)).send({ status: 'in_progress' })).status).toBe(200);
    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts/0/issue`).set(auth(o.token))).status).toBe(200);
    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts/0/issue`).set(auth(o.token))).status).toBe(409);
    expect((await api().post(`/api/v1/jobs/${id}/status`).set(auth(o.token)).send({ status: 'ready' })).status).toBe(409); // oil not issued
    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts/1/issue`).set(auth(o.token))).status).toBe(200);

    // extra work beyond the approved amount needs approval again
    const extra = await api().post(`/api/v1/workshop/jobs/${id}/parts`).set(auth(o.token)).send({ productId: pads._id, qtyMilli: 5_000 });
    expect(extra.body.estimate.status).toBe('draft');
    expect((await api().post(`/api/v1/workshop/jobs/${id}/parts/2/issue`).set(auth(o.token))).status).toBe(409);
    expect((await api().delete(`/api/v1/workshop/jobs/${id}/parts/2`).set(auth(o.token))).status).toBe(200);
    expect((await api().post(`/api/v1/jobs/${id}/status`).set(auth(o.token)).send({ status: 'ready' })).status).toBe(409);
    await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'send' });
    await api().post(`/api/v1/workshop/jobs/${id}/estimate`).set(auth(o.token)).send({ action: 'approve', decidedBy: 'Senthil Kumar', via: 'phone' });
    await api().patch(`/api/v1/workshop/jobs/${id}`).set(auth(o.token)).send({ nextService: { dueKm: 55_000 } });
    expect((await api().post(`/api/v1/jobs/${id}/status`).set(auth(o.token)).send({ status: 'ready' })).status).toBe(200);

    const quote = await api().get(`/api/v1/workshop/jobs/${id}/quote`).set(auth(o.token));
    expect(quote.status).toBe(200);
    // pads 1800 @28% + oil 2275 @18% + labour 1500 @18%
    expect(quote.body.taxableMinor).toBe(180_000 + 227_500 + 150_000);
    expect(quote.body.taxMinor).toBe(50_400 + 40_950 + 27_000);

    const padsBefore = await onHand(o.token, pads._id);
    const key = `deliver-${id}`;
    const first = await api().post(`/api/v1/jobs/${id}/deliver`).set(auth(o.token)).set('idempotency-key', key).send({ payments: [{ method: 'upi', amountMinor: quote.body.totalMinor }] });
    expect(first.status).toBe(201);
    expect(first.body.totalMinor).toBe(quote.body.totalMinor);
    expect(first.body.notes).toContain('Warranty: Brake pad set (front) 6 mo');
    expect(first.body.notes).toContain('45,310 km');
    const retry = await api().post(`/api/v1/jobs/${id}/deliver`).set(auth(o.token)).set('idempotency-key', key).send({ payments: [{ method: 'upi', amountMinor: quote.body.totalMinor }] });
    expect(retry.status).toBe(201);
    expect(retry.body.number).toBe(first.body.number);
    // the job is delivered, so its invoice cannot be voided from Sales; a return is the way back
    const v = await api().post(`/api/v1/sales/${first.body._id}/void`).set(auth(o.token)).send({ reason: 'Customer disputes the bill' });
    expect(v.status).toBe(409);
    expect(v.body.error?.message ?? v.body.message).toMatch(/job card/);
    const sales = await api().get('/api/v1/sales').set(auth(o.token));
    expect(sales.body.items.filter((s: { number: string }) => s.number === first.body.number)).toHaveLength(1);
    expect(sales.body.items).toHaveLength(1);
    expect(await onHand(o.token, pads._id)).toBe(padsBefore - 1_000);
    expect(await onHand(o.token, oil._id)).toBe(20_000 - 3_500);
    expect(await tb(o.token)).toBe(true);

    const hist = await api().get(`/api/v1/workshop/vehicles/${vehicle._id}`).set(auth(o.token));
    expect(hist.body.vehicle.odometerKm).toBe(45_310);
    expect(hist.body.vehicle.nextServiceKm).toBe(55_000);
    expect(new Date(hist.body.vehicle.nextServiceDate).getTime()).toBeGreaterThan(Date.now() + 150 * 86_400_000);
    expect(hist.body.jobs[0].invoiceNumber).toBe(first.body.number);
    expect(hist.body.warranties.map((w: { item: string }) => w.item)).toEqual(expect.arrayContaining(['Brake pad set (front)', 'Brake overhaul & periodic service']));

    // the due list: by date within the horizon
    expect((await api().get('/api/v1/workshop/reminders?days=30').set(auth(o.token))).body.items).toHaveLength(0);
    expect((await api().get('/api/v1/workshop/reminders?days=365').set(auth(o.token))).body.items[0].registrationNo).toBe('TN39AK4521');
    const call = await api().post(`/api/v1/workshop/vehicles/${vehicle._id}/reminders`).set(auth(o.token)).send({ channel: 'call', outcome: 'call_back', note: 'Asked to call next week' });
    expect(call.status).toBe(201);

    // a warranty replacement on the next visit is billed at zero
    const j2 = await api().post('/api/v1/workshop/jobs').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: vehicle._id, odometerKm: 46_000, complaints: ['Brake squeal again'] });
    expect(j2.status).toBe(201);
    await api().post(`/api/v1/workshop/jobs/${j2.body._id}/parts`).set(auth(o.token)).send({ productId: pads._id, qtyMilli: 1_000, warrantyCovered: true });
    await api().patch(`/api/v1/workshop/jobs/${j2.body._id}`).set(auth(o.token)).send({ labour: [{ name: 'Brake pad refit', hoursMilli: 500, unitPriceMinor: 60_000, warrantyCovered: true }] });
    const detail = await api().get(`/api/v1/workshop/jobs/${j2.body._id}`).set(auth(o.token));
    expect(detail.body.job.estimateMinor).toBe(0);
    expect(detail.body.stock[pads._id]).toBe(2_000);
    for (const action of ['send', 'approve']) await api().post(`/api/v1/workshop/jobs/${j2.body._id}/estimate`).set(auth(o.token)).send({ action, decidedBy: 'Senthil Kumar', via: 'in_person' });
    await api().post(`/api/v1/jobs/${j2.body._id}/status`).set(auth(o.token)).send({ status: 'in_progress' });
    await api().post(`/api/v1/workshop/jobs/${j2.body._id}/parts/0/issue`).set(auth(o.token));
    await api().post(`/api/v1/jobs/${j2.body._id}/status`).set(auth(o.token)).send({ status: 'ready' });
    const inv2 = await api().post(`/api/v1/jobs/${j2.body._id}/deliver`).set(auth(o.token)).send({ payments: [] });
    expect(inv2.status).toBe(201);
    expect(inv2.body.totalMinor).toBe(0);
    expect(inv2.body.lines[0].name).toContain('warranty replacement');
    expect(await tb(o.token)).toBe(true);
  });

  it('refuses to issue more than is free in stock across open jobs', async () => {
    const { o, pads, vehicle } = await workshop();
    const j = await api().post('/api/v1/workshop/jobs').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: vehicle._id, odometerKm: 41_500, complaints: ['Brakes'] });
    await api().post(`/api/v1/workshop/jobs/${j.body._id}/parts`).set(auth(o.token)).send({ productId: pads._id, qtyMilli: 4_000 });
    for (const action of ['send', 'approve']) await api().post(`/api/v1/workshop/jobs/${j.body._id}/estimate`).set(auth(o.token)).send({ action, decidedBy: 'Owner', via: 'phone' });
    await api().post(`/api/v1/jobs/${j.body._id}/status`).set(auth(o.token)).send({ status: 'in_progress' });
    const r = await api().post(`/api/v1/workshop/jobs/${j.body._id}/parts/0/issue`).set(auth(o.token));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('keeps the vehicle register and workshop jobs inside the tenant', async () => {
    const a = await workshop();
    const b = await businessOrg();
    expect((await api().get(`/api/v1/workshop/vehicles/${a.vehicle._id}`).set(auth(b.token))).status).toBe(404);
    expect((await api().get('/api/v1/workshop/vehicles').set(auth(b.token))).body.items).toHaveLength(0);
    const j = await api().post('/api/v1/workshop/jobs').set(auth(b.token)).send({ branchId: b.branchId, vehicleId: a.vehicle._id, odometerKm: 50_000, complaints: ['Not mine'] });
    expect(j.status).toBe(404);
    // the same registration may exist in another organisation
    const same = await api().post('/api/v1/workshop/vehicles').set(auth(b.token)).send({ registrationNo: 'TN39AK4521', make: 'Maruti Suzuki', model: 'Swift', customer: { name: 'Other owner', phone: '9000000002' } });
    expect(same.status).toBe(201);
    const cashier = await addUser(a.o.token, 'cashier');
    expect((await api().get('/api/v1/workshop/vehicles').set(auth(cashier))).status).toBe(403);
  });
});
