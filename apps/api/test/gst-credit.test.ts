/** GST on purchases in states: the cases I1 to I18 of docs/compliance/GST_REGRESSION_TEST_PLAN.md, and what stands around them. */
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { lapsedBefore } from '../src/modules/accounting/gst-credit.service';
import { api, auth, businessOrg, openTill, PASSWORD, product, useDatabase } from './helpers';
import { booksAgree, claimGst, creditAgrees, daysOn, get, inTenant, ledger, ledgerOf, made, patch, post, read, refused, secondBranch, type Json, type Org } from './pack-kit';

useDatabase();
const US = '33AAKCA1234F1Z5', THEM = '33AAACR5055K1Z5';
const today = daysOn(0), month = today.slice(0, 7);
const ddmm = (d: string) => d.split('-').reverse().join('-');
const P = { returnMonth: month, received: true, forBusiness: true };

async function shop(over: Json = {}) {
  const o: Org = await businessOrg({ gstin: US, ...over });
  const supplier = await made(post(o.token, '/suppliers', { name: 'Kumar Traders', gstin: THEM }));
  const item = await product(o.token, { name: 'Lamp', salePriceMinor: 200_000, taxRate: 1800 });
  /** 1,000 rupees and 180 GST, unless said otherwise. */
  const buy = (no: string, more: Json = {}, line: Json = {}) => made(post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: no, supplierInvoiceDate: today, lines: [{ productId: item.id, qtyMilli: 10_000, unitPriceMinor: 10_000, taxRate: 1800, ...line }], ...more }));
  const credit = async (receiptId: string) => (await get(o.token, `/gst-credits?list=all&receiptId=${receiptId}`)).items[0] as Json;
  const report = () => get(o.token, `/financials/gst?from=${month}-01&to=${daysOn(1)}`);
  const pay = (amountMinor: number) => made(post(o.token, `/suppliers/${supplier.id}/payments`, { amountMinor, method: 'bank' }));
  return { o, supplier, item, buy, credit, report, pay };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const claim = (o: Org, items: Json[], over: Json = {}, key?: string) => post(o.token, '/gst-credits/claim', { items, ...P, ...over }, key);

/** A file as the portal gives it out. */
const bill = (no: string, over: Json = {}) => ({ inum: no, dt: ddmm(today), val: 1180, rev: 'N', itcavl: 'Y', txval: 1000, cgst: 90, sgst: 90, igst: 0, cess: 0, ...over });
const file = (bills: Json[], over: Json = {}, docdata: Json = {}) => JSON.stringify({ data: { gstin: US, rtnprd: `${month.slice(5)}${month.slice(0, 4)}`, gendt: ddmm(today), docdata: { b2b: [{ ctin: THEM, trdnm: 'Kumar', inv: bills }], ...docdata }, ...over } });
const send = (o: Org, text: string) => api().post('/api/v1/gst-statements').set(auth(o.token)).set('content-type', 'text/plain').send(text);

