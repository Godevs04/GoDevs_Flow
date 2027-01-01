import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, openingStock, product, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;
const stock = async (token: string, id: string) => (await api().get(`/api/v1/products/${id}`).set(auth(token))).body;

describe('a stock count of a large shop', () => {
  it('never leaves items out silently: it asks for a category or a part, and the parts together hold every item once', async () => {
    const o = await businessOrg();
    await runWithTenant({ organizationId: o.orgId }, () => db().product.createMany({ data: Array.from({ length: 2005 }, (_, i) => ({ name: `Item ${i % 7}`, sku: `BIG-${i}`, salePriceMinor: 100 })) }));
    const start = (body: object) => api().post('/api/v1/stock/counts').set(auth(o.token)).send({ warehouseId: o.warehouseId, ...body });
    const all = await runWithTenant({ organizationId: o.orgId }, () => db().product.count({ where: { trackInventory: true, status: 'active' } }));
    const r = await start({});
    expect([r.status, r.body.error.code, r.body.error.details]).toEqual([409, 'LIMIT_REACHED', { items: all, parts: 2 }]);
    const parts = [await start({ part: 1 }), await start({ part: 2 })];
    expect(parts.map((p) => p.status)).toEqual([201, 201]);
    const ids = parts.flatMap((p) => p.body.lines.map((l: { productId: string }) => l.productId));
    expect([ids.length, new Set(ids).size]).toEqual([all, all]);
    expect(parts[1]!.body.note).toBe('Part 2 of 2');
    expect((await start({ part: 3 })).status).toBe(422);
  });
});

