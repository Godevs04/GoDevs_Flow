/**
 * Regression tests for the financial defects confirmed in the repository audit (F1–F20).
 * Each block names the finding it covers. Where money moves, the drawer, the ledger, the customer's
 * balance and the GST summary are checked against each other, not only the field that was wrong.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const key = () => ({ 'idempotency-key': randomUUID() });
const post = (t: string, path: string, body: object = {}, headers: Record<string, string> = {}) => api().post(V + path).set(auth(t)).set(headers).send(body);
const get = async (t: string, path: string): Promise<Json> => (await api().get(V + path).set(auth(t)).expect(200)).body;
async function made(r: PromiseLike<{ status: number; body: Json }>): Promise<Json> {
  const x = await r;
  if (x.status >= 300) throw new Error(`${x.status} ${JSON.stringify(x.body)}`);
  return x.body;
}
/** The business day (India), as the statements read it. */
const day = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const inOrg = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);

async function stocked(o: Org, opts: { price?: number; tax?: number; qty?: number; extra?: object } = {}) {
  const p = await product(o.token, { name: `Item ${randomUUID().slice(0, 6)}`, salePriceMinor: opts.price ?? 100_000, taxRate: opts.tax ?? 0, ...opts.extra });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: (opts.qty ?? 50) * 1000, unitCostMinor: 50_000 }]);
  return p as Json;
}
const customer = (o: Org, extra: object = {}) => made(post(o.token, '/customers', { name: `Customer ${randomUUID().slice(0, 6)}`, phone: `98${Math.floor(1e7 + Math.random() * 8.9e7)}`, ...extra }));
const supplier = (o: Org) => made(post(o.token, '/suppliers', { name: `Supplier ${randomUUID().slice(0, 6)}` }));
const sell = (o: Org, productId: string, qty: number, extra: object, headers = {}) => post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId, qtyMilli: qty * 1000 }], ...extra }, headers);
const giveBack = (o: Org, invoiceId: string, qty: number, refundMethod: string, headers = {}) => post(o.token, `/sales/${invoiceId}/return`, { lines: [{ index: 0, qtyMilli: qty * 1000 }], refundMethod, reason: 'Customer returned it' }, headers);
const receive = (o: Org, supplierId: string, productId: string, qty: number, extra: object = {}) => post(o.token, '/purchases', { supplierId, branchId: o.branchId, lines: [{ productId, qtyMilli: qty * 1000, unitPriceMinor: 5000 }], ...extra });
const cash = (minor: number) => [{ method: 'cash', amountMinor: minor }];

/** Net debit of one account, from the journal itself. */
const ledger = (o: Org, code: string) => inOrg(o, async () => {
  const s = await db().journalLine.aggregate({ where: { accountCode: code }, _sum: { debitMinor: true, creditMinor: true } });
  return Number(s._sum.debitMinor ?? 0) - Number(s._sum.creditMinor ?? 0);
});
const balanceOf = (o: Org, customerId: string) => inOrg(o, async () => Number((await db().customer.findUniqueOrThrow({ where: { id: customerId } })).balanceMinor));
const points = (o: Org, customerId: string) => inOrg(o, async () => (await db().customer.findUniqueOrThrow({ where: { id: customerId } })).loyaltyPoints);
const onHand = (o: Org, productId: string) => inOrg(o, async () => Number((await db().stockBalance.aggregate({ where: { productId }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0));
const drawer = async (o: Org, shiftId: string) => (await get(o.token, `/registers/${shiftId}`)).expectedCashMinor as number;
const openShift = (o: Org) => made(post(o.token, '/registers/open', { branchId: o.branchId, openingFloatMinor: 0 }));
const accounts = async (o: Org) => (await get(o.token, '/accounts')).items as Json[];
async function staff(o: Org, role: string) {
  const email = `${role}-${randomUUID().slice(0, 6)}@example.test`;
  await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: true, branchIds: [] } }));
  return login(email);
}
/** Every open bill's balance, less unused advances, is what the ledger says the customer owes. */
async function reconciles(o: Org, customerId: string) {
  const [open, receipts, balance] = await inOrg(o, async () => Promise.all([
    db().salesInvoice.aggregate({ where: { customerId, kind: 'invoice', status: { not: 'void' } }, _sum: { balanceMinor: true } }),
    db().customerReceipt.findMany({ where: { customerId, voidedAt: null } as object, include: { allocations: true } }),
    db().customer.findUniqueOrThrow({ where: { id: customerId } }),
  ]));
  const unused = receipts.reduce((a, r) => a + Number(r.amountMinor) - r.allocations.reduce((b, x) => b + Number(x.amountMinor), 0), 0);
  expect(Number(open._sum.balanceMinor ?? 0) - unused).toBe(Number(balance.balanceMinor));
}

