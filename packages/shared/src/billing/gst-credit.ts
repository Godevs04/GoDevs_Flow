import { billKey, billYear } from './purchase';

/**
 * GST on purchases as credit: what the law lets a business claim, and when. Scope: docs/product/GST_CREDIT_STATES_SCOPE.md.
 * Nothing here decides that a credit may be claimed. It compares, counts and warns; a person decides.
 */
export const TAX_HEADS = ['cgst', 'sgst', 'igst', 'cess'] as const;
export type TaxHead = (typeof TAX_HEADS)[number];
/** An amount for each of the four taxes, in paise. They are never mixed: each has a credit of its own. */
export type TaxAmounts = Record<TaxHead, number>;

export const noTax = (): TaxAmounts => ({ cgst: 0, sgst: 0, igst: 0, cess: 0 });
const each = (f: (h: TaxHead) => number): TaxAmounts => ({ cgst: f('cgst'), sgst: f('sgst'), igst: f('igst'), cess: f('cess') });
export const addTax = (a: TaxAmounts, b: TaxAmounts) => each((h) => a[h] + b[h]);
export const lessTax = (a: TaxAmounts, b: TaxAmounts) => each((h) => a[h] - b[h]);
export const smallerTax = (a: TaxAmounts, b: TaxAmounts) => each((h) => Math.max(0, Math.min(a[h], b[h])));
export const taxTotal = (a: TaxAmounts) => TAX_HEADS.reduce((n, h) => n + a[h], 0);

// ---------------------------------------------------------------- days

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The last day to claim the credit of a bill: 30 November after the end of its financial year (section 16(4) CGST Act). Earlier, if the annual return is filed before; the program cannot know that. */
export const claimUntil = (billDay: string) => `${billYear(new Date(`${billDay}T00:00:00+05:30`)) + 1}-11-30`;
/** The first day on which an unpaid bill is more than 180 days old (section 16(2), second proviso; rule 37). */
export const unpaidTooLongFrom = (billDay: string) => isoDay(Date.parse(`${billDay}T00:00:00Z`) + 181 * DAY);
/** The part of claimed credit that belongs to what is still unpaid. Rounded up: too little given back would be the business's loss. */
export const unpaidShare = (claimed: TaxAmounts, unpaidMinor: number, billMinor: number): TaxAmounts =>
  each((h) => (billMinor <= 0 || unpaidMinor <= 0 ? 0 : Math.min(claimed[h], Number((BigInt(claimed[h]) * BigInt(Math.min(unpaidMinor, billMinor)) + BigInt(billMinor) - 1n) / BigInt(billMinor)))));

// ---------------------------------------------------------------- the file of the portal

export type StatementKind = 'bill' | 'credit_note' | 'debit_note';
/** `no`: the portal itself says that the credit is not available. `rejected`: the business rejected the bill on the portal. */
export type StatementAvailable = 'yes' | 'no' | 'rejected';
export interface StatementDocument extends TaxAmounts {
  kind: StatementKind;
  supplierGstin: string;
  supplierName: string;
  number: string;
  /** YYYY-MM-DD */
  date: string;
  /** Of a corrected bill or note: what it takes the place of. */
  replaces: { number: string; date: string } | null;
  totalMinor: number;
  taxableMinor: number;
  /** The buyer pays this tax himself. Not handled yet: shown, never offered for a claim. */
  reverseCharge: boolean;
  available: StatementAvailable;
  /** The portal's letter for why not. Its meaning is not explained by the program. */
  reason: string | null;
}
export interface PortalStatement {
  gstin: string;
  /** YYYY-MM */
  month: string;
  /** Day the portal made it, YYYY-MM-DD. */
  generatedOn: string;
  documents: StatementDocument[];
  /** The same bill, word for word, standing in the file again. */
  repeated: number;
  /** What the program does not use, with how many: credit passed on by a head office, imports. */
  leftOut: { section: string; count: number }[];
  /** Bills that the summary of the file counts, where it has one. More than `counted` means that a part is missing. */
  expected: number | null;
  counted: number;
}
/** What is wrong with a file, in words for the person who chose it. */
export class StatementError extends Error {}

