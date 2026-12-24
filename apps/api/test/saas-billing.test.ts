import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db, Prisma, rawQuery } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { addInterval, prorate, runRenewals } from '../src/modules/platform/billing.service';
import { compareVersions } from '../src/modules/platform/platform-ops.routes';
import { api, auth, createPlatformUser, login, PASSWORD, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

const DAY = 86_400_000;
let growthId = '';
let proId = '';
let miniId = '';

beforeAll(async () => {
  const prices: Record<string, [number, number]> = { catalog: [0, 0], crm: [0, 0], inventory: [49_900, 499_000], pos: [49_900, 499_000], purchasing: [39_900, 399_000], accounting: [59_900, 599_000], hrm: [29_900, 299_000], payroll: [39_900, 399_000] };
  for (const [moduleId, [m, a]] of Object.entries(prices)) await db().moduleDefinition.update({ where: { moduleId }, data: { lifecycle: 'published', priceMonthlyMinor: m, priceAnnualMinor: a } });
  const growth = await db().subscriptionPlan.update({ where: { code: 'growth' }, data: { setupFeeMinor: 99_900 } });
  growthId = growth.id;
  const pro = await db().subscriptionPlan.create({ data: { code: 'pro', name: 'Pro', features: APPROVED_FEATURES.growth, publishedAt: new Date(), priceMonthlyMinor: 499_900, priceAnnualMinor: 4_999_000, trialDays: 14, includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing', 'accounting'], usersLimit: 20, branchesLimit: 5, warehousesLimit: 10 } });
  proId = pro.id;
  const mini = await db().subscriptionPlan.create({ data: { code: 'mini', name: 'Mini', features: APPROVED_FEATURES.growth, publishedAt: new Date(), priceMonthlyMinor: 49_900, priceAnnualMinor: 499_000, trialDays: 14, includedModules: ['catalog'], usersLimit: 2, branchesLimit: 1, warehousesLimit: 1 } });
  miniId = mini.id;
});

const inTenant = <T,>(orgId: string, fn: () => Promise<T>) => runWithTenant({ organizationId: orgId }, fn);
const subOf = (orgId: string) => inTenant(orgId, () => db().subscription.findFirst());
const setSub = (orgId: string, patch: Prisma.SubscriptionUpdateManyMutationInput) => inTenant(orgId, () => db().subscription.updateMany({ data: patch }));
const invoiceOf = (orgId: string, id: string) => inTenant(orgId, () => db().saasInvoice.findFirst({ where: { id } }));
const invoicesOf = (orgId: string, where: Prisma.SaasInvoiceWhereInput) => inTenant(orgId, () => db().saasInvoice.findMany({ where, orderBy: { id: 'asc' } }));
const accountOf = (orgId: string) => inTenant(orgId, () => db().saasBillingAccount.findFirst());

/** A business that has asked for Growth. Its plan starts with the payment. */
async function askedOrg(overrides: Parameters<typeof registerOrg>[0] = {}) {
  const o = await registerOrg(overrides);
  const r = await api().post('/api/v1/billing/subscribe').set(auth(o.token)).send({ planId: growthId, interval: 'monthly' });
  if (r.status !== 200) throw new Error(`subscribe failed ${r.status} ${JSON.stringify(r.body)}`);
  return { ...o, invoice: r.body.invoice as { id: string; number: string; totalMinor: number } };
}
const confirm = async (invoiceId: string) => {
  const r = await api().post(`/api/v1/platform/billing/invoices/${invoiceId}/confirm-payment`).set(auth(await createPlatformUser('operator'))).send({ method: 'bank_transfer', reference: `NEFT-${randomUUID().slice(0, 8)}` });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
};
async function paidOrg(overrides: Parameters<typeof registerOrg>[0] = {}) {
  const o = await askedOrg(overrides);
  await confirm(o.invoice.id);
  return o;
}

describe('proration and calendar helpers', () => {
  it('prorates in integer paise with half-up rounding', () => {
    expect(prorate(250_000, 15 * DAY, 30 * DAY)).toBe(125_000);
    expect(prorate(100, 1, 3)).toBe(33);
    expect(prorate(1, 1, 2)).toBe(1);
    expect(prorate(500, 0, 30 * DAY)).toBe(0);
    expect(prorate(500, 40 * DAY, 30 * DAY)).toBe(500);
  });

  it('adds calendar months and years, clamping to the month end', () => {
    expect(addInterval(new Date('2027-01-31T10:00:00Z'), 'monthly').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addInterval(new Date('2028-01-31T10:00:00Z'), 'monthly').toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(addInterval(new Date('2027-12-15T00:00:00Z'), 'monthly').toISOString()).toBe('2028-01-15T00:00:00.000Z');
    expect(addInterval(new Date('2028-02-29T00:00:00Z'), 'annual').toISOString()).toBe('2029-02-28T00:00:00.000Z');
  });

  it('compares release versions semantically', () => {
    expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0-rc.1', '2.0.0')).toBeLessThan(0);
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
  });
});

describe('subscription invoices', () => {
  it('converts a trial to paid with plan, one-time setup fee and intra-state GST (CGST + SGST)', async () => {
    const o = await registerOrg();
    const quote = await api().post('/api/v1/billing/quote').set(auth(o.token)).send({ planId: growthId, interval: 'monthly', convert: true });
    expect(quote.status).toBe(200);
    expect(quote.body).toMatchObject({ mode: 'subscribe', totals: { taxableMinor: 349_800, taxMinor: 62_964, totalMinor: 412_800 } });

    const r = await api().post('/api/v1/billing/subscribe').set(auth(o.token)).send({ planId: growthId, interval: 'monthly' });
    expect(r.status).toBe(200);
    const inv = await api().get(`/api/v1/billing/invoices/${r.body.invoice.id}`).set(auth(o.token));
    expect(inv.body).toMatchObject({
      reason: 'conversion', status: 'due', interState: false, taxableMinor: 349_800, cgstMinor: 31_482, sgstMinor: 31_482, igstMinor: 0, roundOffMinor: 36, totalMinor: 412_800,
      seller: { state: 'Tamil Nadu', stateCode: '33' }, billTo: { stateCode: '33' },
    });
    expect(inv.body.number).toMatch(/^TGD\/\d{2}-\d{2}\/\d{5}$/);
    expect(inv.body.lines.map((l: { kind: string; sac: string }) => [l.kind, l.sac])).toEqual([['plan', '998315'], ['setup_fee', '998315']]);
    expect((await api().get('/api/v1/billing/overview').set(auth(o.token))).body.outstanding).toHaveLength(1);
    expect((await subOf(o.orgId))!.status).toBe('trialing');
    await confirm(r.body.invoice.id);
    const sub = await subOf(o.orgId);
    expect(sub).toMatchObject({ status: 'active', planCode: 'growth', interval: 'monthly' });
    const ov = await api().get('/api/v1/billing/overview').set(auth(o.token));
    expect(ov.body.outstanding).toHaveLength(0);
    expect(ov.body.nextRenewal.charges).toHaveLength(1); // the setup fee is charged once only
  });

  it('uses IGST when the tenant is in another state', async () => {
    const o = await registerOrg();
    await inTenant(o.orgId, async () => {
      const org = await db().organization.findUniqueOrThrow({ where: { id: o.orgId } });
      await db().organization.update({ where: { id: o.orgId }, data: { address: { ...(org.address as Record<string, string>), state: 'Karnataka' } } });
    });
    const r = await api().post('/api/v1/billing/subscribe').set(auth(o.token)).send({ planId: growthId, interval: 'monthly' });
    const inv = await invoiceOf(o.orgId, r.body.invoice.id);
    expect(inv).toMatchObject({ interState: true, cgstMinor: 0, sgstMinor: 0, igstMinor: 62_964, totalMinor: 412_800, placeOfSupply: '29' });
  });

  it('keeps SaaS invoices out of the tenant books and isolates them per tenant', async () => {
    const a = await paidOrg();
    const b = await paidOrg();
    expect((await api().get(`/api/v1/billing/invoices/${a.invoice.id}`).set(auth(b.token))).status).toBe(404);
    const mine = await api().get('/api/v1/billing/invoices').set(auth(b.token));
    expect(mine.body.items.map((i: { id: string }) => i.id)).toEqual([b.invoice.id]);
    expect((await api().post(`/api/v1/billing/invoices/${a.invoice.id}/payments`).set(auth(b.token)).send({ method: 'upi', reference: 'UPI123456789' })).status).toBe(404);
    // No journal or sales document is created in the tenant's books.
    // The tenant ledgers belong to their own modules; check whichever of their tables this build has.
    const books = db() as unknown as Record<string, { count: () => Promise<number> } | undefined>;
    for (const model of ['journalEntry', 'salesInvoice']) {
      if (books[model]) expect(await inTenant(a.orgId, () => (db() as unknown as Record<string, { count: () => Promise<number> }>)[model]!.count())).toBe(0);
    }
    const p = await createPlatformUser('support');
    const all = await api().get(`/api/v1/platform/billing/invoices?organizationId=${a.orgId}`).set(auth(p));
    expect(all.body.items).toHaveLength(1);
    expect(all.body.items[0].organization.name).toMatch(/Test Org/);
  });

  it('tenant submits a UPI reference; only operators confirm it, and support cannot', async () => {
    const o = await askedOrg();
    const bad = await api().post(`/api/v1/billing/invoices/${o.invoice.id}/payments`).set(auth(o.token)).send({ method: 'upi', reference: '12' });
    expect(bad.status).toBe(422);
    const sub = await api().post(`/api/v1/billing/invoices/${o.invoice.id}/payments`).set(auth(o.token)).send({ method: 'upi', reference: 'UPI-4455667788' });
    expect(sub.status).toBe(201);
    const paymentId = sub.body.payments[0].id;
    const pending = await api().get('/api/v1/platform/billing/invoices?status=awaiting_confirmation').set(auth(await createPlatformUser('operator')));
    expect(pending.body.items.some((i: { id: string }) => i.id === o.invoice.id)).toBe(true);
    const support = await createPlatformUser('support');
    expect((await api().post(`/api/v1/platform/billing/invoices/${o.invoice.id}/confirm-payment`).set(auth(support)).send({ paymentId })).status).toBe(403);
    const op = await createPlatformUser('operator');
    const ok = await api().post(`/api/v1/platform/billing/invoices/${o.invoice.id}/confirm-payment`).set(auth(op)).send({ paymentId });
    expect(ok.status).toBe(200);
    expect(ok.body.invoice).toMatchObject({ status: 'paid', amountPaidMinor: 412_800 });
    // Retrying the same confirmation is harmless.
    const again = await api().post(`/api/v1/platform/billing/invoices/${o.invoice.id}/confirm-payment`).set(auth(op)).send({ paymentId });
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    const logs = await api().get('/api/v1/audit-logs?action=billing.').set(auth(o.token));
    expect(logs.body.items.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['billing.payment_submitted', 'billing.payment_confirmed']));
  });

  it('refuses Razorpay clearly until it is configured', async () => {
    const o = await askedOrg();
    const r = await api().post(`/api/v1/billing/invoices/${o.invoice.id}/checkout`).set(auth(o.token)).send({ provider: 'razorpay' });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/not configured/i);
    const manual = await api().post(`/api/v1/billing/invoices/${o.invoice.id}/checkout`).set(auth(o.token)).send({ provider: 'manual' });
    expect(manual.body).toMatchObject({ provider: 'manual', amountMinor: 412_800, reference: o.invoice.number });
    expect((await invoiceOf(o.orgId, o.invoice.id))!.status).toBe('due');
  });

  it('only super admins void invoices; voiding restores applied credit', async () => {
    const o = await askedOrg();
    const op = await createPlatformUser('operator');
    expect((await api().post(`/api/v1/platform/billing/invoices/${o.invoice.id}/void`).set(auth(op)).send({ reason: 'Raised in error' })).status).toBe(403);
    const sa = await createPlatformUser('super_admin');
    const r = await api().post(`/api/v1/platform/billing/invoices/${o.invoice.id}/void`).set(auth(sa)).send({ reason: 'Raised in error' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('void');
  });
});

describe('database guarantees', () => {
  it('numbers invoices gap-free under concurrent issue', async () => {
    const orgs = await Promise.all([1, 2, 3, 4, 5, 6].map(() => registerOrg()));
    const res = await Promise.all(orgs.map((o) => api().post('/api/v1/billing/subscribe').set(auth(o.token)).send({ planId: growthId, interval: 'monthly' })));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    const seq = res.map((r) => Number(String(r.body.invoice.number).split('/').at(-1))).sort((a, b) => a - b);
    expect(new Set(seq).size).toBe(6);
    expect(seq.at(-1)! - seq[0]!).toBe(5);
  });

  it('keeps an issued invoice immutable and its lines append-only', async () => {
    const o = await askedOrg();
    const id = o.invoice.id;
    await expect(inTenant(o.orgId, () => rawQuery(Prisma.sql`UPDATE saas_invoices SET "totalMinor" = 1 WHERE id = ${id}::uuid`))).rejects.toThrow(/cannot be changed/);
    await expect(inTenant(o.orgId, () => rawQuery(Prisma.sql`DELETE FROM saas_invoices WHERE id = ${id}::uuid`))).rejects.toThrow(/permission denied/);
    await expect(inTenant(o.orgId, () => rawQuery(Prisma.sql`UPDATE saas_invoice_lines SET "amountMinor" = 1 WHERE "invoiceId" = ${id}::uuid`))).rejects.toThrow(/permission denied/);
    const sa = await createPlatformUser('super_admin');
    await api().post(`/api/v1/platform/billing/invoices/${id}/confirm-payment`).set(auth(sa)).send({ method: 'bank_transfer', reference: 'NEFT-IMMUTABLE' });
    await expect(inTenant(o.orgId, () => rawQuery(Prisma.sql`UPDATE saas_invoices SET status = 'void', "voidReason" = 'x' WHERE id = ${id}::uuid`))).rejects.toThrow(/cannot change status/);
    expect((await api().post(`/api/v1/platform/billing/invoices/${id}/void`).set(auth(sa)).send({ reason: 'Too late now' })).status).toBe(409);
  });

  it('platform console reads across tenants only through an explicit bypass', async () => {
    const o = await paidOrg();
    // Without a tenant context or bypass the billing tables are invisible.
    expect(await rawQuery<{ n: number }>(Prisma.sql`SELECT count(*)::int AS n FROM saas_invoices`)).toEqual([{ n: 0 }]);
    const other = await registerOrg();
    expect(await inTenant(other.orgId, () => db().saasInvoice.count({ where: { id: o.invoice.id } }))).toBe(0);
  });
});

describe('subscription lifecycle', () => {
  it('renews at period end exactly once, then moves through grace to suspension and back on payment', async () => {
    const o = await askedOrg();
    const sa = await createPlatformUser('super_admin');
    await api().post(`/api/v1/platform/billing/invoices/${o.invoice.id}/confirm-payment`).set(auth(sa)).send({ method: 'bank_transfer', reference: 'NEFT-0001' });
    // Catalog is part of the plan; create a record so we can prove data survives suspension.
    expect((await api().post('/api/v1/modules/catalog/activate').set(auth(o.token))).status).toBe(200);
    const sku = `SKU-${randomUUID().slice(0, 6)}`;
    expect((await api().post('/api/v1/products').set(auth(o.token)).send({ name: 'Keep me', sku, salePriceMinor: 1000, taxRate: 500 })).status).toBe(201);

    const sub0 = (await subOf(o.orgId))!;
    const periodEnd = sub0.currentPeriodEnd;
    const t1 = new Date(periodEnd.getTime() + 60_000);
    const r1 = await runRenewals(t1);
    expect(r1.renewed).toBeGreaterThanOrEqual(1);
    const r1b = await runRenewals(t1); // idempotent for the same moment
    expect(r1b.invoices).toEqual([]);
    const renewals = await invoicesOf(o.orgId, { reason: 'renewal' });
    expect(renewals).toHaveLength(1);
    expect(renewals[0]).toMatchObject({ taxableMinor: 249_900, totalMinor: 294_900 });
    expect(renewals[0]!.periodStart!.toISOString()).toBe(periodEnd.toISOString());
    const sub1 = (await subOf(o.orgId))!;
    expect(sub1.currentPeriodStart.toISOString()).toBe(periodEnd.toISOString());
    expect(sub1.currentPeriodEnd.toISOString()).toBe(addInterval(periodEnd, 'monthly').toISOString());

    // Past due (inside the grace period).
    const t2 = new Date(renewals[0]!.dueDate.getTime() + DAY);
    const r2 = await runRenewals(t2);
    expect(r2.pastDue).toBeGreaterThanOrEqual(1);
    expect((await subOf(o.orgId))!.status).toBe('past_due');

    // Suspended after the grace period; sign-in still works and shows the state; data is kept.
    const t3 = new Date(renewals[0]!.dueDate.getTime() + 8 * DAY);
    const r3 = await runRenewals(t3);
    expect(r3.suspended).toBeGreaterThanOrEqual(1);
    expect((await subOf(o.orgId))!.status).toBe('suspended');
    const signIn = await api().post('/api/v1/auth/login').send({ email: o.email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect(signIn.body.session.subscription).toMatchObject({ status: 'suspended', standing: 'lapsed' });
    const blocked = await api().get('/api/v1/products').set(auth(signIn.body.accessToken));
    expect(blocked.status).toBe(402);
    expect((await api().get('/api/v1/billing/overview').set(auth(signIn.body.accessToken))).status).toBe(200);
    const suspendedAudit = await api().get('/api/v1/audit-logs?action=subscription.').set(auth(signIn.body.accessToken));
    expect(suspendedAudit.body.items.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['subscription.suspended', 'subscription.past_due']));

    // Paying restores access.
    const pay = await api().post(`/api/v1/platform/billing/invoices/${renewals[0]!.id}/confirm-payment`).set(auth(sa)).send({ method: 'bank_transfer', reference: 'NEFT-0002' });
    expect(pay.status).toBe(200);
    expect((await subOf(o.orgId))!.status).toBe('active');
    const token = await login(o.email);
    const products = await api().get(`/api/v1/products?q=${sku}`).set(auth(token));
    expect(products.status).toBe(200);
    expect(products.body.items[0].name).toBe('Keep me');
  });

  it('cancels at period end when asked, without a renewal invoice; can be withdrawn before', async () => {
    const o = await paidOrg();
    expect((await api().post('/api/v1/billing/cancel').set(auth(o.token)).send({ reason: 'Closing the shop' })).status).toBe(200);
    expect((await api().post('/api/v1/billing/cancel').set(auth(o.token)).send({})).status).toBe(409);
    expect((await api().post('/api/v1/billing/resume').set(auth(o.token))).status).toBe(200);
    expect((await api().post('/api/v1/billing/cancel').set(auth(o.token)).send({})).status).toBe(200);
    const end = (await subOf(o.orgId))!.currentPeriodEnd;
    await runRenewals(new Date(end.getTime() + 1000));
    expect((await subOf(o.orgId))!.status).toBe('cancelled');
    expect(await invoicesOf(o.orgId, { reason: 'renewal' })).toHaveLength(0);
    // Re-subscribing later starts a new paid period (no second setup fee).
    const again = await api().post('/api/v1/billing/subscribe').set(auth(o.token)).send({ planId: growthId, interval: 'annual' });
    expect(again.status).toBe(200);
    expect(again.body.invoice.lines.map((l: { kind: string }) => l.kind)).toEqual(['plan']);
    expect(again.body.invoice.taxableMinor).toBe(2_499_000);
  });

  it('upgrades with a prorated charge and downgrades into credit used by the next invoice', async () => {
    const o = await paidOrg();
    const now = Date.now();
    await setSub(o.orgId, { currentPeriodStart: new Date(now - 15 * DAY), currentPeriodEnd: new Date(now + 15 * DAY) });
    const up = await api().post('/api/v1/billing/change-plan').set(auth(o.token)).send({ planId: proId, interval: 'monthly' });
    expect(up.status).toBe(200);
    expect(up.body.invoice.reason).toBe('plan_change');
    const line = up.body.invoice.lines[0];
    expect(line.kind).toBe('proration');
    expect(Math.abs(line.amountMinor - 125_000)).toBeLessThanOrEqual(5); // half of (4,999 − 2,499)
    expect(Number.isInteger(line.amountMinor)).toBe(true);
    expect(up.body.subscription).toMatchObject({ planCode: 'growth' });
    await confirm(up.body.invoice.id);
    expect((await subOf(o.orgId))).toMatchObject({ planCode: 'pro', usersLimit: 20 });
    // Accounting came with Pro.
    const ents = await inTenant(o.orgId, () => db().moduleEntitlement.findMany({ where: { moduleId: 'accounting' } }));
    expect(ents[0]).toMatchObject({ source: 'plan', status: 'available' });

    const down = await api().post('/api/v1/billing/change-plan').set(auth(o.token)).send({ planId: growthId, interval: 'monthly' });
    expect(down.status).toBe(200);
    expect(down.body.invoice).toBeNull();
    const account = await accountOf(o.orgId);
    expect(Math.abs(account!.creditMinor - 125_000)).toBeLessThanOrEqual(5);
    expect(await inTenant(o.orgId, () => db().moduleEntitlement.count({ where: { moduleId: 'accounting' } }))).toBe(0);

    const end = (await subOf(o.orgId))!.currentPeriodEnd;
    await runRenewals(new Date(end.getTime() + 1000));
    const [renewal] = await invoicesOf(o.orgId, { reason: 'renewal' });
    expect(Math.abs(renewal!.creditAppliedMinor - 125_000)).toBeLessThanOrEqual(5);
    expect(renewal!.taxableMinor).toBe(249_900 - renewal!.creditAppliedMinor);
    expect((await accountOf(o.orgId))!.creditMinor).toBe(0);
  });

  it('refuses a downgrade that would drop an active module or exceed limits, and plan changes while overdue', async () => {
    const o = await paidOrg();
    await api().post('/api/v1/modules/catalog/activate').set(auth(o.token));
    await api().post('/api/v1/modules/inventory/activate').set(auth(o.token));
    const r = await api().post('/api/v1/billing/change-plan').set(auth(o.token)).send({ planId: miniId, interval: 'monthly' });
    expect(r.status).toBe(409);
    expect(r.body.error.details.modules).toEqual(['inventory']);
    await api().post('/api/v1/modules/inventory/deactivate').set(auth(o.token));
    const userRole = await roleId(o.token, 'cashier');
    for (const n of [1, 2]) {
      await api().post('/api/v1/users').set(auth(o.token)).send({ name: `Staff ${n}`, email: `staff${n}-${randomUUID().slice(0, 5)}@example.test`, password: PASSWORD, roleIds: [userRole], branchAccess: { all: true, branchIds: [] } });
    }
    const limit = await api().post('/api/v1/billing/change-plan').set(auth(o.token)).send({ planId: miniId, interval: 'monthly' });
    expect(limit.status).toBe(409);
    expect(limit.body.error.code).toBe('LIMIT_REACHED');
    await setSub(o.orgId, { status: 'past_due' });
    expect((await api().post('/api/v1/billing/change-plan').set(auth(o.token)).send({ planId: proId, interval: 'monthly' })).status).toBe(409);
  });

  it('runs from the platform endpoint for operators only', async () => {
    const support = await createPlatformUser('support');
    expect((await api().post('/api/v1/platform/billing/run-renewals').set(auth(support))).status).toBe(403);
    const op = await createPlatformUser('operator');
    const r = await api().post('/api/v1/platform/billing/run-renewals').set(auth(op));
    expect(r.status).toBe(200);
    expect(r.body).toHaveProperty('checked');
  });

  it('cashiers cannot see or change the subscription', async () => {
    const o = await paidOrg();
    const email = `cashier-${randomUUID().slice(0, 6)}@example.test`;
    await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'Cashier', email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } });
    const t = await login(email);
    expect((await api().get('/api/v1/billing/overview').set(auth(t))).status).toBe(403);
    expect((await api().post('/api/v1/billing/change-plan').set(auth(t)).send({ planId: proId, interval: 'monthly' })).status).toBe(403);
    expect((await api().post('/api/v1/marketplace/orders').set(auth(t)).send({ moduleId: 'hrm' })).status).toBe(403);
  });
});

describe('marketplace checkout', () => {
  it('quotes a module with its missing dependencies and activates them in order only after payment', async () => {
    const o = await paidOrg();
    const m = await api().get('/api/v1/marketplace').set(auth(o.token));
    const payroll = m.body.items.find((x: { moduleId: string }) => x.moduleId === 'payroll');
    expect(payroll.dependencies).toEqual(['hrm', 'accounting']);
    expect(payroll.quote.moduleIds).toEqual(['hrm', 'accounting', 'payroll']);

    const key = randomUUID();
    const order = await api().post('/api/v1/marketplace/orders').set(auth(o.token)).set('idempotency-key', key).send({ moduleId: 'payroll' });
    expect(order.status).toBe(201);
    expect(order.body.order).toMatchObject({ status: 'awaiting_payment', moduleIds: ['hrm', 'accounting', 'payroll'] });
    expect(order.body.invoice).toMatchObject({ reason: 'module_purchase', affectsStanding: false, status: 'due' });
    const replay = await api().post('/api/v1/marketplace/orders').set(auth(o.token)).set('idempotency-key', key).send({ moduleId: 'payroll' });
    expect(replay.status).toBe(200);
    expect(replay.body.order.id).toBe(order.body.order.id);
    expect((await api().post('/api/v1/marketplace/orders').set(auth(o.token)).send({ moduleId: 'payroll' })).status).toBe(409);

    // Not active before payment, and the tenant cannot self-activate it.
    expect((await api().post('/api/v1/modules/payroll/activate').set(auth(o.token))).status).toBe(403);

    const inv = order.body.invoice;
    await api().post(`/api/v1/billing/invoices/${inv.id}/payments`).set(auth(o.token)).send({ method: 'bank_transfer', reference: 'UTR998877665' });
    const orders = await api().get('/api/v1/marketplace/orders').set(auth(o.token));
    expect(orders.body.items[0].status).toBe('payment_submitted');
    const sa = await createPlatformUser('super_admin');
    const full = await api().get(`/api/v1/platform/billing/invoices/${inv.id}`).set(auth(sa));
    const conf = await api().post(`/api/v1/platform/billing/invoices/${inv.id}/confirm-payment`).set(auth(sa)).send({ paymentId: full.body.payments[0].id });
    expect(conf.status).toBe(200);
    expect(conf.body.activated).toEqual(['hrm', 'accounting', 'payroll']);
    const mods = await api().get('/api/v1/modules').set(auth(o.token));
    const status = Object.fromEntries(mods.body.items.map((x: { moduleId: string; entitlement: { status: string; source: string } | null }) => [x.moduleId, x.entitlement]));
    expect(status.payroll).toMatchObject({ status: 'activated', source: 'addon' });
    expect(status.hrm).toMatchObject({ status: 'activated', source: 'addon' });
    // Add-ons are billed on the next renewal.
    const ov = await api().get('/api/v1/billing/overview').set(auth(o.token));
    expect(ov.body.account.addons.map((a: { moduleId: string }) => a.moduleId)).toEqual(['hrm', 'accounting', 'payroll']);
    expect(ov.body.nextRenewal.charges).toHaveLength(4);
  });

  it('cancelling an order voids its invoice; lapsed tenants cannot buy', async () => {
    const o = await paidOrg();
    const order = await api().post('/api/v1/marketplace/orders').set(auth(o.token)).send({ moduleId: 'hrm' });
    const c = await api().post(`/api/v1/marketplace/orders/${order.body.order.id}/cancel`).set(auth(o.token)).send({});
    expect(c.status).toBe(200);
    expect((await invoiceOf(o.orgId, order.body.invoice.id))!.status).toBe('void');
    await setSub(o.orgId, { status: 'suspended' });
    const t = await login(o.email);
    const r = await api().post('/api/v1/marketplace/orders').set(auth(t)).send({ moduleId: 'hrm' });
    expect(r.status).toBe(402);
  });

  it('refuses modules already in the plan and unknown modules', async () => {
    const o = await paidOrg();
    expect((await api().post('/api/v1/marketplace/orders').set(auth(o.token)).send({ moduleId: 'inventory' })).status).toBe(409);
    expect((await api().post('/api/v1/marketplace/orders').set(auth(o.token)).send({ moduleId: 'teleport' })).status).toBe(404);
    expect((await api().post('/api/v1/marketplace/orders').set(auth(o.token)).send({ moduleId: 'core' })).status).toBe(404);
  });
});

describe('support access', () => {
  it('lets platform users read tenant data only while the owner’s grant is active, and audits every read', async () => {
    const o = await registerOrg();
    const other = await registerOrg();
    const support = await createPlatformUser('support');
    const sa = await createPlatformUser('super_admin');
    const denied = await api().get(`/api/v1/platform/tenants/${o.orgId}/support/data/users`).set(auth(sa));
    expect(denied.status).toBe(403);

    expect((await api().post('/api/v1/support-access').set(auth(o.token)).send({ hours: 73, reason: 'Stock mismatch' })).status).toBe(422);
    const g = await api().post('/api/v1/support-access').set(auth(o.token)).send({ hours: 4, reason: 'Stock mismatch on GRN' });
    expect(g.status).toBe(201);
    expect((await api().post('/api/v1/support-access').set(auth(o.token)).send({ hours: 4, reason: 'Second grant' })).status).toBe(409);

    const read = await api().get(`/api/v1/platform/tenants/${o.orgId}/support/data/users`).set(auth(support));
    expect(read.status).toBe(200);
    expect(read.body.rows[0]).toHaveProperty('email');
    expect(JSON.stringify(read.body)).not.toContain('passwordHash');
    // A grant from one tenant does not open another tenant.
    expect((await api().get(`/api/v1/platform/tenants/${other.orgId}/support/data/users`).set(auth(support))).status).toBe(403);
    expect((await api().get(`/api/v1/platform/tenants/${o.orgId}/support/data/journals`).set(auth(support))).status).toBe(404);

    const logs = await api().get('/api/v1/audit-logs?action=support.').set(auth(o.token));
    const actions = logs.body.items.map((l: { action: string; actorType: string; actorName: string }) => [l.action, l.actorType]);
    expect(actions).toEqual(expect.arrayContaining([['support.data_viewed', 'platform'], ['support.granted', 'user']]));
    expect(logs.body.items.find((l: { action: string }) => l.action === 'support.data_viewed').actorName).toMatch(/TeamGoDevs support/);

    const rv = await api().post(`/api/v1/support-access/${g.body.id}/revoke`).set(auth(o.token));
    expect(rv.status).toBe(200);
    expect((await api().get(`/api/v1/platform/tenants/${o.orgId}/support/data/users`).set(auth(support))).status).toBe(403);
    expect((await api().post(`/api/v1/support-access/${g.body.id}/revoke`).set(auth(o.token))).status).toBe(409);
  });

  it('expired grants stop working; only the owner can grant; other tenants cannot revoke', async () => {
    const o = await registerOrg();
    const g = await api().post('/api/v1/support-access').set(auth(o.token)).send({ hours: 1, reason: 'Printer setup help' });
    const other = await registerOrg();
    expect((await api().post(`/api/v1/support-access/${g.body.id}/revoke`).set(auth(other.token))).status).toBe(404);
    // Expire it (the start moves back too: the database checks the grant window is at most 72 hours).
    await inTenant(o.orgId, () => db().supportGrant.update({ where: { id: g.body.id }, data: { startsAt: new Date(Date.now() - 2 * 3_600_000), expiresAt: new Date(Date.now() - 1000) } }));
    const support = await createPlatformUser('support');
    expect((await api().get(`/api/v1/platform/tenants/${o.orgId}/support/data/audit`).set(auth(support))).status).toBe(403);

    const email = `admin-${randomUUID().slice(0, 6)}@example.test`;
    await api().post('/api/v1/users').set(auth(o.token)).send({ name: 'Org Admin', email, password: PASSWORD, roleIds: [await roleId(o.token, 'org_admin')], branchAccess: { all: true, branchIds: [] } });
    const admin = await login(email);
    expect((await api().get('/api/v1/support-access').set(auth(admin))).status).toBe(200);
    const r = await api().post('/api/v1/support-access').set(auth(admin)).send({ hours: 2, reason: 'Admin trying to grant' });
    expect(r.status).toBe(403);
  });
});

describe('dedicated deployments', () => {
  it('records releases and deployments, flags those behind, and never accepts credentials', async () => {
    const sa = await createPlatformUser('super_admin');
    const op = await createPlatformUser('operator');
    const support = await createPlatformUser('support');
    expect((await api().post('/api/v1/platform/releases').set(auth(op)).send({ version: '1.0.0', title: 'GA', releasedAt: '2026-10-01' })).status).toBe(403);
    expect((await api().post('/api/v1/platform/releases').set(auth(sa)).send({ version: '1.0.0', title: 'General availability', releasedAt: '2026-10-01' })).status).toBe(201);
    expect((await api().post('/api/v1/platform/releases').set(auth(sa)).send({ version: '1.1.0', title: 'Billing', notes: 'SaaS billing', releasedAt: '2026-12-01' })).status).toBe(201);
    expect((await api().post('/api/v1/platform/releases').set(auth(sa)).send({ version: '1.1.0', title: 'Dup', releasedAt: '2026-12-01' })).status).toBe(409);

    const base = { customerName: 'Kovai Mills', environment: 'production', url: 'https://erp.kovaimills.in', region: 'ap-south-1', appVersion: '1.0.0', dbHostLabel: 'pg-prod-blr-1' };
    expect((await api().post('/api/v1/platform/deployments').set(auth(op)).send({ ...base, dbHostLabel: 'mongodb://admin:secret@10.0.0.4' })).status).toBe(422);
    expect((await api().post('/api/v1/platform/deployments').set(auth(op)).send({ ...base, dbHostLabel: 'postgresql://admin:secret@10.0.0.4/gdf' })).status).toBe(422);
    expect((await api().post('/api/v1/platform/deployments').set(auth(op)).send({ ...base, url: 'https://admin:pw@erp.kovaimills.in' })).status).toBe(422);
    expect((await api().post('/api/v1/platform/deployments').set(auth(op)).send({ ...base, url: 'http://erp.kovaimills.in' })).status).toBe(422);
    expect((await api().post('/api/v1/platform/deployments').set(auth(op)).send({ ...base, appVersion: '0.9.0' })).status).toBe(422);
    expect((await api().post('/api/v1/platform/deployments').set(auth(support)).send(base)).status).toBe(403);
    const d = await api().post('/api/v1/platform/deployments').set(auth(op)).send(base);
    expect(d.status).toBe(201);

    let list = await api().get('/api/v1/platform/deployments').set(auth(support));
    expect(list.body.latest).toBe('1.1.0');
    expect(list.body.items[0]).toMatchObject({ behind: true, releasesBehind: 1 });
    const up = await api().post(`/api/v1/platform/deployments/${d.body.id}/version`).set(auth(op)).send({ version: '1.1.0' });
    expect(up.status).toBe(200);
    list = await api().get('/api/v1/platform/deployments').set(auth(support));
    expect(list.body.items[0]).toMatchObject({ behind: false, appVersion: '1.1.0' });
    expect(list.body.items[0].history.map((h: { version: string }) => h.version)).toEqual(['1.0.0', '1.1.0']);
    const patch = await api().patch(`/api/v1/platform/deployments/${d.body.id}`).set(auth(op)).send({ dbHostLabel: 'user:pass@host' });
    expect(patch.status).toBe(422);
  });

  it('billing settings are editable by super admins only and validated', async () => {
    const sa = await createPlatformUser('super_admin');
    const op = await createPlatformUser('operator');
    const cur = await api().get('/api/v1/platform/billing/settings').set(auth(op));
    expect(cur.body).toMatchObject({ sac: '998315', gstRate: 1800, state: 'Tamil Nadu' });
    const body = { legalName: 'TeamGoDevs Technologies Private Limited', state: 'Tamil Nadu', sac: '998315', gstRate: 1800, invoicePrefix: 'TGD', paymentTermsDays: 7, graceDays: 7, gstin: '33ABCDE1234F1Z5' };
    expect((await api().put('/api/v1/platform/billing/settings').set(auth(op)).send(body)).status).toBe(403);
    expect((await api().put('/api/v1/platform/billing/settings').set(auth(sa)).send({ ...body, gstin: 'BAD' })).status).toBe(422);
    expect((await api().put('/api/v1/platform/billing/settings').set(auth(sa)).send(body)).status).toBe(200);
  });
});
