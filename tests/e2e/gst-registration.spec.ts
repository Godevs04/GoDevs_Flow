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