describe('from the purchase to the claim', () => {
  it('I1: waits, and leaves the tax to pay exactly as it was', async () => {
    const s = await shop();
    await openTill(s.o.token, s.o.branchId);
    await s.buy('A-1');
    await made(post(s.o.token, '/sales', { branchId: s.o.branchId, lines: [{ productId: s.item.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 1_000_000 }] }));
    const before = await s.report();
    const money = await get(s.o.token, '/money/summary');
    expect(before.outputTaxMinor).toBeGreaterThan(0);
    await s.buy('A-2');
    const after = await s.report();
    expect([after.netPayableMinor, after.inputTaxMinor, after.waitingTaxMinor]).toEqual([before.netPayableMinor, 0, 36_000]);
    expect((await get(s.o.token, '/money/summary')).gst).toMatchObject({ netPayableMinor: money.gst.netPayableMinor, waitingTaxMinor: 36_000 });
    await creditAgrees(s.o);
  });

  it('I2, I3: found in GSTR-2B changes nothing by itself, and both confirmations are needed', async () => {
    const s = await shop();
    const r = await s.buy('INV/007');
    expect(await made(send(s.o, file([bill('inv-7')])))).toMatchObject({ outcome: 'new', added: 1, missing: 0 });
    const c = await s.credit(r.id);
    expect(c).toMatchObject({ match: { result: 'found' }, claimableMinor: 18_000, waitingMinor: 18_000, claimedMinor: 0 });
    for (const no of [{ received: false }, { forBusiness: false }]) await refused(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }], no), 422);
    expect(await s.report()).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 18_000 });
  });

  it('I4: claimed for a month, it counts in that month and no other, once', async () => {
    const s = await shop();
    const r = await s.buy('A-1', { supplierInvoiceDate: daysOn(-40) });
    const c = await s.credit(r.id);
    const last = daysOn(-Number(today.slice(8))).slice(0, 7);
    await made(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }], { returnMonth: last, seenOnPortal: true }));
    expect([await ledger(s.o, '1301'), await ledger(s.o, '1302'), await ledgerOf(s.o, 'gst_waiting')]).toEqual([9_000, 9_000, 0]);
    const of = async (from: string, to: string) => (await get(s.o.token, `/financials/gst?from=${from}&to=${to}`)).inputTaxMinor;
    expect([await of(`${last}-01`, `${last}-28`), await of(`${month}-01`, daysOn(1)), await of(`${last}-01`, daysOn(1))]).toEqual([18_000, 0, 18_000]);
    await refused(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }], { seenOnPortal: true }), 409);
    await creditAgrees(s.o);
    await booksAgree(s.o);
  });

  it('asks whether the bill was seen on the portal when no GSTR-2B has it', async () => {
    const s = await shop();
    const c = await s.credit((await s.buy('A-1')).id);
    expect(c.match.result).toBe('missing');
    expect((await refused(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }]), 422)).message).toMatch(/in no GSTR-2B/);
    await made(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }], { seenOnPortal: true }));
    expect((await get(s.o.token, `/gst-credits/${c.id}`)).entries).toMatchObject([{ step: 'claim', returnMonth: month, totalMinor: 18_000, fromStatement: false, takenBack: false }]);
  });

  it('I5: the same bill twice in GSTR-2B is one bill, and two deliveries on it share what the portal shows', async () => {
    const s = await shop();
    const a = await s.buy('A-1');
    const b = await s.buy('A-1', { separateFrom: { receiptIds: [a.id], reason: 'Second delivery on this bill' } });
    expect(await made(send(s.o, file([bill('A-1'), bill('A-1')])))).toMatchObject({ added: 1, repeated: 1 });
    const ca = await s.credit(a.id);
    expect(ca).toMatchObject({ claimableMinor: 18_000, match: { result: 'differs' } });
    await made(claim(s.o, [{ creditId: ca.id, amountMinor: 18_000 }]));
    const cb = await s.credit(b.id);
    expect(cb).toMatchObject({ waitingMinor: 18_000, claimableMinor: 0 });
    expect((await refused(claim(s.o, [{ creditId: cb.id, amountMinor: 18_000 }], { seenOnPortal: true }), 409)).message).toMatch(/claimed already/);
    expect((await s.report()).inputTaxMinor).toBe(18_000);
  });

  it('I6: a smaller amount in GSTR-2B is shown, and only that much can be claimed', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    await made(send(s.o, file([bill('A-1', { cgst: 85, sgst: 85 })])));
    const c = await s.credit(r.id);
    expect(c).toMatchObject({ match: { result: 'differs', document: { tax: { cgst: 8_500, sgst: 8_500 } } }, claimableMinor: 17_000, waitingMinor: 18_000 });
    await refused(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }]), 409);
    await made(claim(s.o, [{ creditId: c.id, amountMinor: 17_000 }]));
    expect(await s.credit(r.id)).toMatchObject({ waitingMinor: 1_000, claimedMinor: 17_000, claimableMinor: 0 });
    await creditAgrees(s.o);
  });

  it('claims nothing that the portal refuses, that was rejected there, or that is under reverse charge', async () => {
    const s = await shop();
    const ids = [await s.buy('N-1'), await s.buy('R-1'), await s.buy('V-1')].map((r) => r.id as string);
    await made(send(s.o, file([bill('N-1', { itcavl: 'N', rsn: 'P' }), bill('V-1', { rev: 'Y' })], { docRejdata: { b2b: [{ ctin: THEM, inv: [bill('R-1')] }] } })));
    const said = [/no credit/, /rejected/, /reverse charge/];
    for (const [i, id] of ids.entries()) {
      const c = await s.credit(id);
      expect(c).toMatchObject({ match: { result: 'unavailable' }, claimableMinor: 0 });
      expect((await refused(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }], { seenOnPortal: true }), 409)).message).toMatch(said[i]!);
    }
    expect((await s.report()).inputTaxMinor).toBe(0);
  });

  it('claims all of the chosen purchases or none, and refuses months that cannot be', async () => {
    const s = await shop();
    const [a, b] = [await s.credit((await s.buy('A-1')).id), await s.credit((await s.buy('A-2')).id)];
    await refused(claim(s.o, [{ creditId: a.id, amountMinor: 18_000 }, { creditId: b.id, amountMinor: 17_999 }], { seenOnPortal: true }), 409);
    expect((await s.report()).inputTaxMinor).toBe(0);
    for (const returnMonth of [daysOn(40).slice(0, 7), daysOn(-70).slice(0, 7), '2027-13']) await refused(claim(s.o, [{ creditId: a.id, amountMinor: 18_000 }], { returnMonth, seenOnPortal: true }), 422);
    expect(await made(claim(s.o, [a, b].map((c) => ({ creditId: c.id, amountMinor: 18_000 })), { seenOnPortal: true }))).toMatchObject({ count: 2, totalMinor: 36_000 });
    expect((await s.report()).inputTaxMinor).toBe(36_000);
  });

  it('I17: two people at the same moment, and the same request again, book it once', async () => {
    const s = await shop();
    const c = await s.credit((await s.buy('A-1')).id);
    const items = [{ creditId: c.id, amountMinor: 18_000 }];
    const both = await Promise.all([claim(s.o, items, { seenOnPortal: true }, 'one'), claim(s.o, items, { seenOnPortal: true }, 'two')]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const key = both[0].status === 201 ? 'one' : 'two';
    expect(await made(claim(s.o, items, { seenOnPortal: true }, key))).toMatchObject({ totalMinor: 18_000 });
    expect((await get(s.o.token, `/gst-credits/${c.id}`)).entries).toHaveLength(1);
    await creditAgrees(s.o);
  });

  it('takes back a claim made by mistake, once, and it can be claimed again', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    await claimGst(s.o, r.id);
    const c = await s.credit(r.id);
    const entry = (await get(s.o.token, `/gst-credits/${c.id}`)).entries[0];
    const undo = () => post(s.o.token, `/gst-credits/${c.id}/unclaim`, { entryId: entry.id, reason: 'Wrong month' });
    expect(await made(undo())).toMatchObject({ waitingMinor: 18_000, claimedMinor: 0, entries: [{ takenBack: true }, { step: 'unclaim', reason: 'Wrong month' }] });
    await refused(undo(), 409);
    expect((await s.report()).inputTaxMinor).toBe(0);
    await claimGst(s.o, r.id);
    expect((await s.report()).inputTaxMinor).toBe(18_000);
    await creditAgrees(s.o);
  });
});

