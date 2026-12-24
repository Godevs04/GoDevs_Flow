/** One delivery is posted once, whoever enters it; and purchase orders can be made compulsory for receiving. */
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { api, auth, businessOrg, login, PASSWORD, product, roleId, testDb, useDatabase } from './helpers';

useDatabase();
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const V = '/api/v1';
const post = (t: string, p: string, b: object = {}, key?: string) => api().post(V + p).set(auth(t)).set(key ? { 'idempotency-key': key } : {}).send(b);
const read = async (t: string, p: string): Promise<Json> => { const r = await api().get(V + p).set(auth(t)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const made = async (r: PromiseLike<{ status: number; body: Json }>): Promise<Json> => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBeLessThan(300); return x.body; };

async function shop() {
  const o = await businessOrg();
  const b2 = await made(post(o.token, '/branches', { name: 'Second', code: 'B2', city: 'Erode', state: 'Tamil Nadu' }));
  if (!(await read(o.token, '/warehouses')).items.some((w: Json) => w.branchId === b2.id)) await made(post(o.token, '/warehouses', { name: 'W2', code: 'W2', branchId: b2.id }));
  const at = async (branchIds: string[], role: string) => {
    const email = `u${randomUUID().slice(0, 8)}@example.test`;
    await made(post(o.token, '/users', { name: role, email, password: PASSWORD, roleIds: [await roleId(o.token, role)], branchAccess: { all: false, branchIds } }));
    return login(email);
  };
  const lamp = await product(o.token, { name: 'Lamp', salePriceMinor: 100_000, taxRate: 0 });
  const wire = await product(o.token, { name: 'Wire', salePriceMinor: 50_000, taxRate: 0 });
  const s = await made(post(o.token, '/suppliers', { name: 'Lights' }));
  const buy = (t: string, x: object = {}, key?: string) => post(t, '/purchases', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: lamp.id, qtyMilli: 10_000, unitPriceMinor: 60_000 }], ...x }, key);
  const stock = async (id = lamp.id) => (await read(o.token, `/products/${id}`)).stock.reduce((a: number, x: Json) => a + x.qtyMilli, 0);
  const receipts = async () => (await read(o.token, '/purchases?kind=receipt')).items.length;
  const order = async (qtyMilli = 20_000) => {
    const po = await made(post(o.token, '/purchase-orders', { supplierId: s.id, branchId: o.branchId, lines: [{ productId: lamp.id, qtyMilli, unitPriceMinor: 60_000 }] }));
    await made(post(o.token, `/purchase-orders/${po.id}/approve`));
    return po.id as string;
  };
  return { ...o, b2: b2.id as string, at, lamp, wire, supplierId: s.id as string, buy, stock, receipts, order };
}
const refused = async (r: PromiseLike<{ status: number; body: Json }>) => {
  const x = await r;
  expect(x.status, JSON.stringify(x.body)).toBe(409);
  expect(x.body.error.code).toBe('POSSIBLE_DUPLICATE');
  return x.body.error.details.duplicates as Json[];
};
const separate = (d: Json[], reason = 'Second van, same bill') => ({ separateFrom: { receiptIds: d.map((x) => x.id), reason } });

