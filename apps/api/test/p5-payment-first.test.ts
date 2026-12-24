/** A plan that costs something starts when TeamGoDevs has confirmed the payment, or by contract. Until then nothing changes. */
import { randomUUID } from 'node:crypto';
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { addInterval, changePlan, confirmPayment, runRenewals } from '../src/modules/platform/billing.service';
import { api, auth, createPlatformUser, PASSWORD, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const DAY = 86_400_000;
const SYS = { kind: 'platform' as const, name: 'Test staff' };
let staff = '';
let operator = '';
let growthId = '';
let starterId = '';

beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  growthId = (await db().subscriptionPlan.findUniqueOrThrow({ where: { code: 'growth' } })).id;
  starterId = (await db().subscriptionPlan.create({ data: { code: 'starter', name: 'Starter', features: APPROVED_FEATURES.starter, publishedAt: new Date(), priceMonthlyMinor: 100_000, priceAnnualMinor: 1_000_000, setupFeeMinor: 20_000, trialDays: 14, includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing'], usersLimit: 2, branchesLimit: 1, warehousesLimit: 2 } })).id;
  staff = await createPlatformUser();
  operator = await createPlatformUser('operator');
});

const call = async (method: 'get' | 'post' | 'put' | 'patch', path: string, token: string, body?: object): Promise<{ status: number; body: Json }> => {
  const r = api()[method](V + path).set(auth(token));
  return body ? r.send(body) : r;
};
const good = async (r: Promise<{ status: number; body: Json }>) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body as Json; };

async function shop(planCode = 'starter') {
  const email = `o-${randomUUID().slice(0, 8)}@example.test`;
  const r = await api().post(`${V}/auth/register`).send({ planCode, organization: { name: `Shop ${email.slice(2, 8)}`, industry: 'retail', city: 'Salem', state: 'Tamil Nadu' }, owner: { name: 'Owner', email, password: PASSWORD } });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return { t: r.body.accessToken as string, org: r.body.session.organization.id as string };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const as = <T,>(s: Shop, fn: () => Promise<T>) => runWithTenant({ organizationId: s.org }, fn);
const sub = (s: Shop) => as(s, () => db().subscription.findFirstOrThrow());
const credit = (s: Shop) => as(s, async () => Number((await db().saasBillingAccount.findFirst())?.creditMinor ?? 0));
const invoices = (s: Shop) => as(s, () => db().saasInvoice.findMany({ include: { lines: { orderBy: { lineNo: 'asc' } } }, orderBy: { id: 'asc' } }));
const has = async (s: Shop) => (await good(call('get', '/auth/me', s.t))).entitlements.switches as string[];
const subscribe = (s: Shop, planId = starterId, interval = 'monthly') => call('post', '/billing/subscribe', s.t, { planId, interval });
const change = (s: Shop, planId: string, interval = 'monthly') => call('post', '/billing/change-plan', s.t, { planId, interval });
const pay = (id: string, token = operator) => call('post', `/platform/billing/invoices/${id}/confirm-payment`, token, { method: 'bank_transfer', reference: `NEFT${randomUUID().slice(0, 8)}` });
const report = (s: Shop, id: string) => call('post', `/billing/invoices/${id}/payments`, s.t, { method: 'bank_transfer', reference: 'UTR998877665' });
async function paying(planId = starterId, interval = 'monthly') {
  const s = await shop(planId === starterId ? 'starter' : 'growth');
  await good(pay((await good(subscribe(s, planId, interval))).invoice.id));
  return s;
}
/** Confirms a payment on another day. */
const payAt = (id: string, at: Date) => onDay(at, () => confirmPayment(id, { method: 'bank_transfer', reference: 'NEFT-LATER' }, SYS));
async function onDay<T>(at: Date, fn: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ['Date'], now: at });
  try { return await fn(); } finally { vi.useRealTimers(); }
}

describe('subscribing', () => {
  it('leaves the trial as it is until the payment is confirmed; the paid period starts that day', async () => {
    const s = await shop();
    const before = await sub(s);
    expect(Math.round((before.trialEndsAt!.getTime() - Date.now()) / DAY)).toBe(14);
    const r = await good(subscribe(s, growthId));
    expect(r).toMatchObject({ waiting: true, subscription: { status: 'trialing', planCode: 'starter' }, invoice: { status: 'due', affectsStanding: false, periodStart: null } });
    expect(await sub(s)).toEqual(before);
    expect(await has(s)).not.toContain('mobile.access');

    // The customer saying "paid" starts nothing.
    await good(report(s, r.invoice.id));
    expect(await sub(s)).toEqual(before);
    const ov = await good(call('get', '/billing/overview', s.t));
    expect(ov.waitingChange).toMatchObject({ invoiceId: r.invoice.id, planName: 'Growth', interval: 'monthly', paymentReported: true });

    const paid = (await good(call('get', `/billing/invoices/${r.invoice.id}`, s.t))).payments[0];
    const confirm = () => call('post', `/platform/billing/invoices/${r.invoice.id}/confirm-payment`, operator, { paymentId: paid.id });
    await good(confirm());
    const after = await sub(s);
    expect(after).toMatchObject({ status: 'active', planCode: 'growth', interval: 'monthly' });
    expect(Math.abs(after.currentPeriodStart.getTime() - Date.now())).toBeLessThan(60_000);
    expect(after.currentPeriodEnd).toEqual(addInterval(after.currentPeriodStart, 'monthly'));
    expect(await has(s)).toContain('mobile.access');
    expect((await good(call('get', '/billing/overview', s.t))).waitingChange).toBeNull();
    // Confirming once more changes nothing.
    expect((await good(confirm())).replayed).toBe(true);
    expect(await sub(s)).toEqual(after);
  });

  it('works after the trial has ended, however late the money comes, for a full period', async () => {
    const s = await shop();
    await as(s, () => db().subscription.updateMany({ data: { trialEndsAt: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() - DAY) } }));
    const inv = (await good(subscribe(s))).invoice;
    expect((await call('get', '/products', s.t)).status).toBe(402);
    const at = new Date(Date.now() + 20 * DAY);
    // An order nobody paid is no debt.
    await runRenewals(at);
    expect((await sub(s)).status).toBe('trialing');
    await payAt(inv.id, at);
    expect(await sub(s)).toMatchObject({ status: 'active', currentPeriodStart: at, currentPeriodEnd: addInterval(at, 'monthly') });
    expect((await call('get', '/products', s.t)).status).toBe(200);
  });

  it('a payment that is not found leaves everything as it was, and another can be reported', async () => {
    const s = await shop();
    const inv = (await good(subscribe(s))).invoice;
    const p = (await good(report(s, inv.id))).payments[0];
    await good(call('post', `/platform/billing/invoices/${inv.id}/reject-payment`, operator, { paymentId: p.id, reason: 'Not in the bank statement' }));
    expect((await sub(s)).status).toBe('trialing');
    await good(call('post', `/billing/invoices/${inv.id}/payments`, s.t, { method: 'upi', reference: 'UPI112233445' }));
    await good(pay(inv.id));
    expect((await sub(s)).status).toBe('active');
  });
});

