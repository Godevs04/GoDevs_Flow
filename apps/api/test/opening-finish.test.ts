/** Moving in, part 3: the other balances, old GST credit, opening stock, the comparison with the old program, finished and opened again. */
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { businessOrg, login, openTill, PASSWORD, product, roleId, useDatabase } from './helpers';
import { booksAgree, daysOn, get, inTenant, type Json, ledger, made, type Org, post, put, read, refused, secondBranch } from './pack-kit';

useDatabase();
const YEAR = Number(daysOn(0).slice(0, 4)) - (Number(daysOn(0).slice(5, 7)) < 4 ? 1 : 0);
/** First day of this financial year, and a day inside it (or, in April, inside the last one). */
const FIRST = `${YEAR}-04-01`;
const INSIDE = daysOn(0).slice(5, 7) === '04' ? `${YEAR - 1}-10-01` : `${YEAR}-${daysOn(0) > `${YEAR}-10-01` ? '10-01' : '04-15'}`;
const CAN_INSIDE = INSIDE <= daysOn(0);

let people = 0;
async function addUser(o: Org, key: string, branchIds?: string[]) {
  const email = `${key}-${++people}@finish.test`;
  await made(post(o.token, '/users', { name: `U ${key}`, email, password: PASSWORD, roleIds: [await roleId(o.token, key)], branchAccess: branchIds ? { all: false, branchIds } : { all: true, branchIds: [] } }));
  return login(email);
}
async function shop(start = daysOn(0), overrides: { gstin?: string } = {}) {
  const o = await businessOrg(overrides);
  await openTill(o.token, o.branchId);
  await made(put(o.token, '/opening', { startDate: start }));
  return o;
}
const accounts = (o: Org, list: Json[], more: Json = {}) => put(o.token, '/opening/accounts', { accounts: list, ...more });
const stockIn = (o: Org, productId: string, units: number, unitCostMinor: number, more: Json = {}) => post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'opening', lines: [{ productId, qtyMilli: units * 1000, unitCostMinor }], ...more });
const line = (r: Json, key: string) => r.lines.find((l: Json) => l.key === key);
const entries = (o: Org, sourceKind: string) => inTenant(o, () => db().journalEntry.findMany({ where: { sourceKind }, orderBy: { id: 'asc' } }));
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

