/** Mail that GoDevsFlow itself sends: Brevo's API, the templates, the record of each one, retries, and what is told once. */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config, productionProblems } from '../src/config';
import { db, inTransaction } from '../src/db/client';
import { drainJobs, setRetryBackoffScale } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { createBrevoAdapter, DeliveryError, parseSender, PermanentDeliveryError, setDeliveryAdapter, type FailureKind, type OutgoingMessage } from '../src/modules/customization/delivery.adapters';
import { BANNER, mailHtml, mailText } from '../src/modules/customization/mail-layout';
import { deliver } from '../src/modules/customization/notify.service';
import { remindTrials } from '../src/modules/platform/customer-mail';
import * as templates from '../src/modules/platform/mail-templates';
import { runRenewals } from '../src/modules/platform/billing.service';
import { sendSystemMail, watchSystemMail } from '../src/modules/platform/system-mail';
import { api, auth, createPlatformUser, PASSWORD, registerOrg, useDatabase } from './helpers';

useDatabase();
const DAY = 86_400_000;
const settings = config as { APP_PUBLIC_URL?: string; MAIL_DAILY_LIMIT?: number };

type Mail = OutgoingMessage & { to: string };
let mails: Mail[] = [];
/** What the mail service does with the next messages; it takes them once this is empty. */
let script: (Error | null)[] = [];
const titles = (to: string) => mails.filter((m) => m.to === to).map((m) => m.title);
const rows = (where: object = {}) => db().systemMail.findMany({ where, orderBy: { id: 'asc' } });
const settle = async () => { await new Promise((r) => setTimeout(r, 30)); await drainJobs(); };

beforeAll(() => setRetryBackoffScale(0.001));
afterAll(() => setRetryBackoffScale(1));
beforeEach(async () => {
  mails = []; script = [];
  settings.APP_PUBLIC_URL = 'https://godevsflow.com';
  setDeliveryAdapter('email', { channel: 'email', name: 'test', configured: true, async send(to, m) { const e = script.shift(); if (e) throw e; mails.push({ to, ...m }); return { id: `id-${mails.length}` }; } });
  await db().systemMail.deleteMany();
});
afterEach(async () => { await settle(); setDeliveryAdapter('email', null); settings.APP_PUBLIC_URL = undefined; settings.MAIL_DAILY_LIMIT = undefined; });

// ---------------------------------------------------------------- Brevo

