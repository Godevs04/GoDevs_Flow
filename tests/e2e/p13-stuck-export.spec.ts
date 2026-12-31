import { expect, last90Days, tenantLogin, test } from './fixtures';

/** An export whose server stopped shows as failed, and one press starts it again with the same dates. */
test('a failed export can be started again from its card', async ({ page }) => {
  await tenantLogin(page, 'owner@sakthielectronics.demo');
  await page.goto('/app/reports');
  await last90Days(page);
  const reason = 'The server restarted while this file was being made. Start the export again.';
  // The first look at the run gets the answer a stopped server leaves behind.
  await page.route('**/api/v1/job-runs/*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), status: 'failed', file: null, summary: null, error: reason } });
  }, { times: 1 });
  const asked: unknown[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/exports')) asked.push(r.postDataJSON()); });
  await page.getByRole('button', { name: 'Export CSV' }).first().click();
  const now = page.getByRole('region', { name: 'Current export' });
  await expect(now.getByText(reason)).toBeVisible();
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT });
  await now.getByRole('button', { name: /^Try again/ }).click();
  await expect(now.getByRole('button', { name: /^Download/ })).toBeVisible({ timeout: 20_000 });
  expect(asked).toHaveLength(2);
  expect(asked[1]).toEqual(asked[0]);
});
