import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { HeadObjectCommand, PutObjectCommand, type GetObjectCommand } from '@aws-sdk/client-s3';
import { SMTPServer } from 'smtp-server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { drainJobs, setRetryBackoffScale } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { db } from '../src/db/client';
import { createSmtpAdapter, createWhatsAppAdapter, isInvented, normalisePhone, PermanentDeliveryError, setDeliveryAdapter, type DeliveryAdapter } from '../src/modules/customization/delivery.adapters';
import { deliver, notificationInclude } from '../src/modules/customization/notify.service';
import { newStorageKey, S3Storage, useStorage, type S3Like } from '../src/modules/documents/storage';
import { api, auth, businessOrg, product, registerOrg, useDatabase } from './helpers';

useDatabase();

// ------------------------------------------------------------------ in-process SMTP server

interface Mail { from: string; to: string[]; raw: string }
const inbox: Mail[] = [];
let smtp: SMTPServer;
let smtpPort = 0;

// ------------------------------------------------------------------ mocked WhatsApp Cloud API

interface WaCall { path: string; auth?: string; body: Record<string, unknown> }
const waCalls: WaCall[] = [];
/** Status codes the mock answers with, in order; 200 once empty. */
let waScript: number[] = [];
let wa: Server;
let waBase = '';

beforeAll(async () => {
  setRetryBackoffScale(0.001);
  smtp = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS'], logger: false,
    onRcptTo(address, _session, cb) {
      if (address.address.startsWith('bounce')) return cb(Object.assign(new Error('Mailbox does not exist'), { responseCode: 550 }));
      cb();
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        inbox.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', to: session.envelope.rcptTo.map((r) => r.address), raw: Buffer.concat(chunks).toString('utf8') });
        cb();
      });
    },
  });
  await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', () => resolve()));
  smtpPort = (smtp.server.address() as AddressInfo).port;

  wa = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      waCalls.push({ path: req.url ?? '', auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown> });
      const status = waScript.shift() ?? 200;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(status === 200 ? { messaging_product: 'whatsapp', messages: [{ id: `wamid.${waCalls.length}` }] } : { error: { message: status === 400 ? '(#132001) Template name does not exist' : 'Service temporarily unavailable', code: status } }));
    });
  });
  await new Promise<void>((resolve) => wa.listen(0, '127.0.0.1', () => resolve()));
  waBase = `http://127.0.0.1:${(wa.address() as AddressInfo).port}/v21.0`;
});

afterAll(async () => {
  setRetryBackoffScale(1);
  setDeliveryAdapter('email', null);
  setDeliveryAdapter('whatsapp', null);
  await new Promise<void>((resolve) => smtp.close(() => resolve()));
  await new Promise<void>((resolve) => wa.close(() => resolve()));
});

afterEach(() => {
  inbox.length = 0;
  waCalls.length = 0;
  waScript = [];
});

const smtpAdapter = () => createSmtpAdapter({ host: '127.0.0.1', port: smtpPort, from: 'GoDevsFlow <alerts@godevs.test>', ignoreTls: true });
const waAdapter = () => createWhatsAppAdapter({ token: 'test-token', phoneNumberId: '1098765', template: 'gdf_notification', language: 'en', apiBase: waBase });

/** An org whose owner has an email (from registration) and a mobile number. */
async function orgWithOwner(phone = '98400 12345') {
  const o = await registerOrg();
  const organizationId = o.orgId;
  const userId = String(o.session.user.id);
  await runWithTenant({ organizationId }, () => db().user.update({ where: { id: userId }, data: { phone, emailVerifiedAt: new Date() } }));
  const send = (channels: ('in_app' | 'email' | 'whatsapp')[], title = 'Big bill ₹29,500.00 for Karthik') =>
    runWithTenant({ organizationId }, () => deliver([{ kind: 'user', id: userId }], { event: 'sale.created', title, body: 'Invoice INV/26-27/0042', link: '/app/sales/42' }, channels));
  const notifications = () => runWithTenant({ organizationId }, () => db().notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, include: notificationInclude }));
  return { ...o, organizationId, userId, send, notifications };
}

