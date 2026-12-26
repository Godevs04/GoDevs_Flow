/** Paying online: whatever is told, in whatever order and however often, money is counted once and never lost. */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { db, Prisma, rawQuery } from '../src/db/client';
import { drainJobs, listSchedules, runScheduleNow } from '../src/lib/jobs/queue';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { setDeliveryAdapter, type OutgoingMessage } from '../src/modules/customization/delivery.adapters';
import { registerCoreSchedules } from '../src/modules/jobs/schedules';
import { addInterval, runRenewals } from '../src/modules/platform/billing.service';
import { checkOnlinePayments } from '../src/modules/platform/online-payments.service';
import { DEMO_SELLER, onlinePayment, paymentOffer } from '../src/modules/platform/payment-adapters';
import { createOrder } from '../src/modules/platform/razorpay';
import { openPayment, payLater, payOnline, razorpay, tell, useFakeRazorpay } from './fake-razorpay';
import { api, auth, createPlatformUser, login, PASSWORD, registerOrg, roleId, testDb, useDatabase } from './helpers';

useDatabase();
useFakeRazorpay();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
let growthId = '';
let operator = '';
let support = '';
let addonId = '';
let mails: (OutgoingMessage & { to: string })[] = [];

const call = async (method: 'get' | 'post' | 'put', path: string, token: string, body?: object): Promise<{ status: number; body: Json }> => {
  const r = api()[method](V + path).set(auth(token));
  return body ? r.send(body) : r;
};
const good = async (r: Promise<{ status: number; body: Json }>) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body as Json; };

beforeAll(async () => {
  await db().moduleDefinition.updateMany({ where: { implemented: true }, data: { lifecycle: 'published' } });
  growthId = (await db().subscriptionPlan.findUniqueOrThrow({ where: { code: 'growth' } })).id;
  operator = await createPlatformUser('operator');
  support = await createPlatformUser('support');
  const staff = await createPlatformUser();
  await good(call('put', '/platform/billing/settings', staff, { legalName: 'TeamGoDevs', state: 'Tamil Nadu', sac: '998315', gstRate: 1800, invoicePrefix: 'TGD', paymentTermsDays: 7, graceDays: 7, email: 'billing@teamgodevs.test' }));
  const a = await good(call('post', '/platform/addons', staff, { code: 'more-users', name: 'Extra users', kind: 'capacity', billing: 'recurring', grants: { users: 2 }, priceMonthlyMinor: 30_000, priceAnnualMinor: 300_000, maxQuantity: 5, status: 'active' }));
  await good(call('post', `/platform/addons/${a.id}/publish`, staff, { confirmName: a.name }));
  addonId = a.id;
});
beforeEach(() => {
  mails = [];
  setDeliveryAdapter('email', { configured: true, send: async (to: string, m: OutgoingMessage) => { mails.push({ to, ...m }); } } as unknown as Parameters<typeof setDeliveryAdapter>[1]);
});
afterEach(async () => {
  await drainJobs();
  setDeliveryAdapter('email', null);
  razorpay.broken = null;
  razorpay.delayMs = 0;
});

interface Shop { t: string; org: string; email: string; id: string; number: string; totalMinor: number }
/** A shop in its trial that has asked for Growth and has an invoice to pay. */
async function asking(industry?: string): Promise<Shop> {
  const o = await registerOrg({ industry });
  const { invoice } = await good(call('post', '/billing/subscribe', o.token, { planId: growthId, interval: 'monthly' }));
  return { t: o.token, org: o.orgId, email: o.email, id: invoice.id, number: invoice.number, totalMinor: invoice.totalMinor };
}
const as = <T,>(s: Shop, fn: () => Promise<T>) => runWithTenant({ organizationId: s.org }, fn);
// Entries only: rows with money carry a printing helper of Prisma's that is never equal to another one.
const sub = (s: Shop) => as(s, async () => { const r = await db().subscription.findFirstOrThrow(); return Object.fromEntries(Object.entries(r)) as typeof r; });
const orders = (s: Shop) => as(s, () => db().saasOnlineOrder.findMany({ orderBy: { id: 'asc' } }));
const payments = (s: Shop) => as(s, () => db().saasPayment.findMany({ include: { refunds: true }, orderBy: { id: 'asc' } }));
const invoice = (s: Shop, id = s.id) => as(s, () => db().saasInvoice.findUniqueOrThrow({ where: { id } }));
const logged = (s: Shop, action: string) => as(s, () => db().auditLog.count({ where: { action } }));
const checkout = (s: Shop, id = s.id) => call('post', `/billing/invoices/${id}/checkout`, s.t);
const verify = (s: Shop, answer: object, id = s.id) => call('post', `/billing/invoices/${id}/checkout/verify`, s.t, answer);
const event = (eventId: string) => db().gatewayEvent.findMany({ where: { eventId } });
const mailsTo = (to: string) => mails.filter((m) => m.to === to).map((m) => m.title);
/** The payment as staff see it in the console. */
const listed = async (paymentId: string, show = 'attention') => (await good(call('get', `/platform/billing/online-payments?show=${show}&pageSize=100`, operator))).items.find((p: Json) => p.gatewayPaymentId === paymentId);
async function onDay<T>(at: Date, fn: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ['Date'], now: at });
  try { return await fn(); } finally { vi.useRealTimers(); }
}
const later = (minutes: number) => onDay(new Date(Date.now() + minutes * MINUTE), async () => { const r = await checkOnlinePayments(); await drainJobs(); return r; });
/** Paid once: one period, one confirmed payment, one entry, one mail. */
async function paidOnce(s: Shop) {
  expect(await invoice(s)).toMatchObject({ status: 'paid', amountPaidMinor: s.totalMinor });
  expect(await sub(s)).toMatchObject({ status: 'active', planCode: 'growth' });
  expect((await payments(s)).filter((p) => p.status === 'confirmed')).toHaveLength(1);
  expect([await logged(s, 'billing.payment_confirmed'), await logged(s, 'subscription.subscribed')]).toEqual([1, 1]);
  await drainJobs();
  expect(mailsTo(s.email).filter((t) => t.startsWith('Payment received'))).toHaveLength(1);
}