describe('F1 account ledger', () => {
  it('closes at the full total when the account has more than 2,000 lines, and says how many are shown', async () => {
    const o = await businessOrg();
    const [a, b] = (await accounts(o)).filter((x) => x.type === 'expense');
    for (let i = 0; i < 21; i++) await made(post(o.token, '/journals', { date: day(), memo: 'Bulk entry', lines: [...Array.from({ length: 99 }, () => ({ accountId: a.id, debitMinor: 100 })), { accountId: b.id, creditMinor: 9900 }] }));
    const l = await get(o.token, `/accounts/${a.id}/ledger`);
    expect(l.closingMinor).toBe(207_900);
    expect(l.totalLines).toBe(2079);
    expect(l.lines).toHaveLength(2000);
  }, 120_000);
});

describe('F2 cash drawer', () => {
  it('takes a cash refund out of the open shift, in step with the cash account', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const s = await openShift(o);
    const inv = await made(sell(o, p.id, 2, { payments: cash(200_000) }));
    await made(giveBack(o, inv.id, 1, 'cash'));
    expect(await drawer(o, s.id)).toBe(100_000);
    expect(await ledger(o, '1000')).toBe(100_000);
    const closed = await made(post(o.token, `/registers/${s.id}/close`, { countedCashMinor: 100_000 }));
    expect(closed.differenceMinor).toBe(0);
  });

  it('takes the cash out of today\'s shift when a bill from an earlier, closed shift is voided', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const first = await openShift(o);
    const inv = await made(sell(o, p.id, 1, { payments: cash(100_000) }));
    await made(post(o.token, `/registers/${first.id}/close`, { countedCashMinor: 100_000 }));
    const second = await openShift(o);
    await made(sell(o, p.id, 3, { payments: cash(300_000) }));
    await made(post(o.token, `/sales/${inv.id}/void`, { reason: 'Wrong bill' }));
    expect(await drawer(o, second.id)).toBe(200_000);
    expect(await ledger(o, '1000')).toBe(300_000);
  });

  it('counts a void inside the same shift once', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const s = await openShift(o);
    const inv = await made(sell(o, p.id, 1, { payments: cash(100_000) }));
    await made(post(o.token, `/sales/${inv.id}/void`, { reason: 'Wrong bill' }));
    expect(await drawer(o, s.id)).toBe(0);
    expect(await ledger(o, '1000')).toBe(0);
  });
});

describe('F3 refunds never exceed what was paid', () => {
  it.each(['cash', 'store_credit'])('returning an unpaid credit bill by %s only lowers the balance', async (method) => {
    const o = await businessOrg();
    const p = await stocked(o);
    const c = await customer(o, { creditLimitMinor: 10_000_000 });
    const inv = await made(sell(o, p.id, 1, { customerId: c.id, payments: [] }));
    const cn = await made(giveBack(o, inv.id, 1, method));
    expect(cn.totalMinor).toBe(100_000);
    expect(cn.payments).toEqual([]);
    expect(cn.balanceMinor).toBe(0);
    expect((await get(o.token, `/sales/${inv.id}`)).invoice.balanceMinor).toBe(0);
    expect(await ledger(o, '1000')).toBe(0);
    expect(await ledger(o, '2200')).toBe(0);
    expect(await balanceOf(o, c.id)).toBe(0);
    await reconciles(o, c.id);
  });

  it('settles the amount due first and refunds only the part that was paid', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await stocked(o);
    const c = await customer(o, { creditLimitMinor: 10_000_000 });
    const inv = await made(sell(o, p.id, 1, { customerId: c.id, payments: cash(40_000) }));
    const cn = await made(giveBack(o, inv.id, 1, 'cash'));
    expect(cn.payments).toEqual([expect.objectContaining({ method: 'cash', amountMinor: 40_000 })]);
    expect(await ledger(o, '1000')).toBe(0);
    expect(await balanceOf(o, c.id)).toBe(0);
    await reconciles(o, c.id);
  });

  it('gives store credit only for the part that was paid', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const c = await customer(o, { creditLimitMinor: 10_000_000 });
    const inv = await made(sell(o, p.id, 1, { customerId: c.id, payments: cash(40_000) }));
    const cn = await made(giveBack(o, inv.id, 1, 'store_credit'));
    expect(cn.balanceMinor).toBe(40_000);
    expect(await ledger(o, '2200')).toBe(-40_000);
    await reconciles(o, c.id);
  });

  it('gives points back as points, not as cash', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await stocked(o);
    const c = await customer(o);
    await inOrg(o, () => db().customer.update({ where: { id: c.id }, data: { loyaltyPoints: 1000 } }));
    const inv = await made(sell(o, p.id, 1, { customerId: c.id, payments: [{ method: 'cash', amountMinor: 90_000 }, { method: 'loyalty', amountMinor: 10_000 }] }));
    const cn = await made(giveBack(o, inv.id, 1, 'cash'));
    expect(cn.payments.find((x: Json) => x.method === 'cash').amountMinor).toBe(90_000);
    expect(await ledger(o, '1000')).toBe(0);
    expect(await ledger(o, '6600')).toBe(0);
    expect(await points(o, c.id)).toBe(1000);
  });
});

