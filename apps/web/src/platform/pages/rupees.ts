import { parseDecimal, toDecimalString } from '@godevsflow/shared/money';

/** Rupee text ⇄ integer paise, without floating point. */
export function toMinor(v: string): number | null {
  try {
    const n = parseDecimal(v.replace(/,/g, '') || '0');
    return n < 0n ? null : Number(n);
  } catch {
    return null;
  }
}
export const toRupees = (minor: number) => toDecimalString(BigInt(minor));
