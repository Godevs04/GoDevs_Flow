# GoDevsFlow — System Architecture

Status: Phase 0 baseline (2026-12-18). Owner: TeamGoDevs.

## 1. Environment discovered (Phase 0 inspection)

| Item | Found | Consequence |
|---|---|---|
| Repository | Empty directory, no Git | Greenfield; Git initialised on `main` |
| Node.js / npm | 22.23 / 10.9 | Target Node ≥ 22 LTS |
| pnpm | 10.12 (Corepack) | Workspace package manager |
| MongoDB | No system install; cached `mongod` 8.3.16 (arm64) in `~/.cache/mongodb-binaries` | Dev DB runs that binary as a single-node replica set (`pnpm dev:db`); tests use `mongodb-memory-server` replica sets (transactions require a replica set) |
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
│  lib/ tenancy plugin · permission evaluator · money · numbering sequences · idempotency · audit · errors      │
└──────────────────────────────────────────────┬─────────────────────────────────────────────────────────────────┘
                                               │
                     MongoDB replica set (transactions)        Redis (rate-limit store, BullMQ)
```

### Deviation from suggested repository layout (justified)

The brief suggests `apps/platform-admin` and `apps/customer-web` as two separate front-end apps. Phase 1 ships **one** web app (`apps/web`) with two fully separate route trees, shells, login pages and token audiences. Reasons: shared design system without publishing a package build, one dev server, and route trees are lazily loaded so tenant users never download platform-admin code. Splitting into two Vite apps later is mechanical (each tree is self-contained under `src/platform` and `src/app`).

Shared packages are consolidated into **`packages/shared`** (types, Zod schemas, permission catalogue + evaluator, module catalogue, money arithmetic). Each concern is a separate entry point (`@godevsflow/shared/money`, `/permissions`, `/modules`) so they can be split into separate packages when a second consumer appears. Business logic that must be authoritative (tax, totals, stock, postings) lives **only in the API**; the web client imports only types, validation schemas and display helpers.

## 3. Tenancy model

- Hierarchy: `Organization → Branch → Warehouse`.
- Every tenant-owned document carries `organizationId`; branch-scoped documents also carry `branchId`.
- **Enforcement is structural, not by convention.** `tenantScopedPlugin` (Mongoose) is applied to every tenant-owned model. It:
  - reads the current tenant from `AsyncLocalStorage` (set by the `tenantContext` middleware from the verified JWT, never from request input);
  - injects `{ organizationId }` into every `find*`, `count*`, `update*`, `delete*`, `aggregate` (as first `$match`) and sets it on `save`/`insertMany`;
  - **throws** if a query runs on a tenant model with no tenant context, unless the caller explicitly opts out with `withoutTenant()` (used only by platform-level jobs, seeds and migrations — grep-able and reviewed).
- Platform operators authenticate against a different collection (`platformUsers`) with a different JWT audience; their tokens cannot call tenant routes and tenant tokens cannot call platform routes.
- Support access to tenant data (future): time-boxed `supportAccessGrants` approved by the tenant owner, audited on both sides.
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
2. Module of the permission must be **entitled and activated** for the organisation (`moduleEntitlements`).
3. Union of the user's role permissions must contain the key (or `<module>.*`, or `*` for Owner).
4. If the request targets a branch, the user's branch scope must include it (`allBranches` or explicit list).

Frontend uses the same evaluator only to hide controls; every API route declares `requirePermission(key)`.

## 6. Module engine

- Module definitions are code (`packages/shared/src/modules/catalog.ts`) — id, version, category, industries, dependencies, permissions, navigation. They are synced into `moduleDefinitions` at boot, where the platform admin controls **lifecycle** (draft → published) and **pricing**.
- `moduleEntitlements` (per org): `status: available|activated|suspended|deactivated`, `source: plan|addon|trial|manual`, `limits`.
- Activation validates: subscription active/trialing, module published, dependencies activated, plan includes module (or add-on purchased), config requirements.
- Deactivation keeps data; routes respond `403 MODULE_INACTIVE`.

## 7. Money and numbers

- All monetary amounts are **integer minor units** (paise) held as `bigint` in arithmetic and stored as MongoDB `Int64`/Number within the safe-integer range (validated). Tax rates are stored in **basis points ×100** (`1800` = 18.00%). Rounding is explicit (half-up at line level, configurable). This satisfies "no floating point" more strictly than Decimal128 and keeps indexes/aggregations simple. Decimal128 is reserved for quantities requiring >3 fractional digits (weights) — quantities use integer milli-units.
- Document numbers come from the `sequences` collection via `findOneAndUpdate($inc)` inside the document's transaction — gap-free per transaction and safe under concurrency.

## 8. Cross-cutting

| Concern | Approach |
|---|---|
| Validation | Zod schemas shared by client & server; server always re-validates |
| Errors | `AppError(code, status, message, details)`; JSON envelope `{ error: { code, message, details, requestId } }` |
| Logging | `pino` structured JSON; request id per request; secrets redacted |
| Audit | `auditLogs` append-only, written in the same transaction as the change where applicable |
| Idempotency | `Idempotency-Key` header on financial POSTs, stored on the document itself (unique partial index) so a retry returns the original; automatic journals use a unique `postingKey` (see doc 12) |
| Security headers | `helmet`, strict CORS allow-list, body size limits |
| Health | `/healthz` (liveness), `/readyz` (Mongo ping) |
| Shutdown | SIGTERM closes HTTP server then Mongo connection |
| Realtime | Socket.IO at `/api/v1/realtime`, rooms per org+branch+channel, auth by access token (implemented for KOT/KDS) |
| Jobs | BullMQ on Redis (reports, notifications, renewals) — Phase 6 |
