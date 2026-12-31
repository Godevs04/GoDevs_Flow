import { createHmac } from 'node:crypto';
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

/** The demo staff's authenticator key, as in the seed. */
const DEMO_MFA_KEY = 'GODEVSFLOWDEMOSECRETKEYONLYLOCAL';
export function totp(secret: string) {
  const bits = [...secret.replace(/\s/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  return String((h.readUInt32BE(h[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export async function tenantLogin(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/app');
}

/** Staff cookies of the last staff test: a code works once, so tests carry on in one session instead of waiting for the next code. */
let staffCookies: Awaited<ReturnType<ReturnType<Page['context']>['cookies']>> = [];
export const keepStaffSession = async (page: Page) => {
  staffCookies = await page.context().cookies();
};

export async function platformLogin(page: Page) {
  if (staffCookies.length) {
    await page.context().addCookies(staffCookies);
    await page.goto('/platform-admin');
    await expect(page.getByRole('navigation', { name: 'Platform' })).toBeVisible();
    return;
  }
  base.info().setTimeout(100_000);
  await page.goto('/platform-admin/login');
  await page.getByLabel('Email').fill('admin@teamgodevs.demo');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  // The code may have been used by an earlier run: wait for the next one then.
  await expect(async () => {
    await page.getByLabel('6-digit code').fill(totp(DEMO_MFA_KEY));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/platform-admin', { timeout: 3_000 });
  }).toPass({ intervals: [31_000], timeout: 70_000 });
}

/** Reports open with this month, which is empty on its first day. This asks for the last 90 days, so that a test does not depend on the calendar. */
export async function last90Days(page: Page) {
  const from = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const answer = page.waitForResponse((r) => r.url().includes('/reports/') && r.url().includes(`from=${from}`));
  await page.getByLabel('From', { exact: true }).fill(from);
  await answer;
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
  const list = (await (await fetch(`${API}/branches`, { headers })).json()) as { items?: { id: string; name: string; archivedAt?: string }[] } | { id: string; name: string; archivedAt?: string }[];
  const items = Array.isArray(list) ? list : (list.items ?? []);
  for (const b of items.filter((x) => x.name.startsWith(prefix) && !x.archivedAt)) {
    const r = await fetch(`${API}/branches/${b.id}`, { method: 'PATCH', headers, body: JSON.stringify({ archived: true }) });
    if (!r.ok) throw new Error(`archiving ${b.name} failed: ${r.status}`);
  }
}

/** Switches a module on or off for a business, as its owner would on the Modules page. */
export async function setModule(email: string, moduleId: string, on: boolean) {
  const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gdf-client': 'web' }, body: JSON.stringify({ email, password: PASSWORD }) });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const r = await fetch(`${API}/modules/${moduleId}/${on ? 'activate' : 'deactivate'}`, { method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'x-gdf-client': 'web', 'content-type': 'application/json' }, body: '{}' });
  if (!r.ok) throw new Error(`${moduleId} ${on ? 'on' : 'off'} failed: ${r.status}`);
}
