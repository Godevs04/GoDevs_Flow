/** The entitlement engine: what a plan, its add-ons and exceptions allow, on every kind of client, and who may change it. */
import { randomUUID } from 'node:crypto';
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { db, type Prisma } from '../src/db/client';
import { recordUsage, usagePeriod } from '../src/lib/entitlements';
import { runWithTenant } from '../src/lib/tenant-context';
import { runRenewals } from '../src/modules/platform/billing.service';
import { api, auth, createPlatformUser, PASSWORD, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const phone = { 'x-gdf-client': 'mobile' };
const DAY = 86_400_000;
let staff = '';
let growthId = '';
let starterId = '';

beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  growthId = (await db().subscriptionPlan.findUniqueOrThrow({ where: { code: 'growth' } })).id;
  starterId = (await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 100_000, priceAnnualMinor: 1_000_000, trialDays: 14, includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing'], usersLimit: 2, branchesLimit: 1, warehousesLimit: 2 } })).id;
  staff = await createPlatformUser();
});

const call = async (method: 'get' | 'post' | 'patch' | 'put', path: string, token: string, body?: object, headers: Record<string, string> = {}): Promise<{ status: number; body: Json }> => {
  const r = api()[method](V + path).set(auth(token)).set(headers);
  return body ? r.send(body) : r;
};
const good = async (r: Promise<{ status: number; body: Json }>) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body as Json; };
const code = (r: { body: Json }) => r.body.error?.code;

