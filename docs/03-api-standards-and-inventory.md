# API Standards and Inventory

## Interactive reference (Swagger)
Swagger UI is served at **`/api/docs`** (in development: http://127.0.0.1:4000/api/docs, or through the web dev
server at http://127.0.0.1:5173/api/docs). It lists every route with its permission and session type, and the
request body and query schema taken from the Zod schema the handler validates with. Sign in with
`POST /auth/login` (or `POST /platform/auth/login`), paste the `accessToken` under **Authorize**, then use
**Try it out**.

- The document is `apps/api/openapi.json`, generated from the code by `pnpm --filter @godevsflow/api docs:openapi`.
  Regenerate it after changing routes; CI runs `docs:openapi --check` and fails when it is stale.
- On by default outside production. Production serves it only with `API_DOCS=true`, so the route map is not
  published by accident; `API_DOCS=false` turns it off anywhere.
- A route whose handler loads a record before validating is listed without a body schema (about 80 of 376
  POST/PUT/PATCH; most of them, such as approve or cancel actions, take no body).
- Responses are not described field by field; see the module docs or call the route.

## Standards
- Base path `/api/v1`. JSON only. `camelCase` fields.
- Success: resource or `{ items, page, pageSize, total }` for lists. Pagination via `?page=&limit=` (default 50, max 100), server-side filters, `?q=` search.
- Errors: `{ "error": { "code": "VALIDATION_FAILED", "message": "...", "details": {...}, "requestId": "..." } }`.
  Codes: `UNAUTHENTICATED 401`, `FORBIDDEN 403`, `MODULE_INACTIVE 403`, `SUBSCRIPTION_INACTIVE 402`, `NOT_FOUND 404`, `CONFLICT 409`, `VALIDATION_FAILED 422`, `RATE_LIMITED 429`, `INTERNAL 500`.
- Cross-tenant resource ids return `404`, never `403` (no existence oracle).
- Money fields end in `Minor` and are integers; clients never send totals — servers compute them.
- `Idempotency-Key` is accepted by sales, returns, goods receipts, expenses, customer receipts, stock adjustments, stock transfers and leave requests, among others. Repeating a key returns the first record. Send a new key when the details change.
- Every route declares auth audience + permission; unannotated routes fail a startup assertion.

## Inventory — Phase 1 (implemented)

### Tenant auth
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | public | Register organisation + owner, default branch, warehouse, roles, trial subscription |
| POST | `/auth/login` | public | Email + password (+ org slug when the email exists in several orgs) |
| POST | `/auth/refresh` | cookie (native app: `refreshToken` in the body with `x-gdf-client: mobile`) | Rotate refresh token |
| POST | `/auth/logout` | cookie | Revoke session |
| GET | `/auth/me` | tenant | User, org, permissions, active modules, navigation |

### Organisation administration
| Method | Path | Permission |
|---|---|---|
| GET/PATCH | `/organization` | `core.organization.view` / `core.organization.configure` |
| GET/POST | `/branches` | `core.branch.view` / `core.branch.create` |
| PATCH | `/branches/:id` | `core.branch.edit` |
| GET/POST | `/warehouses` | `core.warehouse.view` / `core.warehouse.create` |
| PATCH | `/warehouses/:id` | `core.warehouse.edit` |
| GET/POST | `/users` | `core.user.view` / `core.user.create` |
| PATCH | `/users/:id` | `core.user.edit` |
| GET/POST | `/roles` | `core.role.view` / `core.role.manage` |
| PATCH/DELETE | `/roles/:id` | `core.role.manage` |
| GET | `/permissions/catalog` | `core.role.view` |
| GET | `/modules` | `core.module.view` |
| POST | `/modules/:moduleId/activate` | `core.module.configure` |
| POST | `/modules/:moduleId/deactivate` | `core.module.configure` |
| GET | `/subscription` | `core.subscription.view` |
| GET | `/audit-logs` | `core.audit.view` |

### Platform (TeamGoDevs)
| Method | Path | Platform role |
|---|---|---|
| POST | `/platform/auth/login`, `/refresh`, `/logout`; GET `/platform/auth/me` | — |
| GET | `/platform/overview` | any |
| GET | `/platform/tenants` | any |
| GET | `/platform/tenants/:id` | any (metadata only, no business records) |
| POST | `/platform/tenants/:id/suspend`, `/reactivate` | super_admin, operator |
| PUT | `/platform/tenants/:id/subscription` | super_admin, operator |
| POST | `/platform/tenants/:id/modules/:moduleId` (grant) / DELETE (revoke) | super_admin, operator |
| GET/POST | `/platform/plans`; PATCH `/platform/plans/:id` | super_admin |
| GET | `/platform/modules`; PATCH `/platform/modules/:moduleId` | super_admin |
| GET | `/platform/audit-logs` | super_admin |

## Full inventory

Every route that exists today — 630 across 30 modules, with the permission each one requires — is listed in
[API Endpoint Inventory](19-api-endpoint-inventory.md), generated from the route files with
`node scripts/gen-api-doc.mjs`. Regenerate it whenever routes change.
