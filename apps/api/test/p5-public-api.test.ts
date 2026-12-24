/** The API for other systems: who may use it, what a key can reach, and what is told to webhooks. */
import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { db, type Prisma } from '../src/db/client';
import { usagePeriod } from '../src/lib/entitlements';
import { runWithTenant } from '../src/lib/tenant-context';
import { allowLocalForTests, isPublicAddress, urlProblem } from '../src/modules/integrations/webhook-send';
import { attemptDelivery, clearOldApiRecords, sendDueWebhooks } from '../src/modules/integrations/webhooks.service';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const P = '/api/public/v1';
type Org = Awaited<ReturnType<typeof businessOrg>>;
const as = <T,>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const setPlan = (o: Org, features: object) => as(o, () => db().subscription.updateMany({ data: { features: features as Prisma.InputJsonValue } }));
async function pro() { const o = await businessOrg(); await setPlan(o, APPROVED_FEATURES.professional); return o; }
const post = (o: Org | string, path: string, body: object = {}) => api().post(V + path).set(auth(typeof o === 'string' ? o : o.token)).send(body);
const ok = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const ALL = ['customers:read', 'customers:write', 'items:read', 'stock:read', 'invoices:read', 'payments:read'];
const makeKey = async (o: Org, over: object = {}) => ok(post(o, '/api-keys', { name: 'Website', scopes: ALL, ...over }));
const ask = (key: string, path: string) => api().get(P + path).set(auth(key));
const sell = async (o: Org, over: object = {}) => {
  const p = await product(o.token, { name: `Lamp ${randomUUID().slice(0, 5)}`, salePriceMinor: 10_000, purchasePriceMinor: 4_321 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 4_321 }]);
  return { item: p, bill: await ok(post(o, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 10_000 }], ...over })) };
};

describe('who may use the public API', () => {
  it('nobody on Starter or Growth can make a key, and a key stops working when the plan changes', async () => {
    const o = await businessOrg();
    for (const f of [APPROVED_FEATURES.starter, APPROVED_FEATURES.growth]) {
      await setPlan(o, f);
      const r = await post(o, '/api-keys', { name: 'X key', scopes: ALL });
      expect([r.status, r.body.error.code, r.body.error.details.feature]).toEqual([403, 'PLAN_REQUIRED', 'api.public_access']);
    }
    await setPlan(o, APPROVED_FEATURES.professional);
    const { key, id } = await makeKey(o);
    expect((await ask(key, '/customers')).status).toBe(200);
    await setPlan(o, APPROVED_FEATURES.growth);
    expect((await ask(key, '/customers')).body.error.code).toBe('PLAN_REQUIRED');
    // The apps go on, and the owner can still see and revoke it.
    expect((await api().get(`${V}/customers`).set(auth(o.token))).status).toBe(200);
    expect((await ok(api().get(`${V}/api-keys`).set(auth(o.token)))).items).toHaveLength(1);
    await ok(post(o, `/api-keys/${id}/revoke`));
  });

  it('only the owner manages keys, the key is shown once and kept only as a hash', async () => {
    const o = await pro();
    const email = `m-${randomUUID().slice(0, 6)}@example.test`;
    await ok(post(o, '/users', { name: 'Manager', email, password: PASSWORD, roleIds: [await roleId(o.token, 'administrator').catch(() => roleId(o.token, 'branch_manager'))], branchAccess: { all: true, branchIds: [] } }));
    expect((await post(await login(email), '/api-keys', { name: 'Mine', scopes: ALL })).status).toBe(403);
    const { key, prefix } = await makeKey(o);
    expect(key).toMatch(/^gdf_live_[\w-]{43}$/);
    const list = JSON.stringify(await ok(api().get(`${V}/api-keys`).set(auth(o.token))));
    expect(list).toContain(prefix);
    expect(list).not.toContain(key);
    const stored = JSON.stringify(await as(o, async () => [await db().apiKey.findMany(), await db().auditLog.findMany({ where: { entity: 'apiKey' } })]));
    expect(stored).not.toContain(key.slice(16));
  });

  it('sessions and keys do not work in each other\'s place', async () => {
    const o = await pro();
    const { key } = await makeKey(o);
    expect((await ask(o.token, '/customers')).status).toBe(401);
    expect((await api().get(`${V}/customers`).set(auth(key))).status).toBe(401);
    for (const bad of ['', 'gdf_live_x', `gdf_live_${'a'.repeat(43)}`]) expect((await ask(bad, '/customers')).status).toBe(401);
  });

  it('a key ends when revoked, expired, replaced, or when its creator leaves', async () => {
    const o = await pro();
    const a = await makeKey(o);
    const b = await ok(post(o, `/api-keys/${a.id}/rotate`, { overlapHours: 1 }));
    expect([(await ask(a.key, '/items')).status, (await ask(b.key, '/items')).status]).toEqual([200, 200]);
    expect((await post(o, `/api-keys/${a.id}/rotate`)).status).toBe(409);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 3_600_000 });
    try { expect([(await ask(a.key, '/items')).status, (await ask(b.key, '/items')).status]).toEqual([401, 200]); } finally { vi.useRealTimers(); }
    await ok(post(o, `/api-keys/${b.id}/revoke`));
    expect((await ask(b.key, '/items')).status).toBe(401);
    const c = await makeKey(o);
    await as(o, () => db().user.updateMany({ data: { status: 'disabled' } }));
    expect((await ask(c.key, '/items')).status).toBe(401);
  });
});

