import { Prisma, rawQuery } from '../db/client';

/**
 * A value for a nullable JSON column: undefined leaves it unchanged, null clears it (Prisma needs DbNull
 * for that, not null), anything else is stored as JSON.
 */
export function jsonValue(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (v === undefined) return undefined;
  if (v === null) return Prisma.DbNull;
  return v as Prisma.InputJsonValue;
}

/** Drops keys whose value is null, for copying a row's JSON columns into a create. */
export function withoutNulls<T extends Record<string, unknown>>(row: T, keys: readonly (keyof T)[]): T {
  const out = { ...row };
  for (const k of keys) if (out[k] === null) delete out[k];
  return out;
}

/**
 * Next value of a per-tenant counter that is not a gap-free document number (SKUs, internal barcodes,
 * pattern-based invoice series). `by` takes a run of numbers at once and returns the last of them. One atomic INSERT … ON CONFLICT; joins the open transaction if any.
 */
export async function bumpCounter(orgId: string, key: string, by = 1): Promise<number> {
  const [row] = await rawQuery<{ value: number }>(Prisma.sql`
    INSERT INTO sequences ("organizationId", key, value) VALUES (${orgId}::uuid, ${key}, ${by})
    ON CONFLICT ("organizationId", key) DO UPDATE SET value = sequences.value + ${by}
    RETURNING value`);
  return row!.value;
}
