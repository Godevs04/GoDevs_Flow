# PostgreSQL Data Layer (Prisma 7)

GoDevsFlow's database is PostgreSQL 17, accessed through Prisma ORM 7 with the `@prisma/adapter-pg` driver
adapter. This document is the canonical reference for the data layer: the schema conventions, the
tenant-isolation model, the transaction and concurrency patterns every module follows, testing, and migrations.
[Doc 02](02-database-schema.md) is the table-by-table map of the schema.

## 1. Pieces

| Piece | Where | What |
|---|---|---|
| Schema | `apps/api/prisma/schema/*.prisma` | One file per module; `base.prisma` holds the generator and datasource. `prisma.config.ts` points the CLI at the folder and at `DATABASE_MIGRATE_URL`. |
| Row-level security | `apps/api/prisma/rls.sql` | One `tenant_isolation` policy per tenant table, the app role's grants, append-only REVOKEs. |
| Constraints | `apps/api/prisma/constraints/<module>.sql` | CHECK constraints, partial unique indexes, triggers and extra grants Prisma cannot express. Idempotent (`DROP … IF EXISTS`, then `ADD` / `CREATE`). |
| Applying both | `apps/api/scripts/apply-rls.mjs` | Runs `rls.sql` and every constraint file in one transaction, as the schema owner. Run after every migration (also by the test setup). |
| Generated meta | `src/db/schema-meta.generated.ts` | `TENANT_MODELS` and `withMoney()`. Rebuilt by `pnpm --filter @godevsflow/api db:generate` (`prisma generate` + `scripts/gen-prisma-meta.mjs`). |
| Client | `src/db/client.ts` | `db()`, `inTransaction()`, `rawQuery()`, `rawExecute()`, `isDuplicateKey()`, `TenantIsolationError`, `pingDb()`. |
| Tenant context | `src/lib/tenant-context.ts` | `runWithTenant`, `withoutTenant(reason, fn)`, `currentTenant`, `requireTenant`. |
| Post-commit work | `src/lib/after-commit.ts` | `afterCommit(fn)`. |

Two database roles:

- The **app role** (`gdf_app` by default, `DB_APP_ROLE`; `LOGIN NOSUPERUSER NOBYPASSRLS`) is what the API connects as
  (`DATABASE_URL`). Row-level security applies to it. It is created by `scripts/dev-db.mjs` locally, by
  `infrastructure/postgres/init-app-role.sh` in the compose stack, by the test global setup, and by an explicit
  `CREATE ROLE` in CI.
- The **schema owner** runs migrations and `apply-rls.mjs` (`DATABASE_MIGRATE_URL`). It is never given to the running API.

A superuser or the table owner silently bypasses RLS, so never run the API as either.

## 2. Schema conventions

- **Tables:** `@@map("snake_case_plural")`. **Columns** keep their camelCase field names, so raw SQL quotes
  them (`"organizationId"`).
- **Ids:** `id String @id @default(uuid(7)) @db.Uuid`. UUIDv7 is time-ordered, so new rows append to the
  index; `lib/ids.ts newId()` gives one before an insert. The API returns `id` as a UUID string.
- **Timestamps:** `createdAt DateTime @default(now()) @db.Timestamptz(3)` and `updatedAt @updatedAt @db.Timestamptz(3)`.
  Date-only business fields (a joining date, an attendance day) use `@db.Date`; fields that hold a moment use
  `Timestamptz(3)`.
- **Money:** `BigInt`, integer paise, named `…Minor`. Never `Float` or `Decimal`. The generated `withMoney`
  extension returns every BigInt column as a JavaScript number (and throws past `Number.MAX_SAFE_INTEGER`), so
  services do plain integer arithmetic. Writes accept numbers. **Aggregates (`_sum`, `_avg`) and raw SQL sums
  still return `bigint`**: wrap them in `Number(...)`.
- **Rates** are `Int` basis points (`taxRate` 1800 = 18 %).
- **Quantities** are integer milli-units (`qtyMilli`, 1000 = 1 unit). Balances, the stock ledger and other running
  totals are `BigInt` (one location can hold more than 2.1 million units of a cheap item); quantities on document
  lines are `Int`. A new quantity column that can exceed ±2.1 billion milli-units uses `BigInt`.
