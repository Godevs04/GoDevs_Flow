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

const PAGES = [
  ['/about', 'Company', 'About', 'About GoDevsFlow'], ['/faq', 'Company', 'Questions', 'Questions and answers'], ['/support', 'Company', 'Support', 'Support'], ['/contact', 'Company', 'Contact', 'Contact'],
  ['/privacy', 'Legal', 'Privacy', 'Privacy policy'], ['/terms', 'Legal', 'Terms', 'Terms and conditions'], ['/refunds', 'Legal', 'Refunds and cancellation', 'Refunds and cancellation'], ['/delete-account', 'Legal', 'Delete account', 'Delete your GoDevsFlow account'],
] as const;

test('every public page opens without signing in, links to the others and has its own title', async ({ page, consoleErrors }) => {
  await page.goto('/');
  const titles = new Set([await page.title()]);
  for (const [path, group, link, title] of PAGES) {
    await page.getByRole('navigation', { name: group }).getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://godevsflow.com${path}`);
    titles.add(await page.title());
  }
  expect(titles.size).toBe(PAGES.length + 1);
  expect(consoleErrors).toEqual([]);
});

test('no public page names a hidden plan, a bank transfer or another domain, and prices stand only with the plans, or scrolls sideways', async ({ page }) => {
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/', ...PAGES.map((p) => p[0])]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // The bill in the picture at the top of the homepage has example figures.
      const text = await page.evaluate(() => { document.querySelector('[aria-label^="Illustration"]')?.remove(); return `${document.head.textContent} ${document.body.textContent}`; });
      expect(text, `${path} at ${width}`).not.toMatch(/professional|bank transfer|UTR|godexflow/i);
      if (path !== '/') expect(text, `${path} at ${width}`).not.toContain('₹');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width} scrolls sideways`).toBeLessThanOrEqual(0);
    }
  }
});

test('an enquiry about Enterprise survives a lost connection and gets its reference', async ({ page }) => {
  let sent: Record<string, unknown> | undefined;
  let lost = true;
  await page.route('**/api/v1/public/enquiries', (r) => {
    if (lost) { lost = false; return r.abort(); }
    sent = r.request().postDataJSON() as typeof sent;
    return r.fulfill({ status: 201, json: { reference: 'ENQ-TEST-1' } });
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Contact sales' }).first().click();
  await expect(page.getByLabel('What is it about?')).toHaveValue('enterprise');
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByLabel('Your name')).toBeFocused();
  await expect(page.getByText('Enter your name')).toBeVisible();
  await page.getByLabel('Your name').fill('Asha');
  await page.getByLabel('Email', { exact: true }).fill('asha@example.com');
  await page.getByLabel('Your message').fill('Twelve branches.');
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('alert')).toContainText('Your text is still here');
  await expect(page.getByLabel('Your message')).toHaveValue('Twelve branches.');
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('heading', { name: 'We have your enquiry' })).toBeFocused();
  await expect(page.getByText('ENQ-TEST-1')).toBeVisible();
  expect(sent).toMatchObject({ kind: 'enterprise', name: 'Asha', email: 'asha@example.com', message: 'Twelve branches.', website: '' });
});

test('the support page shows only the ways that are switched on', async ({ page }) => {
  // The same shape as `publicSupport` in the API.
  const answer = { channels: [] as string[], hours: [{ day: 1, from: '10:00', to: '18:00' }], timezone: 'Asia/Kolkata', email: null, holidays: [] };
  await page.route('**/api/v1/public/support', (r) => r.fulfill({ json: answer }));
  await page.goto('/support');
  await expect(page.getByText('Other ways to reach us are being prepared.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Support hours' })).toHaveCount(0);
  answer.channels.push('chat');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chat' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Phone call' })).toHaveCount(0);
  await expect(page.getByText('10 am to 6 pm')).toBeVisible();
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
    // In the HTML itself, because most robots run no JavaScript, and once only after the page has started.
    expect(await (await page.request.get(path)).text()).toContain(`<link rel="canonical" href="https://godevsflow.com${path}"`);
    await page.goto(`${path}?from=mail`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(canonical).toHaveCount(1);
    await expect(canonical).toHaveAttribute('href', `https://godevsflow.com${path}`);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Work email')).toBeVisible();
  await expect(canonical).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  expect(await (await page.request.get('/robots.txt')).text()).toContain('Sitemap: https://godevsflow.com/sitemap.xml');
  expect((await (await page.request.get('/sitemap.xml')).text()).match(/<loc>/g)).toHaveLength(PAGES.length + 1);
});
