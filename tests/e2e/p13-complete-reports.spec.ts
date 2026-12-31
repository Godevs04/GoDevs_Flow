import { expect, last90Days, tenantLogin, test } from './fixtures';

/** The register comes in pages; its totals are those of the whole period on every page. */
test('the sales register shows totals of all bills while only some rows are drawn', async ({ page }) => {
  await tenantLogin(page, 'owner@sakthielectronics.demo');
  // Small pages, so that the demo shop has more than one. The answers are the server's own.
  let whole: { count: number; totals: { total: number } } | undefined;
  await page.route('**/api/v1/reports/sales-register?*', async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('limit', '5');
    const r = await route.fetch({ url: url.toString() });
    whole = await r.json();
    await route.fulfill({ response: r });
  });
  await page.goto('/app/reports?r=sales-register');
  await last90Days(page);
  const foot = page.locator('tfoot');
  await expect(foot).toBeVisible();
  const count = whole!.count;
  expect(count).toBeGreaterThan(10);
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await expect(page.getByText(`5 of ${count.toLocaleString('en-IN')} rows are shown.`)).toBeVisible();
  await expect(foot).toContainText(`Total · ${count.toLocaleString('en-IN')} rows`);
  const sums = await foot.innerText();
  if (process.env.E2E_SHOT) { await page.getByRole('button', { name: 'Show more' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.E2E_SHOT }); }
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(10);
  expect(await foot.innerText()).toBe(sums);
});
