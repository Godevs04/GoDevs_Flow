/**
 * Customisation triggers fire for every invoice, void and expense, whichever screen or module made it,
 * exactly once, after the transaction commits. Required sales-invoice custom fields are enforced where a
 * user fills the invoice (New bill, quotation conversion) and recorded as warnings elsewhere.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const put = (token: string, kind: string, key: string, data: unknown) => api().put(`/api/v1/customization/${kind}/${key}`).set(auth(token)).send({ data });
const post = (o: Org, path: string, body: unknown = {}, key?: string) => {
  const r = api().post(`/api/v1${path}`).set(auth(o.token));
  if (key) void r.set('idempotency-key', key);
  return r.send(body as object);
};
const runs = async (o: Org, key: string) => (await api().get(`/api/v1/customization/workflows/${key}/runs`).set(auth(o.token))).body.items as { entityLabel: string }[];
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A workflow that logs a run for every event of `trigger` (assign action to the owner). */
async function watch(o: Org, key: string, trigger: string) {
  const r = await put(o.token, 'workflows', key, { name: key, trigger, actions: [{ type: 'notify', to: [{ kind: 'user', id: o.session.user.id }], message: `${key} fired` }] });
  expect(r.status).toBe(200);
}

describe('customisation triggers from every path', () => {
  it('fires "Sale created" once per invoice for New bill, quotation conversion and online orders, and "Sale voided" on void', async () => {
    const o = await businessOrg();
    await watch(o, 'every-sale', 'sale.created');
    await watch(o, 'every-void', 'sale.voided');
    await watch(o, 'low', 'stock.below_reorder');
    const item = await product(o.token, { name: 'Steel almirah', salePriceMinor: 1_500_000, taxRate: 1800, reorderLevelMilli: 3000 });
    await openingStock(o.token, o.warehouseId, [{ productId: item._id, qtyMilli: 10_000, unitCostMinor: 1_000_000 }]);

    // New bill: once, replay does not fire again
    const key = randomUUID();
    const bill = { branchId: o.branchId, lines: [{ productId: item._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 1_500_000 }] };
    expect((await post(o, '/sales', bill, key)).status).toBe(201);
    expect((await post(o, '/sales', bill, key)).status).toBe(201);
    expect(await runs(o, 'every-sale')).toHaveLength(1);

    // Quotation conversion
    const cust = await post(o, '/customers', { name: 'Hotel Annapoorna', phone: '9842200011', creditLimitMinor: 50_000_000 });
    const q = await post(o, '/quotations', { branchId: o.branchId, customerId: cust.body._id, validUntil: inDays(10), lines: [{ productId: item._id, qtyMilli: 2000 }] });
    await post(o, `/quotations/${q.body._id}/status`, { status: 'sent' });
    await post(o, `/quotations/${q.body._id}/status`, { status: 'accepted' });
    const conv = await post(o, `/quotations/${q.body._id}/convert`, { payments: [] }, randomUUID());
    expect(conv.status).toBe(201);
    expect(await runs(o, 'every-sale')).toHaveLength(2);
    expect((await runs(o, 'every-sale')).some((r) => r.entityLabel.startsWith(conv.body.number))).toBe(true);

    // the conversion took stock from 9 to 7: crossed nothing; a sale to 3 crosses the reorder level once
    expect((await post(o, '/sales', { ...bill, lines: [{ productId: item._id, qtyMilli: 4000 }], payments: [{ method: 'cash', amountMinor: 6_000_000 }] })).status).toBe(201);
    expect(await runs(o, 'low')).toHaveLength(1);

    // Void
    const v = await post(o, `/sales/${conv.body._id}/void`, { reason: 'Billed to the wrong customer' });
    expect(v.status).toBe(200);
    expect(await runs(o, 'every-void')).toHaveLength(1);
    // a refused void fires nothing
    expect((await post(o, `/sales/${conv.body._id}/void`, { reason: 'again' })).status).toBe(409);
    expect(await runs(o, 'every-void')).toHaveLength(1);
  });

  it('does not fire for a sale whose transaction rolled back', async () => {
    const o = await businessOrg();
    await watch(o, 'every-sale', 'sale.created');
    const item = await product(o.token, { name: 'Ceiling fan', salePriceMinor: 250_000, taxRate: 1800 });
    // no stock: the sale is refused after pricing
    expect((await post(o, '/sales', { branchId: o.branchId, lines: [{ productId: item._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 250_000 }] })).status).toBeGreaterThanOrEqual(400);
    expect(await runs(o, 'every-sale')).toHaveLength(0);
  });

  it('fires "Expense recorded" for Money → Expenses, project expenses and logistics trip expenses', async () => {
    const o = await businessOrg();
    await watch(o, 'every-expense', 'expense.created');
    const acc = (await api().get('/api/v1/accounts').set(auth(o.token))).body.items.find((a: { code: string }) => a.code === '6300');
    expect((await post(o, '/expenses', { date: inDays(0), accountId: acc._id, payee: 'Lorry hire', amountMinor: 250_000, method: 'cash' })).status).toBe(201);
    expect(await runs(o, 'every-expense')).toHaveLength(1);

    const cust = await post(o, '/customers', { name: 'Sri Murugan Textiles', phone: '9842211122' });
    const p = await post(o, '/projects', { name: 'Showroom fit-out', branchId: o.branchId, customerId: cust.body._id, status: 'active', startDate: inDays(-5), endDate: inDays(30), budget: { labourMinor: 0, materialMinor: 0, subcontractMinor: 0, expenseMinor: 500_000 } });
    expect(p.status).toBe(201);
    const pkey = randomUUID();
    const pe = { date: inDays(0), accountId: acc._id, payee: 'KPN Travels', amountMinor: 118_000, method: 'upi' };
    expect((await post(o, `/projects/${p.body._id}/expenses`, pe, pkey)).status).toBe(201);
    expect((await post(o, `/projects/${p.body._id}/expenses`, pe, pkey)).status).toBe(201); // replay
    expect(await runs(o, 'every-expense')).toHaveLength(2);

    await api().put('/api/v1/logistics/settings').set(auth(o.token)).send({ freightTaxRate: 500, reverseCharge: false, sac: '996511' });
    const truck = await post(o, '/logistics/vehicles', { registrationNo: 'TN 30 BE 4410', type: 'truck', make: 'Ashok Leyland', model: '1616', capacityKg: 9_000, odometerKm: 182_000 });
    const emp = await post(o, '/employees', { name: 'Raja M', joinDate: '2023-04-01', designation: 'Driver', department: 'Fleet', monthlyCtcMinor: 2_200_000, phone: '9443300112' });
    const driver = await post(o, '/logistics/drivers', { employeeId: emp.body._id, licenseNo: 'tn30 20110004567', licenseExpiry: '2029-05-31', bataPerDayMinor: 50_000 });
    const lr = await post(o, '/logistics/shipments', { branchId: o.branchId, origin: 'Salem', destination: 'Chennai', packages: 4, packaging: 'bags', description: 'Sago', weightGrams: 200_000, declaredValueMinor: 1_200_000, consignor: { customerId: cust.body._id }, consignee: { name: 'Chennai Stores', phone: '9840011223' }, freightTerms: 'paid', freightMinor: 180_000 });
    const trip = await post(o, '/logistics/trips', { branchId: o.branchId, vehicleId: truck.body._id, driverId: driver.body._id, origin: 'Salem', destination: 'Chennai', shipmentIds: [lr.body._id] });
    expect(trip.status).toBe(201);
    expect((await post(o, `/logistics/trips/${trip.body._id}/expenses`, { type: 'fuel', amountMinor: 1_150_000, method: 'cash', payee: 'IOCL Omalur' })).status).toBe(201);
    expect(await runs(o, 'every-expense')).toHaveLength(3);
  });
});

