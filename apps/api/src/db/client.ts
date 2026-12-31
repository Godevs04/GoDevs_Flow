/**
 * The PostgreSQL data layer: one Prisma client per process, wrapped in two extensions.
 *
 *  1. withMoney (generated): BigInt columns (money in paise) read back as safe-integer numbers.
 *  2. tenantGuard: for tenant-owned models, every query is confined to the current organisation in code
 *     (organizationId added to filters and writes; a mismatching one throws), and runs with the
 *     transaction settings row-level security reads (app.org_id / app.bypass). Outside a tenant context
 *     and without an explicit withoutTenant(...) bypass, touching a tenant model throws.
 *
 * Services call `db()`: inside `inTransaction` it is the open transaction, otherwise the shared client, so
 * a service never needs to be handed a session. Never keep a client in a variable across an await that
 * might cross a transaction boundary: call db() where the query is made.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import type { ITXClientDenyList } from '@prisma/client/runtime/client';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { currentTenant, currentTx, isBypassed, runInTx, type TxState } from '../lib/tenant-context';
import { missingIn } from './expected';
import { TENANT_MODELS, withMoney } from './schema-meta.generated';
import pino from 'pino';
import { config } from '../config';

const logger = pino({ name: 'db', level: config.isTest ? 'silent' : config.LOG_LEVEL });

export class TenantIsolationError extends Error {}

/** Tables protected by row-level security: tenant models and the organisations table itself. */
const RLS_MODELS = new Set([...TENANT_MODELS, 'Organization']);

type Args = Record<string, unknown> & { where?: Record<string, unknown>; data?: unknown; create?: Record<string, unknown> };

function confine(model: string, operation: string, args: Args, orgId: string): Args {
  const checkWhere = (w: Record<string, unknown> | undefined) => {
    if (w?.organizationId !== undefined && w.organizationId !== orgId) throw new TenantIsolationError(`${model}.${operation}: filter names another organisation`);
    for (const [k, v] of Object.entries(w ?? {})) {
      // Compound unique keys such as organizationId_code: { organizationId, code }.
      if (k.startsWith('organizationId_') && v && typeof v === 'object' && (v as { organizationId?: string }).organizationId !== orgId) {
        throw new TenantIsolationError(`${model}.${operation}: unique key names another organisation`);
      }
    }
    return { ...w, organizationId: orgId };
  };
  const stamp = (d: unknown) => {
    const row = (d ?? {}) as Record<string, unknown>;
    if (row.organizationId !== undefined && row.organizationId !== orgId) throw new TenantIsolationError(`${model}.${operation}: data names another organisation`);
    return 'organization' in row ? row : { ...row, organizationId: orgId };
  };
  switch (operation) {
    case 'create':
      return { ...args, data: stamp(args.data) };
    case 'createMany':
    case 'createManyAndReturn':
      return { ...args, data: Array.isArray(args.data) ? args.data.map(stamp) : stamp(args.data) };
    case 'upsert':
      return { ...args, where: checkWhere(args.where), create: stamp(args.create), ...(args.update ? { update: noOrgChange(model, args.update, orgId) } : {}) };
    case 'update':
    case 'updateMany':
    case 'updateManyAndReturn':
      return { ...args, where: checkWhere(args.where), data: noOrgChange(model, args.data, orgId) };
    default:
      // find*, count, aggregate, groupBy, delete, deleteMany
      return { ...args, where: checkWhere(args.where) };
  }
}

function noOrgChange(model: string, data: unknown, orgId: string) {
  const d = data as Record<string, unknown> | undefined;
  if (d?.organizationId !== undefined && d.organizationId !== orgId) throw new TenantIsolationError(`${model}: organizationId cannot be changed`);
  return data;
}

/** The transaction-local settings row-level security reads. */
const guc = (orgId: string | undefined, bypass: boolean) =>
  Prisma.sql`SELECT set_config('app.org_id', ${orgId ?? ''}, true), set_config('app.bypass', ${bypass ? 'on' : 'off'}, true)`;

/**
 * Idempotent writes look their key up first and insert only if it is new. Two requests with the same key can both
 * miss the lookup and race to insert, the loser failing on the unique key. So inside a transaction, a lookup by
 * idempotency key first takes a transaction-scoped advisory lock on (model, organisation, key): the second request
 * waits until the first commits, then finds its record and replays it.
 */
