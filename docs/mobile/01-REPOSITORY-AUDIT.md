# 01 · Repository audit

Audited 23 December 2026 on branch `main` (last commit `3138154`, plus the uncommitted "Flat" web redesign). Everything below was read from source; file paths are given so it can be checked.

## 1. Existing architecture

| Area | What is there |
|---|---|
| Workspace | pnpm 10.12 monorepo, Node 22: `apps/web`, `apps/api`, `packages/shared` |
| Web | React 19, Vite, Tailwind v4, TanStack Query, Zustand, react-hook-form, lucide icons |
| API | Express 5, TypeScript, Prisma 7, about 640 routes under `/api/v1` (`apps/api/src/app.ts`), plus an OpenAPI file generated from the code (`apps/api/openapi.json`) |
| Database | PostgreSQL 17 with row-level security. The API connects as a restricted role |
| Background work | BullMQ when `REDIS_URL` is set, in-process otherwise |
| Realtime | Socket.IO at `/api/v1/realtime`: a personal room for notifications, branch rooms for kitchen and floor |
| Files | Local disk or S3, downloaded through signed links that last 5 minutes |
| CI | `.github/workflows/ci.yml`: typecheck, lint, OpenAPI drift check, tests, build, audit, Playwright |

There was no mobile code, and no mention of a mobile app in the docs.

## 2. Reusable as is

- `@godevsflow/shared`: permission evaluation, module catalogue, money formatting on integer paise, Zod schemas. It is plain TypeScript with only Zod as a dependency, so the app can import it.
- The API's session payload (`/auth/me`, login, refresh) already contains the user, organisation, grants, active modules, branches and permitted navigation.

React DOM components cannot be reused in React Native.

## 3. Authentication

Source: `core/auth.routes.ts`, `lib/auth-tokens.ts`, `middleware/auth.ts`, `middleware/security.ts`.

- Access token: JWT, 15 minutes, checked against the live session on every request.
- Refresh token: random 256-bit value, stored hashed, rotated on each use, 14 days. Reusing an old one revokes the whole token family.
- Five wrong passwords lock an account for 15 minutes. Credential routes allow 30 attempts per IP in 15 minutes.
- The refresh token was sent **only** as an `HttpOnly; SameSite=Strict` cookie, and `/auth/refresh` and `/auth/logout` rejected any client other than `x-gdf-client: web`. A native app could not keep a session in secure storage.

## 4. Tenancy and roles

- The organisation comes only from the verified token, never from request input. Row-level security is a second barrier in the database.
- Login is per organisation. When one email and password match several organisations, login answers `409 CONFLICT` with the list, and the client repeats it with `organizationSlug`. There is no "switch organisation" call: switching means signing in to the other one.
- Permissions are `module.resource.action`. A denied call answers `FORBIDDEN`, `MODULE_INACTIVE`, `SUBSCRIPTION_INACTIVE` or `TENANT_SUSPENDED`.
- Users have access to all branches or a list. Most lists take `?branchId=`, which can only narrow what the user may see.

## 5. API conventions

- Errors: `{ error: { code, message, details, requestId } }`. Field errors are in `details.fields`.
- Money is integer paise (`…Minor`), quantities are thousandths (`…Milli`), rates are hundredths of a percent.
- Lists: `?page=&limit=&q=` return `{ items, total, page, limit }`. A few lists have a fixed cap instead (leave 300, claims 300).
- `Idempotency-Key` is honoured on sales, returns and goods receipts, among others. Repeating a key returns the original document. It was not read by expenses, customer receipts, stock adjustments, stock transfers or leave requests; this was added on 23 December 2026.

## 6. API capability matrix

| Feature | Existing API | Status | Mobile requirement |
|---|---|---|---|
| Login | `POST /auth/login` | Existing | Required |
| Refresh token | `POST /auth/refresh` | Cookie only; extended for mobile | Required |
| Logout | `POST /auth/logout` | Cookie only; extended for mobile | Required |
| Forgot / reset password | none | **Missing** | Required |
| OTP | none | **Missing** | If supported |
| Session list, revoke one device | none | **Missing** | Per backend |
| Organization selection | `409` list from login | Existing | Required |
| Branch selection | `branches` in the session | Existing | Required |
| Dashboard | `GET /dashboard` | Existing, needs `pos.sale.view`; no date filter | Required |
| Sales | `/sales`, `/sales/:id`, `/return`, `/void` | Existing | Required |
| Price a bill before saving | `quoteSale()` had no POS route | **Missing**; route added | Required |
| Inventory | `/products`, `/products/lookup`, `/stock*` | Existing | Required |
| Purchasing | `/purchase-orders`, `/purchases`, `/suppliers` | Existing | Required |
| Accounting | `/expenses`, `/accounts`, `/financials/*` | Existing; no expense approval step | Required |
| Customers | `/customers`, `/customers/:id/receipts` | Existing; no follow-up tasks | Required |
| HRM | `/employees`, `/attendance`, `/leave`, `/holidays`, `/reimbursements` | Existing for HR staff | Required |
| Employee self-service | `/reimbursements/me` only | **Mostly missing**: no own leave, payslip, attendance or check-in | Required |
| Approvals | `/approvals` (workflow engine) | Existing | Required |
| Notifications | `/notifications` and Socket.IO | Existing in-app | Required |
| Push notifications | none (channels are in-app, email, WhatsApp) | **Missing** | Required |
| Reports | `/reports/*` | Existing | Required |
| Invoice PDF | `GET /print/sales/:id` returns data, not a PDF | Partial | Required |
| Documents | `/documents`, signed links | Existing | Required |

## 7. Integration risks

1. **Lost refresh reply.** If the network drops after the server rotates a token but before the phone receives the new one, the next refresh looks like theft and the user must sign in again. Phones meet this more often than desktops. A short grace period would fix it but weakens theft detection, so it needs a decision (see 13-KNOWN-ISSUES).
2. **Requests without an idempotency key.** Expenses, customer receipts, adjustments, transfers and leave requests could not be retried safely after a timeout. Resolved on 23 December 2026 for these five. Other writes still have no key, so the app must never resend them automatically.
3. **Notification links are web paths** such as `/app/approvals`. The app has to translate them.

## 8. Security observations

These predate the mobile work and were not changed.

- `GET /leave` returns requests and balances for the whole organisation, with no branch limit, to anyone with `hrm.leave.view`.
- `GET /dashboard` limits sales by branch, but receivables, payables and low stock are organisation-wide.
- `GET /payroll/payslips/:id` needs `payroll.payslip.view`, which opens everyone's payslips. It must not be granted to employees as a way to show them their own.

## 9. Existing tests

About 40 API test files run against real PostgreSQL, including auth, RBAC and tenancy, plus shared unit tests and Playwright for the web.

## 10. Recommended approach

Add `apps/mobile` to the workspace, reuse `@godevsflow/shared`, and make only additive API changes. Leave password reset, push and employee self-service for separate, reviewed backend work.