describe('goods that go back, and purchases that are cancelled', () => {
  const back = (s: Shop, id: string, qty: number) => made(post(s.o.token, `/purchases/${id}/return`, { lines: [{ index: 0, qtyMilli: qty * 1000 }], reason: 'Broken' }));
  it('I7: a return takes from what waits first, then from what was claimed', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    await back(s, r.id, 2);
    expect(await s.credit(r.id)).toMatchObject({ waitingMinor: 14_400, claimedMinor: 0 });
    expect((await s.report()).netPayableMinor).toBe(0);
    await claimGst(s.o, r.id);
    await back(s, r.id, 3);
    expect(await s.credit(r.id)).toMatchObject({ waitingMinor: 0, claimedMinor: 9_000 });
    expect((await s.report()).inputTaxMinor).toBe(9_000);
    await back(s, r.id, 5);
    expect((await s.report()).inputTaxMinor).toBe(0);
    expect(await ledger(s.o, '1200')).toBe(0);
    await creditAgrees(s.o);
    await booksAgree(s.o);
  });
  it('a claimed purchase cannot be cancelled before the claim is taken back', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    await claimGst(s.o, r.id);
    const cancel = () => post(s.o.token, `/purchases/${r.id}/void`, { reason: 'Typed by mistake' });
    expect((await refused(cancel(), 409)).message).toMatch(/Take the claim back first/);
    expect((await get(s.o.token, `/purchases/${r.id}`)).receipt.status).toBe('posted');
    const c = await s.credit(r.id);
    await made(post(s.o.token, `/gst-credits/${c.id}/unclaim`, { entryId: (await get(s.o.token, `/gst-credits/${c.id}`)).entries[0].id, reason: 'Wrong purchase' }));
    await made(cancel());
    expect(await s.credit(r.id)).toBeUndefined();
    expect([await ledgerOf(s.o, 'gst_waiting'), await ledger(s.o, '1301'), await ledger(s.o, '1200'), await ledger(s.o, '2000')]).toEqual([0, 0, 0, 0]);
    await creditAgrees(s.o);
  });
});

