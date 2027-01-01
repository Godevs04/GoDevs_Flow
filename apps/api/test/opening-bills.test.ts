/** Moving in, part 1: start date, old bills and advances by hand, and everything that takes a payment or shows what is owed. */
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { businessOrg, login, openingStock, openTill, PASSWORD, product as addProduct, roleId, useDatabase } from './helpers';
import { ADVANCED, agree, booksAgree, daysOn, get, inTenant, type Json, ledger, made, type Org, post, put, read, refused, secondBranch } from './pack-kit';

useDatabase();

/** The lists and the books are the same: customers = 1100, suppliers = 2000 (M12). */
async function duesAgree(o: Org) {
  await booksAgree(o);
  await inTenant(o, async () => {
    const [c, s] = await Promise.all([db().customer.aggregate({ _sum: { balanceMinor: true } }), db().supplier.aggregate({ _sum: { balanceMinor: true } })]);
    expect(Number(c._sum.balanceMinor ?? 0)).toBe(await ledger(o, '1100'));
    // A debt is a credit in the books, so the two add up to nothing.
    expect(Number(s._sum.balanceMinor ?? 0) + (await ledger(o, '2000'))).toBe(0);
  });
}
const START = daysOn(0);
let people = 0;
async function addUserWithRole(o: Org, key: string) {
  const email = `${key}-${++people}@opening.test`;
  await made(post(o.token, '/users', { name: `U ${key}`, email, password: PASSWORD, roleIds: [await roleId(o.token, key)], branchAccess: { all: true, branchIds: [] } }));
  return login(email);
}
async function product(o: Org, { stock, ...body }: Json) {
  const p = await addProduct(o.token, { unit: 'pcs', ...body });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: stock * 1000, unitCostMinor: 10_00 }]);
  return p;
}
async function shop(start = START) {
  const o = await businessOrg();
  await openTill(o.token, o.branchId);
  await made(put(o.token, '/opening', { startDate: start }));
  return o;
}
const person = (o: Org, name: string, more: object = {}) => made(post(o.token, '/customers', { name, creditLimitMinor: 100_000_00, ...more }));
const vendor = (o: Org, name: string) => made(post(o.token, '/suppliers', { name }));
const oldBill = (o: Org, partyId: string, number: string, amountMinor: number, days: number, more: object = {}) => post(o.token, '/opening/bills', { party: 'customer', partyId, number, amountMinor, date: daysOn(days), ...more });
const pay = (o: Org, id: string, amountMinor: number, more: object = {}) => post(o.token, `/customers/${id}/receipts`, { amountMinor, method: 'upi', ...more });
const sell = (o: Org, customerId: string | undefined, productId: string, more: object = {}) => post(o.token, '/sales', { branchId: o.branchId, customerId, lines: [{ productId, qtyMilli: 1000 }], payments: [], ...more });

describe('the start date', () => {
  it('is needed first, can change while nothing is booked, and is fixed afterwards', async () => {
    const o = await businessOrg();
    const c = await person(o, 'Ravi Stores');
    expect((await get(o.token, '/opening')).status).toBe('not_started');
    expect((await refused(oldBill(o, c.id, '1', 100, -10), 409)).message).toMatch(/start date/);
    await refused(put(o.token, '/opening', { startDate: daysOn(2) }), 422);
    await refused(put(o.token, '/opening', { startDate: '2027-02-30' }), 422);
    await made(put(o.token, '/opening', { startDate: daysOn(-20) }));
    expect((await made(put(o.token, '/opening', { startDate: START }))).startDate).toBe(START);
    const b = await made(oldBill(o, c.id, '1', 100_00, -10));
    await refused(put(o.token, '/opening', { startDate: daysOn(-20) }), 409);
    await made(post(o.token, `/opening/batches/${b.id}/undo`, { reason: 'Wrong date' }));
    await made(put(o.token, '/opening', { startDate: daysOn(-20) }));
  });
});