async function lockIdempotencyKey(tx: TxState, model: string, operation: string, args: Args, orgId: string | undefined) {
  if (operation !== 'findFirst' && operation !== 'findUnique' && operation !== 'findFirstOrThrow' && operation !== 'findUniqueOrThrow') return;
  const where = args.where as { idempotencyKey?: unknown; organizationId_idempotencyKey?: { idempotencyKey?: unknown } } | undefined;
  const key = where?.idempotencyKey ?? where?.organizationId_idempotencyKey?.idempotencyKey;
  if (typeof key !== 'string' || !key) return;
  await (tx.client as DbClient).$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${model}:${orgId ?? ''}:${key}`}, 0))`;
}

function tenantGuard(client: ReturnType<typeof withMoney>) {
  return client.$extends({
    name: 'tenantGuard',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!RLS_MODELS.has(model)) return query(args);
          const orgId = currentTenant()?.organizationId;
          const bypass = isBypassed();
          if (!orgId && !bypass) throw new TenantIsolationError(`Tenant-scoped model "${model}" accessed without a tenant context`);
          // args is typed loosely on purpose: with every model in the schema its exact union is too large for tsc.
          const raw = args as Args;
          const scoped = (orgId && TENANT_MODELS.has(model) ? confine(model, operation, raw, orgId) : raw) as typeof args;
          // Inside inTransaction the settings were applied when the transaction opened.
          const tx = currentTx();
          if (tx) {
            await lockIdempotencyKey(tx, model, operation, raw, orgId);
            return query(scoped);
          }
          const pending = query(scoped) as unknown as Prisma.PrismaPromise<unknown>;
          const [, result] = await client.$transaction([client.$executeRaw(guc(orgId, bypass)), pending]);
          return result;
        },
      },
    },
  });
}

/**
 * The connection URL with the session time zone pinned to UTC.
 *
 * @prisma/adapter-pg writes a timestamp as UTC text without an offset ("2026-12-23 05:39:00") and, on read, replaces
 * whatever offset the server printed with +00:00. Both are right only when the session zone is UTC: on a server whose
 * TimeZone is, say, Asia/Kolkata, every timestamptz the API wrote was stored 5h30 early, invisibly to the API itself
 * but wrong against now() in SQL and for every other reader. Sent as a startup option, so it is the session default
 * (it survives RESET ALL / DISCARD ALL) and outranks a zone set on the server, database or role.
 */
export function utcSessionUrl(url: string): string {
  const u = new URL(url);
  // Last -c wins, so anything already in the URL's options is kept and only the zone is overridden.
  u.searchParams.set('options', [u.searchParams.get('options'), '-c TimeZone=UTC'].filter(Boolean).join(' '));
  return u.toString();
}

const MAX_WAIT_MS = 10_000;

function build(url: string) {
  const base = new PrismaClient({
    adapter: new PrismaPg({ connectionString: utcSessionUrl(url), max: Number(process.env.DATABASE_POOL_MAX ?? 20) }),
    // How long a query may wait for a connection. Prisma's own 2 seconds are too short while a hosted database wakes up.
    transactionOptions: { maxWait: MAX_WAIT_MS },
  });
  return { base, client: tenantGuard(withMoney(base)) };
}

export type Db = ReturnType<typeof build>['client'];
/** What `db()` returns: the shared client or the open transaction. */
export type DbClient = Omit<Db, ITXClientDenyList>;

let instance: ReturnType<typeof build> | null = null;

export async function connectDb(url: string) {
  if (instance) return;
  const built = build(url);
  await built.base.$connect();
  // A pooler that drops startup options (PgBouncer with ignore_startup_parameters = options) would leave the
  // server's zone in force and shift every stored time: refuse to run rather than write wrong data.
  const zone = (await built.base.$queryRaw<{ zone: string }[]>`SELECT current_setting('TimeZone') AS zone`)[0]?.zone ?? 'unknown';
  if (!['UTC', 'Etc/UTC'].includes(zone)) {
    await built.base.$disconnect();
    throw new Error(`Database session time zone is ${zone}, not UTC: the connection's "-c TimeZone=UTC" option was not applied. Behind a pooler, run ALTER ROLE <app role> SET TimeZone = 'UTC'.`);
  }
  instance = built;
}

export async function disconnectDb() {
  const i = instance;
  instance = null;
  await i?.base.$disconnect();
}

export function isDbConnected() {
  return instance !== null;
}

/** Quick liveness check for /readyz and /health. */
export async function pingDb(): Promise<boolean> {
  if (!instance) return false;
  return instance.base.$queryRaw`SELECT 1`.then(() => true, () => false);
}