describe('email over SMTP', () => {
  it('sends through a real SMTP conversation and records the delivery log', async () => {
    setDeliveryAdapter('email', smtpAdapter());
    const o = await orgWithOwner();
    expect(await o.send(['in_app', 'email'])).toBe(1);
    // the business action returns before the email goes out: the delivery is queued
    const [queued] = await o.notifications();
    expect(queued!.deliveries.find((d) => d.channel === 'email')).toMatchObject({ status: 'queued', to: o.email });
    await drainJobs();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.from).toBe('alerts@godevs.test');
    expect(inbox[0]!.to).toEqual([o.email]);
    expect(inbox[0]!.raw).toContain('Subject: =?UTF-8?Q?Big_bill_=E2=82=B929=2C500=2E00'); // ₹ is MIME-encoded
    expect(inbox[0]!.raw).toContain('Invoice INV/26-27/0042');
    expect(inbox[0]!.raw).toContain('Open: /app/sales/42');
    const [n] = await o.notifications();
    const email = n!.deliveries.find((d) => d.channel === 'email')!;
    expect(email).toMatchObject({ status: 'sent', attempts: 1 });
    expect(email.providerId).toMatch(/@/);
    expect(email.log.map((l) => l.status)).toEqual(['queued', 'sent']);
    expect(n!.deliveries.find((d) => d.channel === 'in_app')).toMatchObject({ status: 'delivered' });
  });

  it('treats a rejected mailbox as a permanent failure (no retries)', async () => {
    const a = smtpAdapter();
    await expect(a.send('bounce@nowhere.test', { title: 'Hello' })).rejects.toBeInstanceOf(PermanentDeliveryError);
    expect(inbox).toHaveLength(0);
  });

  it('never gives the password to a server that offers no encryption', async () => {
    const heard: string[] = [];
    const plain = createTcpServer((s) => {
      s.on('error', () => undefined);
      s.write('220 plain.test ESMTP\r\n');
      s.on('data', (d: Buffer) => {
        const line = d.toString('utf8');
        heard.push(line);
        s.write(line.startsWith('EHLO') ? '250-plain.test\r\n250 AUTH PLAIN LOGIN\r\n' : line.startsWith('STARTTLS') ? '502 Not implemented\r\n' : '250 OK\r\n');
      });
    });
    await new Promise<void>((resolve) => plain.listen(0, '127.0.0.1', () => resolve()));
    const o = { host: '127.0.0.1', port: (plain.address() as AddressInfo).port, from: 'GoDevsFlow <alerts@godevs.test>' };
    try {
      await expect(createSmtpAdapter({ ...o, user: 'mailer', pass: 'not-for-everyone' }).send('ravi@shop.test', { title: 'Hello' })).rejects.toThrow();
      expect(heard.some((l) => l.startsWith('EHLO'))).toBe(true);
      expect(heard.some((l) => /^(AUTH|MAIL|RCPT)/.test(l))).toBe(false);
    } finally {
      await new Promise<void>((resolve) => plain.close(() => resolve()));
    }
  });

  it('never mails an address that cannot exist when told so, as production is', async () => {
    for (const a of ['owner@vastra.demo', 'A <a@shop.TEST>', 'x@example.com', 'x@mail.example.org', 'x@localhost.localhost']) expect(isInvented(a), a).toBe(true);
    for (const a of ['owner@demo.in', 'demo@vastra.com', 'x@myexample.com', 'x@test.co.in', 'A <hi@godevsflow.com>']) expect(isInvented(a), a).toBe(false);
    const before = inbox.length;
    const strict = createSmtpAdapter({ host: '127.0.0.1', port: smtpPort, from: 'alerts@godevs.test', ignoreTls: true, refuseInvented: true });
    await expect(strict.send('owner@vastra.demo', { title: 'Hello' })).rejects.toThrow(PermanentDeliveryError);
    expect(inbox.length).toBe(before);
    await strict.send('ravi@shop.in', { title: 'Hello' });
    expect(inbox.length).toBe(before + 1);
  });

  it('retries transient failures with backoff, then gives up and says so', async () => {
    let calls = 0;
    const flaky: DeliveryAdapter = { channel: 'email', name: 'flaky', configured: true, async send() { calls++; if (calls < 3) throw new Error('421 try again later'); return { id: 'ok-3' }; } };
    setDeliveryAdapter('email', flaky);
    const o = await orgWithOwner();
    await o.send(['email']);
    await drainJobs();
    const [n] = await o.notifications();
    const d = n!.deliveries.find((x) => x.channel === 'email')!;
    expect(d).toMatchObject({ status: 'sent', attempts: 3, providerId: 'ok-3' });
    expect(d.log.map((l) => l.status)).toEqual(['queued', 'retrying', 'retrying', 'sent']);
    expect(d.log[1]!.detail).toContain('attempt 1 of 5');
    // email-only notifications are not shown as unread in the bell
    expect(n!.readAt).toBeTruthy();

    calls = -100; // always failing now
    await o.send(['email'], 'Second');
    await drainJobs();
    const [m] = await o.notifications();
    const f = m!.deliveries.find((x) => x.channel === 'email')!;
    expect(f).toMatchObject({ status: 'failed', attempts: 5 });
    expect(f.detail).toContain('421');
  });

  it('without SMTP configured, records "skipped: not configured" and sends nothing', async () => {
    setDeliveryAdapter('email', null); // environment: no SMTP_HOST in tests
    const o = await orgWithOwner();
    await o.send(['in_app', 'email']);
    await drainJobs();
    const [n] = await o.notifications();
    expect(n!.deliveries.find((d) => d.channel === 'email')).toMatchObject({ status: 'skipped', detail: 'not configured' });
    expect(inbox).toHaveLength(0);
    const cat = await api().get('/api/v1/customization/catalog').set(auth(o.token));
    expect(cat.body.channels).toMatchObject({ email: { configured: false }, whatsapp: { configured: false, available: true }, in_app: { configured: true } });
  });
});

