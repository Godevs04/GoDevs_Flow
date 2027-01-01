import { expect, keepStaffSession, PASSWORD, platformLogin, shot, test } from './fixtures';

test.describe.configure({ mode: 'serial' });

test.afterEach(async ({ page }, info) => {
  if (!info.title.startsWith('tenant session')) await keepStaffSession(page);
});

test('platform overview shows live figures', async ({ page, consoleErrors }) => {
  // The page asks at once whether somebody is signed in. Left before the answer, it would use up the session that `platformLogin` brings along.
  const asked = page.waitForResponse('**/platform/auth/refresh');
  await page.goto('/platform-admin/login');
  await asked;
  await shot(page, 'p0-12-staff-sign-in');
  await platformLogin(page);
  await expect(page.getByText('Monthly recurring revenue')).toBeVisible();
  await expect(page.getByText('Newest tenants')).toBeVisible();
  await shot(page, '20-platform-overview');
  expect(consoleErrors).toEqual([]);
});

test('tenant list, detail, suspend and reactivate', async ({ page, browser, consoleErrors }) => {
  await platformLogin(page);
  await page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name: 'Tenants', exact: true }).click();
  await page.getByLabel('Search tenants').fill('Cauvery');
  await expect(page.getByRole('row')).toHaveCount(2);
  await shot(page, '21-tenants');
  await page.getByRole('cell', { name: /Cauvery Traders/ }).click();
  await expect(page.getByText('Usage against plan limits')).toBeVisible();
  await shot(page, '22-tenant-detail');

  await page.getByRole('button', { name: 'Suspend tenant' }).click();
  await page.getByRole('alertdialog').getByLabel(/Reason/).fill('E2E: payment overdue');
  await page.getByRole('button', { name: 'Suspend now' }).click();
  await expect(page.getByText('Suspended: E2E: payment overdue')).toBeVisible();

  // A user of that tenant is refused at sign-in.
  const ctx = await browser.newContext();
  const tenantPage = await ctx.newPage();
  await tenantPage.goto('/login');
  await tenantPage.getByLabel('Work email').fill('owner@cauverytraders.demo');
  await tenantPage.getByLabel('Password').fill(PASSWORD);
  await tenantPage.getByRole('button', { name: 'Sign in' }).click();
  await expect(tenantPage.getByRole('alert')).toContainText('suspended');
  await ctx.close();

  await page.getByRole('button', { name: 'Reactivate' }).click();
  await expect(page.getByRole('button', { name: 'Suspend tenant' })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('plans: create with exact rupee pricing', async ({ page, consoleErrors }) => {
  const code = `e2e-${Date.now().toString(36)}`;
  await platformLogin(page);
  await page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name: 'Plans & pricing', exact: true }).click();
  await page.getByRole('button', { name: 'New plan' }).click();
  const d = page.getByRole('dialog', { name: 'New plan' });
  await d.getByLabel('Name').fill('Counter Plus');
  await d.getByLabel('Code', { exact: true }).fill(code);
  await d.getByLabel('Monthly (₹)').fill('1499.50');
  await d.getByLabel('Annual (₹)').fill('14995');
  await d.getByLabel('POS & billing').check();
  await shot(page, '23-plan-drawer');
  await d.getByRole('button', { name: 'Create plan' }).click();
  await expect(page.getByRole('cell', { name: new RegExp(`Counter Plus Draft ?${code}`) })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: code }).getByRole('cell', { name: '₹1,499.50' })).toBeVisible();
  await shot(page, '24-plans');
  expect(consoleErrors).toEqual([]);
});

test('module catalogue lists shipped industry packs as publishable', async ({ page, consoleErrors }) => {
  await platformLogin(page);
  await page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name: 'Module catalogue', exact: true }).click();
  // Every pack in the catalogue ships in this release; the API test covers refusing an unbuilt one.
  const select = page.getByLabel('Lifecycle of Hotel');
  await expect(select.locator('option[value="published"]')).toBeEnabled();
  await expect(page.getByRole('row').filter({ hasText: 'Hotel' }).first().getByText('Implemented')).toBeVisible();
  await page.mouse.move(900, 600); // keep hover styles out of the screenshot
  await shot(page, '25-module-catalogue');
  await page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name: 'Platform audit', exact: true }).click();
  await expect(page.getByText(/suspended: E2E: payment overdue/).first()).toBeVisible();
  await shot(page, '26-platform-audit');
  expect(consoleErrors).toEqual([]);
});

test('tenant session cannot open the platform console', async ({ page, consoleErrors }) => {
  await page.goto('/login');
  await page.getByLabel('Work email').fill('owner@vastra.demo');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/app');
  await page.goto('/platform-admin');
  await page.waitForURL('**/platform-admin/login');
  expect(consoleErrors).toEqual([]);
});

test('staff see what became of the emails and send themselves a test', async ({ page }) => {
  await platformLogin(page);
  await page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name: 'Email' }).click();
  await expect(page.getByRole('heading', { name: 'Email', exact: true })).toBeVisible();
  await expect(page.getByText('Last 24 hours')).toBeVisible();
  const send = page.getByRole('button', { name: 'Send me a test' });
  // Without a mail account the page says so and offers nothing that cannot work.
  if (await page.getByText('This server has no mail account yet').isVisible()) {
    await expect(send).toBeDisabled();
    return;
  }
  await send.click();
  await expect(page.getByText(/Test email to .+ is on its way/)).toBeVisible();
  await expect(page.getByRole('row', { name: /Test/ }).first()).toContainText('Handed over', { timeout: 20_000 });
  await shot(page, 'platform-email');
});

test('GST rules: a proposal does nothing, an approved rule waits for its day and can be taken back until then', async ({ page, consoleErrors }) => {
  await platformLogin(page);
  await page.getByRole('navigation', { name: 'Platform' }).getByRole('link', { name: 'GST rules' }).click();
  const shoes = page.locator('section', { has: page.getByRole('heading', { name: 'Shoes and clothes' }) });
  await expect(shoes.getByRole('row').filter({ hasText: 'Counts today' })).toContainText('5% up to ₹2,500.00, 18% above');
  await page.getByRole('button', { name: 'Propose a rule: Shoes and clothes' }).click();
  const box = page.getByRole('alertdialog');
  await box.getByLabel('Price of a piece up to').fill('3000');
  await box.getByLabel('Counts from').fill('2099-04-01');
  await shot(page, 'gst-10-rule-propose');
  await box.getByRole('button', { name: 'Propose' }).click();
  const row = shoes.getByRole('row').filter({ hasText: '₹3,000.00' }).first();
  await expect(row).toContainText('Proposed');
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(box.getByRole('button', { name: 'Approve for all businesses' })).toBeDisabled();
  await box.getByLabel('Notification or Act').fill('Test notification 1/2099');
  await box.getByRole('button', { name: 'Approve for all businesses' }).click();
  await expect(row).toContainText('Approved, counts later');
  await shot(page, 'gst-11-rules');
  await row.getByRole('button', { name: 'Take back' }).click();
  await box.getByRole('button', { name: 'Take back' }).click();
  await expect(row).toContainText('Taken back');
  await expect(shoes.getByRole('row').filter({ hasText: 'Counts today' })).toContainText('₹2,500.00');
  expect(consoleErrors).toEqual([]);
});
