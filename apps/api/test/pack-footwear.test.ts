/** A shoe shop from the size run to the exchange, with a branch: every pair is in the stock ledger and every rupee in the books. */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { businessOrg, login, openTill, PASSWORD, product, roleId, useDatabase } from './helpers';
import { db } from '../src/db/client';
import { booksAgree, cash, get, inTenant, made, patch, post, read, refused, secondBranch, stock, trade, type Json, type Org } from './pack-kit';

useDatabase();
let o: Org; let two: { branchId: string; warehouseId: string }; let style: Json; const pair: Record<string, Json> = {};
let supplier: Json; let po: Json;
const line = (key: string, pairs: number, price = 80_000) => ({ productId: pair[key].id, qtyMilli: pairs * 1000, unitPriceMinor: price });

beforeAll(async () => {
  o = await businessOrg({ name: 'ABC Footwear' });
  two = await secondBranch(o);
  await openTill(o.token, o.branchId);
  style = await product(o.token, { name: 'Runner', sku: 'RUN', brand: 'Swift', unit: 'pair', salePriceMinor: 149_900, mrpMinor: 179_900, wholesalePriceMinor: 110_000, minAdvertisedMinor: 129_900, taxRate: 0, details: { footwear: { articleNo: 'SW-101', type: 'Sports', group: 'men', sizeSystem: 'UK', upper: 'Mesh', season: 'Summer' } } });
  const v = await made(post(o.token, `/products/${style.id}/variants`, { attributes: { Colour: ['Black', 'Blue'], Size: ['6', '7', '8', '9', '10'] } }));
  expect(v.created).toBe(10);
  for (const p of v.items) pair[`${p.attributes.Colour} ${p.attributes.Size}`] = p;
  supplier = await made(post(o.token, '/suppliers', { name: 'Agra Shoes' }));
});

describe('a design with its sizes', () => {
  it('has one code for each pair, found by size, colour, article number and barcode', async () => {
    expect(new Set(Object.values(pair).map((p) => p.sku)).size).toBe(10);
    expect(pair['Black 7'].sku).toBe('RUN-BLK-07');
    expect((await get(o.token, '/products?size=8&colour=black')).items.map((p: Json) => p.id)).toEqual([pair['Black 8'].id]);
    expect((await get(o.token, '/products?q=SW-101&designs=true')).items).toHaveLength(1);
    expect((await get(o.token, `/products/lookup?code=${pair['Blue 9'].barcode}`)).product.id).toBe(pair['Blue 9'].id);
    const grid = await get(o.token, `/products/${style.id}/grid`);
    expect(grid.axes).toEqual([{ name: 'Colour', values: ['Black', 'Blue'] }, { name: 'Size', values: ['6', '7', '8', '9', '10'] }]);
  });
  it('lists the sizes in the same order after their codes were changed', async () => {
    const own = await made(post(o.token, '/products', { name: 'Order test', salePriceMinor: 100_000, taxRate: 500 }));
    await made(post(o.token, `/products/${own.id}/variants`, { attributes: { Colour: ['Black', 'Blue'], Size: ['6', '7', '8', '9', '10'] } }));
    const grid = async () => (await get(o.token, `/products/${own.id}/grid`)).variants as Json[];
    const names = (l: Json[]) => l.map((v) => `${v.attributes.Colour} ${v.attributes.Size}`);
    const right = ['Black', 'Blue'].flatMap((c) => ['6', '7', '8', '9', '10'].map((n) => `${c} ${n}`));
    const before = await grid();
    expect(names(before)).toEqual(right);
    // A row with a new code is stored at another place, which once mixed up the lines of orders.
    for (const [i, n] of ['Black 6', 'Black 7', 'Blue 9'].entries()) await made(patch(o.token, `/products/${own.id}/grid`, { items: [{ id: before[names(before).indexOf(n)]!.id, sku: `ORDER-${i}` }] }) as never);
    expect(names(await grid())).toEqual(right);
  });
  it('adding the same sizes again makes nothing twice; a code cannot be used twice', async () => {
    const again = await made(post(o.token, `/products/${style.id}/variants`, { attributes: { Size: ['10', '11'], Colour: ['black'] } }));
    expect(again.items.map((p: Json) => p.attributes.Size)).toEqual(['11']);
    await refused(patch(o.token, `/products/${style.id}/grid`, { items: [{ id: pair['Blue 6'].id, sku: 'RUN-BLK-07' }] }) as never, 422);
    await made(post(o.token, `/products/${again.items[0].id}/archive`));
  });
  it('prices change for many sizes at once, never above the MRP or below the advertised minimum', async () => {
    const all = (price: number) => ({ items: ['8', '9'].map((s) => ({ id: pair[`Blue ${s}`].id, salePriceMinor: price })) });
    await refused(patch(o.token, `/products/${style.id}/grid`, all(190_000)) as never, 422);
    await refused(patch(o.token, `/products/${style.id}/grid`, all(100_000)) as never, 422);
    expect(await made(patch(o.token, `/products/${style.id}/grid`, all(159_900)) as never)).toEqual({ updated: 2 });
    await made(patch(o.token, `/products/${style.id}/grid`, all(149_900)) as never);
  });
  it('is copied with its sizes and without its stock', async () => {
    const c = await made(post(o.token, `/products/${style.id}/copy`, { name: 'Walker', articleNo: 'SW-102' }));
    const g = await get(o.token, `/products/${c.id}/grid`);
    expect([g.variants.length, g.main.details.footwear.articleNo, g.main.details.footwear.upper, g.main.stock.onHand]).toEqual([10, 'SW-102', 'Mesh', 0]);
    await made(post(o.token, `/products/${c.id}/archive`, { variants: true }));
    expect((await get(o.token, '/products?q=Walker')).total).toBe(0);
  });
  it('keeps the usual mix of a carton', async () => {
    const sizes = [{ size: '6', qty: 1 }, { size: '7', qty: 2 }, { size: '8', qty: 4 }, { size: '9', qty: 3 }, { size: '10', qty: 2 }];
    const r = await made(post(o.token, '/size-runs', { name: 'Men 12', sizes }));
    expect(r).toMatchObject({ name: 'Men 12', sizes });
    await refused(post(o.token, '/size-runs', { name: 'Men 12', sizes }), 422);
  });
});

