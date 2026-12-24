import { archiveTestBranches, expect, PASSWORD, shot, tenantLogin, test } from './fixtures';

const stamp = Date.now().toString(36).slice(-5).toUpperCase();

test.describe.configure({ mode: 'serial' });

test('sign-in errors are shown inline', async ({ page, consoleErrors }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await shot(page, '01-login');
  // Unknown account: same message as a wrong password (no account enumeration), and no lockout side effects.
  await page.getByLabel('Work email').fill(`nobody.${stamp.toLowerCase()}@vastra.demo`);
  const password = page.getByLabel('Password');
  await password.fill('wrong-password-1');
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(password).toHaveValue('wrong-password-1');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect');
  expect(consoleErrors).toEqual([]);
});

test('owner home shows live business numbers; the setup checklist hides once setup is complete', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), Priya$/ })).toBeVisible();
  await expect(page.getByText('Sales today')).toBeVisible();
  await expect(page.getByText('Set up your organisation')).toHaveCount(0);
  await expect(page.getByText('Recent activity')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users' })).toBeVisible();
  await shot(page, '02-home');
  expect(consoleErrors).toEqual([]);
});

test('branch and stock location can be created', async ({ page, consoleErrors }) => {
  // Branches from earlier runs would otherwise use up the plan's branch limit.
  await archiveTestBranches('owner@vastra.demo', 'Anna Nagar ');
  await tenantLogin(page, 'owner@vastra.demo');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Branches & warehouses', exact: true }).click();
  await page.getByRole('button', { name: 'New branch' }).click();
  const drawer = page.getByRole('dialog', { name: 'New branch' });
  await drawer.getByLabel('Name').fill(`Anna Nagar ${stamp}`);
  await drawer.getByLabel('Code', { exact: true }).fill(`AN${stamp}`);
  await drawer.getByLabel('GSTIN').fill('BAD');
  await drawer.getByRole('button', { name: 'Create branch' }).click();
  await expect(drawer.getByText('GSTIN format is invalid')).toBeVisible();
  await shot(page, '03-branch-validation');
  await drawer.getByLabel('GSTIN').fill('');
  await drawer.getByLabel('City').fill('Chennai');
  await drawer.getByRole('button', { name: 'Create branch' }).click();
  await expect(page.getByText(`Branch Anna Nagar ${stamp} created`)).toBeVisible();
  // Plan limit (Starter for Vastra is not used; Growth default allows 5) — select new branch and add a location
  await page.getByRole('option', { name: new RegExp(`Anna Nagar ${stamp}`) }).click();
  await page.getByRole('button', { name: 'Add location' }).click();
  const wd = page.getByRole('dialog', { name: 'New stock location' });
  await wd.getByLabel('Name').fill('Display floor');
  await wd.getByLabel('Code', { exact: true }).fill(`AN${stamp}-DF`);
  await wd.getByRole('button', { name: 'Add location' }).click();
  await expect(page.getByRole('cell', { name: 'Display floor' })).toBeVisible();
  await shot(page, '04-branches');
  expect(consoleErrors).toEqual([]);
  await archiveTestBranches('owner@vastra.demo', `Anna Nagar ${stamp}`);
});

test('custom role with permission matrix, assigned to a branch-scoped user', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Roles', exact: true }).click();
  await page.getByRole('button', { name: 'New role' }).click();
  await page.getByRole('dialog', { name: 'New role' }).getByLabel('Role name').fill(`Floor lead ${stamp}`);
  await page.getByRole('dialog', { name: 'New role' }).getByRole('button', { name: 'Create role' }).click();
  await expect(page.getByRole('option', { name: new RegExp(`Floor lead ${stamp}`), selected: true })).toBeVisible();
  await page.getByLabel('Branches: View').check();
  await page.getByLabel('Warehouses: View').check();
  await page.getByLabel('Audit log: View').check();
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText(/Permissions saved/)).toBeVisible();
  await shot(page, '05-roles-matrix');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users', exact: true }).click();
  await page.getByRole('button', { name: 'Add user' }).click();
  const d = page.getByRole('dialog', { name: 'Add a team member' });
  await d.getByLabel('Full name').fill(`Kavya ${stamp}`);
  await d.getByLabel('Email').fill(`kavya.${stamp.toLowerCase()}@vastra.demo`);
  await d.getByLabel('Initial password').fill(PASSWORD);
  await d.getByLabel(`Floor lead ${stamp}`).check();
  await d.getByRole('button', { name: 'Add user' }).click();
  await expect(d.getByText('Choose at least one branch or allow all')).toBeVisible();
  await d.getByLabel(/^T Nagar/).check();
  await shot(page, '06-user-drawer');
  await d.getByRole('button', { name: 'Add user' }).click();
  await expect(page.getByText(`Kavya ${stamp} can now sign in`)).toBeVisible();
  await page.getByLabel('Search users').fill(`Kavya ${stamp}`);
  await expect(page.getByRole('cell', { name: new RegExp(`Kavya ${stamp}`) })).toBeVisible();
  await shot(page, '07-users');
  expect(consoleErrors).toEqual([]);
});