async function shop(planCode: string) {
  const email = `o-${randomUUID().slice(0, 8)}@example.test`;
  const r = await api().post(`${V}/auth/register`).send({ planCode, organization: { name: `Shop ${email.slice(2, 8)}`, industry: 'retail', city: 'Salem', state: 'Tamil Nadu' }, owner: { name: 'Owner', email, password: PASSWORD } });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return { t: r.body.accessToken as string, email, org: r.body.session.organization.id as string };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const as = <T,>(s: Shop, fn: () => Promise<T>) => runWithTenant({ organizationId: s.org }, fn);
const signIn = (s: Shop, headers: Record<string, string>) => api().post(`${V}/auth/login`).set(headers).send({ email: s.email, password: PASSWORD });
/** A customer that pays: the trial is over. */
async function paying(planCode: string) {
  const s = await shop(planCode);
  await good(call('post', '/billing/subscribe', s.t, { planId: planCode === 'starter' ? starterId : growthId, interval: 'monthly' }));
  return s;
}
const plan = (over: object = {}) => ({ code: `p-${randomUUID().slice(0, 8)}`, name: 'Special', trialDays: 14, priceMonthlyMinor: 100, priceAnnualMinor: 1000, includedModules: ['catalog'], limits: { users: 5, branches: 1, warehouses: 1 }, status: 'active', ...over });
const addon = (over: object = {}) => ({ code: `a-${randomUUID().slice(0, 8)}`, name: 'Extra users', kind: 'capacity', billing: 'recurring', grants: { users: 5 }, priceMonthlyMinor: 30_000, priceAnnualMinor: 300_000, maxQuantity: 3, status: 'active', ...over });
async function onSale(over: object = {}) {
  const a = await good(call('post', '/platform/addons', staff, addon(over)));
  await good(call('post', `/platform/addons/${a.id}/publish`, staff));
  return a.id as string;
}
const pay = (invoiceId: string) => call('post', `/platform/billing/invoices/${invoiceId}/confirm-payment`, staff, { method: 'upi', reference: `UTR${randomUUID().slice(0, 8)}` });

describe('the phone app', () => {
  it('is refused on Starter by the server, for every business request, and signing in explains why', async () => {
    const s = await shop('starter');
    const r = await signIn(s, phone);
    expect(r.status).toBe(200);
    expect(r.body.session.entitlements.switches).not.toContain('mobile.access');
    const t = r.body.accessToken as string;
    // A phone session stays one, whatever later requests claim to be.
    for (const headers of [phone, { 'x-gdf-client': 'web' }, {}] as Record<string, string>[]) {
      for (const path of ['/products', '/dashboard', '/billing/overview']) {
        const x = await call('get', path, t, undefined, headers);
        expect([path, x.status, code(x), x.body.error?.details?.feature]).toEqual([path, 403, 'PLAN_REQUIRED', 'mobile.access']);
      }
    }
    const made = await call('post', '/customers', t, { name: 'Forged' });
    expect([made.status, code(made)]).toEqual([403, 'PLAN_REQUIRED']);
    // Nor can a browser session be used by the app.
    expect(code(await call('get', '/products', s.t, undefined, phone))).toBe('PLAN_REQUIRED');
    // The account itself, the reason and leaving stay open.
    expect((await call('get', '/auth/me', t, undefined, phone)).status).toBe(200);
    const offer = await good(call('get', '/plan-offers/mobile.access', t, undefined, phone));
    expect(offer.offers).toEqual([expect.objectContaining({ kind: 'plan', name: 'Growth' })]);
    // The web is unaffected.
    expect((await call('get', '/products', s.t)).status).toBe(200);
  });

  it('keeps being refused after the session is renewed', async () => {
    const s = await shop('starter');
    const first = (await signIn(s, phone)).body.refreshToken as string;
    const r = await api().post(`${V}/auth/refresh`).set(phone).send({ refreshToken: first });
    expect(r.status).toBe(200);
    expect(code(await call('get', '/products', r.body.accessToken, undefined, { 'x-gdf-client': 'web' }))).toBe('PLAN_REQUIRED');
  });

  it('works on Growth, closes on a move to Starter without losing a record, and opens again', async () => {
    const s = await paying('growth');
    const t = (await signIn(s, phone)).body.accessToken as string;
    const c = await good(call('post', '/customers', t, { name: 'Kept customer' }, phone));
    await good(call('post', '/billing/change-plan', s.t, { planId: starterId, interval: 'monthly' }));
    expect(code(await call('get', '/customers', t, undefined, phone))).toBe('PLAN_REQUIRED');
    expect((await good(call('get', `/customers/${c.id}`, s.t))).customer.name).toBe('Kept customer');
    await good(call('post', '/billing/change-plan', s.t, { planId: growthId, interval: 'monthly' }));
    expect((await call('get', '/customers', t, undefined, phone)).status).toBe(200);
  });

  it('is part of the trial of the chosen plan, and closes with everything else when the trial ends', async () => {
    const s = await shop('growth');
    const t = (await signIn(s, phone)).body.accessToken as string;
    expect((await call('get', '/products', t, undefined, phone)).status).toBe(200);
    await as(s, () => db().subscription.updateMany({ data: { trialEndsAt: new Date(Date.now() - 30 * DAY), currentPeriodEnd: new Date(Date.now() - 30 * DAY) } }));
    expect(code(await call('get', '/products', t, undefined, phone))).toBe('SUBSCRIPTION_INACTIVE');
  });
});

describe('plans', () => {
  it('are hidden when created, whatever their status, until they are published by name', async () => {
    const p = await good(call('post', '/platform/plans', staff, plan({ name: 'Hidden one' })));
    const seen = async () => (await api().get(`${V}/public/catalog`)).body.plans.some((x: Json) => x.code === p.code);
    const s = await paying('growth');
    expect(await seen()).toBe(false);
    expect((await call('post', '/billing/quote', s.t, { planId: p.id, interval: 'monthly' })).status).toBeGreaterThanOrEqual(400);
    expect((await call('post', '/billing/change-plan', s.t, { planId: p.id, interval: 'monthly' })).status).toBeGreaterThanOrEqual(400);
    const reg = await api().post(`${V}/auth/register`).send({ planCode: p.code, organization: { name: 'Sneaky', industry: 'retail', city: 'Salem', state: 'Tamil Nadu' }, owner: { name: 'Owner', email: `x-${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD } });
    expect(reg.status).toBeGreaterThanOrEqual(400);
    expect((await call('post', `/platform/plans/${p.id}/publish`, staff, { confirmName: 'Other' })).status).toBe(422);
    await good(call('post', `/platform/plans/${p.id}/publish`, staff, { confirmName: 'Hidden one' }));
    expect(await seen()).toBe(true);
    await good(call('post', `/platform/plans/${p.id}/unpublish`, staff));
    expect(await seen()).toBe(false);
  });

  it('cannot be published with features that are not approved, also not by a later edit', async () => {
    const pro = await good(call('post', '/platform/plans', staff, plan({ name: 'Professional', features: APPROVED_FEATURES.professional })));
    const r = await call('post', `/platform/plans/${pro.id}/publish`, staff, { confirmName: 'Professional' });
    expect([r.status, r.body.error.details.features]).toEqual([409, ['api.public_access', 'api.webhooks', 'api.calls']]);
    const p = await good(call('post', '/platform/plans', staff, plan({ name: 'Plain' })));
    await good(call('post', `/platform/plans/${p.id}/publish`, staff, { confirmName: 'Plain' }));
    expect((await call('patch', `/platform/plans/${p.id}`, staff, { features: { 'api.public_access': true } })).status).toBe(409);
    expect((await call('post', '/platform/plans', staff, plan({ features: { 'ai.assistant': true } }))).status).toBe(422);
    expect((await call('post', '/platform/plans', staff, plan({ features: { nonsense: true } }))).status).toBe(422);
  });

  it('leave their customers alone when archived or reduced, and give additions only on request', async () => {
    const p = await good(call('post', '/platform/plans', staff, plan({ name: 'Old', features: { 'mobile.access': true, 'storage.files_mb': 100 }, limits: { users: 5, branches: 2, warehouses: 2 } })));
    const s = await shop('growth');
    await good(call('put', `/platform/tenants/${s.org}/subscription`, staff, { planId: p.id, status: 'active', interval: 'monthly', currentPeriodEnd: new Date(Date.now() + 30 * DAY).toISOString() }));
    await good(call('patch', `/platform/plans/${p.id}`, staff, { features: { 'storage.files_mb': 50, 'automation.approvals': true }, limits: { users: 9, branches: 1, warehouses: 2 } }));
    const sub = () => as(s, () => db().subscription.findFirstOrThrow());
    expect((await sub()).features).toEqual({ 'mobile.access': true, 'storage.files_mb': 100 });
    expect(await good(call('post', `/platform/plans/${p.id}/apply-additions`, staff))).toEqual({ customers: 1, changed: 1 });
    expect(await sub()).toMatchObject({ usersLimit: 9, branchesLimit: 2, features: { 'mobile.access': true, 'automation.approvals': true, 'storage.files_mb': 100 } });
    expect(await good(call('post', `/platform/plans/${p.id}/apply-additions`, staff))).toEqual({ customers: 1, changed: 0 });
    await good(call('patch', `/platform/plans/${p.id}`, staff, { status: 'archived' }));
    expect((await call('get', '/branches', s.t)).status).toBe(200);
  });

  it('and everything else of the platform are out of reach for a business owner and for support staff', async () => {
    const s = await shop('growth');
    const support = await createPlatformUser('support');
    for (const t of [s.t, support]) {
      for (const [m, path, body] of [
        ['post', '/platform/plans', plan()], ['patch', `/platform/plans/${growthId}`, { priceMonthlyMinor: 1 }], ['post', `/platform/plans/${growthId}/unpublish`, {}], ['post', '/platform/addons', addon()],
        ['post', `/platform/tenants/${s.org}/exceptions`, { feature: 'users', value: null, reason: 'because' }], ['post', `/platform/tenants/${s.org}/usage-corrections`, { meter: 'automation.runs', period: usagePeriod(), quantity: 1, reason: 'because' }],
      ] as const) {
        const r = await call(m, path, t, body);
        expect([path, r.status >= 401 && r.status <= 403], JSON.stringify(r.body)).toEqual([path, true]);
      }
    }
  });
});

describe('moving to a smaller plan', () => {
  it('lists every obstacle beforehand, refuses, and removes nothing', async () => {
    const s = await paying('growth');
    const sup = await good(call('post', '/suppliers', s.t, { name: 'Mill' }));
    await good(call('post', '/branches', s.t, { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
    const branchId = (await good(call('get', '/branches', s.t))).items[0].id;
    const p = await good(call('post', '/products', s.t, { name: 'Shirt', salePriceMinor: 10_000 }));
    await good(call('post', '/purchase-orders', s.t, { supplierId: sup.id, branchId, lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 5000 }] }));
    const q = await good(call('post', '/billing/quote', s.t, { planId: starterId, interval: 'monthly' }));
    expect(q.conflicts.map((c: Json) => c.code).sort()).toEqual(['limit', 'orders']);
    expect(q.losses).toEqual(['Android and iPhone app', 'Purchase orders', 'Approval workflows']);
    expect((await call('post', '/billing/change-plan', s.t, { planId: starterId, interval: 'monthly' })).status).toBe(409);
    expect((await good(call('get', '/branches', s.t))).items).toHaveLength(2);
  });
});

describe('add-ons', () => {
  it('start only with a confirmed payment, once, and add to the plan', async () => {
    const s = await paying('starter');
    const addonId = await onSale();
    const users = async () => (await good(call('get', '/billing/entitlements', s.t))).limits.find((l: Json) => l.id === 'users').limit;
    const headers = { 'Idempotency-Key': randomUUID() };
    const o = await good(call('post', '/billing/addon-orders', s.t, { addonId, quantity: 2 }, headers));
    expect((await good(call('post', '/billing/addon-orders', s.t, { addonId, quantity: 2 }, headers))).order.id).toBe(o.order.id);
    expect(await users()).toBe(2);
    await good(pay(o.invoice.id));
    await pay(o.invoice.id);
    expect(await users()).toBe(12);
    expect(await as(s, () => db().addonSubscription.count())).toBe(1);
    // Two of three are taken.
    expect((await call('post', '/billing/addon-quote', s.t, { addonId, quantity: 2 })).status).toBe(422);
  });

  it('are renewed with the subscription, end with the period when removed, and are kept as history', async () => {
    const s = await paying('starter');
    const addonId = await onSale();
    const o = await good(call('post', '/billing/addon-orders', s.t, { addonId }));
    await good(pay(o.invoice.id));
    // Pays everything, then lets the period end.
    const later = async () => {
      for (const i of await as(s, () => db().saasInvoice.findMany({ where: { status: 'due' } }))) await good(pay(i.id));
      const end = await as(s, async () => (await db().subscription.findFirstOrThrow()).currentPeriodEnd);
      await runRenewals(new Date(end.getTime() + 1000));
    };
    await later();
    const lines = await as(s, () => db().saasInvoiceLine.findMany({ where: { kind: 'addon' }, orderBy: { id: 'asc' } }));
    expect(lines).toHaveLength(2);
    const extra = (await good(call('get', '/billing/entitlements', s.t))).addons[0];
    await good(call('post', `/billing/extras/${extra.id}/remove`, s.t));
    await later();
    expect(await as(s, () => db().saasInvoiceLine.count({ where: { kind: 'addon' } }))).toBe(2);
    expect(await as(s, () => db().addonSubscription.findMany())).toEqual([expect.objectContaining({ endsAt: expect.any(Date) })]);
  });

  it('are never sold twice for what the plan has, without a price, before publishing, or when only contracted', async () => {
    const s = await paying('growth');
    const covered = await onSale({ kind: 'feature', name: 'Orders', grants: { 'purchasing.orders': true }, maxQuantity: 1 });
    expect((await call('post', '/billing/addon-orders', s.t, { addonId: covered })).status).toBe(409);
    const draft = await good(call('post', '/platform/addons', staff, addon()));
    expect((await call('post', '/billing/addon-orders', s.t, { addonId: draft.id })).status).toBe(404);
    for (const over of [{ priceMonthlyMinor: null }, { billing: 'contract' }, { grants: { 'api.calls': 1000 } }]) {
      const a = await good(call('post', '/platform/addons', staff, addon(over)));
      expect((await call('post', `/platform/addons/${a.id}/publish`, staff)).status).toBe(409);
    }
  });

  it('that only switch on a feature stop when a new plan brings it', async () => {
    const s = await paying('starter');
    const addonId = await onSale({ kind: 'feature', name: 'Purchase orders', grants: { 'purchasing.orders': true }, maxQuantity: 1 });
    const o = await good(call('post', '/billing/addon-orders', s.t, { addonId }));
    await good(pay(o.invoice.id));
    expect((await good(call('get', '/auth/me', s.t))).heldBack).toEqual([]);
    await good(call('post', '/billing/change-plan', s.t, { planId: growthId, interval: 'monthly' }));
    expect(await as(s, () => db().addonSubscription.count({ where: { endsAt: null } }))).toBe(0);
  });

  it('agreed in a contract are given and ended by TeamGoDevs, without an invoice', async () => {
    const s = await paying('starter');
    const a = await good(call('post', '/platform/addons', staff, addon({ billing: 'contract', kind: 'enterprise', grants: { 'mobile.access': true }, priceMonthlyMinor: null, priceAnnualMinor: null })));
    const given = await good(call('post', `/platform/tenants/${s.org}/addons`, staff, { addonId: a.id, note: 'Contract 7' }));
    const t = (await signIn(s, phone)).body.accessToken as string;
    expect((await call('get', '/products', t, undefined, phone)).status).toBe(200);
    await good(call('post', `/platform/tenants/${s.org}/addons/${given.id}/end`, staff));
    expect(code(await call('get', '/products', t, undefined, phone))).toBe('PLAN_REQUIRED');
    expect(await as(s, () => db().saasInvoiceLine.count({ where: { kind: 'addon' } }))).toBe(0);
  });
});

describe('exceptions', () => {
  it('replace plan and add-ons for one business only, end by themselves, and are on record', async () => {
    const [s, other] = [await paying('starter'), await paying('starter')];
    const at = new Date(Date.now() + 60_000);
    await good(call('post', `/platform/tenants/${s.org}/exceptions`, staff, { feature: 'mobile.access', value: true, reason: 'Pilot shop', endsAt: at.toISOString() }));
    const has = async (x: Shop) => (await good(call('get', '/auth/me', x.t))).entitlements.switches.includes('mobile.access');
    expect([await has(s), await has(other)]).toEqual([true, false]);
    vi.useFakeTimers({ toFake: ['Date'], now: at.getTime() + 1000 });
    try { expect(await has(s)).toBe(false); } finally { vi.useRealTimers(); }
    expect(await as(s, () => db().auditLog.count({ where: { action: 'entitlement.exception_added' } }))).toBe(1);
    expect((await call('post', `/platform/tenants/${s.org}/exceptions`, staff, { feature: 'ai.assistant', value: true, reason: 'Not built' })).status).toBe(422);
  });
});

describe('limits and use', () => {
  it('counts a use once however often it is reported, for one business and month', async () => {
    const [s, other] = [await shop('growth'), await shop('growth')];
    await as(s, async () => { await Promise.all([1, 2, 3].map(() => recordUsage('messages.email', 'mail-1'))); await recordUsage('messages.email', 'mail-2'); });
    const used = async (x: Shop) => (await good(call('get', '/billing/entitlements', x.t))).limits.find((l: Json) => l.id === 'messages.email')?.used;
    expect([await used(s), await used(other)]).toEqual([2, 0]);
    const fix = (quantity: number) => call('post', `/platform/tenants/${s.org}/usage-corrections`, staff, { meter: 'messages.email', period: usagePeriod(), quantity, reason: 'Sent twice by us' });
    await good(fix(-1));
    expect(await used(s)).toBe(1);
    expect((await fix(-5)).status).toBe(422);
    // History is what was counted plus the corrections.
    expect(Number((await as(s, () => db().usageEvent.aggregate({ _sum: { quantity: true } })))._sum.quantity)).toBe(1);
  });

  it('refuses a file that does not fit and keeps the others; two at once cannot both take the last space', async () => {
    const s = await shop('growth');
    await as(s, async () => {
      await db().moduleEntitlement.createMany({ data: [{ moduleId: 'documents', status: 'activated', source: 'manual', activatedAt: new Date() }], skipDuplicates: true });
      const sub = await db().subscription.findFirstOrThrow();
      await db().subscription.update({ where: { id: sub.id }, data: { features: { ...(sub.features as Prisma.JsonObject), 'storage.files_mb': 1 } } });
    });
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(600 * 1024)]);
    const up = (n: string) => api().post(`${V}/documents?entityType=general`).set(auth(s.t)).set('Content-Type', 'image/png').set('X-File-Name', n).send(png);
    const r = await Promise.all([up('a.png'), up('b.png')]);
    expect(r.map((x) => x.status).sort(), JSON.stringify(r.map((x) => x.body))).toEqual([201, 409]);
    expect(r.find((x) => x.status === 409)!.body.error).toMatchObject({ code: 'LIMIT_REACHED', details: { feature: 'storage.files_mb' } });
    expect((await good(call('get', '/documents', s.t))).total).toBe(1);
  });
});

describe('approval workflows', () => {
  const save = async (s: Shop, enabled = true) => call('put', '/customization/workflows/big-orders', s.t, {
    data: { name: 'Big orders', trigger: 'purchase_order.submitted', enabled, actions: [{ type: 'require_approval', approver: { kind: 'role', id: (await good(call('get', '/roles', s.t))).items[0].id } }] },
  });
  it('cannot be switched on without the feature, and keep a business from moving to a plan without it until switched off', async () => {
    const starter = await save(await paying('starter'));
    expect([starter.status, code(starter)], JSON.stringify(starter.body)).toEqual([403, 'PLAN_REQUIRED']);
    const s = await paying('growth');
    await good(save(s));
    const move = () => call('post', '/billing/change-plan', s.t, { planId: starterId, interval: 'monthly' });
    expect((await move()).body.error.message).toContain('Switch off Big orders');
    await good(save(s, false));
    await good(move());
  });
});

describe('recommendations', () => {
  it('come from what the business ran into, name only published things, and stay closed until something changes', async () => {
    const s = await paying('starter');
    expect(code(await call('get', '/purchase-orders', s.t))).toBe('PLAN_REQUIRED');
    const items = async () => (await good(call('get', '/billing/recommendations', s.t))).items as Json[];
    await vi.waitFor(async () => expect((await items()).map((i) => i.key)).toContain('purchasing.orders'));
    const branch = (await items()).find((i) => i.key === 'branches');
    expect(branch).toMatchObject({ state: 'full:1', reason: 'You have reached the limit: 1 of 1 branches.', offers: [{ kind: 'plan', name: 'Growth' }], dataNote: expect.stringContaining('exactly as they are') });
    await good(call('post', '/billing/recommendations/branches/dismiss', s.t, { state: branch.state }));
    expect((await items()).map((i) => i.key)).not.toContain('branches');
    await as(s, () => db().subscription.updateMany({ data: { warehousesLimit: 2, branchesLimit: 0 } }));
    expect((await items()).map((i) => i.key)).toContain('branches');
  });

  it('show prices only to those who see the subscription, and reach TeamGoDevs as totals without names', async () => {
    const s = await paying('starter');
    const role = (await good(call('get', '/roles', s.t))).items.find((r: Json) => r.key === 'cashier').id;
    const email = `c-${randomUUID().slice(0, 8)}@example.test`;
    await good(call('post', '/users', s.t, { name: 'Cashier', email, password: PASSWORD, roleIds: [role], branchAccess: { all: true, branchIds: [] } }));
    const t = (await api().post(`${V}/auth/login`).send({ email, password: PASSWORD })).body.accessToken as string;
    const note = await good(call('get', '/plan-offers/purchasing.orders', t));
    expect(note).toMatchObject({ canDecide: false, offers: expect.arrayContaining([{ kind: 'plan', name: 'Growth' }]) });
    expect(JSON.stringify(note)).not.toContain('Minor');
    const total = await good(call('get', '/platform/upgrade-insights', staff));
    expect(total.features.find((f: Json) => f.id === 'mobile.access').refused).toBeGreaterThan(0);
    expect(JSON.stringify(total)).not.toContain(s.org);
  });
});
