/** While Footwear is closed: staff make a link for one shop, and its owner signs up with a few answers. */
import { expect, keepStaffSession, PASSWORD, platformLogin, SHOTS, test } from './fixtures';

const tag = Date.now().toString(36);
const links: Record<string, string> = {};
const owner = (n: string) => `shoes.${n}.${tag}@example.test`;

test('staff make a link for one owner; the trade stays closed', async ({ page, consoleErrors: _ }) => {
  await platformLogin(page);
  await page.goto('/platform-admin/billing');
  await page.getByRole('tab', { name: 'Seller settings' }).click({ timeout: 10_000 });
  const form = page.locator('form', { hasText: 'Invite one business to a closed trade' });
  for (const n of ['desk', 'phone']) {
    await form.getByLabel('Trade').selectOption({ label: 'Footwear' });
    await form.getByLabel('Email of the owner').fill(owner(n));
    await form.getByRole('button', { name: 'Make link' }).click();
    links[n] = await form.getByLabel('Link for the owner').inputValue();
    expect(links[n]).toContain('/register?industry=footwear#invitation=');
  }
  await form.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/p9-invite.png` });
  await keepStaffSession(page);
});

for (const [n, viewport] of [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`the invited owner answers four questions and starts (${n})`, async ({ page, consoleErrors: _ }) => {
    test.skip(!links[n], 'needs the link made before');
    await page.setViewportSize(viewport);
    await page.goto(links[n]!);
    await expect(page.getByText('You are invited to try Footwear.')).toBeVisible();
    await page.getByLabel('Business name').fill(`Shoes ${n} ${tag}`);
    const shop = page.getByRole('group', { name: 'About your shop' });
    await expect(shop.getByLabel('You sell to')).toHaveValue('retail_only');
    if (n === 'desk') {
      await shop.getByLabel('You sell to').selectOption('retail_wholesale');
      await expect(shop.getByText('What you can do for dealers depends on your plan')).toBeVisible();
      await shop.getByLabel('Shops').selectOption('several');
      await shop.getByLabel('Stock is kept').selectOption('stock_room');
      await shop.getByLabel('Sizes are in').selectOption('EU');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/p9-signup-${n}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Full name').fill('Shoe Owner');
    const send = page.getByRole('button', { name: 'Create organisation' });
    // Another address is told so and can be corrected.
    await page.getByLabel('Work email').fill(`other.${tag}@example.test`);
    await page.getByLabel('Password').fill(PASSWORD);
    await send.click();
    await expect(page.getByText('This invitation is for another email address.').first()).toBeVisible();
    await page.getByLabel('Work email').fill(owner(n));
    await send.click();
    await page.waitForURL('**/app');
    await expect(page.getByText('Get started: Footwear')).toBeVisible();
    await expect(page.getByText('Add your other shops')).toHaveCount(n === 'desk' ? 1 : 0);
    await page.goto('/app/stock');
    await expect(page.getByText('Stock room').first()).toBeAttached({ attached: n === 'desk' });
  });
}

test('without a link Footwear is not offered, and a wrong link is refused with the reason', async ({ page, consoleErrors: _ }) => {
  await page.goto('/register');
  const list = page.getByLabel('Industry');
  await expect(list.locator('option', { hasText: 'Pharmacy' })).toHaveCount(1);
  await expect(list.locator('option', { hasText: /footwear/i })).toHaveCount(0);
  await expect(page.getByText('About your shop')).toHaveCount(0);
  await page.goto('/register?industry=footwear#invitation=broken');
  await page.reload();
  await page.getByLabel('Business name').fill('Broken link');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill('Shoe Owner');
  await page.getByLabel('Work email').fill(`broken.${tag}@example.test`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create organisation' }).click();
  await expect(page.getByText('This invitation is not complete.')).toBeVisible();
});
