/** Nothing is sold above its declared MRP, whichever way the bill is made. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, openTill, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Org = Awaited<ReturnType<typeof businessOrg>>;
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}, h: Record<string, string> = {}) => api().post(V + p).set(auth(t)).set(h).send(b);
const patch = (t: string, p: string, b: object) => api().patch(V + p).set(auth(t)).send(b);
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const inTenant = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const refused = async (r: ReturnType<typeof post>) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBe(422); expect(x.body.error.message).toContain('MRP'); return x.body.error; };
const cash = (amountMinor: number) => [{ method: 'cash', amountMinor }];

async function shop() {
  const o = await businessOrg();
  const oil = await product(o.token, { name: 'Oil 1 L', salePriceMinor: 18_000, mrpMinor: 20_000, taxRate: 500 });
  await openingStock(o.token, o.warehouseId, [{ productId: oil.id, qtyMilli: 100_000, unitCostMinor: 15_000 }]);
  const customer = await made(post(o.token, '/customers', { name: 'Devi', phone: '9842211003', creditLimitMinor: 10_000_000 }));
  return { ...o, oil, customerId: customer.id as string, line: { productId: oil.id, qtyMilli: 1_000, unitPriceMinor: 20_100 } };
}

describe('MRP', () => {
  it('limits the counter, its total, an exchange and a quotation, even for the owner', async () => {
    const o = await shop();
    const head = { branchId: o.branchId };
    const e = await refused(post(o.token, '/sales', { ...head, lines: [o.line], payments: cash(20_100) }));
    expect(e.details.fields['lines.0.unitPriceMinor']).toBeTruthy();
    const ok = await made(post(o.token, '/sales', { ...head, lines: [{ ...o.line, unitPriceMinor: 20_000 }], payments: cash(20_000) }));
    // A discount does not make a price above MRP acceptable.
    await refused(post(o.token, '/sales', { ...head, lines: [{ ...o.line, discountMinor: 200 }], payments: cash(19_900) }));
    await openTill(o.token, o.branchId);
    const swap = { returned: [{ index: 0, qtyMilli: 1_000 }], reason: 'Leaking', lines: [o.line], payments: cash(100) };
    await refused(post(o.token, `/sales/${ok.id}/exchange/preview`, { returned: swap.returned, lines: swap.lines }));
    await refused(post(o.token, `/sales/${ok.id}/exchange`, swap));
    const quote = { ...head, customerId: o.customerId, validUntil: '2099-12-31', lines: [o.line] };
    await refused(post(o.token, '/quotations/preview', quote));
    await refused(post(o.token, '/quotations', quote));
    const q = await made(post(o.token, '/quotations', { ...quote, lines: [{ ...o.line, unitPriceMinor: 19_500 }] }));
    // The MRP went down after quoting: the bill follows today's MRP.
    await made(patch(o.token, `/products/${o.oil.id}`, { salePriceMinor: 17_000, mrpMinor: 19_000 }) as never);
    for (const status of ['sent', 'accepted']) await made(post(o.token, `/quotations/${q.id}/status`, { status }));
    await refused(post(o.token, `/quotations/${q.id}/convert`, { preview: true }));
    await refused(post(o.token, `/quotations/${q.id}/convert`, { payments: cash(19_500) }));
    expect(await inTenant(o, () => db().salesInvoice.count())).toBe(1);
  });

  it('limits prices other parts of the product set themselves, such as a job card', async () => {
    const o = await shop();
    const j = await made(post(o.token, '/jobs', { branchId: o.branchId, customerId: o.customerId, asset: { kind: 'Mixer', brand: 'A', model: '1' }, complaint: 'Oil leak' }));
    const part = { productId: o.oil.id, qtyMilli: 1_000 };
    await refused(patch(o.token, `/jobs/${j.id}`, { parts: [{ ...part, unitPriceMinor: 25_000 }] }) as never);
    // A price agreed before the MRP came down stops at the bill.
    await made(patch(o.token, `/jobs/${j.id}`, { parts: [{ ...part, unitPriceMinor: 19_500 }] }) as never);
    await made(patch(o.token, `/products/${o.oil.id}`, { salePriceMinor: 17_000, mrpMinor: 19_000 }) as never);
    for (const status of ['in_progress', 'ready']) await made(post(o.token, `/jobs/${j.id}/status`, { status }));
    await refused(post(o.token, `/jobs/${j.id}/deliver`, { payments: cash(19_500) }));
  });

  it('compares the price with GST when prices are kept without it', async () => {
    const o = await businessOrg();
    const p = { name: 'Soap', taxRate: 1_800, priceIncludesTax: false, mrpMinor: 11_800 };
    await refused(post(o.token, '/products', { ...p, salePriceMinor: 10_001 }));
    const s = await product(o.token, { ...p, salePriceMinor: 10_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: s.id, qtyMilli: 5_000, unitCostMinor: 8_000 }]);
    await refused(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: s.id, qtyMilli: 1_000, unitPriceMinor: 11_000 }], payments: cash(13_000) }));
    expect((await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: s.id, qtyMilli: 1_000 }], payments: cash(11_800) }))).totalMinor).toBe(11_800);
  });

  it('uses the MRP on the batch when it carries its own', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Ghee', salePriceMinor: 50_000, mrpMinor: 55_000, tracking: 'batch' });
    const supplier = await made(post(o.token, '/suppliers', { name: 'Dairy' }));
    const lot = (batchNo: string, mrpMinor: number, expiryDate: string) => ({ productId: p.id, qtyMilli: 5_000, unitPriceMinor: 40_000, batchNo, mrpMinor, expiryDate });
    await made(post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, lines: [lot('OLD', 48_000, '2099-01-01')] }));
    expect((await api().get(`${V}/products/${p.id}`).set(auth(o.token))).body.product.mrpMinor).toBe(55_000);
    await refused(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1_000 }], payments: cash(50_000) }));
    await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1_000, unitPriceMinor: 48_000 }], payments: cash(48_000) }));
  });

  it('is checked when an item, a goods receipt or an import sets the price', async () => {
    const o = await shop();
    for (const extra of [{ salePriceMinor: 21_000 }, { wholesalePriceMinor: 21_000 }, { offer: { priceMinor: 21_000 } }, { mrpMinor: 17_000 }]) await refused(patch(o.token, `/products/${o.oil.id}`, extra) as never);
    const supplier = await made(post(o.token, '/suppliers', { name: 'Mill' }));
    const receipt = (x: object) => post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, lines: [{ productId: o.oil.id, qtyMilli: 1_000, unitPriceMinor: 15_000, ...x }] });
    await refused(receipt({ salePriceMinor: 20_500 }));
    await refused(receipt({ mrpMinor: 17_500 }));
    await made(receipt({ mrpMinor: 22_000, salePriceMinor: 21_000 }));
    const sheet = await made(post(o.token, '/products/import', { csv: 'Name,Price,MRP\nSalt,30,28\nSugar,45,50\n' }));
    expect(sheet.problems).toHaveLength(1);
    expect(sheet.problems[0].problem).toContain('MRP');
    const v = await made(post(o.token, '/products', { name: 'Shirt', salePriceMinor: 90_000, mrpMinor: 95_000 }));
    await refused(post(o.token, `/products/${v.id}/variants`, { attributes: { Size: ['M', 'XL'] }, priceDeltaMinor: { XL: 10_000 } }));
  });

  it('does not apply to services, dishes, or goods marked as not sold under one; the mark needs price rights and is recorded', async () => {
    const o = await shop();
    const p = await product(o.token, { name: 'Loose nuts', salePriceMinor: 90_000, mrpMinor: 50_000, mrpExempt: true });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 5_000, unitCostMinor: 40_000 }]);
    await made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1_000 }], payments: cash(90_000) }));
    await product(o.token, { name: 'Tea', kind: 'menu_item', salePriceMinor: 2_000, mrpMinor: 1_000 });
    await made(patch(o.token, `/products/${o.oil.id}`, { mrpExempt: true }) as never);
    const log = await inTenant(o, () => db().auditLog.findFirst({ where: { action: 'product.updated', entityId: o.oil.id } }));
    expect(log?.changes).toMatchObject({ mrpExempt: { from: false, to: true } });
    const role = await made(post(o.token, '/roles', { name: 'Editor', permissions: ['catalog.product.view', 'catalog.product.edit'] }));
    const email = `e-${randomUUID().slice(0, 6)}@example.test`;
    await made(post(o.token, '/users', { name: 'Ed', email, password: PASSWORD, roleIds: [role.id], branchAccess: { all: true, branchIds: [] } }));
    expect((await patch(await login(email), `/products/${p.id}`, { mrpExempt: false })).status).toBe(403);
  });

  it('items already above their MRP keep their record, are listed, and can be edited or corrected, but not sold', async () => {
    const o = await shop();
    await inTenant(o, () => db().product.updateMany({ where: { id: o.oil.id }, data: { salePriceMinor: 25_000 } }));
    const list = (await api().get(`${V}/products?aboveMrp=true`).set(auth(o.token))).body;
    expect(list.items.map((x: Json) => x.id)).toEqual([o.oil.id]);
    expect(list.total).toBe(1);
    await refused(post(o.token, '/sales/preview', { branchId: o.branchId, lines: [{ productId: o.oil.id, qtyMilli: 1_000 }] }));
    const cashier = `c-${randomUUID().slice(0, 6)}@example.test`;
    await made(post(o.token, '/users', { name: 'Cash', email: cashier, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } }));
    await refused(post(await login(cashier), '/sales', { branchId: o.branchId, lines: [{ productId: o.oil.id, qtyMilli: 1_000 }], payments: cash(25_000) }));
    await made(patch(o.token, `/products/${o.oil.id}`, { brand: 'Gold' }) as never);
    await made(patch(o.token, `/products/${o.oil.id}`, { salePriceMinor: 20_000 }) as never);
    expect((await api().get(`${V}/products?aboveMrp=true`).set(auth(o.token))).body.total).toBe(0);
  });
});