describe('who has no credit', () => {
  it('I8, I9, I10: no GSTIN, composition or a rate without credit: the GST is cost and nothing waits. I11: goods for resale wait', async () => {
    const none = await shop({ gstin: '' });
    expect((await none.buy('A-1')).taxUse).toBe('cost');
    expect(await none.credit((await none.buy('A-2')).id)).toBeUndefined();
    for (const scheme of [{ gstScheme: 'composition', compositionConfirmed: true, address: { line1: '12 Main Road' } }, { gstScheme: 'no_credit' }]) {
      const s = await shop();
      await made(patch(s.o.token, '/organization', scheme));
      const r = await s.buy('A-1');
      expect([r.taxUse, await s.credit(r.id), await ledgerOf(s.o, 'gst_waiting')]).toEqual(['cost', undefined, 0]);
      const resale = await s.buy('A-2', { gstForResale: true });
      expect((await s.credit(resale.id))?.waitingMinor).toBe(scheme.gstScheme === 'no_credit' ? 18_000 : undefined);
    }
  });
  it('a change of GSTIN or scheme after the purchase stops the claim, not the record', async () => {
    const s = await shop();
    const c = await s.credit((await s.buy('A-1')).id);
    const items = [{ creditId: c.id, amountMinor: 18_000 }];
    await made(patch(s.o.token, '/organization', { gstin: '33AAACR5055K1Z5' }));
    expect((await refused(claim(s.o, items, { seenOnPortal: true }), 409)).message).toMatch(/under another one/);
    await made(patch(s.o.token, '/organization', { gstin: US }));
    await made(patch(s.o.token, '/organization', { gstScheme: 'composition', compositionConfirmed: true, address: { line1: '12 Main Road' } }));
    expect((await refused(claim(s.o, items, { seenOnPortal: true }), 409)).message).toMatch(/composition/);
    expect((await s.credit(c.receiptId)).waitingMinor).toBe(18_000);
  });
});

