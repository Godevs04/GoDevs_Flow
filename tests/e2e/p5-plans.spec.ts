import type { Page } from '@playwright/test';
import { expect, keepStaffSession, PASSWORD, platformLogin, shot, tenantLogin, test } from './fixtures';

/** Plans, features and add-ons, from the console of TeamGoDevs to the screens of a customer. */
// Kept when a failed test makes Playwright start a new worker.
const stamp = (process.env.P5_STAMP ??= Date.now().toString(36));
const starter = `starter.${stamp}@example.demo`;
const site = `Our website ${stamp}`;
const extra = `Five more users ${stamp}`;
const consoleNav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name, exact: true }).click();

test('staff make an add-on; customers see it only after it is published by name', async ({ page, consoleErrors }) => {
  const reg = await page.request.post('/api/v1/auth/register', { headers: { 'x-gdf-client': 'web' }, data: { planCode: 'starter', organization: { name: `Starter Shop ${stamp}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Meena', email: starter, password: PASSWORD } } });
  expect(reg.ok()).toBe(true);
  await page.context().clearCookies();
  await platformLogin(page);
  await consoleNav(page, 'Add-ons');
  await page.getByRole('button', { name: 'New add-on' }).click();
  const d = page.getByRole('dialog', { name: 'New add-on' });
  await d.getByLabel('Name').fill(extra);
  await d.getByLabel('Code', { exact: true }).fill(`users-${stamp}`);
  await d.getByLabel('A month (₹)').fill('199');
  await d.getByLabel('A year (₹)').fill('1990');
  await d.getByLabel('Status').selectOption('active');
  await d.getByRole('button', { name: 'Save add-on' }).click();
  const row = page.getByRole('row').filter({ hasText: extra });
  await expect(row).toContainText('Not published');
  await expect(row).toContainText('+5 users');
  await row.getByRole('button', { name: 'Publish' }).click();
  const ask = page.getByRole('alertdialog', { name: `Put ${extra} on sale?` });
  await expect(ask.getByRole('button', { name: 'Put on sale' })).toBeDisabled();
  await ask.getByRole('textbox').fill(extra);
  await ask.getByRole('button', { name: 'Put on sale' }).click();
  await expect(row).toContainText('On sale since');
  await shot(page, 'p5-01-addons');
  await consoleNav(page, 'Upgrades');
  await expect(page.getByText('Trials started')).toBeVisible();
  await shot(page, 'p5-02-upgrades');
  await keepStaffSession(page);
  expect(consoleErrors).toEqual([]);
});

test('a plan is saved as a draft and stays off the website', async ({ page, consoleErrors }) => {
  await platformLogin(page);
  await consoleNav(page, 'Plans & pricing');
  await page.getByRole('row').filter({ hasText: 'starter' }).first().click();
  const d = page.getByRole('dialog', { name: 'Edit Starter' });
  await expect(d.getByLabel('Android and iPhone app')).not.toBeChecked();
  await expect(d.getByText('Not approved for sale: a plan with it cannot be published').first()).toBeVisible();
  await shot(page, 'p5-03-plan-features');
  await d.getByRole('button', { name: 'Cancel' }).click();
  const seen = JSON.stringify(await (await page.request.get('/api/v1/public/catalog')).json());
  expect(seen).toContain('growth');
  expect(seen).not.toContain('Enterprise');
  await keepStaffSession(page);
  expect(consoleErrors).toEqual([]);
});

test('Starter: a page outside the plan explains itself, and the subscription page shows use', async ({ page, consoleErrors }) => {
  await tenantLogin(page, starter);
  await page.goto('/app/purchase-orders');
  await expect(page.getByRole('heading', { name: /not part of your plan/ })).toBeVisible();
  await expect(page.getByText(/Growth plan/)).toBeVisible();
  await shot(page, 'p5-04-not-in-plan');
  await page.getByRole('link', { name: 'Compare plans' }).click();
  await page.waitForURL('**/app/subscription');
  await expect(page.getByRole('heading', { name: 'What you use' })).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Users' })).toBeVisible();
  await expect(page.getByText('Android and iPhone app (not in your plan)')).toBeVisible();
  // During the trial there is nothing to add it to yet.
  await expect(page.getByText(extra)).toBeVisible();
  await expect(page.getByText('These can be added once your subscription has started.')).toBeVisible();
  // Not on sale, so not offered.
  await expect(page.getByText(/Public API|Webhooks/)).toHaveCount(0);
  await shot(page, 'p5-05-subscription-use');
  await page.goto('/app/settings');
  await expect(page.getByRole('link', { name: 'API and webhooks' })).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test('moving down says what is in the way before anything changes', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@cauverytraders.demo');
  await page.goto('/app/subscription');
  await page.getByRole('button', { name: /Starter|Switch|Choose|Move/ }).first().click();
  const d = page.getByRole('alertdialog');
  await expect(d.getByText('Before you can move:')).toBeVisible();
  await expect(d.getByText(/You will no longer have: .*Android and iPhone app/)).toBeVisible();
  await shot(page, 'p5-06-move-down');
  expect(consoleErrors).toEqual([]);
});

test('a paying customer orders an add-on and gets an invoice', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@cauverytraders.demo');
  await page.goto('/app/subscription');
  await page.getByRole('listitem').filter({ hasText: extra }).getByRole('button', { name: 'Add' }).click();
  const d = page.getByRole('alertdialog', { name: `Add ${extra}` });
  await expect(d.getByText('Each brings +5 users.')).toBeVisible();
  await expect(d.getByText('To pay now')).toBeVisible();
  await shot(page, 'p5-07-add-on');
  await d.getByRole('button', { name: /^Order · ₹/ }).click();
  await expect(page.getByText(/is ready to pay\. .* starts when the payment is confirmed\./)).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('API: a key works, shows once, and stops the moment it is revoked', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@sakthielectronics.demo');
  await page.goto('/app/settings');
  await page.getByRole('link', { name: 'API and webhooks' }).click();
  await page.getByRole('button', { name: 'New key' }).click();
  const d = page.getByRole('alertdialog', { name: 'New API key' });
  await d.getByLabel('What is it for?').fill(site);
  await d.getByRole('group', { name: 'What it may do' }).getByRole('checkbox').first().check();
  await shot(page, 'p5-08-new-key');
  await d.getByRole('button', { name: 'Make the key' }).click();
  const secret = page.getByRole('alertdialog', { name: `Key for ${site}` });
  const key = (await secret.locator('code').textContent())!;
  await secret.getByRole('button', { name: 'I have stored it safely' }).click();
  await expect(page.getByText(key)).toHaveCount(0);
  const ask = async () => {
    const all = await Promise.all(['/customers', '/items', '/stock', '/invoices'].map((p) => page.request.get(`/api/public/v1${p}`, { headers: { authorization: `Bearer ${key}` } })));
    return all.map((r) => r.status());
  };
  expect(await ask()).toContain(200);
  await page.getByRole('row').filter({ hasText: site }).getByRole('button', { name: 'Revoke' }).first().click();
  await page.getByRole('button', { name: 'Revoke key' }).click();
  await expect(page.getByRole('row').filter({ hasText: site }).first()).toContainText('Revoked');
  expect([...new Set(await ask())]).not.toContain(200);
  await page.getByRole('tab', { name: 'Requests' }).click();
  await expect(page.getByText(/requests, /)).toBeVisible();
  await shot(page, 'p5-09-requests');
  await page.getByRole('tab', { name: 'How to use it' }).click();
  await expect(page.getByText('Receiving webhooks')).toBeVisible();
  await shot(page, 'p5-10-guide');
  await page.getByRole('tab', { name: 'Webhooks' }).click();
  await page.getByRole('button', { name: 'New address' }).click();
  const h = page.getByRole('alertdialog', { name: 'New address' });
  await h.getByLabel('Address').fill('https://127.0.0.1/hook');
  await h.getByRole('checkbox').first().check();
  await h.getByRole('button', { name: 'Save' }).click();
  // An address inside a network is refused.
  await expect(h.getByRole('alert')).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('an exception for one customer works at once and can be ended', async ({ page, consoleErrors }) => {
  await platformLogin(page);
  await consoleNav(page, 'Tenants');
  await page.getByLabel('Search tenants').fill(`Starter Shop ${stamp}`);
  await page.getByRole('cell', { name: new RegExp(`Starter Shop ${stamp}`) }).click();
  await page.getByRole('button', { name: 'Make an exception' }).click();
  const d = page.getByRole('alertdialog', { name: 'Make an exception' });
  await d.getByLabel('Feature').selectOption({ label: 'Purchase orders' });
  await d.getByLabel('Reason').fill('Pilot shop');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Purchase orders: on', { exact: true }).first()).toBeVisible();
  await shot(page, 'p5-11-exception');
  await keepStaffSession(page);
  await page.context().clearCookies();
  await tenantLogin(page, starter);
  await page.goto('/app/purchase-orders');
  await expect(page.getByRole('heading', { name: 'Purchase orders', exact: true })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('a paid plan starts when TeamGoDevs confirms the payment, not before', async ({ page, consoleErrors }) => {
  await tenantLogin(page, starter);
  await page.goto('/app/subscription');
  await page.getByRole('button', { name: 'Subscribe' }).first().click();
  const d = page.getByRole('alertdialog', { name: 'Subscribe to Starter' });
  await expect(d.getByText('Until then nothing changes.', { exact: false })).toBeVisible();
  await shot(page, 'p5-12-subscribe');
  await d.getByRole('button', { name: /^Confirm · ₹/ }).click();
  const note = page.getByRole('status').filter({ hasText: 'starts when your payment is confirmed' });
  await expect(note).toContainText('your free trial goes on unchanged');
  await expect(page.getByText('Free trial', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  const pay = page.getByRole('alertdialog');
  await pay.getByLabel(/reference/i).fill(`UTR${stamp}778899`);
  await pay.getByRole('button', { name: 'Submit payment reference' }).click();
  await expect(note).toContainText('TeamGoDevs is checking your payment');
  await expect(note.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
  await shot(page, 'p5-13-waiting');
  await page.context().clearCookies();

  await platformLogin(page);
  await consoleNav(page, 'Tenants');
  await page.getByLabel('Search tenants').fill(`Starter Shop ${stamp}`);
  await page.getByRole('cell', { name: new RegExp(`Starter Shop ${stamp}`) }).click();
  await expect(page.getByText(/^Trial · /).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await shot(page, 'p5-14-console-billing');
  await page.getByRole('row').filter({ hasText: 'Awaiting confirmation' }).click();
  await page.getByRole('button', { name: /Confirm/ }).first().click();
  const sure = page.getByRole('alertdialog');
  if (await sure.isVisible().catch(() => false)) await sure.getByRole('button', { name: /Confirm/ }).click();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
  await keepStaffSession(page);
  await page.context().clearCookies();

  await tenantLogin(page, starter);
  await page.goto('/app/subscription');
  await expect(page.getByText('Active', { exact: true })).toBeVisible();
  await expect(page.getByText('starts when your payment is confirmed')).toHaveCount(0);
  await shot(page, 'p5-15-active');
  expect(consoleErrors).toEqual([]);
});
