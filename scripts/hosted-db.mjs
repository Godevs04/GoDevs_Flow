#!/usr/bin/env node
/**
 * Prepares a hosted PostgreSQL database (Neon now, any other later). Run from a trusted computer, never on the API server:
 * it uses the owner's address, with which row-level security does not apply. The address comes from the environment and is
 * never printed. Use the DIRECT address, not the pooled one.
 *
 *   node --env-file=.env.neon scripts/hosted-db.mjs check
 *   node --env-file=.env.neon scripts/hosted-db.mjs role --out .env.api-db      creates gdf_app; its password goes into this new file only
 *   node --env-file=.env.neon scripts/hosted-db.mjs migrate [--backup <dir>] [--together]    migrations, then row-level security and grants
 *
 * With `--together`, all waiting migrations run in one transaction: they are all in, or none is. It gives up when a table is busy
 * for 5 seconds. Once there are businesses in the database it is the only way: without it the tool refuses, because a migration
 * that fails could leave its first statements behind. An empty database needs the plain way: a new word in a list cannot be used
 * in the transaction that adds it.
 *
 * `migrate` needs a backup made in the last 24 hours (scripts/db-backup.mjs backup) once there are businesses in the database.
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROLE = 'gdf_app';
/** The platform's own tables. They only mention a business: sessions are looked up before it is known, the others are staff's. `system_mails` has a rule of its own in rls.sql. */
const PLATFORM_TABLES = ['sessions', 'system_mails', 'platform_audit_logs', 'dedicated_deployments'];
const api = join(dirname(fileURLToPath(import.meta.url)), '../apps/api');
const [cmd, ...rest] = process.argv.slice(2);
const option = (name) => { const i = rest.indexOf(name); return i < 0 ? undefined : rest[i + 1]; };
const stop = (message) => { console.error(`hosted-db: ${message}`); process.exit(1); };

const owner = process.env.DATABASE_MIGRATE_URL || process.env.DATABASE_URL_UNPOOLED;
if (!['check', 'role', 'migrate'].includes(cmd)) stop('use check, role --out <file> or migrate [--backup <dir>] [--together]');
if (!owner) stop('set DATABASE_MIGRATE_URL or DATABASE_URL_UNPOOLED to the owner\'s direct address');
const ownerUrl = new URL(owner);
if (ownerUrl.hostname.includes('-pooler.')) stop('this is the pooled address; migrations need the direct one');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(ownerUrl.hostname);
// Checks the server's certificate and name, not only that the line is encrypted.
if (!local) { ownerUrl.search = ''; ownerUrl.searchParams.set('sslmode', 'verify-full'); }

const c = new pg.Client({ connectionString: ownerUrl.toString() });
await c.connect().catch((e) => stop(`no connection (${e.code ?? e.name})`));
const one = async (sql, args) => (await c.query(sql, args)).rows[0];

async function state() {
  const role = await one('SELECT rolsuper, rolbypassrls, rolcreaterole, (SELECT count(*)::int FROM pg_auth_members m WHERE m.member = r.oid) AS memberships FROM pg_roles r WHERE rolname = $1', [ROLE]);
  const { tables } = await one("SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname = 'public'");
  const { version } = await one("SELECT current_setting('server_version') AS version");
  const has = (await one("SELECT to_regclass('public.organizations') IS NOT NULL AS yes")).yes;
  const businesses = has ? (await one('SELECT count(*)::int AS n FROM organizations')).n : 0;
  const open = (await c.query(
    `SELECT t.tablename FROM pg_tables t JOIN pg_class k ON k.oid = format('%I.%I', t.schemaname, t.tablename)::regclass
      JOIN information_schema.columns col ON col.table_schema = t.schemaname AND col.table_name = t.tablename AND col.column_name = 'organizationId'
      WHERE t.schemaname = 'public' AND NOT (k.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.tablename AND p.policyname = 'tenant_isolation'))`,
  )).rows.map((r) => r.tablename).filter((t) => !PLATFORM_TABLES.includes(t));
  return { version, tables, businesses, role, open };
}