describe('old bills of customers', () => {
  let o: Org; let c: Json; let p: Json; let first: Json;
  beforeAll(async () => {
    o = await shop();
    c = await person(o, 'Ravi Stores', { phone: '9876500001' });
    p = await product(o, { name: 'Rice 1 kg', salePriceMinor: 100_00, taxRate: 0, stock: 50 });
    first = await made(oldBill(o, c.id, '1021', 8000_00, -48, { taxMinor: 1220_34, taxRate: 1800 }));
    await made(oldBill(o, c.id, '1044', 4500_00, -29, { dueDate: daysOn(-14) }));
  });

  it('are owed, with their own dates, and are booked on the evening before the start', async () => {
    expect((await get(o.token, `/customers/${c.id}`)).customer.balanceMinor).toBe(12_500_00);
    expect(await ledger(o, '1100')).toBe(12_500_00);
    expect(await ledger(o, '3200')).toBeLessThanOrEqual(-12_500_00);
    const lines = (await get(o.token, `/customers/${c.id}/statement`)).lines;
    expect(lines.map((l: Json) => [l.memo, l.debit])).toEqual([['Old bill 1021', 8000_00], ['Old bill 1044', 4500_00]]);
    for (const l of lines) expect(new Date(l.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })).toBe(daysOn(-1));
    const page = await get(o.token, `/customers/${c.id}`);
    expect(page.oldBills.map((b: Json) => [b.number, b.balanceMinor])).toEqual([['1021', 8000_00], ['1044', 4500_00]]);
    expect(page.invoices).toEqual([]);
    expect(page.stats).toEqual({ spent: 0, visits: 0 });
    expect(page.branches.dueMinor).toBe(12_500_00);
    await duesAgree(o);
  });

  it('stand in the ageing at their own age', async () => {
    const r = await get(o.token, '/reports/receivables');
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ customer: 'Ravi Stores', phone: '9876500001', d0: 4500_00, d30: 8000_00, d60: 0, d90: 0, total: 12_500_00 });
  });

  it('are in no sale, GST or profit report', async () => {
    const range = `from=${daysOn(-90)}&to=${daysOn(0)}`;
    const money = await get(o.token, `/money/summary?${range}`);
    expect(money.gst).toMatchObject({ outputTaxMinor: 0, inputTaxMinor: 0 });
    expect(money.owedToYou.totalMinor).toBe(12_500_00);
    for (const path of ['sales-register', 'item-sales', 'purchase-register']) expect((await get(o.token, `/reports/${path}?${range}`)).rows, path).toEqual([]);
    expect(await ledger(o, '4000')).toBe(0);
    expect(await ledger(o, '2100')).toBe(0);
  });

  it('cannot be entered twice, not even written differently', async () => {
    await refused(oldBill(o, c.id, '10 21', 8000_00, -48), 409);
    const both = await Promise.all([oldBill(o, c.id, 'A-7', 500_00, -20), oldBill(o, c.id, 'a-7', 500_00, -20)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    await made(post(o.token, `/opening/batches/${both.find((r) => r.status === 201)!.body.id}/undo`, { reason: 'Only a trial' }));
    const key = 'the-same-press';
    const send = () => post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, number: 'B-1', amountMinor: 100_00 }, key);
    const [x, y] = await Promise.all([send(), send()]);
    expect(x.body.id).toBe(y.body.id);
    await made(post(o.token, `/opening/batches/${x.body.id}/undo`, { reason: 'Only a trial' }));
    await duesAgree(o);
  });

  it('are settled by a payment, the oldest first, and before our own newer bills', async () => {
    const inv = await made(sell(o, c.id, p.id));
    const rc = await made(pay(o, c.id, 10_000_00));
    expect(rc.oldBills.map((b: Json) => [b.number, b.amountMinor])).toEqual([['1021', 8000_00], ['1044', 2000_00]]);
    expect(rc.allocations).toEqual([]);
    const page = await get(o.token, `/customers/${c.id}`);
    expect(Object.fromEntries(page.oldBills.map((b: Json) => [b.number, b.balanceMinor]))).toEqual({ 1021: 0, 1044: 2500_00 });
    expect(page.receipts[0].oldBills).toHaveLength(2);
    expect(page.invoices.find((i: Json) => i.id === inv.id).balanceMinor).toBe(100_00);
    // The rest of the old bill, then our own.
    const rest = await made(pay(o, c.id, 2600_00));
    expect([rest.oldBills[0].amountMinor, rest.allocations[0].amountMinor]).toEqual([2500_00, 100_00]);
    expect((await get(o.token, `/customers/${c.id}`)).customer.balanceMinor).toBe(0);
    await duesAgree(o);
    // Cancelled: everything is due again.
    const undone = await made(post(o.token, `/customers/${c.id}/receipts/${rest.id}/void`, { reason: 'Typed wrong' }));
    expect(undone.oldBills ?? []).toEqual([]);
    const again = await get(o.token, `/customers/${c.id}`);
    expect(again.oldBills.find((b: Json) => b.number === '1044').balanceMinor).toBe(2500_00);
    expect(again.customer.balanceMinor).toBe(2600_00);
    await duesAgree(o);
  });

  it('one of them can be chosen, and a repeated press settles once', async () => {
    const d = await person(o, 'Chosen Bill');
    await made(oldBill(o, d.id, '1', 300_00, -40));
    await made(oldBill(o, d.id, '2', 200_00, -30));
    const two = (await get(o.token, `/customers/${d.id}`)).oldBills.find((b: Json) => b.number === '2');
    const send = () => post(o.token, `/customers/${d.id}/receipts`, { amountMinor: 200_00, method: 'upi', openingBillId: two.id }, 'pay-once');
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.body.id).toBe(b.body.id);
    expect(a.body.oldBills).toMatchObject([{ number: '2', amountMinor: 200_00 }]);
    await refused(post(o.token, `/customers/${d.id}/receipts`, { amountMinor: 1_00, method: 'upi', openingBillId: two.id }), 409);
    await duesAgree(o);
  });

  it('two payments at the same moment never settle more than there is', async () => {
    const d = await person(o, 'Two Counters');
    await made(oldBill(o, d.id, '1', 300_00, -40));
    const r = await Promise.all([pay(o, d.id, 200_00), pay(o, d.id, 200_00)]);
    expect(r.map((x) => x.status)).toEqual([201, 201]);
    const page = await get(o.token, `/customers/${d.id}`);
    expect(page.oldBills[0]).toMatchObject({ balanceMinor: 0, paidMinor: 300_00 });
    expect(page.customer.balanceMinor).toBe(-100_00);
    await duesAgree(o);
  });

  it('count towards the credit limit', async () => {
    const d = await person(o, 'Small Limit', { creditLimitMinor: 150_00 });
    await made(oldBill(o, d.id, '1', 100_00, -40));
    const cashier = await addUserWithRole(o, 'cashier');
    const r = await sell({ ...o, token: cashier } as Org, d.id, p.id);
    expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400);
  });

  it('undo is refused once a payment builds on it, and works after that is cancelled', async () => {
    const e = await refused(post(o.token, `/opening/batches/${first.id}/undo`, { reason: 'Wrong customer' }), 409);
    expect(e.message).toMatch(/RCT/);
    const rc = (await get(o.token, `/customers/${c.id}`)).receipts.find((r: Json) => !r.voidedAt);
    await made(post(o.token, `/customers/${c.id}/receipts/${rc.id}/void`, { reason: 'Correcting' }));
    const done = await made(post(o.token, `/opening/batches/${first.id}/undo`, { reason: 'Wrong customer' }));
    expect(done).toMatchObject({ state: 'undone', undoReason: 'Wrong customer' });
    await refused(post(o.token, `/opening/batches/${first.id}/undo`, { reason: 'Again' }), 409);
    const page = await get(o.token, `/customers/${c.id}`);
    expect(page.oldBills.map((b: Json) => b.number)).toEqual(['1044']);
    // Both entries stay in the books, on the same day.
    const lines = (await get(o.token, `/customers/${c.id}/statement`)).lines.filter((l: Json) => l.source?.id === first.id);
    expect(lines.map((l: Json) => [l.debit, l.credit])).toEqual([[8000_00, 0], [0, 8000_00]]);
    expect(lines[0].date).toBe(lines[1].date);
    await duesAgree(o);
    // The number is free again.
    await made(oldBill(o, c.id, '1021', 8000_00, -48));
  });
});

