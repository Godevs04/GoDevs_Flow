/** GST rules with their dates, and which GSTIN counted when. */
import { FIRST_GST_RULES, gstRule, indiaDay, serviceRate, setGstRules } from '@godevsflow/shared/billing';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { gstRulesForClients, loadGstRules, startGstRules } from '../src/lib/gst-rules';
import { api, auth, businessOrg, createPlatformUser, openTill, product, testDb, useDatabase } from './helpers';
import { booksAgree, cash, daysOn, get, inTenant, ledger, made, patch, post, refused, secondBranch, type Json, type Org } from './pack-kit';

useDatabase();
const start = () => startGstRules((e) => { throw e; });
/** Nobody can delete an approved rule, so a clean start needs the owner of the database. */
beforeEach(async () => {
  const c = new pg.Client({ connectionString: testDb.adminUrl() });
  await c.connect();
  await c.query('TRUNCATE gst_rules');
  await c.end();
  await start();
});
afterEach(() => setGstRules(FIRST_GST_RULES));

const BY_PRICE = { rate: 300, upToMinor: 100_000, above: 4000 };
const NOTICE = 'Notification 1/2027-Central Tax (Rate)';
const call = (token: string, path: string, body?: object) => (body ? api().post(`/api/v1/platform${path}`).set(auth(token)).send(body) : api().get(`/api/v1/platform${path}`).set(auth(token)));
const propose = async (token: string, over: Json = {}) => { const r = await call(token, '/gst-rules', { key: 'by_price', from: daysOn(30), value: BY_PRICE, ...over }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body as Json; };
const rulesOf = async (token: string, key = 'by_price') => ((await call(token, '/gst-rules')).body.items as Json[]).filter((r) => r.key === key);

describe('GST rules', () => {
  it('start as the program had them, once', async () => {
    await start();
    expect(await db().gstRule.count({ where: { approvedAt: { not: null } } })).toBe(FIRST_GST_RULES.length);
    expect(gstRulesForClients()).toHaveLength(FIRST_GST_RULES.length);
    expect(gstRulesForClients()).toEqual(expect.arrayContaining([...FIRST_GST_RULES]));
  });

  it('a proposal does nothing; approved with its number it counts from its day, and everybody is told beforehand', async () => {
    const admin = await createPlatformUser();
    const r = await propose(admin);
    expect(gstRulesForClients().filter((x) => x.key === 'by_price')).toHaveLength(1);
    for (const instrument of ['', 'gazette', undefined]) expect((await call(admin, `/gst-rules/${r.id}/approve`, { from: daysOn(30), instrument })).status).toBe(422);
    expect((await rulesOf(admin)).map((x) => x.state)).toEqual(['proposed', 'effective']);
    expect((await call(admin, `/gst-rules/${r.id}/approve`, { from: daysOn(30), instrument: NOTICE })).status).toBe(200);
    expect(await rulesOf(admin)).toMatchObject([{ state: 'approved', instrument: NOTICE, until: null }, { state: 'effective', until: daysOn(29) }]);
    expect(gstRule('by_price')).toEqual(FIRST_GST_RULES[1]!.value);
    expect(gstRule('by_price', daysOn(29)).rate).toBe(500);
    expect(gstRule('by_price', daysOn(30))).toEqual(BY_PRICE);
    const o = await businessOrg();
    const me = (await api().get('/api/v1/auth/me').set(auth(o.token))).body;
    expect((me.gstRules as Json[]).filter((x) => x.key === 'by_price').map((x) => x.from)).toEqual(['2025-09-22', daysOn(30)]);
    expect((await call(admin, `/gst-rules/${r.id}/approve`, { from: daysOn(31), instrument: NOTICE })).status).toBe(409);
  });

  it('can be taken back before its day, and not after', async () => {
    const admin = await createPlatformUser();
    const r = await propose(admin);
    await call(admin, `/gst-rules/${r.id}/approve`, { from: daysOn(30), instrument: NOTICE });
    expect((await call(admin, `/gst-rules/${r.id}/withdraw`, {})).status).toBe(200);
    expect(gstRule('by_price', daysOn(60)).rate).toBe(500);
    expect((await rulesOf(admin))[0]).toMatchObject({ state: 'withdrawn', instrument: NOTICE });
    const now = await propose(admin, { from: daysOn(0) });
    await call(admin, `/gst-rules/${now.id}/approve`, { from: daysOn(0), instrument: NOTICE });
    expect((await call(admin, `/gst-rules/${now.id}/withdraw`, {})).status).toBe(409);
    expect(gstRule('by_price')).toEqual(BY_PRICE);
    // Behind it, nothing older can be pushed in.
    const older = await propose(admin, { from: daysOn(-5) });
    expect((await call(admin, `/gst-rules/${older.id}/approve`, { from: daysOn(-5), instrument: NOTICE })).status).toBe(422);
    expect((await call(admin, `/gst-rules/${older.id}/withdraw`, {})).status).toBe(200);
    expect(await db().gstRule.count({ where: { id: String(older.id) } })).toBe(0);
  });

  it('the database itself refuses to change an approved rule', async () => {
    const one = (await db().gstRule.findFirst({ where: { key: 'usual' } }))!;
    await expect(db().gstRule.update({ where: { id: one.id }, data: { value: { rate: 500 } } })).rejects.toThrow();
    await expect(db().gstRule.update({ where: { id: one.id }, data: { withdrawnAt: new Date(), withdrawnBy: 'x' } })).rejects.toThrow();
    await expect(db().gstRule.delete({ where: { id: one.id } })).rejects.toThrow();
    await expect(db().gstRule.create({ data: { key: 'usual', from: new Date('2030-01-01'), value: { rate: 1 }, proposedBy: 'x', approvedAt: new Date(), approvedBy: 'x' } })).rejects.toThrow();
  });

  it('refuses values that cannot be right', async () => {
    const admin = await createPlatformUser();
    for (const [key, value] of [['by_price', { ...BY_PRICE, above: 100 }], ['by_price', { rate: 5 }], ['rates', [500, 1800]], ['usual', { rate: 10_001 }], ['usual', { rate: 1800, x: 1 }],
      ['hotel_rooms', [{ upToMinor: 100_000, taxRate: 500 }]], ['hotel_rooms', [{ upToMinor: 200_000, taxRate: 500 }, { upToMinor: 100_000, taxRate: 500 }, { upToMinor: null, taxRate: 500 }]], ['other', {}]] as const)
      expect((await call(admin, '/gst-rules', { key, from: daysOn(3), value })).status, JSON.stringify([key, value])).toBe(422);
  });

  it('only the owner role of the console may touch them, and no business', async () => {
    const admin = await createPlatformUser();
    const r = await propose(admin);
    for (const role of ['operator', 'support'] as const) {
      const t = await createPlatformUser(role);
      expect((await call(t, '/gst-rules')).status).toBe(200);
      expect((await call(t, '/gst-rules', { key: 'usual', from: daysOn(3), value: { rate: 500 } })).status).toBe(403);
      expect((await call(t, `/gst-rules/${r.id}/approve`, { from: daysOn(3), instrument: NOTICE })).status).toBe(403);
      expect((await call(t, `/gst-rules/${r.id}/withdraw`, {})).status).toBe(403);
    }
    expect((await call((await businessOrg()).token, '/gst-rules')).status).toBe(401);
    await call(admin, `/gst-rules/${r.id}/approve`, { from: daysOn(30), instrument: NOTICE });
    expect((await db().platformAuditLog.findMany({ where: { entity: 'gstRule', entityId: String(r.id) }, orderBy: { id: 'asc' } })).map((a) => a.action)).toEqual(['gst_rule.proposed', 'gst_rule.approved']);
  });

  it('a pair of shoes is billed by the rule of the day; bills already made stay', async () => {
    const o = await businessOrg({ gstin: A });
    await openTill(o.token, o.branchId);
    const p = await product(o.token, { name: 'Sandal', kind: 'service', salePriceMinor: 200_000, priceIncludesTax: false, details: { gstByPrice: true } });
    const sell = (amount: number) => made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: cash(amount) }));
    const old = await sell(210_000);
    expect(old).toMatchObject({ taxMinor: 10_000, totalMinor: 210_000 });
    const admin = await createPlatformUser();
    const r = await propose(admin, { from: daysOn(0) });
    await call(admin, `/gst-rules/${r.id}/approve`, { from: daysOn(0), instrument: NOTICE });
    expect(await sell(280_000)).toMatchObject({ taxMinor: 80_000, totalMinor: 280_000 });
    // Going back gives what the old bill had.
    expect(await made(post(o.token, `/sales/${old.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Too small' }))).toMatchObject({ taxMinor: 10_000, totalMinor: 210_000 });
    await booksAgree(o);
  });

  it('another server follows within its next reading', async () => {
    const admin = await createPlatformUser();
    const r = await propose(admin, { from: daysOn(0) });
    await db().gstRule.update({ where: { id: String(r.id) }, data: { approvedAt: new Date(), approvedBy: 'Other server', instrument: NOTICE } });
    expect(gstRule('by_price').rate).toBe(500);
    await loadGstRules();
    expect(gstRule('by_price').rate).toBe(300);
  });
});

const A = '33AAKCA1234F1Z5', B = '33ABCDE1234F1Z5', C = '33AAACR5055K1Z5';
const setGstin = (o: Org, gstin: string, over: Json = {}) => patch(o.token, '/organization', { gstin, ...over });
const history = async (o: Org) => (await get(o.token, '/organization/gst-registrations')).items as Json[];
const shop = async (gstin: string) => { const o = await businessOrg({ gstin }); await openTill(o.token, o.branchId); return o; };
const paper = async (o: Org, id: string) => Buffer.from((await get(o.token, `/print/sales/${id}/escpos`)).bytes as string, 'base64').toString('latin1');

describe('which GSTIN counted when', () => {
  it('a business that never changed it has no history; a change keeps both, for its branch copies too', async () => {
    const o = await shop(A);
    await made(patch(o.token, '/organization', { gstin: A, phone: '9876543210' }));
    expect(await history(o)).toEqual([]);
    await made(setGstin(o, B, { gstinFrom: daysOn(-10) }));
    const whole = (await history(o)).filter((l) => !l.branchId);
    expect(whole).toMatchObject([{ gstin: B, from: daysOn(-10), until: null, corrected: false }, { gstin: A, from: null, until: daysOn(-11), corrected: false }]);
    expect((await history(o)).filter((l) => l.branchId)).toMatchObject([{ gstin: B }, { gstin: A }]);
  });

  it('a bill keeps the GSTIN it was made with, on every print, and so does its credit note', async () => {
    const o = await shop(A);
    const p = await product(o.token, { name: 'Lamp', kind: 'service', salePriceMinor: 100_000, taxRate: 1800, priceIncludesTax: false });
    const sell = (amount: number) => made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: cash(amount) }));
    const first = await sell(118_000);
    await made(setGstin(o, B));
    const second = await sell(118_000);
    await made(setGstin(o, ''));
    const third = await sell(100_000);
    expect(await paper(o, String(first.id))).toContain(A);
    expect(await paper(o, String(second.id))).toContain(B);
    expect(await paper(o, String(third.id))).not.toContain('GSTIN');
    const note = await made(post(o.token, `/sales/${first.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Broken' }));
    expect(await paper(o, String(note.id))).toContain(A);
    // A bill from before this was kept shows today's GSTIN, as it did.
    await made(setGstin(o, C));
    await inTenant(o, () => db().salesInvoice.update({ where: { id: String(second.id) }, data: { sellerGstin: null } }));
    expect(await paper(o, String(second.id))).toContain(C);
    expect(await paper(o, String(third.id))).not.toContain('GSTIN');
  });

  it('GST on a supplier\'s bill is a credit only if the shop was registered on the day of that bill', async () => {
    const o = await shop('');
    const p = await product(o.token, { name: 'Lamp', salePriceMinor: 50_000, taxRate: 1800 });
    const s = await made(post(o.token, '/suppliers', { name: 'Kumar', gstin: C }));
    await made(setGstin(o, A, { gstinFrom: daysOn(-10) }));
    let n = 0;
    const buy = (day: string) => made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: `K-${++n}`, supplierInvoiceDate: day, lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 10_000 }] }));
    expect((await buy(daysOn(-11))).taxUse).toBe('cost');
    expect(await ledger(o, '1301')).toBe(0);
    expect((await buy(daysOn(-10))).taxUse).toBe('credit');
    expect((await buy(daysOn(0))).taxUse).toBe('credit');
    // Registration ended.
    await made(setGstin(o, '', { gstinFrom: daysOn(-3) }));
    expect((await buy(daysOn(-4))).taxUse).toBe('credit');
    expect((await buy(daysOn(-3))).taxUse).toBe('cost');
    await booksAgree(o);
  });

  it('a typing mistake never counted: the right one takes its whole time', async () => {
    const o = await shop(A);
    await made(setGstin(o, B, { gstinCorrection: true }));
    expect((await history(o)).filter((l) => !l.branchId)).toMatchObject([{ gstin: B, from: null, until: null, corrected: false }, { gstin: A, corrected: true }]);
    await made(setGstin(o, C, { gstinFrom: daysOn(-5) }));
    await made(setGstin(o, A, { gstinCorrection: true }));
    expect((await history(o)).filter((l) => !l.branchId && !l.corrected)).toMatchObject([{ gstin: A, from: daysOn(-5), until: null }, { gstin: B, from: null, until: daysOn(-6) }]);
  });

  it('two changes on one day: the first was a mistake', async () => {
    const o = await shop(A);
    await made(setGstin(o, B));
    await made(setGstin(o, C));
    expect((await history(o)).filter((l) => !l.branchId)).toMatchObject([{ gstin: C, from: indiaDay(), until: null }, { gstin: B, corrected: true }, { gstin: A, until: daysOn(-1) }]);
  });

  it('refuses a day to come, and a day before the present entry began; then nothing has changed', async () => {
    const o = await shop(A);
    expect((await refused(setGstin(o, B, { gstinFrom: daysOn(1) }), 422)).details.fields).toHaveProperty('gstinFrom');
    await made(setGstin(o, B, { gstinFrom: daysOn(-5) }));
    await refused(setGstin(o, C, { gstinFrom: daysOn(-5) }), 422);
    await refused(setGstin(o, C, { gstinFrom: 'yesterday' }), 422);
    expect((await get(o.token, '/organization')).gstin).toBe(B);
    expect((await history(o)).filter((l) => !l.branchId)).toHaveLength(2);
  });

  it('a branch with a GSTIN of its own has its own history, and the business does not touch it', async () => {
    const o = await shop(A);
    const two = await secondBranch(o);
    await made(patch(o.token, `/branches/${two.branchId}`, { gstin: C, gstinFrom: daysOn(-2) }));
    await made(setGstin(o, B));
    const mine = (await history(o)).filter((l) => l.branchId === two.branchId);
    expect(mine).toMatchObject([{ gstin: C, from: daysOn(-2), until: null }, { gstin: null, until: daysOn(-3) }]);
  });

  it('is kept by the database, and no other business sees or changes it', async () => {
    const o = await shop(A), other = await shop(C);
    await made(setGstin(o, B));
    expect(await history(other)).toEqual([]);
    expect(await inTenant(other, () => db().gstRegistration.updateMany({ data: { until: new Date() } }))).toMatchObject({ count: 0 });
    await expect(inTenant(o, () => db().gstRegistration.updateMany({ data: { gstin: C } }))).rejects.toThrow();
  });
});

