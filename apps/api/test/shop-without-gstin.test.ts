/** What a shop buys while it has no GSTIN of its own: the GST on the bill is part of the cost, and never a credit. */
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { businessOrg, openTill, product, useDatabase } from './helpers';
import { booksAgree, cash, claimGst, creditAgrees, daysOn, get, inTenant, ledger, ledgerOf, made, patch, post, read, refused, secondBranch, stock, type Json, type Org } from './pack-kit';

useDatabase();
const GSTIN = '33ABCDE1234F1Z5';
const OTHER_STATE = '29ABCDE1234F1Z5';
const CREDIT = ['1301', '1302', '1303', '1304'];
const shop = async (gstin: string, over = {}) => { const o = await businessOrg({ gstin, ...over }); await openTill(o.token, o.branchId); return o; };
const supplier = (o: Org, gstin?: string) => made(post(o.token, '/suppliers', { name: 'Kumar Traders', ...(gstin ? { gstin } : {}) }));
let bill = 0;
const buy = (o: Org, supplierId: string, productId: string, qty: number, unitPriceMinor: number, line: Json = {}, over: Json = {}) =>
  post(o.token, '/purchases', { supplierId, branchId: o.branchId, supplierInvoiceNo: `W-${++bill}`, lines: [{ productId, qtyMilli: qty * 1000, unitPriceMinor, ...line }], ...over });
const credit = async (o: Org) => { let n = 0; for (const a of CREDIT) n += Math.abs(await ledger(o, a)); return n; };
const item = async (o: Org, id: string) => (await get(o.token, `/products/${id}`)).product as Json;
const report = (o: Org) => get(o.token, `/financials/gst?from=${daysOn(-1)}&to=${daysOn(1)}`);
const valued = async (o: Org) => (await get(o.token, '/reports/stock-valuation')).rows.reduce((a: number, r: Json) => a + r.value, 0) as number;
const register = (o: Org, gstin: string) => made(patch(o.token, '/organization', { gstin }));
const lamp = (o: Org, over = {}) => product(o.token, { name: 'Lamp', salePriceMinor: 50_000, taxRate: 1800, ...over });