- **Tenant tables** carry
  `organizationId String @default(dbgenerated("(nullif(current_setting('app.org_id', true), ''))::uuid")) @db.Uuid`,
  so a row inserted in a tenant transaction (nested children included) gets the tenant automatically. Each
  tenant table also has `@@unique([organizationId, id])`. A tenant table without a relation to `Organization`
  is still covered by RLS: the policy is applied to every table with a NOT NULL `organizationId` column.
- **References between tenant rows** are composite: `fields: [organizationId, xId], references: [organizationId, id]`.
  PostgreSQL checks foreign keys without RLS, so a plain FK on `xId` would let one tenant point at another
  tenant's row; the composite key makes that impossible (the insert fails with 23503, as for a missing parent).
  Optional references work the same: when `xId` is NULL the key is not checked. A reference to a platform table
  (plans, module definitions) is a plain FK.
- **Polymorphic references** (a column that may point at one of several tables: a journal entry's source
  document, a journal line's party, a stock movement's source, a project person who may be a user or an
  employee) are a kind column plus an id column and have **no foreign key**: one column cannot reference two
  tables. They are validated in application code when written. Doc 02 §12 lists them.
- **Indexes** lead with `organizationId`, follow the module's real filters and sorts, and are declared with
  `@@index`. Uniqueness that is per tenant is `@@unique([organizationId, …])`.
- **Child tables** hold what belongs to a parent (invoice lines, payments, tax summaries, BOM components…), with
  the composite FK to the parent, `onDelete: Cascade` where the child has no life of its own, and an `Int`
  ordering column (`lineNo` / `seq`) unique per parent.
- **Enums:** a Prisma `enum` for a closed set the code switches on; a `String` plus a CHECK constraint when
  the set is configurable.
- **JSONB** (`Json`) only for genuinely flexible data: tenant configuration, custom field values, workflow
  definitions, dashboard layouts, print template settings, industry-specific attributes, value objects always
  read and written whole (an address). Never for data that is filtered, joined, summed or referenced.
- **CHECK constraints** (non-negative amounts, `debit` xor `credit`, `0 ≤ rate ≤ 10000`, status/state
  consistency) and **partial unique indexes** ("one open shift per cashier") go in `prisma/constraints/<module>.sql`,
  named `<table>_<rule>_chk` / `…_key` / `…_uq`.
