/**
 * Files, end to end: who may add, open and delete them, what is refused, and what happens when the bucket is slow, gone or
 * refuses. The bucket is a small server on this machine that the real S3 client talks to. The real bucket is not used.
 */
import { randomUUID } from 'node:crypto';
import { createServer, get as httpGet, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { db } from '../src/db/client';
import { currentTx, runWithTenant } from '../src/lib/tenant-context';
import { signLink } from '../src/modules/documents/documents.routes';
import { log, newStorageKey, s3FromSettings, sha256, storage, useStorage, type StorageAdapter } from '../src/modules/documents/storage';
import { api, app, auth, businessOrg, createPlatformUser, login, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

// ---- the bucket ------------------------------------------------------------------------

type Mode = 'ok' | 'silent' | 'refused' | 'no bucket' | 'overloaded' | 'keeps files';
let mode: Mode = 'ok';
const objects = new Map<string, Buffer>();
let asked: string[] = [];
const ANSWERS: Partial<Record<Mode, [number, string]>> = { refused: [403, 'AccessDenied'], 'no bucket': [404, 'NoSuchBucket'], overloaded: [503, 'SlowDown'] };
const bucket: Server = createServer((req, res) => {
  const key = req.url!.split('?')[0]!;
  const parts: Buffer[] = [];
  asked.push(`${req.method} ${key}`);
  req.on('data', (c: Buffer) => parts.push(c));
  req.on('end', () => {
    const fail = (status: number, code: string) => { res.writeHead(status, { 'content-type': 'application/xml' }); res.end(req.method === 'HEAD' ? undefined : `<?xml version="1.0"?><Error><Code>${code}</Code><Message>secret detail of bkt</Message></Error>`); };
    if (mode === 'silent') return;
    const wrong = ANSWERS[mode] ?? (mode === 'keeps files' && req.method === 'DELETE' ? ANSWERS.refused : undefined);
    if (wrong) return fail(...wrong);
    if (req.method === 'PUT') objects.set(key, Buffer.concat(parts));
    if (req.method === 'DELETE') { objects.delete(key); res.statusCode = 204; }
    if (req.method === 'GET') {
      const found = objects.get(key);
      if (!found) return fail(404, 'NoSuchKey');
      res.setHeader('content-length', found.length);
      return res.end(found);
    }
    res.end();
  });
});
const SETTINGS = { S3_BUCKET: 'bkt', S3_REGION: 'auto', S3_FORCE_PATH_STYLE: '0' as const, S3_ACCESS_KEY_ID: 'test-id', S3_SECRET_ACCESS_KEY: 'test-secret' };
let s3: StorageAdapter;
const withPut = (put: StorageAdapter['put']): StorageAdapter => ({ kind: 'test', put, open: (k) => s3.open(k), exists: (k) => s3.exists(k), remove: (k) => s3.remove(k) });

let website: Server;
beforeAll(async () => {
  await new Promise<void>((r) => bucket.listen(0, '127.0.0.1', r));
  s3 = s3FromSettings({ ...SETTINGS, S3_ENDPOINT: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}` }, { stepMs: 700 });
  website = createServer(app);
  await new Promise<void>((r) => website.listen(0, '127.0.0.1', r));
});
beforeEach(() => { mode = 'ok'; objects.clear(); asked = []; useStorage(s3); });
afterAll(() => {
  useStorage(null);
  for (const s of [bucket, website]) { s.closeAllConnections(); s.close(); }
});

// ---- people and records ----------------------------------------------------------------

const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const del = (t: string, p: string) => api().delete(V + p).set(auth(t));
const made = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const send = (t: string | null, method: 'post' | 'put', path: string, data: Buffer = PNG, type = 'image/png', name = 'a.png') => {
  const r = api()[method](V + path).set({ 'content-type': type, 'x-file-name': encodeURIComponent(name) });
  if (t) r.set(auth(t));
  return r.send(data);
};

async function shop() {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  const at = async (role: string, branchId = o.branchId) => {
    const email = `u${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: false, branchIds: [branchId] } }));
    return login(email);
  };
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 100, taxRate: 0 });
  const s = await made(post(o.token, '/suppliers', { name: 'Lights' }));
  const r = await made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: randomUUID().slice(0, 8), lines: [{ productId: p.id, qtyMilli: 1_000, unitPriceMinor: 50 }] }));
  const c = await made(post(o.token, '/support/conversations', { channel: 'ticket', subject: 'Bill does not print', category: 'problem', urgency: 'high', message: 'The printer stays silent.' }));
  const m = (await made(get(o.token, `/support/conversations/${c.id}`))).messages[0].id as string;
  const ways = {
    document: ['post', '/documents'], photo: ['put', `/products/${p.id}/photo`], bill: ['post', `/purchases/${r.id}/files`], support: ['post', `/support/conversations/${c.id}/messages/${m}/files`],
  } as Record<string, ['post' | 'put', string]>;
  /** Everything the database knows about files of this business. */
  const records = () => runWithTenant({ organizationId: o.orgId }, async () => [await db().storedDocument.count(), await db().storedDocumentVersion.count(), await db().supportFile.count(), await db().product.count({ where: { imageKey: { not: null } } })]);
  return { ...o, b2: b2.id as string, at, productId: p.id, supplierId: s.id as string, receiptId: r.id as string, ways, records };
}

