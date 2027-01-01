/** Customer support: who sees what, what is offered when, booking calls, sending twice, enquiries from the website and erasing. */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, Prisma, rawQuery } from '../src/db/client';
import { drainJobs } from '../src/lib/jobs/queue';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { purgeOrganization } from '../src/modules/core/purge.service';
import { setDeliveryAdapter, type OutgoingMessage } from '../src/modules/customization/delivery.adapters';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { isOpen, moment, opensAt, possibleSlots, type CallRules } from '../src/modules/support/hours';
import { ENQUIRIES_PER_HOUR, enquiryLimiter } from '../src/modules/support/public-support.routes';
import { api, auth, businessOrg, createPlatformUser, login, PASSWORD, registerOrg, roleId, testDb, useDatabase } from './helpers';

useDatabase();
const V = '/api/v1';
const dir = mkdtempSync(join(tmpdir(), 'gdf-support-'));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

const get = (t: string, path: string) => api().get(V + path).set(auth(t));
const post = (t: string, path: string, body: object = {}, key?: string) => { const r = api().post(V + path).set(auth(t)); if (key) r.set('idempotency-key', key); return r.send(body); };
const patch = (t: string, path: string, body: object) => api().patch(V + path).set(auth(t)).send(body);
const upload = (t: string, path: string, data: Buffer, name: string, type: string) => api().post(V + path).set(auth(t)).set('content-type', type).set('x-file-name', name).send(data);

const ALL_DAY = Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map((d) => [d, { from: '00:00', to: '23:59' }]));
const SETTINGS = {
  emailEnabled: false, ticketsEnabled: true, chatEnabled: true, phoneEnabled: true, supportEmail: 'help@godevs.test', timezone: 'Asia/Kolkata', hours: ALL_DAY, holidays: [],
  slotMinutes: 30, slotCapacity: 1, bookAheadDays: 3, noticeMinutes: 0, targets: {},
};
const configure = async (over: object = {}) => {
  const r = await api().put(`${V}/platform/helpdesk/settings`).set(auth(boss)).send({ ...SETTINGS, ...over });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const TICKET = { channel: 'ticket', subject: 'Bill does not print', category: 'problem', urgency: 'high', message: 'The printer stays silent.' };

let boss = '';
let operator = '';
let reader = '';
let mails: { to: string; title: string; body?: string; link?: string }[] = [];
const mailOn = () => setDeliveryAdapter('email', { channel: 'email', name: 'test', configured: true, send: async (to: string, { id: _id, ...m }: OutgoingMessage) => { mails.push({ to, ...m }); return {}; } });

beforeAll(async () => {
  useStorage(new LocalDiskStorage(dir));
  boss = await createPlatformUser('super_admin');
  operator = await createPlatformUser('operator');
  reader = await createPlatformUser('support');
});
afterAll(() => { setDeliveryAdapter('email', null); useStorage(null); rmSync(dir, { recursive: true, force: true }); });
// A mail that is still on its way must not arrive in the next test.
afterEach(() => drainJobs());
beforeEach(() => { mails = []; setDeliveryAdapter('email', { channel: 'email', name: 'none', configured: false, send: async () => { throw new Error('not configured'); } }); });

async function colleague(owner: string, role = 'cashier') {
  const email = `staff-${randomUUID().slice(0, 8)}@example.test`;
  const u = await post(owner, '/users', { name: 'Ravi Kumar', email, password: PASSWORD, roleIds: [await roleId(owner, role)], branchAccess: { all: true, branchIds: [] } });
  expect(u.status, JSON.stringify(u.body)).toBe(201);
  return { id: u.body.id as string, email, token: await login(email) };
}
const ticket = async (t: string, over: object = {}) => {
  const r = await post(t, '/support/conversations', { ...TICKET, ...over });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; number: string; status: string };
};