describe('advances from before the start', () => {
  it('are used by the next bill on credit, and come back when that bill is cancelled', async () => {
    const o = await shop();
    const p = await product(o, { name: 'Saree', salePriceMinor: 1500_00, taxRate: 0, stock: 10 });
    const c = await person(o, 'Advance Payer', { creditLimitMinor: 0 });
    await made(post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, kind: 'advance', amountMinor: 2000_00, taxMinor: 0 }));
    expect((await get(o.token, `/customers/${c.id}`)).customer.balanceMinor).toBe(-2000_00);
    const inv = await made(sell(o, c.id, p.id, { applyAdvance: true }));
    expect(inv).toMatchObject({ balanceMinor: 0, status: 'paid' });
    expect((await get(o.token, `/customers/${c.id}`)).oldBills[0]).toMatchObject({ kind: 'advance', balanceMinor: 500_00, paidMinor: 1500_00 });
    // An advance is no debt: it is not in the ageing.
    expect((await get(o.token, '/reports/receivables')).rows).toEqual([]);
    await duesAgree(o);
    const batch = (await get(o.token, '/opening/batches')).items[0];
    expect((await refused(post(o.token, `/opening/batches/${batch.id}/undo`, { reason: 'No advance' }), 409)).message).toContain(inv.number);
    await made(post(o.token, `/sales/${inv.id}/void`, { reason: 'Wrong item' }));
    expect((await get(o.token, `/customers/${c.id}`)).oldBills[0].balanceMinor).toBe(2000_00);
    await made(post(o.token, `/opening/batches/${batch.id}/undo`, { reason: 'No advance' }));
    expect((await get(o.token, `/customers/${c.id}`)).customer.balanceMinor).toBe(0);
    await duesAgree(o);
  });
});

