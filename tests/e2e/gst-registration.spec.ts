import { expect, PASSWORD, shot, test } from './fixtures';

/** A shop without a GSTIN bills no GST; the day it enters one, the same item is billed with it. In the browser, against the real API. */
test('names no GST until a GSTIN is entered, and stops again when it is removed', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const headers = { 'x-gdf-client': 'web' };
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'starter', organization: { name: `Small Shop ${stamp}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Meena', email: `gst.${stamp}@example.demo`, password: PASSWORD } } });
  expect(reg.status()).toBe(201);
  const { accessToken } = (await reg.json()) as { accessToken: string };
  const auth = { ...headers, authorization: `Bearer ${accessToken}` };
  const branch = ((await (await page.request.get('/api/v1/branches', { headers: auth })).json()) as { items: { id: string }[] }).items[0]!;
  const made = await page.request.post('/api/v1/products', { headers: auth, data: { name: 'Blouse stitching', kind: 'service', salePriceMinor: 105_000, taxRate: 500, priceIncludesTax: true } });
  expect(made.status()).toBe(201);
  expect((await page.request.post('/api/v1/registers/open', { headers: auth, data: { branchId: branch.id, openingFloatMinor: 0 } })).status()).toBe(201);

  const sell = async () => {
    await page.goto('/app/pos');
    await page.getByPlaceholder(/scan|search/i).first().fill('Blouse');
    await page.getByRole('listbox').getByRole('option', { name: /Blouse stitching/ }).click();
    await expect(page.getByText('Prices and offers checked')).toBeVisible();
  };
  const paper = async () => {
    const r = await page.request.post('/api/v1/sales', { headers: { ...auth, 'idempotency-key': `${stamp}-${Math.random()}` }, data: { branchId: branch.id, lines: [{ productId: ((await made.json()) as { id: string }).id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 105_000 }] } });
    expect(r.status()).toBe(201);
    await page.goto(`/app/print/sale/${((await r.json()) as { id: string }).id}`);
    await expect(page.locator('.gdf-doc').first()).toBeVisible();
    return page.locator('.gdf-doc').first();
  };
  const gstin = async (v: string) => {
    await page.goto('/app/settings');
    await expect(page.getByLabel('Trading name')).not.toHaveValue('');
    await page.getByLabel('GSTIN').fill(v);
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByText('Organisation profile saved')).toBeVisible();
  };

  await sell();
  await expect(page.getByText('CGST + SGST')).toHaveCount(0);
  await expect(page.getByText('₹1,050.00').first()).toBeVisible();
  await shot(page, 'gst-01-counter-without');
  let doc = await paper();
  await expect(doc).not.toContainText(/GST|Taxable|tax invoice/i);
  await expect(doc).toContainText(/invoice/i);
  await shot(page, 'gst-02-bill-without');

  await gstin('33AAACT1234F1Z5');
  await sell();
  await expect(page.getByText('CGST + SGST')).toBeVisible();
  doc = await paper();
  await expect(doc).toContainText(/tax invoice/i);
  await expect(doc).toContainText('GSTIN: 33AAACT1234F1Z5');
  await expect(doc).toContainText('25.00');
  await shot(page, 'gst-03-bill-with');

  await gstin('');
  await page.reload();
  await expect(page.getByLabel('GSTIN')).toHaveValue('');
  await sell();
  await expect(page.getByText('CGST + SGST')).toHaveCount(0);
});

test('a new GSTIN counts from the day entered, old bills keep theirs, and the page shows both', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const headers = { 'x-gdf-client': 'web' };
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'starter', organization: { name: `Two Numbers ${stamp}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu', gstin: '33AAACT1234F1Z5' }, owner: { name: 'Meena', email: `gstin-${stamp}@example.com`, password: PASSWORD } } });
  expect(reg.status()).toBe(201);
  const auth = { ...headers, authorization: `Bearer ${((await reg.json()) as { accessToken: string }).accessToken}` };
  const branch = ((await (await page.request.get('/api/v1/branches', { headers: auth })).json()) as { items: { id: string }[] }).items[0]!;
  const item = (await (await page.request.post('/api/v1/products', { headers: auth, data: { name: 'Stitching', kind: 'service', salePriceMinor: 105_000, taxRate: 500, priceIncludesTax: true } })).json()) as { id: string };
  expect((await page.request.post('/api/v1/registers/open', { headers: auth, data: { branchId: branch.id, openingFloatMinor: 0 } })).status()).toBe(201);
  const sale = await page.request.post('/api/v1/sales', { headers: { ...auth, 'idempotency-key': stamp }, data: { branchId: branch.id, lines: [{ productId: item.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 105_000 }] } });
  expect(sale.status()).toBe(201);

  await page.goto('/app/settings');
  await expect(page.getByRole('textbox', { name: /^GSTIN/ })).toHaveValue('33AAACT1234F1Z5');
  await expect(page.getByText('GSTIN over time')).toHaveCount(0);
  await expect(page.getByLabel('This change counts from')).toHaveCount(0);
  await page.getByRole('textbox', { name: /^GSTIN/ }).fill('33ABCDE1234F1Z5');
  const from = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('This change counts from').fill(from);
  await shot(page, 'gst-12-gstin-change');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Organisation profile saved')).toBeVisible();
  const history = page.locator('section', { has: page.getByRole('heading', { name: 'GSTIN over time' }) });
  await expect(history.getByRole('row').filter({ hasText: 'Whole business' })).toHaveCount(2);
  await expect(history.getByRole('row').filter({ hasText: 'Whole business' }).filter({ hasText: '33ABCDE1234F1Z5' })).toContainText('Today');
  await shot(page, 'gst-13-gstin-history');

  await page.goto(`/app/print/sale/${((await sale.json()) as { id: string }).id}`);
  await expect(page.locator('.gdf-doc').first()).toContainText('GSTIN: 33AAACT1234F1Z5');
});

