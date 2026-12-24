import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const today = new Date().toISOString().slice(0, 10);
const get = async (t: string, path: string) => (await api().get(`/api/v1${path}`).set(auth(t))).body;
const post = (t: string, path: string, body: object, key?: string) => {
  const r = api().post(`/api/v1${path}`).set(auth(t));
  return (key ? r.set('idempotency-key', key) : r).send(body);
};

async function setup() {
  const o = await businessOrg();
  const p = await product(o.token, { name: 'Pen', kind: 'standard', unit: 'pcs', salePriceMinor: 1000, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 100_000, unitCostMinor: 500 }]);
  const to = await post(o.token, '/warehouses', { name: 'Godown', code: 'GD', branchId: o.branchId });
  expect(to.status).toBe(201);
  const customer = await post(o.token, '/customers', { name: 'Ravi', phone: '9876543210' });
  const supplier = await post(o.token, '/suppliers', { name: 'Anbu Traders' });
  const employee = await post(o.token, '/employees', { name: 'Meena S', joinDate: '2024-04-01', designation: 'Weaver', department: 'Production', monthlyCtcMinor: 2_000_000 });
  const accounts = (await get(o.token, '/accounts')).items as { id: string; type: string }[];
  return { o, p, to: to.body.id as string, customer: customer.body.id as string, supplier: supplier.body.id as string, employee: employee.body.id as string, account: accounts.find((a) => a.type === 'expense')!.id };
}

const cases: Record<string, (s: Awaited<ReturnType<typeof setup>>) => { path: string; body: object; list: string }> = {
  expense: (s) => ({ path: '/expenses', body: { date: today, accountId: s.account, amountMinor: 5000, method: 'cash' }, list: '/expenses' }),
  'customer receipt': (s) => ({ path: `/customers/${s.customer}/receipts`, body: { amountMinor: 5000, method: 'cash' }, list: '' }),
  'stock adjustment': (s) => ({ path: '/stock/adjustments', body: { warehouseId: s.o.warehouseId, reason: 'damage', lines: [{ productId: s.p.id, qtyMilli: -1000 }] }, list: '/stock/adjustments' }),
  'stock transfer': (s) => ({ path: '/stock/transfers', body: { fromWarehouseId: s.o.warehouseId, toWarehouseId: s.to, lines: [{ productId: s.p.id, qtyMilli: 1000 }] }, list: '/stock/transfers' }),
  'purchase order': (s) => ({ path: '/purchase-orders', body: { supplierId: s.supplier, branchId: s.o.branchId, submit: true, lines: [{ productId: s.p.id, qtyMilli: 5000, unitPriceMinor: 700 }] }, list: '/purchase-orders' }),
  'leave request': (s) => ({ path: '/leave', body: { employeeId: s.employee, type: 'casual', from: today, to: today, reason: 'Family function' }, list: '/leave' }),
};

describe('a create repeated with the same Idempotency-Key', () => {
  it.each(Object.keys(cases))('%s: is saved once, even when sent at the same time', async (name) => {
    const s = await setup();
    const { path, body, list } = cases[name]!(s);
    const t = s.o.token;
    const total = async () => (list ? ((await get(t, list)).items as unknown[]).length : null);
    const before = await total();
    const key = randomUUID();
    const replies = [...(await Promise.all([post(t, path, body, key), post(t, path, body, key), post(t, path, body, key)])), await post(t, path, body, key)];
    expect(replies.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(replies.map((r) => r.body.id)).size).toBe(1);
    // A replay looks exactly like the first reply.
    for (const r of replies) expect(r.body).toEqual(replies[0]!.body);
    if (before !== null) expect(await total()).toBe(before + 1);
    // Audited once.
    const log = (await get(t, '/audit-logs?limit=100')).items as { entityId: string; action: string }[];
    const entity = name === 'customer receipt' ? s.customer : replies[0]!.body.id;
    const action = { expense: 'expense.recorded', 'customer receipt': 'customer.receipt', 'stock adjustment': 'stock.adjusted', 'stock transfer': 'stock.transfer_dispatched', 'purchase order': 'purchase_order.created', 'leave request': 'leave.requested' }[name];
    expect(log.filter((a) => a.entityId === entity && a.action === action)).toHaveLength(1);

    if (name === 'leave request') return; // a second identical request overlaps by definition
    const again = await post(t, path, body, randomUUID());
    expect(again.status).toBe(201);
    expect(again.body.id).not.toBe(replies[0]!.body.id);
  });

  it('one organisation’s key means nothing in another', async () => {
    const [a, b]: Org[] = await Promise.all([businessOrg(), businessOrg()]);
    const key = randomUUID();
    const make = async (o: Org) => {
      const acc = ((await get(o.token, '/accounts')).items as { id: string; type: string }[]).find((x) => x.type === 'expense')!;
      return post(o.token, '/expenses', { date: today, accountId: acc.id, amountMinor: 5000, method: 'cash' }, key);
    };
    const [x, y] = [await make(a!), await make(b!)];
    expect([x.status, y.status]).toEqual([201, 201]);
    expect(x.body.id).not.toBe(y.body.id);
  });
});

