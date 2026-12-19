import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const A = (o: { token: string }) => auth(o.token);
const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;
const onHand = async (o: Org, productId: string, warehouseId: string) => {
  const p = await api().get(`/api/v1/products/${productId}`).set(A(o));
  return p.body.stock.filter((s: { warehouseId: string }) => s.warehouseId === warehouseId).reduce((a: number, s: { qtyMilli: number }) => a + s.qtyMilli, 0) as number;
};

let slugSeq = 0;
/** An organisation with an online warehouse, a saree (5% GST) and a kurti with size variants, all published. */
async function shop(opts: { stock?: number; shippingFeeMinor?: number; freeShippingAboveMinor?: number; online?: boolean } = {}) {
  const o = await businessOrg();
  const wh = await api().post('/api/v1/warehouses').set(A(o)).send({ name: 'Online fulfilment', code: `ONL${++slugSeq}`, branchId: o.branchId, type: 'warehouse' });
  expect(wh.status).toBe(201);
  const onlineWh = wh.body._id as string;
  const saree = await product(o.token, { name: 'Kanchipuram silk saree', salePriceMinor: 1_200_000, mrpMinor: 1_350_000, taxRate: 500, hsn: '50072090', purchasePriceMinor: 800_000 });
  const kurti = await product(o.token, { name: 'Handloom cotton kurti', salePriceMinor: 149_900, taxRate: 500, hsn: '62114290' });
  const v = await api().post(`/api/v1/products/${kurti._id}/variants`).set(A(o)).send({ attributes: { Size: ['M', 'L'] } });
  expect(v.status).toBe(201);
  const [kM, kL] = v.body.items as { _id: string }[];
  await openingStock(o.token, onlineWh, [{ productId: saree._id, qtyMilli: (opts.stock ?? 5) * 1000, unitCostMinor: 800_000 }, { productId: kM!._id, qtyMilli: 4000, unitCostMinor: 70_000 }, { productId: kL!._id, qtyMilli: 4000, unitCostMinor: 70_000 }]);
  const slug = `kanchi-${slugSeq}-${randomUUID().slice(0, 4)}`;
  const sf = await api().put('/api/v1/storefront').set(A(o)).send({
    slug, enabled: true, displayName: 'Kanchi Nool', branchId: o.branchId, warehouseId: onlineWh, codEnabled: true, codMaxMinor: 0, onlinePayEnabled: opts.online ?? false,
    shippingFeeMinor: opts.shippingFeeMinor ?? 0, freeShippingAboveMinor: opts.freeShippingAboveMinor ?? 0,
  });
  expect(sf.status).toBe(200);
  const l1 = await api().put(`/api/v1/online-listings/${saree._id}`).set(A(o)).send({ published: true, title: 'Temple border Kanchipuram silk', description: 'Pure mulberry silk', images: ['https://cdn.example.test/saree.jpg'] });
  expect(l1.status).toBe(200);
  const l2 = await api().put(`/api/v1/online-listings/${kurti._id}`).set(A(o)).send({ published: true, title: 'Handloom kurti' });
  expect(l2.status).toBe(200);
  const sareeKey = l1.body.variants[0].key as string;
  const kurtiKeys = Object.fromEntries((l2.body.variants as { key: string; label: string }[]).map((x) => [x.label, x.key]));
  return { o, onlineWh, slug, saree, kM: kM!, kL: kL!, sareeKey, kurtiKeys, sareeListing: l1.body.publicId as string };
}

const customer = { name: 'Lakshmi Raman', phone: '9840011223', email: 'lakshmi@example.test' };
const tnAddress = { line1: '14, North Mada Street', city: 'Chennai', stateCode: '33', postalCode: '600004' };
const place = (slug: string, body: Record<string, unknown>) => api().post(`/api/v1/store/${slug}/orders`).send({ checkoutKey: randomUUID(), customer, address: tnAddress, paymentMethod: 'cod', ...body });

