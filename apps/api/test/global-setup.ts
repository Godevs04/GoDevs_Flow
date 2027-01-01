/**
 * Builds the test template database once per run: the current Prisma schema plus row-level
 * security (prisma/rls.sql). Each test file then copies it (CREATE DATABASE … TEMPLATE, a file-level copy
 * that takes milliseconds) and connects as the restricted app role, so RLS is exercised for real.
 *
 *   TEST_PG_ADMIN_URL  owner/superuser connection to the cluster (default: current OS user on localhost)
 *   TEST_PG_APP_ROLE   role the app connects as (default gdf_app; created if missing, NOSUPERUSER NOBYPASSRLS)
 *   TEST_PG_APP_HOST   host (and port) the app connects to, if not the admin connection's: a connection pooler, for example
 */
import { execFileSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Per-run names, so several test runs (parallel worktrees, CI shards) can share one PostgreSQL cluster.
const RUN = randomBytes(4).toString('hex');
const TEMPLATE = `gdf_tpl_${RUN}`;
const PREFIX = `t_${RUN}_`;
/** Databases of runs that died without cleaning up are dropped once they are this old. */
const STALE_HOURS = 6;

function withDb(url: string, name: string) {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

export async function setup({ provide }: { provide: (k: string, v: string) => void }) {
  const admin = process.env.TEST_PG_ADMIN_URL ?? `postgresql://${userInfo().username}@localhost:5432/postgres`;
  const role = process.env.TEST_PG_APP_ROLE ?? 'gdf_app';
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error(`Invalid TEST_PG_APP_ROLE ${role}`);
  // Local trust auth needs no password; a CI container with password auth sets TEST_PG_APP_PASSWORD.
  const password = process.env.TEST_PG_APP_PASSWORD ?? '';
  const pwSql = password ? ` PASSWORD '${password.replace(/'/g, "''")}'` : '';
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    await c.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS${pwSql}; END IF; END $$`);
    // Leftovers of interrupted runs (template creation time is recorded in its comment).
    const { rows } = await c.query<{ datname: string }>(
      `SELECT d.datname FROM pg_database d LEFT JOIN pg_shdescription s ON s.objoid = d.oid
        WHERE (d.datname LIKE 'gdf\\_tpl\\_%' OR d.datname LIKE 't\\_%')
          AND coalesce(s.description, '0')::bigint < extract(epoch FROM now() - interval '${STALE_HOURS} hours')`,
    );
    for (const r of rows) await c.query(`DROP DATABASE IF EXISTS "${r.datname}" WITH (FORCE)`).catch(() => undefined);
    await c.query(`CREATE DATABASE ${TEMPLATE}`);
    await c.query(`COMMENT ON DATABASE ${TEMPLATE} IS '${Math.floor(Date.now() / 1000)}'`);
  } finally {
    await c.end();
  }
  const templateUrl = withDb(admin, TEMPLATE);
  const env = { ...process.env, DATABASE_MIGRATE_URL: templateUrl, DB_APP_ROLE: role };
  // The schema as SQL from an empty start (read-only: touches no database), run on the fresh template.
  const ddl = execFileSync(join(root, 'node_modules/.bin/prisma'), ['migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema', '--script'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const t = new pg.Client({ connectionString: templateUrl });
  await t.connect();
  try {
    await t.query(ddl);
    // apply-rls revokes the app role from _prisma_migrations; give the template one so the SQL is identical to production.
    await t.query('CREATE TABLE IF NOT EXISTS _prisma_migrations (id varchar(36) PRIMARY KEY)');
  } finally {
    await t.end();
  }
  execFileSync(process.execPath, [join(root, 'scripts/apply-rls.mjs'), templateUrl], { cwd: root, env, stdio: 'pipe' });
  const appUrl = new URL(admin);
  appUrl.username = role;
  appUrl.password = password;
  if (process.env.TEST_PG_APP_HOST) appUrl.host = process.env.TEST_PG_APP_HOST;
  provide('pgAdminUrl', admin);
  provide('pgAppUrl', appUrl.toString());
  provide('pgTemplate', TEMPLATE);
  provide('pgPrefix', PREFIX);
}

export async function teardown() {
  const admin = process.env.TEST_PG_ADMIN_URL ?? `postgresql://${userInfo().username}@localhost:5432/postgres`;
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  try {
    const { rows } = await c.query<{ datname: string }>('SELECT datname FROM pg_database WHERE datname LIKE $1 OR datname = $2', [`${PREFIX}%`, TEMPLATE]);
    for (const r of rows) await c.query(`DROP DATABASE IF EXISTS "${r.datname}" WITH (FORCE)`);
  } finally {
    await c.end();
  }
}