let boss = '';
beforeAll(async () => {
  boss = await createPlatformUser('super_admin');
  const day = { from: '00:00', to: '23:59' };
  const r = await api().put(`${V}/platform/helpdesk/settings`).set(auth(boss)).send({
    emailEnabled: false, ticketsEnabled: true, chatEnabled: false, phoneEnabled: false, supportEmail: 'help@godevs.test', timezone: 'Asia/Kolkata',
    hours: Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map((d) => [d, day])), holidays: [], slotMinutes: 30, slotCapacity: 1, bookAheadDays: 3, noticeMinutes: 0, targets: {},
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
});

// ---- tests -----------------------------------------------------------------------------

describe('talking to the bucket', () => {
  /** The request as it would leave for Cloudflare R2; nothing is sent. */
  async function leaving(over: object = {}) {
    let seen: Json;
    const adapter = s3FromSettings({ ...SETTINGS, S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com', ...over }, { requestHandler: { handle: async (r: Json) => { seen = r; return { response: { statusCode: 200, headers: {}, body: undefined } }; } } as never });
    const key = newStorageKey(randomUUID());
    await adapter.put(key, PDF);
    return { ...seen, key } as { protocol: string; hostname: string; path: string; headers: Record<string, string>; key: string };
  }

  it('uses https, the bucket in the address, region auto, and signs the content of the file', async () => {
    const r = await leaving();
    expect([r.protocol, r.hostname, r.path]).toEqual(['https:', 'bkt.account.r2.cloudflarestorage.com', `/${r.key}`]);
    expect(r.headers.authorization).toMatch(/Credential=test-id\/\d{8}\/auto\/s3\/aws4_request/);
    expect(r.headers['x-amz-content-sha256']).toBe(sha256(PDF));
    // R2 does not know access lists; checksums are left out as Sevalla advises. The secret is never sent.
    expect(Object.keys(r.headers).filter((h) => /acl|grant|checksum|encryption/.test(h))).toEqual([]);
    expect(JSON.stringify(r)).not.toContain('test-secret');
  });

  it('can put the bucket in the path instead', async () => {
    const r = await leaving({ S3_FORCE_PATH_STYLE: '1' });
    expect([r.hostname, r.path]).toEqual(['account.r2.cloudflarestorage.com', `/bkt/${r.key}`]);
  });

  it('gives every file a random key below its business, never the name people chose', async () => {
    const o = await shop();
    const name = '../../etc/passwd\\..\\x.pdf';
    const d = await made(send(o.token, 'post', '/documents', PDF, 'application/pdf', name));
    expect(d.versions[0].originalName).toBe('....etcpasswd..x.pdf');
    expect([...objects.keys()]).toEqual([expect.stringMatching(new RegExp(`^/bkt/${o.orgId}/\\d{4}/[a-f0-9]{32}$`))]);
    expect(JSON.stringify(d)).not.toMatch(/storageKey|bkt/);
    for (const bad of ['../x', `${o.orgId}/2026/../../other`, '/etc/passwd', '']) await expect(s3.open(bad)).rejects.toThrow('Invalid storage key');
    expect(() => newStorageKey('../other')).toThrow('Invalid organisation id');
  });
});

describe('who may add a file', () => {
  it('nobody without signing in, without the right, or from another business', async () => {
    const o = await shop();
    const stranger = (await businessOrg()).token;
    const cashier = await o.at('cashier');
    for (const [kind, [method, path]] of Object.entries(o.ways)) {
      expect((await send(null, method, path)).status, kind).toBe(401);
      if (kind !== 'document') expect((await send(stranger, method, path)).status, kind).toBe(404);
      // Support is for everybody, but a message is its author's.
      expect((await send(cashier, method, path)).status, kind).toBe(kind === 'support' ? 404 : 403);
    }
    expect((await send(stranger, 'post', `/documents?entityType=supplier&entityId=${o.supplierId}`)).status).toBe(404);
    expect((await send(await o.at('purchase_manager', o.b2), 'post', `/documents?entityType=purchase_receipt&entityId=${o.receiptId}`)).status).toBe(404);
    expect(await o.records()).toEqual([0, 0, 0, 0]);
    expect(asked).toEqual([]);
  });

  it('people with the right, and it is recorded who, what, where and when', async () => {
    const o = await shop();
    for (const [kind, [method, path]] of Object.entries(o.ways)) expect((await send(o.token, method, path)).status, kind).toBeLessThan(300);
    expect(await o.records()).toEqual([2, 2, 1, 1]);
    expect(objects.size).toBe(4);
    const bill = await runWithTenant({ organizationId: o.orgId }, () => db().storedDocument.findFirstOrThrow({ where: { entityType: 'purchase_receipt' }, include: { versions: true } }));
    expect(bill).toMatchObject({ organizationId: o.orgId, branchId: o.branchId, entityId: o.receiptId, createdBy: o.session.user.id });
    expect(bill.versions[0]).toMatchObject({ originalName: 'a.png', mime: 'image/png', sizeBytes: PNG.length, sha256: sha256(PNG), uploadedBy: o.session.user.id, at: expect.any(Date) });
  });
});

describe('what is refused', () => {
  it('other types, contents that do not match the name, and files that are too large; none reaches the bucket', async () => {
    const o = await shop();
    const bad: [string, Buffer, string, string][] = [
      ['a web page', Buffer.from('<html><script>alert(1)</script>'), 'text/html', 'a.html'],
      ['a program', Buffer.from('MZ\x90\x00'), 'application/x-msdownload', 'a.exe'],
      ['a drawing that can run scripts', Buffer.from('<svg onload=alert(1)>'), 'image/svg+xml', 'a.svg'],
      ['a page called a picture', Buffer.from('<html><script>alert(1)</script>'), 'image/png', 'a.png'],
      ['a program called a picture', Buffer.from('MZ\x90\x00'), 'application/octet-stream', 'a.png'],
      ['a picture called a program', PNG, 'image/png', 'a.exe'],
      ['a picture called a PDF', PNG, 'application/pdf', 'a.pdf'],
      ['11 MB', Buffer.concat([PNG, Buffer.alloc(11 * 1024 * 1024)]), 'image/png', 'a.png'],
      ['nothing', Buffer.alloc(0), 'image/png', 'a.png'],
    ];
    for (const [kind, [method, path]] of Object.entries(o.ways)) for (const [what, data, type, name] of bad) expect((await send(o.token, method, path, data, type, name)).status, `${what} as ${kind}`).toBe(422);
    expect(await o.records()).toEqual([0, 0, 0, 0]);
    expect(asked).toEqual([]);
  });

  it('but not a long name, which is cut before its ending', async () => {
    const o = await shop();
    const d = await made(send(o.token, 'post', '/documents', PDF, 'application/pdf', `${'விலைப்பட்டியல் '.repeat(20)}.pdf`));
    expect(d.versions[0].originalName).toMatch(/^விலை.*\.pdf$/);
    expect([...d.versions[0].originalName]).toHaveLength(160);
  });
});

describe('who may open and delete a file', () => {
  it('opens only with a link made for a person with the right, for five minutes, as a download', async () => {
    const o = await shop();
    const d = await made(send(o.token, 'post', `/documents?entityType=supplier&entityId=${o.supplierId}`, PDF, 'application/pdf', 'rates "2026".pdf'));
    for (const t of [(await businessOrg()).token, await o.at('sales_executive')]) expect([403, 404]).toContain((await post(t, `/documents/${d.id}/link`)).status);
    expect((await api().post(`${V}/documents/${d.id}/link`)).status).toBe(401);

    const { url, expiresAt } = await made(post(o.token, `/documents/${d.id}/link`));
    expect(new Date(expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    const file = await api().get(url);
    expect(Buffer.compare(file.body, PDF)).toBe(0);
    expect(file.headers).toMatchObject({ 'content-type': 'application/pdf', 'content-length': String(PDF.length), 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-security-policy': "default-src 'none'; sandbox" });
    expect(file.headers['content-disposition']).toMatch(/^attachment; filename="rates _2026_.pdf"/);

    // The same link, too old, or naming another business.
    const claims = { o: o.orgId, d: d.id as string, v: 1, u: o.session.user.id as string, e: Date.now() + 60_000 };
    expect((await api().get(`${V}/files/${signLink(claims)}`)).status).toBe(200);
    expect((await api().get(`${V}/files/${signLink({ ...claims, e: Date.now() - 1 })}`)).status).toBe(404);
    expect((await api().get(`${V}/files/${signLink({ ...claims, o: (await businessOrg()).orgId })}`)).status).toBe(404);
  });

  it('deletes only with the right to; the file of a document stays, the photo of an item goes', async () => {
    const o = await shop();
    const d = await made(send(o.token, 'post', '/documents', PDF, 'application/pdf', 'a.pdf'));
    const { url } = await made(post(o.token, `/documents/${d.id}/link`));
    expect((await del(await o.at('branch_manager'), `/documents/${d.id}`)).status).toBe(403);
    expect((await del((await businessOrg()).token, `/documents/${d.id}`)).status).toBe(404);
    expect((await api().get(url)).status).toBe(200);
    expect((await del(o.token, `/documents/${d.id}`)).status).toBe(204);
    expect((await api().get(url)).status).toBe(404);
    expect(objects.size).toBe(1);

    const { imageUrl } = await made(send(o.token, ...o.ways.photo!));
    expect((await del(await o.at('cashier'), `/products/${o.productId}/photo`)).status).toBe(403);
    expect((await del((await businessOrg()).token, `/products/${o.productId}/photo`)).status).toBe(404);
    expect((await api().get(imageUrl)).status).toBe(200);
    expect((await del(o.token, `/products/${o.productId}/photo`)).status).toBe(204);
    expect((await api().get(imageUrl)).status).toBe(404);
    expect(objects.size).toBe(1);
  });
});

it('photos of one item sent together leave one file, not several', async () => {
  const o = await shop();
  const all = await Promise.all(Array.from({ length: 5 }, () => send(o.token, ...o.ways.photo!)));
  expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
  expect(objects.size).toBe(1);
});

describe('when the bucket fails', () => {
  const says = 'File storage is not answering at the moment. Please try again in a few minutes.';

  it.each<Mode>(['silent', 'refused', 'no bucket', 'overloaded'])('%s: people read why, soon, and nothing is recorded', async (how) => {
    const o = await shop();
    mode = how;
    for (const [kind, [method, path]] of Object.entries(o.ways)) {
      const from = Date.now();
      const r = await send(o.token, method, path);
      expect([r.status, r.body.error.message], kind).toEqual([503, says]);
      expect(JSON.stringify(r.body)).not.toMatch(/bkt|secret|Denied|NoSuch|SlowDown/);
      expect(Date.now() - from, kind).toBeLessThan(3_000);
    }
    expect(await o.records()).toEqual([0, 0, 0, 0]);
  });

  it('without an address nothing is sent anywhere, above all not to Amazon, and the log names the setting', async () => {
    const o = await shop();
    const sent: unknown[] = [];
    useStorage(s3FromSettings({ ...SETTINGS, S3_ENDPOINT: undefined }, { requestHandler: { handle: async (r: unknown) => { sent.push(r); throw new Error('sent'); } } as never }));
    const error = vi.spyOn(log, 'error');
    try {
      for (const [kind, [method, path]] of Object.entries(o.ways)) {
        const r = await send(o.token, method, path);
        expect([r.status, r.body.error.message], kind).toEqual([503, says]);
      }
      expect(sent).toEqual([]);
      expect(JSON.stringify(error.mock.calls)).toContain('S3_ENDPOINT is missing');
    } finally {
      error.mockRestore();
    }
    expect(await o.records()).toEqual([0, 0, 0, 0]);
  });

  it('the log says which setting to look at, never its value', async () => {
    const o = await shop();
    const error = vi.spyOn(log, 'error');
    try {
      mode = 'no bucket';
      await send(o.token, ...o.ways.photo!);
      mode = 'refused';
      await send(o.token, ...o.ways.photo!);
      const said = JSON.stringify(error.mock.calls);
      expect(said).toContain('S3_BUCKET is not the name of a bucket');
      expect(said).toContain('the keys may not use this bucket');
      expect(said).not.toMatch(/test-secret|test-id/);
    } finally {
      error.mockRestore();
    }
  });

  it('downloads say it too, and a file that is gone is "not found"', async () => {
    const o = await shop();
    const d = await made(send(o.token, 'post', '/documents', PDF, 'application/pdf', 'a.pdf'));
    const f = await made(send(o.token, ...o.ways.support!));
    const { url } = await made(post(o.token, `/documents/${d.id}/link`));
    const { imageUrl } = await made(send(o.token, ...o.ways.photo!));
    const open = async () => [await api().get(url), await api().get(imageUrl), await get(o.token, `/support/files/${f.id}`)].map((r) => [r.status, r.body.error?.message]);
    for (const how of ['silent', 'refused', 'no bucket'] as const) {
      mode = how;
      expect(await open(), how).toEqual([[503, says], [503, says], [503, says]]);
    }
    mode = 'ok';
    objects.clear();
    expect((await open()).map(([status]) => status)).toEqual([404, 404, 404]);
  });

  it('that a file could not be deleted neither undoes nor hides what was done', async () => {
    const o = await shop();
    await made(send(o.token, ...o.ways.photo!));
    mode = 'keeps files';
    const { imageUrl } = await made(send(o.token, ...o.ways.photo!));
    expect((await api().get(imageUrl)).status).toBe(200);
    expect((await del(o.token, `/products/${o.productId}/photo`)).status).toBe(204);
    // Refused for another reason: that reason is what people read.
    const was = config.receiptPhotos.perReceipt;
    config.receiptPhotos.perReceipt = 1;
    // While the picture is on its way, somebody else adds the last one there is room for.
    const other = { title: 'b', entityType: 'purchase_receipt' as const, entityId: o.receiptId };
    useStorage(withPut(async () => { await runWithTenant({ organizationId: o.orgId }, () => db().storedDocument.create({ data: other })); }));
    try {
      expect((await send(o.token, ...o.ways.bill!)).body.error?.code).toBe('LIMIT_REACHED');
    } finally {
      config.receiptPhotos.perReceipt = was;
    }
  });

  it('a slow bucket keeps no database connection waiting', async () => {
    const o = await shop();
    const inside: boolean[] = [];
    useStorage(withPut(async (k, d) => { inside.push(Boolean(currentTx())); await s3.put(k, d); }));
    for (const [method, path] of Object.values(o.ways)) expect((await send(o.token, method, path)).status).toBeLessThan(300);
    expect(inside).toEqual([false, false, false, false]);
  });

  it('downloads left half way give their connection back: the next person is served', async () => {
    const o = await shop();
    const big = Buffer.concat([PNG, Buffer.alloc(8 * 1024 * 1024)]);
    const { imageUrl } = await made(send(o.token, ...o.ways.photo!, big));
    const leave = () => new Promise<void>((done, fail) => {
      const r = httpGet({ port: (website.address() as AddressInfo).port, path: imageUrl, agent: false }, (res) => { res.once('data', () => { res.destroy(); done(); }); });
      r.on('error', fail);
    });
    // The S3 client has 50 connections. Before this was fixed, the 51st request waited for ever.
    for (let i = 0; i < 55; i++) await leave();
    expect(await storage().exists(newStorageKey(o.orgId))).toBe(true);
    expect((await api().get(imageUrl)).body).toHaveLength(big.length);
  });
});