describe('F4 credit notes', () => {
  it('can be spent only by the customer they were given to', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const [a, b] = [await customer(o), await customer(o)];
    const inv = await made(sell(o, p.id, 1, { customerId: a.id, payments: cash(100_000) }));
    const cn = await made(giveBack(o, inv.id, 1, 'store_credit'));
    const pay = { payments: [{ method: 'credit_note', amountMinor: 100_000, creditNoteId: cn.id }] };
    expect((await sell(o, p.id, 1, { customerId: b.id, ...pay })).status).toBe(409);
    expect((await sell(o, p.id, 1, pay)).status).toBeGreaterThanOrEqual(400);
    expect(await ledger(o, '2200')).toBe(-100_000);
    await made(sell(o, p.id, 1, { customerId: a.id, ...pay }));
    expect(await ledger(o, '2200')).toBe(0);
  });
});

describe('F5 repeated requests', () => {
  it('records a repeated supplier payment once, also when both arrive together', async () => {
    const o = await businessOrg();
    const s = await supplier(o);
    const k = key();
    const body = { amountMinor: 50_000, method: 'cash' };
    const both = await Promise.all([post(o.token, `/suppliers/${s.id}/payments`, body, k), post(o.token, `/suppliers/${s.id}/payments`, body, k)]);
    const again = await made(post(o.token, `/suppliers/${s.id}/payments`, body, k));
    expect(new Set([...both.map((r) => r.body.number), again.number]).size).toBe(1);
    expect(await ledger(o, '1000')).toBe(-50_000);
  });

  it('records a repeated purchase return once', async () => {
    const o = await businessOrg();
    const p = await stocked(o, { qty: 1 });
    const rc = await made(receive(o, (await supplier(o)).id, p.id, 5));
    const k = key();
    const body = { lines: [{ index: 0, qtyMilli: 1000 }], reason: 'Damaged' };
    const a = await made(post(o.token, `/purchases/${rc.id}/return`, body, k));
    const b = await made(post(o.token, `/purchases/${rc.id}/return`, body, k));
    expect(b.id).toBe(a.id);
    expect(await onHand(o, p.id)).toBe(5000);
  });
});

