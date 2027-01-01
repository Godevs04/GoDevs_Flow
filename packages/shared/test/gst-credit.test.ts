import { describe, expect, it } from 'vitest';
import { claimUntil, compareStatement, noTax, readPortalStatement, StatementError, taxTotal, unpaidShare, unpaidTooLongFrom, type BookedBill, type StatementDocument } from '../src/billing';

const US = '33AAAAA0000A1Z5', THEM = '33BBBBB1111B1Z3';
const bill = (o: Record<string, unknown> = {}) => ({ inum: 'INV-0042', typ: 'R', dt: '05-01-2027', val: 1180, pos: '33', rev: 'N', itcavl: 'Y', rsn: '', txval: 1000, cgst: 90, sgst: 90, igst: 0, cess: 0, ...o });
const file = (docdata: Record<string, unknown>, o: Record<string, unknown> = {}) => JSON.stringify({ chksum: 'x', data: { gstin: US, rtnprd: '012027', version: '1.0', gendt: '14-02-2027', docdata, ...o } });
const from = (...inv: Record<string, unknown>[]) => [{ ctin: THEM, trdnm: 'Supplier', supfildt: '11-02-2027', supprd: '012027', inv }];
const booked = (o: Partial<BookedBill> = {}): BookedBill => ({ id: 'a', supplierGstin: THEM, number: 'inv 42', date: '2027-01-05', tax: { cgst: 9000, sgst: 9000, igst: 0, cess: 0 }, ...o });
const docs = (...inv: Record<string, unknown>[]) => readPortalStatement(file({ b2b: from(...inv) })).documents;

