/** Advanced wholesale on Professional: terms by class, price lists with approval, quotation to order, back orders and goods that come back; photos and expiry notices. */
import type { Locator, Page } from '@playwright/test';
import { expect, SHOTS, last90Days, tenantLogin, test } from './fixtures';

const OWNER = 'owner@nadaifootwear.demo';
/** E2E_TAG gives the pictures of the guide a readable name. */
const tag = process.env.E2E_TAG ?? String(Date.now()).slice(-6);
const dialog = (page: Page, name: string | RegExp) => page.getByRole('alertdialog', { name });
const drawer = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
/** A picture once windows have opened and messages are gone. */
const snap = async (page: Page, name: string) => { await page.waitForTimeout(700); await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const pick = async (page: Page, box: Locator, text: string, option = text) => { await box.fill(text); await page.getByRole('listbox').getByRole('option').filter({ hasText: option }).first().click(); };

test.describe.serial('a shoe shop that sells to dealers', () => {
  test('gives a class of dealers its own terms, and the dealer shows them', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/dealers');
    await expect(page.getByRole('button', { name: 'Gold dealers' })).toBeVisible();
    await page.getByRole('button', { name: 'New class' }).click();
    const form = dialog(page, 'New dealer class');
    await form.getByLabel('Name', { exact: true }).fill(`Silver ${tag}`);
    await form.getByLabel(/^Discount %/).fill('3');
    await form.getByLabel(/^Credit days/).fill('20');
    await form.getByRole('button', { name: 'Save class' }).click();
    await expect(form).toHaveCount(0);
    await snap(page, 'p8-dealer-classes');

    await page.goto('/app/customers');
    await page.getByText('Ooty Walkers').first().click();
    await page.getByRole('tab', { name: 'Dealer' }).click();
    await expect(page.getByText('Room for credit')).toBeVisible();
    await expect(page.getByText('New dealers')).toBeVisible();
    await page.getByRole('button', { name: 'Change terms' }).click();
    const terms = dialog(page, 'Dealer terms');
    await terms.getByLabel('Class', { exact: true }).selectOption({ label: `Silver ${tag}` });
    await terms.getByRole('button', { name: 'Save terms' }).click();
    await expect(terms).toHaveCount(0);
    await expect(page.getByText(`Silver ${tag}`)).toBeVisible();
    await snap(page, 'p8-dealer');
  });

  test('keeps the days and the discounts of a price list, and every version of it', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/price-lists');
    await page.getByRole('button', { name: 'New price list' }).click();
    const make = drawer(page, 'New price list');
    await make.getByLabel('Name', { exact: true }).fill(`Festival ${tag}`);
    await make.getByLabel(/^From \(/).fill('2027-01-01');
    await make.getByLabel(/^Until/).fill('2027-03-31');
    await pick(page, make.getByPlaceholder('Search item, SKU or barcode'), 'Runner');
    await make.getByLabel('Price', { exact: true }).fill('1300');
    await make.getByRole('button', { name: 'Add discount' }).click();
    await make.getByLabel('Category').selectOption({ label: 'Women' });
    await make.locator('section', { hasText: 'Discounts by category' }).getByRole('textbox').last().fill('7');
    await make.getByLabel('Add a class').selectOption({ label: `Silver ${tag}` });
    await make.getByRole('button', { name: 'Save price list' }).click();
    await expect(make).toHaveCount(0);

    const open = drawer(page, `Festival ${tag}`);
    await page.getByRole('button', { name: `Festival ${tag}` }).click();
    await expect(open.getByLabel(/^From \(/)).toHaveValue('2027-01-01');
    await expect(open.getByLabel(/^Until/)).toHaveValue('2027-03-31');
    await expect(open.getByText(`Silver ${tag}`)).toBeVisible();
    await snap(page, 'p8-price-list');
    await open.getByLabel('Price', { exact: true }).fill('1250');
    await open.getByRole('button', { name: 'Save price list' }).click();
    await expect(open).toHaveCount(0);

    await page.getByRole('button', { name: `Festival ${tag}` }).click();
    await open.getByRole('button', { name: /^Versions/ }).click();
    const all = dialog(page, `Versions of Festival ${tag}`);
    await all.getByRole('button', { name: 'Compare' }).click();
    await expect(all.getByText('₹1,300.00 here')).toBeVisible();
    await snap(page, 'p8-versions');
    await all.getByRole('button', { name: 'Use again' }).click();
    await expect(all).toHaveCount(0);
    await page.goto('/app/price-lists');
    await page.getByRole('button', { name: `Festival ${tag}` }).click();
    await expect(open.getByLabel('Price', { exact: true })).toHaveValue(/^1,?300(\.00)?$/);
    await expect(open.getByLabel(/^From \(/)).toHaveValue('2027-01-01');
  });

  test('makes a sales order of a quotation, delivers it, and takes a pair back', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    const api = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
    const token = page.waitForResponse((r) => r.url().endsWith('/auth/refresh') && r.status() === 200);
    await page.reload();
    const { accessToken } = (await (await token).json()) as { accessToken: string };
    const call = async (method: string, path: string, data?: unknown) => { const r = await page.request.fetch(api + path, { method, data, headers: { authorization: `Bearer ${accessToken}` } }); expect(r.ok(), `${method} ${path}: ${await r.text()}`).toBe(true); return r.json(); };
    const branch = (await call('GET', '/branches')).items.find((b: { name: string }) => b.name === 'Main store').id as string;
    const dealer = (await call('GET', '/customers?q=Pollachi')).items[0].id as string;
    const shoe = (await call('GET', '/products?q=City%20Oxford%20Black%209&limit=20')).items.find((p: { name: string }) => p.name === 'City Oxford — Black / 9').id as string;
    const quote = await call('POST', '/quotations', { branchId: branch, customerId: dealer, validUntil: '2027-12-31', lines: [{ productId: shoe, qtyMilli: 2000 }] });
    await call('POST', `/quotations/${quote.id}/status`, { status: 'sent' });

    await page.goto('/app/quotations');
    await page.getByText(quote.number).first().click();
    await page.getByRole('button', { name: 'Make sales order' }).click();
    await page.waitForURL(/\/app\/sales-orders\?id=/);
    const open = drawer(page, /^SO\//);
    await expect(open.getByText(/Room for credit before this order/)).toBeVisible();
    await open.getByRole('button', { name: 'Confirm and keep stock' }).click();
    await expect(open.getByText('Confirmed', { exact: true })).toBeVisible();
    const order = page.url();
    await open.getByRole('button', { name: 'Deliver and bill' }).click();
    await dialog(page, /^Deliver SO/).getByRole('button', { name: 'Make the bill' }).click();
    await page.waitForURL(/\/app\/sales\/[0-9a-f-]{36}$/);

    await page.goto(order);
    await open.getByRole('button', { name: 'Goods came back' }).click();
    const back = dialog(page, /^Goods back from SO/);
    await back.getByLabel(/^Return quantity for City Oxford/).fill('1');
    await back.getByLabel(/^State of City Oxford/).selectOption('saleable');
    await back.getByLabel('Reason').fill('Different size');
    await snap(page, 'p8-goods-back');
    await back.getByRole('button', { name: 'Take back' }).click();
    await expect(back).toHaveCount(0);
    await expect(open.getByText('1 came back')).toBeVisible();
    await open.getByText('History').click();
    await expect(open.getByText(/goods back on/)).toBeVisible();
    await snap(page, 'p8-order');
  });

  test('shows what orders wait for, and the reports about dealers', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/back-orders');
    await expect(page.getByText('Malar Flat — Beige / 6').first()).toBeVisible();
    await expect(page.getByText(/Ooty Walkers/).first()).toBeVisible();
    await snap(page, 'p8-back-orders');
    for (const [key, name] of [['dealer-sales', 'Erode Foot Palace|Pollachi Shoe Mart'], ['dealer-dues', 'Pollachi Shoe Mart'], ['price-list-sales', 'Dealers'], ['back-orders', 'Malar Flat']] as const) {
      await page.goto(`/app/reports?r=${key}`);
      if (key === 'price-list-sales') await last90Days(page);
      await expect(page.getByRole('cell', { name: new RegExp(name) }).first(), key).toBeVisible();
    }
    await page.goto('/app/reports?r=dealer-sales');
    await expect(page.getByRole('cell', { name: /Pollachi/ }).first()).toBeVisible();
    await snap(page, 'p8-dealer-sales');
  });

  test('keeps several photos of a style and shows the chosen one first', async ({ page, consoleErrors: _ }) => {
    await tenantLogin(page, OWNER);
    await page.goto('/app/products');
    await page.getByPlaceholder('Name, SKU, barcode or generic').fill('City Oxford');
    await page.getByText('City Oxford', { exact: true }).first().click();
    await page.waitForURL(/\/app\/products\/[0-9a-f-]{36}$/);
    const before = await page.getByRole('button', { name: /^Show photo/ }).count();
    const shot = async (color: string) => Buffer.from((await page.evaluate((c) => { const x = document.createElement('canvas'); x.width = 300; x.height = 300; const g = x.getContext('2d')!; g.fillStyle = c; g.fillRect(0, 0, 300, 300); return x.toDataURL('image/png').split(',')[1]!; }, color)), 'base64');
    await page.getByLabel('Choose photos').setInputFiles([{ name: 'side.png', mimeType: 'image/png', buffer: await shot('#7a4a2b') }, { name: 'sole.png', mimeType: 'image/png', buffer: await shot('#222222') }]);
    const send = dialog(page, 'Save 2 photos?');
    await expect(send.getByRole('img', { name: 'sole.png' })).toBeVisible();
    await send.getByRole('button', { name: 'Save photos' }).click();
    await expect(send).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Show photo/ })).toHaveCount(before + 2);
    const last = page.getByRole('button', { name: `Show photo ${before + 2}` });
    const picture = await last.locator('img').getAttribute('src');
    await last.click();
    await page.getByRole('button', { name: 'Make main photo' }).click();
    await expect(page.getByRole('button', { name: 'Show photo 1' }).locator('img')).toHaveAttribute('src', picture!);
    await snap(page, 'p8-photos');
    await page.getByRole('button', { name: 'Remove photo' }).click();
    await expect(page.getByRole('button', { name: /^Show photo/ })).toHaveCount(before + 1 > 1 ? before + 1 : 0);
  });
});