describe('buying without a GSTIN of one\'s own', () => {
  it('puts the GST of a registered supplier into the cost: no credit in the books or the report, and the bill stays as it is', async () => {
    const o = await shop('');
    const s = await supplier(o, GSTIN);
    const p = await lamp(o);
    const r = await made(buy(o, s.id, p.id, 10, 10_000));
    // The supplier's bill, as printed.
    expect(r).toMatchObject({ taxUse: 'cost', taxableMinor: 100_000, cgstMinor: 9_000, sgstMinor: 9_000, taxMinor: 18_000, totalMinor: 118_000, balanceMinor: 118_000 });
    expect(r.taxSummary).toHaveLength(1);
    expect(await credit(o)).toBe(0);
    expect(await ledger(o, '1200')).toBe(118_000);
    expect(await ledger(o, '2000')).toBe(-118_000);
    // The cost of a piece holds the tax. The last price paid stays before GST: it fills in the next bill.
    expect(await item(o, p.id)).toMatchObject({ avgCostMinor: 11_800, purchasePriceMinor: 10_000 });
    expect(await valued(o)).toBe(118_000);
    expect(await report(o)).toMatchObject({ inward: [], inputTaxMinor: 0, netPayableMinor: 0 });
    await booksAgree(o);
  });

  it('takes the real cost when the goods are sold', async () => {
    const o = await shop('');
    const p = await lamp(o);
    await made(buy(o, (await supplier(o, GSTIN)).id, p.id, 10, 10_000));
    await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 4_000 }], payments: cash(200_000) }));
    expect(await ledger(o, '1200')).toBe(70_800);
    expect(await ledger(o, '5000')).toBe(47_200);
    await booksAgree(o);
  });

  it('does the same for IGST, cess, free pieces, batches, numbered pieces and things that are not stock', async () => {
    const o = await shop('');
    const s = await supplier(o, OTHER_STATE);
    const drink = await lamp(o, { name: 'Drink', taxRate: 4000, cessRate: 1200 });
    const a = await made(buy(o, s.id, drink.id, 10, 10_000, { freeQtyMilli: 2_000 }));
    expect(a).toMatchObject({ igstMinor: 40_000, cessMinor: 12_000, totalMinor: 152_000 });
    expect((await item(o, drink.id)).avgCostMinor).toBe(12_667);
    const milk = await lamp(o, { name: 'Milk', taxRate: 500, tracking: 'batch' });
    await made(buy(o, s.id, milk.id, 10, 10_000, { batchNo: 'M1', expiryDate: '2099-01-01' }));
    const phone = await lamp(o, { name: 'Phone', tracking: 'serial', salePriceMinor: 5_000_000 });
    await made(buy(o, s.id, phone.id, 1, 1_000_000, { serialNos: ['A1'] }));
    await inTenant(o, async () => {
      expect(Number((await db().batch.findFirst({ where: { batchNo: 'M1' } }))!.costMinor)).toBe(10_500);
      expect(Number((await db().serial.findFirst({ where: { serialNo: 'A1' } }))!.costMinor)).toBe(1_180_000);
    });
    expect(await ledger(o, '1200')).toBe(152_000 + 105_000 + 1_180_000);
    const repair = await lamp(o, { name: 'Repair', kind: 'service' });
    await made(buy(o, s.id, repair.id, 1, 100_000));
    expect(await ledger(o, '6500')).toBe(118_000);
    expect(await credit(o)).toBe(0);
    await booksAgree(o);
  });

  it('takes the whole cost back on a return and on a cancelled receipt, and books no credit note tax', async () => {
    const o = await shop('');
    const s = await supplier(o, GSTIN);
    const p = await lamp(o);
    const repair = await lamp(o, { name: 'Repair', kind: 'service' });
    const r = await made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: 'RET-1', lines: [{ productId: p.id, qtyMilli: 10_000, unitPriceMinor: 10_000 }, { productId: repair.id, qtyMilli: 2_000, unitPriceMinor: 10_000 }] }));
    const back = await made(post(o.token, `/purchases/${r.id}/return`, { lines: [{ index: 0, qtyMilli: 4_000 }, { index: 1, qtyMilli: 1_000 }], reason: 'Broken' }));
    expect(back).toMatchObject({ kind: 'return', taxUse: 'cost', taxMinor: 9_000, totalMinor: 59_000 });
    expect(await ledger(o, '1200')).toBe(70_800);
    expect(await ledger(o, '6500')).toBe(11_800);
    expect(await ledger(o, '2000')).toBe(-82_600);
    const wrong = await made(buy(o, s.id, p.id, 5, 20_000));
    await made(post(o.token, `/purchases/${wrong.id}/void`, { reason: 'Typed twice' }));
    expect(await ledger(o, '1200')).toBe(70_800);
    expect(await valued(o)).toBe(70_800);
    expect(await ledger(o, '5200')).toBe(0);
    expect(await credit(o)).toBe(0);
    expect(await report(o)).toMatchObject({ inward: [], inputTaxMinor: 0 });
    await booksAgree(o);
  });

  it('follows what was booked, not today\'s registration, when a purchase is returned or cancelled later', async () => {
    const o = await shop('');
    const s = await supplier(o, GSTIN);
    const p = await lamp(o);
    const [a, b] = [await made(buy(o, s.id, p.id, 10, 10_000)), await made(buy(o, s.id, p.id, 5, 10_000))];
    await register(o, GSTIN);
    expect(await made(post(o.token, `/purchases/${a.id}/return`, { lines: [{ index: 0, qtyMilli: 10_000 }], reason: 'Broken' }))).toMatchObject({ taxUse: 'cost' });
    await made(post(o.token, `/purchases/${b.id}/void`, { reason: 'Typed twice' }));
    expect(await credit(o)).toBe(0);
    expect(await ledger(o, '1200')).toBe(0);
    // The other way round: credit that was taken is given back, though the shop has no GSTIN any more.
    const c = await made(buy(o, s.id, p.id, 10, 10_000));
    expect(c.taxUse).toBe('credit');
    expect(await report(o)).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 18_000 });
    await claimGst(o, c.id);
    expect(await report(o)).toMatchObject({ inputTaxMinor: 18_000, waitingTaxMinor: 0 });
    await register(o, '');
    expect(await made(post(o.token, `/purchases/${c.id}/return`, { lines: [{ index: 0, qtyMilli: 10_000 }], reason: 'Broken' }))).toMatchObject({ taxUse: 'credit' });
    expect(await credit(o)).toBe(0);
    expect(await ledger(o, '1200')).toBe(0);
    expect(await report(o)).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 0 });
    await booksAgree(o);
    await creditAgrees(o);
  });

  it('decides branch by branch', async () => {
    const o = await shop('');
    const two = await secondBranch(o);
    await made(patch(o.token, `/branches/${two.branchId}`, { gstin: GSTIN }));
    const s = await supplier(o, GSTIN);
    const p = await lamp(o);
    expect((await made(buy(o, s.id, p.id, 1, 10_000))).taxUse).toBe('cost');
    const there = await made(buy(o, s.id, p.id, 1, 10_000, {}, { branchId: two.branchId, warehouseId: two.warehouseId }));
    expect(there.taxUse).toBe('credit');
    expect([await ledgerOf(o, 'gst_waiting'), await credit(o)]).toEqual([1_800, 0]);
    expect(await ledger(o, '1200')).toBe(21_800);
    await claimGst(o, there.id);
    expect(await ledger(o, '1301') + await ledger(o, '1302')).toBe(1_800);
    expect(await report(o)).toMatchObject({ inputTaxMinor: 1_800 });
  });

  it('report and books agree through purchases, sales, returns and cancellations, whatever the registration at the time', async () => {
    const o = await shop('');
    const s = await supplier(o, GSTIN);
    const items = [await lamp(o, { salePriceMinor: 90_000 }), await lamp(o, { name: 'Case of 24', taxRate: 500, salePriceMinor: 90_000 })];
    let seed = 20270101;
    const n = (max: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * max); };
    const receipts: Json[] = [];
    let [registered, done, claims, back] = [false, 0, 0, 0];
    for (let i = 0; i < 70; i++) {
      const p = items[n(2)]!;
      const what = n(10);
      if (i % 20 === 19) { registered = !registered; await register(o, registered ? GSTIN : ''); }
      let r;
      if (what < 5) { r = await buy(o, s.id, p.id, 1 + n(9), 1_000 + n(30_000)); if (r.status < 300) receipts.push(r.body); }
      else if (what < 7) r = await post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1_000 * (1 + n(3)) }], payments: cash(10_000_000) });
      else if (receipts.length) { const x = receipts[n(receipts.length)]!; r = what < 9 ? await post(o.token, `/purchases/${x.id}/return`, { lines: [{ index: 0, qtyMilli: 1_000 }], reason: 'Broken' }) : await post(o.token, `/purchases/${x.id}/void`, { reason: 'Typed twice' }); }
      if (r && r.status < 300) done++;
      // Now and then somebody claims what waits, or takes a claim back.
      if (registered && i % 3 === 0) {
        const open = (await get(o.token, '/gst-credits?list=waiting')).items.filter((c: Json) => c.claimableMinor);
        if (open.length) { const c = open[n(open.length)]; await made(post(o.token, '/gst-credits/claim', { items: [{ creditId: c.id, amountMinor: c.claimableMinor }], returnMonth: daysOn(0).slice(0, 7), received: true, forBusiness: true, seenOnPortal: true })); claims++; }
      }
      if (i % 11 === 5) {
        const had = (await get(o.token, '/gst-credits?list=claimed')).items[0];
        const claim = had && (await get(o.token, `/gst-credits/${had.id}`)).entries.find((e: Json) => e.step === 'claim' && !e.takenBack);
        const u = claim && await post(o.token, `/gst-credits/${had.id}/unclaim`, { entryId: claim.id, reason: 'By mistake' });
        // Refused where goods went back meanwhile.
        if (u) { expect([200, 409]).toContain(u.status); if (u.status === 200) back++; }
      }
      expect(r?.status ?? 200).toBeLessThan(500);
    }
    expect(done).toBeGreaterThan(40);
    expect(claims).toBeGreaterThan(5);
    expect(back).toBeGreaterThan(0);
    // The value report rounds each item once.
    expect(Math.abs(await valued(o) - await ledger(o, '1200'))).toBeLessThanOrEqual(2);
    let held = 0; for (const a of CREDIT) held += await ledger(o, a);
    expect(held).toBeGreaterThan(0);
    expect((await report(o)).inputTaxMinor).toBe(held);
    expect((await report(o)).waitingTaxMinor).toBe(await ledgerOf(o, 'gst_waiting'));
    await booksAgree(o);
    await creditAgrees(o);
  }, 90_000);
});

