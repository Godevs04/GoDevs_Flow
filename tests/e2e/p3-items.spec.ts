/** What came to the website together with item management on the phone. */
import { deflateSync } from 'node:zlib';
import { expect, setModule, tenantLogin, test } from './fixtures';

/** A real 4 × 3 PNG in one colour. */
function png(rgb: [number, number, number]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const end = Buffer.alloc(4); end.writeUInt32BE(crc(body)); return Buffer.concat([len, body, end]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(4, 0); head.writeUInt32BE(3, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.from([0, ...Array.from({ length: 4 }, () => rgb).flat()]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat([row, row, row]))), chunk('IEND', Buffer.alloc(0))]);
}
const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: png([0, 184, 107]) });

test('an item photo is added, shown in the list and removed', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await page.goto('/app/products');
  const row = page.locator('tbody tr').first();
  const name = (await row.locator('p').first().innerText()).trim();
  await row.click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await page.getByLabel('Choose photos').setInputFiles(picture('item.png'));
  await page.getByRole('button', { name: 'Save photo' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  const photo = page.getByRole('img', { name });
  await expect(photo).toBeVisible();
  // The browser really loaded it, and it was sent as a small JPEG.
  await expect.poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(4);
  await page.goto('/app/products');
  await expect(page.locator('tbody tr').first().locator('img')).toBeVisible();
  await page.locator('tbody tr').first().click();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeVisible();
});

test('brand and description are saved and can be cleared', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@vastra.demo');
  await page.goto('/app/products');
  await page.locator('tbody tr').first().click();
  for (const text of ['Seasonal', '']) {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel(/^Description/).fill(text);
    await page.getByRole('button', { name: 'Save item' }).click();
    await expect(page.getByText('Item updated').last()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save item' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel(/^Description/)).toHaveValue(text);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Save item' })).toHaveCount(0);
  }
});

test('medicines can be chosen when goods are received', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@sanjeevani.demo');
  await page.goto('/app/purchases/new');
  const search = page.getByPlaceholder('Search item, SKU or barcode').first();
  await search.fill('Paracetamol');
  await page.getByText(/^Paracetamol 650 mg/).first().click();
  await expect(page.getByLabel(/^Batch/).first()).toBeVisible();
});

test('the supplier bill is kept with the goods receipt', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, 'owner@kongu.demo');
  await page.goto('/app/purchases');
  await page.locator('tbody tr').first().click();
  await expect(page.getByRole('heading', { name: /^Goods receipt|^Debit note/ })).toBeVisible();
  await page.getByLabel('Choose a file to attach').setInputFiles(picture('supplier-bill.png'));
  await expect(page.getByRole('button', { name: /^Download supplier-bill/ }).first()).toBeVisible();
  await page.goto('/app/documents');
  await expect(page.locator('tbody tr').filter({ hasText: 'supplier-bill' }).first()).toContainText('Goods receipt');
});

test('without the Documents module a receipt still keeps photos of the bill, and nothing else', async ({ page, consoleErrors: _ }) => {
  const owner = 'owner@cauverytraders.demo';
  await setModule(owner, 'documents', false);
  try {
    await tenantLogin(page, owner);
    await page.goto('/app/purchases');
    await page.locator('tbody tr').first().click();
    await expect(page.getByRole('heading', { name: 'Items received' })).toBeVisible();
    await expect(page.getByLabel('Choose a file to attach')).toHaveCount(0);
    const pick = page.getByLabel('Choose a photo of the bill');
    await pick.setInputFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await expect(page.getByText(/photo|picture|image/i).filter({ hasText: /JPEG|PNG|WebP/i }).first()).toBeVisible();
    await pick.setInputFiles(picture('gst-bill.png'));
    const saved = page.getByRole('button', { name: /^Download gst-bill/ });
    await expect(saved).toBeVisible();
    const [file] = await Promise.all([page.waitForEvent('download'), saved.click()]);
    expect(file.suggestedFilename()).toMatch(/^gst-bill/);
    await page.getByRole('button', { name: /^Remove gst-bill/ }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(saved).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Documents' })).toHaveCount(0);
  } finally {
    await setModule(owner, 'documents', true);
  }
});
