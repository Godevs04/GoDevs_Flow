#!/usr/bin/env node
/**
 * Applies prisma/rls.sql (row-level security policies and the app role's grants) to a database. Idempotent;
 * run after every `prisma migrate deploy`. Connects as the schema owner:
 *   node scripts/apply-rls.mjs [connection-url]   (default: DATABASE_MIGRATE_URL, then DATABASE_URL)
 * The app role is DB_APP_ROLE (default gdf_app) and must exist (see docs/20-postgresql-data-layer.md).
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';

try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url));
} catch {
  /* no .env */
}
const url = process.argv[2] ?? process.env.DATABASE_MIGRATE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error('apply-rls: no connection URL (DATABASE_MIGRATE_URL)');
  process.exit(1);
}
const role = process.env.DB_APP_ROLE ?? 'gdf_app';
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error(`Invalid DB_APP_ROLE: ${role}`);
const sql = readFileSync(new URL('../prisma/rls.sql', import.meta.url), 'utf8').replaceAll(':"app_role"', `"${role}"`);
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(sql);
  const { rows } = await client.query("SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation'");
  console.log(`apply-rls: tenant_isolation on ${rows[0].n} tables, grants to ${role}`);
} finally {
  await client.end();
}
