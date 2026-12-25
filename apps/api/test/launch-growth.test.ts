/** Gaps closed before the public trial: short orders, changing plan after a lapse, room for photos, and what is not on sale. */
import { randomUUID } from 'node:crypto';
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { beforeAll, describe, expect, it } from 'vitest';
import { db, inTransaction } from '../src/db/client';
import { lockSubscription } from '../src/modules/platform/billing.service';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const ok = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };

beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14, includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing'], usersLimit: 20, branchesLimit: 2, warehousesLimit: 3 } });
});
const starterId = async () => (await db().subscriptionPlan.findFirstOrThrow({ where: { code: 'starter' } })).id;

/** An order for 10, of which `got` arrived. */
async function order(o: { token: string; branchId: string }, got: number) {
  const supplierId = (await ok(post(o.token, '/suppliers', { name: 'Kovai Traders', phone: '9842200000' }))).id as string;
  const p = await product(o.token, { name: `Item ${randomUUID().slice(0, 5)}`, salePriceMinor: 5_000, taxRate: 0 });
  const line = (qtyMilli: number) => [{ productId: p.id, qtyMilli, unitPriceMinor: 2_000 }];
  const po = await ok(post(o.token, '/purchase-orders', { supplierId, branchId: o.branchId, lines: line(10_000) }));
  await ok(post(o.token, `/purchase-orders/${po.id}/approve`));
  const receive = (q: number) => post(o.token, '/purchases', { supplierId, branchId: o.branchId, purchaseOrderId: po.id, supplierInvoiceNo: `B-${randomUUID().slice(0, 6)}`, lines: line(q) });
  const receipt = got ? await ok(receive(got * 1000)) : null;
  return { id: po.id as string, receive, receipt };
}
async function readyOrg() {
  const o = await registerOrg({ industry: 'wholesale' });
  return { ...o, branchId: (await get(o.token, '/branches')).body.items[0].id as string };
}

describe('an order of which the rest is not coming', () => {
  it('is closed once, takes nothing more, and opens again when a receipt of it is cancelled', async () => {
    const o = await businessOrg();
    const po = await order(o, 6);
    expect((await post(o.token, `/purchase-orders/${po.id}/cancel`)).status).toBe(409);
    const both = await Promise.all([post(o.token, `/purchase-orders/${po.id}/close`, { reason: 'Out of stock' }), post(o.token, `/purchase-orders/${po.id}/close`, { reason: 'Out of stock' })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const closed = (await get(o.token, `/purchase-orders/${po.id}`)).body;
    expect(closed).toMatchObject({ status: 'closed', lines: [{ qtyMilli: 10_000, receivedQtyMilli: 6_000 }] });
    expect((await po.receive(4000)).status).toBe(409);
    await ok(post(o.token, `/purchases/${po.receipt.id}/void`, { reason: 'Entered twice' }));
    expect((await get(o.token, `/purchase-orders/${po.id}`)).body.status).toBe('approved');
    const log = await runWithTenant({ organizationId: o.orgId }, () => db().auditLog.findMany({ where: { action: 'purchase_order.closed' } }));
    expect(log.map((l) => l.summary)).toEqual([expect.stringContaining('1 item not fully received: Out of stock')]);
  });

  it('cannot be closed before anything came, by another business, or without the right', async () => {
    const [o, other] = [await businessOrg(), await businessOrg()];
    const [none, part] = [await order(o, 0), await order(o, 3)];
    expect((await post(o.token, `/purchase-orders/${none.id}/close`)).status).toBe(409);
    expect((await post(other.token, `/purchase-orders/${part.id}/close`)).status).toBe(404);
    const email = `c-${randomUUID().slice(0, 8)}@example.test`;
    await ok(post(o.token, '/users', { name: 'Till', email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } }));
    expect((await post(await login(email), `/purchase-orders/${part.id}/close`)).status).toBe(403);
    expect((await get(o.token, `/purchase-orders/${part.id}`)).body.status).toBe('partially_received');
  });

  it('no longer stands in the way of Starter', async () => {
    const o = await readyOrg();
    const po = await order(o, 6);
    const move = async () => await post(o.token, '/billing/change-plan', { planId: await starterId(), interval: 'monthly' });
    const blocked = await move();
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain('Receive, close or cancel');
    await ok(post(o.token, `/purchase-orders/${po.id}/close`));
    expect((await move()).status).toBeLessThan(300);
  });
});

describe('after a trial has ended', () => {
  it('Starter can be chosen with an order still open, which stays stored', async () => {
    const o = await readyOrg();
    const po = await order(o, 6);
    const past = new Date(Date.now() - 40 * 86_400_000);
    await runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data: { trialEndsAt: past, currentPeriodEnd: past } }));
    expect((await get(o.token, `/purchase-orders/${po.id}`)).status).toBe(402);
    const r = await post(o.token, '/billing/subscribe', { planId: await starterId(), interval: 'monthly' });
    const alt = r.status === 404 ? await post(o.token, '/billing/change-plan', { planId: await starterId(), interval: 'monthly' }) : r;
    expect(alt.status, JSON.stringify(alt.body)).toBeLessThan(300);
    expect(await runWithTenant({ organizationId: o.orgId }, () => db().purchaseOrder.findMany({ select: { status: true } }))).toEqual([{ status: 'partially_received' }]);
  });
});

