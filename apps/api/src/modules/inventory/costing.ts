import { divRound } from '@godevsflow/shared/money';

export interface Costed { avgCostMinor: number | bigint; avgCostMilli?: number | bigint | null }

/**
 * Average cost of one unit in thousandths of a paisa. A case of 24 at ₹500 is ₹20.83333 a piece, and whole paise would lose
 * money on every one. The finer figure counts only while it rounds to `avgCostMinor`: whoever sets that one alone overrules it.
 */
export function exactCost(p: Costed): bigint {
  const paise = BigInt(p.avgCostMinor);
  const fine = p.avgCostMilli == null ? null : BigInt(p.avgCostMilli);
  return fine !== null && divRound(fine, 1000n) === paise ? fine : paise * 1000n;
}

/** What a quantity of stock is worth at average cost, in whole paise. */
export const costOf = (p: Costed, qtyMilli: number) => Number(divRound(exactCost(p) * BigInt(qtyMilli), 1_000_000n));

/** The average after `qtyMilli` worth `valueMinor` joins (or, with negative figures, leaves) `heldMilli` in stock; null when nothing is left. */
export function averageAfter(p: Costed, heldMilli: number, qtyMilli: number, valueMinor: number) {
  const held = BigInt(Math.max(0, heldMilli));
  const total = held + BigInt(qtyMilli);
  if (total <= 0n) return null;
  const milli = divRound(held * exactCost(p) + BigInt(valueMinor) * 1_000_000n, total);
  return { avgCostMilli: Number(milli), avgCostMinor: Number(divRound(milli, 1000n)) };
}
