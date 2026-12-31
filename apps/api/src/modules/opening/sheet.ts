/** Reading the lists of other billing programs: headings, amounts, dates and phone numbers as people write them in India. */

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export type Column = 'name' | 'phone' | 'email' | 'gstin' | 'address' | 'city' | 'state' | 'pin' | 'group' | 'limit' | 'days' | 'number' | 'date' | 'due' | 'amount' | 'side' | 'debit' | 'credit' | 'advance' | 'tax' | 'rate' | 'taken' | 'notes';
/** Our heading first, then what other programs call the same column. */
const COLUMNS: Record<Column, string[]> = {
  name: ['name', 'party name', 'party', 'customer name', 'customer', 'supplier name', 'supplier', 'vendor name', 'vendor', 'ledger name', 'ledger', 'account name', 'particulars', 'party s name'],
  phone: ['phone', 'mobile', 'mobile no', 'mobile number', 'phone no', 'phone number', 'contact', 'contact no', 'contact number', 'whatsapp'],
  email: ['email', 'e mail', 'email id', 'mail'], gstin: ['gstin', 'gstin uin', 'gst no', 'gst number', 'gst in', 'gstin no', 'gstin number'],
  address: ['address', 'address line 1', 'address 1', 'street', 'billing address'], city: ['city', 'town', 'place'], state: ['state', 'state name'], pin: ['pin code', 'pin', 'pincode', 'postal code', 'zip'],
  group: ['group', 'category', 'party group'], limit: ['credit limit'], days: ['credit days', 'payment terms', 'credit period', 'terms'],
  number: ['bill number', 'bill no', 'bill', 'invoice number', 'invoice no', 'invoice', 'voucher no', 'voucher number', 'vch no', 'ref no', 'reference', 'ref'],
  date: ['bill date', 'date', 'invoice date', 'voucher date', 'ref date'], due: ['due date', 'due on'],
  amount: ['amount owed', 'amount', 'pending amount', 'balance', 'outstanding', 'outstanding amount', 'balance amount', 'balance due', 'amount due', 'due amount', 'closing balance', 'opening balance', 'opening amount', 'pending', 'due'],
  side: ['dr cr', 'cr dr', 'balance type', 'debit credit'], debit: ['debit', 'dr', 'debit amount', 'debit balance'], credit: ['credit', 'cr', 'credit amount', 'credit balance'],
  advance: ['advance', 'advance amount', 'advance paid', 'advance received'], tax: ['gst amount', 'tax amount', 'gst in bill'], rate: ['gst rate', 'tax rate', 'gst percent'],
  taken: ['gst credit taken', 'credit taken', 'itc taken', 'itc claimed'], notes: ['notes', 'remarks', 'note'],
};

/** Where each column stands, and the headings we do not know: these are shown, never silently dropped. */
export function readHeadings(head: readonly string[]) {
  const at = new Map<Column, number>();
  const unknown: string[] = [];
  head.forEach((h, i) => {
    const key = (Object.keys(COLUMNS) as Column[]).find((k) => COLUMNS[k].includes(norm(h)));
    if (key && !at.has(key)) at.set(key, i);
    else if (h.trim()) unknown.push(h.trim());
  });
  return { at, unknown };
}