describe('the settings', () => {
  const KEYS = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_ALLOW_TEST_KEY', 'isProd'] as const;
  const set = async (over: Partial<Record<(typeof KEYS)[number], unknown>>, fn: () => unknown) => {
    const before = Object.fromEntries(KEYS.map((k) => [k, config[k]]));
    Object.assign(config, over);
    try { return await fn(); } finally { Object.assign(config, before); }
  };

  it('one that is missing: paying is refused in plain words, and everything else works', async () => {
    const s = await asking();
    for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const) {
      await set({ [k]: undefined }, async () => {
        const r = await checkout(s);
        expect([r.status, r.body.error.message]).toEqual([409, expect.stringContaining('Online payment is not available yet')]);
        expect(r.body.error.message).not.toMatch(/razorpay|key/i);
        // Razorpay sends it again later.
        expect((await razorpay.send('payment.captured', 'pay_none')).status).toBe(503);
        expect((await good(call('get', '/billing/overview', s.t))).onlinePayment).toEqual({ ready: false, test: k !== 'RAZORPAY_KEY_ID' });
        expect((await good(call('get', '/platform/billing/online-payments', operator))).gateway.problem).toContain(k);
        expect(await checkOnlinePayments()).toMatchObject({ orders: 0 });
      });
    }
    expect(await orders(s)).toHaveLength(0);
    expect((await sub(s)).status).toBe('trialing');
  });

  it('a test key never counts in production unless a staging server says so, and a live key only counts there', async () => {
    const live = 'rzp_live_FakeKeyForTests';
    expect(onlinePayment()).toEqual({ ready: true, test: true });
    await set({ isProd: true }, () => expect(onlinePayment()).toMatchObject({ ready: false, problem: expect.stringContaining('test key') }));
    await set({ isProd: true, RAZORPAY_ALLOW_TEST_KEY: '1' }, () => expect(onlinePayment()).toEqual({ ready: true, test: true }));
    await set({ isProd: true, RAZORPAY_KEY_ID: live }, () => expect(onlinePayment()).toEqual({ ready: true, test: false }));
    await set({ RAZORPAY_KEY_ID: live }, () => expect(onlinePayment().ready).toBe(false));
    await set({ RAZORPAY_KEY_ID: 'something' }, () => expect(onlinePayment().ready).toBe(false));
  });

  it('real money needs the real seller: no payment and no published plan with demo details or GST without a GSTIN', async () => {
    const s = await asking();
    const staff = await createPlatformUser();
    const live = { isProd: true, RAZORPAY_KEY_ID: 'rzp_live_FakeKeyForTests' };
    const real = { legalName: 'Kavin Traders', state: 'Tamil Nadu', sac: '998315', gstRate: 1800, invoicePrefix: 'TGD', paymentTermsDays: 7, graceDays: 7, email: 'billing@teamgodevs.test' };
    const offer = async (seller: object) => {
      await good(call('put', '/platform/billing/settings', staff, { ...real, ...seller }));
      return await set(live, () => paymentOffer()) as Awaited<ReturnType<typeof paymentOffer>>;
    };
    expect(await offer({ gstin: DEMO_SELLER.gstin })).toMatchObject({ ready: false, problem: expect.stringContaining('made-up company') });
    await set(live, async () => {
      expect([(await checkout(s)).status, (await good(call('get', '/billing/overview', s.t))).onlinePayment]).toEqual([409, { ready: false, test: false }]);
      const p = await good(call('post', '/platform/plans', staff, { code: `p${randomUUID().slice(0, 8)}`, name: 'Waiting', status: 'active', priceMonthlyMinor: 100, priceAnnualMinor: 1000, trialDays: 14, includedModules: ['catalog'], limits: { users: 1, branches: 1, warehouses: 1 }, features: {} }));
      const r = await call('post', `/platform/plans/${p.id}/publish`, staff, { confirmName: 'Waiting' });
      expect([r.status, r.body.error.message]).toEqual([409, expect.stringContaining('Seller settings')]);
    });
    // Emptying the field removes the number, and then GST may not be charged.
    expect(await offer({ gstin: '' })).toMatchObject({ ready: false, problem: expect.stringContaining('without a GSTIN') });
    expect(await offer({ gstin: '', gstRate: 0 })).toEqual({ ready: true, test: false });
    expect(await offer({ gstin: '33ABCDE1234F1Z5' })).toEqual({ ready: true, test: false });
    expect(await offer({ gstin: '', gstRate: 1800 })).toMatchObject({ ready: false });
    // A test payment needs none of this.
    expect(await paymentOffer()).toEqual({ ready: true, test: true });
  });

  it('errors of the connection carry no secret', async () => {
    for (const broken of [500, 401, 'hang-up'] as const) {
      razorpay.broken = broken;
      const e = await createOrder({ amountMinor: 100, currency: 'INR', receipt: randomUUID().slice(0, 30), invoice: 'X' }).then(() => null, (x: Error) => x);
      const text = `${e!.message} ${e!.stack} ${JSON.stringify(e)} ${String(e!.cause)}`;
      for (const secret of [config.RAZORPAY_KEY_SECRET!, config.RAZORPAY_WEBHOOK_SECRET!, Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString('base64')]) expect(text).not.toContain(secret);
    }
  });
});