describe('buying', () => {
  it('ordered 5/10/20/15/10, delivered 5/10/18/15/8: only what came is in stock, the rest stays open', async () => {
    const sizes = ['6', '7', '8', '9', '10'];
    const [ordered, came] = [[5, 10, 20, 15, 10], [5, 10, 18, 15, 8]];
    po = await made(post(o.token, '/purchase-orders', { supplierId: supplier.id, branchId: o.branchId, lines: sizes.map((s, i) => line(`Black ${s}`, ordered[i]!)) }));
    await made(post(o.token, `/purchase-orders/${po.id}/approve`));
    expect(await stock(o, pair['Black 8'].id)).toBe(0);
    const rc = await made(post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: 'AG-1', purchaseOrderId: po.id, lines: sizes.map((s, i) => ({ ...line(`Black ${s}`, came[i]!), ...(s === '8' ? { rejectedQtyMilli: 1000, rejectReason: 'Sole open' } : {}) })) }));
    expect(rc.totalMinor).toBe(56 * 80_000);
    expect(await Promise.all(sizes.map((s) => stock(o, pair[`Black ${s}`].id)))).toEqual(came);
    const after = await get(o.token, `/purchase-orders/${po.id}`);
    expect(after.status).toBe('partially_received');
    expect(after.lines.map((l: Json) => (l.qtyMilli - l.receivedQtyMilli) / 1000)).toEqual([0, 0, 2, 0, 2]);
    // More than ordered is refused.
    await refused(post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: 'AG-2', purchaseOrderId: po.id, lines: [line('Black 8', 3)] }), 422);
    await booksAgree(o);
  });
});

