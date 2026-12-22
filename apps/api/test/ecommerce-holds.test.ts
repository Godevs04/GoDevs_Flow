/**
 * Storefront stock holds at checkout (with expiry for unpaid online payments), the atomic per-customer
 * coupon limit, the ledger trail of prepaid orders (receipt on payment, refund on cancellation) and
 * serial-tracked items sold online (serial chosen at packing).
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { releaseExpiredHolds } from '../src/modules/ecommerce/ecommerce.service';
import { api, auth, businessOrg, openingStock, product, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const A = (o: { token: string }) => auth(o.token);
const tb = async (o: Org) => (await api().get('/api/v1/financials/trial-balance').set(A(o))).body.totals.balanced as boolean;
const customer = { name: 'Lakshmi Raman', phone: '9840011223' };
const address = { line1: '14, North Mada Street', city: 'Chennai', stateCode: '33', postalCode: '600004' };

async function shop(opts: { stock?: number; online?: boolean } = {}) {
  const o = await businessOrg();
  const saree = await product(o.token, { name: 'Silk saree', salePriceMinor: 1_200_000, taxRate: 500, hsn: '50072090' });
  await openingStock(o.token, o.warehouseId, [{ productId: saree.id, qtyMilli: (opts.stock ?? 3) * 1000, unitCostMinor: 800_000 }]);
  const slug = `holds-${randomUUID().slice(0, 8)}`;
  const sf = await api().put('/api/v1/storefront').set(A(o)).send({ slug, enabled: true, displayName: 'Shop', branchId: o.branchId, warehouseId: o.warehouseId, codEnabled: true, codMaxMinor: 0, onlinePayEnabled: opts.online ?? true, shippingFeeMinor: 0, freeShippingAboveMinor: 0 });
  expect(sf.status).toBe(200);
  const l = await api().put(`/api/v1/online-listings/${saree.id}`).set(A(o)).send({ published: true, title: 'Silk saree' });
  expect(l.status).toBe(200);
  return { o, slug, saree, key: l.body.variants[0].key as string, publicId: l.body.publicId as string };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const place = (s: Shop, body: Record<string, unknown> = {}) => api().post(`/api/v1/store/${s.slug}/orders`).send({ checkoutKey: randomUUID(), items: [{ key: s.key, qty: 1 }], customer, address, paymentMethod: 'cod', ...body });
const available = async (s: Shop) => (await api().get(`/api/v1/store/${s.slug}/products/${s.publicId}`)).body.variants[0].available as number;
const orderId = async (s: Shop, number: string) => (await api().get(`/api/v1/online-orders?q=${encodeURIComponent(number)}`).set(A(s.o))).body.items[0].id as string;
const balance = async (o: Org, id: string) => (await api().get(`/api/v1/customers/${id}`).set(A(o))).body.customer.balanceMinor as number;
const detail = async (s: Shop, id: string) => (await api().get(`/api/v1/online-orders/${id}`).set(A(s.o))).body;

describe('stock held at checkout', () => {
  it('holds stock for an unpaid online payment for 30 minutes, then the sweep releases it', async () => {
    const s = await shop({ stock: 2 });
    const p = await place(s, { paymentMethod: 'online' });
    expect(p.status).toBe(201);
    expect(await available(s)).toBe(1);
    const id = await orderId(s, p.body.number);
    const d = await detail(s, id);
    const expires = new Date(d.reservations[0].expiresAt).getTime();
    expect(expires).toBeGreaterThan(Date.now() + 29 * 60_000);
    expect(expires).toBeLessThan(Date.now() + 31 * 60_000);

    // not yet due: nothing released
    expect(await releaseExpiredHolds(new Date())).toBe(0);
    // 31 minutes later the sweep releases it (and only once)
    const later = new Date(Date.now() + 31 * 60_000);
    expect(await releaseExpiredHolds(later)).toBe(1);
    expect(await releaseExpiredHolds(later)).toBe(0);
    expect(await available(s)).toBe(2);
    const after = await detail(s, id);
    expect(after.order.reserved).toBe(false);
    expect(after.reservations[0].status).toBe('expired');
    expect(after.order.history.at(-1).note).toMatch(/not confirmed within 30 minutes/);
    // the order is still open: confirming takes a new hold
    expect((await api().post(`/api/v1/online-orders/${id}/confirm`).set(A(s.o))).status).toBe(200);
    expect(await available(s)).toBe(1);
    expect((await detail(s, id)).reservations.filter((r: { status: string }) => r.status === 'active')).toHaveLength(1);
  });

  it('a COD hold does not expire, and a confirmed payment makes an online hold lasting', async () => {
    const s = await shop({ stock: 3 });
    const cod = await place(s);
    const online = await place(s, { paymentMethod: 'online', customer: { ...customer, phone: '9840011224' } });
    const onlineId = await orderId(s, online.body.number);
    expect((await api().post(`/api/v1/online-orders/${onlineId}/payment`).set(A(s.o)).send({ method: 'upi', reference: 'UPI-77881' })).status).toBe(200);
    const later = new Date(Date.now() + 2 * 3_600_000);
    expect(await releaseExpiredHolds(later)).toBe(0);
    expect(await available(s)).toBe(1);
    expect((await detail(s, await orderId(s, cod.body.number))).reservations[0].status).toBe('active');
    expect((await detail(s, onlineId)).reservations[0].expiresAt).toBeNull();
  });
});

describe('per-customer coupon limit', () => {
  it('is atomic: simultaneous checkouts by one customer redeem a once-per-customer coupon once', async () => {
    const s = await shop({ stock: 10 });
    expect((await api().post('/api/v1/coupons').set(A(s.o)).send({ code: 'WELCOME', kind: 'flat', flatMinor: 50_000, perCustomerLimit: 1 })).status).toBe(201);
    const results = await Promise.all(Array.from({ length: 5 }, () => place(s, { couponCode: 'WELCOME' })));
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c !== 201).every((c) => c === 422)).toBe(true);
    // another customer can still use it
    expect((await place(s, { couponCode: 'WELCOME', customer: { ...customer, phone: '9840011299' } })).status).toBe(201);
    // cancelling the order gives the customer their redemption back
    const won = results.find((r) => r.status === 201)!;
    expect((await api().post(`/api/v1/online-orders/${await orderId(s, won.body.number)}/cancel`).set(A(s.o)).send({ reason: 'Customer changed mind' })).status).toBe(200);
    expect((await place(s, { couponCode: 'WELCOME' })).status).toBe(201);
    expect((await place(s, { couponCode: 'WELCOME' })).status).toBe(422);
  });
});

describe('prepaid order ledger trail', () => {
  it('posts a receipt when payment is confirmed and the refund when a cancelled order is refunded', async () => {
    const s = await shop();
    const p = await place(s, { paymentMethod: 'online' });
    const id = await orderId(s, p.body.number);
    const custId = (await detail(s, id)).order.customerId as string;
    const journals = async () => (await api().get('/api/v1/journals?limit=1').set(A(s.o))).body.total as number;
    const j0 = await journals();
    const paid = await api().post(`/api/v1/online-orders/${id}/payment`).set(A(s.o)).send({ method: 'upi', reference: 'UPI-445566' });
    expect(paid.status).toBe(200);
    expect(paid.body.payment.receiptNumber).toMatch(/^RCT/);
    expect(await journals()).toBe(j0 + 1);
    expect(await balance(s.o, custId)).toBe(-p.body.totalMinor);
    expect(await tb(s.o)).toBe(true);

    expect((await api().post(`/api/v1/online-orders/${id}/cancel`).set(A(s.o)).send({ reason: 'Out of delivery area' })).body.paymentStatus).toBe('refund_pending');
    const refund = await api().post(`/api/v1/online-orders/${id}/refund-payment`).set(A(s.o)).send({ method: 'upi', reference: 'RFND-1234' });
    expect(refund.status).toBe(200);
    expect(refund.body.paymentStatus).toBe('refunded');
    expect(refund.body.refund.journalId).toBeTruthy();
    expect(await journals()).toBe(j0 + 2);
    expect(await balance(s.o, custId)).toBe(0);
    expect(await tb(s.o)).toBe(true);
    expect((await api().post(`/api/v1/online-orders/${id}/refund-payment`).set(A(s.o)).send({ method: 'upi', reference: 'RFND-1234' })).status).toBe(409);
  });

  it('settles the invoice of a shipped prepaid order from the receipt (no double counting)', async () => {
    const s = await shop();
    const p = await place(s, { paymentMethod: 'online' });
    const id = await orderId(s, p.body.number);
    await api().post(`/api/v1/online-orders/${id}/payment`).set(A(s.o)).send({ method: 'bank', reference: 'NEFT-9988' });
    for (const step of ['confirm', 'pack']) expect((await api().post(`/api/v1/online-orders/${id}/${step}`).set(A(s.o))).status).toBe(200);
    const ship = await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'DTDC', awb: 'D99887766' });
    expect(ship.status).toBe(201);
    expect(ship.body.invoice.balanceMinor).toBe(0);
    const inv = (await api().get(`/api/v1/sales/${ship.body.invoice.id}`).set(A(s.o))).body.invoice;
    expect(inv.status).toBe('paid');
    expect(inv.paidMinor).toBe(inv.totalMinor);
    const custId = (await detail(s, id)).order.customerId as string;
    expect(await balance(s.o, custId)).toBe(0);
    expect(await tb(s.o)).toBe(true);
    // the RTO of a paid order asks for the refund method and leaves books balanced
    const rto = await api().post(`/api/v1/online-orders/${id}/rto`).set(A(s.o)).send({ reason: 'Address not found', refundMethod: 'card' });
    expect(rto.status).toBe(201);
    expect(await tb(s.o)).toBe(true);
  });
});

describe('serial-tracked items online', () => {
  it('sells a serial item online with the serial chosen at packing', async () => {
    const o = await businessOrg();
    const phone = await product(o.token, { name: 'Smartphone X1', salePriceMinor: 1_500_000, taxRate: 1800, tracking: 'serial', warrantyMonths: 12 });
    const sup = await api().post('/api/v1/suppliers').set(A(o)).send({ name: 'Mobile Distributors' });
    const grn = await api().post('/api/v1/purchases').set(A(o)).send({ supplierId: sup.body.id, branchId: o.branchId, lines: [{ productId: phone.id, qtyMilli: 2000, unitPriceMinor: 1_000_000, serialNos: ['IMEI-1001', 'IMEI-1002'] }] });
    expect(grn.status, JSON.stringify(grn.body)).toBe(201);
    const slug = `ser-${randomUUID().slice(0, 8)}`;
    await api().put('/api/v1/storefront').set(A(o)).send({ slug, enabled: true, displayName: 'Phones', branchId: o.branchId, warehouseId: o.warehouseId, codEnabled: true, codMaxMinor: 0, onlinePayEnabled: false, shippingFeeMinor: 0, freeShippingAboveMinor: 0 });
    const l = await api().put(`/api/v1/online-listings/${phone.id}`).set(A(o)).send({ published: true, title: 'Smartphone X1' });
    expect(l.status).toBe(200);
    const s = { o, slug, key: l.body.variants[0].key as string, publicId: l.body.publicId as string } as unknown as Shop;
    const p = await place(s);
    expect(p.status).toBe(201);
    const id = await orderId(s, p.body.number);
    expect((await api().post(`/api/v1/online-orders/${id}/confirm`).set(A(o))).status).toBe(200);
    expect((await detail(s, id)).serialChoices).toEqual({ 0: ['IMEI-1001', 'IMEI-1002'] });
    expect((await api().post(`/api/v1/online-orders/${id}/pack`).set(A(o)).send({})).status).toBe(422);
    expect((await api().post(`/api/v1/online-orders/${id}/pack`).set(A(o)).send({ serials: [{ index: 0, serialNos: ['IMEI-9999'] }] })).status).toBe(422);
    const packed = await api().post(`/api/v1/online-orders/${id}/pack`).set(A(o)).send({ serials: [{ index: 0, serialNos: ['IMEI-1002'] }] });
    expect(packed.status).toBe(200);
    expect(packed.body.lines[0].serialNos).toEqual(['IMEI-1002']);
    const ship = await api().post(`/api/v1/online-orders/${id}/ship`).set(A(o)).send({ courierName: 'Bluedart', awb: 'BD12345' });
    expect(ship.status).toBe(201);
    const inv = (await api().get(`/api/v1/sales/${ship.body.invoice.id}`).set(A(o))).body.invoice;
    expect(inv.lines[0].serialNos).toEqual(['IMEI-1002']);
    const serial = await api().get('/api/v1/serials/IMEI-1002').set(A(o));
    expect(JSON.stringify(serial.body)).toMatch(/sold/);
  });
});