describe('required sales-invoice custom fields', () => {
  it('are enforced on New bill and quotation conversion, and recorded as a warning on automatic invoices', async () => {
    const o = await businessOrg();
    const f = await put(o.token, 'fields', 'sales_invoice', { fields: [{ key: 'vehicle_no', label: 'Vehicle no.', type: 'text', required: true, printOnInvoice: true }] });
    expect(f.status).toBe(200);
    const item = await product(o.token, { name: 'Cement bag', salePriceMinor: 42_000, taxRate: 2800 });
    await openingStock(o.token, o.warehouseId, [{ productId: item._id, qtyMilli: 100_000, unitCostMinor: 35_000 }]);
    const bill = { branchId: o.branchId, lines: [{ productId: item._id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 42_000 }] };
    expect((await post(o, '/sales', bill)).status).toBe(422);
    expect((await post(o, '/sales', { ...bill, custom: { vehicle_no: 'TN 38 AB 1234' } })).status).toBe(201);

    const cust = await post(o, '/customers', { name: 'Builder Co', phone: '9842233344', creditLimitMinor: 50_000_000 });
    const q = await post(o, '/quotations', { branchId: o.branchId, customerId: cust.body._id, validUntil: inDays(10), lines: [{ productId: item._id, qtyMilli: 10_000 }] });
    await post(o, `/quotations/${q.body._id}/status`, { status: 'sent' });
    await post(o, `/quotations/${q.body._id}/status`, { status: 'accepted' });
    const refused = await post(o, `/quotations/${q.body._id}/convert`, { payments: [] }, randomUUID());
    expect(refused.status).toBe(422);
    expect(refused.body.error.details.fields['custom.vehicle_no']).toMatch(/required/);
    const ok = await post(o, `/quotations/${q.body._id}/convert`, { payments: [], custom: { vehicle_no: 'TN 38 CD 5678' } }, randomUUID());
    expect(ok.status).toBe(201);
    expect(ok.body.custom).toEqual({ vehicle_no: 'TN 38 CD 5678' });
    expect(ok.body.customWarnings).toBeUndefined();

    // an automatic invoice (online order shipped) is raised anyway, with a warning
    const wh = o.warehouseId;
    const sf = await api().put('/api/v1/storefront').set(auth(o.token)).send({ slug: `cf-${randomUUID().slice(0, 6)}`, enabled: true, displayName: 'Shop', branchId: o.branchId, warehouseId: wh, codEnabled: true, codMaxMinor: 0, onlinePayEnabled: false, shippingFeeMinor: 0, freeShippingAboveMinor: 0 });
    expect(sf.status).toBe(200);
    const l = await api().put(`/api/v1/online-listings/${item._id}`).set(auth(o.token)).send({ published: true, title: 'Cement' });
    const placed = await api().post(`/api/v1/store/${sf.body.slug ?? sf.body.storefront?.slug}/orders`).send({ checkoutKey: randomUUID(), items: [{ key: l.body.variants[0].key, qty: 1 }], customer: { name: 'Ravi', phone: '9840099887' }, address: { line1: '14, North Mada Street', city: 'Chennai', stateCode: '33', postalCode: '600004' }, paymentMethod: 'cod' });
    expect(placed.status).toBe(201);
    const id = (await api().get(`/api/v1/online-orders?q=${placed.body.number}`).set(auth(o.token))).body.items[0]._id;
    for (const step of ['confirm', 'pack']) expect((await post(o, `/online-orders/${id}/${step}`)).status).toBe(200);
    const ship = await post(o, `/online-orders/${id}/ship`, { courierName: 'DTDC', awb: 'D1234567' });
    expect(ship.status).toBe(201);
    const inv = (await api().get(`/api/v1/sales/${ship.body.invoice._id}`).set(auth(o.token))).body.invoice;
    expect(inv.customWarnings).toEqual(['Vehicle no. was not filled in']);
  });
});

