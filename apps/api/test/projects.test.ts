import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced as boolean;
const qtyAt = async (token: string, productId: string, warehouseId: string) =>
  ((await api().get(`/api/v1/products/${productId}`).set(auth(token))).body.stock as { warehouseId: string; qtyMilli: number }[]).filter((s) => s.warehouseId === warehouseId).reduce((a, s) => a + s.qtyMilli, 0);
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function addUser(ownerToken: string, roleKey: string) {
  const email = `${roleKey}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(ownerToken)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return { id: res.body._id as string, token: await login(email) };
}

async function client(token: string, name = 'Sri Murugan Textiles') {
  const c = await api().post('/api/v1/customers').set(auth(token)).send({ name, phone: `98${Math.floor(Math.random() * 1e8)}`, creditLimitMinor: 50_000_000, address: { city: 'Erode', state: 'Tamil Nadu' } });
  expect(c.status).toBe(201);
  return c.body._id as string;
}

describe('projects & tasks', () => {
  it('runs a project: tasks on a board, timesheets, expenses, budget vs actual and milestone billing to a GST invoice', async () => {
    const o = await businessOrg();
    const customerId = await client(o.token);
    const emp = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Karthik R', joinDate: '2024-01-10', designation: 'Engineer', department: 'Projects', monthlyCtcMinor: 4_160_000, branchId: o.branchId });
    expect(emp.status).toBe(201);
    const p = await api().post('/api/v1/projects').set(auth(o.token)).send({
      name: 'ERP rollout for Sri Murugan', branchId: o.branchId, customerId, status: 'active', startDate: daysAgo(20), endDate: daysAgo(-40),
      budget: { labourMinor: 2_000_000, materialMinor: 0, subcontractMinor: 0, expenseMinor: 500_000 }, contractValueMinor: 5_000_000,
    });
    expect(p.status).toBe(201);
    expect(p.body.code).toMatch(/^PRJ-\d{4}$/);
    expect(p.body.budgetMinor).toBe(2_500_000);
    const pid = p.body._id as string;

    // tasks and the board
    const t1 = await api().post(`/api/v1/projects/${pid}/tasks`).set(auth(o.token)).send({ title: 'Requirement workshop', assignee: { kind: 'employee', id: emp.body._id }, priority: 'high', dueDate: daysAgo(2) });
    const t2 = await api().post(`/api/v1/projects/${pid}/tasks`).set(auth(o.token)).send({ title: 'Data migration' });
    expect(t1.status).toBe(201);
    expect(t1.body.number).toBe(`${p.body.code}-1`);
    expect(t1.body.assignee.name).toBe('Karthik R');
    const mv = await api().post(`/api/v1/tasks/${t2.body._id}/move`).set(auth(o.token)).send({ status: 'in_progress', index: 0 });
    expect(mv.status).toBe(200);
    expect(mv.body.status).toBe('in_progress');
    await api().post(`/api/v1/tasks/${t1.body._id}/move`).set(auth(o.token)).send({ status: 'done' });
    const tasks = await api().get(`/api/v1/projects/${pid}/tasks`).set(auth(o.token));
    expect(tasks.body.items.find((t: { _id: string }) => t._id === t1.body._id).completedAt).toBeTruthy();

    // timesheet: cost rate defaults from the employee's CTC (₹41,600 / 208 h = ₹200/h)
    const ts = await api().post('/api/v1/timesheets').set(auth(o.token)).send({ projectId: pid, taskId: t1.body._id, date: daysAgo(1), person: { kind: 'employee', id: emp.body._id }, hoursMilli: 7_500 });
    expect(ts.status).toBe(201);
    expect(ts.body.costRateMinor).toBe(20_000);
    expect(ts.body.costMinor).toBe(150_000);
    const over = await api().post('/api/v1/timesheets').set(auth(o.token)).send({ projectId: pid, date: daysAgo(1), person: { kind: 'employee', id: emp.body._id }, hoursMilli: 17_000 });
    expect(over.status).toBe(422);

    // project expense through the accounting expense mechanism (idempotent)
    const acc = (await api().get('/api/v1/accounts').set(auth(o.token))).body.items.find((a: { code: string }) => a.code === '6300');
    const key = `exp-${Math.random()}`;
    const e1 = await api().post(`/api/v1/projects/${pid}/expenses`).set(auth(o.token)).set('idempotency-key', key).send({ date: daysAgo(1), accountId: acc._id, payee: 'KPN Travels', amountMinor: 118_000, taxMinor: 18_000, method: 'upi', note: 'Site visit travel' });
    expect(e1.status).toBe(201);
    const e2 = await api().post(`/api/v1/projects/${pid}/expenses`).set(auth(o.token)).set('idempotency-key', key).send({ date: daysAgo(1), accountId: acc._id, payee: 'KPN Travels', amountMinor: 118_000, taxMinor: 18_000, method: 'upi' });
    expect(e2.body._id).toBe(e1.body._id);
    const expenses = await api().get('/api/v1/expenses').set(auth(o.token));
    expect(expenses.body.items.filter((x: { note?: string }) => x.note?.startsWith(p.body.code))).toHaveLength(1);

    const costs = await api().get(`/api/v1/projects/${pid}/costs`).set(auth(o.token));
    expect(costs.body.actuals.labourMinor).toBe(150_000);
    expect(costs.body.actuals.expenseMinor).toBe(100_000);
    expect(costs.body.heads.find((h: { key: string }) => h.key === 'labour').budgetMinor).toBe(2_000_000);

    // milestones: cannot bill before completion; preview; bill; retry with the same key returns the same invoice
    const m = await api().post(`/api/v1/projects/${pid}/milestones`).set(auth(o.token)).send({ name: 'Go-live', amountMinor: 1_000_000, dueDate: today() });
    expect(m.status).toBe(201);
    const early = await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/bill`).set(auth(o.token)).send({});
    expect(early.status).toBe(409);
    const preview = await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/bill`).set(auth(o.token)).send({ preview: true });
    expect(preview.body.taxableMinor).toBe(1_000_000);
    expect(preview.body.totalMinor).toBe(1_180_000);
    expect((await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/complete`).set(auth(o.token))).status).toBe(200);
    const bkey = `bill-${Math.random()}`;
    const inv = await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/bill`).set(auth(o.token)).set('idempotency-key', bkey).send({ payments: [{ method: 'bank', amountMinor: 500_000, reference: 'NEFT-77' }] });
    expect(inv.status).toBe(201);
    expect(inv.body.number).toMatch(/^INV\//);
    expect(inv.body.cgstMinor).toBe(90_000);
    expect(inv.body.sgstMinor).toBe(90_000);
    expect(inv.body.balanceMinor).toBe(680_000);
    expect(inv.body.lines[0].hsn).toBe('998311');
    const again = await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/bill`).set(auth(o.token)).set('idempotency-key', bkey).send({});
    expect(again.status).toBe(201);
    expect(again.body._id).toBe(inv.body._id);
    const twice = await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/bill`).set(auth(o.token)).set('idempotency-key', `other-${Math.random()}`).send({});
    expect(twice.status).toBe(409);
    const cust = await api().get(`/api/v1/customers/${customerId}`).set(auth(o.token));
    expect(cust.body.customer?.balanceMinor ?? cust.body.balanceMinor).toBe(680_000);

    const detail = await api().get(`/api/v1/projects/${pid}`).set(auth(o.token));
    expect(detail.body.actuals.billedMinor).toBe(1_000_000);
    expect(detail.body.actuals.costMinor).toBe(250_000);

    // void the project expense: the ledger reverses and the actuals drop
    expect((await api().post(`/api/v1/projects/${pid}/costs/${e1.body._id}/void`).set(auth(o.token))).status).toBe(200);
    expect((await api().post(`/api/v1/projects/${pid}/costs/${e1.body._id}/void`).set(auth(o.token))).status).toBe(409);
    expect((await api().get(`/api/v1/projects/${pid}`).set(auth(o.token))).body.actuals.expenseMinor).toBe(0);
    expect(await tb(o.token)).toBe(true);

    // voiding the milestone invoice puts the milestone back to completed, so it can be billed again
    expect((await api().post(`/api/v1/sales/${inv.body._id}/void`).set(auth(o.token)).send({ reason: 'Wrong stage billed' })).status).toBe(200);
    expect((await api().get(`/api/v1/projects/${pid}`).set(auth(o.token))).body.actuals.billedMinor).toBe(0);
    const rebill = await api().post(`/api/v1/projects/${pid}/milestones/${m.body._id}/bill`).set(auth(o.token)).set('idempotency-key', `rebill-${Math.random()}`).send({});
    expect(rebill.status).toBe(201);
    expect(rebill.body._id).not.toBe(inv.body._id);
    expect(await tb(o.token)).toBe(true);

    // status machine
    expect((await api().patch(`/api/v1/projects/${pid}`).set(auth(o.token)).send({ status: 'completed' })).status).toBe(200);
    expect((await api().post(`/api/v1/projects/${pid}/tasks`).set(auth(o.token)).send({ title: 'Late task' })).status).toBe(409);
    expect((await api().patch(`/api/v1/projects/${pid}`).set(auth(o.token)).send({ status: 'planning' })).status).toBe(409);
  });

  it('enforces permissions and keeps projects inside their tenant', async () => {
    const a = await businessOrg();
    const b = await businessOrg();
    const p = await api().post('/api/v1/projects').set(auth(a.token)).send({ name: 'Warehouse racking', branchId: a.branchId });
    expect(p.status).toBe(201);
    expect((await api().get(`/api/v1/projects/${p.body._id}`).set(auth(b.token))).status).toBe(404);
    expect((await api().get('/api/v1/projects').set(auth(b.token))).body.items).toHaveLength(0);
    expect((await api().post(`/api/v1/projects/${p.body._id}/tasks`).set(auth(b.token)).send({ title: 'Sneak' })).status).toBe(404);

    const cashier = await addUser(a.token, 'cashier');
    const denied = await api().get('/api/v1/projects').set(auth(cashier.token));
    expect(denied.status).toBe(403);
    expect(denied.body.error.details.permission).toBe('projects.project.view');
    const site = await addUser(a.token, 'site_engineer');
    expect((await api().get('/api/v1/projects').set(auth(site.token))).status).toBe(200);
    // site engineers book time but cannot see costs or bill
    const list = await api().get('/api/v1/projects').set(auth(site.token));
    expect(list.body.items[0].actuals).toBeNull();
    expect((await api().get(`/api/v1/projects/${p.body._id}/costs`).set(auth(site.token))).status).toBe(403);
    expect((await api().post(`/api/v1/projects/${p.body._id}/milestones/000000000000000000000000/bill`).set(auth(site.token)).send({})).status).toBe(403);
  });
});

describe('construction', () => {
  it('runs a site: material request → transfer and PO to the site store, consumption, labour, contractor RA bills with retention, DPR and the dashboard', async () => {
    const o = await businessOrg();
    const customerId = await client(o.token, 'Erode Textile Park Trust');
    const cement = await product(o.token, { name: 'OPC 53 cement', unit: 'bag', kind: 'raw_material', salePriceMinor: 0, purchasePriceMinor: 38_000, taxRate: 2800, priceIncludesTax: false });
    const steel = await product(o.token, { name: 'TMT bar 12 mm', unit: 'kg', kind: 'raw_material', salePriceMinor: 0, purchasePriceMinor: 6_200, taxRate: 1800, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: cement._id, qtyMilli: 500_000, unitCostMinor: 38_000 }]);

    const p = await api().post('/api/v1/projects').set(auth(o.token)).send({ name: 'G+3 residence, Perundurai Road', kind: 'construction', branchId: o.branchId, customerId, status: 'active', contractValueMinor: 6_500_000_00, budget: { labourMinor: 90_000_00, materialMinor: 250_000_00, subcontractMinor: 120_000_00, expenseMinor: 20_000_00 } });
    expect(p.status).toBe(201);
    const pid = p.body._id as string;
    const noSite = await api().post('/api/v1/construction/material-requests').set(auth(o.token)).send({ projectId: pid, lines: [{ productId: cement._id, qtyMilli: 50_000 }] });
    expect(noSite.status).toBe(409);
    const site = await api().post(`/api/v1/construction/projects/${pid}/site`).set(auth(o.token)).send({ address: 'Perundurai Road', city: 'Erode' });
    expect(site.status).toBe(201);
    const siteWh = site.body.site.warehouseId as string;
    expect((await api().get('/api/v1/warehouses').set(auth(o.token))).body.items.some((w: { _id: string }) => w._id === siteWh)).toBe(true);
    expect((await api().post(`/api/v1/construction/projects/${pid}/site`).set(auth(o.token)).send({})).status).toBe(409);

    // request → approve → transfer from the central store → receive at site
    const mr = await api().post('/api/v1/construction/material-requests').set(auth(o.token)).send({ projectId: pid, requiredBy: today(), lines: [{ productId: cement._id, qtyMilli: 120_000 }, { productId: steel._id, qtyMilli: 2_000_000 }] });
    expect(mr.status).toBe(201);
    const early = await api().post(`/api/v1/construction/material-requests/${mr.body._id}/fulfil`).set(auth(o.token)).send({ via: 'transfer', fromWarehouseId: o.warehouseId, lines: [{ productId: cement._id, qtyMilli: 120_000 }] });
    expect(early.status).toBe(409);
    expect((await api().post(`/api/v1/construction/material-requests/${mr.body._id}/approve`).set(auth(o.token)).send({})).status).toBe(200);
    expect((await api().post(`/api/v1/construction/material-requests/${mr.body._id}/approve`).set(auth(o.token)).send({})).status).toBe(409);
    const tr = await api().post(`/api/v1/construction/material-requests/${mr.body._id}/fulfil`).set(auth(o.token)).send({ via: 'transfer', fromWarehouseId: o.warehouseId, lines: [{ productId: cement._id, qtyMilli: 120_000 }] });
    expect(tr.status).toBe(201);
    expect(tr.body.request.status).toBe('partly_ordered');
    expect(tr.body.request.lines.map((l: { orderedMilli: number }) => l.orderedMilli)).toEqual([120_000, 0]);
    expect((await api().post(`/api/v1/stock/transfers/${tr.body.document._id}/receive`).set(auth(o.token))).status).toBe(200);
    expect(await qtyAt(o.token, cement._id, siteWh)).toBe(120_000);
    expect(await qtyAt(o.token, cement._id, o.warehouseId)).toBe(380_000);

    // steel by purchase order delivered to the site; goods receipt through the normal purchasing flow
    const sup = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Kongu Steels', gstin: '33AABCK1234L1Z5', paymentTermsDays: 30 });
    const po = await api().post(`/api/v1/construction/material-requests/${mr.body._id}/fulfil`).set(auth(o.token)).send({ via: 'purchase_order', supplierId: sup.body._id, lines: [{ productId: steel._id, qtyMilli: 2_000_000, unitPriceMinor: 6_200 }] });
    expect(po.status).toBe(201);
    expect(po.body.document.warehouseId).toBe(siteWh);
    expect(po.body.document.status).toBe('approved');
    expect(po.body.request.status).toBe('ordered');
    const grn = await api().post('/api/v1/purchases').set(auth(o.token)).send({ supplierId: sup.body._id, branchId: o.branchId, warehouseId: siteWh, purchaseOrderId: po.body.document._id, supplierInvoiceNo: 'KS/221', lines: [{ productId: steel._id, qtyMilli: 2_000_000, unitPriceMinor: 6_200 }] });
    expect(grn.status).toBe(201);
    expect(await qtyAt(o.token, steel._id, siteWh)).toBe(2_000_000);

    // consumption at site is a stock issue charged to the project (idempotent)
    const ikey = `iss-${Math.random()}`;
    const iss = await api().post('/api/v1/construction/issues').set(auth(o.token)).set('idempotency-key', ikey).send({ projectId: pid, activity: 'Footing concrete', lines: [{ productId: cement._id, qtyMilli: 40_000 }, { productId: steel._id, qtyMilli: 500_000 }] });
    expect(iss.status).toBe(201);
    expect(iss.body.valueMinor).toBe(40 * 38_000 + 500 * 6_200);
    const iss2 = await api().post('/api/v1/construction/issues').set(auth(o.token)).set('idempotency-key', ikey).send({ projectId: pid, lines: [{ productId: cement._id, qtyMilli: 40_000 }] });
    expect(iss2.body._id).toBe(iss.body._id);
    expect(await qtyAt(o.token, cement._id, siteWh)).toBe(80_000);
    const tooMuch = await api().post('/api/v1/construction/issues').set(auth(o.token)).send({ projectId: pid, lines: [{ productId: cement._id, qtyMilli: 999_000 }] });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_STOCK');

    // labour register
    const lab = await api().post('/api/v1/construction/labour').set(auth(o.token)).send({ projectId: pid, date: today(), method: 'cash', lines: [{ trade: 'mason', headcount: 4, wageMinor: 90_000 }, { trade: 'helper', headcount: 6, wageMinor: 60_000 }] });
    expect(lab.status).toBe(201);
    expect(lab.body.totalMinor).toBe(720_000);
    const future = await api().post('/api/v1/construction/labour').set(auth(o.token)).send({ projectId: pid, date: daysAgo(-5), lines: [{ trade: 'mason', headcount: 1, wageMinor: 90_000 }] });
    expect(future.status).toBe(422);

    // contractor work order, RA bill (GST + 5% retention), approval, payment, retention release
    const con = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Velmurugan Shuttering Works', gstin: '33AAFFV1234M1Z2' });
    const wo = await api().post('/api/v1/construction/contracts').set(auth(o.token)).send({ projectId: pid, supplierId: con.body._id, scope: 'Centering & shuttering, ground + 3', valueMinor: 1_000_000_00, taxRate: 1800, retentionRate: 500 });
    expect(wo.status).toBe(201);
    const ra = await api().post(`/api/v1/construction/contracts/${wo.body._id}/bills`).set(auth(o.token)).send({ workDoneMinor: 400_000_00, description: 'Footings and plinth beam' });
    expect(ra.status).toBe(201);
    expect(ra.body.number).toBe(`${wo.body.number}/RA-1`);
    expect(ra.body.taxMinor).toBe(72_000_00);
    expect(ra.body.retentionMinor).toBe(20_000_00);
    // TDS u/s 194C: the contractor is a firm (PAN's 4th letter F), 2% on ₹4,00,000 of work
    expect(ra.body.tdsMinor).toBe(8_000_00);
    expect(ra.body.itc).toBe(true);
    expect(ra.body.netPayableMinor).toBe(444_000_00);
    const overBill = await api().post(`/api/v1/construction/contracts/${wo.body._id}/bills`).set(auth(o.token)).send({ workDoneMinor: 700_000_00 });
    expect(overBill.status).toBe(422);
    expect((await api().post(`/api/v1/construction/ra-bills/${ra.body._id}/approve`).set(auth(o.token))).status).toBe(200);
    expect((await api().post(`/api/v1/construction/ra-bills/${ra.body._id}/approve`).set(auth(o.token))).status).toBe(409);
    expect((await api().get(`/api/v1/suppliers/${con.body._id}`).set(auth(o.token))).body.supplier.balanceMinor).toBe(444_000_00);
    const pkey = `pay-${Math.random()}`;
    const pay = await api().post(`/api/v1/construction/contracts/${wo.body._id}/payments`).set(auth(o.token)).set('idempotency-key', pkey).send({ amountMinor: 300_000_00, method: 'bank', reference: 'NEFT-881' });
    expect(pay.status).toBe(201);
    await api().post(`/api/v1/construction/contracts/${wo.body._id}/payments`).set(auth(o.token)).set('idempotency-key', pkey).send({ amountMinor: 300_000_00, method: 'bank' });
    expect((await api().post(`/api/v1/construction/contracts/${wo.body._id}/payments`).set(auth(o.token)).send({ amountMinor: 200_000_00, method: 'bank' })).status).toBe(422);
    const rel = await api().post(`/api/v1/construction/contracts/${wo.body._id}/release-retention`).set(auth(o.token)).send({ amountMinor: 20_000_00 });
    expect(rel.status).toBe(200);
    expect(rel.body.payableMinor - rel.body.paidMinor).toBe(164_000_00);
    expect((await api().get(`/api/v1/suppliers/${con.body._id}`).set(auth(o.token))).body.supplier.balanceMinor).toBe(164_000_00);

    // DPR: one per day
    const dpr = await api().post('/api/v1/construction/dpr').set(auth(o.token)).send({ projectId: pid, date: today(), weather: 'sunny', activities: [{ name: 'Footings', percent: 100 }, { name: 'Plinth beam', percent: 40 }], notes: 'Plinth beam shuttering in progress' });
    expect(dpr.status).toBe(201);
    expect((await api().post('/api/v1/construction/dpr').set(auth(o.token)).send({ projectId: pid, date: today(), activities: [{ name: 'Footings', percent: 100 }] })).status).toBe(409);

    // dashboard: budget vs actual and profitability from the records above
    const dash = await api().get('/api/v1/construction/dashboard').set(auth(o.token));
    const row = dash.body.items.find((x: { _id: string }) => x._id === pid);
    expect(row.progress).toBe(70);
    expect(row.money.materialMinor).toBe(iss.body.valueMinor);
    expect(row.money.siteLabourMinor).toBe(720_000);
    expect(row.money.subcontractMinor).toBe(400_000_00);
    expect(row.money.costMinor).toBe(iss.body.valueMinor + 720_000 + 400_000_00);
    expect(row.labour7d.manDays).toBe(10);
    expect(await tb(o.token)).toBe(true);

    // a construction role sees projects (universal module) but cannot approve contractor bills
    const eng = await addUser(o.token, 'site_engineer');
    expect((await api().get('/api/v1/projects').set(auth(eng.token))).status).toBe(200);
    expect((await api().get('/api/v1/construction/dashboard').set(auth(eng.token))).status).toBe(200);
    const ra2 = await api().post(`/api/v1/construction/contracts/${wo.body._id}/bills`).set(auth(o.token)).send({ workDoneMinor: 100_000_00 });
    expect((await api().post(`/api/v1/construction/ra-bills/${ra2.body._id}/approve`).set(auth(eng.token))).status).toBe(403);

    // another tenant sees none of it
    const other = await businessOrg();
    expect((await api().get(`/api/v1/construction/projects/${pid}/site-stock`).set(auth(other.token))).status).toBe(404);
    expect((await api().get('/api/v1/construction/contracts').set(auth(other.token))).body.items).toHaveLength(0);
  });
});

describe('agriculture', () => {
  it('runs a crop cycle: inputs issued from stock, expenses, harvest into stock, produce sale, farmer procurement and the cycle P&L', async () => {
    const o = await businessOrg();
    const plot = await api().post('/api/v1/agriculture/plots').set(auth(o.token)).send({ code: 'P1', name: 'Kodumudi east field', branchId: o.branchId, village: 'Kodumudi', areaMilliAcres: 3_500, irrigation: 'drip' });
    expect(plot.status).toBe(201);
    const produce = await api().post('/api/v1/agriculture/produce').set(auth(o.token)).send({ name: 'Turmeric finger (fresh)', unit: 'kg', hsn: '0910', taxRate: 0, salePriceMinor: 9_000 });
    expect(produce.status).toBe(201);
    expect(produce.body.taxRate).toBe(0);
    const dap = await product(o.token, { name: 'DAP 50 kg', unit: 'bag', kind: 'raw_material', purchasePriceMinor: 135_000, taxRate: 500, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: dap._id, qtyMilli: 20_000, unitCostMinor: 135_000 }]);

    const tooBig = await api().post('/api/v1/agriculture/cycles').set(auth(o.token)).send({ plotId: plot.body._id, crop: 'Turmeric', areaMilliAcres: 4_000, sowingDate: daysAgo(200) });
    expect(tooBig.status).toBe(422);
    const cy = await api().post('/api/v1/agriculture/cycles').set(auth(o.token)).send({ plotId: plot.body._id, crop: 'Turmeric', variety: 'Erode local', season: 'annual', areaMilliAcres: 3_000, sowingDate: daysAgo(200), expectedHarvestDate: daysAgo(-30), expectedYieldMilli: 60_000_000, produceProductId: produce.body._id });
    expect(cy.status).toBe(201);
    const cid = cy.body._id as string;

    const inp = await api().post('/api/v1/agriculture/inputs').set(auth(o.token)).send({ cycleId: cid, date: daysAgo(150), method: 'basal', lines: [{ productId: dap._id, qtyMilli: 6_000 }] });
    expect(inp.status).toBe(201);
    expect(inp.body.valueMinor).toBe(810_000);
    expect(await qtyAt(o.token, dap._id, o.warehouseId)).toBe(14_000);

    const ex = await api().post('/api/v1/agriculture/expenses').set(auth(o.token)).send({ cycleId: cid, date: daysAgo(100), head: 'labour', payee: 'Weeding gang', amountMinor: 1_500_000, method: 'cash' });
    expect(ex.status).toBe(201);
    expect(ex.body.kind).toBe('labour');
    const ex2 = await api().post('/api/v1/agriculture/expenses').set(auth(o.token)).send({ cycleId: cid, date: daysAgo(90), head: 'irrigation', payee: 'TANGEDCO', amountMinor: 300_000, method: 'bank' });
    expect(ex2.status).toBe(201);

    // harvest into stock (idempotent)
    const hkey = `hrv-${Math.random()}`;
    const h = await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).set('idempotency-key', hkey).send({ cycleId: cid, date: daysAgo(5), lines: [{ productId: produce.body._id, grade: 'A', qtyMilli: 18_000_000 }] });
    expect(h.status).toBe(201);
    const h2 = await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).set('idempotency-key', hkey).send({ cycleId: cid, lines: [{ productId: produce.body._id, qtyMilli: 18_000_000 }] });
    expect(h2.body._id).toBe(h.body._id);
    expect(await qtyAt(o.token, produce.body._id, o.warehouseId)).toBe(18_000_000);
    const moves = await api().get(`/api/v1/stock/movements?productId=${produce.body._id}`).set(auth(o.token));
    expect(moves.body.items[0].type).toBe('production_receipt');

    // produce sale via the billing service, attributed to the cycle
    const buyer = await client(o.token, 'Erode Turmeric Merchants');
    const q = await api().post('/api/v1/agriculture/sales').set(auth(o.token)).send({ branchId: o.branchId, warehouseId: o.warehouseId, customerId: buyer, cycleId: cid, lines: [{ productId: produce.body._id, qtyMilli: 10_000_000, unitPriceMinor: 9_500 }], preview: true });
    expect(q.body.totalMinor).toBe(95_000_000);
    expect(q.body.taxMinor).toBe(0);
    const sale = await api().post('/api/v1/agriculture/sales').set(auth(o.token)).set('idempotency-key', `sale-${Math.random()}`).send({ branchId: o.branchId, warehouseId: o.warehouseId, customerId: buyer, cycleId: cid, lines: [{ productId: produce.body._id, qtyMilli: 10_000_000, unitPriceMinor: 9_500 }], payments: [{ method: 'bank', amountMinor: 50_000_00 }] });
    expect(sale.status).toBe(201);
    expect(sale.body.number).toMatch(/^INV\//);
    expect(sale.body.lines[0].hsn).toBe('0910');
    expect(await qtyAt(o.token, produce.body._id, o.warehouseId)).toBe(8_000_000);

    // procurement from a farmer through purchasing
    const proc = await api().post('/api/v1/agriculture/procurements').set(auth(o.token)).send({ branchId: o.branchId, warehouseId: o.warehouseId, farmer: { name: 'Palanisamy K', phone: '9443012345', village: 'Sivagiri' }, lines: [{ productId: produce.body._id, qtyMilli: 2_000_000, unitPriceMinor: 8_800, grade: 'B' }], paid: { method: 'cash', amountMinor: 10_000_00 } });
    expect(proc.status).toBe(201);
    expect(proc.body.supplierInvoiceNo).toMatch(/^FP\//);
    expect(proc.body.balanceMinor).toBe(17_600_000 - 10_000_00);
    expect(await qtyAt(o.token, produce.body._id, o.warehouseId)).toBe(10_000_000);
    expect((await api().get('/api/v1/agriculture/procurements').set(auth(o.token))).body.items).toHaveLength(1);

    // cycle P&L from the records
    const pnl = await api().get('/api/v1/agriculture/pnl').set(auth(o.token));
    const row = pnl.body.items.find((x: { _id: string }) => x._id === cid);
    expect(row.inputsMinor).toBe(810_000);
    expect(row.labourMinor).toBe(1_500_000);
    expect(row.expensesMinor).toBe(300_000);
    expect(row.revenueMinor).toBe(95_000_000);
    expect(row.profitMinor).toBe(95_000_000 - 810_000 - 1_500_000 - 300_000);
    expect(row.harvestedMilli).toBe(18_000_000);
    expect(row.yieldPerAcreMilli).toBe(6_000_000);
    expect(await tb(o.token)).toBe(true);

    // state machine: close the cycle; no more harvests
    expect((await api().post(`/api/v1/agriculture/cycles/${cid}/status`).set(auth(o.token)).send({ status: 'closed' })).status).toBe(200);
    expect((await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).send({ cycleId: cid, lines: [{ productId: produce.body._id, qtyMilli: 1_000 }] })).status).toBe(409);
    expect((await api().post(`/api/v1/agriculture/cycles/${cid}/status`).set(auth(o.token)).send({ status: 'growing' })).status).toBe(409);

    // permissions and tenancy
    const cashier = await addUser(o.token, 'cashier');
    expect((await api().get('/api/v1/agriculture/pnl').set(auth(cashier.token))).status).toBe(403);
    const fm = await addUser(o.token, 'farm_manager');
    expect((await api().get('/api/v1/agriculture/pnl').set(auth(fm.token))).status).toBe(200);
    const other = await businessOrg();
    expect((await api().post('/api/v1/agriculture/inputs').set(auth(other.token)).send({ cycleId: cid, lines: [{ productId: dap._id, qtyMilli: 1_000 }] })).status).toBe(404);
    expect((await api().get('/api/v1/agriculture/overview').set(auth(other.token))).body.cycles).toHaveLength(0);
  });
});