/** A cell as text. An apostrophe in front is how spreadsheets, and our own files, keep "+91" or "=…" as text. */
export const cell = (r: readonly string[], i: number | undefined) => (i === undefined ? '' : (r[i] ?? '').trim().replace(/^'(?=[=+\-@])/, '').trim());

export interface Amount { minor: number; /** What the cell itself says: "Dr", "Cr", or a minus sign, which programs use differently. */ side?: 'dr' | 'cr' | 'minus' }
/** Exact, in paise. "1,25,000.50 Dr" is understood; "12k", "1.5e5" and "1,25" are refused. Empty and zero give null. */
export function readAmount(text: string, label = 'The amount'): Amount | null {
  const bad = () => new Error(`${label} "${text}" is not a number we can read`);
  let s = text.replace(/₹|\brs\.?|\binr\b/gi, '').trim();
  if (!s || s === '-') return null;
  let side: Amount['side'];
  const word = /\s*\(?(?<![a-z])(dr|cr|debit|credit)\.?\)?$/i.exec(s);
  if (word) { side = word[1]!.toLowerCase().startsWith('d') ? 'dr' : 'cr'; s = s.slice(0, word.index).trim(); }
  if (/^\(.*\)$/.test(s)) { side ??= 'minus'; s = s.slice(1, -1).trim(); }
  if (/^[-−]/.test(s) || /-$/.test(s)) { if (side && side !== 'minus') throw new Error(`${label} "${text}" has a minus sign and Dr or Cr. Use one of them`); side = 'minus'; s = s.replace(/^[-−]|-$/g, '').trim(); }
  if (s.includes(',') && !/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d*)?$/.test(s)) throw bad();
  s = s.replace(/,/g, '');
  const m = /^(\d{1,12})(?:\.(\d*))?$/.exec(s);
  if (!m) throw bad();
  const paise = (m[2] ?? '').replace(/0+$/, '');
  if (paise.length > 2) throw new Error(`${label} "${text}" has more than two decimals`);
  const minor = Number(m[1]! + paise.padEnd(2, '0'));
  if (minor > 1_000_000_000_000) throw new Error(`${label} "${text}" is too large`);
  return minor ? { minor, side } : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Day first, as in India: 03/04/2027 is 3 April. Gives YYYY-MM-DD. */
export function readDay(text: string, label = 'The date'): string | null {
  const s = text.trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?( ?[ap]m)?$/i, '');
  if (!s) return null;
  if (/^\d{5}$/.test(s)) throw new Error(`${label} "${text}" is the spreadsheet's own number. Format the column as a date and save again`);
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  const named = /^(\d{1,2})[-/. ]?([a-z]{3,9})\.?[-/., ]*(\d{2}|\d{4})$/i.exec(s);
  const plain = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/.exec(s);
  let y: number, m: number, d: number;
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (named) {
    m = MONTHS.indexOf(named[2]!.slice(0, 3).toLowerCase()) + 1;
    [d, y] = [Number(named[1]), Number(named[3])];
  } else if (plain) {
    [d, m, y] = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
    if (m > 12 && d <= 12) throw new Error(`${label} "${text}" has the month first. Write the day first, as 25/03/2027`);
  } else throw new Error(`${label} "${text}" is not a date we can read. Write it as 25/03/2027`);
  if (y < 100) y += 2000;
  const real = new Date(Date.UTC(y, m - 1, d));
  if (!m || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) throw new Error(`${label} "${text}" does not exist`);
  if (y < 1990 || y > 2100) throw new Error(`${label} "${text}" has a year that cannot be right`);
  return real.toISOString().slice(0, 10);
}

/** To compare numbers: the last ten digits, without 0 or 91 in front. */
export const phoneKey = (phone?: string | null) => { const d = (phone ?? '').replace(/\D/g, ''); return d.length > 10 && /^(0|91|091|0091)$/.test(d.slice(0, -10)) ? d.slice(-10) : d; };
export function readPhone(text: string): string | undefined {
  if (/e\+?\d+$/i.test(text)) throw new Error('The spreadsheet shortened this phone number. Format the column as text and save again');
  return text.replace(/\.0$/, '').trim() || undefined;
}
/** Names written a little differently are still the same: "M/s Kumar Agencies" and "KUMAR AGENCIES". */
export const nameKey = (name: string) => norm(name).replace(/^(m s|messrs) /, '');
export const nameFits = (a: string, b: string) => { const [x, y] = [nameKey(a), nameKey(b)]; return Boolean(x && y) && (x === y || (Math.min(x.length, y.length) >= 5 && (x.startsWith(`${y} `) || y.startsWith(`${x} `)))); };
