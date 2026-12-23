/** Advances, deposits and expenses in cash belong to the drawer they went into or came out of, and to their job or booking. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Org = Awaited<ReturnType<typeof businessOrg>>;
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}, h: Record<string, string> = {}) => api().post(V + p).set(auth(t)).set(h).send(b);
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const get = async (t: string, p: string): Promise<Json> => { const x = await api().get(V + p).set(auth(t)); expect(x.status, JSON.stringify(x.body)).toBe(200); return x.body; };
const open = (t: string, branchId: string, register = 'Counter 1') => made(post(t, '/registers/open', { branchId, register, openingFloatMinor: 50_000 }));
const line = (d: Json, key: string) => d.breakdown.find((x: Json) => x.key === key)?.amountMinor ?? 0;
const inTenant = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const accountBalance = async (o: Org, code: string) => (await get(o.token, '/accounts')).items.find((a: Json) => a.code === code)?.balanceMinor ?? 0;
async function staff(o: Org, key: string, access: { all: boolean; branchIds: string[] } = { all: true, branchIds: [] }) {
  const email = `s-${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: key, email, password: PASSWORD, roleIds: [await roleId(o.token, key)], branchAccess: access }));
  return login(email);
}
const job = async (o: Org, extra: object = {}) => {
  const c = await made(post(o.token, '/customers', { name: 'Senthil' }));
  return made(post(o.token, '/jobs', { branchId: o.branchId, customerId: c.id, asset: { kind: 'Phone', brand: 'Acme', model: 'A1' }, complaint: 'Screen broken', ...extra }));
};
async function hotel(o: Org) {
  const type = await made(post(o.token, '/hotel/room-types', { branchId: o.branchId, name: 'Deluxe', code: 'DLX', rateMinor: 250_000, maxOccupancy: 2, taxRate: 500 }));
  await made(post(o.token, '/hotel/rooms', { branchId: o.branchId, number: '101', roomTypeId: type.id }));
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return made(post(o.token, '/hotel/reservations', { branchId: o.branchId, roomTypeId: type.id, checkIn: day(1), checkOut: day(2), adults: 1, customer: { name: 'Meena', phone: '9842211002' } }));
}

describe('cash job advances', () => {
  it('go into the open drawer, linked to the customer and the job, and are not sales', async () => {
    const o = await businessOrg();
    const s = await open(o.token, o.branchId);
    const j = await job(o, { advanceMinor: 20_000, advanceMethod: 'cash' });
    await made(post(o.token, `/jobs/${j.id}/advances`, { amountMinor: 5_000, method: 'cash' }, { 'idempotency-key': 'a2' }));
    await made(post(o.token, `/jobs/${j.id}/advances`, { amountMinor: 5_000, method: 'cash' }, { 'idempotency-key': 'a2' }));
    await made(post(o.token, `/jobs/${j.id}/advances`, { amountMinor: 7_000, method: 'upi' }));
    const d = await get(o.token, `/registers/${s.id}`);
    expect(line(d, 'job_advance')).toBe(25_000);
    expect(line(d, 'cash_sales')).toBe(0);
    expect(d.expectedCashMinor).toBe(75_000);
    expect(d.breakdown.reduce((a: number, x: Json) => a + x.amountMinor, 0)).toBe(d.expectedCashMinor);
    expect(d.shift.cashMovements).toHaveLength(2);
    expect(d.shift.cashMovements[0]).toMatchObject({ kind: 'in', source: 'job_advance', refNumber: j.number, refId: j.id, customerId: j.customerId });
    expect(await accountBalance(o, '4000')).toBe(0);
    expect((await get(o.token, `/customers/${j.customerId}`)).customer.balanceMinor).toBe(-32_000);
  });

  it('are kept without a drawer when no shift is open, and never enter another person\'s or branch\'s drawer', async () => {
    const o = await businessOrg();
    const cashier = await staff(o, 'cashier');
    const s = await open(cashier, o.branchId);
    const j = await job(o, { advanceMinor: 20_000, advanceMethod: 'cash' });
    expect(j.advanceMinor).toBe(20_000);
    expect((await get(o.token, `/registers/${s.id}`)).expectedCashMinor).toBe(50_000);
    const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2' }));
    const s2 = await open(o.token, b2.id);
    await made(post(o.token, `/jobs/${j.id}/advances`, { amountMinor: 5_000, method: 'cash' }));
    expect((await get(o.token, `/registers/${s2.id}`)).expectedCashMinor).toBe(50_000);
  });

  it('are refunded in cash only from an open drawer, and nothing is written when refused', async () => {
    const o = await businessOrg();
    const j = await job(o, { advanceMinor: 20_000, advanceMethod: 'cash' });
    const refused = await post(o.token, `/jobs/${j.id}/status`, { status: 'cancelled', note: 'Changed mind', advance: 'cash' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.needsShift).toBe(true);
    expect((await get(o.token, `/jobs/${j.id}`)).job.status).toBe('open');
    const s = await open(o.token, o.branchId);
    await made(post(o.token, `/jobs/${j.id}/status`, { status: 'cancelled', note: 'Changed mind', advance: 'cash' }));
    const d = await get(o.token, `/registers/${s.id}`);
    expect(line(d, 'advance_refund')).toBe(-20_000);
    expect(d.expectedCashMinor).toBe(30_000);
    expect(d.shift.cashMovements[0]).toMatchObject({ kind: 'out', source: 'advance_refund', refNumber: j.number });
    expect((await get(o.token, `/customers/${j.customerId}`)).customer.balanceMinor).toBe(0);
  });

  it('is counted once: billing the job later adds only the cash collected then', async () => {
    const o = await businessOrg();
    const s = await open(o.token, o.branchId);
    const j = await job(o, { advanceMinor: 20_000, advanceMethod: 'cash', labour: [{ name: 'Repair', hoursMilli: 1000, unitPriceMinor: 50_000 }] });
    for (const status of ['in_progress', 'ready']) await made(post(o.token, `/jobs/${j.id}/status`, { status }));
    const pv = await made(post(o.token, `/jobs/${j.id}/deliver`, { preview: true }));
    await made(post(o.token, `/jobs/${j.id}/deliver`, { payments: [{ method: 'cash', amountMinor: pv.dueMinor }] }));
    const d = await get(o.token, `/registers/${s.id}`);
    expect(line(d, 'cash_sales')).toBe(pv.dueMinor);
    expect(d.expectedCashMinor).toBe(50_000 + 20_000 + pv.dueMinor);
  });
});

describe('cash hotel deposits', () => {
  it('go into the drawer, linked to the guest and booking, and come out of it when refunded', async () => {
    const o = await businessOrg();
    const r = await hotel(o);
    const s = await open(o.token, o.branchId);
    await made(post(o.token, `/hotel/reservations/${r.id}/deposits`, { amountMinor: 100_000, method: 'cash' }));
    let d = await get(o.token, `/registers/${s.id}`);
    expect(line(d, 'hotel_deposit')).toBe(100_000);
    expect(d.shift.cashMovements[0]).toMatchObject({ source: 'hotel_deposit', refId: r.id, refNumber: r.number, customerId: r.customerId });
    expect(await accountBalance(o, '4000')).toBe(0);
    await made(post(o.token, `/hotel/reservations/${r.id}/cancel`, { reason: 'Trip cancelled', outcome: 'cancelled', chargeMinor: 0, excessDeposit: 'cash' }));
    d = await get(o.token, `/registers/${s.id}`);
    expect(line(d, 'deposit_refund')).toBe(-100_000);
    expect(d.expectedCashMinor).toBe(50_000);
  });

  it('cannot be refunded in cash without a drawer', async () => {
    const o = await businessOrg();
    const r = await hotel(o);
    await made(post(o.token, `/hotel/reservations/${r.id}/deposits`, { amountMinor: 100_000, method: 'cash' }));
    const no = await post(o.token, `/hotel/reservations/${r.id}/cancel`, { reason: 'Trip cancelled', outcome: 'cancelled', chargeMinor: 0, excessDeposit: 'cash' });
    expect(no.status).toBe(409);
    expect(no.body.error.details.needsShift).toBe(true);
    await made(post(o.token, `/hotel/reservations/${r.id}/cancel`, { reason: 'Trip cancelled', outcome: 'cancelled', chargeMinor: 0, excessDeposit: 'upi' }));
  });
});

describe('cash expenses', () => {
  const spend = async (o: Org, t: string, extra: object = {}) => {
    const { items } = await get(o.token, '/expenses/categories');
    return post(t, '/expenses', { date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), accountId: items[0].id, amountMinor: 3_000, method: 'cash', branchId: o.branchId, ...extra });
  };
  it('come out of the open drawer once, and go back when the expense is cancelled', async () => {
    const o = await businessOrg();
    const s = await open(o.token, o.branchId);
    const e = await made(await spend(o, o.token) as never);
    await made(await spend(o, o.token, { method: 'upi' }) as never);
    await made(await spend(o, o.token, { fromDrawer: false }) as never);
    let d = await get(o.token, `/registers/${s.id}`);
    expect(line(d, 'expense')).toBe(-3_000);
    expect(d.expectedCashMinor).toBe(47_000);
    await made(post(o.token, `/expenses/${e.id}/void`));
    d = await get(o.token, `/registers/${s.id}`);
    expect(d.expectedCashMinor).toBe(50_000);
    expect(d.shift.cashMovements).toHaveLength(2); // nothing is removed
  });
  it('are refused as drawer cash when no shift is open, and otherwise belong to no drawer', async () => {
    const o = await businessOrg();
    expect((await spend(o, o.token, { fromDrawer: true })).status).toBe(409);
    expect((await spend(o, o.token)).status).toBe(201);
  });
});

describe('closing and correcting a shift', () => {
  it('needs a reason for a difference, and keeps the count as it was closed', async () => {
    const o = await businessOrg();
    const s = await open(o.token, o.branchId);
    const no = await post(o.token, `/registers/${s.id}/close`, { countedCashMinor: 49_000 });
    expect(no.status).toBe(422);
    expect(no.body.error.details).toMatchObject({ fields: { note: expect.any(String) }, expectedCashMinor: 50_000, differenceMinor: -1_000 });
    await made(post(o.token, `/registers/${s.id}/close`, { countedCashMinor: 49_000, note: 'Coin roll missing' }));
    const d = await get(o.token, `/registers/${s.id}`);
    expect(d.shift).toMatchObject({ status: 'closed', expectedCashMinor: 50_000, countedCashMinor: 49_000, differenceMinor: -1_000 });
    expect(d.breakdown.reduce((a: number, x: Json) => a + x.amountMinor, 0)).toBe(50_000);
  });

  it('is corrected by a manager with a reason, never by the cashier, and the first count stays', async () => {
    const o = await businessOrg();
    const cashier = await staff(o, 'cashier');
    const s = await open(cashier, o.branchId);
    expect((await post(o.token, `/registers/${s.id}/corrections`, { countedCashMinor: 1, reason: 'Still open' })).status).toBe(409);
    await made(post(cashier, `/registers/${s.id}/close`, { countedCashMinor: 40_000, note: 'Short' }));
    expect((await post(cashier, `/registers/${s.id}/corrections`, { countedCashMinor: 50_000, reason: 'Found it' })).status).toBe(403);
    expect((await post(o.token, `/registers/${s.id}/corrections`, { countedCashMinor: 50_000 })).status).toBe(422);
    await made(post(o.token, `/registers/${s.id}/corrections`, { countedCashMinor: 50_000, reason: 'Second bundle found under the tray' }));
    const d = await get(o.token, `/registers/${s.id}`);
    expect(d.shift).toMatchObject({ countedCashMinor: 40_000, differenceMinor: -10_000, finalCountedCashMinor: 50_000, finalDifferenceMinor: 0 });
    expect(d.shift.corrections[0]).toMatchObject({ countedCashMinor: 50_000, previousCountedCashMinor: 40_000, reason: 'Second bundle found under the tray' });
    const { items } = await get(o.token, '/audit-logs?limit=50');
    expect(items.some((a: Json) => a.action === 'register.corrected')).toBe(true);
    const rep = await get(o.token, '/reports/cashiers');
    expect(rep.rows.every((r: Json) => !r.cashDiff)).toBe(true);
    await expect(inTenant(o, () => db().registerShiftCorrection.deleteMany({}))).rejects.toThrow();
  });

  it('lets a cashier move cash only in their own drawer, once per request', async () => {
    const o = await businessOrg();
    const a = await staff(o, 'cashier');
    const b = await staff(o, 'cashier');
    const s = await open(a, o.branchId);
    const out = { kind: 'out', amountMinor: 1_000, reason: 'Milk and tea' };
    expect((await post(b, `/registers/${s.id}/cash`, out)).status).toBe(403);
    await made(post(a, `/registers/${s.id}/cash`, out, { 'idempotency-key': 'k1' }));
    await made(post(a, `/registers/${s.id}/cash`, out, { 'idempotency-key': 'k1' }));
    expect((await get(a, `/registers/${s.id}`)).expectedCashMinor).toBe(49_000);
    await made(post(o.token, `/registers/${s.id}/cash`, out)); // a manager may
  });

  it('is invisible to another business and to another branch', async () => {
    const [o, x] = [await businessOrg(), await businessOrg()];
    const s = await open(o.token, o.branchId);
    const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2' }));
    const other = await staff(o, 'branch_manager', { all: false, branchIds: [b2.id] });
    for (const t of [x.token, other]) {
      expect((await api().get(`${V}/registers/${s.id}`).set(auth(t))).status).toBe(404);
      expect((await post(t, `/registers/${s.id}/corrections`, { countedCashMinor: 0, reason: 'Not mine' })).status).toBe(404);
      expect((await get(t, '/registers')).items).toHaveLength(0);
    }
  });

  it('never loses an advance taken while the shift is closing', async () => {
    const o = await businessOrg();
    for (let i = 0; i < 4; i++) {
      const s = await open(o.token, o.branchId);
      const j = await job(o);
      const [, closed] = await Promise.all([post(o.token, `/jobs/${j.id}/advances`, { amountMinor: 500, method: 'cash' }), post(o.token, `/registers/${s.id}/close`, { countedCashMinor: 50_000, note: 'Race' })]);
      expect(closed.status).toBeLessThan(300);
      const d = await get(o.token, `/registers/${s.id}`);
      expect(d.shift.expectedCashMinor).toBe(50_000 + d.shift.cashMovements.reduce((a: number, m: Json) => a + m.amountMinor, 0));
    }
  });
});