describe('what must stay as it was', () => {
  it('a registered shop keeps the GST of a registered supplier apart, as waiting, and its cost is without GST', async () => {
    const o = await shop(GSTIN);
    const p = await lamp(o);
    expect(await made(buy(o, (await supplier(o, GSTIN)).id, p.id, 10, 10_000))).toMatchObject({ taxUse: 'credit', totalMinor: 118_000 });
    expect([await ledger(o, '1200'), await ledgerOf(o, 'gst_waiting'), await credit(o)]).toEqual([100_000, 18_000, 0]);
    expect(await item(o, p.id)).toMatchObject({ avgCostMinor: 10_000, purchasePriceMinor: 10_000 });
    expect(await report(o)).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 18_000, netPayableMinor: 0 });
  });

  it('a supplier without a GSTIN: the full price is the cost, a typed rate is refused, and nothing is taken for reverse charge', async () => {
    for (const mine of [GSTIN, '']) {
      const o = await shop(mine);
      const s = await supplier(o);
      const p = await lamp(o);
      expect(await made(buy(o, s.id, p.id, 10, 10_000))).toMatchObject({ taxMinor: 0, totalMinor: 100_000 });
      await refused(buy(o, s.id, p.id, 1, 10_000, { taxRate: 1800 }), 422);
      expect(await credit(o)).toBe(0);
      expect(await ledger(o, '1200')).toBe(100_000);
      expect(await ledger(o, '2000')).toBe(-100_000);
      // Only stock and the supplier: no tax of any kind is owed or claimed.
      const used = await inTenant(o, async () => [...new Set((await db().journalLine.findMany({ where: { entry: { sourceKind: 'purchase_receipt' } }, select: { accountCode: true } })).map((l) => l.accountCode))].sort());
      expect(used).toEqual(['1200', '2000']);
      expect(await report(o)).toMatchObject({ inputTaxMinor: 0, outputTaxMinor: 0 });
    }
  });

  it('a supplier whose bill shows no GST, such as one under composition: rate 0 stays 0 for both kinds of shop', async () => {
    for (const mine of [GSTIN, '']) {
      const o = await shop(mine);
      const p = await lamp(o);
      expect(await made(buy(o, (await supplier(o, GSTIN)).id, p.id, 10, 10_000, { taxRate: 0 }))).toMatchObject({ taxMinor: 0, totalMinor: 100_000 });
      expect(await ledger(o, '1200')).toBe(100_000);
      expect(await credit(o)).toBe(0);
    }
  });

  it('receipts from before this version keep what was booked', async () => {
    const o = await shop('');
    const s = await supplier(o, GSTIN);
    const p = await lamp(o);
    const r = await made(buy(o, s.id, p.id, 10, 10_000));
    // As the version before booked it: credit, although the shop had no GSTIN.
    await inTenant(o, () => db().purchaseReceipt.update({ where: { id: r.id }, data: { taxUse: 'credit' } }));
    expect(await report(o)).toMatchObject({ inputTaxMinor: 18_000 });
    const back = await made(post(o.token, `/purchases/${r.id}/return`, { lines: [{ index: 0, qtyMilli: 1_000 }], reason: 'Broken' }));
    expect(back.taxUse).toBe('credit');
    expect(await ledger(o, '1301') + await ledger(o, '1302')).toBe(-1_800);
  });

  it('another business can neither read a purchase nor return it', async () => {
    const [mine, theirs] = [await shop(''), await shop(GSTIN)];
    const p = await lamp(mine);
    const r = await made(buy(mine, (await supplier(mine, GSTIN)).id, p.id, 10, 10_000));
    expect((await read(theirs.token, `/purchases/${r.id}`)).status).toBe(404);
    await refused(post(theirs.token, `/purchases/${r.id}/return`, { lines: [{ index: 0, qtyMilli: 1_000 }], reason: 'x y z' }), 404);
    expect(await inTenant(theirs, () => db().purchaseReceipt.updateMany({ data: { taxUse: 'credit' } }))).toMatchObject({ count: 0 });
    expect(await stock(mine, p.id)).toBe(10);
    expect(await report(theirs)).toMatchObject({ inputTaxMinor: 0 });
  });
});