describe('a change that waits for payment', () => {
  it('to a larger plan opens nothing before, and costs only the days that are left', async () => {
    const s = await paying();
    const r = await good(change(s, growthId));
    expect(r.waiting).toBe(true);
    expect((await sub(s)).planCode).toBe('starter');
    expect(await has(s)).not.toContain('mobile.access');
    const line = (await invoices(s)).at(-1)!.lines[0]!;
    await payAt(r.invoice.id, new Date(Date.now() + 3 * DAY));
    const now = await sub(s);
    expect(now.planCode).toBe('growth');
    // Three days of waiting come back.
    const whole = line.periodEnd!.getTime() - line.periodStart!.getTime();
    expect(Math.abs((await credit(s)) - (Number(line.amountMinor) * 3 * DAY) / whole)).toBeLessThan(5);
  });

  it('is replaced by another choice or withdrawn, without a trace in fees and credit, but not once a payment was reported', async () => {
    const s = await shop();
    const first = (await good(subscribe(s))).invoice;
    // The setup fee is not lost with the first request.
    const q = await good(call('post', '/billing/quote', s.t, { planId: starterId, interval: 'annual', convert: true }));
    expect(q.charges.map((c: Json) => c.kind)).toEqual(['plan', 'setup_fee']);
    const second = (await good(subscribe(s, starterId, 'annual'))).invoice;
    expect(second.lines.map((l: Json) => l.kind)).toEqual(['plan', 'setup_fee']);
    expect((await invoices(s)).map((i) => i.status)).toEqual(['void', 'due']);
    expect((await pay(first.id)).status).toBe(409);
    await good(call('post', '/billing/change-plan/withdraw', s.t));
    expect((await invoices(s)).map((i) => i.status)).toEqual(['void', 'void']);
    expect((await call('post', '/billing/change-plan/withdraw', s.t)).status).toBe(409);
    expect(await credit(s)).toBe(0);

    const third = (await good(subscribe(s))).invoice;
    await good(report(s, third.id));
    for (const r of [await subscribe(s, growthId), await change(s, growthId), await call('post', '/billing/change-plan/withdraw', s.t)]) expect(r.status).toBe(409);
    expect((await sub(s)).planCode).toBe('starter');
  });

  it('uses credit once: it comes back when the change is withdrawn', async () => {
    const s = await paying(growthId);
    await good(change(s, starterId)); // Down costs nothing: at once, with credit.
    expect((await sub(s)).planCode).toBe('starter');
    const had = await credit(s);
    expect(had).toBeGreaterThan(100_000);
    const r = await good(change(s, growthId, 'annual'));
    expect(r.waiting).toBe(true);
    expect(await credit(s)).toBe(0);
    await good(call('post', '/billing/change-plan/withdraw', s.t));
    expect(await credit(s)).toBe(had);
    // The unused month was counted on the invoice, so it is not given a second time.
    await good(pay((await good(change(s, growthId, 'annual'))).invoice.id));
    expect(await sub(s)).toMatchObject({ planCode: 'growth', interval: 'annual' });
    expect(await credit(s)).toBe(0);
  });

  it('paid after a renewal: what was paid becomes credit and the change is worked out again', async () => {
    const s = await paying();
    await as(s, () => db().subscription.updateMany({ data: { currentPeriodStart: new Date(Date.now() - 28 * DAY), currentPeriodEnd: new Date(Date.now() + 2 * DAY) } }));
    const r = await good(change(s, growthId));
    const asked = Number((await invoices(s)).at(-1)!.subtotalMinor);
    const at = new Date(Date.now() + 3 * DAY);
    await runRenewals(at);
    await payAt(r.invoice.id, at);
    expect((await sub(s)).planCode).toBe('starter');
    const next = (await invoices(s)).at(-1)!;
    expect(next).toMatchObject({ status: 'due', reason: 'plan_change', affectsStanding: false });
    expect(Number(next.creditAppliedMinor)).toBe(asked);
    await payAt(next.id, at);
    expect((await sub(s)).planCode).toBe('growth');
  });

  it('that no longer fits is not forced: the money stays as credit and the owner reads why', async () => {
    const s = await paying(growthId);
    // A smaller plan with a longer period costs something.
    const r = await good(change(s, starterId, 'annual'));
    await as(s, () => db().branch.create({ data: { organizationId: s.org, name: 'Second', code: 'B2' } }));
    await good(pay(r.invoice.id));
    expect(await sub(s)).toMatchObject({ planCode: 'growth', interval: 'monthly' });
    const inv = (await invoices(s)).at(-1)!;
    expect(inv.status).toBe('paid');
    expect(await credit(s)).toBeGreaterThanOrEqual(Number(inv.taxableMinor));
    const log = await as(s, () => db().auditLog.findFirstOrThrow({ where: { action: 'subscription.change_not_started' } }));
    expect(log.summary).toContain('credit');
  });

  it('unpaid never harms the plan that runs', async () => {
    const s = await paying();
    await good(change(s, growthId));
    await runRenewals(new Date(Date.now() + 25 * DAY));
    expect(await sub(s)).toMatchObject({ status: 'active', planCode: 'starter' });
  });
});