describe('opening a payment', () => {
  it('takes the amount from the invoice, whatever the browser says, and starts nothing', async () => {
    const s = await asking();
    const r = await good(call('post', `/billing/invoices/${s.id}/checkout`, s.t, { amount: 100, amountMinor: 100, currency: 'USD', invoiceId: randomUUID() }));
    expect(r).toMatchObject({ state: 'open', provider: 'razorpay', keyId: config.RAZORPAY_KEY_ID, amountMinor: s.totalMinor, currency: 'INR', invoiceNumber: s.number, test: true, prefill: { email: s.email } });
    expect(JSON.stringify(r)).not.toContain(config.RAZORPAY_KEY_SECRET);
    const there = razorpay.orders.get(r.orderId)!;
    expect(there).toMatchObject({ amount: s.totalMinor, currency: 'INR' });
    expect(there.receipt.length).toBeLessThanOrEqual(40);
    expect(JSON.stringify(there)).not.toContain(s.email);
    expect((await sub(s)).status).toBe('trialing');
  });

  it('gives every click and every window the same order, also at the same moment', async () => {
    const s = await asking();
    razorpay.delayMs = 150;
    const before = razorpay.orders.size;
    const all = await Promise.all(Array.from({ length: 6 }, () => checkout(s)));
    razorpay.delayMs = 0;
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    all.push(await checkout(s));
    expect(new Set(all.map((r) => r.body.orderId)).size).toBe(1);
    expect(razorpay.orders.size - before).toBe(1);
    expect(await orders(s)).toHaveLength(1);
  });

  it('is only for those who may manage the subscription, and only for their own invoices', async () => {
    const [s, other] = [await asking(), await asking()];
    const email = `cashier-${randomUUID().slice(0, 6)}@example.test`;
    await good(call('post', '/users', s.t, { name: 'Cashier', email, password: PASSWORD, roleIds: [await roleId(s.t, 'cashier')], branchAccess: { all: true, branchIds: [] } }));
    const cashier = await login(email);
    const { orderId } = await good(checkout(s));
    const answer = razorpay.answer(razorpay.pay(orderId));
    for (const path of ['checkout', 'checkout/verify']) {
      expect((await call('post', `/billing/invoices/${s.id}/${path}`, cashier, answer)).status).toBe(403);
      expect((await call('post', `/billing/invoices/${s.id}/${path}`, other.t, answer)).status).toBe(404);
      expect((await api().post(`${V}/billing/invoices/${s.id}/${path}`).send(answer)).status).toBe(401);
    }
    // Nor can another shop use this payment for its own invoice.
    expect((await verify(other, answer)).status).toBe(404);
    expect([(await invoice(s)).status, (await invoice(other)).status]).toEqual(['due', 'due']);
  });

  it('is refused for a cancelled invoice, and tells when there is nothing left to pay', async () => {
    const s = await asking();
    await payOnline(s.id);
    const before = razorpay.orders.size;
    expect(await good(checkout(s))).toEqual({ state: 'paid' });
    const v = await asking();
    await good(call('post', '/billing/change-plan/withdraw', v.t));
    const r = await checkout(v);
    expect([r.status, r.body.error.message]).toEqual([409, expect.stringContaining('was cancelled')]);
    expect(razorpay.orders.size).toBe(before);
  });

  it('does not offer to pay again while a payment is on its way, or when its message got lost', async () => {
    const s = await asking();
    await payLater(s.id);
    expect(await good(checkout(s))).toEqual({ state: 'pending' });
    const lost = await asking();
    razorpay.pay(await openPayment(lost.id));
    expect(await good(checkout(lost))).toEqual({ state: 'paid' });
    expect(await orders(lost)).toHaveLength(1);
    await paidOnce(lost);
  });

  it('says so when Razorpay is away, and works afterwards', async () => {
    const s = await asking();
    for (const broken of ['hang-up', 500, 401] as const) {
      razorpay.broken = broken;
      const r = await checkout(s);
      expect([r.status, r.body.error.message]).toEqual([409, expect.stringContaining('Razorpay does not answer')]);
    }
    razorpay.broken = null;
    await payOnline(s.id);
    await paidOnce(s);
  });

  it('waits for a customer whose bank transfer was reported in the old way', async () => {
    const s = await asking();
    const old = await as(s, () => db().saasPayment.create({ data: { organizationId: s.org, invoiceId: s.id, method: 'bank_transfer', reference: 'UTR998877665', amountMinor: s.totalMinor, submittedAt: new Date(), status: 'submitted' } }));
    expect((await checkout(s)).status).toBe(409);
    await good(call('post', `/platform/billing/invoices/${s.id}/reject-payment`, operator, { paymentId: old.id, reason: 'Not in the bank statement' }));
    await payOnline(s.id);
    // It stays in the history.
    expect((await payments(s)).map((p) => [p.method, p.status])).toEqual([['bank_transfer', 'rejected'], ['razorpay', 'confirmed']]);
  });
});

