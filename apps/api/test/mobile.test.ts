import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, openingStock, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

const mobile = { 'x-gdf-client': 'mobile' };
const signIn = (email: string) => api().post('/api/v1/auth/login').set(mobile).send({ email, password: PASSWORD });
const refresh = (refreshToken?: string) => api().post('/api/v1/auth/refresh').set(mobile).send({ refreshToken });

describe('native app sessions', () => {
  it('returns the refresh token in the body and sets no cookie', async () => {
    const { email } = await registerOrg();
    const res = await signIn(email);
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toMatch(/^[\w-]{43}$/);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('never puts the refresh token in the body for browsers', async () => {
    const { email } = await registerOrg();
    for (const client of ['web', undefined]) {
      const req = api().post('/api/v1/auth/login');
      if (client) void req.set('x-gdf-client', client);
      const res = await req.send({ email, password: PASSWORD });
      expect(res.body.refreshToken).toBeUndefined();
      expect(String(res.headers['set-cookie'])).toMatch(/gdf_rt=.*HttpOnly/);
    }
  });

  it('cannot turn the browser cookie into a readable token', async () => {
    const { cookie } = await registerOrg();
    const c = cookie.find((x) => x.startsWith('gdf_rt='))!.split(';')[0]!;
    const res = await api().post('/api/v1/auth/refresh').set('Cookie', c).set(mobile).send({});
    expect(res.status).toBe(401);
    // The cookie was not used up either.
    expect((await api().post('/api/v1/auth/refresh').set('Cookie', c).set('x-gdf-client', 'web')).status).toBe(200);
  });

  it('ignores a body token from a browser client', async () => {
    const { email } = await registerOrg();
    const { refreshToken } = (await signIn(email)).body;
    expect((await api().post('/api/v1/auth/refresh').set('x-gdf-client', 'web').send({ refreshToken })).status).toBe(401);
  });

  it('rotates, and revokes the family when an old token is replayed', async () => {
    const { email } = await registerOrg();
    const first = (await signIn(email)).body.refreshToken as string;
    const r = await refresh(first);
    expect(r.status).toBe(200);
    expect(r.body.refreshToken).not.toBe(first);
    expect(r.body.session.user.email).toBe(email);
    expect((await refresh(first)).status).toBe(401);
    expect((await refresh(r.body.refreshToken)).status).toBe(401);
    expect((await api().get('/api/v1/auth/me').set(auth(r.body.accessToken))).status).toBe(401);
  });

  it('rejects missing and malformed tokens', async () => {
    expect((await refresh()).status).toBe(401);
    expect((await refresh('nope')).status).toBe(401);
  });

  it('logout revokes only this device', async () => {
    const { email } = await registerOrg();
    const a = (await signIn(email)).body;
    const b = (await signIn(email)).body;
    expect((await api().post('/api/v1/auth/logout').set(mobile).send({ refreshToken: a.refreshToken })).status).toBe(204);
    expect((await api().get('/api/v1/auth/me').set(auth(a.accessToken))).status).toBe(401);
    expect((await api().get('/api/v1/auth/me').set(auth(b.accessToken))).status).toBe(200);
  });
});

describe('POST /sales/preview', () => {
  it('matches the saved invoice, and writes nothing', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Silk saree', kind: 'standard', unit: 'pcs', salePriceMinor: 123_450, taxRate: 500, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 50_000 }]);
    const cart = { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 3000 }], billDiscountMinor: 1000 };
    const pre = await api().post('/api/v1/sales/preview').set(auth(o.token)).send(cart);
    expect(pre.status).toBe(200);
    expect(pre.body.lines).toMatchObject([{ productId: p.id, unitPriceMinor: 123_450 }]);
    expect((await api().get('/api/v1/sales').set(auth(o.token))).body.total).toBe(0);
    const inv = await api().post('/api/v1/sales').set(auth(o.token)).send({ ...cart, payments: [{ method: 'cash', amountMinor: pre.body.totalMinor }] });
    expect(inv.status).toBe(201);
    for (const k of ['subtotalMinor', 'discountMinor', 'taxableMinor', 'cgstMinor', 'sgstMinor', 'igstMinor', 'roundOffMinor', 'totalMinor']) expect(inv.body[k]).toBe(pre.body[k]);
    expect(inv.body.status).toBe('paid');
  });

  it('refuses unknown items, impossible discounts and other organisations’ items', async () => {
    const o = await businessOrg();
    const other = await businessOrg();
    const p = await product(o.token, { name: 'Pen', kind: 'standard', unit: 'pcs', salePriceMinor: 1000, taxRate: 0 });
    const foreign = await product(other.token, { name: 'Ink', kind: 'standard', unit: 'pcs', salePriceMinor: 1000, taxRate: 0 });
    const send = (body: object) => api().post('/api/v1/sales/preview').set(auth(o.token)).send({ branchId: o.branchId, ...body });
    expect((await send({ lines: [{ productId: foreign.id, qtyMilli: 1000 }] })).status).toBe(422);
    expect((await send({ lines: [{ productId: p.id, qtyMilli: 1000 }], billDiscountMinor: 5000 })).status).toBe(422);
    expect((await send({ lines: [] })).status).toBe(422);
  });

  it('needs permission to bill, at a branch the user may access', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Pen', kind: 'standard', unit: 'pcs', salePriceMinor: 1000, taxRate: 0 });
    const branch2 = await api().post('/api/v1/branches').set(auth(o.token)).send({ name: 'Second', code: 'B2' });
    expect(branch2.status).toBe(201);
    const make = async (role: string, email: string) => {
      const r = await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'Staff', email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: false, branchIds: [o.branchId] } });
      expect(r.status).toBe(201);
      return (await signIn(email)).body.accessToken as string;
    };
    const lines = [{ productId: p.id, qtyMilli: 1000 }];
    const hr = await make('hr_manager', `hr-${Date.now()}@example.test`);
    const cashier = await make('cashier', `cash-${Date.now()}@example.test`);
    const send = (t: string, branchId: string) => api().post('/api/v1/sales/preview').set(auth(t)).send({ branchId, lines });
    expect((await send(hr, o.branchId)).status).toBe(403);
    expect((await send(cashier, o.branchId)).status).toBe(200);
    expect((await send(cashier, branch2.body.id)).status).toBe(403);
  });
});
