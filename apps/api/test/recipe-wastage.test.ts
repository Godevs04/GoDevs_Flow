import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, openingStock, product, registerOrg, useDatabase, openTill } from './helpers';

useDatabase();

const onHand = async (token: string, id: string) => (await api().get(`/api/v1/products/${id}`).set(auth(token))).body.stock.reduce((a: number, s: { qtyMilli: number }) => a + s.qtyMilli, 0);

describe('recipe wastage and food-cost variance', () => {
  it('consumes the gross quantity, costs it, and reports theoretical vs actual usage', async () => {
    const o = await businessOrg();
    const onion = await product(o.token, { name: 'Onion', kind: 'ingredient', unit: 'kg', purchasePriceMinor: 4_000 });
    const paneer = await product(o.token, { name: 'Paneer', kind: 'ingredient', unit: 'kg', purchasePriceMinor: 40_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: onion.id, qtyMilli: 10_000, unitCostMinor: 4_000 }, { productId: paneer.id, qtyMilli: 5_000, unitCostMinor: 40_000 }]);
    const dish = await product(o.token, { name: 'Paneer butter masala', kind: 'menu_item', salePriceMinor: 26_250, taxRate: 500, priceIncludesTax: true, trackInventory: false, menu: { station: 'Main kitchen', foodType: 'veg' } });

    const put = (ingredients: unknown[]) => api().put(`/api/v1/products/${dish.id}/recipe`).set(auth(o.token)).send({ ingredients });
    expect((await put([{ productId: onion.id, qtyMilli: 120, wastageRate: 9500 }])).status).toBe(422);
    const saved = await put([{ productId: onion.id, qtyMilli: 120, wastageRate: 2000 }, { productId: paneer.id, qtyMilli: 150 }]);
    expect(saved.status).toBe(200);
    expect(saved.body.ingredients[0].wastageRate).toBe(2000);
    expect(saved.body.ingredients[1].wastageRate).toBe(0);

    // Food cost uses the gross quantity: 120 g net onion at 20% wastage = 150 g raw.
    const fc = await api().get('/api/v1/restaurant/food-cost').set(auth(o.token));
    const row = fc.body.items.find((i: { name: string }) => i.name === 'Paneer butter masala');
    expect(row.ingredients[0].grossQtyMilli).toBe(150);
    expect(row.costMinor).toBe(600 + 6_000);

    // Selling 4 portions takes 600 g onion (not 480 g) and 600 g paneer.
    const sale = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: dish.id, qtyMilli: 4000 }], payments: [{ method: 'cash', amountMinor: 110_000 }], tenderedMinor: 110_000 });
    expect(sale.status).toBe(201);
    expect(await onHand(o.token, onion.id)).toBe(9_400);
    expect(await onHand(o.token, paneer.id)).toBe(4_400);
    // Nobody ordered paneer by name, so a refusal says which dish needs it.
    const many = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: dish.id, qtyMilli: 40_000 }], payments: [{ method: 'cash', amountMinor: 1_050_000 }] });
    expect(many.status).toBe(409);
    expect(many.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', message: 'Not enough stock of Paneer (used in Paneer butter masala): 4.400 available, 6 needed' });
    // A second bill, then voided: it must not count as theoretical usage.
    await openTill(o.token, o.branchId);
    const s2 = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: dish.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 30_000 }], tenderedMinor: 30_000 });
    expect(s2.status, JSON.stringify(s2.body)).toBe(201);
    expect((await api().post(`/api/v1/sales/${s2.body.id}/void`).set(auth(o.token)).send({ reason: 'Wrong table' })).status).toBe(200);

    // Kitchen records 200 g onion spoiled; a count finds 100 g paneer short.
    expect((await api().post('/api/v1/stock/adjustments').set(auth(o.token)).send({ warehouseId: o.warehouseId, reason: 'wastage', note: 'Spoiled', lines: [{ productId: onion.id, qtyMilli: -200 }] })).status).toBe(201);
    const count = await api().post('/api/v1/stock/counts').set(auth(o.token)).send({ warehouseId: o.warehouseId });
    expect(count.status).toBe(201);
    const idx = count.body.lines.findIndex((l: { productId: string }) => l.productId === paneer.id);
    expect((await api().patch(`/api/v1/stock/counts/${count.body.id}`).set(auth(o.token)).send({ lines: [{ index: idx, countedQtyMilli: 4_300 }] })).status).toBe(200);
    expect((await api().post(`/api/v1/stock/counts/${count.body.id}/post`).set(auth(o.token))).status).toBe(200);

    const v = await api().get('/api/v1/restaurant/food-cost/variance').set(auth(o.token));
    expect(v.status).toBe(200);
    const by = Object.fromEntries(v.body.items.map((i: { name: string }) => [i.name, i]));
    expect(by.Onion.theoreticalMilli).toBe(600);
    expect(by.Onion.wastageMilli).toBe(200);
    expect(by.Onion.actualMilli).toBe(800);
    expect(by.Onion.varianceMilli).toBe(200);
    expect(by.Onion.variancePct).toBe(33.3);
    expect(by.Paneer.theoreticalMilli).toBe(600);
    expect(by.Paneer.countMilli).toBe(100);
    expect(by.Paneer.varianceMinor).toBe(4_000);
    expect(v.body.totals.varianceMinor).toBe(800 + 4_000);
    expect((await api().get('/api/v1/restaurant/food-cost/variance?from=2026-12-10&to=2026-12-01').set(auth(o.token))).status).toBe(422);

    // Another organisation sees none of it; a plain login without the permission is refused.
    const other = await businessOrg();
    expect((await api().get('/api/v1/restaurant/food-cost/variance').set(auth(other.token))).body.items).toHaveLength(0);
    const plain = await registerOrg();
    expect((await api().get('/api/v1/restaurant/food-cost/variance').set(auth(plain.token))).status).toBe(403);
  });
});
