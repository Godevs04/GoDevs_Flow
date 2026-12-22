# PostgreSQL Data Layer (Prisma 7)

GoDevsFlow's primary database is PostgreSQL, accessed through Prisma ORM 7. This replaces the MongoDB /
Mongoose layer (owner decision, 2026-12-22). This document is the reference for the schema conventions, the
tenant-isolation model and the code patterns every module follows. It is also the guide for converting a
module from Mongoose.

## 1. Pieces

| Piece | Where | What |
|---|---|---|
| Schema | `apps/api/prisma/schema/*.prisma` | One file per module; `base.prisma` holds the generator and datasource. |
| Row-level security | `apps/api/prisma/rls.sql` | One `tenant_isolation` policy per tenant table, the app role's grants, append-only audit. |
| CHECK constraints | `apps/api/prisma/constraints/<module>.sql` | Rules Prisma cannot express. Idempotent: `DROP CONSTRAINT IF EXISTS` then `ADD`. |
| Applying both | `apps/api/scripts/apply-rls.mjs` | Run after every migration (and by the test setup and seed). |
| Generated meta | `src/db/schema-meta.generated.ts` | `TENANT_MODELS` and `withMoney()`. Rebuilt by `pnpm --filter @godevsflow/api db:generate` (also on install). |
| Client | `src/db/client.ts` | `db()`, `inTransaction()`, `rawQuery()`, `rawExecute()`, `isDuplicateKey()`, `TenantIsolationError`. |
| Tenant context | `src/lib/tenant-context.ts` | `runWithTenant`, `withoutTenant(reason, fn)`, `currentTenant`. |

Two database roles:
- The **app role** (`gdf_app`; `NOSUPERUSER NOBYPASSRLS`) is what the API connects as (`DATABASE_URL`).
  Row-level security applies to it.
- The **owner** runs migrations (`DATABASE_MIGRATE_URL`).

A superuser silently bypasses RLS, so never run the API as one.

## 2. Schema conventions

- **Tables:** `@@map("snake_case_plural")`. **Columns** keep their camelCase field names, so raw SQL quotes
  them (`"organizationId"`).
- **Ids:** `id String @id @default(uuid(7)) @db.Uuid`. UUIDv7 is time-ordered, so new rows append to the
  index; `lib/ids.ts newId()` gives one before an insert. The API returns `id`; `_id` no longer exists.
- **Timestamps:** `createdAt DateTime @default(now()) @db.Timestamptz(3)` and `updatedAt @updatedAt @db.Timestamptz(3)`.
  Date-only business fields (a joining date, a due date) use `@db.Date`, or `Timestamptz` where the code
  already stores a moment.
- **Money:** `BigInt`, integer paise, named `…Minor`. Rates and quantities stay `Int`: rates in basis points
  (`taxRate` 1800 = 18%), quantities in milli-units (`qtyMilli`). A quantity column that can exceed ±2.1
  billion milli-units (about 2.1 million units) uses `BigInt` too. The generated `withMoney` extension
  returns every BigInt column as a JavaScript number (and throws past `Number.MAX_SAFE_INTEGER`), so
  services do plain integer arithmetic. Writes accept numbers. **Aggregates (`_sum`, `_avg`) and raw SQL
  sums still return `bigint`**: wrap them in `Number(...)`. Never use `Float` or `Decimal` for money.
- **Tenant tables** carry
  `organizationId String @default(dbgenerated("(nullif(current_setting('app.org_id', true), ''))::uuid")) @db.Uuid`,
  so a row inserted in a tenant transaction (nested children included) gets the tenant automatically. Each
  tenant table also has `@@unique([organizationId, id])`. Without a relation to `Organization` itself, a
  tenant table is still covered by RLS: the policy is applied to every table with a NOT NULL
  `organizationId` column.
- **References between tenant rows** are composite: `fields: [organizationId, xId], references: [organizationId, id]`.
  PostgreSQL checks foreign keys without RLS, so a plain FK on `xId` would let one tenant point at another
  tenant's row; the composite key makes that impossible. Optional references work the same: when `xId` is
  NULL the key is not checked. A reference to a platform table (plans, module definitions) is a plain FK.
- **Indexes** lead with `organizationId`, follow the module's real filters and sorts, and are declared with
  `@@index`. Uniqueness that was per tenant in Mongo is `@@unique([organizationId, …])`.
- **Embedded arrays become child tables** (invoice lines, payments, tax summaries, BOM components…), with the
  composite FK to the parent, `onDelete: Cascade` where the child has no life of its own, and an `Int`
  ordering column (`lineNo`) when order matters.
- **Enums:** a Prisma `enum` for a closed set the code switches on; a `String` plus a CHECK constraint when
  the set is configurable.
- **JSONB** (`Json`) only for genuinely flexible data: tenant configuration, custom field values, workflow
  definitions, dashboard layouts, print templates, industry-specific attributes, value objects always read
  and written whole (an address). Never for data that is filtered, joined, summed or referenced.
- **CHECK constraints** (non-negative amounts, `debit` xor `credit`, `0 ≤ rate ≤ 10000`, status/state
  consistency) go in `prisma/constraints/<module>.sql`.
- **Append-only** ledgers (journal entries, stock movements, audit) are never updated in place: corrections
  are new reversing rows. Where the app must never update or delete a table, add it to the REVOKE in
  `rls.sql`.