describe('the other balances', () => {
  let o: Org;
  beforeAll(async () => { o = await shop(); });

  it('are booked on their usual side on the evening before the start, against the opening equity', async () => {
    const r = await made(accounts(o, [{ code: '1000', amountMinor: 12_500_50 }, { code: '1010', amountMinor: -40_000_00 }, { code: '1500', amountMinor: 90_000_00 }, { code: '1590', amountMinor: 30_000_00 }, { code: '2100', amountMinor: 900_00 }, { name: 'Loan from Canara Bank', side: 'owe', amountMinor: 200_000_00 }]));
    expect(r.items.find((a: Json) => a.code === '1010').amountMinor).toBe(-40_000_00);
    const loan = r.items.find((a: Json) => a.name === 'Loan from Canara Bank');
    expect(loan).toMatchObject({ code: '2500', side: 'credit', amountMinor: 200_000_00 });
    expect([await ledger(o, '1000'), await ledger(o, '1010'), await ledger(o, '1500'), await ledger(o, '1590'), await ledger(o, '2100'), await ledger(o, '2500')]).toEqual([12_500_50, -40_000_00, 90_000_00, -30_000_00, -900_00, -200_000_00]);
    expect(await ledger(o, '3200')).toBe(168_399_50);
    const [e] = await entries(o, 'opening');
    expect(day(e!.date)).toBe(daysOn(-1));
    await booksAgree(o);
  });

  it('are the same list again when nothing changed, and are replaced as a whole when something did', async () => {
    const list = [{ code: '1000', amountMinor: 12_500_50 }, { code: '1010', amountMinor: -40_000_00 }, { code: '1500', amountMinor: 90_000_00 }, { code: '1590', amountMinor: 30_000_00 }, { code: '2100', amountMinor: 900_00 }, { name: 'loan from canara bank', side: 'owe', amountMinor: 200_000_00 }];
    await made(accounts(o, [...list].reverse()));
    expect(await entries(o, 'opening')).toHaveLength(1);
    const before = (await get(o.token, '/opening/accounts')).batchId;
    const r = await made(accounts(o, [{ code: '1000', amountMinor: 5_000_00 }]));
    expect(r.batchId).not.toBe(before);
    expect([await ledger(o, '1000'), await ledger(o, '1010'), await ledger(o, '2500'), await ledger(o, '3200')]).toEqual([5_000_00, 0, 0, -5_000_00]);
    expect(await entries(o, 'opening')).toHaveLength(3);
    expect((await get(o.token, '/opening/batches')).items.map((b: Json) => [b.kind, b.state])).toEqual([['accounts', 'saved'], ['accounts', 'undone']]);
    await made(accounts(o, []));
    expect([await ledger(o, '1000'), await ledger(o, '3200')]).toEqual([0, 0]);
    expect((await get(o.token, '/opening/accounts')).batchId).toBeNull();
  });

  it.each([
    ['1100', /customer list/], ['2000', /supplier list/], ['1200', /item list/], ['3200', /worked out/], ['3000', /worked out/], ['4000', /old program/], ['6100', /old program/], ['1301', /own field/], ['2200', /advance/],
  ])('refuses account %s and says where it belongs', async (code, why) => {
    expect((await refused(accounts(o, [{ code, amountMinor: 1_00 }]), 422)).message).toMatch(why);
    expect(await ledger(o, '3200')).toBe(0);
  });

  it('refuses cash below nothing, an account twice, one that is not there, and an entry without account or name', async () => {
    expect((await refused(accounts(o, [{ code: '1000', amountMinor: -1 }]), 422)).message).toMatch(/Count it again/);
    expect((await refused(accounts(o, [{ code: '1010', amountMinor: 1 }, { code: '1010', amountMinor: 1 }]), 422)).message).toMatch(/twice/);
    await refused(accounts(o, [{ code: '1999', amountMinor: 1 }]), 404);
    await refused(accounts(o, [{ amountMinor: 1 }]), 422);
    await refused(accounts(o, [{ code: '1010', name: 'Both', side: 'own', amountMinor: 1 }]), 422);
    await refused(accounts(o, [{ code: '1010', amountMinor: 1.5 }]), 422);
  });

  it('are booked once when two people press at the same moment', async () => {
    const two = await shop();
    const r = await Promise.all([accounts(two, [{ code: '1000', amountMinor: 700_00 }]), accounts(two, [{ code: '1000', amountMinor: 700_00 }])]);
    expect(r.map((x) => x.status)).toEqual([200, 200]);
    expect(await ledger(two, '1000')).toBe(700_00);
    expect(await entries(two, 'opening')).toHaveLength(1);
  });

  it('are refused in a locked period, and nothing is left behind', async () => {
    const two = await shop();
    await made(put(two.token, '/books/lock', { lockedThrough: daysOn(-1) }));
    expect((await refused(accounts(two, [{ code: '1000', amountMinor: 1_00 }, { name: 'Loan', side: 'owe', amountMinor: 1_00 }]), 409)).message).toMatch(/locked/);
    expect((await get(two.token, '/opening/accounts')).items.some((a: Json) => a.name === 'Loan')).toBe(false);
  });
});

