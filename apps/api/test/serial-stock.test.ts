import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, product, useDatabase } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const serials = async (o: Org, productId: string, q: string) => (await api().get(`/api/v1/stock/serials?productId=${productId}&${q}`).set(auth(o.token))).body.items as { serialNo: string; status: string; warehouseId?: string }[];
const balance = async (o: Org, productId: string, warehouseId: string) => {
  const d = (await api().get(`/api/v1/products/${productId}`).set(auth(o.token))).body;
  return (d.stock as { warehouseId: string; qtyMilli: number }[]).filter((s) => s.warehouseId === warehouseId).reduce((a, s) => a + s.qtyMilli, 0);
};
/** The invariant: on-hand quantity at a location equals the number of serials in stock there. */
async function consistent(o: Org, productId: string, whs: string[]) {
  for (const w of whs) expect(await balance(o, productId, w)).toBe((await serials(o, productId, `warehouseId=${w}`)).length * 1000);
}

describe('serial-tracked stock adjustments and transfers', () => {
  it('moves named units and keeps serial status in step with the stock balance', async () => {
    const o = await businessOrg();
    const wh2 = await api().post('/api/v1/warehouses').set(auth(o.token)).send({ name: 'Service centre', code: 'SVC1', branchId: o.branchId, type: 'warehouse' });
    expect(wh2.status).toBe(201);
    const W1 = o.warehouseId, W2 = wh2.body._id as string;
    const phone = await product(o.token, { name: 'Redmi Note 14', tracking: 'serial', salePriceMinor: 1_699_900, taxRate: 1800, warrantyMonths: 12 });
    const adj = (body: Record<string, unknown>) => api().post('/api/v1/stock/adjustments').set(auth(o.token)).send(body);

    // Opening stock names each unit; the count must match the quantity.
    expect((await adj({ warehouseId: W1, reason: 'opening', lines: [{ productId: phone._id, qtyMilli: 3000, unitCostMinor: 1_400_000 }] })).status).toBe(422);
    expect((await adj({ warehouseId: W1, reason: 'opening', lines: [{ productId: phone._id, qtyMilli: 3000, unitCostMinor: 1_400_000, serialNos: ['imei1', 'imei2'] }] })).status).toBe(422);
    expect((await adj({ warehouseId: W1, reason: 'opening', lines: [{ productId: phone._id, qtyMilli: 2000, unitCostMinor: 1_400_000, serialNos: ['imei1', 'IMEI1'] }] })).status).toBe(422);
    const open = await adj({ warehouseId: W1, reason: 'opening', lines: [{ productId: phone._id, qtyMilli: 4000, unitCostMinor: 1_400_000, serialNos: ['imei1', 'imei2', 'imei3', 'imei4'] }] });
    expect(open.status).toBe(201);
    expect(open.body.lines[0].serialNos).toEqual(['IMEI1', 'IMEI2', 'IMEI3', 'IMEI4']);
    await consistent(o, phone._id, [W1, W2]);
    // The same unit cannot be added twice.
    expect((await adj({ warehouseId: W1, reason: 'opening', lines: [{ productId: phone._id, qtyMilli: 1000, unitCostMinor: 1_400_000, serialNos: ['IMEI1'] }] })).status).toBe(409);

    // Damage takes out the named unit and marks it damaged.
    expect((await adj({ warehouseId: W1, reason: 'damage', lines: [{ productId: phone._id, qtyMilli: -1000, serialNos: ['NOPE'] }] })).status).toBe(409);
    expect((await adj({ warehouseId: W1, reason: 'damage', note: 'Screen cracked in display', lines: [{ productId: phone._id, qtyMilli: -1000, serialNos: ['IMEI1'] }] })).status).toBe(201);
    expect((await serials(o, phone._id, 'status=damaged')).map((s) => s.serialNo)).toEqual(['IMEI1']);
    // Theft writes off.
    expect((await adj({ warehouseId: W1, reason: 'theft', lines: [{ productId: phone._id, qtyMilli: -1000, serialNos: ['IMEI4'] }] })).status).toBe(201);
    expect((await serials(o, phone._id, 'status=written_off')).map((s) => s.serialNo)).toEqual(['IMEI4']);
    await consistent(o, phone._id, [W1, W2]);

    // Transfer moves IMEI2 only; it is in transit until received.
    const xfer = (lines: unknown[]) => api().post('/api/v1/stock/transfers').set(auth(o.token)).send({ fromWarehouseId: W1, toWarehouseId: W2, lines });
    expect((await xfer([{ productId: phone._id, qtyMilli: 1000 }])).status).toBe(422);
    expect((await xfer([{ productId: phone._id, qtyMilli: 1000, serialNos: ['IMEI1'] }])).status).toBe(409);
    const t = await xfer([{ productId: phone._id, qtyMilli: 1000, serialNos: ['imei2'] }]);
    expect(t.status).toBe(201);
    expect((await serials(o, phone._id, 'status=in_transit')).map((s) => s.serialNo)).toEqual(['IMEI2']);
    await consistent(o, phone._id, [W1, W2]);
    // While travelling it cannot be sent again, written off, or received by another route.
    expect((await xfer([{ productId: phone._id, qtyMilli: 1000, serialNos: ['IMEI2'] }])).status).toBe(409);
    expect((await adj({ warehouseId: W1, reason: 'damage', lines: [{ productId: phone._id, qtyMilli: -1000, serialNos: ['IMEI2'] }] })).status).toBe(409);
    expect((await adj({ warehouseId: W2, reason: 'correction', lines: [{ productId: phone._id, qtyMilli: 1000, unitCostMinor: 1, serialNos: ['IMEI2'] }] })).status).toBe(409);
    expect((await api().post(`/api/v1/stock/transfers/${t.body._id}/receive`).set(auth(o.token))).status).toBe(200);
    expect((await serials(o, phone._id, `warehouseId=${W2}`)).map((s) => s.serialNo)).toEqual(['IMEI2']);
    await consistent(o, phone._id, [W1, W2]);

    // A cancelled transfer puts the unit back where it was.
    const t2 = await xfer([{ productId: phone._id, qtyMilli: 1000, serialNos: ['IMEI3'] }]);
    expect((await api().post(`/api/v1/stock/transfers/${t2.body._id}/cancel`).set(auth(o.token))).status).toBe(200);
    expect((await serials(o, phone._id, `warehouseId=${W1}`)).map((s) => s.serialNo)).toEqual(['IMEI3']);
    await consistent(o, phone._id, [W1, W2]);

    // A repaired unit comes back through a positive adjustment.
    expect((await adj({ warehouseId: W2, reason: 'correction', note: 'Repaired', lines: [{ productId: phone._id, qtyMilli: 1000, serialNos: ['IMEI1'] }] })).status).toBe(201);
    expect((await serials(o, phone._id, `warehouseId=${W2}`)).map((s) => s.serialNo)).toEqual(['IMEI1', 'IMEI2']);
    await consistent(o, phone._id, [W1, W2]);

    // Serial numbers on a non-serial item are refused.
    const cable = await product(o.token, { name: 'USB-C cable', salePriceMinor: 19_900, taxRate: 1800 });
    expect((await adj({ warehouseId: W1, reason: 'opening', lines: [{ productId: cable._id, qtyMilli: 1000, unitCostMinor: 5_000, serialNos: ['X1'] }] })).status).toBe(422);

    // Another organisation cannot see these serials.
    const other = await businessOrg();
    expect((await api().get(`/api/v1/stock/serials?productId=${phone._id}`).set(auth(other.token))).body.items).toHaveLength(0);
    expect((await api().get(`/api/v1/stock/serials?productId=${phone._id}&warehouseId=${W1}`).set(auth(other.token))).status).toBe(404);
  });
});