describe('other bills with GST on them', () => {
  const spend = async (o: Org) => {
    const account = (await get(o.token, '/accounts')).items.find((a: Json) => a.code === '6010');
    return made(post(o.token, '/expenses', { date: daysOn(0), accountId: account.id, amountMinor: 118_000, taxMinor: 18_000, method: 'cash', branchId: o.branchId }));
  };
  it('an expense is the whole bill for a shop without a GSTIN, and cancelling it takes all of it back', async () => {
    const o = await shop('');
    const e = await spend(o);
    expect(e).toMatchObject({ amountMinor: 118_000, taxMinor: 18_000 });
    expect([await ledger(o, '6010'), await ledger(o, '1300')]).toEqual([118_000, 0]);
    expect(await report(o)).toMatchObject({ expenseTaxMinor: 0 });
    await made(post(o.token, `/expenses/${e.id}/void`));
    expect(await ledger(o, '6010')).toBe(0);
    await booksAgree(o);
    const reg = await shop(GSTIN);
    await spend(reg);
    expect([await ledger(reg, '6010'), await ledger(reg, '1300')]).toEqual([100_000, 18_000]);
  });

  it('a project carries the same cost as the books', async () => {
    for (const [mine, cost] of [['', 118_000], [GSTIN, 100_000]] as const) {
      const o = await shop(mine);
      const account = (await get(o.token, '/accounts')).items.find((a: Json) => a.code === '6010');
      const p = await made(post(o.token, '/projects', { name: 'New shed', kind: 'general', branchId: o.branchId, status: 'active' }));
      const c = await made(post(o.token, `/projects/${p.id}/expenses`, { date: daysOn(0), accountId: account.id, amountMinor: 118_000, taxMinor: 18_000, method: 'cash' }));
      expect(c.amountMinor).toBe(cost);
      expect(await ledger(o, '6010')).toBe(cost);
    }
  });

  it('so do a trip and a crop', async () => {
    for (const [mine, cost, gst] of [['', 118_000, 0], [GSTIN, 100_000, 18_000]] as const) {
      const o = await shop(mine);
      const truck = await made(post(o.token, '/logistics/vehicles', { registrationNo: 'TN 30 BE 4410', type: 'truck', odometerKm: 100 }));
      const emp = await made(post(o.token, '/employees', { name: 'Raja M', joinDate: '2023-04-01', monthlyCtcMinor: 2_200_000 }));
      const driver = await made(post(o.token, '/logistics/drivers', { employeeId: emp.id, licenseNo: 'TN30 20110004567', licenseExpiry: '2099-05-31' }));
      const trip = await made(post(o.token, '/logistics/trips', { branchId: o.branchId, vehicleId: truck.id, driverId: driver.id, origin: 'Salem', destination: 'Chennai' }));
      await made(post(o.token, `/logistics/trips/${trip.id}/expenses`, { type: 'repair', amountMinor: 118_000, taxMinor: 18_000, method: 'cash' }));
      expect(await ledger(o, '1300')).toBe(gst);
      expect((await report(o)).expenseTaxMinor).toBe(gst);
      const plot = await made(post(o.token, '/agriculture/plots', { code: 'P1', name: 'East field', branchId: o.branchId, areaMilliAcres: 3_500 }));
      const cycle = await made(post(o.token, '/agriculture/cycles', { plotId: plot.id, crop: 'Turmeric', areaMilliAcres: 3_000, sowingDate: daysOn(-30) }));
      const c = await made(post(o.token, '/agriculture/expenses', { cycleId: cycle.id, date: daysOn(0), head: 'labour', amountMinor: 118_000, taxMinor: 18_000, method: 'cash' }));
      expect(c.amountMinor).toBe(cost);
      expect(await ledger(o, '1300')).toBe(2 * gst);
      await booksAgree(o);
    }
  });

  it('the bill of a registered contractor is cost with its GST', async () => {
    const o = await shop('');
    const p = await made(post(o.token, '/projects', { name: 'Shed', kind: 'construction', branchId: o.branchId, status: 'active' }));
    await made(post(o.token, `/construction/projects/${p.id}/site`));
    const wo = await made(post(o.token, '/construction/contracts', { projectId: p.id, supplierId: (await supplier(o, GSTIN)).id, scope: 'Roof', valueMinor: 50_000_000, taxRate: 1800, retentionRate: 0, contractorType: 'none' }));
    const b = await made(post(o.token, `/construction/contracts/${wo.id}/bills`, { workDoneMinor: 1_000_000 }));
    // Their GSTIN stays on the bill; only the credit is not ours.
    expect(b).toMatchObject({ itc: false, contractorGstin: GSTIN, taxMinor: 180_000, netPayableMinor: 1_180_000 });
    await made(post(o.token, `/construction/ra-bills/${b.id}/approve`));
    expect(await credit(o)).toBe(0);
    expect(await ledger(o, '2000')).toBe(-1_180_000);
    expect((await get(o.token, `/projects/${p.id}/costs`)).actuals.subcontractMinor).toBe(1_180_000);
    await made(post(o.token, `/construction/ra-bills/${b.id}/reverse`, { reason: 'Wrong month' }));
    expect(await ledger(o, '2000')).toBe(0);
    await booksAgree(o);
  });
});
