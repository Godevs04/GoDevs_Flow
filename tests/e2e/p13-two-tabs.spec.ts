import type { BrowserContext, Page } from '@playwright/test';
import { expect, tenantLogin, test } from './fixtures';

/** Several tabs of one browser share the sign-in. The server ends a session whose cookie comes twice, so the tabs must take turns. */
const signedIn = async (page: Page) => {
  await expect(page.getByRole('navigation', { name: 'Main' }).first()).toBeVisible({ timeout: 20_000 });
  expect(new URL(page.url()).pathname).toMatch(/^\/app/);
};
const open = async (context: BrowserContext, first: Page, n: number) => {
  const tabs = [first];
  while (tabs.length < n) { const t = await context.newPage(); await t.goto('/app/customers'); await signedIn(t); tabs.push(t); }
  return tabs;
};

test('ten tabs that renew at the same moment all stay signed in', async ({ page, context }) => {
  test.setTimeout(120_000);
  await tenantLogin(page, 'owner@nilgirifresh.demo');
  const tabs = await open(context, page, 10);
  const renewals: number[] = [];
  context.on('response', (r) => { if (r.url().endsWith('/auth/refresh')) renewals.push(r.status()); });
  await Promise.all(tabs.map((t) => t.reload()));
  for (const t of tabs) await signedIn(t);
  expect(renewals.filter((s) => s !== 200)).toEqual([]);
  expect(renewals.length).toBeGreaterThanOrEqual(10);
});

test('two tabs whose short pass has run out go on with their work; signing out in one ends the other', async ({ page, context }) => {
  test.setTimeout(90_000);
  await tenantLogin(page, 'owner@nilgirifresh.demo');
  const tabs = await open(context, page, 2);
  // The server's answer when the pass has run out, once for each tab.
  let turned = 0;
  for (const t of tabs) await t.route('**/api/v1/suppliers?*', (route) => { turned++; return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"code":"UNAUTHENTICATED","message":"Sign in again"}}' }); }, { times: 1 });
  await Promise.all(tabs.map((t) => t.getByRole('navigation', { name: 'Main' }).locator('a[href="/app/suppliers"]').first().click()));
  for (const t of tabs) {
    await expect(t.getByRole('heading', { name: 'Suppliers' })).toBeVisible();
    await expect(t.getByRole('row').nth(1)).toBeVisible();
  }
  expect(turned).toBe(2);
  await signedIn(tabs[0]!);
  // Signed out here means signed out there, at the next step.
  await tabs[0]!.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include', headers: { 'x-gdf-client': 'web' } }));
  await tabs[1]!.goto('/app/customers');
  await expect(tabs[1]!).toHaveURL(/login/);
});
