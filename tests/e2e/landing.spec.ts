import { expect, PASSWORD, shot, test } from './fixtures';

const stamp = Date.now().toString(36).slice(-5).toUpperCase();

test('the homepage compares the plans with their prices, keeps every link inside GoDevsFlow and starts a trial on the chosen plan', async ({ page, consoleErrors }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('kept in one place');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute('href', '/login');

  await page.getByRole('button', { name: 'Pricing' }).click();
  await expect(page.getByRole('heading', { name: 'Choose the plan that grows with your business.' })).toBeVisible();
  for (const name of ['Starter', 'Growth', 'Professional', 'Enterprise']) await expect(page.getByRole('heading', { name, exact: true }).first()).toBeVisible();
  // The approved prices, a month and a year. No limit of a plan is said anywhere but on its card.
  const cards = page.getByRole('list', { name: 'Plans' });
  await expect(cards).toContainText('₹999');
  await expect(cards).toContainText('₹1,999');
  await expect(cards).toContainText('₹3,999');
  await expect(cards).toContainText('30 users, 10 branches, 20 stock locations');
  await expect(cards.getByRole('listitem').filter({ hasText: 'Contact sales' })).not.toContainText('₹');
  await page.getByRole('button', { name: 'Yearly' }).click();
  await expect(cards).toContainText('₹19,990');
  await page.getByRole('button', { name: 'Monthly' }).click();
  await expect(page.locator('section', { has: page.locator('#faq') })).not.toContainText(/₹\s?\d|\d+ (users|branches|stock locations)/);
  await shot(page, '30-landing-pricing');

  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs.filter((h) => !h.startsWith('/'))).toEqual([]);

  // Only what can be bought leads to registration: Enterprise starts with the enquiry form.
  const { plans } = (await (await page.request.get('/api/v1/public/catalog')).json()) as { plans: { code: string }[] };
  expect(plans.map((p) => p.code).filter((c) => !c.startsWith('e2e-'))).toEqual(['starter', 'growth', 'professional']);
  expect([...new Set(hrefs.filter((h) => h.startsWith('/register')))].sort()).toEqual(['/register', '/register?plan=growth', '/register?plan=professional', '/register?plan=starter']);
  await expect(page.getByRole('link', { name: 'Contact sales' }).first()).toHaveAttribute('href', '/contact?about=enterprise');
  await expect(page.getByRole('table').getByRole('columnheader')).toHaveText([/Feature/, /Starter/, /Growth/, /Professional/, /Enterprise/]);
  await expect(page.getByText(/every industry pack|one sitting|one working day/)).toHaveCount(0);

  // Registration with the plan carried over → a business that is ready to work.
  await page.getByRole('link', { name: 'Start free trial of Starter' }).first().click();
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
  // Everything in the plan is switched on, so the business can bill at once. Packs of trades are not sold yet.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Products', exact: true })).toBeVisible();
  await page.goto('/app/modules');
  await expect(page.getByText(/^Finance & accounting/).first()).toBeVisible();
  await expect(page.getByText(/^Pharmacy|Industry packs/)).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test('the dark Industries section really is dark behind its white text', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('section', { has: page.locator('#industries') });
  await section.scrollIntoViewIfNeeded();
  await expect(section).toHaveCSS('background-color', 'rgb(8, 35, 39)');
});

test('on a phone the plans are compared one at a time, by touch or keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const tabs = page.getByRole('tablist', { name: /plan/i });
  await tabs.scrollIntoViewIfNeeded();
  await tabs.getByRole('tab', { name: /Growth/ }).click();
  const panel = page.getByRole('tabpanel');
  await expect(panel).toContainText('Mobile app');
  await expect(panel).toContainText('Standard support');
  await expect(page.getByText('only the part that is named')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: /Professional/ })).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toContainText('Dealer classes');
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: /Enterprise/ })).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toContainText('Dedicated database');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Starter stays Starter when the list of plans does not load on the registration page', async ({ page }) => {
  await page.route('**/api/v1/public/catalog', (r) => r.abort());
  let sent: { planCode?: string } | undefined;
  await page.route('**/api/v1/auth/register', (r) => { sent = r.request().postDataJSON() as typeof sent; return r.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Stopped by the test' } } }); });
  await page.goto('/register?plan=starter');
  await page.getByLabel('Business name').fill('Not saved');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Not saved');
  await page.getByLabel('Work email').fill('not.saved@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create organisation' }).click();
  await expect.poll(() => sent?.planCode).toBe('starter');
});

test('a plan list that never answers leaves a way to write instead of an empty place', async ({ page }) => {
  await page.route('**/api/v1/public/catalog', () => {});
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Ask about Starter' }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('The list of products could not be loaded just now.')).toBeVisible();
  await expect(page.locator('a[href^="/register?plan="]')).toHaveCount(0);
});

test('tabbing backwards never leaves the focused control behind the sticky header', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Start free trial of Starter' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Sign in' }).last().focus();
  const hidden: string[] = [];
  for (let i = 0; i < 26; i++) {
    await page.keyboard.press('Shift+Tab');
    const behind = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el?.closest('main') || el.getAttribute('role') === 'tabpanel') return null;
      return el.getBoundingClientRect().top < document.querySelector('header')!.getBoundingClientRect().bottom ? (el.textContent || el.getAttribute('aria-label')) : null;
    });
    if (behind) hidden.push(behind.trim());
  }
  expect(hidden).toEqual([]);
});

test('a link to a part of the homepage opens there, and a phone has the same links under its header', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#pricing');
  await expect(page.getByRole('heading', { name: 'Choose the plan that grows with your business.' })).toBeInViewport();
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Why GoDevsFlow' }).click();
  await expect(page.getByRole('heading', { name: /The parts you never see/ })).toBeInViewport();
});
