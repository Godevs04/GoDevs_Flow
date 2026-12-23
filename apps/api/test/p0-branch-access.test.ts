/**
 * Branch access and prompt loss of live access (audit S2, S5): a person limited to one branch cannot act on another
 * branch's records through any of the writes found open, and a disabled person's live connection ends at once.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachRealtime, closeRealtime, emit, emitToUser } from '../src/realtime';
import { api, app, auth, businessOrg, createPlatformUser, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, path: string, body: object = {}) => api().post(V + path).set(auth(t)).send(body);
const patch = (t: string, path: string, body: object = {}) => api().patch(V + path).set(auth(t)).send(body);
const get = (t: string, path: string) => api().get(V + path).set(auth(t));
async function made(r: PromiseLike<{ status: number; body: Json }>): Promise<Json> {
  const x = await r;
  if (x.status >= 300) throw new Error(`${x.status} ${JSON.stringify(x.body)}`);
  return x.body;
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** An owner with two branches, and people who work only at the second one. */
async function twoBranches() {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  const w2 = (await made(get(o.token, '/warehouses'))).items.find((w: Json) => w.branchId === b2.id) ?? (await made(post(o.token, '/warehouses', { name: 'W2', code: 'W2', branchId: b2.id })));
  async function at(branchIds: string[], ...roles: string[]) {
    const email = `u${randomUUID().slice(0, 8)}@example.test`;
    const u = await made(post(o.token, '/users', { name: roles.join(' '), email, password: PASSWORD, roleIds: await Promise.all(roles.map((r) => roleId(o.token, r))), branchAccess: { all: false, branchIds } }));
    return { id: u.id as string, email, token: await login(email) };
  }
  const p = await product(o.token, { name: `Item ${randomUUID().slice(0, 5)}`, salePriceMinor: 100_000, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 50_000 }]);
  return { ...o, b2: b2.id as string, w2: w2.id as string, at, productId: p.id as string };
}
const refused = (status: number) => expect([403, 404]).toContain(status);

