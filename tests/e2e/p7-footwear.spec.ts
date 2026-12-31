/** Shoes by size and colour, from the first style to the size report, and orders of dealers. */
import type { Locator, Page } from '@playwright/test';
import { expect, SHOTS, tenantLogin, test } from './fixtures';

const OWNER = 'owner@nadaifootwear.demo';
const tag = String(Date.now()).slice(-6);
const style = `Trail ${tag}`;
const size = (colour: string, n: number) => `${style} — ${colour} / ${n}`;
const dialog = (page: Page, name: string | RegExp) => page.getByRole('alertdialog', { name });
const drawer = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
const pick = async (page: Page, box: Locator, text: string, option = text) => { await box.fill(text); await page.getByRole('listbox').getByRole('option').filter({ hasText: option }).first().click(); };
let styleUrl = '';

/** What the page of the style says for one size, at all locations or one. */
async function counted(page: Page, view: 'In stock' | 'Free' | 'Quarantine', colour: string, n: number, place = '') {
  await page.goto(styleUrl);
  await expect(page.getByRole('button', { name: `Open ${size(colour, n)}` })).toBeVisible();
  await page.getByRole('tab', { name: view, exact: true }).click();
  if (place) await page.getByLabel('Location').selectOption({ label: place });
  return Number((await page.getByRole('button', { name: `Open ${size(colour, n)}` }).innerText()).trim());
}

