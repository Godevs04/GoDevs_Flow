/** Moving in, part 2: customers and suppliers from the list of another program, with the check, duplicates, saving once and undo. */
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { readAmount, readDay } from '../src/modules/opening/sheet';
import { api, businessOrg, openTill, useDatabase } from './helpers';
import { booksAgree, daysOn, get, inTenant, type Json, ledger, made, type Org, post, put, read, refused } from './pack-kit';

useDatabase();

const dmy = (days: number) => daysOn(days).split('-').reverse().join('/');
const sheet = (...rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
const HEAD = ['Party Name', 'Mobile No', 'GSTIN/UIN', 'Bill No', 'Bill Date', 'Due Date', 'Pending Amount', 'Advance'];
const check = (o: Org, who: string, csv: string, more: object = {}) => made(post(o.token, `/opening/import/${who}`, { csv, ...more }));
const save = (o: Org, who: string, csv: string, token: string, more: object = {}, key?: string) => post(o.token, `/opening/import/${who}`, { csv, token, commit: true, ...more }, key);
/** The check, and then the save that belongs to it. */
const bring = async (o: Org, who: string, csv: string, more: object = {}) => made(save(o, who, csv, (await check(o, who, csv, more)).token, more));
const line = (r: Json, n: number) => r.lines.find((l: Json) => l.line === n);
async function shop() {
  const o = await businessOrg();
  await openTill(o.token, o.branchId);
  await made(put(o.token, '/opening', { startDate: daysOn(0) }));
  return o;
}
const all = (o: Org, who: 'customers' | 'suppliers') => get(o.token, `/${who}?limit=100`).then((r) => r.items as Json[]);
async function duesAgree(o: Org) {
  await booksAgree(o);
  await inTenant(o, async () => {
    const [c, s, bills] = await Promise.all([
      db().customer.aggregate({ _sum: { balanceMinor: true } }), db().supplier.aggregate({ _sum: { balanceMinor: true } }),
      db().openingBill.groupBy({ by: ['kind'], where: { undoneAt: null, customerId: { not: null } }, _sum: { balanceMinor: true } }),
    ]);
    expect(Number(c._sum.balanceMinor ?? 0)).toBe(await ledger(o, '1100'));
    expect(Number(s._sum.balanceMinor ?? 0) + (await ledger(o, '2000'))).toBe(0);
    const of = (k: string) => Number(bills.find((b) => b.kind === k)?._sum.balanceMinor ?? 0);
    expect(of('bill') - of('advance')).toBe(await ledger(o, '1100'));
  });
}

describe('how amounts and dates are read', () => {
  it.each([['1,25,000.50', 12_500_050], ['₹ 8,000', 800_000], ['Rs. 99.5', 9950], ['1250', 125_000], ['0.05', 5], ['12,345.60 ', 1_234_560], ['100.500', 10_050], ['999999999999', null]])('%s', (text, minor) => {
    if (minor === null) expect(() => readAmount(text)).toThrow(/too large/); else expect(readAmount(text)?.minor).toBe(minor);
  });
  it.each(['12k', '1.5e5', '1,25', '12.345', 'abc', '1 000', '--5', '1,2345'])('refuses %s', (text) => expect(() => readAmount(text)).toThrow());
  it('knows Dr, Cr and minus', () => {
    expect(readAmount('8,000.00 Dr')).toEqual({ minor: 800_000, side: 'dr' });
    expect(readAmount('8,000.00Cr.')?.side).toBe('cr');
    expect(readAmount('-500')).toEqual({ minor: 50_000, side: 'minus' });
    expect(readAmount('(500.00)')?.side).toBe('minus');
    expect(() => readAmount('-500 Cr')).toThrow(/minus/);
    for (const none of ['', '0', '0.00', '-', ' ']) expect(readAmount(none)).toBeNull();
  });
  it.each([['03/04/2027', '2027-04-03'], ['3-4-27', '2027-04-03'], ['03.04.2027', '2027-04-03'], ['3 Apr 2027', '2027-04-03'], ['03-Apr-27', '2027-04-03'], ['2027-04-03', '2027-04-03'], ['03/04/2027 00:00:00', '2027-04-03'], ['29/02/2028', '2028-02-29'], ['', null]])('%s is %s', (text, day) => expect(readDay(text)).toBe(day));
  it.each(['03/25/2027', '29/02/2027', '31/04/2027', '45012', 'yesterday', '1/1/1850'])('refuses %s', (text) => expect(() => readDay(text)).toThrow());
});

describe('customers from a list', () => {
  let o: Org; let csv: string;
  beforeAll(async () => {
    o = await shop();
    csv = sheet(HEAD.concat('Salesman'),
      ['Ravi Stores', '98765 00001', '33AAACR1234F1Z5', '1021', dmy(-48), '', '8,000.00', '', 'Mani'],
      ['Ravi Stores', '', '', '1044', dmy(-29), dmy(-14), '4,500.00', '', ''],
      ['Anbu Traders', '9876500002', '', '', '', '', '', '2,000', ''],
      ['Only An Address', '9876500003', '', '', '', '', '', '', '']);
  });

  it('are checked first, and nothing is saved by that', async () => {
    const r = await check(o, 'customers', csv);
    expect(r).toMatchObject({ saved: false, rows: 4, counts: { new: 4, exists: 0, decide: 0, problem: 0 }, people: { new: 3, existing: 0 }, bills: 2, billsMinor: 12_500_00, advances: 1, advancesMinor: 2000_00, leftOut: null });
    expect(r.columns.unknown).toEqual(['Salesman']);
    expect(r.sampleDate).toBeDefined();
    expect(await all(o, 'customers')).toEqual([]);
    expect(await ledger(o, '1100')).toBe(0);
  });

  it('are saved once, also when two people press at the same moment', async () => {
    const { token } = await check(o, 'customers', csv);
    const two = await Promise.all([save(o, 'customers', csv, token), save(o, 'customers', csv, token)]);
    expect(two.map((x) => x.status).sort(), JSON.stringify(two.map((x) => x.body))).toEqual([201, 409]);
    const list = await all(o, 'customers');
    expect(list.map((c) => [c.name, c.balanceMinor]).sort()).toEqual([['Anbu Traders', -2000_00], ['Only An Address', 0], ['Ravi Stores', 12_500_00]]);
    expect(list.find((c) => c.name === 'Ravi Stores')).toMatchObject({ phone: '98765 00001', gstin: '33AAACR1234F1Z5', stateCode: '33' });
    // Line ends and spaces do not make another file.
    expect((await refused(save(o, 'customers', `${csv.replace(/\r\n/g, '\n')}\n`, token), 409)).message).toMatch(/saved already/);
    await duesAgree(o);
    const batch = (await get(o.token, '/opening/batches')).items[0];
    expect(batch).toMatchObject({ kind: 'customers', rowCount: 4, createdCount: 3, leftOutCount: 0 });
    const log = (await get(o.token, '/audit-logs?limit=20')).items.find((a: Json) => a.action === 'opening.imported');
    expect(log.summary).toContain('3 new');
    expect(log.summary).not.toMatch(/Ravi|98765/);
  });

  it('a repeat after a lost connection gives the same answer', async () => {
    const x = await shop();
    const { token } = await check(x, 'customers', csv);
    const a = await made(save(x, 'customers', csv, token, {}, 'lost-line'));
    const b = await made(save(x, 'customers', csv, token, {}, 'lost-line'));
    expect(b.batch.id).toBe(a.batch.id);
    expect(await ledger(x, '1100')).toBe(10_500_00);
  });

  it('who is there already is found by phone number and not changed; an old bill is not booked twice', async () => {
    const again = sheet(HEAD, ['RAVI STORES (Salem)', '+91 98765-00001', '', '1021', dmy(-48), '', '8000', ''], ['RAVI STORES (Salem)', '+91 98765-00001', '', '1099', dmy(-5), '', '100', '']);
    const r = await check(o, 'customers', again);
    expect(line(r, 2)).toMatchObject({ result: 'problem', message: expect.stringMatching(/1021 .* booked already/) });
    expect(line(r, 3)).toMatchObject({ result: 'exists' });
    await made(save(o, 'customers', again, r.token));
    const list = await all(o, 'customers');
    expect(list).toHaveLength(3);
    expect(list.find((c) => c.phone === '98765 00001')).toMatchObject({ name: 'Ravi Stores', balanceMinor: 12_600_00 });
    await duesAgree(o);
  });

  it('needs a new check when something changed in between', async () => {
    const next = sheet(HEAD, ['New Friend', '9876500044', '', '5', dmy(-3), '', '100', '']);
    const { token } = await check(o, 'customers', next);
    await made(post(o.token, '/customers', { name: 'Came Meanwhile', phone: '9876500044' }));
    expect((await refused(save(o, 'customers', next, token), 409)).details).toMatchObject({ checkAgain: true });
    await refused(save(o, 'customers', next, token, { decisions: { 2: 'skip' } }), 409);
    await refused(post(o.token, '/opening/import/customers', { csv: next, commit: true }), 422);
  });
});

describe('every mistake is named with its line, and only that line is left out', () => {
  it('customers', async () => {
    const o = await shop();
    const bad: [string[], RegExp][] = [
      [['', '9876511101', '', '', '', '', '', ''], /name is missing/],
      [['Wrong Phone', '12', '', '', '', '', '', ''], /valid phone/],
      [['Short Phone', '9.87654E+09', '', '', '', '', '', ''], /shortened/],
      [['Wrong Gstin', '9876511102', '33ABC', '', '', '', '', ''], /GSTIN/],
      [['No Number', '9876511103', '', '7', dmy(-3), '', '12k', ''], /not a number/],
      [['Month First', '9876511104', '', '7', '03/25/2026', '', '100', ''], /month first/],
      [['After Start', '9876511105', '', '7', dmy(0), '', '100', ''], /not before your start date/],
      [['Due Early', '9876511106', '', '7', dmy(-3), dmy(-4), '100', ''], /due before/],
      [['Two Kinds', '9876511107', '', '7', dmy(-3), '', '100 xx', ''], /not a number/],
      [['Empty Bill', '9876511108', '', '7', dmy(-3), '', '', ''], /no open amount/],
      [['Grand Total', '', '', '', '', '', '9,99,999.00', ''], /total/],
    ];
    const good = ['Good One', '9876511199', '', '1', dmy(-3), '', '100', ''];
    const csv = sheet(HEAD, good, ...bad.map(([r]) => r), ['Twice', '9876511120', '', '8', dmy(-3), '', '5', ''], ['Twice', '9876511120', '', '8', dmy(-3), '', '5', ''], ['Two Totals', '9876511121', '', '', '', '', '5', ''], ['Two Totals', '9876511121', '', '', '', '', '6', '']);
    const r = await check(o, 'customers', csv);
    bad.forEach(([, message], i) => expect(line(r, i + 3), `line ${i + 3}`).toMatchObject({ result: 'problem', message: expect.stringMatching(message) }));
    expect(line(r, 15).message).toMatch(/twice/);
    expect(line(r, 17).message).toMatch(/needs a bill number/);
    expect(r.counts).toMatchObject({ new: 3, problem: bad.length + 2 });
    // The lines left out come back with the reason and can be sent again after correcting.
    expect(r.leftOut.split('\r\n')[0]).toBe(`\ufeff${HEAD.join(',')},Reason`);
    await made(save(o, 'customers', csv, r.token));
    expect((await all(o, 'customers')).map((c) => c.name).sort()).toEqual(['Good One', 'Twice', 'Two Totals']);
    const back = await check(o, 'customers', r.leftOut);
    expect(back.columns.unknown).toEqual(['Reason']);
    expect(back.counts.problem).toBe(bad.length + 2);
    await duesAgree(o);
  });

  it('a bad line of a person holds back their other lines, so that no phone number is lost', async () => {
    const o = await shop();
    const r = await check(o, 'customers', sheet(HEAD, ['Mani', '12', '', '1', dmy(-3), '', '100', ''], ['Mani', '', '', '2', dmy(-3), '', '100', '']));
    expect(r.counts).toMatchObject({ new: 0, problem: 2 });
    expect(line(r, 3).message).toMatch(/Line 2/);
    await refused(save(o, 'customers', 'Name\nX', 'a'.repeat(64)), 409);
  });

  it('a file without a name column, without lines, or too long is refused', async () => {
    const o = await shop();
    await refused(post(o.token, '/opening/import/customers', { csv: 'Phone,Amount\n98765,1' }), 422);
    await refused(post(o.token, '/opening/import/customers', { csv: 'Name,Amount\n' }), 422);
    await refused(post(o.token, '/opening/import/customers', { csv: `Name\n${'A name\n'.repeat(5001)}` }), 422);
  });

  it('a cell that begins like a formula stays text in the files we give back', async () => {
    const o = await shop();
    const r = await check(o, 'customers', sheet(['Name', 'Phone', 'Amount'], ['=HYPERLINK("http://x")', '98', '1']));
    expect(r.leftOut).toContain(`"'=HYPERLINK`);
  });
});

describe('the saved lists', () => {
  it('show customers and suppliers apart, with the name on an entry by hand', async () => {
    const o = await shop();
    const buyer = await made(post(o.token, '/customers', { name: 'Hand Buyer' }));
    const seller = await made(post(o.token, '/suppliers', { name: 'Hand Seller' }));
    await made(post(o.token, '/opening/bills', { party: 'customer', partyId: buyer.id, kind: 'bill', amountMinor: 100_00, number: 'A1' }));
    await made(post(o.token, '/opening/bills', { party: 'supplier', partyId: seller.id, kind: 'bill', amountMinor: 200_00, number: 'B1' }));
    const csv = sheet(['Name'], ['From A List']);
    await made(save(o, 'suppliers', csv, (await check(o, 'suppliers', csv)).token));
    const of = async (q: string) => (await get(o.token, `/opening/batches${q}`)).items.map((b: Json) => [b.kind, b.partyName]);
    expect(await of('?for=customers')).toEqual([['bill', 'Hand Buyer']]);
    expect(await of('?for=suppliers')).toEqual([['suppliers', null], ['bill', 'Hand Seller']]);
    expect(await of('?for=accounts')).toEqual([]);
    expect(await of('')).toHaveLength(3);
    const wrong = await api().get('/api/v1/opening/batches?for=constructor').set({ Authorization: `Bearer ${o.token}` });
    expect(wrong.status).toBe(422);
  });
});

describe('a person decides what the program cannot know', () => {
  const base = ['', '', '', '', '', ''];
  it('same name, same GSTIN, archived, one number for two names', async () => {
    const o = await shop();
    const same = await made(post(o.token, '/customers', { name: 'Selvi' }));
    const chain = await made(post(o.token, '/customers', { name: 'Chain North', gstin: '33AAACC1234F1Z1', phone: '9876522201' }));
    const gone = await made(post(o.token, '/customers', { name: 'Old Friend', phone: '9876522202' }));
    expect((await api().delete(`/api/v1/customers/${gone.id}`).set({ Authorization: `Bearer ${o.token}` })).status).toBe(204);
    const csv = sheet(HEAD,
      ['Selvi', '', '', '1', dmy(-3), '', '10', ''], ['Chain South', '9876522299', '33AAACC1234F1Z1', '2', dmy(-3), '', '20', ''],
      ['Old Friend', '9876522202', '', '3', dmy(-3), '', '30', ''], ['Father', '9876522203', '', '4', dmy(-3), '', '40', ''], ['Son', '9876522203', '', '4', dmy(-3), '', '50', '']);
    const r = await check(o, 'customers', csv);
    expect([2, 3, 4, 5, 6].map((n) => [line(r, n).result, line(r, n).reason])).toEqual([['decide', 'name'], ['decide', 'gstin'], ['decide', 'archived'], ['new', undefined], ['decide', 'two_names']]);
    expect(line(r, 2).candidates).toMatchObject([{ id: same.id, name: 'Selvi' }]);
    expect([2, 3, 4, 5, 6].map((n) => line(r, n).decideAt)).toEqual([2, 3, 4, undefined, 6]);
    await refused(save(o, 'customers', csv, r.token), 422);
    // One answer for all of a kind, or per line.
    const more = { all: { name: 'use', gstin: 'new' }, decisions: { 4: 'use', 6: 'new' } };
    const d = await check(o, 'customers', csv, more);
    expect(d.counts).toMatchObject({ decide: 0, problem: 0, exists: 2, new: 3 });
    // An answered question keeps its choices, so that the answer can still be changed.
    expect(line(d, 2)).toMatchObject({ result: 'exists', reason: 'name', decideAt: 2, candidates: [{ id: same.id }] });
    expect(line(d, 6)).toMatchObject({ result: 'new', reason: 'two_names', decideAt: 6 });
    await made(save(o, 'customers', csv, d.token, more));
    const list = await all(o, 'customers');
    const owed = Object.fromEntries(list.map((c) => [c.name, c.balanceMinor]));
    expect(owed).toEqual({ Selvi: 10_00, 'Chain North': 0, 'Chain South': 20_00, 'Old Friend': 30_00, Father: 40_00, Son: 50_00 });
    expect(list.find((c) => c.id === gone.id).archivedAt).toBeNull();
    expect(list.find((c) => c.name === 'Son').phone).toBeNull();
    expect(list.find((c) => c.id === chain.id).name).toBe('Chain North');
    await duesAgree(o);
  });

  it('two names that are one person become one, and their bills are checked together', async () => {
    const o = await shop();
    const csv = sheet(HEAD, ['Father', '9876522203', '', '4', dmy(-3), '', '40', ''], ['Father and Son', '9876522203', '', '4', dmy(-3), '', '50', ''], ['Father and Son', '9876522203', '', '5', dmy(-3), '', '60', '']);
    const more = { all: { two_names: 'use' } };
    const r = await check(o, 'customers', csv, more);
    expect(line(r, 3).message).toMatch(/twice/);
    await made(save(o, 'customers', csv, r.token, more));
    expect((await all(o, 'customers')).map((c) => [c.name, c.balanceMinor])).toEqual([['Father', 100_00]]);
    await duesAgree(o);
  });

  it('left out, and an answer that is not one of the choices stays open', async () => {
    const o = await shop();
    await made(post(o.token, '/customers', { name: 'Selvi' }));
    const other = await shop();
    const theirs = await made(post(other.token, '/customers', { name: 'Selvi' }));
    const csv = sheet(['Name', ...base], ['Selvi', ...base], ['Another', ...base]);
    expect((await check(o, 'customers', csv, { decisions: { 2: theirs.id } })).counts.decide).toBe(1);
    const more = { decisions: { 2: 'skip' } };
    const r = await check(o, 'customers', csv, more);
    expect(r.counts).toMatchObject({ leftOut: 1, new: 1 });
    expect(line(r, 2)).toMatchObject({ result: 'left_out', reason: 'name', decideAt: 2 });
    await made(save(o, 'customers', csv, r.token, more));
    expect(await all(o, 'customers')).toHaveLength(2);
  });

  it('what Dr, Cr and a minus sign mean', async () => {
    const o = await shop();
    const csv = sheet(['Ledger Name', 'Phone', 'Closing Balance', 'Dr/Cr'], ['Debtor', '9876533301', '100', 'Dr'], ['Payer', '9876533302', '50.00 Cr', ''], ['Unclear', '9876533303', '-30', '']);
    const r = await check(o, 'customers', csv);
    expect(line(r, 4)).toMatchObject({ result: 'decide', reason: 'minus' });
    await bring(o, 'customers', csv, { minus: 'advance' });
    expect(Object.fromEntries((await all(o, 'customers')).map((c) => [c.name, c.balanceMinor]))).toEqual({ Debtor: 100_00, Payer: -50_00, Unclear: -30_00 });
    const sup = sheet(['Ledger Name', 'Debit', 'Credit'], ['We Owe Them', '', '700'], ['They Hold Ours', '200', '']);
    await bring(o, 'suppliers', sup);
    expect(Object.fromEntries((await all(o, 'suppliers')).map((c) => [c.name, c.balanceMinor]))).toEqual({ 'We Owe Them': 700_00, 'They Hold Ours': -200_00 });
    await duesAgree(o);
  });
});

describe('suppliers from a list', () => {
  it('are found by number only when the name fits', async () => {
    const o = await shop();
    const known = await made(post(o.token, '/suppliers', { name: 'Kumar Agencies', phone: '9876544401' }));
    await made(post(o.token, '/suppliers', { name: 'Balaji Mills', gstin: '33AAACB1234F1Z2' }));
    const csv = sheet([...HEAD, 'GST Amount', 'GST Rate', 'ITC claimed'], ['M/s. KUMAR AGENCIES', '9876544401', '', 'K1', dmy(-60), '', '1,180', '', '180', '18%', 'Yes'], ['Somebody Else', '9876544401', '', 'K2', dmy(-6), '', '10', '', '', '', ''], ['Balaji Mills Pvt Ltd', '', '33AAACB1234F1Z2', 'B1', dmy(-6), '', '20', '', '', '', 'no'], ['Fresh Supplier', '044 2345678', '', 'F1', dmy(-6), '', '30', '', '', '', '']);
    const r = await check(o, 'suppliers', csv);
    expect([2, 3, 4, 5].map((n) => [line(r, n).result, line(r, n).reason])).toEqual([['exists', undefined], ['decide', 'two_names'], ['exists', undefined], ['new', undefined]]);
    await bring(o, 'suppliers', csv, { all: { two_names: 'new' } });
    expect((await all(o, 'suppliers')).filter((s) => s.phone === '9876544401')).toHaveLength(2);
    const page = await get(o.token, `/suppliers/${known.id}`);
    expect(page.oldBills[0]).toMatchObject({ number: 'K1', amountMinor: 1180_00, taxMinor: 180_00, taxRate: 1800, creditTaken: true });
    expect(await ledger(o, '2000')).toBe(-1240_00);
    expect(await ledger(o, '1301')).toBe(0);
    await duesAgree(o);
  });
});

describe('undoing a file', () => {
  it('takes everything back, archives its new people, and lets the corrected file in', async () => {
    const o = await shop();
    const known = await made(post(o.token, '/customers', { name: 'Known', phone: '9876555501' }));
    const csv = (gstin: string) => sheet(HEAD, ['Known', '9876555501', '', '1', dmy(-3), '', '10', ''], ['Fresh', '9876555502', gstin, '2', dmy(-3), '', '20', ''], ['Buyer', '9876555503', '', '3', dmy(-3), '', '30', '']);
    const { batch } = await bring(o, 'customers', csv(''));
    const buyer = (await all(o, 'customers')).find((c) => c.name === 'Buyer');
    await made(post(o.token, '/quotations', { branchId: o.branchId, customerId: buyer.id, lines: [{ name: 'Work', qtyMilli: 1000, unitPriceMinor: 100, taxRate: 0 }] })).catch(() => undefined);
    const busy = await inTenant(o, () => db().quotation.count({ where: { customerId: buyer.id } }));
    const undone = await made(post(o.token, `/opening/batches/${batch.id}/undo`, { reason: 'Wrong GSTIN' }));
    expect(undone.state).toBe('undone');
    expect(await ledger(o, '1100')).toBe(0);
    expect((await all(o, 'customers')).map((c) => c.name).sort()).toEqual(busy ? ['Buyer', 'Known'] : ['Known']);
    await duesAgree(o);
    // The same phone number, corrected: the same person comes back with the new data, and nobody is asked.
    const next = csv('33AAACF1234F1Z9');
    const r = await check(o, 'customers', next);
    expect(r.counts).toMatchObject({ decide: 0, problem: 0 });
    await made(save(o, 'customers', next, r.token));
    const list = await all(o, 'customers');
    expect(list).toHaveLength(3);
    expect(list.find((c) => c.name === 'Fresh')).toMatchObject({ gstin: '33AAACF1234F1Z9', balanceMinor: 20_00 });
    expect(list.find((c) => c.id === known.id).balanceMinor).toBe(10_00);
    await duesAgree(o);
  });
});

describe('who may bring in a list', () => {
  it('an accountant only for people who are there; another business sees nothing', async () => {
    const o = await shop();
    await made(post(o.token, '/customers', { name: 'Known', phone: '9876566601' }));
    const { login, PASSWORD, roleId } = await import('./helpers');
    await made(post(o.token, '/users', { name: 'Accountant', email: 'acc@import.test', password: PASSWORD, roleIds: [await roleId(o.token, 'accountant')], branchAccess: { all: true, branchIds: [] } }));
    const a = { ...o, token: await login('acc@import.test') } as Org;
    const csv = sheet(HEAD, ['Known', '9876566601', '', '1', dmy(-3), '', '10', ''], ['Unknown', '9876566602', '', '1', dmy(-3), '', '10', '']);
    const r = await check(a, 'customers', csv);
    expect(line(r, 2).result).toBe('exists');
    expect(line(r, 3)).toMatchObject({ result: 'problem', message: expect.stringMatching(/role cannot add/) });
    await made(post(o.token, '/users', { name: 'Cashier', email: 'cash@import.test', password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } }));
    const cashier = await login('cash@import.test');
    expect((await post(cashier, '/opening/import/customers', { csv })).status).toBe(403);
    expect((await read(cashier, '/opening/sample/customers')).status).toBe(403);
    const other = await shop();
    expect((await check(other, 'customers', csv)).counts.new).toBe(2);
    await refused(save(other, 'customers', csv, r.token), 409);
  });

  it('the sample files are read by our own reader', async () => {
    const o = await businessOrg();
    await made(put(o.token, '/opening', { startDate: daysOn(1) }));
    for (const who of ['customers', 'suppliers']) {
      const text = (await read(o.token, `/opening/sample/${who}`)).text;
      const r = await check(o, who, text);
      expect(r.columns.unknown).toEqual([]);
      expect(r.lines.filter((l: Json) => l.result === 'problem')).toEqual([]);
      expect(r).toMatchObject({ bills: 2, billsMinor: 12_500_00 });
    }
  });
});
