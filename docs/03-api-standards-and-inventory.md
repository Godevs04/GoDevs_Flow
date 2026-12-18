# API Standards and Inventory

## Standards
- Base path `/api/v1`. JSON only. `camelCase` fields.
- Success: resource or `{ items, page, pageSize, total }` for lists. Pagination via `?page=&pageSize=` (max 100), server-side filters, `?q=` search.
- Errors: `{ "error": { "code": "VALIDATION_FAILED", "message": "...", "details": {...}, "requestId": "..." } }`.
  Codes: `UNAUTHENTICATED 401`, `FORBIDDEN 403`, `MODULE_INACTIVE 403`, `SUBSCRIPTION_INACTIVE 402`, `NOT_FOUND 404`, `CONFLICT 409`, `VALIDATION_FAILED 422`, `RATE_LIMITED 429`, `INTERNAL 500`.
- Cross-tenant resource ids return `404`, never `403` (no existence oracle).
- Money fields end in `Minor` and are integers; clients never send totals — servers compute them.
- Financial POSTs accept `Idempotency-Key`.
- Every route declares auth audience + permission; unannotated routes fail a startup assertion.

## Inventory — Phase 1 (implemented)

### Tenant auth
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | public | Register organisation + owner, default branch, warehouse, roles, trial subscription |
| POST | `/auth/login` | public | Email + password (+ org slug when the email exists in several orgs) |
| POST | `/auth/refresh` | cookie | Rotate refresh token |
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

## Inventory — later phases (designed)
Catalogue (`/products`, `/variants`, `/categories`, `/brands`), `/customers`, `/suppliers`, `/pos/sessions`, `/invoices` (+`/void`, `/credit-notes`), `/payments`, `/refunds`, `/stock/balances`, `/stock/movements`, `/stock/adjustments`, `/stock/transfers`, `/purchase-orders`, `/goods-receipts`, `/purchase-invoices`, `/accounts`, `/journal-entries` (+`/reverse`), `/reports/{trial-balance,profit-loss,balance-sheet,...}`, `/employees`, `/attendance`, `/leave-requests`, `/payroll-runs`, `/templates`, `/printer-profiles`, `/render/:docType/:id`, `/payments/razorpay/{order,webhook}`, `/restaurant/{tables,orders,kot}` + Socket.IO `kds` namespace, and industry-pack routes under `/<module>/…`.
