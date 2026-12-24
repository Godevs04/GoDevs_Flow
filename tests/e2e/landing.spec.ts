import { expect, PASSWORD, shot, test } from './fixtures';

const stamp = Date.now().toString(36).slice(-5).toUpperCase();

test('the homepage compares the plans without unapproved prices, keeps every link inside GoDevsFlow and starts a trial on the chosen plan', async ({ page, consoleErrors }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('kept in one place');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute('href', '/login');

  await page.getByRole('button', { name: 'Pricing' }).click();
  await expect(page.getByRole('heading', { name: 'Choose the plan that grows with your business.' })).toBeVisible();
  for (const name of ['Starter', 'Growth', 'Professional', 'Enterprise']) await expect(page.getByRole('heading', { name, exact: true }).first()).toBeVisible();
  // The owner has not approved prices and limits: none is on the page, also not for a module.
  await expect(page.getByText('Pricing available soon').first()).toBeVisible();
  for (const id of ['#pricing', '#products', '#faq']) {
    const section = page.locator('section', { has: page.locator(id) });
    await expect(section).not.toContainText(/₹\s?\d/);
    await expect(section).not.toContainText(/\d+ (users|branches|stock locations)/);
  }
  await shot(page, '30-landing-pricing');

  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs.filter((h) => !h.startsWith('/') && !h.startsWith('mailto:hi@godevsflow.com'))).toEqual([]);

  // Only what can be bought leads to registration: Professional and Enterprise start with an email.
  const { plans } = (await (await page.request.get('/api/v1/public/catalog')).json()) as { plans: { code: string }[] };
  expect(plans.map((p) => p.code).filter((c) => !c.startsWith('e2e-'))).toEqual(['starter', 'growth']);
  expect([...new Set(hrefs.filter((h) => h.startsWith('/register')))].sort()).toEqual(['/register', '/register?plan=growth', '/register?plan=starter']);
  for (const name of ['Ask about Professional', 'Contact sales']) await expect(page.getByRole('link', { name }).first()).toHaveAttribute('href', /^mailto:/);
  const professional = page.getByRole('table').getByRole('columnheader', { name: /Professional/ });
  await expect(professional).toContainText('Coming soon');
  await expect(page.getByText(/every industry pack|one sitting|one working day/)).toHaveCount(0);
  await expect(page.getByText('They are not on sale yet.')).toBeVisible();

  // Industry picker → registration with trade and plan carried over → Home recommends that trade's pack.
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
  const rec = page.locator('section[aria-labelledby="discover-title"]');
  await expect(rec.locator('li').first()).toContainText('Pharmacy');
  await rec.getByRole('link', { name: /Buy/ }).first().click();
  await page.waitForURL('**/app/modules?focus=pharmacy');
  await expect(page.getByRole('heading', { name: 'Buy Pharmacy?' })).toBeVisible();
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
  await expect(panel).toContainText('Priority support');
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: /Professional/ })).toHaveAttribute('aria-selected', 'true');
  await expect(panel).toContainText('Planned');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
