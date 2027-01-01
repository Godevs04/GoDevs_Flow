/** Composition, and trades at a rate without credit: what they bill, what they pay, and what a change leaves alone. */
import { COMPOSITION_WORDS } from '@godevsflow/shared/billing';
import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { api, auth, businessOrg, openTill, product, useDatabase } from './helpers';
import { booksAgree, cash, daysOn, get, inTenant, ledger, made, patch, post, refused, type Json, type Org } from './pack-kit';

useDatabase();
const A = '33AAKCA1234F1Z5', SUPPLIER = '33AAACR5055K1Z5';
const shop = async (gstScheme?: string, over: Json = {}) => {
  const o = await businessOrg({ gstin: A, ...over });
  await openTill(o.token, o.branchId);
  if (gstScheme) await scheme(o, gstScheme);
  return o;
};
const scheme = (o: Org, gstScheme: string, over: Json = {}) => made(patch(o.token, '/organization', { gstScheme, ...(gstScheme === 'composition' ? { compositionConfirmed: true, address: { line1: '12 Main Road' } } : {}), ...over }));
const lamp = (o: Org, over: Json = {}) => product(o.token, { name: 'Lamp', salePriceMinor: 118_000, taxRate: 1800, hsn: '9405', ...over });
const sale = (o: Org, productId: string, amount: number, over: Json = {}) => post(o.token, '/sales', { branchId: o.branchId, lines: [{ productId, qtyMilli: 1000 }], payments: cash(amount), ...over });
const paper = async (o: Org, id: unknown) => Buffer.from((await get(o.token, `/print/sales/${String(id)}/escpos`)).bytes as string, 'base64').toString('latin1').replace(/\s+/g, ' ');
const seller = async (o: Org, id: unknown) => (await get(o.token, `/print/sales/${String(id)}`)).seller as Json;
let n = 0;
const buy = async (o: Org, productId: string, over: Json = {}) => {
  const s = await made(post(o.token, '/suppliers', { name: `Kumar ${++n}`, gstin: SUPPLIER }));
  return made(post(o.token, '/purchases', { supplierId: s.id, branchId: o.branchId, supplierInvoiceNo: `K-${n}`, lines: [{ productId, qtyMilli: 10_000, unitPriceMinor: 10_000 }], ...over }));
};
const branchOf = async (o: Org) => ((await api().get('/api/v1/auth/me').set(auth(o.token))).body.branches as Json[])[0]!;