describe('GST credit from before the start', () => {
  const credit = { cgst: 4_000_00, sgst: 4_000_00, igst: 1_000_00 };

  it('waits in its own account, is never claimed by the import, and moves only when somebody compared it with the portal', async () => {
    const o = await shop();
    const gst = await get(o.token, `/financials/gst?from=${daysOn(-40)}&to=${daysOn(0)}`);
    await made(accounts(o, [{ code: '1010', amountMinor: 1_000_00 }], { gstCredit: credit }));
    expect([await ledger(o, '1305'), await ledger(o, '1301'), await ledger(o, '3200')]).toEqual([9_000_00, 0, -10_000_00]);
    expect(await get(o.token, `/financials/gst?from=${daysOn(-40)}&to=${daysOn(0)}`)).toMatchObject({ inputTaxMinor: gst.inputTaxMinor });
    await refused(post(o.token, '/opening/gst-credit/confirm', { checkedOn: daysOn(1) }), 422);
    const named = async () => (await get(o.token, '/opening/reconciliation')).lines.map((l: Json) => l.name).filter((x: string) => x.startsWith('GST credit'));
    expect(await named()).toEqual(['GST credit from before (not checked)']);
    const c = await made(post(o.token, '/opening/gst-credit/confirm', { checkedOn: daysOn(0) }));
    expect(c.gstCredit).toMatchObject({ checkedOn: daysOn(0), entered: { ...credit, cess: 0 } });
    expect(await named()).toEqual(['GST credit from before']);
    expect([await ledger(o, '1305'), await ledger(o, '1301'), await ledger(o, '1302'), await ledger(o, '1303'), await ledger(o, '1304')]).toEqual([0, 4_000_00, 4_000_00, 1_000_00, 0]);
    await refused(post(o.token, '/opening/gst-credit/confirm', { checkedOn: daysOn(0) }), 409);

    // Confirmed credit is not taken back from under the books.
    expect((await refused(accounts(o, [{ code: '1010', amountMinor: 2_000_00 }]), 409)).message).toMatch(/confirmed/);
    const { batchId } = await get(o.token, '/opening/accounts');
    await refused(post(o.token, `/opening/batches/${batchId}/undo`, { reason: 'Wrong list' }), 409);
    await made(post(o.token, '/opening/gst-credit/unconfirm', { reason: 'Portal shows less' }));
    await refused(post(o.token, '/opening/gst-credit/unconfirm', { reason: 'Again' }), 409);
    expect([await ledger(o, '1305'), await ledger(o, '1301')]).toEqual([9_000_00, 0]);
    await made(accounts(o, [{ code: '1010', amountMinor: 1_000_00 }], { gstCredit: { cgst: 100 } }));
    expect(await ledger(o, '1305')).toBe(100);
    await booksAgree(o);
  });

  it('is refused without a GSTIN', async () => {
    const o = await shop(daysOn(0), { gstin: '' });
    expect((await get(o.token, '/opening/accounts')).gstCredit.allowed).toBe(false);
    expect((await refused(accounts(o, [], { gstCredit: credit }), 422)).message).toMatch(/without a GSTIN/);
    await refused(post(o.token, '/opening/gst-credit/confirm', { checkedOn: daysOn(0) }), 409);
  });

  it('takes another number when the shop has an account 1305 of its own', async () => {
    const o = await shop();
    await made(post(o.token, '/accounts', { code: '1305', name: 'Deposit for the shop', type: 'asset' }));
    await made(accounts(o, [], { gstCredit: credit }));
    expect([await ledger(o, '1305'), await ledger(o, '1306')]).toEqual([0, 9_000_00]);
  });
});

