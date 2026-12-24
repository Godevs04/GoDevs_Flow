#!/usr/bin/env node
/**
 * Backup, restore and verification for the PostgreSQL database, wrapping pg_dump / pg_restore (they must
 * be on PATH, at least the server's major version). Production should also use the provider's point-in-time
 * recovery (docs/10-deployment.md); this is the portable tool the restore drill uses.
 *
 *   node scripts/db-backup.mjs backup  <owner-url> <out-dir>
 *   node scripts/db-backup.mjs restore <archive-dir> <owner-url> [--drop]
 *   node scripts/db-backup.mjs verify  <archive-dir> <owner-url>
 *
 * <url> may be env:NAME, which reads the address from that variable.
 *
 * The archive is a pg_dump custom-format file (schema, data, row-level security policies, constraints and
 * indexes; one consistent snapshot) plus manifest.json with a row count and a content checksum per table.
 * `verify` recomputes them on a live database. Restore refuses a non-local URL unless
 * GDF_ALLOW_REMOTE_RESTORE=yes, and refuses a database that already has tables unless --drop is given.
 * Connect as the schema owner (a superuser or the owner sees every tenant; the app role would only see
 * rows allowed by row-level security, so its checksums would be meaningless).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

// An address may be given as env:NAME, so that its password is not among the arguments.
const fromEnv = (v) => (v?.startsWith('env:') ? process.env[v.slice(4)] : v);
const [cmd, a, b, flag] = process.argv.slice(2).map(fromEnv);
const usage = () => { console.error('usage: db-backup.mjs backup <url> <out-dir> | restore <dir> <url> [--drop] | verify <dir> <url>'); process.exit(2); };
if (!['backup', 'restore', 'verify'].includes(cmd ?? '') || !a || !b) usage();

const host = (url) => new URL(url).hostname;
const local = (url) => ['127.0.0.1', 'localhost', '::1', ''].includes(host(url));
const dbName = (url) => new URL(url).pathname.replace(/^\//, '');

/** The password goes in the environment: other users of the machine can read a program's arguments. */
function withoutPassword(url) {
  const u = new URL(url);
  const password = decodeURIComponent(u.password);
  u.password = '';
  // Node trusts the usual certificate authorities by itself; PostgreSQL's tools have to be told to.
  if (u.searchParams.get('sslmode') === 'verify-full' && !u.searchParams.has('sslrootcert')) u.searchParams.set('sslrootcert', 'system');
  return { url: u.toString(), env: password ? { PGPASSWORD: password } : {} };
}

function run(bin, args, env = {}) {
  const r = spawnSync(bin, args, { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...env } });
  if (r.error) throw new Error(`${bin}: ${r.error.message} (install the PostgreSQL client tools)`);
  if (r.status !== 0) throw new Error(`${bin} exited with ${r.status}`);
}

async function withClient(url, fn) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/**
 * Row count and an order-independent checksum of each table's contents, in one snapshot. With `inTx` the
 * caller's open REPEATABLE READ transaction is used (so the backup's manifest matches its dump exactly).
 * `timeZone` fixes how times are written: the same moment would otherwise differ between two servers.
 */
async function digests(c, inTx = false, timeZone = 'UTC') {
  if (!inTx) await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    // Bypass row-level security when the connecting role is subject to it (the owner usually is not).
    await c.query("SELECT set_config('app.bypass', 'on', true)");
    if (timeZone) await c.query("SELECT set_config('TimeZone', $1, true)", [timeZone]);
    const { rows: tables } = await c.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename");
    const out = {};
    for (const { tablename } of tables) {
      const q = `SELECT count(*)::bigint AS n, coalesce(md5(string_agg(h, '' ORDER BY h)), '') AS sha FROM (SELECT md5(t::text) AS h FROM public."${tablename.replace(/"/g, '""')}" t) x`;
      const { rows } = await c.query(q);
      out[tablename] = { count: Number(rows[0].n), checksum: rows[0].sha };
    }
    return out;
  } finally {
    if (!inTx) await c.query('ROLLBACK');
  }
}

async function backup(url, out) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = join(out, `${dbName(url)}-${stamp}`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'database.dump');
  // --snapshot keeps the dump consistent with the manifest: both read the same exported snapshot.
  const target = withoutPassword(url);
  const tables = await withClient(url, async (c) => {
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      const { rows } = await c.query('SELECT pg_export_snapshot() AS s');
      run('pg_dump', ['--format=custom', '--no-owner', `--snapshot=${rows[0].s}`, `--file=${file}`, target.url], target.env);
      return await digests(c, true);
    } finally {
      await c.query('COMMIT');
    }
  });
  const manifest = { database: dbName(url), createdAt: new Date().toISOString(), format: 'pg_dump-custom/1', timeZone: 'UTC', file: 'database.dump', bytes: statSync(file).size, tables };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  for (const [t, m] of Object.entries(tables)) console.log(`  ${t.padEnd(32)} ${String(m.count).padStart(8)} rows`);
  console.log(`✓ backup written to ${dir} (${(manifest.bytes / 1024).toFixed(0)} KB)`);
}

async function restore(dir, url, drop) {
  if (!local(url) && process.env.GDF_ALLOW_REMOTE_RESTORE !== 'yes') throw new Error(`Refusing to restore into non-local ${host(url)}; set GDF_ALLOW_REMOTE_RESTORE=yes after double-checking the target`);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const existing = await withClient(url, async (c) => Number((await c.query("SELECT count(*) AS n FROM pg_tables WHERE schemaname = 'public'")).rows[0].n));
  if (existing && !drop) throw new Error(`${dbName(url)} already has ${existing} table(s); pass --drop to replace it`);
  const target = withoutPassword(url);
  run('pg_restore', ['--no-owner', '--exit-on-error', ...(drop ? ['--clean', '--if-exists'] : []), '--single-transaction', `--dbname=${target.url}`, join(dir, manifest.file)], target.env);
  console.log(`✓ restored into ${dbName(url)}. Run apps/api/scripts/apply-rls.mjs if the app role differs from the source's.`);
}

async function verify(dir, url) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  // Backups from before this field used the time zone of their server: compare those as before.
  const live = await withClient(url, (c) => digests(c, false, manifest.timeZone ?? ''));
  let bad = 0;
  for (const [t, m] of Object.entries(manifest.tables)) {
    const d = live[t];
    const ok = d && d.count === m.count && d.checksum === m.checksum;
    if (!ok) bad++;
    console.log(`  ${ok ? '✓' : '✗'} ${t.padEnd(32)} ${d?.count ?? 'missing'}/${m.count}`);
  }
  if (bad) { console.error(`✗ ${bad} table(s) differ from the backup`); process.exit(1); }
  console.log('✓ every table matches the backup (row count and content checksum)');
}

if (cmd === 'backup') await backup(a, b);
else if (cmd === 'restore') await restore(a, b, flag === '--drop');
else await verify(a, b);
