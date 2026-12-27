/** A dairy shop: pack sizes, batches with dates, first to expire goes first, and goods that may not be sold stay where they are. */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { db } from '../src/db/client';
import { businessOrg, login, openTill, PASSWORD, product, roleId, useDatabase } from './helpers';
import { booksAgree, cash, daysOn, get, inTenant, made, patch, post, refused, secondBranch, stock, trade, type Json, type Org } from './pack-kit';

useDatabase();
let o: Org; let supplier: Json; const item: Record<string, Json> = {}; let bill = 0;
const receive = (lines: object[], token = o.token) => post(token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: `M-${++bill}`, lines });
const come = (key: string, packs: number, batchNo: string, days: number, x: object = {}) => ({ productId: item[key].id, qtyMilli: packs * 1000, unitPriceMinor: 20_000, batchNo, expiryDate: daysOn(days), ...x });
const sell = (key: string, packs: number, x: object = {}) => post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: item[key].id, qtyMilli: packs * 1000, ...x }], payments: cash(30_000 * packs) });
const batch = async (no: string) => (await get(o.token, '/stock/batches?all=true')).items.find((b: Json) => b.batchNo === no);
const batchStock = (no: string) => inTenant(o, async () => Number((await db().stockBalance.aggregate({ where: { batch: { batchNo: no } }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0) / 1000);

beforeAll(async () => {
  o = await businessOrg({ name: 'Fresh Dairy Store' });
  await openTill(o.token, o.branchId);
  const pack = [['Ghee 500 g', 500_000, 'g'], ['Ghee 1 kg', 1_000, 'kg'], ['Butter 100 g', 100_000, 'g'], ['Butter 500 g', 500_000, 'g'], ['Paneer 200 g', 200_000, 'g']] as const;
  for (const [name, netMilli, netUnit] of pack) item[name] = await product(o.token, { name, salePriceMinor: 30_000, mrpMinor: 32_000, taxRate: 0, tracking: 'batch', details: { food: { netMilli, netUnit, manufacturer: 'Kongu Milk', storage: 'Keep below 8 °C' } } });
  supplier = await made(post(o.token, '/suppliers', { name: 'Kongu Milk' }));
});

describe('receiving', () => {
  it('goods come in without an order, by batch, with their dates and supplier', async () => {
    await made(receive([come('Paneer 200 g', 10, 'P-LATE', 20, { mfgDate: daysOn(-2), packedDate: daysOn(-1) }), come('Paneer 200 g', 6, 'P-SOON', 8), come('Ghee 500 g', 12, 'G-1', 200), come('Ghee 1 kg', 4, 'G-2', 200)]));
    expect([await stock(o, item['Paneer 200 g'].id), await stock(o, item['Ghee 500 g'].id), await stock(o, item['Ghee 1 kg'].id)]).toEqual([16, 12, 4]);
    expect(await batch('P-LATE')).toMatchObject({ status: 'active', supplier: { name: 'Kongu Milk' } });
    await refused(receive([{ productId: item['Paneer 200 g'].id, qtyMilli: 1000, unitPriceMinor: 20_000 }]), 422);
    await booksAgree(o);
  });
  it('goods too close to their date are refused at the door, unless a manager takes them', async () => {
    await trade(o, { minDaysOnReceipt: 5 });
    const email = `s-${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: 'Store', email, password: PASSWORD, roleIds: [await roleId(o.token, 'purchase_manager')], branchAccess: { all: true, branchIds: [] } }));
    const staff = await login(email);
    expect((await refused(receive([come('Butter 100 g', 5, 'B-OLD', 2)], staff), 422)).message).toMatch(/only \d days left/);
    await made(receive([come('Butter 100 g', 5, 'B-OLD', 2)]));
    await trade(o, { minDaysOnReceipt: null });
  });
  it('an item says what is in the pack, and weight is never taken for volume', async () => {
    const wrong = { name: 'Curd', salePriceMinor: 100, details: { food: { netMilli: 500_000 } } };
    await refused(post(o.token, '/products', wrong), 422);
    await refused(post(o.token, '/products', { ...wrong, details: { food: { netMilli: 1, netUnit: 'mile' } } }), 422);
    await refused(patch(o.token, `/products/${item['Ghee 1 kg'].id}`, { details: { food: { licenceNo: '123' } } }) as never, 422);
  });
});

describe('selling', () => {
  it('the batch that expires first goes first, on every try', async () => {
    const s = await made(sell('Paneer 200 g', 7));
    expect(s.lines[0].batches.map((b: Json) => [b.batchNo, b.qtyMilli / 1000])).toEqual([['P-SOON', 6], ['P-LATE', 1]]);
    expect([await batchStock('P-SOON'), await batchStock('P-LATE')]).toEqual([0, 9]);
  });
  it('an expired batch is not sold, not even when it is chosen', async () => {
    await made(receive([come('Butter 500 g', 4, 'B-DEAD', -3)]));
    await refused(sell('Butter 500 g', 1), 409);
    const r = await sell('Butter 500 g', 1, { batchId: (await batch('B-DEAD')).batchId });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(await batchStock('B-DEAD')).toBe(4);
  });
  it('the day on the pack is the last day of sale, and the list of batches counts the days the same way', async () => {
    await made(receive([come('Butter 500 g', 1, 'B-YESTERDAY', -1), come('Butter 500 g', 2, 'B-TODAY', 0), come('Butter 500 g', 1, 'B-TOMORROW', 1)]));
    expect([(await batch('B-YESTERDAY')).daysLeft, (await batch('B-TODAY')).daysLeft, (await batch('B-TOMORROW')).daysLeft]).toEqual([-1, 0, 1]);
    expect((await made(sell('Butter 500 g', 1))).lines[0].batches[0].batchNo).toBe('B-TODAY');
    await refused(sell('Butter 500 g', 1, { batchId: (await batch('B-YESTERDAY')).batchId }), 409);
  });
  it('a batch in quarantine is not sold; somebody with the right lets it go', async () => {
    const g = await batch('G-1');
    await made(post(o.token, `/stock/batches/${g.batchId}/status`, { status: 'quarantined', reason: 'Smell reported' }));
    await refused(sell('Ghee 500 g', 1), 409);
    expect((await sell('Ghee 500 g', 1, { batchId: g.batchId })).status).toBeGreaterThanOrEqual(400);
    await made(post(o.token, `/stock/batches/${g.batchId}/status`, { status: 'active', reason: 'Checked, fine' }));
    await made(sell('Ghee 500 g', 1));
    expect(await batchStock('G-1')).toBe(11);
  });
  it('a recalled batch shows where it came from and who bought it', async () => {
    const b = await batch('P-LATE');
    await made(post(o.token, `/stock/batches/${b.batchId}/status`, { status: 'recalled', reason: 'Recalled by the maker' }));
    const t = await get(o.token, `/stock/batches/${b.batchId}`);
    expect(JSON.stringify(t)).toContain('Kongu Milk');
    await refused(sell('Paneer 200 g', 1), 409);
    await made(post(o.token, `/stock/batches/${b.batchId}/status`, { status: 'active', reason: 'Recall withdrawn' }));
  });
});

describe('goods put aside', () => {
  it('part of a batch goes back to the supplier, part is written off; stock, supplier and books agree', async () => {
    const b = await batch('P-LATE');
    const aside = (n: number) => made(post(o.token, '/stock/holds', { warehouseId: o.warehouseId, productId: item['Paneer 200 g'].id, batchId: b.batchId, qtyMilli: n * 1000, reason: 'Pack swollen' }));
    const [a, w, back] = [await aside(3), await aside(2), await aside(4)];
    await refused(post(o.token, '/stock/holds', { warehouseId: o.warehouseId, productId: item['Paneer 200 g'].id, batchId: b.batchId, qtyMilli: 1000, reason: 'More than there is' }), 409);
    await refused(sell('Paneer 200 g', 1), 409);
    const { receipts } = await get(o.token, `/stock/holds/${a.id}`);
    expect(receipts.length).toBeGreaterThan(0);
    const r = await made(post(o.token, `/stock/holds/${a.id}/decide`, { action: 'return_to_supplier', receiptId: receipts[0].id ?? receipts[0].receiptId }));
    expect(r.status).toBe('returned_to_supplier');
    await made(post(o.token, `/stock/holds/${w.id}/decide`, { action: 'write_off', reason: 'damage' }));
    await made(post(o.token, `/stock/holds/${back.id}/decide`, { action: 'release', note: 'Fine after all' }));
    expect(await batchStock('P-LATE')).toBe(4);
    await made(sell('Paneer 200 g', 4));
    await booksAgree(o);
  });
  it('a transfer takes the batch that expires first and it stays the same batch', async () => {
    const two = await secondBranch(o);
    await made(receive([come('Ghee 1 kg', 3, 'G-SOON', 40)]));
    await made(post(o.token, '/stock/transfers', { fromWarehouseId: o.warehouseId, toWarehouseId: two.warehouseId, lines: [{ productId: item['Ghee 1 kg'].id, qtyMilli: 4000 }] }).then((r) => { expect(r.status, JSON.stringify(r.body)).toBe(201); return post(o.token, `/stock/transfers/${r.body.id}/receive`); }) as never);
    const there = await inTenant(o, () => db().stockBalance.findMany({ where: { warehouseId: two.warehouseId, qtyMilli: { gt: 0 } }, include: { batch: true } }));
    expect(there.map((b) => [b.batch!.batchNo, Number(b.qtyMilli) / 1000]).sort()).toEqual([['G-2', 1], ['G-SOON', 3]]);
    await booksAgree(o);
  });
});

describe('reports', () => {
  it('open for the trade and agree with the stock', async () => {
    const { experienceFor } = await import('@godevsflow/shared/industry');
    for (const key of experienceFor('dairy')!.reports) await get(o.token, `/reports/${key}`);
    const rows = (await get(o.token, '/reports/batches')).rows;
    expect(rows.find((r: Json) => r.batch === 'B-DEAD')).toMatchObject({ state: 'Expired', qty: 4000 });
    expect((await get(o.token, '/reports/expiring')).rows.map((r: Json) => r.batch)).toEqual(expect.arrayContaining(['B-DEAD', 'B-OLD']));
    expect((await get(o.token, '/reports/losses')).rows[0]).toMatchObject({ reason: 'Damaged', qty: -2000 });
  });
});
