import { divRound } from '@godevsflow/shared/money';
import { Prisma, rawQuery } from '../../db/client';
import { requireTenant } from '../../lib/tenant-context';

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

/**
 * Stock of every item, at the given places or branches. Read by itself and put together with the items in code: joined in
 * SQL, PostgreSQL misjudges the row counts behind row-level security and may go through all stock once for each item.
 */
export async function stockTotals(at: { warehouseIds?: string[]; branchIds?: string[] }): Promise<Map<string, number>> {
  const rows = await rawQuery<{ id: string; qty: bigint }>(Prisma.sql`
    SELECT "productId" AS id, SUM("qtyMilli") AS qty FROM stock_balances WHERE "organizationId" = ${requireTenant().organizationId}::uuid
      ${at.warehouseIds ? Prisma.sql`AND "warehouseId" = ANY(${at.warehouseIds}::uuid[])` : Prisma.empty}
      ${at.branchIds ? Prisma.sql`AND "branchId" = ANY(${at.branchIds}::uuid[])` : Prisma.empty} GROUP BY 1`);
  return new Map(rows.map((r) => [r.id, Number(r.qty)]));
}
