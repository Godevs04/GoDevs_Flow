import { expect, PASSWORD, shot, test } from './fixtures';

const stamp = Date.now().toString(36).slice(-5).toUpperCase();

test('the homepage shows live plans, keeps every link inside GoDevsFlow and starts a trial on the chosen plan', async ({ page, consoleErrors }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('kept in one place');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute('href', '/login');

  // Prices come from the published plans, not from the page.
  await page.getByRole('button', { name: 'Pricing' }).click();
  await expect(page.getByRole('heading', { name: 'Starter' })).toBeVisible();
  await expect(page.getByText('₹999', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Yearly' }).click();
  await expect(page.getByText('₹9,990', { exact: true })).toBeVisible();
  await expect(page.getByText('₹1,998 less than paying monthly')).toBeVisible();
  await shot(page, '30-landing-pricing');

  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs.filter((h) => !h.startsWith('/'))).toEqual([]);

  // Industry picker → registration with trade and plan carried over → Home recommends that trade's pack.
  await page.getByRole('link', { name: 'Start 14-day free trial' }).first().click();
  await page.waitForURL('**/register?plan=starter');
  await expect(page.getByLabel('Plan for the free trial')).toHaveValue('starter');
  await page.getByLabel('Business name').fill(`Kaveri Medicals ${stamp}`);
  await page.getByLabel('Industry').selectOption('pharmacy');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Kaveri S');
  await page.getByLabel('Work email').fill(`owner.${stamp.toLowerCase()}@kaveri.demo`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create organisation' }).click();
  await page.waitForURL('**/app');
  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText(/on the starter trial/i);
  const rec = page.locator('section[aria-labelledby="discover-title"]');
  await expect(rec.locator('li').first()).toContainText('Pharmacy');
  await rec.getByRole('link', { name: /Buy/ }).first().click();
  await page.waitForURL('**/app/modules?focus=pharmacy');
  await expect(page.getByRole('heading', { name: 'Buy Pharmacy?' })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});