## 3. Code patterns

```ts
import { db, inTransaction, rawQuery, Prisma } from '../../db/client';

// Reads and simple writes: db() is the shared client, or the open transaction inside inTransaction.
const p = await db().product.findUnique({ where: { id } });              // tenant filter added for you

// Several writes that must succeed together: one transaction. No session is passed anywhere.
const inv = await inTransaction(async (tx) => {
  const number = await nextNumber('INV', { scope: branch.code, date });  // row-locked, gap-free
  const created = await tx.salesInvoice.create({ data: { number, lines: { create: lines } } });
  await postJournal(ctx, entry);   // a service calling db() joins this transaction automatically
  afterCommit(() => emitEvent(created));                                  // runs only after COMMIT
  return created;
});
```

- `ctx` (`lib/context.ts`) no longer carries a session. Service signatures drop their `session` parameter.
- **Atomic counters and stock:** use a conditional update, not read-then-write. For example:
  `const r = await db().stockBalance.updateMany({ where: { id, qtyMilli: { gte: q } }, data: { qtyMilli: { decrement: q } } })`.
  If `r.count === 0`, the stock was insufficient. For "insert or add", use `upsert` with `{ increment }`, or
  raw `INSERT … ON CONFLICT DO UPDATE`.
- **Locking** when a business rule spans rows (credit limit, day close): use
  `SELECT … FOR UPDATE` through `rawQuery` inside the transaction, on the parent row.
- **Aggregations** (Mongo `$group`): use `groupBy` / `aggregate` when they fit. Otherwise use `rawQuery` with
  `Prisma.sql` tagged templates, **always including `"organizationId" = ${orgId}::uuid`** so the
  tenant-leading index is used (RLS is the backstop, not the filter). Never build SQL by string
  concatenation from input.
- **List helpers** (`lib/list.ts`) return Prisma `where` fragments:
  - `page(req)` → `{ skip, take }`
  - `search(req, fields)` → `{ OR: [...contains insensitive] }`
  - `branchScope(req)` → `{ branchId }` or `{ branchId: { in } }`
  - `dateRange(req, field)`

  Combine them with `AND: [...]` when two produce `OR`. `uid(v)` validates an id from input.
- **Ids:** `idParam(req)` returns a lowercase UUID string and throws 404 on garbage. Zod `uuid`/`objectId`
  (same thing now) in `lib/z.ts`.
- **Duplicates:** `isDuplicateKey(e)` (P2002 / 23505).
- **Platform code** that must see every tenant (renewal jobs, sign-in lookups, the seed): use
  `withoutTenant('why', fn)`. It sets `app.bypass` for RLS as well. Keep these rare and specific.
- **Response shape:** keep the existing JSON field names and nesting the web app uses, except `_id` → `id`.
  When a child table replaces an embedded array, return it under the old property name (`include` it, or
  map it). Prisma returns `null` where Mongo omitted a field; that is fine for the web app.

## 4. Converting a module (checklist)

1. Read the Mongoose models the module owns (`src/models/*.ts`) and every query in its routes and services.
2. Write `prisma/schema/<module>.prisma` following §2. Run `pnpm --filter @godevsflow/api db:generate`. Fix
   until `npx prisma validate` passes.
3. Add CHECK constraints in `prisma/constraints/<module>.sql`.
4. Convert routes and services to `db()` / `inTransaction` / `rawQuery`. Replace the following:
   - `session` parameters and `{ session }` options;
   - `.lean()` and `.populate()`, with `include` or `select`;
   - `$inc`, with `increment`;
   - `$push`/`$pull` on embedded arrays, with child-table inserts and deletes;
   - `ObjectId` and `Types.ObjectId`, with strings;
   - `String(x._id)`, with `x.id`;
   - `.equals()`, with `===`.
5. Delete the module's Mongoose model definitions when nothing imports them any more.
6. Convert its tests (`test/*.test.ts`):
   - `_id` becomes `id`;
   - direct model calls become `db()` calls inside `runWithTenant({ organizationId: o.orgId }, …)`.

   Keep every assertion that tests business behaviour; tests are the specification.
7. Check:
   - `npx tsc --noEmit -p apps/api` shows no errors in the module's files;
   - `npx eslint <files>` is clean;
   - `npx vitest run test/<module>.test.ts` passes (tests create their own databases; do not run
     `prisma db push` or `migrate`).

## 5. Testing

The test global setup builds a per-run template database: schema SQL from
`prisma migrate diff --from-empty --to-schema prisma/schema --script`, then `rls.sql` and the constraint
files. Each test file then gets `CREATE DATABASE … TEMPLATE` and connects as `gdf_app`, so RLS is in force
in every test.

Run names are random, so parallel runs on one cluster do not collide. `TEST_PG_ADMIN_URL` overrides the
owner connection (default: the OS user on localhost:5432).

## 6. Migrations and deployment

- Migrations live in `prisma/migrations` and are applied with `prisma migrate deploy`, then
  `node scripts/apply-rls.mjs`.
- A destructive migration (drop or retype a column holding data) needs a backup and an explicit review
  before it runs.
- CI checks that the migrations reproduce the schema (`prisma migrate diff --from-migrations … --to-schema …
  --exit-code`).
- Dedicated deployments run the same migrations against their own database. Shared SaaS and dedicated
  deployments share one schema.
