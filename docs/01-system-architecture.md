# GoDevsFlow — System Architecture

Status: Phase 0 baseline (2026-12-18), data layer updated 2026-12-22 for the move from MongoDB to PostgreSQL 17 +
Prisma 7 (details in [doc 20](20-postgresql-data-layer.md)). Owner: TeamGoDevs.

## 1. Environment discovered (Phase 0 inspection)

| Item | Found | Consequence |
|---|---|---|
| Repository | Empty directory, no Git | Greenfield; Git initialised on `main` |
| Node.js / npm | 22.23 / 10.9 | Target Node ≥ 22 LTS |
| pnpm | 10.12 (Corepack) | Workspace package manager |
| PostgreSQL | 17 (`brew install postgresql@17`) | `pnpm dev:db` creates the restricted app role and the database, then migrates and applies row-level security; tests build a template database per run on the same cluster |
| Redis | 8.2 running locally | Used for rate limiting / BullMQ queues (Phase 6); optional in Phase 1 |
| Docker | Not installed | Dockerfiles and Compose are written but **not verified** in this environment |
| Browser automation | Playwright 1.66 CLI + Google Chrome | E2E runs on `channel: "chrome"` |

## 2. Architectural style

**Modular monolith**, single deployable API + single web client, organised by business module. No microservices until there is an operational reason (independent scaling, separate team ownership, or isolation requirements).

```
                    ┌─────────────────────────────── apps/web (Vite + React) ───────────────────────────────┐
                    │  /platform-admin/*  (TeamGoDevs operators)      /app/*  (tenant users)                │
                    │  separate login, separate token audience, lazy-loaded route trees                     │
                    └───────────────────────────────┬────────────────────────────────────────────────────────┘
                                                    │ HTTPS  JSON REST  (/api/v1)   + Socket.IO (Phase 2+)
┌───────────────────────────────────────── apps/api (Express 5 + TypeScript) ────────────────────────────────────┐
│ HTTP pipeline: helmet → request-id → logger → rate-limit → JSON parser (size-capped) → router                  │
│                                                                                                                │
│  platform routes (/api/v1/platform/*)          tenant routes (/api/v1/*)                                       │
│  authenticatePlatform → requirePlatformRole     authenticate → tenantContext(ALS) → requireModule → requirePerm│
│                                                                                                                │
│  modules/                                                                                                      │
│   core (auth, orgs, branches, warehouses, users, roles, audit)                                                 │
│   platform (tenants, plans, module catalogue, subscriptions)                                                   │
│   catalog · inventory · pos · purchasing · accounting · hrm · ... (later phases)                               │
│                                                                                                                │
│  db/ Prisma client + tenant guard · lib/ tenant context · permission evaluator · money · sequences · audit     │
└──────────────────────────────────────────────┬─────────────────────────────────────────────────────────────────┘
                                               │
                     PostgreSQL 17 (row-level security)       Redis (rate-limit store, BullMQ)
```

### Deviation from suggested repository layout (justified)

The brief suggests `apps/platform-admin` and `apps/customer-web` as two separate front-end apps. Phase 1 ships **one** web app (`apps/web`) with two fully separate route trees, shells, login pages and token audiences. Reasons: shared design system without publishing a package build, one dev server, and route trees are lazily loaded so tenant users never download platform-admin code. Splitting into two Vite apps later is mechanical (each tree is self-contained under `src/platform` and `src/app`).

Shared packages are consolidated into **`packages/shared`** (types, Zod schemas, permission catalogue + evaluator, module catalogue, money arithmetic). Each concern is a separate entry point (`@godevsflow/shared/money`, `/permissions`, `/modules`) so they can be split into separate packages when a second consumer appears. Business logic that must be authoritative (tax, totals, stock, postings) lives **only in the API**; the web client imports only types, validation schemas and display helpers.

## 3. Tenancy model

- Hierarchy: `Organization → Branch → Warehouse`.
- Every tenant-owned row carries `organizationId`; branch-scoped rows also carry `branchId`. Rows reference other
  tenant rows through composite foreign keys `(organizationId, xId)`, so a row can never point at another tenant's row.
- **Enforcement is structural, not by convention, and happens twice:**
  - In code, the `tenantGuard` Prisma extension (`src/db/client.ts`) reads the current tenant from `AsyncLocalStorage`
    (set by `authenticate` from the verified JWT, never from request input), adds `organizationId` to every filter and
    write on tenant models, and **throws** if a tenant model is used with no tenant context, unless the caller opts out
    with `withoutTenant(reason)` (platform jobs, sign-in lookups, seeds; grep-able and reviewed).
  - In PostgreSQL, row-level security: every tenant table has a `tenant_isolation` policy keyed on the
    transaction setting `app.org_id`. The API connects as `gdf_app` (`NOSUPERUSER NOBYPASSRLS`), so even raw SQL that
    escapes the code-level guard sees only the current tenant's rows, and nothing at all without a tenant.
