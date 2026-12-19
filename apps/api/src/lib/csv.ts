/** CSV for spreadsheets: UTF-8 BOM, CRLF rows, quoted where needed, formula-injection guarded. */

export type CsvCell = string | number | boolean | Date | null | undefined;

export function csvCell(v: CsvCell): string {
  let s = v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  // A leading = + - @ makes spreadsheets evaluate the cell; plain negative numbers stay numbers.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  return `\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
}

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
