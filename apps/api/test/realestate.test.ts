import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;

async function userWith(ownerToken: string, roleKey: string) {
  const email = `${roleKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(ownerToken)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return (await api().post('/api/v1/auth/login').send({ email, password: PASSWORD })).body.accessToken as string;
}

async function setup() {
  const o = await businessOrg();
  const p = await api().post('/api/v1/re/projects').set(auth(o.token)).send({
    branchId: o.branchId, code: 'GRN', name: 'Green Meadows', city: 'Coimbatore', blocks: ['A', 'B'], gst: { mode: 'taxable', rate: 500, sac: '995411' },
    milestones: [{ key: 'agreement', label: 'On agreement', shareRate: 2000 }, { key: 'plinth', label: 'Plinth', shareRate: 3000 }, { key: 'slab', label: 'Roof slab', shareRate: 3000 }, { key: 'possession', label: 'Possession', shareRate: 2000 }],
  });
  expect(p.status).toBe(201);
  const bad = await api().post('/api/v1/re/projects').set(auth(o.token)).send({ branchId: o.branchId, code: 'BAD', name: 'Bad plan', blocks: ['A'], gst: { mode: 'exempt' }, milestones: [{ key: 'x', label: 'Half', shareRate: 5000 }] });
  expect(bad.status).toBe(422);
  const u = await api().post(`/api/v1/re/projects/${p.body._id}/units`).set(auth(o.token)).send({ block: 'A', fromFloor: 1, toFloor: 2, perFloor: 2, type: '2BHK', carpetSqft: 900, superSqft: 1200, ratePerSqftMinor: 500_000, floorRiseMinor: 5_000 });
  expect(u.status).toBe(201);
  expect(u.body.created).toBe(4);
  const units = (await api().get(`/api/v1/re/units?projectId=${p.body._id}`).set(auth(o.token))).body.items as { _id: string; number: string; basePriceMinor: number; status: string }[];
  return { o, project: p.body, units };
}

describe('real estate: leads, holds, bookings, demands and receipts', () => {
  it('runs a lead to a booking with demand notes and receipts in the ledger', async () => {
    const { o, units } = await setup();
    const unit = units.find((x) => x.number === '101')!;
    expect(unit.basePriceMinor).toBe(1200 * 505_000); // ₹5,050/sq ft on floor 1

    const cp = await api().post('/api/v1/re/partners').set(auth(o.token)).send({ name: 'Senthil Kumar', firm: 'Kovai Realty', rate: 100, branchId: o.branchId });
    expect(cp.status).toBe(201);
    const lead = await api().post('/api/v1/re/leads').set(auth(o.token)).send({ branchId: o.branchId, name: 'Ramesh Babu', phone: '9842012345', source: 'channel_partner', channelPartnerId: cp.body._id });
    expect(lead.status).toBe(201);
    const visit = await api().post(`/api/v1/re/leads/${lead.body._id}/visits`).set(auth(o.token)).send({ scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(visit.body.stage).toBe('visit_scheduled');
    const done = await api().post(`/api/v1/re/leads/${lead.body._id}/visits/${visit.body.visits[0]._id}`).set(auth(o.token)).send({ status: 'done', feedback: 'Liked east-facing 2BHK' });
    expect(done.body.stage).toBe('visited');
    expect((await api().post(`/api/v1/re/leads/${lead.body._id}/stage`).set(auth(o.token)).send({ stage: 'lost' })).status).toBe(422);

    // hold for the lead: nobody else can book it
    const hold = await api().post(`/api/v1/re/units/${unit._id}/hold`).set(auth(o.token)).send({ hours: 24, leadId: lead.body._id, name: 'Ramesh Babu' });
    expect(hold.status).toBe(200);
    const stolen = await api().post('/api/v1/re/bookings').set(auth(o.token)).send({ unitId: unit._id, customer: { name: 'Someone Else', phone: '9000011111' }, bookingAmountMinor: 10_000_000 });
    expect(stolen.status).toBe(409);

    const value = unit.basePriceMinor - 10_000_000;
    const key = `bkg-${Date.now()}`;
    const body = { unitId: unit._id, leadId: lead.body._id, customer: { name: 'Ramesh Babu', phone: '9842012345' }, discountMinor: 10_000_000, bookingAmountMinor: 50_000_000, payments: [{ method: 'bank', amountMinor: 20_000_000, reference: 'CHQ 001122' }] };
    const preview = await api().post('/api/v1/re/bookings').set(auth(o.token)).send({ ...body, preview: true });
    expect(preview.status).toBe(200);
    expect(preview.body.totalMinor).toBe(52_500_000); // GST over the booking amount at the project's rate
    expect(preview.body.schedule.reduce((a: number, r: { amountMinor: number }) => a + r.amountMinor, 0)).toBe(value);
    const b = await api().post('/api/v1/re/bookings').set(auth(o.token)).set('idempotency-key', key).send(body);
    expect(b.status).toBe(201);
    expect(b.body.number).toMatch(/^BKG\//);
    expect(b.body.agreementValueMinor).toBe(value);
    expect(b.body.schedule).toHaveLength(5);
    expect(b.body.commissions[0]).toMatchObject({ party: 'channel_partner', amountMinor: Math.round(value / 100) });
    const retry = await api().post('/api/v1/re/bookings').set(auth(o.token)).set('idempotency-key', key).send(body);
    expect(retry.status).toBe(200);
    expect(retry.body._id).toBe(b.body._id);
    const leadAfter = (await api().get('/api/v1/re/leads').set(auth(o.token))).body.items.find((l: { _id: string }) => l._id === lead.body._id);
    expect(leadAfter.stage).toBe('booked');

    let d = (await api().get(`/api/v1/re/bookings/${b.body._id}`).set(auth(o.token))).body;
    expect(d.unit.status).toBe('booked');
    expect(d.schedule[0].demand).toMatchObject({ totalMinor: 52_500_000, paidMinor: 20_000_000, balanceMinor: 32_500_000 });
    const customer = (await api().get(`/api/v1/customers/${b.body.customerId}`).set(auth(o.token))).body.customer;
    expect(customer.balanceMinor).toBe(32_500_000);

    // receipts are CRM receipts allocated to the demand, idempotent, never above the demand
    const s0 = d.schedule[0]._id;
    expect((await api().post(`/api/v1/re/bookings/${b.body._id}/receipts`).set(auth(o.token)).send({ scheduleId: s0, amountMinor: 40_000_000, method: 'bank' })).status).toBe(422);
    const rkey = `rct-${Date.now()}`;
    const rc = await api().post(`/api/v1/re/bookings/${b.body._id}/receipts`).set(auth(o.token)).set('idempotency-key', rkey).send({ scheduleId: s0, amountMinor: 32_500_000, method: 'bank', reference: 'NEFT 7788' });
    expect(rc.status).toBe(201);
    expect(rc.body.number).toMatch(/^RCT\//);
    const rc2 = await api().post(`/api/v1/re/bookings/${b.body._id}/receipts`).set(auth(o.token)).set('idempotency-key', rkey).send({ scheduleId: s0, amountMinor: 32_500_000, method: 'bank' });
    expect(rc2.status).toBe(200);
    expect(rc2.body._id).toBe(rc.body._id);

    // a receipt needs a demand first; then the agreement milestone is demanded and part-collected
    const s1 = d.schedule[1]._id;
    expect((await api().post(`/api/v1/re/bookings/${b.body._id}/receipts`).set(auth(o.token)).send({ scheduleId: s1, amountMinor: 100, method: 'cash' })).status).toBe(409);
    const dn = await api().post(`/api/v1/re/bookings/${b.body._id}/demands`).set(auth(o.token)).set('idempotency-key', `dn-${Date.now()}`).send({ scheduleId: s1, dueDays: 15 });
    expect(dn.status).toBe(201);
    expect(dn.body.status).toBe('unpaid');
    expect(dn.body.taxMinor).toBe(Math.round(d.schedule[1].amountMinor * 0.05));
    expect((await api().post(`/api/v1/re/bookings/${b.body._id}/demands`).set(auth(o.token)).send({ scheduleId: s1 })).status).toBe(409);

    // agreement registered: the unit is sold
    const sold = await api().post(`/api/v1/re/bookings/${b.body._id}/agreement`).set(auth(o.token)).send({ date: '2026-12-10' });
    expect(sold.status).toBe(200);
    expect(sold.body.status).toBe('sold');
    d = (await api().get(`/api/v1/re/bookings/${b.body._id}`).set(auth(o.token))).body;
    expect(d.unit.status).toBe('sold');
    expect(d.collections.reduce((a: number, c: { amountMinor: number }) => a + c.amountMinor, 0)).toBe(52_500_000);
    expect((await api().post(`/api/v1/re/bookings/${b.body._id}/cancel`).set(auth(o.token)).send({ reason: 'Changed mind' })).status).toBe(409);

    const rep = await api().get('/api/v1/re/reports/collections').set(auth(o.token));
    expect(rep.body.collectedMinor).toBe(52_500_000);
    expect(rep.body.ageing.notDue).toBe(dn.body.totalMinor);
    const com = await api().get('/api/v1/re/commissions').set(auth(o.token));
    expect(com.body.byParty[0].amountMinor).toBe(Math.round(value / 100));
    expect(await tb(o.token)).toBe(true);
  });

  it('prevents double booking under concurrency and cancels cleanly', async () => {
    const { o, units } = await setup();
    const unit = units.find((x) => x.number === '201')!;
    const book = (phone: string) => api().post('/api/v1/re/bookings').set(auth(o.token)).send({ unitId: unit._id, customer: { name: `Buyer ${phone}`, phone }, bookingAmountMinor: 10_000_000, payments: [{ method: 'upi', amountMinor: 10_500_000 }] });
    const results = await Promise.all([book('9000000101'), book('9000000102'), book('9000000103')]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).length).toBe(2);
    const winner = results.find((r) => r.status === 201)!.body;
    const list = await api().get('/api/v1/re/bookings').set(auth(o.token));
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].paidMinor).toBe(10_500_000);

    // raise one more (unpaid) demand, then cancel: unpaid demand voided, paid one credited back
    const d = (await api().get(`/api/v1/re/bookings/${winner._id}`).set(auth(o.token))).body;
    await api().post(`/api/v1/re/bookings/${winner._id}/demands`).set(auth(o.token)).send({ scheduleId: d.schedule[1]._id });
    const sales = await userWith(o.token, 'sales_executive');
    expect((await api().post(`/api/v1/re/bookings/${winner._id}/cancel`).set(auth(sales)).send({ reason: 'Loan not sanctioned' })).status).toBe(403);
    const c = await api().post(`/api/v1/re/bookings/${winner._id}/cancel`).set(auth(o.token)).send({ reason: 'Loan not sanctioned', refundMethod: 'bank' });
    expect(c.status).toBe(200);
    expect(c.body.demands.map((x: { action: string }) => x.action).sort()).toEqual(['credit_note', 'voided']);
    const after = (await api().get(`/api/v1/re/bookings/${winner._id}`).set(auth(o.token))).body;
    expect(after.booking.status).toBe('cancelled');
    expect(after.unit.status).toBe('available');
    expect(after.booking.commissions.every((x: { status: string }) => x.status === 'reversed')).toBe(true);
    const cust = (await api().get(`/api/v1/customers/${winner.customerId}`).set(auth(o.token))).body.customer;
    expect(cust.balanceMinor).toBe(0);
    // the freed unit can be booked again
    expect((await book('9000000104')).status).toBe(201);
    expect(await tb(o.token)).toBe(true);
  });

  it('enforces permissions, unit state rules and tenant isolation', async () => {
    const { o, units } = await setup();
    const unit = units[0]!;
    const blocked = await api().post(`/api/v1/re/units/${unit._id}/block`).set(auth(o.token)).send({ reason: 'Landowner share' });
    expect(blocked.body.status).toBe('blocked');
    expect((await api().post(`/api/v1/re/units/${unit._id}/hold`).set(auth(o.token)).send({ name: 'X Y' })).status).toBe(409);
    expect((await api().post('/api/v1/re/bookings').set(auth(o.token)).send({ unitId: unit._id, customer: { name: 'Blocked Buyer', phone: '9000000201' }, bookingAmountMinor: 100_000 })).status).toBe(409);
    expect((await api().post(`/api/v1/re/units/${unit._id}/release`).set(auth(o.token))).status).toBe(409);

    const cashier = await userWith(o.token, 'cashier');
    expect((await api().get('/api/v1/re/units').set(auth(cashier))).status).toBe(403);
    const sales = await userWith(o.token, 'sales_executive');
    expect((await api().get('/api/v1/re/leads').set(auth(sales))).status).toBe(200);
    expect((await api().get('/api/v1/re/commissions').set(auth(sales))).status).toBe(403);

    const other = await businessOrg();
    expect((await api().get(`/api/v1/re/units?projectId=${unit._id}`).set(auth(other.token))).body.items).toHaveLength(0);
    expect((await api().get('/api/v1/re/projects').set(auth(other.token))).body.items).toHaveLength(0);
    expect((await api().post(`/api/v1/re/units/${units[1]!._id}/hold`).set(auth(other.token)).send({ name: 'Intruder' })).status).toBe(409);
    expect((await api().get(`/api/v1/re/units`).set(auth(o.token))).body.items.find((x: { _id: string }) => x._id === units[1]!._id).status).toBe('available');
  });
});