describe('purchasing and inventory', () => {
  it('receives a batch-tracked purchase with input GST, sells FEFO, and pays the supplier', async () => {
    const o = await businessOrg();
    const med = await product(o.token, { name: 'Paracetamol 650 strip', kind: 'medicine', tracking: 'batch', salePriceMinor: 3_200, mrpMinor: 3_200, taxRate: 1200, drug: { genericName: 'Paracetamol', schedule: 'OTC' } });
    const sup = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Kovai Pharma Distributors', gstin: '33AAACK1234M1Z2', paymentTermsDays: 30 });
    expect(sup.status).toBe(201);
    const grn = await api().post('/api/v1/purchases').set(auth(o.token)).send({
      supplierId: sup.body.id, branchId: o.branchId, supplierInvoiceNo: 'KPD/881',
      lines: [
        { productId: med.id, qtyMilli: 10_000, unitPriceMinor: 2_000, batchNo: 'pcm-late', expiryDate: '2028-12-31' },
        { productId: med.id, qtyMilli: 5_000, unitPriceMinor: 2_000, batchNo: 'pcm-early', expiryDate: '2027-06-30' },
      ],
    });
    expect(grn.status).toBe(201);
    expect(grn.body.taxableMinor).toBe(30_000);
    expect(grn.body.cgstMinor).toBe(1_800);
    expect(grn.body.totalMinor).toBe(33_600);
    const missingBatch = await api().post('/api/v1/purchases').set(auth(o.token)).send({ supplierId: sup.body.id, branchId: o.branchId, lines: [{ productId: med.id, qtyMilli: 1000, unitPriceMinor: 2_000 }] });
    expect(missingBatch.status).toBe(422);

    const sale = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: med.id, qtyMilli: 6_000 }], payments: [{ method: 'cash', amountMinor: 19_200 }] });
    expect(sale.status).toBe(201);
    const batches = sale.body.lines[0].batches.map((b: { batchNo: string; qtyMilli: number }) => [b.batchNo, b.qtyMilli]);
    expect(batches).toEqual([['PCM-EARLY', 5_000], ['PCM-LATE', 1_000]]);

    const supBefore = await api().get(`/api/v1/suppliers/${sup.body.id}`).set(auth(o.token));
    expect(supBefore.body.supplier.balanceMinor).toBe(33_600);
    const pay = await api().post(`/api/v1/suppliers/${sup.body.id}/payments`).set(auth(o.token)).send({ amountMinor: 33_600, method: 'bank', reference: 'NEFT-1' });
    expect(pay.status).toBe(201);
    const supAfter = await api().get(`/api/v1/suppliers/${sup.body.id}`).set(auth(o.token));
    expect(supAfter.body.supplier.balanceMinor).toBe(0);
    expect(supAfter.body.receipts[0].balanceMinor).toBe(0);

    const gst = await api().get('/api/v1/financials/gst').set(auth(o.token));
    // The GST of the purchase waits: it is not taken off before somebody claims it.
    expect(gst.body).toMatchObject({ inputTaxMinor: 0, waitingTaxMinor: 3_600, netPayableMinor: sale.body.taxMinor });
    expect(gst.body.outputTaxMinor).toBe(sale.body.taxMinor);
    expect(await tb(o.token)).toBe(true);

    const exp = await api().get('/api/v1/stock/batches?days=3650').set(auth(o.token));
    expect(exp.body.items.map((b: { batchNo: string }) => b.batchNo)).toEqual(['PCM-LATE']);
  });

  it('requires a prescription for scheduled drugs', async () => {
    const o = await businessOrg();
    const rx = await product(o.token, { name: 'Azithromycin 500', kind: 'medicine', salePriceMinor: 12_000, taxRate: 1200, drug: { genericName: 'Azithromycin', schedule: 'H' } });
    await openingStock(o.token, o.warehouseId, [{ productId: rx.id, qtyMilli: 10_000, unitCostMinor: 8_000 }]);
    const no = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: rx.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 12_000 }] });
    expect(no.status).toBe(422);
    const yes = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: rx.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 12_000 }], prescription: { doctorName: 'Dr. Lakshmi', rxNo: 'RX-2201', patientName: 'Arun' } });
    expect(yes.status).toBe(201);
    const reg = await api().get('/api/v1/pharmacy/prescriptions').set(auth(o.token));
    expect(reg.body.items[0].prescription.rxNo).toBe('RX-2201');
  });

  it('moves stock between locations in two steps and posts count differences', async () => {
    const o = await businessOrg();
    const wh2 = await api().post('/api/v1/warehouses').set(auth(o.token)).send({ name: 'Back godown', code: 'GDN', branchId: o.branchId, type: 'warehouse' });
    expect(wh2.status).toBe(201);
    const p = await product(o.token, { name: 'Rice 5kg', salePriceMinor: 40_000, taxRate: 500 });
    await openingStock(o.token, wh2.body.id, [{ productId: p.id, qtyMilli: 20_000, unitCostMinor: 30_000 }]);
    const t = await api().post('/api/v1/stock/transfers').set(auth(o.token)).send({ fromWarehouseId: wh2.body.id, toWarehouseId: o.warehouseId, lines: [{ productId: p.id, qtyMilli: 8_000 }] });
    expect(t.status).toBe(201);
    let s = await stock(o.token, p.id);
    expect(s.stock.find((x: { warehouseId: string }) => x.warehouseId === wh2.body.id).qtyMilli).toBe(12_000);
    expect(s.stock.find((x: { warehouseId: string }) => x.warehouseId === o.warehouseId)).toBeUndefined();
    expect((await api().post(`/api/v1/stock/transfers/${t.body.id}/receive`).set(auth(o.token))).status).toBe(200);
    expect((await api().post(`/api/v1/stock/transfers/${t.body.id}/receive`).set(auth(o.token))).status).toBe(409);
    s = await stock(o.token, p.id);
    expect(s.stock.find((x: { warehouseId: string }) => x.warehouseId === o.warehouseId).qtyMilli).toBe(8_000);

    const c = await api().post('/api/v1/stock/counts').set(auth(o.token)).send({ warehouseId: o.warehouseId });
    expect(c.status).toBe(201);
    const idx = c.body.lines.findIndex((l: { productId: string }) => l.productId === p.id);
    await api().patch(`/api/v1/stock/counts/${c.body.id}`).set(auth(o.token)).send({ lines: [{ index: idx, countedQtyMilli: 7_000 }] });
    const posted = await api().post(`/api/v1/stock/counts/${c.body.id}/post`).set(auth(o.token));
    expect(posted.status).toBe(200);
    expect(posted.body.adjustment.lines[0].qtyMilli).toBe(-1_000);
    s = await stock(o.token, p.id);
    expect(s.stock.reduce((a: number, x: { qtyMilli: number }) => a + x.qtyMilli, 0)).toBe(19_000);
    expect(await tb(o.token)).toBe(true);
  });

  it('runs a purchase order through approval and partial receipt', async () => {
    const o = await businessOrg();
    const p = await product(o.token, { name: 'Steel rod', salePriceMinor: 90_000, taxRate: 1800, kind: 'raw_material' });
    const sup = await api().post('/api/v1/suppliers').set(auth(o.token)).send({ name: 'Salem Steels' });
    const po = await api().post('/api/v1/purchase-orders').set(auth(o.token)).send({ supplierId: sup.body.id, branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 100_000, unitPriceMinor: 70_000 }], submit: true });
    expect(po.status).toBe(201);
    expect(po.body.status).toBe('pending_approval');
    const early = await api().post('/api/v1/purchases').set(auth(o.token)).send({ supplierId: sup.body.id, branchId: o.branchId, purchaseOrderId: po.body.id, lines: [{ productId: p.id, qtyMilli: 40_000, unitPriceMinor: 70_000 }] });
    expect(early.status).toBe(409);
    expect((await api().post(`/api/v1/purchase-orders/${po.body.id}/approve`).set(auth(o.token))).status).toBe(200);
    const part = await api().post('/api/v1/purchases').set(auth(o.token)).send({ supplierId: sup.body.id, branchId: o.branchId, purchaseOrderId: po.body.id, lines: [{ productId: p.id, qtyMilli: 40_000, unitPriceMinor: 70_000 }] });
    expect(part.status).toBe(201);
    const after = await api().get(`/api/v1/purchase-orders/${po.body.id}`).set(auth(o.token));
    expect(after.body.status).toBe('partially_received');
    const ret = await api().post(`/api/v1/purchases/${part.body.id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 5_000 }], reason: 'Rusted' });
    expect(ret.status).toBe(201);
    expect((await stock(o.token, p.id)).stock[0].qtyMilli).toBe(35_000);
    expect(await tb(o.token)).toBe(true);
  });
});

describe('restaurant', () => {
  it('takes a table order, sends KOTs, moves items through the kitchen, splits and bills', async () => {
    const o = await businessOrg();
    const rice = await product(o.token, { name: 'Basmati rice', kind: 'ingredient', unit: 'kg', salePriceMinor: 0, purchasePriceMinor: 12_000 });
    await openingStock(o.token, o.warehouseId, [{ productId: rice.id, qtyMilli: 10_000, unitCostMinor: 12_000 }]);
    const biryani = await product(o.token, { name: 'Veg biryani', kind: 'menu_item', salePriceMinor: 22_000, taxRate: 500, trackInventory: false, menu: { station: 'Main kitchen', foodType: 'veg', modifiers: [{ name: 'Extra raita', priceMinor: 3_000 }] } });
    const tea = await product(o.token, { name: 'Masala tea', kind: 'menu_item', salePriceMinor: 3_000, taxRate: 500, trackInventory: false, menu: { station: 'Beverages', foodType: 'veg' } });
    expect((await api().put(`/api/v1/products/${biryani.id}/recipe`).set(auth(o.token)).send({ ingredients: [{ productId: rice.id, qtyMilli: 250 }] })).status).toBe(200);

    const floor = await api().post('/api/v1/restaurant/floors').set(auth(o.token)).send({ branchId: o.branchId, name: 'Ground' });
    const t1 = await api().post('/api/v1/restaurant/tables').set(auth(o.token)).send({ branchId: o.branchId, floorId: floor.body.id, name: 'T1', seats: 4 });
    const order = await api().post('/api/v1/restaurant/orders').set(auth(o.token)).send({ branchId: o.branchId, type: 'dine_in', tableId: t1.body.id, covers: 2, items: [{ productId: biryani.id, qtyMilli: 2000, modifiers: ['Extra raita'] }, { productId: tea.id, qtyMilli: 2000 }] });
    expect(order.status).toBe(201);
    const dup = await api().post('/api/v1/restaurant/orders').set(auth(o.token)).send({ branchId: o.branchId, type: 'dine_in', tableId: t1.body.id });
    expect(dup.status).toBe(409);

    const early = await api().post(`/api/v1/restaurant/orders/${order.body.id}/bill`).set(auth(o.token)).send({ payments: [] });
    expect(early.status).toBe(409);
    const kot = await api().post(`/api/v1/restaurant/orders/${order.body.id}/kot`).set(auth(o.token));
    expect(kot.status).toBe(200);
    expect(kot.body.kots.map((k: { station: string }) => k.station).sort()).toEqual(['Beverages', 'Main kitchen']);

    const kds = await api().get(`/api/v1/restaurant/kitchen?branchId=${o.branchId}&station=Main kitchen`).set(auth(o.token));
    expect(kds.body.tickets).toHaveLength(1);
    const item = kds.body.tickets[0].items[0];
    expect((await api().post(`/api/v1/restaurant/kitchen/${order.body.id}/items/${item.id}`).set(auth(o.token)).send({ status: 'ready' })).status).toBe(200);
    expect((await api().post(`/api/v1/restaurant/kitchen/${order.body.id}/items/${item.id}`).set(auth(o.token)).send({ status: 'preparing' })).status).toBe(409);

    // split: bill the tea separately first
    const detail = await api().get(`/api/v1/restaurant/orders/${order.body.id}`).set(auth(o.token));
    expect(detail.body.amountMinor).toBe(2 * 25_000 + 2 * 3_000);
    const teaId = detail.body.items.find((i: { name: string }) => i.name === 'Masala tea').id;
    const b1 = await api().post(`/api/v1/restaurant/orders/${order.body.id}/bill`).set(auth(o.token)).send({ itemIds: [teaId], payments: [{ method: 'upi', amountMinor: 6_000 }] });
    expect(b1.status).toBe(201);
    expect(b1.body.totalMinor).toBe(6_000);
    let floorView = await api().get(`/api/v1/restaurant/floor?branchId=${o.branchId}`).set(auth(o.token));
    expect(floorView.body.tables[0].status).toBe('occupied');
    const b2 = await api().post(`/api/v1/restaurant/orders/${order.body.id}/bill`).set(auth(o.token)).send({ payments: [{ method: 'cash', amountMinor: 50_000 }] });
    expect(b2.status).toBe(201);
    expect(b2.body.lines[0].name).toBe('Veg biryani + Extra raita');
    floorView = await api().get(`/api/v1/restaurant/floor?branchId=${o.branchId}`).set(auth(o.token));
    expect(floorView.body.tables[0].status).toBe('free');
    // recipe consumption: 2 biryani × 250 g
    expect((await stock(o.token, rice.id)).stock[0].qtyMilli).toBe(9_500);
    const fc = await api().get('/api/v1/restaurant/food-cost').set(auth(o.token));
    expect(fc.body.items.find((i: { name: string }) => i.name === 'Veg biryani').costMinor).toBe(3_000);
    expect(await tb(o.token)).toBe(true);
  });
});

describe('manufacturing', () => {
  it('plans a work order from a BOM, issues material, records output with rejects, and keeps WIP balanced', async () => {
    const o = await businessOrg();
    const steel = await product(o.token, { name: 'MS sheet 2mm', kind: 'raw_material', unit: 'kg', purchasePriceMinor: 8_000 });
    const bolt = await product(o.token, { name: 'Bolt M8', kind: 'raw_material', purchasePriceMinor: 500 });
    const bracket = await product(o.token, { name: 'Mounting bracket', kind: 'finished_good', salePriceMinor: 30_000, taxRate: 1800 });
    await openingStock(o.token, o.warehouseId, [{ productId: steel.id, qtyMilli: 100_000, unitCostMinor: 8_000 }, { productId: bolt.id, qtyMilli: 500_000, unitCostMinor: 500 }]);
    const bom = await api().post('/api/v1/boms').set(auth(o.token)).send({ productId: bracket.id, components: [{ productId: steel.id, qtyMilli: 1_500 }, { productId: bolt.id, qtyMilli: 4_000 }], operations: [{ name: 'Cutting', minutes: 5, costMinor: 1_000 }, { name: 'Welding', minutes: 10, costMinor: 2_000 }] });
    expect(bom.status).toBe(201);
    const wo = await api().post('/api/v1/work-orders').set(auth(o.token)).send({ branchId: o.branchId, bomId: bom.body.id, plannedQtyMilli: 20_000 });
    expect(wo.status).toBe(201);
    expect(wo.body.materials.map((m: { requiredQtyMilli: number }) => m.requiredQtyMilli)).toEqual([30_000, 80_000]);
    expect((await api().post(`/api/v1/work-orders/${wo.body.id}/issue`).set(auth(o.token)).send({})).status).toBe(409);
    expect((await api().post(`/api/v1/work-orders/${wo.body.id}/release`).set(auth(o.token))).status).toBe(200);
    const issued = await api().post(`/api/v1/work-orders/${wo.body.id}/issue`).set(auth(o.token)).send({});
    expect(issued.status).toBe(200);
    expect(issued.body.materialCostMinor).toBe(30 * 8_000 + 80 * 500);
    const out = await api().post(`/api/v1/work-orders/${wo.body.id}/produce`).set(auth(o.token)).send({ goodQtyMilli: 18_000, rejectedQtyMilli: 2_000, complete: true });
    expect(out.status).toBe(200);
    expect(out.body.status).toBe('completed');
    expect(out.body.absorbedCostMinor).toBe(out.body.materialCostMinor);
    expect((await stock(o.token, bracket.id)).stock[0].qtyMilli).toBe(18_000);
    const accounts = await api().get('/api/v1/accounts').set(auth(o.token));
    expect(accounts.body.items.find((a: { code: string }) => a.code === '1210').balanceMinor).toBe(0);
    expect(accounts.body.items.find((a: { code: string }) => a.code === '5300').balanceMinor).toBe(28_000);
    expect(await tb(o.token)).toBe(true);
  });
});

describe('service jobs', () => {
  it('takes a job card through repair and delivers it with an invoice for parts and labour', async () => {
    const o = await businessOrg();
    const part = await product(o.token, { name: 'Compressor relay', salePriceMinor: 45_000, taxRate: 1800, priceIncludesTax: false });
    await openingStock(o.token, o.warehouseId, [{ productId: part.id, qtyMilli: 5_000, unitCostMinor: 25_000 }]);
    const job = await api().post('/api/v1/jobs').set(auth(o.token)).send({ branchId: o.branchId, customer: { name: 'Ravi Kumar', phone: '9443300011' }, asset: { kind: 'Refrigerator', brand: 'LG', model: 'GL-T292', serialNo: 'lgf-778812' }, complaint: 'Not cooling', slaHours: 48, parts: [{ productId: part.id, qtyMilli: 1000 }], labour: [{ name: 'Gas refill and relay replacement', hoursMilli: 1000, unitPriceMinor: 60_000 }] });
    if (job.status !== 201) console.log('DBG', JSON.stringify(job.body));
    expect(job.status).toBe(201);
    expect(job.body.estimateMinor).toBe(105_000);
    expect((await api().post(`/api/v1/jobs/${job.body.id}/deliver`).set(auth(o.token)).send({ payments: [] })).status).toBe(409);
    expect((await api().post(`/api/v1/jobs/${job.body.id}/status`).set(auth(o.token)).send({ status: 'delivered' })).status).toBe(422);
    for (const s of ['diagnosed', 'in_progress', 'ready']) expect((await api().post(`/api/v1/jobs/${job.body.id}/status`).set(auth(o.token)).send({ status: s })).status).toBe(200);
    // the billing screen's preview must quote exactly what the invoice will charge (GST on tax-exclusive labour included) without creating an invoice
    const quote = await api().post(`/api/v1/jobs/${job.body.id}/deliver`).set(auth(o.token)).send({ preview: true });
    expect(quote.status).toBe(200);
    expect(quote.body.totalMinor).toBe(123_900);
    expect((await api().get(`/api/v1/jobs/${job.body.id}`).set(auth(o.token))).body.job.status).toBe('ready');
    const inv = await api().post(`/api/v1/jobs/${job.body.id}/deliver`).set(auth(o.token)).send({ payments: [{ method: 'upi', amountMinor: 123_900 }] });
    expect(inv.status).toBe(201);
    expect(inv.body.totalMinor).toBe(123_900);
    expect((await stock(o.token, part.id)).stock[0].qtyMilli).toBe(4_000);
    const j = await api().get(`/api/v1/jobs/${job.body.id}`).set(auth(o.token));
    expect(j.body.job.status).toBe('delivered');
    expect(j.body.job.invoiceNumber).toBe(inv.body.number);
  });

  it('delivers a tailoring job with a GST invoice for the work, and refuses delivery before it is ready', async () => {
    const o = await businessOrg();
    const cust = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: 'Meera Srinivasan', phone: '9790023456' });
    expect(cust.status).toBe(201);
    const alt = await api().post('/api/v1/alterations').set(auth(o.token)).send({
      branchId: o.branchId, customerId: cust.body.id, kind: 'stitching', dueDate: '2030-01-10', advanceMinor: 30_000,
      items: [{ garment: 'Soft silk blouse', work: 'Boat neck, three-quarter sleeves', chargeMinor: 75_000 }, { garment: 'Saree', work: 'Fall & pico', chargeMinor: 15_000 }],
    });
    expect(alt.status).toBe(201);
    const id = alt.body.id;
    // 'delivered' cannot be set by a plain status change; it must go through billing
    expect((await api().post(`/api/v1/alterations/${id}/status`).set(auth(o.token)).send({ status: 'delivered' })).status).toBe(422);
    expect((await api().post(`/api/v1/alterations/${id}/deliver`).set(auth(o.token)).send({ payments: [] })).status).toBe(409);
    for (const s of ['in_progress', 'ready']) expect((await api().post(`/api/v1/alterations/${id}/status`).set(auth(o.token)).send({ status: s })).status).toBe(200);
    const quote = await api().post(`/api/v1/alterations/${id}/deliver`).set(auth(o.token)).send({ preview: true });
    expect(quote.status).toBe(200);
    expect(quote.body.totalMinor).toBe(90_000); // charges are GST-inclusive customer prices
    expect(quote.body.advanceMinor).toBe(30_000);
    const inv = await api().post(`/api/v1/alterations/${id}/deliver`).set({ ...auth(o.token), 'idempotency-key': `alt-${id}` }).send({ payments: [{ method: 'cash', amountMinor: 90_000 }] });
    expect(inv.status).toBe(201);
    expect(inv.body.totalMinor).toBe(90_000);
    expect(inv.body.lines.map((l: { name: string }) => l.name)).toEqual(['Soft silk blouse — Boat neck, three-quarter sleeves', 'Saree — Fall & pico']);
    expect(inv.body.lines[0].taxRate).toBe(500);
    // a retry with the same key returns the same invoice instead of billing twice
    const again = await api().post(`/api/v1/alterations/${id}/deliver`).set({ ...auth(o.token), 'idempotency-key': `alt-${id}` }).send({ payments: [{ method: 'cash', amountMinor: 90_000 }] });
    expect([201, 409]).toContain(again.status);
    if (again.status === 201) expect(again.body.number).toBe(inv.body.number);
    const list = await api().get('/api/v1/alterations').set(auth(o.token)).query({ status: 'delivered' });
    expect(list.body.items[0].billInvoiceNumber).toBe(inv.body.number);
    expect(await tb(o.token)).toBe(true);
  });
});

describe('HR and payroll', () => {
  it('marks attendance, approves leave, runs payroll with statutory deductions, and books it', async () => {
    const o = await businessOrg();
    const e1 = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Divya S', joinDate: '2025-01-10', designation: 'Cashier', department: 'Store', monthlyCtcMinor: 1_800_000 });
    const e2 = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Karthik R', joinDate: '2024-06-01', designation: 'Store manager', department: 'Store', monthlyCtcMinor: 4_500_000 });
    expect(e1.status).toBe(201);
    const period = new Date(Date.now() - 32 * 86_400_000).toISOString().slice(0, 7);
    const att = await api().post('/api/v1/attendance').set(auth(o.token)).send({ date: `${period}-03`, entries: [{ employeeId: e1.body.id, status: 'absent' }, { employeeId: e2.body.id, status: 'present', checkIn: '09:30', checkOut: '18:30' }] });
    if (att.status !== 200) console.log('DBG', JSON.stringify(att.body));
    expect(att.status).toBe(200);
    const leave = await api().post('/api/v1/leave').set(auth(o.token)).send({ employeeId: e2.body.id, type: 'casual', from: `${period}-10`, to: `${period}-11`, reason: 'Family function' });
    expect(leave.status).toBe(201);
    expect((await api().post(`/api/v1/leave/${leave.body.id}/approve`).set(auth(o.token)).send({})).status).toBe(200);
    const emp2 = await api().get(`/api/v1/employees/${e2.body.id}`).set(auth(o.token));
    expect(emp2.body.employee.leaveBalance.casual).toBe(10_000);

    const run = await api().post('/api/v1/payroll/runs').set(auth(o.token)).send({ period });
    expect(run.status).toBe(201);
    expect(run.body.employeeCount).toBe(2);
    const dup = await api().post('/api/v1/payroll/runs').set(auth(o.token)).send({ period });
    expect(dup.status).toBe(409);
    const detail = await api().get(`/api/v1/payroll/runs/${run.body.id}`).set(auth(o.token));
    const divya = detail.body.payslips.find((p: { employee: { name: string } }) => p.employee.name === 'Divya S');
    expect(divya.lopDaysMilli).toBe(1000);
    expect(divya.deductions.some((d: { code: string }) => d.code === 'ESI')).toBe(true);
    const karthik = detail.body.payslips.find((p: { employee: { name: string } }) => p.employee.name === 'Karthik R');
    expect(karthik.lopDaysMilli).toBe(0); // paid casual leave
    expect(karthik.deductions.find((d: { code: string }) => d.code === 'PF').amountMinor).toBe(180_000);

    expect((await api().post(`/api/v1/payroll/runs/${run.body.id}/approve`).set(auth(o.token))).status).toBe(200);
    expect((await api().post(`/api/v1/payroll/runs/${run.body.id}/pay`).set(auth(o.token)).send({ method: 'bank' })).status).toBe(200);
    const accounts = await api().get('/api/v1/accounts').set(auth(o.token));
    expect(accounts.body.items.find((a: { code: string }) => a.code === '2300').balanceMinor).toBe(0);
    expect(accounts.body.items.find((a: { code: string }) => a.code === '6000').balanceMinor).toBe(run.body.grossMinor);
    expect(await tb(o.token)).toBe(true);
  });
});

describe('printing and reports', () => {
  it('snapshots the template version on invoices and returns ESC/POS bytes', async () => {
    const o = await businessOrg();
    const tpl = await api().get('/api/v1/print/templates').set(auth(o.token));
    expect(tpl.body.items.length).toBeGreaterThanOrEqual(6);
    const p = await product(o.token, { name: 'Pen', salePriceMinor: 1_000, taxRate: 1800 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 500 }]);
    const s = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 1_000 }] });
    expect(s.body.template.version).toBe(1);
    const def = tpl.body.items.find((t: { id: string }) => t.id === s.body.template.id);
    const saved = await api().put(`/api/v1/print/templates/${def.id}`).set(auth(o.token)).send({ name: def.name, paper: def.paper, settings: { ...def.settings, footer: { ...def.settings.footer, note: 'New footer' } }, isDefault: true });
    expect(saved.status).toBe(200);
    expect(saved.body.version).toBe(2);
    const view = await api().get(`/api/v1/print/sales/${s.body.id}`).set(auth(o.token));
    expect(view.body.template.version).toBe(1);
    expect(view.body.template.settings.footer.note).not.toBe('New footer');
    const esc = await api().get(`/api/v1/print/sales/${s.body.id}/escpos?width=58`).set(auth(o.token));
    expect(esc.status).toBe(200);
    const bytes = Buffer.from(esc.body.bytes, 'base64');
    expect(bytes[0]).toBe(0x1b);
    expect(bytes.toString('latin1')).toContain(s.body.number);
  });

  it('exports reports as CSV with formula-injection protection', async () => {
    const o = await businessOrg();
    const c = await api().post('/api/v1/customers').set(auth(o.token)).send({ name: '=HYPERLINK("x")' });
    const p = await product(o.token, { name: 'Notebook', salePriceMinor: 5_000, taxRate: 1200 });
    await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 3_000 }]);
    await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, customerId: c.body.id, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 5_000 }] });
    const csv = await api().get('/api/v1/reports/sales-register?format=csv').set(auth(o.token));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    const dash = await api().get('/api/v1/dashboard').set(auth(o.token));
    expect(dash.body.today.salesMinor).toBe(5_000);
    expect(dash.body.days).toHaveLength(14);
  });
});

describe('tenant isolation for business data', () => {
  it('never exposes another organisation’s products, invoices or reports', async () => {
    const a = await businessOrg();
    const b = await businessOrg();
    const p = await product(a.token, { name: 'Secret item', salePriceMinor: 1_000, taxRate: 0 });
    await openingStock(a.token, a.warehouseId, [{ productId: p.id, qtyMilli: 1000, unitCostMinor: 500 }]);
    const s = await api().post('/api/v1/sales').set(auth(a.token)).send({ branchId: a.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 1_000 }] });
    expect((await api().get(`/api/v1/products/${p.id}`).set(auth(b.token))).status).toBe(404);
    expect((await api().get(`/api/v1/sales/${s.body.id}`).set(auth(b.token))).status).toBe(404);
    expect((await api().get('/api/v1/products?q=Secret').set(auth(b.token))).body.items).toHaveLength(0);
    expect((await api().get(`/api/v1/print/sales/${s.body.id}`).set(auth(b.token))).status).toBe(404);
    const csv = await api().get('/api/v1/reports/sales-register?format=csv').set(auth(b.token));
    expect(csv.text).not.toContain(s.body.number);
    // B cannot bill A's product or bill into A's branch
    expect((await api().post('/api/v1/sales').set(auth(b.token)).send({ branchId: b.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [] })).status).toBe(422);
    expect((await api().post('/api/v1/sales').set(auth(b.token)).send({ branchId: a.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [] })).status).toBe(404);
  });
});
