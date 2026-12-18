/**
 * Money arithmetic on integer minor units (bigint). No floating point anywhere.
 *
 * - Amounts: minor units (paise for INR).
 * - Rates: basis points ×100 → 1 = 0.01%, 1800 = 18.00%, 10000 = 100%.
 * - Quantities: milli-units (1 unit = 1000).
 */
export type Minor = bigint;

export const RATE_SCALE = 10_000n; // 100.00%
export const QTY_SCALE = 1_000n;

export type Rounding = 'half_up' | 'half_even' | 'down' | 'up';

/** Integer division of n/d with explicit rounding. d must be > 0. */
export function divRound(n: bigint, d: bigint, mode: Rounding = 'half_up'): bigint {
  if (d <= 0n) throw new RangeError('divisor must be positive');
  const neg = n < 0n;
  const a = neg ? -n : n;
  let q = a / d;
  const r = a % d;
  if (r !== 0n) {
    const twice = r * 2n;
    switch (mode) {
      case 'up':
        q += 1n;
        break;
      case 'down':
        break;
      case 'half_up':
        if (twice >= d) q += 1n;
        break;
      case 'half_even':
        if (twice > d || (twice === d && q % 2n === 1n)) q += 1n;
        break;
    }
  }
  return neg ? -q : q;
}

/** amount × rate, rounded to minor units. */
export function applyRate(amount: Minor, rateBp: bigint | number, mode: Rounding = 'half_up'): Minor {
  return divRound(amount * BigInt(rateBp), RATE_SCALE, mode);
}

/** unitPrice × quantity(milli) → minor units. */
export function extend(unitPrice: Minor, qtyMilli: bigint | number, mode: Rounding = 'half_up'): Minor {
  return divRound(unitPrice * BigInt(qtyMilli), QTY_SCALE, mode);
}

/**
 * Splits `total` into parts proportional to `weights`, distributing the rounding
 * remainder so parts always sum exactly to `total` (largest-remainder method).
 */
export function allocate(total: Minor, weights: readonly bigint[]): Minor[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) throw new RangeError('weights must sum to a positive value');
  const raw = weights.map((w) => ({ q: (total * w) / sum, r: (total * w) % sum }));
  let remainder = total - raw.reduce((a, x) => a + x.q, 0n);
  const order = raw.map((x, i) => i).sort((i, j) => (raw[j]!.r > raw[i]!.r ? 1 : raw[j]!.r < raw[i]!.r ? -1 : i - j));
  const out = raw.map((x) => x.q);
  const step = remainder >= 0n ? 1n : -1n;
  for (let k = 0; remainder !== 0n; k = (k + 1) % out.length) {
    out[order[k]!]! += step;
    remainder -= step;
  }
  return out;
}

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

/** Parses a decimal string ("1234.5") into minor units with `exponent` digits. Rejects excess precision. */
export function parseDecimal(input: string, exponent = 2): Minor {
  const m = DECIMAL_RE.exec(input.trim());
  if (!m) throw new RangeError(`Invalid amount "${input}"`);
  const [, sign, whole, frac = ''] = m;
  if (frac.length > exponent) throw new RangeError(`Amount "${input}" has more than ${exponent} decimals`);
  const v = BigInt(whole! + frac.padEnd(exponent, '0'));
  return sign ? -v : v;
}

/** Formats minor units as a plain decimal string ("1234.50"). */
export function toDecimalString(amount: Minor, exponent = 2): string {
  const neg = amount < 0n;
  const s = (neg ? -amount : amount).toString().padStart(exponent + 1, '0');
  const out = exponent === 0 ? s : `${s.slice(0, -exponent)}.${s.slice(-exponent)}`;
  return neg ? `-${out}` : out;
}

/** Indian digit grouping (12,34,567.89) or international (1,234,567.89). */
export function formatMoney(amount: Minor | number | string, opts: { currency?: string; exponent?: number; grouping?: 'en-IN' | 'intl' } = {}): string {
  const exponent = opts.exponent ?? 2;
  const v = typeof amount === 'bigint' ? amount : BigInt(amount);
  const [whole, frac] = toDecimalString(v < 0n ? -v : v, exponent).split('.') as [string, string | undefined];
  let grouped: string;
  if ((opts.grouping ?? 'en-IN') === 'en-IN' && whole.length > 3) {
    const last3 = whole.slice(-3);
    const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${last3}`;
  } else {
    grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const symbol = opts.currency === 'INR' || opts.currency === undefined ? '₹' : `${opts.currency} `;
  return `${v < 0n ? '−' : ''}${symbol}${grouped}${frac ? `.${frac}` : ''}`;
}

/** Converts a stored integer (Number within safe range) to bigint, rejecting unsafe values. */
export function fromStored(n: number): Minor {
  if (!Number.isSafeInteger(n)) throw new RangeError(`Stored amount ${n} is not a safe integer`);
  return BigInt(n);
}

/** Converts bigint to a Number for storage, rejecting values outside the safe range. */
export function toStored(v: Minor): number {
  if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Amount exceeds storable range');
  }
  return Number(v);
}