describe('photos of items', () => {
  const png = (bytes: number) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(bytes - 8, 1)]);
  const put = (t: string, id: string, b: Buffer) => api().put(`${V}/products/${id}/photo`).set(auth(t)).set('content-type', 'image/png').set('x-file-name', 'photo.png').send(b);
  it('take room, give it back, and are refused when it is full, keeping the earlier photo', async () => {
    const o = await businessOrg();
    await runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data: { features: { ...APPROVED_FEATURES.growth, 'storage.files_mb': 1 } } }));
    const used = async () => (await get(o.token, '/billing/entitlements')).body.limits.find((l: Json) => l.id === 'storage.files_mb').used;
    const [a, b] = [await product(o.token, { name: 'Lamp', salePriceMinor: 100 }), await product(o.token, { name: 'Fan', salePriceMinor: 100 })];
    await ok(put(o.token, a.id, png(700_000)));
    expect(await used()).toBe(1);
    const refused = await put(o.token, b.id, png(700_000));
    expect(refused.body.error, JSON.stringify(refused.body)).toMatchObject({ code: 'LIMIT_REACHED' });
    // Variants start without the photo, so they take no room.
    await ok(post(o.token, `/products/${a.id}/variants`, { attributes: { Size: ['S', 'L'] }, priceDeltaMinor: { L: 50 } }));
    const rows = await runWithTenant({ organizationId: o.orgId }, () => db().product.findMany({ where: { attributes: { not: { equals: null as never } } }, select: { imageBytes: true, salePriceMinor: true }, orderBy: { salePriceMinor: 'asc' } }));
    expect(rows.map((r) => ({ ...r }))).toMatchObject([{ imageBytes: null, salePriceMinor: 100 }, { imageBytes: null, salePriceMinor: 150 }]);
    expect(JSON.stringify((await get(o.token, '/products')).body)).not.toContain('imageBytes');
    // Replacing counts only the difference.
    const url = (await ok(put(o.token, a.id, png(900_000)))).imageUrl as string;
    expect((await put(o.token, a.id, png(1_200_000))).body.error.code).toBe('LIMIT_REACHED');
    expect((await api().get(url)).status).toBe(200);
    expect((await api().delete(`${V}/products/${a.id}/photo`).set(auth(o.token))).status).toBeLessThan(300);
    await ok(put(o.token, b.id, png(700_000)));
  });
});

describe('what is not on sale', () => {
  it('is neither described nor offered: features that are not built or in no plan, and packs of other trades', async () => {
    const o = await readyOrg();
    for (const f of ['portal.customer', 'automation.advanced', 'ai.assistant', 'branding.white_label']) {
      expect((await get(o.token, `/plan-offers/${f}`)).status, f).toBe(404);
      expect((await post(o.token, `/plan-offers/${f}/followed`)).status, f).toBe(404);
    }
    const e = (await get(o.token, '/billing/entitlements')).body;
    expect([...e.features, ...e.limits].map((x: Json) => x.id).filter((id: string) => /^(api|ai|branding|portal|infrastructure)\./.test(id))).toEqual([]);
    const market = (await get(o.token, '/marketplace')).body.items as Json[];
    expect(market.length).toBeGreaterThan(0);
    expect(market.filter((m) => m.category === 'industry')).toEqual([]);
    expect((await get(o.token, '/modules')).body.items.filter((m: Json) => m.category === 'industry')).toEqual([]);
    // A trade's own pack stays visible to that trade.
    const s = await registerOrg({ industry: 'supermarket' });
    expect((await get(s.token, '/modules')).body.items.filter((m: Json) => m.category === 'industry').map((m: Json) => m.moduleId)).toEqual(['supermarket']);
    expect((await post(o.token, '/marketplace/orders', { moduleId: 'supermarket' })).status).toBe(409);
  });
});

describe('while the plan is being changed', () => {
  it('a new user and a module wait for it, and are judged by what is true afterwards', async () => {
    const o = await readyOrg();
    const role = await roleId(o.token, 'cashier');
    const answered: string[] = [];
    const send = (name: string, p: string, b: object) => post(o.token, p, b).then((r) => { answered.push(name); return r; });
    let user: ReturnType<typeof send> | undefined;
    let module: ReturnType<typeof send> | undefined;
    await runWithTenant({ organizationId: o.orgId }, () => inTransaction(async (tx) => {
      await lockSubscription(o.orgId);
      user = send('user', '/users', { name: 'Late', email: `late-${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD, roleIds: [role], branchAccess: { all: true, branchIds: [] } });
      module = send('module', '/modules/pos/activate', {});
      await new Promise((r) => setTimeout(r, 1_500));
      expect(answered).toEqual([]);
      await tx.subscription.updateMany({ data: { status: 'cancelled' } });
    }));
    expect((await module!).body.error?.code).toBe('SUBSCRIPTION_INACTIVE');
    expect((await user!).status).toBe(201);
  });
});
