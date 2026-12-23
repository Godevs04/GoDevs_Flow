import { db, Prisma, rawQuery } from '../../db/client';
import { AppError } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';

const COUNT = {
  users: () => db().user.count({ where: { status: 'active' } }),
  branches: () => db().branch.count({ where: { archivedAt: null } }),
  warehouses: () => db().warehouse.count({ where: { archivedAt: null } }),
};
const LABEL = { users: 'active users', branches: 'branches', warehouses: 'warehouses' };

/**
 * Refuses one more user, branch or warehouse than the plan allows. Call it inside the transaction that adds, switches on
 * or brings back the record: the lock makes two such requests wait for each other, so both cannot take the last place.
 */
export async function assertRoomFor(kind: keyof typeof COUNT) {
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`limit:${requireTenant().organizationId}:${kind}`}, 0))::text AS locked`);
  const sub = await db().subscription.findFirst({ select: { usersLimit: true, branchesLimit: true, warehousesLimit: true } });
  const limit = sub?.[`${kind}Limit`];
  if (limit != null && (await COUNT[kind]()) >= limit) throw new AppError('LIMIT_REACHED', `Your plan allows ${limit} ${LABEL[kind]}. Upgrade to add more.`, { kind, limit });
}
