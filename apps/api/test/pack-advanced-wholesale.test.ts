/** Advanced wholesale: classes, which price comes first, approval of price changes, credit on orders, quotation to order, back orders, returns. */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { businessOrg, login, PASSWORD, product, roleId, useDatabase } from './helpers';
import { ADVANCED, agree, booksAgree, DEALERS, del, get, inTenant, ledger, made, post, put, read, refused, secondBranch, stock, trade, type Json, type Org } from './pack-kit';
import { db } from '../src/db/client';

useDatabase();
let o: Org; let other: Org; let gold: Json; let cats: Record<string, Json>; const p: Record<string, Json> = {}; const dealer: Record<string, Json> = {}; let two: Json;
const line = (key: string, qty: number, x: object = {}) => ({ productId: p[key].id, qtyMilli: qty * 1000, ...x });
const look = async (who: string, ...lines: object[]) => (await made(post(o.token, '/sales-orders/preview', { branchId: o.branchId, customerId: dealer[who].id, lines }))).lines.map((l: Json) => l.unitPriceMinor);
const list = (name: string, x: object) => made(post(o.token, '/price-lists', { name, items: [], ...x }));
const arrive = (key: string, qty: number) => made(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'correction', lines: [{ productId: p[key].id, qtyMilli: qty * 1000, unitCostMinor: 50_000 }] }));
const order = async (who: string, ...lines: object[]) => made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer[who].id, lines }));
const person = async (role: string) => { const email = `p-${randomUUID().slice(0, 8)}@example.test`; await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: true, branchIds: [] } })); return login(email); };

beforeAll(async () => {
  [o, other] = [await businessOrg({ name: 'Kovai Traders' }), await businessOrg({ name: 'Somebody Else' })];
  await agree(o, ADVANCED); await agree(other, ADVANCED);
  cats = Object.fromEntries(await Promise.all(['Shoes', 'Bags'].map(async (name) => [name, await made(post(o.token, '/categories', { name }))])));
  cats.Sports = await made(post(o.token, '/categories', { name: 'Sports shoes', parentId: cats.Shoes.id }));
  for (const [key, categoryId] of [['runner', cats.Sports.id], ['loafer', cats.Shoes.id], ['bag', cats.Bags.id], ['belt', undefined]] as const) {
    p[key] = await product(o.token, { name: key, sku: key.toUpperCase(), salePriceMinor: 100_000, wholesalePriceMinor: 80_000, mrpMinor: 120_000, taxRate: 0, categoryId });
  }
  await made(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'opening', lines: Object.values(p).map((x) => ({ productId: x.id, qtyMilli: 50_000, unitCostMinor: 50_000 })) }));
  gold = await made(post(o.token, '/dealer-classes', { name: 'Gold', discountRate: 500, creditLimitMinor: 2_000_000, creditDays: 21 }));
  for (const [i, name] of ['A', 'B', 'C'].entries()) dealer[name] = await made(post(o.token, '/customers', { name: `Dealer ${name}`, phone: `987650010${i}`, priceTier: 'wholesale' }));
  await made(put(o.token, `/customers/${dealer.A.id}/dealer-terms`, { dealerClassId: gold.id, discountRate: null, branchIds: [] }) as never);
  two = await secondBranch(o);
});

