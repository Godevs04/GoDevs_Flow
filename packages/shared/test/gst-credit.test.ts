import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { claimUntil, compareStatement, noTax, readPortalStatement, StatementError, statementNote, taxTotal, unpaidShare, unpaidTooLongFrom, type BookedBill, type StatementDocument } from '../src/billing';

const US = '33AAAAA0000A1Z5', THEM = '33BBBBB1111B1Z3';
const bill = (o: Record<string, unknown> = {}) => ({ inum: 'INV-0042', typ: 'R', dt: '05-01-2027', val: 1180, pos: '33', rev: 'N', itcavl: 'Y', rsn: '', txval: 1000, cgst: 90, sgst: 90, igst: 0, cess: 0, ...o });
const file = (docdata: Record<string, unknown>, o: Record<string, unknown> = {}) => JSON.stringify({ chksum: 'x', data: { gstin: US, rtnprd: '012027', version: '1.0', gendt: '14-02-2027', docdata, ...o } });
const from = (...inv: Record<string, unknown>[]) => [{ ctin: THEM, trdnm: 'Supplier', supfildt: '11-02-2027', supprd: '012027', inv }];
const booked = (o: Partial<BookedBill> = {}): BookedBill => ({ id: 'a', supplierGstin: THEM, number: 'inv 42', date: '2027-01-05', tax: { cgst: 9000, sgst: 9000, igst: 0, cess: 0 }, ...o });
const docs = (...inv: Record<string, unknown>[]) => readPortalStatement(file({ b2b: from(...inv) })).documents;

describe('reading GSTR-2B', () => {
  it('reads the new form, with the taxes on the bill', () => {
    const s = readPortalStatement(file({ b2b: from(bill()) }, { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 1 }] } }));
    expect(s).toMatchObject({ gstin: US, month: '2027-01', generatedOn: '2027-02-14', repeated: 0, leftOut: [], expected: 1, counted: 1 });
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
    const s = readPortalStatement(file({ b2b: from(bill(), bill()), isd: [{ ctin: THEM, doclist: [{}, {}] }], impg: [{}] }, { cpsumm: {} }));
    expect(s.documents).toHaveLength(1);
    expect(s).toMatchObject({ repeated: 1, leftOut: [{ section: 'isd', count: 2 }, { section: 'impg', count: 1 }] });
  });
  it('sees that a part is missing', () => {
    const s = readPortalStatement(file({ b2b: from(bill()) }, { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 3 }], isd: [{ ttldocs: 9 }] } }));
    expect([s.expected, s.counted]).toEqual([3, 1]);
  });
  it('refuses what it cannot read, and never reads it as zero', () => {
    const bad: [string, RegExp][] = [
      ['PK\u0003\u0004', /cannot be read/], ['[]', /not a GSTR-2B file/], ['{"data":{"b2b":[]}}', /looks like GSTR-1 or GSTR-2A/], ['{"data":{"x":[]}}', /not a GSTR-2B file/], [file({}, { gstin: '' }), /which GSTIN/], [file({}, { rtnprd: '132027' }), /which month/], [file({}, { gendt: '31-02-2027' }), /proper date/],
      [file({ b2b: {} }), /form the program does not know/], [file({ b2b: [{ ctin: 'X', inv: [] }] }), /proper GSTIN/], [file({ b2b: from(bill({ inum: '' })) }), /without number/], [file({ b2b: from(bill({ cgst: 'ninety' })) }), /no number/],
      [file({ b2b: from(bill({ itcavl: undefined })) }), /whether the credit is available/], [file({ b2b: from(bill({ dt: '2027-01-05' })) }), /proper date/], [file({ b2b: from({ inum: '1', dt: '05-01-2027', val: 1180, rev: 'N', itcavl: 'Y', items: [] }) }), /no amounts/], [file({ cdnr: [{ ctin: THEM, nt: [{ ...bill(), ntnum: '1' }] }] }), /neither a credit note/],
    ];
    for (const [text, why] of bad) { expect(() => readPortalStatement(text), text.slice(0, 80)).toThrow(StatementError); expect(() => readPortalStatement(text)).toThrow(why); }
  });
  it('reads 5,000 bills', () => {
    expect(docs(...Array.from({ length: 5000 }, (_, i) => bill({ inum: `A/${i + 1}` })))).toHaveLength(5000);
  });
});

