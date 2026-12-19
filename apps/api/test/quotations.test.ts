import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

const get = (t: string, p: string) => api().get(`/api/v1${p}`).set(auth(t));
const post = (t: string, p: string, b: unknown = {}, h: Record<string, string> = {}) => api().post(`/api/v1${p}`).set({ ...auth(t), ...h }).send(b as object);
const inDays = (n: number) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function setup() {
  const o = await businessOrg();
  const steel = await product(o.token, { name: 'SS kitchen sink 24x18', salePriceMinor: 590_000, taxRate: 1800, priceIncludesTax: false, hsn: '7324' });
  await openingStock(o.token, o.warehouseId, [{ productId: steel._id, qtyMilli: 50_000, unitCostMinor: 400_000 }]);
  const cust = await post(o.token, '/customers', { name: 'Mysuru Interiors', gstin: '29AABCM1234F1Z5', phone: '9845012345' });
  expect(cust.status).toBe(201);
  return { o, steel, customerId: cust.body._id as string };
}

describe('quotations', () => {
  it('prices like an invoice, moves nothing until converted, and converts exactly once', async () => {
    const { o, steel, customerId } = await setup();
    const journalsBefore = (await get(o.token, '/journals?limit=1')).body.total;
    const q = await post(o.token, '/quotations', { branchId: o.branchId, customerId, validUntil: inDays(15), lines: [{ productId: steel._id, qtyMilli: 10_000, discountRate: 500 }], terms: '50% advance, balance on delivery' });
    expect(q.status).toBe(201);
    expect(q.body.number).toMatch(/^QUO\//);
    expect(q.body.interState).toBe(true);
    expect(q.body.taxableMinor).toBe(5_605_000);
    expect(q.body.igstMinor).toBe(1_008_900);
    expect(q.body.cgstMinor).toBe(0);
    expect(q.body.totalMinor).toBe(6_613_900);
    expect((await get(o.token, `/products/${steel._id}`)).body.stock?.totalMilli ?? (await get(o.token, `/stock?limit=5`)).body.items.find((s: { _id: string }) => s._id === steel._id).qtyMilli).toBe(50_000);
    expect((await get(o.token, '/journals?limit=1')).body.total).toBe(journalsBefore);

    expect((await post(o.token, `/quotations/${q.body._id}/convert`, { payments: [] }, { 'idempotency-key': randomUUID() })).status).toBe(409);
    expect((await post(o.token, `/quotations/${q.body._id}/status`, { status: 'accepted' })).status).toBe(409);
    expect((await post(o.token, `/quotations/${q.body._id}/status`, { status: 'sent' })).status).toBe(200);
    expect((await post(o.token, `/quotations/${q.body._id}/status`, { status: 'accepted' })).status).toBe(200);
    expect((await api().put(`/api/v1/quotations/${q.body._id}`).set(auth(o.token)).send({ branchId: o.branchId, customerId, validUntil: inDays(10), lines: [{ productId: steel._id, qtyMilli: 1_000 }] })).status).toBe(409);

    const preview = await post(o.token, `/quotations/${q.body._id}/convert`, { preview: true });
    expect(preview.body.totalMinor).toBe(6_613_900);
    const key = randomUUID();
    const inv = await post(o.token, `/quotations/${q.body._id}/convert`, { payments: [{ method: 'bank', amountMinor: 3_000_000, reference: 'NEFT-ADV' }] }, { 'idempotency-key': key });
    expect(inv.status).toBe(201);
    expect(inv.body.totalMinor).toBe(6_613_900);
    expect(inv.body.igstMinor).toBe(1_008_900);
    expect(inv.body.balanceMinor).toBe(3_613_900);
    expect(inv.body.notes).toMatch(/Against quotation QUO\//);
    const again = await post(o.token, `/quotations/${q.body._id}/convert`, { payments: [{ method: 'bank', amountMinor: 3_000_000 }] }, { 'idempotency-key': key });
    expect(again.body._id).toBe(inv.body._id);
    expect((await post(o.token, `/quotations/${q.body._id}/convert`, { payments: [] }, { 'idempotency-key': randomUUID() })).status).toBe(409);

    const after = await get(o.token, `/quotations/${q.body._id}`);
    expect(after.body.status).toBe('converted');
    expect(after.body.convertedInvoiceNumber).toBe(inv.body.number);
    const stock = (await get(o.token, '/stock?limit=50')).body.items.find((s: { _id: string }) => s._id === steel._id);
    expect(stock.qtyMilli).toBe(40_000);
    expect((await get(o.token, '/financials/trial-balance')).body.totals.balanced).toBe(true);

    const print = await get(o.token, `/print/quotations/${q.body._id}`);
    expect(print.status).toBe(200);
    expect(print.body.invoice.kind).toBe('quotation');
    expect(print.body.template.settings.header.title).toBe('Quotation');
    expect(print.body.terms).toBe('50% advance, balance on delivery');
  });

  it('revises a sent quotation, refuses expired validity, keeps price authority, and isolates tenants', async () => {
    const { o, steel, customerId } = await setup();
    expect((await post(o.token, '/quotations', { branchId: o.branchId, customerId, validUntil: inDays(-1), lines: [{ productId: steel._id, qtyMilli: 1_000 }] })).status).toBe(422);
    const q = await post(o.token, '/quotations', { branchId: o.branchId, customerId, validUntil: inDays(7), lines: [{ productId: steel._id, qtyMilli: 2_000, unitPriceMinor: 550_000 }] });
    expect(q.status).toBe(201);
    await post(o.token, `/quotations/${q.body._id}/status`, { status: 'sent' });
    const rev = await api().put(`/api/v1/quotations/${q.body._id}`).set(auth(o.token)).send({ branchId: o.branchId, customerId, validUntil: inDays(10), lines: [{ productId: steel._id, qtyMilli: 3_000, unitPriceMinor: 550_000 }] });
    expect(rev.status).toBe(200);
    expect(rev.body.revision).toBe(2);
    expect(rev.body.status).toBe('draft');
    expect(rev.body.taxableMinor).toBe(1_650_000);
    expect((await post(o.token, `/quotations/${q.body._id}/status`, { status: 'declined' })).status).toBe(409);
    await post(o.token, `/quotations/${q.body._id}/status`, { status: 'sent' });
    expect((await post(o.token, `/quotations/${q.body._id}/status`, { status: 'declined' })).status).toBe(422);
    expect((await post(o.token, `/quotations/${q.body._id}/status`, { status: 'declined', reason: 'Bought locally' })).status).toBe(200);

    const email = `sx-${Date.now()}@example.test`;
    await post(o.token, '/users', { name: 'Sales exec', email, password: PASSWORD, roleIds: [await roleId(o.token, 'sales_executive')], branchAccess: { all: true, branchIds: [] } });
    const sx = await login(email);
    expect((await post(sx, '/quotations', { branchId: o.branchId, customerId, validUntil: inDays(7), lines: [{ productId: steel._id, qtyMilli: 1_000, unitPriceMinor: 100 }] })).status).toBe(403);
    expect((await post(sx, '/quotations', { branchId: o.branchId, customerId, validUntil: inDays(7), lines: [{ productId: steel._id, qtyMilli: 1_000 }] })).status).toBe(201);
    const cashierEmail = `cs-${Date.now()}@example.test`;
    await post(o.token, '/users', { name: 'Cashier', email: cashierEmail, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } });
    expect((await get(await login(cashierEmail), '/quotations')).status).toBe(403);

    const list = await get(o.token, '/quotations');
    expect(list.body.total).toBe(2);
    expect(list.body.counts.declined.n).toBe(1);
    const other = await businessOrg();
    expect((await get(other.token, `/quotations/${q.body._id}`)).status).toBe(404);
    expect((await get(other.token, '/quotations')).body.total).toBe(0);
  });
});