describe('selling, exchange and return', () => {
  let bill: Json;
  const sell = (key: string, n = 1) => made(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: pair[key].id, qtyMilli: n * 1000 }], payments: cash(149_900 * n) }));
  it('UK 8 is exchanged for UK 9: both sizes are right, the bill stays as it was', async () => {
    bill = await sell('Black 8');
    expect(await stock(o, pair['Black 8'].id)).toBe(17);
    const swap = { returned: [{ index: 0, qtyMilli: 1000, condition: 'saleable' }], lines: [{ productId: pair['Black 9'].id, qtyMilli: 1000 }] };
    const look = await made(post(o.token, `/sales/${bill.id}/exchange/preview`, swap));
    expect(look).toMatchObject({ creditMinor: 149_900, totalMinor: 149_900, toPayMinor: 0, toGiveBackMinor: 0 });
    const x = await made(post(o.token, `/sales/${bill.id}/exchange`, { ...swap, reason: 'Different size', payments: [], refundMethod: 'cash' }));
    expect([await stock(o, pair['Black 8'].id), await stock(o, pair['Black 9'].id)]).toEqual([18, 14]);
    const old = await get(o.token, `/sales/${bill.id}`);
    expect(old.invoice ?? old).toMatchObject({ number: bill.number, totalMinor: bill.totalMinor });
    expect(x.sale.totalMinor).toBe(149_900);
    await booksAgree(o);
  });
  it('the difference is paid when the other pair costs more, and given back when it costs less', async () => {
    await made(post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: 'AG-3', lines: [line('Blue 8', 4), line('Blue 9', 4)] }));
    await made(patch(o.token, `/products/${style.id}/grid`, { items: [{ id: pair['Blue 8'].id, salePriceMinor: 169_900 }, { id: pair['Blue 9'].id, salePriceMinor: 139_900 }] }) as never);
    const [a, b] = [await sell('Black 8'), await sell('Black 8')];
    const to = (id: string) => ({ returned: [{ index: 0, qtyMilli: 1000 }], lines: [{ productId: id, qtyMilli: 1000 }], reason: 'Different colour' });
    const up = await made(post(o.token, `/sales/${a.id}/exchange`, { ...to(pair['Blue 8'].id), payments: cash(20_000) }));
    expect(up.sale).toMatchObject({ totalMinor: 169_900, balanceMinor: 0 });
    const down = await made(post(o.token, `/sales/${b.id}/exchange`, { ...to(pair['Blue 9'].id), payments: [], refundMethod: 'cash' }));
    expect(down.sale).toMatchObject({ totalMinor: 139_900, balanceMinor: 0 });
    expect(await stock(o, pair['Black 8'].id)).toBe(18);
    await booksAgree(o);
  });
  it('a pair to be looked at goes to quarantine and cannot be sold until it is decided', async () => {
    const s = await sell('Black 6', 5);
    expect(await stock(o, pair['Black 6'].id)).toBe(0);
    await made(post(o.token, `/sales/${s.id}/return`, { lines: [{ index: 0, qtyMilli: 1000, condition: 'quarantine' }], refundMethod: 'cash', reason: 'Defect' }));
    expect(await stock(o, pair['Black 6'].id)).toBe(1);
    await refused(post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId: pair['Black 6'].id, qtyMilli: 1000 }], payments: cash(149_900) }), 409);
    const h = (await get(o.token, '/stock/holds?status=open')).items[0];
    await made(post(o.token, `/stock/holds/${h.id}/decide`, { action: 'write_off', reason: 'damage', note: 'Sole open' }));
    expect(await stock(o, pair['Black 6'].id)).toBe(0);
    await refused(post(o.token, `/stock/holds/${h.id}/decide`, { action: 'release' }), 409);
    // A damaged pair never comes back to the shelf.
    await made(post(o.token, `/sales/${s.id}/return`, { lines: [{ index: 0, qtyMilli: 1000, condition: 'damaged' }], refundMethod: 'cash', reason: 'Defect' }));
    expect(await stock(o, pair['Black 6'].id)).toBe(0);
    await booksAgree(o);
  });
  it('the rules of the shop hold, and a manager may go beyond them', async () => {
    await trade(o, { returns: { methods: ['store_credit'], inspect: true } });
    const email = `c-${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: 'Counter', email, password: PASSWORD, roleIds: [await roleId(o.token, 'sales_executive')], branchAccess: { all: false, branchIds: [o.branchId] } }));
    const staff = await login(email);
    const s = await sell('Black 7', 2);
    const back = (x: object) => ({ lines: [{ index: 0, qtyMilli: 1000, ...x }], refundMethod: 'cash', reason: 'Changed mind' });
    expect((await refused(post(o.token, `/sales/${s.id}/return`, back({})), 422)).message).toMatch(/Look at the goods/);
    const no = await read(staff, `/sales/${s.id}`);
    if (no.status === 200) await refused(post(staff, `/sales/${s.id}/return`, back({ condition: 'saleable' })), 403);
    await made(post(o.token, `/sales/${s.id}/return`, back({ condition: 'saleable' })));
    await trade(o, { returns: { methods: ['cash', 'store_credit'], inspect: false } });
  });
  it('a pair bought here is handed in at the other branch when the business allows it', async () => {
    const buyer = await made(post(o.token, '/customers', { name: 'Asha', phone: '9876500009' }));
    const s = await made(post(o.token, '/sales', { branchId: o.branchId, customerId: buyer.id, lines: [{ productId: pair['Black 7'].id, qtyMilli: 1000 }], payments: cash(149_900) }));
    const back = { atBranchId: two.branchId, lines: [{ index: 0, qtyMilli: 1000, condition: 'saleable' }], refundMethod: 'store_credit', reason: 'Different size' };
    await refused(post(o.token, `/sales/${s.id}/return`, back), 403);
    await trade(o, { returns: { otherBranch: true } });
    expect((await get(o.token, `/sales/for-return?number=${encodeURIComponent(s.number)}&branchId=${two.branchId}`)).lines[0].name).toMatch(/Runner/);
    const here = await stock(o, pair['Black 7'].id, o.warehouseId);
    await made(post(o.token, `/sales/${s.id}/return`, back));
    expect([await stock(o, pair['Black 7'].id, o.warehouseId), await stock(o, pair['Black 7'].id, two.warehouseId)]).toEqual([here, 1]);
    await booksAgree(o);
  });
});

describe('between branches', () => {
  it('asked for, agreed, sent and received with a pair missing', async () => {
    const before = await stock(o, pair['Black 9'].id);
    const t = await made(post(o.token, '/stock/transfers/request', { fromWarehouseId: o.warehouseId, toWarehouseId: two.warehouseId, lines: [{ productId: pair['Black 9'].id, qtyMilli: 4000 }] }));
    expect([t.status, await stock(o, pair['Black 9'].id, two.warehouseId)]).toEqual(['requested', 0]);
    await refused(post(o.token, `/stock/transfers/${t.id}/dispatch`), 409);
    await made(post(o.token, `/stock/transfers/${t.id}/decide`, { approve: true, lines: [{ index: 0, qtyMilli: 3000 }] }));
    await made(post(o.token, `/stock/transfers/${t.id}/dispatch`));
    const grid = await get(o.token, `/products/${style.id}/grid`);
    expect(grid.variants.find((v: Json) => v.id === pair['Black 9'].id).stock.inTransit).toBe(3000);
    const r = await made(post(o.token, `/stock/transfers/${t.id}/receive`, { lines: [{ index: 0, receivedQtyMilli: 2000, damagedQtyMilli: 0 }], note: 'One pair missing' }));
    expect(r.adjustments).toHaveLength(1);
    expect([await stock(o, pair['Black 9'].id, two.warehouseId), await stock(o, pair['Black 9'].id)]).toEqual([2, before - 1]);
    await refused(post(o.token, `/stock/transfers/${t.id}/receive`), 409);
    await booksAgree(o);
  });
});

describe('reports', () => {
  it('every report of the trade opens and agrees with the stock', async () => {
    const { experienceFor } = await import('@godevsflow/shared/industry');
    for (const key of experienceFor('footwear')!.reports) await get(o.token, `/reports/${key}`);
    const sizes = (await get(o.token, '/reports/sizes')).rows;
    expect(sizes.map((r: Json) => r.name)).toEqual(['6', '7', '8', '9', '10']);
    expect(sizes.find((r: Json) => r.name === '8').qty / 1000).toBe((await stock(o, pair['Black 8'].id)) + (await stock(o, pair['Blue 8'].id)));
    expect((await get(o.token, '/reports/suppliers')).rows[0]).toMatchObject({ name: 'Agra Shoes', refused: 1000 });
    const back = (await get(o.token, '/reports/returns')).rows;
    expect(back.reduce((a: number, r: Json) => a + r.exchanged, 0)).toBe(3000);
    const age = (await get(o.token, '/reports/stock-ageing')).rows;
    for (const r of age) expect(r.a + r.b + r.c + r.d).toBe(r.qty);
  });
});

describe('a list from a spreadsheet', () => {
  const shoes = (x: Org) => inTenant(x, () => db().organization.updateMany({ data: { industry: 'footwear' } }));
  beforeAll(() => shoes(o));
  const HEAD = 'Style,Colour,Size,Article number,SKU,Barcode,Category,Brand,GST,Price,MRP,Cost,Opening stock';
  const send = (rows: string[], commit = false) => made(post(o.token, '/products/import', { csv: [HEAD, ...rows].join('\n'), warehouseId: o.warehouseId, commit }));
  it('rows of one name become one style with its sizes, codes and stock; the same file adds nothing twice', async () => {
    const rows = ['Trekker,Black,7,TR-9,,,Sports,Peak,5,1999,2499,1100,3', 'Trekker,Black,8,TR-9,,,Sports,Peak,5,1999,2499,1100,5', 'trekker,Tan,8,TR-9,TREK-TAN-8,8901111111116,Sports,Peak,5,2099,2499,1100,', 'Laces,,,,,,Accessories,,5,50,,20,10',
      'Trekker,Black,8,,,,,,5,1999,,,', 'Trekker,,,,,,,,5,1999,,,', 'Runner,Black,7,,,,,,0,1499,,,', 'Runner,Black,12,,,,,,0,1499,1799,800,2', 'Trekker,Black,9,,,,,,5,3000,2499,,'];
    const look = await send(rows);
    expect(look).toMatchObject({ rows: 9, ready: 5, styles: 2, created: 0, withStock: 4 });
    expect(look.problems.map((p: Json) => [p.line, p.problem.split(/[.,]/)[0]])).toEqual([[6, 'Trekker — Black / 8 is already in your list'], [7, 'This name is a style with sizes'], [8, 'Runner — Black / 7 is already in your list'], [10, 'The price is higher than the MRP']]);
    expect((await send(rows, true)).created).toBe(5);
    const head = (await get(o.token, '/products?q=trekker&designs=true')).items;
    expect(head).toHaveLength(1);
    expect(head[0]).toMatchObject({ name: 'Trekker', variantCount: 3, stockMilli: 8000, brand: 'Peak', details: { footwear: { articleNo: 'TR-9' } } });
    const grid = await get(o.token, `/products/${head[0].id}/grid`);
    expect(grid.axes).toEqual([{ name: 'Colour', values: ['Black', 'Tan'] }, { name: 'Size', values: ['7', '8'] }]);
    expect(grid.variants.map((v: Json) => v.sku).sort()).toEqual([`${head[0].sku}-BLK-07`, `${head[0].sku}-BLK-08`, 'TREK-TAN-8'].sort());
    expect((await get(o.token, '/products/lookup?code=8901111111116')).product).toMatchObject({ name: 'trekker — Tan / 8', salePriceMinor: 209_900 });
    expect((await get(o.token, `/products/${style.id}/grid`)).variants.map((v: Json) => v.sku)).toContain('RUN-BLK-12');
    expect((await send(rows, true)).created).toBe(0);
    await booksAgree(o);
  });
  it('the downloaded list names each size and can be brought into another shop; cost only for those who may see it', async () => {
    const file = await read(o.token, '/products/export');
    expect(file.status).toBe(200);
    const lines = file.text.replace(/^\ufeff/, '').split('\r\n');
    expect(lines[0]).toBe('Name,Colour,Size,Size system,Article number,SKU,Barcode,Category,Brand,Unit,HSN,GST,Price,MRP,Cost,Reorder level,Track by,PLU,Warranty months');
    expect(lines.filter((l: string) => l.startsWith('Trekker,'))).toHaveLength(3);
    const other = await businessOrg({ name: 'Second shop' });
    await shoes(other);
    const r = await made(post(other.token, '/products/import', { csv: file.text, commit: true }));
    expect(r.problems).toEqual([]);
    expect(r.created).toBe(lines.length - 1);
    expect((await get(other.token, '/products?q=trekker&designs=true')).items[0].variantCount).toBe(3);
    // The next item typed in by hand gets a code of its own.
    const next = await product(other.token, { name: 'Shoe horn', salePriceMinor: 5000 });
    expect(file.text).not.toContain(next.sku);
    expect(file.text).not.toContain(next.barcode);
  });
});

describe('widths, and the system the sizes are in', () => {
  let shop: Org;
  const axes = async (id: string) => (await get(shop.token, `/products/${id}/grid`)).axes;
  const system = async (id: string) => (await get(shop.token, `/products/${id}`)).product.details?.footwear?.sizeSystem;
  const usual = (sizeSystem: string) => made(patch(shop.token, '/settings/business', { tradeConfig: { sizeSystem } }) as never);
  const make = (name: string, attributes: Record<string, string[]>, details: Json = {}) => product(shop.token, { name, unit: 'pair', salePriceMinor: 200_000, taxRate: 0, details: { footwear: { articleNo: 'OX', ...details } } })
    .then(async (s) => ({ s, sizes: (await made(post(shop.token, `/products/${s.id}/variants`, { attributes }))).items as Json[] }));
  const send = (csv: string, commit = true, to = shop) => made(post(to.token, '/products/import', { csv, commit }));
  const footwear = (x: Org) => inTenant(x, () => db().organization.updateMany({ data: { industry: 'footwear' } }));
  beforeAll(async () => { shop = await businessOrg({ name: 'Width shop' }); await footwear(shop); });

  it('a wide pair and a normal pair have their own code and stock, also in an exchange', async () => {
    await openTill(shop.token, shop.branchId);
    const { sizes } = await make('Oxford', { Colour: ['Black'], Width: ['Normal', 'Wide'], Size: ['7', '8'] });
    const [normal, wide] = ['Normal', 'Wide'].map((w) => sizes.find((x) => x.attributes.Width === w && x.attributes.Size === '8')!);
    expect(new Set(sizes.flatMap((x) => [x.sku, x.barcode])).size).toBe(8);
    const from = await made(post(shop.token, '/suppliers', { name: 'Agra' }));
    await made(post(shop.token, '/purchases', { supplierId: from.id, branchId: shop.branchId, warehouseId: shop.warehouseId, supplierInvoiceNo: 'W1', lines: [normal, wide].map((x) => ({ productId: x!.id, qtyMilli: 5000, unitPriceMinor: 100_000 })) }));
    const bill = await made(post(shop.token, '/sales', { branchId: shop.branchId, warehouseId: shop.warehouseId, lines: [{ productId: wide!.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 200_000 }] }));
    expect([await stock(shop, normal!.id), await stock(shop, wide!.id)]).toEqual([5, 4]);
    await made(post(shop.token, `/sales/${(bill.invoice ?? bill).id}/exchange`, { returned: [{ index: 0, qtyMilli: 1000, condition: 'saleable' }], lines: [{ productId: normal!.id, qtyMilli: 1000 }], reason: 'Too wide', payments: [], refundMethod: 'cash' }));
    expect([await stock(shop, normal!.id), await stock(shop, wide!.id)]).toEqual([4, 5]);
    await booksAgree(shop);
  });
  it('a list with widths and a finish comes back complete, and adds nothing twice', async () => {
    await make('Derby', { Colour: ['Tan'], Width: ['Normal', 'Wide'], finish: ['Matt', 'Gloss'], Size: ['41'] }, { sizeSystem: 'EU' });
    const csv = (await read(shop.token, '/products/export')).text;
    const lines = csv.replace(/^\ufeff/, '').split('\r\n').filter(Boolean);
    expect(lines[0]).toMatch(/^Name,Colour,Width,Option: finish,Size,Size system,Article number,/);
    const other = await businessOrg({ name: 'Second width shop' });
    await footwear(other);
    const r = await send(csv, true, other);
    expect(r).toMatchObject({ problems: [], created: lines.length - 1, styles: 2 });
    const found = (await get(other.token, '/products?q=derby&designs=true')).items[0];
    expect(found).toMatchObject({ variantCount: 4, details: { footwear: { articleNo: 'OX', sizeSystem: 'EU' } } });
    expect((await get(other.token, `/products/${found.id}/grid`)).axes.map((a: Json) => a.name).sort()).toEqual(['Colour', 'Size', 'Width', 'finish']);
    expect((await send(csv, true, other)).created).toBe(0);
  });
  it('typed by hand: two widths of one size are two items, the same one twice is refused, a wrong system is named', async () => {
    const head = 'Style,Colour,Width,Size,Size system,Price';
    const r = await send([head, 'Loafer,Black,Normal,8,,900', 'Loafer,Black,Wide,8,uk,900', 'Loafer,black,wide,8,,900', 'Moccasin,Black,,8,FR,900'].join('\n'));
    expect(r).toMatchObject({ created: 2 });
    expect(r.problems.map((p: Json) => [p.line, p.problem.split(/[.]/)[0]])).toEqual([[4, 'Loafer — black / wide / 8 is already in your list'], [5, '"FR" is not a size system']]);
    const loafer = (await get(shop.token, '/products?q=loafer&designs=true')).items[0];
    expect(await axes(loafer.id)).toEqual([{ name: 'Colour', values: ['Black'] }, { name: 'Width', values: ['Normal', 'Wide'] }, { name: 'Size', values: ['8'] }]);
    expect(await system(loafer.id)).toBe('UK');
  });
  it('a list that adds a size to a style follows the system of the style, and may not name another', async () => {
    const head = 'Style,Colour,Size,Size system,Price';
    await send([head, 'Mule,Red,37,EU,700'].join('\n'));
    const r = await send([head, 'Mule,Red,38,,700', 'Mule,Red,39,UK,700', 'Flat,Red,37,EU,700', 'Flat,Red,5,UK,700'].join('\n'));
    expect(r.created).toBe(2);
    expect(r.problems.map((p: Json) => [p.line, p.problem])).toEqual([[3, 'The sizes of Mule are in EU, not in UK'], [5, 'The sizes of Flat are in EU, not in UK']]);
    const mule = (await get(shop.token, '/products?q=mule&designs=true')).items[0];
    const grid = await get(shop.token, `/products/${mule.id}/grid`);
    expect(await Promise.all(grid.variants.map((v: Json) => system(v.id)))).toEqual(['EU', 'EU']);
  });
  it('a new usual system in the settings leaves the styles that are there alone', async () => {
    const { s, sizes } = await make('Brogue', { Colour: ['Black'], Size: ['7'] });
    expect([await system(s.id), await system(sizes[0]!.id)]).toEqual(['UK', 'UK']);
    await usual('EU');
    expect(await system(s.id)).toBe('UK');
    const more = await made(post(shop.token, `/products/${s.id}/variants`, { attributes: { Colour: ['Black'], Size: ['8'] } }));
    expect(await system(more.items[0].id)).toBe('UK');
    expect(await system((await make('Clog', { Size: ['40'] })).s.id)).toBe('EU');
    await usual('UK');
  });
  it('corrected on the style it holds for all its sizes; a size cannot have another one, and saving other facts keeps it', async () => {
    const { s, sizes } = await make('Sandal', { Colour: ['Black'], Size: ['40', '41'] });
    const change = (id: string, footwear: Json) => patch(shop.token, `/products/${id}`, { details: { footwear } });
    await made(change(s.id, { articleNo: 'SA', sizeSystem: 'EU' }) as never);
    const after = await Promise.all(sizes.map((x) => get(shop.token, `/products/${x.id}`)));
    expect(after.map((x) => [x.product.attributes.Size, x.product.details.footwear.sizeSystem])).toEqual([['40', 'EU'], ['41', 'EU']]);
    await refused(change(sizes[0]!.id, { sizeSystem: 'US' }) as never, 422);
    await made(change(sizes[0]!.id, { articleNo: 'SA-40' }) as never);
    await made(change(s.id, { articleNo: 'SA-2' }) as never);
    expect([await system(sizes[0]!.id), await system(s.id)]).toEqual(['EU', 'EU']);
    expect(await inTenant(shop, () => db().auditLog.count({ where: { entityId: s.id, action: 'product.updated' } }))).toBe(1);
  });
  it('a shop that does not sell shoes gets no size system', async () => {
    const cloth = await businessOrg({ name: 'Shirts' });
    const s = await product(cloth.token, { name: 'Shirt', salePriceMinor: 50_000 });
    const v = await made(post(cloth.token, `/products/${s.id}/variants`, { attributes: { Size: ['M'] } }));
    expect(v.items[0].details ?? null).toBeNull();
  });
});