describe('what is offered', () => {
  it('is nothing until a super admin switches it on', async () => {
    const o = await registerOrg();
    expect((await api().get(`${V}/public/support`)).body).toEqual({ channels: [], email: null, timezone: 'Asia/Kolkata', hours: [], holidays: [] });
    expect((await get(o.token, '/support')).body).toMatchObject({ channels: [], openNow: false, opensAt: null });
    for (const body of [TICKET, { channel: 'chat', message: 'Hello' }]) expect((await post(o.token, '/support/conversations', body)).status).toBe(409);
    expect((await get(o.token, '/support/calls/slots')).status).toBe(409);
    expect((await post(o.token, '/support/calls', { phone: '9840012345', topic: 'GST report', startsAt: new Date() })).status).toBe(409);
    expect((await api().put(`${V}/platform/helpdesk/settings`).set(auth(operator)).send(SETTINGS)).status).toBe(403);
  });

  it('refuses a channel that could not work, and never shows the team’s targets', async () => {
    const put = (over: object) => api().put(`${V}/platform/helpdesk/settings`).set(auth(boss)).send({ ...SETTINGS, ...over });
    expect((await put({ hours: {} })).body.error.details.fields).toMatchObject({ chatEnabled: expect.any(String), phoneEnabled: expect.any(String) });
    expect((await put({ emailEnabled: true })).body.error.details.fields).toHaveProperty('emailEnabled');
    mailOn();
    expect((await put({ emailEnabled: true, supportEmail: '' })).body.error.details.fields).toHaveProperty('supportEmail');
    expect((await put({ hours: { 1: { from: '18:00', to: '10:00' } } })).status).toBe(422);
    expect((await put({ timezone: 'Mars/Base' })).status).toBe(422);

    await configure({ emailEnabled: true, targets: { urgent: 4 }, holidays: [{ date: '2099-01-26', name: 'Republic Day' }, { date: '2020-01-01' }] });
    const shown = await api().get(`${V}/public/support`);
    expect(shown.body).toMatchObject({ channels: ['email', 'ticket', 'chat', 'phone'], email: 'help@godevs.test', holidays: [{ date: '2099-01-26', name: 'Republic Day' }] });
    const o = await registerOrg();
    for (const text of [shown.text, (await get(o.token, '/support')).text]) expect(text).not.toMatch(/target|urgent/);
    // The mail account is gone: email is no longer offered, though it is still switched on.
    setDeliveryAdapter('email', null);
    expect((await api().get(`${V}/public/support`)).body).toMatchObject({ channels: ['ticket', 'chat', 'phone'], email: null });
    const log = await db().platformAuditLog.findFirst({ where: { action: 'support.settings_updated' }, orderBy: { id: 'desc' } });
    expect(log).toMatchObject({ changes: { targets: { to: { urgent: 4 } } } });
  });
});

describe('hours and times', () => {
  const rules: CallRules = { timezone: 'Asia/Kolkata', hours: { 4: { from: '10:00', to: '11:15' }, 5: { from: '10:00', to: '11:00' } }, holidays: [], slotMinutes: 30, bookAheadDays: 7, noticeMinutes: 60 };
  const iso = (l: { startsAt: Date }[]) => l.map((s) => s.startsAt.toISOString());

  it('are those of the support time zone, whatever the zone of the server', () => {
    // Thursday 24 December 2026, 10:00 in India is 04:30 UTC.
    expect(moment('2026-12-24', '10:00', 'Asia/Kolkata').toISOString()).toBe('2026-12-24T04:30:00.000Z');
    expect(isOpen(rules, new Date('2026-12-24T04:29:00Z'))).toBe(false);
    expect(isOpen(rules, new Date('2026-12-24T04:30:00Z'))).toBe(true);
    expect(isOpen(rules, new Date('2026-12-24T05:45:00Z'))).toBe(false);
    // Half past midnight on Thursday in India is still Wednesday in UTC.
    expect(opensAt(rules, new Date('2026-12-23T19:00:00Z'))?.toISOString()).toBe('2026-12-24T04:30:00.000Z');
    expect(opensAt({ ...rules, hours: {} })).toBeNull();
    // London in summer and in winter.
    expect([moment('2026-07-01', '09:00', 'Europe/London'), moment('2026-12-01', '09:00', 'Europe/London')].map((d) => d.toISOString().slice(11, 16))).toEqual(['08:00', '09:00']);
  });

  it('leave out holidays, short notice and what does not fit before closing', () => {
    const now = new Date('2026-12-24T03:45:00Z'); // 09:15 in India: 10:00 is too soon
    expect(iso(possibleSlots(rules, now))).toEqual(['2026-12-24T05:00:00.000Z', '2026-12-25T04:30:00.000Z', '2026-12-25T05:00:00.000Z', '2026-12-31T04:30:00.000Z', '2026-12-31T05:00:00.000Z']);
    expect(iso(possibleSlots(rules, now, 0))[0]).toBe('2026-12-24T04:30:00.000Z');
    expect(iso(possibleSlots({ ...rules, holidays: [{ date: '2026-12-25' }] }, now))).not.toContain('2026-12-25T04:30:00.000Z');
  });
});

