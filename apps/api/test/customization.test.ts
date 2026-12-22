import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;

async function addUser(o: Org, roleKey: string, name: string) {
  const email = `${roleKey}-${randomUUID().slice(0, 6)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(o.token)).send({ name, email, password: PASSWORD, roleIds: [await roleId(o.token, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(`user failed: ${JSON.stringify(res.body)}`);
  return { id: res.body.id as string, token: await login(email) };
}

const put = (token: string, kind: string, key: string, data: unknown, extra: Record<string, unknown> = {}) => api().put(`/api/v1/customization/${kind}/${key}`).set(auth(token)).send({ data, ...extra });

async function supplierAndItem(o: Org) {
  const sup = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Thanjavur Rice Mills', gstin: '33AACFT2001A1Z4' });
  const rice = await product(o.token, { name: 'Ponni rice 25 kg', salePriceMinor: 145_000, taxRate: 500, unit: 'bag' });
  return { supplierId: sup.body.id as string, productId: rice.id };
}

describe('custom fields', () => {
  it('enforces custom field validation on the API and stores values on the record', async () => {
    const o = await businessOrg();
    const bad = await put(o.token, 'fields', 'customer', { fields: [{ key: 'code', label: 'Code', type: 'text', validation: { pattern: { kind: 'custom', regex: '(a+)+$' } } }] });
    expect(bad.status).toBe(422);
    const ok = await put(o.token, 'fields', 'customer', {
      fields: [
        { key: 'preferred_fabric', label: 'Preferred fabric', type: 'dropdown', required: true, options: ['Silk', 'Cotton', 'Linen'] },
        { key: 'pincode', label: 'Delivery PIN', type: 'text', validation: { pattern: { kind: 'preset', preset: 'pincode' } } },
        { key: 'family_size', label: 'Family size', type: 'number', validation: { min: 1, max: 20 } },
        { key: 'occasions', label: 'Occasions', type: 'multiselect', options: ['Wedding', 'Festival', 'Office'] },
        { key: 'vip', label: 'VIP', type: 'checkbox', printOnInvoice: true },
      ],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(1);

    const missing = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Anjali Ramesh' });
    expect(missing.status).toBe(422);
    expect(missing.body.error.details.fields['custom.preferred_fabric']).toMatch(/required/);
    const wrong = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Anjali Ramesh', custom: { preferred_fabric: 'Polyester', pincode: '12', family_size: 40, hacked: 'x' } });
    expect(wrong.status).toBe(422);
    expect(Object.keys(wrong.body.error.details.fields).sort()).toEqual(['custom.family_size', 'custom.hacked', 'custom.pincode', 'custom.preferred_fabric']);
    const created = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Anjali Ramesh', custom: { preferred_fabric: 'Silk', pincode: '641002', family_size: 4, occasions: ['Wedding', 'Wedding'], vip: true } });
    expect(created.status).toBe(201);
    expect(created.body.custom).toEqual({ preferred_fabric: 'Silk', pincode: '641002', family_size: 4, occasions: ['Wedding'], vip: true });

    // update: partial custom keeps other values; invalid value refused; no custom leaves values untouched
    const patched = await api().patch(`/api/v1/customers/${created.body.id}`).set(auth(o.token)).send({ custom: { family_size: 5 } });
    expect(patched.status).toBe(200);
    expect(patched.body.custom.preferred_fabric).toBe('Silk');
    expect(patched.body.custom.family_size).toBe(5);
    expect((await api().patch(`/api/v1/customers/${created.body.id}`).set(auth(o.token)).send({ custom: { family_size: 0 } })).status).toBe(422);
    expect((await api().patch(`/api/v1/customers/${created.body.id}`).set(auth(o.token)).send({ notes: 'Prefers weekend fittings' })).body.custom.family_size).toBe(5);

    // other entities: supplier with no fields refuses custom values; invoice custom fields are validated and printed
    expect((await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Kovai Silks', custom: { x: 1 } })).status).toBe(422);
    await put(o.token, 'fields', 'sales_invoice', { fields: [{ key: 'delivery_slot', label: 'Delivery slot', type: 'dropdown', required: true, options: ['Morning', 'Evening'], printOnInvoice: true }] });
    const item = await product(o.token, { name: 'Silk saree', salePriceMinor: 500_000, taxRate: 500 });
    await openingStock(o.token, o.warehouseId, [{ productId: item.id, qtyMilli: 5000, unitCostMinor: 300_000 }]);
    const sale = { branchId: o.branchId, customerId: created.body.id, lines: [{ productId: item.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 525_000 }] };
    expect((await api().post('/api/v1/sales').set(auth(o.token)).send(sale)).status).toBe(422);
    const inv = await api().post('/api/v1/sales').set(auth(o.token)).send({ ...sale, custom: { delivery_slot: 'Evening' } });
    expect(inv.status).toBe(201);
    expect(inv.body.custom).toEqual({ delivery_slot: 'Evening' });
    const print = await api().get(`/api/v1/print/sales/${inv.body.id}`).set(auth(o.token));
    expect(print.body.customFields).toEqual(expect.arrayContaining([
      expect.objectContaining({ ref: 'sales_invoice.delivery_slot', value: 'Evening', printOnInvoice: true }),
      expect.objectContaining({ ref: 'customer.vip', value: 'Yes', printOnInvoice: true }),
      expect.objectContaining({ ref: 'customer.preferred_fabric', value: 'Silk', printOnInvoice: false }),
    ]));
  });

  it('keeps versions and rolls back', async () => {
    const o = await businessOrg();
    const v1 = { fields: [{ key: 'warranty_card', label: 'Warranty card no.', type: 'text' }] };
    expect((await put(o.token, 'fields', 'product', v1)).body.version).toBe(1);
    expect((await put(o.token, 'fields', 'product', { fields: [] }, { expectedVersion: 1 })).body.version).toBe(2);
    // stale editor is refused instead of overwriting
    expect((await put(o.token, 'fields', 'product', v1, { expectedVersion: 1 })).status).toBe(409);
    const rb = await api().post('/api/v1/customization/fields/product/rollback').set(auth(o.token)).send({ version: 1 });
    expect(rb.status).toBe(200);
    expect(rb.body.version).toBe(3);
    expect(rb.body.data.fields[0].key).toBe('warranty_card');
    const versions = await api().get('/api/v1/customization/fields/product/versions').set(auth(o.token));
    expect(versions.body.items.map((v: { version: number; action: string }) => [v.version, v.action])).toEqual([[3, 'rollback'], [2, 'save'], [1, 'save']]);
    const fields = await api().get('/api/v1/custom-fields/product').set(auth(o.token));
    expect(fields.body.fields).toHaveLength(1);
    const log = await api().get('/api/v1/audit-logs').set(auth(o.token));
    expect(log.body.items.some((e: { action: string }) => e.action === 'customization.fields.rollback')).toBe(true);
  });
});

describe('workflows', () => {
  it('holds a purchase order above ₹50,000 for manager approval, then approves it', async () => {
    const o = await businessOrg();
    const pm = await addUser(o, 'purchase_manager', 'Priya Purchase');
    const bm = await addUser(o, 'branch_manager', 'Bala Manager');
    const { supplierId, productId } = await supplierAndItem(o);
    const bmRole = await roleId(o.token, 'branch_manager');
    const wf = await put(o.token, 'workflows', 'po-above-50k', {
      name: 'PO above ₹50,000 needs manager approval', trigger: 'purchase_order.submitted',
      condition: { op: 'and', conditions: [{ op: 'gt', field: 'totalMinor', value: 5_000_000 }] },
      actions: [
        { type: 'require_approval', approver: { kind: 'role', id: bmRole }, note: 'Check rates against last purchase' },
        { type: 'escalate', afterHours: 4, to: { kind: 'user', id: o.session.user.id } },
      ],
    });
    expect(wf.status).toBe(200);

    // below threshold: approved directly
    const small = await api().post('/api/v1/purchase-orders').set(auth(pm.token)).send({ supplierId, branchId: o.branchId, lines: [{ productId, qtyMilli: 10_000, unitPriceMinor: 127_000 }], submit: true });
    expect(small.status).toBe(201);
    expect((await api().post(`/api/v1/purchase-orders/${small.body.id}/approve`).set(auth(bm.token))).status).toBe(200);

    // above threshold: held
    const big = await api().post('/api/v1/purchase-orders').set(auth(pm.token)).send({ supplierId, branchId: o.branchId, lines: [{ productId, qtyMilli: 50_000, unitPriceMinor: 127_000 }], submit: true });
    expect(big.status).toBe(201);
    const held = await api().post(`/api/v1/purchase-orders/${big.body.id}/approve`).set(auth(bm.token));
    expect(held.status).toBe(409);
    expect(held.body.error.details.reason).toBe('WORKFLOW_APPROVAL_PENDING');
    const recv = await api().post('/api/v1/purchases').set(auth(o.token)).send({ supplierId, branchId: o.branchId, purchaseOrderId: big.body.id, lines: [{ productId, qtyMilli: 50_000, unitPriceMinor: 127_000 }] });
    expect(recv.status).toBe(409);

    const inbox = await api().get('/api/v1/approvals?box=mine').set(auth(bm.token));
    expect(inbox.body.items).toHaveLength(1);
    const task = inbox.body.items[0];
    expect(task.canDecide).toBe(true);
    expect((await api().get('/api/v1/approvals?box=mine').set(auth(pm.token))).body.items).toHaveLength(0);
    expect((await api().post(`/api/v1/approvals/${task.id}/approve`).set(auth(pm.token)).send({})).status).toBe(403);
    const bell = await api().get('/api/v1/notifications').set(auth(bm.token));
    expect(bell.body.unread).toBeGreaterThan(0);
    expect(bell.body.items[0].title).toMatch(/Approval needed/);

    // rejection needs a reason and sends the order back to draft
    expect((await api().post(`/api/v1/approvals/${task.id}/reject`).set(auth(bm.token)).send({})).status).toBe(422);
    const rej = await api().post(`/api/v1/approvals/${task.id}/reject`).set(auth(bm.token)).send({ comment: 'Rate is ₹20 above last bill' });
    expect(rej.status).toBe(200);
    expect((await api().get(`/api/v1/purchase-orders/${big.body.id}`).set(auth(o.token))).body.status).toBe('draft');
    expect((await api().post(`/api/v1/approvals/${task.id}/approve`).set(auth(bm.token)).send({})).status).toBe(409);

    // resubmitted at a lower rate (still above ₹50,000): a fresh approval, approved by the manager
    const edited = await api().patch(`/api/v1/purchase-orders/${big.body.id}`).set(auth(pm.token)).send({ supplierId, branchId: o.branchId, lines: [{ productId, qtyMilli: 50_000, unitPriceMinor: 125_000 }], submit: true });
    expect(edited.status).toBe(200);
    const again = (await api().get('/api/v1/approvals?box=mine').set(auth(bm.token))).body.items[0];
    expect(again.id).not.toBe(task.id);
    const ok = await api().post(`/api/v1/approvals/${again.id}/approve`).set(auth(bm.token)).send({ comment: 'Matches the mill rate' });
    expect(ok.status).toBe(200);
    expect(ok.body.outcome).toMatch(/approved/);
    const po = (await api().get(`/api/v1/purchase-orders/${big.body.id}`).set(auth(o.token))).body;
    expect(po.status).toBe('approved');
    expect(po.approvedBy).toBe(bm.id);
    const grn = await api().post('/api/v1/purchases').set(auth(o.token)).send({ supplierId, branchId: o.branchId, purchaseOrderId: big.body.id, lines: [{ productId, qtyMilli: 50_000, unitPriceMinor: 125_000 }] });
    expect(grn.status).toBe(201);

    const requester = await api().get('/api/v1/notifications').set(auth(pm.token));
    expect(requester.body.items.some((n: { title: string }) => /approved by Bala Manager/.test(n.title))).toBe(true);
    const log = await api().get('/api/v1/audit-logs').set(auth(o.token));
    const actions = log.body.items.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['approval.rejected', 'approval.approved', 'purchase_order.approved']));
  });

  it('sends a draft approved directly through the workflow, and escalates when nobody decides', async () => {
    const o = await businessOrg();
    const { supplierId, productId } = await supplierAndItem(o);
    const bm = await addUser(o, 'branch_manager', 'Bala Manager');
    await put(o.token, 'workflows', 'all-pos', { name: 'Every PO', trigger: 'purchase_order.submitted', actions: [{ type: 'require_approval', approver: { kind: 'user', id: bm.id } }, { type: 'escalate', afterHours: 2, to: { kind: 'user', id: o.session.user.id } }] });
    const draft = await api().post('/api/v1/purchase-orders').set(auth(o.token)).send({ supplierId, branchId: o.branchId, lines: [{ productId, qtyMilli: 1000, unitPriceMinor: 127_000 }] });
    const first = await api().post(`/api/v1/purchase-orders/${draft.body.id}/approve`).set(auth(o.token));
    expect(first.status).toBe(409);
    expect(first.body.error.message).toMatch(/Sent for workflow approval to Bala Manager/);
    expect((await api().get(`/api/v1/purchase-orders/${draft.body.id}`).set(auth(o.token))).body.status).toBe('pending_approval');

    const { runEscalations } = await import('../src/modules/customization/workflow.service');
    expect(await runEscalations(new Date(Date.now() + 60 * 60_000))).toBe(0);
    expect(await runEscalations(new Date(Date.now() + 3 * 3_600_000))).toBe(1);
    expect(await runEscalations(new Date(Date.now() + 5 * 3_600_000))).toBe(0); // only once
    const ownerBell = await api().get('/api/v1/notifications').set(auth(o.token));
    expect(ownerBell.body.items[0].title).toMatch(/Escalated to you/);
    const read = await api().post('/api/v1/notifications/read-all').set(auth(o.token));
    expect(read.body.updated).toBeGreaterThan(0);
    expect((await api().get('/api/v1/notifications').set(auth(o.token))).body.unread).toBe(0);
  });

  it('runs notify and assign actions for sales, and refuses approval on triggers that cannot be held', async () => {
    const o = await businessOrg();
    const bm = await addUser(o, 'branch_manager', 'Bala Manager');
    const bmRole = await roleId(o.token, 'branch_manager');
    const cannot = await put(o.token, 'workflows', 'big-sale', { name: 'Big sale', trigger: 'sale.created', actions: [{ type: 'require_approval', approver: { kind: 'role', id: bmRole } }] });
    expect(cannot.status).toBe(422);
    const unknownField = await put(o.token, 'workflows', 'big-sale', { name: 'Big sale', trigger: 'sale.created', condition: { op: 'gt', field: 'password', value: 1 }, actions: [{ type: 'notify', to: [{ kind: 'role', id: bmRole }], message: 'x' }] });
    expect(unknownField.status).toBe(422);
    const saved = await put(o.token, 'workflows', 'big-sale', {
      name: 'Big sale alert', trigger: 'sale.created', condition: { op: 'or', conditions: [{ op: 'gte', field: 'totalMinor', value: 1_000_000 }, { op: 'in', field: 'paymentMethod', value: ['credit'] }] },
      actions: [{ type: 'notify', to: [{ kind: 'role', id: bmRole }], message: 'Big bill {{totalMinor}} for {{customerName}}', channels: ['in_app', 'email'] }, { type: 'assign', to: { kind: 'user', id: bm.id }, note: 'Call the customer to thank them' }],
    });
    expect(saved.status).toBe(200);
    const item = await product(o.token, { name: 'Television 43"', salePriceMinor: 2_500_000, taxRate: 1800, priceIncludesTax: false, reorderLevelMilli: 2000 });
    await openingStock(o.token, o.warehouseId, [{ productId: item.id, qtyMilli: 3000, unitCostMinor: 2_000_000 }]);
    await put(o.token, 'workflows', 'low-stock', { name: 'Low stock alert', trigger: 'stock.below_reorder', actions: [{ type: 'notify', to: [{ kind: 'user', id: bm.id }], message: 'Reorder {{productName}}: {{qty}} left' }] });
    const sale = await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', 'big-sale-1').send({ branchId: o.branchId, newCustomer: { name: 'Karthik', phone: '9876500011' }, lines: [{ productId: item.id, qtyMilli: 1000 }], payments: [{ method: 'card', amountMinor: 2_950_000 }] });
    expect(sale.status).toBe(201);
    // idempotent replay does not fire the workflow twice
    expect((await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', 'big-sale-1').send({ branchId: o.branchId, newCustomer: { name: 'Karthik', phone: '9876500011' }, lines: [{ productId: item.id, qtyMilli: 1000 }], payments: [{ method: 'card', amountMinor: 2_950_000 }] })).status).toBe(201);
    const bell = (await api().get('/api/v1/notifications').set(auth(bm.token))).body.items.map((n: { title: string; deliveries: { channel: string; status: string }[] }) => n);
    const big = bell.filter((n: { title: string }) => n.title.startsWith('Big bill'));
    expect(big).toHaveLength(1);
    expect(big[0].title).toBe('Big bill ₹29,500.00 for Karthik');
    // no SMTP configured in tests: the email is recorded as skipped, honestly, not as sent
    expect(big[0].deliveries).toEqual(expect.arrayContaining([expect.objectContaining({ channel: 'email', status: 'skipped', detail: 'not configured' })]));
    expect(bell.some((n: { title: string }) => n.title === 'Reorder Television 43": 2 left')).toBe(true);
    const tasks = await api().get('/api/v1/approvals?box=tasks').set(auth(bm.token));
    expect(tasks.body.items).toHaveLength(1);
    expect((await api().post(`/api/v1/approvals/${tasks.body.items[0].id}/done`).set(auth(bm.token)).send({ comment: 'Called' })).status).toBe(200);
    // second sale keeps stock below the level: no repeat "below reorder" event
    await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: item.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 2_950_000 }] });
    const runs = await api().get('/api/v1/customization/workflows/low-stock/runs').set(auth(o.token));
    expect(runs.body.items).toHaveLength(1);
  });
});

describe('workflow engine on its own', () => {
  it('creates approvals with escalation, decides them once, escalates once and notifies through the bell', async () => {
    const o = await registerOrg();
    const bm = await addUser(o as unknown as Org, 'branch_manager', 'Bala Manager');
    const saved = await put(o.token, 'workflows', 'any-po', { name: 'Every PO', trigger: 'purchase_order.submitted', actions: [{ type: 'require_approval', approver: { kind: 'user', id: bm.id }, note: 'Check rates' }, { type: 'escalate', afterHours: 2, to: { kind: 'user', id: o.session.user.id } }] });
    expect(saved.status).toBe(200);
    const { emitEventAs, runEscalations } = await import('../src/modules/customization/workflow.service');
    const { runWithTenant } = await import('../src/lib/tenant-context');
    const entityId = randomUUID();
    const ev = { type: 'purchase_order.submitted' as const, entity: 'testRecord', entityId, label: 'PO/T/1 · Mill · ₹1,000.00', link: '/app/x', payload: { totalMinor: 100_000, supplierName: 'Mill', lineCount: 1 } };
    const actor = { userId: o.session.user.id as string, userName: 'Owner' };
    expect(await runWithTenant({ organizationId: o.orgId }, () => emitEventAs(actor, ev))).toEqual(['any-po']);
    // a second event while one is pending does not create another approval
    await runWithTenant({ organizationId: o.orgId }, () => emitEventAs(actor, ev));
    const inbox = await api().get('/api/v1/approvals').set(auth(bm.token));
    expect(inbox.body.items).toHaveLength(1);
    const task = inbox.body.items[0];
    expect(task).toMatchObject({ entity: 'testRecord', entityId, status: 'pending', canDecide: true, assignee: { kind: 'user', id: bm.id, name: 'Bala Manager' }, escalation: { afterHours: 2, to: { kind: 'user', id: o.session.user.id } } });
    expect(task._id).toBeUndefined();
    expect((await api().get('/api/v1/notifications').set(auth(bm.token))).body.items[0].title).toBe('Approval needed: PO/T/1 · Mill · ₹1,000.00');
    expect((await api().get(`/api/v1/customization/workflows/any-po/runs`).set(auth(o.token))).body.items).toHaveLength(2);

    expect(await runEscalations(new Date(Date.now() + 3_600_000))).toBe(0);
    expect(await runEscalations(new Date(Date.now() + 3 * 3_600_000))).toBe(1);
    expect(await runEscalations(new Date(Date.now() + 5 * 3_600_000))).toBe(0);
    const bell = await api().get('/api/v1/notifications?unread=true').set(auth(o.token));
    expect(bell.body.items[0].title).toMatch(/^Escalated to you/);
    expect(bell.body.items[0].deliveries).toEqual([expect.objectContaining({ channel: 'in_app', status: 'delivered' })]);
    expect((await api().post(`/api/v1/notifications/${bell.body.items[0].id}/read`).set(auth(o.token))).body.readAt).toBeTruthy();

    expect((await api().post(`/api/v1/approvals/${task.id}/reject`).set(auth(bm.token)).send({})).status).toBe(422);
    const ok = await api().post(`/api/v1/approvals/${task.id}/approve`).set(auth(bm.token)).send({ comment: 'Fine' });
    expect(ok.status).toBe(200);
    expect(ok.body.task).toMatchObject({ status: 'approved', decidedByName: 'Bala Manager', comment: 'Fine' });
    expect((await api().post(`/api/v1/approvals/${task.id}/approve`).set(auth(bm.token)).send({})).status).toBe(409);
    await new Promise((r) => setTimeout(r, 50));
    const owner = await api().get('/api/v1/notifications').set(auth(o.token));
    expect(owner.body.items.some((n: { title: string }) => n.title === 'PO/T/1 · Mill · ₹1,000.00 approved by Bala Manager')).toBe(true);
    const log = (await api().get('/api/v1/audit-logs').set(auth(o.token))).body.items.map((e: { action: string }) => e.action);
    expect(log).toEqual(expect.arrayContaining(['approval.approved', 'approval.escalated']));
  });
});

describe('forms', () => {
  it('validates conditional fields, stores submissions and exports CSV safely', async () => {
    const o = await businessOrg();
    const form = await put(o.token, 'forms', 'site-inspection', {
      name: 'Site inspection', fields: [
        { key: 'site', label: 'Site', type: 'text', required: true },
        { key: 'issue_found', label: 'Issue found?', type: 'checkbox' },
        { key: 'issue', label: 'Describe the issue', type: 'textarea', required: true, showIf: { field: 'issue_found', equals: true } },
        { key: 'rating', label: 'Rating', type: 'dropdown', options: ['Good', 'Fair', 'Poor'] },
      ],
    });
    expect(form.status).toBe(200);
    const bad = await put(o.token, 'forms', 'bad-form', { name: 'Bad', fields: [{ key: 'a', label: 'A', type: 'text', showIf: { field: 'b', equals: 'x' } }, { key: 'b', label: 'B', type: 'text' }] });
    expect(bad.status).toBe(422);
    const sub = (values: Record<string, unknown>) => api().post('/api/v1/forms/site-inspection/submissions').set(auth(o.token)).send({ values });
    expect((await sub({ site: 'Godown', issue_found: false })).status).toBe(201);
    const needIssue = await sub({ site: 'Godown', issue_found: true });
    expect(needIssue.status).toBe(422);
    expect(needIssue.body.error.details.fields['values.issue']).toMatch(/required/);
    expect((await sub({ site: '=HYPERLINK("http://x")', issue_found: true, issue: 'Roof leaking near rack 4', rating: 'Poor' })).status).toBe(201);
    const list = await api().get('/api/v1/forms/site-inspection/submissions').set(auth(o.token));
    expect(list.body.total).toBe(2);
    const csv = await api().get('/api/v1/forms/site-inspection/submissions/export').set(auth(o.token));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv.text).toContain('Roof leaking near rack 4');
  });
});

describe('navigation, dashboard and isolation', () => {
  it('navigation customisation hides and reorders but can never expose an unpermitted route', async () => {
    const o = await businessOrg();
    expect((await put(o.token, 'navigation', 'default', { hidden: ['/app/secret-admin'], order: [] })).status).toBe(422);
    expect((await put(o.token, 'navigation', 'default', { hidden: ['/app/customization'], order: [] })).status).toBe(422);
    const saved = await put(o.token, 'navigation', 'default', { hidden: ['/app/registers'], order: ['/app/users', '/app/audit', '/app/sales', '/app/pos'] });
    expect(saved.status).toBe(200);
    const owner = (await api().get('/api/v1/auth/me').set(auth(o.token))).body.navigation.map((n: { path: string }) => n.path);
    expect(owner).not.toContain('/app/registers');
    expect(owner.slice(0, 4)).toEqual(['/app/users', '/app/audit', '/app/sales', '/app/pos']);
    const cashier = await addUser(o, 'cashier', 'Muthu Cashier');
    const nav = (await api().get('/api/v1/auth/me').set(auth(cashier.token))).body.navigation.map((n: { path: string }) => n.path);
    expect(nav).not.toContain('/app/users');
    expect(nav).not.toContain('/app/audit');
    expect(nav[0]).toBe('/app/sales');
    expect((await api().get('/api/v1/users').set(auth(cashier.token))).status).toBe(403);
    // and cashiers cannot change it
    expect((await put(cashier.token, 'navigation', 'default', { hidden: [], order: [] })).status).toBe(403);
  });

  it('saves a personal dashboard limited to widgets the user may see', async () => {
    const o = await businessOrg();
    const def = await api().get('/api/v1/dashboard-layout').set(auth(o.token));
    expect(def.body.source).toBe('default');
    expect(def.body.layout.widgets[0].type).toBe('business_pulse');
    const cashierRole = await roleId(o.token, 'cashier');
    expect((await put(o.token, 'dashboard', `role-${cashierRole}`, { widgets: [{ id: 'sales', type: 'sales_summary', filters: { branch: 'current', period: 'today' } }, { id: 'stock', type: 'low_stock' }] })).status).toBe(200);
    const cashier = await addUser(o, 'cashier', 'Muthu Cashier');
    const roleLayout = await api().get('/api/v1/dashboard-layout').set(auth(cashier.token));
    expect(roleLayout.body.source).toBe('role');
    expect(roleLayout.body.layout.widgets.map((w: { type: string }) => w.type)).toEqual(['sales_summary']); // low stock filtered out: no inventory permission
    expect((await api().put('/api/v1/dashboard-layout').set(auth(cashier.token)).send({ layout: { widgets: [{ id: 'x', type: 'payables' }] } })).status).toBe(403);
    expect((await api().get('/api/v1/widgets/payables').set(auth(cashier.token))).status).toBe(403);
    const mine = await api().put('/api/v1/dashboard-layout').set(auth(o.token)).send({ layout: { widgets: [{ id: 'trend', type: 'sales_trend', filters: { branch: 'all', period: '7d' } }, { id: 'appr', type: 'pending_approvals' }] } });
    expect(mine.status).toBe(200);
    expect((await api().get('/api/v1/dashboard-layout').set(auth(o.token))).body.source).toBe('user');
    const trend = await api().get('/api/v1/widgets/sales_trend?period=7d').set(auth(o.token));
    expect(trend.status).toBe(200);
    expect(trend.body.data.points).toHaveLength(7);
    expect((await api().delete('/api/v1/dashboard-layout').set(auth(o.token))).status).toBe(204);
  });

  it('isolates configurations, approvals and notifications between organisations', async () => {
    const a = await businessOrg();
    const b = await businessOrg();
    await put(a.token, 'fields', 'customer', { fields: [{ key: 'gothram', label: 'Gothram', type: 'text', required: true }] });
    const aRole = await roleId(a.token, 'branch_manager');
    await put(a.token, 'workflows', 'po', { name: 'PO', trigger: 'purchase_order.created', actions: [{ type: 'require_approval', approver: { kind: 'role', id: aRole } }] });
    // B sees none of A's configuration and is not bound by it
    expect((await api().get('/api/v1/customization/fields/customer').set(auth(b.token))).status).toBe(404);
    expect((await api().get('/api/v1/customization/workflows').set(auth(b.token))).body.items).toHaveLength(0);
    expect((await api().post('/api/v1/customers').set(auth(b.token)).send({ name: 'No custom needed' })).status).toBe(201);
    // B cannot point its workflows at A's roles
    expect((await put(b.token, 'workflows', 'po', { name: 'PO', trigger: 'purchase_order.created', actions: [{ type: 'require_approval', approver: { kind: 'role', id: aRole } }] })).status).toBe(422);
    // A's approval is invisible and undecidable for B's owner
    const { supplierId, productId } = await supplierAndItem(a);
    await api().post('/api/v1/purchase-orders').set(auth(a.token)).send({ supplierId, branchId: a.branchId, lines: [{ productId, qtyMilli: 1000, unitPriceMinor: 100_000 }] });
    const aTask = (await api().get('/api/v1/approvals?box=all').set(auth(a.token))).body.items[0];
    expect(aTask).toBeDefined();
    expect((await api().get('/api/v1/approvals?box=all').set(auth(b.token))).body.items).toHaveLength(0);
    expect((await api().post(`/api/v1/approvals/${aTask.id}/approve`).set(auth(b.token)).send({})).status).toBe(404);
    expect((await api().get(`/api/v1/approvals/${aTask.id}`).set(auth(b.token))).status).toBe(404);
    // escalation worker re-enters each tenant: tasks from both orgs stay in their org
    const { db } = await import('../src/db/client');
    const { withoutTenant } = await import('../src/lib/tenant-context');
    const all = await withoutTenant('test: verify org stamp', () => db().workflowTask.findMany({ select: { organizationId: true } }));
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((t) => t.organizationId === a.orgId || t.organizationId !== b.orgId)).toBe(true);
    expect(all.some((t) => t.organizationId === b.orgId)).toBe(false);
  });

  it('denies customisation to roles without the permission', async () => {
    const o = await businessOrg();
    const cashier = await addUser(o, 'cashier', 'Muthu Cashier');
    expect((await api().get('/api/v1/customization/catalog').set(auth(cashier.token))).status).toBe(403);
    expect((await put(cashier.token, 'fields', 'customer', { fields: [] })).status).toBe(403);
    expect((await api().get('/api/v1/approvals').set(auth(cashier.token))).status).toBe(403);
    const catalog = await api().get('/api/v1/customization/catalog').set(auth(o.token));
    expect(catalog.status).toBe(200);
    expect(catalog.body.triggers.map((t: { key: string }) => t.key)).toContain('purchase_order.submitted');
  });
});
