/** Packed foods by batch: receiving with dates, selling the right batch first, stopping a batch. And no shop sees another. */
import type { Locator, Page } from '@playwright/test';
import { expect, SHOTS, tenantLogin, test } from './fixtures';

const OWNER = 'owner@amirthamdairy.demo';
const tag = String(Date.now()).slice(-6);
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const drawer = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
const dialog = (page: Page, name: string | RegExp) => page.getByRole('alertdialog', { name });
const pick = async (page: Page, box: Locator, text: string) => { await box.fill(text); await page.getByRole('listbox').getByRole('option').filter({ hasText: text }).first().click(); };
const item = `Ghee tin ${tag}`;
const [soon, late] = [`A${tag}`, `B${tag}`];

test.describe.serial('a dairy shop', () => {
  test('makes a pack with its net content', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/products');
    await page.getByRole('button', { name: 'New product' }).click();
    const form = drawer(page, /New product/);
    await form.getByLabel('Name', { exact: true }).fill(item);
    await form.getByLabel('Selling price', { exact: true }).fill('300');
    await form.getByLabel(/^Net content/).fill('500');
    await form.getByLabel(/^Manufacturer/).fill('Pasumai');
    await page.screenshot({ path: `${SHOTS}/p7-food-item.png` });
    await form.getByRole('button', { name: 'Save item' }).click();
    await expect(form).toHaveCount(0);
  });

  test('receives two batches without an order, and sells the one that expires first', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    for (const [no, exp, n] of [[late, day(200), '10'], [soon, day(12), '2']] as const) {
      await page.goto('/app/purchases/new');
      await pick(page, page.getByPlaceholder('Supplier name'), 'Pasumai');
      await pick(page, page.getByPlaceholder('Search item, SKU or barcode').first(), item);
      await page.getByLabel('Quantity', { exact: true }).fill(n);
      await page.getByLabel('Rate before GST').fill('240');
      await page.getByLabel('Batch number').fill(no);
      await page.getByLabel('Expiry date').fill(exp);
      await page.getByLabel(/^Supplier invoice no/).fill(`PMF/${no}`);
      if (no === soon) await page.screenshot({ path: `${SHOTS}/p7-food-receipt.png` });
      await page.getByRole('button', { name: 'Post receipt' }).click();
      await page.waitForURL(/\/purchases\/[0-9a-f-]{36}$/);
    }
    await page.goto('/app/pos');
    const scan = page.getByLabel('Scan or search items');
    await scan.fill(item);
    await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(item);
    await scan.press('Enter');
    await expect(page.getByLabel(`Quantity of ${item}`)).toBeVisible();
    await page.keyboard.press('F9');
    const pay = dialog(page, 'Take payment');
    await pay.getByRole('button', { name: 'Full' }).first().click();
    await pay.getByRole('button', { name: 'Complete sale' }).click();
    await dialog(page, 'Sale saved').waitFor();
    await page.goto('/app/expiry');
    await page.getByPlaceholder('Item or batch').fill(soon);
    await expect(page.getByRole('row').filter({ hasText: soon })).toContainText('1 pcs');
    await expect(page.getByRole('row').filter({ hasText: soon })).toContainText('d left');
  });

  test('stops a batch, and the counter cannot sell it', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    for (const no of [soon, late]) {
      await page.goto('/app/expiry');
      await page.getByRole('tab', { name: 'All batches' }).click();
      await page.getByPlaceholder('Item or batch').fill(no);
      await page.getByRole('button', { name: no }).or(page.getByText(no, { exact: true })).first().click();
      const batch = drawer(page, `Batch ${no}`);
      await expect(batch.getByText('Came with')).toBeVisible();
      await batch.getByPlaceholder('Reason').fill('Supplier letter of today');
      await batch.getByRole('button', { name: no === soon ? 'Recall' : 'Keep back' }).click();
      await expect(batch.getByRole('button', { name: 'Put back on sale' })).toBeVisible();
      if (no === soon) await page.screenshot({ path: `${SHOTS}/p7-batch-recalled.png` });
    }
    await page.goto('/app/pos');
    const scan = page.getByLabel('Scan or search items');
    await scan.fill(item);
    await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(item);
    await scan.press('Enter');
    await page.keyboard.press('F9');
    const pay = dialog(page, 'Take payment');
    if (await pay.isVisible().catch(() => false)) {
      await pay.getByRole('button', { name: 'Full' }).first().click();
      await pay.getByRole('button', { name: 'Complete sale' }).click();
    }
    await expect(page.getByText(/Not enough|unexpired|not for sale|kept back|quarantine/i).first()).toBeVisible();
    await expect(dialog(page, 'Sale saved')).toHaveCount(0);
  });
});

test('neither shop can open the goods, batches, orders or reports of the other', async ({ browser, playwright: _p }) => {
  const api = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
  const session = async (email: string) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const token = page.waitForResponse((r) => r.url().endsWith('/auth/login') && r.status() === 200);
    await tenantLogin(page, email);
    const { accessToken } = (await (await token).json()) as { accessToken: string };
    const call = async (path: string, init: { method?: string; data?: unknown } = {}) => {
      const r = await ctx.request.fetch(api + path, { ...init, headers: { authorization: `Bearer ${accessToken}` } });
      return { status: r.status(), body: await r.json().catch(() => ({})) };
    };
    return { call, close: () => ctx.close() };
  };
  const [shoes, food] = [await session('owner@nadaifootwear.demo'), await session(OWNER)];
  const shoe = (await shoes.call('/products?q=Runner&limit=1')).body.items[0].id as string;
  const order = (await shoes.call('/sales-orders')).body.items[0].id as string;
  const list = (await shoes.call('/price-lists')).body.items[0].id as string;
  const batch = (await food.call('/stock/batches?all=true')).body.items[0].batchId as string;
  for (const path of [`/products/${shoe}`, `/products/${shoe}/grid`]) expect((await food.call(path)).status, path).toBe(404);
  for (const path of [`/sales-orders/${order}`, `/price-lists/${list}`]) expect([403, 404], path).toContain((await food.call(path)).status);
  expect((await shoes.call(`/stock/batches/${batch}`)).status).toBe(404);
  expect((await shoes.call(`/stock/batches/${batch}/status`, { method: 'POST', data: { status: 'recalled', reason: 'Not mine to stop' } })).status).toBe(404);
  expect((await food.call(`/products/${shoe}/grid`, { method: 'PATCH', data: { items: [{ id: shoe, salePriceMinor: 100 }] } })).status).toBe(404);
  expect((await food.call('/products?q=Runner')).body.items).toHaveLength(0);
  // Both of these demo shops may use dealer classes; a shop without them is refused by the server, not only in the menu.
  // (What Growth has after switching wholesale on is in p5-entitlements.test.ts.)
  const growth = await session('owner@vastra.demo');
  expect((await growth.call('/dealer-classes')).status).toBe(403);
  expect((await growth.call('/dealer-classes', { method: 'POST', data: { name: 'Gold' } })).status).toBe(403);
  await shoes.close(); await food.close(); await growth.close();
});
