import type { Page } from '@playwright/test';
import { expect, tenantLogin, test } from './fixtures';

/** A bill and its delivery challan: cancelled together while the goods are in the shop, and not at all once they have left. */
const OWNER = 'owner@sakthielectronics.demo';
/** Makes a bill on credit with one challan, through the same server the page uses. */
const billWithLoad = async (page: Page, leaves: boolean, ewayBillNo?: string) => {
  const renewed = page.waitForResponse((r) => r.url().endsWith('/auth/refresh') && r.status() === 200);
  await page.reload();
  const { accessToken } = (await (await renewed).json()) as { accessToken: string };
  const call = async (method: 'get' | 'post', path: string, data?: object) => {
    const r = await page.request[method](`/api/v1${path}`, { headers: { authorization: `Bearer ${accessToken}`, 'idempotency-key': `e2e-${Date.now()}-${Math.random()}` }, ...(data ? { data } : {}) });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return r.json();
  };
  const tag = String(Date.now()).slice(-7);
  const boot = await call('get', '/branches');
  const branchId = (boot.items ?? boot)[0].id as string;
  const customer = await call('post', '/customers', { name: `Load ${tag}`, phone: `987${tag}`, creditLimitMinor: 100_000_000 });
  const item = await call('post', '/products', { name: `Cable drum ${tag}`, sku: `DRUM-${tag}`, unit: 'pcs', salePriceMinor: 100_000, taxRate: 1800 });
  const warehouses = await call('get', '/warehouses');
  const warehouseId = (warehouses.items ?? warehouses).find((w: { branchId: string }) => w.branchId === branchId).id;
  await call('post', '/stock/adjustments', { warehouseId, reason: 'opening', lines: [{ productId: item.id, qtyMilli: 10_000, unitCostMinor: 60_000 }] });
  const bill = await call('post', '/sales', { branchId, warehouseId, customerId: customer.id, lines: [{ productId: item.id, qtyMilli: 2_000 }], payments: [] });
  const load = await call('post', '/dispatch', { invoiceId: bill.id, lines: [{ lineIndex: 0, qtyMilli: 2_000 }], ewayBillNo });
  if (leaves) await call('post', `/dispatch/${load.id}/dispatch`, { vehicleNo: 'TN 59 AB 1234' });
  return { bill, load } as { bill: { id: string; number: string }; load: { id: string; number: string } };
};
const voidBill = async (page: Page, bill: { id: string; number: string }) => {
  await page.goto(`/app/sales/${bill.id}`);
  await page.getByRole('button', { name: 'Void', exact: true }).click();
  await page.getByLabel('Reason').fill('Customer cancelled');
  await page.getByRole('button', { name: 'Void bill' }).click();
};

test('a load that has not left is cancelled with the bill', async ({ page, consoleErrors: _ }) => {
  await tenantLogin(page, OWNER);
  const { bill, load } = await billWithLoad(page, false, '331234567890');
  await voidBill(page, bill);
  await expect(page.getByText(`${bill.number} voided, and challan ${load.number} with it`)).toBeVisible();
  await expect(page.getByText(/Cancel e-way bill 331234567890 on the government portal/)).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto(`/app/dispatch?challan=${load.id}`);
  await expect(page.getByText('Cancelled: Bill cancelled: Customer cancelled')).toBeVisible();
});

test('goods on the road: the bill stays, and the page leads on to the challan or a return', async ({ page }) => {
  await tenantLogin(page, OWNER);
  const { bill, load } = await billWithLoad(page, true);
  await voidBill(page, bill);
  await expect(page.getByRole('alert').filter({ hasText: load.number })).toContainText('on the road');
  if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT });
  await page.getByRole('button', { name: 'Make a return' }).click();
  await expect(page.getByRole('alertdialog').getByText(/Reason/).first()).toBeVisible();
  // The other way: the goods came back.
  await voidBill(page, bill);
  await page.getByRole('button', { name: `Open ${load.number}` }).click();
  await expect(page).toHaveURL(new RegExp(`challan=${load.id}`));
  await page.getByRole('dialog', { name: load.number }).getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('textbox').fill('Lorry came back');
  await page.getByRole('alertdialog').getByRole('button', { name: /Cancel challan/ }).click();
  await expect(page.getByText('Cancelled: Lorry came back')).toBeVisible();
  await voidBill(page, bill);
  await expect(page.getByText(`${bill.number} voided`, { exact: true })).toBeVisible();
});