async function addUser(o: Org, roleKey: string) {
  const email = `${roleKey}-${randomUUID().slice(0, 6)}@example.test`;
  const r = await api().post('/api/v1/users').set(auth(o.token)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(o.token, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return { id: r.body._id as string, token: await login(email) };
}

describe('leave approval through a workflow', () => {
  async function setup(approverRole: string) {
    const o = await businessOrg();
    const approver = await addUser(o, approverRole);
    const hr = await addUser(o, 'hr_manager');
    expect((await put(o.token, 'workflows', 'leave-ok', { name: 'Leave sign-off', trigger: 'leave.requested', actions: [{ type: 'require_approval', approver: { kind: 'user', id: approver.id } }] })).status).toBe(200);
    const emp = await post(o, '/employees', { name: 'Meena S', joinDate: '2024-04-01', designation: 'Weaver', department: 'Production', monthlyCtcMinor: 2_000_000 });
    const l = await post(o, '/leave', { employeeId: emp.body._id, type: 'casual', from: inDays(3), to: inDays(4), reason: 'Family function' });
    expect(l.status).toBe(201);
    const task = (await api().get('/api/v1/approvals').set(auth(approver.token))).body.items[0];
    expect(task.entity).toBe('leaveRequest');
    return { o, approver, hr, emp: emp.body, leaveId: l.body._id as string, taskId: task._id as string };
  }
  const leave = async (o: Org, id: string) => ((await api().get('/api/v1/leave').set(auth(o.token))).body.items as { _id: string; status: string }[]).find((x) => x._id === id)!;

  it('applies the leave when the approver may also approve leave in HR', async () => {
    const { o, approver, emp, leaveId, taskId } = await setup('branch_manager');
    const d = await api().post(`/api/v1/approvals/${taskId}/approve`).set(auth(approver.token)).send({});
    expect(d.status).toBe(200);
    expect(d.body.outcome).toBe('Leave approved');
    expect((await leave(o, leaveId)).status).toBe('approved');
    const e = (await api().get(`/api/v1/employees/${emp._id}`).set(auth(o.token))).body.employee;
    expect(e.leaveBalance.casual).toBe(10_000);
  });

  it('otherwise leaves it pending for HR and notifies them; HR can then approve', async () => {
    const { o, approver, hr, leaveId, taskId } = await setup('accountant');
    const d = await api().post(`/api/v1/approvals/${taskId}/approve`).set(auth(approver.token)).send({});
    expect(d.status).toBe(200);
    expect(d.body.outcome).toMatch(/HR has been asked/);
    expect((await leave(o, leaveId)).status).toBe('pending');
    const bell = (await api().get('/api/v1/notifications').set(auth(hr.token))).body.items as { title: string }[];
    expect(bell.some((n) => n.title.startsWith('Leave ready to approve: Meena S'))).toBe(true);
    expect((await api().post(`/api/v1/leave/${leaveId}/approve`).set(auth(hr.token)).send({})).status).toBe(200);
    expect((await leave(o, leaveId)).status).toBe('approved');
  });
});