describe('conversations', () => {
  it('go from the customer to the team and back, with one state for both', async () => {
    await configure();
    const o = await registerOrg({ name: 'Annapoorna Mess' });
    const c = await ticket(o.token);
    expect(c).toMatchObject({ status: 'open', number: expect.stringMatching(/^SUP-\d{6}$/), unread: false, canWrite: true });

    const inbox = await get(operator, '/platform/helpdesk/conversations?q=Annapoorna&status=unfinished&assignee=none');
    expect(inbox.body.items).toMatchObject([{ id: c.id, organization: { name: 'Annapoorna Mess' }, urgency: 'high', priority: null, unread: true }]);
    const answer = await post(operator, `/platform/helpdesk/conversations/${c.id}/messages`, { body: 'Is it switched on?' });
    expect(answer.body).toMatchObject({ from: 'support', mail: 'not_configured' });
    expect((await get(o.token, '/support')).body.unread).toBe(1);
    const seen = (await get(o.token, `/support/conversations/${c.id}`)).body;
    expect(seen).toMatchObject({ status: 'waiting_customer', unread: true, messages: [{ from: 'customer', own: true }, { from: 'support', name: 'GoDevsFlow support', body: 'Is it switched on?' }] });
    expect((await post(o.token, `/support/conversations/${c.id}/read`)).status).toBe(204);
    expect((await get(o.token, '/support')).body.unread).toBe(0);

    await post(o.token, `/support/conversations/${c.id}/messages`, { body: 'Yes, it is.' });
    expect((await get(operator, `/platform/helpdesk/conversations/${c.id}`)).body).toMatchObject({ status: 'waiting_support', waitingSince: expect.any(String), firstAnsweredAt: expect.any(String) });
    expect((await post(o.token, `/support/conversations/${c.id}/resolve`)).body.status).toBe('resolved');
    // Writing opens it again, for two weeks.
    await post(o.token, `/support/conversations/${c.id}/messages`, { body: 'It stopped again.' });
    expect((await get(operator, `/platform/helpdesk/conversations/${c.id}`)).body).toMatchObject({ status: 'waiting_support', reopenedCount: 1, resolvedAt: null });
    await post(o.token, `/support/conversations/${c.id}/resolve`);
    await runWithTenant({ organizationId: o.orgId }, () => db().supportConversation.updateMany({ data: { resolvedAt: new Date(Date.now() - 15 * 86_400_000) } }));
    expect((await get(o.token, `/support/conversations/${c.id}`)).body.canWrite).toBe(false);
    expect((await post(o.token, `/support/conversations/${c.id}/messages`, { body: 'Hello?' })).status).toBe(409);
    // Closed is final for the customer; the team can open it again.
    await patch(operator, `/platform/helpdesk/conversations/${c.id}`, { status: 'closed' });
    expect((await post(operator, `/platform/helpdesk/conversations/${c.id}/messages`, { body: 'x' })).status).toBe(409);
    expect((await patch(operator, `/platform/helpdesk/conversations/${c.id}`, { status: 'waiting_support' })).body).toMatchObject({ status: 'waiting_support', resolvedAt: null });
    const own = await get(o.token, '/audit-logs?action=support.answered');
    expect(own.body.items).toMatchObject([{ actorName: 'GoDevsFlow support', summary: `GoDevsFlow support answered ${c.number}` }]);
  });

  it('are seen by nobody else: other businesses, colleagues and, in the database, the wrong tenant', async () => {
    await configure();
    const [a, b] = [await registerOrg(), await registerOrg()];
    const [ravi, asha] = [await colleague(a.token), await colleague(a.token)];
    const c = await ticket(ravi.token, { message: 'My password hint is mango' });
    const first = (await get(ravi.token, `/support/conversations/${c.id}`)).body.messages[0].id;
    const file = await upload(ravi.token, `/support/conversations/${c.id}/messages/${first}/files`, PNG, 'screen.png', 'image/png');
    expect(file.status).toBe(201);
    const call = await post(ravi.token, '/support/calls', { phone: '98400 12345', topic: 'Printer', startsAt: (await get(ravi.token, '/support/calls/slots')).body.items[0].startsAt });
    expect(call.status).toBe(201);

    for (const t of [b.token, asha.token]) {
      expect((await get(t, '/support/conversations')).body.total).toBe(0);
      expect((await get(t, '/support/calls')).body.items).toEqual([]);
      for (const p of [`/support/conversations/${c.id}`, `/support/files/${file.body.id}`]) expect((await get(t, p)).status).toBe(404);
      for (const p of [`/support/conversations/${c.id}/messages`, `/support/conversations/${c.id}/resolve`, `/support/conversations/${c.id}/read`, `/support/calls/${call.body.id}/cancel`]) expect((await post(t, p, { body: 'x' })).status).toBe(404);
      expect((await upload(t, `/support/conversations/${c.id}/messages/${first}/files`, PNG, 'x.png', 'image/png')).status).toBe(404);
    }
    // The owner sees the whole business; the administrator too.
    const admin = await colleague(a.token, 'org_admin');
    for (const t of [a.token, admin.token]) {
      expect((await get(t, '/support')).body.seesAll).toBe(true);
      expect((await get(t, `/support/conversations/${c.id}`)).body).toMatchObject({ own: false, createdBy: 'Ravi Kumar', unread: false });
      expect((await get(t, '/support/conversations?own=1')).body.total).toBe(0);
    }
    expect((await get(asha.token, '/support')).body.seesAll).toBe(false);
    // Row-level security, without the filters of the code.
    const count = (t: string) => rawQuery<{ n: number }>(Prisma.sql`SELECT count(*)::int AS n FROM ${Prisma.raw(t)}`).then((r) => r[0]!.n);
    for (const t of ['support_conversations', 'support_messages', 'support_files', 'support_calls']) {
      expect(await runWithTenant({ organizationId: a.orgId }, () => count(t)), t).toBeGreaterThan(0);
      expect(await runWithTenant({ organizationId: b.orgId }, () => count(t)), t).toBe(0);
    }
    expect((await api().get(`${V}/support/conversations`)).status).toBe(401);
    expect((await get(a.token, '/platform/helpdesk/conversations')).status).toBe(401);
    expect((await get(operator, '/support/conversations')).status).toBe(401);
  });

  it('never show the customer what the team notes, decides or is called', async () => {
    await configure({ targets: { urgent: 4 } });
    const o = await registerOrg();
    const c = await ticket(o.token);
    const base = `/platform/helpdesk/conversations/${c.id}`;
    const { items } = (await get(boss, '/platform/helpdesk/staff')).body as { items: { id: string; name: string }[] };
    const op = items.find((s) => s.name === 'Platform operator')!;
    expect(items.some((s) => s.name === 'Platform support')).toBe(false);
    expect((await post(operator, `${base}/notes`, { body: 'SECRET-NOTE customer is difficult' })).status).toBe(201);
    expect((await patch(operator, base, { priority: 'urgent', assigneeId: op.id, category: 'data' })).body).toMatchObject({ priority: 'urgent', assignee: op, late: false });
    await post(operator, `${base}/messages`, { body: 'We look into it.' });
    const call = await post(o.token, '/support/calls', { phone: '9840012345', topic: 'Printer', startsAt: (await get(o.token, '/support/calls/slots')).body.items[0].startsAt });
    await post(operator, `/platform/helpdesk/calls/${call.body.id}/notes`, { body: 'SECRET-NOTE call back gently' });
    await patch(operator, `/platform/helpdesk/calls/${call.body.id}`, { assigneeId: op.id });

    const inside = (await get(reader, base)).body;
    expect(inside.internal.map((e: { kind: string }) => e.kind)).toEqual(['note', 'priority', 'category', 'assignee', 'status']);
    expect(inside.internal[0]).toMatchObject({ body: 'SECRET-NOTE customer is difficult', staff: { name: 'Platform operator' } });

    const answers = await Promise.all([
      get(o.token, '/support'), get(o.token, '/support/conversations'), get(o.token, `/support/conversations/${c.id}`), get(o.token, '/support/calls'), get(o.token, '/audit-logs?limit=100'), get(o.token, '/notifications'),
      post(o.token, `/support/conversations/${c.id}/messages`, { body: 'Thank you' }), post(o.token, `/support/conversations/${c.id}/resolve`), post(o.token, `/support/calls/${call.body.id}/cancel`),
    ]);
    for (const r of answers) {
      expect(r.status).toBeLessThan(300);
      expect(r.text).not.toMatch(/SECRET-NOTE|Platform operator|assignee|"priority"|"internal"|staffId/);
    }
    // The database refuses it as well, to the business itself.
    const rows = () => db().supportInternalEntry.count({ where: { organizationId: o.orgId } });
    expect(await runWithTenant({ organizationId: o.orgId }, rows)).toBe(0);
    expect(await withoutTenant('test', rows)).toBeGreaterThan(6);
    // What was written cannot be changed afterwards.
    await expect(runWithTenant({ organizationId: o.orgId }, () => db().supportMessage.updateMany({ data: { body: 'changed' } }))).rejects.toThrow();
  });

  it('are made once when a request is sent again, also at the same moment', async () => {
    await configure();
    const o = await registerOrg();
    const key = randomUUID();
    const sent = await Promise.all([1, 2, 3].map(() => post(o.token, '/support/conversations', TICKET, key)));
    expect(sent.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(sent.map((r) => r.body.id)).size).toBe(1);
    const id = sent[0]!.body.id;
    const k2 = randomUUID();
    await Promise.all([1, 2, 3].map(() => post(o.token, `/support/conversations/${id}/messages`, { body: 'Again' }, k2)));
    const k3 = randomUUID();
    await Promise.all([1, 2].map(() => post(operator, `/platform/helpdesk/conversations/${id}/messages`, { body: 'Answer' }, k3)));
    await Promise.all([1, 2].map(() => post(operator, `/platform/helpdesk/conversations/${id}/notes`, { body: 'Note' }, k3)));
    const c = (await get(operator, `/platform/helpdesk/conversations/${id}`)).body;
    expect(c.messages.map((m: { body: string }) => m.body)).toEqual([TICKET.message, 'Again', 'Answer']);
    expect(c.internal.filter((e: { kind: string }) => e.kind === 'note')).toHaveLength(1);
    // A colleague who sends the same key gets a request of their own.
    const ravi = await colleague(o.token);
    expect((await post(ravi.token, '/support/conversations', TICKET, key)).status).toBe(201);
  });

  it('take pictures and PDF, nothing else, and give them back as a download', async () => {
    await configure();
    const o = await registerOrg();
    const c = await ticket(o.token);
    const m = (await get(o.token, `/support/conversations/${c.id}`)).body.messages[0].id;
    const at = `/support/conversations/${c.id}/messages/${m}/files`;
    const first = await upload(o.token, at, PNG, 'my "screen".png', 'image/png');
    expect(first.status).toBe(201);
    expect((await upload(o.token, at, PNG, 'my "screen".png', 'image/png')).body.id).toBe(first.body.id);
    expect((await upload(o.token, at, Buffer.from('%PDF-1.7 test'), 'bill.pdf', 'application/pdf')).status).toBe(201);
    expect((await upload(o.token, at, Buffer.from('<svg onload=alert(1)>'), 'x.svg', 'image/svg+xml')).status).toBe(422);
    expect((await upload(o.token, at, Buffer.from('<html>'), 'x.png', 'image/png')).status).toBe(422);
    expect((await upload(o.token, at, Buffer.from('plain text'), 'x.txt', 'text/plain')).status).toBe(422);
    expect((await upload(o.token, at, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'big.png', 'image/png')).status).toBe(422);
    // Staff cannot add to a customer's message.
    expect((await upload(operator, `/platform/helpdesk/conversations/${c.id}/messages/${m}/files`, PNG, 'x.png', 'image/png')).status).toBe(404);
    for (const r of [await get(o.token, `/support/files/${first.body.id}`), await get(reader, `/platform/helpdesk/files/${first.body.id}`)]) {
      expect(r.status).toBe(200);
      expect(r.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' });
      expect(r.headers['content-disposition']).toMatch(/^attachment; filename="my _screen_.png"/);
    }
    expect(await db().platformAuditLog.count({ where: { action: 'support.file_opened', entityId: first.body.id } })).toBe(1);
  });
});

describe('chat', () => {
  it('starts only while support is open and offers a ticket otherwise; one at a time', async () => {
    const other = String((new Date(Date.now() + 5.5 * 3_600_000 + 3 * 86_400_000).getUTCDay()) || 7);
    await configure({ hours: { [other]: { from: '10:00', to: '11:00' } } });
    const o = await registerOrg();
    const closed = await post(o.token, '/support/conversations', { channel: 'chat', message: 'Hello' });
    expect(closed.status).toBe(409);
    expect(closed.body.error.details).toMatchObject({ channel: 'chat', ticket: true, opensAt: expect.any(String) });

    await configure();
    const key = randomUUID();
    const chat = await post(o.token, '/support/conversations', { channel: 'chat', message: 'Hello,\nmy till is stuck' }, key);
    expect(chat.body).toMatchObject({ channel: 'chat', subject: 'Hello, my till is stuck' });
    const second = await post(o.token, '/support/conversations', { channel: 'chat', message: 'Hello again' });
    expect(second.body.error).toMatchObject({ code: 'CONFLICT', details: { conversationId: chat.body.id } });
    // Support closes meanwhile: a repeat of the first request and the chat already running still work.
    await configure({ chatEnabled: false });
    expect((await post(o.token, '/support/conversations', { channel: 'chat', message: 'Hello,\nmy till is stuck' }, key)).status).toBe(200);
    expect((await post(o.token, `/support/conversations/${chat.body.id}/messages`, { body: 'Still stuck' })).status).toBe(201);
    await post(o.token, `/support/conversations/${chat.body.id}/resolve`);
    expect((await get(o.token, '/support/conversations?state=finished')).body.items).toMatchObject([{ id: chat.body.id, status: 'resolved' }]);
  });
});

describe('after the trial', () => {
  it('support is the part that still works', async () => {
    await configure();
    const o = await businessOrg();
    const ravi = await colleague(o.token);
    const c = await ticket(ravi.token);
    expect((await get(o.token, '/products')).status).toBe(200);
    const past = new Date(Date.now() - 30 * 86_400_000);
    for (const data of [{ trialEndsAt: past, currentPeriodEnd: past }, { status: 'suspended' as const }]) {
      await runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data }));
      expect((await get(o.token, '/products')).status).toBe(402);
      for (const t of [o.token, ravi.token]) {
        expect((await get(t, '/support')).body.channels).toEqual(['ticket', 'chat', 'phone']);
        await ticket(t, { subject: 'I want to pay' });
        expect((await get(t, `/support/conversations/${c.id}`)).status).toBe(200);
        expect((await post(t, `/support/conversations/${c.id}/messages`, { body: 'Please help' })).status).toBe(201);
        const { items } = (await get(t, '/support/calls/slots')).body;
        const call = await post(t, '/support/calls', { phone: '9840012345', topic: 'Renewal', startsAt: items[0].startsAt });
        expect(call.status).toBe(201);
        expect((await post(t, `/support/calls/${call.body.id}/cancel`)).body.status).toBe('cancelled');
      }
    }
  });
});

