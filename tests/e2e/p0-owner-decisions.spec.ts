import { expect, PASSWORD, shot, test } from './fixtures';

/** A new Starter business: simple money screens, no accounting screens, and cash given back only from an open drawer. */
test('Starter bills, sees its money in plain words, and refunds cash only with a shift open', async ({ page, consoleErrors }) => {
  const stamp = Date.now().toString(36);
  const headers = { 'x-gdf-client': 'web' };
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'starter', organization: { name: `Starter ${stamp}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Starter Owner', email: `starter.${stamp}@example.demo`, password: PASSWORD } } });
  expect(reg.status()).toBe(201);
  const { accessToken } = (await reg.json()) as { accessToken: string };
  const call = async (method: 'get' | 'post', path: string, data?: object) => {
    const r = await page.request[method](`/api/v1${path}`, { headers: { ...headers, authorization: `Bearer ${accessToken}` }, ...(data ? { data } : {}) });
    expect(r.status(), `${path}: ${await r.text()}`).toBeLessThan(300);
    return (await r.json()) as { id: string; number: string; items: { id: string }[] };
  };
  for (const m of ['catalog', 'inventory', 'crm', 'pos', 'purchasing']) await call('post', `/modules/${m}/activate`, {});
  const branchId = (await call('get', '/branches')).items[0]!.id;
  const product = await call('post', '/products', { name: 'Tea consultation', kind: 'service', salePriceMinor: 10_000, taxRate: 0 });
  const sale = await call('post', '/sales', { branchId, lines: [{ productId: product.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 10_000 }] });

  await page.goto('/app/money');
  await expect(page.getByRole('heading', { name: 'Money', exact: true })).toBeVisible();
  await expect(page.getByText('Where it came from')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Expenses' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Journals' })).toHaveCount(0);
  await shot(page, 'p0-10-money');
  await page.goto('/app/journals');
  await expect(page.getByText('This module is not active for your organisation')).toBeVisible();

  await page.goto('/app/expenses');
  await page.getByRole('button', { name: 'Record expense' }).first().click();
  await page.getByLabel('Expense account').selectOption({ index: 1 });
  await page.getByLabel('Bill total (incl. GST)').fill('118');
  await page.getByLabel('GST on bill').fill('18');
  await page.getByRole('dialog').getByRole('button', { name: 'Record expense' }).click();
  await expect(page.getByText(/Expense EXP.* recorded/)).toBeVisible();

  await page.goto(`/app/sales/${sale.id}`);
  await page.getByRole('button', { name: /Return/ }).first().click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Return quantity for Tea consultation').fill('1');
  await dialog.getByLabel('Reason').fill('Customer changed their mind');
  await expect(dialog.getByText(/no cash shift open at this branch/)).toBeVisible();
  await shot(page, 'p0-11-refund-needs-shift');
  await dialog.getByRole('button', { name: 'Issue credit note' }).click();
  await expect(page.getByText(/Open your cash shift at this branch/)).toBeVisible();
  await dialog.getByRole('link', { name: 'Open a shift' }).click();
  await page.getByLabel('Opening float').fill('500');
  await page.getByRole('button', { name: 'Open register' }).click();
  await expect(page.getByText('Cash that should be in the drawer', { exact: false })).toBeVisible();

  await page.goto(`/app/sales/${sale.id}`);
  await page.getByRole('button', { name: /Return/ }).first().click();
  await dialog.getByLabel('Return quantity for Tea consultation').fill('1');
  await dialog.getByLabel('Reason').fill('Customer changed their mind');
  await expect(dialog.getByText(/no cash shift open/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Issue credit note' }).click();
  await expect(page.getByText(/Credit note CN.* issued/)).toBeVisible();
  await page.goto('/app/registers');
  await expect(page.getByText('₹400.00').first()).toBeVisible();
  expect(consoleErrors).toEqual([]);
});