describe('coming back from Razorpay', () => {
  it('starts the plan only with a right signature and with money that Razorpay has', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    const p = razorpay.pay(orderId, { status: 'authorized' });
    const answer = razorpay.answer(p);
    for (const forged of [{ razorpay_signature: 'a'.repeat(64) }, { razorpay_signature: '' }, { razorpay_payment_id: 'pay_Another1' }]) {
      expect((await verify(s, { ...answer, ...forged })).status).toBe(422);
    }
    expect(await payments(s)).toHaveLength(0);
    // The signature is right, but the bank has only promised the money.
    expect(await good(verify(s, answer))).toEqual({ state: 'pending' });
    expect((await sub(s)).status).toBe('trialing');
    expect((await good(call('get', '/billing/overview', s.t))).waitingChange.paymentOnItsWay).toBe(true);
    expect((await call('post', '/billing/change-plan/withdraw', s.t)).status).toBe(409);
    razorpay.set(p, 'captured');
    expect(await good(verify(s, answer))).toEqual({ state: 'paid' });
    expect(await good(verify(s, answer))).toEqual({ state: 'paid' });
    await paidOnce(s);
    expect((await payments(s))[0]).toMatchObject({ method: 'razorpay', reference: p, channel: 'upi', currency: 'INR' });
  });

  it('a failed payment starts nothing, though the browser says otherwise', async () => {
    const s = await asking();
    const answer = razorpay.answer(razorpay.pay(await openPayment(s.id), { status: 'failed' }));
    expect(await good(verify(s, answer))).toEqual({ state: 'failed' });
    expect((await sub(s)).status).toBe('trialing');
  });

  it('is found by itself when Razorpay cannot be asked at that moment', async () => {
    const s = await asking();
    const answer = razorpay.answer(razorpay.pay(await openPayment(s.id)));
    razorpay.broken = 500;
    expect(await good(verify(s, answer))).toEqual({ state: 'pending' });
    expect((await sub(s)).status).toBe('trialing');
    razorpay.broken = null;
    await later(2);
    await paidOnce(s);
  });
});

describe('messages from Razorpay', () => {
  it('count only with the right signature over the unchanged text', async () => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id));
    const before = await db().gatewayEvent.count();
    const body = razorpay.event('payment.captured', p);
    expect((await razorpay.send('payment.captured', p, { signature: 'b'.repeat(64) })).status).toBe(401);
    expect((await razorpay.send('payment.captured', p, { signature: '' })).status).toBe(401);
    // Signed with the key secret, or for another text.
    expect((await razorpay.send('payment.captured', p, { signature: razorpay.answer(p).razorpay_signature })).status).toBe(401);
    const { createHmac } = await import('node:crypto');
    const signature = createHmac('sha256', config.RAZORPAY_WEBHOOK_SECRET!).update(body).digest('hex');
    expect((await razorpay.send('', '', { body: `${body} `, signature })).status).toBe(401);
    expect(await db().gatewayEvent.count()).toBe(before);
    expect((await sub(s)).status).toBe('trialing');
    expect((await razorpay.send('', '', { body, signature })).status).toBe(200);
    await drainJobs();
    await paidOnce(s);
  });

  it('the same message twenty times at the same moment is kept and used once', async () => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id));
    const eventId = `evt_${randomUUID().slice(0, 12)}`;
    const all = await Promise.all(Array.from({ length: 20 }, () => razorpay.send('payment.captured', p, { eventId })));
    expect(new Set(all.map((r) => r.status))).toEqual(new Set([200]));
    await drainJobs();
    expect(await event(eventId)).toEqual([expect.objectContaining({ attempts: 1, outcome: 'done' })]);
    await paidOnce(s);
  });

  it('message first, browser second; and the other way round', async () => {
    const a = await asking();
    const pa = razorpay.pay(await openPayment(a.id));
    await tell('payment.captured', pa);
    expect(await good(verify(a, razorpay.answer(pa)))).toEqual({ state: 'paid' });
    await paidOnce(a);
    const b = await asking();
    const pb = razorpay.pay(await openPayment(b.id));
    expect(await good(verify(b, razorpay.answer(pb)))).toEqual({ state: 'paid' });
    await tell('order.paid', pb);
    await tell('payment.captured', pb);
    await paidOnce(b);
  });

  it('browser, messages, the regular check and staff at the same moment pay once', async () => {
    const s = await asking();
    await payOnline(s.id);
    // An add-on, because one started twice would show.
    const o = await good(call('post', '/billing/addon-orders', s.t, { addonId }));
    const p = razorpay.pay(await openPayment(o.invoice.id));
    const answer = razorpay.answer(p);
    const r = await Promise.all([
      ...[1, 2, 3].map(() => verify(s, answer, o.invoice.id)), razorpay.send('payment.authorized', p), razorpay.send('payment.captured', p), razorpay.send('order.paid', p),
      call('post', `/platform/billing/invoices/${o.invoice.id}/check-online`, operator), checkout(s, o.invoice.id),
    ]);
    expect(r.map((x) => x.status)).toEqual(r.map(() => 200));
    await drainJobs();
    expect((await payments(s)).filter((x) => x.invoiceId === o.invoice.id)).toEqual([expect.objectContaining({ status: 'confirmed', attention: null })]);
    expect(await as(s, () => db().addonSubscription.count())).toBe(1);
    expect([await logged(s, 'billing.payment_confirmed'), await logged(s, 'marketplace.order_paid')]).toEqual([2, 1]);
    expect(mailsTo(s.email).filter((t) => t === `Payment received for invoice ${o.invoice.number}`)).toHaveLength(1);
  });

  it('that come in the wrong order do not undo anything', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    const first = razorpay.pay(orderId, { status: 'failed' });
    const second = razorpay.pay(orderId);
    await tell('order.paid', second);
    await tell('payment.failed', first);
    await tell('payment.authorized', second);
    await paidOnce(s);
    expect((await payments(s)).map((p) => p.status).sort()).toEqual(['confirmed', 'rejected']);
    // The order is not opened again by the failure that was told late, and nobody is told to pay again.
    await later(60);
    expect(mailsTo(s.email).filter((t) => t.includes('did not go through'))).toEqual([]);
  });

  it('about something else are answered and left alone; the customer comes from our own order', async () => {
    const [s, other] = [await asking(), await asking()];
    const kept = async (type: string, id: string, body?: string) => {
      const eventId = `evt_${randomUUID().slice(0, 12)}`;
      await tell(type, id, { eventId, body });
      return (await event(eventId))[0]!;
    };
    const p = razorpay.pay(await openPayment(s.id));
    expect(await kept('settlement.processed', p)).toMatchObject({ outcome: 'not needed', attempts: 0 });
    // Another product on the same Razorpay account.
    const theirs = razorpay.pay((razorpay.orders.set('order_TheirOwn1', { id: 'order_TheirOwn1', amount: 500, currency: 'INR', receipt: 'theirs', status: 'created', amount_due: 500, notes: {} }), 'order_TheirOwn1'));
    expect(await kept('payment.captured', theirs)).toMatchObject({ outcome: 'not ours' });
    const body = JSON.parse(razorpay.event('payment.captured', p));
    body.payload.payment.entity.notes = { organizationId: other.org, invoiceId: other.id };
    const e = await kept('payment.captured', p, JSON.stringify(body));
    expect(e.outcome).toBe('done');
    // Nothing about the person who paid is kept.
    expect(JSON.stringify(e)).not.toMatch(/payer@|\+91/);
    expect((await invoice(other)).status).toBe('due');
    await paidOnce(s);
  });

  it('are worked on later when Razorpay cannot be asked now', async () => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id));
    const eventId = `evt_${randomUUID().slice(0, 12)}`;
    razorpay.broken = 500;
    await tell('payment.captured', p, { eventId });
    expect((await event(eventId))[0]).toMatchObject({ handledAt: null, attempts: 3 });
    razorpay.broken = null;
    // Only the message is left to find it by.
    await as(s, () => db().saasOnlineOrder.updateMany({ data: { nextCheckAt: null } }));
    await later(3);
    expect((await event(eventId))[0]).toMatchObject({ outcome: 'done' });
    await paidOnce(s);
  });
});