describe('the same delivery entered twice', () => {
  it('is saved once when two people save it at the same moment', async () => {
    const o = await shop();
    const [a, b] = [await o.at([o.branchId], 'purchase_manager'), await o.at([o.branchId], 'warehouse_manager')];
    for (const x of [{ supplierInvoiceNo: 'LT-0091' }, { lines: [{ productId: o.wire.id, qtyMilli: 4_000, unitPriceMinor: 100 }] }]) {
      const before = await o.receipts();
      const rs = await Promise.all([o.buy(a, x, randomUUID()), o.buy(b, x, randomUUID()), o.buy(o.token, x, randomUUID()), o.buy(a, x)]);
      expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
      expect(await o.receipts()).toBe(before + 1);
    }
    expect(await o.stock()).toBe(10_000);
    expect(await o.stock(o.wire.id)).toBe(4_000);
    const s = (await read(o.token, `/suppliers/${o.supplierId}`)).supplier;
    expect(s.balanceMinor).toBe(600_400);
  });

  it('replays one request sent several times instead of calling it a duplicate', async () => {
    const o = await shop();
    const key = randomUUID();
    const rs = await Promise.all([1, 2, 3, 4].map(() => o.buy(o.token, { supplierInvoiceNo: 'A1' }, key)));
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect(await o.stock()).toBe(10_000);
    const log = (await read(o.token, '/audit-logs?limit=100')).items.filter((x: Json) => x.action === 'purchase.received');
    expect(log).toHaveLength(1);
  });

  it('is recognised however the bill number was typed, with different counts, and in another branch', async () => {
    const o = await shop();
    const first = await made(o.buy(o.token, { supplierInvoiceNo: 'INV-0042/26' }));
    const lines = [{ productId: o.lamp.id, qtyMilli: 9_000, unitPriceMinor: 60_000 }];
    for (const no of ['inv 42/26', 'INV/042-26', ' INV-42.26 ']) expect((await refused(o.buy(o.token, { supplierInvoiceNo: no, lines })))[0], no).toMatchObject({ id: first.id, number: first.number, supplierInvoiceNo: 'INV-0042/26', totalMinor: 600_000, why: 'same_bill' });
    await refused(o.buy(o.token, { supplierInvoiceNo: 'INV-0042/26', branchId: o.b2, lines }));
    // 12/627 and 126/27 are different numbers.
    await made(o.buy(o.token, { supplierInvoiceNo: '12/627' }));
    await made(o.buy(o.token, { supplierInvoiceNo: '126/27' }));
  });

  it('does not show a person the receipt of a branch they cannot open', async () => {
    const o = await shop();
    const t = await o.at([o.b2], 'purchase_manager');
    await made(o.buy(o.token, { supplierInvoiceNo: 'X-9' }));
    const [d] = await refused(o.buy(t, { supplierInvoiceNo: 'X9', branchId: o.b2 }));
    expect(Object.keys(d).sort()).toEqual(['hidden', 'id', 'why']);
  });

  it('is recognised without a bill number when the items and counts are the same', async () => {
    const o = await shop();
    const a = await made(o.buy(o.token, { supplierInvoiceNo: 'B-1' }));
    expect((await refused(o.buy(o.token)))[0]).toMatchObject({ id: a.id, why: 'same_goods' });
    // The same goods split over two lines are still the same goods.
    await refused(o.buy(o.token, { lines: [4_000, 6_000].map((qtyMilli) => ({ productId: o.lamp.id, qtyMilli, unitPriceMinor: 60_000 })) }));
    await made(o.buy(o.token, { lines: [{ productId: o.lamp.id, qtyMilli: 11_000, unitPriceMinor: 60_000 }] }));
    await made(o.buy(o.token, { branchId: o.b2 }));
  });

  it('is recognised on one order even when two people counted differently', async () => {
    const o = await shop();
    const purchaseOrderId = await o.order(20_000);
    const lines = (qtyMilli: number) => [{ productId: o.lamp.id, qtyMilli, unitPriceMinor: 60_000 }];
    const a = await made(o.buy(o.token, { purchaseOrderId, lines: lines(10_000) }));
    expect((await refused(o.buy(o.token, { purchaseOrderId, lines: lines(9_000) })))[0]).toMatchObject({ id: a.id, why: 'same_order' });
    expect((await read(o.token, `/purchase-orders/${purchaseOrderId}`)).lines[0].receivedQtyMilli).toBe(10_000);
  });
});

describe('the same bill, dated differently', () => {
  it('is recognised when the two dates fall in different financial years', async () => {
    const o = await shop();
    const a = await made(o.buy(o.token, { supplierInvoiceNo: 'INV-7', supplierInvoiceDate: '2026-04-01' }));
    expect((await refused(o.buy(o.token, { supplierInvoiceNo: 'INV-7', supplierInvoiceDate: '2026-03-31' })))[0]).toMatchObject({ id: a.id, why: 'same_bill' });
    expect(await o.receipts()).toBe(1);
  });
});