describe('what a key can reach', () => {
  it('one business only, by the rights it was given', async () => {
    const [o, other] = [await pro(), await pro()];
    const c = await ok(post(other, '/customers', { name: 'Not yours' }));
    const { key } = await makeKey(o, { scopes: ['customers:read'] });
    expect((await ok(ask(key, '/customers'))).items).toEqual([]);
    expect((await ask(key, `/customers/${c.id}`)).status).toBe(404);
    for (const p of ['/items', '/stock', '/invoices', '/payments']) expect([p, (await ask(key, p)).status]).toEqual([p, 403]);
    expect((await api().post(`${P}/customers`).set(auth(key)).send({ name: 'New one', phone: '9876543210' })).status).toBe(403);
  });

  it('only the branches chosen for it', async () => {
    const o = await pro();
    const second = await ok(post(o, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
    const { bill, item } = await sell(o);
    const { key } = await makeKey(o, { branchIds: [second.id] });
    expect((await ok(ask(key, '/invoices'))).items).toEqual([]);
    expect((await ask(key, `/invoices/${bill.id}`)).status).toBe(404);
    expect((await ok(ask(key, `/stock?itemId=${item.id}`))).items[0].locations).toEqual([]);
    const all = await makeKey(o);
    expect((await ok(ask(all.key, `/stock?itemId=${item.id}`))).items[0].locations).toEqual([expect.objectContaining({ qtyMilli: 9000 })]);
    expect((await post(o, '/api-keys', { name: 'Foreign', scopes: ALL, branchIds: [randomUUID()] })).status).toBe(422);
  });

  it('never shows costs, notes or internal fields, and pages without gaps', async () => {
    const o = await pro();
    const { bill } = await sell(o);
    for (let i = 0; i < 3; i++) await ok(post(o, '/customers', { name: `Customer ${i}`, notes: 'private remark' }));
    const { key } = await makeKey(o);
    const text = JSON.stringify([await ok(ask(key, '/items')), await ok(ask(key, `/invoices/${bill.id}`)), await ok(ask(key, '/invoices')), await ok(ask(key, '/customers'))]);
    for (const secret of ['4321', 'cost', 'Cost', 'private remark', 'organizationId', 'idempotencyKey']) expect(text).not.toContain(secret);
    const names: string[] = [];
    for (let after = ''; ;) {
      const r = await ok(ask(key, `/customers?limit=2${after && `&after=${after}`}`));
      names.push(...r.items.map((x: Json) => x.name));
      if (!r.nextAfter) break;
      after = r.nextAfter;
    }
    expect(names).toEqual(['Customer 0', 'Customer 1', 'Customer 2']);
  });

  it('adds a customer once, cannot set credit, and is named in the audit log', async () => {
    const o = await pro();
    const { key } = await makeKey(o);
    const add = (b: object) => api().post(`${P}/customers`).set(auth(key)).send(b);
    expect((await add({ name: 'From web', phone: '9876501234' })).status).toBe(201);
    expect((await add({ name: 'From web', phone: '9876501234' })).status).toBe(422);
    expect((await add({ name: 'No phone' })).status).toBe(422);
    expect((await add({ name: 'Rich', phone: '9876501235', creditLimitMinor: 1_000_000 })).status).toBe(422);
    const log = await as(o, () => db().auditLog.findFirstOrThrow({ where: { action: 'customer.created' } }));
    expect(JSON.stringify(log)).toContain('API key Website');
  });

  it('can fill in the fields a business has added itself, also required ones', async () => {
    const o = await pro();
    const { key } = await makeKey(o);
    await ok(api().put(`${V}/customization/fields/customer`).set(auth(o.token)).send({ data: { fields: [{ key: 'area', label: 'Area', type: 'text', required: true }] } }));
    const add = (b: object) => api().post(`${P}/customers`).set(auth(key)).send(b);
    expect((await add({ name: 'Asha', phone: '9876501236' })).status).toBe(422);
    expect((await add({ name: 'Asha', phone: '9876501236', custom: { area: 'North', other: 'x' } })).status).toBe(422);
    const { id } = await ok(add({ name: 'Asha', phone: '9876501236', custom: { area: 'North' } }));
    expect((await as(o, () => db().customer.findUniqueOrThrow({ where: { id } }))).custom).toEqual({ area: 'North' });
  });
});

describe('requests', () => {
  it('refused because they come too fast do not use up the month', async () => {
    const o = await pro();
    const { key } = await makeKey(o);
    const total = config.PUBLIC_API_RATE_LIMIT + 10;
    const r: number[] = [];
    for (let i = 0; i < total; i += 20) r.push(...(await Promise.all(Array.from({ length: Math.min(20, total - i) }, () => ask(key, '/items?limit=1')))).map((x) => x.status));
    expect(r.filter((x) => x === 429)).toHaveLength(10);
    const used = await as(o, () => db().usageCounter.findFirstOrThrow({ where: { meter: 'api.calls' } }));
    expect(Number(used.quantity)).toBe(config.PUBLIC_API_RATE_LIMIT);
  });

  it('are counted against the month, also at the same moment, and logged without contents', async () => {
    const o = await pro();
    await setPlan(o, { ...APPROVED_FEATURES.professional, 'api.calls': 5 });
    const { key } = await makeKey(o);
    const r = await Promise.all(Array.from({ length: 8 }, () => ask(key, '/customers?phone=9999988888')));
    expect(r.filter((x) => x.status === 200)).toHaveLength(5);
    expect(r.filter((x) => x.status === 429)).toHaveLength(3);
    const used = await as(o, () => db().usageCounter.findFirstOrThrow({ where: { meter: 'api.calls', period: usagePeriod() } }));
    expect(Number(used.quantity)).toBe(5);
    await vi.waitFor(async () => expect((await ok(api().get(`${V}/api-requests`).set(auth(o.token)))).total).toBe(8));
    const log = await ok(api().get(`${V}/api-requests?errors=true`).set(auth(o.token)));
    expect(log).toMatchObject({ total: 3, days: [expect.objectContaining({ requests: 8, errors: 3 })] });
    expect(JSON.stringify(log)).not.toContain('9999988888');
    await clearOldApiRecords(new Date(Date.now() + 31 * 86_400_000));
    expect((await ok(api().get(`${V}/api-requests`).set(auth(o.token)))).total).toBe(0);
  });
});

describe('webhooks', () => {
  let server: Server;
  let url = '';
  let answer = 200;
  let got: { headers: Record<string, string>; body: string }[] = [];
  beforeAll(async () => {
    server = createServer((q, r) => { let body = ''; q.on('data', (d) => { body += d; }); q.on('end', () => { got.push({ headers: q.headers as Record<string, string>, body }); r.statusCode = answer; if (answer === 302) r.setHeader('location', url); r.end('ignored'); }); });
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  });
  beforeEach(() => { got = []; answer = 200; allowLocalForTests(true); });
  afterAll(() => { allowLocalForTests(false); server.close(); });
  const hook = async (o: Org, events = ['sale.created']) => ok(post(o, '/webhooks', { url, events }));
  const messages = async (o: Org, id: string) => (await ok(api().get(`${V}/webhooks/${id}/deliveries`).set(auth(o.token)))).items as Json[];

  it('are told once about a bill, signed, and not about what was not asked for', async () => {
    const [o, other] = [await pro(), await pro()];
    const h = await hook(o);
    await hook(other);
    await ok(post(o, '/customers', { name: 'No event' }));
    const { bill } = await sell(o);
    await vi.waitFor(() => expect(got).toHaveLength(1));
    const m = got[0]!;
    const [t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(m.headers['gdf-signature']!)!.slice(1);
    expect(createHmac('sha256', h.secret).update(`${t}.${m.body}`).digest('hex')).toBe(v1);
    expect(JSON.parse(m.body)).toMatchObject({ type: 'sale.created', record: { kind: 'salesInvoice', id: bill.id }, data: { totalMinor: 10_000 } });
    await vi.waitFor(async () => expect(await messages(o, h.id)).toEqual([expect.objectContaining({ status: 'delivered', attempts: 1, responseStatus: 200 })]));
    // Repeating the job does not send again.
    await as(o, async () => attemptDelivery((await db().webhookDelivery.findFirstOrThrow()).id));
    expect(got).toHaveLength(1);
  });

  it('are tried again with growing waits, given up, switched off, and can be sent again by hand', async () => {
    const o = await pro();
    const h = await hook(o);
    answer = 500;
    await sell(o);
    await vi.waitFor(async () => expect((await messages(o, h.id))[0]).toMatchObject({ status: 'waiting', attempts: 1, responseStatus: 500 }));
    await as(o, () => db().webhookEndpoint.updateMany({ data: { failures: 4 } }));
    let now = Date.now();
    for (let i = 0; i < 6; i++) { now += 13 * 3_600_000; await sendDueWebhooks(new Date(now)); }
    expect(got).toHaveLength(7);
    expect(new Set(got.map((g) => g.headers['gdf-delivery'])).size).toBe(1);
    const [m] = await messages(o, h.id);
    expect(m).toMatchObject({ status: 'failed', attempts: 7 });
    expect((await ok(api().get(`${V}/webhooks`).set(auth(o.token)))).items[0].status).toBe('failing');
    answer = 200;
    await ok(api().patch(`${V}/webhooks/${h.id}`).set(auth(o.token)).send({ status: 'active' }));
    await ok(post(o, `/webhooks/deliveries/${m.id}/resend`));
    await vi.waitFor(async () => expect((await messages(o, h.id))[0].status).toBe('delivered'));
  });

  it('do not follow redirects, and stop when the plan has no webhooks', async () => {
    const o = await pro();
    const h = await hook(o);
    answer = 302;
    await sell(o);
    await vi.waitFor(async () => expect((await messages(o, h.id))[0]?.error).toContain('redirect'));
    expect(got).toHaveLength(1);
    await setPlan(o, APPROVED_FEATURES.growth);
    await sell(o);
    await sendDueWebhooks(new Date(Date.now() + 3_600_000));
    expect(got).toHaveLength(1);
    expect((await messages(o, h.id)).map((m) => m.status)).toEqual(['failed']);
  });

  it('never go into our own network', async () => {
    allowLocalForTests(false);
    for (const bad of ['http://example.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://2130706433/x', 'https://0x7f.1/x', 'https://[::1]/x', 'https://[::ffff:10.0.0.1]/x', 'https://169.254.169.254/latest', 'https://10.0.0.5/x', 'https://100.100.0.1/', 'https://db.internal/x', 'https://example.com:5432/x', 'https://a:b@example.com/', 'ftp://example.com', 'nonsense']) {
      expect([bad, urlProblem(bad)]).toEqual([bad, expect.any(String)]);
    }
    expect(urlProblem('https://hooks.example.com/in?x=1')).toBeNull();
    for (const [ip, fine] of [['8.8.8.8', true], ['172.32.0.1', true], ['172.31.0.1', false], ['192.168.1.1', false], ['2606:4700::1111', true], ['fd00::1', false], ['fe80::1', false], ['2002:a00:1::', false], ['64:ff9b::a00:1', false]] as const) expect([ip, isPublicAddress(ip)]).toEqual([ip, fine]);
    const o = await pro();
    expect((await post(o, '/webhooks', { url: 'https://169.254.169.254/x', events: ['sale.created'] })).status).toBe(422);
    // A stored address is checked again when sending: nothing arrives here.
    allowLocalForTests(true);
    const h = await hook(o);
    allowLocalForTests(false);
    await sell(o);
    await vi.waitFor(async () => expect((await messages(o, h.id))[0]?.error).toBeTruthy());
    expect(got).toHaveLength(0);
  });
});