- Platform operators authenticate against a different table (`platform_users`) with a different JWT audience; their tokens cannot call tenant routes and tenant tokens cannot call platform routes.
- Support access to tenant data: time-boxed `support_grants` approved by the tenant owner (1–72 hours), audited on both sides.
- Dedicated deployments: same image, `DEPLOYMENT_MODE=dedicated` with a single organisation and its own database. No code forks.

## 4. Authentication

- Passwords: Argon2id (`@node-rs/argon2`, prebuilt binaries, no native compile).
- Access token: JWT (HS256, 15 min), audience `tenant` or `platform`, held in memory on the client.
- Refresh token: opaque 256-bit random value, stored **hashed** (SHA-256) in `sessions`, sent as an `httpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth` (or `/api/v1/platform/auth`).
- Rotation with reuse detection: each refresh issues a new token and marks the old one rotated; presenting a rotated token revokes the whole session family.
- CSRF: cookies are only used by refresh/logout endpoints; those require `SameSite=Strict` plus a custom `X-GDF-Client` header (not settable cross-origin without CORS preflight).
- Login throttling: per-IP and per-account rate limits; failed logins are audited.

## 5. Authorisation (RBAC)

Permission key format: `<module>.<resource>.<action>` e.g. `core.role.manage`, `inventory.stock.adjust`.
Actions: `view create edit delete approve reject export print refund void manage configure`.

Evaluation (`packages/shared/src/permissions/evaluate.ts`, executed on the server):

1. User must be active and belong to the token's organisation.
2. Module of the permission must be **entitled and activated** for the organisation (`module_entitlements`).
3. Union of the user's role permissions must contain the key (or `<module>.*`, or `*` for Owner).
4. If the request targets a branch, the user's branch scope must include it (`allBranches` or explicit list).

Frontend uses the same evaluator only to hide controls; every API route declares `requirePermission(key)`.

## 6. Module engine

- Module definitions are code (`packages/shared/src/modules/catalog.ts`) — id, version, category, industries, dependencies, permissions, navigation. They are synced into `module_definitions` at boot, where the platform admin controls **lifecycle** (draft → published) and **pricing**.
- `module_entitlements` (per org): `status: available|activated|suspended|deactivated`, `source: plan|addon|trial|manual`, `limits`.
- Activation validates: subscription active/trialing, module published, dependencies activated, plan includes module (or add-on purchased), config requirements.
- Deactivation keeps data; routes respond `403 MODULE_INACTIVE`.

## 7. Money and numbers

- All monetary amounts are **integer minor units** (paise), stored as PostgreSQL `bigint` columns named `…Minor` and
  read by the API as safe-integer numbers (`bigint` in shared arithmetic). Never floating point or `numeric`. Tax rates
  are stored in **basis points** (`1800` = 18.00 %). Rounding is explicit (half-up at line level, configurable).
  Quantities are integer milli-units (`qtyMilli`; 1000 = 1 unit), `bigint` for balances and the stock ledger.
- Document numbers come from the `sequences` table: `INSERT … ON CONFLICT DO UPDATE SET value = value + 1` inside the
  document's transaction. The counter row stays locked until that transaction ends, so numbers are gap-free (an
  aborted document never consumes one) and unique under concurrency.

## 8. Cross-cutting

| Concern | Approach |
|---|---|
| Validation | Zod schemas shared by client & server; server always re-validates |
| Errors | `AppError(code, status, message, details)`; JSON envelope `{ error: { code, message, details, requestId } }` |
| Logging | `pino` structured JSON; request id per request; secrets redacted |
| Audit | `audit_logs` append-only (the app role has no UPDATE or DELETE on it); written inside the change's transaction when the service writes it, otherwise by the route right after commit |
| Idempotency | `Idempotency-Key` header on financial POSTs, stored on the document itself (unique per organisation) so a retry returns the original; automatic journals use a unique `postingKey` (see doc 12) |
| Security headers | `helmet`, strict CORS allow-list, body size limits |
| Health | `/healthz` (liveness), `/readyz` (PostgreSQL `SELECT 1`), `/health` (PostgreSQL and Redis) |
| Shutdown | SIGTERM closes the HTTP server, then the PostgreSQL connection pool |
| Realtime | Socket.IO at `/api/v1/realtime`, rooms per org+branch+channel, auth by access token (implemented for KOT/KDS) |
| Jobs | BullMQ on Redis (reports, notifications, renewals) — Phase 6 |
