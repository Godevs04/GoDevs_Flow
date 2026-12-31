/** CSV for spreadsheets: UTF-8 BOM, CRLF rows, quoted where needed, formula-injection guarded. */

export type CsvCell = string | number | boolean | Date | null | undefined;

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const DAY_TIME = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
/** The day as on the bill (YYYY-MM-DD, Indian time). `toISOString()` gives the day before from midnight to 05:30. */
export const businessDay = (d = new Date()) => DAY.format(d);
/** The same with the time: 2026-01-01 02:00. */
export const businessTime = (d: Date) => DAY_TIME.format(d);

export function csvCell(v: CsvCell): string {
  let s = v == null ? '' : v instanceof Date ? businessDay(v) : String(v);
  // A leading = + - @ makes spreadsheets evaluate the cell; plain negative numbers stay numbers.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvRows = (rows: readonly (readonly CsvCell[])[]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
export const toCsv = (rows: readonly (readonly CsvCell[])[]) => `\ufeff${csvRows(rows)}`;

/** Exact rupees string from paise (no floating point). */
export function rupees(minor: number): string {
  const neg = minor < 0;
  const s = String(Math.abs(Math.trunc(minor))).padStart(3, '0');
  return `${neg ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`;
}

/** Quantity from milli-units, without float noise. */
export function milliQty(milli: number): string {
  const neg = milli < 0;
  const s = String(Math.abs(Math.trunc(milli))).padStart(4, '0');
  const frac = s.slice(-3).replace(/0+$/, '');
  return `${neg ? '-' : ''}${s.slice(0, -3)}${frac ? `.${frac}` : ''}`;
}

/** Rows of a CSV file as a spreadsheet saves it: quotes, doubled quotes and line breaks inside quotes; comma, semicolon or tab between cells. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\ufeff/, '');
  const head = src.slice(0, src.search(/[\r\n]/) >>> 0);
  const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => { row.push(cell); cell = ''; if (row.some((c) => c.trim())) rows.push(row); else rows.push([]); row = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}
