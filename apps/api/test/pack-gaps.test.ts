/**
 * Gap fixes in the projects, construction, agriculture, real-estate and education packs: TDS and GST
 * credit on contractor bills, reversals, material-request tracking, work-order revision and closing,
 * timesheet edits, crop P&L with returns and unsold stock, commission payouts, late-payment interest,
 * attendance locking, refunds and batch transfers, and the role fixes.
 */
import { describe, expect, it } from 'vitest';
import { runWithTenant } from '../src/lib/tenant-context';
import { db } from '../src/db/client';
import { tdsOn } from '../src/modules/projects/pack-settings';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced as boolean;
const accountBal = async (token: string, code: string) => {
  const r = (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.rows.find((x: { code: string }) => x.code === code);
  return r ? (r.creditMinor as number) - (r.debitMinor as number) : 0;
};
const qtyAt = async (token: string, productId: string, warehouseId: string) =>
  ((await api().get(`/api/v1/products/${productId}`).set(auth(token))).body.stock as { warehouseId: string; qtyMilli: number }[]).filter((s) => s.warehouseId === warehouseId).reduce((a, s) => a + s.qtyMilli, 0);
const localDay = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function addUser(o: Org, roleKey: string, branchIds?: string[]) {
  const email = `${roleKey}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(o.token)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(o.token, roleKey)], branchAccess: branchIds ? { all: false, branchIds } : { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return { id: res.body.id as string, token: await login(email) };
}

describe('TDS helper', () => {
  it('deducts above the single or yearly limit and catches up earlier credits when the yearly limit is crossed', () => {
    const base = { rate: 100, singleThresholdMinor: 3_000_000, annualThresholdMinor: 10_000_000 };
    expect(tdsOn({ ...base, amountMinor: 2_000_000, priorTotalMinor: 0, priorUntaxedMinor: 0 })).toEqual({ baseMinor: 0, tdsMinor: 0 });
    expect(tdsOn({ ...base, amountMinor: 4_000_000, priorTotalMinor: 0, priorUntaxedMinor: 0 })).toEqual({ baseMinor: 4_000_000, tdsMinor: 40_000 });
    expect(tdsOn({ ...base, amountMinor: 2_500_000, priorTotalMinor: 8_000_000, priorUntaxedMinor: 8_000_000 })).toEqual({ baseMinor: 10_500_000, tdsMinor: 105_000 });
    expect(tdsOn({ ...base, rate: 0, amountMinor: 9_000_000, priorTotalMinor: 0, priorUntaxedMinor: 0 }).tdsMinor).toBe(0);
  });
});

async function site(o: Org) {
  const p = await api().post('/api/v1/projects').set(auth(o.token)).send({ name: 'Warehouse shed, Avinashi Road', kind: 'construction', branchId: o.branchId, status: 'active' });
  expect(p.status).toBe(201);
  const s = await api().post(`/api/v1/construction/projects/${p.body.id}/site`).set(auth(o.token)).send({});
  expect(s.status).toBe(201);
  return { pid: p.body.id as string, code: p.body.code as string, siteWh: s.body.site.warehouseId as string };
}

describe('construction gaps', () => {
  it('books GST credit only for registered contractors, deducts 194C TDS per settings, and shows it on the bill and payment', async () => {
    const o = await businessOrg();
    const { pid } = await site(o);
    const eng = await addUser(o, 'site_engineer');
    expect((await api().patch('/api/v1/construction/settings').set(auth(eng.token)).send({ tds194c: { otherRate: 100 } })).status).toBe(403);
    const cfg = await api().patch('/api/v1/construction/settings').set(auth(o.token)).send({ tds194c: { annualThresholdMinor: 5_000_000 } });
    expect(cfg.status).toBe(200);
    expect(cfg.body.tds194c).toMatchObject({ individualRate: 100, otherRate: 200, singleThresholdMinor: 3_000_000, annualThresholdMinor: 5_000_000 });
    expect((await api().patch('/api/v1/construction/settings').set(auth(o.token)).send({ attendanceEditDays: 5 })).status).toBe(422);

    // an unregistered individual mason gang: GST (if any) is cost, no ITC; small bills below the limits carry no TDS
    const gang = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Murugan labour gang' });
    const wo = await api().post('/api/v1/construction/contracts').set(auth(o.token)).send({ projectId: pid, supplierId: gang.body.id, scope: 'Brickwork', valueMinor: 20_000_000, taxRate: 500, retentionRate: 0, contractorType: 'individual_huf' });
    expect(wo.status).toBe(201);
    const b1 = await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 2_500_000 });
    expect(b1.body).toMatchObject({ itc: false, tdsMinor: 0, taxMinor: 125_000, netPayableMinor: 2_625_000 });
    expect((await api().post(`/api/v1/construction/ra-bills/${b1.body.id}/approve`).set(auth(o.token))).status).toBe(200);
    // the second bill takes the year to ₹50,000+: TDS at 1% on both bills (catch-up)
    const b2 = await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 2_600_000 });
    const a2 = await api().post(`/api/v1/construction/ra-bills/${b2.body.id}/approve`).set(auth(o.token));
    expect(a2.status).toBe(200);
    expect(a2.body).toMatchObject({ tdsSection: '194C', tdsRate: 100, tdsBaseMinor: 5_100_000, tdsMinor: 51_000, netPayableMinor: 2_600_000 + 130_000 - 51_000 });
    // a third bill: no second catch-up
    const b3 = await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 1_000_000 });
    const a3 = await api().post(`/api/v1/construction/ra-bills/${b3.body.id}/approve`).set(auth(o.token));
    expect(a3.body).toMatchObject({ tdsBaseMinor: 1_000_000, tdsMinor: 10_000 });
    expect(await accountBal(o.token, '2475')).toBe(61_000);
    expect(await accountBal(o.token, '1301') + await accountBal(o.token, '1302')).toBe(0); // no input credit taken
    const costs = await api().get(`/api/v1/projects/${pid}/costs`).set(auth(o.token));
    expect(costs.body.actuals.subcontractMinor).toBe(6_100_000 + 305_000); // GST is part of the cost

    // a registered firm: input GST booked, 2% TDS on a bill above ₹30,000
    const firm = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Kongu Structurals', gstin: '33AABFK1234L1Z5' });
    const wo2 = await api().post('/api/v1/construction/contracts').set(auth(o.token)).send({ projectId: pid, supplierId: firm.body.id, scope: 'Roof trusses', valueMinor: 50_000_000, taxRate: 1800, retentionRate: 500 });
    expect(wo2.body.contractorType).toBe('other');
    const rb = await api().post(`/api/v1/construction/contracts/${wo2.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 10_000_000 });
    const ra = await api().post(`/api/v1/construction/ra-bills/${rb.body.id}/approve`).set(auth(o.token));
    expect(ra.body).toMatchObject({ itc: true, tdsMinor: 200_000, retentionMinor: 500_000, netPayableMinor: 10_000_000 + 1_800_000 - 500_000 - 200_000 });
    // Its GST waits like that of any purchase, and is claimed by a person. Afterwards the bill cannot be reversed before the claim is.
    expect(await accountBal(o.token, '1301') + await accountBal(o.token, '1302')).toBe(0);
    const gst = async () => (await api().get('/api/v1/financials/gst').set(auth(o.token))).body;
    expect(await gst()).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 1_800_000 });
    const waits = (await api().get('/api/v1/gst-credits').set(auth(o.token))).body.items;
    expect(waits).toMatchObject([{ raBillId: rb.body.id, receiptId: null, supplierName: 'Kongu Structurals', waitingMinor: 1_800_000, claimableMinor: 1_800_000, match: { result: 'missing' } }]);
    const claimed = await api().post('/api/v1/gst-credits/claim').set(auth(o.token)).send({ items: [{ creditId: waits[0].id, amountMinor: 1_800_000 }], returnMonth: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7), received: true, forBusiness: true, seenOnPortal: true });
    expect(claimed.status).toBe(201);
    expect(await gst()).toMatchObject({ inputTaxMinor: 1_800_000, waitingTaxMinor: 0 });
    const reverse = await api().post(`/api/v1/construction/ra-bills/${rb.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Measured wrongly' });
    expect([reverse.status, reverse.body.error.message]).toEqual([409, expect.stringMatching(/Take the claim back first/)]);
    const pay = await api().post(`/api/v1/construction/contracts/${wo2.body.id}/payments`).set(auth(o.token)).send({ amountMinor: 5_000_000, method: 'bank' });
    expect(pay.status).toBe(201);
    expect(pay.body.tdsMinor).toBe(200_000);
    expect(pay.body.payments.at(-1).tdsToDateMinor).toBe(200_000);
    expect(await tb(o.token)).toBe(true);
  });

  it('tracks material requests line by line and refuses more than is outstanding', async () => {
    const o = await businessOrg();
    const { pid, siteWh } = await site(o);
    const sand = await product(o.token, { name: 'M-sand', unit: 'cft', kind: 'raw_material', purchasePriceMinor: 6_000, taxRate: 500, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: sand.id, qtyMilli: 1_000_000, unitCostMinor: 6_000 }]);
    const mr = await api().post('/api/v1/construction/material-requests').set(auth(o.token)).send({ projectId: pid, lines: [{ productId: sand.id, qtyMilli: 300_000 }] });
    expect((await api().post('/api/v1/construction/material-requests').set(auth(o.token)).send({ projectId: pid, lines: [{ productId: sand.id, qtyMilli: 1_000 }, { productId: sand.id, qtyMilli: 2_000 }] })).status).toBe(422);
    await api().post(`/api/v1/construction/material-requests/${mr.body.id}/approve`).set(auth(o.token)).send({});
    const t1 = await api().post(`/api/v1/construction/material-requests/${mr.body.id}/fulfil`).set(auth(o.token)).send({ via: 'transfer', fromWarehouseId: o.warehouseId, lines: [{ productId: sand.id, qtyMilli: 200_000 }] });
    expect(t1.status).toBe(201);
    expect(t1.body.request.status).toBe('partly_ordered');
    expect(t1.body.request.lines[0]).toMatchObject({ qtyMilli: 300_000, orderedMilli: 200_000, receivedMilli: 0, outstandingMilli: 100_000 });
    const over = await api().post(`/api/v1/construction/material-requests/${mr.body.id}/fulfil`).set(auth(o.token)).send({ via: 'transfer', fromWarehouseId: o.warehouseId, lines: [{ productId: sand.id, qtyMilli: 150_000 }] });
    expect(over.status).toBe(422);
    expect(await qtyAt(o.token, sand.id, o.warehouseId)).toBe(800_000); // the refused transfer left stock alone
    await api().post(`/api/v1/stock/transfers/${t1.body.document.id}/receive`).set(auth(o.token));
    const t2 = await api().post(`/api/v1/construction/material-requests/${mr.body.id}/fulfil`).set(auth(o.token)).send({ via: 'transfer', fromWarehouseId: o.warehouseId, lines: [{ productId: sand.id, qtyMilli: 100_000 }] });
    expect(t2.body.request.status).toBe('ordered');
    const list = await api().get(`/api/v1/construction/material-requests?projectId=${pid}`).set(auth(o.token));
    expect(list.body.items[0].lines[0]).toMatchObject({ orderedMilli: 300_000, receivedMilli: 200_000, outstandingMilli: 0 });
    expect((await api().post(`/api/v1/construction/material-requests/${mr.body.id}/fulfil`).set(auth(o.token)).send({ via: 'transfer', fromWarehouseId: o.warehouseId, lines: [{ productId: sand.id, qtyMilli: 1_000 }] })).status).toBe(422);
    expect(await qtyAt(o.token, sand.id, siteWh)).toBe(200_000);
  });

  it('reverses site issues, labour sheets and unpaid RA bills with stock and ledger in step; revises and closes work orders', async () => {
    const o = await businessOrg();
    const { pid, siteWh } = await site(o);
    const cement = await product(o.token, { name: 'PPC cement', unit: 'bag', kind: 'raw_material', purchasePriceMinor: 36_000, taxRate: 2800, priceIncludesTax: false });
    await openingStock(o.token, siteWh, [{ productId: cement.id, qtyMilli: 100_000, unitCostMinor: 36_000 }]);
    const iss = await api().post('/api/v1/construction/issues').set(auth(o.token)).send({ projectId: pid, activity: 'Plinth', lines: [{ productId: cement.id, qtyMilli: 30_000 }] });
    expect(iss.status).toBe(201);
    expect(await qtyAt(o.token, cement.id, siteWh)).toBe(70_000);
    const eng = await addUser(o, 'site_engineer');
    expect((await api().post(`/api/v1/construction/issues/${iss.body.id}/reverse`).set(auth(eng.token)).send({ reason: 'Entered twice' })).status).toBe(403);
    expect((await api().post(`/api/v1/construction/issues/${iss.body.id}/reverse`).set(auth(o.token)).send({ reason: '' })).status).toBe(422);
    const rev = await api().post(`/api/v1/construction/issues/${iss.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Entered twice' });
    expect(rev.status).toBe(200);
    expect(rev.body.status).toBe('reversed');
    expect(rev.body.reversal.reason).toBe('Entered twice');
    expect(await qtyAt(o.token, cement.id, siteWh)).toBe(100_000);
    expect((await api().post(`/api/v1/construction/issues/${iss.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Again' })).status).toBe(409);
    expect((await api().get(`/api/v1/projects/${pid}`).set(auth(o.token))).body.actuals.materialMinor).toBe(0);
    expect((await api().get(`/api/v1/products/${cement.id}`).set(auth(o.token))).body.product?.avgCostMinor ?? 36_000).toBe(36_000);

    const lab = await api().post('/api/v1/construction/labour').set(auth(o.token)).send({ projectId: pid, date: localDay(), method: 'cash', lines: [{ trade: 'mason', headcount: 2, wageMinor: 90_000 }] });
    const lr = await api().post(`/api/v1/construction/labour/${lab.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Wrong site' });
    expect(lr.status).toBe(200);
    expect((await api().get(`/api/v1/projects/${pid}`).set(auth(o.token))).body.actuals.siteLabourMinor).toBe(0);
    const labList = await api().get(`/api/v1/construction/labour?projectId=${pid}`).set(auth(o.token));
    expect(labList.body.byTrade).toHaveLength(0);
    expect(await accountBal(o.token, '1000')).toBe(0);

    // work order: revise (not below billed), RA bill reversal while unpaid, then close
    const con = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Sri Vinayaga Fabricators', gstin: '33AAKPV1234M1Z2' });
    const wo = await api().post('/api/v1/construction/contracts').set(auth(o.token)).send({ projectId: pid, supplierId: con.body.id, scope: 'MS gates', valueMinor: 10_000_000, taxRate: 1800, retentionRate: 500 });
    expect(wo.body.contractorType).toBe('individual_huf'); // PAN's 4th letter P
    const rb = await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 6_000_000 });
    await api().post(`/api/v1/construction/ra-bills/${rb.body.id}/approve`).set(auth(o.token));
    expect((await api().post(`/api/v1/construction/contracts/${wo.body.id}/revise`).set(auth(o.token)).send({ valueMinor: 5_000_000, reason: 'Scope cut' })).status).toBe(422);
    const revd = await api().post(`/api/v1/construction/contracts/${wo.body.id}/revise`).set(auth(o.token)).send({ valueMinor: 12_000_000, scope: 'MS gates and grills', reason: 'Grills added' });
    expect(revd.status).toBe(200);
    expect(revd.body.revisions[0]).toMatchObject({ fromValueMinor: 10_000_000, toValueMinor: 12_000_000, toScope: 'MS gates and grills', reason: 'Grills added' });
    expect((await api().post(`/api/v1/construction/ra-bills/${rb.body.id}/reverse`).set(auth(eng.token)).send({ reason: 'Measured wrongly' })).status).toBe(403);
    const rr = await api().post(`/api/v1/construction/ra-bills/${rb.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Measured wrongly' });
    expect(rr.status).toBe(200);
    const after = (await api().get(`/api/v1/construction/contracts?projectId=${pid}`).set(auth(o.token))).body.items[0];
    expect(after).toMatchObject({ billedMinor: 0, payableMinor: 0, retentionHeldMinor: 0, tdsMinor: 0, claimedMinor: 0 });
    expect((await api().get(`/api/v1/suppliers/${con.body.id}`).set(auth(o.token))).body.supplier.balanceMinor).toBe(0);
    expect(await accountBal(o.token, '2475')).toBe(0);
    // a paid bill cannot be reversed
    const rb2 = await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 4_000_000 });
    const ap2 = await api().post(`/api/v1/construction/ra-bills/${rb2.body.id}/approve`).set(auth(o.token));
    await api().post(`/api/v1/construction/contracts/${wo.body.id}/payments`).set(auth(o.token)).send({ amountMinor: ap2.body.netPayableMinor, method: 'bank' });
    expect((await api().post(`/api/v1/construction/ra-bills/${rb2.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Late correction' })).status).toBe(409);
    // closing: refused while a bill waits; afterwards no bills, retention can still be released
    const pending = await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 1_000_000 });
    expect((await api().post(`/api/v1/construction/contracts/${wo.body.id}/close`).set(auth(o.token)).send({ reason: 'Work complete' })).status).toBe(409);
    await api().post(`/api/v1/construction/ra-bills/${pending.body.id}/reject`).set(auth(o.token));
    const closed = await api().post(`/api/v1/construction/contracts/${wo.body.id}/close`).set(auth(o.token)).send({ reason: 'Work complete' });
    expect(closed.status).toBe(200);
    expect(closed.body.closed.reason).toBe('Work complete');
    expect((await api().post(`/api/v1/construction/contracts/${wo.body.id}/bills`).set(auth(o.token)).send({ workDoneMinor: 100_000 })).status).toBe(409);
    expect((await api().post(`/api/v1/construction/contracts/${wo.body.id}/revise`).set(auth(o.token)).send({ valueMinor: 13_000_000, reason: 'Late add' })).status).toBe(409);
    expect((await api().post(`/api/v1/construction/contracts/${wo.body.id}/release-retention`).set(auth(o.token)).send({ amountMinor: 200_000 })).status).toBe(200);
    expect(await tb(o.token)).toBe(true);

    const other = await businessOrg();
    expect((await api().post(`/api/v1/construction/ra-bills/${rb2.body.id}/reverse`).set(auth(other.token)).send({ reason: 'Intruder' })).status).toBe(404);
    expect((await api().post(`/api/v1/construction/issues/${iss.body.id}/reverse`).set(auth(other.token)).send({ reason: 'Intruder' })).status).toBe(404);
  });
});