describe('WhatsApp via the Meta Cloud API (mocked endpoint)', () => {
  it('sends an approved template message with the title and details as parameters', async () => {
    setDeliveryAdapter('whatsapp', waAdapter());
    const o = await orgWithOwner('098400 12345');
    await o.send(['in_app', 'whatsapp']);
    await drainJobs();
    expect(waCalls).toHaveLength(1);
    expect(waCalls[0]!.path).toBe('/v21.0/1098765/messages');
    expect(waCalls[0]!.auth).toBe('Bearer test-token');
    expect(waCalls[0]!.body).toMatchObject({
      messaging_product: 'whatsapp', to: '919840012345', type: 'template',
      template: { name: 'gdf_notification', language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Big bill ₹29,500.00 for Karthik' }, { type: 'text', text: 'Invoice INV/26-27/0042 · /app/sales/42' }] }] },
    });
    const [n] = await o.notifications();
    expect(n!.deliveries.find((d) => d.channel === 'whatsapp')).toMatchObject({ status: 'sent', providerId: 'wamid.1', to: '098400 12345' });
  });

  it('retries 5xx, fails fast on 4xx, and skips users without a number or when not configured', async () => {
    setDeliveryAdapter('whatsapp', waAdapter());
    const o = await orgWithOwner();
    waScript = [503, 200];
    await o.send(['whatsapp']);
    await drainJobs();
    let [n] = await o.notifications();
    expect(n!.deliveries[0]).toMatchObject({ channel: 'whatsapp', status: 'sent', attempts: 2 });

    waScript = [400];
    await o.send(['whatsapp'], 'Template gone');
    await drainJobs();
    [n] = await o.notifications();
    expect(n!.deliveries[0]).toMatchObject({ status: 'failed', attempts: 1 });
    expect(n!.deliveries[0]!.detail).toContain('Template name does not exist');

    const noPhone = await orgWithOwner('');
    await noPhone.send(['whatsapp']);
    expect((await noPhone.notifications())[0]!.deliveries[0]).toMatchObject({ status: 'skipped', detail: 'no mobile number on the user' });

    setDeliveryAdapter('whatsapp', null);
    const o2 = await orgWithOwner();
    const before = waCalls.length;
    await o2.send(['whatsapp']);
    await drainJobs();
    expect((await o2.notifications())[0]!.deliveries[0]).toMatchObject({ status: 'skipped', detail: 'not configured' });
    expect(waCalls.length).toBe(before);
  });

  it('normalises Indian mobile numbers and refuses junk', () => {
    expect(normalisePhone('+91 98400-12345')).toBe('919840012345');
    expect(normalisePhone('9840012345')).toBe('919840012345');
    expect(normalisePhone('09840012345')).toBe('919840012345');
    expect(normalisePhone('+1 415 555 0100')).toBe('14155550100');
    expect(normalisePhone('12345')).toBeNull();
  });

  it('notification rules accept WhatsApp now that it has an adapter', async () => {
    const o = await registerOrg();
    const res = await api().put('/api/v1/customization/notifications/default').set(auth(o.token)).send({ data: { rules: [{ event: 'approval.requested', channels: ['in_app', 'whatsapp'], recipients: [{ kind: 'user', id: String(o.session.user.id) }] }] } });
    expect([200, 201]).toContain(res.status);
  });
});

// ------------------------------------------------------------------ S3 storage (mocked client)

class FakeS3 implements S3Like {
  objects = new Map<string, Buffer>();
  calls: { op: string; input: Record<string, unknown> }[] = [];
  async send(cmd: PutObjectCommand | GetObjectCommand | HeadObjectCommand): Promise<unknown> {
    const input = cmd.input as { Bucket: string; Key: string; Body?: Buffer };
    const id = `${input.Bucket}/${input.Key}`;
    if (cmd instanceof PutObjectCommand) {
      this.calls.push({ op: 'put', input: { ...input, Body: undefined } });
      this.objects.set(id, Buffer.from(input.Body!));
      return { ETag: '"x"' };
    }
    const found = this.objects.get(id);
    if (cmd instanceof HeadObjectCommand) {
      this.calls.push({ op: 'head', input });
      if (!found) throw Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
      return { ContentLength: found.length };
    }
    this.calls.push({ op: 'get', input });
    if (!found) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
    return { Body: Readable.from(found) };
  }
}

const readAll = async (s: Readable) => { const parts: Buffer[] = []; for await (const c of s) parts.push(Buffer.from(c as Buffer)); return Buffer.concat(parts); };

describe('S3 document storage adapter', () => {
  it('puts, opens and checks objects under the generated key', async () => {
    const fake = new FakeS3();
    const s3 = new S3Storage(fake, 'gdf-docs', 'prod/');
    const key = newStorageKey('01890a5d-ac96-774b-bcce-b302099a8057');
    expect(await s3.exists(key)).toBe(false);
    await s3.put(key, Buffer.from('hello'));
    expect(fake.calls[1]).toMatchObject({ op: 'put', input: { Bucket: 'gdf-docs', Key: `prod/${key}`, ContentLength: 5 } });
    expect(await s3.exists(key)).toBe(true);
    expect((await readAll(await s3.open(key))).toString()).toBe('hello');
    await expect(s3.put('../../etc/passwd', Buffer.from('x'))).rejects.toThrow('Invalid storage key');
    // other errors are not mistaken for "missing"
    const broken: S3Like = { send: async () => { throw Object.assign(new Error('AccessDenied'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } }); } };
    await expect(new S3Storage(broken, 'b').exists(key)).rejects.toThrow('AccessDenied');
  });

  it('serves documents and export files end to end from S3', async () => {
    const fake = new FakeS3();
    useStorage(new S3Storage(fake, 'gdf-docs'));
    try {
      const o = await businessOrg();
      await product(o.token, { name: 'Tyre rotation', kind: 'service', salePriceMinor: 50_000, taxRate: 1800, trackInventory: false });
      const start = await api().post('/api/v1/exports').set(auth(o.token)).send({ kind: 'statement:trial-balance', params: {} });
      expect(start.status).toBe(202);
      await drainJobs();
      const link = await api().post(`/api/v1/job-runs/${start.body.id}/link`).set(auth(o.token)).send({});
      expect(link.status).toBe(200);
      const file = await api().get(link.body.url);
      expect(file.status).toBe(200);
      expect(file.text).toContain('Code,Account,Type,Debit,Credit');
      expect([...fake.objects.keys()][0]).toMatch(new RegExp(`^gdf-docs/${o.orgId}/\\d{4}/[a-f0-9]{32}$`));
    } finally {
      useStorage(null);
    }
  });
});
