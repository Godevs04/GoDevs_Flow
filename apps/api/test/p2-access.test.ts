/** The user limit cannot be passed, and manual journals and payroll stay inside a person's branches. */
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
const patch = (t: string, p: string, b: object) => api().patch(V + p).set(auth(t)).send(b);
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const get = async (t: string, p: string): Promise<Json> => { const x = await api().get(V + p).set(auth(t)); expect(x.status, JSON.stringify(x.body)).toBe(200); return x.body; };
const inTenant = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const limits = (o: Org, data: object) => inTenant(o, () => db().subscription.updateMany({ data }));
const newUser = async (o: Org, extra: object = {}) => ({ name: 'Person', email: `u-${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] }, ...extra });
const activeUsers = (o: Org) => inTenant(o, () => db().user.count({ where: { status: 'active' } }));

describe('user limit', () => {
  it('also holds when a disabled user is switched back on', async () => {
    const o = await businessOrg();
    await limits(o, { usersLimit: 2 });
    const first = await made(post(o.token, '/users', await newUser(o)));
    await made(patch(o.token, `/users/${first.id}`, { status: 'disabled' }) as never);
    await made(post(o.token, '/users', await newUser(o)));
    const back = await patch(o.token, `/users/${first.id}`, { status: 'active' });
    expect(back.status).toBe(409);
    expect(back.body.error.code).toBe('LIMIT_REACHED');
    expect(await activeUsers(o)).toBe(2);
    // Other changes to a disabled person, and to an active one while the limit is full, still work.
    expect((await patch(o.token, `/users/${first.id}`, { name: 'Renamed' })).status).toBe(200);
    await limits(o, { usersLimit: 3 });
    expect((await patch(o.token, `/users/${first.id}`, { status: 'active' })).status).toBe(200);
    expect((await patch(o.token, `/users/${first.id}`, { status: 'active' })).status).toBe(200);
  });

  it('holds when several are added or switched on at the same moment', async () => {
    const o = await businessOrg();
    const off = await Promise.all([1, 2].map(async () => made(post(o.token, '/users', await newUser(o)))));
    for (const u of off) await made(patch(o.token, `/users/${u.id}`, { status: 'disabled' }) as never);
    await limits(o, { usersLimit: 2 });
    const bodies = await Promise.all([1, 2, 3].map(() => newUser(o)));
    const r = await Promise.all([...bodies.map((b) => post(o.token, '/users', b)), ...off.map((u) => patch(o.token, `/users/${u.id}`, { status: 'active' }))]);
    expect(r.filter((x) => x.status < 300)).toHaveLength(1);
    expect(r.filter((x) => x.body.error?.code === 'LIMIT_REACHED')).toHaveLength(4);
    expect(await activeUsers(o)).toBe(2);
  });

  it('branches: neither adding two at once nor bringing back an archived one passes the limit', async () => {
    const o = await businessOrg();
    const b = await made(post(o.token, '/branches', { name: 'Second', code: 'B2' }));
    await made(patch(o.token, `/branches/${b.id}`, { archived: true }) as never);
    await limits(o, { branchesLimit: 2 });
    const r = await Promise.all(['B3', 'B4'].map((code) => post(o.token, '/branches', { name: code, code })));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    expect((await patch(o.token, `/branches/${b.id}`, { archived: false })).body.error?.code).toBe('LIMIT_REACHED');
  });
});

/** An accountant and an HR person at branch A only, with branch B beside it. */
async function twoBranches() {
  const o = await businessOrg();
  const b = await made(post(o.token, '/branches', { name: 'Branch B', code: 'BB' }));
  const person = async (permissions: string[], branchIds = [o.branchId]) => {
    const role = await made(post(o.token, '/roles', { name: `R ${randomUUID().slice(0, 6)}`, permissions }));
    const u = await newUser(o, { roleIds: [role.id], branchAccess: { all: false, branchIds } });
    await made(post(o.token, '/users', u));
    return login(u.email);
  };
  const accounts = (await get(o.token, '/accounts')).items as Json[];
  const acc = (code: string) => accounts.find((a) => a.code === code)!.id as string;
  const entry = (amount: number, branchId?: string) => ({ date: new Date().toLocaleDateString('en-CA'), memo: 'Test entry', branchId, lines: [{ accountId: acc('6900'), debitMinor: amount }, { accountId: acc('1010'), creditMinor: amount }] });
  return { o, a: o.branchId, b: b.id as string, person, acc, entry };
}

describe('manual journals', () => {
  it('are written, listed and reversed only within a person\'s branches', async () => {
    const { o, a, b, person, acc, entry } = await twoBranches();
    const t = await person(['accounting.*']);
    const whole = await made(post(o.token, '/journals', entry(100)));
    const other = await made(post(o.token, '/journals', entry(2_000, b)));
    expect((await post(t, '/journals', entry(300, b))).status).toBe(403);
    // Left out, it is their own branch, never the whole business.
    const mine = await made(post(t, '/journals', entry(40_000)));
    expect(mine.branchId).toBe(a);
    const list = await get(t, '/journals');
    expect(list.items.map((j: Json) => j.id)).toEqual([mine.id]);
    expect(list.total).toBe(1);
    expect((await get(t, `/journals?branchId=${b}`)).items).toHaveLength(0);
    for (const j of [whole, other]) expect((await post(t, `/journals/${j.id}/reverse`, { reason: 'Not mine' })).status).toBe(404);
    const rev = await made(post(t, `/journals/${mine.id}/reverse`, { reason: 'Wrong amount' }));
    expect(rev.branchId).toBe(a);
    // Account balances and the ledger show their branch too; the owner sees everything.
    const ledger = await get(t, `/accounts/${acc('6900')}/ledger`);
    expect(ledger.lines).toHaveLength(2);
    expect(ledger.closingMinor).toBe(0);
    expect((await get(t, '/accounts')).items.find((x: Json) => x.code === '6900').balanceMinor).toBe(0);
    expect((await get(o.token, '/accounts')).items.find((x: Json) => x.code === '6900').balanceMinor).toBe(2_100);
    expect((await get(o.token, '/journals')).total).toBe(4);
  });

  it('a person at several branches has to say which one', async () => {
    const { o, a, b, person, entry } = await twoBranches();
    const c = await made(post(o.token, '/branches', { name: 'Branch C', code: 'BC' }));
    const t = await person(['accounting.*'], [a, b]);
    const r = await post(t, '/journals', entry(100));
    expect(r.status).toBe(422);
    expect(r.body.error.details?.fields?.branchId).toBeTruthy();
    expect((await post(t, '/journals', entry(100, b))).status).toBe(201);
    expect((await post(t, '/journals', entry(100, c.id))).status).toBe(403);
    expect((await post(o.token, '/journals', entry(100, randomUUID()))).status).toBe(422);
  });

  it('statements and downloads show only their branches, and the books of the whole business need access to all', async () => {
    const { o, b, person, entry } = await twoBranches();
    const t = await person(['accounting.*']);
    await made(post(o.token, '/journals', entry(2_000, b)));
    await made(post(t, '/journals', entry(300)));
    expect((await get(t, '/financials/profit-loss')).netProfitMinor).toBe(-300);
    expect((await get(o.token, '/financials/profit-loss')).netProfitMinor).toBe(-2_300);
    const tb = await get(t, '/financials/trial-balance');
    expect(tb.totals).toMatchObject({ debitMinor: 300, balanced: true });
    expect((await get(t, '/financials/balance-sheet')).balanced).toBe(true);
    expect((await get(t, '/financials/cash-flow')).netMinor).toBe(-300);
    expect((await api().put(`${V}/books/lock`).set(auth(t)).send({ lockedThrough: '2020-01-01' })).status).toBe(403);
    expect((await post(t, '/books/year-close', { startYear: 2024 })).status).toBe(403);
    expect((await api().get(`${V}/bank/accounts`).set(auth(t))).status).toBe(403);
    expect((await post(t, '/assets/depreciation', { month: '2026-01' })).status).toBe(403);
    expect((await api().get(`${V}/bank/accounts`).set(auth(o.token))).status).toBe(200);
  });

  it('of another business cannot be reached', async () => {
    const { o, entry } = await twoBranches();
    const j = await made(post(o.token, '/journals', entry(100)));
    const stranger = await businessOrg();
    expect((await post(stranger.token, `/journals/${j.id}/reverse`, { reason: 'Not mine' })).status).toBe(404);
  });
});

describe('payroll', () => {
  async function paid() {
    const x = await twoBranches();
    const hire = (name: string, branchId?: string) => made(post(x.o.token, '/employees', { name, joinDate: '2025-01-01', monthlyCtcMinor: 3_000_000, ...(branchId ? { branchId } : {}) }));
    const [ea, eb, office] = [await hire('Anbu', x.a), await hire('Bala', x.b), await hire('Office')];
    const run = await made(post(x.o.token, '/payroll/runs', { period: '2026-10' }));
    return { ...x, ea, eb, office, run };
  }

  it('shows only the payslips and advances of a person\'s branches, with totals to match', async () => {
    const { o, person, ea, eb, run } = await paid();
    const t = await person(['payroll.*']);
    for (const e of [ea, eb]) await made(post(o.token, '/payroll/advances', { employeeId: e.id, amountMinor: 10_000, monthlyRecoveryMinor: 1_000, method: 'bank' }));
    const all = await get(o.token, `/payroll/runs/${run.id}`);
    expect(all.payslips).toHaveLength(3);
    const seen = await get(t, `/payroll/runs/${run.id}`);
    expect(seen.payslips.map((p: Json) => p.employee.name)).toEqual(['Anbu']);
    expect(seen.run).toMatchObject({ employeeCount: 1, netMinor: seen.payslips[0].netMinor, grossMinor: seen.payslips[0].grossMinor });
    const listed = (await get(t, '/payroll/runs')).items[0];
    expect(listed).toMatchObject({ employeeCount: 1, netMinor: seen.payslips[0].netMinor });
    const slip = (name: string) => all.payslips.find((p: Json) => p.employee.name === name).id;
    expect((await api().get(`${V}/payroll/payslips/${slip('Anbu')}`).set(auth(t))).status).toBe(200);
    for (const name of ['Bala', 'Office']) expect((await api().get(`${V}/payroll/payslips/${slip(name)}`).set(auth(t))).status).toBe(404);
    expect((await get(t, '/payroll/advances')).items.map((x: Json) => x.employeeId)).toEqual([ea.id]);
    expect((await get(o.token, '/payroll/advances')).items).toHaveLength(2);
  });

  it('preparing, approving, paying, discarding and changing the rules need access to all branches', async () => {
    const { o, person, run, ea, eb } = await paid();
    const t = await person(['payroll.*']);
    expect((await post(t, '/payroll/runs', { period: '2026-09' })).status).toBe(403);
    expect((await post(t, `/payroll/runs/${run.id}/approve`)).status).toBe(403);
    expect((await api().delete(`${V}/payroll/runs/${run.id}`).set(auth(t))).status).toBe(403);
    await made(post(o.token, `/payroll/runs/${run.id}/approve`));
    expect((await post(t, `/payroll/runs/${run.id}/pay`, { method: 'bank' })).status).toBe(403);
    const rules = await get(t, '/payroll/settings');
    expect((await api().put(`${V}/payroll/settings`).set(auth(t)).send({ components: rules.components, statutory: rules.statutory, daysBasis: rules.daysBasis })).status).toBe(403);
    const adv = { amountMinor: 10_000, monthlyRecoveryMinor: 1_000, method: 'bank' };
    expect((await post(t, '/payroll/advances', { ...adv, employeeId: eb.id })).status).toBe(404);
    await made(post(t, '/payroll/advances', { ...adv, employeeId: ea.id }));
    // The advance belongs to the employee's branch in the books.
    const j = await inTenant(o, () => db().journalEntry.findFirst({ where: { sourceKind: 'salary_advance' } }));
    expect(j?.branchId).toBe(ea.branchId);
    await made(post(o.token, `/payroll/runs/${run.id}/pay`, { method: 'bank' }));
  });
});