describe('payments that fail', () => {
  it('leave the invoice open; the same order can be paid afterwards', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    const p = razorpay.pay(orderId, { status: 'failed', error_description: 'The bank declined the payment' });
    await tell('payment.failed', p);
    expect((await payments(s))[0]).toMatchObject({ status: 'rejected', rejectReason: 'The bank declined the payment' });
    expect((await good(checkout(s))).orderId).toBe(orderId);
    await tell('payment.captured', razorpay.pay(orderId));
    await paidOnce(s);
    await later(60);
    expect(mailsTo(s.email).filter((t) => t.includes('did not go through'))).toEqual([]);
  });

  it('and are not made again: one mail, after a while', async () => {
    const s = await asking();
    await tell('payment.failed', razorpay.pay(await openPayment(s.id), { status: 'failed' }));
    await later(5);
    expect(mailsTo(s.email)).toEqual([]);
    await later(20);
    await later(40);
    expect(mailsTo(s.email)).toEqual([`Your payment for invoice ${s.number} did not go through`]);
  });

  it('a failed payment whose money arrives after all still counts', async () => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id), { status: 'failed' });
    await tell('payment.failed', p);
    razorpay.set(p, 'captured');
    await tell('payment.captured', p);
    await paidOnce(s);
  });
});

describe('money that does not fit', () => {
  const unused = async (s: Shop, p: string, attention: string) => {
    await drainJobs();
    expect((await payments(s)).find((x) => x.gatewayPaymentId === p)).toMatchObject({ status: 'confirmed', attention, attentionDoneAt: null });
    expect(await listed(p)).toMatchObject({ attention, organizationId: s.org, organization: { name: expect.any(String) }, invoice: { number: s.number } });
    expect(await logged(s, 'billing.payment_unused')).toBe(1);
    expect(mailsTo('billing@teamgodevs.test')).toEqual([expect.stringContaining('Unused payment')]);
    expect(mailsTo(s.email)).toEqual([`Your payment for invoice ${s.number}`]);
    // Telling it again changes nothing.
    await tell('order.paid', p);
    expect(await logged(s, 'billing.payment_unused')).toBe(1);
  };

  it('because the invoice was withdrawn while the window was open: kept, shown to staff, starts nothing', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    await good(call('post', '/billing/change-plan/withdraw', s.t));
    const p = razorpay.pay(orderId);
    expect(await good(verify(s, razorpay.answer(p)))).toEqual({ state: 'unused' });
    await unused(s, p, 'invoice_void');
    expect((await sub(s)).status).toBe('trialing');
    const row = (await payments(s))[0]!;
    expect((await call('post', `/platform/billing/online-payments/${row.id}/settle`, support, { note: 'Refunded' })).status).toBe(403);
    expect((await call('post', `/platform/billing/online-payments/${row.id}/settle`, operator, {})).status).toBe(422);
    await good(call('post', `/platform/billing/online-payments/${row.id}/settle`, operator, { note: 'Agreed with the customer' }));
    expect(await listed(p)).toBeUndefined();
    expect((await call('post', `/platform/billing/online-payments/${row.id}/settle`, operator, { note: 'Again' })).status).toBe(409);
  });

  it('because another choice replaced the invoice: the new one is still to be paid', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    const next = await good(call('post', '/billing/subscribe', s.t, { planId: growthId, interval: 'annual' }));
    const p = razorpay.pay(orderId);
    await tell('payment.captured', p);
    await unused(s, p, 'invoice_void');
    expect((await sub(s)).status).toBe('trialing');
    await payOnline(next.invoice.id);
    expect(await sub(s)).toMatchObject({ status: 'active', interval: 'annual' });
  });

  it('because the invoice is paid already: the second payment starts nothing and goes back', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    await tell('payment.captured', razorpay.pay(orderId));
    const after = await sub(s);
    mails = [];
    const p = razorpay.pay(orderId);
    await tell('payment.captured', p);
    await unused(s, p, 'invoice_paid');
    expect(await sub(s)).toEqual(after);
    // Staff refund it at Razorpay, and that settles it.
    await tell('refund.processed', razorpay.refund(p));
    expect((await payments(s)).at(-1)).toMatchObject({ refundedMinor: s.totalMinor, attention: 'invoice_paid', attentionDoneAt: expect.any(Date) });
    expect(await listed(p)).toBeUndefined();
    expect(mailsTo(s.email).at(-1)).toBe(`Refund for invoice ${s.number}`);
    expect(await sub(s)).toEqual(after);
  });

  it.each([['less', { amount: 100 }], ['part', { amount: 206_400 }], ['more', { amount: 999_900 }], ['another currency', { currency: 'USD' }]])('because it is %s: the invoice stays open', async (_what, over) => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id), over);
    expect(await good(verify(s, razorpay.answer(p)))).toEqual({ state: 'unused' });
    await unused(s, p, 'wrong_amount');
    expect([(await invoice(s)).status, (await sub(s)).status]).toEqual(['due', 'trialing']);
    // The invoice can still be paid properly.
    await payOnline(s.id);
    expect((await sub(s)).status).toBe('active');
  });

  it('because of an error on our side: staff see it, and it is used once that is repaired', async () => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id));
    const c = new pg.Client({ connectionString: testDb.adminUrl() });
    await c.connect();
    try {
      await c.query(`CREATE FUNCTION broken() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken for a test'; END $$`);
      await c.query('CREATE TRIGGER broken BEFORE UPDATE ON saas_invoices FOR EACH ROW EXECUTE FUNCTION broken()');
      await tell('payment.captured', p);
      expect((await payments(s))[0]).toMatchObject({ status: 'submitted', capturedAt: expect.any(Date), attention: 'waiting' });
      expect((await listed(p)).attentionNote).not.toContain('broken');
      expect((await sub(s)).status).toBe('trialing');
      await c.query('DROP TRIGGER broken ON saas_invoices');
    } finally { await c.end(); }
    await later(10);
    await paidOnce(s);
    expect(await listed(p)).toBeUndefined();
  });

  it('because it is already going back: it is not used', async () => {
    const s = await asking();
    const p = razorpay.pay(await openPayment(s.id));
    razorpay.refund(p, undefined, 'pending');
    await tell('payment.captured', p);
    expect((await payments(s))[0]).toMatchObject({ status: 'confirmed', attention: 'refunded_unused' });
    expect((await sub(s)).status).toBe('trialing');
    expect((await invoice(s)).status).toBe('due');
  });

  it('the bank gave it back before it arrived: a failed payment', async () => {
    const s = await asking();
    const p = await payLater(s.id);
    razorpay.payments.get(p)!.captured = false;
    const r = razorpay.refund(p);
    await tell('refund.processed', r);
    expect((await payments(s))[0]).toMatchObject({ status: 'rejected', capturedAt: null });
    await payOnline(s.id);
    await as(s, async () => expect((await db().subscription.findFirstOrThrow()).status).toBe('active'));
  });
});