describe('projects gaps', () => {
  it('locks milestones on closed projects and lets owners (or project editors) edit their time entries', async () => {
    const o = await businessOrg();
    const p = await api().post('/api/v1/projects').set(auth(o.token)).send({ name: 'Website revamp', branchId: o.branchId, status: 'active' });
    const pid = p.body.id as string;
    const m = await api().post(`/api/v1/projects/${pid}/milestones`).set(auth(o.token)).send({ name: 'Design sign-off', amountMinor: 100_000 });
    const eng = await addUser(o, 'site_engineer');
    const mine = await api().post('/api/v1/timesheets').set(auth(eng.token)).send({ projectId: pid, date: localDay(-1), person: { kind: 'user', id: eng.id }, hoursMilli: 4_000 });
    expect(mine.status).toBe(201);
    const ownerEntry = await api().post('/api/v1/timesheets').set(auth(o.token)).send({ projectId: pid, date: localDay(-1), person: { kind: 'user', id: o.session.user.id }, hoursMilli: 2_000, costRateMinor: 50_000 });
    expect(ownerEntry.status).toBe(201);

    const edit = await api().patch(`/api/v1/timesheets/${mine.body.id}`).set(auth(eng.token)).send({ hoursMilli: 5_500, note: 'Includes review' });
    expect(edit.status).toBe(200);
    expect(edit.body).toMatchObject({ hoursMilli: 5_500, note: 'Includes review' });
    expect(edit.body.costMinor).toBeUndefined(); // cost hidden from those who cannot see costs
    expect((await api().patch(`/api/v1/timesheets/${mine.body.id}`).set(auth(eng.token)).send({ hoursMilli: 25_000 })).status).toBe(422);
    expect((await api().patch(`/api/v1/timesheets/${mine.body.id}`).set(auth(eng.token)).send({ costRateMinor: 1 })).status).toBe(403);
    expect((await api().patch(`/api/v1/timesheets/${ownerEntry.body.id}`).set(auth(eng.token)).send({ hoursMilli: 1_000 })).status).toBe(403);
    const byEditor = await api().patch(`/api/v1/timesheets/${mine.body.id}`).set(auth(o.token)).send({ hoursMilli: 6_000 });
    expect(byEditor.status).toBe(200);
    expect(byEditor.body.costMinor).toBe(Math.round((byEditor.body.costRateMinor * 6_000) / 1000));

    expect((await api().patch(`/api/v1/projects/${pid}`).set(auth(o.token)).send({ status: 'completed' })).status).toBe(200);
    expect((await api().patch(`/api/v1/projects/${pid}/milestones/${m.body.id}`).set(auth(o.token)).send({ amountMinor: 200_000 })).status).toBe(409);
    expect((await api().post(`/api/v1/projects/${pid}/milestones/${m.body.id}/complete`).set(auth(o.token))).status).toBe(409);
    expect((await api().patch(`/api/v1/timesheets/${mine.body.id}`).set(auth(eng.token)).send({ hoursMilli: 1_000 })).status).toBe(409);
  });
});

