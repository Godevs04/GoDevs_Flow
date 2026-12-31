import { expect, test } from './fixtures';

/** What a visitor meets before signing in: wrong addresses, slow or missing servers, and the two sign-up steps. */
test('an address that leads nowhere says so and offers the way on', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { level: 1, name: 'There is no page at this address' })).toBeVisible();
  await expect(page).toHaveTitle('Page not found · GoDevsFlow');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveTitle('Sign in · GoDevsFlow');
  await page.getByRole('link', { name: 'Get help' }).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page).toHaveTitle('Contact · GoDevsFlow');
});

test('a page that cannot be loaded says what to do, without technical text', async ({ page }) => {
  // The built website and the development server (used on GitHub) name this file differently.
  await page.route(/\/assets\/legal-.*\.js$|\/src\/home\/legal\.tsx/, (r) => r.abort());
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'This page could not be opened' })).toBeVisible();
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
});

test('the sign-in form appears although the server does not answer, and an error stays readable', async ({ page }) => {
  await page.route('**/api/v1/auth/refresh', () => { /* never answered */ });
  await page.route('**/api/v1/auth/login', (r) => r.abort());
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible({ timeout: 9_000 });
  await page.getByLabel('Work email').fill('someone@example.test');
  await page.getByLabel('Password').fill('Some-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the server');
});

test('registration: plain words, the trial plan is named, and Back keeps what was typed', async ({ page }) => {
  await page.goto('/register');
  await expect(page.getByLabel('Plan for the free trial').locator('option:checked')).toContainText('Growth');
  // The arrow is drawn in the last 24 pixels of the box, so the name of the plan has to end before them.
  expect(await page.getByLabel('Plan for the free trial').evaluate((e) => parseFloat(getComputedStyle(e).paddingRight))).toBeGreaterThanOrEqual(24);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter your business name')).toBeVisible();
  await page.getByLabel('Business name').fill('Front Door Shop');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Asha Kumar');
  await page.goBack();
  await expect(page.getByLabel('Business name')).toHaveValue('Front Door Shop');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Full name')).toHaveValue('Asha Kumar');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByLabel('Business name')).toHaveValue('Front Door Shop');
  await page.goForward();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Your business' })).toBeVisible();
});