describe('old bills of suppliers', () => {
  it('are paid the oldest first, reopened by a cancelled payment, and stand in every total', async () => {
    const o = await shop();
    const s = await vendor(o, 'Kumar Agencies');
    const add = (number: string, amountMinor: number, days: number, more: object = {}) => made(post(o.token, '/opening/bills', { party: 'supplier', partyId: s.id, number, amountMinor, date: daysOn(days), ...more }));
    await add('K-1', 1000_00, -60, { dueDate: daysOn(-30), creditTaken: true, taxMinor: 152_54 });
    await add('K-2', 500_00, -10);
    expect(await ledger(o, '2000')).toBe(-1500_00);
    expect((await get(o.token, '/dashboard')).payable).toEqual({ total: 1500_00, overdue: 1000_00 });
    expect((await get(o.token, `/money/summary?branchId=${o.branchId}`)).youOwe).toMatchObject({ totalMinor: 1500_00, count: 1 });
    const pay1 = await made(post(o.token, `/suppliers/${s.id}/payments`, { amountMinor: 1200_00, method: 'bank' }));
    expect(pay1.oldBills.map((b: Json) => [b.number, b.amountMinor])).toEqual([['K-1', 1000_00], ['K-2', 200_00]]);
    await duesAgree(o);
    let page = await get(o.token, `/suppliers/${s.id}`);
    expect(page.supplier.balanceMinor).toBe(300_00);
    expect(page.oldBills.find((b: Json) => b.number === 'K-1')).toMatchObject({ creditTaken: true, taxMinor: 152_54, balanceMinor: 0 });
    await made(post(o.token, `/suppliers/${s.id}/payments/${pay1.id}/void`, { reason: 'Bounced' }));
    page = await get(o.token, `/suppliers/${s.id}`);
    expect(page.supplier.balanceMinor).toBe(1500_00);
    expect(page.oldBills.every((b: Json) => b.paidMinor === 0)).toBe(true);
    expect(page.payments[0].voidedAllocations).toHaveLength(2);
    // An advance to a supplier lowers what we owe.
    await made(post(o.token, '/opening/bills', { party: 'supplier', partyId: s.id, kind: 'advance', amountMinor: 200_00 }));
    expect((await get(o.token, `/suppliers/${s.id}`)).supplier.balanceMinor).toBe(1300_00);
    expect(await ledger(o, '1301')).toBe(0);
    await duesAgree(o);
  });
});

