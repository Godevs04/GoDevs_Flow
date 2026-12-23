/** What the phone's item and receiving screens rely on: who sees costs and stock, codes, and nothing saved twice. */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}, key?: string) => api().post(V + p).set(auth(t)).set(key ? { 'idempotency-key': key } : {}).send(b);
const read = async (t: string, p: string): Promise<Json> => { const r = await api().get(V + p).set(auth(t)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const made = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };

async function shop() {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  const w2 = (await read(o.token, '/warehouses')).items.find((w: Json) => w.branchId === b2.id) ?? (await made(post(o.token, '/warehouses', { name: 'W2', code: 'W2', branchId: b2.id })));
  const at = async (branchIds: string[], ...roles: string[]) => {
    const email = `u${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: roles.join(' '), email, password: PASSWORD, roleIds: await Promise.all(roles.map((r) => roleId(o.token, r))), branchAccess: { all: false, branchIds } }));
    return login(email);
  };
  const p = await product(o.token, { name: 'Lamp', salePriceMinor: 100_000, purchasePriceMinor: 61_234, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 50_000, unitCostMinor: 61_234 }]);
  await openingStock(o.token, w2.id, [{ productId: p.id, qtyMilli: 7_000, unitCostMinor: 61_234 }]);
  const s = await made(post(o.token, '/suppliers', { name: 'Lights' }));
  const buy = (t: string, branchId: string, x: object = {}, key?: string) => post(t, '/purchases', { supplierId: s.id, branchId, lines: [{ productId: p.id, qtyMilli: 1_000, unitPriceMinor: 61_234 }], ...x }, key);
  return { ...o, b2: b2.id as string, w2: w2.id as string, at, p, supplierId: s.id as string, buy };
}

describe('costs', () => {
  it('are not sent to people who neither price nor buy', async () => {
    const o = await shop();
    const cashier = await o.at([o.branchId], 'cashier');
    const paths = ['/products', `/products/${o.p.id}`, `/products/lookup?code=${o.p.sku}`];
    for (const p of paths) expect(JSON.stringify(await read(cashier, p)), p).not.toMatch(/purchasePrice|avgCost|61234/);
    const bill = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: o.p.id, qtyMilli: 1_000 }], payments: [{ method: 'upi', amountMinor: 100_000 }] }));
    for (const p of ['/sales', `/sales/${bill.id}`]) expect(JSON.stringify(await read(cashier, p)), p).not.toMatch(/costMinor|61234/);
    const looks = await made(post(o.token, '/roles', { name: 'Stock viewer', permissions: ['inventory.stock.view'] }));
    const email = 'viewer@example.test';
    await made(post(o.token, '/users', { name: 'Viewer', email, password: PASSWORD, roleIds: [looks.id], branchAccess: { all: true, branchIds: [] } }));
    const viewer = await login(email);
    for (const p of ['/stock', '/stock/movements', `/stock/serials?productId=${o.p.id}`]) expect(JSON.stringify(await read(viewer, p)), p).not.toMatch(/avgCost|costMinor|valueMinor|61234/i);
    for (const role of ['purchase_manager', 'store_manager']) expect((await read(await o.at([o.branchId], role), `/products/${o.p.id}`)).product.purchasePriceMinor, role).toBe(61_234);
  });
});

describe('a person limited to one branch', () => {
  it('sees the stock of that branch only', async () => {
    const o = await shop();
    const t = await o.at([o.b2], 'cashier');
    expect((await read(t, '/products')).items[0].stockMilli).toBe(7_000);
    expect((await read(t, `/products?warehouseId=${o.warehouseId}`)).items[0].stockMilli).toBe(0);
    expect((await read(t, `/products/${o.p.id}`)).stock.map((x: Json) => [x.warehouseId, x.qtyMilli])).toEqual([[o.w2, 7_000]]);
    expect((await read(o.token, '/products')).items[0].stockMilli).toBe(57_000);
  });

  it('sees the orders and receipts of that branch only under a supplier', async () => {
    const o = await shop();
    await made(o.buy(o.token, o.branchId));
    const mine = await made(o.buy(o.token, o.b2));
    const d = await read(await o.at([o.b2], 'purchase_manager'), `/suppliers/${o.supplierId}`);
    expect(d.receipts.map((r: Json) => r.id)).toEqual([mine.id]);
    expect((await read(o.token, `/suppliers/${o.supplierId}`)).receipts).toHaveLength(2);
  });
});

describe('receiving goods', () => {
  it('pays the supplier only for someone who may pay suppliers', async () => {
    const o = await shop();
    const t = await o.at([o.branchId], 'warehouse_manager');
    const r = await o.buy(t, o.branchId, { paid: { method: 'bank', amountMinor: 1_000 } });
    expect([r.status, r.body.error?.details?.permission]).toEqual([403, 'purchasing.payment.create']);
    await made(o.buy(t, o.branchId, { supplierInvoiceNo: 'FIRST' }));
    await made(o.buy(await o.at([o.branchId], 'purchase_manager'), o.branchId, { supplierInvoiceNo: 'SECOND', paid: { method: 'bank', amountMinor: 1_000 } }));
  });

  it('is recorded once however often it is sent, also in the history', async () => {
    const o = await shop();
    const key = randomUUID();
    const all = await Promise.all([1, 2, 3].map(() => made(o.buy(o.token, o.branchId, {}, key))));
    expect(new Set(all.map((r) => r.id)).size).toBe(1);
    expect((await read(o.token, '/products')).items[0].stockMilli).toBe(58_000);
    const log = await read(o.token, '/audit-logs?limit=100');
    expect(log.items.filter((a: Json) => a.action === 'purchase.received')).toHaveLength(1);
  });

  it('refuses a date that is not a date', async () => {
    const o = await shop();
    expect((await o.buy(o.token, o.branchId, { supplierInvoiceDate: '31/12/26' })).status).toBe(422);
    expect((await o.buy(o.token, o.branchId, { lines: [{ productId: o.p.id, qtyMilli: 1_000, unitPriceMinor: 1, batchNo: 'A', expiryDate: '2026-13-45' }] })).status).toBe(422);
  });
});

describe('adding items', () => {
  it('adds an item once when the reply was lost and it is sent again', async () => {
    const o = await shop();
    const key = randomUUID();
    const send = () => made(post(o.token, '/products', { name: 'Vase', salePriceMinor: 5_000 }, key));
    const all = await Promise.all([send(), send()]);
    expect(all[0].id).toBe(all[1].id);
    expect((await read(o.token, '/products?q=Vase')).total).toBe(1);
    expect(all[0]).not.toHaveProperty('idempotencyKey');
  });

  it('reads one label the same on every phone: 12 digits, or 13 with a zero in front', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Soap', barcode: '036000291452' });
    expect((await read(o.token, '/products/lookup?code=0036000291452')).product.id).toBe(p.id);
    expect((await post(o.token, '/products', { name: 'Soap again', barcode: '0036000291452' })).status).toBe(422);
  });

  it('makes variants of the main item only', async () => {
    const o = await shop();
    const { items } = await made(post(o.token, `/products/${o.p.id}/variants`, { attributes: { Size: ['S', 'M'] } }));
    expect((await post(o.token, `/products/${items[0].id}/variants`, { attributes: { Colour: ['Red'] } })).status).toBe(422);
    expect((await read(o.token, `/products/${o.p.id}`)).variants).toHaveLength(2);
  });
});

describe('editing items', () => {
  it('clears an optional detail when it is sent empty, and leaves the others alone', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Clock', brand: 'Ajanta', description: 'Round', barcode: '96385074', hsn: '9105' });
    const r = await api().patch(`${V}/products/${p.id}`).set(auth(o.token)).send({ brand: '', barcode: '' });
    expect(r.body).toMatchObject({ brand: null, barcode: null, description: 'Round', hsn: '9105' });
    expect((await api().patch(`${V}/products/${p.id}`).set(auth(o.token)).send({ hsn: '' })).body.hsn).toBeNull();
  });
});

describe('packs and medicines', () => {
  it('saves a pack without a barcode again, and can take the barcode off', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Soap' });
    const pack = (await made(api().post(`${V}/products/${p.id}/packs`).set(auth(o.token)).send({ name: 'Case', sizeMilli: 12_000, barcode: 'CASE-1' })));
    const change = (b: object) => api().patch(`${V}/products/${p.id}/packs/${pack.id}`).set(auth(o.token)).send(b);
    expect((await change({ name: 'Box', barcode: '' })).body).toMatchObject({ name: 'Box', barcode: null });
    expect((await change({ name: 'Carton', barcode: '' })).status).toBe(200);
    // What the website used to send.
    expect((await change({ barcode: null })).status).toBe(422);
  });
  it('finds medicines among the items that can be bought', async () => {
    const o = await shop();
    await product(o.token, { name: 'Paracetamol', kind: 'medicine', tracking: 'batch' });
    const r = await api().get(`${V}/products`).query({ kind: 'standard,finished_good,ingredient,raw_material,semi_finished,medicine' }).set(auth(o.token));
    expect(r.body.items.map((i: { name: string }) => i.name)).toContain('Paracetamol');
  });
});

describe('finding items', () => {
  it('filters by main category, brand and low stock, and sorts', async () => {
    const o = await shop();
    const main = await made(post(o.token, '/categories', { name: 'Home' }));
    const sub = await made(post(o.token, '/categories', { name: 'Clocks', parentId: main.id }));
    const a = await product(o.token, { name: 'Wall clock', categoryId: sub.id, brand: 'Ajanta', salePriceMinor: 50_000, reorderLevelMilli: 5_000 });
    const names = async (q: string, t = o.token) => (await read(t, `/products?${q}`)).items.map((x: Json) => x.name);
    expect(await names(`categoryId=${main.id}`)).toEqual(['Wall clock']);
    expect(await names('brand=ajanta')).toEqual(['Wall clock']);
    expect(await names('low=true')).toEqual(['Wall clock']);
    expect(await names('sort=price')).toEqual(['Wall clock', 'Lamp']);
    expect((await read(o.token, '/products/brands')).items).toEqual(['Ajanta']);
    await openingStock(o.token, o.warehouseId, [{ productId: a.id, qtyMilli: 20_000, unitCostMinor: 100 }]);
    expect(await names('low=true')).toEqual([]);
    // Plenty in the main shop, none in the second one.
    expect(await names('low=true', await o.at([o.b2], 'store_manager'))).toEqual(['Wall clock']);
  });

  it('says who has a barcode, whether it looks right, and that no lookup service is connected', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Soap', barcode: '036000291452' });
    const check = (code: string, more = '') => read(o.token, `/products/barcode-check?code=${code}${more}`);
    expect(await check('0036000291452')).toMatchObject({ problem: null, usedBy: { id: p.id, name: 'Soap' }, available: false, suggestion: null });
    expect((await check('036000291452', `&productId=${p.id}`)).usedBy).toBeNull();
    expect((await check('4006381333932')).problem).toMatch(/last digit/);
    expect((await check('SHOP-1')).problem).toBeNull();
    const cashier = await o.at([o.branchId], 'cashier');
    expect((await api().get(`${V}/products/barcode-check?code=1`).set(auth(cashier))).status).toBe(403);
  });

  it('offers what a connected service knows, and carries on when it fails', async () => {
    const { useBarcodeProvider } = await import('../src/modules/catalog/barcode-provider');
    const o = await shop();
    useBarcodeProvider({ name: 'Test', find: async (c) => { if (c === '4006381333931') return { name: 'Pen', brand: 'Stabilo' }; throw new Error('down'); } });
    try {
      expect(await read(o.token, '/products/barcode-check?code=4006381333931')).toMatchObject({ available: true, suggestion: { name: 'Pen', source: 'Test' } });
      expect(await read(o.token, '/products/barcode-check?code=96385074')).toMatchObject({ available: true, suggestion: null });
      expect((await read(o.token, '/products?q=Pen')).total).toBe(0);
    } finally {
      useBarcodeProvider(null);
    }
  });
});

describe('files', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const put = (t: string, id: string, body = PNG, type = 'image/png', name = 'a.png') => api().put(`${V}/products/${id}/photo`).set({ ...auth(t), 'content-type': type, 'x-file-name': name }).send(body);
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'gdf-photo-'));
    useStorage(new LocalDiskStorage(dir));
  });
  afterAll(async () => {
    useStorage(null);
    await rm(dir, { recursive: true, force: true });
  });

  it('shows an item photo through a signed link that ends with the photo', async () => {
    const o = await shop();
    const first = (await made(put(o.token, o.p.id))).imageUrl as string;
    const got = await api().get(first);
    expect([got.status, got.headers['content-type'], got.body.length]).toEqual([200, 'image/png', PNG.length]);
    const row = (await read(o.token, '/products')).items[0];
    expect(row.imageUrl).toBe(first);
    expect(JSON.stringify(row)).not.toMatch(/imageKey|imageMime/);
    expect((await api().get(first.slice(0, -2) + 'xx')).status).toBe(404);
    const second = (await made(put(o.token, o.p.id))).imageUrl as string;
    expect((await api().get(first)).status).toBe(404);
    expect((await api().delete(`${V}/products/${o.p.id}/photo`).set(auth(o.token))).status).toBe(204);
    expect((await api().get(second)).status).toBe(404);
    // Variants start without the main item's photo, and nothing is left behind on disk.
    expect((await readdir(dir, { recursive: true })).filter((f) => /[a-f0-9]{32}$/.test(f))).toEqual([]);
  });

  it('refuses other files, people who may not edit, and other businesses', async () => {
    const o = await shop();
    expect((await put(o.token, o.p.id, Buffer.from('%PDF-1.4'), 'application/pdf', 'a.pdf')).status).toBe(422);
    expect((await put(o.token, o.p.id, Buffer.from('<svg/>'), 'image/png', 'a.png')).status).toBe(422);
    expect((await put(await o.at([o.branchId], 'cashier'), o.p.id)).status).toBe(403);
    expect((await put((await businessOrg()).token, o.p.id)).status).toBe(404);
  });

  it("keeps the supplier's bill with the receipt, for people of that branch", async () => {
    const o = await shop();
    const rc = await made(o.buy(o.token, o.branchId));
    const attach = (t: string) => api().post(`${V}/documents?entityType=purchase_receipt&entityId=${rc.id}`).set({ ...auth(t), 'content-type': 'image/png', 'x-file-name': 'bill.png' }).send(PNG);
    expect(await made(attach(await o.at([o.branchId], 'purchase_manager')))).toMatchObject({ entityLabel: rc.number });
    expect((await attach(await o.at([o.b2], 'purchase_manager'))).status).toBe(404);
    expect((await read(o.token, `/documents?entityType=purchase_receipt&entityId=${rc.id}`)).total).toBe(1);
  });
});

describe('what was posted stays', () => {
  it('does not change an old bill, receipt or stock movement when the item is edited', async () => {
    const o = await shop();
    const rc = await made(o.buy(o.token, o.branchId));
    const bill = await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: o.p.id, qtyMilli: 1_000 }], payments: [{ method: 'upi', amountMinor: 100_000 }] }));
    const all = async () => [await read(o.token, `/sales/${bill.id}`), await read(o.token, `/purchases/${rc.id}`), (await read(o.token, `/stock/movements?productId=${o.p.id}`)).items.map((m: Json) => [m.id, m.qtyMilli, m.unitCostMinor])];
    const before = await all();
    const r = await api().patch(`${V}/products/${o.p.id}`).set(auth(o.token)).send({ name: 'Lamp, new', salePriceMinor: 120_000, taxRate: 1_800, hsn: '9405' });
    expect(r.status).toBe(200);
    expect(await all()).toEqual(before);
  });
});
