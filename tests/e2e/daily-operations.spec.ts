import { expect, shot, tenantLogin, test } from './fixtures';

/**
 * A day at the counter, per industry: the success measure is that real businesses can run on GoDevsFlow
 * without a spreadsheet or another billing system. Runs against `pnpm db:seed:reset` data.
 */

test('boutique cashier bills two items for cash and prints the receipt', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'cashier@vastra.demo');
  await page.goto('/app/pos');
  const scan = page.getByLabel('Scan or search items');
  await scan.fill('Chiffon dupatta');
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Chiffon dupatta');
  await scan.press('Enter');
  await scan.fill('Oxidised jhumka');
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Oxidised jhumka');
  await scan.press('Enter');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await shot(page, 'ops-01-pos-cart');

  await page.keyboard.press('F9');
  const pay = page.getByRole('alertdialog', { name: 'Take payment' });
  await expect(pay).toBeVisible();
  await pay.getByRole('button', { name: 'Complete sale' }).click();
  const done = page.getByRole('alertdialog', { name: 'Sale saved' });
  await expect(done).toContainText(/INV\/\d\d-\d\d\/\d{5}/);
  await shot(page, 'ops-02-pos-saved');

  await done.getByRole('button', { name: 'Open invoice' }).click();
  await expect(page.getByText('GST summary')).toBeVisible();
  const href = page.url().replace('/app/sales/', '/app/print/sale/');
  await page.goto(href);
  await expect(page.getByText('Tax Invoice').first()).toBeVisible();
  await expect(page.getByText(/In words:/).first()).toBeVisible();
  await shot(page, 'ops-03-receipt');
  expect(consoleErrors).toEqual([]);
});

test('restaurant: seat a table, send KOT, kitchen marks ready live, bill settles and frees the table', async ({ page, browser, consoleErrors }) => {
  await tenantLogin(page, 'cashier@annapoorna.demo');
  await page.goto('/app/restaurant');
  const free = page.getByRole('button', { name: /^Table \S+, Free$/ }).first();
  const tableName = (await free.getAttribute('aria-label'))!.match(/^Table (\S+),/)![1];
  await free.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Open order' }).click();
  await page.waitForURL(/\/app\/restaurant\/order\//);

  await page.getByLabel('Search menu').fill('Filter coffee');
  await page.getByLabel('Search menu').press('Enter');
  await page.getByLabel('Search menu').fill('Idli');
  await page.getByLabel('Search menu').press('Enter');
  await page.getByRole('button', { name: /Send KOT/ }).click();
  await expect(page.getByText(/KOT\/RSP\//).first()).toBeVisible();

  // kitchen screen in a separate browser: the ticket arrives and is bumped
  const kitchenCtx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 900 } });
  const kitchen = await kitchenCtx.newPage();
  await tenantLogin(kitchen, 'kitchen@annapoorna.demo');
  await kitchen.goto('/app/kitchen');
  await expect(kitchen.getByText('Live', { exact: true })).toBeVisible({ timeout: 10_000 });
  const tickets = kitchen.locator('article').filter({ has: kitchen.getByText(`Table ${tableName}`, { exact: true }) });
  await expect(tickets).toHaveCount(2, { timeout: 15_000 }); // coffee → beverages, idli → dosa counter
  for (let left = 2; left > 0; left--) {
    await expect(tickets.getByRole('button', { name: 'All ready' })).toHaveCount(left);
    await tickets.getByRole('button', { name: 'All ready' }).first().click();
  }
  await expect(tickets.getByRole('button', { name: 'Picked up' })).toHaveCount(2);
  await shot(kitchen, 'ops-04-kitchen');
  await kitchenCtx.close();

  // the waiter's screen shows it ready without a reload (socket push or 20 s poll)
  await expect(page.getByText(/^Ready/).first()).toBeVisible({ timeout: 25_000 });
  await page.getByRole('button', { name: /^Bill/ }).click();
  const bill = page.getByRole('alertdialog', { name: /Bill table/ });
  await expect(bill.getByText('CGST + SGST')).toBeVisible();
  await bill.getByRole('button', { name: /^Settle/ }).click();
  await expect(page.getByRole('alertdialog', { name: 'Bill settled' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to floor' }).click();
  await page.waitForURL(/\/app\/restaurant$/);
  await expect(page.getByRole('button', { name: `Table ${tableName}, Free` })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('pharmacy refuses a Schedule H sale without a prescription, then records it', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'cashier@sanjeevani.demo');
  await page.goto('/app/pos');
  const scan = page.getByLabel('Scan or search items');
  await scan.fill('Metformin');
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Metformin');
  await scan.press('Enter');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.keyboard.press('F9');
  const pay = page.getByRole('alertdialog', { name: 'Take payment' });
  await expect(pay.getByText(/Prescription required/)).toBeVisible();
  await pay.getByLabel('Doctor').fill('Dr. K. Senthil');
  await pay.getByLabel('Rx number').fill('RX-2026-1219');
  await pay.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Sale saved' })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('supermarket receives a batch from a supplier and the stock ledger shows it', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@nilgirifresh.demo');
  await page.goto('/app/purchases/new');
  await page.getByPlaceholder('Supplier name').fill('a');
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.getByPlaceholder('Search item, SKU or barcode').first().fill('Sambar powder');
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.getByLabel('Quantity').first().fill('24');
  // Its own bill: without a number, the same goods entered by an earlier run would be asked about.
  await page.getByLabel(/^Supplier invoice no/).fill(`OPS/${Date.now()}`);
  await shot(page, 'ops-05-grn-entry');
  await page.getByLabel('Batch number').first().fill('SP-E2E-01');
  await page.getByLabel('Expiry date').first().fill('2027-09-30');
  await page.getByLabel('Rate before GST').first().fill('58');
  await page.getByRole('button', { name: 'Post receipt' }).click();
  await page.waitForURL(/\/app\/purchases\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  await expect(page.getByText('Sambar powder')).toBeVisible();
  await page.goto('/app/stock/movements');
  await expect(page.getByText('Sambar powder').first()).toBeVisible();
  expect(consoleErrors).toEqual([]);
});
