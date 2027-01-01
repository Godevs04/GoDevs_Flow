/** GST on purchases: it waits, GSTR-2B is read from a file, a person claims it, and only then the GST to pay goes down. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, PASSWORD, SHOTS, test } from './fixtures';

const headers = { 'x-gdf-client': 'web' };
const US = '33AAKCA1234F1Z5', THEM = '33AAACR5055K1Z5';
const indiaDay = (n = 0) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const today = indiaDay(), month = today.slice(0, 7), ddmm = (d: string) => d.split('-').reverse().join('-');

/** A registered shop with one sale, and two purchases of 1,000 rupees and 180 GST. */
async function shop(page: Page) {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'growth', organization: { name: `Shop ${tag}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu', gstin: US }, owner: { name: 'Meena S', email: `owner-${tag}@example.test`, password: PASSWORD } } });
  expect(reg.status(), await reg.text()).toBe(201);
  const auth = { ...headers, authorization: `Bearer ${(await reg.json()).accessToken}` };
  const call = async (path: string, data?: object) => {
    const r = data ? await page.request.post(`/api/v1${path}`, { headers: auth, data }) : await page.request.get(`/api/v1${path}`, { headers: auth });
    expect(r.status(), await r.text()).toBeLessThan(300);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await r.json()) as any;
  };
  const branchId = (await call('/branches')).items[0].id as string;
  const supplier = await call('/suppliers', { name: 'Kumar Traders', gstin: THEM });
  const lamp = await call('/products', { name: 'Lamp', salePriceMinor: 118_000, taxRate: 1800, priceIncludesTax: true });
  const buy = (no: string) => call('/purchases', { supplierId: supplier.id, branchId, supplierInvoiceNo: no, supplierInvoiceDate: today, lines: [{ productId: lamp.id, qtyMilli: 10_000, unitPriceMinor: 10_000, taxRate: 1800 }] });
  const [one] = [await buy('INV/0042'), await buy('INV/0043')];
  return { call, one };
}
const bill = (inum: string, o: object = {}) => ({ inum, dt: ddmm(today), val: 1180, rev: 'N', itcavl: 'Y', txval: 1000, cgst: 90, sgst: 90, igst: 0, cess: 0, ...o });
const file = (gstin: string, inv: object[], more: object = {}) => ({ name: '2b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ data: { gstin, rtnprd: `${month.slice(5)}${month.slice(0, 4)}`, gendt: ddmm(today), docdata: { b2b: [{ ctin: THEM, trdnm: 'Kumar Traders', inv }], ...more } } })) });
/** Made up and laid out like GSTR-2A, so it says nothing about the credit. */
const otherLayout = { name: '2a.json', mimeType: 'application/json', buffer: readFileSync('packages/shared/test/fixtures/gstr-2b/SYNTHETIC-other-layout.json') };
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [n, viewport] of [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test.describe(n, () => {
    test.use({ viewport, actionTimeout: 10_000 });

    test('from the purchase to the claim', async ({ page, consoleErrors: _ }) => {
      const { call, one } = await shop(page);
      const gst = () => call(`/financials/gst?from=${month}-01&to=${indiaDay(1)}`);
      expect(await gst()).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 36_000 });
      await page.goto('/app/gst-credit');
      await expect(page.getByText('Not in GSTR-2B').first()).toBeVisible();

      const input = page.getByLabel('Choose the GSTR-2B file');
      await input.setInputFiles(file(THEM, [bill('INV/0042')]));
      await expect(page.getByText(/not one of yours/)).toBeVisible();
      await input.setInputFiles(otherLayout);
      await expect(page.getByText(/looks like GSTR-1 or GSTR-2A, not GSTR-2B/)).toBeVisible();
      await input.setInputFiles(file(US, [bill('inv-42'), bill('INV/0043', { cgst: 80, sgst: 80 }), bill('Z-9')], { isd: [{ ctin: THEM, doclist: [{}, {}] }], itcrev: [{ b2b: [{ ctin: THEM, inv: [{ inum: 'OLD-7', dt: ddmm(today), val: 1180, rev: 'N', itcavl: 'Y' }] }] }] }));
      await expect(page.getByText('Amount differs')).toBeVisible();
      await expect(page.getByText('Found', { exact: true })).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: `${SHOTS}/p18-waiting-${n}.png`, fullPage: true });
      // Reading the file alone claims nothing.
      expect(await gst()).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 36_000 });

      await page.getByRole('button', { name: /3 bills/ }).click();
      const list = page.getByRole('dialog', { name: /^GSTR-2B for/ });
      await expect(list.getByText('Z-9')).toBeVisible();
      await expect(list.getByText('inv-42')).toHaveCount(0);
      await expect(list.getByText(/2 entries: credit passed on by a head office/)).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/p18-statement-${n}.png` });
      // What the supplier never paid to the State: named, without an amount when the file has none.
      await list.getByText('Without credit').click();
      await expect(list.getByText('OLD-7')).toBeVisible();
      await expect(list.getByText('Not stated')).toBeVisible();
      await list.getByRole('button', { name: 'Close' }).click();

      await page.getByLabel('Choose all on this page').check();
      await expect(page.getByRole('region', { name: 'Chosen purchases' })).toContainText('₹340.00');
      await page.getByRole('button', { name: 'Claim…' }).click();
      const ask = page.getByRole('alertdialog');
      await expect(ask.getByRole('button', { name: /^Claim for/ })).toBeDisabled();
      await ask.getByLabel('The goods or services have arrived').check();
      await ask.getByLabel('They are for the business, not for private use').check();
      await page.screenshot({ path: `${SHOTS}/p18-claim-${n}.png` });
      await ask.getByRole('button', { name: /^Claim for/ }).click();
      await expect(page.getByText(/₹340\.00 claimed for/)).toBeVisible();
      expect(await gst()).toMatchObject({ inputTaxMinor: 34_000, waitingTaxMinor: 2_000, netPayableMinor: -34_000 });

      // The purchase says where its GST stands, and leads back here.
      await page.goto(`/app/purchases/${one.id}`);
      await expect(page.getByText('GST of this purchase')).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/p18-purchase-${n}.png`, fullPage: true });
      await page.getByRole('link', { name: 'Open', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Kumar Traders' });
      await drawer.getByRole('button', { name: 'Take this claim back' }).click();
      const undo = page.getByRole('alertdialog');
      await undo.getByLabel('Reason').fill('Wrong month');
      await page.screenshot({ path: `${SHOTS}/p18-undo-${n}.png` });
      await undo.getByRole('button', { name: 'Take back' }).click();
      await expect(drawer.getByText(/Wrong month/)).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/p18-drawer-${n}.png` });
      expect(await gst()).toMatchObject({ inputTaxMinor: 16_000, waitingTaxMinor: 20_000 });

      for (const [at, name] of [['/app/money', 'money'], ['/app/financials?tab=gst', 'gst']] as const) {
        await page.goto(at);
        if (name === 'gst') await page.getByRole('tab', { name: /GST/ }).click();
        await expect(page.getByText(/^Waiting/).first()).toBeVisible();
        expect(await fits(page)).toBe(true);
        await page.screenshot({ path: `${SHOTS}/p18-${name}-${n}.png`, fullPage: true });
      }
    });
  });
}