test.describe.serial('a shoe shop', () => {
  test('makes a style with its sizes, each with a code of its own', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/products');
    await page.getByRole('button', { name: 'New style' }).click();
    const form = drawer(page, /New style/);
    await form.getByLabel('Name', { exact: true }).fill(style);
    await form.getByLabel(/^SKU/).fill(`TR${tag}`);
    await form.getByLabel('Selling price', { exact: true }).fill('2000');
    await form.getByLabel(/^MRP \(/).fill('2500');
    await form.getByLabel('GST rate').selectOption({ label: '5%' });
    await form.getByLabel(/^Article number/).fill(`ART-${tag}`);
    await form.getByRole('button', { name: 'Save item' }).click();
    await expect(form).toHaveCount(0);
    await page.getByPlaceholder('Name, SKU, barcode or generic').fill(style);
    await page.getByText(style, { exact: true }).first().click();
    await page.waitForURL(/\/app\/products\/[0-9a-f-]{36}$/);
    styleUrl = page.url();
    await page.getByRole('button', { name: 'Make variants' }).click();
    const make = dialog(page, 'Make variants');
    const values = make.getByLabel('Values');
    await values.nth(0).fill('Black, Blue');
    await values.nth(1).fill('6, 7, 8, 9, 10');
    await make.getByRole('button', { name: 'Create 10 variants' }).click();
    await expect(make).toHaveCount(0);
    await page.getByRole('button', { name: 'Prices and codes' }).click();
    const codes = dialog(page, /^Prices and codes/);
    await expect(codes.getByLabel(/^SKU of .*Black.*7/)).toHaveValue(`TR${tag}-BLK-07`);
    await page.screenshot({ path: `${SHOTS}/p7-codes.png` });
  });

  test('orders by size, and what did not come stays open on the order', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/purchase-orders/new');
    await pick(page, page.getByPlaceholder('Supplier name'), 'Ambur');
    await pick(page, page.getByPlaceholder('Search item, SKU or barcode').first(), style);
    const sizes = dialog(page, new RegExp(style));
    for (const [n, q] of [[6, 5], [7, 10], [8, 20], [9, 15], [10, 10]] as const) await sizes.getByLabel(`Quantity of ${size('Black', n)}`).fill(String(q));
    await expect(sizes.getByText('60 pair').first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/p7-order-sizes.png` });
    await sizes.getByRole('button', { name: 'Add to the order' }).click();
    await expect(page.getByLabel('Quantity', { exact: true })).toHaveCount(5);
    for (let i = 0; i < 5; i++) await page.getByLabel('Rate before GST').nth(i).fill('700');
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await page.waitForURL(/\/purchase-orders\/[0-9a-f-]{36}$/);
    const order = page.url();
    await page.getByRole('button', { name: 'Approve' }).click();
    await dialog(page, /^Approve PO/).getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('button', { name: 'Receive goods' }).click();
    await page.waitForURL(/purchases\/new/);
    await expect(page.getByLabel('Quantity', { exact: true })).toHaveCount(5);
    for (const [i, q] of [5, 10, 18, 15, 8].entries()) await page.getByLabel('Quantity', { exact: true }).nth(i).fill(String(q));
    await page.getByLabel(/^Supplier invoice no/).fill(`AST/${tag}`);
    await page.getByRole('button', { name: 'Post receipt' }).click();
    await page.waitForURL(/\/purchases\/[0-9a-f-]{36}$/);
    await page.goto(order);
    await expect(page.getByText(/Partly received|Partially received/i).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/p7-order-short.png` });
    expect(await counted(page, 'In stock', 'Black', 8)).toBe(18);
    expect(await counted(page, 'In stock', 'Blue', 8)).toBe(0);
  });

  test('sells a size at the counter and exchanges it, and both sizes are right after it', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/pos');
    const scan = page.getByLabel('Scan or search items');
    await scan.fill(style);
    await expect(page.getByRole('listbox').getByRole('option').first()).toContainText(style);
    await page.getByRole('listbox').getByRole('option').filter({ hasText: style }).first().click();
    const sizes = dialog(page, style);
    if (await sizes.isVisible().catch(() => false) || await sizes.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
      await page.screenshot({ path: `${SHOTS}/p7-counter-sizes.png` });
      await sizes.getByRole('button', { name: new RegExp(`Black / 8, 18 free here`) }).click();
    }
    await expect(page.getByLabel(`Quantity of ${size('Black', 8)}`)).toBeVisible();
    await page.keyboard.press('F9');
    const pay = dialog(page, 'Take payment');
    await pay.getByRole('button', { name: 'Full' }).first().click();
    await pay.getByRole('button', { name: 'Complete sale' }).click();
    await dialog(page, 'Sale saved').getByRole('button', { name: 'Open invoice' }).click();
    await page.waitForURL(/\/app\/sales\/[0-9a-f-]{36}$/);
    const bill = (await page.getByRole('heading', { level: 1 }).innerText()).replace(/^Bill\s+/, '').trim();
    expect(await counted(page, 'In stock', 'Black', 8)).toBe(17);

    // Another day at the counter: only the number on the paper bill is known.
    await page.goto('/app/sales');
    await page.getByRole('button', { name: 'Return by bill number' }).click();
    const find = dialog(page, 'Return or exchange');
    await find.getByLabel('Bill number').fill(bill);
    await find.getByRole('button', { name: 'Find the bill' }).click();
    await find.getByRole('button', { name: 'Exchange' }).click();
    const change = dialog(page, /^Exchange from/);
    await change.getByLabel(/^Return quantity for/).fill('1');
    const save = change.locator('footer').getByRole('button').last();
    await expect(save).toBeDisabled();
    await change.getByLabel(/^State of/).selectOption('saleable');
    await change.getByRole('button', { name: 'Choose another size or colour' }).click();
    await dialog(page, style).getByRole('button', { name: /Black \/ 9, 15 free here/ }).click();
    await expect(change.getByText('Difference')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/p7-exchange.png` });
    await save.click();
    await expect(page.getByText(/^Exchanged: credit note/)).toBeVisible();
    expect(await counted(page, 'In stock', 'Black', 8)).toBe(18);
    expect(await counted(page, 'In stock', 'Black', 9)).toBe(14);
  });

  test('a branch asks for a size, the main store agrees and sends it, the branch counts what came', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/stock/transfers');
    await page.getByRole('button', { name: 'Ask for stock' }).click();
    const ask = drawer(page, 'Ask for stock');
    const to = ask.getByLabel('To', { exact: true });
    await to.selectOption({ label: (await to.locator('option').allInnerTexts()).find((t) => t.startsWith('Gandhipuram'))! });
    const from = ask.getByLabel('From', { exact: true });
    await from.selectOption({ label: (await from.locator('option').allInnerTexts()).find((t) => t.startsWith('Main store'))! });
    await pick(page, ask.getByPlaceholder('Search item, SKU or barcode').first(), style);
    const sizes = dialog(page, new RegExp(style));
    await sizes.getByLabel(`Quantity of ${size('Black', 8)}`).fill('4');
    await sizes.getByRole('button', { name: 'Add to the transfer' }).click();
    await ask.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(ask).toHaveCount(0);
    const row = page.locator('.divide-y > div').filter({ hasText: `${style} — Black / 8` }).first();
    const step = async (tab: RegExp, button: string, fill?: [RegExp, string]) => {
      await page.getByRole('tab', { name: tab }).click();
      await row.getByRole('button', { name: button, exact: true }).click();
      const d = page.getByRole('alertdialog');
      if (fill) await d.getByLabel(fill[0]).fill(fill[1]);
      await d.locator('footer').getByRole('button').last().click();
      await expect(d).toHaveCount(0);
    };
    await step(/^Asked for/, 'Agree', [/^Send:/, '3']);
    await step(/^To send/, 'Send');
    expect(await counted(page, 'In stock', 'Black', 8)).toBe(15);
    await page.goto('/app/stock/transfers');
    await step(/^In transit/, 'Receive');
    expect(await counted(page, 'In stock', 'Black', 8)).toBe(18);
    expect(await counted(page, 'In stock', 'Black', 8, 'Gandhipuram store, Gandhipuram')).toBe(3);
  });

  test('a returned pair that must be looked at cannot be sold, and the size report shows the sales', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/stock/quarantine');
    await page.getByRole('button', { name: 'Keep goods back' }).click();
    const hold = drawer(page, 'Keep goods back');
    await pick(page, hold.getByPlaceholder('Search item, SKU or barcode'), `TR${tag}-BLK-10`, size('Black', 10));
    await hold.getByLabel('Quantity').fill('1');
    await hold.getByLabel('Reason').fill('Glue on the upper');
    await hold.getByRole('button', { name: 'Keep back' }).click();
    await expect(hold).toHaveCount(0);
    await expect(page.getByText('Glue on the upper').first()).toBeVisible();
    expect(await counted(page, 'In stock', 'Black', 10)).toBe(8);
    expect(await counted(page, 'Free', 'Black', 10)).toBe(7);
    await page.goto('/app/reports?r=sizes');
    await expect(page.getByRole('columnheader', { name: 'Share of sales %' })).toBeVisible();
    await expect(page.getByRole('cell', { name: '8', exact: true }).first()).toBeVisible();
  });
});

test('brings in a list with sizes from a spreadsheet, and gives the list back', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, OWNER);
  await page.goto('/app/products');
  await page.getByRole('button', { name: 'Import' }).click();
  const box = dialog(page, /^Bring in your/);
  const row = (n: number, more = '') => `Peak ${tag},Black,${n},5,1999,2499${more}`;
  const csv = ['Style,Colour,Size,GST,Price,MRP', row(7), row(8), row(9), row(8)].join('\n');
  await box.getByLabel('Choose the CSV file').setInputFiles({ name: 'styles.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(box.getByText('sizes of 1 style')).toBeVisible();
  await expect(box.getByText(`Peak ${tag} — Black / 8 is already in your list`)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/p7-import-sizes.png` });
  await box.getByRole('button', { name: /^Add 3/ }).click();
  await expect(box).toHaveCount(0);
  await page.getByPlaceholder('Name, SKU, barcode or generic').fill(`Peak ${tag}`);
  // Styles of earlier runs have three sizes too: exactly one is left once the search has narrowed the list.
  await expect(page.getByText('3 sizes and colours')).toHaveCount(1);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]);
  const text = await (await import('node:fs/promises')).readFile(await file.path(), 'utf8');
  expect(text.split('\r\n').filter((l) => l.startsWith(`Peak ${tag},Black,`))).toHaveLength(3);
});