describe('not paid, and too late', () => {
  const old = daysOn(-181);
  it('I12, I13, I14: after 180 days the unpaid part goes back, and comes again after payment, never more', async () => {
    const s = await shop();
    const r = await s.buy('A-1', { supplierInvoiceDate: old });
    await claimGst(s.o, r.id);
    await s.pay(59_000);
    const c = await s.credit(r.id);
    expect(c).toMatchObject({ toGiveBackMinor: 9_000, claimAgainMinor: 0 });
    expect((await get(s.o.token, '/gst-credits?list=unpaid')).items.map((x: Json) => x.id)).toEqual([c.id]);
    const step = (what: string) => post(s.o.token, `/gst-credits/${c.id}/${what}`, { returnMonth: month });
    expect(await made(step('give-back'))).toMatchObject({ claimedMinor: 9_000, givenBackMinor: 9_000, toGiveBackMinor: 0 });
    expect((await s.report()).inputTaxMinor).toBe(9_000);
    await refused(step('give-back'), 409);
    expect((await refused(step('claim-again'), 409)).message).toMatch(/Pay the supplier first/);
    await s.pay(29_500);
    expect(await made(step('claim-again'))).toMatchObject({ claimedMinor: 13_500, givenBackMinor: 4_500 });
    await s.pay(29_500);
    const done = await made(step('claim-again'));
    expect(done).toMatchObject({ claimedMinor: 18_000, givenBackMinor: 0 });
    expect(done.entries.map((e: Json) => e.step)).toEqual(['claim', 'give_back', 'claim_again', 'claim_again']);
    await refused(step('claim-again'), 409);
    await creditAgrees(s.o);
    await booksAgree(s.o);
  });
  it('the 180th day is still in time', async () => {
    const s = await shop();
    const r = await s.buy('A-1', { supplierInvoiceDate: daysOn(-180) });
    await claimGst(s.o, r.id);
    const c = await s.credit(r.id);
    expect(c.toGiveBackMinor).toBe(0);
    await refused(post(s.o.token, `/gst-credits/${c.id}/give-back`, { returnMonth: month }), 409);
  });
  it('I15: after the last day nothing can be claimed, and the rest becomes a cost', async () => {
    const s = await shop();
    const r = await s.buy('A-1', { supplierInvoiceDate: '2024-06-10' });
    const c = await s.credit(r.id);
    expect(c).toMatchObject({ late: true, claimUntil: '2025-11-30', claimableMinor: 0 });
    expect((await refused(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }], { seenOnPortal: true }), 409)).message).toMatch(/2025-11-30/);
    expect((await get(s.o.token, '/gst-credits?list=late')).summary.late).toEqual({ count: 1, amountMinor: 18_000 });
    expect(await made(post(s.o.token, `/gst-credits/${c.id}/lose`, { why: 'late' }))).toMatchObject({ waitingMinor: 0, lostMinor: 18_000 });
    expect((await get(s.o.token, '/financials/profit-loss')).netProfitMinor).toBe(-18_000);
    expect((await refused(post(s.o.token, `/purchases/${r.id}/void`, { reason: 'Typed by mistake' }), 409)).message).toMatch(/booked as a cost/);
    await creditAgrees(s.o);
  });
  it('I16: goods that are gone take their credit with them, with a reason', async () => {
    const s = await shop();
    const c = await s.credit((await s.buy('A-1')).id);
    const lose = (b: Json) => post(s.o.token, `/gst-credits/${c.id}/lose`, b);
    await refused(lose({ why: 'late' }), 409);
    await refused(lose({ why: 'goods' }), 422);
    expect(await made(lose({ why: 'goods', reason: 'Lost in the flood' }))).toMatchObject({ lostMinor: 18_000, waitingMinor: 0 });
    await refused(lose({ why: 'goods', reason: 'Lost in the flood' }), 409);
    await creditAgrees(s.o);
  });
  it('knows the day from which a year is too old', () => {
    expect(['2026-11-30', '2026-12-01', '2027-01-01', '2027-11-30', '2027-12-01'].map(lapsedBefore)).toEqual(['2025-04-01', '2026-04-01', '2026-04-01', '2026-04-01', '2027-04-01']);
  });
});