describe('dealers', () => {
  it('see old bills in dues and overdue, by the date on the bill or the days agreed', async () => {
    const o = await shop();
    await agree(o, ADVANCED);
    const c = await person(o, 'Dealer One', { priceTier: 'wholesale', creditDays: 30 });
    await made(oldBill(o, c.id, 'D-1', 700_00, -40));
    await made(oldBill(o, c.id, 'D-2', 300_00, -40, { dueDate: daysOn(20) }));
    const page = await read(o.token, `/customers/${c.id}/dealer`);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.overdueMinor).toBe(700_00);
    expect(page.body.unpaid.map((u: Json) => [u.number, u.fromBefore])).toEqual([['D-1', true], ['D-2', true]]);
    const dues = await read(o.token, '/reports/dealer-dues');
    expect(dues.status, JSON.stringify(dues.body)).toBe(200);
    expect(dues.body.rows[0]).toMatchObject({ name: 'Dealer One', notDue: 300_00, d30: 700_00, total: 1000_00 });
  });
});

describe('who may do it', () => {
  it('only somebody with the right and all branches, and never another business', async () => {
    const o = await shop();
    const c = await person(o, 'Ours');
    const b = await made(oldBill(o, c.id, '1', 100_00, -5));
    const cashier = await addUserWithRole(o, 'cashier');
    for (const r of [read(cashier, '/opening'), read(cashier, '/opening/batches'), post(cashier, '/opening/bills', { party: 'customer', partyId: c.id, amountMinor: 1 }), post(cashier, `/opening/batches/${b.id}/undo`, { reason: 'No right' })]) expect((await r).status).toBe(403);
    const accountant = await addUserWithRole(o, 'accountant');
    await made(post(accountant, '/opening/bills', { party: 'customer', partyId: c.id, number: '2', amountMinor: 100_00 }));
    const other = await shop();
    expect((await get(other.token, '/opening/batches')).items).toEqual([]);
    await refused(post(other.token, `/opening/batches/${b.id}/undo`, { reason: 'Not theirs' }), 404);
    await refused(post(other.token, '/opening/bills', { party: 'customer', partyId: c.id, amountMinor: 100 }), 404);
    const mine = await person(other, 'Theirs');
    const oldId = (await get(o.token, `/customers/${c.id}`)).oldBills[0].id;
    await refused(post(other.token, `/customers/${mine.id}/receipts`, { amountMinor: 100, method: 'upi', openingBillId: oldId }), 409);
    const two = await secondBranch(o);
    await refused(post(other.token, '/opening/bills', { party: 'customer', partyId: mine.id, amountMinor: 100, branchId: two.branchId }), 404);
  });

  it('respects a locked period', async () => {
    const o = await shop();
    const c = await person(o, 'Locked');
    const b = await made(oldBill(o, c.id, '1', 100_00, -5));
    await made(put(o.token, '/books/lock', { lockedThrough: daysOn(-1) }));
    expect((await refused(oldBill(o, c.id, '2', 100_00, -5), 409)).message).toMatch(/locked/);
    await refused(post(o.token, `/opening/batches/${b.id}/undo`, { reason: 'Too late' }), 409);
    expect((await get(o.token, `/customers/${c.id}`)).oldBills).toHaveLength(1);
    await duesAgree(o);
  });

  it('refuses dates that make no sense', async () => {
    const o = await shop();
    const c = await person(o, 'Dates');
    await refused(oldBill(o, c.id, '1', 100, 0), 422);
    await refused(oldBill(o, c.id, '1', 100, -5, { dueDate: daysOn(-6) }), 422);
    await refused(oldBill(o, c.id, '1', 0, -5), 422);
    await refused(oldBill(o, c.id, '1', 1.5, -5), 422);
  });
});
