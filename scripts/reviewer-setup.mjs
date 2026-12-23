/**
 * Creates the store-review business through the normal public API: real accounts, real permissions, invented data.
 *
 *   REVIEW_API=https://api.example.in/api/v1 REVIEW_EMAIL_DOMAIN=example.in node scripts/reviewer-setup.mjs
 *
 * Passwords are generated here and written once to .data/reviewer-accounts.json (ignored by Git, readable only by you).
 * They are never printed. Afterwards an operator must extend the trial: see docs/release/11-REVIEWER-ACCOUNT-HANDOVER.md.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const API = process.env.REVIEW_API?.replace(/\/+$/, '');
const DOMAIN = process.env.REVIEW_EMAIL_DOMAIN;
const OUT = process.env.REVIEW_OUT ?? '.data/reviewer-accounts.json';
if (!API || !DOMAIN) throw new Error('Set REVIEW_API and REVIEW_EMAIL_DOMAIN (a domain you own)');
if (!API.startsWith('https://') && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API)) throw new Error('REVIEW_API must be https');
if (existsSync(OUT)) throw new Error(`${OUT} already exists. The accounts were created before; move the file away to make a new set.`);

const password = () => `Rv-${randomBytes(12).toString('base64url')}-7a`;
async function call(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-gdf-client': 'web', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => undefined);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${json?.error?.message ?? ''} ${JSON.stringify(json?.error?.details ?? '')}`);
  return json;
}

const people = [
  { role: 'owner', name: 'Review Owner', email: `review.owner@${DOMAIN}` },
  { role: 'branch_manager', name: 'Review Branch Manager', email: `review.manager@${DOMAIN}` },
  { role: 'cashier', name: 'Review Cashier', email: `review.cashier@${DOMAIN}` },
  { role: 'inventory_manager', name: 'Review Inventory Manager', email: `review.inventory@${DOMAIN}` },
  { role: 'employee_self_service', name: 'Review Employee', email: `review.employee@${DOMAIN}` },
].map((p) => ({ ...p, password: password() }));
const owner = people[0];

const reg = await call(null, 'POST', '/auth/register', {
  organization: { name: 'GoDevsFlow Review Demo', industry: 'retail', city: 'Chennai', state: 'Tamil Nadu' },
  owner: { name: owner.name, email: owner.email, password: owner.password }, planCode: 'growth',
});
// Saved before anything else can fail: the owner account exists from here on.
mkdirSync(dirname(OUT), { recursive: true });
const save = (complete) => writeFileSync(OUT, `${JSON.stringify({ complete, api: API, organizationId: reg.session.organization.id, slug: reg.session.organization.slug, accounts: people }, null, 2)}\n`, { mode: 0o600 });
save(false);

const post = (path, body = {}) => call(reg.accessToken, 'POST', path, body);
const get = (path) => call(reg.accessToken, 'GET', path);
const items = (r) => (Array.isArray(r) ? r : r.items);

// Each module after the ones it depends on.
for (const m of ['catalog', 'inventory', 'crm', 'accounting', 'pos', 'purchasing', 'hrm', 'documents']) {
  const mod = items(await get('/modules')).find((x) => (x.moduleId ?? x.id) === m);
  if (mod?.status !== 'activated') await post(`/modules/${m}/activate`);
}
const main = items(await get('/branches'))[0];
await call(reg.accessToken, 'PATCH', `/branches/${main.id}`, { name: 'Main Branch' });
const second = await post('/branches', { name: 'Secondary Branch', code: 'SEC', address: { city: 'Coimbatore', state: 'Tamil Nadu', country: 'IN' } });
const warehouses = items(await get('/warehouses'));
const store = warehouses.find((w) => w.branchId === main.id);
if (!warehouses.some((w) => w.branchId === second.id)) await post('/warehouses', { name: 'Secondary store', code: 'SEC-ST', type: 'store', branchId: second.id });

const category = await post('/categories', { name: 'Groceries' });
const products = [];
for (const [name, price, cost, gst, barcode] of [
  ['Sample rice 5 kg', 420, 350, 500, '2000000000015'], ['Sample cooking oil 1 L', 165, 140, 500, '2000000000022'],
  ['Sample tea 250 g', 140, 105, 500, '2000000000039'], ['Sample soap bar', 45, 32, 1800, '2000000000046'], ['Sample notebook', 60, 41, 1800, '2000000000053'],
]) products.push(await post('/products', { name, categoryId: category.id, unit: 'pcs', barcode, taxRate: gst, priceIncludesTax: true, salePriceMinor: price * 100, purchasePriceMinor: cost * 100, reorderLevelMilli: 10_000, trackInventory: true }));
await post('/stock/adjustments', { warehouseId: store.id, reason: 'opening', note: 'Opening stock', lines: products.map((p, i) => ({ productId: p.id, qtyMilli: i === 4 ? 6000 : 60_000, unitCostMinor: p.purchasePriceMinor })) });

const customers = [];
for (const name of ['Sample Customer One', 'Sample Customer Two']) customers.push(await post('/customers', { name, creditLimitMinor: 1_000_000, creditDays: 30 }));
const supplier = await post('/suppliers', { name: 'Sample Wholesale Supplies', paymentTermsDays: 15 });
await post('/purchase-orders', { supplierId: supplier.id, branchId: main.id, warehouseId: store.id, submit: true, note: 'Waiting for approval', lines: [{ productId: products[4].id, qtyMilli: 40_000, unitPriceMinor: products[4].purchasePriceMinor }] });
for (let i = 0; i < 4; i++) await post('/sales', { branchId: main.id, customerId: customers[i % 2].id, lines: [{ productId: products[i].id, qtyMilli: 2000 }, { productId: products[(i + 1) % 4].id, qtyMilli: 1000 }], payments: i === 3 ? [] : [{ method: 'cash', amountMinor: 200_000 }] });
const today = new Date().toISOString().slice(0, 10);
const rent = items(await get('/accounts')).find((a) => a.type === 'expense' && /rent/i.test(a.name));
if (rent) await post('/expenses', { date: today, accountId: rent.id, payee: 'Sample Landlord', amountMinor: 1_200_000, method: 'bank', branchId: main.id });

const roles = items(await get('/roles'));
for (const p of people.slice(1)) {
  const access = p.role === 'inventory_manager' ? { all: true, branchIds: [] } : { all: false, branchIds: [main.id] };
  const user = await post('/users', { name: p.name, email: p.email, password: p.password, roleIds: [roles.find((r) => r.key === p.role).id], branchAccess: access });
  if (p.role === 'employee_self_service') await post('/employees', { name: p.name, joinDate: '2026-01-05', designation: 'Sales associate', branchId: main.id, monthlyCtcMinor: 1_800_000, userId: user.id });
}
for (const p of people) {
  const { session } = await call(null, 'POST', '/auth/login', { email: p.email, password: p.password });
  console.log(`${p.role.padEnd(22)} signs in, sees ${session.navigation.length} screens`);
}
save(true);
console.log(`Done. Accounts are in ${OUT}. Trial ends ${reg.session.subscription.currentPeriodEnd.slice(0, 10)}: extend it before submitting.`);