- **Append-only** ledgers (journal entries and lines, stock movements, audit logs) are never updated in place:
  corrections are new reversing rows. Where the app must never update or delete a table, add it to the REVOKE in
  `rls.sql` (or the module's constraint file).

## 3. Tenant isolation

Isolation is enforced twice, in code and in the database.

**In code** (`tenantGuard` extension in `src/db/client.ts`). For every model in `TENANT_MODELS` (models with a
required `organizationId`) the extension, inside a tenant context:

- adds `organizationId` to every filter (`find*`, `count`, `aggregate`, `groupBy`, `update*`, `delete*`, `upsert`)
  and stamps it on every `create` / `createMany`;
- throws `TenantIsolationError` if a filter, compound unique key or data names another organisation, or if an update
  tries to change `organizationId`;
- throws `TenantIsolationError` if a tenant model (or `Organization`) is touched with no tenant context and no
  `withoutTenant` bypass.

**In the database** (`rls.sql`). Every table with a NOT NULL `"organizationId"` gets

```sql
CREATE POLICY tenant_isolation ON <table>
  USING (gdf_tenant_visible("organizationId")) WITH CHECK (gdf_tenant_visible("organizationId"));
```

where `gdf_tenant_visible(org)` is `current_setting('app.bypass', true) = 'on' OR org = nullif(current_setting('app.org_id', true), '')::uuid`.
`organizations` has the same policy on `id`. With neither setting, the app role sees nothing, so a query that
escaped the code-level guard (raw SQL included) fails closed; an insert into another tenant fails with 42501.

The settings are transaction-local (`set_config(…, true)`):

- inside `inTransaction`, `app.org_id` and `app.bypass` are set once when the transaction opens;
- outside it, each Prisma query on a secured model, and each `rawQuery` / `rawExecute`, is sent as a two-statement
  batch transaction: `set_config` first, then the query.

`runWithTenant({ organizationId }, fn)` sets the tenant (the `authenticate` middleware does this from the verified
token, never from request input). `withoutTenant('reason', fn)` sets `app.bypass = on` for platform code that must
see every tenant: renewal jobs, sign-in lookups by email, the seed. The reason string is required so every bypass
can be found with `grep withoutTenant(`. Keep these rare and specific.

Grants (`rls.sql`): the app role gets SELECT, INSERT, UPDATE, DELETE on all tables and USAGE on sequences, nothing on
`_prisma_migrations`, and no UPDATE or DELETE on the append-only tables (`audit_logs`, `platform_audit_logs`,
`stock_movements`, `journal_lines`, `journal_entries` except `UPDATE ("reversedBy")`, `custom_config_versions`,
`notification_delivery_log`). `constraints/platform.sql` adds the SaaS invoice rules (doc 02 §13).

## 4. Code patterns

```ts
import { db, inTransaction, rawQuery, Prisma } from '../../db/client';
import { afterCommit } from '../../lib/after-commit';

// Reads and simple writes: db() is the shared client, or the open transaction inside inTransaction.
const p = await db().product.findUnique({ where: { id } });              // tenant filter added for you

// Several writes that must succeed together: one transaction. No session object is passed anywhere.
const inv = await inTransaction(async (tx) => {
  const number = await nextNumber('INV', { scope: branch.code, date });  // row-locked, gap-free
  const created = await tx.salesInvoice.create({ data: { number, lines: { create: lines } } });
  await postJournal(ctx, entry);   // a service calling db() or inTransaction joins this transaction
  afterCommit(() => emitEvent(created));                                  // runs only after COMMIT
  return created;
});
```

- **`inTransaction(fn, { isolationLevel?, timeoutMs? })`** opens an interactive Prisma transaction (default
  isolation READ COMMITTED, timeout 20 s, max wait for a connection 10 s). Nested calls join the open transaction.
  On a serialization failure or deadlock (Prisma `P2034`, SQLSTATE `40001` / `40P01`) the whole function is retried,
  up to 3 attempts, so `fn` must be safe to re-run. Callbacks registered with `afterCommit()` run once the
  transaction has committed, never for an attempt that rolled back.
- Services call `db()` where the query is made and never keep a client across an await that might cross a
  transaction boundary. `ctx` (`lib/context.ts`) carries no session; service signatures have no `session` parameter.
- **Atomic counters and stock:** use a conditional update, not read-then-write. For example
  `const r = await db().stockBalance.updateMany({ where: { id, qtyMilli: { gte: q } }, data: { qtyMilli: { decrement: q } } })`;
  if `r.count === 0`, the stock was insufficient. PostgreSQL re-checks the `WHERE` after waiting for a competing
  writer's row lock, so two sales cannot both take the last unit. `moveStock` does this in raw SQL
  (`UPDATE stock_balances … WHERE "qtyMilli" >= need RETURNING …`). For "insert or add", use `upsert` with
  `{ increment }`, or raw `INSERT … ON CONFLICT DO UPDATE` (as `nextNumber` and inbound `moveStock` do).
- **Locking** when a rule spans rows or depends on a value read first: `SELECT … FOR UPDATE` through `rawQuery`
  inside the transaction, on the parent row. The code does this for weighted-average cost (the product row), stock
  reservations (the balance rows), work orders, job cards, alterations, hotel reservations, restaurant orders,
  real-estate bookings, education enrolments, subscriptions, SaaS invoices, marketplace orders and support grants.
- **Status transitions** are conditional updates on the expected current status
  (`updateMany({ where: { id, status: 'draft' }, data: { status: 'approved' } })`, then check `count`).
- **"Only one live …" rules** are partial unique indexes; the code catches the unique violation
  (`isDuplicateKey(e)`: Prisma P2002 or SQLSTATE 23505) and returns a conflict.
- **Aggregations:** use `groupBy` / `aggregate` when they fit. Otherwise use `rawQuery` with `Prisma.sql` tagged
  templates, **always including `"organizationId" = ${orgId}::uuid`** so the tenant-leading index is used (RLS is the
  backstop, not the filter). Never build SQL by string concatenation from input.
- **List helpers** (`lib/list.ts`) return Prisma `where` fragments:
  - `page(req)` → `{ skip, take }`
  - `search(req, fields)` → `{ OR: [...contains insensitive] }`
  - `branchScope(req)` → `{ branchId }` or `{ branchId: { in } }`
  - `dateRange(req, field)`

  Combine them with `AND: [...]` when two produce `OR`. `uid(v)` validates an id from input.
- **Ids:** `idParam(req)` returns a lowercase UUID string and throws 404 on anything else. Zod `uuid` in `lib/z.ts`.
- **Response shape:** child tables are returned under the property names the web app uses (`lines`, `payments`,
  `taxSummary`, …) via `include` or a view function; snapshot columns are returned nested where the web app expects
  an object (`customer: { name, phone, … }`). Optional fields come back as `null`.

## 5. Adding a module (checklist)

1. Write `prisma/schema/<module>.prisma` following §2. Run `pnpm --filter @godevsflow/api db:generate`. Fix
   until `npx prisma validate` passes.
2. Add CHECK constraints and partial unique indexes in `prisma/constraints/<module>.sql` (idempotent).
3. Write routes and services with `db()` / `inTransaction` / `rawQuery`, conditional updates for counters and
   state, and `FOR UPDATE` where a rule depends on a value read first.
4. Validate every polymorphic reference in code before writing it.
5. Write its tests (`test/*.test.ts`): API calls through `api()`, direct checks with `db()` inside
   `runWithTenant({ organizationId: o.orgId }, …)`.
6. Check:
   - `npx tsc --noEmit -p apps/api` shows no errors in the module's files;
   - `npx eslint <files>` is clean;
   - `npx vitest run test/<module>.test.ts` passes (tests create their own databases; do not run
     `prisma db push` or `migrate` against them).
7. Create the migration (§7).

## 6. Testing

`test/global-setup.ts` builds a per-run template database once:

1. creates the app role if missing (`TEST_PG_APP_ROLE`, default `gdf_app`, `NOSUPERUSER NOBYPASSRLS`; password from
   `TEST_PG_APP_PASSWORD` where the cluster needs one) and drops leftover databases of runs that died more than six
   hours ago;
2. creates `gdf_tpl_<run>` and runs the schema SQL from
   `prisma migrate diff --from-empty --to-schema prisma/schema --script` on it;
3. runs `apply-rls.mjs` on it (RLS, grants, constraints).

`useDatabase()` in `test/helpers.ts` then gives each test file its own copy (`CREATE DATABASE t_<run>_<id> TEMPLATE …`,
retried if the template is briefly busy), connects to it **as the app role**, so RLS is in force in every test,
syncs the module catalogue and creates a plan. The file's database is dropped afterwards; teardown drops the
template. Run names are random, so parallel runs on one cluster do not collide. `TEST_PG_ADMIN_URL` overrides the
owner connection (default: the OS user on `localhost:5432`).

`test/database.test.ts` checks the guarantees that must hold even if application code is wrong:

| Area | What the test checks |
|---|---|
| Referential integrity | A row pointing at a missing parent, and a row pointing at another tenant's parent, are both refused (23503); a parent with children cannot be deleted. |
| Row-level security | Raw SQL in tenant A sees only A's rows; an insert naming tenant B is refused (42501); with no tenant and no bypass the app role sees no rows; a named `withoutTenant` bypass sees both tenants. |
| Transactions | A transaction that fails part-way leaves nothing behind; an unbalanced journal entry written directly (bypassing `postJournal`) is refused at commit by the deferred trigger, while a balanced one commits. |
| Concurrency | 20 simultaneous sales get 20 unique, gap-free invoice numbers; 12 checkouts racing for 5 units sell exactly 5 and leave the balance at zero; 5 concurrent requests with one idempotency key create one invoice. |
| Ledgers reconcile | After sales and a return, stock balances equal the sum of stock movements per product and location, every journal entry balances, and the trial balance reports balanced. |
| Query performance | A paginated product list over 3,000 rows answers within a generous time budget, and the tenant + SKU lookup uses an index. |
| Backup and restore | `scripts/db-backup.mjs` backs up, restores into an empty database and verifies every table's row count and checksum; a second restore over a non-empty database is refused. The test returns early (with a warning) when `pg_dump` is missing or older than the server. |

## 7. Migrations and deployment

- Migrations live in `prisma/migrations` and are applied with `prisma migrate deploy`, then
  `node scripts/apply-rls.mjs` (`pnpm db:migrate` runs both). The first migration, `20261222000000_baseline`, creates the whole schema.
- The `organizationId` default is written in PostgreSQL's normalized form
  (`(NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid`) so introspection compares equal and the
  drift check stays clean. Keep that spelling in new models.
- A destructive migration (drop or retype a column holding data) needs a backup and an explicit review
  before it runs.
- CI checks that the migrations reproduce the schema
  (`prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema --exit-code`, with a shadow
  database).
- Dedicated deployments run the same migrations against their own database. Shared SaaS and dedicated
  deployments share one schema.
- Backups, restore drills and connection-pool sizing: [doc 10](10-deployment.md).
