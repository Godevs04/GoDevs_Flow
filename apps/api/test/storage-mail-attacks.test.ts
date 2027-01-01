/**
 * Attacks on files and mail that must fail: another business, a changed link, a person or business that was switched off,
 * a forged host, many requests at once, and text that tries to become part of a mail. Mail and files stay on this machine.
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request, Response } from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { db, inTransaction } from '../src/db/client';
import { hashPassword } from '../src/lib/auth-tokens';
import { drainJobs } from '../src/lib/jobs/queue';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { Turns } from '../src/lib/turns';
import { createBrevoAdapter, setDeliveryAdapter, type OutgoingMessage } from '../src/modules/customization/delivery.adapters';
import { deliver } from '../src/modules/customization/notify.service';
import { signLink } from '../src/modules/documents/documents.routes';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { signJobLink } from '../src/modules/jobs/jobs.routes';
import { billingStaffMail, staffMail } from '../src/modules/platform/mail-templates';
import { sendSystemMail } from '../src/modules/platform/system-mail';
import { api, auth, businessOrg, createPlatformUser, login, PASSWORD, product, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();
const V = '/api/v1';
const settings = config as { APP_PUBLIC_URL?: string };
const dir = mkdtempSync(join(tmpdir(), 'gdf-attacks-'));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

let mails: (OutgoingMessage & { to: string })[] = [];
/** Mail is recorded and sent after the answer. Waits until nothing new was recorded for a while and nothing is on its way, however slow the machine. */
const settle = async () => {
  const count = (where = {}) => withoutTenant('test', () => db().systemMail.count({ where }));
  const until = Date.now() + 15_000;
  for (let before = -1, quiet = 0; quiet < 2 && Date.now() < until;) {
    await new Promise((r) => setTimeout(r, 75));
    await drainJobs();
    const now = await count();
    quiet = now === before && !(await count({ status: 'queued' })) ? quiet + 1 : 0;
    before = now;
  }
};
const get = (t: string, path: string) => api().get(V + path).set(auth(t));
const post = (t: string, path: string, body: object = {}) => api().post(V + path).set(auth(t)).send(body);
const upload = (t: string, method: 'post' | 'put', path: string) => api()[method](V + path).set(auth(t)).set({ 'content-type': 'image/png', 'x-file-name': 'a.png' }).send(PNG);
const id = (r: { status: number; body: { id?: string } }) => { expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body.id!; };

let boss = '';
beforeAll(async () => {
  useStorage(new LocalDiskStorage(dir));
  boss = await createPlatformUser();
  const day = { from: '00:00', to: '23:59' };
  const r = await api().put(`${V}/platform/helpdesk/settings`).set(auth(boss)).send({
    emailEnabled: false, ticketsEnabled: true, chatEnabled: false, phoneEnabled: false, supportEmail: null, timezone: 'Asia/Kolkata', hours: { 1: day }, holidays: [],
    slotMinutes: 30, slotCapacity: 1, bookAheadDays: 3, noticeMinutes: 0, targets: {},
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
});
beforeEach(() => {
  mails = [];
  settings.APP_PUBLIC_URL = 'https://godevsflow.com';
  setDeliveryAdapter('email', { channel: 'email', name: 'test', configured: true, async send(to, m) { mails.push({ to, ...m }); return { id: 'x' }; } });
});
afterEach(async () => { await settle(); setDeliveryAdapter('email', null); settings.APP_PUBLIC_URL = undefined; });
afterAll(() => { useStorage(null); rmSync(dir, { recursive: true, force: true }); });

/** A business with one file of every kind. */
async function withFiles() {
  const o = await businessOrg();
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 100, taxRate: 0 });
  const supplier = id(await post(o.token, '/suppliers', { name: 'Lights' }));
  const receipt = id(await post(o.token, '/purchases', { supplierId: supplier, branchId: o.branchId, supplierInvoiceNo: randomUUID().slice(0, 8), lines: [{ productId: p.id, qtyMilli: 1_000, unitPriceMinor: 50 }] }));
  const talk = id(await post(o.token, '/support/conversations', { channel: 'ticket', subject: 'Bill', message: 'It does not print.' }));
  const message = (await get(o.token, `/support/conversations/${talk}`)).body.messages[0].id as string;
  const document = id(await upload(o.token, 'post', '/documents'));
  const bill = id(await upload(o.token, 'post', `/purchases/${receipt}/files`));
  const support = id(await upload(o.token, 'post', `/support/conversations/${talk}/messages/${message}/files`));
  const photo = (await upload(o.token, 'put', `/products/${p.id}/photo`)).body.imageUrl as string;
  const run = id(await post(o.token, '/exports', { kind: 'report:sales-register', params: { from: '2020-01-01', to: '2099-12-31' } }));
  await settle();
  const links = {
    document: (await post(o.token, `/documents/${document}/link`)).body.url as string,
    bill: (await post(o.token, `/purchases/${receipt}/files/${bill}/link`)).body.url as string,
    export: (await post(o.token, `/job-runs/${run}/link`)).body.url as string,
    photo,
  };
  return { ...o, productId: p.id, receipt, talk, message, document, bill, support, run, links, userId: o.session.user.id as string };
}