describe('F6 corrections', () => {
  it('cancels a customer receipt: bills reopen, the ledger is reversed and the reason is kept', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const c = await customer(o, { creditLimitMinor: 10_000_000 });
    const inv = await made(sell(o, p.id, 1, { customerId: c.id, payments: [] }));
    const rc = await made(post(o.token, `/customers/${c.id}/receipts`, { amountMinor: 60_000, method: 'cash' }, key()));
    const cashier = await staff(o, 'cashier');
    expect((await post(cashier, `/customers/${c.id}/receipts/${rc.id}/void`, { reason: 'Wrong customer' })).status).toBe(403);
    const v = await made(post(o.token, `/customers/${c.id}/receipts/${rc.id}/void`, { reason: 'Wrong customer' }));
    expect(v.voidReason).toBe('Wrong customer');
    const after = (await get(o.token, `/sales/${inv.id}`)).invoice;
    expect([after.balanceMinor, after.paidMinor, after.status]).toEqual([100_000, 0, 'unpaid']);
    expect(await ledger(o, '1000')).toBe(0);
    expect(await balanceOf(o, c.id)).toBe(100_000);
    await reconciles(o, c.id);
    expect((await post(o.token, `/customers/${c.id}/receipts/${rc.id}/void`, { reason: 'Wrong customer' })).status).toBe(409);
    expect(await ledger(o, '1000')).toBe(0);
  });

  it('cancels a supplier payment and reopens the bills it paid', async () => {
    const o = await businessOrg();
    const p = await stocked(o, { qty: 1 });
    const s = await supplier(o);
    const rc = await made(receive(o, s.id, p.id, 10));
    const pay = await made(post(o.token, `/suppliers/${s.id}/payments`, { amountMinor: 20_000, method: 'bank' }, key()));
    const v = await made(post(o.token, `/suppliers/${s.id}/payments/${pay.id}/void`, { reason: 'Paid twice' }));
    expect(v.voidReason).toBe('Paid twice');
    const after = (await get(o.token, `/purchases/${rc.id}`)).receipt;
    expect([after.paidMinor, after.balanceMinor]).toEqual([0, 50_000]);
    expect(await ledger(o, '1010')).toBe(0);
    expect(await ledger(o, '2000')).toBe(-50_000);
    expect((await post(o.token, `/suppliers/${s.id}/payments/${pay.id}/void`, { reason: 'Paid twice' })).status).toBe(409);
  });

  it('cancels a goods receipt: stock, average cost, order, ledger and GST go back', async () => {
    const o = await businessOrg();
    const p = await stocked(o, { qty: 10, tax: 1800 });
    const s = await supplier(o);
    const po = await made(post(o.token, '/purchase-orders', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 10_000, unitPriceMinor: 5000 }], submit: true }));
    await made(post(o.token, `/purchase-orders/${po.id}/approve`));
    const stockBefore = await ledger(o, '1200');
    const rc = await made(receive(o, s.id, p.id, 10, { purchaseOrderId: po.id, paid: { method: 'cash', amountMinor: 10_000 } }));
    const v = await made(post(o.token, `/purchases/${rc.id}/void`, { reason: 'Wrong price' }));
    expect(v.status).toBe('void');
    expect(await onHand(o, p.id)).toBe(10_000);
    expect(Number((await inOrg(o, () => db().product.findUniqueOrThrow({ where: { id: p.id } }))).avgCostMinor)).toBe(50_000);
    expect(await ledger(o, '1200')).toBe(stockBefore);
    expect(await ledger(o, '2000')).toBe(0);
    expect(await ledger(o, '1000')).toBe(0);
    expect((await get(o.token, `/financials/gst?from=${day()}&to=${day()}`)).inputTaxMinor).toBe(0);
    const order = await get(o.token, `/purchase-orders/${po.id}`);
    expect((order.order ?? order).status).toBe('approved');
    await made(receive(o, s.id, p.id, 10, { purchaseOrderId: po.id }));
  });

  it('refuses to cancel a goods receipt whose stock was sold', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Sold on', salePriceMinor: 100_000, taxRate: 0 });
    const rc = await made(receive(o, (await supplier(o)).id, p.id, 5));
    await made(sell(o, p.id, 3, { payments: cash(300_000) }));
    expect((await post(o.token, `/purchases/${rc.id}/void`, { reason: 'Wrong price' })).status).toBeGreaterThanOrEqual(400);
    expect(await onHand(o, p.id)).toBe(2000);
  });
});

describe('F7 closed GST months', () => {
  it('refuses to void a bill from an earlier month and leaves that month\'s figures alone; a return works', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await stocked(o, { price: 118_000, tax: 1800 });
    const inv = await made(sell(o, p.id, 1, { payments: cash(118_000) }));
    const now = new Date();
    const past = new Date(now.getFullYear(), now.getMonth() - 2, 15, 12);
    await inOrg(o, () => db().salesInvoice.updateMany({ where: { id: inv.id }, data: { date: past } }));
    const month = `/financials/gst?from=${day(new Date(past.getFullYear(), past.getMonth(), 1, 12))}&to=${day(new Date(past.getFullYear(), past.getMonth() + 1, 0, 12))}`;
    const r = await post(o.token, `/sales/${inv.id}/void`, { reason: 'Late void' });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/return/i);
    expect((await get(o.token, month)).outputTaxMinor).toBe(18_000);
    await made(giveBack(o, inv.id, 1, 'cash'));
    expect((await get(o.token, month)).outputTaxMinor).toBe(18_000);
    expect((await get(o.token, `/financials/gst?from=${day()}&to=${day()}`)).outputTaxMinor).toBe(-18_000);
  });
});

