import { expect, tenantLogin, test } from './fixtures';

/** Moving by the menu, as people do. The other tests open addresses directly and would miss a page that stays blank. */
for (const who of ['owner@sakthielectronics.demo', 'owner@nilgirifresh.demo', 'owner@vastra.demo']) {
  test(`every page in the menu of ${who} appears when chosen from another page`, async ({ page, consoleErrors: _ }) => {
    test.setTimeout(150_000);
    await tenantLogin(page, who);
    const menu = page.getByRole('navigation', { name: 'Main' });
    const paths = [...new Set(await menu.locator('a[href^="/app/"]').evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))];
    expect(paths.length).toBeGreaterThan(10);
    const blank: string[] = [];
    for (const path of paths) {
      await menu.locator(`a[href="${path}"]`).first().click();
      await page.waitForURL(`**${path}`);
      const shown = await page.waitForFunction(() => {
        const box = document.querySelector('main')?.firstElementChild;
        return !!box && !(box as HTMLElement).inert && getComputedStyle(box).opacity === '1' && (box.textContent ?? '').trim().length > 10;
      }, null, { timeout: 6_000 }).catch(() => null);
      if (!shown) { blank.push(path); await page.goto('/app'); }
    }
    expect(blank).toEqual([]);
  });
}