describe('files', () => {
  it('of every kind stay closed to another business that knows all the ids', async () => {
    const a = await withFiles();
    const b = await businessOrg();
    const tries = {
      document: await get(b.token, `/documents/${a.document}`),
      'link to a document': await post(b.token, `/documents/${a.document}/link`),
      'new version': await upload(b.token, 'post', `/documents/${a.document}/versions`),
      'removing a document': await api().delete(`${V}/documents/${a.document}`).set(auth(b.token)),
      'attaching to a record': await upload(b.token, 'post', `/documents?entityType=purchase_receipt&entityId=${a.receipt}`),
      'bills of a receipt': await get(b.token, `/purchases/${a.receipt}/files`),
      'adding a bill': await upload(b.token, 'post', `/purchases/${a.receipt}/files`),
      'link to a bill': await post(b.token, `/purchases/${a.receipt}/files/${a.bill}/link`),
      'support file': await get(b.token, `/support/files/${a.support}`),
      'adding a support file': await upload(b.token, 'post', `/support/conversations/${a.talk}/messages/${a.message}/files`),
      photo: await upload(b.token, 'put', `/products/${a.productId}/photo`),
      export: await post(b.token, `/job-runs/${a.run}/link`),
    };
    expect(Object.fromEntries(Object.entries(tries).map(([k, r]) => [k, r.status]))).toEqual(Object.fromEntries(Object.keys(tries).map((k) => [k, 404])));
    // The owner still can, so the ids above were right.
    for (const [kind, url] of Object.entries(a.links)) expect((await api().get(url)).status, kind).toBe(200);
    expect((await get(a.token, `/support/files/${a.support}`)).status).toBe(200);
  });

  it('do not open with a link that names another business, or that somebody changed', async () => {
    const a = await withFiles();
    const b = await registerOrg();
    const e = Date.now() + 60_000;
    // Even with a true signature: the business in the link does not own the file, or the person is not in it.
    const forged = [
      `/files/${signLink({ o: b.orgId, d: a.document, v: 1, u: b.session.user.id, e })}`, `/files/${signLink({ o: a.orgId, d: a.document, v: 1, u: b.session.user.id, e })}`,
      `/files/${signLink({ o: a.orgId, d: a.document, v: 1, u: a.userId, e: Date.now() - 1 })}`, `/job-files/${signJobLink({ o: b.orgId, j: a.run, u: a.userId, e })}`,
      `/job-files/${signJobLink({ o: a.orgId, j: a.run, u: b.session.user.id, e })}`,
    ];
    for (const url of forged) expect((await api().get(V + url)).status, url).toBe(404);
    const [body, signature] = a.links.document.split('/').at(-1)!.split('.') as [string, string];
    const longer = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), e: e + 86_400_000 })).toString('base64url');
    expect((await api().get(`${V}/files/${longer}.${signature}`)).status).toBe(404);
    // One kind of link is no key to another.
    expect((await api().get(`${V}/job-files/${body}.${signature}`)).status).toBe(404);
    expect((await api().get(a.links.photo.replace(a.orgId, b.orgId))).status).toBe(404);
  });

  it('do not open with links of a person who was switched off, nor of a suspended business', async () => {
    const a = await withFiles();
    const email = `u${randomUUID().slice(0, 8)}@example.test`;
    const user = id(await post(a.token, '/users', { name: 'Ravi', email, password: PASSWORD, roleIds: [await roleId(a.token, 'org_admin')], branchAccess: { all: true, branchIds: [] } }));
    const { url } = (await post(await login(email), `/documents/${a.document}/link`)).body as { url: string };
    expect((await api().get(url)).status).toBe(200);
    expect((await api().patch(`${V}/users/${user}`).set(auth(a.token)).send({ status: 'disabled' })).status).toBe(200);
    expect((await api().get(url)).status).toBe(404);
    await withoutTenant('test: suspends a business', () => db().organization.update({ where: { id: a.orgId }, data: { status: 'suspended' } }));
    for (const [kind, link] of Object.entries(a.links)) expect((await api().get(link)).status, kind).toBe(404);
  });
});

