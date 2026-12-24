#!/usr/bin/env node
/**
 * Prepares the local development database (PostgreSQL 17, e.g. `brew services start postgresql@17`):
 * creates the restricted app role and the database if missing, applies migrations as the owner and then
 * row-level security, grants and CHECK constraints. Safe to re-run. Uses DATABASE_URL (app role) and
 * DATABASE_MIGRATE_URL (owner) from apps/api/.env or .env; refuses anything but a local host.
 */
import { spawnSync } from 'node:child_process';
import pg from 'pg';

for (const file of ['../apps/api/.env', '../.env']) {
  try {
    process.loadEnvFile(new URL(file, import.meta.url)); // never replaces a value that is already set
  } catch {
    /* no such file */
  }
}
const appUrl = new URL(process.env.DATABASE_URL ?? 'postgresql://gdf_app@localhost:5432/godevsflow');
const ownerUrl = new URL(process.env.DATABASE_MIGRATE_URL ?? `postgresql://${process.env.USER}@localhost:5432/godevsflow`);
for (const u of [appUrl, ownerUrl]) if (!['localhost', '127.0.0.1', '::1'].includes(u.hostname)) throw new Error(`dev-db only prepares a local database, not ${u.hostname}`);
const db = ownerUrl.pathname.slice(1);
const role = decodeURIComponent(appUrl.username);
if (!/^[a-z_][a-z0-9_]*$/.test(role) || !/^[a-z_][a-z0-9_]*$/.test(db)) throw new Error('Unexpected role or database name');

const admin = new URL(ownerUrl);
admin.pathname = '/postgres';
const c = new pg.Client({ connectionString: admin.toString() });
await c.connect();
try {
  const pw = appUrl.password ? ` PASSWORD '${decodeURIComponent(appUrl.password).replace(/'/g, "''")}'` : '';
  await c.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS${pw}; END IF; END $$`);
  const exists = (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [db])).rowCount;
  if (!exists) await c.query(`CREATE DATABASE ${db}`);
  console.log(`✓ role ${role} and database ${db} ready`);
} finally {
  await c.end();
}
const env = { ...process.env, DATABASE_MIGRATE_URL: ownerUrl.toString(), DB_APP_ROLE: role };
const r = spawnSync('pnpm', ['--filter', '@godevsflow/api', 'db:migrate'], { stdio: 'inherit', env });
process.exit(r.status ?? 1);