/** All waiting migrations in one transaction, with the entries that Prisma itself would write. */
async function migrateTogether() {
  const dir = join(api, 'prisma/migrations');
  const { rows } = await c.query('SELECT migration_name AS name, finished_at IS NOT NULL AS done FROM _prisma_migrations WHERE rolled_back_at IS NULL');
  const open = rows.filter((r) => !r.done).map((r) => r.name);
  if (open.length) stop(`an earlier migration did not end: ${open.join(', ')}; nothing was changed`);
  const done = new Set(rows.map((r) => r.name));
  const own = (sql) => /^\s*(begin|commit|rollback|end|start\s+transaction)\b|\bconcurrently\b/im.test(sql.replace(/\$\$[\s\S]*?\$\$/g, ''));
  const waiting = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !done.has(d.name)).map((d) => d.name).sort();
  if (!waiting.length) return console.log('No migration is waiting');
  let at = '';
  try {
    await c.query("BEGIN; SET LOCAL lock_timeout = '5s'");
    for (const name of waiting) {
      at = name;
      const sql = readFileSync(join(dir, name, 'migration.sql'), 'utf8');
      if (own(sql)) throw new Error('it handles transactions itself and cannot run together with others');
      await c.query(sql);
      await c.query('INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES ($1, $2, $3, now(), clock_timestamp(), 1)', [randomUUID(), createHash('sha256').update(sql).digest('hex'), name]);
    }
    const end = await c.query('COMMIT');
    if (end.command !== 'COMMIT') throw new Error(`the database answered ${end.command} instead of COMMIT`);
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    stop(`${at} failed (${e.code ?? e.name}: ${e.message}). All of it was taken back; nothing was changed`);
  }
  console.log(`Applied together: ${waiting.join(', ')}`);
}

function report(s) {
  console.log(`PostgreSQL ${s.version}, ${s.tables} tables, ${s.businesses} businesses`);
  const problems = [];
  if (!s.role) problems.push(`the restricted user ${ROLE} does not exist yet (command: role)`);
  else if (s.role.rolsuper || s.role.rolbypassrls || s.role.rolcreaterole || s.role.memberships) problems.push(`${ROLE} has more rights than it should: row-level security may not apply to it`);
  if (!s.tables) problems.push('no tables yet (command: migrate)');
  if (s.open.length) problems.push(`tables of businesses without the separation rule: ${s.open.join(', ')}`);
  for (const p of problems) console.log(`  - ${p}`);
  if (!problems.length) console.log(`  ${ROLE} is restricted, and every table of a business has the separation rule`);
  return problems.length === 0;
}

try {
  if (cmd === 'check') {
    process.exitCode = report(await state()) ? 0 : 1;
  } else if (cmd === 'role') {
    const out = option('--out');
    if (!out) stop('name the new file for the address: role --out .env.api-db');
    if ((await state()).role) stop(`${ROLE} exists already; nothing was changed`);
    // Made here with SQL on purpose: roles made in Neon's console may pass over row-level security.
    const password = randomBytes(32).toString('base64url');
    const app = new URL(ownerUrl);
    app.username = ROLE;
    app.password = password;
    if (app.hostname.endsWith('.neon.tech')) app.hostname = app.hostname.replace('.', '-pooler.');
    // The file first: a password that was set but not saved would be lost. `wx` never overwrites a file.
    writeFileSync(out, `# Address for the API only: the restricted user ${ROLE}. Copy it to the server's settings, then delete this file.\nDATABASE_URL=${app}\n`, { mode: 0o600, flag: 'wx' });
    await c.query(`CREATE ROLE ${ROLE} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${password}'`);
    console.log(`${ROLE} created. Its address is in ${out}, readable by you only.`);
  } else {
    const before = await state();
    if (!before.role) stop(`create the restricted user first (command: role)`);
    const together = rest.includes('--together');
    if (before.businesses) {
      if (!together) stop(`${before.businesses} businesses are in this database: use --together; nothing was changed`);
      const dir = option('--backup');
      if (!dir) stop(`${before.businesses} businesses are in this database: make a backup first and name its folder with --backup`);
      const made = Date.parse(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).createdAt);
      if (!(Date.now() - made < 24 * 60 * 60_000)) stop('that backup is older than 24 hours');
    }
    if (together) await migrateTogether();
    const env = { ...process.env, DATABASE_MIGRATE_URL: ownerUrl.toString(), DB_APP_ROLE: ROLE, RLS_LOCK_TIMEOUT: '5s' };
    const steps = [[process.execPath, ['scripts/apply-rls.mjs']]];
    if (!together) steps.unshift([join(api, 'node_modules/.bin/prisma'), ['migrate', 'deploy']]); // Prisma has no part in the other way
    for (const [bin, args] of steps) {
      const r = spawnSync(bin, args, { cwd: api, env, stdio: 'inherit' });
      if (r.status !== 0) stop('stopped; the message above says why');
    }
    process.exitCode = report(await state()) ? 0 : 1;
  }
} finally {
  await c.end();
}