describe('mail', () => {
  it('leads to the address in the settings, whatever host the request names', async () => {
    const o = await registerOrg();
    await settle();
    await api().post(`${V}/auth/forgot-password`).set({ Host: 'evil.example', 'X-Forwarded-Host': 'evil.example', Origin: 'https://evil.example' }).send({ email: o.email });
    // The mail is recorded after the answer, on a busy machine well after it: wait for this mail itself, not for a quiet moment.
    const sent = () => mails.filter((x) => x.to === o.email && x.title === 'Choose a new GoDevsFlow password');
    await vi.waitFor(() => expect(sent()).toHaveLength(1), { timeout: 15_000, interval: 50 });
    await settle();
    expect(sent()).toHaveLength(1);
    const m = sent()[0]!;
    expect(m.link).toMatch(/^https:\/\/godevsflow\.com\/reset-password#token=[\w-]{43}$/);
  });

  it('for a new password stops at three for one account, also when all requests come at once', async () => {
    const o = await registerOrg();
    await settle();
    mails = [];
    await Promise.all(Array.from({ length: 12 }, () => api().post(`${V}/auth/forgot-password`).send({ email: o.email })));
    await settle();
    await settle();
    expect(mails.filter((m) => m.to === o.email)).toHaveLength(3);
  });

  it('does not carry the web address of a business name to somebody who never confirmed', async () => {
    const o = await registerOrg({ name: 'Win a prize at evil.com' });
    await api().post(`${V}/auth/forgot-password`).send({ email: o.email });
    await settle();
    expect(mails.length).toBeGreaterThan(1);
    expect(JSON.stringify(mails)).not.toContain('evil.com');
  });

  it('shows markup as text, and keeps the subject on one line', async () => {
    let sent: { subject: string; htmlContent: string } | undefined;
    const brevo = createBrevoAdapter({ apiKey: 'k', from: 'hi@godevsflow.com', fetchImpl: ((_u: string, init: RequestInit) => { sent = JSON.parse(init.body as string); return Promise.resolve(new Response('{}', { status: 201 })); }) as unknown as typeof fetch });
    const evil = '<a href="https://evil.example">Pay</a>\r\nBcc: all@shop.in';
    await brevo.send('a@shop.in', { title: evil, body: evil, button: evil, link: 'https://godevsflow.com/"onmouseover="x' });
    expect(sent!.subject).not.toMatch(/[\r\n]/);
    expect(sent!.htmlContent).not.toMatch(/<a href="https:\/\/evil|"onmouseover="/);
    await brevo.send('a@shop.in', { title: 'x', link: 'javascript:alert(1)' });
    expect(sent!.htmlContent).not.toMatch(/href="javascript:/);
  });

  it('report and test in the console are closed to businesses and to visitors, and the test takes no address', async () => {
    const o = await registerOrg();
    for (const r of [api().get(`${V}/platform/email`), get(o.token, '/platform/email'), post(o.token, '/platform/email/test')]) expect((await r).status).toBe(401);
    await settle();
    mails = [];
    const r = await post(boss, '/platform/email/test', { to: 'victim@shop.in', email: 'victim@shop.in' });
    expect(r.status).toBe(202);
    await settle();
    expect(mails.map((m) => m.to)).toEqual([r.body.to]);
    expect(r.body.to).toMatch(/@teamgodevs\.test$/);
  });
});

// ---------------------------------------------------------------- found by the independent review, repaired since

describe('mail cannot be misused', () => {
  const limited = config as { MAIL_DAILY_LIMIT?: number };
  const confirm = (organizationId: string) => runWithTenant({ organizationId }, () => db().user.updateMany({ data: { emailVerifiedAt: new Date() } }));
  beforeEach(async () => { await settle(); await db().systemMail.deleteMany(); mails = []; });
  afterEach(() => { limited.MAIL_DAILY_LIMIT = undefined; });

  it("a business's own text goes only to people who confirmed their address; the others are asked to in the app", async () => {
    const o = await registerOrg();
    await settle();
    mails = [];
    const alert = () => runWithTenant({ organizationId: o.orgId }, () => deliver([{ kind: 'user', id: String(o.session.user.id) }], { event: 'form.submitted', title: 'Your parcel is held, pay at evil.com' }, ['in_app', 'email']));
    for (let i = 0; i < 5; i++) await alert();
    await settle();
    expect(mails).toEqual([]);
    const row = await runWithTenant({ organizationId: o.orgId }, () => db().notificationDelivery.findFirst({ where: { channel: 'email' } }));
    expect(row).toMatchObject({ status: 'skipped', detail: 'address not confirmed' });
    expect((await get(o.token, '/auth/me')).body.confirmEmail).toBe(true);
    await confirm(o.orgId);
    await alert();
    await settle();
    expect(mails).toHaveLength(1);
  });

  it('one business gets a sixth of the daily allowance for its alerts', async () => {
    const o = await registerOrg();
    await settle();
    await confirm(o.orgId);
    await db().systemMail.deleteMany();
    // Room for the alerts that other tests here have sent.
    limited.MAIL_DAILY_LIMIT = 12;
    mails = [];
    for (let i = 0; i < 5; i++) { await runWithTenant({ organizationId: o.orgId }, () => deliver([{ kind: 'user', id: String(o.session.user.id) }], { event: 'sale.created', title: `Bill ${i}` }, ['email'])); await settle(); }
    expect(mails).toHaveLength(2);
  });

  it('many registrations with one address do not flood its mailbox', async () => {
    const email = `victim-${randomUUID().slice(0, 6)}@shop.test`;
    for (let i = 0; i < 12; i++) await registerOrg({ email });
    await settle();
    for (let i = 0; i < 3; i++) await api().post(`${V}/auth/forgot-password`).send({ email });
    await settle();
    expect(mails.filter((m) => m.to === email)).toHaveLength(10);
    expect(await db().systemMail.count({ where: { failure: 'held_back' } })).toBeGreaterThan(0);
    expect(JSON.stringify(await db().systemMail.findMany())).not.toContain('victim');
  });

  it('strangers can use a third of the daily allowance; confirmed people still get a new password', async () => {
    const known = await registerOrg();
    await settle();
    await confirm(known.orgId);
    await db().systemMail.deleteMany();
    limited.MAIL_DAILY_LIMIT = 6;
    mails = [];
    for (let i = 0; i < 5; i++) { await registerOrg(); await settle(); }
    expect(mails).toHaveLength(2);
    await api().post(`${V}/auth/forgot-password`).send({ email: known.email });
    await settle();
    expect(mails.filter((m) => m.to === known.email)).toHaveLength(1);
  });

  it('false registrations made first do not stop the real account from getting a new password', async () => {
    const email = `real-${randomUUID().slice(0, 6)}@shop.test`;
    for (let i = 0; i < 10; i++) await registerOrg({ email });
    const real = await registerOrg({ email, name: 'Real Stores' });
    await settle();
    await confirm(real.orgId);
    mails = [];
    await api().post(`${V}/auth/forgot-password`).send({ email });
    await settle();
    expect(mails.filter((m) => JSON.stringify(m).includes('Real Stores'))).toHaveLength(1);
  });

  it('closing a business and cancelling again and again tells it once a day, and only a confirmed address', async () => {
    const o = await registerOrg({ name: 'Loop Stores' });
    await settle();
    mails = [];
    const round = async () => {
      expect((await post(o.token, '/account/business-closure', { password: PASSWORD, businessName: 'Loop Stores' })).status).toBe(201);
      expect((await post(o.token, '/account/business-closure/cancel')).status).toBe(204);
    };
    await round();
    await settle();
    expect(mails).toEqual([]);
    await confirm(o.orgId);
    for (let i = 0; i < 4; i++) await round();
    await settle();
    expect(mails).toHaveLength(2);
  });

  it('one business cannot flood our support mailbox, and mails about money always reach us', async () => {
    const organizationId = randomUUID();
    for (let i = 0; i < 40; i++) sendSystemMail('help@godevs.test', { ...staffMail('New support ticket', 'Read it.', '/platform-admin'), organizationId });
    // Counted one after another, so a slow machine takes a while. Each leaves a row, sent or held back.
    await vi.waitFor(async () => expect(await db().systemMail.count({ where: { organizationId } })).toBe(40), { timeout: 20_000, interval: 100 });
    await settle();
    const before = mails.length;
    sendSystemMail('help@godevs.test', { ...billingStaffMail('A refund failed', 'Look at it.'), organizationId });
    await settle();
    expect(before).toBe(30);
    expect(mails).toHaveLength(before + 1);
  });

  it('a business can neither read nor write the record of mails about another', async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    await db().systemMail.create({ data: { template: 'test', status: 'sent', organizationId: b } });
    const asA = <T>(fn: () => Promise<T>) => runWithTenant({ organizationId: a }, () => inTransaction(fn));
    expect(await asA(() => db().systemMail.findMany())).toEqual([]);
    await expect(asA(() => db().systemMail.create({ data: { template: 'test', status: 'sent', organizationId: b } }))).rejects.toThrow();
  });
});

describe('signing in and opening files', () => {
  it('somebody with two businesses and two passwords has made no mistake', async () => {
    const email = `two-${randomUUID().slice(0, 6)}@shop.test`;
    await registerOrg({ email });
    const second = await registerOrg({ email });
    await runWithTenant({ organizationId: second.orgId }, async () => db().user.updateMany({ data: { passwordHash: await hashPassword('Another-pass-77'), emailVerifiedAt: new Date() } }));
    for (let i = 0; i < 6; i++) expect((await api().post(`${V}/auth/login`).send({ email, password: PASSWORD })).status).toBe(200);
    expect((await api().post(`${V}/auth/login`).send({ email, password: 'Another-pass-77' })).status).toBe(200);
    await settle();
    expect(mails.filter((m) => /was paused/.test(m.title))).toEqual([]);
  });

  it('a link stops working when the right to see the document is taken away', async () => {
    const o = await businessOrg();
    const document = id(await upload(o.token, 'post', '/documents'));
    const link = await post(o.token, `/documents/${document}/link`);
    const open = () => api().get(link.body.url as string);
    expect((await open()).status).toBe(200);
    const branchId = o.branchId;
    await runWithTenant({ organizationId: o.orgId }, async () => {
      await db().storedDocument.updateMany({ where: { id: document }, data: { branchId } });
      await db().user.updateMany({ data: { allBranches: false } });
      await db().userBranch.deleteMany();
    });
    expect((await open()).status).toBe(404);
  });
});

describe('taking turns', () => {
  const caller = (ip: string) => {
    const res = Object.assign(new EventEmitter(), { destroyed: false });
    return { req: { ip } as Request, res: res as unknown as Response, leave: () => { res.destroyed = true; res.emit('close'); } };
  };
  const state = async (p: Promise<void>) => { let s = 'waits'; p.then(() => { s = 'runs'; }, () => { s = 'gone'; }); await new Promise((r) => setImmediate(r)); return s; };

  it('one caller cannot take every place, and a place is given on when somebody leaves', async () => {
    const turns = new Turns({ total: 3, each: 2 });
    const [a1, a2, a3, b1, b2] = ['a', 'a', 'a', 'b', 'b'].map(caller);
    const take = (c: ReturnType<typeof caller>) => turns.take(c.req, c.res);
    const [p1, p2, p3, q1, q2] = [take(a1!), take(a2!), take(a3!), take(b1!), take(b2!)];
    expect(await Promise.all([p1, p2, p3, q1, q2].map(state))).toEqual(['runs', 'runs', 'waits', 'runs', 'waits']);
    a3!.leave();
    expect(await state(p3)).toBe('gone');
    a1!.leave();
    expect(await state(q2)).toBe('runs');
  });

  it('somebody who left before their turn takes no place', async () => {
    const turns = new Turns({ total: 1, each: 1 });
    const left = caller('a');
    left.leave();
    expect(await state(turns.take(left.req, left.res))).toBe('gone');
    const next = caller('b');
    expect(await state(turns.take(next.req, next.res))).toBe('runs');
  });
});
