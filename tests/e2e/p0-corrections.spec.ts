import type { Page } from '@playwright/test';
import { expect, shot, tenantLogin, test } from './fixtures';

/** Billing counter safety and corrections, against the real API. */

const scanItem = async (page: Page, name: string) => {
  const scan = page.getByLabel('Scan or search items');
  await scan.fill(name);
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(name);
  await scan.press('Enter');
  await expect(page.locator('tbody tr').filter({ hasText: name })).toHaveCount(1);
};

test('a bill survives a reload, and a lost reply never makes a second bill', async ({ page }) => {
  await tenantLogin(page, 'cashier@vastra.demo');
  await page.goto('/app/pos');
  await scanItem(page, 'Chiffon dupatta');
  await page.reload();
  await expect(page.locator('tbody tr')).toHaveCount(1);

  // The server saves the sale, but its first answer never arrives.
  const saved: string[] = [];
  await page.route('**/api/v1/sales', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const r = await route.fetch();
    saved.push(((await r.json()) as { number: string }).number);
    return saved.length === 1 ? route.abort() : route.fulfill({ response: r });
  });
  await page.keyboard.press('F9');
  await page.getByRole('button', { name: 'Complete sale' }).click();
  const asked = page.getByRole('alertdialog', { name: 'Was this bill saved?' });
  await expect(asked).toBeVisible();
  await page.reload();
  await expect(asked).toBeVisible();
  await shot(page, 'p0-01-unconfirmed');
  await asked.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Sale saved' })).toContainText(saved[0]!);
  expect(saved).toHaveLength(2);
  expect(saved[1]).toBe(saved[0]);
});

test('the next cashier on the same computer does not see the last one\'s bill', async ({ page }) => {
  await tenantLogin(page, 'cashier@vastra.demo');
  await page.goto('/app/pos');
  await scanItem(page, 'Chiffon dupatta');
  await page.request.post('/api/v1/auth/logout', { headers: { 'x-gdf-client': 'web' } });
  await tenantLogin(page, 'owner@vastra.demo');
  await page.goto('/app/pos');
  await expect(page.getByText('Scan a barcode or type an item name')).toBeVisible();
  await page.request.post('/api/v1/auth/logout', { headers: { 'x-gdf-client': 'web' } });
  await tenantLogin(page, 'cashier@vastra.demo');
  await page.goto('/app/pos');
  await expect(page.locator('tbody tr')).toHaveCount(1);
});

test('a receipt entered by mistake is cancelled and stays on record', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  const auth = ((await (await page.request.post('/api/v1/auth/refresh', { headers: { 'x-gdf-client': 'web' } })).json()) as { accessToken: string }).accessToken;
  const post = async (path: string, data: object) => (await (await page.request.post(`/api/v1${path}`, { headers: { authorization: `Bearer ${auth}`, 'x-gdf-client': 'web' }, data })).json()) as { id: string; number: string };
  const customer = await post('/customers', { name: `E2E correction ${Date.now()}` });
  const receipt = await post(`/customers/${customer.id}/receipts`, { amountMinor: 50_000, method: 'cash' });
  await page.goto(`/app/customers/${customer.id}`);
  await page.getByRole('tab', { name: /Payments/ }).click();
  await page.getByRole('row', { name: new RegExp(receipt.number) }).getByRole('button', { name: 'Cancel' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Reason').fill('Entered for the wrong customer');
  await shot(page, 'p0-02-cancel-receipt');
  await dialog.getByRole('button', { name: 'Cancel receipt' }).click();
  await expect(page.getByRole('row', { name: new RegExp(receipt.number) })).toContainText('Cancelled');
  await shot(page, 'p0-03-receipt-cancelled');
  expect(consoleErrors).toEqual([]);
});