describe('contracts', () => {
  it('start at once with their reference, by a super admin only, and are billed on terms', async () => {
    const s = await shop('growth');
    const plan = await good(call('post', '/platform/plans', staff, { code: `c-${randomUUID().slice(0, 8)}`, name: 'Arranged', trialDays: 14, priceMonthlyMinor: 900_000, priceAnnualMinor: 9_000_000, includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing', 'accounting', 'hrm', 'documents'], limits: { users: 50, branches: 9, warehouses: 9 }, status: 'active' }));
    const ask = (token: string, body: object = {}) => call('post', `/platform/tenants/${s.org}/billing/change-plan`, token, { planId: plan.id, interval: 'annual', convert: true, ...body });
    expect((await ask(operator, { contract: 'GDF-2026-1' })).status).toBe(403);
    expect((await ask(staff)).status).toBe(422);
    expect((await sub(s)).status).toBe('trialing');
    const r = await good(ask(staff, { contract: 'GDF-2026-1' }));
    expect(r).toMatchObject({ waiting: false, subscription: { status: 'active' }, invoice: { status: 'due', affectsStanding: true } });
    expect((await as(s, () => db().auditLog.findFirstOrThrow({ where: { action: 'subscription.subscribed' } }))).summary).toContain('GDF-2026-1');
    // Also for a plan on sale an operator cannot skip the payment.
    const other = await shop();
    expect((await call('post', `/platform/tenants/${other.org}/billing/change-plan`, operator, { planId: growthId, interval: 'monthly', convert: true, contract: 'X-1' })).status).toBe(403);
    expect((await good(call('post', `/platform/tenants/${other.org}/billing/change-plan`, operator, { planId: growthId, interval: 'monthly', convert: true }))).waiting).toBe(true);
    expect((await sub(other)).status).toBe('trialing');
  });

  it('setting a subscription by hand needs a reason, which is on record, and ends an open request', async () => {
    const s = await shop();
    const inv = (await good(subscribe(s))).invoice;
    const set = (reason?: string) => call('put', `/platform/tenants/${s.org}/subscription`, staff, { planId: growthId, status: 'active', interval: 'monthly', currentPeriodEnd: new Date(Date.now() + 30 * DAY).toISOString(), reason });
    expect((await set()).status).toBe(422);
    await good(set('Contract GDF-2026-2'));
    expect((await as(s, () => db().auditLog.findFirstOrThrow({ where: { action: 'subscription.set_by_team' } }))).summary).toContain('Contract GDF-2026-2');
    expect((await invoices(s)).find((i) => i.id === inv.id)!.status).toBe('void');
  });
});

/** An add-on on sale, by default two extra users for 300 rupees a month. */
async function onSale(over: object = {}) {
  const a = await good(call('post', '/platform/addons', staff, { code: `a-${randomUUID().slice(0, 8)}`, name: 'Extra users', kind: 'capacity', billing: 'recurring', grants: { users: 2 }, priceMonthlyMinor: 30_000, priceAnnualMinor: 300_000, maxQuantity: 5, status: 'active', ...over }));
  await good(call('post', `/platform/addons/${a.id}/publish`, staff, { confirmName: a.name }));
  return a.id as string;
}
const order = async (s: Shop, addonId: string) => good(call('post', '/billing/addon-orders', s.t, { addonId }));
const periodOver = async (s: Shop) => new Date((await sub(s)).currentPeriodEnd.getTime() + 1000);

describe('only money that was paid counts', () => {
  it('a period nobody has paid gives no credit, and has to be settled before another plan', async () => {
    const s = await paying(starterId, 'annual');
    await runRenewals(await periodOver(s));
    const due = (await invoices(s)).at(-1)!;
    expect(due).toMatchObject({ status: 'due', reason: 'renewal' });
    for (const r of [await change(s, growthId), await change(s, starterId), await call('post', '/billing/quote', s.t, { planId: growthId, interval: 'monthly' })]) {
      expect(r.status).toBe(409);
      expect(r.body.error.message).toContain(due.number);
    }
    expect([await credit(s), (await sub(s)).planCode]).toEqual([0, 'starter']);
  });

  it('a plan set by hand without an invoice is worth nothing in return', async () => {
    const s = await shop();
    await good(call('put', `/platform/tenants/${s.org}/subscription`, staff, { planId: growthId, status: 'active', interval: 'annual', currentPeriodEnd: new Date(Date.now() + 365 * DAY).toISOString(), reason: 'A gift' }));
    expect((await good(call('post', '/billing/quote', s.t, { planId: growthId, interval: 'monthly' }))).creditToAddMinor).toBe(0);
    await good(change(s, starterId, 'annual'));
    expect(await credit(s)).toBe(0);
  });

  it('moving down gives back what was paid beyond the smaller plan, not more', async () => {
    const s = await paying(starterId, 'annual');
    await good(call('put', `/platform/tenants/${s.org}/subscription`, staff, { planId: growthId, status: 'active', interval: 'annual', currentPeriodEnd: (await sub(s)).currentPeriodEnd.toISOString(), reason: 'Larger plan as a gift' }));
    await good(change(s, starterId, 'annual'));
    expect((await sub(s)).planCode).toBe('starter');
    expect(await credit(s)).toBeLessThan(10);
  });

  it('coming back after a cancellation starts with the bill that is still open', async () => {
    const s = await paying();
    await runRenewals(await periodOver(s));
    const due = (await invoices(s)).at(-1)!;
    await as(s, () => db().subscription.updateMany({ data: { status: 'cancelled' } }));
    const r = await subscribe(s);
    expect([r.status, r.body.error?.message]).toEqual([409, expect.stringContaining(due.number)]);
    await good(call('post', `/platform/billing/invoices/${due.id}/void`, staff, { reason: 'Never used' }));
    await good(subscribe(s));
  });

  it('modules bought in the trial are not charged twice for the same days', async () => {
    await db().moduleDefinition.update({ where: { moduleId: 'hrm' }, data: { priceMonthlyMinor: 50_000, priceAnnualMinor: 500_000 } });
    const s = await shop();
    await good(pay((await good(call('post', '/marketplace/orders', s.t, { moduleId: 'hrm' }))).invoice.id));
    const paid = (await invoices(s)).flatMap((i) => i.lines).filter((l) => l.kind === 'module').reduce((n, l) => n + Number(l.amountMinor), 0);
    const q = await good(call('post', '/billing/quote', s.t, { planId: starterId, interval: 'monthly', convert: true }));
    expect(paid).toBeGreaterThan(0);
    expect(q.creditToAddMinor).toBeGreaterThan(paid * 0.99);
    expect(q.creditToAddMinor).toBeLessThanOrEqual(paid);
  });

  it('a larger plan is not free in the last hours of a period', async () => {
    const s = await paying();
    await as(s, () => db().subscription.updateMany({ data: { currentPeriodStart: new Date(Date.now() - 30 * DAY), currentPeriodEnd: new Date(Date.now() + 5 * 60_000) } }));
    const q = await good(call('post', '/billing/quote', s.t, { planId: growthId, interval: 'monthly' }));
    expect(q.conflicts.map((c: Json) => c.code)).toEqual(['period']);
    expect((await change(s, growthId)).status).toBe(409);
    await as(s, () => db().subscription.updateMany({ data: { currentPeriodEnd: new Date(Date.now() - 60_000) } }));
    expect((await change(s, growthId)).status).toBe(409);
    expect((await sub(s)).planCode).toBe('starter');
  });
});

describe('between the request and the payment', () => {
  it('credit held by a request nobody paid goes to the renewal', async () => {
    const s = await paying(growthId);
    await good(change(s, starterId));
    const had = await credit(s);
    const asked = (await good(change(s, growthId, 'annual'))).invoice;
    await runRenewals(await periodOver(s));
    const all = await invoices(s);
    expect(all.find((i) => i.id === asked.id)!.status).toBe('void');
    const renewal = all.find((i) => i.reason === 'renewal')!;
    expect(Number(renewal.creditAppliedMinor)).toBe(Math.min(had, 100_000));
    // A request without credit stays open: its payment may be on the way.
    const other = await paying();
    const open = (await good(change(other, growthId, 'annual'))).invoice;
    await runRenewals(await periodOver(other));
    expect((await invoices(other)).find((i) => i.id === open.id)!.status).toBe('due');
  });

  it('a year that was paid replaces the month nobody paid, and begins with it', async () => {
    const s = await paying();
    const at = await periodOver(s);
    const asked = (await onDay(new Date(at.getTime() - 2 * DAY), () => changePlan(s.org, { planId: growthId, interval: 'annual' }, SYS))).invoice!;
    await runRenewals(at);
    const from = (await sub(s)).currentPeriodStart;
    const renewal = (await invoices(s)).find((i) => i.reason === 'renewal')!;
    await as(s, () => db().saasPayment.create({ data: { organizationId: s.org, invoiceId: renewal.id, method: 'upi', reference: 'UTR-RENEWAL', amountMinor: renewal.totalMinor, paidOn: at, submittedAt: at, status: 'submitted' } }));
    // The month may have been paid too: staff look at that first.
    await expect(payAt(asked.id, new Date(at.getTime() + 2 * DAY))).rejects.toThrow(renewal.number);
    await as(s, () => db().saasPayment.updateMany({ where: { invoiceId: renewal.id }, data: { status: 'rejected' } }));
    await payAt(asked.id, new Date(at.getTime() + 2 * DAY));
    expect(await sub(s)).toMatchObject({ planCode: 'growth', interval: 'annual', currentPeriodStart: from, currentPeriodEnd: addInterval(from, 'annual') });
    expect((await invoices(s)).find((i) => i.id === renewal.id)!.status).toBe('void');
    expect(await credit(s)).toBe(0);
  });

  it('paid long after it was asked for: the days used since are not given away', async () => {
    const s = await paying();
    const asked = (await good(change(s, starterId, 'annual'))).invoice;
    await payAt(asked.id, new Date(Date.now() + 20 * DAY));
    expect((await sub(s)).interval).toBe('monthly');
    const next = (await invoices(s)).at(-1)!;
    // Twenty of about thirty days at 1,000 rupees are still to pay.
    expect(next.status).toBe('due');
    expect(Number(next.taxableMinor)).toBeGreaterThan(60_000);
    expect(Number(next.taxableMinor)).toBeLessThan(75_000);
    await payAt(next.id, new Date(Date.now() + 20 * DAY));
    expect((await sub(s)).interval).toBe('annual');
  });

  it('a month nobody paid stays due when the year does not start', async () => {
    const s = await paying();
    const over = await periodOver(s);
    const asked = (await onDay(new Date(over.getTime() - 9 * DAY), () => changePlan(s.org, { planId: starterId, interval: 'annual' }, SYS))).invoice!;
    await runRenewals(over);
    const renewal = (await invoices(s)).find((i) => i.reason === 'renewal')!;
    const from = (await sub(s)).currentPeriodStart;
    await payAt(asked.id, new Date(over.getTime() + 2 * DAY));
    expect((await sub(s)).interval).toBe('monthly');
    expect((await invoices(s)).find((i) => i.id === renewal.id)!.status).toBe('due');
    // Once the rest is paid, also after the month became overdue, the year begins where the month did.
    const late = new Date(over.getTime() + 8 * DAY);
    await runRenewals(late);
    expect((await sub(s)).status).toBe('past_due');
    await payAt((await invoices(s)).at(-1)!.id, late);
    expect(await sub(s)).toMatchObject({ status: 'active', interval: 'annual', currentPeriodStart: from, currentPeriodEnd: addInterval(from, 'annual') });
    expect((await invoices(s)).find((i) => i.id === renewal.id)!.status).toBe('void');
    expect(await credit(s)).toBe(0);
  });

  it('what was dropped meanwhile comes back as credit; what was added has to be paid', async () => {
    const s = await paying();
    const addonId = await onSale();
    await good(pay((await order(s, addonId)).invoice.id));
    const asked = (await good(change(s, starterId, 'annual'))).invoice;
    const extra = await as(s, () => db().addonSubscription.findFirstOrThrow());
    await good(call('post', `/billing/extras/${extra.id}/remove`, s.t));
    await good(pay(asked.id));
    expect((await sub(s)).interval).toBe('annual');
    expect(await credit(s)).toBe(300_000);

    const more = await paying();
    await good(pay((await order(more, addonId)).invoice.id));
    const first = (await good(change(more, starterId, 'annual'))).invoice;
    await good(pay((await order(more, addonId)).invoice.id));
    await good(pay(first.id));
    expect((await sub(more)).interval).toBe('monthly');
    const next = (await invoices(more)).at(-1)!;
    expect(next).toMatchObject({ status: 'due', reason: 'plan_change' });
    expect(next.lines.filter((l) => l.kind === 'addon').reduce((n, l) => n + Number(l.amountMinor), 0)).toBe(600_000);
  });

  it('an order whose payment was reported cannot be cancelled or voided before it is checked', async () => {
    const s = await paying();
    const o = await order(s, await onSale());
    const p = (await good(report(s, o.invoice.id))).payments[0];
    expect((await call('post', `/marketplace/orders/${o.order.id}/cancel`, s.t, {})).status).toBe(409);
    expect((await call('post', `/platform/billing/orders/${o.order.id}/cancel`, staff, { reason: 'By mistake' })).status).toBe(409);
    expect((await call('post', `/platform/billing/invoices/${o.invoice.id}/void`, staff, { reason: 'By mistake' })).status).toBe(409);
    await good(call('post', `/platform/billing/invoices/${o.invoice.id}/reject-payment`, staff, { paymentId: p.id, reason: 'Not in the bank statement' }));
    await good(call('post', `/marketplace/orders/${o.order.id}/cancel`, s.t, {}));
  });

  it('a change of trade keeps an add-on that only a newer version of the plan includes', async () => {
    const p = await good(call('post', '/platform/plans', staff, { code: `k-${randomUUID().slice(0, 8)}`, name: 'Kept', trialDays: 14, priceMonthlyMinor: 100_000, priceAnnualMinor: 1_000_000, includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing'], features: {}, limits: { users: 5, branches: 1, warehouses: 2 }, status: 'active' }));
    const s = await shop();
    await good(call('put', `/platform/tenants/${s.org}/subscription`, staff, { planId: p.id, status: 'active', interval: 'monthly', currentPeriodEnd: new Date(Date.now() + 30 * DAY).toISOString(), reason: 'Contract' }));
    await good(pay((await order(s, await onSale({ name: 'Purchase orders', kind: 'feature', grants: { 'purchasing.orders': true }, maxQuantity: 1 }))).invoice.id));
    await good(call('patch', `/platform/plans/${p.id}`, staff, { features: { 'purchasing.orders': true } }));
    await good(call('post', '/setup/industry/change', s.t, { from: 'retail', industry: 'boutique', confirm: true }));
    expect(await has(s)).toContain('purchasing.orders');
    expect(await credit(s)).toBe(0);
  });
});