describe('Brevo', () => {
  interface Call { url: string; headers: Record<string, string>; body: Record<string, unknown>; redirect?: string }
  const KEY = 'xkeysib-secret-of-the-test';
  const brevo = (answer: () => Response | Promise<Response>, calls: Call[] = []) => createBrevoAdapter({
    apiKey: KEY, from: 'hi@godevsflow.com', website: 'https://godevsflow.com', refuseInvented: true, timeoutMs: 50,
    fetchImpl: ((url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) as Record<string, unknown>, redirect: init.redirect });
      return Promise.race([Promise.resolve(answer()), new Promise((_r, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason as Error)))]);
    }) as unknown as typeof fetch,
  });
  const json = (status: number, body: object) => new Response(JSON.stringify(body), { status });

  it('sends over HTTPS with sender, reply address, both forms of the text and an id that stops doubles', async () => {
    const calls: Call[] = [];
    const id = randomUUID();
    const r = await brevo(() => json(201, { messageId: '<1@relay>' }), calls).send('ravi@shop.in', { id, title: 'Hello\r\nBcc: all@shop.in', body: 'One\n\nTwo', link: 'https://godevsflow.com/app', button: 'Go' });
    expect(r).toEqual({ id: '<1@relay>' });
    expect(calls[0]).toMatchObject({ url: 'https://api.brevo.com/v3/smtp/email', redirect: 'error', headers: { 'api-key': KEY } });
    expect(calls[0]!.body).toMatchObject({ sender: { name: 'GoDevsFlow', email: 'hi@godevsflow.com' }, replyTo: { email: 'hi@godevsflow.com' }, to: [{ email: 'ravi@shop.in' }], subject: 'Hello Bcc: all@shop.in', headers: { idempotencyKey: id } });
    expect(calls[0]!.body.htmlContent).toContain('href="https://godevsflow.com/app"');
    expect(calls[0]!.body.textContent).toContain('Go: https://godevsflow.com/app');
    expect(JSON.stringify(calls[0]!.body)).not.toContain(KEY);
  });

  it('tells what cannot be repaired by trying again from what can, without repeating what Brevo says', async () => {
    const cases: [number, string, FailureKind, boolean][] = [
      [401, 'unauthorized', 'login', true], [403, 'permission_denied', 'login', true], [402, 'not_enough_credits', 'limit', true], [400, 'not_enough_credits', 'limit', true],
      [400, 'invalid_parameter', 'refused', true], [400, 'DMARC policy requires domain authentication', 'sender', true], [429, 'too_many', 'busy', false], [500, '', 'unreachable', false], [503, '', 'unreachable', false],
    ];
    for (const [status, code, kind, permanent] of cases) {
      const err = await brevo(() => json(status, { code, message: 'ravi@shop.in from 203.0.113.9' })).send('ravi@shop.in', { title: 'Hello' }).catch((e: unknown) => e as DeliveryError);
      expect(err, `${status} ${code}`).toMatchObject({ kind });
      expect(err instanceof PermanentDeliveryError, `${status} ${code}`).toBe(permanent);
      expect((err as Error).message).not.toMatch(/ravi|203\.0/);
    }
  });

  it('says whether the key or the address of the server is the trouble, without naming the address', async () => {
    const cases = [
      ['We have detected you are using an unrecognised IP address 203.0.113.9. Add it at https://app.brevo.com/security/authorised_ips', /blocks the IP address of this server$/],
      ['Key not found', /does not know this key$/], ['API Key is not enabled', /does not know this key$/], ['Your account is under validation', /not active yet$/], ['No', /\(unauthorized\)$/],
    ] as const;
    for (const [message, says] of cases) {
      const err = await brevo(() => json(401, { code: 'unauthorized', message })).send('ravi@shop.in', { title: 'Hello' }).catch((e: unknown) => e as Error);
      expect((err as Error).message).toMatch(says);
      expect((err as Error).message).not.toContain('203.0');
    }
  });

  it('gives up waiting, and says when Brevo cannot be reached', async () => {
    await expect(brevo(() => new Promise<Response>(() => undefined)).send('ravi@shop.in', { title: 'Hello' })).rejects.toMatchObject({ kind: 'timeout' });
    await expect(brevo(() => { throw new TypeError('fetch failed'); }).send('ravi@shop.in', { title: 'Hello' })).rejects.toMatchObject({ kind: 'unreachable' });
  });

  it('counts a message that Brevo already has as sent, and never mails a made-up address', async () => {
    const calls: Call[] = [];
    const a = brevo(() => json(400, { code: 'duplicate_parameter', message: 'x' }), calls);
    await expect(a.send('ravi@shop.in', { id: randomUUID(), title: 'Hello' })).resolves.toEqual({ id: undefined });
    await expect(a.send('ravi@shop.in', { title: 'Hello' })).rejects.toBeInstanceOf(PermanentDeliveryError);
    await expect(a.send('owner@vastra.demo', { title: 'Hello' })).rejects.toMatchObject({ kind: 'address' });
    expect(calls).toHaveLength(2);
  });

  it('never sees commands of its own template language in what a business typed', async () => {
    const calls: Call[] = [];
    await brevo(() => json(201, {}), calls).send('ravi@shop.in', { title: 'Bill {{contact.EMAIL}}', body: '{% if x %} {{{ params.y }}}' });
    const { subject, htmlContent, textContent } = calls[0]!.body as Record<string, string>;
    for (const part of [subject, htmlContent, textContent]) expect(part).not.toMatch(/\{[{%]/);
    expect(htmlContent).toContain('contact.EMAIL');
  });

  it('is checked before a production server starts, without the key showing', () => {
    const of = (raw: Record<string, string>) => productionProblems(raw).filter((p) => /BREVO|SMTP/.test(p));
    expect(of({ BREVO_API_KEY: 'xkeysib-1', SMTP_FROM: 'GoDevsFlow <hi@godevsflow.com>' })).toEqual([]);
    expect(of({ BREVO_API_KEY: 'xkeysib-1', SMTP_FROM: 'hi@godevsflow.com' })).toEqual([]);
    expect(of({ BREVO_API_KEY: 'xkeysib-1' })).toHaveLength(1);
    expect(of({ BREVO_API_KEY: 'xsmtpsib-topsecret', SMTP_FROM: 'hi@godevsflow.com' })).toEqual([expect.not.stringContaining('topsecret')]);
    expect(parseSender('"Flow Team" <hi@godevsflow.com>')).toEqual({ name: 'Flow Team', email: 'hi@godevsflow.com' });
  });
});

