/** A hosted database that wakes up or restarts, or a busy moment, makes connections scarce for a few seconds. */
import { expect, it } from 'vitest';
import { db, inTransaction, Prisma, rawQuery } from '../src/db/client';
import { withoutTenant } from '../src/lib/tenant-context';
import { useDatabase } from './helpers';

process.env.DATABASE_POOL_MAX = '1';
useDatabase();

it('an ordinary query waits for a free connection longer than the two seconds Prisma would', async () => {
  const busy = withoutTenant('test', () => inTransaction(() => rawQuery(Prisma.sql`SELECT pg_sleep(3)::text`)));
  await new Promise((r) => setTimeout(r, 200));
  await expect(withoutTenant('test', () => db().user.count())).resolves.toBe(0);
  await busy;
});
