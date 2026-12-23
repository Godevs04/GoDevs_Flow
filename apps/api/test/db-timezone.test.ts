/**
 * Stored times must be the real instant whatever the PostgreSQL server's TimeZone is. The Prisma pg adapter sends
 * timestamps as UTC text without an offset, so the API's sessions have to run in UTC (see utcSessionUrl in
 * src/db/client.ts); otherwise a server in Asia/Kolkata stores everything 5h30 early. Here the test database's own
 * default zone is set to Asia/Kolkata, and what Prisma writes is read back with a plain pg connection.
 */
import pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { connectDb, db, disconnectDb, Prisma, rawExecute, rawQuery, utcSessionUrl } from '../src/db/client';
import { withoutTenant } from '../src/lib/tenant-context';
import { registerOrg, testDb, useDatabase } from './helpers';

useDatabase();

async function plain<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: testDb.adminUrl() });
  await c.connect();
  try {
    return (await c.query<T>(sql, params)).rows;
  } finally {
    await c.end();
  }
}

describe('database session time zone', () => {
  let email = '';

  beforeAll(async () => {
    // New sessions on this database now default to a non-UTC zone, like a server configured for India.
    await plain(`ALTER DATABASE ${testDb.name} SET TimeZone = 'Asia/Kolkata'`);
    await disconnectDb();
    const app = new URL(inject('pgAppUrl'));
    app.pathname = `/${testDb.name}`;
    await connectDb(app.toString());
    ({ email } = await registerOrg());
  });

  it('runs against a server whose zone is not UTC, in a UTC session', async () => {
    expect((await plain<{ z: string }>(`SELECT current_setting('TimeZone') AS z`))[0]!.z).toBe('Asia/Kolkata');
    expect((await rawQuery<{ z: string }>(Prisma.sql`SELECT current_setting('TimeZone') AS z`))[0]!.z).toBe('UTC');
  });

  it('stores the real instant: a Prisma write reads the same through plain pg', async () => {
    const at = new Date('2026-12-23T05:39:00.123Z');
    await withoutTenant('time zone test', () => db().user.updateMany({ where: { email }, data: { lockedUntil: at } }));
    const [row] = await plain<{ lockedUntil: Date; epochMs: string; utc: string }>(
      `SELECT "lockedUntil", (extract(epoch FROM "lockedUntil") * 1000)::bigint AS "epochMs",
              to_char("lockedUntil" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS utc
         FROM users WHERE email = $1`, [email]);
    expect(row!.lockedUntil.toISOString()).toBe(at.toISOString());
    expect(Number(row!.epochMs)).toBe(at.getTime());
    expect(row!.utc).toBe('2026-12-23T05:39:00.123');
    // And the API still reads its own value back unchanged.
    const [u] = await withoutTenant('time zone test', () => db().user.findMany({ where: { email }, select: { lockedUntil: true } }));
    expect(u!.lockedUntil!.toISOString()).toBe(at.toISOString());
  });

  it('agrees with now() in SQL, both ways', async () => {
    // Written by Prisma, compared in SQL: an hour ahead is in the future, not 4h30 in the past.
    await withoutTenant('time zone test', () => db().user.updateMany({ where: { email }, data: { lockedUntil: new Date(Date.now() + 3_600_000) } }));
    const [cmp] = await plain<{ future: boolean; secs: number }>(
      `SELECT "lockedUntil" > now() AS future, extract(epoch FROM "lockedUntil" - now())::float8 AS secs FROM users WHERE email = $1`, [email]);
    expect(cmp!.future).toBe(true);
    expect(Math.abs(cmp!.secs - 3600)).toBeLessThan(120);
    // Columns Prisma fills by itself (createdAt) are the real time too.
    const [made] = await plain<{ age: number }>(`SELECT extract(epoch FROM now() - "createdAt")::float8 AS age FROM users WHERE email = $1`, [email]);
    expect(Math.abs(made!.age)).toBeLessThan(120);
    // Written by now() in SQL, read by Prisma.
    await withoutTenant('time zone test', () => rawExecute(Prisma.sql`UPDATE users SET "lockedUntil" = now() WHERE email = ${email}`));
    const [u] = await withoutTenant('time zone test', () => db().user.findMany({ where: { email }, select: { lockedUntil: true } }));
    expect(Math.abs(u!.lockedUntil!.getTime() - Date.now())).toBeLessThan(120_000);
    // A Date parameter in raw SQL is the same instant as well.
    const probe = new Date('2026-12-23T05:39:00.000Z');
    const [p] = await rawQuery<{ same: boolean }>(Prisma.sql`SELECT ${probe}::timestamptz = '2026-12-23T05:39:00Z'::timestamptz AS same`);
    expect(p!.same).toBe(true);
  });

  it('keeps options already in the connection URL', () => {
    const u = new URL(utcSessionUrl('postgresql://app@db.internal:5432/x?sslmode=require&options=-c%20statement_timeout%3D5000'));
    expect(u.searchParams.get('options')).toBe('-c statement_timeout=5000 -c TimeZone=UTC');
    expect(u.searchParams.get('sslmode')).toBe('require');
    expect(new URL(utcSessionUrl('postgresql://app@localhost/x')).searchParams.get('options')).toBe('-c TimeZone=UTC');
  });
});
