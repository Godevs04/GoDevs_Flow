/** Figures that are right without anyone knowing why: a count during sales, GST that follows the price, a supplier without a GSTIN, and numbers GST accepts. */
import type { Page } from '@playwright/test';
import { expect, PASSWORD, SHOTS, test } from './fixtures';

const headers = { 'x-gdf-client': 'web' };
async function shop(page: Page, industry: string) {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'growth', organization: { name: `Shop ${tag}`, industry, city: 'Erode', state: 'Tamil Nadu', gstin: '33AAACT1234F1Z5' }, owner: { name: 'Meena', email: `p11.${tag}@example.test`, password: PASSWORD } } });
  expect(reg.status(), await reg.text()).toBe(201);
  const call = caller(page, await reg.json());
  const branchId = (await call('/branches')).items[0].id as string;
  const warehouseId = (await call('/warehouses')).items[0].id as string;
  await call('/registers/open', { branchId, openingFloatMinor: 0 });
  return { call, branchId, warehouseId };
}
function caller(page: Page, { accessToken }: { accessToken: string }) {
  const auth = { ...headers, authorization: `Bearer ${accessToken}` };
  return async (path: string, data?: object) => {
    const r = data ? await page.request.post(`/api/v1${path}`, { headers: auth, data }) : await page.request.get(`/api/v1${path}`, { headers: auth });
    expect(r.status(), await r.text()).toBeLessThan(300);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await r.json()) as any;
  };
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [n, viewport] of [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test.describe(n, () => {
    test.use({ viewport, actionTimeout: 10_000 });

    test('goods sold while counting are no difference', async ({ page, consoleErrors: _ }) => {
      const { call, branchId, warehouseId } = await shop(page, 'retail');
      const [soap, oil] = [await call('/products', { name: 'Soap', salePriceMinor: 5000, taxRate: 500 }), await call('/products', { name: 'Oil', salePriceMinor: 9000, taxRate: 500 })];
      await call('/stock/adjustments', { warehouseId, reason: 'opening', lines: [soap, oil].map((p: { id: string }) => ({ productId: p.id, qtyMilli: 10_000, unitCostMinor: 3000 })) });
      const count = await call('/stock/counts', { warehouseId });
      await page.goto(`/app/stock/counts/${count.id}`);
      const box = page.getByLabel('Counted Soap');
      await expect(box).toBeVisible();
      await call('/sales', { branchId, lines: [{ productId: soap.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 5000 }] });
      const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/stock/counts/'));
      await box.fill('9');
      await page.getByLabel('Counted Oil').fill('8');
      expect((await saved).status()).toBe(200);
      const row = page.getByRole('row', { name: /Soap/ });
      await expect(row.getByText('matches')).toBeVisible();
      // What was typed in the next line meanwhile is still there.
      await expect(page.getByLabel('Counted Oil')).toHaveValue('8');
      await page.getByRole('heading', { level: 1 }).click();
      await expect(page.getByRole('button', { name: 'Save progress' })).toBeDisabled();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p11-count-${n}.png` });
      await call('/sales', { branchId, lines: [{ productId: soap.id, qtyMilli: 2000 }], payments: [{ method: 'cash', amountMinor: 10_000 }] });
      await page.getByRole('button', { name: 'Post count' }).click();
      await page.getByRole('button', { name: 'Post 1 difference' }).click();
      await expect(page.getByText(/^Posted — differences booked/)).toBeVisible();
      const left = async (id: string) => (await call(`/products/${id}`)).stock.reduce((a: number, s: { qtyMilli: number }) => a + s.qtyMilli, 0);
      expect([await left(soap.id), await left(oil.id)]).toEqual([7000, 8000]);
    });

    test('a shoe has the GST of its price, on the item, the bill and the purchase', async ({ page, consoleErrors: _ }) => {
      const tag = `${n}${Date.now().toString(36)}`;
      const oxford = `Oxford ${tag}`;
      const call = caller(page, await (await page.request.post('/api/v1/auth/login', { headers, data: { email: 'owner@nadaifootwear.demo', password: PASSWORD } })).json());
      await call('/suppliers', { name: `Without ${tag}` });
      await call('/suppliers', { name: `Registered ${tag}`, gstin: '33ABCDE1234F1Z5' });
      await page.goto('/app/products');
      await page.getByRole('button', { name: 'New style' }).first().click();
      const form = page.getByRole('dialog', { name: /New style/ });
      await expect(form.getByLabel('GST rate')).toHaveValue('price');
      await form.getByLabel('Name', { exact: true }).fill(oxford);
      await form.getByLabel('Selling price', { exact: true }).fill('3000');
      await form.getByLabel('GST rate').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/p11-item-${n}.png` });
      await form.getByRole('button', { name: 'Save item' }).click();
      await expect(form).toHaveCount(0);
      await page.getByPlaceholder('Name, SKU, barcode or generic').fill(oxford);
      await page.getByText(oxford, { exact: true }).first().click();
      await expect(page.getByText('5% up to ₹2,500, 18% above')).toBeVisible();

      await page.goto('/app/purchases/new');
      const supplier = async (name: string) => { await page.getByPlaceholder('Supplier name').fill(name); await page.getByRole('listbox').getByRole('option').first().click(); };
      await supplier(`Registered ${tag}`);
      await page.getByPlaceholder('Search item, SKU or barcode').first().fill(oxford);
      await page.getByRole('listbox').getByRole('option').first().click();
      await page.getByLabel('Quantity', { exact: true }).fill('1');
      const [rate, gst] = [page.getByLabel('Rate before GST'), page.getByLabel('GST rate')];
      const shown = () => gst.evaluate((e: HTMLSelectElement) => e.selectedOptions[0]!.textContent);
      await rate.fill('2500');
      await expect.poll(shown).toBe('5% auto');
      await rate.fill('2600');
      await expect.poll(shown).toBe('18% auto');
      await page.getByLabel('Clear').first().click();
      await supplier(`Without ${tag}`);
      await expect(page.getByText(/no GSTIN on record/)).toBeVisible();
      await expect(gst).toBeDisabled();
      await expect.poll(shown).toBe('0%');
      await page.getByText(/no GSTIN on record/).scrollIntoViewIfNeeded();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p11-purchase-${n}.png` });
      await page.getByRole('button', { name: 'Post receipt' }).click();
      await page.waitForURL(/\/app\/purchases\/[0-9a-f]{8}-/);
      await expect(page.getByText('₹2,600.00').first()).toBeVisible();

      await page.goto('/app/pos');
      await page.getByPlaceholder(/scan|search/i).first().fill(oxford);
      await page.getByRole('listbox').getByRole('option').filter({ hasText: oxford }).first().click();
      await expect(page.getByText(/GST 18%/).first()).toBeVisible();
    });

    test('a number longer than GST allows is pointed out, and a click shortens it', async ({ page, consoleErrors: _ }) => {
      await shop(page, 'retail');
      await page.goto('/app/settings');
      const panel = page.locator('section', { has: page.getByRole('heading', { name: 'Bill numbering' }) });
      await expect(panel.getByText(/^INV\/\d\d-\d\d\/00001$/)).toBeVisible();
      await expect(panel.getByRole('alert')).toHaveCount(0);
      await panel.getByLabel('Pattern').first().fill('INV/{BRANCH}/{FY}/{SEQ}');
      await expect(panel.getByRole('alert')).toContainText(/has 20 characters.*at most 16/);
      await panel.scrollIntoViewIfNeeded();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p11-numbers-${n}.png` });
      await panel.getByRole('button', { name: /^Use INV\// }).click();
      await expect(panel.getByRole('alert')).toHaveCount(0);
      await expect(panel.getByText(/^CN\/\d\d-\d\d\/00001$/)).toBeVisible();
    });
  });
}
