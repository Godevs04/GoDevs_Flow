/** One delivery is saved once; orders can be made compulsory; and a customer's page keeps to the person's branches. */
import type { Page } from '@playwright/test';
import { expect, tenantLogin, test } from './fixtures';

const bill = `E2E/${Date.now()}`;
async function receive(page: Page, billNo: string, count = '7') {
  await page.goto('/app/purchases/new');
  await page.getByPlaceholder('Supplier name').fill('a');
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.getByPlaceholder('Search item, SKU or barcode').first().fill('Salted potato');
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.getByLabel('Quantity').first().fill(count);
  await page.getByLabel('Rate before GST').first().fill('14');
  const batch = page.getByLabel('Batch number').first();
  if (await batch.count()) { await batch.fill('E2E-B1'); await page.getByLabel('Expiry date').first().fill('2027-09-30'); }
  await page.getByLabel(/^Supplier invoice no/).fill(billNo);
  await page.getByRole('button', { name: 'Post receipt' }).click();
}
const SAVED = /\/app\/purchases\/[0-9a-f]{8}-[0-9a-f-]{27}$/;

test('a delivery entered twice is asked about, and saved again only with a reason', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@nilgirifresh.demo');
  await receive(page, bill);
  await page.waitForURL(SAVED);
  const first = page.url();

  // The same bill typed a little differently, with another count.
  await receive(page, bill.toLowerCase().replace('/', ' - '), '8');
  const question = page.getByRole('alertdialog', { name: 'Is this the same delivery?' });
  await expect(question).toBeVisible();
  await expect(question.getByText('Same bill number')).toBeVisible();
  await expect(question.getByRole('link')).toHaveAttribute('href', new URL(first).pathname);
  await page.screenshot({ path: 'tests/e2e/screenshots/p4-same-delivery.png' });
  const other = question.getByRole('button', { name: 'No, another delivery' });
  await expect(other).toBeDisabled();
  await question.getByRole('button', { name: /^Yes/ }).click();
  await expect(question).toHaveCount(0);
  expect(page.url()).toContain('/purchases/new');

  await page.getByRole('button', { name: 'Post receipt' }).click();
  await question.getByLabel(/how do you know/).fill('Second van for the same bill');
  await other.click();
  await page.waitForURL(SAVED);
  expect(page.url()).not.toBe(first);
});

test('with orders compulsory, goods cannot be entered without one until it is switched off', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@nilgirifresh.demo');
  const box = page.getByLabel(/Goods come in only against a purchase order/);
  const set = async (on: boolean) => {
    await page.goto('/app/settings');
    await box.setChecked(on);
    // Saving renews the session. Leaving before that has ended would sign the user out.
    const renewed = page.waitForResponse('**/auth/refresh');
    await page.getByRole('button', { name: 'Save billing settings' }).click();
    await (await renewed).finished();
  };
  await set(true);
  try {
    await page.goto('/app/purchases/new');
    await expect(page.getByText('Choose the order these goods came for')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post receipt' })).toHaveCount(0);
  } finally { await set(false); }
  await page.goto('/app/purchases/new');
  await expect(page.getByRole('button', { name: 'Post receipt' })).toBeVisible();
});

test('a cashier of one branch is told that a customer page shows that branch only', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'cashier@nilgirifresh.demo');
  await page.goto('/app/customers');
  await page.locator('tbody tr').first().click();
  await expect(page.getByText('Purchases at your branches')).toBeVisible();
  await expect(page.getByText('Your branches only.')).toBeVisible();
});