describe('which price comes first', () => {
  it('without a list the discount of the class counts, or that of the dealer; it is never added to a list', async () => {
    expect(await look('A', line('belt', 1))).toEqual([76_000]);
    expect(await look('C', line('belt', 1))).toEqual([80_000]);
    await made(put(o.token, `/customers/${dealer.B.id}/dealer-terms`, { dealerClassId: gold.id, discountRate: 1_000, branchIds: [] }) as never);
    expect(await look('B', line('belt', 1))).toEqual([72_000]);
  });
  it('item, then the closest category, then everything; by quantity of the category', async () => {
    await list('Gold list', { classIds: [gold.id], items: [{ productId: p.runner.id, priceMinor: 70_000 }], rules: [{ categoryId: cats.Shoes.id, discountRate: 1_000 }, { categoryId: cats.Shoes.id, minQtyMilli: 10_000, discountRate: 2_000 }, { categoryId: null, discountRate: 300 }] });
    expect(await look('A', line('runner', 1), line('loafer', 1), line('bag', 1))).toEqual([70_000, 72_000, 77_600]);
    // Sports shoes are shoes: both items count towards the ten.
    expect(await look('A', line('runner', 8), line('loafer', 2))).toEqual([70_000, 64_000]);
  });
  it('the list of the dealer comes before that of the class, and the higher priority before the lower', async () => {
    await list('A usual', { customerIds: [dealer.A.id], items: [{ productId: p.loafer.id, priceMinor: 69_000 }] });
    expect(await look('A', line('loafer', 1), line('runner', 1))).toEqual([69_000, 70_000]);
    await list('A festival', { customerIds: [dealer.A.id], priority: 5, items: [{ productId: p.loafer.id, priceMinor: 65_000 }] });
    expect(await look('A', line('loafer', 1))).toEqual([65_000]);
    await list('A next year', { customerIds: [dealer.A.id], priority: 9, startsAt: '2099-01-01', items: [{ productId: p.loafer.id, priceMinor: 10_000 }] });
    await list('A long over', { customerIds: [dealer.A.id], priority: 9, endsAt: '2020-01-01', items: [{ productId: p.loafer.id, priceMinor: 10_000 }] });
    expect(await look('A', line('loafer', 1))).toEqual([65_000]);
  });
  it('the counter gives the same price, and the bill remembers the list', async () => {
    const s = await made(post(o.token, '/sales', { branchId: o.branchId, customerId: dealer.A.id, lines: [line('loafer', 1), line('belt', 1)], payments: [{ method: 'cash', amountMinor: 65_000 + 77_600 }] }));
    expect(s.totalMinor).toBe(142_600);
    const kept = await inTenant(o, () => db().salesInvoiceLine.findMany({ where: { invoiceId: s.id }, orderBy: { lineNo: 'asc' } }));
    expect(kept.every((l) => l.priceListId)).toBe(true);
  });
  it('nothing of another business can be used or seen', async () => {
    await refused(post(other.token, '/price-lists', { name: 'Mine', items: [], classIds: [gold.id] }), 422);
    await refused(post(other.token, '/price-lists', { name: 'Mine', items: [], customerIds: [dealer.A.id] }), 422);
    await refused(post(other.token, '/price-lists', { name: 'Mine', items: [], rules: [{ categoryId: cats.Shoes.id, discountRate: 1 }] }), 422);
    await refused(put(other.token, `/dealer-classes/${gold.id}`, { name: 'Taken' }) as never, 404);
    await refused(put(other.token, `/customers/${dealer.A.id}/dealer-terms`, { dealerClassId: null, discountRate: null, branchIds: [] }) as never, 404);
    await refused(read(other.token, `/customers/${dealer.A.id}/dealer`) as never, 404);
    expect((await get(other.token, '/dealer-classes')).items).toEqual([]);
    expect((await get(other.token, '/back-orders')).items).toEqual([]);
  });
});

describe('the plan decides, on the server', () => {
  it('Growth has one price for each item and nothing beyond it', async () => {
    const g = await businessOrg({ name: 'Growth shop' });
    await agree(g, DEALERS);
    const x = await product(g.token, { name: 'Shoe', sku: 'S1', salePriceMinor: 100_000, taxRate: 0 });
    const basic = { name: 'Dealers', items: [{ productId: x.id, priceMinor: 90_000 }] };
    const l = await made(post(g.token, '/price-lists', basic));
    const c = await made(post(g.token, '/customers', { name: 'Dealer', phone: '9876500200', priceListId: l.id }));
    const price = async (qty: number) => (await made(post(g.token, '/sales-orders/preview', { branchId: g.branchId, customerId: c.id, lines: [{ productId: x.id, qtyMilli: qty * 1000 }] }))).lines[0].unitPriceMinor;
    expect(await price(1)).toBe(90_000);
    for (const more of [{ startsAt: '2030-01-01' }, { minOrderQtyMilli: 1000 }, { priority: 1 }, { rules: [{ discountRate: 100 }] }, { customerIds: [c.id] }, { items: [{ productId: x.id, minQtyMilli: 5000, priceMinor: 1 }] }]) {
      expect(await refused(put(g.token, `/price-lists/${l.id}`, { ...basic, ...more }) as never, 403), JSON.stringify(more)).toMatchObject({ code: 'PLAN_REQUIRED', details: { feature: 'wholesale.advanced' } });
    }
    for (const path of ['/dealer-classes', '/back-orders', `/customers/${c.id}/dealer`, `/price-lists/${l.id}/versions`]) expect((await refused(read(g.token, path) as never, 403)).code, path).toBe('PLAN_REQUIRED');
    for (const path of [`/quotations/${randomUUID()}/order`, `/sales-orders/${randomUUID()}/return`]) expect((await refused(post(g.token, path), 403)).code, path).toBe('PLAN_REQUIRED');

    // With advanced wholesale and back again: steps stay stored, out of use, and an edit does not lose them.
    await agree(g, ADVANCED);
    await made(put(g.token, `/price-lists/${l.id}`, { ...basic, items: [...basic.items, { productId: x.id, minQtyMilli: 5000, priceMinor: 50_000 }] }) as never);
    expect(await price(5)).toBe(50_000);
    await agree(g, { 'wholesale.advanced': false });
    expect(await price(5)).toBe(90_000);
    await made(put(g.token, `/price-lists/${l.id}`, { ...basic, items: [{ productId: x.id, priceMinor: 88_000 }] }) as never);
    expect(await price(5)).toBe(88_000);
    await agree(g, ADVANCED);
    expect(await price(5)).toBe(50_000);
  });
});

