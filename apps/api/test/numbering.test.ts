/** Configurable invoice numbering per branch/series, and non-returnable items. */
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, openingStock, product, useDatabase, openTill } from './helpers';

useDatabase();

type Org = Awaited<ReturnType<typeof businessOrg>>;
const fy = () => {
  const d = new Date();
  const start = d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
const settings = (o: Org, body: unknown) => api().patch('/api/v1/settings/business').set(auth(o.token)).send(body as object);
const sell = (o: Org, productId: string, branchId = o.branchId) => api().post('/api/v1/sales').set(auth(o.token)).send({ branchId, lines: [{ productId, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 10_000 }] });

async function setup() {
  const o = await businessOrg();
  const item = await product(o.token, { name: 'Notebook', salePriceMinor: 10_000, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: item.id, qtyMilli: 100_000, unitCostMinor: 5_000 }]);
  const branch = (await api().get('/api/v1/branches').set(auth(o.token))).body.items[0] as { code: string };
  return { o, item, code: branch.code };
}

describe('invoice numbering', () => {
  it('keeps the default format, applies an org pattern to new invoices only, and a branch rule over it', async () => {
    const { o, item, code } = await setup();
    const first = await sell(o, item.id);
    expect(first.body.number).toBe(`INV/${fy()}/00001`);

    // invalid patterns are refused
    for (const pattern of ['INV-{BRANCH}', 'INV/{SEQ}/{SEQ}', 'INV/{DATE}/{SEQ}', 'INV {SEQ}']) {
      const bad = await settings(o, { numberRules: [{ series: 'INV', pattern, pad: 4 }] });
      expect(bad.status).toBe(422);
    }
    expect((await settings(o, { numberRules: [{ series: 'INV', pattern: 'A/{SEQ}', pad: 3 }, { series: 'INV', pattern: 'B/{SEQ}', pad: 3 }] })).status).toBe(422);

    expect((await settings(o, { numberRules: [{ series: 'INV', pattern: 'TX-{FY}-{SEQ}', pad: 4 }] })).status).toBe(200);
    const second = await sell(o, item.id);
    expect(second.body.number).toBe(`TX-${fy()}-0001`);
    // the earlier invoice is untouched
    expect((await api().get(`/api/v1/sales/${first.body.id}`).set(auth(o.token))).body.invoice.number).toBe(`INV/${fy()}/00001`);

    // a branch rule wins over the all-branch rule; credit notes keep their own default series
    expect((await settings(o, { numberRules: [{ series: 'INV', pattern: 'TX-{FY}-{SEQ}', pad: 4 }, { series: 'INV', branchId: o.branchId, pattern: '{BRANCH}/{SEQ}', pad: 6 }] })).status).toBe(200);
    const third = await sell(o, item.id);
    expect(third.body.number).toBe(`${code}/000001`);
    await openTill(o.token, o.branchId);
    const cn = await api().post(`/api/v1/sales/${third.body.id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Wrong size' });
    expect(cn.status).toBe(201);
    expect(cn.body.number).toBe(`CN/${code}/${fy()}/00001`);

    // back to the first format: its counter continues
    expect((await settings(o, { numberRules: [{ series: 'INV', pattern: 'INV/{FY}/{SEQ}', pad: 5 }] })).status).toBe(200);
    expect((await sell(o, item.id)).body.number).toBe(`INV/${fy()}/00002`);
    // without any rule, as in businesses from before: the branch is in the number
    expect((await settings(o, { numberRules: [] })).status).toBe(200);
    expect((await sell(o, item.id)).body.number).toBe(`INV/${code}/${fy()}/00001`);
  });

  it('never repeats a number under concurrency and skips numbers already taken', async () => {
    const { o, item } = await setup();
    expect((await settings(o, { numberRules: [{ series: 'INV', pattern: 'S{SEQ}', pad: 3 }] })).status).toBe(200);
    const results = await Promise.all(Array.from({ length: 8 }, () => sell(o, item.id)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const numbers = results.map((r) => r.body.number as string).sort();
    expect(new Set(numbers).size).toBe(8);
    expect(numbers).toEqual(['S001', 'S002', 'S003', 'S004', 'S005', 'S006', 'S007', 'S008']);
    // a different pattern that prints the same text cannot reuse S009..: the taken numbers are skipped
    expect((await settings(o, { numberRules: [{ series: 'INV', pattern: 'S0{SEQ}', pad: 2 }] })).status).toBe(200);
    expect((await sell(o, item.id)).body.number).toBe('S009');
  });

  it('isolates rules between organisations', async () => {
    const a = await setup();
    const b = await setup();
    expect((await settings(a.o, { numberRules: [{ series: 'INV', pattern: 'A-{SEQ}', pad: 2 }] })).status).toBe(200);
    expect((await sell(a.o, a.item.id)).body.number).toBe('A-01');
    expect((await sell(b.o, b.item.id)).body.number).toBe(`INV/${fy()}/00001`);
    // a branch of another organisation cannot be named
    expect((await settings(a.o, { numberRules: [{ series: 'INV', branchId: b.o.branchId, pattern: 'X{SEQ}', pad: 2 }] })).status).toBe(422);
  });
});

describe('non-returnable items', () => {
  it('refuses returns of non-returnable items (item or category) and names them in the invoice terms', async () => {
    const { o, item } = await setup();
    const cat = await api().post('/api/v1/categories').set(auth(o.token)).send({ name: 'Innerwear', nonReturnable: true });
    expect(cat.status).toBe(201);
    const vest = await product(o.token, { name: 'Cotton vest', salePriceMinor: 20_000, taxRate: 0, categoryId: cat.body.id });
    const fabric = await product(o.token, { name: 'Cut silk fabric', salePriceMinor: 30_000, taxRate: 0, nonReturnable: true });
    await openingStock(o.token, o.warehouseId, [{ productId: vest.id, qtyMilli: 10_000, unitCostMinor: 10_000 }, { productId: fabric.id, qtyMilli: 10_000, unitCostMinor: 10_000 }]);
    expect((await settings(o, { invoiceTerms: 'Exchange within 7 days.' })).status).toBe(200);
    const inv = await api().post('/api/v1/sales').set(auth(o.token)).send({ branchId: o.branchId, lines: [{ productId: item.id, qtyMilli: 1000 }, { productId: vest.id, qtyMilli: 1000 }, { productId: fabric.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 60_000 }] });
    expect(inv.status).toBe(201);
    expect(inv.body.lines.map((l: { nonReturnable?: boolean }) => Boolean(l.nonReturnable))).toEqual([false, true, true]);
    const print = await api().get(`/api/v1/print/sales/${inv.body.id}`).set(auth(o.token));
    expect(print.body.terms).toBe('Exchange within 7 days.\nNon-returnable: Cotton vest, Cut silk fabric.');

    await openTill(o.token, o.branchId);
    const refused = await api().post(`/api/v1/sales/${inv.body.id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 1000 }, { index: 2, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Changed mind' });
    expect(refused.status).toBe(422);
    expect(refused.body.error.message).toMatch(/Cut silk fabric is non-returnable/);
    expect((await api().post(`/api/v1/sales/${inv.body.id}/return`).set(auth(o.token)).send({ lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Changed mind' })).status).toBe(201);
    // flag can be cleared on the product; invoices already issued keep their terms
    expect((await api().patch(`/api/v1/products/${fabric.id}`).set(auth(o.token)).send({ nonReturnable: false })).body.nonReturnable).toBe(false);
    expect((await api().post(`/api/v1/sales/${inv.body.id}/return`).set(auth(o.token)).send({ lines: [{ index: 2, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Changed mind' })).status).toBe(422);
  });
});