const GSTIN = /^[0-9]{2}[A-Z0-9]{13}$/;
/** Up to 50,000 bills in one file. A bigger one is refused, not cut. */
export const MAX_STATEMENT_DOCUMENTS = 50_000;
/** Sections with documents the program reads: [name, list inside the supplier, key of the number, key of the corrected number, key of its date]. */
const READ = [['b2b', 'inv', 'inum'], ['b2ba', 'inv', 'inum', 'oinum', 'oidt'], ['ecom', 'inv', 'inum'], ['ecoma', 'inv', 'inum', 'oinum', 'oidt'], ['cdnr', 'nt', 'ntnum'], ['cdnra', 'nt', 'ntnum', 'ontnum', 'ontdt']] as const;
const LEFT_OUT: Record<string, string | null> = { isd: 'doclist', isda: 'doclist', impg: null, impga: null, impgsez: 'boe', impgseza: 'boe' };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown, where: string): Obj[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every(isObj)) throw new StatementError(`The part “${where}” of this file has a form the program does not know. Nothing was taken from it.`);
  return v;
};
/** DD-MM-YYYY to YYYY-MM-DD. Refuses days that do not exist. */
function day(v: unknown, where: string): string {
  const m = typeof v === 'string' ? /^(\d{2})-(\d{2})-(\d{4})$/.exec(v.trim()) : null;
  const iso = m && `${m[3]}-${m[2]}-${m[1]}`;
  if (!iso || Number.isNaN(Date.parse(iso)) || isoDay(Date.parse(iso)) !== iso) throw new StatementError(`${where} has no proper date.`);
  return iso;
}
/** Rupees to paise. An amount that is not a number is refused, never read as 0. A missing one is 0: the portal leaves out taxes that do not apply. */
function paise(v: unknown, where: string): number {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : Number.NaN;
  const p = Math.round(n * 100);
  if (!Number.isSafeInteger(p)) throw new StatementError(`${where} has an amount that is no number.`);
  return p;
}

/** Older files list the taxes per rate in `items`, newer ones state them on the bill. */
function amounts(d: Obj, where: string) {
  const rows = d.items === undefined ? [d] : list(d.items, where);
  if (!rows.length) throw new StatementError(`${where} has no amounts.`);
  const sum = (k: string) => rows.reduce((n, r) => n + paise(r[k], where), 0);
  return { taxableMinor: sum('txval'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), cess: sum('cess') };
}

function readSection(part: Obj, rejected: boolean, out: StatementDocument[]) {
  for (const [section, inside, no, oldNo, oldDate] of READ) {
    for (const s of list(part[section], section)) {
      const ctin = typeof s.ctin === 'string' ? s.ctin.trim().toUpperCase() : '';
      if (!GSTIN.test(ctin)) throw new StatementError(`A supplier in “${section}” has no proper GSTIN.`);
      for (const d of list(s[inside], section)) {
        const number = typeof d[no] === 'string' || typeof d[no] === 'number' ? String(d[no]).trim() : '';
        const where = `${inside === 'nt' ? 'Note' : 'Bill'} ${number || '(without number)'} of ${ctin}`;
        if (!number) throw new StatementError(`${where} cannot be read.`);
        const note = inside === 'nt';
        if (note && d.typ !== 'C' && d.typ !== 'D') throw new StatementError(`${where} is neither a credit note nor a debit note.`);
        if (!rejected && d.itcavl !== 'Y' && d.itcavl !== 'N') throw new StatementError(`${where} does not say whether the credit is available.`);
        out.push({
          kind: note ? (d.typ === 'C' ? 'credit_note' : 'debit_note') : 'bill',
          supplierGstin: ctin, supplierName: typeof s.trdnm === 'string' ? s.trdnm.trim().slice(0, 200) : '', number: number.slice(0, 60), date: day(d.dt, where),
          replaces: oldNo && oldDate && d[oldNo] ? { number: String(d[oldNo]).trim().slice(0, 60), date: day(d[oldDate], where) } : null,
          totalMinor: paise(d.val, where), ...amounts(d, where), reverseCharge: d.rev === 'Y',
          available: rejected ? 'rejected' : d.itcavl === 'Y' ? 'yes' : 'no', reason: typeof d.rsn === 'string' && d.rsn.trim() ? d.rsn.trim().slice(0, 20) : null,
        });
        if (out.length > MAX_STATEMENT_DOCUMENTS) throw new StatementError(`This file has more than ${MAX_STATEMENT_DOCUMENTS.toLocaleString('en-IN')} bills. Download it from the portal in parts.`);
      }
    }
  }
}

/**
 * Reads GSTR-2B as the portal gives it out (JSON). There is no official description of the file: both forms were learned from public
 * examples, so anything unexpected is refused with the place where it stands. Nothing is guessed, and nothing is left out silently.
 */
