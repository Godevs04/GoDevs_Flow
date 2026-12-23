/** Photos of supplier bills on every plan, without opening the Documents module; and their limits. */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { api, auth, businessOrg, login, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const post = (t: string, p: string, b: object = {}) => api().post(V + p).set(auth(t)).send(b);
const made = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const send = (t: string, id: string, body: Buffer = JPEG, name = 'bill.jpg', type = 'image/jpeg') => api().post(`${V}/purchases/${id}/files`).set(auth(t)).set({ 'content-type': type, 'x-file-name': name }).send(body);

let dir = '';
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'gdf-bills-')); useStorage(new LocalDiskStorage(dir)); });
afterAll(async () => { useStorage(null); await rm(dir, { recursive: true, force: true }); });

/** `plan` starter: the modules Starter includes, and no others. */
async function shop(plan: 'starter' | 'growth' = 'starter') {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  if (plan === 'starter') await runWithTenant({ organizationId: o.orgId }, () => db().moduleEntitlement.deleteMany({ where: { moduleId: { notIn: ['core', 'catalog', 'crm', 'inventory', 'pos', 'purchasing'] } } }));
  const at = async (branchId: string, role: string) => {
    const email = `u${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: false, branchIds: [branchId] } }));
    return login(email);
  };
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 100, taxRate: 0 });
  const s = await made(post(o.token, '/suppliers', { name: 'Lights' }));
  const receipt = async (no = randomUUID().slice(0, 8)) => (await made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: no, lines: [{ productId: p.id, qtyMilli: 1_000, unitPriceMinor: 50 }] }))).id as string;
  return { ...o, b2: b2.id as string, at, receipt };
}

describe('photos of a supplier bill on Starter', () => {
  it('can be added, opened and removed, while the rest of Documents stays shut', async () => {
    const o = await shop();
    const id = await o.receipt();
    const f = await made(send(o.token, id));
    const list = await made(get(o.token, `/purchases/${id}/files`));
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ id: f.id, name: 'bill.jpg', mime: 'image/jpeg', sizeBytes: JPEG.length, canRemove: true });
    expect(list.limits).toEqual({ perReceipt: 6, maxBytes: 5 * 1024 * 1024 });
    expect(JSON.stringify(list)).not.toMatch(/storageKey|sha256/);
    const { url } = await made(post(o.token, `/purchases/${id}/files/${f.id}/link`));
    const file = await api().get(url);
    expect(file.status).toBe(200);
    expect(Buffer.compare(file.body, JPEG)).toBe(0);
    expect((await api().get(url.slice(0, -2) + 'xx')).status).toBe(404);

    for (const r of [get(o.token, '/documents'), get(o.token, `/documents?entityType=purchase_receipt&entityId=${id}`), get(o.token, `/documents/${f.id}`), get(o.token, '/documents/folders'), post(o.token, `/documents/${f.id}/link`), api().delete(`${V}/documents/${f.id}`).set(auth(o.token)),
      api().post(`${V}/documents?entityType=purchase_receipt&entityId=${id}`).set(auth(o.token)).set({ 'content-type': 'image/jpeg', 'x-file-name': 'a.jpg' }).send(JPEG)]) {
      const x = await r;
      expect([x.status, x.body.error.code]).toEqual([403, 'MODULE_INACTIVE']);
    }
    expect((await api().delete(`${V}/purchases/${id}/files/${f.id}`).set(auth(o.token))).status).toBe(204);
    expect((await made(get(o.token, `/purchases/${id}/files`))).items).toHaveLength(0);
    expect((await api().get(url)).status).toBe(404);
    const log = (await made(get(o.token, '/audit-logs?limit=50'))).items.map((x: Json) => x.action);
    expect(log).toEqual(expect.arrayContaining(['purchase.photo_added', 'purchase.photo_removed']));
  });

  it('takes pictures only, checked by their contents', async () => {
    const o = await shop();
    const id = await o.receipt();
    expect((await send(o.token, id, Buffer.from('%PDF-1.7 x'), 'a.pdf', 'application/pdf')).status).toBe(422);
    expect((await send(o.token, id, Buffer.from('<html></html>'), 'a.jpg')).status).toBe(422);
    expect((await send(o.token, id, Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(422);
    expect((await made(get(o.token, `/purchases/${id}/files`))).items).toHaveLength(0);
  });

  it('is kept to a number for each receipt, also when sent at the same moment', async () => {
    const o = await shop();
    const id = await o.receipt();
    const before = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).length;
    const rs = await Promise.all(Array.from({ length: 9 }, () => send(o.token, id)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(6);
    for (const r of rs.filter((x) => x.status !== 201)) expect([r.status, r.body.error.code]).toEqual([409, 'LIMIT_REACHED']);
    // A refused picture leaves no file behind.
    expect((await readdir(dir, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).length - before).toBe(6);
  });

  it('stops at the storage of the organisation, counting removed pictures that are still kept', async () => {
    const o = await shop();
    const [a, b] = [await o.receipt(), await o.receipt()];
    const was = config.receiptPhotos.totalBytes;
    try {
      config.receiptPhotos.totalBytes = JPEG.length * 2;
      const f = await made(send(o.token, a));
      await made(send(o.token, b));
      expect((await send(o.token, b)).body.error.code).toBe('LIMIT_REACHED');
      await api().delete(`${V}/purchases/${a}/files/${f.id}`).set(auth(o.token));
      expect((await send(o.token, b)).status).toBe(409);
      // Another organisation has its own room.
      const other = await shop();
      await made(send(other.token, await other.receipt()));
    } finally {
      config.receiptPhotos.totalBytes = was;
    }
  });
});

describe('who may use them', () => {
  it('needs the receipt: its branch, its organisation, and the right to it', async () => {
    const o = await shop();
    const id = await o.receipt();
    const f = await made(send(o.token, id));
    const elsewhere = await o.at(o.b2, 'purchase_manager');
    const stranger = (await shop()).token;
    for (const t of [elsewhere, stranger]) {
      expect((await get(t, `/purchases/${id}/files`)).status).toBe(404);
      expect((await send(t, id)).status).toBe(404);
      expect((await post(t, `/purchases/${id}/files/${f.id}/link`)).status).toBe(404);
      expect((await api().delete(`${V}/purchases/${id}/files/${f.id}`).set(auth(t))).status).toBe(404);
    }
    const cashier = await o.at(o.branchId, 'cashier');
    expect((await get(cashier, `/purchases/${id}/files`)).status).toBe(403);
    expect((await send(cashier, id)).status).toBe(403);
    // A file is reached only through its own receipt.
    expect((await post(o.token, `/purchases/${await o.receipt()}/files/${f.id}/link`)).status).toBe(404);
  });

  it('lets the person who receives goods add the bill, and remove only their own', async () => {
    const o = await shop('growth');
    const id = await o.receipt();
    const t = await o.at(o.branchId, 'warehouse_manager');
    const theirs = await made(send(o.token, id));
    const mine = await made(send(t, id));
    const list = await made(get(t, `/purchases/${id}/files`));
    expect(new Map(list.items.map((x: Json) => [x.id, x.canRemove]))).toEqual(new Map([[theirs.id, false], [mine.id, true]]));
    expect((await api().delete(`${V}/purchases/${id}/files/${theirs.id}`).set(auth(t))).status).toBe(403);
    expect((await api().delete(`${V}/purchases/${id}/files/${mine.id}`).set(auth(t))).status).toBe(204);
    // The same picture is in the Documents module where the plan has it, but this role still cannot add files there.
    expect((await made(get(o.token, `/documents?entityType=purchase_receipt&entityId=${id}`))).items.map((x: Json) => x.id)).toEqual([theirs.id]);
    expect((await api().post(`${V}/documents?entityType=purchase_receipt&entityId=${id}`).set(auth(t)).set({ 'content-type': 'image/jpeg', 'x-file-name': 'a.jpg' }).send(JPEG)).status).toBe(403);
  });
});
