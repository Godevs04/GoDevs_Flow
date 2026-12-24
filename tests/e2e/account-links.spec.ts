import { readFileSync } from 'node:fs';
import { expect, PASSWORD, test } from './fixtures';

const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
/** A file to which a local mail catcher appends every message. Without it only the pages are checked, not the mails. */
const MAILS = process.env.E2E_MAIL_FILE;
const NEW = 'Another-horse-77';

async function linkIn(email: string, page: string, skip = 0) {
  let link = '';
  await expect.poll(() => {
    const mails = readFileSync(MAILS!, 'utf8').split('\n').filter(Boolean).map((l) => (JSON.parse(l) as string).replace(/=\r\n/g, '').replace(/=3D/g, '='));
    link = mails.filter((m) => m.includes(`To: ${email}`)).map((m) => new RegExp(`${page}#token=[\\w-]+`).exec(m)?.[0]).filter(Boolean)[skip] ?? '';
    return link;
  }, { timeout: 15_000 }).not.toBe('');
  return link;
}

test('links that are cut off or wrong say so and offer the way on, on a phone screen too', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Forgot your password?' })).toBeVisible();
  await page.goto('/reset-password');
  await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
  await page.getByRole('link', { name: 'Ask for a new link' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.goto(`/verify-email#token=${'x'.repeat(43)}`);
  await expect(page.getByRole('alert')).toContainText('expired or was already used');
  // The secret part does not stay in the address bar.
  await expect(page).toHaveURL(/\/verify-email$/);
  for (const path of ['/forgot-password', '/reset-password', '/verify-email']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test('an owner registers, confirms the address, and later chooses a new password', async ({ page, context }) => {
  test.skip(!MAILS, 'needs a local mail catcher (E2E_MAIL_FILE)');
  const n = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const email = `owner.${n}@links.demo`;
  await page.goto('/register?plan=starter');
  await page.getByLabel('Business name').fill(`Links Shop ${n}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Links Owner');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create organisation' }).click();
  const bar = page.getByText('Please confirm your email');
  await expect(bar).toBeVisible();

  const mailbox = await context.newPage();
  await mailbox.goto(await linkIn(email, '/verify-email'));
  await expect(mailbox.getByRole('heading', { level: 1, name: 'Your email is confirmed' })).toBeVisible();
  // Back in the first tab the reminder goes away by itself.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(bar).toBeHidden();

  // In another browser: forgotten password.
  const other = await (await context.browser()!.newContext()).newPage();
  await other.goto('/forgot-password');
  await other.getByLabel('Work email').fill(email);
  await other.getByRole('button', { name: 'Send the link' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Look in your inbox' })).toBeVisible();
  const link = await linkIn(email, '/reset-password');
  await other.goto(link);
  await other.getByLabel('New password', { exact: true }).fill(NEW);
  await other.getByLabel('New password again').fill('Another-horse-78');
  await other.getByRole('button', { name: 'Save the new password' }).click();
  await expect(other.getByText('The two passwords are not the same')).toBeVisible();
  await other.getByLabel('New password again').fill(NEW);
  await other.getByRole('button', { name: 'Save the new password' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Your new password is set' })).toBeVisible();
  await other.getByRole('link', { name: 'Sign in' }).click();
  await other.getByLabel('Work email').fill(email);
  await other.getByLabel('Password').fill(NEW);
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other).toHaveURL(/\/app/);

  // The first browser was signed out, the old password is dead, and the link cannot be used again.
  await page.reload();
  await expect(page).toHaveURL(/\/login/);
  const old = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gdf-client': 'web' }, body: JSON.stringify({ email, password: PASSWORD }) });
  expect(old.status).toBe(401);
  await page.goto(link);
  await page.getByLabel('New password', { exact: true }).fill(NEW);
  await page.getByLabel('New password again').fill(NEW);
  await page.getByRole('button', { name: 'Save the new password' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'This link does not work' })).toBeVisible();
});