describe('price changes', () => {
  it('wait for approval where the business asks for it; the list stays as it is until then', async () => {
    const l = await list('Silver', { customerIds: [dealer.C.id], items: [{ productId: p.bag.id, priceMinor: 78_000 }] });
    await trade(o, { wholesale: { approvePrices: true } });
    const role = await made(post(o.token, '/roles', { name: 'Price clerk', permissions: ['wholesale.pricelist.view', 'wholesale.pricelist.manage', 'wholesale.dealer.view'] }));
    const email = `c-${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: 'Clerk', email, password: PASSWORD, roleIds: [role.id], branchAccess: { all: true, branchIds: [] } }));
    const clerk = await login(email);
    const change = (priceMinor: number) => made(put(clerk, `/price-lists/${l.id}`, { name: 'Silver', customerIds: [dealer.C.id], items: [{ productId: p.bag.id, priceMinor }] }) as never);
    const first = await change(60_000);
    const second = await change(75_000);
    expect([first.waiting, second.waiting]).toEqual([true, true]);
    expect(await look('C', line('bag', 1))).toEqual([78_000]);
    const versions = (await get(clerk, `/price-lists/${l.id}/versions`)).items.map((v: Json) => [v.version, v.status]);
    expect(versions).toEqual([[3, 'pending'], [2, 'replaced'], [1, 'active']]);
    await refused(post(clerk, `/price-lists/${l.id}/versions/3/approve`), 403);
    await refused(post(o.token, `/price-lists/${l.id}/versions/2/approve`), 409);
    await made(post(o.token, `/price-lists/${l.id}/versions/3/approve`));
    expect(await look('C', line('bag', 1))).toEqual([75_000]);
    await refused(post(o.token, `/price-lists/${l.id}/versions/3/reject`, { note: 'Too late' }), 409);
    // An earlier state comes back as a new version.
    await made(post(o.token, `/price-lists/${l.id}/versions/1/restore`));
    expect(await look('C', line('bag', 1))).toEqual([78_000]);
    // Asked for before somebody else changed the list: it must not undo that change.
    const late = await change(50_000);
    await made(put(o.token, `/price-lists/${l.id}`, { name: 'Silver', customerIds: [dealer.C.id], items: [{ productId: p.bag.id, priceMinor: 77_000 }] }) as never);
    await refused(post(o.token, `/price-lists/${l.id}/versions/${late.version}/approve`), 409);
    expect(await look('C', line('bag', 1))).toEqual([77_000]);
    await made(post(o.token, `/price-lists/${l.id}/versions/${late.version}/reject`, { note: 'Too low' }));
    await trade(o, { wholesale: { approvePrices: false } });
  });
});

describe('credit on orders', () => {
  it('counts what is owed and what is on order, by the limit of the class; somebody may approve more', async () => {
    const sales = await person('sales_executive');
    const first = await order('A', line('belt', 20));
    await made(post(sales, `/sales-orders/${first.id}/confirm`));
    const second = await order('A', line('belt', 10));
    const no = await refused(post(sales, `/sales-orders/${second.id}/confirm`), 409);
    expect(no).toMatchObject({ code: 'CREDIT_LIMIT', details: { limitMinor: 2_000_000, balanceMinor: 0, onOrderMinor: 20 * 77_600 } });
    const yes = await made(post(o.token, `/sales-orders/${second.id}/confirm`));
    expect([yes.status, yes.creditApprovedByName]).toEqual(['confirmed', expect.any(String)]);
    const d = await get(o.token, `/customers/${dealer.A.id}/dealer`);
    expect(d.credit).toMatchObject({ limitMinor: 2_000_000, days: 21, onOrderMinor: 30 * 77_600, leftMinor: 2_000_000 - 30 * 77_600 });
    expect(d.openOrders).toHaveLength(2);
    for (const x of [first, second]) await made(post(o.token, `/sales-orders/${x.id}/end`, { reason: 'Not needed' }));
  });
  it('two orders confirmed at the same moment do not both fit under one limit', async () => {
    const sales = await person('sales_executive');
    const both = [await order('A', line('belt', 15)), await order('A', line('belt', 15))];
    const r = await Promise.all(both.map((x) => post(sales, `/sales-orders/${x.id}/confirm`)));
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    for (const x of both) await made(post(o.token, `/sales-orders/${x.id}/end`, { reason: 'Not needed' }));
  });
  it('a dealer is served by its own branches', async () => {
    await made(put(o.token, `/customers/${dealer.B.id}/dealer-terms`, { dealerClassId: gold.id, discountRate: 1_000, branchIds: [two.branchId] }) as never);
    await refused(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer.B.id, lines: [line('belt', 1)] }), 422);
    await made(post(o.token, '/sales-orders', { branchId: two.branchId, customerId: dealer.B.id, lines: [line('belt', 1)] }));
  });
});

describe('from the quotation to the last carton', () => {
  let s: Json;
  it('a quotation becomes one order at the quoted prices, to the paisa', async () => {
    const q = await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: dealer.C.id, validUntil: '2099-12-31', billDiscountMinor: 10_001, lines: [line('belt', 60, { unitPriceMinor: 79_999 }), line('loafer', 7)] }));
    await refused(post(o.token, `/quotations/${q.id}/order`), 409);
    await made(post(o.token, `/quotations/${q.id}/status`, { status: 'sent' }));
    await made(post(o.token, `/quotations/${q.id}/status`, { status: 'accepted' }));
    const [a, b] = await Promise.all([post(o.token, `/quotations/${q.id}/order`, { customerRef: 'PO 7' }), post(o.token, `/quotations/${q.id}/order`, { customerRef: 'PO 7' })]);
    s = await made(Promise.resolve(a) as never);
    expect((await made(Promise.resolve(b) as never)).id).toBe(s.id);
    expect([s.status, s.totalMinor, s.quotationNumber]).toEqual(['draft', q.totalMinor, q.number]);
    expect(await get(o.token, `/quotations/${q.id}`)).toMatchObject({ status: 'converted', convertedOrderNumber: s.number });
    await refused(post(o.token, `/quotations/${q.id}/convert`, {}), 409);
  });
  it('what is missing is a back order; stock that comes in goes to whom it was promised first', async () => {
    await made(post(o.token, `/sales-orders/${s.id}/confirm`));
    const soon = await made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer.C.id, promisedAt: '2027-01-02', lines: [line('belt', 5)] }));
    await made(post(o.token, `/sales-orders/${soon.id}/confirm`));
    const row = async () => (await get(o.token, '/back-orders')).items.find((x: Json) => x.productId === p.belt.id);
    const short = 60 - (await stock(o, p.belt.id));
    expect(await row()).toMatchObject({ missingMilli: (short + 5) * 1000, freeMilli: 0, orders: [{ number: soon.number }, { number: s.number }] });
    await arrive('belt', 8);
    expect((await row()).freeMilli).toBe(8000);
    expect(await made(post(o.token, '/back-orders/allocate', { warehouseId: o.warehouseId }))).toEqual({ orders: 2, qtyMilli: 8000 });
    expect((await get(o.token, `/sales-orders/${soon.id}`)).order.lines[0].heldQtyMilli).toBe(5000);
    await refused(post(other.token, '/back-orders/allocate', { warehouseId: o.warehouseId }), 404);
    await arrive('belt', 20);
    await made(post(o.token, '/back-orders/allocate', { warehouseId: o.warehouseId, productId: p.belt.id }));
    expect(await row()).toBeUndefined();
  });
  it('parts add up to the quoted total, and goods come back over several bills', async () => {
    const send = (...lines: object[]) => made(post(o.token, `/sales-orders/${s.id}/deliver`, { lines }));
    const bills = [await send({ index: 0, qtyMilli: 23_000 }), await send({ index: 0, qtyMilli: 37_000 }, { index: 1, qtyMilli: 7_000 })].map((d) => d.sale);
    const net = await inTenant(o, () => db().salesInvoiceLine.aggregate({ where: { invoiceId: { in: bills.map((b) => b.id) } }, _sum: { totalMinor: true } }));
    const ordered = await inTenant(o, () => db().salesOrderLine.aggregate({ where: { orderId: s.id }, _sum: { totalMinor: true } }));
    expect(Number(net._sum.totalMinor)).toBe(Number(ordered._sum.totalMinor));

    const before = await stock(o, p.belt.id);
    const owed = await ledger(o, '1100');
    await refused(post(o.token, `/sales-orders/${s.id}/return`, { lines: [{ index: 0, qtyMilli: 61_000 }], refundMethod: 'store_credit', reason: 'Too many' }), 422);
    const back = { lines: [{ index: 0, qtyMilli: 38_000, condition: 'saleable' }, { index: 1, qtyMilli: 1_000, condition: 'damaged' }], refundMethod: 'store_credit', reason: 'Wrong colour' };
    const r = await made(post(o.token, `/sales-orders/${s.id}/return`, back, 'back-1'));
    const again = await made(post(o.token, `/sales-orders/${s.id}/return`, back, 'back-1'));
    expect(r.creditNotes).toHaveLength(2);
    expect(again.creditNotes.map((n: Json) => n.id).sort()).toEqual(r.creditNotes.map((n: Json) => n.id).sort());
    expect(await stock(o, p.belt.id)).toBe(before + 38);
    expect(owed - (await ledger(o, '1100'))).toBe(r.creditNotes.reduce((a: number, n: Json) => a + n.totalMinor, 0));
    const now = await get(o.token, `/sales-orders/${s.id}`);
    expect(now.order.lines.map((l: Json) => l.returnedQtyMilli)).toEqual([38_000, 1_000]);
    expect(now.order.status).toBe('fulfilled');
    expect(now.history.map((h: Json) => h.action)).toEqual(['sales_order.created', 'sales_order.confirmed', 'sales_order.delivered', 'sales_order.delivered', 'sales_order.returned']);
    await booksAgree(o);
  });
  it('a class or a list in use cannot be removed', async () => {
    await refused(del(o.token, `/dealer-classes/${gold.id}`) as never, 409);
    const l = (await get(o.token, '/price-lists')).items.find((x: Json) => x.name === 'Gold list');
    await refused(del(o.token, `/price-lists/${l.id}`) as never, 409);
  });
});

describe('reports', () => {
  it('agree with the bills, and are kept to the plan and to the branch', async () => {
    const rows = async (key: string, token = o.token) => (await get(token, `/reports/${key}`)).rows as Json[];
    const [sales, lists, items] = [await rows('dealer-sales'), await rows('price-list-sales'), await rows('dealer-items')];
    const sum = (r: Json[], k: string) => r.reduce((a, x) => a + x[k], 0);
    const booked = await inTenant(o, () => db().salesInvoice.groupBy({ by: ['kind'], where: { status: { not: 'void' } }, _sum: { taxableMinor: true, costMinor: true } }));
    const net = (k: 'taxableMinor' | 'costMinor') => booked.reduce((a, b) => a + (b.kind === 'credit_note' ? -1 : 1) * Number(b._sum[k]), 0);
    for (const r of [sales, lists, items]) { expect(sum(r, 'taxable')).toBe(net('taxableMinor')); expect(sum(r, 'margin')).toBe(net('taxableMinor') - net('costMinor')); }
    expect(sales.map((r) => r.name).sort()).toEqual(['Dealer A', 'Dealer C']);
    expect(lists.map((r) => r.name)).toEqual(expect.arrayContaining(['A festival', 'Gold list', 'Without a list']));
    const owed = await inTenant(o, () => db().salesInvoice.aggregate({ where: { kind: 'invoice', status: { not: 'void' } }, _sum: { balanceMinor: true } }));
    expect(sum(await rows('dealer-dues'), 'total')).toBe(Number(owed._sum.balanceMinor));
    const c = (await rows('order-fulfilment')).find((r) => r.name === 'Dealer C');
    expect([c.ordered, c.sent, c.rate]).toEqual([72_000, 67_000, 93.1]);
    expect((await rows('open-orders')).find((r) => r.name === 'Dealer C')).toMatchObject({ left: 5_000, kept: 5_000, value: 400_000 });
    expect(await rows('back-orders')).toEqual([]);

    const email = `b-${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: 'Erode', email, password: PASSWORD, roleIds: [await roleId(o.token, 'branch_manager')], branchAccess: { all: false, branchIds: [two.branchId] } }));
    const erode = await login(email);
    for (const key of ['dealer-sales', 'dealer-dues', 'price-list-sales', 'dealer-items', 'order-fulfilment', 'open-orders', 'back-orders']) expect(await rows(key, erode), key).toEqual([]);
    expect((await get(erode, `/customers/${dealer.C.id}/dealer`)).purchases.bills).toBe(0);
    await agree(o, { 'wholesale.advanced': false });
    expect((await refused(read(o.token, '/reports/dealer-sales') as never, 403)).code).toBe('PLAN_REQUIRED');
    await agree(o, ADVANCED);
  });
});