describe('e-commerce storefront and fulfilment', () => {
  it('runs a COD order end to end: server pricing, reservation, invoice at dispatch, COD receipt, return', async () => {
    const s = await shop({ shippingFeeMinor: 9_900, freeShippingAboveMinor: 2_000_000 });
    const c = await api().post('/api/v1/coupons').set(A(s.o)).send({ code: 'pongal10', kind: 'percent', rate: 1000, maxDiscountMinor: 200_000, usageLimit: 50 });
    expect(c.status).toBe(201);
    expect(c.body.code).toBe('PONGAL10');

    const info = await api().get(`/api/v1/store/${s.slug}`);
    expect(info.status).toBe(200);
    expect(info.body.name).toBe('Kanchi Nool');
    const list = await api().get(`/api/v1/store/${s.slug}/products`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(2);
    const saree = list.body.items.find((i: { title: string }) => i.title.startsWith('Temple'));
    expect(saree.variants[0]).toMatchObject({ priceMinor: 1_200_000, mrpMinor: 1_350_000, available: 5 });
    // no internal fields leak
    const raw = JSON.stringify(list.body);
    expect(raw).not.toContain(s.saree._id);
    expect(raw).not.toMatch(/organizationId|avgCost|purchasePrice|costMinor|warehouseId/);

    // the client cannot send prices
    const forged = await api().post(`/api/v1/store/${s.slug}/cart/quote`).send({ items: [{ key: s.sareeKey, qty: 1, unitPriceMinor: 100 }] });
    expect(forged.status).toBe(422);
    const quote = await api().post(`/api/v1/store/${s.slug}/cart/quote`).send({ items: [{ key: s.sareeKey, qty: 1 }, { key: s.kurtiKeys.M, qty: 2 }], couponCode: 'pongal10', stateCode: '33' });
    expect(quote.status).toBe(200);
    // goods 12,000 + 2 × 1,499 = 14,998; 10% = 1,499.80 → ₹1,499.80; shipping ₹99 (below free threshold)
    expect(quote.body.goodsMinor).toBe(1_499_800);
    expect(quote.body.discountMinor).toBe(149_980);
    expect(quote.body.shippingMinor).toBe(9_900);
    expect(quote.body.totalMinor).toBe(Math.round((1_499_800 - 149_980 + 9_900) / 100) * 100);

    const checkoutKey = randomUUID();
    const body = { checkoutKey, items: [{ key: s.sareeKey, qty: 1 }, { key: s.kurtiKeys.M, qty: 2 }], couponCode: 'PONGAL10', customer, address: tnAddress, paymentMethod: 'cod' };
    const placed = await api().post(`/api/v1/store/${s.slug}/orders`).send(body);
    expect(placed.status).toBe(201);
    expect(placed.body.totalMinor).toBe(quote.body.totalMinor);
    expect(placed.body.paymentStatus).toBe('cod_pending');
    expect(placed.body.token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    // checkout retry with the same key does not create a second order
    const replay = await api().post(`/api/v1/store/${s.slug}/orders`).send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.number).toBe(placed.body.number);
    const status = await api().get(`/api/v1/store/${s.slug}/orders/${placed.body.token}`);
    expect(status.body).toMatchObject({ number: placed.body.number, status: 'new', paymentMethod: 'cod' });
    expect(JSON.stringify(status.body)).not.toMatch(/customerId|_id|phone/);

    const orders = await api().get('/api/v1/online-orders').set(A(s.o));
    expect(orders.body.items).toHaveLength(1);
    const id = orders.body.items[0]._id as string;
    expect((await api().get('/api/v1/coupons').set(A(s.o))).body.items[0].usedCount).toBe(1);

    // invalid transitions are refused
    expect((await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'DTDC', awb: 'D1234567' })).status).toBe(409);
    expect((await api().post(`/api/v1/online-orders/${id}/pack`).set(A(s.o))).status).toBe(409);

    const before = await onHand(s.o, s.saree._id, s.onlineWh);
    expect((await api().post(`/api/v1/online-orders/${id}/confirm`).set(A(s.o))).status).toBe(200);
    // reserved: storefront shows 4 left, on hand unchanged
    const after = (await api().get(`/api/v1/store/${s.slug}/products/${s.sareeListing}`)).body;
    expect(after.variants[0].available).toBe(4);
    expect(await onHand(s.o, s.saree._id, s.onlineWh)).toBe(before);
    const cat = await api().get('/api/v1/online-listings').set(A(s.o));
    const sareeRow = cat.body.items.find((r: { product: { _id: string } }) => r.product._id === s.saree._id);
    expect(sareeRow.variants[0]).toMatchObject({ onHandMilli: 5000, reservedMilli: 1000, availableMilli: 4000 });

    expect((await api().post(`/api/v1/online-orders/${id}/pack`).set(A(s.o))).status).toBe(200);
    const shipped = await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'India Post', awb: 'EK123456789IN' });
    expect(shipped.status).toBe(201);
    expect(shipped.body.invoice.totalMinor).toBe(placed.body.totalMinor);
    expect(shipped.body.invoice.balanceMinor).toBe(placed.body.totalMinor);
    // stock deducted exactly once; reservation consumed
    expect(await onHand(s.o, s.saree._id, s.onlineWh)).toBe(before - 1000);
    const cat2 = await api().get('/api/v1/online-listings').set(A(s.o));
    expect(cat2.body.items.find((r: { product: { _id: string } }) => r.product._id === s.saree._id).variants[0]).toMatchObject({ onHandMilli: 4000, reservedMilli: 0, availableMilli: 4000 });
    const inv = await api().get(`/api/v1/sales/${shipped.body.invoice._id}`).set(A(s.o));
    expect(inv.body.invoice.lines.map((l: { name: string }) => l.name)).toContain('Shipping & handling');
    expect(inv.body.invoice.cgstMinor).toBeGreaterThan(0);
    expect(inv.body.invoice.igstMinor).toBe(0);
    // shipping twice is refused
    expect((await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'India Post', awb: 'EK123456789IN' })).status).toBe(409);

    const delivered = await api().post(`/api/v1/online-orders/${id}/deliver`).set(A(s.o)).send({ codMethod: 'bank', reference: 'IPPB-REMIT-88' });
    expect(delivered.status).toBe(200);
    expect(delivered.body.receipt.amountMinor).toBe(placed.body.totalMinor);
    expect(delivered.body.order.paymentStatus).toBe('cod_collected');
    const inv2 = await api().get(`/api/v1/sales/${shipped.body.invoice._id}`).set(A(s.o));
    expect(inv2.body.invoice.balanceMinor).toBe(0);

    const ret = await api().post(`/api/v1/online-orders/${id}/return`).set(A(s.o)).set('idempotency-key', 'ret-1').send({ lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'upi', reason: 'Colour different from photo' });
    expect(ret.status).toBe(201);
    expect(ret.body.order.status).toBe('delivered');
    expect(ret.body.order.creditNotes).toHaveLength(1);
    expect(await onHand(s.o, s.saree._id, s.onlineWh)).toBe(before);
    expect(await tb(s.o.token)).toBe(true);
  });

  it('never oversells: a second confirmation for the last unit is refused until the first is cancelled', async () => {
    const s = await shop({ stock: 1 });
    const a = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }] });
    const b = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }], customer: { ...customer, phone: '9840011224' } });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const orders = (await api().get('/api/v1/online-orders').set(A(s.o))).body.items as { _id: string; number: string }[];
    const ida = orders.find((x) => x.number === a.body.number)!._id;
    const idb = orders.find((x) => x.number === b.body.number)!._id;
    const [r1, r2] = await Promise.all([api().post(`/api/v1/online-orders/${ida}/confirm`).set(A(s.o)), api().post(`/api/v1/online-orders/${idb}/confirm`).set(A(s.o))]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const loser = r1.status === 409 ? ida : idb;
    const winner = loser === ida ? idb : ida;
    expect((r1.status === 409 ? r1 : r2).body.error.code).toBe('INSUFFICIENT_STOCK');
    // storefront now shows it sold out and refuses a new order
    expect((await api().get(`/api/v1/store/${s.slug}/products/${s.sareeListing}`)).body.inStock).toBe(false);
    const c = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }] });
    expect(c.status).toBe(409);
    // cancel releases the hold
    expect((await api().post(`/api/v1/online-orders/${winner}/cancel`).set(A(s.o)).send({ reason: 'Customer cancelled on phone' })).status).toBe(200);
    expect((await api().post(`/api/v1/online-orders/${winner}/confirm`).set(A(s.o))).status).toBe(409);
    const again = await api().post(`/api/v1/online-orders/${loser}/confirm`).set(A(s.o));
    expect(again.body).toMatchObject({ status: 'confirmed' });
  });

  it('keeps online payments pending until staff confirm them; RTO credits everything and restocks', async () => {
    const s = await shop({ online: true });
    const forged = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }], paymentMethod: 'online', paymentStatus: 'paid' });
    expect(forged.status).toBe(422);
    const o = await place(s.slug, { items: [{ key: s.sareeKey, qty: 2 }], paymentMethod: 'online', address: { ...tnAddress, stateCode: '29', city: 'Bengaluru', postalCode: '560001' } });
    expect(o.status).toBe(201);
    expect(o.body.paymentStatus).toBe('pending');
    expect(o.body.paymentInstructions).toContain(o.body.number);
    const id = (await api().get('/api/v1/online-orders').set(A(s.o))).body.items[0]._id as string;
    await api().post(`/api/v1/online-orders/${id}/confirm`).set(A(s.o));
    await api().post(`/api/v1/online-orders/${id}/pack`).set(A(s.o));
    const blocked = await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'Delhivery', awb: 'DLV99001' });
    expect(blocked.status).toBe(409);
    const paid = await api().post(`/api/v1/online-orders/${id}/payment`).set(A(s.o)).send({ method: 'upi', reference: 'UTR412233445566' });
    expect(paid.status).toBe(200);
    expect(paid.body.paymentStatus).toBe('paid');
    const shipped = await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'Delhivery', awb: 'DLV99001' });
    expect(shipped.status).toBe(201);
    expect(shipped.body.invoice.balanceMinor).toBe(0);
    const inv = await api().get(`/api/v1/sales/${shipped.body.invoice._id}`).set(A(s.o));
    expect(inv.body.invoice.igstMinor).toBeGreaterThan(0); // Karnataka delivery from Tamil Nadu
    expect(await onHand(s.o, s.saree._id, s.onlineWh)).toBe(3000);
    const noMethod = await api().post(`/api/v1/online-orders/${id}/rto`).set(A(s.o)).send({ reason: 'Address not found' });
    expect(noMethod.status).toBe(422);
    const rto = await api().post(`/api/v1/online-orders/${id}/rto`).set(A(s.o)).send({ reason: 'Address not found', refundMethod: 'upi' });
    expect(rto.status).toBe(201);
    expect(rto.body.order).toMatchObject({ status: 'rto', paymentStatus: 'refunded' });
    expect(rto.body.creditNote.totalMinor).toBe(shipped.body.invoice.totalMinor);
    expect(await onHand(s.o, s.saree._id, s.onlineWh)).toBe(5000);
    expect(await tb(s.o.token)).toBe(true);
  });

  it('applies coupons only within validity and usage limits', async () => {
    const s = await shop();
    await api().post('/api/v1/coupons').set(A(s.o)).send({ code: 'ONCE', kind: 'flat', flatMinor: 50_000, usageLimit: 1 });
    await api().post('/api/v1/coupons').set(A(s.o)).send({ code: 'OLD', kind: 'flat', flatMinor: 50_000, validFrom: '2020-01-01', validTo: '2020-12-31' });
    await api().post('/api/v1/coupons').set(A(s.o)).send({ code: 'BIG', kind: 'percent', rate: 500, minOrderMinor: 5_000_000 });
    const expired = await api().post(`/api/v1/store/${s.slug}/cart/quote`).send({ items: [{ key: s.sareeKey, qty: 1 }], couponCode: 'OLD' });
    expect(expired.body).toMatchObject({ discountMinor: 0, couponError: 'This coupon has expired' });
    const small = await api().post(`/api/v1/store/${s.slug}/cart/quote`).send({ items: [{ key: s.sareeKey, qty: 1 }], couponCode: 'BIG' });
    expect(small.body.discountMinor).toBe(0);
    expect(small.body.couponError).toMatch(/or more/);
    const first = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }], couponCode: 'ONCE' });
    expect(first.status).toBe(201);
    expect(first.body.totalMinor).toBe(1_200_000 - 50_000);
    const second = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }], couponCode: 'ONCE', customer: { ...customer, phone: '9000000001' } });
    expect(second.status).toBe(422);
    const bad = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }], couponCode: 'OLD' });
    expect(bad.status).toBe(422);
    // cancelling returns the redemption
    const id = (await api().get('/api/v1/online-orders').set(A(s.o))).body.items[0]._id as string;
    await api().post(`/api/v1/online-orders/${id}/cancel`).set(A(s.o)).send({ reason: 'Duplicate order' });
    const third = await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }], couponCode: 'ONCE', customer: { ...customer, phone: '9000000002' } });
    expect(third.status).toBe(201);
  });

  it('isolates tenants and enforces permissions', async () => {
    const s = await shop();
    const other = await shop();
    await place(s.slug, { items: [{ key: s.sareeKey, qty: 1 }] });
    const id = (await api().get('/api/v1/online-orders').set(A(s.o))).body.items[0]._id as string;
    // another organisation cannot see or act on it
    expect((await api().get(`/api/v1/online-orders/${id}`).set(A(other.o))).status).toBe(404);
    expect((await api().post(`/api/v1/online-orders/${id}/confirm`).set(A(other.o))).status).toBe(404);
    expect((await api().get('/api/v1/online-orders').set(A(other.o))).body.items).toHaveLength(0);
    // a product key from one store is unknown in another store
    const cross = await api().post(`/api/v1/store/${other.slug}/cart/quote`).send({ items: [{ key: s.sareeKey, qty: 1 }] });
    expect(cross.body.lines).toHaveLength(0);
    expect(cross.body.issues.length).toBe(1);
    // slugs are unique across organisations
    const dup = await api().put('/api/v1/storefront').set(A(other.o)).send({ slug: s.slug, enabled: true, displayName: 'Copycat', branchId: other.o.branchId, warehouseId: other.onlineWh, codEnabled: true });
    expect(dup.status).toBe(422);
    // closed stores, unknown slugs and bad tokens all look the same
    expect((await api().get('/api/v1/store/no-such-store')).status).toBe(404);
    expect((await api().get('/api/v1/store/..%2Fadmin')).status).toBe(404);
    expect((await api().get(`/api/v1/store/${s.slug}/orders/${'a'.repeat(24)}`)).status).toBe(404);
    await api().put('/api/v1/storefront').set(A(s.o)).send({ slug: s.slug, enabled: false, displayName: 'Kanchi Nool', branchId: s.o.branchId, warehouseId: s.onlineWh, codEnabled: true });
    expect((await api().get(`/api/v1/store/${s.slug}/products`)).status).toBe(404);

    // a cashier has no e-commerce permissions
    const email = `cashier-${randomUUID().slice(0, 6)}@example.test`;
    await api().post('/api/v1/users').set(A(s.o)).send({ name: 'Counter', email, password: PASSWORD, roleIds: [await roleId(s.o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } });
    const cashier = await login(email);
    expect((await api().get('/api/v1/online-orders').set(auth(cashier))).status).toBe(403);
    expect((await api().post(`/api/v1/online-orders/${id}/confirm`).set(auth(cashier))).status).toBe(403);
    expect((await api().post('/api/v1/coupons').set(auth(cashier)).send({ code: 'HACK', kind: 'flat', flatMinor: 100 })).status).toBe(403);
    // the accountant can confirm payments but not ship
    const acc = `acc-${randomUUID().slice(0, 6)}@example.test`;
    await api().post('/api/v1/users').set(A(s.o)).send({ name: 'Books', email: acc, password: PASSWORD, roleIds: [await roleId(s.o.token, 'accountant')], branchAccess: { all: true, branchIds: [] } });
    const accountant = await login(acc);
    expect((await api().get('/api/v1/online-orders').set(auth(accountant))).status).toBe(200);
    expect((await api().post(`/api/v1/online-orders/${id}/confirm`).set(auth(accountant))).status).toBe(403);
  });

  it('refuses to publish serial-numbered items and listing variants of another group', async () => {
    const s = await shop();
    const phone = await product(s.o.token, { name: 'Phone', salePriceMinor: 1_000_000, taxRate: 1800, tracking: 'serial' });
    const r = await api().put(`/api/v1/online-listings/${phone._id}`).set(A(s.o)).send({ published: true, title: 'Phone' });
    expect(r.status).toBe(422);
    const v = await api().put(`/api/v1/online-listings/${s.kM._id}`).set(A(s.o)).send({ published: true, title: 'Only M' });
    expect(v.status).toBe(422);
    const img = await api().put(`/api/v1/online-listings/${s.saree._id}`).set(A(s.o)).send({ published: true, title: 'Saree', images: ['javascript:alert(1)'] });
    expect(img.status).toBe(422);
  });
  it('settles each COD invoice when a repeat customer\'s parcels are delivered out of order', async () => {
    const s = await shop();
    const ids: string[] = [];
    for (const key of [s.kurtiKeys.M, s.kurtiKeys.L]) {
      const p = await place(s.slug, { items: [{ key, qty: 1 }] });
      expect(p.status).toBe(201);
      const list = await api().get(`/api/v1/online-orders?q=${encodeURIComponent(p.body.number)}`).set(A(s.o));
      const id = list.body.items[0]._id as string;
      for (const step of ['confirm', 'pack']) expect((await api().post(`/api/v1/online-orders/${id}/${step}`).set(A(s.o))).status).toBe(200);
      expect((await api().post(`/api/v1/online-orders/${id}/ship`).set(A(s.o)).send({ courierName: 'DTDC', awb: `D10000${ids.length}` })).status).toBe(201);
      ids.push(id);
    }
    // the newer parcel arrives first: its own invoice is settled, the older one stays open
    const d = await api().post(`/api/v1/online-orders/${ids[1]}/deliver`).set(A(s.o)).send({ codMethod: 'bank' });
    expect(d.status).toBe(200);
    const [first, second] = await Promise.all(ids.map(async (id) => (await api().get(`/api/v1/online-orders/${id}`).set(A(s.o))).body.invoice));
    expect(second.balanceMinor).toBe(0);
    expect(first.balanceMinor).toBe(first.totalMinor);
    // so the older parcel can still come back as an unpaid RTO
    const rto = await api().post(`/api/v1/online-orders/${ids[0]}/rto`).set(A(s.o)).send({ reason: 'Customer refused delivery' });
    expect(rto.status).toBe(201);
    expect(await tb(s.o.token)).toBe(true);
  });
});
