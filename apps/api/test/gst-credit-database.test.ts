/** Credit on purchases: what the database refuses, whatever the program does. */
import { describe, expect, it } from 'vitest';
import { db, rawQuery, Prisma } from '../src/db/client';
import { api, auth, businessOrg, product, useDatabase } from './helpers';
import { inTenant, made, post, type Org } from './pack-kit';

useDatabase();
const US = '33AAAAA0000A1Z5', THEM = '33BBBBB1111B1Z3';
const TAX = { cgstMinor: 9000, sgstMinor: 9000 };
const code = (e: unknown): string | undefined => { const x = e as { code?: string; meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } }; return x?.meta?.driverAdapterError?.cause?.originalCode ?? x?.code; };
/** The code of the database for what is refused; 'accepted' if it is not. */
const answer = (p: Promise<unknown>) => p.then(() => 'accepted', code);

async function shop() {
  const o: Org = await businessOrg({ gstin: US });
  const supplier = (await made(post(o.token, '/suppliers', { name: 'Supplier', gstin: THEM })));
  const item = await product(o.token, { name: 'Goods', salePriceMinor: 200_000, taxRate: 1800 });
  const receive = async (no: string) => (await made(post(o.token, '/purchases', { supplierId: supplier.id, branchId: o.branchId, supplierInvoiceNo: no, lines: [{ productId: item.id, qtyMilli: 1000, unitPriceMinor: 100_000, taxRate: 1800 }] }))).id as string;
  /** Without the row the server makes, so that this test can try rows of its own. */
  const bare = async (no: string) => { const id = await receive(no); await inTenant(o, () => db().gstCredit.deleteMany({ where: { receiptId: id } })); return id; };
  const credit = (receiptId: string, over: object = {}) => inTenant(o, () => db().gstCredit.create({ data: { receiptId, branchId: o.branchId, gstin: US, billDate: new Date('2027-01-05'), billCgstMinor: 9000, billSgstMinor: 9000, waitingCgstMinor: 9000, waitingSgstMinor: 9000, ...over } }));
  return { o, receive, bare, credit };
}

describe('credit on purchases, in the database', () => {
  it('always adds up to the bill, in each tax, and never goes below zero', async () => {
    const { o, bare, credit } = await shop();
    const r = await bare('1');
    expect(await answer(credit(r, { waitingCgstMinor: 9001 }))).toBe('23514');
    expect(await answer(credit(r, { waitingCgstMinor: 10_000, waitingSgstMinor: 8000 }))).toBe('23514');
    expect(await answer(credit(r, { waitingCgstMinor: -1, claimedCgstMinor: 9001 }))).toBe('23514');
    const c = await credit(r);
    const move = (data: object) => answer(inTenant(o, () => db().gstCredit.update({ where: { id: c.id }, data })));
    expect(await move({ claimedCgstMinor: 9000 })).toBe('23514');
    expect(await move({ claimedCgstMinor: 9000, waitingCgstMinor: 0 })).toBe('accepted');
    expect(await move({ givenBackCgstMinor: 9000 })).toBe('23514');
  });

  it('stands once for a bill, and for exactly one', async () => {
    const { bare, credit } = await shop();
    const r = await bare('1');
    await credit(r);
    expect(await answer(credit(r))).toMatch(/P2002|23505/);
    expect(await answer(credit(r, { receiptId: null }))).toBe('23514');
  });

  it('keeps every step: none is changed, and each claim names its month', async () => {
    const { o, bare, credit } = await shop();
    const c = await credit(await bare('1'));
    const step = (data: object) => inTenant(o, () => db().gstCreditEntry.create({ data: { creditId: c.id, step: 'claim', returnMonth: '2027-01', ...TAX, ...data } }));
    const e = await step({});
    expect(await answer(inTenant(o, () => db().gstCreditEntry.update({ where: { id: e.id }, data: { cgstMinor: 1 } })))).toBe('23001');
    expect(await answer(step({ returnMonth: null }))).toBe('23514');
    expect(await answer(step({ returnMonth: '2027-13' }))).toBe('23514');
    expect(await answer(step({ cgstMinor: 0, sgstMinor: 0 }))).toBe('23514');
    expect(await answer(step({ cgstMinor: -1 }))).toBe('23514');
    for (const s of ['unclaim', 'claim_again']) expect(await answer(step({ step: s }))).toBe('23514');
    expect(await answer(step({ step: 'unclaim', followsId: e.id }))).toBe('accepted');
  });

  it('has one valid statement for a GSTIN and month', async () => {
    const o = await businessOrg({ gstin: US });
    const add = (over: object = {}) => inTenant(o, () => db().gstStatement.create({ data: { gstin: US, month: '2027-01', generatedOn: new Date('2027-02-14'), files: ['a'], ...over } }));
    const first = await add();
    expect(await answer(add())).toMatch(/P2002|23505/);
    expect(await answer(add({ month: '2027-02' }))).toBe('accepted');
    await inTenant(o, () => db().gstStatement.update({ where: { id: first.id }, data: { replacedAt: new Date() } }));
    expect(await answer(add())).toBe('accepted');
    expect(await answer(add({ month: '2027-3' }))).toBe('23514');
    expect(await answer(add({ month: '2027-03', files: [] }))).toBe('23514');
  });

  it('separates businesses: nothing of another one is seen or used', async () => {
    const a = await shop(), b = await shop();
    const ra = await a.bare('1');
    const c = await a.credit(ra);
    const s = await inTenant(a.o, () => db().gstStatement.create({ data: { gstin: US, month: '2027-01', generatedOn: new Date('2027-02-14'), files: ['a'], documents: { create: { kind: 'bill', supplierGstin: THEM, supplierName: 'S', number: '1', date: new Date('2027-01-05'), totalMinor: 118_000, taxableMinor: 100_000, available: 'yes' } } }, include: { documents: true } }));
    await inTenant(a.o, () => db().gstCreditEntry.create({ data: { creditId: c.id, step: 'claim', returnMonth: '2027-01', documentId: s.documents[0]!.id, ...TAX } }));
    await inTenant(b.o, async () => {
      for (const t of ['gst_credits', 'gst_credit_entries', 'gst_statements', 'gst_statement_documents']) expect(await rawQuery(Prisma.sql`SELECT 1 FROM ${Prisma.raw(t)}`), t).toEqual([]);
    });
    expect(await answer(b.credit(ra))).toBe('23503');
    expect(await answer(inTenant(b.o, () => db().gstCreditEntry.create({ data: { creditId: c.id, step: 'claim', returnMonth: '2027-01', ...TAX } })))).toBe('23503');
    expect(await answer(inTenant(a.o, () => rawQuery(Prisma.sql`INSERT INTO gst_statements (id, "organizationId", gstin, month, "generatedOn", files) VALUES (gen_random_uuid(), ${b.o.orgId}::uuid, ${US}, '2027-05', '2027-06-14', ARRAY['x'])`)))).not.toBe('accepted');
  });

  it('counts a purchase from before this step as it was booked: in the GST report, on return and when cancelled', async () => {
    const { o, bare } = await shop();
    const r = await bare('1');
    const report = async () => (await api().get('/api/v1/financials/gst').set(auth(o.token))).body;
    expect(await report()).toMatchObject({ inputTaxMinor: 18_000, claimedTaxMinor: 0, waitingTaxMinor: 0 });
    await made(post(o.token, `/purchases/${r}/void`, { reason: 'Typed by mistake' }));
    expect(await report()).toMatchObject({ inputTaxMinor: 0 });
  });
});