describe('deliveries that only look alike', () => {
  it('are saved when bill numbers differ, or the number is from another year or another supplier', async () => {
    const o = await shop();
    const first = await made(o.buy(o.token, { supplierInvoiceNo: '101', supplierInvoiceDate: '2024-06-01' }));
    await runWithTenant({ organizationId: o.orgId }, () => db().purchaseReceipt.update({ where: { id: first.id }, data: { date: new Date('2024-06-02') } }));
    await made(o.buy(o.token, { supplierInvoiceNo: '102' }));
    await made(o.buy(o.token, { supplierInvoiceNo: '101', supplierInvoiceDate: new Date().toISOString().slice(0, 10) }));
    const other = await made(post(o.token, '/suppliers', { name: 'Other' }));
    await made(o.buy(o.token, { supplierInvoiceNo: '101', supplierId: other.id }));
    expect(await o.receipts()).toBe(4);
  });

  it('are saved after the person names the earlier receipt and says why, and that is recorded', async () => {
    const o = await shop();
    const t = await o.at([o.branchId], 'purchase_manager');
    await made(o.buy(t, { supplierInvoiceNo: 'P-7' }));
    const d = await refused(o.buy(t, { supplierInvoiceNo: 'P-7' }));
    for (const reason of ['', 'x']) expect((await o.buy(t, { supplierInvoiceNo: 'P-7', ...separate(d, reason) })).status).toBe(422);
    const two = await made(o.buy(t, { supplierInvoiceNo: 'P-7', ...separate(d) }));
    expect(await o.stock()).toBe(20_000);
    const log = (await read(o.token, '/audit-logs?limit=100')).items.find((x: Json) => x.action === 'purchase.duplicate_confirmed');
    expect(log.entityId).toBe(two.id);
    expect(log.summary).toContain('Second van, same bill');
    expect(log.summary).toContain(d[0].number);
    // The answer covered the receipt it named, not one saved since.
    const again = await refused(o.buy(t, { supplierInvoiceNo: 'P-7', ...separate(d) }));
    expect(again.map((x) => x.id)).toContain(two.id);
  });

  it('two people answering at the same moment still save one', async () => {
    const o = await shop();
    await made(o.buy(o.token, { supplierInvoiceNo: 'P-8' }));
    const d = await refused(o.buy(o.token, { supplierInvoiceNo: 'P-8' }));
    const rs = await Promise.all([1, 2, 3].map(() => o.buy(o.token, { supplierInvoiceNo: 'P-8', ...separate(d) })));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it('can be entered again after the first was cancelled', async () => {
    const o = await shop();
    const a = await made(o.buy(o.token, { supplierInvoiceNo: 'V-1' }));
    await made(post(o.token, `/purchases/${a.id}/void`, { reason: 'Wrong rate' }));
    await made(o.buy(o.token, { supplierInvoiceNo: 'V-1' }));
    expect(await o.stock()).toBe(10_000);
  });

  it('the database itself refuses a second copy of one bill', async () => {
    const o = await shop();
    const a = await made(o.buy(o.token, { supplierInvoiceNo: 'DB-1' }));
    await expect(runWithTenant({ organizationId: o.orgId }, async () => {
      const { lines: _l, ...row } = (await db().purchaseReceipt.findUniqueOrThrow({ where: { id: a.id }, include: { lines: true } })) as Json;
      await db().purchaseReceipt.create({ data: { ...row, id: randomUUID(), number: 'COPY', idempotencyKey: null } });
    })).rejects.toThrow(/unique/i);
  });
});

describe('compulsory purchase orders', () => {
  const need = (t: string, on: boolean) => api().patch(`${V}/settings/business`).set(auth(t)).send({ requirePurchaseOrder: on });

  it('are off until the owner turns them on, and then the server refuses goods without an order', async () => {
    const o = await shop();
    expect((await read(o.token, '/settings/business')).requirePurchaseOrder).toBe(false);
    await made(o.buy(o.token));
    const manager = await o.at([o.branchId], 'purchase_manager');
    expect((await need(manager, true)).status).toBe(403);
    await made(need(o.token, true));
    for (const t of [manager, o.token]) {
      const r = await o.buy(t, { supplierInvoiceNo: 'N-1' });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('PURCHASE_ORDER_REQUIRED');
    }
    expect(await o.stock()).toBe(10_000);
    const log = (await read(o.token, '/audit-logs?limit=100')).items.find((x: Json) => x.action === 'settings.updated');
    expect(log.summary).toContain('requirePurchaseOrder');
  });

  it('take in only what the order lists', async () => {
    const o = await shop();
    const purchaseOrderId = await o.order(20_000);
    const extra = { purchaseOrderId, lines: [{ productId: o.lamp.id, qtyMilli: 5_000, unitPriceMinor: 60_000 }, { productId: o.wire.id, qtyMilli: 1_000, unitPriceMinor: 100 }] };
    await made(need(o.token, true));
    const r = await o.buy(o.token, extra);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('PURCHASE_ORDER_REQUIRED');
    await made(o.buy(o.token, { purchaseOrderId, supplierInvoiceNo: 'first' }));
    await made(need(o.token, false));
    await made(o.buy(o.token, { ...extra, supplierInvoiceNo: 'later' }));
  });

  it('cannot be turned on where the plan has no purchase orders, and do not lock such a plan out', async () => {
    const o = await shop();
    await made(need(o.token, true));
    await runWithTenant({ organizationId: o.orgId }, () => db().subscription.updateMany({ data: { planCode: 'starter', features: APPROVED_FEATURES.starter } }));
    await made(o.buy(o.token));
    await made(need(o.token, false));
    const r = await need(o.token, true);
    expect(r.status).toBe(422);
  });
});

describe('the migration', () => {
  it('gives receipts saved before it the same bill identity the program gives new ones, and changes nothing else', async () => {
    const o = await shop();
    const numbers = ['INV-0042', '12/627', '126/27', '2026-27/0091', 'a.7', 'N/A', 'ＡＢ－５', '000', 'பில் 9', 'x/y/01'];
    const saved: Json[] = [];
    let n = 1000;
    for (const supplierInvoiceNo of numbers) saved.push(await made(o.buy(o.token, { supplierInvoiceNo, supplierInvoiceDate: '2026-03-31', lines: [{ productId: o.lamp.id, qtyMilli: (n += 1000), unitPriceMinor: 100 }] })));
    const april = await made(o.buy(o.token, { supplierInvoiceNo: 'inv 42', supplierInvoiceDate: '2026-04-01', ...separate([saved[0]]) }));
    await made(o.buy(o.token, { supplierInvoiceNo: 'INV42', supplierInvoiceDate: '2026-03-30', ...separate([saved[0], april]) }));
    // The same number again, so that a corrected receipt has to come after the one already there.
    const tamil = saved[numbers.indexOf('பில் 9')];
    await made(o.buy(o.token, { supplierInvoiceNo: 'பில்-9', supplierInvoiceDate: '2026-03-31', ...separate([tamil]) }));
    const migration = (name: string) => readFileSync(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), 'utf8');
    const sql = migration('20261226090000_one_receipt_per_delivery');
    const fill = sql.slice(sql.indexOf('WITH keyed'), sql.indexOf('-- CreateIndex'));
    const correct = migration('20261227094000_bill_key_on_every_system');
    const c = new pg.Client({ connectionString: testDb.adminUrl() });
    await c.connect();
    try {
      const rows = async () => (await c.query('SELECT * FROM purchase_receipts WHERE "organizationId" = $1 ORDER BY id', [o.orgId])).rows;
      const before = await rows();
      expect(before.filter((r) => r.billKey === null)).toHaveLength(2);
      expect(before.map((r) => r.billPart).filter((x) => x === 2)).toHaveLength(2);
      await c.query('UPDATE purchase_receipts SET "billKey" = NULL, "billYear" = NULL, "billPart" = 1');
      await c.query(fill);
      await c.query(correct);
      const unkeyed = (r: Json) => (r.billKey === null ? { ...r, billYear: null } : r);
      expect(await rows()).toEqual(before.map(unkeyed));
      // What the first migration gives on Linux, for both receipts and for the later one alone.
      const later = (await c.query(`SELECT max(id::text) AS id FROM purchase_receipts WHERE "organizationId" = $1 AND "billKey" = 'பல9'`, [o.orgId])).rows[0].id;
      for (const only of [null, later]) {
        const spoilt = await c.query(`UPDATE purchase_receipts SET "billKey" = 'பில9', "billPart" = CASE WHEN $2::text IS NULL THEN "billPart" ELSE 1 END WHERE "organizationId" = $1 AND "billKey" = 'பல9' AND ($2::text IS NULL OR id::text = $2)`, [o.orgId, only]);
        expect(spoilt.rowCount).toBe(only ? 1 : 2);
        await c.query(correct);
        expect(await rows()).toEqual(before.map(unkeyed));
      }
      // Running it again finds nothing to do.
      expect((await c.query(correct)).rowCount).toBe(0);
    } finally { await c.end(); }
  });
});

describe('produce bought from a farmer', () => {
  it('is entered once when two people type the farmer, and once when a request is sent again', async () => {
    const o = await shop();
    const buy = (farmer: object, x: object = {}, key?: string) => post(o.token, '/agriculture/procurements', { branchId: o.branchId, warehouseId: o.warehouseId, farmer, lines: [{ productId: o.lamp.id, qtyMilli: 5_000, unitPriceMinor: 1_000 }], ...x }, key);
    const both = await Promise.all([buy({ name: 'Ravi' }), buy({ name: 'ravi' })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const d = await refused(buy({ name: 'Ravi' }));
    // Another farmer of that name, or another phone number.
    await made(buy({ name: 'Ravi' }, separate(d)));
    const key = randomUUID();
    const [a, b] = [await made(buy({ name: 'Mani', phone: '9443012345' }, {}, key)), await made(buy({ name: 'Mani', phone: '9443012345' }, {}, key))];
    expect(b.id).toBe(a.id);
    await made(buy({ name: 'Mani', phone: '9443099999' }));
    expect((await read(o.token, '/suppliers?q=Mani')).items).toHaveLength(2);
    expect((await read(o.token, '/audit-logs?limit=100')).items.filter((x: Json) => x.entityId === a.id && x.action === 'farm.procured')).toHaveLength(1);
    expect(await o.stock()).toBe(20_000);
  });
});
