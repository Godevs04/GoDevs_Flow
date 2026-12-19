import type { Doc, H } from '../types';
import { rs, units } from '../types';
import { sell } from '../engine';

/**
 * Sample no-code configuration for existing demo organisations (Customisation module).
 * Everything goes through the public API, so it is validated, versioned and audited like a real admin's work.
 * Scheduled after the engine's own purchase orders and leave decisions so the workflows hold only the records created here.
 */

interface CatalogLite { roles: { _id: string; key: string; name: string }[]; users: { _id: string; email: string; name: string }[] }

async function catalog(h: H) {
  return h.owner.get<CatalogLite>('/customization/catalog');
}
const roleId = (c: CatalogLite, key: string) => c.roles.find((r) => r.key === key)!._id;
const userId = (c: CatalogLite, email: string) => c.users.find((u) => u.email === email)!._id;
const put = (h: H, kind: string, key: string, data: unknown, note?: string) => h.owner.put(`/customization/${kind}/${key}`, { data, note });

// ------------------------------------------------------------------ Cauvery Traders (wholesale)

export function cauveryCustomization(h: H) {
  const accounts = h.user('accounts@cauverytraders.demo');
  const counter = h.user('counter@cauverytraders.demo');
  const product = (name: string) => [...h.products.values()].find((p) => p.name === name)!;
  const supplier = (name: string) => h.suppliers.get(name)!._id;

  h.at(h.day(-6, 19), 'customisation: fields', async () => {
    await put(h, 'fields', 'supplier', { fields: [
      { key: 'fssai_licence', label: 'FSSAI licence no.', type: 'text', helpText: '14-digit food business licence', validation: { pattern: { kind: 'custom', regex: '^\\d{14}$', message: 'FSSAI numbers have 14 digits' } } },
      { key: 'rate_contract_till', label: 'Rate contract valid till', type: 'date' },
    ] }, 'Food-safety licence for audit');
    await put(h, 'fields', 'customer', { fields: [
      { key: 'delivery_route', label: 'Delivery route', type: 'dropdown', options: ['Madurai city', 'Dindigul line', 'Sivakasi line', 'Kerala (interstate)'], showInList: true, printOnInvoice: true },
      { key: 'fssai_licence', label: 'FSSAI licence no.', type: 'text', validation: { pattern: { kind: 'preset', preset: 'digits' }, minLength: 14, maxLength: 14 } },
    ] });
    await put(h, 'fields', 'sales_invoice', { fields: [
      { key: 'vehicle_no', label: 'Lorry / vehicle no.', type: 'text', helpText: 'e.g. TN 59 AB 1234', printOnInvoice: true, validation: { pattern: { kind: 'preset', preset: 'vehicle_in' } } },
      { key: 'loaded_by', label: 'Loaded by', type: 'dropdown', options: ['Ramar P', 'Karuppasamy M', 'Selvam K'] },
    ] });
    // a second save, so the history shows a real change
    await h.owner.put('/customization/fields/sales_invoice', { expectedVersion: 1, note: 'Add e-way bill number for interstate loads', data: { fields: [
      { key: 'vehicle_no', label: 'Lorry / vehicle no.', type: 'text', helpText: 'e.g. TN 59 AB 1234', printOnInvoice: true, validation: { pattern: { kind: 'preset', preset: 'vehicle_in' } } },
      { key: 'eway_bill', label: 'E-way bill no.', type: 'text', printOnInvoice: true, validation: { pattern: { kind: 'preset', preset: 'digits' }, minLength: 12, maxLength: 12 } },
      { key: 'loaded_by', label: 'Loaded by', type: 'dropdown', options: ['Ramar P', 'Karuppasamy M', 'Selvam K'] },
    ] } });
    const routes: Record<string, string> = { 'Sri Meenakshi Stores': 'Madurai city', 'Anbu Provisions': 'Madurai city', 'Pandian Super Market': 'Dindigul line', 'Hotel Aryaas Madurai': 'Madurai city', 'Velmurugan Traders': 'Sivakasi line', 'Kerala Agencies, Kumily': 'Kerala (interstate)' };
    for (const [name, route] of Object.entries(routes)) await h.owner.patch(`/customers/${h.customers.get(name)!._id}`, { custom: { delivery_route: route } });
    await h.owner.patch(`/suppliers/${supplier('Thanjavur Rice Mills')}`, { custom: { fssai_licence: '12419008000231', rate_contract_till: h.day(60, 12).toISOString().slice(0, 10) } });
    await h.owner.patch(`/suppliers/${supplier('Virudhunagar Dal & Oil Merchants')}`, { custom: { fssai_licence: '12418026000412' } });
  });

  h.at(h.day(-6, 19, 30), 'customisation: workflows', async () => {
    const c = await catalog(h);
    const owner = userId(c, 'owner@cauverytraders.demo');
    await put(h, 'workflows', 'po-above-50k', {
      name: 'Purchase orders above ₹50,000 need accounts approval', description: 'Accounts checks the rate against the last bill and the credit available with the supplier.',
      trigger: 'purchase_order.submitted', condition: { op: 'and', conditions: [{ op: 'gt', field: 'totalMinor', value: rs(50_000) }] },
      actions: [
        { type: 'require_approval', approver: { kind: 'role', id: roleId(c, 'accountant') }, note: 'Check rate against the last purchase bill' },
        { type: 'escalate', afterHours: 24, to: { kind: 'user', id: owner } },
      ],
    }, 'Owner asked for a second check on large orders');
    await put(h, 'workflows', 'big-credit-sale', {
      name: 'Large credit bill — tell the owner', trigger: 'sale.created',
      condition: { op: 'and', conditions: [{ op: 'gt', field: 'balanceMinor', value: rs(25_000) }] },
      actions: [{ type: 'notify', to: [{ kind: 'user', id: owner }], message: '{{customerName}} took {{balanceMinor}} on credit ({{branchCode}})', channels: ['in_app', 'email'] }],
    });
    await put(h, 'workflows', 'low-stock-alert', {
      name: 'Low stock — reorder alert', trigger: 'stock.below_reorder',
      actions: [
        { type: 'notify', to: [{ kind: 'user', id: owner }, { kind: 'role', id: roleId(c, 'accountant') }], message: 'Reorder {{productName}}: {{qty}} left (reorder level {{reorderLevel}})', channels: ['in_app'] },
        { type: 'assign', to: { kind: 'user', id: owner }, note: 'Raise a purchase order' },
      ],
    });
    await put(h, 'workflows', 'void-alert', {
      name: 'Voided bill alert', trigger: 'sale.voided',
      actions: [{ type: 'notify', to: [{ kind: 'user', id: owner }], message: 'Bill voided: {{totalMinor}} — {{reason}}', channels: ['in_app'] }],
    });
    await put(h, 'notifications', 'default', { rules: [
      { event: 'approval.decided', channels: ['in_app', 'email'], recipients: [{ kind: 'user', id: owner }] },
      { event: 'form.submitted', channels: ['in_app'], recipients: [{ kind: 'user', id: owner }] },
      { event: 'expense.created', channels: ['in_app'], recipients: [{ kind: 'role', id: roleId(c, 'accountant') }] },
    ] });
    await put(h, 'dashboard', 'default', { widgets: [
      { id: 'pulse', type: 'business_pulse', filters: { branch: 'current', period: 'today' } },
      { id: 'approvals', type: 'pending_approvals', filters: { branch: 'current', period: 'today' } },
      { id: 'receivables', type: 'receivables', filters: { branch: 'current', period: 'today' } },
      { id: 'payables', type: 'payables', filters: { branch: 'all', period: 'today' } },
    ] }, 'Wholesale view: approvals and dues next to sales');
    await put(h, 'dashboard', `role-${roleId(c, 'accountant')}`, { widgets: [
      { id: 'approvals', type: 'pending_approvals', filters: { branch: 'current', period: 'today' } },
      { id: 'receivables', type: 'receivables', filters: { branch: 'current', period: 'today' } },
      { id: 'payables', type: 'payables', filters: { branch: 'all', period: 'today' } },
      { id: 'expenses', type: 'expenses', size: 'md', filters: { branch: 'all', period: 'mtd' } },
    ] });
    await put(h, 'navigation', 'default', { hidden: [], order: ['/app/purchase-orders', '/app/purchases', '/app/suppliers'] }, 'Buying starts from purchase orders');
    await put(h, 'forms', 'delivery-check', {
      name: 'Godown delivery check', description: 'Fill in for every lorry unloaded at the godown.', submitLabel: 'Save check',
      fields: [
        { key: 'vehicle_no', label: 'Lorry no.', type: 'text', required: true, validation: { pattern: { kind: 'preset', preset: 'vehicle_in' } } },
        { key: 'supplier', label: 'Supplier', type: 'dropdown', required: true, options: [...h.suppliers.keys()] },
        { key: 'bags', label: 'Bags / tins unloaded', type: 'number', required: true, validation: { min: 1, max: 2000 } },
        { key: 'weighbridge_ok', label: 'Weighbridge slip matches invoice', type: 'checkbox' },
        { key: 'damage', label: 'Damaged or wet bags found', type: 'checkbox' },
        { key: 'damage_note', label: 'Describe the damage', type: 'textarea', required: true, showIf: { field: 'damage', equals: true } },
      ],
    });
  });

  const lines = (items: [string, number][]) => items.map(([name, qty]) => ({ productId: product(name)._id, qtyMilli: units(qty), unitPriceMinor: rs(h.spec4.get(product(name)._id)!.cost) }));
  let held = '';
  // bills that carry the new bill fields (printed on the invoice)
  h.at(h.day(-2, 11, 20), 'bill with lorry details', () => sell(h, h.owner, {
    branchId: h.branch.get('GDN'), customerId: h.customers.get('Kerala Agencies, Kumily')!._id,
    lines: [{ productId: product('Ponni boiled rice 25 kg bag')._id, qtyMilli: units(20) }, { productId: product('Sugar 50 kg bag')._id, qtyMilli: units(6) }],
    custom: { vehicle_no: 'KL 06 H 4417', eway_bill: '371204558912', loaded_by: 'Karuppasamy M' },
  }, 'upi', -2));
  h.at(h.today(0.5), 'bill with lorry details', () => sell(h, h.owner, {
    branchId: h.branch.get('GDN'), customerId: h.customers.get('Sri Meenakshi Stores')!._id,
    lines: [{ productId: product('Bengal gram 30 kg bag')._id, qtyMilli: units(2) }],
    custom: { vehicle_no: 'TN 59 AB 1234', loaded_by: 'Ramar P' },
  }, 'cash', 0));

  h.at(h.day(-1, 10, 15), 'held purchase order', async () => {
    const po = await h.owner.post<Doc>('/purchase-orders', { supplierId: supplier('Thanjavur Rice Mills'), branchId: h.branch.get('GDN'), warehouseId: h.wh.get('GDN-WH'), lines: lines([['Ponni boiled rice 25 kg bag', 60], ['Idli rice 25 kg bag', 20]]), submit: true, note: 'Pongal stock-up' });
    held = po._id;
  });
  h.at(h.day(-1, 15, 40), 'accounts approves', async () => {
    const inbox = await accounts.get<{ items: { _id: string; entityId: string }[] }>('/approvals?box=mine');
    const t = inbox.items.find((x) => x.entityId === held);
    if (t) await accounts.post(`/approvals/${t._id}/approve`, { comment: 'Rate matches the 12 Dec bill; supplier credit available' });
  });
  h.at(h.today(0.25), 'pending purchase order', () => h.owner.post('/purchase-orders', { supplierId: supplier('Virudhunagar Dal & Oil Merchants'), branchId: h.branch.get('GDN'), warehouseId: h.wh.get('GDN-WH'), lines: lines([['Toor dal 30 kg bag', 12], ['Sunflower oil 15 L tin', 20]]), submit: true, note: 'Weekly pulses and oil' }));
  h.at(h.today(0.3), 'small purchase order', async () => {
    const po = await h.owner.post<Doc>('/purchase-orders', { supplierId: supplier('Southern Sugar Agencies'), branchId: h.branch.get('GDN'), warehouseId: h.wh.get('GDN-WH'), lines: lines([['Palm jaggery 10 kg', 10]]), submit: true });
    await h.owner.post(`/purchase-orders/${po._id}/approve`);
  });

  const checks: [number, Record<string, unknown>][] = [
    [-5, { vehicle_no: 'TN 49 AQ 4521', supplier: 'Thanjavur Rice Mills', bags: 180, weighbridge_ok: true, damage: false }],
    [-2, { vehicle_no: 'TN 67 B 9087', supplier: 'Virudhunagar Dal & Oil Merchants', bags: 95, weighbridge_ok: true, damage: true, damage_note: '3 toor dal bags wet at the bottom — set aside, supplier informed' }],
    [0, { vehicle_no: 'TN 59 AB 1234', supplier: 'Southern Sugar Agencies', bags: 120, weighbridge_ok: false, damage: false }],
  ];
  for (const [d, values] of checks) h.at(d === 0 ? h.today(0.35) : h.day(d, 14), 'delivery check', () => counter.post('/forms/delivery-check/submissions', { values, branchId: h.branch.get('GDN') }));
}