/** Made up by hand, never from the portal: see fixtures/gstr-2b/README.md. */
const synthetic = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/gstr-2b/SYNTHETIC-${name}.json`, import.meta.url), 'utf8'));
const sectionsOf = (s: { leftOut: { section: string }[] }) => s.leftOut.map((x) => x.section);

describe('reading GSTR-2B: synthetic files of both forms', () => {
  it('the newer form: every document, what the portal says of it, and everything not used', () => {
    const s = readPortalStatement(JSON.stringify(synthetic('new-form').file));
    expect(s).toMatchObject({ month: '2026-12', expected: 10, counted: 10, repeated: 0 });
    expect(s.documents.map((d) => [d.kind, d.supplierGstin.slice(0, 7), d.number, d.available, d.reverseCharge, taxTotal(d)])).toEqual([
      ['bill', '33BBBBB', 'SYN/001', 'yes', false, 180_000], ['bill', '33BBBBB', 'SYN/002', 'yes', false, 25_000], ['bill', '33BBBBB', 'SYN/003', 'no', false, 18_000], ['bill', '33BBBBB', 'SYN/004', 'yes', true, 5_000],
      ['bill', '29CCCCC', 'SYN/001', 'yes', false, 90_000], ['bill', '33BBBBB', 'SYN/OLD-9A', 'yes', false, 36_000], ['bill', '33DDDDD', 'SYN/E1', 'yes', false, 18_000],
      ['credit_note', '33BBBBB', 'SYN/CN1', 'yes', false, 18_000], ['debit_note', '33BBBBB', 'SYN/DN1', 'yes', false, 1_800], ['credit_note', '33BBBBB', 'SYN/CN0A', 'yes', false, 3_600],
      ['bill', '33BBBBB', 'SYN/UNPAID', 'reversed', false, 0], ['bill', '33BBBBB', 'SYN/REJ', 'rejected', false, 9_000],
    ]);
    expect(Object.fromEntries(s.leftOut.map((x) => [x.section, x.count]))).toEqual({ isd: 1, impg: 1, impgsez: 1, declared: 1 });
  });
  it('the older form: several rates on a bill, several suppliers with the same number', () => {
    const s = readPortalStatement(JSON.stringify(synthetic('old-form').file));
    expect(s).toMatchObject({ month: '2021-03', expected: 4, counted: 4, leftOut: [] });
    expect(s.documents.map((d) => [d.supplierGstin.slice(0, 7), d.number, d.taxableMinor, d.cgst, d.igst, d.cess])).toEqual([['33BBBBB', 'SYN/101', 1_450_000, 129_500, 0, 24_000], ['33BBBBB', 'SYN/102', 100_000, 2_500, 0, 0], ['29CCCCC', 'SYN/101', 100_000, 0, 18_000, 0], ['33BBBBB', 'SYN/CN7', 10_000, 900, 0, 0]]);
  });
  it('refuses a file laid out like GSTR-1 or GSTR-2A, which says nothing about the credit', () => {
    expect(() => readPortalStatement(JSON.stringify(synthetic('other-layout')))).toThrow(/looks like GSTR-1 or GSTR-2A, not GSTR-2B/);
  });
  it('refuses the fixture itself with its label on, so that it can never pass for a file of the portal', () => {
    expect(() => readPortalStatement(JSON.stringify(synthetic('new-form')))).toThrow(StatementError);
  });
});

describe('reading GSTR-2B: nothing unknown is passed over', () => {
  const full = { cpsumm: { b2b: [{ ctin: THEM, ttldocs: 1 }] } };
  const one = { b2b: from(bill()) };
  it('refuses an unknown part with something in it, wherever it stands, and names it', () => {
    const places: [string, string][] = [
      ['top', file(one, { ...full, newpart: [{ a: 1 }] })], ['object', file({ ...one, newpart: { a: 1 } }, full)], ['list', file({ ...one, newpart: [{}] }, full)], ['rejected', file(one, { ...full, docRejdata: { newpart: [{}] } })],
      ['summary', file(one, { cpsumm: { ...full.cpsumm, newpart: [{ ttldocs: 1 }] } })], ['reversal', file({ ...one, itcrev: [{ newpart: [{}] }] }, full)], ['supplier', file({ b2b: [{ ...from(bill())[0], newpart: [{}] }] }, full)],
      ['bill', file({ b2b: from(bill({ newpart: { tax: 5 } })) }, full)], ['rate', file({ b2b: from(bill({ items: [{ txval: 1000, cgst: 90, sgst: 90, newpart: [1] }] })) }, full)], ['cover', JSON.stringify({ ...JSON.parse(file(one, full)), newpart: [1] })],
    ];
    for (const [where, text] of places) expect(() => readPortalStatement(text), where).toThrow(/a part “newpart” .* does not know/);
  });
  it('lets an unknown part pass only when it is empty', () => {
    expect(readPortalStatement(file({ ...one, newpart: [], other: {} }, { ...full, third: null })).leftOut).toEqual([]);
  });
  it('reads on past an unknown detail, and tells it', () => {
    const s = readPortalStatement(file({ b2b: from(bill({ newtax: 50 }), bill({ inum: '2', newtax: 0 })) }, { cpsumm: { b2b: [{ ttldocs: 2 }] }, filecount: 2 }));
    expect(s.leftOut).toEqual([{ section: 'field:filecount', count: 1 }, { section: 'field:newtax', count: 2 }]);
    expect(s.leftOut.map(statementNote)).toEqual(['An unknown detail “filecount” in 1 place. It was not used.', 'An unknown detail “newtax” in 2 places. It was not used.']);
  });
  it('gives up when there is too much it does not know', () => {
    expect(() => readPortalStatement(file({ b2b: from(bill(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`x${i}`, 1])))) }))).toThrow(/Too much/);
  });
  it('refuses known parts in an unknown form instead of counting them as none', () => {
    for (const k of ['isd', 'impg', 'impgsez', 'itcrev', 'cdnr', 'ecom']) expect(() => readPortalStatement(file({ [k]: 'x' })), k).toThrow(/has a form the program does not know/);
    expect(() => readPortalStatement(file({}, { docRejdata: [{}] }))).toThrow(/docRejdata/);
    expect(() => readPortalStatement(file({ b2b: [{ ctin: THEM }] }))).toThrow(/no list of documents/);
  });
  it('reads a statement without any document, and one without some parts', () => {
    expect(readPortalStatement(file({}, { cpsumm: {} }))).toMatchObject({ documents: [], expected: 0, counted: 0, leftOut: [] });
    expect(readPortalStatement(file({ b2b: [], cdnr: null }, { cpsumm: {}, docRejdata: {} })).documents).toEqual([]);
  });
  it('tells when the summary is missing or cannot be read, and when it names more than the lists show', () => {
    expect(readPortalStatement(file(one))).toMatchObject({ expected: null, leftOut: [{ section: 'unchecked', count: 1 }] });
    expect(sectionsOf(readPortalStatement(file(one, { cpsumm: { b2b: [{ ctin: THEM }] } })))).toEqual(['unchecked']);
    const s = readPortalStatement(file({}, { cpsumm: { b2b: [{ ttldocs: 2 }], isd: [{ ttldocs: 3 }], itcrev: [{ b2b: { ttldocs: 1 } }] }, cpSummRej: { b2b: [{ ttldocs: 4 }] }, itcsumm: { itcavl: {}, newtotal: { igst: 5 }, zero: { igst: 0 } } }));
    expect([s.expected, s.counted]).toEqual([2, 0]);
    expect(Object.fromEntries(s.leftOut.map((x) => [x.section, x.count]))).toEqual({ isd: 3, 'missing:reversed': 1, 'missing:rejected': 4, 'total:newtotal': 1 });
    expect(sectionsOf(readPortalStatement(file(one, { ...full, itcsumm: { itcrev: { nonrevsup: { cgst: 90 } } } })))).toEqual(['missing:reversed']);
  });
  it('names rejected imports, and what the business stated on the portal', () => {
    const s = readPortalStatement(file({ cdnr: [{ ctin: THEM, nt: [{ ...bill(), inum: undefined, ntnum: 'C1', typ: 'C', itcRedReq: 'Y', declCgst: 5 }] }] }, { cpsumm: { cdnr: [{ ttldocs: 1 }] }, docRejdata: { impg: [{}] } }));
    expect(s.leftOut.map(statementNote)).toEqual(['1 entry for which you stated on the portal how much credit to give back. The program does not use that amount.', '1 entry: goods imported from abroad, rejected by you on the portal. Not used.']);
  });
  it('asks each bill for its credit, its reverse charge and its amounts', () => {
    const bad: [Record<string, unknown>, RegExp][] = [
      [{ itcavl: 'T' }, /does not know the sign “T”/], [{ rev: undefined }, /reverse charge/], [{ txval: undefined, cgst: undefined, sgst: undefined, igst: undefined, cess: undefined }, /no amounts/],
      [{ txval: undefined, cgst: undefined, sgst: undefined, igst: undefined, cess: undefined, items: [] }, /no amounts/], [{ items: [{ txval: 1000, cgst: 50, sgst: 50 }] }, /do not add up/],
    ];
    for (const [o, why] of bad) expect(() => docs(bill(o)), JSON.stringify(o)).toThrow(why);
    expect(docs(bill({ items: [] }))[0]).toMatchObject({ cgst: 9000 });
    expect(docs(bill({ items: [{ txval: 600, cgst: 54, sgst: 54 }, { txval: 400, cgst: 36, sgst: 36 }] }))[0]).toMatchObject({ taxableMinor: 100_000, cgst: 9000 });
  });
  it('refuses broken and oversized files as a whole', () => {
    const text = file(one, full);
    for (const t of ['', ' ', '\u0000', text.slice(0, -5), text.slice(5), `${text}${text}`, 'null', '7', '"x"']) expect(() => readPortalStatement(t), JSON.stringify(t.slice(0, 20))).toThrow(StatementError);
    expect(() => docs(...Array.from({ length: 50_001 }, (_, i) => bill({ inum: `A/${i}` })))).toThrow(/more than 50,000 bills/);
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
  it('allows nothing where the portal wants the credit back (rule 37A), whatever else stands in the file', () => {
    const read = (docdata: Record<string, unknown>) => readPortalStatement(file(docdata)).documents;
    const bare = { inum: 'INV-0042', typ: 'R', dt: '05-01-2027', val: 1180, rev: 'N', itcavl: 'Y' };
    for (const d of [read({ itcrev: [{ b2b: from(bare) }] }), read({ b2b: from(bill()), itcrev: [{ b2b: from(bare) }] }), read({ itcrev: { b2b: from(bare) }, b2ba: from(bill({ oinum: 'INV-0041', oidt: '04-01-2027' })) }), read({ b2b: from(bill()), itcrev: [{ b2ba: from({ ...bare, inum: 'INV-0043', oinum: 'INV-0042', oidt: '05-01-2027' }) }] })]) {
      const r = one([booked()], d);
      expect(r).toMatchObject({ result: 'unavailable', document: { available: 'reversed' } });
      expect(taxTotal(r.claimable)).toBe(0);
    }
  });
  it('offers nothing for a correction below zero', () => {
    const r = one([booked()], readPortalStatement(file({ b2ba: from(bill({ oinum: 'INV-0042', oidt: '05-01-2027', txval: -100, cgst: -9, sgst: -9 })) })).documents);
    expect([r.result, taxTotal(r.claimable)]).toEqual(['differs', 0]);
  });
  it('keeps the same number in another financial year, or of another supplier, apart', () => {
    const d = [...docs(bill({ dt: '31-03-2026' })), ...readPortalStatement(file({ b2b: [{ ctin: '29CCCCC2222C1Z1', inv: [bill()] }] })).documents];
    expect(one([booked({ date: '2026-04-01' })], d).result).toBe('missing');
    expect(one([booked({ date: '2026-03-31' })], d).result).toBe('found');
    expect(one([booked({ date: '2027-01-05' })], d).result).toBe('missing');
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
