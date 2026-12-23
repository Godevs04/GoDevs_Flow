import { formatMoney, parseDecimal } from '@godevsflow/shared/money';

export const money = (minor: number | null | undefined, currency = 'INR') => formatMoney(minor ?? 0, { currency });

/** Whole rupees for headline figures, where paise are noise. */
export const moneyShort = (minor: number | null | undefined, currency = 'INR') => money(minor, currency).replace(/\.\d+$/, '');

export function qty(milli: number, unit?: string | null) {
  const s = (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  return unit ? `${s} ${unit}` : s;
}

export const percent = (bp: number) => `${bp / 100}%`;

/** Reads a typed amount. Returns null when it is not a valid positive decimal, so callers never guess. */
export function toMinor(text: string): number | null {
  try {
    const v = Number(parseDecimal(text.replace(/[,\s₹]/g, ''), 2));
    return Number.isSafeInteger(v) && v >= 0 ? v : null;
  } catch {
    return null;
  }
}

export function toMilli(text: string): number | null {
  try {
    const v = Number(parseDecimal(text.replace(/[,\s]/g, ''), 3));
    return Number.isSafeInteger(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Local calendar day as YYYY-MM-DD, the form the API expects. */
export function isoDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Plain days ("2026-12-23") are calendar dates: they must not shift with the time zone. */
function toDate(v: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
}

export function date(v: string | null | undefined) {
  if (!v) return '—';
  const d = toDate(v);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function dateTime(v: string | null | undefined) {
  if (!v) return '—';
  const d = new Date(v);
  const h = d.getHours();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export function ago(v: string, now = Date.now()) {
  const min = Math.round((now - +new Date(v)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} h ago`;
  if (min < 10_080) return `${Math.floor(min / 1440)} d ago`;
  return date(v);
}

/** "pending_approval" → "Pending approval" */
export const humanize = (s: string) => {
  const t = s.replace(/[_-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