test('a shop under composition gives bills of supply, and is not sold to another state', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const headers = { 'x-gdf-client': 'web' };
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'growth', organization: { name: `Bill of Supply ${stamp}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu', gstin: '33AAACT1234F1Z5' }, owner: { name: 'Kavya', email: `supply-${stamp}@example.test`, password: PASSWORD } } });
  expect(reg.status()).toBe(201);
  const auth = { ...headers, authorization: `Bearer ${((await reg.json()) as { accessToken: string }).accessToken}` };
  const branch = ((await (await page.request.get('/api/v1/branches', { headers: auth })).json()) as { items: { id: string }[] }).items[0]!;
  const item = (await (await page.request.post('/api/v1/products', { headers: auth, data: { name: 'Stitching', kind: 'service', hsn: '998822', salePriceMinor: 105_000, taxRate: 500, priceIncludesTax: true } })).json()) as { id: string };
  expect((await page.request.post('/api/v1/registers/open', { headers: auth, data: { branchId: branch.id, openingFloatMinor: 0 } })).status()).toBe(201);
  const sell = async (over: object = {}) => page.request.post('/api/v1/sales', { headers: { ...auth, 'idempotency-key': `${stamp}-${Math.random()}` }, data: { branchId: branch.id, lines: [{ productId: item.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 105_000 }], ...over } });

  await page.goto('/app/settings');
  await expect(page.getByLabel('GST scheme')).toHaveValue('regular');
  await page.getByLabel('GST scheme').selectOption('composition');
  await expect(page.getByText(/You cannot sell to other states. You still have to pay tax on your turnover yourself/)).toBeVisible();
  await expect(page.getByText(/every registration under your PAN, in all states/)).toBeVisible();
  await expect(page.getByText(/ITC-01 and ITC-03/)).toBeVisible();
  // First the conditions, then the address that the bill has to show.
  const save = page.getByRole('button', { name: 'Save profile' });
  await save.click();
  await expect(page.getByText('Confirm the conditions first')).toBeVisible();
  await page.getByLabel(/All of this is so/).scrollIntoViewIfNeeded();
  await shot(page, 'gst-14-scheme');
  await page.getByLabel(/All of this is so/).check();
  await save.click();
  await expect(page.getByText('Needed on the bills of Main branch')).toBeVisible();
  await page.getByLabel('Address line 1').fill('12 Main Road');
  await save.click();
  await expect(page.getByText('Organisation profile saved')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('GST scheme')).toHaveValue('composition');

  const sale = await sell();
  expect(sale.status()).toBe(201);
  await page.goto(`/app/print/sale/${((await sale.json()) as { id: string }).id}`);
  const doc = page.locator('.gdf-doc').first();
  await expect(doc).toContainText(/bill of supply/i);
  await expect(doc).toContainText('composition taxable person, not eligible to collect tax on supplies');
  for (const part of ['12 Main Road', 'GSTIN: 33AAACT1234F1Z5', '998822', `For Bill of Supply ${stamp}`, 'Authorised signatory']) await expect(doc).toContainText(part);
  await expect(doc).not.toContainText(/CGST|SGST|tax invoice/i);
  await shot(page, 'gst-15-bill-of-supply');

  const far = (await (await page.request.post('/api/v1/customers', { headers: auth, data: { name: 'Bengaluru Lights', phone: '9876543211', gstin: '29ABCDE1234F1Z5' } })).json()) as { id: string };
  const refused = await sell({ customerId: far.id });
  expect(refused.status()).toBe(409);
  expect(JSON.stringify(await refused.json())).toMatch(/another state/);
  await page.goto('/app/financials');
  await page.getByRole('tab', { name: 'GST summary' }).click();
  await expect(page.getByText(/Bills of supply in this period/)).toContainText('₹1,050.00');
});