describe('money that comes late', () => {
  it('days after the trial has ended: access opens, with a full period', async () => {
    const s = await asking('retail');
    const p = await payLater(s.id);
    await as(s, () => db().subscription.updateMany({ data: { trialEndsAt: new Date(Date.now() - 2 * DAY), currentPeriodEnd: new Date(Date.now() - 2 * DAY) } }));
    expect((await call('get', '/products', s.t)).status).toBe(402);
    razorpay.set(p, 'captured');
    await tell('payment.captured', p);
    const now = await sub(s);
    expect(now.status).toBe('active');
    expect(now.currentPeriodEnd).toEqual(addInterval(now.currentPeriodStart, 'monthly'));
    expect((await call('get', '/products', s.t)).status).toBe(200);
  });

  it('after the subscription was suspended: access comes back', async () => {
    const s = await asking();
    await payOnline(s.id);
    const end = (await sub(s)).currentPeriodEnd;
    await runRenewals(new Date(end.getTime() + MINUTE));
    const renewal = await as(s, () => db().saasInvoice.findFirstOrThrow({ where: { reason: 'renewal' } }));
    await runRenewals(new Date(renewal.dueDate.getTime() + 8 * DAY));
    expect((await sub(s)).status).toBe('suspended');
    const p = razorpay.pay((await good(checkout(s, renewal.id))).orderId);
    expect((await sub(s)).status).toBe('suspended');
    expect(await good(verify(s, razorpay.answer(p), renewal.id))).toEqual({ state: 'paid' });
    expect((await sub(s)).status).toBe('active');
  });
});

