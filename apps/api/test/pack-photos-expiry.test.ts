/** Several photos of an item, and notices about batches that expire. */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { sendExpiryNotices, stepFor } from '../src/modules/inventory/expiry-notices';
import { api, auth, businessOrg, login, PASSWORD, product, roleId, useDatabase } from './helpers';
import { agree, daysOn, del, get, inTenant, made, post, put, refused, read, secondBranch, trade, type Json, type Org } from './pack-kit';

useDatabase();
const V = '/api/v1';
const person = async (o: Org, role: string, branchIds?: string[]) => {
  const email = `p-${randomUUID().slice(0, 8)}@example.test`;
  const u = await made(post(o.token, '/users', { name: `The ${role}`, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: !branchIds, branchIds: branchIds ?? [] } }));
  return { id: u.id as string, token: await login(email) };
};

describe('photos of an item', () => {
  const png = (n: number, bytes = 200) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(bytes, n)]);
  const add = (t: string, id: string, b: Buffer, type = 'image/png') => api().post(`${V}/products/${id}/photos`).set({ ...auth(t), 'content-type': type, 'x-file-name': 'a.png' }).send(b);
  let dir: string; let o: Org; let shoe: Json;
  const files = async () => (await readdir(dir, { recursive: true })).filter((f) => /[a-f0-9]{32}$/.test(f)).length;
  const bytes = async (url: string) => (await api().get(url)).body[20] as number;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'gdf-photos-'));
    useStorage(new LocalDiskStorage(dir));
    o = await businessOrg();
    shoe = await product(o.token, { name: 'Runner', salePriceMinor: 100 });
  });
  afterAll(async () => { useStorage(null); await rm(dir, { recursive: true, force: true }); });

  it('the first is the one lists show; the order changes; one removed leaves no file behind', async () => {
    const old = (await made(api().put(`${V}/products/${shoe.id}/photo`).set({ ...auth(o.token), 'content-type': 'image/png', 'x-file-name': 'a.png' }).send(png(1)) as never)).imageUrl;
    await made(add(o.token, shoe.id, png(2)) as never);
    const { items } = await made(add(o.token, shoe.id, png(3)) as never);
    // The photo from before is still there, at the same link, and still the first.
    expect(items.map((x: Json) => x.first)).toEqual([true, false, false]);
    expect(items[0].url).toBe(old);
    expect(await Promise.all(items.map((x: Json) => bytes(x.url)))).toEqual([1, 2, 3]);

    const ids = items.map((x: Json) => x.id);
    const turned = await made(put(o.token, `/products/${shoe.id}/photos/order`, { ids: [ids[2], ids[0], ids[1]] }) as never);
    expect(turned.items.map((x: Json) => x.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect((await get(o.token, '/products')).items[0].imageUrl).toBe(turned.items[0].url);
    await refused(put(o.token, `/products/${shoe.id}/photos/order`, { ids: [ids[0], ids[1]] }) as never, 409);
    await refused(put(o.token, `/products/${shoe.id}/photos/order`, { ids: [ids[0], ids[0], ids[1]] }) as never, 409);

    await made(del(o.token, `/products/${shoe.id}/photos/${ids[2]}`) as never);
    expect((await api().get(turned.items[0].url)).status).toBe(404);
    expect((await get(o.token, `/products/${shoe.id}`)).product.photos.map((x: Json) => x.id)).toEqual([ids[0], ids[1]]);
    // The older way of removing "the photo" gives the place to the next one.
    expect((await del(o.token, `/products/${shoe.id}/photo`)).status).toBe(204);
    expect((await get(o.token, `/products/${shoe.id}/photos`)).items.map((x: Json) => x.id)).toEqual([ids[1]]);
    expect(await files()).toBe(1);
  });

  it('sent together none is lost; eight at most; a refused one leaves nothing', async () => {
    const lamp = await product(o.token, { name: 'Lamp', salePriceMinor: 100 });
    const before = await files();
    const r = await Promise.all(Array.from({ length: 10 }, (_, i) => add(o.token, lamp.id, png(10 + i))));
    expect(r.filter((x) => x.status === 201)).toHaveLength(8);
    expect(r.filter((x) => x.status === 409)).toHaveLength(2);
    expect((await get(o.token, `/products/${lamp.id}/photos`)).items).toHaveLength(8);
    expect(await files() - before).toBe(8);
    await refused(add(o.token, lamp.id, Buffer.from('%PDF-1.4'), 'application/pdf') as never, 422);
    await refused(add(o.token, lamp.id, Buffer.from('<svg/>')) as never, 422);
    expect(await files() - before).toBe(8);
  });

  it('take room, and are closed to people without the right and to other businesses', async () => {
    const [cashier, other] = [await person(o, 'cashier'), await businessOrg()];
    const first = (await get(o.token, `/products/${shoe.id}/photos`)).items[0].id;
    for (const [t, code] of [[cashier.token, 403], [other.token, 404]] as const) {
      await refused(add(t, shoe.id, png(1)) as never, code);
      await refused(put(t, `/products/${shoe.id}/photos/order`, { ids: [first] }) as never, code);
      await refused(del(t, `/products/${shoe.id}/photos/${first}`) as never, code);
    }
    expect((await read(other.token, `/products/${shoe.id}/photos`)).status).toBe(404);
    await agree(o, { 'storage.files_mb': 1 });
    const fan = await product(o.token, { name: 'Fan', salePriceMinor: 100 });
    await made(add(o.token, fan.id, png(1, 700_000)) as never);
    expect((await refused(add(o.token, fan.id, png(2, 700_000)) as never, 409)).code).toBe('LIMIT_REACHED');
    expect((await get(o.token, `/products/${fan.id}/photos`)).items).toHaveLength(1);
  });
});

