import { db, Prisma, rawQuery } from '../../db/client';
import { loadEntitlements, noteSignal } from '../../lib/entitlements';
import { AppError } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';

const COUNT = {
  users: () => db().user.count({ where: { status: 'active' } }),
  branches: () => db().branch.count({ where: { archivedAt: null } }),
  warehouses: () => db().warehouse.count({ where: { archivedAt: null } }),
};
const LABEL = { users: 'active users', branches: 'branches', warehouses: 'warehouses' };

/** The plan cannot change until this transaction ends: a change locks the same row and checks what is in use. */
export const holdPlan = () => rawQuery(Prisma.sql`SELECT id FROM subscriptions WHERE "organizationId" = ${requireTenant().organizationId}::uuid FOR SHARE`);

/**
 * Refuses one more user, branch or warehouse than the plan allows. Call it inside the transaction that adds, switches on
 * or brings back the record: the lock makes two such requests wait for each other, so both cannot take the last place.
 */
export async function assertRoomFor(kind: keyof typeof COUNT, userId?: string) {
  await holdPlan();
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`limit:${requireTenant().organizationId}:${kind}`}, 0))::text AS locked`);
  const limit = (await loadEntitlements()).limits[kind];
  if (limit != null && (await COUNT[kind]()) >= limit) {
    noteSignal(userId, kind, 'limit');
    throw new AppError('LIMIT_REACHED', `Your plan allows ${limit} ${LABEL[kind]}. Nothing was changed.`, { kind, limit, feature: kind });
  }
}
