/** Exchanges, claims with suppliers, and bringing in an item list. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, openingStock, openTill, PASSWORD, product, roleId, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Org = Awaited<ReturnType<typeof businessOrg>>;
const V = '/api/v1';
const get = (t: string, p: string) => api().get(V + p).set(auth(t));
const read = async (t: string, p: string): Promise<Json> => { const x = await get(t, p); expect(x.status, JSON.stringify(x.body)).toBe(200); return x.body; };
const post = (t: string, p: string, b: object = {}, h: Record<string, string> = {}) => api().post(V + p).set(auth(t)).set(h).send(b);
const made = async (r: ReturnType<typeof post>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };
const inTenant = <T>(o: Org, fn: () => Promise<T>) => runWithTenant({ organizationId: o.orgId }, fn);
const balance = async (o: Org, code: string) => (await read(o.token, '/accounts')).items.find((a: Json) => a.code === code)?.balanceMinor ?? 0;
const stock = (o: Org, productId: string) => inTenant(o, async () => (await db().stockBalance.findFirst({ where: { productId } }))?.qtyMilli ?? 0);
const books = (o: Org) => inTenant(o, async () => { const r = await db().journalLine.aggregate({ _sum: { debitMinor: true, creditMinor: true } }); expect(Number(r._sum.debitMinor)).toBe(Number(r._sum.creditMinor)); });
const counts = (o: Org) => inTenant(o, async () => [await db().salesInvoice.count(), await db().journalEntry.count(), await db().stockMovement.count()]);
async function staff(o: Org, key: string, access: { all: boolean; branchIds: string[] } = { all: true, branchIds: [] }) {
  const email = `s-${randomUUID().slice(0, 8)}@example.test`;
  await made(post(o.token, '/users', { name: key, email, password: PASSWORD, roleIds: [await roleId(o.token, key)], branchAccess: access }));
  return login(email);
}

describe('exchange in one step', () => {
  async function shop() {
    const o = await businessOrg();
    const make = async (name: string, salePriceMinor: number) => { const p = await product(o.token, { name, salePriceMinor, taxRate: 500 }); await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 30_000 }]); return p; };
    const [a, dear, cheap] = [await make('Shirt M', 100_000), await make('Jacket', 150_000), await make('Cap', 40_000)];
    const bill = (extra: object = {}, qtyMilli = 1000) => made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: a.id, qtyMilli }], payments: [{ method: 'cash', amountMinor: (100_000 * qtyMilli) / 1000 }], ...extra }));
    const back = { returned: [{ index: 0, qtyMilli: 1000 }], reason: 'Wrong size' };
    return { o, a, dear, cheap, bill, back };
  }

  it('for dearer goods: the walk-in customer pays only the difference', async () => {
    const { o, a, dear, bill, back } = await shop();
    const inv = await bill();
    const lines = [{ productId: dear.id, qtyMilli: 1000 }];
    const before = await counts(o);
    expect(await made(post(o.token, `/sales/${inv.id}/exchange/preview`, { ...back, lines }))).toEqual({ creditMinor: 100_000, totalMinor: 150_000, toPayMinor: 50_000, toGiveBackMinor: 0 });
    expect(await counts(o)).toEqual(before);
    const key = { 'idempotency-key': randomUUID() };
    const x = await made(post(o.token, `/sales/${inv.id}/exchange`, { ...back, lines, payments: [{ method: 'upi', amountMinor: 50_000 }] }, key));
    expect(x.creditNote).toMatchObject({ kind: 'credit_note', totalMinor: 100_000, balanceMinor: 0 });
    expect(x.sale).toMatchObject({ totalMinor: 150_000, paidMinor: 150_000, balanceMinor: 0, status: 'paid' });
    expect(x.sale.payments).toEqual([expect.objectContaining({ method: 'credit_note', amountMinor: 100_000, creditNoteId: x.creditNote.id }), expect.objectContaining({ method: 'upi', amountMinor: 50_000 })]);
    const saved = await counts(o);
    const again = await made(post(o.token, `/sales/${inv.id}/exchange`, { ...back, lines, payments: [{ method: 'upi', amountMinor: 50_000 }] }, key));
    expect([again.sale.id, again.creditNote.id]).toEqual([x.sale.id, x.creditNote.id]);
    expect(await counts(o)).toEqual(saved);
    expect([await stock(o, a.id), await stock(o, dear.id)]).toEqual([10_000, 9000]);
    expect(await balance(o, '2200')).toBe(0);
    await books(o);
    // Its credit could never be used again, so the new bill is corrected with a return.
    expect((await post(o.token, `/sales/${x.sale.id}/void`, { reason: 'Mistake' })).status).toBe(409);
    await made(post(o.token, `/sales/${x.sale.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'upi', reason: 'Changed mind' }));
    await books(o);
  });

  it('for cheaper goods: cash comes back only out of an open drawer, and the shift counts it', async () => {
    const { o, cheap, bill, back } = await shop();
    const inv = await bill();
    const lines = [{ productId: cheap.id, qtyMilli: 1000 }];
    const before = await counts(o);
    const refused = await post(o.token, `/sales/${inv.id}/exchange`, { ...back, lines, refundMethod: 'cash' });
    expect(refused.status).toBe(409);
    expect(await counts(o)).toEqual(before);
    await openTill(o.token, o.branchId);
    const x = await made(post(o.token, `/sales/${inv.id}/exchange`, { ...back, lines, refundMethod: 'cash' }));
    expect(x).toMatchObject({ givenBackMinor: 60_000, storeCreditMinor: 0, creditNote: { balanceMinor: 0 }, sale: { totalMinor: 40_000, balanceMinor: 0 } });
    const shift = (await read(o.token, '/registers')).items[0];
    expect((await read(o.token, `/registers/${shift.id}`)).expectedCashMinor).toBe(-60_000);
    expect(await balance(o, '2200')).toBe(0);
    await books(o);
  });

  it('keeps the difference as store credit only for a customer on file', async () => {
    const { o, cheap, bill, back } = await shop();
    const lines = [{ productId: cheap.id, qtyMilli: 1000 }];
    expect((await post(o.token, `/sales/${(await bill()).id}/exchange`, { ...back, lines, refundMethod: 'store_credit' })).status).toBe(422);
    const c = await made(post(o.token, '/customers', { name: 'Kavitha' }));
    const x = await made(post(o.token, `/sales/${(await bill({ customerId: c.id })).id}/exchange`, { ...back, lines, refundMethod: 'store_credit' }));
    expect(x).toMatchObject({ storeCreditMinor: 60_000, creditNote: { balanceMinor: 60_000 } });
    expect(Math.abs(await balance(o, '2200'))).toBe(60_000);
    await books(o);
  });

  it('is all or nothing, and never gives more than was paid or bought', async () => {
    const { o, dear, bill, back } = await shop();
    const inv = await bill();
    const before = await counts(o);
    const lines = [{ productId: dear.id, qtyMilli: 1000 }];
    // Not paid in full by someone who is not on file; more than was bought; out of stock.
    expect((await post(o.token, `/sales/${inv.id}/exchange`, { ...back, lines })).status).toBeGreaterThanOrEqual(400);
    expect((await post(o.token, `/sales/${inv.id}/exchange`, { ...back, returned: [{ index: 0, qtyMilli: 2000 }], lines, payments: [] })).status).toBe(422);
    expect((await post(o.token, `/sales/${inv.id}/exchange`, { ...back, lines: [{ productId: dear.id, qtyMilli: 99_000 }], payments: [{ method: 'upi', amountMinor: 99 * 150_000 - 100_000 }] })).status).toBeGreaterThanOrEqual(400);
    expect(await counts(o)).toEqual(before);
    // Bought on credit: what was never paid is not credit to spend.
    const c = await made(post(o.token, '/customers', { name: 'Ravi', creditLimitMinor: 10_000_000 }));
    const due = await made(post(o.token, '/sales', { branchId: o.branchId, customerId: c.id, lines: [{ productId: dear.id, qtyMilli: 1000 }], payments: [] }));
    expect((await made(post(o.token, `/sales/${due.id}/exchange/preview`, { ...back, lines: [] }))).creditMinor).toBe(0);
    // Someone else's credit note cannot be used on an ordinary walk-in bill.
    const cn = await made(post(o.token, `/sales/${(await bill({ customerId: c.id })).id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'store_credit', reason: 'Wrong size' }));
    expect((await post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: dear.id, qtyMilli: 1000 }], payments: [{ method: 'credit_note', amountMinor: 100_000, creditNoteId: cn.id }, { method: 'upi', amountMinor: 50_000 }] })).status).toBe(422);
  });

  it('needs the right to refund and to bill, at that branch', async () => {
    const { o, dear, bill, back } = await shop();
    const inv = await bill();
    const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2' }));
    const body = { ...back, lines: [{ productId: dear.id, qtyMilli: 1000 }], payments: [{ method: 'upi', amountMinor: 50_000 }] };
    expect((await post(await staff(o, 'sales_executive'), `/sales/${inv.id}/exchange`, body)).status).toBe(403);
    expect((await post(await staff(o, 'branch_manager', { all: false, branchIds: [b2.id] }), `/sales/${inv.id}/exchange`, body)).status).toBe(404);
    expect((await post((await businessOrg()).token, `/sales/${inv.id}/exchange`, body)).status).toBe(404);
  });
});

describe('claims with suppliers', () => {
  async function setup() {
    const o = await businessOrg();
    const sup = await made(post(o.token, '/suppliers', { name: 'Acme Service', phone: '9842200000' }));
    const p = await product(o.token, { name: 'Phone', salePriceMinor: 1_000_000, tracking: 'serial', warrantyMonths: 12 });
    await made(post(o.token, '/purchases', { supplierId: sup.id, branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000, unitPriceMinor: 800_000, serialNos: ['IMEI1'] }] }));
    return { o, sup, p, body: { branchId: o.branchId, supplierId: sup.id, serialNo: 'imei1', problem: 'Does not charge' } };
  }
  it('follow one unit from open to closed, step by step, with its history', async () => {
    const { o, sup, body } = await setup();
    const key = { 'idempotency-key': 'c1' };
    const c = await made(post(o.token, '/claims', body, key));
    expect(c).toMatchObject({ status: 'open', serialNo: 'IMEI1', productName: 'Phone', supplierName: 'Acme Service', next: ['sent', 'closed'] });
    expect((await made(post(o.token, '/claims', body, key))).id).toBe(c.id);
    expect((await post(o.token, '/claims', body)).status).toBe(409);
    const move = (status: string, extra: object = {}) => post(o.token, `/claims/${c.id}/status`, { status, ...extra });
    expect((await move('approved')).status).toBe(409);
    await made(move('sent', { note: 'By courier', reference: 'RMA-9' }));
    await made(move('approved'));
    expect((await move('closed')).status).toBe(422);
    expect((await move('closed', { result: 'credit' })).status).toBe(422);
    const books = () => inTenant(o, async () => JSON.stringify({ journals: await db().journalEntry.count(), moves: await db().stockMovement.count(), balances: await db().stockBalance.findMany({ select: { id: true, qtyMilli: true }, orderBy: { id: 'asc' } }), owed: (await db().purchaseReceipt.aggregate({ _sum: { balanceMinor: true } }))._sum.balanceMinor }, (_k, v) => (typeof v === 'bigint' ? String(v) : v)));
    const before = await books();
    const done = await made(move('closed', { result: 'replaced', replacementSerialNo: 'imei2' }));
    expect(done).toMatchObject({ status: 'closed', result: 'replaced', replacementSerialNo: 'IMEI2', reference: 'RMA-9', next: [] });
    expect(done.history.map((h: Json) => h.status)).toEqual(['open', 'sent', 'approved', 'closed']);
    expect(await books()).toEqual(before);
    expect((await move('sent')).status).toBe(409);
    expect((await read(o.token, '/claims?status=closed&q=IMEI1')).items).toHaveLength(1);
    expect((await read(o.token, '/claims?status=open')).items).toHaveLength(0);
    await made(post(o.token, '/claims', { ...body, supplierId: sup.id }));
  });
  it('stay in their branch and business, and refuse unknown units', async () => {
    const { o, p, body } = await setup();
    const c = await made(post(o.token, '/claims', body));
    const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2' }));
    const other = await staff(o, 'technician', { all: false, branchIds: [b2.id] });
    expect((await read(other, '/claims')).items).toHaveLength(0);
    expect((await get(other, `/claims/${c.id}`)).status).toBe(404);
    expect((await post(other, `/claims/${c.id}/status`, { status: 'sent' })).status).toBe(404);
    expect((await post(other, '/claims', { ...body, serialNo: undefined, productId: p.id })).status).toBe(403);
    expect((await get((await businessOrg()).token, `/claims/${c.id}`)).status).toBe(404);
    expect((await post(await staff(o, 'cashier'), '/claims', body)).status).toBe(403);
    expect((await post(o.token, '/claims', { ...body, serialNo: 'NOPE' })).status).toBe(422);
    expect((await post(o.token, '/claims', { ...body, serialNo: undefined })).status).toBe(422);
  });
});

describe('item list from a spreadsheet', () => {
  const csv = (...rows: string[]) => ['Item Name,Code,Barcode,Category,GST %,Selling price,MRP,Purchase price,Opening stock,Track by,Warranty', ...rows].join('\r\n');
  it('checks first, names every bad row, then adds the rest with stock once', async () => {
    const o = await businessOrg();
    await product(o.token, { name: 'Sugar', sku: 'SG1', salePriceMinor: 4500 });
    const file = csv('"Rice, 5 kg",R5,8901234567890,Staples,5%,"₹1,299.50",1350,1100,12.5,,', 'Sugar 1kg,sg1,,Staples,5,45,,40,,,', 'Oil,,,staples,abc,150,,120,,,', ',,,,,,,,,,', 'Phone,,,Mobiles,18,9999,,8000,,IMEI,12', 'Laptop,,,Mobiles,18,50000,,45000,3,serial,', 'Salt,,8.90123E+12,,0,20,,15,,,', 'SUGAR,,,,0,20,,15,,,', 'Pen,,,,0,20,10,15,,,');
    const look = await made(post(o.token, '/products/import', { csv: file, warehouseId: o.warehouseId }));
    expect(look).toMatchObject({ rows: 8, ready: 2, created: 0, newCategories: ['Staples', 'Mobiles'], withStock: 1 });
    expect(look.problems.map((p: Json) => p.line)).toEqual([3, 4, 7, 8, 9, 10]);
    expect((await read(o.token, '/products')).total).toBe(1);
    const done = await made(post(o.token, '/products/import', { csv: file, warehouseId: o.warehouseId, commit: true }));
    expect(done.created).toBe(2);
    const items = (await read(o.token, '/products')).items;
    const rice = items.find((p: Json) => p.sku === 'R5');
    expect(rice).toMatchObject({ name: 'Rice, 5 kg', salePriceMinor: 129_950, mrpMinor: 135_000, purchasePriceMinor: 110_000, taxRate: 500, barcode: '8901234567890' });
    expect(await stock(o, rice.id)).toBe(12_500);
    expect(items.find((p: Json) => p.name === 'Phone')).toMatchObject({ tracking: 'serial', warrantyMonths: 12 });
    await books(o);
    expect((await made(post(o.token, '/products/import', { csv: file, warehouseId: o.warehouseId, commit: true }))).created).toBe(0);
    expect(await stock(o, rice.id)).toBe(12_500);
  });
  it('gives a large list its own codes, continuing the usual numbering', async () => {
    const o = await businessOrg();
    const first = await product(o.token, { name: 'First', salePriceMinor: 100 });
    const rows = Array.from({ length: 1200 }, (_, i) => `Item ${i};${i + 1};2`);
    const r = await made(post(o.token, '/products/import', { csv: ['Name;Price;Qty', ...rows].join('\n'), warehouseId: o.warehouseId, commit: true }));
    expect(r.created).toBe(1200);
    const next = await product(o.token, { name: 'Last', salePriceMinor: 100 });
    expect([first.sku, next.sku]).toEqual(['SKU-00001', 'SKU-01202']);
    const all = await inTenant(o, () => db().product.findMany({ select: { barcode: true } }));
    expect(new Set(all.map((p) => p.barcode)).size).toBe(1202);
  });
  it('keeps to what the person may do', async () => {
    const o = await businessOrg();
    const b = await businessOrg();
    const file = csv('Rice,,,Staples,5,50,,40,5,,');
    expect((await post(await staff(o, 'cashier'), '/products/import', { csv: file })).status).toBe(403);
    expect((await post(o.token, '/products/import', { csv: file, warehouseId: b.warehouseId })).status).toBe(404);
    expect((await made(post(o.token, '/products/import', { csv: file }))).problems[0].problem).toContain('stock location');
    expect((await post(o.token, '/products/import', { csv: 'a,b\n1,2' })).status).toBe(422);
  });
});