describe('composition', () => {
  it('bills without GST, as a bill of supply with the words of the law at the top', async () => {
    const o = await shop('composition');
    expect(await branchOf(o)).toMatchObject({ chargesGst: false, gstCredit: false });
    const p = await lamp(o, { kind: 'service', priceIncludesTax: false, salePriceMinor: 100_000 });
    const s = await made(sale(o, p.id, 100_000));
    expect(s).toMatchObject({ taxMinor: 0, cgstMinor: 0, sgstMinor: 0, totalMinor: 100_000 });
    const text = await paper(o, s.id);
    expect(text).toContain('BILL OF SUPPLY');
    // At the top, before the name of the shop (rule 5(1)(f)).
    expect(text.indexOf(COMPOSITION_WORDS)).toBeGreaterThan(-1);
    expect(text.indexOf(COMPOSITION_WORDS)).toBeLessThan(text.indexOf('BILL OF SUPPLY'));
    expect(text.indexOf(COMPOSITION_WORDS)).toBeLessThan(12);
    expect(text).toContain(`GSTIN: ${A}`);
    expect(text).not.toMatch(/TAX INVOICE|CGST|SGST/);
    expect(await seller(o, s.id)).toMatchObject({ gstin: A, composition: true });
    expect(await ledger(o, '2101')).toBe(0);
    const note = await made(post(o.token, `/sales/${String(s.id)}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Broken' }));
    expect(note).toMatchObject({ taxMinor: 0, totalMinor: 100_000 });
    const credit = await paper(o, note.id);
    expect(credit).toContain('CREDIT NOTE');
    expect(credit).toMatch(new RegExp(`Against: ${String(s.number)} of \\d\\d \\w{3,4} \\d{4}`));
    expect(credit).not.toMatch(/CGST|SGST|IGST/);
    await booksAgree(o);
  });

  it('shows on paper what rule 49 asks for, to a registered customer too', async () => {
    const o = await shop('composition');
    const p = await lamp(o, { kind: 'service', hsn: '9405' });
    const near = await made(post(o.token, '/customers', { name: 'Erode Lights', phone: '9876543212', gstin: '33ABCDE1234F1Z5', address: { line1: '7 Bazaar Street', city: 'Erode' } }));
    const text = await paper(o, (await made(sale(o, p.id, 118_000, { customerId: near.id }))).id);
    for (const part of ['12 Main Road, ', `GSTIN: ${A}`, 'Erode Lights', '7 Bazaar Street, Erode', 'GSTIN: 33ABCDE1234F1Z5', 'HSN 9405', 'Lamp', 'Signature:']) expect(text).toContain(part);
    // A shop that charges GST keeps its short receipt.
    await scheme(o, 'regular');
    expect(await paper(o, (await made(sale(o, p.id, 118_000))).id)).not.toMatch(/HSN|Signature/);
  });

  it('bills a guest from another state for what is done here, and nothing else', async () => {
    const o = await shop('composition');
    const guest = await made(post(o.token, '/customers', { name: 'Anil', phone: '9876543213', address: { state: 'Karnataka' } }));
    const here = [await lamp(o, { name: 'Haircut', kind: 'service', hsn: '999721' }), await lamp(o, { name: 'Lunch', kind: 'service', hsn: '996331' }), await lamp(o, { name: 'Consultation', kind: 'service', hsn: '9993' })];
    for (const p of here) expect(await made(sale(o, p.id, 118_000, { customerId: guest.id }))).toMatchObject({ interState: false, placeOfSupply: '33', taxMinor: 0 });
    const shirt = await lamp(o, { name: 'Laundry', kind: 'service', hsn: '999712' });
    const lines = [here[0]!, shirt].map((p) => ({ productId: p.id, qtyMilli: 1000 }));
    expect((await refused(post(o.token, '/sales', { branchId: o.branchId, customerId: guest.id, lines, payments: cash(236_000) }), 409)).message).toMatch(/a bill of its own/);
  });

  it('holds for one PAN: another one is refused on the business and on a branch', async () => {
    const o = await shop();
    const other = await made(post(o.token, '/branches', { name: 'Madurai', code: 'MDU', gstin: '33ABCDE1234F1Z5' }));
    const on = { gstScheme: 'composition', compositionConfirmed: true, address: { line1: '12 Main Road' } };
    expect((await refused(patch(o.token, '/organization', on), 422)).message).toMatch(/Madurai has another PAN/);
    expect(await get(o.token, '/organization')).toMatchObject({ gstScheme: 'regular' });
    // The same PAN in another state is the same business.
    await made(patch(o.token, `/branches/${String(other.id)}`, { gstin: '29AAKCA1234F1Z2', gstinCorrection: true }));
    await made(patch(o.token, '/organization', on));
    await refused(patch(o.token, `/branches/${String(other.id)}`, { gstin: '33ABCDE1234F1Z5' }), 422);
    await refused(post(o.token, '/branches', { name: 'Salem', code: 'SLM', gstin: '33ABCDE1234F1Z5' }), 422);
    expect(await get(o.token, '/branches')).toMatchObject({ items: [{}, { name: 'Madurai', gstin: '29AAKCA1234F1Z2' }] });
  });

  it('is chosen only with the conditions confirmed, and an address to print', async () => {
    const o = await shop();
    const { message } = await refused(patch(o.token, '/organization', { gstScheme: 'composition' }), 422);
    expect(message).toMatch(/Confirm the conditions/);
    expect((await refused(patch(o.token, '/organization', { gstScheme: 'composition', compositionConfirmed: true }), 422)).message).toMatch(/street and city/);
    expect(await get(o.token, '/organization')).toMatchObject({ gstScheme: 'regular' });
    await scheme(o, 'composition');
    // A branch in another city prints its own address, so it needs one.
    await refused(post(o.token, '/branches', { name: 'Madurai', code: 'MDU', address: { city: 'Madurai' } }), 422);
    await made(post(o.token, '/branches', { name: 'Madurai', code: 'MDU', address: { line1: '3 West Street', city: 'Madurai' } }));
    expect(await inTenant(o, () => db().auditLog.count({ where: { summary: 'Composition scheme chosen, its conditions confirmed' } }))).toBe(1);
  });

  it('sends no goods to a branch in another state', async () => {
    const o = await shop();
    const p = await lamp(o);
    await buy(o, p.id);
    const far = await made(post(o.token, '/branches', { name: 'Hosur Road', code: 'BLR', gstin: '29AAKCA1234F1Z2' }));
    const near = await made(post(o.token, '/branches', { name: 'Salem', code: 'SLM' }));
    const place = async (b: Json) => made(post(o.token, '/warehouses', { branchId: b.id, name: `Store ${String(b.name)}`, code: `W${String(b.code)}`, type: 'store' }));
    const [there, close] = [await place(far), await place(near)];
    const move = (to: Json) => post(o.token, '/stock/transfers', { fromWarehouseId: o.warehouseId, toWarehouseId: to.id, lines: [{ productId: p.id, qtyMilli: 1000 }] });
    await made(move(there));
    await scheme(o, 'composition');
    expect((await refused(move(there), 409)).message).toMatch(/not even to a branch of your own/);
    await made(move(close));
  });

  it('takes the GST it pays into the cost, whatever is said on the purchase', async () => {
    const o = await shop('composition');
    const p = await lamp(o);
    expect(await buy(o, p.id)).toMatchObject({ taxUse: 'cost', taxMinor: 18_000 });
    expect(await buy(o, p.id, { gstForResale: true })).toMatchObject({ taxUse: 'cost' });
    expect(await ledger(o, '1200')).toBe(236_000);
    for (const a of ['1301', '1302', '1303']) expect(await ledger(o, a)).toBe(0);
    await booksAgree(o);
  });

  it('may not sell to another state: no bill, preview, quotation or order', async () => {
    const o = await shop('composition');
    const p = await lamp(o, { kind: 'service' });
    const far = await made(post(o.token, '/customers', { name: 'Bengaluru Lights', phone: '9876543211', gstin: '29ABCDE1234F1Z5' }));
    const near = await made(post(o.token, '/customers', { name: 'Erode Lights', phone: '9876543212', gstin: '33ABCDE1234F1Z5' }));
    expect((await refused(sale(o, p.id, 118_000, { customerId: far.id }), 409)).message).toMatch(/another state/);
    await refused(post(o.token, '/sales/preview', { branchId: o.branchId, customerId: far.id, lines: [{ productId: p.id, qtyMilli: 1000 }] }), 409);
    await refused(post(o.token, '/quotations', { branchId: o.branchId, customerId: far.id, validUntil: '2099-01-01', lines: [{ productId: p.id, qtyMilli: 1000 }] }), 409);
    expect(await inTenant(o, () => db().salesInvoice.count())).toBe(0);
    expect(await made(sale(o, p.id, 118_000, { customerId: near.id }))).toMatchObject({ taxMinor: 0, totalMinor: 118_000 });
    // Nothing is said about deleting an address: the law counts it, so the sale stays refused.
    await refused(sale(o, (await lamp(o, { name: 'Fan', kind: 'service', hsn: '998713' })).id, 118_000, { customerId: far.id }), 409);
    // A regular shop sells there as before.
    await scheme(o, 'regular');
    expect(await made(sale(o, p.id, 118_000, { customerId: far.id }))).toMatchObject({ igstMinor: 18_000, totalMinor: 118_000 });
  });

  it('has no GST credit from its old program either', async () => {
    const o = await shop('composition');
    const p = await lamp(o);
    const w = (await get(o.token, '/warehouses')).items[0] as Json;
    const r = await refused(post(o.token, '/stock/adjustments', { warehouseId: w.id, reason: 'opening', costsWithGst: true, lines: [{ productId: p.id, qtyMilli: 1000, unitCostMinor: 11_800 }] }), 422);
    expect(r.message).toMatch(/no GST credit/);
  });
});

describe('a rate without credit', () => {
  it('bills GST as before, and takes the GST it pays into the cost', async () => {
    const o = await shop('no_credit');
    expect(await branchOf(o)).toMatchObject({ chargesGst: true, gstCredit: false });
    const cut = await lamp(o, { name: 'Haircut', kind: 'service', salePriceMinor: 105_000, taxRate: 500 });
    const s = await made(sale(o, cut.id, 105_000));
    expect(s).toMatchObject({ taxMinor: 5_000, totalMinor: 105_000 });
    expect(await paper(o, s.id)).toContain('TAX INVOICE');
    expect(await seller(o, s.id)).toMatchObject({ composition: false });
    const wax = await lamp(o, { name: 'Wax' });
    expect(await buy(o, wax.id)).toMatchObject({ taxUse: 'cost' });
    expect(await ledger(o, '1200')).toBe(118_000);
    await booksAgree(o);
  });

  it('keeps the credit on goods sold on as they are, and gives it back when they go back', async () => {
    const o = await shop('no_credit');
    const oil = await lamp(o, { name: 'Hair oil' });
    const r = await buy(o, oil.id, { gstForResale: true });
    expect(r).toMatchObject({ taxUse: 'credit' });
    expect(await ledger(o, '1200')).toBe(100_000);
    expect(await made(post(o.token, `/purchases/${String(r.id)}/return`, { lines: [{ index: 0, qtyMilli: 5_000 }], reason: 'Broken' }))).toMatchObject({ taxUse: 'credit', taxMinor: 9_000 });
    await booksAgree(o);
    // The regular scheme and a shop without a GSTIN do not depend on that answer.
    const regular = await shop(), none = await businessOrg({ gstin: '' });
    expect(await buy(regular, (await lamp(regular)).id, { gstForResale: false })).toMatchObject({ taxUse: 'credit' });
    expect(await buy(none, (await lamp(none)).id, { gstForResale: true })).toMatchObject({ taxUse: 'cost' });
  });
});

describe('a change of the scheme', () => {
  it('leaves old bills as they were, on paper and in the figures', async () => {
    const o = await shop();
    const p = await lamp(o, { kind: 'service' });
    const before = await made(sale(o, p.id, 118_000));
    await scheme(o, 'composition');
    const during = await made(sale(o, p.id, 118_000));
    await scheme(o, 'regular');
    expect(await paper(o, before.id)).toContain('TAX INVOICE');
    expect(await paper(o, during.id)).toContain('BILL OF SUPPLY');
    expect(await made(post(o.token, `/sales/${String(before.id)}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], refundMethod: 'cash', reason: 'Broken' }))).toMatchObject({ taxMinor: 18_000 });
    const g = await get(o.token, `/financials/gst?from=${daysOn(-1)}&to=${daysOn(1)}`);
    expect(g).toMatchObject({ supplyBillsMinor: 118_000, outputTaxMinor: 0 });
    // The bill of supply is no sale at 0% in the view of GSTR-1.
    expect((g.outward as Json[]).map((r) => (r.id as Json).rate)).toEqual([1800, 1800]);
    expect(g.hsn).toMatchObject([{ id: { rate: 1800 }, taxable: 0 }]);
    await booksAgree(o);
  });

  it('is dated: the day of the supplier\'s bill decides, and the history shows the scheme once, for the whole business', async () => {
    const o = await shop();
    const p = await lamp(o);
    await scheme(o, 'composition', { gstinFrom: daysOn(-10) });
    expect(await buy(o, p.id, { supplierInvoiceDate: daysOn(-11) })).toMatchObject({ taxUse: 'credit' });
    expect(await buy(o, p.id, { supplierInvoiceDate: daysOn(-10) })).toMatchObject({ taxUse: 'cost' });
    const items = (await get(o.token, '/organization/gst-registrations')).items as Json[];
    expect(items).toMatchObject([{ branchId: null, gstin: A, scheme: 'composition', from: daysOn(-10) }, { branchId: null, gstin: A, scheme: 'regular', until: daysOn(-11) }]);
    await refused(patch(o.token, '/organization', { gstScheme: 'regular', gstinFrom: daysOn(-10) }), 422);
    await scheme(o, 'no_credit', { gstinCorrection: true });
    expect(await buy(o, p.id, { supplierInvoiceDate: daysOn(-10), gstForResale: true })).toMatchObject({ taxUse: 'credit' });
  });

  it('of the GSTIN keeps the scheme, and an unknown scheme is refused', async () => {
    const o = await shop('composition');
    await made(patch(o.token, '/organization', { gstin: '33ABCDE1234F1Z5' }));
    expect(await get(o.token, '/organization')).toMatchObject({ gstScheme: 'composition', gstin: '33ABCDE1234F1Z5' });
    await refused(patch(o.token, '/organization', { gstScheme: 'casual' }), 422);
    const other = await shop();
    expect(await get(other.token, '/organization')).toMatchObject({ gstScheme: 'regular' });
  });
});

