/**
 * Captures every screen of the running app (vite :5173 + API :4000, seeded with `pnpm db:seed:reset`)
 * for the user guide and visual QA. Records console errors and failed API calls per screen.
 *
 *   node scripts/capture-screens.mjs [orgKey ...]
 *
 * Output: docs/user-guide/screenshots/<org>-<screen>.png and docs/user-guide/screenshots/report.json
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.CAPTURE_OUT ?? join(root, 'docs/user-guide/screenshots');
const WEB = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173';
const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
const PASSWORD = process.env.SEED_PASSWORD ?? 'GoDevs-demo-2026';
mkdirSync(OUT, { recursive: true });

/** `:first(listPath, idField?)` resolves to the first item of an API list. */
const ORGS = {
  boutique: {
    email: 'owner@vastra.demo',
    screens: [
      ['home', '/app'], ['pos', '/app/pos'], ['sales', '/app/sales'], ['sale-detail', '/app/sales/:first(/sales)'], ['print-a4', '/app/print/sale/:first(/sales)'],
      ['registers', '/app/registers'], ['reports', '/app/reports'], ['customers', '/app/customers'], ['customer-detail', '/app/customers/:first(/customers)'],
      ['print-designer', '/app/print-designer'], ['products', '/app/products'], ['product-detail', '/app/products/:first(/products)'], ['categories', '/app/categories'],
      ['alterations', '/app/alterations'], ['settings', '/app/settings'], ['branches', '/app/branches'], ['users', '/app/users'], ['roles', '/app/roles'], ['modules', '/app/modules'], ['audit', '/app/audit'],
    ],
  },
  restaurant: {
    email: 'owner@annapoorna.demo',
    screens: [['home', '/app'], ['floor', '/app/restaurant'], ['order', '/app/restaurant/order/:first(/restaurant/orders?status=open)'], ['kitchen', '/app/kitchen'], ['recipes', '/app/recipes']],
  },
  supermarket: {
    email: 'owner@nilgirifresh.demo',
    screens: [
      ['home', '/app'], ['stock', '/app/stock'], ['movements', '/app/stock/movements'], ['adjustments', '/app/stock/adjustments'], ['transfers', '/app/stock/transfers'], ['counts', '/app/stock/counts'],
      ['suppliers', '/app/suppliers'], ['supplier-detail', '/app/suppliers/:first(/suppliers)'], ['purchase-orders', '/app/purchase-orders'], ['purchase-order-new', '/app/purchase-orders/new'],
      ['purchases', '/app/purchases'], ['purchase-detail', '/app/purchases/:first(/purchases)'], ['purchase-new', '/app/purchases/new'],
    ],
  },
  wholesale: {
    email: 'owner@cauverytraders.demo',
    screens: [['quotations', '/app/quotations'], ['quotation-print', '/app/print/quotation/:first(/quotations)'], ['accounts', '/app/accounts'], ['ledger', '/app/accounts/:first(/accounts)'], ['journals', '/app/journals'], ['expenses', '/app/expenses'], ['financials', '/app/financials'], ['bank-reconciliation', '/app/bank'], ['fixed-assets', '/app/assets'], ['year-end', '/app/periods']],
  },
  manufacturing: {
    email: 'owner@kongu.demo',
    screens: [['boms', '/app/boms'], ['work-orders', '/app/work-orders'], ['employees', '/app/employees'], ['employee-detail', '/app/employees/:first(/employees)'], ['attendance', '/app/attendance'], ['leave', '/app/leave'], ['payroll', '/app/payroll'], ['payroll-run', '/app/payroll/runs/:first(/payroll/runs)']],
  },
  pharmacy: { email: 'owner@sanjeevani.demo', screens: [['home', '/app'], ['expiry', '/app/expiry'], ['pos', '/app/pos']] },
  electronics: { email: 'owner@sakthielectronics.demo', screens: [['jobs', '/app/jobs'], ['appointments', '/app/appointments'], ['warranty', '/app/warranty']] },
  hr: { email: 'owner@kongu.demo', screens: [['reimbursements', '/app/reimbursements'], ['reviews', '/app/reviews'], ['exits', '/app/exits'], ['exit-detail', '/app/exits/:first(/exits)']] },
  saas: { email: 'owner@annapoorna.demo', screens: [['subscription', '/app/subscription'], ['modules', '/app/modules'], ['recipes', '/app/recipes']] },
  support: { email: 'owner@nilgirifresh.demo', screens: [['support-access', '/app/support-access']] },
  serials: { email: 'owner@sakthielectronics.demo', screens: [['stock', '/app/stock'], ['adjustments', '/app/stock/adjustments'], ['transfers', '/app/stock/transfers']] },
  numbering: { email: 'owner@cauverytraders.demo', screens: [['settings', '/app/settings'], ['print-designer', '/app/print-designer']] },
  prints: { email: 'owner@shevaroyroadways.demo', screens: [['lorry-receipt', '/app/logistics/shipments/:first(/logistics/shipments)/print']] },
  hotelPrints: { email: 'owner@nilaview.demo', screens: [['registration-card', '/app/stays/:first(/hotel/reservations?status=checked_in)/registration-card']] },
  wholesaleOps: { email: 'owner@cauverytraders.demo', screens: [['dispatch', '/app/dispatch'], ['approvals', '/app/approvals'], ['forms', '/app/forms'], ['customization', '/app/customization']] },
  hotel: { email: 'owner@nilaview.demo', screens: [['front-desk', '/app/front-desk'], ['room-chart', '/app/room-chart'], ['housekeeping', '/app/housekeeping'], ['rooms', '/app/rooms'], ['reports', '/app/hotel-reports']] },
  clinic: { email: 'owner@lotusclinic.demo', screens: [['reception', '/app/clinic/reception'], ['queue', '/app/clinic/queue'], ['patients', '/app/clinic/patients'], ['setup', '/app/clinic/setup'], ['reports', '/app/clinic/reports']] },
  salon: { email: 'owner@mirrormane.demo', screens: [['calendar', '/app/salon/calendar'], ['services', '/app/salon/services'], ['packages', '/app/salon/packages'], ['clients', '/app/salon/clients'], ['commissions', '/app/salon/commissions']] },
  construction: { email: 'owner@bhavani.demo', screens: [['projects', '/app/projects'], ['project-detail', '/app/projects/:first(/projects)'], ['timesheets', '/app/timesheets'], ['sites', '/app/construction/sites'], ['materials', '/app/construction/materials'], ['progress', '/app/construction/progress'], ['contractors', '/app/construction/contractors'], ['labour', '/app/construction/labour']] },
  agriculture: { email: 'owner@thangam.demo', screens: [['crops', '/app/farm/crops'], ['inputs', '/app/farm/inputs'], ['harvests', '/app/farm/harvests'], ['pnl', '/app/farm/pnl']] },
  workshop: { email: 'owner@velancarcare.demo', screens: [['board', '/app/workshop'], ['vehicles', '/app/workshop/vehicles'], ['reminders', '/app/workshop/reminders']] },
  logistics: { email: 'owner@shevaroyroadways.demo', screens: [['shipments', '/app/logistics/shipments'], ['dispatch', '/app/logistics/dispatch'], ['billing', '/app/logistics/billing'], ['fleet', '/app/logistics/fleet'], ['reports', '/app/logistics/reports']] },
  education: { email: 'owner@vetriacademy.demo', screens: [['students', '/app/students'], ['batches', '/app/class-batches'], ['fee-counter', '/app/fee-counter'], ['fee-dues', '/app/fee-dues']] },
  realestate: { email: 'owner@kovaiprime.demo', screens: [['units', '/app/re-units'], ['leads', '/app/re-leads'], ['bookings', '/app/re-bookings'], ['collections', '/app/re-collections']] },
  ecommerce: { email: 'owner@kanchi.demo', screens: [['orders', '/app/online-orders'], ['catalogue', '/app/online-catalogue'], ['coupons', '/app/coupons'], ['documents', '/app/documents']] },
};

