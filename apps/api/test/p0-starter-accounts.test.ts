/** Starter: simple money screens over the full double-entry books, which are complete on the day of an upgrade. */
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, createPlatformUser, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, path: string, body: object = {}) => api().post(V + path).set(auth(t)).send(body);
const read = (t: string, path: string) => api().get(V + path).set(auth(t));
async function made(r: PromiseLike<{ status: number; body: Json }>): Promise<Json> {
  const x = await r;
  if (x.status >= 300) throw new Error(`${x.status} ${JSON.stringify(x.body)}`);
  return x.body;
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

beforeAll(async () => {
  const limits = { usersLimit: 5, branchesLimit: 3, warehousesLimit: 6 };
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 100, priceAnnualMinor: 1000, includedModules: ['catalog', 'crm', 'inventory', 'pos', 'purchasing'], ...limits } });
  for (const code of ['enterprise', 'professional']) await db().subscriptionPlan.create({ data: { code, name: code, features: APPROVED_FEATURES.enterprise, selfService: false, priceMonthlyMinor: 900, priceAnnualMinor: 9000, includedModules: ['pos'], ...limits } });
});

const register = (planCode: string) => post('', '/auth/register', {
  organization: { name: `Shop ${randomUUID().slice(0, 6)}`, industry: 'retail', city: 'Coimbatore', state: 'Tamil Nadu', gstin: '33AAACT1234F1Z5' },
  owner: { name: 'Shop Owner', email: `o-${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD }, planCode,
});
async function starter() {
  const r = await made(register('starter'));
  const t = r.accessToken as string;
  for (const m of ['catalog', 'crm', 'inventory', 'pos', 'purchasing']) await made(post(t, `/modules/${m}/activate`));
  const branchId = (await made(read(t, '/branches'))).items[0].id as string;
  const warehouseId = (await made(read(t, '/warehouses'))).items[0].id as string;
  const p = await product(t, { name: 'Shirt', salePriceMinor: 105_000, taxRate: 500, priceIncludesTax: true });
  await openingStock(t, warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 50_000 }]);
  return { t, orgId: r.session.organization.id as string, branchId, productId: p.id };
}
type Shop = Awaited<ReturnType<typeof starter>>;
async function trade(s: Shop, branchId = s.branchId) {
  const c = await made(post(s.t, '/customers', { name: 'Credit customer', phone: `98${Math.floor(1e7 + Math.random() * 8.9e7)}`, creditLimitMinor: 1_000_000 }));
  const line = [{ productId: s.productId, qtyMilli: 1000 }];
  await made(post(s.t, '/sales', { branchId, lines: line, payments: [{ method: 'cash', amountMinor: 105_000 }] }));
  await made(post(s.t, '/sales', { branchId, lines: line, customerId: c.id, payments: [] }));
  const heads = await made(read(s.t, '/expenses/categories'));
  await made(post(s.t, '/expenses', { date: today(), accountId: heads.items[0].id, amountMinor: 11_800, taxMinor: 1_800, method: 'cash', branchId }));
}

describe('Starter', () => {
  it('bills, buys and records expenses without the accounting module', async () => {
    const s = await starter();
    await trade(s);
    const sup = await made(post(s.t, '/suppliers', { name: 'Mill', gstin: '33ABCDE1234F1Z5' }));
    const bought = await made(post(s.t, '/purchases', { supplierId: sup.id, branchId: s.branchId, lines: [{ productId: s.productId, qtyMilli: 1000, unitPriceMinor: 40_000, taxRate: 500 }] }));
    const m = await made(read(s.t, '/money/summary'));
    expect(m).toMatchObject({
      moneyInMinor: 105_000, moneyOutMinor: 11_800, cashMinor: 93_200, bankMinor: 0, expensesMinor: 11_800,
      owedToYou: { totalMinor: 105_000, count: 1 }, youOwe: { totalMinor: 42_000, count: 1 },
      gst: { outputTaxMinor: 10_000, inputTaxMinor: 0, waitingTaxMinor: 2_000, netPayableMinor: 10_000, expenseTaxMinor: 1_800 },
    });
    // Starter has no accounting module, and claims all the same.
    const c = (await made(read(s.t, `/gst-credits?receiptId=${bought.id}`))).items[0];
    await made(post(s.t, '/gst-credits/claim', { items: [{ creditId: c.id, amountMinor: 2_000 }], returnMonth: today().slice(0, 7), received: true, forBusiness: true, seenOnPortal: true }));
    expect((await made(read(s.t, '/money/summary'))).gst).toMatchObject({ outputTaxMinor: 10_000, inputTaxMinor: 2_000, waitingTaxMinor: 0, netPayableMinor: 8_000 });
    expect(m.owedToYou.top[0]).toMatchObject({ name: 'Credit customer', amountMinor: 105_000 });
  });

  it('shows the simple screens and refuses the accounting ones, in the menu and on the server', async () => {
    const s = await starter();
    const me = await made(read(s.t, '/auth/me'));
    const paths = me.navigation.map((n: Json) => n.path);
    expect(paths).toEqual(expect.arrayContaining(['/app/money', '/app/expenses']));
    for (const p of ['/app/accounts', '/app/journals', '/app/financials', '/app/bank', '/app/assets', '/app/periods']) expect(paths).not.toContain(p);
    for (const p of ['/accounts', '/journals', '/financials/profit-loss', '/financials/gst', '/books/periods', '/bank/accounts', '/assets']) {
      const r = await read(s.t, p);
      expect([p, r.status, r.body.error?.code]).toEqual([p, 403, 'MODULE_INACTIVE']);
    }
    // Categories carry names only: no balances of the books.
    expect(Object.keys((await made(read(s.t, '/expenses/categories'))).items[0]).sort()).toEqual(['code', 'id', 'name']);
  });

  it('has complete, balanced books on the day accounting is added', async () => {
    const s = await starter();
    await trade(s);
    await runWithTenant({ organizationId: s.orgId }, () => db().moduleEntitlement.create({ data: { moduleId: 'accounting', status: 'available', source: 'manual' } }));
    await made(post(s.t, '/modules/accounting/activate'));
    const tb = await made(read(s.t, '/financials/trial-balance'));
    expect(tb.totals.balanced).toBe(true);
    const pl = await made(read(s.t, '/financials/profit-loss'));
    expect(pl.revenueMinor).toBe(200_000);
    const cash = await made(read(s.t, '/financials/cash-flow'));
    const m = await made(read(s.t, '/money/summary'));
    expect(cash.closingMinor).toBe(m.cashMinor + m.bankMinor);
    const gst = await made(read(s.t, '/financials/gst'));
    expect(m.gst.netPayableMinor).toBe(gst.netPayableMinor);
  });

  it('keeps the summary to the branches a person works at, and to people who may see it', async () => {
    const s = await starter();
    const second = await made(post(s.t, '/branches', { name: 'Second', code: 'SEC' }));
    await trade(s);
    const staff = async (role: string) => {
      const email = `${role}-${randomUUID().slice(0, 6)}@example.test`;
      await made(post(s.t, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(s.t, role)], branchAccess: { all: false, branchIds: [second.id] } }));
      return login(email);
    };
    const manager = await staff('branch_manager');
    const m = await made(read(manager, '/money/summary'));
    expect(m).toMatchObject({ moneyInMinor: 0, moneyOutMinor: 0, expensesMinor: 0, cashMinor: null, owedToYou: { totalMinor: 0 }, gst: { outputTaxMinor: 0, expenseTaxMinor: 0 } });
    expect((await read(manager, `/money/summary?branchId=${s.branchId}`)).status).toBe(403);
    expect((await read(await staff('cashier'), '/money/summary')).status).toBe(403);
  });

  it('loses the money screens with the subscription, and is told why', async () => {
    const s = await starter();
    await runWithTenant({ organizationId: s.orgId }, () => db().subscription.updateMany({ data: { status: 'suspended' } }));
    const r = await read(s.t, '/expenses');
    expect([r.status, r.body.error.code]).toEqual([402, 'SUBSCRIPTION_INACTIVE']);
  });
});

describe('plans on sale', () => {
  it('advertises Starter and Growth only, and no industry pack yet', async () => {
    const c = await made(api().get(`${V}/public/catalog`));
    expect(c.plans.map((p: Json) => p.code).sort()).toEqual(['growth', 'starter']);
    expect(c.modules.filter((m: Json) => m.category === 'industry')).toEqual([]);
  });

  it('refuses to start, quote or switch to a plan that is not for sale, while TeamGoDevs can still assign it', async () => {
    for (const code of ['enterprise', 'professional']) expect((await register(code)).status).toBe(422);
    const s = await starter();
    const plan = await db().subscriptionPlan.findUniqueOrThrow({ where: { code: 'enterprise' } });
    for (const path of ['quote', 'subscribe', 'change-plan']) expect([path, (await post(s.t, `/billing/${path}`, { planId: plan.id, interval: 'monthly' })).status]).toEqual([path, 409]);
    expect((await made(read(s.t, '/billing/overview'))).plans.map((p: Json) => p.code).sort()).toEqual(['growth', 'starter']);
    const staff = await createPlatformUser();
    await made(api().put(`${V}/platform/tenants/${s.orgId}/subscription`).set(auth(staff)).send({ planId: plan.id, status: 'active', interval: 'monthly', currentPeriodEnd: new Date(Date.now() + 86_400_000 * 30).toISOString(), reason: 'Contract 1' }));
    expect((await made(read(s.t, '/billing/overview'))).plans.map((p: Json) => p.code)).toContain('enterprise');
  });
});