describe('a guest from another state at a shop that charges GST', () => {
  it('pays CGST and SGST for what is done here, and IGST for goods', async () => {
    const o = await shop();
    const guest = await made(post(o.token, '/customers', { name: 'Anil', phone: '9876543213', address: { state: 'Karnataka' } }));
    const cut = await lamp(o, { name: 'Haircut', kind: 'service', hsn: '999721' }), lampOnly = await lamp(o, { kind: 'service' });
    expect(await made(sale(o, cut.id, 118_000, { customerId: guest.id }))).toMatchObject({ interState: false, placeOfSupply: '33', cgstMinor: 9_000, sgstMinor: 9_000, igstMinor: 0 });
    expect(await made(post(o.token, '/sales/preview', { branchId: o.branchId, customerId: guest.id, lines: [{ productId: cut.id, qtyMilli: 1000 }] }))).toMatchObject({ interState: false });
    expect(await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: guest.id, validUntil: '2099-01-01', lines: [{ productId: cut.id, qtyMilli: 1000 }] }))).toMatchObject({ interState: false, placeOfSupply: '33' });
    expect(await made(sale(o, lampOnly.id, 118_000, { customerId: guest.id }))).toMatchObject({ interState: true, placeOfSupply: '29', igstMinor: 18_000 });
  });

  it('pays them for a whole restaurant bill, the bottle of water included', async () => {
    const o = await shop();
    const guest = await made(post(o.token, '/customers', { name: 'Anil', phone: '9876543213', address: { state: 'Karnataka' } }));
    const water = await product(o.token, { name: 'Water', salePriceMinor: 11_800, taxRate: 1800, hsn: '2201', kind: 'service' });
    const order = await made(post(o.token, '/restaurant/orders', { branchId: o.branchId, type: 'takeaway', items: [{ productId: water.id, qtyMilli: 1000 }] }));
    await made(post(o.token, `/restaurant/orders/${String(order.id)}/kot`, {}));
    const bill = (over: Json) => post(o.token, `/restaurant/orders/${String(order.id)}/bill`, { customerId: guest.id, ...over });
    expect(await made(bill({ preview: true }))).toMatchObject({ interState: false });
    await made(bill({ payments: cash(11_800) }));
    expect(await inTenant(o, () => db().salesInvoice.findFirst({ select: { interState: true, placeOfSupply: true } }))).toEqual({ interState: false, placeOfSupply: '33' });
  });
});
