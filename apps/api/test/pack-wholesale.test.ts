/** A dealer: agreed prices, an order over several designs, stock kept for it, part deliveries, what he owes, and payment. */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { businessOrg, login, PASSWORD, product, roleId, useDatabase } from './helpers';
import { ADVANCED, agree, booksAgree, cash, del, get, inTenant, made, post, put, refused, secondBranch, stock, type Json, type Org } from './pack-kit';
import { db } from '../src/db/client';

useDatabase();
let o: Org; let dealer: Json; let list: Json; const pair: Record<string, Json> = {}; let runner: Json; let order: Json;
const take = (key: string, pairs: number, x: object = {}) => ({ productId: pair[key].id, qtyMilli: pairs * 1000, ...x });
const free = async (key: string) => { const g = await get(o.token, `/products/${pair[key].variantGroupId}/grid`); return g.variants.find((v: Json) => v.id === pair[key].id).stock.free / 1000; };

beforeAll(async () => {
  o = await businessOrg({ name: 'ABC Footwear Wholesale' });
  await agree(o, ADVANCED);
  for (const [name, sku] of [['Runner', 'RUN'], ['Sandal', 'SAN']] as const) {
    const p = await product(o.token, { name, sku, unit: 'pair', salePriceMinor: 100_000, wholesalePriceMinor: 80_000, mrpMinor: 120_000, taxRate: 0 });
    if (sku === 'RUN') runner = p;
    for (const v of (await made(post(o.token, `/products/${p.id}/variants`, { attributes: { Size: ['7', '8', '9'] } }))).items) pair[`${name} ${v.attributes.Size}`] = v;
  }
  await made(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'opening', lines: Object.values(pair).map((p) => ({ productId: p.id, qtyMilli: 20_000, unitCostMinor: 50_000 })) }));
  list = await made(post(o.token, '/price-lists', { name: 'Dealers A', minOrderQtyMilli: 12_000, items: [{ productId: runner.id, minQtyMilli: 0, priceMinor: 75_000 }, { productId: runner.id, minQtyMilli: 24_000, priceMinor: 70_000 }] }));
  dealer = await made(post(o.token, '/customers', { name: 'Salem Shoes', phone: '9876500001', priceTier: 'wholesale', priceListId: list.id, creditLimitMinor: 5_000_000, creditDays: 30 }));
});

describe('agreed prices', () => {
  it('the list comes first, counts all sizes of a design, and the wholesale price is used for the rest', async () => {
    const look = (lines: object[]) => made(post(o.token, '/sales-orders/preview', { branchId: o.branchId, customerId: dealer.id, lines }));
    expect((await look([take('Runner 7', 6), take('Sandal 7', 6)])).lines.map((l: Json) => l.unitPriceMinor)).toEqual([75_000, 80_000]);
    expect((await look([take('Runner 7', 12), take('Runner 8', 12)])).lines.map((l: Json) => l.unitPriceMinor)).toEqual([70_000, 70_000]);
    const q = await made(post(o.token, '/sales/preview', { branchId: o.branchId, customerId: dealer.id, lines: [take('Runner 9', 1)] }));
    expect(q.totalMinor).toBe(75_000);
  });
  it('a price above the MRP is refused, and a list somebody has cannot be removed', async () => {
    await refused(post(o.token, '/price-lists', { name: 'Wrong', items: [{ productId: runner.id, priceMinor: 130_000 }] }), 422);
    await refused(del(o.token, `/price-lists/${list.id}`) as never, 409);
    await refused(post(o.token, '/price-lists', { name: 'Dealers A', items: [] }), 422);
  });
});