// ------------------------------------------------------------------ Vastra Boutique

export function vastraCustomization(h: H) {
  const store = h.user('store@vastra.demo');
  h.at(h.day(-4, 20), 'customisation: fields', async () => {
    await put(h, 'fields', 'customer', { fields: [
      { key: 'preferred_fabric', label: 'Preferred fabric', type: 'dropdown', options: ['Kanchipuram silk', 'Soft silk', 'Banarasi', 'Cotton', 'Linen', 'Chiffon', 'Georgette'], showInList: true },
      { key: 'blouse_style', label: 'Blouse style', type: 'dropdown', options: ['Princess cut', 'Boat neck', 'High neck', 'Sweetheart', 'Collar neck'] },
      { key: 'occasions', label: 'Shops for', type: 'multiselect', options: ['Wedding', 'Festival', 'Office', 'Party'] },
      { key: 'anniversary', label: 'Wedding anniversary', type: 'date', helpText: 'For the anniversary offer SMS' },
      { key: 'draping_service', label: 'Wants saree draping service', type: 'checkbox' },
    ] }, 'Stylist notes the team was keeping on paper');
    await put(h, 'fields', 'sales_invoice', { fields: [
      { key: 'delivery_on', label: 'Delivery promised on', type: 'date', printOnInvoice: true },
      { key: 'gift_wrap', label: 'Gift wrapped', type: 'checkbox', printOnInvoice: true },
    ] });
    await put(h, 'fields', 'product', { fields: [
      { key: 'weave', label: 'Weave / work', type: 'dropdown', options: ['Zari', 'Kalamkari', 'Ikat', 'Chikankari', 'Plain'] },
      { key: 'wash_care', label: 'Wash care', type: 'dropdown', options: ['Dry clean only', 'Hand wash', 'Machine wash'] },
    ] });
    const prefs: [string, Record<string, unknown>][] = [
      ['Anjali Ramesh', { preferred_fabric: 'Kanchipuram silk', blouse_style: 'Princess cut', occasions: ['Wedding', 'Festival'], anniversary: '2016-02-11', draping_service: true }],
      ['Deepa Krishnan', { preferred_fabric: 'Georgette', occasions: ['Party', 'Office'] }],
      ['Revathi Gopal', { preferred_fabric: 'Banarasi', blouse_style: 'High neck', occasions: ['Wedding'], draping_service: true }],
      ['Nithya Sundar', { preferred_fabric: 'Cotton', blouse_style: 'Boat neck', occasions: ['Office'] }],
      ['Meera Srinivasan', { preferred_fabric: 'Soft silk', blouse_style: 'Sweetheart', occasions: ['Festival'], anniversary: '2019-11-24' }],
    ];
    for (const [name, custom] of prefs) {
      const c = h.customers.get(name);
      if (c) await h.owner.patch(`/customers/${c._id}`, { custom });
    }
  });

  h.at(h.day(-4, 20, 30), 'customisation: workflows', async () => {
    const c = await catalog(h);
    const owner = userId(c, 'owner@vastra.demo');
    const manager = roleId(c, 'branch_manager');
    await put(h, 'workflows', 'long-leave', {
      name: 'Leave of 3+ days needs the store manager', trigger: 'leave.requested',
      condition: { op: 'and', conditions: [{ op: 'gte', field: 'days', value: 3 }] },
      actions: [{ type: 'require_approval', approver: { kind: 'role', id: manager }, note: 'Check the festival roster before approving' }, { type: 'escalate', afterHours: 48, to: { kind: 'user', id: owner } }],
    });
    await put(h, 'workflows', 'big-discount', {
      name: 'Discount above ₹2,000 — tell the owner', trigger: 'sale.created',
      condition: { op: 'or', conditions: [{ op: 'gt', field: 'discountMinor', value: rs(2_000) }, { op: 'gte', field: 'totalMinor', value: rs(50_000) }] },
      actions: [{ type: 'notify', to: [{ kind: 'user', id: owner }], message: 'Bill of {{totalMinor}} with {{discountMinor}} discount for {{customerName}}', channels: ['in_app'] }],
    });
    await put(h, 'notifications', 'default', { rules: [
      { event: 'form.submitted', channels: ['in_app'], recipients: [{ kind: 'user', id: owner }, { kind: 'role', id: manager }] },
      { event: 'sale.voided', channels: ['in_app', 'email'], recipients: [{ kind: 'user', id: owner }] },
      { event: 'approval.escalated', channels: ['in_app', 'email'], recipients: [{ kind: 'user', id: owner }] },
    ] });
    await put(h, 'dashboard', `role-${manager}`, { widgets: [
      { id: 'summary', type: 'sales_summary', filters: { branch: 'current', period: 'today' } },
      { id: 'trend', type: 'sales_trend', size: 'md', filters: { branch: 'current', period: '7d' } },
      { id: 'top', type: 'top_products', filters: { branch: 'current', period: '7d' } },
      { id: 'mix', type: 'payment_mix', filters: { branch: 'current', period: 'today' } },
      { id: 'approvals', type: 'pending_approvals', filters: { branch: 'current', period: 'today' } },
    ] });
    await put(h, 'forms', 'customer-feedback', {
      name: 'Customer feedback', description: 'Ask at billing or on the delivery call. Takes under a minute.', submitLabel: 'Save feedback',
      fields: [
        { key: 'customer', label: 'Customer name', type: 'text', required: true },
        { key: 'phone', label: 'Phone', type: 'phone' },
        { key: 'visit', label: 'Visit type', type: 'dropdown', required: true, options: ['Showroom', 'Alteration pickup', 'WhatsApp order'] },
        { key: 'rating', label: 'Overall experience', type: 'dropdown', required: true, options: ['Excellent', 'Good', 'Average', 'Poor'] },
        { key: 'recommend', label: 'Would recommend Vastra', type: 'checkbox' },
        { key: 'improve', label: 'What should we improve?', type: 'textarea', required: true, showIf: { field: 'recommend', equals: false } },
        { key: 'fitting_ok', label: 'Alteration fit was right first time', type: 'checkbox', showIf: { field: 'visit', equals: 'Alteration pickup' } },
      ],
    });
  });

  const feedback: [number, Record<string, unknown>][] = [
    [-3, { customer: 'Anjali Ramesh', phone: '9840012345', visit: 'Alteration pickup', rating: 'Excellent', recommend: true, fitting_ok: true }],
    [-2, { customer: 'Deepa Krishnan', visit: 'Showroom', rating: 'Good', recommend: true }],
    [-1, { customer: 'Swathi Iyer', visit: 'WhatsApp order', rating: 'Average', recommend: false, improve: 'Delivery came a day late; please confirm the time on WhatsApp' }],
    [0, { customer: 'Nithya Sundar', visit: 'Alteration pickup', rating: 'Good', recommend: true, fitting_ok: false }],
  ];
  for (const [d, values] of feedback) h.at(d === 0 ? h.today(0.4) : h.day(d, 18), 'feedback', () => store.post('/forms/customer-feedback/submissions', { values, branchId: h.branch.get('TNR') }));

  // bills with a promised delivery date / gift wrap (printed on the invoice)
  const saree = (name: string) => [...h.products.values()].find((p) => p.name === name)!._id;
  h.at(h.day(-1, 17, 10), 'bill with delivery date', () => sell(h, store, {
    branchId: h.branch.get('TNR'), customerId: h.customers.get('Anjali Ramesh')?._id,
    lines: [{ productId: saree('Kanchipuram silk saree — temple border'), qtyMilli: units(1) }],
    custom: { delivery_on: h.day(3, 12).toISOString().slice(0, 10), gift_wrap: true },
  }, 'card', -1));
  h.at(h.today(0.45), 'bill with gift wrap', () => sell(h, store, {
    branchId: h.branch.get('TNR'),
    lines: [{ productId: saree('Chettinad cotton saree'), qtyMilli: units(1) }],
    custom: { gift_wrap: true },
  }, 'upi', 0));

  // a long leave held for the store manager (left pending in the inbox)
  h.at(h.today(0.2), 'held leave', async () => {
    const e = [...h.employees.values()].find((x) => x.name === 'Kalaivani M');
    if (!e) return;
    const from = h.day(20, 12).toISOString().slice(0, 10);
    const to = h.day(24, 12).toISOString().slice(0, 10);
    await h.owner.post('/leave', { employeeId: e._id, type: 'earned', from, to, reason: 'Sister’s wedding in Madurai' });
  });
}
