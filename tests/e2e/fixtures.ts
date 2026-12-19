import { test as base, expect, type Page } from '@playwright/test';

export const PASSWORD = process.env.SEED_PASSWORD || 'GoDevs-demo-2026';
export const SHOTS = 'tests/e2e/screenshots';

/** Fails the test on any console error or failed API request (other than expected 4xx in negative tests). */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && !/the server responded with a status of 4\d\d/.test(m.text()) && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => r.url().includes('/api/') && r.status() >= 500 && errors.push(`${r.status()} ${r.url()}`));
    await use(errors);
    expect(errors, 'console / network errors').toEqual([]);
  },
});
export { expect };

export async function tenantLogin(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/app');
}

export async function platformLogin(page: Page) {
  await page.goto('/platform-admin/login');
  await page.getByLabel('Email').fill('admin@teamgodevs.demo');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/platform-admin');
}

export const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: 'disabled' });

const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';

/**
 * Archives branches an earlier E2E run created (names starting with `prefix`), so the plan's branch limit
 * does not fill up when the suite runs repeatedly against the same seeded database.
 */
export async function archiveTestBranches(email: string, prefix: string) {
  const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gdf-client': 'web' }, body: JSON.stringify({ email, password: PASSWORD }) });
  if (!login.ok) throw new Error(`login for cleanup failed: ${login.status}`);
  const { accessToken } = (await login.json()) as { accessToken: string };
  const headers = { authorization: `Bearer ${accessToken}`, 'x-gdf-client': 'web', 'content-type': 'application/json' };
  const list = (await (await fetch(`${API}/branches`, { headers })).json()) as { items?: { _id: string; name: string; archivedAt?: string }[] } | { _id: string; name: string; archivedAt?: string }[];
  const items = Array.isArray(list) ? list : (list.items ?? []);
  for (const b of items.filter((x) => x.name.startsWith(prefix) && !x.archivedAt)) {
    const r = await fetch(`${API}/branches/${b._id}`, { method: 'PATCH', headers, body: JSON.stringify({ archived: true }) });
    if (!r.ok) throw new Error(`archiving ${b.name} failed: ${r.status}`);
  }
}
