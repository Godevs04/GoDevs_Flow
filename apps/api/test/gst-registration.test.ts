import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, openTill, product, useDatabase } from './helpers';

useDatabase();

const GSTIN = '33AAKCA1234F1Z5';

async function shop(gstin: string) {
  const o = await businessOrg({ gstin });
  await openTill(o.token, o.branchId);
  const h = auth(o.token);
  const post = async (path: string, body: object, key?: string) => api().post(`/api/v1${path}`).set(h).set(key ? { 'Idempotency-Key': key } : {}).send(body);
  const ok = async (path: string, body: object, key?: string) => {
    const r = await post(path, body, key);
    if (r.status >= 300) throw new Error(`${path}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  // One price that holds the tax, one that does not.
  const inside = await product(o.token, { name: 'Mixer', kind: 'service', salePriceMinor: 118_000, taxRate: 1800, cessRate: 100, hsn: '8509', priceIncludesTax: true });
  const added = await product(o.token, { name: 'Cement', kind: 'service', salePriceMinor: 100_000, taxRate: 1800, priceIncludesTax: false });
  const sell = (productId: string, amountMinor: number, key: string) => post('/sales', { branchId: o.branchId, lines: [{ productId, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor }] }, key);
  const setGstin = async (v: string) => expect((await api().patch('/api/v1/organization').set(h).send({ gstin: v })).status).toBe(200);
  const receipt = async (id: string) => Buffer.from((await api().get(`/api/v1/print/sales/${id}/escpos`).set(h)).body.bytes as string, 'base64').toString('latin1');
  return { ...o, h, post, ok, inside, added, sell, setGstin, receipt };
}

const NO_TAX = { cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, taxMinor: 0 };

describe('a business without a GSTIN', () => {
  it('bills no GST: a price that holds the tax stays the price, and none is added to one that does not', async () => {
    const s = await shop('');
    const a = await s.sell(s.inside.id, 118_000, 'u1');
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ ...NO_TAX, taxableMinor: 118_000, totalMinor: 118_000 });
    expect(a.body.lines[0]).toMatchObject({ taxRate: 0, cessRate: 0, hsn: '8509' });
    const b = await s.sell(s.added.id, 100_000, 'u2');
    expect(b.body).toMatchObject({ ...NO_TAX, totalMinor: 100_000 });
    const paper = await s.receipt(a.body.id);
    expect(paper).not.toMatch(/TAX INVOICE|CGST|SGST|GSTIN/);
    // The preview is the bill, and nothing reached the GST accounts.
    expect((await s.ok('/sales/preview', { branchId: s.branchId, lines: [{ productId: s.added.id, qtyMilli: 1000 }] }))).toMatchObject({ ...NO_TAX, totalMinor: 100_000 });
    const { db } = await import('../src/db/client');
    const { runWithTenant } = await import('../src/lib/tenant-context');
    const gst = await runWithTenant({ organizationId: s.orgId }, () => db().journalLine.count({ where: { accountCode: { in: ['2100', '2101', '2102', '2103'] } } }));
    expect(gst).toBe(0);
  });

  it('keeps the rate on the item for the day it registers', async () => {
    const s = await shop('');
    expect((await api().get(`/api/v1/products/${s.inside.id}`).set(s.h)).body.product).toMatchObject({ taxRate: 1800, cessRate: 100, hsn: '8509' });
    await s.setGstin(GSTIN);
    const a = await s.sell(s.added.id, 118_000, 'k1');
    expect(a.body).toMatchObject({ cgstMinor: 9_000, sgstMinor: 9_000, totalMinor: 118_000 });
    expect(await s.receipt(a.body.id)).toContain('TAX INVOICE');
  });

  it('cannot be talked into GST by a quotation made while it was registered', async () => {
    const s = await shop(GSTIN);
    const customer = await s.ok('/customers', { name: 'Ravi', phone: '9876543210' });
    const q = await s.ok('/quotations', { branchId: s.branchId, customerId: customer.id, validUntil: '2099-01-01', lines: [{ productId: s.added.id, qtyMilli: 1000 }] });
    expect(q).toMatchObject({ taxMinor: 18_000, totalMinor: 118_000 });
    for (const status of ['sent', 'accepted']) await s.ok(`/quotations/${q.id}/status`, { status });
    await s.setGstin('');
    expect(await s.ok(`/quotations/${q.id}/convert`, { preview: true, taxRates: 'quoted' })).toMatchObject({ ...NO_TAX, totalMinor: 100_000, quotedTotalMinor: 118_000, rateChanges: [] });
    const inv = await s.ok(`/quotations/${q.id}/convert`, { taxRates: 'quoted', payments: [{ method: 'cash', amountMinor: 100_000 }] }, 'q1');
    expect(inv).toMatchObject({ ...NO_TAX, totalMinor: 100_000 });
    // A new quotation has none either.
    expect(await s.ok('/quotations', { branchId: s.branchId, customerId: customer.id, validUntil: '2099-01-01', lines: [{ productId: s.added.id, qtyMilli: 1000 }] })).toMatchObject({ taxMinor: 0, totalMinor: 100_000 });
  });
});

describe('a business with a GSTIN', () => {
  it('bills GST as before, and gives back on a return exactly what an old bill carried', async () => {
    const s = await shop(GSTIN);
    const a = await s.sell(s.added.id, 118_000, 'r1');
    expect(a.body).toMatchObject({ taxableMinor: 100_000, cgstMinor: 9_000, sgstMinor: 9_000, totalMinor: 118_000 });
    await s.setGstin('');
    const back = await s.ok(`/sales/${a.body.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Not needed' }, 'r2');
    expect(back).toMatchObject({ kind: 'credit_note', taxableMinor: 100_000, cgstMinor: 9_000, sgstMinor: 9_000, totalMinor: 118_000 });
    // The saved bill is as it was.
    expect((await api().get(`/api/v1/sales/${a.body.id}`).set(s.h)).body.invoice).toMatchObject({ cgstMinor: 9_000, totalMinor: 118_000 });
  });

  it('counts branch by branch, and the copy a branch got at signup follows a changed or removed GSTIN', async () => {
    const s = await shop(GSTIN);
    const first = async () => (await api().get('/api/v1/branches').set(s.h)).body.items[0] as { gstin: string | null };
    expect((await first()).gstin).toBe(GSTIN);
    await s.setGstin('33AAKCA9999F1Z5');
    expect((await first()).gstin).toBe('33AAKCA9999F1Z5');
    await s.setGstin('');
    expect((await first()).gstin).toBeNull();
    expect((await s.sell(s.added.id, 100_000, 'b1')).body).toMatchObject(NO_TAX);
    // One branch registers on its own.
    expect((await api().patch(`/api/v1/branches/${s.branchId}`).set(s.h).send({ gstin: GSTIN })).status).toBe(200);
    expect((await s.sell(s.added.id, 118_000, 'b2')).body).toMatchObject({ taxMinor: 18_000 });
    expect((await api().patch(`/api/v1/branches/${s.branchId}`).set(s.h).send({ gstin: '' })).status).toBe(200);
    expect((await s.sell(s.added.id, 100_000, 'b3')).body).toMatchObject(NO_TAX);
  });

  it('is told apart in the session, and an edit that leaves the GSTIN out does not remove it', async () => {
    const s = await shop(GSTIN);
    expect((await api().patch('/api/v1/organization').set(s.h).send({ phone: '9876500000' })).body.gstin).toBe(GSTIN);
    expect(s.session.branches[0]).toMatchObject({ chargesGst: true });
    const other = await businessOrg({ gstin: '' });
    expect(other.session.branches[0]).toMatchObject({ chargesGst: false });
    expect(other.session.branches[0].gstin).toBeUndefined();
  });
});