describe('agriculture gaps', () => {
  it('asks for HSN and GST on produce, reverses inputs and on-hand harvests, nets returns in the crop P&L and values unsold stock', async () => {
    const o = await businessOrg();
    expect((await api().post('/api/v1/agriculture/produce').set(auth(o.token)).send({ name: 'Banana (nendran)', unit: 'kg' })).status).toBe(422);
    expect((await api().post('/api/v1/agriculture/produce').set(auth(o.token)).send({ name: 'Banana (nendran)', unit: 'kg', hsn: '0803' })).status).toBe(422);
    const banana = await api().post('/api/v1/agriculture/produce').set(auth(o.token)).send({ name: 'Banana (nendran)', unit: 'kg', hsn: '0803', taxRate: 0, salePriceMinor: 4_000 });
    expect(banana.status).toBe(201);
    const chips = await product(o.token, { name: 'Banana chips 200 g', unit: 'pcs', salePriceMinor: 6_000, taxRate: 500, priceIncludesTax: false, hsn: '2008' });
    await openingStock(o.token, o.warehouseId, [{ productId: chips.id, qtyMilli: 50_000, unitCostMinor: 3_000 }]);
    const urea = await product(o.token, { name: 'Urea 45 kg', unit: 'bag', kind: 'raw_material', purchasePriceMinor: 27_000, taxRate: 500, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: urea.id, qtyMilli: 10_000, unitCostMinor: 27_000 }]);
    const plot = await api().post('/api/v1/agriculture/plots').set(auth(o.token)).send({ code: 'B1', name: 'River field', branchId: o.branchId, areaMilliAcres: 2_000 });
    const cy = await api().post('/api/v1/agriculture/cycles').set(auth(o.token)).send({ plotId: plot.body.id, crop: 'Banana', season: 'annual', areaMilliAcres: 2_000, sowingDate: localDay(-300), produceProductId: banana.body.id });
    const cid = cy.body.id as string;

    const inp = await api().post('/api/v1/agriculture/inputs').set(auth(o.token)).send({ cycleId: cid, date: localDay(-100), lines: [{ productId: urea.id, qtyMilli: 4_000 }] });
    expect(await qtyAt(o.token, urea.id, o.warehouseId)).toBe(6_000);
    const ir = await api().post(`/api/v1/agriculture/inputs/${inp.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Applied to the wrong plot' });
    expect(ir.status).toBe(200);
    expect(await qtyAt(o.token, urea.id, o.warehouseId)).toBe(10_000);
    const inp2 = await api().post('/api/v1/agriculture/inputs').set(auth(o.token)).send({ cycleId: cid, date: localDay(-90), lines: [{ productId: urea.id, qtyMilli: 2_000 }] });
    expect(inp2.body.valueMinor).toBe(54_000);
    await api().post('/api/v1/agriculture/expenses').set(auth(o.token)).send({ cycleId: cid, date: localDay(-60), head: 'labour', payee: 'Harvest gang', amountMinor: 46_000, method: 'cash' });

    const h1 = await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).send({ cycleId: cid, date: localDay(-3), lines: [{ productId: banana.body.id, qtyMilli: 1_000_000 }] });
    const h2 = await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).send({ cycleId: cid, date: localDay(-2), lines: [{ productId: banana.body.id, qtyMilli: 500_000 }] });
    expect(await qtyAt(o.token, banana.body.id, o.warehouseId)).toBe(1_500_000);
    // sale of 1,200 kg of banana plus chips on the same invoice; 200 kg returned
    const buyer = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Kerala Traders', phone: '9447012345', creditLimitMinor: 100_000_000 });
    const sale = await api().post('/api/v1/agriculture/sales').set(auth(o.token)).send({ branchId: o.branchId, warehouseId: o.warehouseId, customerId: buyer.body.id, cycleId: cid, lines: [{ productId: banana.body.id, qtyMilli: 1_200_000, unitPriceMinor: 4_000 }, { productId: chips.id, qtyMilli: 10_000, unitPriceMinor: 6_000 }], payments: [] });
    expect(sale.status).toBe(201);
    // the second harvest's produce is no longer all in the store (only 300 kg left)
    expect((await api().post(`/api/v1/agriculture/harvests/${h2.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Counted twice' })).status).toBe(409);
    const cn = await api().post(`/api/v1/sales/${sale.body.id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 200_000 }], refundMethod: 'adjust_balance', reason: 'Over-ripe' });
    expect(cn.status).toBe(201);
    // with the return back in stock, 500 kg are on hand again and the second harvest can be reversed
    const hr = await api().post(`/api/v1/agriculture/harvests/${h2.body.id}/reverse`).set(auth(o.token)).send({ reason: 'Counted twice' });
    expect(hr.status).toBe(200);
    expect(await qtyAt(o.token, banana.body.id, o.warehouseId)).toBe(0);
    expect(h1.status).toBe(201);

    const row = (await api().get('/api/v1/agriculture/pnl').set(auth(o.token))).body.items.find((x: { id: string }) => x.id === cid);
    expect(row.harvestedMilli).toBe(1_000_000);
    expect(row.grossSalesMinor).toBe(4_800_000); // banana lines only, chips excluded
    expect(row.returnsMinor).toBe(800_000);
    expect(row.revenueMinor).toBe(4_000_000);
    expect(row.soldMilli).toBe(1_000_000);
    expect(row.costMinor).toBe(54_000 + 46_000);
    expect(row.profitMinor).toBe(4_000_000 - 100_000);
    expect(row.unsoldMilli).toBe(0);
    const sales = await api().get(`/api/v1/agriculture/sales?cycleId=${cid}`).set(auth(o.token));
    expect(sales.body.items[0].qtyMilli).toBe(1_200_000);
    expect(await tb(o.token)).toBe(true);
  });

  it('values unsold harvested stock at the crop cost and keeps equipment inside its farm', async () => {
    const o = await businessOrg();
    const paddy = await api().post('/api/v1/agriculture/produce').set(auth(o.token)).send({ name: 'Paddy (ponni)', unit: 'kg', hsn: '1006', taxRate: 0 });
    const plot = await api().post('/api/v1/agriculture/plots').set(auth(o.token)).send({ code: 'P9', name: 'Canal field', branchId: o.branchId, areaMilliAcres: 1_000 });
    const cy = await api().post('/api/v1/agriculture/cycles').set(auth(o.token)).send({ plotId: plot.body.id, crop: 'Paddy', areaMilliAcres: 1_000, sowingDate: localDay(-120), produceProductId: paddy.body.id });
    await api().post('/api/v1/agriculture/expenses').set(auth(o.token)).send({ cycleId: cy.body.id, date: localDay(-50), head: 'labour', amountMinor: 3_000_000, method: 'cash' });
    await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).send({ cycleId: cy.body.id, date: localDay(-1), lines: [{ productId: paddy.body.id, qtyMilli: 2_000_000 }] });
    const row = (await api().get('/api/v1/agriculture/pnl').set(auth(o.token))).body.items.find((x: { id: string }) => x.id === cy.body.id);
    expect(row).toMatchObject({ revenueMinor: 0, profitMinor: -3_000_000, unsoldMilli: 2_000_000, unsoldValueMinor: 3_000_000 });

    const north = await api().post('/api/v1/branches').set(auth(o.token)).send({ name: 'North farm', code: 'NFARM' });
    expect(north.status).toBe(201);
    expect((await api().post('/api/v1/agriculture/equipment').set(auth(o.token)).send({ code: 'TR-1', name: 'Mahindra 575', kind: 'tractor' })).status).toBe(422);
    expect((await api().post('/api/v1/agriculture/equipment').set(auth(o.token)).send({ code: 'TR-1', name: 'Mahindra 575', kind: 'tractor', branchId: o.branchId })).status).toBe(201);
    expect((await api().post('/api/v1/agriculture/equipment').set(auth(o.token)).send({ code: 'TR-2', name: 'Sonalika DI', kind: 'tractor', branchId: north.body.id })).status).toBe(201);
    const fm = await addUser(o, 'farm_manager', [north.body.id]);
    const seen = await api().get('/api/v1/agriculture/equipment').set(auth(fm.token));
    expect(seen.body.items.map((e: { code: string }) => e.code)).toEqual(['TR-2']);
    expect((await api().post('/api/v1/agriculture/equipment').set(auth(fm.token)).send({ code: 'TR-3', name: 'Intruder', branchId: o.branchId })).status).toBe(403);
    expect((await api().get('/api/v1/agriculture/equipment').set(auth(o.token))).body.items).toHaveLength(2);
  });

  it('dilutes the average cost with zero-cost harvests, so selling bought-in plus harvested stock never drives its value negative', async () => {
    const o = await businessOrg();
    const banana = await api().post('/api/v1/agriculture/produce').set(auth(o.token)).send({ name: 'Banana G9', unit: 'kg', hsn: '0803', taxRate: 0, salePriceMinor: 3_000 });
    // 2,000 kg bought in at ₹88/kg
    await openingStock(o.token, o.warehouseId, [{ productId: banana.body.id, qtyMilli: 2_000_000, unitCostMinor: 8_800 }]);
    const plot = await api().post('/api/v1/agriculture/plots').set(auth(o.token)).send({ code: 'B1', name: 'Banana grove', branchId: o.branchId, areaMilliAcres: 2_000 });
    const cy = await api().post('/api/v1/agriculture/cycles').set(auth(o.token)).send({ plotId: plot.body.id, crop: 'Banana', areaMilliAcres: 2_000, sowingDate: localDay(-300), produceProductId: banana.body.id });
    // 18,000 kg harvested at no book value (the cultivation cost was expensed)
    const h = await api().post('/api/v1/agriculture/harvests').set(auth(o.token)).send({ cycleId: cy.body.id, date: localDay(-1), lines: [{ productId: banana.body.id, qtyMilli: 18_000_000 }] });
    expect(h.status).toBe(201);
    const after = (await api().get(`/api/v1/products/${banana.body.id}`).set(auth(o.token))).body.product;
    expect(after.avgCostMinor).toBe(880); // (2,000 × ₹88 + 18,000 × ₹0) / 20,000
    expect(after.purchasePriceMinor).toBe(8_800); // a harvest is not a purchase

    const sale = await api().post('/api/v1/sales').set(auth(o.token)).set('idempotency-key', `bn-${Math.random()}`).send({
      branchId: o.branchId, warehouseId: o.warehouseId, lines: [{ productId: banana.body.id, qtyMilli: 10_000_000 }], payments: [{ method: 'cash', amountMinor: 30_000_000 }],
    });
    expect(sale.status).toBe(201);
    const value = await runWithTenant({ organizationId: o.orgId }, async () =>
      Number((await db().stockMovement.aggregate({ where: { productId: banana.body.id }, _sum: { valueMinor: true } }))._sum.valueMinor ?? 0));
    expect(value).toBe(8_800_000); // 10,000 kg left at ₹8.80 a kg; before the fix: ₹1,76,000 in, ₹8,80,000 out at the stale ₹88 → −₹7,04,000
    expect(await tb(o.token)).toBe(true);
  });
});

async function reSetup(o: Org) {
  const p = await api().post('/api/v1/re/projects').set(auth(o.token)).send({
    branchId: o.branchId, code: 'SKY', name: 'Sky Heights', city: 'Coimbatore', blocks: ['A'], gst: { mode: 'taxable', rate: 500, sac: '995411' },
    milestones: [{ key: 'agreement', label: 'On agreement', shareRate: 5000 }, { key: 'possession', label: 'Possession', shareRate: 5000 }],
  });
  expect(p.status).toBe(201);
  await api().post(`/api/v1/re/projects/${p.body.id}/units`).set(auth(o.token)).send({ block: 'A', fromFloor: 1, toFloor: 1, perFloor: 2, type: '2BHK', carpetSqft: 900, superSqft: 1000, ratePerSqftMinor: 500_000, floorRiseMinor: 0 });
  return (await api().get(`/api/v1/re/units?projectId=${p.body.id}`).set(auth(o.token))).body.items as { id: string; number: string; basePriceMinor: number }[];
}

describe('real-estate gaps', () => {
  it('accrues commission on collections, approves and pays it with 194H TDS, and keeps partners per branch', async () => {
    const o = await businessOrg();
    const units = await reSetup(o);
    const unit = units[0]!; // ₹50,00,000
    expect((await api().post('/api/v1/re/partners').set(auth(o.token)).send({ name: 'No Branch', rate: 100 })).status).toBe(422);
    const cp = await api().post('/api/v1/re/partners').set(auth(o.token)).send({ name: 'Lakshmi Properties', rate: 200, branchId: o.branchId });
    expect(cp.status).toBe(201);
    const north = await api().post('/api/v1/branches').set(auth(o.token)).send({ name: 'North office', code: 'NOFF' });
    const farPartner = await api().post('/api/v1/re/partners').set(auth(o.token)).send({ name: 'Far Away Realty', rate: 100, branchId: north.body.id });
    expect((await api().post('/api/v1/re/bookings').set(auth(o.token)).send({ unitId: unit.id, customer: { name: 'Wrong Partner', phone: '9000300001' }, channelPartnerId: farPartner.body.id, bookingAmountMinor: 50_000_000 })).status).toBe(422);
    const bm = await addUser(o, 'branch_manager', [north.body.id]);
    expect((await api().get('/api/v1/re/partners').set(auth(bm.token))).body.items.map((x: { name: string }) => x.name)).toEqual(['Far Away Realty']);
    await api().patch('/api/v1/re/settings').set(auth(o.token)).send({ tds194h: { annualThresholdMinor: 5_000_000 } });

    const value = unit.basePriceMinor;
    const b = await api().post('/api/v1/re/bookings').set(auth(o.token)).send({ unitId: unit.id, customer: { name: 'Anitha Raj', phone: '9000300002' }, channelPartnerId: cp.body.id, bookingAmountMinor: 50_000_000, payments: [] });
    expect(b.status).toBe(201);
    const commissionId = b.body.commissions[0].id as string;
    const full = Math.round((value * 200) / 10_000); // ₹1,00,000
    // nothing collected: nothing to approve
    expect((await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/approve`).set(auth(o.token))).status).toBe(409);
    const detail = (await api().get(`/api/v1/re/bookings/${b.body.id}`).set(auth(o.token))).body;
    await api().post(`/api/v1/re/bookings/${b.body.id}/receipts`).set(auth(o.token)).send({ scheduleId: detail.schedule[0].id, amountMinor: detail.schedule[0].demand.totalMinor, method: 'bank' });
    let com = (await api().get('/api/v1/re/commissions').set(auth(o.token))).body.items[0];
    const accrued = Math.round((full * 50_000_000) / value); // 10% collected → ₹10,000
    expect(com).toMatchObject({ accruedMinor: accrued, approvedMinor: 0, paidMinor: 0, stage: 'accrued' });

    const accountant = await addUser(o, 'accountant');
    const sales = await addUser(o, 'sales_executive');
    expect((await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/approve`).set(auth(sales.token))).status).toBe(403);
    const ap = await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/approve`).set(auth(accountant.token));
    expect(ap.status).toBe(200);
    expect(ap.body).toMatchObject({ approvedMinor: accrued, payableMinor: accrued, stage: 'payable' });
    const key = `cpay-${Date.now()}`;
    const pay = await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/pay`).set(auth(accountant.token)).set('idempotency-key', key).send({ method: 'bank', reference: 'NEFT-CP-1' });
    expect(pay.status).toBe(201);
    expect(pay.body).toMatchObject({ grossMinor: accrued, tdsMinor: 0, netMinor: accrued }); // below the yearly limit
    expect((await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/pay`).set(auth(accountant.token)).set('idempotency-key', key).send({ method: 'bank' })).status).toBe(200);
    expect((await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/pay`).set(auth(accountant.token)).send({ method: 'bank' })).status).toBe(409);

    // the agreement demand is collected: commission reaches 60%, the year crosses ₹50,000 and TDS catches up
    const dn = await api().post(`/api/v1/re/bookings/${b.body.id}/demands`).set(auth(o.token)).send({ scheduleId: detail.schedule[1].id });
    await api().post(`/api/v1/re/bookings/${b.body.id}/receipts`).set(auth(o.token)).send({ scheduleId: detail.schedule[1].id, amountMinor: dn.body.totalMinor, method: 'bank' });
    await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/approve`).set(auth(accountant.token));
    const pay2 = await api().post(`/api/v1/re/bookings/${b.body.id}/commissions/${commissionId}/pay`).set(auth(accountant.token)).send({ method: 'bank' });
    const accrued2 = Math.round((full * (50_000_000 + (value - 50_000_000) / 2)) / value);
    expect(pay2.body.grossMinor).toBe(accrued2 - accrued);
    expect(pay2.body.tdsMinor).toBe(Math.round((accrued2 * 200) / 10_000));
    com = (await api().get('/api/v1/re/commissions').set(auth(o.token))).body.items[0];
    expect(com).toMatchObject({ paidMinor: accrued2, tdsMinor: pay2.body.tdsMinor, stage: 'part_paid' });
    expect(await accountBal(o.token, '2476')).toBe(pay2.body.tdsMinor);
    expect(-(await accountBal(o.token, '6825'))).toBe(accrued2);
    expect(await tb(o.token)).toBe(true);
  });

  it('raises late-payment interest as a separate demand at the configured rate, and lets branch managers cancel bookings', async () => {
    const o = await businessOrg();
    const units = await reSetup(o);
    const b = await api().post('/api/v1/re/bookings').set(auth(o.token)).send({ unitId: units[0]!.id, customer: { name: 'Prakash M', phone: '9000400001' }, bookingAmountMinor: 10_000_000, payments: [] });
    expect(b.status).toBe(201);
    // the booking demand fell due 40 days ago and is still unpaid
    await runWithTenant({ organizationId: o.orgId }, async () => {
      await db().reScheduleRow.updateMany({ where: { bookingId: b.body.id, lineNo: 0 }, data: { dueDate: new Date(Date.now() - 40 * 86_400_000) } });
    });
    const noRate = await api().post(`/api/v1/re/bookings/${b.body.id}/interest`).set(auth(o.token)).send({});
    expect(noRate.status).toBe(409);
    await api().patch('/api/v1/re/settings').set(auth(o.token)).send({ lateInterest: { annualRate: 1800, graceDays: 10 } });
    const q = await api().get(`/api/v1/re/bookings/${b.body.id}/interest`).set(auth(o.token));
    expect(q.body.lines).toHaveLength(1);
    expect(q.body.lines[0].days).toBe(30);
    const due = 10_500_000; // booking amount + 5% GST
    expect(q.body.totalMinor).toBe(Math.round((due * 30 * 1800) / 10_000 / 365));
    const inv = await api().post(`/api/v1/re/bookings/${b.body.id}/interest`).set(auth(o.token)).send({ dueDays: 7 });
    expect(inv.status).toBe(201);
    expect(inv.body.taxableMinor).toBe(q.body.totalMinor);
    const d = (await api().get(`/api/v1/re/bookings/${b.body.id}`).set(auth(o.token))).body;
    const row = d.schedule.find((s: { kind: string }) => s.kind === 'interest');
    expect(row.demand.number).toBe(inv.body.number);
    expect(row.interestFor[0].days).toBe(30);
    expect(d.booking.agreementValueMinor).toBe(units[0]!.basePriceMinor); // interest is not part of the price
    // charged up to today: nothing more is due today
    expect((await api().post(`/api/v1/re/bookings/${b.body.id}/interest`).set(auth(o.token)).send({})).status).toBe(409);

    const bm = await addUser(o, 'branch_manager');
    const c = await api().post(`/api/v1/re/bookings/${b.body.id}/cancel`).set(auth(bm.token)).send({ reason: 'Buyer withdrew' });
    expect(c.status).toBe(200);
    expect(await tb(o.token)).toBe(true);
  });
});