async function apiLogin(email) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gdf-client': 'web' }, body: JSON.stringify({ email, password: PASSWORD }) });
  if (!r.ok) throw new Error(`login ${email}: ${r.status}`);
  return (await r.json()).accessToken;
}

async function resolve(path, token) {
  const m = path.match(/:first\(([^)]+)\)/);
  if (!m) return path;
  const r = await fetch(`${API}${m[1]}${m[1].includes('?') ? '&' : '?'}limit=1`, { headers: { authorization: `Bearer ${token}`, 'x-gdf-client': 'web' } });
  const body = r.ok ? await r.json() : {};
  const first = (body.items ?? body.runs ?? body.accounts ?? [])[0];
  if (!first) return null;
  return path.replace(m[0], first.id);
}

const only = process.argv.slice(2);
const report = [];
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
for (const [key, org] of Object.entries(ORGS)) {
  if (only.length && !only.includes(key)) continue;
  const token = await apiLogin(org.email);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  let errors = [];
  page.on('console', (m) => m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e).slice(0, 200)}`));
  page.on('response', (r) => r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('/auth/refresh') && errors.push(`${r.status()} ${r.url().replace(/^.*\/api\/v1/, '')}`));
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Email').fill(org.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/\/app/, { timeout: 20_000 });
  for (const [name, raw] of org.screens) {
    const path = await resolve(raw, token);
    if (!path) {
      report.push({ org: key, name, path: raw, skipped: 'no record' });
      continue;
    }
    errors = [];
    await page.goto(`${WEB}${path}`);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(900);
    const file = `${key}-${name}.png`;
    await page.screenshot({ path: join(OUT, file) });
    report.push({ org: key, name, path, file, errors: [...new Set(errors)] });
    console.log(`${errors.length ? '✗' : '✓'} ${key}/${name}${errors.length ? `  ${[...new Set(errors)].join(' | ')}` : ''}`);
  }
  await ctx.close();
}
// platform console
if (!only.length || only.includes('platform')) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${WEB}/platform-admin/login`);
  await page.getByLabel('Email').fill('admin@teamgodevs.demo');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL(/platform-admin(?!\/login)/, { timeout: 20_000 });
  for (const [name, path] of [['overview', '/platform-admin'], ['tenants', '/platform-admin/tenants'], ['plans', '/platform-admin/plans'], ['modules', '/platform-admin/modules'], ['billing', '/platform-admin/billing'], ['support', '/platform-admin/support'], ['deployments', '/platform-admin/deployments']]) {
    await page.goto(`${WEB}${path}`);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, `platform-${name}.png`) });
    report.push({ org: 'platform', name, path, file: `platform-${name}.png`, errors: [] });
    console.log(`✓ platform/${name}`);
  }
  await ctx.close();
}
// sign-in page
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${WEB}/login`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'login.png') });
  // public homepage: the hero, then the pricing section
  await page.goto(`${WEB}/`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'landing-home.png') });
  await page.evaluate(() => { const el = document.getElementById('pricing'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 96); });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(OUT, 'landing-pricing.png') });
  await page.close();
}
await browser.close();
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\n${report.filter((r) => r.errors?.length).length} screen(s) with errors, ${report.filter((r) => r.skipped).length} skipped`);