describe('the file of the portal', () => {
  it('I18: refuses a file of another GSTIN, one that is no GSTR-2B, and a month to come', async () => {
    const s = await shop();
    expect((await refused(send(s.o, file([bill('A-1')], { gstin: THEM })), 422)).message).toMatch(/not one of yours/);
    expect((await refused(send(s.o, '{"a":1}'), 422)).message).toMatch(/not a GSTR-2B file/);
    await refused(send(s.o, file([], { rtnprd: '122031' })), 422);
    await refused(send(s.o, ' '), 422);
    expect((await get(s.o.token, '/gst-statements')).items).toEqual([]);
  });
  it('refuses what it does not know, what is broken and what is too large, and keeps nothing of it', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    const no = async (text: string) => (await refused(send(s.o, text), 422)).message as string;
    expect(await no(file([bill('A-1')], {}, { newpart: [{ ctin: THEM }] }))).toMatch(/a part “newpart”/);
    expect(await no(JSON.stringify({ gstin: US, fp: '112026', b2b: [] }))).toMatch(/looks like GSTR-1 or GSTR-2A/);
    expect(await no(file([bill('A-1')]).slice(0, -9))).toMatch(/cannot be read/);
    expect(await no(file([bill('A-1'), bill('A-2', { cgst: 'x' })]))).toMatch(/A-2/);
    expect(await no(`${file([bill('A-1')])}${' '.repeat(10 * 1024 * 1024)}`)).toMatch(/larger than 10 MB/);
    expect((await get(s.o.token, '/gst-statements')).items).toEqual([]);
    expect(await s.credit(r.id)).toMatchObject({ waitingMinor: 18_000, claimedMinor: 0, match: { result: 'missing' } });
  });
  it('the same bills in a file written differently are kept once', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    const text = file([bill('A-1'), bill('A-2')], { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 2 }] } });
    const first = await made(send(s.o, text));
    expect(await made(send(s.o, text))).toMatchObject({ id: first.id, outcome: 'same', added: 0 });
    await made(send(s.o, JSON.stringify(JSON.parse(text), null, 2)));
    const all = (await get(s.o.token, '/gst-statements')).items;
    expect(all).toMatchObject([{ readCount: 2, missing: 0, leftOut: [] }]);
    expect((await get(s.o.token, `/gst-statements/${all[0].id}/documents`)).total).toBe(1);
    const c = await s.credit(r.id);
    expect(c.claimableMinor).toBe(18_000);
    await made(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }]));
    await made(send(s.o, text.replace('"data"', ' "data"')));
    expect(await s.credit(r.id)).toMatchObject({ claimedMinor: 18_000, waitingMinor: 0, claimableMinor: 0 });
  });
  it('rule 37A: what the portal wants back cannot be claimed, also when it says so in a later month, and a claim made before is pointed out', async () => {
    const s = await shop();
    const before = daysOn(-40), prd = before.slice(0, 7);
    const [a, b] = [await s.buy('A-1', { supplierInvoiceDate: before }), await s.buy('A-2', { supplierInvoiceDate: before })];
    await made(send(s.o, file([bill('A-1', { dt: ddmm(before) }), bill('A-2', { dt: ddmm(before) })], { rtnprd: `${prd.slice(5)}${prd.slice(0, 4)}` })));
    await made(claim(s.o, [{ creditId: (await s.credit(a.id)).id, amountMinor: 18_000 }]));
    const due = await s.report();
    const back = (no: string) => ({ inum: no, dt: ddmm(before), val: 1180, rev: 'N', itcavl: 'Y' });
    const { id } = await made(send(s.o, file([], { cpsumm: { itcrev: [{ b2b: { ctin: THEM, ttldocs: 2 } }] } }, { itcrev: [{ b2b: [{ ctin: THEM, inv: [back('A-1'), back('A-2')] }] }] })));
    const [ca, cb] = [await s.credit(a.id), await s.credit(b.id)];
    expect(cb).toMatchObject({ claimableMinor: 0, waitingMinor: 18_000, match: { result: 'unavailable', document: { available: 'reversed', month } } });
    expect((await refused(claim(s.o, [{ creditId: cb.id, amountMinor: 18_000 }]), 409)).message).toMatch(/rule 37A/);
    // Nothing moves by itself: the claim stands until a person acts, and the page says why to look.
    expect(ca).toMatchObject({ claimedMinor: 18_000, match: { result: 'unavailable', document: { available: 'reversed' } } });
    expect(await s.report()).toEqual(due);
    const of = async (show: string) => (await get(s.o.token, `/gst-statements/${id}/documents?show=${show}`)).items.map((d: Json) => d.number);
    expect([await of('unknown'), (await of('unavailable')).sort()]).toEqual([[], ['A-1', 'A-2']]);
    expect((await get(s.o.token, '/gst-statements')).items[0]).toMatchObject({ readCount: 0, missing: 0, leftOut: [] });
  });
  it('tells what a file has that is not used, and remembers it', async () => {
    const s = await shop();
    const left = [{ section: 'isd', count: 1 }, { section: 'impg', count: 2 }, { section: 'field:newtax', count: 1 }];
    const sorted = (x: Json[]) => [...x].sort((m, n) => (m.section < n.section ? -1 : 1));
    const r = await made(send(s.o, file([bill('A-1', { newtax: 7 })], { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 1 }] } }, { isd: [{ ctin: THEM, doclist: [{}] }], impg: [{}, {}] })));
    expect(sorted(r.leftOut)).toEqual(sorted(left));
    expect(sorted((await get(s.o.token, '/gst-statements')).items[0].leftOut)).toEqual(sorted(left));
  });
  it('reads parts of one day together, knows a file again, and replaces an older one', async () => {
    const s = await shop();
    const sum = { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 2 }] }, gendt: ddmm(daysOn(-2)) };
    expect(await made(send(s.o, file([bill('A-1')], sum)))).toMatchObject({ outcome: 'new', added: 1, missing: 1 });
    expect(await made(send(s.o, file([bill('A-1')], sum)))).toMatchObject({ outcome: 'same', added: 0, missing: 1 });
    expect(await made(send(s.o, file([bill('A-2')], sum)))).toMatchObject({ outcome: 'part', added: 1, missing: 0 });
    expect((await get(s.o.token, '/gst-statements')).items).toMatchObject([{ month, gstin: US, readCount: 2, missing: 0 }]);
    const r = await s.buy('A-1');
    expect((await s.credit(r.id)).match.result).toBe('found');
    // The supplier corrected something: the newer file counts alone.
    expect(await made(send(s.o, file([bill('A-2')], { gendt: ddmm(today) })))).toMatchObject({ outcome: 'replaced' });
    expect((await s.credit(r.id)).match.result).toBe('missing');
    await refused(send(s.o, file([bill('A-1'), bill('A-3')], sum)), 409);
    expect((await get(s.o.token, '/gst-statements')).items).toHaveLength(1);
  });
  it('a claim stays when a newer file comes, and nothing can be claimed twice through it', async () => {
    const s = await shop();
    const r = await s.buy('A-1');
    await made(send(s.o, file([bill('A-1')], { gendt: ddmm(daysOn(-1)) })));
    const c = await s.credit(r.id);
    await made(claim(s.o, [{ creditId: c.id, amountMinor: 18_000 }]));
    await made(send(s.o, file([bill('A-1')])));
    expect(await s.credit(r.id)).toMatchObject({ claimedMinor: 18_000, waitingMinor: 0, claimableMinor: 0 });
    expect((await get(s.o.token, `/gst-credits/${c.id}`)).entries).toMatchObject([{ step: 'claim', fromStatement: true }]);
  });
  it('a corrected bill takes the place of the first one, also in a later month', async () => {
    const s = await shop();
    const r = await s.buy('A-1', { supplierInvoiceDate: daysOn(-40) });
    const before = daysOn(-40), prd = before.slice(0, 7);
    await made(send(s.o, file([bill('A-1', { dt: ddmm(before) })], { rtnprd: `${prd.slice(5)}${prd.slice(0, 4)}` })));
    expect((await s.credit(r.id)).claimableMinor).toBe(18_000);
    await made(send(s.o, file([], {}, { b2ba: [{ ctin: THEM, inv: [bill('A-1', { dt: ddmm(before), oinum: 'A-1', oidt: ddmm(before), cgst: 50, sgst: 50 })] }] })));
    const c = await s.credit(r.id);
    expect(c).toMatchObject({ claimableMinor: 10_000, match: { result: 'differs', document: { month } } });
    expect((await refused(claim(s.o, [{ creditId: c.id, amountMinor: 10_000 }], { returnMonth: prd }), 422)).message).toMatch(/that month or later/);
  });
  it('lists what we do not have, what has no credit, and the notes of suppliers', async () => {
    const s = await shop();
    await s.buy('A-1');
    const { id } = await made(send(s.o, file([bill('A-1'), bill('B-9'), bill('N-1', { itcavl: 'N' })], {}, { cdnr: [{ ctin: THEM, nt: [{ ...bill('x'), inum: undefined, ntnum: 'CN-1', typ: 'C' }] }] })));
    const of = async (show: string) => (await get(s.o.token, `/gst-statements/${id}/documents?show=${show}`)).items.map((d: Json) => d.number);
    expect([await of('unknown'), await of('unavailable'), await of('notes')]).toEqual([['B-9', 'N-1'], ['N-1'], ['CN-1']]);
    expect((await get(s.o.token, '/gst-credits?list=waiting&found=1')).items.map((c: Json) => c.supplierInvoiceNo)).toEqual(['A-1']);
  });
  it('reads 5,000 bills in one file', async () => {
    const s = await shop();
    const r = await s.buy('X-4321');
    const t = Date.now();
    expect(await made(send(s.o, file(Array.from({ length: 5000 }, (_, i) => bill(`X-${i + 1}`)))))).toMatchObject({ added: 5000 });
    expect(Date.now() - t).toBeLessThan(15_000);
    expect((await s.credit(r.id)).match.result).toBe('found');
    expect((await get(s.o.token, `/gst-statements/${(await get(s.o.token, '/gst-statements')).items[0].id}/documents?limit=1`)).total).toBe(4999);
  });
});