describe('opening stock', () => {
  it('is dated with the other balances once there is a start date, and today without one', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Soap', unit: 'pcs', taxRate: 1800 });
    await made(stockIn(o, p.id, 10, 10_00));
    await made(put(o.token, '/opening', { startDate: daysOn(-5) }));
    const a = await made(stockIn(o, p.id, 10, 10_00));
    expect(day(new Date(a.date))).toBe(daysOn(-6));
    const found = await inTenant(o, () => Promise.all([db().stockMovement.findMany({ orderBy: { id: 'asc' } }), db().journalEntry.findMany({ where: { sourceKind: 'stock_adjustment' }, orderBy: { id: 'asc' } })]));
    for (const list of found) expect(list.map((x) => day(x.date))).toEqual([daysOn(0), daysOn(-6)]);
    // Only what is dated before the start is an opening balance in the comparison.
    expect(line(await get(o.token, '/opening/reconciliation'), 'stock').oursMinor).toBe(100_00);
    // Other corrections stay on their own day.
    expect(day(new Date((await made(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'damage', lines: [{ productId: p.id, qtyMilli: -1000 }] }))).date))).toBe(daysOn(0));
  });

  it('leaves claimed GST out of the cost, by the rate of the item, or by the price for shoes', async () => {
    const o = await shop();
    const soap = await product(o.token, { name: 'Soap', unit: 'pcs', taxRate: 1800 });
    const cheap = await product(o.token, { name: 'Sandal', unit: 'pcs', taxRate: 500, details: { gstByPrice: true } });
    const dear = await product(o.token, { name: 'Boot', unit: 'pcs', taxRate: 500, details: { gstByPrice: true } });
    await made(stockIn(o, soap.id, 10, 118_00, { costsWithGst: true }));
    await made(stockIn(o, cheap.id, 1, 2_625_00, { costsWithGst: true }));
    await made(stockIn(o, dear.id, 1, 3_540_00, { costsWithGst: true }));
    expect(await ledger(o, '1200')).toBe(1_000_00 + 2_500_00 + 3_000_00);
    await refused(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'correction', costsWithGst: true, lines: [{ productId: soap.id, qtyMilli: 1000, unitCostMinor: 1 }] }), 422);
  });

  it('keeps the GST in the cost for a shop without a GSTIN', async () => {
    const o = await shop(daysOn(0), { gstin: '' });
    const p = await product(o.token, { name: 'Soap', unit: 'pcs', taxRate: 1800 });
    expect((await refused(stockIn(o, p.id, 1, 118_00, { costsWithGst: true }), 422)).message).toMatch(/part of the cost/);
    await refused(post(o.token, '/products/import', { csv: 'Name,Cost,Stock,GST\nOil,118,2,18', commit: true, warehouseId: o.warehouseId, costsWithGst: true }), 422);
    await made(stockIn(o, p.id, 1, 118_00));
    expect(await ledger(o, '1200')).toBe(118_00);
  });

  it('from the item list has the same day and the same rule', async () => {
    const o = await shop();
    await made(post(o.token, '/products/import', { csv: 'Name,Cost,Stock,GST\nOil,118,2,18\nRice,105,1,5', commit: true, warehouseId: o.warehouseId, costsWithGst: true }));
    expect(await ledger(o, '1200')).toBe(300_00);
    expect(await inTenant(o, async () => (await db().product.findMany({ orderBy: { name: 'asc' } })).map((p) => p.purchasePriceMinor))).toEqual([100_00, 100_00]);
    expect(line(await get(o.token, '/opening/reconciliation'), 'stock')).toMatchObject({ oursMinor: 300_00 });
  });
});

