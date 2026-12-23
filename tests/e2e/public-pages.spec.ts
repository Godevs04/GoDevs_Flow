import { expect, PASSWORD, test } from './fixtures';

const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
const headers = { 'content-type': 'application/json', 'x-gdf-client': 'web' };
const stamp = Date.now().toString(36);

/** A throwaway business with one member of staff, so nothing seeded is deleted. */
async function business() {
  const n = `${stamp}${Math.random().toString(36).slice(2, 6)}`;
  const post = async (path: string, body: unknown, token?: string) => {
    const r = await fetch(`${API}${path}`, { method: 'POST', headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    return r.json();
  };
  const name = `Closing Shop ${n}`, owner = `owner.${n}@closing.demo`, staff = `staff.${n}@closing.demo`;
  const { accessToken } = await post('/auth/register', { organization: { name, industry: 'retail' }, owner: { name: 'Closing Owner', email: owner, password: PASSWORD }, planCode: 'growth' });
  const roles = await (await fetch(`${API}/roles`, { headers: { ...headers, authorization: `Bearer ${accessToken}` } })).json();
  const cashier = (roles.items ?? roles).find((r: { key: string }) => r.key === 'cashier');
  await post('/users', { name: 'Leaving Cashier', email: staff, password: PASSWORD, roleIds: [cashier.id], branchAccess: { all: true, branchIds: [] } }, accessToken);
  return { name, owner, staff };
}

test('privacy, terms, contact and deletion pages open without signing in and link to each other', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  for (const [link, title] of [['Terms', 'Terms and conditions'], ['Contact', 'Contact'], ['Delete account', 'Delete your GoDevsFlow account']] as const) {
    await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
  }
  await page.setViewportSize({ width: 375, height: 760 });
  for (const path of ['/privacy', '/terms', '/contact', '/delete-account']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test('a member of staff deletes their account on the web and can no longer sign in', async ({ page }) => {
  const b = await business();
  await page.goto('/delete-account');
  await page.getByLabel('Email').fill(b.staff);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  const go = page.getByRole('button', { name: 'Delete my account' });
  await expect(go).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await go.click();
  await expect(page.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible();
  const again = await fetch(`${API}/auth/login`, { method: 'POST', headers, body: JSON.stringify({ email: b.staff, password: PASSWORD }) });
  expect(again.status).toBe(401);
});

test('an owner schedules closing the business and can keep it', async ({ page }) => {
  const b = await business();
  await page.goto('/delete-account');
  await page.getByLabel('Email').fill(b.owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/Type the business name/).fill(b.name);
  await page.getByRole('button', { name: 'Close this business' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`${b.name} will be erased after`) })).toBeVisible();
  await page.getByRole('button', { name: 'Keep the business' }).click();
  await expect(page.getByRole('button', { name: 'Close this business' })).toBeVisible();
});

test('search engines are given one address for each public page, and nothing of the app', async ({ page }) => {
  const canonical = page.locator('link[rel="canonical"]');
  for (const path of ['/', '/privacy', '/contact']) {
    await page.goto(`${path}?from=mail`);
    await expect(canonical).toHaveAttribute('href', `https://godevsflow.com${path}`);
  }
  await page.goto('/login');
  await expect(page.getByLabel('Work email')).toBeVisible();
  await expect(canonical).toHaveCount(0);
  expect(await (await page.request.get('/robots.txt')).text()).toContain('Sitemap: https://godevsflow.com/sitemap.xml');
  expect((await (await page.request.get('/sitemap.xml')).text()).match(/<loc>/g)).toHaveLength(5);
});
