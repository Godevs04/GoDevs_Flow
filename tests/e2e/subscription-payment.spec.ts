import type { Page } from '@playwright/test';
import { expect, keepStaffSession, PASSWORD, platformLogin, shot, tenantLogin, test } from './fixtures';

/** Paying for GoDevsFlow, with a stand-in for Razorpay (see fake-razorpay.mjs). Its own window is replaced by three buttons. */
const gateway = process.env.E2E_RAZORPAY;
test.skip(!gateway, 'needs E2E_RAZORPAY: see fake-razorpay.mjs');
const stamp = (process.env.PAY_STAMP ??= Date.now().toString(36));
const shopName = `Paying Shop ${stamp}`;
const owner = `paying.${stamp}@example.demo`;

const standIn = `window.Razorpay = class {
  constructor(o) { this.o = o; this.fns = []; }
  on(e, fn) { this.fns.push(fn); }
  open() {
    const box = document.createElement('div');
    box.id = 'fake-razorpay';
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff;display:flex;gap:12px;align-items:center;justify-content:center';
    const add = (name, fn) => { const b = document.createElement('button'); b.textContent = name; b.onclick = fn; box.append(b); };
    const pay = (status, silent) => fetch('${gateway}/test/pay', { method: 'POST', body: JSON.stringify({ order: this.o.order_id, status, silent }) }).then((r) => r.json());
    add('Money moves', async () => { const a = await pay('captured', true); box.remove(); this.o.handler(a); });
    add('Bank is slow', async () => { const a = await pay('authorized', true); box.remove(); this.o.handler(a); });
    add('Bank declines', async () => { await pay('failed'); this.fns.forEach((f) => f({ error: { description: 'The payment was declined by your bank.' } })); });
    add('Close', () => { box.remove(); this.o.modal.ondismiss(); });
    document.body.append(box);
  }
};`;
const withStandIn = (page: Page) => page.route('https://checkout.razorpay.com/**', (r) => r.fulfill({ contentType: 'application/javascript', body: standIn }));
const inWindow = (page: Page, name: string) => page.locator('#fake-razorpay').getByRole('button', { name }).click();

test('a customer closes the window, is declined, pays, and has the plan', async ({ page, consoleErrors }) => {
  const reg = await page.request.post('/api/v1/auth/register', { headers: { 'x-gdf-client': 'web' }, data: { planCode: 'starter', organization: { name: shopName, industry: 'retail', city: 'Erode', state: 'Tamil Nadu' }, owner: { name: 'Meena', email: owner, password: PASSWORD } } });
  expect(reg.ok()).toBe(true);
  await page.context().clearCookies();
  const loaded: string[] = [];
  page.on('request', (r) => { if (r.url().includes('razorpay.com')) loaded.push(r.url()); });
  await withStandIn(page);
  await tenantLogin(page, owner);
  await page.goto('/app/subscription');
  await page.getByRole('button', { name: 'Subscribe' }).first().click();
  const d = page.getByRole('alertdialog', { name: /^Subscribe to/ });
  await expect(d.getByText('Until then nothing changes.', { exact: false })).toBeVisible();
  await d.getByRole('button', { name: /^Confirm · ₹/ }).click();
  const note = page.getByRole('status').filter({ hasText: 'starts when your payment has arrived' });
  await expect(note).toContainText('your free trial goes on unchanged');
  await expect(page.getByText('Test mode: payments here use no real money.')).toBeVisible();
  await expect(page.getByText(/bank transfer|UTR/i)).toHaveCount(0);
  // Nothing of Razorpay is loaded before somebody pays.
  expect(loaded).toEqual([]);
  await shot(page, 'pay-01-to-pay');

  await page.getByRole('button', { name: 'Pay online' }).click();
  await inWindow(page, 'Close');
  const say = page.getByRole('alertdialog');
  await expect(say).toContainText('You closed the payment window');
  await shot(page, 'pay-02-closed');
  await say.getByRole('button', { name: 'Try again' }).click();
  await inWindow(page, 'Bank declines');
  await inWindow(page, 'Close');
  await expect(say).toContainText('The payment was declined by your bank.');
  await shot(page, 'pay-03-failed');
  await expect(page.getByText('Free trial', { exact: true })).toBeVisible();
  await say.getByRole('button', { name: 'Try again' }).click();
  await inWindow(page, 'Money moves');
  await expect(say).toContainText('Payment received');
  await shot(page, 'pay-04-paid');
  await say.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Active', { exact: true })).toBeVisible();
  await expect(note).toHaveCount(0);
  const history = page.getByRole('row').filter({ hasText: 'Online · UPI' });
  await expect(history).toHaveCount(2);
  await expect(history.filter({ hasText: 'Received' })).toHaveCount(1);
  await expect(history.filter({ hasText: 'Failed' })).toHaveCount(1);
  await shot(page, 'pay-05-active');
  expect(consoleErrors).toEqual([]);
});

test('staff see a refund, ask Razorpay again and settle it; nobody can say an invoice is paid', async ({ page, consoleErrors }) => {
  await platformLogin(page);
  await page.goto('/platform-admin/billing');
  await page.getByLabel('Search invoices').fill(shopName);
  await page.getByRole('row').filter({ hasText: shopName }).click();
  await expect(page.getByText('Paid', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Record payment|Confirm received|Mark paid/ })).toHaveCount(0);
  const payment = (await page.getByText(/^pay_[0-9a-f]+$/).last().textContent())!;
  await fetch(`${gateway}/test/refund`, { method: 'POST', body: JSON.stringify({ payment, amount: 10_000 }) });
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText(/Refunded: ₹100/)).toBeVisible();
  await shot(page, 'pay-06-console-invoice');
  await page.goto('/platform-admin/billing');
  await page.getByRole('button', { name: /^Online payments/ }).or(page.getByRole('tab', { name: /^Online payments/ })).click();
  const row = page.getByRole('row').filter({ hasText: payment });
  await expect(row).toContainText('Decide whether access goes on');
  await shot(page, 'pay-07-console-attention');
  await row.getByRole('button', { name: 'Mark as settled' }).click();
  const d = page.getByRole('alertdialog', { name: 'What was done?' });
  await d.getByLabel('Note for your team').fill('Goodwill');
  await d.getByRole('button', { name: 'Mark as settled' }).click();
  await expect(row).toHaveCount(0);
  await keepStaffSession(page);
  expect(consoleErrors).toEqual([]);
});