test('Growth has plain price lists and orders, and the server refuses the rest', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@cauverytraders.demo');
  await page.goto('/app/price-lists');
  await page.getByRole('button', { name: 'New price list' }).click();
  const make = drawer(page, 'New price list');
  await expect(make.getByLabel('Price', { exact: true })).toBeVisible();
  await expect(make.getByLabel(/^Until/)).toHaveCount(0);
  await expect(make.getByLabel('From quantity')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sales orders' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Dealer classes' })).toHaveCount(0);
  const token = page.waitForResponse((r) => r.url().endsWith('/auth/refresh') && r.status() === 200);
  await page.reload();
  const { accessToken } = (await (await token).json()) as { accessToken: string };
  const api = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
  for (const [method, path, data] of [['GET', '/dealer-classes'], ['GET', '/back-orders'], ['GET', '/reports/dealer-sales'], ['POST', '/price-lists', { name: 'x y', items: [], endsAt: '2027-01-01' }]] as const) {
    const r = await page.request.fetch(api + path, { method, data, headers: { authorization: `Bearer ${accessToken}` } });
    expect(r.status(), path).toBe(403);
  }
});

test('a dairy shop chooses who is told about batches that expire', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@amirthamdairy.demo');
  await page.goto('/app/expiry');
  await page.getByRole('button', { name: 'Notices' }).click();
  const box = dialog(page, 'Expiry notices');
  await expect(box.getByText(/15, 7, 3 days before its last day/)).toBeVisible();
  await box.getByRole('tab', { name: 'Everybody' }).click();
  await box.getByRole('button', { name: 'Add a person' }).click();
  await box.getByLabel('Person').last().selectOption({ index: 1 });
  await box.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();
  await snap(page, 'p8-expiry-notices');
  await page.goto('/app/settings');
  await expect(page.getByLabel('Days before the last day')).toHaveValue('15, 7, 3');
});