describe('disputes', () => {
  const STAFF = 'billing@teamgodevs.test';

  it('are shown to staff until they are decided, and never switch access off by themselves', async () => {
    const s = await asking();
    const { paymentId } = await payOnline(s.id);
    const before = await sub(s);
    await drainJobs();
    mails = [];
    await tell('payment.dispute.created', paymentId, { eventId: `evt_d_${s.number}` });
    await tell('payment.dispute.created', paymentId, { eventId: `evt_d_${s.number}` });
    expect(await listed(paymentId)).toMatchObject({ attention: 'disputed', attentionDoneAt: null });
    expect(mailsTo(STAFF)).toEqual([`Dispute about invoice ${s.number}`]);
    expect(mails[0]!.body).toContain('Answer it in the Razorpay dashboard');
    // The customer hears nothing from us, and it still counts as paid.
    expect(mailsTo(s.email)).toEqual([]);
    expect(await good(checkout(s))).toEqual({ state: 'paid' });
    expect(await sub(s)).toEqual(before);
    await tell('payment.dispute.under_review', paymentId);
    await tell('payment.dispute.won', paymentId);
    expect((await payments(s))[0]).toMatchObject({ attention: 'disputed', attentionDoneAt: expect.any(Date), attentionDoneBy: { name: 'Razorpay', note: 'Dispute won' } });
    expect(await listed(paymentId)).toBeUndefined();
  });

  it('that are lost wait for a person, also after the file is closed', async () => {
    const s = await asking();
    const { paymentId } = await payOnline(s.id);
    await tell('payment.dispute.created', paymentId);
    await tell('payment.dispute.lost', paymentId);
    await tell('payment.dispute.closed', paymentId);
    expect(await listed(paymentId)).toMatchObject({ attention: 'dispute_lost', attentionDoneAt: null });
    expect((await sub(s)).status).toBe('active');
    await good(call('post', `/platform/billing/online-payments/${(await payments(s))[0]!.id}/settle`, operator, { note: 'Access ended' }));
    expect(await listed(paymentId)).toBeUndefined();
  });

  it('do not hide behind a refund, nor change why a payment was not used', async () => {
    const s = await asking();
    const { paymentId } = await payOnline(s.id);
    await tell('payment.dispute.created', paymentId);
    await tell('refund.processed', razorpay.refund(paymentId, 1_000));
    expect((await payments(s))[0]).toMatchObject({ refundedMinor: 1_000, attention: 'disputed', attentionDoneAt: null });
    const other = await asking();
    const p = razorpay.pay(await openPayment(other.id), { amount: 100 });
    await tell('payment.captured', p);
    await tell('payment.dispute.created', p);
    expect(await listed(p)).toMatchObject({ attention: 'wrong_amount', attentionNote: expect.stringContaining('disputed') });
  });

  it('about a payment of somebody else are left alone', async () => {
    razorpay.orders.set('order_TheirOwn2', { id: 'order_TheirOwn2', amount: 500, currency: 'INR', receipt: 'theirs', status: 'created', amount_due: 500, notes: {} });
    const theirs = razorpay.pay('order_TheirOwn2');
    await tell('payment.dispute.created', theirs);
    expect(await db().gatewayEvent.findFirst({ where: { gatewayPaymentId: theirs } })).toMatchObject({ outcome: 'not ours' });
  });
});

describe('refunds', () => {
  it('in part, then in full: recorded once each, shown to both sides, and access goes on', async () => {
    const s = await asking();
    const { paymentId } = await payOnline(s.id);
    const before = await sub(s);
    await drainJobs();
    mails = [];
    const part = razorpay.refund(paymentId, 100_000);
    await Promise.all([razorpay.send('refund.created', part), razorpay.send('refund.processed', part), razorpay.send('refund.processed', part)]);
    await drainJobs();
    expect((await payments(s))[0]).toMatchObject({ status: 'confirmed', refundedMinor: 100_000, attention: 'refunded', refunds: [expect.objectContaining({ status: 'processed', amountMinor: 100_000 })] });
    expect(mailsTo(s.email)).toEqual([`Refund for invoice ${s.number}`]);
    expect(mailsTo('billing@teamgodevs.test')).toEqual([`Refund for invoice ${s.number}`]);
    expect(await listed(paymentId)).toMatchObject({ attention: 'refunded', refundedMinor: 100_000 });
    expect((await good(call('get', `/billing/invoices/${s.id}`, s.t))).payments[0]).toMatchObject({ refundedMinor: 100_000, refunds: [expect.objectContaining({ amountMinor: 100_000, status: 'processed' })] });
    await good(call('post', `/platform/billing/online-payments/${(await payments(s))[0]!.id}/settle`, operator, { note: 'Goodwill, access goes on' }));
    // What staff write is not for the customer.
    for (const path of ['/billing/overview', '/billing/invoices', `/billing/invoices/${s.id}`]) expect(JSON.stringify(await good(call('get', path, s.t)))).not.toMatch(/Goodwill|attentionNote|"bank"/);
    // The rest asks for a decision again.
    await tell('refund.processed', razorpay.refund(paymentId));
    const now = (await payments(s))[0]!;
    expect(now).toMatchObject({ refundedMinor: s.totalMinor, attention: 'refunded', attentionDoneAt: null });
    expect(now.refunds).toHaveLength(2);
    // Ending access is not decided by the software.
    expect(await sub(s)).toEqual(before);
    expect((await invoice(s)).status).toBe('paid');
    expect(await listed(paymentId, 'refunded')).toBeDefined();
  });

  it('that take a while or fail', async () => {
    const s = await asking();
    const { paymentId } = await payOnline(s.id);
    const r = razorpay.refund(paymentId, 5_000, 'pending');
    await tell('refund.created', r);
    expect((await payments(s))[0]).toMatchObject({ refundedMinor: 0, attention: null, refunds: [expect.objectContaining({ status: 'pending' })] });
    razorpay.refunds.get(r)!.status = 'failed';
    await tell('refund.failed', r);
    expect((await payments(s))[0]).toMatchObject({ refundedMinor: 0, attention: null, refunds: [expect.objectContaining({ status: 'failed' })] });
    expect(await logged(s, 'billing.refund_failed')).toBe(1);
  });

  it('whose message got lost are found with "check again"', async () => {
    const s = await asking();
    const { paymentId } = await payOnline(s.id);
    razorpay.refund(paymentId, 7_000);
    expect((await call('post', `/platform/billing/invoices/${s.id}/check-online`, support)).status).toBe(403);
    expect((await call('post', `/platform/billing/invoices/${s.id}/check-online`, s.t)).status).toBeGreaterThanOrEqual(400);
    await good(call('post', `/platform/billing/invoices/${s.id}/check-online`, operator));
    expect((await payments(s))[0]!.refundedMinor).toBe(7_000);
  });
});

