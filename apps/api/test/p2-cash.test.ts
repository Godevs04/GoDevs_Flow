/** Cash paid to suppliers and for expenses leaves the drawer once, and only the drawer it came from. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Org = Awaited<ReturnType<typeof businessOrg>>;
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}, h: Record<string, string> = {}) => api().post(V + p).set(auth(t)).set(h).send(b);
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const get = async (t: string, p: string): Promise<Json> => { const x = await api().get(V + p).set(auth(t)); expect(x.status, JSON.stringify(x.body)).toBe(200); return x.body; };
const open = (t: string, branchId: string) => made(post(t, '/registers/open', { branchId, register: 'Counter 1', openingFloatMinor: 100_000 }));
const expected = async (t: string, id: string) => (await get(t, `/registers/${id}`)).expectedCashMinor as number;
const line = (d: Json, key: string) => d.breakdown.find((x: Json) => x.key === key)?.amountMinor ?? 0;
const account = async (o: Org, code: string) => (await get(o.token, '/accounts')).items.find((a: Json) => a.code === code)?.balanceMinor ?? 0;
const today = () => new Date().toLocaleDateString('en-CA');
const balanced = (o: Org) => runWithTenant({ organizationId: o.orgId }, async () => {
  const s = await db().journalLine.aggregate({ _sum: { debitMinor: true, creditMinor: true } });
  expect(s._sum.debitMinor).toEqual(s._sum.creditMinor);
});
async function staff(o: Org, key: string) {
  const email = `s-${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: key, email, password: PASSWORD, roleIds: [await roleId(o.token, key)], branchAccess: { all: true, branchIds: [] } }));
  return login(email);
}
/** A business that owes a supplier ₹1,000. */
async function owing() {
  const o = await businessOrg();
  const sup = await made(post(o.token, '/suppliers', { name: 'Kovai Traders', phone: '9842200000' }));
  const p = await product(o.token, { name: 'Rice', salePriceMinor: 6_000 });
  let bill = 0;
  const buy = (extra: object = {}) => post(o.token, '/purchases', { supplierId: sup.id, branchId: o.branchId, supplierInvoiceNo: `KT-${++bill}`, lines: [{ productId: p.id, qtyMilli: 20_000, unitPriceMinor: 5_000 }], ...extra });
  await made(buy());
  const pay = (body: object = {}, h = {}, t = o.token) => post(t, `/suppliers/${sup.id}/payments`, { amountMinor: 30_000, method: 'cash', branchId: o.branchId, ...body }, h);
  return { o, sup, buy, pay };
}

describe('cash paid to a supplier', () => {
  it('is cash out of the payer\'s open drawer, once, however often it is sent', async () => {
    const { o, pay } = await owing();
    const s = await open(o.token, o.branchId);
    const cash = await account(o, '1000');
    const key = { 'idempotency-key': 'pay-1' };
    const first = await made(pay({}, key));
    expect(first.fromDrawer).toBe(true);
    await made(pay({}, key));
    const d = await get(o.token, `/registers/${s.id}`);
    expect(d.expectedCashMinor).toBe(70_000);
    expect(line(d, 'supplier_payment')).toBe(-30_000);
    expect(d.shift.cashMovements).toHaveLength(1);
    expect(await account(o, '1000')).toBe(cash - 30_000);
    // A bank transfer never touches the drawer.
    expect((await made(pay({ method: 'bank' }))).fromDrawer).toBe(false);
    expect(await expected(o.token, s.id)).toBe(70_000);
    await balanced(o);
  });

  it('changes only the books when no drawer is open, or when the person says it came from elsewhere', async () => {
    const { o, pay } = await owing();
    expect((await made(pay())).fromDrawer).toBe(false);
    expect((await pay({ fromDrawer: true })).body.error.details).toMatchObject({ needsShift: true });
    const s = await open(o.token, o.branchId);
    const cash = await account(o, '1000');
    expect((await made(pay({ fromDrawer: false }))).fromDrawer).toBe(false);
    expect(await expected(o.token, s.id)).toBe(100_000);
    expect(await account(o, '1000')).toBe(cash - 30_000);
  });

  it('never leaves another person\'s drawer or one of another branch', async () => {
    const { o, pay } = await owing();
    const s = await open(await staff(o, 'cashier'), o.branchId);
    const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2' }));
    const s2 = await open(o.token, b2.id);
    expect((await made(pay())).fromDrawer).toBe(false);
    expect(await expected(o.token, s.id)).toBe(100_000);
    expect(await expected(o.token, s2.id)).toBe(100_000);
  });

  it('at the time of delivery leaves the drawer too, and comes back when the receipt is cancelled', async () => {
    const { o, buy } = await owing();
    const s = await open(o.token, o.branchId);
    const r = await made(buy({ paid: { amountMinor: 40_000, method: 'cash' } }));
    expect(await expected(o.token, s.id)).toBe(60_000);
    await made(post(o.token, `/purchases/${r.id}/void`, { reason: 'Entered twice' }));
    expect(await expected(o.token, s.id)).toBe(100_000);
    await balanced(o);
  });

  it('comes back when the payment is cancelled: to its drawer, or to the open one once that was counted', async () => {
    const { o, sup, pay } = await owing();
    const s = await open(o.token, o.branchId);
    const cancel = (id: string) => made(post(o.token, `/suppliers/${sup.id}/payments/${id}/void`, { reason: 'Entered by mistake' }));
    const idOf = async () => (await runWithTenant({ organizationId: o.orgId }, () => db().supplierPayment.findFirstOrThrow({ orderBy: { id: 'desc' } }))).id;
    await made(pay());
    await cancel(await idOf());
    expect(await expected(o.token, s.id)).toBe(100_000);
    await made(pay());
    const late = await idOf();
    await made(post(o.token, `/registers/${s.id}/close`, { countedCashMinor: 70_000 }));
    const s2 = await open(o.token, o.branchId);
    await cancel(late);
    expect(await expected(o.token, s.id)).toBe(70_000);
    expect(await expected(o.token, s2.id)).toBe(130_000);
    await balanced(o);
  });
});