describe('calls', () => {
  it('two people cannot take the same time, unless two can be called at once', async () => {
    await configure();
    const shops = await Promise.all([1, 2, 3].map(() => registerOrg()));
    const { items } = (await get(shops[0]!.token, '/support/calls/slots')).body as { items: { startsAt: string }[] };
    const book = (t: string, startsAt: string, key?: string) => post(t, '/support/calls', { phone: '+91 98400-12345', topic: 'GST report', startsAt }, key);
    const [one, two] = [items[4]!.startsAt, items[5]!.startsAt];
    expect((await Promise.all(shops.map((s) => book(s.token, one)))).map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect((await get(shops[1]!.token, '/support/calls/slots')).body.items.map((s: { startsAt: string }) => s.startsAt)).not.toContain(one);
    await configure({ slotCapacity: 2 });
    expect((await Promise.all(shops.map((s) => book(s.token, two)))).map((r) => r.status).sort()).toEqual([201, 201, 409]);

    const o = await registerOrg();
    const key = randomUUID();
    const same = await Promise.all([1, 2].map(() => book(o.token, items[8]!.startsAt, key)));
    expect(same.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(same[0]!.body).toMatchObject({ id: same[1]!.body.id, phone: '+919840012345', status: 'requested' });
    // A time that was never offered, and nonsense.
    expect((await book(o.token, new Date(+new Date(items[9]!.startsAt) + 60_000).toISOString())).status).toBe(409);
    expect((await post(o.token, '/support/calls', { phone: 'call me', topic: 'x', startsAt: 'soon' })).status).toBe(422);
    await book(o.token, items[10]!.startsAt);
    await book(o.token, items[11]!.startsAt);
    expect((await book(o.token, items[12]!.startsAt)).body.error.code).toBe('LIMIT_REACHED');
  });

  it('are confirmed, moved, completed and cancelled, and the customer hears of it', async () => {
    mailOn();
    await configure();
    const o = await registerOrg();
    const { items } = (await get(o.token, '/support/calls/slots')).body as { items: { startsAt: string }[] };
    const [first, taken, other] = [items[20]!.startsAt, items[21]!.startsAt, items[22]!.startsAt];
    const c = (await post(o.token, '/support/calls', { phone: '9840012345', topic: 'Printer', startsAt: first })).body;
    const b = (await post((await registerOrg()).token, '/support/calls', { phone: '9840012345', topic: 'Other', startsAt: taken })).body;
    const at = `/platform/helpdesk/calls/${c.id}`;
    expect((await patch(operator, at, { status: 'confirmed' })).body).toMatchObject({ status: 'confirmed', mail: true });
    expect((await patch(operator, at, { startsAt: taken })).status).toBe(409);
    expect((await patch(operator, at, { startsAt: other })).body).toMatchObject({ status: 'confirmed', startsAt: other });
    expect((await get(o.token, '/support/calls')).body.items).toMatchObject([{ status: 'confirmed', startsAt: other }]);
    expect((await patch(operator, at, { status: 'completed' })).body.status).toBe('completed');
    expect((await patch(operator, at, { status: 'cancelled', reason: 'Too late' })).status).toBe(409);
    expect((await post(o.token, `/support/calls/${c.id}/cancel`)).status).toBe(409);
    expect((await patch(operator, `/platform/helpdesk/calls/${b.id}`, { status: 'cancelled' })).status).toBe(422);
    await patch(operator, `/platform/helpdesk/calls/${b.id}`, { status: 'cancelled', reason: 'Line is down' });
    expect((await get(operator, at)).body.internal.map((e: { kind: string }) => e.kind)).toEqual(['status', 'time', 'status']);
    await drainJobs();
    expect(mails.filter((m) => m.to === o.email).map((m) => m.title)).toEqual(['Your call with GoDevsFlow support is confirmed', 'Your call with GoDevsFlow support has a new time']);
    expect(mails.filter((m) => m.to === 'help@godevs.test')).toHaveLength(2);
    expect(JSON.stringify(mails)).not.toMatch(/9840012345|Printer|Line is down/);
  });
});

describe('the team', () => {
  it('read-only staff read, operators answer, and each step is in the platform log', async () => {
    await configure();
    const o = await registerOrg();
    const c = await ticket(o.token);
    const base = `/platform/helpdesk/conversations/${c.id}`;
    for (const p of ['/platform/helpdesk/conversations', base, '/platform/helpdesk/calls', '/platform/helpdesk/enquiries', '/platform/helpdesk/report', '/platform/helpdesk/settings']) expect((await get(reader, p)).status, p).toBe(200);
    for (const [p, body] of [[`${base}/messages`, { body: 'x' }], [`${base}/notes`, { body: 'x' }], [`${base}/read`, {}]] as const) expect((await post(reader, p, body)).status, p).toBe(403);
    expect((await patch(reader, base, { status: 'closed' })).status).toBe(403);
    const readerId = (await db().platformUser.findFirstOrThrow({ where: { role: 'support' } })).id;
    expect((await patch(operator, base, { assigneeId: readerId })).status).toBe(422);
    await post(operator, `${base}/messages`, { body: 'Done', status: 'resolved' });
    await get(reader, base);
    const log = await db().platformAuditLog.findMany({ where: { organizationId: o.orgId, entityId: c.id }, orderBy: { id: 'asc' } });
    expect(log.map((l) => [l.actorName, l.action])).toEqual([['Platform support', 'support.conversation_opened'], ['Platform operator', 'support.answered']]);
    expect(JSON.stringify(log)).not.toContain('Done');
  });

  it('sees who waits longest, what is late, and figures counted from the rows', async () => {
    await configure({ targets: { high: 2 } });
    const o = await registerOrg({ name: 'Longest Wait Traders' });
    const [old, fresh] = [await ticket(o.token, { category: 'billing' }), await ticket(o.token, { category: 'billing' })];
    const hours = (n: number) => new Date(Date.now() - n * 3_600_000);
    await runWithTenant({ organizationId: o.orgId }, () => db().supportConversation.update({ where: { id: old.id }, data: { waitingSince: hours(3), createdAt: hours(3) } }));
    await patch(operator, `/platform/helpdesk/conversations/${old.id}`, { priority: 'high' });
    const list = (await get(operator, '/platform/helpdesk/conversations?q=Longest&sort=waiting')).body.items;
    expect(list.map((c: { id: string; late: boolean }) => [c.id, c.late])).toEqual([[old.id, true], [fresh.id, false]]);
    const before = (await get(operator, '/platform/helpdesk/report')).body;
    expect(before.open).toContainEqual({ status: 'open', priority: 'high', n: 1 });
    await post(operator, `/platform/helpdesk/conversations/${old.id}/messages`, { body: 'Solved', status: 'resolved' });
    const report = (await get(operator, '/platform/helpdesk/report?weeks=4')).body;
    expect(report.byWeek).toHaveLength(4);
    const billing = report.byCategory.find((r: { category: string }) => r.category === 'billing');
    expect(billing).toMatchObject({ created: 2, resolved: 1 });
    expect(Math.round(billing.answerMinutes)).toBe(180);
    expect(report.byWeek.reduce((n: number, w: { resolved: number }) => n + w.resolved, 0)).toBe(report.totals.resolved);
  });
});

describe('mail', () => {
  it('says that there is an answer, once until it is read, and carries nothing a person typed', async () => {
    mailOn();
    await configure();
    const o = await registerOrg({ name: 'Evil\r\nBcc: all@example.test' });
    const c = await ticket(o.token, { subject: 'Hi\r\nBcc: x@example.test http://evil.test', message: 'http://evil.test/click' });
    const answer = (body: string) => post(operator, `/platform/helpdesk/conversations/${c.id}/messages`, { body });
    expect((await answer('The code is quagga')).body.mail).toBe('sent');
    expect((await answer('And more')).body.mail).toBe('not_needed');
    await post(o.token, `/support/conversations/${c.id}/read`);
    expect((await answer('Third')).body.mail).toBe('sent');
    // The team hears once that the customer wrote back, not about every line.
    const write = (body: string) => post(o.token, `/support/conversations/${c.id}/messages`, { body });
    expect((await write('Still not http://evil.test')).status).toBe(201);
    expect((await write('Hello?')).status).toBe(201);
    await drainJobs();
    expect(mails.map((m) => m.to)).toEqual(['help@godevs.test', o.email, o.email, 'help@godevs.test']);
    expect(mails[3]).toMatchObject({ title: `New message in ${c.number}` });
    expect(mails[1]).toMatchObject({ title: `GoDevsFlow support answered ${c.number}`, link: `/app/help/${c.id}` });
    expect(JSON.stringify(mails)).not.toMatch(/evil|Bcc|quagga/i);
    // Someone reading along in a chat gets no mail for every line.
    const chat = (await post(o.token, '/support/conversations', { channel: 'chat', message: 'Quick question' })).body;
    expect((await post(operator, `/platform/helpdesk/conversations/${chat.id}/messages`, { body: 'Yes?' })).body.mail).toBe('not_needed');
  });
});

describe('enquiries from the website', () => {
  const send = (body: object) => api().post(`${V}/public/enquiries`).send({ kind: 'enterprise', name: 'Meena R', business: 'Meena Stores', email: 'Meena@Example.test', phone: '+91 98400 12345', message: 'We have 40 branches.', website: '', ...body });
  const clear = () => { for (const ip of ['127.0.0.1', '::ffff:127.0.0.1']) void enquiryLimiter.resetKey(ip); };
  beforeEach(clear);

  it('are kept with or without mail, checked strictly, and answer a program like a person', async () => {
    const r = await send({});
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ reference: expect.stringMatching(/^ENQ-[0-9A-F]{10}$/) });
    expect((await send({})).body).toEqual(r.body); // pressed twice
    const bot = await send({ website: 'http://spam.test', message: 'Buy now, cheap' });
    expect(bot.status).toBe(201);
    expect(bot.body).toEqual({ reference: expect.stringMatching(/^ENQ-[0-9A-F]{10}$/) });
    for (const bad of [{ kind: 'other' }, { name: '' }, { email: 'nope' }, { message: '' }, { message: 'x'.repeat(4001) }, { name: 'x'.repeat(101) }, { phone: 'abc' }]) expect((await send(bad)).status, JSON.stringify(bad)).toBe(422);
    const { items } = (await get(reader, '/platform/helpdesk/enquiries')).body;
    expect(items).toMatchObject([{ reference: r.body.reference, status: 'new', email: 'meena@example.test', phone: '+919840012345' }]);
    const at = `/platform/helpdesk/enquiries/${items[0].id}`;
    expect((await patch(reader, at, { status: 'closed' })).status).toBe(403);
    expect((await patch(operator, at, { status: 'contacted' })).body.status).toBe('contacted');
    expect((await post(operator, `${at}/notes`, { body: 'Called, wants a quote' })).body.notes).toMatchObject([{ body: 'Called, wants a quote', staff: { name: 'Platform operator' } }]);

    mailOn();
    clear();
    const lean = await api().post(`${V}/public/enquiries`).send({ kind: 'general', name: 'A\r\nBcc: b@example.test', email: 'a@example.test', message: 'Hello there\u0000' });
    expect(lean.status).toBe(201);
    await expect.poll(() => mails.length).toBe(1);
    await drainJobs();
    expect(mails).toMatchObject([{ to: 'help@godevs.test', title: `New enquiry ${lean.body.reference}` }]);
    expect(JSON.stringify(mails)).not.toMatch(/Bcc|Hello/);
  });

  it('have a limit of their own for each address', async () => {
    for (let i = 0; i < ENQUIRIES_PER_HOUR; i++) expect((await send({ message: `Message ${i}` })).status).toBe(201);
    const over = await send({ message: 'One too many' });
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('RATE_LIMITED');
    expect((await api().get(`${V}/public/support`)).status).toBe(200);
  });
});