describe('purchase orders with a repeat key', () => {
  it('leave no gap in the numbers after a refusal, and the key works once the mistake is corrected', async () => {
    const s = await setup();
    const { path, body } = cases['purchase order']!(s);
    const key = randomUUID();
    const refused = await post(s.o.token, path, { ...body, supplierId: randomUUID() }, key);
    expect(refused.status).toBe(404);
    const saved = await post(s.o.token, path, body, key);
    expect(saved.status).toBe(201);
    expect(saved.body.number).toMatch(/0*1$/);
    // The repeat shows the order as it is now, whatever happened to it since.
    await post(s.o.token, `${path}/${saved.body.id}/approve`, {});
    const again = await post(s.o.token, path, body, key);
    expect(again.body).toMatchObject({ id: saved.body.id, status: 'approved' });
  });

  it('belong to one organisation only', async () => {
    const [a, b] = [await setup(), await setup()];
    const key = randomUUID();
    const [x, y] = [await post(a.o.token, '/purchase-orders', cases['purchase order']!(a).body, key), await post(b.o.token, '/purchase-orders', cases['purchase order']!(b).body, key)];
    expect([x.status, y.status]).toEqual([201, 201]);
    expect(x.body.id).not.toBe(y.body.id);
  });
});

describe('pay details in employee replies', () => {
  it('are left out of create, edit and exit replies without payroll access', async () => {
    const o = await businessOrg();
    const role = await post(o.token, '/roles', { name: 'People desk', permissions: ['hrm.employee.view', 'hrm.employee.create', 'hrm.employee.edit', 'hrm.employee.delete'] });
    expect(role.body.error).toBeUndefined();
    const email = `desk-${randomUUID().slice(0, 8)}@example.test`;
    expect((await post(o.token, '/users', { name: 'Desk', email, password: PASSWORD, roleIds: [role.body.id], branchAccess: { all: true, branchIds: [] } })).status).toBe(201);
    const t = await login(email);
    const made = await post(t, '/employees', { name: 'Raja M', joinDate: '2024-04-01', designation: 'Driver', department: 'Fleet', monthlyCtcMinor: 2_200_000 });
    expect(made.status).toBe(201);
    const id = made.body.id as string;
    const edited = await api().patch(`/api/v1/employees/${id}`).set(auth(t)).send({ designation: 'Senior driver' });
    expect(edited.status).toBe(200);
    const exited = await post(t, `/employees/${id}/exit`, { exitDate: today, reason: 'Moved away' });
    expect(exited.status).toBe(200);
    for (const r of [made, edited, exited]) for (const k of ['monthlyCtcMinor', 'bank', 'ids', 'tdsMonthlyMinor', 'commissionRate']) expect(r.body).not.toHaveProperty(k);
    expect((await get(o.token, `/employees/${id}`)).employee.monthlyCtcMinor).toBe(2_200_000);
  });
});