/** The example of the accounting review: net worth 4,50,000, of which 70,000 is profit from before. */
async function example(start: string) {
  const o = await shop(start);
  const eve = new Date(new Date(`${start}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const p = await product(o.token, { name: 'Rice bag', unit: 'pcs', salePriceMinor: 2_000_00, taxRate: 500 });
  await made(stockIn(o, p.id, 500, 1_000_00));
  const c = await made(post(o.token, '/customers', { name: 'Ravi Stores', creditLimitMinor: 10_00_000_00 }));
  const s = await made(post(o.token, '/suppliers', { name: 'Sri Mills' }));
  await made(post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, number: '1', date: eve, amountMinor: 1_00_000_00 }));
  await made(post(o.token, '/opening/bills', { party: 'supplier', partyId: s.id, number: 'P1', date: eve, amountMinor: 2_00_000_00 }));
  await made(accounts(o, [{ code: '1010', amountMinor: 50_000_00 }]));
  return { o, c, s, p };
}
const TOTALS = { customersMinor: 1_00_000_00, suppliersMinor: 2_00_000_00, stockMinor: 5_00_000_00, netWorthMinor: 4_50_000_00, accounts: { 1010: 50_000_00 } };

describe('the comparison and the end', () => {
  it.runIf(CAN_INSIDE)('shows each total beside the old one; in the middle of a year the net worth stays where it is', async () => {
    const { o, c, p } = await example(INSIDE);
    let r = await get(o.token, '/opening/reconciliation');
    expect(r.lines.map((l: Json) => [l.key, l.oursMinor])).toEqual([['customers', 1_00_000_00], ['suppliers', 2_00_000_00], ['stock', 5_00_000_00], ['account:1010', 50_000_00], ['netWorth', 4_50_000_00]]);
    expect(r).toMatchObject({ missing: ['customers', 'suppliers', 'stock'], notCompared: ['account:1010', 'netWorth'], different: [], books: { customers: true, suppliers: true, debitEqualsCredit: true, stockDifferenceMinor: 0 } });
    expect(r.capital).toMatchObject({ allowed: false, amountMinor: 4_50_000_00 });

    // Work since the start changes the balances of today, not the comparison.
    await made(post(o.token, '/sales', { branchId: o.branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: 3000 }], payments: [] }));
    await made(post(o.token, `/customers/${c.id}/receipts`, { amountMinor: 25_000_00, method: 'upi' }));
    r = await made(put(o.token, '/opening/reconciliation', { totals: { ...TOTALS, stockMinor: 5_00_000_50 }, profitBeforeMinor: 70_000_00 }));
    expect(r.lines.map((l: Json) => l.differenceMinor)).toEqual([0, 0, -50, 0, 0]);
    expect((await get(o.token, '/opening/reconciliation')).different).toEqual(['stock']);

    expect((await refused(post(o.token, '/opening/finish', { totals: {} }), 422)).message).toMatch(/customers, suppliers and stock/);
    expect((await refused(post(o.token, '/opening/finish', { totals: { ...TOTALS, stockMinor: 5_00_000_50 } }), 422)).message).toMatch(/differ/);
    const { netWorthMinor: _n, ...noWorth } = TOTALS;
    expect((await refused(post(o.token, '/opening/finish', { totals: noWorth }), 422)).message).toMatch(/not compared/);
    const f = await made(post(o.token, '/opening/finish', { totals: { ...TOTALS, stockMinor: 5_00_000_50 }, reason: 'Rounded in the old program' }));
    expect(f).toMatchObject({ status: 'finished', differenceReason: 'Rounded in the old program' });
    r = await get(o.token, '/opening/reconciliation');
    expect(line({ lines: r.finishedWith }, 'stock')).toMatchObject({ oursMinor: 5_00_000_00, oldMinor: 5_00_000_50, differenceMinor: -50 });

    expect((await refused(post(o.token, '/opening/to-capital', { amountMinor: 4_50_000_00 }), 409)).message).toMatch(/inside a financial year/);
    // Closing that year says that the profit from before is not in it.
    const y = Number(INSIDE.slice(0, 4)) - (Number(INSIDE.slice(5, 7)) < 4 ? 1 : 0);
    expect((await get(o.token, `/books/year-close/preview?startYear=${y}`)).movedIn).toEqual({ startDate: INSIDE, profitBeforeMinor: 70_000_00 });
    expect((await get(o.token, `/books/year-close/preview?startYear=${y - 1}`)).movedIn).toBeNull();
    await booksAgree(o);
  });

  it('closes every way in when finished, and the owner alone opens it again with a reason', async () => {
    const { o, c, p } = await example(daysOn(0));
    await made(post(o.token, '/opening/finish', { totals: TOTALS }));
    const { batchId } = await get(o.token, '/opening/accounts');
    for (const call of [
      () => post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, number: '2', date: daysOn(-3), amountMinor: 1_00 }), () => accounts(o, []), () => post(o.token, `/opening/batches/${batchId}/undo`, { reason: 'Late idea' }),
      () => stockIn(o, p.id, 1, 1_00), () => post(o.token, '/opening/finish', { totals: TOTALS }), () => put(o.token, '/opening/reconciliation', { totals: {} }), () => put(o.token, '/opening', { startDate: daysOn(-1) }),
    ]) expect((await refused(call(), 409)).message).toMatch(/finished/);
    await refused(post(o.token, '/opening/reopen', {}), 422);
    const accountant = await addUser(o, 'accountant');
    await refused(post(accountant, '/opening/reopen', { reason: 'I would like to' }), 403);
    expect(await made(post(o.token, '/opening/reopen', { reason: 'One bill was forgotten' }))).toMatchObject({ status: 'open', reopenReason: 'One bill was forgotten', finishedAt: null });
    await refused(post(o.token, '/opening/reopen', { reason: 'Again' }), 409);
    await made(post(accountant, '/opening/bills', { party: 'customer', partyId: c.id, number: '2', date: daysOn(-3), amountMinor: 1_00 }));
    // The old figures are still there.
    expect(line(await get(o.token, '/opening/reconciliation'), 'customers')).toMatchObject({ oldMinor: 1_00_000_00, differenceMinor: 1_00 });
  });

  it('may move the net worth to capital at once after a start on the first day of the year, and takes it back when opened again', async () => {
    const { o } = await example(FIRST);
    expect((await refused(post(o.token, '/opening/to-capital', { amountMinor: 4_50_000_00 }), 409)).message).toMatch(/Finish/);
    await made(post(o.token, '/opening/finish', { totals: TOTALS }));
    expect((await get(o.token, '/opening/reconciliation')).capital).toMatchObject({ allowed: true, amountMinor: 4_50_000_00, moved: null });
    await refused(post(o.token, '/opening/to-capital', { amountMinor: 4_00_000_00 }), 409);
    const both = await Promise.all([post(o.token, '/opening/to-capital', { amountMinor: 4_50_000_00 }), post(o.token, '/opening/to-capital', { amountMinor: 4_50_000_00 })]);
    expect(both.map((x) => x.status).sort()).toEqual([201, 409]);
    expect([await ledger(o, '3200'), await ledger(o, '3000')]).toEqual([0, -4_50_000_00]);
    const r = await get(o.token, '/opening/reconciliation');
    expect(r.capital.moved.amountMinor).toBe(4_50_000_00);
    // The comparison still shows what was compared.
    expect(line({ lines: r.finishedWith }, 'netWorth').oursMinor).toBe(4_50_000_00);
    await made(post(o.token, '/opening/reopen', { reason: 'Bank was wrong' }));
    expect([await ledger(o, '3200'), await ledger(o, '3000')]).toEqual([-4_50_000_00, 0]);
    expect(line(await get(o.token, '/opening/reconciliation'), 'netWorth').differenceMinor).toBe(0);
    await booksAgree(o);
  });

  it('counts advances apart, and names entries of our own from before the start', async () => {
    const o = await shop();
    const c = await made(post(o.token, '/customers', { name: 'Ravi' })); const s = await made(post(o.token, '/suppliers', { name: 'Sri' }));
    const d = await made(post(o.token, '/customers', { name: 'Devi' }));
    await made(post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, number: '1', date: daysOn(-3), amountMinor: 900_00 }));
    await made(post(o.token, '/opening/bills', { party: 'customer', partyId: d.id, kind: 'advance', amountMinor: 200_00, taxMinor: 0 }));
    await made(post(o.token, '/opening/bills', { party: 'supplier', partyId: s.id, kind: 'advance', amountMinor: 300_00 }));
    const r = await get(o.token, '/opening/reconciliation');
    expect(['customers', 'customerAdvances', 'suppliers', 'supplierAdvances'].map((k) => line(r, k).oursMinor)).toEqual([900_00, 200_00, 0, 300_00]);
    expect(line(r, 'customers').otherMinor).toBeUndefined();
    const sheet = await get(o.token, `/financials/balance-sheet?to=${daysOn(0)}`);
    expect(sheet).toMatchObject({ balanced: true, advances: { fromCustomersMinor: 200_00, toSuppliersMinor: 300_00 } });
    const all = await inTenant(o, () => db().account.findMany({ where: { code: { in: ['1010', '3000'] } } }));
    const id = (code: string) => all.find((a) => a.code === code)!.id;
    await made(post(o.token, '/journals', { date: daysOn(-2), memo: 'Money put in before the start', lines: [{ accountId: id('1010'), debitMinor: 50_00, creditMinor: 0 }, { accountId: id('3000'), debitMinor: 0, creditMinor: 50_00 }] }));
    expect(line(await get(o.token, '/opening/reconciliation'), 'account:1010').oursMinor).toBe(50_00);
  });

  it('does not finish while somebody still adds balances: one waits for the other', async () => {
    const { o, c } = await example(daysOn(0));
    const [a, f] = await Promise.all([post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, number: '9', date: daysOn(-3), amountMinor: 5_00 }), post(o.token, '/opening/finish', { totals: TOTALS })]);
    // Either the bill came first and the totals differ, or finished came first and the bill is refused. Never both.
    expect([[201, 422], [409, 200]]).toContainEqual([a.status, f.status]);
  });
});

describe('sales, GST and profit', () => {
  it('are the same before and after every opening balance (A3)', async () => {
    const o = await businessOrg();
    await openTill(o.token, o.branchId);
    const p = await product(o.token, { name: 'Rice', unit: 'pcs', salePriceMinor: 105_00, taxRate: 500 });
    await made(stockIn(o, p.id, 50, 60_00));
    const c = await made(post(o.token, '/customers', { name: 'Ravi', creditLimitMinor: 1_00_000_00 })); const s = await made(post(o.token, '/suppliers', { name: 'Sri' }));
    await made(post(o.token, '/sales', { branchId: o.branchId, customerId: c.id, lines: [{ productId: p.id, qtyMilli: 2000 }], payments: [] }));
    const from = daysOn(-60); const to = daysOn(1);
    const reports = async () => Promise.all([`/financials/gst?from=${from}&to=${to}`, `/financials/profit-loss?from=${from}&to=${to}`, `/sales?from=${from}&to=${to}`, `/purchases?from=${from}&to=${to}`].map(async (u) => { const r = await read(o.token, u); expect(r.status, u).toBe(200); return r.body; }));
    const before = await reports();
    await made(put(o.token, '/opening', { startDate: daysOn(0) }));
    await made(post(o.token, '/opening/bills', { party: 'customer', partyId: c.id, number: '1', date: daysOn(-3), amountMinor: 1_180_00, taxMinor: 180_00, taxRate: 1800 }));
    await made(post(o.token, '/opening/bills', { party: 'supplier', partyId: s.id, number: 'P1', date: daysOn(-3), amountMinor: 590_00, taxMinor: 90_00, creditTaken: true }));
    await made(accounts(o, [{ code: '1000', amountMinor: 1_000_00 }, { code: '2100', amountMinor: 50_00 }], { gstCredit: { cgst: 10_00, sgst: 10_00 } }));
    await made(stockIn(o, p.id, 5, 63_00, { costsWithGst: true }));
    await made(post(o.token, '/opening/gst-credit/confirm', { checkedOn: daysOn(0) }));
    expect(await reports()).toEqual(before);
  });
});

describe('who may', () => {
  it('nobody without the right, nobody of one branch only, and nobody of another business', async () => {
    const { o } = await example(daysOn(0));
    const { branchId } = await secondBranch(o);
    const cashier = await addUser(o, 'cashier'); const oneBranch = await addUser(o, 'accountant', [branchId]);
    for (const t of [cashier, oneBranch]) {
      for (const u of ['/opening/accounts', '/opening/reconciliation']) await refused(read(t, u), 403);
      await refused(put(t, '/opening/accounts', { accounts: [] }), 403);
      await refused(post(t, '/opening/finish', { totals: TOTALS }), 403);
      await refused(post(t, '/opening/gst-credit/confirm', { checkedOn: daysOn(0) }), 403);
    }
    const other = await shop();
    const { batchId } = await get(o.token, '/opening/accounts');
    await refused(post(other.token, `/opening/batches/${batchId}/undo`, { reason: 'Not mine' }), 404);
    expect((await get(other.token, '/opening/reconciliation')).lines.map((l: Json) => l.oursMinor)).toEqual([0, 0, 0]);
    expect(await ledger(o, '1010')).toBe(50_000_00);
  });

  it('keeps what was done in the record, without names', async () => {
    const { o } = await example(daysOn(0));
    await made(post(o.token, '/opening/finish', { totals: { ...TOTALS, customersMinor: 1 }, reason: 'Known difference' }));
    await made(post(o.token, '/opening/reopen', { reason: 'Correcting' }));
    const log = await inTenant(o, async () => (await db().auditLog.findMany({ where: { action: { startsWith: 'opening.' } }, orderBy: { id: 'asc' } })).map((a) => a.action));
    expect(log).toEqual(expect.arrayContaining(['opening.accounts_saved', 'opening.finished', 'opening.reopened']));
  });
});
