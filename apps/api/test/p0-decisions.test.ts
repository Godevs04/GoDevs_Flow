/**
 * The owner's decisions of 23 December 2026: cash refunds need an open shift, GST on expenses is not claimed,
 * no cancelling after the GST month, old dues collected in cash count in the drawer, and only the owner cancels
 * receipts and supplier payments. The drawer is always checked against the cash account.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, path: string, body: object = {}, headers: Record<string, string> = {}) => api().post(V + path).set(auth(t)).set(headers).send(body);
const get = async (t: string, path: string): Promise<Json> => (await api().get(V + path).set(auth(t)).expect(200)).body;
async function made(r: PromiseLike<{ status: number; body: Json }>): Promise<Json> {
  const x = await r;
  if (x.status >= 300) throw new Error(`${x.status} ${JSON.stringify(x.body)}`);
  return x.body;
}
const inOrg = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const cash = (minor: number) => [{ method: 'cash', amountMinor: minor }];
async function item(o: Org) {
  const p = await product(o.token, { name: `Item ${randomUUID().slice(0, 6)}`, salePriceMinor: 10_000, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 5_000 }]);
  return p;
}
const sell = (o: Org, t: string, productId: string, extra: object) => post(t, '/sales', { branchId: o.branchId, lines: [{ productId, qtyMilli: 1000 }], ...extra });
const giveBack = (t: string, id: string, refundMethod: string, headers = {}) => post(t, `/sales/${id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod, reason: 'Customer returned it' }, headers);
const customer = (o: Org) => made(post(o.token, '/customers', { name: `Customer ${randomUUID().slice(0, 6)}`, phone: `98${Math.floor(1e7 + Math.random() * 8.9e7)}`, creditLimitMinor: 1_000_000 }));
const openShift = (t: string, branchId: string, register = 'Counter 1') => made(post(t, '/registers/open', { branchId, register, openingFloatMinor: 50_000 }));
const drawer = async (o: Org, id: string) => (await get(o.token, `/registers/${id}`)).expectedCashMinor as number;
const close = (t: string, id: string, countedCashMinor: number) => made(post(t, `/registers/${id}/close`, { countedCashMinor, note: 'Counted' }));
const ledger = (o: Org, code: string) => inOrg(o, async () => {
  const s = await db().journalLine.aggregate({ where: { accountCode: code }, _sum: { debitMinor: true, creditMinor: true } });
  return Number(s._sum.debitMinor ?? 0) - Number(s._sum.creditMinor ?? 0);
});
async function staff(o: Org, role: string, branchIds?: string[]) {
  const email = `${role}-${randomUUID().slice(0, 6)}@example.test`;
  await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: branchIds ? { all: false, branchIds } : { all: true, branchIds: [] } }));
  return login(email);
}

describe('decision 1: cash refunds need an open shift', () => {
  it('refuses a cash refund without one, changes nothing, and allows it once a shift is open', async () => {
    const o = await businessOrg();
    const p = await item(o);
    const inv = await made(sell(o, o.token, p.id, { payments: cash(10_000) }));
    const before = await ledger(o, '1000');
    const headers = { 'idempotency-key': randomUUID() };
    const no = await giveBack(o.token, inv.id, 'cash', headers);
    expect(no.status).toBe(409);
    expect(no.body.error.message).toMatch(/open your cash shift/i);
    expect(await ledger(o, '1000')).toBe(before);
    expect((await get(o.token, `/sales/${inv.id}`)).invoice.lines[0].returnedQtyMilli).toBe(0);
    const s = await openShift(o.token, o.branchId);
    await made(giveBack(o.token, inv.id, 'cash', headers));
    expect(await drawer(o, s.id)).toBe(40_000);
    expect(await ledger(o, '1000')).toBe(before - 10_000);
  });

  it('does not count someone else\'s shift, or a shift at another branch', async () => {
    const o = await businessOrg();
    const p = await item(o);
    const inv = await made(sell(o, o.token, p.id, { payments: cash(10_000) }));
    await openShift(await staff(o, 'cashier'), o.branchId);
    expect((await giveBack(o.token, inv.id, 'cash')).status).toBe(409);
    const other = await made(post(o.token, '/branches', { name: 'Second', code: 'SEC' }));
    await openShift(o.token, other.id);
    expect((await giveBack(o.token, inv.id, 'cash')).status).toBe(409);
  });

  it('still refunds by UPI, and still takes back an unpaid bill, without a shift', async () => {
    const o = await businessOrg();
    const p = await item(o);
    const paid = await made(sell(o, o.token, p.id, { payments: cash(10_000) }));
    await made(giveBack(o.token, paid.id, 'upi'));
    const c = await customer(o);
    const credit = await made(sell(o, o.token, p.id, { customerId: c.id, payments: [] }));
    await made(giveBack(o.token, credit.id, 'cash'));
  });

  it('applies to voiding a cash bill too, unless its own shift is still open', async () => {
    const o = await businessOrg();
    const p = await item(o);
    const s = await openShift(o.token, o.branchId);
    const first = await made(sell(o, o.token, p.id, { payments: cash(10_000) }));
    const second = await made(sell(o, o.token, p.id, { payments: cash(10_000) }));
    await made(post(o.token, `/sales/${first.id}/void`, { reason: 'Wrong item' }));
    expect(await drawer(o, s.id)).toBe(60_000);
    await close(o.token, s.id, 60_000);
    const no = await post(o.token, `/sales/${second.id}/void`, { reason: 'Wrong item' });
    expect(no.status).toBe(409);
    expect((await get(o.token, `/sales/${second.id}`)).invoice.status).toBe('paid');
  });
});

describe('decision 2: GST on expenses', () => {
  it('is shown on its own, never in the credit or the net payable, and says so in the export', async () => {
    const o = await businessOrg();
    const heads = await get(o.token, '/expenses/categories');
    const base = await get(o.token, '/financials/gst');
    await made(post(o.token, '/expenses', { date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), accountId: heads.items[0].id, amountMinor: 11_800, taxMinor: 1_800, method: 'cash' }));
    const g = await get(o.token, '/financials/gst');
    expect(g).toMatchObject({ expenseTaxMinor: 1_800, inputTaxMinor: base.inputTaxMinor, netPayableMinor: base.netPayableMinor, expenseTaxClaimed: false });
  });
});

describe('decision 3: after the GST month', () => {
  it('refuses the void at the Indian month boundary and accepts a return in its place', async () => {
    const o = await businessOrg();
    const p = await item(o);
    await openShift(o.token, o.branchId);
    const inv = await made(sell(o, o.token, p.id, { payments: cash(10_000) }));
    const ist = new Date(Date.now() + 330 * 60_000);
    const monthStart = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60_000;
    await inOrg(o, () => db().salesInvoice.update({ where: { id: inv.id }, data: { date: new Date(monthStart - 60_000) } }));
    const no = await post(o.token, `/sales/${inv.id}/void`, { reason: 'Mistake' });
    expect(no.status).toBe(409);
    expect(no.body.error.message).toMatch(/credit note/i);
    await inOrg(o, () => db().salesInvoice.update({ where: { id: inv.id }, data: { date: new Date(monthStart) } }));
    await made(post(o.token, `/sales/${inv.id}/void`, { reason: 'Mistake' }));
  });
});

describe('decision 4: old dues collected in cash', () => {
  const owing = async (o: Org) => {
    const p = await item(o);
    const c = await customer(o);
    const inv = await made(sell(o, o.token, p.id, { customerId: c.id, payments: [] }));
    return { c, inv };
  };
  const collect = (t: string, id: string, extra: object = {}, headers = {}) => post(t, `/customers/${id}/receipts`, { amountMinor: 10_000, method: 'cash', ...extra }, headers);

  it('go into the open drawer and the closing count, in step with the cash account', async () => {
    const o = await businessOrg();
    const { c } = await owing(o);
    const s = await openShift(o.token, o.branchId);
    const before = await ledger(o, '1000');
    const headers = { 'idempotency-key': randomUUID() };
    const rc = await made(collect(o.token, c.id, { branchId: o.branchId }, headers));
    await made(collect(o.token, c.id, { branchId: o.branchId }, headers)); // a retry adds nothing
    expect(await drawer(o, s.id)).toBe(60_000);
    expect((await ledger(o, '1000')) - before).toBe(10_000);
    const d = await get(o.token, `/registers/${s.id}`);
    expect(d.shift.cashMovements).toHaveLength(1);
    expect(d.shift.cashMovements[0]).toMatchObject({ kind: 'in', amountMinor: 10_000 });
    expect(d.shift.cashMovements[0].reason).toContain(rc.number);
    expect(await close(o.token, s.id, 60_000)).toMatchObject({ expectedCashMinor: 60_000, differenceMinor: 0 });
  });

  it('use the collector\'s drawer when no branch was sent, and record that branch', async () => {
    const o = await businessOrg();
    const { c } = await owing(o);
    const s = await openShift(o.token, o.branchId);
    const rc = await made(collect(o.token, c.id));
    expect(rc.branchId).toBe(o.branchId);
    expect(await drawer(o, s.id)).toBe(60_000);
  });

  it('leave the drawer alone for UPI, another branch, or no open shift', async () => {
    const o = await businessOrg();
    const { c } = await owing(o);
    await made(collect(o.token, c.id, { amountMinor: 1_000 }));
    const s = await openShift(o.token, o.branchId);
    const other = await made(post(o.token, '/branches', { name: 'Second', code: 'SEC' }));
    await made(collect(o.token, c.id, { amountMinor: 1_000, method: 'upi' }));
    await made(collect(o.token, c.id, { amountMinor: 1_000, branchId: other.id }));
    expect(await drawer(o, s.id)).toBe(50_000);
  });

  it('leave the drawer again when the receipt is cancelled, once, also from a later shift', async () => {
    const o = await businessOrg();
    const { c } = await owing(o);
    const s = await openShift(o.token, o.branchId);
    const a = await made(collect(o.token, c.id, { amountMinor: 4_000 }));
    const b = await made(collect(o.token, c.id, { amountMinor: 6_000 }));
    await made(post(o.token, `/customers/${c.id}/receipts/${a.id}/void`, { reason: 'Entered twice' }));
    expect(await drawer(o, s.id)).toBe(56_000);
    await close(o.token, s.id, 56_000);
    const later = await openShift(o.token, o.branchId);
    await made(post(o.token, `/customers/${c.id}/receipts/${b.id}/void`, { reason: 'Entered twice' }));
    expect(await drawer(o, later.id)).toBe(44_000);
    expect((await get(o.token, `/registers/${s.id}`)).shift.expectedCashMinor).toBe(56_000); // the closed count is not rewritten
    expect(await ledger(o, '1000')).toBe(0);
  });

  it('never slip past a closing shift: what the count froze is what the shift holds', async () => {
    const o = await businessOrg();
    const { c } = await owing(o);
    for (let i = 0; i < 4; i++) {
      const s = await openShift(o.token, o.branchId);
      const [, closed] = await Promise.all([collect(o.token, c.id, { amountMinor: 500 }), post(o.token, `/registers/${s.id}/close`, { countedCashMinor: 0, note: 'Race' })]);
      const d = await get(o.token, `/registers/${s.id}`);
      expect(closed.body.expectedCashMinor).toBe(d.expectedCashMinor);
    }
  });
});

describe('decision 5: only the owner cancels receipts and supplier payments', () => {
  it('refuses every other role, including those with full customer and purchasing access', async () => {
    const o = await businessOrg();
    const p = await item(o);
    const c = await customer(o);
    await made(sell(o, o.token, p.id, { customerId: c.id, payments: [] }));
    const rc = await made(post(o.token, `/customers/${c.id}/receipts`, { amountMinor: 10_000, method: 'upi' }));
    const s = await made(post(o.token, '/suppliers', { name: 'Supplier' }));
    const grn = await made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 5000 }] }));
    const pay = await made(post(o.token, `/suppliers/${s.id}/payments`, { amountMinor: 5000, method: 'bank' }));
    const paths = [`/customers/${c.id}/receipts/${rc.id}/void`, `/suppliers/${s.id}/payments/${pay.id}/void`, `/purchases/${grn.id}/void`];
    for (const role of ['org_admin', 'purchase_manager', 'accountant', 'branch_manager']) {
      const t = await staff(o, role);
      for (const path of paths) expect([role, path, (await post(t, path, { reason: 'Trying it' })).status]).toEqual([role, path, 403]);
    }
    for (const path of paths.slice(0, 2)) expect((await post(o.token, path, {})).status).toBe(422); // a reason is required
    await made(post(o.token, paths[0]!, { reason: 'Entered twice' }));
    await made(post(o.token, paths[1]!, { reason: 'Paid by mistake' }));

    // The trail: who, why, which bills, and a reversal beside the untouched original.
    const [receipt, payment] = await inOrg(o, async () => [await db().customerReceipt.findUniqueOrThrow({ where: { id: rc.id } }), await db().supplierPayment.findUniqueOrThrow({ where: { id: pay.id } })] as Json[]);
    expect(receipt).toMatchObject({ voidReason: 'Entered twice', voidedBy: o.session.user.id, voidedAllocations: [{ amountMinor: 10_000 }] });
    expect(payment).toMatchObject({ voidReason: 'Paid by mistake', voidedBy: o.session.user.id, voidedAllocations: [{ amountMinor: 5_000 }] });
    for (const id of [rc.id, pay.id]) {
      const entries = await inOrg(o, () => db().journalEntry.findMany({ where: { sourceId: id }, include: { lines: true }, orderBy: { createdAt: 'asc' } }));
      expect(entries.map((e) => e.kind)).toEqual(['auto', 'reversal']);
      expect(entries[1]!.reversalOf).toBe(entries[0]!.id);
      const net: Record<string, number> = {};
      for (const l of entries.flatMap((e) => e.lines)) net[l.accountCode] = (net[l.accountCode] ?? 0) + Number(l.debitMinor) - Number(l.creditMinor);
      expect(Object.values(net).every((v) => v === 0)).toBe(true);
    }
    const log = await inOrg(o, () => db().auditLog.findMany({ where: { action: { in: ['customer.receipt_voided', 'supplier.payment_voided'] } } }));
    expect(log.map((l) => l.actorId)).toEqual([o.session.user.id, o.session.user.id]);
  });

  it('cannot be reached by handing out the owner\'s rights: only an owner can', async () => {
    const o = await businessOrg();
    const admin = await staff(o, 'org_admin');
    const owner = await roleId(o.token, 'owner');
    // Nobody, the owner included, may create a second full-access role: the input itself is refused.
    for (const token of [admin, o.token]) {
      const r = await post(token, '/roles', { name: 'Second owner', permissions: ['*'] });
      expect(r.status).toBe(422);
      expect(JSON.stringify(r.body)).toContain('Only the Owner role may hold full access');
    }
    expect((await post(admin, '/users', { name: 'Helper', email: `h-${randomUUID().slice(0, 6)}@example.test`, password: PASSWORD, roleIds: [owner], branchAccess: { all: true, branchIds: [] } })).status).toBe(403);
    const { items } = await get(o.token, '/users');
    const me = items.find((u: Json) => u.name === 'org_admin');
    expect((await api().patch(`${V}/users/${me.id}`).set(auth(admin)).send({ roleIds: [owner] })).status).toBe(403);
  });

  it('does not reach another business\'s receipt', async () => {
    const [a, b] = [await businessOrg(), await businessOrg()];
    const c = await customer(a);
    const rc = await made(post(a.token, `/customers/${c.id}/receipts`, { amountMinor: 1_000, method: 'upi' }));
    expect((await post(b.token, `/customers/${c.id}/receipts/${rc.id}/void`, { reason: 'Not mine' })).status).toBe(404);
  });
});
