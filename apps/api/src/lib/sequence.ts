import { financialYear } from '@godevsflow/shared/billing';
import { Prisma, rawQuery } from '../db/client';
import { currentTenant } from './tenant-context';

/**
 * Gap-free, per-tenant document numbering. The increment is a single INSERT … ON CONFLICT DO UPDATE that
 * row-locks the counter until the caller's transaction ends, so an aborted document never consumes a
 * number and concurrent requests never share one. Call it inside inTransaction.
 *   nextNumber('INV', { scope: 'TNR', date }) → "INV/TNR/26-27/00042"
 */
export async function nextNumber(series: string, o: { scope?: string; date?: Date; fyStartMonth?: number; pad?: number; plain?: boolean } = {}) {
  const orgId = currentTenant()?.organizationId;
  if (!orgId) throw new Error('nextNumber needs a tenant context');
  const fy = financialYear(o.date ?? new Date(), o.fyStartMonth ?? 4);
  const fyShort = `${fy.slice(2, 4)}-${fy.slice(5)}`;
  const key = [series, o.scope ?? '', fy].join(':');
  const [row] = await rawQuery<{ value: number }>(Prisma.sql`
    INSERT INTO sequences ("organizationId", key, value) VALUES (${orgId}::uuid, ${key}, 1)
    ON CONFLICT ("organizationId", key) DO UPDATE SET value = sequences.value + 1
    RETURNING value`);
  const value = row!.value;
  if (o.plain) return String(value);
  const n = String(value).padStart(o.pad ?? 5, '0');
  return [series, o.scope, fyShort, n].filter(Boolean).join('/');
}