describe('reading GSTR-2B', () => {
  it('reads the new form, with the taxes on the bill', () => {
    const s = readPortalStatement(file({ b2b: from(bill()) }));
    expect(s).toMatchObject({ gstin: US, month: '2027-01', generatedOn: '2027-02-14', repeated: 0, leftOut: [], expected: null, counted: 1 });
    expect(s.documents).toEqual([{ kind: 'bill', supplierGstin: THEM, supplierName: 'Supplier', number: 'INV-0042', date: '2027-01-05', replaces: null, totalMinor: 118_000, taxableMinor: 100_000, cgst: 9000, sgst: 9000, igst: 0, cess: 0, reverseCharge: false, available: 'yes', reason: null }]);
  });
  it('reads the old form, with the taxes per rate, and a file without the outer wrapper', () => {
    const { txval: _t, cgst: _c, sgst: _s, igst: _i, cess: _e, ...rest } = bill();
    const items = [{ num: 1, rt: 5, txval: 400.1, cgst: 10.01, sgst: 10.01 }, { num: 2, rt: 18, txval: 600.2, cgst: 54.02, sgst: 54.02, igst: 0, cess: 0.07 }];
    const inner = JSON.parse(file({ b2b: from({ ...rest, items }) })).data;
    expect(readPortalStatement('\uFEFF' + JSON.stringify(inner)).documents[0]).toMatchObject({ taxableMinor: 100_030, cgst: 6403, sgst: 6403, igst: 0, cess: 7 });
  });
  it('keeps what the portal says about the credit', () => {
    const s = readPortalStatement(file({ b2b: from(bill({ itcavl: 'N', rsn: 'P' }), bill({ inum: '2', rev: 'Y' })) }, { docRejdata: { b2b: from(bill({ inum: '3' })) } }));
    expect(s.documents.map((d) => [d.number, d.available, d.reason, d.reverseCharge])).toEqual([['INV-0042', 'no', 'P', false], ['2', 'yes', null, true], ['3', 'rejected', null, false]]);
    expect(s.counted).toBe(2);
  });
  it('reads corrected bills and notes', () => {
    const note = { ...bill(), ntnum: 'CN1', typ: 'C', suptyp: 'R' };
    const s = readPortalStatement(file({ b2ba: from(bill({ oinum: 'INV-0041', oidt: '04-01-2027' })), cdnr: [{ ctin: THEM, nt: [note, { ...note, ntnum: 'DN1', typ: 'D' }] }] }));
    expect(s.documents.map((d) => [d.kind, d.number, d.replaces])).toEqual([['bill', 'INV-0042', { number: 'INV-0041', date: '2027-01-04' }], ['credit_note', 'CN1', null], ['debit_note', 'DN1', null]]);
  });
  it('counts a repeated bill once and tells it, and names what it does not use', () => {
    const s = readPortalStatement(file({ b2b: from(bill(), bill()), isd: [{ ctin: THEM, doclist: [{}, {}] }], impg: [{}], something: [{}] }));
    expect(s.documents).toHaveLength(1);
    expect(s).toMatchObject({ repeated: 1, leftOut: [{ section: 'isd', count: 2 }, { section: 'impg', count: 1 }, { section: 'something', count: 1 }] });
  });
  it('sees that a part is missing', () => {
    const s = readPortalStatement(file({ b2b: from(bill()) }, { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 3 }], isd: [{ ttldocs: 9 }] } }));
    expect([s.expected, s.counted]).toEqual([3, 1]);
  });
  it('refuses what it cannot read, and never reads it as zero', () => {
    const bad: [string, RegExp][] = [
      ['PK\u0003\u0004', /cannot be read/], ['[]', /not a GSTR-2B file/], ['{"data":{"b2b":[]}}', /not a GSTR-2B file/], [file({}, { gstin: '' }), /which GSTIN/], [file({}, { rtnprd: '132027' }), /which month/], [file({}, { gendt: '31-02-2027' }), /proper date/],
      [file({ b2b: {} }), /form the program does not know/], [file({ b2b: [{ ctin: 'X', inv: [] }] }), /proper GSTIN/], [file({ b2b: from(bill({ inum: '' })) }), /without number/], [file({ b2b: from(bill({ cgst: 'ninety' })) }), /no number/],
      [file({ b2b: from(bill({ itcavl: undefined })) }), /whether the credit is available/], [file({ b2b: from(bill({ dt: '2027-01-05' })) }), /proper date/], [file({ b2b: from(bill({ items: [] })) }), /no amounts/], [file({ cdnr: [{ ctin: THEM, nt: [{ ...bill(), ntnum: '1' }] }] }), /neither a credit note/],
    ];
    for (const [text, why] of bad) { expect(() => readPortalStatement(text), text.slice(0, 80)).toThrow(StatementError); expect(() => readPortalStatement(text)).toThrow(why); }
  });
  it('reads 5,000 bills', () => {
    expect(docs(...Array.from({ length: 5000 }, (_, i) => bill({ inum: `A/${i + 1}` })))).toHaveLength(5000);
  });
});