test('the scoped user sees only what the role allows', async ({ page, consoleErrors }) => {
  await tenantLogin(page, `kavya.${stamp.toLowerCase()}@vastra.demo`);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Branches & warehouses' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Users' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Roles' })).toHaveCount(0);
  await page.goto('/app/users');
  await expect(page.getByText('Not available to your role')).toBeVisible();
  await expect(page.getByText('core.user.view')).toBeVisible();
  await shot(page, '08-permission-denied');
  await page.goto('/app/branches');
  // Only T Nagar, both in the branch list and in the sidebar's business card. Scoped to each control: whether a
  // closed <select>'s entries count as visible options differs between Chrome and Playwright's Chromium.
  await expect(page.getByRole('listbox', { name: 'Branches' }).getByRole('option')).toHaveCount(1);
  await expect(page.getByRole('listbox', { name: 'Branches' }).getByRole('option')).toContainText(/T Nagar/);
  // One branch: the sidebar's business card names it and offers no branch switcher.
  await expect(nav.getByLabel('Branch')).toHaveCount(0);
  await expect(nav).toContainText('T Nagar');
  await expect(page.getByRole('button', { name: 'New branch' })).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test('organisation profile validates and saves; audit log records it', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organisation', exact: true }).click();
  await page.getByLabel('Legal name').fill(`Vastra Boutique Private Limited ${stamp}`);
  await page.getByLabel('PAN').fill('123');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('PAN format is invalid')).toBeVisible();
  await page.getByLabel('PAN').fill('AAFCV5678K');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Organisation profile saved')).toBeVisible();
  await shot(page, '09-settings');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Audit log', exact: true }).click();
  await page.getByLabel('Event type').selectOption('organization.');
  await page.getByRole('button', { name: /Priya Venkatesh Organisation profile updated/ }).first().click();
  await expect(page.getByRole('cell', { name: 'legalName' })).toBeVisible();
  await shot(page, '10-audit');
  expect(consoleErrors).toEqual([]);
});

test('modules screen is honest about what is released', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Modules', exact: true }).click();
  // released modules are listed with their real state; unreleased ones (e.g. Hotel) never appear as working features
  await expect(page.getByRole('listitem').filter({ hasText: /^POS & billing/ }).getByText('Active', { exact: true })).toBeVisible();
  await expect(page.getByText('Hotel', { exact: true })).toHaveCount(0);
  await shot(page, '11-modules');
  expect(consoleErrors).toEqual([]);
});

test('command palette navigates', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByLabel('Search screens').fill('aud');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/app/audit');
  expect(consoleErrors).toEqual([]);
});

test('session survives reload via refresh cookie, and sign-out ends it', async ({ page, consoleErrors }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  await page.getByRole('button', { name: /Priya Venkatesh/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');
  await page.goto('/app');
  await page.waitForURL('**/login');
  expect(consoleErrors).toEqual([]);
});

test('registration creates a working organisation', async ({ page, consoleErrors }) => {
  await page.goto('/register');
  await page.getByLabel('Business name').fill(`Thalir Pharmacy ${stamp}`);
  await page.getByLabel('Industry').selectOption('pharmacy');
  await page.getByLabel('City').fill('Salem');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Dr. Nandhini R');
  await page.getByLabel('Work email').fill(`owner.${stamp.toLowerCase()}@thalir.demo`);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create organisation' }).click();
  await expect(page.getByText('Use at least 10 characters')).toBeVisible();
  await page.getByLabel('Password').fill(PASSWORD);
  await shot(page, '12-register');
  await page.getByRole('button', { name: 'Create organisation' }).click();
  await page.waitForURL('**/app');
  await expect(page.getByText(`Thalir Pharmacy ${stamp}`).first()).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test('mobile layout collapses navigation into a drawer', async ({ page, consoleErrors }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await tenantLogin(page, 'owner@vastra.demo');
  await shot(page, '13-mobile-home');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users', exact: true }).click();
  await page.waitForURL('**/app/users');
  await expect(page.getByRole('button', { name: 'Add user' })).toBeEnabled();
  await shot(page, '14-mobile-users');
  expect(consoleErrors).toEqual([]);
});