describe('F8, F9 goods receipts', () => {
  async function order(o: Org) {
    const s = await supplier(o);
    const p = await product(o.token, { name: `Ordered ${randomUUID().slice(0, 5)}`, salePriceMinor: 100_000, taxRate: 0 });
    const po = await made(post(o.token, '/purchase-orders', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 10_000, unitPriceMinor: 5000 }], submit: true }));
    await made(post(o.token, `/purchase-orders/${po.id}/approve`));
    return { s, p, po };
  }

  it('cannot receive more than was ordered, in one receipt or in several at once', async () => {
    const o = await businessOrg();
    const { s, p, po } = await order(o);
    expect((await receive(o, s.id, p.id, 500, { purchaseOrderId: po.id })).status).toBe(422);
    const rs = await Promise.all([1, 2, 3].map((n) => receive(o, s.id, p.id, 6, { purchaseOrderId: po.id, supplierInvoiceNo: `van ${n}` })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    await made(receive(o, s.id, p.id, 4, { purchaseOrderId: po.id, supplierInvoiceNo: 'second van' }));
    expect(await onHand(o, p.id)).toBe(10_000);
  });

  it('changes the selling price only for people who may change prices', async () => {
    const o = await businessOrg();
    const { s, p } = await order(o);
    const keeper = await staff(o, 'warehouse_manager');
    const line = (extra: object) => ({ supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: randomUUID().slice(0, 8), lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 5000, ...extra }] });
    expect((await post(keeper, '/purchases', line({ salePriceMinor: 777 }))).status).toBe(403);
    expect((await post(keeper, '/purchases', line({ mrpMinor: 777 }))).status).toBe(403);
    await made(post(keeper, '/purchases', line({ salePriceMinor: 100_000 })));
    expect(Number((await inOrg(o, () => db().product.findUniqueOrThrow({ where: { id: p.id } }))).salePriceMinor)).toBe(100_000);
    await made(post(o.token, '/purchases', line({ salePriceMinor: 120_000 })));
    expect(Number((await inOrg(o, () => db().product.findUniqueOrThrow({ where: { id: p.id } }))).salePriceMinor)).toBe(120_000);
  });
});

describe('F10 GST on expenses', () => {
  it('is shown in the GST summary and equals the ledger, without changing the net payable', async () => {
    const o = await businessOrg();
    const acc = (await accounts(o)).find((a) => a.type === 'expense');
    const e = await made(post(o.token, '/expenses', { date: day(), accountId: acc.id, amountMinor: 118_000, taxMinor: 18_000, method: 'cash' }, key()));
    const q = `/financials/gst?from=${day()}&to=${day()}`;
    const g = await get(o.token, q);
    expect(g.expenseTaxMinor).toBe(18_000);
    expect(g.expenseTaxMinor).toBe(await ledger(o, '1300'));
    expect(g.netPayableMinor).toBe(0);
    await made(post(o.token, `/expenses/${e.id}/void`));
    expect((await get(o.token, q)).expenseTaxMinor).toBe(0);
  });
});

describe('F11 quotations', () => {
  it('invoices at the quoted total when the quotation has a bill discount and line discounts', async () => {
    const o = await businessOrg();
    const [p, r] = [await stocked(o, { tax: 1800 }), await stocked(o, { price: 33_333, tax: 500 })];
    const c = await customer(o, { creditLimitMinor: 10_000_000 });
    const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: c.id, validUntil: day(), lines: [{ productId: p.id, qtyMilli: 1000 }, { productId: r.id, qtyMilli: 3000, discountRate: 750 }], billDiscountMinor: 10_000 }));
    for (const status of ['sent', 'accepted']) await made(post(o.token, `/quotations/${q.id}/status`, { status }));
    expect((await made(post(o.token, `/quotations/${q.id}/convert`, { preview: true }))).totalMinor).toBe(q.totalMinor);
    const inv = await made(post(o.token, `/quotations/${q.id}/convert`, { payments: [] }, key()));
    expect([inv.totalMinor, inv.taxMinor, inv.discountMinor]).toEqual([q.totalMinor, q.taxMinor, q.discountMinor]);
  });
});

