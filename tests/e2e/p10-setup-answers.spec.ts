/** Every trade is asked only what matters to it at sign-up, and the answers can be changed later in the settings. */
import { expect, PASSWORD, SHOTS, test } from './fixtures';

const tag = Date.now().toString(36);

for (const [n, viewport] of [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`a boutique answers, starts, and changes its answers later (${n})`, async ({ page, consoleErrors: _ }) => {
    await page.setViewportSize(viewport);
    await page.goto('/register');
    const trade = page.getByLabel('Industry');
    const labels = async () => (await page.locator('fieldset label').allTextContents()).map((x) => x.trim());
    await trade.selectOption('boutique');
    const shop = page.getByRole('group', { name: 'About your shop' });
    await expect(shop.getByLabel('Alterations or stitching')).toHaveValue('yes');
    await expect(shop.getByLabel('Sizes are in')).toHaveCount(0);
    await trade.selectOption('healthcare');
    await expect(page.getByRole('group', { name: 'About your business' }).getByLabel('Branches')).toHaveValue('one');
    expect(await labels()).toEqual(['Branches']);
    await trade.selectOption('boutique');
    await shop.getByLabel('Alterations or stitching').selectOption('no');
    await page.getByLabel('Business name').fill(`Boutique ${n} ${tag}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/p10-signup-${n}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Full name').fill('Boutique Owner');
    await page.getByLabel('Work email').fill(`boutique.${n}.${tag}@example.test`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create organisation' }).click();
    await page.waitForURL('**/app');
    await expect(page.getByText('Get started: Retail and boutique')).toBeVisible();

    await page.goto('/app/alterations');
    await expect(page.getByRole('button', { name: 'New job' })).toHaveCount(0);
    await page.goto('/app/settings');
    const panel = page.locator('section', { has: page.getByRole('heading', { name: 'About your shop' }) });
    const save = panel.getByRole('button', { name: 'Save answers' });
    await expect(panel.getByLabel('Alterations or stitching')).toHaveValue('no');
    await expect(save).toBeDisabled();
    await panel.getByLabel('Alterations or stitching').selectOption('yes');
    await panel.getByLabel('Stock is kept').selectOption('stock_room');
    await expect(panel.getByText('is added to your main branch')).toBeVisible();
    await save.click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await expect(panel.getByLabel('Stock is kept')).toBeDisabled();
    await expect(panel.getByText('Its stock and records stay')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/p10-settings-${n}.png` });
    if (n === 'desk') await expect(page.getByRole('link', { name: 'Alterations' })).toBeVisible();
    await page.goto('/app/alterations');
    // An empty list offers the button a second time.
    await expect(page.getByRole('button', { name: 'New job' }).first()).toBeVisible();
  });
}