describe('the same money', () => {
  const expense = async (o: Org) => {
    const accountId = (await get(o.token, '/expenses/categories')).items[0].id;
    return (extra: object = {}) => post(o.token, '/expenses', { date: today(), accountId, amountMinor: 20_000, method: 'cash', branchId: o.branchId, ...extra });
  };
  it('written as cash out first is matched to the expense and does not leave twice', async () => {
    const o = await businessOrg();
    const s = await open(o.token, o.branchId);
    const spend = await expense(o);
    await made(post(o.token, `/registers/${s.id}/cash`, { kind: 'out', amountMinor: 20_000, reason: 'Tea and snacks' }));
    const asked = await spend();
    expect(asked.status).toBe(409);
    const match = asked.body.error.details.cashMatch;
    expect(match).toMatchObject({ amountMinor: 20_000, reason: 'Tea and snacks' });
    expect((await get(o.token, '/expenses')).items).toHaveLength(0);
    expect((await made(spend({ cashMovementId: match.id }))).fromDrawer).toBe(true);
    const d = await get(o.token, `/registers/${s.id}`);
    expect(d.expectedCashMinor).toBe(80_000);
    expect(line(d, 'expense')).toBe(-20_000);
    expect(line(d, 'cash_out')).toBe(0);
    // It is used up, so it cannot stand for a second expense.
    expect((await spend({ cashMovementId: match.id })).status).toBe(409);
    await made(spend());
    expect(await expected(o.token, s.id)).toBe(60_000);
  });

  it('is asked about for a supplier too, and other money of the same amount is let through', async () => {
    const { o, pay } = await owing();
    const s = await open(o.token, o.branchId);
    await made(post(o.token, `/registers/${s.id}/cash`, { kind: 'out', amountMinor: 30_000, reason: 'To the bank' }));
    expect((await pay()).body.error.details.cashMatch.reason).toBe('To the bank');
    await made(pay({ separateCash: true }));
    expect(await expected(o.token, s.id)).toBe(40_000);
  });

  it('entered as cash out after the payment is asked about', async () => {
    const { o, pay } = await owing();
    const s = await open(o.token, o.branchId);
    await made(pay());
    const out = (extra: object = {}) => post(o.token, `/registers/${s.id}/cash`, { kind: 'out', amountMinor: 30_000, reason: 'Kovai Traders', ...extra });
    const asked = await out();
    expect(asked.status).toBe(409);
    expect(asked.body.error.details.paidMatch).toBeTruthy();
    expect(await expected(o.token, s.id)).toBe(70_000);
    await made(out({ separateCash: true }));
    expect(await expected(o.token, s.id)).toBe(40_000);
  });
});
