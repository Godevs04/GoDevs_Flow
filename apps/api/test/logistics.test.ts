import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;

async function addUser(ownerToken: string, roleKey: string) {
  const email = `${roleKey}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(ownerToken)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return login(email);
}

async function transporter() {
  const o = await businessOrg();
  const set = await api().put('/api/v1/logistics/settings').set(auth(o.token)).send({ freightTaxRate: 500, reverseCharge: false, sac: '996511' });
  expect(set.status).toBe(200);
  const truck = await api().post('/api/v1/logistics/vehicles').set(auth(o.token)).send({ registrationNo: 'TN 30 BE 4410', type: 'truck', make: 'Ashok Leyland', model: '1616', capacityKg: 9_000, odometerKm: 182_000 });
  expect(truck.status).toBe(201);
  const emp = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Raja M', joinDate: '2023-04-01', designation: 'Driver', department: 'Fleet', monthlyCtcMinor: 2_200_000, phone: '9443300112' });
  const driver = await api().post('/api/v1/logistics/drivers').set(auth(o.token)).send({ employeeId: emp.body._id, licenseNo: 'tn30 20110004567', licenseExpiry: '2029-05-31', bataPerDayMinor: 50_000 });
  expect(driver.status).toBe(201);
  expect(driver.body.name).toBe('Raja M');
  const mill = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Salem Sago Traders', phone: '9443011223', gstin: '33AABCS1234K1Z5', creditLimitMinor: 50_000_000, creditDays: 30 });
  const book = (body: Record<string, unknown>) => api().post('/api/v1/logistics/shipments').set(auth(o.token)).send({
    branchId: o.branchId, origin: 'Salem', destination: 'Chennai', packages: 40, packaging: 'bags', description: 'Sago (javvarisi)', weightGrams: 2_000_000, declaredValueMinor: 12_000_000, ...body,
  });
  return { o, truck: truck.body, driver: driver.body, mill: mill.body, book };
}

describe('logistics', () => {
  it('books, dispatches, delivers with POD, posts trip expenses and bills freight', async () => {
    const { o, truck, driver, mill, book } = await transporter();
    const paid = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Wholesale Stores', phone: '9840011223', city: 'Chennai' }, freightTerms: 'paid', freightMinor: 1_800_000, otherChargesMinor: 50_000 });
    expect(paid.status).toBe(201);
    expect(paid.body.number).toMatch(/^LR\//);
    expect(paid.body.billToName).toBe('Salem Sago Traders');
    const toPay = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Madurai Agencies', phone: '9894012345', city: 'Madurai' }, destination: 'Madurai', freightTerms: 'to_pay', freightMinor: 950_000 });
    expect(toPay.body.billToName).toBe('Madurai Agencies');
    const b1 = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Wholesale Stores', phone: '9840011223' }, freightTerms: 'billed', freightMinor: 1_200_000 });
    const b2 = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Wholesale Stores', phone: '9840011223' }, freightTerms: 'billed', freightMinor: 1_300_000 });
    expect(b1.body.billToCustomerId).toBe(mill._id);

    // pick-up needs a trip
    expect((await api().post(`/api/v1/logistics/shipments/${b2.body._id}/status`).set(auth(o.token)).send({ status: 'picked_up' })).status).toBe(409);

    const trip = await api().post('/api/v1/logistics/trips').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: truck._id, driverId: driver._id, origin: 'Salem', destination: 'Chennai', shipmentIds: [paid.body._id, toPay.body._id, b1.body._id] });
    expect(trip.status).toBe(201);
    const tid = trip.body._id as string;
    // a shipment cannot sit on two trips
    const clash = await api().post(`/api/v1/logistics/trips/${tid}/shipments`).set(auth(o.token)).send({ add: [paid.body._id] });
    expect(clash.status).toBe(409);
    expect((await api().post(`/api/v1/logistics/trips/${tid}/shipments`).set(auth(o.token)).send({ add: [b2.body._id] })).status).toBe(200);

    const dispatched = await api().post(`/api/v1/logistics/trips/${tid}/dispatch`).set(auth(o.token)).send({ startOdometerKm: 182_050 });
    expect(dispatched.status).toBe(200);
    expect(dispatched.body.shipments.every((s: { status: string }) => s.status === 'in_transit')).toBe(true);
    expect(dispatched.body.vehicle.status).toBe('on_trip');

    const noPod = await api().post(`/api/v1/logistics/shipments/${paid.body._id}/status`).set(auth(o.token)).send({ status: 'delivered' });
    expect(noPod.status).toBe(422);
    const future = await api().post(`/api/v1/logistics/shipments/${paid.body._id}/status`).set(auth(o.token)).send({ status: 'delivered', pod: { receiverName: 'K. Ramesh', at: new Date(Date.now() + 86_400_000).toISOString() } });
    expect(future.status).toBe(422);
    for (const s of [paid, b1, b2]) {
      const d = await api().post(`/api/v1/logistics/shipments/${s.body._id}/status`).set(auth(o.token)).send({ status: 'delivered', pod: { receiverName: 'K. Ramesh', receiverPhone: '9840011223', remarks: 'Received in good condition', packagesReceived: 40 } });
      expect(d.status).toBe(200);
      expect(d.body.pod.receiverName).toBe('K. Ramesh');
    }
    expect((await api().post(`/api/v1/logistics/shipments/${paid.body._id}/status`).set(auth(o.token)).send({ status: 'failed', note: 'x' })).status).toBe(409);
    expect((await api().post(`/api/v1/logistics/trips/${tid}/complete`).set(auth(o.token)).send({ endOdometerKm: 182_800 })).status).toBe(409); // to-pay still in transit
    expect((await api().post(`/api/v1/logistics/shipments/${toPay.body._id}/status`).set(auth(o.token)).send({ status: 'failed' })).status).toBe(422);
    expect((await api().post(`/api/v1/logistics/shipments/${toPay.body._id}/status`).set(auth(o.token)).send({ status: 'failed', note: 'Consignee shop closed' })).status).toBe(200);
    const reattempt = await api().post(`/api/v1/logistics/shipments/${toPay.body._id}/status`).set(auth(o.token)).send({ status: 'booked', note: 'Re-attempt on next trip' });
    expect(reattempt.body.tripId).toBeUndefined();

    // trip expenses: posted as expenses to the ledger, idempotent
    const key = 'fuel-1';
    const fuel = await api().post(`/api/v1/logistics/trips/${tid}/expenses`).set(auth(o.token)).set('idempotency-key', key).send({ type: 'fuel', amountMinor: 1_150_000, method: 'cash', payee: 'IOCL Omalur' });
    expect(fuel.status).toBe(201);
    const fuelAgain = await api().post(`/api/v1/logistics/trips/${tid}/expenses`).set(auth(o.token)).set('idempotency-key', key).send({ type: 'fuel', amountMinor: 1_150_000, method: 'cash', payee: 'IOCL Omalur' });
    expect(fuelAgain.body._id).toBe(fuel.body._id);
    await api().post(`/api/v1/logistics/trips/${tid}/expenses`).set(auth(o.token)).send({ type: 'toll', amountMinor: 128_000, method: 'upi' });
    await api().post(`/api/v1/logistics/trips/${tid}/expenses`).set(auth(o.token)).send({ type: 'bata', amountMinor: 100_000, method: 'cash' });
    const exps = await api().get('/api/v1/expenses').set(auth(o.token));
    expect(exps.body.items).toHaveLength(3);
    expect(exps.body.totalMinor).toBe(1_378_000);

    const done = await api().post(`/api/v1/logistics/trips/${tid}/complete`).set(auth(o.token)).send({ endOdometerKm: 182_390 });
    expect(done.status).toBe(200);
    expect(done.body.totals.km).toBe(340);
    expect(done.body.totals.freightMinor).toBe(1_850_000 + 1_200_000 + 1_300_000);
    expect(done.body.totals.profitMinor).toBe(1_850_000 + 1_200_000 + 1_300_000 - 1_378_000);
    expect(done.body.vehicle.status).toBe('available');
    expect(done.body.vehicle.odometerKm).toBe(182_390);

    // single invoice to the consignor (paid), idempotent, never billed twice
    const pv = await api().post(`/api/v1/logistics/shipments/${paid.body._id}/invoice`).set(auth(o.token)).send({ preview: true });
    expect(pv.body.taxableMinor).toBe(1_850_000);
    expect(pv.body.taxMinor).toBe(92_500);
    const ik = 'freight-paid-1';
    const inv = await api().post(`/api/v1/logistics/shipments/${paid.body._id}/invoice`).set(auth(o.token)).set('idempotency-key', ik).send({ payments: [{ method: 'bank', amountMinor: pv.body.totalMinor, reference: 'NEFT 4471' }] });
    expect(inv.status).toBe(201);
    expect(inv.body.customer.name).toBe('Salem Sago Traders');
    expect(inv.body.lines[0].hsn).toBe('996511');
    const invRetry = await api().post(`/api/v1/logistics/shipments/${paid.body._id}/invoice`).set(auth(o.token)).set('idempotency-key', ik).send({ payments: [{ method: 'bank', amountMinor: pv.body.totalMinor }] });
    expect(invRetry.body.number).toBe(inv.body.number);
    expect((await api().post(`/api/v1/logistics/shipments/${paid.body._id}/invoice`).set(auth(o.token)).send({ payments: [] })).status).toBe(409);

    // consolidated bill of the account's billed consignments, on credit
    const unbilled = await api().get('/api/v1/logistics/billing/unbilled').set(auth(o.token));
    expect(unbilled.body.items.find((r: { customerId: string }) => r.customerId === mill._id).shipments).toBe(2);
    const wrong = await api().post('/api/v1/logistics/billing/consolidated').set(auth(o.token)).send({ customerId: mill._id, shipmentIds: [b1.body._id, toPay.body._id] });
    expect(wrong.status).toBe(422);
    const cons = await api().post('/api/v1/logistics/billing/consolidated').set(auth(o.token)).set('idempotency-key', 'cons-1').send({ customerId: mill._id, shipmentIds: [b1.body._id, b2.body._id] });
    expect(cons.status).toBe(201);
    expect(cons.body.lines).toHaveLength(2);
    expect(cons.body.taxableMinor).toBe(2_500_000);
    expect(cons.body.cgstMinor + cons.body.sgstMinor).toBe(125_000);
    expect(cons.body.balanceMinor).toBe(cons.body.totalMinor);
    const cust = await api().get(`/api/v1/customers/${mill._id}`).set(auth(o.token));
    expect(cust.body.customer?.balanceMinor ?? cust.body.balanceMinor).toBe(cons.body.totalMinor);
    expect(await tb(o.token)).toBe(true);

    // reports
    const rep = await api().get('/api/v1/logistics/reports').set(auth(o.token));
    expect(rep.status).toBe(200);
    const row = rep.body.trips.find((t: { number: string }) => t.number === trip.body.number);
    expect(row.expenseMinor).toBe(1_378_000);
    expect(row.expenseByType.fuel).toBe(1_150_000);
    expect(rep.body.byStatus.find((s: { status: string }) => s.status === 'delivered').shipments).toBe(3);
    expect(rep.body.vehicles[0].trips).toBe(1);

    // a voided expense drops out of trip profit
    await api().post(`/api/v1/expenses/${fuel.body._id}/void`).set(auth(o.token));
    const after = await api().get(`/api/v1/logistics/trips/${tid}`).set(auth(o.token));
    expect(after.body.totals.expenseMinor).toBe(228_000);
    expect(await tb(o.token)).toBe(true);
  });

  it('bills under reverse charge only with the business\'s own note, at zero GST', async () => {
    const { o, mill, book } = await transporter();
    expect((await api().put('/api/v1/logistics/settings').set(auth(o.token)).send({ freightTaxRate: 500, reverseCharge: true, sac: '996511' })).status).toBe(422);
    expect((await api().put('/api/v1/logistics/settings').set(auth(o.token)).send({ freightTaxRate: 500, reverseCharge: true, sac: '996511', invoiceNote: 'GST payable by the recipient on reverse charge' })).status).toBe(200);
    const s = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Erode Textiles', phone: '9865012345' }, freightTerms: 'paid', freightMinor: 600_000 });
    const inv = await api().post(`/api/v1/logistics/shipments/${s.body._id}/invoice`).set(auth(o.token)).send({ payments: [{ method: 'cash', amountMinor: 600_000 }] });
    expect(inv.status).toBe(201);
    expect(inv.body.taxMinor).toBe(0);
    expect(inv.body.notes).toContain('reverse charge');
    expect(await tb(o.token)).toBe(true);
  });

  it('enforces permissions, transitions and tenant isolation', async () => {
    const { o, mill, book, truck, driver } = await transporter();
    // a partial update changes only what was sent (no schema defaults leak in)
    const maint = await api().patch(`/api/v1/logistics/vehicles/${truck._id}`).set(auth(o.token)).send({ status: 'maintenance' });
    expect(maint.body).toMatchObject({ status: 'maintenance', capacityKg: 9_000, type: 'truck', make: 'Ashok Leyland' });
    await api().patch(`/api/v1/logistics/vehicles/${truck._id}`).set(auth(o.token)).send({ status: 'available' });
    expect((await api().patch(`/api/v1/logistics/drivers/${driver._id}`).set(auth(o.token)).send({ phone: '9443300199' })).body.bataPerDayMinor).toBe(50_000);
    const s = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Hosur Auto Parts', phone: '9442012345' }, freightTerms: 'to_pay', freightMinor: 400_000 });
    const edited = await api().patch(`/api/v1/logistics/shipments/${s.body._id}`).set(auth(o.token)).send({ freightMinor: 420_000 });
    expect(edited.body).toMatchObject({ freightMinor: 420_000, declaredValueMinor: 12_000_000 });
    const cashier = await addUser(o.token, 'cashier');
    expect((await api().post('/api/v1/logistics/shipments').set(auth(cashier)).send({})).status).toBe(403);
    expect((await api().get('/api/v1/logistics/shipments').set(auth(cashier))).status).toBe(403);
    const exec = await addUser(o.token, 'sales_executive');
    expect((await api().post(`/api/v1/logistics/shipments/${s.body._id}/status`).set(auth(exec)).send({ status: 'cancelled' })).status).toBe(403);
    expect((await api().post(`/api/v1/logistics/shipments/${s.body._id}/status`).set(auth(o.token)).send({ status: 'delivered', pod: { receiverName: 'X Y' } })).status).toBe(409);
    expect((await api().post(`/api/v1/logistics/trips`).set(auth(o.token)).send({ branchId: o.branchId, vehicleId: truck._id, driverId: driver._id, origin: 'Salem', destination: 'Hosur' })).status).toBe(201);
    const empty = (await api().get('/api/v1/logistics/trips').set(auth(o.token))).body.items[0];
    expect((await api().post(`/api/v1/logistics/trips/${empty._id}/dispatch`).set(auth(o.token)).send({})).status).toBe(422);
    expect((await api().post(`/api/v1/logistics/shipments/${s.body._id}/status`).set(auth(o.token)).send({ status: 'cancelled', note: 'Customer withdrew' })).status).toBe(200);
    expect((await api().post(`/api/v1/logistics/shipments/${s.body._id}/invoice`).set(auth(o.token)).send({ payments: [] })).status).toBe(409);

    const other = await businessOrg();
    expect((await api().get(`/api/v1/logistics/shipments/${s.body._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get(`/api/v1/logistics/trips/${empty._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get('/api/v1/logistics/vehicles').set(auth(other.token))).body.items).toHaveLength(0);
    const sameReg = await api().post('/api/v1/logistics/vehicles').set(auth(other.token)).send({ registrationNo: 'TN30BE4410', capacityKg: 9000 });
    expect(sameReg.status).toBe(201);
  });
});

describe('logistics: dispatch checks, driver bata, branches and the lorry receipt', () => {
  const day = (n: number) => {
    const d = new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  it('refuses dispatch on expired documents or overload unless a permitted user overrides with a reason', async () => {
    const { o, truck, driver, mill, book } = await transporter();
    // insurance lapsed yesterday
    expect((await api().patch(`/api/v1/logistics/vehicles/${truck._id}`).set(auth(o.token)).send({ insuranceExpiry: day(-1), fitnessExpiry: day(200), permitExpiry: day(200) })).status).toBe(200);
    const s1 = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Stores', phone: '9840011223' }, freightTerms: 'billed', freightMinor: 1_000_000, weightGrams: 6_000_000 });
    const s2 = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Stores', phone: '9840011223' }, freightTerms: 'billed', freightMinor: 1_000_000, weightGrams: 4_000_000 });
    const trip = await api().post('/api/v1/logistics/trips').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: truck._id, driverId: driver._id, origin: 'Salem', destination: 'Chennai', shipmentIds: [s1.body._id, s2.body._id] });
    expect(trip.status).toBe(201);
    const tid = trip.body._id as string;
    const view = await api().get(`/api/v1/logistics/trips/${tid}`).set(auth(o.token));
    expect(view.body.checks).toHaveLength(2); // insurance + 10,000 kg on a 9,000 kg truck

    const refused = await api().post(`/api/v1/logistics/trips/${tid}/dispatch`).set(auth(o.token)).send({});
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('Insurance of TN30BE4410 expired');
    expect(refused.body.error.message).toContain('capacity');
    expect(refused.body.error.details.canOverride).toBe(true);

    // a dispatcher without the override permission cannot force it
    const role = await api().post('/api/v1/roles').set(auth(o.token)).send({ name: 'Dispatcher', permissions: ['logistics.trip.view', 'logistics.trip.edit', 'logistics.shipment.view'] });
    expect(role.status).toBe(201);
    const email = `disp-${Date.now()}@example.test`;
    await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'Dispatcher', email, password: PASSWORD, roleIds: [role.body._id], branchAccess: { all: true, branchIds: [] } });
    const disp = await login(email);
    expect((await api().post(`/api/v1/logistics/trips/${tid}/dispatch`).set(auth(disp)).send({ override: { reason: 'Customer needs it today' } })).status).toBe(403);
    expect((await api().post(`/api/v1/logistics/trips/${tid}/dispatch`).set(auth(o.token)).send({ override: { reason: 'ok' } })).status).toBe(422);

    // a branch manager may override; the reason is kept on the trip and in the audit log
    const bm = await addUser(o.token, 'branch_manager');
    const ok = await api().post(`/api/v1/logistics/trips/${tid}/dispatch`).set(auth(bm)).send({ override: { reason: 'Insurance renewed today, policy copy in cab' } });
    expect(ok.status).toBe(200);
    expect(ok.body.trip.dispatchOverride.reason).toBe('Insurance renewed today, policy copy in cab');
    expect(ok.body.trip.dispatchOverride.issues).toHaveLength(2);
    const logs = await api().get('/api/v1/audit-logs?q=despite').set(auth(o.token));
    if (logs.status === 200) expect(JSON.stringify(logs.body)).toContain('trip.dispatch_override');
  });

  it('refuses a driver whose licence expires before the trip date', async () => {
    const { o, truck, driver, mill, book } = await transporter();
    await api().patch(`/api/v1/logistics/drivers/${driver._id}`).set(auth(o.token)).send({ licenseExpiry: day(2) });
    const s = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Stores', phone: '9840011223' }, freightTerms: 'billed', freightMinor: 500_000 });
    const trip = await api().post('/api/v1/logistics/trips').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: truck._id, driverId: driver._id, origin: 'Salem', destination: 'Chennai', plannedStart: day(5), shipmentIds: [s.body._id] });
    expect(trip.status).toBe(201);
    const r = await api().post(`/api/v1/logistics/trips/${trip.body._id}/dispatch`).set(auth(o.token)).send({});
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain('Driving licence of Raja M expires');
    // with a valid licence the same trip leaves
    await api().patch(`/api/v1/logistics/drivers/${driver._id}`).set(auth(o.token)).send({ licenseExpiry: day(400) });
    expect((await api().post(`/api/v1/logistics/trips/${trip.body._id}/dispatch`).set(auth(o.token)).send({})).status).toBe(200);
  });

  it('posts the driver bata for the days on the road when the trip closes', async () => {
    const { o, truck, driver, mill, book } = await transporter();
    const s = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Stores', phone: '9840011223' }, freightTerms: 'billed', freightMinor: 1_500_000 });
    const trip = await api().post('/api/v1/logistics/trips').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: truck._id, driverId: driver._id, origin: 'Salem', destination: 'Chennai', shipmentIds: [s.body._id] });
    const tid = trip.body._id as string;
    expect((await api().post(`/api/v1/logistics/trips/${tid}/dispatch`).set(auth(o.token)).send({ startOdometerKm: 182_050 })).status).toBe(200);
    // started three days ago (two nights and a bit on the road → 3 days)
    const { Trip } = await import('../src/models/logistics');
    const { runWithTenant } = await import('../src/lib/tenant-context');
    const mongoose = (await import('mongoose')).default;
    await runWithTenant({ organizationId: new mongoose.Types.ObjectId(o.orgId) }, () => Trip.updateOne({ _id: tid }, { $set: { startedAt: new Date(Date.now() - 2.5 * 86_400_000) } }));
    expect((await api().post(`/api/v1/logistics/shipments/${s.body._id}/status`).set(auth(o.token)).send({ status: 'delivered', pod: { receiverName: 'Store keeper', packagesReceived: 40 } })).status).toBe(200);
    // ₹300 paid on the way is deducted
    await api().post(`/api/v1/logistics/trips/${tid}/expenses`).set(auth(o.token)).send({ type: 'bata', amountMinor: 30_000, method: 'cash' });
    const done = await api().post(`/api/v1/logistics/trips/${tid}/complete`).set(auth(o.token)).send({ endOdometerKm: 182_400, bataMethod: 'upi' });
    expect(done.status).toBe(200);
    expect(done.body.trip.bata).toMatchObject({ days: 3, ratePerDayMinor: 50_000, amountMinor: 120_000 });
    const bata = done.body.trip.expenses.filter((e: { type: string }) => e.type === 'bata');
    expect(bata.map((e: { amountMinor: number }) => e.amountMinor).sort()).toEqual([120_000, 30_000]);
    expect(await tb(o.token)).toBe(true);
  });

  it('keeps fleet, drivers, trips and utilisation to the user\'s branch and prints the lorry receipt', async () => {
    const { o, truck, driver, mill, book } = await transporter();
    const north = await api().post('/api/v1/branches').set(auth(o.token)).send({ name: 'Coimbatore', code: 'CBE' });
    expect(north.status).toBe(201);
    const cbeTruck = await api().post('/api/v1/logistics/vehicles').set(auth(o.token)).send({ registrationNo: 'TN 37 AA 1001', capacityKg: 5_000, branchId: north.body._id });
    expect(cbeTruck.status).toBe(201);
    await api().patch(`/api/v1/logistics/vehicles/${truck._id}`).set(auth(o.token)).send({ branchId: o.branchId });

    // a branch user of Coimbatore sees only Coimbatore's truck (and fleet without a branch)
    const email = `cbe-${Date.now()}@example.test`;
    await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'CBE Manager', email, password: PASSWORD, roleIds: [await roleId(o.token, 'branch_manager')], branchAccess: { all: false, branchIds: [north.body._id] } });
    const cbe = await login(email);
    const list = await api().get('/api/v1/logistics/vehicles').set(auth(cbe));
    expect(list.body.items.map((v: { registrationNo: string }) => v.registrationNo)).toEqual(['TN37AA1001']);
    expect((await api().patch(`/api/v1/logistics/vehicles/${truck._id}`).set(auth(cbe)).send({ notes: 'x' })).status).toBe(404);
    expect((await api().get('/api/v1/logistics/drivers').set(auth(cbe))).body.items.map((d: { name: string }) => d.name)).toContain('Raja M'); // no branch: shared
    const util = await api().get('/api/v1/logistics/reports').set(auth(cbe));
    expect(JSON.stringify(util.body)).not.toContain('TN30BE4410');
    // a trip at the head office cannot take Coimbatore's truck
    const s = await book({ consignor: { customerId: mill._id }, consignee: { name: 'Chennai Stores', phone: '9840011223', city: 'Chennai' }, freightTerms: 'paid', freightMinor: 1_800_000, ewayBillNo: '331000123456' });
    expect((await api().post('/api/v1/logistics/trips').set(auth(o.token)).send({ branchId: o.branchId, vehicleId: cbeTruck.body._id, driverId: driver._id, origin: 'Salem', destination: 'Chennai', shipmentIds: [s.body._id] })).status).toBe(422);

    // lorry receipt
    const lr = await api().get(`/api/v1/logistics/shipments/${s.body._id}/print`).set(auth(o.token));
    expect(lr.status).toBe(200);
    expect(lr.body.shipment.number).toMatch(/^LR\//);
    expect(lr.body.shipment.consignor.name).toBe('Salem Sago Traders');
    expect(lr.body.tax).toMatchObject({ sac: '996511', freightTaxRate: 500 });
    expect(lr.body.seller.name).toBeTruthy();
    expect((await api().get(`/api/v1/logistics/shipments/${s.body._id}/print`).set(auth(cbe))).status).toBe(404);
    const other = await businessOrg();
    expect((await api().get(`/api/v1/logistics/shipments/${s.body._id}/print`).set(auth(other.token))).status).toBe(404);
  });
});