describe('an order', () => {
  const lines = () => [take('Runner 7', 10), take('Runner 8', 15), take('Sandal 9', 25)];
  it('keeps what is free and no more, once', async () => {
    order = await made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer.id, customerRef: 'PO 88', lines: lines() }, 'order-1'));
    expect((await made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer.id, customerRef: 'PO 88', lines: lines() }, 'order-1'))).id).toBe(order.id);
    expect([order.status, order.totalMinor]).toEqual(['draft', 25 * 70_000 + 25 * 80_000]);
    expect(await free('Runner 7')).toBe(20);
    const c = await made(post(o.token, `/sales-orders/${order.id}/confirm`));
    expect(c.lines.map((l: Json) => l.heldQtyMilli / 1000)).toEqual([10, 15, 20]);
    expect([await free('Runner 7'), await free('Sandal 9'), await stock(o, pair['Runner 7'].id)]).toEqual([10, 0, 20]);
    await refused(post(o.token, `/sales-orders/${order.id}/confirm`), 409);
    await refused(put(o.token, `/sales-orders/${order.id}`, { branchId: o.branchId, customerId: dealer.id, lines: lines() }) as never, 409);
    // The counter cannot sell what is kept for the dealer.
    await refused(post(o.token, '/sales', { branchId: o.branchId, lines: [take('Sandal 9', 1)], payments: cash(100_000) }), 409);
  });
  it('a part is delivered with a bill at the agreed price; the rest stays open', async () => {
    await refused(post(o.token, `/sales-orders/${order.id}/deliver`, { lines: [{ index: 0, qtyMilli: 11_000 }] }), 422);
    const parts = { lines: [{ index: 0, qtyMilli: 10_000 }, { index: 1, qtyMilli: 5_000 }] };
    const d = await made(post(o.token, `/sales-orders/${order.id}/deliver`, parts, 'deliver-1'));
    const again = await made(post(o.token, `/sales-orders/${order.id}/deliver`, parts, 'deliver-1'));
    expect(again.sale.id).toBe(d.sale.id);
    expect([d.sale.totalMinor, d.sale.balanceMinor, d.order.status]).toEqual([15 * 70_000, 15 * 70_000, 'part_fulfilled']);
    expect(d.order.lines.map((l: Json) => [l.fulfilledQtyMilli / 1000, l.heldQtyMilli / 1000])).toEqual([[10, 0], [5, 10], [0, 20]]);
    expect([await stock(o, pair['Runner 7'].id), await stock(o, pair['Runner 8'].id)]).toEqual([10, 15]);
    expect(Number((await inTenant(o, () => db().customer.findUnique({ where: { id: dealer.id } })))!.balanceMinor)).toBe(15 * 70_000);
    await booksAgree(o);
  });
  it('a voided bill puts its goods back on the order', async () => {
    const d = await made(post(o.token, `/sales-orders/${order.id}/deliver`, { lines: [{ index: 1, qtyMilli: 2_000 }] }));
    await made(post(o.token, `/sales/${d.sale.id}/void`, { reason: 'Wrong carton' }));
    const now = (await get(o.token, `/sales-orders/${order.id}`)).order;
    expect([now.status, now.lines[1].fulfilledQtyMilli]).toEqual(['part_fulfilled', 5_000]);
    await booksAgree(o);
  });
  it('stock that arrives goes to the order; all delivered finishes it', async () => {
    await made(post(o.token, '/stock/adjustments', { warehouseId: o.warehouseId, reason: 'correction', lines: [{ productId: pair['Sandal 9'].id, qtyMilli: 10_000, unitCostMinor: 50_000 }] }));
    const h = await made(post(o.token, `/sales-orders/${order.id}/hold`));
    expect(h.lines.map((l: Json) => l.heldQtyMilli / 1000)).toEqual([0, 10, 25]);
    const d = await made(post(o.token, `/sales-orders/${order.id}/deliver`, { lines: [{ index: 1, qtyMilli: 10_000 }, { index: 2, qtyMilli: 25_000 }], payments: [{ method: 'bank', amountMinor: 1_000_000 }] }));
    expect([d.order.status, d.sale.paidMinor, await free('Sandal 9')]).toEqual(['fulfilled', 1_000_000, 5]);
    await refused(post(o.token, `/sales-orders/${order.id}/end`, { reason: 'Too late' }), 409);
    expect((await get(o.token, `/sales-orders/${order.id}`)).bills.filter((b: Json) => b.status !== 'void')).toHaveLength(2);
    await booksAgree(o);
  });
  it('the credit limit holds for a delivery like for any bill', async () => {
    const poor = await made(post(o.token, '/customers', { name: 'New dealer', phone: '9876500002', priceTier: 'wholesale', creditLimitMinor: 100_000 }));
    const s = await made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: poor.id, lines: [take('Runner 9', 5)] }));
    await made(post(o.token, `/sales-orders/${s.id}/confirm`));
    const email = `s-${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: 'Sales', email, password: PASSWORD, roleIds: [await roleId(o.token, 'sales_executive')], branchAccess: { all: true, branchIds: [] } }));
    const no = await refused(post(await login(email), `/sales-orders/${s.id}/deliver`, { lines: [{ index: 0, qtyMilli: 5_000 }] }), 409);
    expect(no.code).toMatch(/CREDIT/);
    expect([await stock(o, pair['Runner 9'].id), await free('Runner 9')]).toEqual([20, 15]);
    const e = await made(post(o.token, `/sales-orders/${s.id}/end`, { reason: 'Not paid' }));
    expect([e.status, await free('Runner 9')]).toEqual(['cancelled', 20]);
  });
  it('two deliveries at the same moment never send more than was ordered', async () => {
    const s = await made(post(o.token, '/sales-orders', { branchId: o.branchId, customerId: dealer.id, lines: [take('Runner 9', 12)] }));
    await made(post(o.token, `/sales-orders/${s.id}/confirm`));
    const go = () => post(o.token, `/sales-orders/${s.id}/deliver`, { lines: [{ index: 0, qtyMilli: 8_000 }] });
    const r = await Promise.all([go(), go(), go()]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 422, 422]);
    expect(await stock(o, pair['Runner 9'].id)).toBe(12);
    await booksAgree(o);
  });
  it('dealers and the counter are compared', async () => {
    const rows = (await get(o.token, '/reports/channels')).rows;
    expect(rows[0]).toMatchObject({ name: 'Dealers (wholesale)', buyers: 1, bills: 3 });
    await secondBranch(o);
  });
});