/** What this program needs and the database lacks. The catalogue may be read by every role, also by the restricted one. */
export async function missingInDb(): Promise<string[]> {
  if (!instance) throw new Error('Database is not connected (call connectDb first)');
  const [columns, enums] = await Promise.all([
    instance.base.$queryRaw<{ name: string; items: string[] }[]>`
      SELECT c.relname::text AS name, array_agg(a.attname::text) AS items FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped GROUP BY 1`,
    instance.base.$queryRaw<{ name: string; items: string[] }[]>`
      SELECT t.typname::text AS name, array_agg(e.enumlabel::text) AS items FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace JOIN pg_enum e ON e.enumtypid = t.oid
       WHERE n.nspname = 'public' GROUP BY 1`,
  ]);
  const lists = (rows: { name: string; items: string[] }[]) => Object.fromEntries(rows.map((r) => [r.name, r.items]));
  return missingIn({ columns: lists(columns), enums: lists(enums) });
}

function root(): Db {
  if (!instance) throw new Error('Database is not connected (call connectDb first)');
  return instance.client;
}

/** The client to query with: the open transaction inside inTransaction, the shared client otherwise. */
export function db(): DbClient {
  return (currentTx()?.client as DbClient | undefined) ?? root();
}

const RETRYABLE = new Set(['P2034', '40001', '40P01']);
function retryable(e: unknown) {
  const err = e as { code?: string; meta?: { code?: string }; cause?: { code?: string } };
  return RETRYABLE.has(err?.code ?? '') || RETRYABLE.has(err?.meta?.code ?? '') || RETRYABLE.has(err?.cause?.code ?? '');
}

/**
 * Runs `fn` in one database transaction, with the tenant (or bypass) applied for row-level security.
 * Nested calls join the open transaction. Serialization failures and deadlocks are retried (up to 3
 * attempts). Work registered with afterCommit() runs once the transaction has committed, never for an
 * attempt that rolled back.
 */
export async function inTransaction<T>(fn: (tx: DbClient) => Promise<T>, opts: { isolationLevel?: Prisma.TransactionIsolationLevel; timeoutMs?: number } = {}): Promise<T> {
  const open = currentTx();
  if (open) return fn(open.client as DbClient);
  const orgId = currentTenant()?.organizationId;
  const bypass = isBypassed();
  for (let attempt = 1; ; attempt++) {
    const state: TxState = { client: null, afterCommit: [] };
    try {
      const result = await root().$transaction(
        async (tx) => {
          await tx.$executeRaw(guc(orgId, bypass));
          state.client = tx;
          return runInTx(state, () => fn(tx as DbClient));
        },
        { isolationLevel: opts.isolationLevel, timeout: opts.timeoutMs ?? 20_000, maxWait: MAX_WAIT_MS },
      );
      for (const job of state.afterCommit) {
        try {
          await job();
        } catch (err) {
          logger.error({ err }, 'post-commit callback failed');
        }
      }
      return result;
    } catch (e) {
      if (attempt < 3 && retryable(e)) continue;
      throw e;
    }
  }
}

/**
 * Raw SQL with the tenant applied. Always also filter on "organizationId" in the statement itself, so the
 * planner uses the tenant-leading indexes; row-level security is the backstop. Build queries with
 * Prisma.sql / tagged templates only: never concatenate input into SQL.
 */
export async function rawQuery<T = unknown>(sql: Prisma.Sql): Promise<T[]> {
  const tx = currentTx();
  if (tx) return (tx.client as DbClient).$queryRaw<T[]>(sql);
  const c = root();
  const [, rows] = await c.$transaction([c.$executeRaw(guc(currentTenant()?.organizationId, isBypassed())), c.$queryRaw<T[]>(sql)]);
  return rows;
}

export async function rawExecute(sql: Prisma.Sql): Promise<number> {
  const tx = currentTx();
  if (tx) return (tx.client as DbClient).$executeRaw(sql);
  const c = root();
  const [, n] = await c.$transaction([c.$executeRaw(guc(currentTenant()?.organizationId, isBypassed())), c.$executeRaw(sql)]);
  return n;
}

/** Unique-constraint violation (Prisma P2002 or Postgres 23505). */
export function isDuplicateKey(e: unknown): boolean {
  const err = e as { code?: string; meta?: { code?: string }; cause?: { code?: string } };
  return err?.code === 'P2002' || err?.meta?.code === '23505' || err?.cause?.code === '23505';
}

export { Prisma };