describe('beauty and wellness services (SAC group 99972)', () => {
  const NOTICE_15 = 'Notification 15/2025-Central Tax (Rate)';
  const approve = async () => {
    const admin = await createPlatformUser();
    const [r] = await rulesOf(admin, 'beauty');
    expect((await call(admin, `/gst-rules/${r!.id}/approve`, { from: '2025-09-22', instrument: NOTICE_15 })).status).toBe(200);
  };
  const service = async (o: Org, sac: string, over: Json = {}) => made(post(o.token, '/salon/services', { name: `Service ${sac}`, priceMinor: 105_000, minutes: 30, sac, ...over }));

  it('waits as a proposal: until the team approves it, nothing changes', async () => {
    await start(); // a second start does not propose it again
    const admin = await createPlatformUser();
    expect(await rulesOf(admin, 'beauty')).toMatchObject([{ state: 'proposed', from: '2025-09-22', value: { rate: 500 }, proposedBy: 'Program' }]);
    expect(gstRulesForClients().some((r) => r.key === 'beauty')).toBe(false);
    const o = await businessOrg();
    expect((await service(o, '999721')).taxRate).toBe(1800);
    expect(await get(o.token, '/salon/gst-rate')).toMatchObject({ rate: null, items: [] });
  });

  it('once approved, new services of the group start at it, and no other service does', async () => {
    await approve();
    const o = await businessOrg();
    for (const sac of ['99972', '999721', '999722', '999723', '999729']) expect((await service(o, sac)).taxRate, sac).toBe(500);
    for (const sac of ['9997', '999712', '999731', '999799', '999293', '997212']) expect((await service(o, sac)).taxRate, sac).toBe(1800);
    expect((await service(o, '999721', { taxRate: 1800 })).taxRate).toBe(1800); // typed by a person
    expect(gstRule('usual')).toEqual({ rate: 1800 });
    expect(serviceRate('999721', '2025-09-21')).toBe(1800);
  });

  it('changes old services only when a person confirms, and never an old bill', async () => {
    const o = await businessOrg();
    const cut = await service(o, '999721'), laundry = await service(o, '999712');
    await openTill(o.token, o.branchId);
    const bill = async () => made(post(o.token, '/sales', { branchId: o.branchId, warehouseId: o.warehouseId, lines: [{ productId: cut.id, qtyMilli: 1000 }], payments: cash(105_000) }));
    const before = await bill();
    await approve();
    expect((await bill()).taxMinor).toBe(before.taxMinor); // the approval alone changes no service
    const check = await get(o.token, '/salon/gst-rate');
    expect(check).toMatchObject({ rate: 500, items: [{ id: cut.id, taxRate: 1800 }] });
    await refused(post(o.token, '/salon/gst-rate', { ids: [cut.id], rate: 300 }), 409);
    const other = await businessOrg();
    expect(await made(post(other.token, '/salon/gst-rate', { ids: [cut.id], rate: 500 }))).toMatchObject({ changed: 0 });
    expect(await made(post(o.token, '/salon/gst-rate', { ids: [cut.id, laundry.id], rate: 500 }))).toEqual({ changed: 1, left: 0 });
    const after = await bill();
    expect([after.totalMinor, after.taxableMinor, after.cgstMinor, after.sgstMinor]).toEqual([105_000, 100_000, 2500, 2500]);
    const old = await get(o.token, `/sales/${before.id}`);
    expect((old.invoice ?? old).taxMinor).toBe(before.taxMinor);
    await booksAgree(o);
  });
});