async function eduSetup(o: Org) {
  const mk = async (code: string, fee: number) => (await api().post('/api/v1/education/courses').set(auth(o.token)).send({ code, name: `Course ${code}`, feeMinor: fee, gst: { mode: 'exempt' }, plan: [{ label: 'Admission', dueAfterDays: 0, amountMinor: fee / 2 }, { label: 'Second', dueAfterDays: 30, amountMinor: fee / 2 }] })).body;
  const big = await mk('BIG', 2_000_000);
  const small = await mk('SMALL', 800_000);
  const batch = async (code: string, courseId: string) => (await api().post('/api/v1/education/batches').set(auth(o.token)).send({ branchId: o.branchId, courseId, code, name: `Batch ${code}`, capacity: 5 })).body;
  return { big, small, b1: await batch('B1', big.id), b2: await batch('B2', big.id), b3: await batch('B3', small.id) };
}

describe('education gaps', () => {
  it('locks old attendance unless the user can manage it, with a configurable window', async () => {
    const o = await businessOrg();
    const { b1 } = await eduSetup(o);
    const s = await api().post('/api/v1/education/students').set(auth(o.token)).send({ branchId: o.branchId, name: 'Deepa K', phone: '9000500001', enrol: { batchId: b1.id } });
    expect(s.status).toBe(201);
    // backdate the enrolment so the roster includes older days
    const faculty = await addUser(o, 'faculty');
    const mark = (token: string, date: string) => api().put(`/api/v1/education/batches/${b1.id}/attendance`).set(auth(token)).send({ date, marks: [{ studentId: s.body.student.id, status: 'present' }] });
    expect((await mark(faculty.token, localDay(-2))).status).toBe(200);
    expect((await mark(faculty.token, localDay(-2))).status).toBe(200); // re-marked within the window
    const locked = await mark(faculty.token, localDay(-5));
    expect(locked.status).toBe(403);
    expect(locked.body.error.details.permission).toBe('education.attendance.manage');
    const sheet = await api().get(`/api/v1/education/batches/${b1.id}/attendance?date=${localDay(-5)}`).set(auth(faculty.token));
    expect(sheet.body).toMatchObject({ locked: true, editWindowDays: 3 });
    const bm = await addUser(o, 'branch_manager');
    expect((await mark(bm.token, localDay(-5))).status).toBe(200);
    expect((await api().patch('/api/v1/education/settings').set(auth(faculty.token)).send({ attendanceEditDays: 7 })).status).toBe(403);
    expect((await api().patch('/api/v1/education/settings').set(auth(o.token)).send({ attendanceEditDays: 7 })).body.attendanceEditDays).toBe(7);
    expect((await mark(faculty.token, localDay(-5))).status).toBe(200);
  });

  it('refunds a student who leaves with credit notes, and transfers between batches carrying fees paid', async () => {
    const o = await businessOrg();
    const { b1, b2, b3 } = await eduSetup(o);
    const cashier = await addUser(o, 'cashier');
    // the front-office cashier admits and collects
    const admit = (name: string, phone: string) => api().post('/api/v1/education/students').set(auth(cashier.token)).send({ branchId: o.branchId, name, phone, enrol: { batchId: b1.id } });
    const a = await admit('Hari V', '9000600001');
    expect(a.status).toBe(201);
    const collect = (enrolmentId: string, amount: number) => api().post('/api/v1/education/fees/collect').set(auth(cashier.token)).send({ enrolmentId, amountMinor: amount, payments: [{ method: 'cash', amountMinor: amount }] });
    expect((await collect(a.body.enrolment.id, 1_500_000)).status).toBe(201);

    // refund: only after leaving; never more than paid; cashier cannot, accountant can
    const eid = a.body.enrolment.id as string;
    expect((await api().post(`/api/v1/education/enrolments/${eid}/refund`).set(auth(o.token)).send({ amountMinor: 100_000, method: 'cash', reason: 'Leaving' })).status).toBe(409);
    await api().post(`/api/v1/education/enrolments/${eid}/drop`).set(auth(o.token)).send({ reason: 'Moving to Chennai' });
    expect((await api().post(`/api/v1/education/enrolments/${eid}/refund`).set(auth(cashier.token)).send({ amountMinor: 500_000, method: 'cash', reason: 'Leaving' })).status).toBe(403);
    expect((await api().post(`/api/v1/education/enrolments/${eid}/refund`).set(auth(o.token)).send({ amountMinor: 1_600_000, method: 'cash', reason: 'Leaving' })).status).toBe(422);
    const accountant = await addUser(o, 'accountant');
    const rf = await api().post(`/api/v1/education/enrolments/${eid}/refund`).set(auth(accountant.token)).send({ amountMinor: 1_200_000, method: 'bank', reason: 'Left in week two' });
    expect(rf.status).toBe(201);
    expect(rf.body.refunds.reduce((x: number, r: { amountMinor: number }) => x + r.amountMinor, 0)).toBe(1_200_000);
    expect(rf.body.refunds[0].number).toMatch(/^CN\//);
    expect(rf.body.paidMinor).toBe(300_000);
    expect(rf.body.instalments.map((i: { paidMinor: number }) => i.paidMinor)).toEqual([300_000, 0]);
    expect(rf.body.netFeeMinor).toBe(300_000);

    // transfer to another batch of the same course: fees carried, nothing refunded
    const t = await admit('Sowmya P', '9000600002');
    await collect(t.body.enrolment.id, 1_000_000);
    const tr = await api().post(`/api/v1/education/enrolments/${t.body.enrolment.id}/transfer`).set(auth(o.token)).send({ toBatchId: b2.id, reason: 'Prefers evening' });
    expect(tr.status).toBe(201);
    expect(tr.body).toMatchObject({ paidMinor: 1_000_000, newNetFeeMinor: 2_000_000, refundedMinor: 0, dueAfterMinor: 1_000_000 });
    expect(tr.body.enrolment).toMatchObject({ batchId: b2.id, paidMinor: 1_000_000, status: 'active' });
    expect(tr.body.enrolment.instalments.map((i: { paidMinor: number }) => i.paidMinor)).toEqual([1_000_000, 0]);
    const old = (await api().get(`/api/v1/education/students/${t.body.student.id}`).set(auth(o.token))).body.enrolments.find((e: { id: string }) => e.id === t.body.enrolment.id);
    expect(old).toMatchObject({ status: 'transferred', netFeeMinor: 1_000_000, paidMinor: 1_000_000 });
    expect((await collect(t.body.enrolment.id, 100_000)).status).toBe(409);
    expect((await api().get(`/api/v1/education/batches/${b1.id}`).set(auth(o.token))).body.batch.enrolledCount).toBe(0);

    // then to a cheaper course: the excess over ₹8,000 must be refunded
    const second = tr.body.enrolment.id as string;
    await collect(second, 500_000);
    const pre = await api().post(`/api/v1/education/enrolments/${second}/transfer`).set(auth(o.token)).send({ toBatchId: b3.id, reason: 'Switching course', preview: true });
    expect(pre.body).toMatchObject({ paidMinor: 1_500_000, newNetFeeMinor: 800_000, excessMinor: 700_000 });
    expect((await api().post(`/api/v1/education/enrolments/${second}/transfer`).set(auth(o.token)).send({ toBatchId: b3.id, reason: 'Switching course' })).status).toBe(422);
    const tr2 = await api().post(`/api/v1/education/enrolments/${second}/transfer`).set(auth(o.token)).send({ toBatchId: b3.id, reason: 'Switching course', refundMethod: 'upi' });
    expect(tr2.status).toBe(201);
    expect(tr2.body.refundedMinor).toBe(700_000);
    expect(tr2.body.enrolment).toMatchObject({ paidMinor: 800_000, netFeeMinor: 800_000 });
    expect(await tb(o.token)).toBe(true);

    const other = await businessOrg();
    expect((await api().post(`/api/v1/education/enrolments/${second}/refund`).set(auth(other.token)).send({ amountMinor: 100, method: 'cash', reason: 'Intruder' })).status).toBe(404);
  });
});
