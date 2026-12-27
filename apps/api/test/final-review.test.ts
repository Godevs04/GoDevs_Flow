import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { drainJobs } from '../src/lib/jobs/queue';
import { subscriptionStanding } from '../src/lib/subscription';
import { runWithTenant } from '../src/lib/tenant-context';
import { setDeliveryAdapter } from '../src/modules/customization/delivery.adapters';
import { addInterval, runRenewals } from '../src/modules/platform/billing.service';
import { remindClosures } from '../src/modules/platform/closure-watch';
import { copyOfPlan } from '../src/modules/platform/plans';
import { payOnline, useFakeRazorpay } from './fake-razorpay';
import { api, auth, PASSWORD, registerOrg, roleId, useDatabase } from './helpers';

/** The owner's decisions of 25 December 2026: the limits and prices of Starter and Growth, and a seller without GST. */

useDatabase();
useFakeRazorpay();

const V = '/api/v1';
const LIMITS = { starter: { usersLimit: 3, branchesLimit: 1, warehousesLimit: 2 }, growth: { usersLimit: 15, branchesLimit: 5, warehousesLimit: 10 } };
const PRICES = { starter: { priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000 }, growth: { priceMonthlyMinor: 199_900, priceAnnualMinor: 1_999_000 } };
type Org = Awaited<ReturnType<typeof registerOrg>>;
const ids = { starter: '', growth: '' };
const as = <T,>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const get = async (o: Org, path: string) => (await api().get(V + path).set(auth(o.token)).expect(200)).body;

beforeAll(async () => {
  const modules = ['catalog', 'inventory', 'crm', 'pos', 'purchasing'];
  for (const code of ['starter', 'growth'] as const) {
    const data = { name: code === 'starter' ? 'Starter' : 'Growth', features: APPROVED_FEATURES[code], publishedAt: new Date(), trialDays: 14, includedModules: modules, ...LIMITS[code], ...PRICES[code] };
    ids[code] = (await db().subscriptionPlan.upsert({ where: { code }, update: data, create: { code, ...data } })).id;
  }
});

/** A business that pays for the plan. */
async function paying(code: 'starter' | 'growth', interval: 'monthly' | 'annual' = 'monthly') {
  const o = await registerOrg();
  const r = await api().post(`${V}/billing/subscribe`).set(auth(o.token)).send({ planId: ids[code], interval });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  await payOnline(r.body.invoice.id);
  return { ...o, invoice: r.body.invoice as Record<string, number> & { id: string } };
}

