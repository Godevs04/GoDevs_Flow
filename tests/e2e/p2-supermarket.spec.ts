import type { Page } from '@playwright/test';
import { expect, PASSWORD, shot, tenantLogin, test } from './fixtures';

/** Packs, offers, MRP, supplier cash and a change of industry, in the browser against the real API. */
interface Made { id: string; number: string; items: { id: string }[]; totalMinor: number }
async function signUp(page: Page, industry: string, name: string) {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const headers = { 'x-gdf-client': 'web' };
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'starter', organization: { name: `${name} ${stamp}`, industry, city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Meena', email: `${industry}.${stamp}@example.demo`, password: PASSWORD } } });
  expect(reg.status()).toBe(201);
  const { accessToken } = (await reg.json()) as { accessToken: string };
  const raw = (method: 'get' | 'post' | 'patch', path: string, data?: object) => page.request[method](`/api/v1${path}`, { headers: { ...headers, authorization: `Bearer ${accessToken}` }, ...(data ? { data } : {}) });
  const call = async (method: 'get' | 'post', path: string, data?: object) => {
    const r = await raw(method, path, data);
    expect(r.status(), `${path}: ${await r.text()}`).toBeLessThan(300);
    return (await r.json()) as Made;
  };
  return { call, raw, branchId: (await call('get', '/branches')).items[0]!.id };
}

test('buys by the case, sells by the packet and the case, and gives an offer at the counter', async ({ page }) => {
  const { call, branchId } = await signUp(page, 'supermarket', 'Case Stores');
  await call('post', '/suppliers', { name: 'Kovai Traders', phone: '9842211111', gstin: '33AAHFK4421D1Z6' });
  const chips = await call('post', '/products', { name: 'Potato Chips', salePriceMinor: 2500, mrpMinor: 2500, taxRate: 500 });
  await call('post', '/registers/open', { branchId, openingFloatMinor: 200_000 });

  // A pack, on the item's own page.
  await page.goto(`/app/products/${chips.id}`);
  await page.getByRole('button', { name: 'Add pack' }).click();
  const form = page.getByRole('alertdialog');
  await form.getByLabel('Name').fill('case');
  await form.getByLabel('pcs in one pack').fill('24');
  await form.getByLabel('Used when selling').check();
  await shot(page, 'p2-01-pack');
  await form.getByRole('button', { name: 'Save pack' }).click();
  await expect(page.getByText(/24 pcs/).first()).toBeVisible();

  // Two cases bought at an exact price that has no exact price for one packet.
  await page.goto('/app/purchases/new');
  await page.getByPlaceholder(/supplier/i).first().fill('Kovai');
  await page.getByRole('option', { name: /Kovai Traders/ }).click();
  await page.getByPlaceholder('Search item, SKU or barcode').first().fill('Chips');
  await page.getByRole('option', { name: /Potato Chips/ }).click();
  await page.getByLabel('Unit for Potato Chips').selectOption({ label: 'case of 24' });
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await page.getByLabel('Rate before GST').fill('400');
  await expect(page.getByText('₹840.00').first()).toBeVisible();
  await expect(page.getByText('48 pcs into stock')).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'p2-02-receive-cases');
  await page.getByRole('button', { name: 'Post receipt' }).click();
  await expect(page.getByText(/2 case/).first()).toBeVisible();

  // Any 3 for ₹60, made and started in the browser.
  await page.goto('/app/offers');
  await page.getByRole('button', { name: 'New offer' }).first().click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Name', { exact: false }).first().fill('Chips party');
  await d.getByLabel('How many').fill('3');
  await d.getByLabel('Price for all of them').fill('60');
  await d.getByPlaceholder('Search item, SKU or barcode').fill('Chips');
  await page.getByRole('option', { name: /Potato Chips/ }).click();
  await shot(page, 'p2-03-offer-form');
  await d.getByRole('button', { name: 'Save as draft' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByText('Running').first()).toBeVisible();
  await shot(page, 'p2-04-offer');

  await page.goto('/app/pos');
  await expect(page.getByRole('button', { name: /Offers today \(1\)/ })).toBeVisible();
  const scan = page.getByPlaceholder(/scan|search/i).first();
  await scan.fill('Chips');
  await page.getByText('Potato Chips').first().click();
  await page.getByLabel('Quantity of Potato Chips').fill('3');
  await expect(page.getByText('Chips party').first()).toBeVisible();
  await expect(page.getByText('₹60.00').first()).toBeVisible();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await shot(page, 'p2-05-counter-offer');
  await page.getByText('Take payment').click();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.getByText('Sale saved')).toBeVisible();

  const list = (await call('get', '/sales?limit=5')).items as unknown as Made[];
  expect(list[0]!.totalMinor).toBe(6000);
  await page.goto(`/app/sales/${list[0]!.id}`);
  await expect(page.getByText('Offers given')).toBeVisible();
  await shot(page, 'p2-06-bill');
  const caseSale = await call('post', '/sales', { branchId, lines: [{ productId: chips.id, unitId: ((await call('get', `/products/${chips.id}`)) as unknown as { product: { packs: { id: string }[] } }).product.packs[0]!.id, qtyMilli: 1000 }], payments: [{ method: 'upi', amountMinor: 60_000 }] });
  await page.goto(`/app/sales/${caseSale.id}`);
  await expect(page.getByText('1 case').first()).toBeVisible();
  await page.goto('/app/reports?r=offers');
  await expect(page.getByRole('cell', { name: 'Chips party' })).toBeVisible();
  await shot(page, 'p2-07-offers-report');
});