describe('notices about batches that expire', () => {
  let o: Org; let two: { branchId: string; warehouseId: string }; let supplier: Json; let milk: Json; let bill = 0;
  const come = (branchId: string, batchNo: string, days: number, packs = 5) => made(post(o.token, '/purchases', { supplierId: supplier.id, branchId, supplierInvoiceNo: `E-${++bill}`, lines: [{ productId: milk.id, qtyMilli: packs * 1000, unitPriceMinor: 2_000, batchNo, expiryDate: daysOn(days) }] }));
  const later = (days: number) => new Date(Date.now() + days * 86_400_000);
  const heard = async (t: string) => ((await get(t, '/notifications')).items as Json[]).filter((n) => n.event === 'stock.expiring');
  const mails = () => inTenant(o, () => db().notificationDelivery.count({ where: { channel: 'email' } }));

  beforeAll(async () => {
    o = await businessOrg({ name: 'Notice Dairy' });
    two = await secondBranch(o);
    supplier = await made(post(o.token, '/suppliers', { name: 'Milk Union' }));
    milk = await product(o.token, { name: 'Milk 500 ml', salePriceMinor: 3_000, tracking: 'batch' });
  });

  it('a step is the smallest one reached', () => {
    const at = (left: number) => stepFor(left, [30, 15, 7], true);
    expect([31, 30, 16, 15, 8, 7, 0, -1, -40].map(at)).toEqual([null, 30, 30, 15, 15, 7, 7, 0, 0]);
    expect(stepFor(-1, [30], false)).toBeNull();
  });

  it('nothing is sent until somebody switches them on; then the owner is told, once per step', async () => {
    await come(o.branchId, 'M-20', 20);
    await come(o.branchId, 'M-90', 90);
    await sendExpiryNotices();
    expect(await heard(o.token)).toEqual([]);
    await trade(o, { expiryNotices: { enabled: true, days: [30, 15, 7], onExpiry: true } });
    await Promise.all([sendExpiryNotices(), sendExpiryNotices()]);
    await sendExpiryNotices();
    const first = await heard(o.token);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ title: expect.stringMatching(/^1 batch expires soon at /), body: 'Milk 500 ml, batch M-20: 20 days left.' });
    // The next step, and the end.
    await sendExpiryNotices(later(6));
    await sendExpiryNotices(later(6));
    expect((await heard(o.token))[0].body).toContain('14 days left');
    await sendExpiryNotices(later(21));
    const last = await heard(o.token);
    expect(last).toHaveLength(3);
    expect(last[0]).toMatchObject({ title: expect.stringMatching(/^1 batch has expired at /), body: 'Milk 500 ml, batch M-20: expired yesterday. Expired stock cannot be billed. Take it off the shelf.' });
    expect(await mails()).toBe(0);
  });

  it('people are told about their own branch only, by the way they chose', async () => {
    const erode = await person(o, 'branch_manager', [two.branchId]);
    const cashier = await person(o, 'hr_manager');
    await refused(put(erode.token, '/stock/expiry-notices/mine', { items: [{ branchId: o.branchId }] }) as never, 403);
    await refused(put(erode.token, '/stock/expiry-notices/people', { items: [] }) as never, 403);
    await refused(put(o.token, '/stock/expiry-notices/people', { items: [{ userId: cashier.id, branchId: null }] }) as never, 422);
    await refused(put(o.token, '/stock/expiry-notices/people', { items: [{ userId: randomUUID(), branchId: null }] }) as never, 422);
    await refused(put(erode.token, '/stock/expiry-notices/mine', { items: [{ inApp: false, email: false }] }) as never, 422);
    await made(put(erode.token, '/stock/expiry-notices/mine', { items: [{ branchId: null, inApp: true, email: true }] }) as never);
    const seen = await get(o.token, '/stock/expiry-notices/settings');
    expect(seen.people).toMatchObject([{ name: 'The branch_manager', email: true, branchName: null }]);
    expect((await get(erode.token, '/stock/expiry-notices/settings')).people).toBeUndefined();

    const owner = (await heard(o.token)).length;
    await come(two.branchId, 'M-3', 3);
    await come(o.branchId, 'M-5', 5);
    await sendExpiryNotices();
    // Asked for all branches, but works at one.
    const got = await heard(erode.token);
    expect(got).toHaveLength(1);
    expect(got[0].body).toBe('Milk 500 ml, batch M-3: 3 days left.');
    expect(await mails()).toBe(1);
    // Nobody may see the main branch among those chosen: the owner is told about it.
    const o2 = await heard(o.token);
    expect([o2.length - owner, o2[0].body]).toEqual([1, 'Milk 500 ml, batch M-5: 5 days left.']);

    const [all, his] = [await get(o.token, '/stock/expiry-notices'), await get(erode.token, '/stock/expiry-notices')];
    expect([all.total, his.total]).toEqual([5, 1]);
    expect(his.items[0]).toMatchObject({ stepDays: 7, recipients: 1, batch: { batchNo: 'M-3' } });
  });

  it('a business whose plan has lapsed is told when it is back, not never', async () => {
    await come(o.branchId, 'M-6', 6);
    const sub = await inTenant(o, () => db().subscription.findFirstOrThrow());
    await inTenant(o, () => db().subscription.updateMany({ data: { status: 'cancelled', currentPeriodEnd: later(-1) } }));
    await sendExpiryNotices();
    await inTenant(o, () => db().subscription.updateMany({ data: { status: sub.status, currentPeriodEnd: sub.currentPeriodEnd } }));
    expect((await heard(o.token)).some((n) => n.body.includes('M-6'))).toBe(false);
    await sendExpiryNotices();
    expect((await heard(o.token)).filter((n) => n.body.includes('M-6'))).toHaveLength(1);
  });
});