describe('comparing with the purchases', () => {
  const one = (b: BookedBill[], d: StatementDocument[]) => compareStatement(b, d).bills[0]!;
  it('finds a bill however its number is typed (I3)', () => {
    expect(one([booked()], docs(bill()))).toMatchObject({ result: 'found', claimable: { cgst: 9000, sgst: 9000 } });
  });
  it('leaves a bill that is not there without any claim (I1)', () => {
    for (const b of [booked({ number: '43' }), booked({ supplierGstin: '33CCCCC2222C1Z1' }), booked({ date: '2026-03-31' }), booked({ number: null }), booked({ supplierGstin: null })]) expect(one([b], docs(bill()))).toMatchObject({ result: 'missing', claimable: noTax() });
  });
  it('counts a bill once that stands there twice (I5)', () => {
    const c = compareStatement([booked()], docs(bill(), bill()));
    expect([c.bills.length, c.unknown.length, taxTotal(c.bills[0]!.claimable)]).toEqual([1, 0, 18_000]);
    // Twice under one number with different amounts: the smaller one.
    expect(taxTotal(one([booked()], docs(bill(), bill({ cgst: 80, sgst: 80 }))).claimable)).toBe(16_000);
  });
  it('shows a difference and allows the smaller amount in each tax (I6)', () => {
    expect(one([booked()], docs(bill({ cgst: 85, sgst: 95 })))).toMatchObject({ result: 'differs', claimable: { cgst: 8500, sgst: 9000 } });
    expect(one([booked()], docs(bill({ cgst: 89.99, sgst: 91 })))).toMatchObject({ result: 'found', claimable: { cgst: 8999, sgst: 9000 } });
    expect(one([booked()], docs(bill({ cgst: 91.01 })))).toMatchObject({ result: 'differs', claimable: { cgst: 9000 } });
    // Another kind of tax is never taken for this one.
    expect(one([booked()], docs(bill({ cgst: 0, sgst: 0, igst: 180 })))).toMatchObject({ result: 'differs', claimable: noTax() });
  });
  it('allows nothing where the portal does not, or where the buyer owes the tax', () => {
    for (const o of [{ itcavl: 'N', rsn: 'C' }, { rev: 'Y' }]) expect(one([booked()], docs(bill(o)))).toMatchObject({ result: 'unavailable', claimable: noTax() });
  });
  it('adds up two deliveries on one bill', () => {
    const half = { cgst: 4500, sgst: 4500, igst: 0, cess: 0 };
    expect(one([booked({ tax: half }), booked({ id: 'b', tax: half })], docs(bill()))).toMatchObject({ ids: ['a', 'b'], result: 'found', claimable: { cgst: 9000, sgst: 9000 } });
  });
  it('lets a corrected bill take the place of the first one', () => {
    const d = readPortalStatement(file({ b2b: from(bill(), bill({ inum: 'INV-0041' })), b2ba: from(bill({ oinum: 'INV-0042', oidt: '05-01-2027', cgst: 50, sgst: 50 }), bill({ inum: 'INV-0099', oinum: 'INV-0041', oidt: '05-01-2027' })) })).documents;
    const c = compareStatement([booked(), booked({ id: 'b', number: 'INV-0041' })], d);
    expect(c.bills.map((b) => [b.result, taxTotal(b.claimable)])).toEqual([['differs', 10_000], ['missing', 0]]);
    expect(c.unknown.map((u) => u.number)).toEqual(['INV-0099']);
  });
  it('lists bills that are not in the books, and notes apart', () => {
    const d = readPortalStatement(file({ b2b: from(bill({ inum: '7' })), cdnr: [{ ctin: THEM, nt: [{ ...bill(), ntnum: '1', typ: 'C' }] }] })).documents;
    const c = compareStatement([], d);
    expect([c.bills.length, c.unknown.length, c.notes.length]).toEqual([0, 1, 1]);
  });
});

describe('days and shares', () => {
  it('allows a claim until 30 November after the financial year (I15)', () => {
    expect([claimUntil('2026-04-01'), claimUntil('2027-03-31'), claimUntil('2027-04-01')]).toEqual(['2027-11-30', '2027-11-30', '2028-11-30']);
  });
  it('counts 180 days from the bill', () => {
    expect(unpaidTooLongFrom('2027-01-01')).toBe('2027-07-01');
  });
  it('gives back the share of what is unpaid, never too little (I12)', () => {
    const c = { cgst: 9000, sgst: 9000, igst: 0, cess: 0 };
    expect(unpaidShare(c, 59_000, 118_000)).toEqual({ cgst: 4500, sgst: 4500, igst: 0, cess: 0 });
    expect(unpaidShare(c, 118_000, 118_000)).toEqual(c);
    expect(unpaidShare(c, 0, 118_000)).toEqual(noTax());
    expect(unpaidShare({ ...c, cgst: 100 }, 1, 3)).toMatchObject({ cgst: 34, sgst: 3000 });
  });
});