describe('who may do what', () => {
  /** Somebody with one of the ready roles, at some branches or all. */
  async function person(o: Org, key: string, branchIds?: string[]): Promise<Org> {
    const role = await inTenant(o, () => db().role.findFirstOrThrow({ where: { key } }));
    const email = `${key}-${Math.random().toString(36).slice(2)}@example.test`;
    await made(post(o.token, '/users', { name: 'Somebody', email, password: PASSWORD, roleIds: [role.id], branchAccess: branchIds ? { all: false, branchIds } : { all: true, branchIds: [] } }));
    const r = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return { ...o, token: r.body.accessToken };
  }
  it('a cashier sees nothing of it, an auditor sees and cannot claim, an accountant claims', async () => {
    const s = await shop();
    const c = await s.credit((await s.buy('A-1')).id);
    const items = [{ creditId: c.id, amountMinor: 18_000 }];
    const [cashier, auditor, accountant] = [await person(s.o, 'cashier'), await person(s.o, 'auditor'), await person(s.o, 'accountant')];
    for (const p of ['/gst-credits', `/gst-credits/${c.id}`, '/gst-statements']) { expect((await read(cashier.token, p)).status).toBe(403); expect((await read(auditor.token, p)).status).toBe(200); }
    for (const p of [cashier, auditor]) { await refused(claim(p, items, { seenOnPortal: true }), 403); await refused(send(p, file([])), 403); }
    await made(claim(accountant, items, { seenOnPortal: true }));
  });
  it('somebody of one branch sees and claims only there, and reads no file of the whole GSTIN', async () => {
    const s = await shop();
    const two = await secondBranch(s.o);
    const c = await s.credit((await s.buy('A-1')).id);
    const p = await person(s.o, 'accountant', [two.branchId]);
    expect((await get(p.token, '/gst-credits?list=all'))).toMatchObject({ total: 0, summary: { waitingMinor: 0 } });
    expect((await read(p.token, `/gst-credits/${c.id}`)).status).toBe(404);
    await refused(claim(p, [{ creditId: c.id, amountMinor: 18_000 }], { seenOnPortal: true }), 404);
    await refused(send(p, file([])), 403);
  });
  it('another business sees, claims and changes nothing of it', async () => {
    const [a, b] = [await shop(), await shop()];
    const c = await a.credit((await a.buy('A-1')).id);
    const { id } = await made(send(a.o, file([bill('A-1')])));
    expect((await get(b.o.token, '/gst-credits?list=all')).total).toBe(0);
    expect((await get(b.o.token, '/gst-statements')).items).toEqual([]);
    for (const p of [`/gst-credits/${c.id}`, `/gst-statements/${id}/documents`]) expect((await read(b.o.token, p)).status).toBe(404);
    await refused(claim(b.o, [{ creditId: c.id, amountMinor: 18_000 }], { seenOnPortal: true }), 404);
    for (const [step, body] of [['give-back', { returnMonth: month }], ['claim-again', { returnMonth: month }], ['lose', { why: 'goods', reason: 'Gone' }], ['unclaim', { entryId: c.id, reason: 'Not ours' }]] as const) await refused(post(b.o.token, `/gst-credits/${c.id}/${step}`, body), 404);
    // Their own purchase with the same number is not matched with the file of the other one.
    expect((await b.credit((await b.buy('A-1')).id)).match.result).toBe('missing');
    expect((await a.credit(c.receiptId)).waitingMinor).toBe(18_000);
  });
});