describe('F12 advances', () => {
  it('settle the customer\'s next credit bill, once', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const c = await customer(o); // no credit limit: the advance alone must be enough
    await made(post(o.token, `/customers/${c.id}/receipts`, { amountMinor: 150_000, method: 'cash' }, key()));
    const first = await made(sell(o, p.id, 1, { customerId: c.id, payments: [] }));
    expect([first.balanceMinor, first.paidMinor, first.status]).toEqual([0, 100_000, 'paid']);
    // ₹500 of advance is left: a cashier cannot give the other ₹500 on credit.
    const cashier = await staff(o, 'cashier');
    expect((await post(cashier, '/sales', { branchId: o.branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [] })).body.error.code).toBe('CREDIT_LIMIT');
    const second = await made(sell(o, p.id, 1, { customerId: c.id, payments: cash(50_000) }));
    expect(second.balanceMinor).toBe(0);
    expect(await balanceOf(o, c.id)).toBe(0);
    await reconciles(o, c.id);
  });

  it('come back to the customer when the bill is voided', async () => {
    const o = await businessOrg();
    const p = await stocked(o);
    const c = await customer(o);
    await made(post(o.token, `/customers/${c.id}/receipts`, { amountMinor: 100_000, method: 'cash' }, key()));
    const inv = await made(sell(o, p.id, 1, { customerId: c.id, payments: [] }));
    await made(post(o.token, `/sales/${inv.id}/void`, { reason: 'Wrong item' }));
    expect(await balanceOf(o, c.id)).toBe(-100_000);
    await reconciles(o, c.id);
    expect((await made(sell(o, p.id, 1, { customerId: c.id, payments: [] }))).balanceMinor).toBe(0);
  });
});

describe('F13 batches', () => {
  it('puts each returned unit back in the batch it came from', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await product(o.token, { name: 'Batched', salePriceMinor: 10_000, taxRate: 0, tracking: 'batch' });
    const y = new Date().getFullYear() + 1;
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 1000, unitCostMinor: 5000, batchNo: 'A1', expiryDate: `${y}-01-31` }, { productId: p.id, qtyMilli: 1000, unitCostMinor: 5000, batchNo: 'B2', expiryDate: `${y}-06-30` }]);
    const inv = await made(sell(o, p.id, 2, { payments: cash(20_000) }));
    for (let i = 0; i < 2; i++) await made(giveBack(o, inv.id, 1, 'cash'));
    const held = await inOrg(o, async () => {
      const batches = await db().batch.findMany({ where: { productId: p.id } });
      const rows = await db().stockBalance.findMany({ where: { productId: p.id } });
      return Object.fromEntries(batches.map((b) => [b.batchNo, rows.filter((x) => x.batchId === b.id).reduce((a, x) => a + Number(x.qtyMilli), 0)]));
    });
    expect(held).toEqual({ A1: 1000, B2: 1000 });
  });
});

describe('F14 loyalty', () => {
  it('takes back the points earned, in proportion, and all of them on a full return', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await stocked(o);
    const c = await customer(o);
    const inv = await made(sell(o, p.id, 2, { customerId: c.id, payments: cash(200_000) }));
    const earned = await points(o, c.id);
    expect(earned).toBeGreaterThan(0);
    await made(giveBack(o, inv.id, 1, 'cash'));
    expect(await points(o, c.id)).toBe(earned / 2);
    await made(giveBack(o, inv.id, 1, 'cash'));
    expect(await points(o, c.id)).toBe(0);
  });
});

