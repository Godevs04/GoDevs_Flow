#!/usr/bin/env node
/**
 * Applies prisma/rls.sql (row-level security policies and the app role's grants) and prisma/constraints/*.sql
 * (CHECK constraints, triggers and grants Prisma cannot express; `:"app_role"` names the app role there too) to a database. Idempotent; run after every `prisma migrate deploy`. Connects as the schema owner:
 *   node scripts/apply-rls.mjs [connection-url]   (default: DATABASE_MIGRATE_URL, then DATABASE_URL)
 * All of it is one transaction. RLS_LOCK_TIMEOUT (e.g. 5s) gives up when a table is busy for that long, and then nothing has changed.
 * The app role is DB_APP_ROLE (default gdf_app) and must exist (see docs/20-postgresql-data-layer.md).
 */
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

for (const file of ['../.env', '../../../.env']) {
  try {
    process.loadEnvFile(new URL(file, import.meta.url)); // never replaces a value that is already set
  } catch {
    /* no such file */
  }
}
const url = process.argv[2] ?? process.env.DATABASE_MIGRATE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error('apply-rls: no connection URL (DATABASE_MIGRATE_URL)');
  process.exit(1);
}
const role = process.env.DB_APP_ROLE ?? 'gdf_app';
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error(`Invalid DB_APP_ROLE: ${role}`);
const sql = readFileSync(new URL('../prisma/rls.sql', import.meta.url), 'utf8').replaceAll(':"app_role"', `"${role}"`);
const dir = new URL('../prisma/constraints/', import.meta.url);
const checks = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, readFileSync(new URL(f, dir), 'utf8').replaceAll(':"app_role"', `"${role}"`)]);
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('BEGIN');
  if (process.env.RLS_LOCK_TIMEOUT) await client.query("SELECT set_config('lock_timeout', $1, true)", [process.env.RLS_LOCK_TIMEOUT]);
  await client.query(sql);
  for (const [f, body] of checks) {
    try {
      await client.query(body);
    } catch (e) {
      throw new Error(`prisma/constraints/${f}: ${e.message}`, { cause: e });
    }
  }
  await client.query('COMMIT');
  const { rows } = await client.query("SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation'");
  console.log(`apply-rls: tenant_isolation on ${rows[0].n} tables, grants to ${role}, ${checks.length} constraint file(s)`);
} catch (e) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw e;
} finally {
  await client.end();
}