export function readPortalStatement(text: string): PortalStatement {
  let file: unknown;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new StatementError('This file cannot be read. Choose the JSON file of GSTR-2B from the GST portal, not the Excel file. If it came as a ZIP, unpack it first.');
  }
  const root = isObj(file) && isObj(file.data) ? file.data : file;
  if (!isObj(root) || !isObj(root.docdata)) throw new StatementError('This is not a GSTR-2B file. On the GST portal open the return month, then GSTR-2B, and download the details as JSON.');
  const gstin = typeof root.gstin === 'string' ? root.gstin.trim().toUpperCase() : '';
  if (!GSTIN.test(gstin)) throw new StatementError('The file does not say for which GSTIN it was made.');
  const m = typeof root.rtnprd === 'string' ? /^(0[1-9]|1[0-2])(20\d{2})$/.exec(root.rtnprd.trim()) : null;
  if (!m) throw new StatementError('The file does not say for which month it was made.');

  const known = new Set<string>([...READ.map((r) => r[0]), ...Object.keys(LEFT_OUT)]);
  const leftOut: PortalStatement['leftOut'] = [];
  for (const [section, v] of Object.entries(root.docdata)) {
    if (known.has(section) && !(section in LEFT_OUT)) continue;
    const inside = LEFT_OUT[section];
    const rows = Array.isArray(v) ? v : [];
    const count = inside ? rows.reduce<number>((n, r) => n + (isObj(r) && Array.isArray(r[inside]) ? r[inside].length : 0), 0) : rows.length;
    if (count) leftOut.push({ section, count });
  }

  const all: StatementDocument[] = [];
  readSection(root.docdata, false, all);
  const accepted = all.length;
  if (isObj(root.docRejdata)) readSection(root.docRejdata, true, all);

  const seen = new Set<string>();
  const documents = all.filter((d) => { const k = JSON.stringify(d); return seen.has(k) ? false : Boolean(seen.add(k)); });

  const summary = isObj(root.cpsumm) ? root.cpsumm : null;
  const totals = summary && READ.flatMap(([section]) => (Array.isArray(summary[section]) ? summary[section] : []).map((r: unknown) => (isObj(r) && typeof r.ttldocs === 'number' ? r.ttldocs : Number.NaN)));
  const expected = totals && totals.every(Number.isSafeInteger) ? totals.reduce((a, b) => a + b, 0) : null;
  return { gstin, month: `${m[2]}-${m[1]}`, generatedOn: day(root.gendt, 'The file'), documents, repeated: all.length - documents.length, leftOut, expected, counted: accepted };
}

// ---------------------------------------------------------------- comparing

/** One supplier's bill as it stands in our books. Deliveries on the same bill are added up by `compareStatement`. */
export interface BookedBill { id: string; supplierGstin: string | null; number: string | null; date: string; tax: TaxAmounts }
/**
 * found        the same, or apart by at most one rupee in each tax
 * differs      on both sides, but the amounts are further apart
 * unavailable  the portal says that there is no credit, the bill was rejected there, or the buyer owes the tax himself
 * missing      not in any statement given
 */
export type CompareResult = 'found' | 'differs' | 'unavailable' | 'missing';
export interface ComparedBill { ids: string[]; result: CompareResult; booked: TaxAmounts; document: StatementDocument | null; /** The most that may be claimed: the smaller amount in each tax. */ claimable: TaxAmounts }

const ONE_RUPEE = 100;
/** The same bill on both sides: supplier, number however it is typed, and financial year. Null when there is nothing to go by. */
export function statementKey(gstin: string | null | undefined, number: string | null | undefined, date: string): string | null {
  const no = billKey(number);
  return gstin && no ? `${gstin.trim().toUpperCase()}|${no}|${billYear(new Date(`${date}T00:00:00+05:30`))}` : null;
}

export function compareStatement(booked: readonly BookedBill[], documents: readonly StatementDocument[]): { bills: ComparedBill[]; /** Bills there that are not in our books. */ unknown: StatementDocument[]; notes: StatementDocument[] } {
  const bills = documents.filter((d) => d.kind === 'bill');
  // A corrected bill takes the place of the one it names. Under the same number the corrected one comes later and wins as well.
  const there = new Map<string, StatementDocument>();
  for (const d of [...bills].sort((a, b) => Number(Boolean(a.replaces)) - Number(Boolean(b.replaces)))) {
    const old = d.replaces && statementKey(d.supplierGstin, d.replaces.number, d.replaces.date);
    if (old) there.delete(old);
    const k = statementKey(d.supplierGstin, d.number, d.date);
    // Two different bills under one number: the one with less tax counts, so that never too much is offered.
    const other = k && !d.replaces ? there.get(k) : undefined;
    if (k && !(other && taxTotal(other) <= taxTotal(d))) there.set(k, d);
  }
  const ours = new Map<string, { ids: string[]; key: string | null; tax: TaxAmounts }>();
  for (const b of booked) {
    const key = statementKey(b.supplierGstin, b.number, b.date);
    const row = ours.get(key ?? b.id) ?? { ids: [], key, tax: noTax() };
    ours.set(key ?? b.id, { ids: [...row.ids, b.id], key, tax: addTax(row.tax, b.tax) });
  }
  const used = new Set<StatementDocument>();
  const compared = [...ours.values()].map(({ ids, key, tax }): ComparedBill => {
    const document = (key && there.get(key)) || null;
    if (!document) return { ids, result: 'missing', booked: tax, document: null, claimable: noTax() };
    used.add(document);
    if (document.available !== 'yes' || document.reverseCharge) return { ids, result: 'unavailable', booked: tax, document, claimable: noTax() };
    const near = TAX_HEADS.every((h) => Math.abs(document[h] - tax[h]) <= ONE_RUPEE);
    return { ids, result: near ? 'found' : 'differs', booked: tax, document, claimable: smallerTax(tax, document) };
  });
  return { bills: compared, unknown: [...there.values()].filter((d) => !used.has(d)), notes: documents.filter((d) => d.kind !== 'bill') };
}