describe('a person limited to one branch', () => {
  it('cannot return or cancel another branch\'s purchase', async () => {
    const o = await twoBranches();
    const s = await made(post(o.token, '/suppliers', { name: 'Supplier' }));
    const rc = await made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: o.productId, qtyMilli: 5000, unitPriceMinor: 5000 }] }));
    const u = await o.at([o.b2], 'purchase_manager');
    refused((await post(u.token, `/purchases/${rc.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], reason: 'Other branch' })).status);
    refused((await post(u.token, `/purchases/${rc.id}/void`, { reason: 'Other branch' })).status);
  });

  it('can receive a transfer only at its destination and cancel it only at its source', async () => {
    const o = await twoBranches();
    const [src, dst] = [await o.at([o.branchId], 'inventory_manager'), await o.at([o.b2], 'inventory_manager')];
    const send = (toWarehouseId: string) => made(post(o.token, '/stock/transfers', { fromWarehouseId: o.warehouseId, toWarehouseId, lines: [{ productId: o.productId, qtyMilli: 1000 }] }));
    const w1b = await made(post(o.token, '/warehouses', { name: 'W1b', code: 'W1B', branchId: o.branchId }));
    const inside = await send(w1b.id);
    refused((await post(dst.token, `/stock/transfers/${inside.id}/receive`)).status);
    refused((await post(dst.token, `/stock/transfers/${inside.id}/cancel`)).status);
    const across = await send(o.w2);
    refused((await post(src.token, `/stock/transfers/${across.id}/receive`)).status);
    refused((await post(dst.token, `/stock/transfers/${across.id}/cancel`)).status);
    await made(post(dst.token, `/stock/transfers/${across.id}/receive`));
    await made(post(src.token, `/stock/transfers/${(await send(o.w2)).id}/cancel`));
  });

  it('cannot change or post another branch\'s stock count', async () => {
    const o = await twoBranches();
    const u = await o.at([o.b2], 'inventory_manager');
    const c = await made(post(o.token, '/stock/counts', { warehouseId: o.warehouseId }));
    refused((await patch(u.token, `/stock/counts/${c.id}`, { lines: [{ index: 0, countedQtyMilli: 0 }] })).status);
    refused((await post(u.token, `/stock/counts/${c.id}/post`)).status);
    expect((await made(get(o.token, `/stock/counts/${c.id}`))).status).toBe('draft');
    await made(patch(o.token, `/stock/counts/${c.id}`, { lines: [{ index: 0, countedQtyMilli: 50_000 }] }));
  });

  it('cannot move cash in, or close, another branch\'s shift', async () => {
    const o = await twoBranches();
    const u = await o.at([o.b2], 'branch_manager');
    const s = await made(post(o.token, '/registers/open', { branchId: o.branchId }));
    refused((await post(u.token, `/registers/${s.id}/cash`, { kind: 'out', amountMinor: 100, reason: 'Other branch' })).status);
    refused((await post(u.token, `/registers/${s.id}/close`, { countedCashMinor: 0 })).status);
    expect((await made(get(o.token, `/registers/${s.id}`))).shift.status).toBe('open');
  });

  it('cannot record or cancel an expense, or a customer receipt, for another branch', async () => {
    const o = await twoBranches();
    const u = await o.at([o.b2], 'accountant');
    const acc = (await made(get(o.token, '/accounts'))).items.find((a: Json) => a.type === 'expense');
    const body = (branchId?: string) => ({ date: today(), accountId: acc.id, amountMinor: 10_000, method: 'cash', branchId });
    refused((await post(u.token, '/expenses', body(o.branchId))).status);
    await made(post(u.token, '/expenses', body(o.b2)));
    const e = await made(post(o.token, '/expenses', body(o.branchId)));
    refused((await post(u.token, `/expenses/${e.id}/void`)).status);
    const c = await made(post(o.token, '/customers', { name: 'Customer', phone: '9876543210' }));
    const m = await o.at([o.b2], 'branch_manager');
    refused((await post(m.token, `/customers/${c.id}/receipts`, { amountMinor: 1000, method: 'cash', branchId: o.branchId })).status);
  });

  it('works only with the staff of their branch and staff without a branch', async () => {
    const o = await twoBranches();
    const u = await o.at([o.b2], 'hr_manager');
    const hire = (name: string, branchId?: string) => made(post(o.token, '/employees', { name, joinDate: '2025-01-01', branchId }));
    const [one, two, shared] = [await hire('First branch', o.branchId), await hire('Second branch', o.b2), await hire('Head office')];
    const names = (await made(get(u.token, '/employees'))).items.map((x: Json) => x.name).sort();
    expect(names).toEqual(['Head office', 'Second branch']);
    refused((await get(u.token, `/employees/${one.id}`)).status);
    refused((await patch(u.token, `/employees/${one.id}`, { designation: 'Changed' })).status);
    refused((await patch(u.token, `/employees/${two.id}`, { branchId: o.branchId })).status);
    refused((await post(u.token, '/employees', { name: 'Hired elsewhere', joinDate: '2025-01-01', branchId: o.branchId })).status);
    const mark = (employeeId: string) => post(u.token, '/attendance', { date: today(), entries: [{ employeeId, status: 'present' }] });
    expect((await mark(one.id)).status).toBeGreaterThanOrEqual(400);
    await made(mark(two.id));
    expect((await made(get(u.token, '/attendance'))).rows.map((x: Json) => x.employee.name)).not.toContain('First branch');
    const leave = (employeeId: string) => ({ employeeId, type: 'casual', from: today(), to: today(), reason: 'Family function' });
    expect((await post(u.token, '/leave', leave(one.id))).status).toBeGreaterThanOrEqual(400);
    const asked = await post(o.token, '/leave', leave(one.id));
    if (asked.status < 300) {
      refused((await post(u.token, `/leave/${asked.body.id}/approve`)).status);
      expect((await made(get(u.token, '/leave'))).items).toEqual([]);
    }
    await made(patch(u.token, `/employees/${shared.id}`, { designation: 'Clerk' }));
  });
});

describe('live connections', () => {
  const connect = createRequire(new URL('../../web/package.json', import.meta.url))('socket.io-client').io as (url: string, o: object) => Json;
  let server: Server;
  let url = '';
  const open: Json[] = [];
  beforeAll(async () => {
    server = createServer(app);
    attachRealtime(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    open.forEach((c) => c.close());
    await closeRealtime();
  });
  async function live(token: string) {
    const c = connect(url, { path: '/api/v1/realtime', auth: { token }, transports: ['websocket'], forceNew: true, reconnectionDelay: 50, reconnectionDelayMax: 100 });
    open.push(c);
    await new Promise<void>((r, j) => { c.on('connect', () => r()); c.on('connect_error', j); });
    return c;
  }
  const within = async (ms: number, ok: () => boolean) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (ok()) return true;
    return ok();
  };

  it('end when the person is disabled, and cannot be opened again', async () => {
    const o = await twoBranches();
    const [u, other] = [await o.at([o.b2], 'cashier'), await o.at([o.b2], 'cashier')];
    const [c, still] = [await live(u.token), await live(other.token)];
    const seen: string[] = [];
    c.on('probe', () => seen.push('disabled user'));
    await made(patch(o.token, `/users/${u.id}`, { status: 'disabled' }));
    expect(await within(5000, () => !c.connected)).toBe(true);
    await new Promise((r) => setTimeout(r, 400)); // time for a reconnect attempt
    emitToUser(o.orgId, u.id, 'probe', {});
    await new Promise((r) => setTimeout(r, 100));
    expect(c.connected).toBe(false);
    expect(seen).toEqual([]);
    expect(still.connected).toBe(true);
  });

  it('end within five seconds when a session is ended elsewhere (sign-out)', async () => {
    const o = await twoBranches();
    const u = await o.at([o.b2], 'cashier');
    const signIn = await api().post(`${V}/auth/login`).send({ email: u.email, password: PASSWORD });
    const c = await live(signIn.body.accessToken);
    await api().post(`${V}/auth/logout`).set('x-gdf-client', 'web').set('Cookie', signIn.headers['set-cookie'] as unknown as string[]).set('Origin', 'http://localhost:5173');
    expect((await get(signIn.body.accessToken, '/auth/me')).status).toBe(401);
    expect(await within(5500, () => !c.connected)).toBe(true);
  }, 15_000);

  it('stop showing a branch as soon as the person no longer works there', async () => {
    const o = await twoBranches();
    const u = await o.at([o.branchId, o.b2], 'branch_manager');
    const c = await live(u.token);
    const seen: string[] = [];
    c.on('probe', (x: Json) => seen.push(x.at));
    for (const branchId of [o.branchId, o.b2]) c.emit('join', { branchId, channel: 'floor' });
    await new Promise((r) => setTimeout(r, 200));
    const probe = () => { emit(o.orgId, o.branchId, ['floor'], 'probe', { at: 'first' }); emit(o.orgId, o.b2, ['floor'], 'probe', { at: 'second' }); };
    probe();
    expect(await within(1000, () => seen.length === 2)).toBe(true);
    await made(patch(o.token, `/users/${u.id}`, { branchAccess: { all: false, branchIds: [o.b2] } }));
    seen.length = 0;
    probe();
    await new Promise((r) => setTimeout(r, 200));
    expect(seen).toEqual(['second']);
    expect(c.connected).toBe(true);
  });

  it('end for the whole business when TeamGoDevs suspends it', async () => {
    const o = await twoBranches();
    const c = await live(o.token);
    const admin = await createPlatformUser();
    await made(post(admin, `/platform/tenants/${o.orgId}/suspend`, { reason: 'Test suspension' }));
    expect(await within(5000, () => !c.connected)).toBe(true);
  });
});