describe('leaving', () => {
  it('a deleted person keeps no name, address or number here, and planned calls end', async () => {
    await configure();
    const o = await registerOrg();
    const ravi = await colleague(o.token);
    const c = await ticket(ravi.token);
    await post(ravi.token, '/support/calls', { phone: '9840012345', topic: 'Printer', startsAt: (await get(ravi.token, '/support/calls/slots')).body.items[30].startsAt });
    expect((await post(ravi.token, '/account/deletion', { password: PASSWORD, confirm: 'DELETE' })).status).toBe(200);
    expect((await get(o.token, '/support/calls')).body.items).toMatchObject([{ phone: null, status: 'cancelled', askedBy: 'Deleted user' }]);
    const left = await get(o.token, `/support/conversations/${c.id}`);
    expect(left.body).toMatchObject({ createdBy: 'Deleted user', messages: [{ name: 'Deleted user' }] });
    mailOn();
    expect((await post(operator, `/platform/helpdesk/conversations/${c.id}/messages`, { body: 'Hello' })).body.mail).toBe('no_address');
    await drainJobs();
    expect(mails).toEqual([]);
  });

  it('a closed business is erased with its conversations, notes and files, and no other', async () => {
    await configure();
    const [o, other] = [await registerOrg(), await registerOrg()];
    const [c, kept] = [await ticket(o.token), await ticket(other.token)];
    const m = (await get(o.token, `/support/conversations/${c.id}`)).body.messages[0].id;
    await upload(o.token, `/support/conversations/${c.id}/messages/${m}/files`, PNG, 'a.png', 'image/png');
    await post(operator, `/platform/helpdesk/conversations/${c.id}/messages`, { body: 'Hello' });
    await post(operator, `/platform/helpdesk/conversations/${c.id}/notes`, { body: 'Note' });
    await post(o.token, '/support/calls', { phone: '9840012345', topic: 'Printer', startsAt: (await get(o.token, '/support/calls/slots')).body.items[40].startsAt });
    const { storageKey } = await runWithTenant({ organizationId: o.orgId }, () => db().supportFile.findFirstOrThrow());
    const files = new LocalDiskStorage(dir);
    expect(await files.exists(storageKey)).toBe(true);
    const name = (await get(o.token, '/account/deletion')).body.organizationName;
    const { reference } = (await post(o.token, '/account/business-closure', { password: PASSWORD, businessName: name })).body;
    const client = new pg.Client({ connectionString: testDb.adminUrl() });
    await client.connect();
    try {
      await client.query(`UPDATE account_deletion_requests SET "dueAt" = now() - interval '1 day' WHERE reference = $1`, [reference]);
      expect((await purgeOrganization(client, reference, files)).files).toBe(1);
      for (const t of ['support_conversations', 'support_messages', 'support_files', 'support_calls', 'support_internal_entries']) expect((await client.query(`SELECT 1 FROM ${t} WHERE "organizationId" = $1`, [o.orgId])).rowCount, t).toBe(0);
    } finally {
      await client.end();
    }
    expect(await files.exists(storageKey)).toBe(false);
    expect((await get(other.token, `/support/conversations/${kept.id}`)).status).toBe(200);
  });
});
