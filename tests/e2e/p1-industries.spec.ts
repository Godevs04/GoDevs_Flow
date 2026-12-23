import type { Page } from '@playwright/test';
import { expect, PASSWORD, shot, test } from './fixtures';

/** The three launch trades on Starter, from signup to daily work, against the real API. */
interface Made { id: string; number: string; items: { id: string }[]; defaultWarehouseId?: string }
async function signUp(page: Page, industry: string, name: string) {
  const stamp = Date.now().toString(36);
  const headers = { 'x-gdf-client': 'web' };
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'starter', organization: { name: `${name} ${stamp}`, industry, city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Meena', email: `${industry}.${stamp}@example.demo`, password: PASSWORD } } });
  expect(reg.status()).toBe(201);
  const { accessToken } = (await reg.json()) as { accessToken: string };
  const call = async (method: 'get' | 'post', path: string, data?: object) => {
    const r = await page.request[method](`/api/v1${path}`, { headers: { ...headers, authorization: `Bearer ${accessToken}` }, ...(data ? { data } : {}) });
    expect(r.status(), `${path}: ${await r.text()}`).toBeLessThan(300);
    return (await r.json()) as Made;
  };
  const branchId = (await call('get', '/branches')).items[0]!.id;
  return { call, branchId };
}

/** What the printer gets: the sheet alone, on one page. */
async function printsOnePage(page: Page, name: string) {
  const pdf = await page.pdf({ path: `tests/e2e/screenshots/${name}.pdf`, preferCSSPageSize: true, printBackground: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
}

async function figures(page: Page, name: string) {
  const region = page.getByRole('region', { name: 'Figures for your trade' });
  await region.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900); // the numbers count up
  await region.screenshot({ path: `tests/e2e/screenshots/${name}.png` });
}

test('a boutique is ready after signup, imports designs, prints labels and exchanges a size', async ({ page }) => {
  const { call, branchId } = await signUp(page, 'boutique', 'Vanna Silks');
  await page.goto('/app');
  await expect(page.getByText('Get started: Retail and boutique')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Designs' })).toBeVisible();
  await shot(page, 'p1-01-boutique-first-day');

  await page.goto('/app/products');
  await expect(page.getByRole('heading', { name: 'Designs' })).toBeVisible();
  await page.getByRole('button', { name: 'Import' }).first().click();
  const csv = 'Name,Category,Price,MRP,GST,Barcode,Opening stock\nCotton Kurti M,Women,1000,1200,5,8901234500011,10\nCotton Kurti L,Women,1000,1200,5,8901234500028,10\nSilk Saree,Women,2500,3000,5,8901234500035,4\nTorn row,Women,abc,,5,,\n';
  await page.getByLabel('Choose the CSV file').setInputFiles({ name: 'designs.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('Price "abc" is not a number we can read')).toBeVisible();
  await shot(page, 'p1-02-import');
  await page.getByRole('button', { name: /^Add 3/ }).click();
  await expect(page.getByRole('cell', { name: /Cotton Kurti M/ })).toBeVisible();

  const items = (await call('get', '/products?limit=50')).items as unknown as { id: string; name: string }[];
  const id = (n: string) => items.find((p) => p.name === n)!.id;
  await page.goto('/app/products/labels');
  await page.getByPlaceholder('Add an item').fill('Kurti M');
  await page.getByRole('option', { name: /Cotton Kurti M/ }).click();
  await page.getByLabel('Number of labels').fill('5');
  await expect(page.getByText('Cotton Kurti M').nth(4)).toBeVisible();
  await shot(page, 'p1-03-labels');
  await printsOnePage(page, 'p1-labels');

  await call('post', '/registers/open', { branchId, openingFloatMinor: 100_000 });
  const sale = await call('post', '/sales', { branchId, lines: [{ productId: id('Cotton Kurti M'), qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 100_000 }] });
  await page.goto(`/app/sales/${sale.id}`);
  await page.getByRole('button', { name: 'Exchange' }).click();
  const d = page.getByRole('alertdialog');
  await d.getByLabel('Return quantity for Cotton Kurti M').fill('1');
  await d.getByPlaceholder('Search item, SKU or barcode').fill('Silk');
  await page.getByRole('option', { name: /Silk Saree/ }).click();
  await d.getByLabel('Reason').fill('Chose a saree instead');
  await expect(d.getByRole('button', { name: 'Collect ₹1,500.00 and exchange' })).toBeEnabled();
  await shot(page, 'p1-04-exchange');
  await d.getByRole('button', { name: 'Collect ₹1,500.00 and exchange' }).click();
  await expect(d).toHaveCount(0);
  await page.goto('/app/registers');
  await expect(page.getByText('₹3,500.00').first()).toBeVisible();
  await page.goto('/app');
  await figures(page, 'p1-05-boutique-figures');
});

test('a small supermarket reorders from what is running low', async ({ page }) => {
  const { call, branchId } = await signUp(page, 'supermarket', 'Anbu Stores');
  const sup = await call('post', '/suppliers', { name: 'Kovai Traders', phone: '9842211111' });
  const rice = await call('post', '/products', { name: 'Ponni Rice 5 kg', salePriceMinor: 40_000, taxRate: 0, reorderLevelMilli: 10_000, reorderQtyMilli: 20_000 });
  await call('post', '/purchases', { supplierId: sup.id, branchId, lines: [{ productId: rice.id, qtyMilli: 6000, unitPriceMinor: 32_000 }] });
  await call('post', '/sales', { branchId, lines: [{ productId: rice.id, qtyMilli: 2000 }], payments: [{ method: 'upi', amountMinor: 80_000 }] });
  await page.goto('/app');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Departments' })).toBeVisible();
  await figures(page, 'p1-06-supermarket-figures');
  await page.getByRole('link', { name: 'Buy these' }).click();
  await expect(page.getByRole('heading', { name: 'What to reorder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kovai Traders' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make an order' })).toHaveCount(0);
  await shot(page, 'p1-07-reorder');
  await page.getByRole('button', { name: 'Receive goods' }).click();
  await page.waitForTimeout(1500); // after the page change has settled, the form must still be filled
  await expect(page.getByLabel('Rate before GST')).toHaveCount(1);
  await expect(page.getByLabel('Rate before GST')).toHaveValue(/^320/);
  await expect(page.getByText('₹6,400.00').first()).toBeVisible();
  await shot(page, 'p1-08-receive-from-reorder');
  await page.goto('/app/reports?r=departments');
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Department sales');
  await shot(page, 'p1-09-departments');
});

test('an electronics shop sells by serial, prints the warranty card and claims from the supplier', async ({ page }) => {
  const { call, branchId } = await signUp(page, 'electronics', 'Volt World');
  const sup = await call('post', '/suppliers', { name: 'Acme Service', phone: '9842200000' });
  const phone = await call('post', '/products', { name: 'Nila Phone 12', salePriceMinor: 1_500_000, taxRate: 1800, tracking: 'serial', warrantyMonths: 12 });
  await call('post', '/purchases', { supplierId: sup.id, branchId, lines: [{ productId: phone.id, qtyMilli: 1000, unitPriceMinor: 1_000_000, serialNos: ['350000000000017'] }] });
  await call('post', '/sales', { branchId, lines: [{ productId: phone.id, qtyMilli: 1000, serialNos: ['350000000000017'] }], payments: [{ method: 'upi', amountMinor: 1_500_000 }] });
  await page.goto('/app/warranty');
  await page.getByLabel('Serial or IMEI').fill('350000000000017');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByText('Nila Phone 12').first()).toBeVisible();
  await shot(page, 'p1-10-warranty');
  await page.goto('/app/print/warranty/350000000000017');
  await expect(page.getByText('WARRANTY CARD', { exact: true }).first()).toBeVisible();
  await shot(page, 'p1-11-warranty-card');
  await printsOnePage(page, 'p1-warranty-card');

  await page.goto('/app/claims?new=1&serial=350000000000017');
  const d = page.getByRole('dialog');
  await d.getByLabel('Supplier or service centre').fill('Acme');
  await page.getByRole('option', { name: /Acme Service/ }).click();
  await d.getByLabel('What is wrong').fill('Does not charge');
  await d.getByRole('button', { name: /claim/i }).last().click();
  await expect(page.getByText(/Claim CLM/).first()).toBeVisible();
  await expect(page.getByText('Does not charge').first()).toBeVisible();
  await shot(page, 'p1-12-claim');
  await page.goto('/app');
  await figures(page, 'p1-13-electronics-figures');
});