describe('the approved limits, exactly', () => {
  it.each(['starter', 'growth'] as const)('%s: the last user, branch and stock location fits, one more does not', async (code) => {
    const o = await paying(code);
    const role = await roleId(o.token, 'cashier');
    const branch = (await get(o, '/branches')).items[0].id as string;
    const make = {
      users: () => api().post(`${V}/users`).set(auth(o.token)).send({ name: 'One more', email: `${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD, roleIds: [role], branchAccess: { all: true, branchIds: [] } }),
      warehouses: () => api().post(`${V}/warehouses`).set(auth(o.token)).send({ name: `Store ${randomUUID().slice(0, 6)}`, code: randomUUID().slice(0, 6).toUpperCase(), branchId: branch }),
      branches: () => api().post(`${V}/branches`).set(auth(o.token)).send({ name: `Branch ${randomUUID().slice(0, 6)}`, code: randomUUID().slice(0, 6).toUpperCase(), address: { city: 'Erode', state: 'Tamil Nadu' } }),
    };
    const count = { users: () => db().user.count({ where: { status: 'active' } }), branches: () => db().branch.count({ where: { archivedAt: null } }), warehouses: () => db().warehouse.count({ where: { archivedAt: null } }) };
    for (const kind of ['users', 'branches', 'warehouses'] as const) {
      const limit = LIMITS[code][`${kind}Limit`];
      const have = await as(o, count[kind]);
      expect(have).toBeLessThanOrEqual(limit);
      for (let i = have; i < limit; i++) {
        const r = await make[kind]();
        expect(r.status, `${kind} ${i + 1} of ${limit}: ${JSON.stringify(r.body)}`).toBe(201);
      }
      const over = await make[kind]();
      expect([over.status, over.body.error?.code], `${kind} beyond ${limit}`).toEqual([409, 'LIMIT_REACHED']);
      expect(await as(o, count[kind])).toBe(limit);
    }
  });
});

describe('the agreed price', () => {
  it('stays for a present customer when the plan gets dearer or cheaper; a new customer pays the new price', async () => {
    const old = await paying('growth');
    expect(old.invoice.taxableMinor).toBe(199_900);
    await db().subscriptionPlan.update({ where: { id: ids.growth }, data: { priceMonthlyMinor: 299_900, priceAnnualMinor: 2_999_000 } });
    try {
      expect((await get(old, '/billing/overview')).nextRenewal).toMatchObject({ totalMinor: 199_900 });
      const end = (await as(old, () => db().subscription.findFirstOrThrow())).currentPeriodEnd;
      await runRenewals(new Date(end.getTime() + 60_000));
      const [renewal] = await as(old, () => db().saasInvoice.findMany({ where: { reason: 'renewal' } }));
      expect(renewal).toMatchObject({ taxableMinor: 199_900, totalMinor: 199_900 });
      expect((await as(old, () => db().subscription.findFirstOrThrow())).currentPeriodEnd).toEqual(addInterval(end, 'monthly'));
      expect((await paying('growth')).invoice.taxableMinor).toBe(299_900);
    } finally {
      await db().subscriptionPlan.update({ where: { id: ids.growth }, data: PRICES.growth });
    }
  });

  it('is what a change of plan is worked out from, and is replaced by the price of the new plan', async () => {
    const o = await paying('starter');
    await db().subscriptionPlan.update({ where: { id: ids.starter }, data: { priceMonthlyMinor: 149_900 } });
    try {
      const q = await api().post(`${V}/billing/quote`).set(auth(o.token)).send({ planId: ids.growth, interval: 'monthly' });
      expect(q.status, JSON.stringify(q.body)).toBe(200);
      // The whole period is left, so the difference is Growth less the agreed 999, not less today's 1,499.
      expect(q.body.totals.taxableMinor).toBeGreaterThan(99_000);
      expect(q.body.totals.taxableMinor).toBeLessThanOrEqual(100_000);
      const r = await api().post(`${V}/billing/change-plan`).set(auth(o.token)).send({ planId: ids.growth, interval: 'monthly' });
      await payOnline(r.body.invoice.id);
      expect({ ...(await as(o, () => db().subscription.findFirstOrThrow())) }).toMatchObject({ planCode: 'growth', ...PRICES.growth });
    } finally {
      await db().subscriptionPlan.update({ where: { id: ids.starter }, data: PRICES.starter });
    }
  });

  it('is copied like the limits, and one that was never noted falls back to the plan', async () => {
    const plan = await db().subscriptionPlan.findUniqueOrThrow({ where: { id: ids.growth } });
    expect(copyOfPlan(plan)).toMatchObject({ ...PRICES.growth, ...LIMITS.growth });
    const o = await paying('growth', 'annual');
    await as(o, () => db().subscription.updateMany({ data: { priceMonthlyMinor: null, priceAnnualMinor: null } }));
    expect((await get(o, '/billing/overview')).nextRenewal.totalMinor).toBe(1_999_000);
  });
});

describe('a seller who is not registered for GST', () => {
  it.each([0, 1800])('charges none, whatever rate is saved (%i)', async (gstRate) => {
    await db().platformBillingSettings.upsert({ where: { key: 'default' }, update: { gstin: null, gstRate }, create: { gstin: null, gstRate } });
    const { invoice, ...o } = await paying('starter', 'annual');
    const inv = await get(o as Org, `/billing/invoices/${invoice.id}`);
    expect(inv).toMatchObject({ status: 'paid', subtotalMinor: 999_000, taxMinor: 0, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, totalMinor: 999_000 });
    expect(inv.seller.gstin ?? null).toBeNull();
    expect(inv.lines.every((l: { taxRate: number }) => l.taxRate === 0)).toBe(true);
    expect((await get(o as Org, '/billing/overview')).gstRate).toBe(0);
    expect((await api().get(`${V}/public/catalog`)).body.gstRate).toBe(0);
  });

  it('a registered one does, and the prices say so', async () => {
    await db().platformBillingSettings.update({ where: { key: 'default' }, data: { gstin: '33AAAAA0000A1Z5', gstRate: 1800 } });
    const o = await paying('starter');
    expect(o.invoice).toMatchObject({ taxableMinor: 99_900, taxMinor: 17_982, totalMinor: 117_900 });
    expect((await api().get(`${V}/public/catalog`)).body.gstRate).toBe(1800);
  });
});

describe('closing a business', () => {
  const close = (o: { token: string }, name: string) => api().post(`${V}/account/business-closure`).set(auth(o.token)).send({ password: PASSWORD, businessName: name });
  const renewals = (o: Parameters<typeof as>[0]) => as(o, () => db().saasInvoice.count({ where: { reason: 'renewal' } }));
  const subOf = (o: Parameters<typeof as>[0]) => as(o, () => db().subscription.findFirstOrThrow());

  it('makes no new bill, and access lasts until the day of erasing; keeping it goes on as before', async () => {
    const o = await paying('growth');
    const name = (await as(o, () => db().organization.findFirstOrThrow({ select: { name: true } }))).name;
    expect((await close(o, name)).status).toBe(201);
    const { dueAt } = await as(o, () => db().accountDeletionRequest.findFirstOrThrow({ where: { status: 'scheduled' } }));
    const end = (await subOf(o)).currentPeriodEnd;
    // The paid period ends before the 30 days are over.
    const early = new Date(end.getTime() - 25 * 86_400_000);
    await as(o, () => db().subscription.updateMany({ data: { currentPeriodEnd: early } }));
    const day = (n: number) => new Date(early.getTime() + n * 86_400_000);
    await runRenewals(day(1));
    await runRenewals(day(2));
    expect(await renewals(o)).toBe(0);
    const s = await subOf(o);
    expect(s).toMatchObject({ status: 'active', currentPeriodEnd: early, graceEndsAt: dueAt });
    expect(subscriptionStanding(s, new Date(dueAt.getTime() - 60_000))).toBe('grace');
    expect(subscriptionStanding(s, new Date(dueAt.getTime() + 60_000))).toBe('lapsed');

    expect((await api().post(`${V}/account/business-closure/cancel`).set(auth(o.token)).send({})).status).toBe(204);
    await runRenewals(day(3));
    expect(await renewals(o)).toBe(1);
    expect(await subOf(o)).toMatchObject({ currentPeriodStart: early, currentPeriodEnd: addInterval(early, 'monthly'), graceEndsAt: null });
  });

  it('tells TeamGoDevs once when the 30 days are over, without the name of the business', async () => {
    const o = await paying('starter');
    const name = (await as(o, () => db().organization.findFirstOrThrow({ select: { name: true } }))).name;
    await close(o, name);
    const { dueAt, reference } = await as(o, () => db().accountDeletionRequest.findFirstOrThrow({ where: { status: 'scheduled' } }));
    const sent: { to: string; title: string; body: string }[] = [];
    setDeliveryAdapter('email', { configured: true, send: async (to: string, m: { title: string; body: string }) => { sent.push({ to, ...m }); } } as unknown as Parameters<typeof setDeliveryAdapter>[1]);
    try {
      const seller = await db().platformBillingSettings.findFirstOrThrow();
      await db().platformBillingSettings.update({ where: { id: seller.id }, data: { email: 'billing@teamgodevs.test' } });
      await remindClosures(new Date(dueAt.getTime() - 60_000));
      await drainJobs();
      const mine = () => sent.filter((m) => m.title.includes(reference));
      expect(mine()).toHaveLength(0);
      for (let i = 0; i < 2; i++) { await remindClosures(new Date(dueAt.getTime() + 60_000)); await drainJobs(); }
      expect(mine()).toEqual([expect.objectContaining({ to: 'billing@teamgodevs.test' })]);
      expect(JSON.stringify(mine())).not.toContain(name);
    } finally { setDeliveryAdapter('email', null); }
  });
});