test('nobody sells above MRP, not even the owner through the API', async ({ page }) => {
  const { call, raw, branchId } = await signUp(page, 'supermarket', 'Mrp Stores');
  const soap = await call('post', '/products', { name: 'Neem Soap', salePriceMinor: 4000, mrpMinor: 4000, taxRate: 500 });
  await call('post', '/stock/adjustments', { reason: 'opening', lines: [{ productId: soap.id, qtyMilli: 10_000, unitCostMinor: 3000 }], warehouseId: (await call('get', '/warehouses')).items[0]!.id });
  const r = await raw('post', '/sales', { branchId, lines: [{ productId: soap.id, qtyMilli: 1000, unitPriceMinor: 4100 }], payments: [{ method: 'upi', amountMinor: 4100 }] });
  expect(r.status()).toBe(422);
  await page.goto('/app/pos');
  await page.getByPlaceholder(/scan|search/i).first().fill('Neem');
  await page.getByText('Neem Soap').first().click();
  await page.getByLabel('Rate').fill('41');
  await expect(page.getByRole('alert').filter({ hasText: /MRP/ })).toBeVisible();
  await shot(page, 'p2-08-mrp');
  await expect(page.getByText('Take payment').locator('xpath=ancestor-or-self::button')).toBeDisabled();
});

test('a trial business changes its industry after reading what changes, and keeps its records', async ({ page }) => {
  const { call } = await signUp(page, 'boutique', 'Switch Stores');
  await call('post', '/products', { name: 'Cotton Kurti', salePriceMinor: 90_000, taxRate: 500 });
  await page.goto('/app/settings');
  await page.getByRole('link', { name: 'Change industry' }).click();
  await page.getByLabel('Change to').selectOption('supermarket');
  await expect(page.getByText(/1 item,/)).toBeVisible();
  const go = page.getByRole('button', { name: /^Change to/ });
  await expect(go).toBeDisabled();
  await shot(page, 'p2-09-industry');
  await page.getByLabel(/I have read what changes/).check();
  await go.click();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Departments' })).toBeVisible();
  await expect(page.getByText('Earlier changes')).toBeVisible();
  await page.goto('/app/products');
  await expect(page.getByRole('cell', { name: /Cotton Kurti/ })).toBeVisible();
});

test('the demo supermarket shows its offers and what they are', async ({ page }) => {
  await tenantLogin(page, 'owner@nilgirifresh.demo');
  await page.goto('/app/offers');
  await expect(page.getByRole('cell', { name: 'Chips party pack' })).toBeVisible();
  await expect(page.getByText('Draft').first()).toBeVisible();
  await shot(page, 'p2-10-demo-offers');
  await page.goto('/app/settings');
  await page.getByRole('button', { name: 'Review setup' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('This only adds');
  await shot(page, 'p2-11-setup-review');
});