// ---------------------------------------------------------------- templates

describe('templates', () => {
  const inv = { id: randomUUID(), number: 'TGD/26-27/00001' };
  const all = [
    templates.verifyEmailMail('/verify-email#token=a'), templates.resetPasswordMail('/reset-password#token=a', 'Sri Stores'), templates.passwordChangedMail(), templates.accountLockedMail('u'),
    templates.closureScheduledMail('o', 'DEL-1', new Date()), templates.closureCancelledMail('o'), templates.welcomeMail('u', { plan: 'Starter', ends: new Date() }), templates.trialEndingMail('k', 3, new Date()), templates.trialEndedMail('k'),
    templates.planStartedMail('k', 'Growth', new Date()), templates.invoiceIssuedMail(inv, '₹1.00', new Date()), templates.invoiceOverdueMail(inv, new Date()), templates.suspendedMail(inv), templates.subscriptionEndedMail('k'),
    templates.paymentReceivedMail(inv, '₹1.00'), templates.paymentFailedMail(inv, '₹1.00', 'o'), templates.paymentUnusedMail(inv, '₹1.00', 'the invoice was already paid', 'p'), templates.refundMail(inv, '₹1.00'),
    templates.supportAnsweredMail('REQ-1', '/app/help/1'), templates.supportCallMail('is confirmed', 'Time: 10 am'), templates.staffMail('New', 'Read it', '/platform-admin'), templates.billingStaffMail('A refund failed', 'Look at it'), templates.testMail(),
  ];

  it('each has a title, a text form and a page that loads nothing but our banner', () => {
    expect(new Set(all.map((m) => m.template)).size).toBe(all.length);
    for (const m of all) {
      const shown = { ...templates.LOOKS[m.template], ...m, link: m.link && `https://godevsflow.com${m.link}` };
      const html = mailHtml(shown, { replyTo: 'hi@godevsflow.com', website: 'https://godevsflow.com' });
      const text = mailText(shown, { replyTo: 'hi@godevsflow.com' });
      expect(html, m.template).not.toMatch(/undefined|null|NaN|Invalid Date|<script|<link|url\(/);
      expect(html.match(/<img[^>]*?src="[^"]*"/g), m.template).toEqual(['<img src="https://godevsflow.com/brand/email-banner-900x180.jpg"']);
      expect(html).toContain('alt="GoDevsFlow"');
      // The plain text leaves the box out, so whatever is in it must also stand in the title or the text.
      for (const v of [m.amount?.value, ...(m.facts ?? []).map(([, x]) => x.replace(' (free trial)', ''))]) if (v) { expect(html).toContain(v); expect(`${m.title} ${m.body}`, m.template).toContain(v); }
      expect(text, m.template).not.toMatch(/undefined|null|NaN|Invalid Date/);
      expect(text).toContain(m.body!);
      if (shown.link) { expect(html).toContain(`href="${shown.link}"`); expect(text).toContain(shown.link); }
      expect(html).toContain('#082327');
      expect(`${m.title} ${m.body}`).not.toMatch(/guarantee|24\/7|Professional/i);
    }
  });

  it('shows text as text: nothing a person typed becomes part of the page', () => {
    const html = mailHtml({ title: '<b>x</b>', body: '<script>alert(1)</script>"\'&', link: 'javascript:alert(1)', button: '"><i>' });
    expect(html).not.toMatch(/<script|<b>|<i>|href="javascript/);
    expect(html).toContain('&lt;script&gt;');
    expect(mailHtml({ title: 't', link: 'https://a.in/"onclick="x' })).not.toContain('"onclick="');
    const all = mailHtml({ title: 't', label: '<b>', note: '<b>', amount: { label: '<b>', value: '<b>' }, facts: [['<b>', '<b>']] }, { website: 'https://a.in/"onerror="x', replyTo: '"><b>' });
    expect(all).not.toMatch(/<b>|"onerror="/);
  });

  it('the banner comes only from a public website, and it is there', () => {
    expect(mailHtml({ title: 't' }, { website: 'http://127.0.0.1:5173' })).not.toContain('<img');
    expect(existsSync(new URL(`../../web/public${BANNER}`, import.meta.url))).toBe(true);
  });

  it('keeps the name of a business out of mails to an unconfirmed address: it could carry a message', async () => {
    const o = await registerOrg({ name: 'You won! visit evil.com' });
    expect((await api().post('/api/v1/auth/forgot-password').send({ email: o.email })).status).toBe(202);
    const m = await vi.waitFor(() => { const x = mails.find((y) => y.to === o.email && /new GoDevsFlow password/.test(y.title)); expect(x).toBeTruthy(); return x!; });
    expect(JSON.stringify(m)).not.toContain('evil');
  });
});

// ---------------------------------------------------------------- the record

describe('each mail', () => {
  it('leaves a record without its address, its text or its link', async () => {
    const organizationId = randomUUID();
    sendSystemMail('ravi@shop.in', { ...templates.resetPasswordMail('/reset-password#token=very-secret', 'Sri Stores'), organizationId });
    await settle();
    const [row] = await rows();
    expect(row).toMatchObject({ template: 'reset_password', organizationId, status: 'sent', attempts: 1, service: 'test', providerId: 'id-1', failure: null });
    expect(row!.sentAt).toBeTruthy();
    expect(JSON.stringify(row)).not.toMatch(/ravi|secret|Sri/);
    expect(mails[0]).toMatchObject({ id: row!.id, link: 'https://godevsflow.com/reset-password#token=very-secret' });
  });

  it('is tried again when the service is away, always as the same message, and then given up', async () => {
    const away = () => new DeliveryError('Brevo answered 503', 'unreachable');
    script = [away(), away()];
    sendSystemMail('a@shop.in', templates.passwordChangedMail());
    await settle();
    expect(await rows()).toMatchObject([{ status: 'sent', attempts: 3, failure: null }]);
    await db().systemMail.deleteMany();
    script = Array.from({ length: 9 }, away);
    sendSystemMail('a@shop.in', templates.passwordChangedMail());
    await settle();
    expect(await rows()).toMatchObject([{ status: 'failed', attempts: 5, failure: 'unreachable', detail: 'Brevo answered 503' }]);
    expect(script).toHaveLength(4);
  });

  it('is tried once when trying again cannot help', async () => {
    script = [new PermanentDeliveryError('Brevo answered 401 (unauthorized)', 'login'), new PermanentDeliveryError('Recipient rejected', 'address')];
    sendSystemMail('a@shop.in', templates.passwordChangedMail());
    await settle();
    sendSystemMail('b@shop.in', templates.passwordChangedMail());
    await settle();
    expect(await rows()).toMatchObject([{ status: 'failed', attempts: 1, failure: 'login' }, { status: 'refused', attempts: 1, failure: 'address' }]);
  });

  it('never keeps the words of an unexpected error: they may hold the address', async () => {
    script = Array.from({ length: 5 }, () => new Error('no mailbox ravi@shop.in'));
    sendSystemMail('ravi@shop.in', templates.passwordChangedMail());
    await settle();
    expect(await rows()).toMatchObject([{ status: 'failed', failure: 'unknown', detail: null }]);
  });

  it('is sent once for one event, also when the event is noticed many times at once', async () => {
    const paid = templates.paymentReceivedMail({ id: randomUUID(), number: 'TGD/1' }, '₹1.00');
    for (let i = 0; i < 8; i++) sendSystemMail('a@shop.in', paid);
    await settle();
    sendSystemMail('a@shop.in', paid);
    await settle();
    expect(mails).toHaveLength(1);
    expect(await rows()).toHaveLength(1);
  });

  it('that failed for a passing reason may be told later; one that was refused may not', async () => {
    const m = (id: string) => templates.paymentReceivedMail({ id, number: 'TGD/1' }, '₹1.00');
    script = [new PermanentDeliveryError('Brevo answered 402', 'limit')];
    sendSystemMail('a@shop.in', m('one')); await settle();
    sendSystemMail('a@shop.in', m('one')); await settle();
    expect(mails).toHaveLength(1);
    script = [new PermanentDeliveryError('Recipient rejected', 'address')];
    sendSystemMail('b@shop.in', m('two')); await settle();
    sendSystemMail('b@shop.in', m('two')); await settle();
    expect(mails).toHaveLength(1);
  });

  it('is not sent for something that was undone, and its failure undoes nothing', async () => {
    await expect(inTransaction(() => { sendSystemMail('a@shop.in', templates.passwordChangedMail()); return Promise.reject(new Error('undone')); })).rejects.toThrow('undone');
    await settle();
    expect(mails).toEqual([]);
    expect(await rows()).toEqual([]);
    script = [new PermanentDeliveryError('Brevo answered 401', 'login')];
    const o = await registerOrg();
    await settle();
    expect((await api().get('/api/v1/auth/me').set(auth(o.token))).status).toBe(200);
  });

  it('is watched: lost ones are closed, old records go, repeated failures are counted', async () => {
    const make = (data: object) => db().systemMail.create({ data: { template: 'test', ...data } });
    const old = await make({ status: 'sent', createdAt: new Date(Date.now() - 91 * DAY) });
    const waiting = await make({ status: 'queued' });
    for (let i = 0; i < 3; i++) await make({ status: 'failed', failure: 'login' });
    expect(await watchSystemMail()).toEqual({ lost: 0, failing: 3, removed: 1 });
    expect(await db().systemMail.findUnique({ where: { id: old.id } })).toBeNull();
    expect((await watchSystemMail(new Date(Date.now() + 2 * 60 * 60_000))).lost).toBe(1);
    expect(await db().systemMail.findUnique({ where: { id: waiting.id } })).toMatchObject({ status: 'failed', failure: 'lost' });
  });
});

// ---------------------------------------------------------------- what is told, and when

describe('customers are told', () => {
  const confirmAddress = async (email: string) => {
    const m = await vi.waitFor(() => { const x = mails.find((y) => y.to === email && /Confirm your email/.test(y.title)); expect(x).toBeTruthy(); return x!; });
    expect((await api().post('/api/v1/auth/verify-email').send({ token: m.link!.split('#token=')[1] })).status).toBe(200);
  };

  it('welcome and their trial, once, when they have confirmed the address and not before', async () => {
    const o = await registerOrg();
    await settle();
    expect(titles(o.email)).toEqual(['Confirm your email address for GoDevsFlow']);
    await confirmAddress(o.email);
    await confirmAddress(o.email);
    await settle();
    expect(titles(o.email).filter((t) => t === 'Welcome to GoDevsFlow')).toHaveLength(1);
    expect(mails.at(-1)!.body).toMatch(/free trial of the .+ plan runs until \d+ \w+ 20\d\d/);
  });

  it('that a trial ends: three days before, one day before and at the end, each once', async () => {
    const o = await registerOrg();
    const stranger = await registerOrg();
    await confirmAddress(o.email);
    await settle();
    mails = [];
    const now = Date.now();
    const move = (org: string, days: number) => runWithTenant({ organizationId: org }, () => db().subscription.updateMany({ data: { trialEndsAt: new Date(now + days * DAY), currentPeriodStart: new Date(now - 11 * DAY) } }));
    const at = async (days: number) => { await Promise.all([remindTrials(new Date(now + days * DAY)), remindTrials(new Date(now + days * DAY))]); await remindTrials(new Date(now + days * DAY)); await settle(); return titles(o.email); };
    await move(o.orgId, 5); await move(stranger.orgId, 5);
    expect(await at(0)).toEqual([]);
    expect(await at(2.5)).toEqual([expect.stringMatching(/^Your GoDevsFlow trial ends on/)]);
    expect(await at(4.5)).toHaveLength(2);
    expect(await at(5.1)).toEqual([expect.any(String), expect.any(String), 'Your GoDevsFlow trial has ended']);
    expect(await at(9)).toHaveLength(3);
    // Registered under an address that nobody confirmed: written to once, never again.
    expect(titles(stranger.email)).toEqual([]);
  });

  it('nothing about the trial on its first day', async () => {
    const o = await registerOrg();
    await confirmAddress(o.email); await settle(); mails = [];
    await runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data: { trialEndsAt: new Date(Date.now() + 2 * DAY) } }));
    await remindTrials(); await settle();
    expect(titles(o.email)).toEqual([]);
  });

  it('about a new invoice, that it is overdue and that they are suspended, each once', async () => {
    const o = await registerOrg();
    await settle(); mails = [];
    await db().subscriptionPlan.updateMany({ where: { code: 'growth' }, data: { priceMonthlyMinor: 100_000 } });
    const plan = await db().subscriptionPlan.findUniqueOrThrow({ where: { code: 'growth' } });
    const start = new Date();
    await runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data: { status: 'active', planId: plan.id, planCode: plan.code, currentPeriodEnd: start } }));
    const run = async (days: number) => { for (let i = 0; i < 2; i++) { await runRenewals(new Date(start.getTime() + days * DAY)); await settle(); } return titles(o.email).length; };
    expect(await run(0.01)).toBe(1);
    expect(titles(o.email)[0]).toMatch(/^Invoice .+ for your subscription$/);
    for (let d = 1; d <= 29; d++) await runRenewals(new Date(start.getTime() + d * DAY));
    await settle();
    expect(titles(o.email).map((t) => t.replace(/TGD\S*|INV\S*/g, '#').replace(/Invoice \S+/, 'Invoice #'))).toEqual(['Invoice # for your subscription', 'Invoice # is overdue', 'Your GoDevsFlow subscription is suspended']);
  });

  it('that somebody is guessing their password, once a day, and only at a confirmed address', async () => {
    const o = await registerOrg();
    const guess = async () => { for (let i = 0; i < 5; i++) await api().post('/api/v1/auth/login').send({ email: o.email, password: 'wrong-password-1' }); await settle(); };
    const unlock = () => runWithTenant({ organizationId: o.orgId }, () => db().user.updateMany({ data: { lockedUntil: null } }));
    const told = () => titles(o.email).filter((t) => /was paused/.test(t)).length;
    await guess();
    expect(told()).toBe(0);
    await confirmAddress(o.email); await unlock(); await guess();
    expect(told()).toBe(1);
    await unlock(); await guess();
    expect(told()).toBe(1);
  });

  it('that their business will be closed, and that it will not', async () => {
    const o = await registerOrg({ name: 'Closing Stores' });
    await confirmAddress(o.email);
    expect((await api().post('/api/v1/account/business-closure').set(auth(o.token)).send({ password: PASSWORD, businessName: 'Closing Stores' })).status).toBe(201);
    expect((await api().post('/api/v1/account/business-closure/cancel').set(auth(o.token))).status).toBe(204);
    await settle();
    expect(titles(o.email)).toEqual(expect.arrayContaining(['Your business on GoDevsFlow will be closed', 'The closure of your business was cancelled']));
  });
});