describe('the regular check', () => {
  it('finds a payment that nobody told us about, and is registered', async () => {
    const s = await asking();
    razorpay.pay(await openPayment(s.id));
    await later(1);
    expect((await sub(s)).status).toBe('trialing');
    await later(6);
    await paidOnce(s);
    registerCoreSchedules();
    expect(listSchedules()).toContainEqual({ name: 'saas.online-payments', everyMs: 5 * MINUTE });
    expect(await runScheduleNow('saas.online-payments')).toMatchObject({ skipped: false });
  });

  it('asks less and less often, and stops after some days', async () => {
    const s = await asking();
    const orderId = await openPayment(s.id);
    const asked = () => razorpay.calls.filter((c) => c === `GET /v1/orders/${orderId}/payments`).length;
    const start = Date.now();
    const at = (minutes: number) => onDay(new Date(start + minutes * MINUTE), () => checkOnlinePayments());
    await at(6); await at(7); await at(8);
    expect(asked()).toBe(1);
    for (let h = 1; h <= 24 * 20; h += 2) await at(h * 60);
    expect(asked()).toBeGreaterThan(8);
    expect(asked()).toBeLessThan(20);
    expect((await orders(s))[0]!.nextCheckAt).toBeNull();
  });

  it('two at the same moment ask once; it gives up soon when Razorpay is away', async () => {
    const all = [await asking(), await asking(), await asking(), await asking(), await asking(), await asking()];
    const ids = [];
    for (const s of all) ids.push(await openPayment(s.id));
    const at = new Date(Date.now() + 6 * MINUTE);
    razorpay.broken = 500;
    razorpay.calls = [];
    await onDay(at, () => checkOnlinePayments());
    expect(razorpay.calls.length).toBeLessThanOrEqual(3);
    razorpay.broken = null;
    for (const id of ids) razorpay.pay(id);
    razorpay.calls = [];
    await onDay(new Date(at.getTime() + 20 * MINUTE), () => Promise.all([checkOnlinePayments(), checkOnlinePayments()]));
    for (const id of ids) expect(razorpay.calls.filter((c) => c === `GET /v1/orders/${id}/payments`)).toHaveLength(1);
    for (const s of all) await paidOnce(s);
  });
});

describe('the records', () => {
  it('are visible to their own business only, and cannot be deleted', async () => {
    const [s, other] = [await asking(), await asking()];
    const { paymentId } = await payOnline(s.id);
    await tell('refund.processed', razorpay.refund(paymentId, 1_000));
    for (const table of ['saas_payments', 'saas_online_orders', 'saas_payment_refunds']) {
      const count = () => rawQuery<{ n: number }>(Prisma.raw(`SELECT count(*)::int AS n FROM ${table}`));
      expect([table, await as(other, count)]).toEqual([table, [{ n: 0 }]]);
      expect([table, await count()]).toEqual([table, [{ n: 0 }]]);
      expect([table, await as(s, count)]).toEqual([table, [{ n: 1 }]]);
      await expect(as(s, () => rawQuery(Prisma.raw(`DELETE FROM ${table}`)))).rejects.toThrow(/permission denied/);
    }
    await expect(rawQuery(Prisma.raw('DELETE FROM gateway_events'))).rejects.toThrow(/permission denied/);
    expect((await call('get', `/billing/invoices/${s.id}`, other.t)).status).toBe(404);
    expect((await call('get', '/platform/billing/online-payments', s.t)).status).toBeGreaterThanOrEqual(400);
  });

  it('the database refuses a used payment without money, a second open order and a refund above the payment', async () => {
    const s = await asking();
    await payLater(s.id);
    const [p] = await payments(s);
    await expect(as(s, () => db().saasPayment.update({ where: { id: p!.id }, data: { status: 'confirmed' } }))).rejects.toThrow(/saas_payments_online_chk/);
    await expect(as(s, () => db().saasPayment.update({ where: { id: p!.id }, data: { refundedMinor: s.totalMinor + 1 } }))).rejects.toThrow(/saas_payments_online_chk/);
    await expect(as(s, () => db().saasOnlineOrder.create({ data: { organizationId: s.org, invoiceId: s.id, testMode: true, amountMinor: 1 } }))).rejects.toThrow(/Unique constraint|one_open/);
    expect(await withoutTenant('test: open orders of the invoice', () => db().saasOnlineOrder.count({ where: { invoiceId: s.id, status: 'open' } }))).toBe(1);
  });
});
