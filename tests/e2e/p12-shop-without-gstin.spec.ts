/** A shop without a GSTIN: the GST on a supplier's bill is part of the cost, from the form to the reports. And what the item form points out about shoe prices. */
import type { Page } from '@playwright/test';
import { expect, PASSWORD, SHOTS, test } from './fixtures';

const headers = { 'x-gdf-client': 'web' };
/** A new shop without a GSTIN. */
async function shop(page: Page) {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'growth', organization: { name: `Shop ${tag}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Meena S', email: `owner-${tag}@example.test`, password: PASSWORD } } });
  expect(reg.status(), await reg.text()).toBe(201);
  return caller(page, await reg.json());
}
async function caller(page: Page, { accessToken }: { accessToken: string }) {
  const auth = { ...headers, authorization: `Bearer ${accessToken}` };
  const call = async (path: string, data?: object) => {
    const r = data ? await page.request.post(`/api/v1${path}`, { headers: auth, data }) : await page.request.get(`/api/v1${path}`, { headers: auth });
    expect(r.status(), await r.text()).toBeLessThan(300);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await r.json()) as any;
  };
  return { call, branchId: (await call('/branches')).items[0].id as string };
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [n, viewport] of [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test.describe(n, () => {
    test.use({ viewport, actionTimeout: 10_000 });

    test('GST on a purchase goes into the cost, and nothing is offered as credit', async ({ page, consoleErrors: _ }) => {
      const { call } = await shop(page);
      await call('/suppliers', { name: 'Kumar Traders', gstin: '33ABCDE1234F1Z5' });
      const lamp = await call('/products', { name: 'Lamp', salePriceMinor: 50_000, taxRate: 1800 });
      await page.goto('/app/purchases/new');
      await page.getByPlaceholder('Supplier name').fill('Kumar');
      await page.getByRole('listbox').getByRole('option').first().click();
      await page.getByPlaceholder('Search item, SKU or barcode').first().fill('Lamp');
      await page.getByRole('listbox').getByRole('option').first().click();
      await page.getByLabel('Quantity', { exact: true }).fill('10');
      await page.getByLabel('Rate before GST').fill('100');
      await expect(page.getByText('GST, part of the cost')).toBeVisible();
      await expect(page.getByText(/You have no GSTIN, so this GST cannot be claimed/)).toBeVisible();
      await page.getByText('GST, part of the cost').scrollIntoViewIfNeeded();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p12-purchase-${n}.png` });
      await page.getByRole('button', { name: 'Post receipt' }).click();
      await page.waitForURL(/\/app\/purchases\/[0-9a-f]{8}-/);
      await expect(page.getByText('GST on the bill, by rate')).toBeVisible();
      await expect(page.getByText(/no credit was taken/)).toBeVisible();
      await expect(page.getByText('₹1,180.00').first()).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p12-receipt-${n}.png` });
      expect((await call(`/products/${lamp.id}`)).product).toMatchObject({ avgCostMinor: 11_800, purchasePriceMinor: 10_000 });
      const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      expect(await call(`/financials/gst?from=${day(-1)}&to=${day(1)}`)).toMatchObject({ inputTaxMinor: 0, inward: [] });
      // The next bill starts from the price before GST again.
      await page.goto('/app/purchases/new');
      await page.getByPlaceholder('Search item, SKU or barcode').first().fill('Lamp');
      await page.getByRole('listbox').getByRole('option').first().click();
      await expect(page.getByLabel('Rate before GST')).toHaveValue(/^100(\.00)?$/);
    });

    test('an expense is booked with its GST', async ({ page, consoleErrors: _ }) => {
      await shop(page);
      await page.goto('/app/expenses');
      await page.getByRole('button', { name: 'Record expense' }).first().click();
      const form = page.getByRole('dialog', { name: 'Record expense' });
      await expect(form.getByText(/You have no GSTIN, so the GST in it is part of the expense/)).toBeVisible();
      await form.getByLabel('Bill total (incl. GST)').fill('1180');
      await form.getByLabel('GST on bill').fill('180');
      await expect(form.getByText('Expense booked: ₹1,180.00')).toBeVisible();
    });

    test('a shoe price between the two clean ones and a wrong HSN are pointed out, and a shoe quotation is billed without a question', async ({ page, consoleErrors: _ }) => {
      const { call, branchId } = await caller(page, await (await page.request.post('/api/v1/auth/login', { headers, data: { email: 'owner@nadaifootwear.demo', password: PASSWORD } })).json());
      const tag = `${n}${Date.now().toString(36)}`;
      await page.goto('/app/products');
      await page.getByRole('button', { name: 'New style' }).first().click();
      const form = page.getByRole('dialog', { name: /New style/ });
      await form.getByLabel('Selling price', { exact: true }).fill('2700');
      await expect(form.getByText(/₹2,625 or less has 5%/)).toBeVisible();
      await form.getByLabel('HSN / SAC').fill('6406');
      await expect(form.getByText(/not for parts of shoes such as insoles/)).toBeVisible();
      await form.getByText(/₹2,625 or less has 5%/).scrollIntoViewIfNeeded();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p12-notice-${n}.png` });
      await form.getByLabel('Selling price', { exact: true }).fill('2625');
      await form.getByLabel('HSN / SAC').fill('6403');
      await expect(form.getByRole('status')).toHaveCount(0);

      const boot = await call('/products', { name: `Boot ${tag}`, salePriceMinor: 300_000, priceIncludesTax: false, taxRate: 500, trackInventory: false, details: { gstByPrice: true } });
      const customer = await call('/customers', { name: `Ravi ${tag}`, phone: `9${String(Date.now()).slice(-9)}` });
      const q = await call('/quotations', { branchId, customerId: customer.id, validUntil: '2099-01-01', lines: [{ productId: boot.id, qtyMilli: 1000 }] });
      for (const status of ['sent', 'accepted']) await call(`/quotations/${q.id}/status`, { status });
      await page.goto('/app/quotations');
      await page.getByText(`Ravi ${tag}`).first().click();
      await page.getByRole('button', { name: 'Create invoice' }).click();
      const raise = page.getByRole('button', { name: 'Raise invoice' });
      await expect(raise).toBeEnabled();
      await expect(page.getByText('Covers the amount')).toBeVisible();
      await expect(page.getByText('GST rate changed since this quotation')).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/p12-quotation-${n}.png` });
      await raise.click();
      await expect(page.getByText(/is posted: stock moved out/)).toBeVisible();
    });
  });
}
