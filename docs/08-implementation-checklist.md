# Implementation Checklist

Status is updated at the end of every phase. ✅ done and tested · 🟡 partial (see note) · ◻ not started · ⛔ blocked.
"Done" means implemented **and** covered by an automated test that was actually run (see the QA report for the run).

## Phase 0 — Discovery and architecture ✅
| Item | Status | Where |
|---|---|---|
| Repository and runtime inspection | ✅ | docs/01 §Environment |
| Requirements → architecture (modular monolith, tenancy, auth, RBAC, money) | ✅ | docs/01 |
| Database design | ✅ | docs/02 |
| API standards and inventory | ✅ | docs/03 |
| Module dependency map and screen inventory | ✅ | docs/04 |
| Design system | ✅ | docs/06 |
| Testing strategy | ✅ | docs/07 |
| Risks and external dependencies | ✅ | docs/09 |

## Phase 1 — Platform foundation ✅
| Item | Status | Evidence |
|---|---|---|
| pnpm monorepo, strict TypeScript, shared package | ✅ | `pnpm -r typecheck` |
| Organisation registration (transactional: org, branch, warehouse, roles, owner, trial) | ✅ | auth.test, e2e "registration creates a working organisation" |
| Auth: Argon2id, 15-min JWT, rotating refresh with reuse detection, lockout, CSRF header | ✅ | auth.test (12) |
| Session management (logout, disable user, suspend tenant revoke sessions) | ✅ | auth.test, platform.test |
| Tenant isolation (ALS context + Mongoose plugin on queries, aggregates, saves, insertMany; bulkWrite blocked) | ✅ | tenancy.test (9) |
| RBAC engine: module · resource · action, branch scope, anti-escalation, locked owner | ✅ | rbac.test (10), e2e role matrix |
| 10 predefined roles + custom roles | ✅ | rbac.test, docs/05 |
| Super Admin console: overview, tenants, suspend/reactivate, subscriptions, entitlements, plans, module catalogue, audit | ✅ | platform.test (8), platform e2e (5) |
| Customer admin: organisation, branches, warehouses, users, roles, modules, audit | ✅ | tenant e2e (11) |
| Module registry with lifecycle, dependencies, entitlement enforcement | ✅ | modules.test (6) |
| Subscription foundation: plans, trials, grace, lapse, plan limits | ✅ | modules.test, rbac.test |
| Audit logs (tenant append-only, platform separate) | ✅ | auth.test, e2e settings + audit |
| Seed data (6 orgs, production-guarded reset) | ✅ | `pnpm db:seed:reset` |
| Security headers, rate limits, request ids, redacted logs | ✅ | smoke check; rate limit observed in E2E |
| Dockerfiles, compose, Nginx, CI | 🟡 | Written; **not executed** — Docker is not installed on the build machine and CI has not run yet |
| Exceptional, time-limited support access visible to the customer | ◻ | Planned with support tickets (Phase 5) |
| Redis-backed rate limit store, BullMQ | ◻ | Needed with background jobs (Phase 6); in-memory limiter is single-instance only |

## Phase 2 — Universal business foundation ◻
Product catalogue · customers · suppliers · inventory ledger (stock movements, balances, batches, serials) ·
POS billing · invoice engine (backend tax, numbering, snapshots) · invoice/print designer and printer profiles ·
purchasing (PO, GRN, bills, returns) · payments (cash/UPI/card adapters; Razorpay adapter ⛔ see below).

## Phase 3 — Accounting and people ◻
Chart of accounts · journals and posting rules · ledgers · trial balance · P&L · balance sheet · cash flow ·
bank reconciliation · periods and closing · HRM (employees, attendance, leave) · payroll with configurable statutory components.

## Phase 4 — Industry packs ◻
Restaurant (floor, KOT/KDS via Socket.IO, recipes) · retail/boutique · supermarket · wholesale · pharmacy · electronics ·
manufacturing · hotel · clinics · salon · automobile · construction · education · logistics · real estate · services ·
agriculture · e-commerce. Each requires its own acceptance tests before it can be published in the catalogue.

## Phase 5 — Customisation and marketplace ◻
Form, workflow, dashboard and navigation builders (validated, versioned, audited; no customer code execution) ·
module marketplace · pricing engine · subscription lifecycle (upgrade/downgrade/renewal/invoices) · dedicated deployment tooling · support access.

## Phase 6 — Integrations and reporting ◻
Razorpay (⛔ needs test-mode keys) · WhatsApp adapter (⛔ needs a provider account) · email (SMTP) · ESC/POS connector ·
barcode · reporting engine with background jobs and exports.

## Phase 7 — QA and production readiness ◻
Load tests · security review and dependency scanning in CI · backup/restore drill · visual QA of every screen · final QA report.

## Blocked items
| Item | Needed | Next step |
|---|---|---|
| Razorpay test-mode verification | Razorpay test key id/secret + webhook secret | Product owner creates a test account; set `RAZORPAY_*` in a local `.env` |
| Docker image / compose verification | Docker runtime | Run `docker compose up --build` on a machine with Docker, or let CI build the images |
| WhatsApp notifications | Business API provider account | Choose provider (Meta Cloud API or a BSP) |