test('a dealer order takes the agreed price, keeps the stock and is delivered in two parts', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, OWNER);
  await page.goto('/app/sales-orders');
  await page.getByRole('button', { name: 'New order' }).click();
  const form = drawer(page, 'New sales order');
  await pick(page, form.getByPlaceholder('Customer name or phone'), 'Erode Foot');
  await form.getByLabel(/^Their order number/).fill(`EFP-${tag}`);
  const add = async (name: string, counts: [string, number][]) => {
    await pick(page, form.getByPlaceholder('Search item, SKU or barcode').last(), name);
    const sizes = dialog(page, new RegExp(name));
    for (const [v, n] of counts) await sizes.getByLabel(`Quantity of ${name} — ${v}`).fill(String(n));
    await sizes.getByRole('button', { name: 'Add to the order' }).click();
    await expect(sizes).toHaveCount(0);
  };
  await add('City Oxford', [['Brown / 7', 2], ['Brown / 8', 2]]);
  await expect(form.getByText('₹1,820.00').or(form.locator('input[value="1820.00"]')).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/p7-dealer-order.png` });
  await form.getByRole('button', { name: 'Save order' }).click();
  await expect(form).toHaveCount(0);
  // The saved order opens by itself.
  const open = drawer(page, /^SO\//);
  await expect(open.getByText(`Their ref. EFP-${tag}`)).toBeVisible();
  await open.getByRole('button', { name: 'Confirm and keep stock' }).click();
  await expect(open.getByText('Confirmed', { exact: true })).toBeVisible();
  await open.getByRole('button', { name: 'Deliver and bill' }).click();
  const deliver = dialog(page, /^Deliver SO/);
  await deliver.getByLabel(/^Deliver City Oxford — Brown \/ 8/).fill('1');
  await deliver.getByRole('button', { name: 'Make the bill' }).click();
  await expect(page.getByText('Balance due: ₹5,460.00')).toBeVisible();
  const again = async () => { await page.goto('/app/sales-orders'); await page.getByRole('tab', { name: 'All' }).click(); await page.getByText(`Their ref. EFP-${tag}`).click(); };
  await again();
  await expect(open.getByText('Partly delivered')).toBeVisible();
  await expect(open.getByText(/still owed/).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/p7-dealer-part.png` });
  await open.getByRole('button', { name: 'Deliver and bill' }).click();
  await deliver.getByRole('button', { name: 'Make the bill' }).click();
  await page.waitForURL(/\/app\/sales\/[0-9a-f-]{36}$/);
  await again();
  await expect(open.getByText('Delivered', { exact: true }).first()).toBeVisible();
  await expect(open.getByRole('button', { name: 'Deliver and bill' })).toHaveCount(0);
});