// ---------------------------------------------------------------- allowance and console

describe('the mail allowance', () => {
  it('is kept for sign-in and payment mails when alerts of businesses would use it up', async () => {
    const o = await registerOrg();
    await settle();
    await runWithTenant({ organizationId: o.orgId }, () => db().user.updateMany({ data: { emailVerifiedAt: new Date() } }));
    const alert = async () => {
      await runWithTenant({ organizationId: o.orgId }, () => deliver([{ kind: 'user', id: String(o.session.user.id) }], { event: 'sale.created', title: 'Big bill' }, ['email']));
      await settle();
      return runWithTenant({ organizationId: o.orgId }, () => db().notificationDelivery.findFirst({ where: { channel: 'email' }, orderBy: { id: 'desc' } }));
    };
    expect(await alert()).toMatchObject({ status: 'sent' });
    settings.MAIL_DAILY_LIMIT = 3;
    expect(await alert()).toMatchObject({ status: 'skipped', detail: 'The daily mail allowance is used up' });
    sendSystemMail(o.email, templates.passwordChangedMail());
    await settle();
    expect(titles(o.email)).toContain('Your GoDevsFlow password was changed');
  });
});

describe('the console', () => {
  it('shows staff what became of the mails, without addresses, and sends a test only to themselves', async () => {
    const staff = await createPlatformUser('support');
    const get = () => api().get('/api/v1/platform/email').set(auth(staff));
    sendSystemMail('ravi@shop.in', templates.passwordChangedMail());
    await settle();
    const r = await get();
    expect(r.body).toMatchObject({ configured: true, service: 'test', week: { sent: 1, failed: 0 }, latest: [{ template: 'password_changed', status: 'sent' }] });
    expect(JSON.stringify(r.body)).not.toContain('ravi');
    for (let i = 0; i < 3; i++) expect((await api().post('/api/v1/platform/email/test').set(auth(staff)).send({ to: 'victim@shop.in', email: 'victim@shop.in' })).status).toBe(202);
    await settle();
    expect(titles('victim@shop.in')).toEqual([]);
    expect(mails.filter((m) => m.title === 'GoDevsFlow can send email').length).toBeLessThanOrEqual(2);
    const o = await registerOrg();
    expect((await api().get('/api/v1/platform/email').set(auth(o.token))).status).toBe(401);
    expect((await api().post('/api/v1/platform/email/test').send({})).status).toBe(401);
    setDeliveryAdapter('email', { channel: 'email', name: 'none', configured: false, send: () => Promise.reject(new Error('no')) });
    expect((await api().post('/api/v1/platform/email/test').set(auth(staff)).send({})).status).toBe(409);
  });
});
