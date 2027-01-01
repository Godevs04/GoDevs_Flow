/** A shop moves in from another program: start date, customers and suppliers from lists, stock, balances, comparison, finish and open again. */
import type { Page } from '@playwright/test';
import { expect, PASSWORD, SHOTS, test } from './fixtures';

const headers = { 'x-gdf-client': 'web' };
async function shop(page: Page) {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const reg = await page.request.post('/api/v1/auth/register', { headers, data: { planCode: 'growth', organization: { name: `Moving ${tag}`, industry: 'retail', city: 'Erode', state: 'Tamil Nadu', gstin: '33AAACT1234F1Z5' }, owner: { name: 'Meena S', email: `owner-${tag}@example.test`, password: PASSWORD } } });
  expect(reg.status(), await reg.text()).toBe(201);
  const auth = { ...headers, authorization: `Bearer ${((await reg.json()) as { accessToken: string }).accessToken}` };
  return async (path: string, data?: object) => {
    const r = data ? await page.request.post(`/api/v1${path}`, { headers: auth, data }) : await page.request.get(`/api/v1${path}`, { headers: auth });
    expect(r.status(), await r.text()).toBeLessThan(300);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await r.json()) as any;
  };
}
const fits = async (page: Page, where: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${where} is wider than the screen`).toBeLessThanOrEqual(0);
/** Nothing of this table is cut off at the side. */
const whole = async (page: Page, heading: string) => expect(await page.locator('table', { has: page.getByRole('columnheader', { name: heading, exact: true }) }).first().evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth), `the table “${heading}” is cut off`).toBeLessThanOrEqual(1);
/** A day before today in India, day first as old programs print it. */
const dmy = (back: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(Date.now() - back * 86_400_000));
const sheet = (...rows: string[][]) => Buffer.from(rows.map((r) => r.map((c) => (c.includes(',') ? `"${c}"` : c)).join(',')).join('\r\n'));

for (const [n, viewport] of [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test.describe(n, () => {
    test.use({ viewport, actionTimeout: 10_000 });
    const picture = async (page: Page, name: string) => { await fits(page, name); await page.screenshot({ path: `${SHOTS}/p15-${name}-${n}.png`, fullPage: true, animations: 'disabled' }); };
    const step = async (page: Page, name: string) => {
      // The steps share button names, so the next click must wait until the page shows the new one.
      if (n === 'desk') {
        const button = page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name });
        await button.click();
        return expect(button).toHaveAttribute('aria-current', 'step');
      }
      const select = page.getByLabel('Step', { exact: true });
      const value = await select.locator('option', { hasText: name }).getAttribute('value');
      await select.selectOption(value!);
      await expect(select).toHaveValue(value!);
    };

    test('moves in completely', async ({ page, consoleErrors: _ }) => {
      test.setTimeout(120_000);
      const call = await shop(page);
      await call('/customers', { name: 'Selvi' });
      await call('/products', { name: 'Lamp', salePriceMinor: 50_000, taxRate: 1800 });

      await test.step('start date, from the start page', async () => {
        await page.goto('/app');
        await page.getByRole('link', { name: 'Bring your customers, unpaid bills and balances' }).click();
        await expect(page.getByRole('heading', { name: 'Moving in' })).toBeVisible();
        await picture(page, 'start');
        await page.getByRole('button', { name: 'Use this date' }).click();
        await expect(page.getByText('Bring a list of customers')).toBeVisible();
      });

      await test.step('customers from a file, with a question, a problem and a second answer', async () => {
        await page.getByLabel('Choose the customer list').setInputFiles({ name: 'customers.csv', mimeType: 'text/csv', buffer: sheet(
          ['Name', 'Phone', 'Bill No', 'Bill Date', 'Amount', 'Advance', 'Salesman'],
          ['Ravi Stores', '9876500001', '1021', dmy(48), '8,000.00', '', 'Mani'], ['Ravi Stores', '9876500001', '1044', dmy(29), '4500', '', ''],
          ['Anbu Traders', '9876500002', '', '', '', '2000', ''], ['Selvi', '', '77', dmy(9), '500', '', ''], ['Broken Date', '9876500009', '78', '45/45/2026', '100', '', '']) });
        await expect(page.getByText('These columns are not used: Salesman.')).toBeVisible();
        const saveIt = page.getByRole('button', { name: /^Save \d+ lines?$/ });
        await expect(saveIt).toBeDisabled();
        await picture(page, 'check');
        const answer = page.getByLabel('Decision for line 5');
        await answer.selectOption('new');
        await expect(saveIt).toBeEnabled();
        await answer.selectOption({ label: 'Use Selvi' });
        await expect(page.getByText('Please decide')).toHaveCount(0);
        await expect(saveIt).toBeEnabled();
        await saveIt.click();
        await expect(page.getByText(/2 new customers added, 1 known customer used/)).toBeVisible();
        await expect(page.getByText('1 line left out.').first()).toBeVisible();
        const file = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Download them with the reason' }).first().click();
        expect((await file).suggestedFilename()).toBe('customers-to-correct.csv');
        await expect(page.getByText('₹13,000.00').first()).toBeVisible();
        await picture(page, 'customers');
      });

      await test.step('a supplier pasted from a sheet, one more by hand, and one entry undone', async () => {
        await step(page, 'Suppliers and what you owe');
        await page.getByRole('button', { name: 'Paste from Excel' }).click();
        await page.getByLabel('Rows with their headings').fill(`Name\tPhone\tBill No\tBill Date\tAmount\nKumar Mills\t9876511111\tK-9\t${dmy(20)}\t6000`);
        await page.getByRole('button', { name: 'Check these rows' }).click();
        await page.getByRole('button', { name: 'Save 1 line' }).click();
        await expect(page.getByText(/1 new supplier added/)).toBeVisible();
        await page.getByRole('button', { name: 'Enter one by hand' }).click();
        const dialog = page.locator('[role=dialog], [role=alertdialog]');
        await dialog.getByLabel('Supplier', { exact: true }).fill('Kumar');
        await page.getByRole('listbox').getByRole('option').first().click();
        await dialog.getByLabel('Amount still open').fill('250');
        await dialog.getByLabel('Old number').fill('K-10');
        await fits(page, 'entry by hand');
        await page.screenshot({ path: `${SHOTS}/p15-by-hand-${n}.png` });
        await dialog.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByText('Entered by hand: Kumar Mills')).toBeVisible();
        await expect(page.getByText('₹6,250.00', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Undo' }).first().click();
        await page.locator('[role=dialog], [role=alertdialog]').getByLabel('Reason').fill('Entered twice');
        await page.locator('[role=dialog], [role=alertdialog]').getByRole('button', { name: 'Undo' }).click();
        await expect(page.getByText('Undone', { exact: true })).toBeVisible();
        await expect(page.getByText('₹6,250.00', { exact: true })).toHaveCount(0);
        // What belongs to suppliers is not in the list of customers.
        await step(page, 'Customers and what they owe');
        await expect(page.getByText('Customer list')).toBeVisible();
        await expect(page.getByText(/Entered by hand/)).toHaveCount(0);
      });

      await test.step('opening stock with GST taken out of the cost', async () => {
        await step(page, 'Items and stock');
        await picture(page, 'stock');
        await page.getByRole('link', { name: 'Bring in items' }).click();
        await expect(page.locator('[role=dialog], [role=alertdialog]').getByLabel('The costs in this file contain GST that I claimed')).toBeVisible();
        await page.goto('/app/settings/moving-in?step=stock');
        await page.getByRole('link', { name: 'Enter opening stock' }).click();
        await expect(page.getByLabel('The unit costs contain GST that I claimed')).toBeVisible();
        await page.getByLabel('The unit costs contain GST that I claimed').check();
        await page.getByPlaceholder('Search item, SKU or barcode').first().fill('Lamp');
        await page.getByRole('listbox').getByRole('option').first().click();
        await fits(page, 'opening stock');
        await page.screenshot({ path: `${SHOTS}/p15-stock-entry-${n}.png` });
        await page.getByLabel('Quantity', { exact: true }).fill('10');
        await page.getByLabel('Unit cost', { exact: true }).fill('118');
        await page.getByRole('button', { name: 'Post adjustment' }).click();
        await expect.poll(async () => (await call('/opening')).stockMinor).toBe(100_000);
      });

      await test.step('cash, bank, a loan and the GST credit', async () => {
        await page.goto('/app/settings/moving-in?step=accounts');
        const amounts = page.getByRole('group', { name: 'What you have' }).getByRole('textbox');
        await amounts.nth(0).fill('5000');
        await amounts.nth(1).fill('20000');
        await page.getByLabel('Add another account').selectOption('owe');
        await page.getByLabel('Name of the account').fill('Loan from Canara Bank');
        await page.getByLabel('Amount', { exact: true }).fill('7000');
        await page.getByLabel('CGST').fill('90');
        await page.getByLabel('SGST').fill('90');
        await picture(page, 'accounts');
        await page.getByRole('button', { name: 'Save balances' }).click();
        await expect(page.getByText('GST credit: compare with the portal')).toBeVisible();
        await page.getByLabel('The portal shows these amounts').check();
        await page.getByRole('button', { name: 'Confirm credit' }).click();
        await expect(page.getByText(/₹180.00 was compared with the portal/)).toBeVisible();
      });

      await test.step('comparison, a written reason, finish, open again', async () => {
        await step(page, 'Compare and finish');
        const old = (name: string) => page.getByLabel(new RegExp(`^${name}.* in the old program$`)).first();
        await expect(page.getByText('Checked: the lists of customers and suppliers equal the books, and debit equals credit.')).toBeVisible();
        const finish = page.getByRole('button', { name: 'Finish moving in' });
        await expect(finish).toBeDisabled();
        const lines = (await call('/opening/reconciliation')).lines as { name: string; oursMinor: number }[];
        for (const l of lines) await page.getByLabel(`${l.name} in the old program`, { exact: true }).fill(String(Math.abs(l.oursMinor) / 100));
        await expect(finish).toBeEnabled();
        await old(lines[0]!.name).fill('1');
        await expect(finish).toBeDisabled();
        await page.getByLabel(/^Why 1 line differs/).fill('The old program had a wrong bill');
        await whole(page, 'Balance');
        await picture(page, 'compare');
        await finish.click();
        await expect(page.getByText(/Moving in is finished, so no more/)).toBeVisible();
        await expect(page.getByRole('row', { name: /^Customers owe you/ }).getByText('₹12,999.00').filter({ visible: true })).toBeVisible();
        await expect(page.getByRole('row', { name: /^GST credit from before/ })).not.toContainText('not checked');
        await whole(page, 'Balance');
        await picture(page, 'finished');
        await page.getByRole('button', { name: 'Open again' }).click();
        await page.locator('[role=dialog], [role=alertdialog]').getByLabel('Reason').fill('A bill was forgotten');
        await page.locator('[role=dialog], [role=alertdialog]').getByRole('button', { name: 'Open again' }).click();
        await expect(page.getByRole('button', { name: 'Finish moving in' })).toBeVisible();
      });

      await test.step('old bills on the pages of the customer and the supplier, and a payment', async () => {
        const ravi = (await call('/customers?q=Ravi')).items[0].id as string;
        await page.goto(`/app/customers/${ravi}`);
        await expect(page.getByText('From before your start')).toBeVisible();
        await whole(page, 'Old bill');
        await page.getByText('From before your start').scrollIntoViewIfNeeded();
        await picture(page, 'customer');
        await page.getByRole('row', { name: /1044/ }).getByRole('button', { name: 'Receive' }).click();
        await expect(page.getByText(/settles the old bill 1044 first/)).toBeVisible();
        await page.locator('[role=dialog], [role=alertdialog]').getByLabel('Method').selectOption('upi');
        await page.getByRole('button', { name: 'Save receipt' }).click();
        await expect(page.getByRole('row', { name: /1044/ }).getByText('Paid')).toBeVisible();
        await expect(page.getByRole('row', { name: /1021/ }).getByText('₹8,000.00').last()).toBeVisible();
        const kumar = (await call('/suppliers?q=Kumar')).items[0].id as string;
        await page.goto(`/app/suppliers/${kumar}`);
        await expect(page.getByText('From before your start')).toBeVisible();
        await page.getByRole('button', { name: 'Pay supplier' }).click();
        await expect(page.locator('[role=dialog], [role=alertdialog]').getByText('Old bill K-9')).toBeVisible();
        await fits(page, 'supplier');
        await page.screenshot({ path: `${SHOTS}/p15-supplier-${n}.png` });
      });
    });
  });
}