describe('F15 marketplace credit', () => {
  it('comes back when an unpaid order is cancelled', async () => {
    const o = await registerOrg();
    await db().moduleDefinition.updateMany({ where: { moduleId: 'hrm' }, data: { lifecycle: 'published', priceMonthlyMinor: 50_000, priceAnnualMinor: 500_000 } });
    const orgScope = { ...o, branchId: '', warehouseId: '' } as Org;
    await get(o.token, '/billing/overview');
    await inOrg(orgScope, async () => {
      const n = await db().saasBillingAccount.updateMany({ data: { creditMinor: 20_000 } });
      if (!n.count) await db().saasBillingAccount.create({ data: { creditMinor: 20_000 } as never });
    });
    const credit = () => inOrg(orgScope, async () => Number((await db().saasBillingAccount.findFirstOrThrow()).creditMinor));
    const r = await made(post(o.token, '/marketplace/orders', { moduleId: 'hrm' }, key()));
    expect(await credit()).toBeLessThan(20_000);
    await made(post(o.token, `/marketplace/orders/${(r.order ?? r).id}/cancel`, { reason: 'Changed my mind' }));
    expect(await credit()).toBe(20_000);
  });
});

describe('F16 bank lines', () => {
  it('can be booked again after unmatching, without leaving two entries', async () => {
    const o = await businessOrg();
    const acc = await accounts(o);
    const bank = acc.find((a) => a.code === '1010');
    const exp = acc.filter((a) => a.type === 'expense');
    await made(post(o.token, `/bank/${bank.id}/import`, { lines: [{ date: day(), description: 'Bank charge', amountMinor: -5000 }] }));
    const line = (await get(o.token, `/bank/${bank.id}/workspace?to=${day()}`)).statement[0];
    await made(post(o.token, `/bank/lines/${line.id}/post`, { accountId: exp[0].id }));
    await made(post(o.token, `/bank/lines/${line.id}/unmatch`));
    await made(post(o.token, `/bank/lines/${line.id}/post`, { accountId: exp[1].id }));
    expect(await ledger(o, '1010')).toBe(-5000);
    expect(await ledger(o, exp[0].code)).toBe(0);
    expect(await ledger(o, exp[1].code)).toBe(5000);
  });
});

describe('F17 dashboard margin', () => {
  it('falls to zero when the day\'s only sale is returned', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await stocked(o);
    const inv = await made(sell(o, p.id, 1, { payments: cash(100_000) }));
    expect((await get(o.token, '/dashboard')).today.margin ?? (await get(o.token, '/dashboard')).today.marginMinor).toBe(50_000);
    await made(giveBack(o, inv.id, 1, 'cash'));
    const t = (await get(o.token, '/dashboard')).today;
    expect(t.margin ?? t.marginMinor).toBe(0);
  });
});

describe('F18, F19 payroll', () => {
  const lastMonth = () => { const d = new Date(); return day(new Date(d.getFullYear(), d.getMonth() - 1, 15, 12)).slice(0, 7); };

  it('books the salary cost in the month worked', async () => {
    const o = await businessOrg();
    await made(post(o.token, '/employees', { name: 'Regular Pay', joinDate: '2025-01-01', monthlyCtcMinor: 3_000_000 }));
    const r = await made(post(o.token, '/payroll/runs', { period: lastMonth() }));
    await made(post(o.token, `/payroll/runs/${r.id}/approve`));
    const je = await inOrg(o, () => db().journalEntry.findFirstOrThrow({ where: { sourceId: r.id } }));
    expect(day(je.date).slice(0, 7)).toBe(lastMonth());
  });

  it('refuses to approve a payslip below zero and names the person', async () => {
    const o = await businessOrg();
    await made(post(o.token, '/employees', { name: 'Low Pay', joinDate: '2025-01-01', monthlyCtcMinor: 100_000, tdsMonthlyMinor: 500_000 }));
    const r = await made(post(o.token, '/payroll/runs', { period: lastMonth() }));
    const a = await post(o.token, `/payroll/runs/${r.id}/approve`);
    expect(a.status).toBe(409);
    expect(a.body.error.message).toContain('Low Pay');
    expect(await inOrg(o, () => db().journalEntry.count({ where: { sourceId: r.id } }))).toBe(0);
  });
});

describe('F20 rounding across part returns', () => {
  it('never refunds more than was billed', async () => {
    const o = await businessOrg();
    await openShift(o);
    const p = await stocked(o, { price: 3350 });
    const inv = await made(sell(o, p.id, 3, { payments: cash(10_100) }));
    expect(inv.totalMinor).toBe(10_100);
    let refunded = 0;
    for (let i = 0; i < 3; i++) refunded += (await made(giveBack(o, inv.id, 1, 'cash'))).totalMinor;
    expect(refunded).toBe(10_100);
    expect(await ledger(o, '1000')).toBe(0);
    expect(await ledger(o, '6400')).toBe(0);
  });
});

