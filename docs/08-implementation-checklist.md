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
| Tenant isolation (ALS context + Prisma `tenantGuard` extension on every query and write; PostgreSQL row-level security underneath) | ✅ | tenancy.test, database.test (see "Data layer: PostgreSQL" below) |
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
| Redis-backed rate limit store, BullMQ | ✅ | Used when `REDIS_URL` is set; in-memory and in-process otherwise (jobs.test) |

## Phase 2 — Universal business foundation ✅
Tested by `apps/api/test/{billing,operations,tenancy,rbac,quotations,dispatch,patch}.test.ts` and `tests/e2e/daily-operations.spec.ts` (see `docs/16-qa-report-phase-2-4.md` and `docs/17-qa-report-phase-5-7.md`).

| Item | Status | Note |
|---|---|---|
| Product catalogue: categories, brands, variants by any attribute, barcodes, price tiers, offers, HSN/GST, cess | ✅ | |
| Customers: GSTIN/state, price tier, credit limit, loyalty, measurements, statement | ✅ | |
| Suppliers with balances and statements | ✅ | |
| Stock ledger: movements, balances, batches (FEFO, expired refused), serials/IMEI, weighed items | ✅ | Every change writes a movement; atomic, negative-stock policy |
| Adjustments, two-step transfers, stock counts | ✅ | Serial items cannot be adjusted/transferred individually yet 🟡 |
| POS: scan/search, held bills, split payments, credit within limit, idempotent save, shift cash-up | ✅ | |
| Invoice engine: server-side GST (CGST+SGST/IGST by place of supply), round-off, numbering under concurrency, returns, credit notes, voids | ✅ | Prefix pattern fixed (`INV/<branch>/<FY>/<n>`) 🟡 |
| Invoice/print designer: 58/80 mm, A4/A5/custom, printer profiles, versioned templates snapshotted on documents, ESC/POS bytes | ✅ | Columns not reorderable; non-sales docs preview with sales sample 🟡 |
| Purchasing: PO with approval, partial GRN with batches/serials, supplier bills and payments, purchase returns | ✅ | |
| Payments: cash, UPI, card, bank, credit note | ✅ | Razorpay ⛔ |
| Quotations: revisions, send/accept/decline, expiry, convert to GST invoice (idempotent), A4 print | ✅ | quotations.test |
| Delivery challans / dispatch: split loads, e-way bill rule above a configurable value, transport, delivery proof, cancel, print | ✅ | dispatch.test. No separate sales-order document: quotation → invoice → challans |
| Partial edits keep fields the client did not send (14 PATCH endpoints) | ✅ | patch.test (fails without the fix) |

## Phase 3 — Accounting and people ✅
| Item | Status | Note |
|---|---|---|
| Chart of accounts, automatic balanced postings from every document, manual journals, reversals | ✅ | |
| Ledgers, trial balance, P&L, balance sheet, cash flow, GST summary | ✅ | Statement CSV built on the server as a background export (jobs.test) |
| Expenses with input GST | ✅ | |
| Bank reconciliation (CSV import with duplicate detection, auto-match, book bank-only items, reconciliation statement) | ✅ | books.test |
| Books lock, year-end close to retained earnings, reopen with reversal | ✅ | books.test |
| Fixed assets: SLM/WDV in integer paise, monthly depreciation with catch-up, disposal gain/loss | ✅ | books.test |
| Employees (sensitive fields permission-gated), attendance, leave with approval | ✅ | File attachments via document management ✅ (documents.test) |
| Payroll: CTC proration, LOP, configurable PF/ESI/PT/TDS, advances, approval → ledger, payslips | ✅ | |
| Reimbursements (via payroll or direct, bill attached), performance reviews (self → reviewer → HR), exit and full-and-final settlement (configurable policy) | ✅ | hr-completeness.test |

## Phase 4 — Industry packs ✅
All 18 packs in the catalogue are implemented, tested and publishable, each with a seeded demo business (18 organisations in `pnpm db:seed:reset`). The API test for the publish gate now marks a pack as unbuilt for the duration of the check.

| Pack | Daily workflow covered | Status |
|---|---|---|
| Restaurant | Floor, tables, reservations, takeaway/delivery tokens, KOT per station, live KDS (Socket.IO), move/merge, split bill, recipe deduction, food cost | ✅ (API + E2E) — recipe wastage % and usage variance ✅ (recipe-wastage.test) |
| Boutique | Variants, alterations/stitching with measurements, deliver & bill (GST invoice) | ✅ — advances are receipts, applied at delivery (job-advances.test) |
| Supermarket | Batches/expiry, weighed items, DC → store transfers, counts, reorder | ✅ |
| Wholesale | Price tiers, credit limits, outstanding, receipts, quotations, delivery challans with e-way bill rule | ✅ |
| Pharmacy | FEFO, expired refused, Schedule H/H1/X prescription capture, expiry list, write-off | ✅ — per-item / category non-returnable flag (numbering.test) |
| Electronics/services | Job cards, warranty from serial, parts + labour invoice, appointments | ✅ — advances are receipts; job card / estimate / token prints |
| Manufacturing | BOM with scrap/operations, work orders, issue, output with rejects, WIP costing | ✅ |
| Hotel | Room types/tariffs, reservations, room chart, check-in/out, folio charges, housekeeping, night audit (manual or scheduled), GST by tariff slab (setting), check-out discount, registration card print, occupancy from nightly room counts | ✅ (hotel.test, jobs.test) |
| Clinic | Patients with MRN, doctor schedules, slot booking, walk-in tokens, queue, consultation records (separate permission, audited), billing | ✅ (healthcare.test) — not a certified EMR |
| Salon & spa | Stylist calendar (no double booking), service menu, packages and memberships, client history, commissions | ✅ (salon.test) |
| Automobile workshop | Vehicle register, job cards with estimate approval, parts + labour invoice, service reminders by date or projected km, parts reserved against open jobs, cancel from any stage, prints | ✅ (automobile.test, job-advances.test) |
| Construction | Sites, material requests → transfer/PO, site stock and consumption, labour register, daily progress, contractor work orders (revise/close) with RA bills, retention, 194C TDS and GSTIN-based input credit; reversals; material-request tracking | ✅ (projects.test, pack-gaps.test) |
| Projects & tasks | Projects, kanban tasks, milestones, timesheets costed per person, budget vs actual, milestone billing | ✅ (projects.test) |
| Agriculture | Plots, crop cycles, input application from farm stock, farm expenses, graded harvests, produce sales and procurement, crop P&L (returns, unsold stock at cost), harvest/input reversals | ✅ (projects.test, pack-gaps.test) |
| Education | Admissions, batches, attendance register, fee plans and instalments, fee counter (tax invoice), dues ageing, attendance lock window, refunds, batch transfer | ✅ (education.test, pack-gaps.test) |
| Logistics | LR booking, trips and dispatch board, POD, freight billing (single/consolidated), fleet, dispatch refused on expired documents/overload (override with reason), bata at trip close, LR print | ✅ (logistics.test) |
| Real estate | Projects/blocks/units with holds, lead pipeline, bookings, demand notes by milestone, collections, commissions earned on collection and paid with 194H TDS, late-payment interest demands | ✅ (realestate.test, pack-gaps.test) — channel-partner screen ◻ |
| E-commerce | Public storefront, cart/checkout with server-priced coupons, orders board, stock held from checkout (expiring sweep), atomic per-customer coupons, receipts/refunds in the books, serial items, invoice at shipping, COD/online (UTR), RTO and returns | ✅ (ecommerce.test, ecommerce-holds.test) — Razorpay ⛔ |

## Phase 5 — Customisation and marketplace ✅
| SaaS item | Status | Evidence / notes |
|---|---|---|
| Subscription invoices (GST 18 %, SAC 998315, CGST+SGST/IGST), renewals on the scheduler, past due → grace → suspension → reactivation, plan change with proration in paise | ✅ | saas-billing.test — full payment only |
| Marketplace checkout with dependencies, bank/UPI reference confirmed by TeamGoDevs, entitlements activated on payment | ✅ | Razorpay adapter refuses until configured ⛔ |
| Public homepage at `/`: brand, product families, industry picker, live plans and add-on prices (`GET /public/catalog`, published and on-sale only), sign-up with the chosen plan (`planCode`), in-app "Recommended for your business" leading to the order | ✅ | public.test; no fabricated statistics or testimonials |
| UI redesign "Workspace" after the product owner's reference: light tokens, kit, shell (sidebar, breadcrumbs), Home, POS, platform console, and every industry screen; soft timeline bars; brand-kit logo, favicon and app icons | ✅ | docs/06 rev 4; lint 0, typecheck, E2E 21/21; 139 user-guide screenshots recaptured |
| Time-limited, owner-granted, audited support access (read-only, 9 record types) | ✅ | saas-billing.test |
| Dedicated deployment and release registry (no credentials stored) | ✅ | |

Plans, module catalogue with draft/publish gate, per-tenant module switches and plan limits exist from Phase 1.

| No-code customisation (configuration only, never customer code) | Status | Evidence / notes |
|---|---|---|
| Custom fields on customer, supplier, product, employee, sales invoice (6 types, required, min/max, length, preset or ReDoS-checked regex, help text), validated on the API, shown in forms/detail views and on printed bills | ✅ | customization.test, shared customization.test |
| Form builder with conditional fields, submissions, CSV export (formula-injection guarded) | ✅ | No file-upload field type yet |
| Document management: folders (counts filtered by access), attachments on invoice/product/customer screens, versions, signed 5-minute download links, soft delete | ✅ | documents.test; local disk or S3 (delivery.test) |
| Workflows: fixed trigger catalogue → structured conditions → approval (blocks PO approve/receive), notify, assign, escalation (scheduled job) + approvals inbox; triggers fire once from every module after commit | ✅ | hooks.test; leave approval applied when the approver may approve leave |
| Dashboard per user / per role default / org default, widget catalogue on real report endpoints, drag-and-drop + keyboard reorder | ✅ | |
| Navigation hide/reorder (cannot grant access; admin pages unhideable) | ✅ | |
| Notification rules (in-app, email over SMTP, WhatsApp Cloud API templates; queued with retries; recorded as skipped when not configured), bell with delivery state | ✅ | delivery.test (local SMTP server, mocked WhatsApp) — real accounts ⛔ |
| Every configuration Zod-validated, versioned with history + rollback, audited | ✅ | |

## Phase 6 — Integrations and reporting 🟡
| Item | Status |
|---|---|
| Sales/stock/GST reports with CSV export (formula-injection safe) | ✅ |
| Barcode labels and scanning, weighed-item label parsing | ✅ |
| ESC/POS byte rendering (58/80 mm) | ✅ — local print connector ◻ |
| Razorpay | ⛔ test keys |
| WhatsApp / email | ✅ adapters tested locally — ⛔ provider account / SMTP credentials |
| Background jobs (BullMQ on Redis, in-process fallback) for exports and schedules; Redis rate limits; /health | ✅ (jobs.test; BullMQ path run against a local Redis) |
| Bill numbering patterns per series/branch | ✅ (numbering.test) |

## Phase 7 — QA and production readiness 🟡
| Item | Status |
|---|---|
| Unit + integration tests (shared 62, API 243 in 37 files incl. the Redis-only BullMQ test, which CI now runs against a Redis service) | ✅ run 22 Dec 2026 on PostgreSQL |
| Browser E2E (20 tests incl. daily operations) | ✅ 20/20 run 20 Dec 2026 against the 18-business seed (one flaky failure on an earlier run, see QA report 18) |
| Visual QA of every screen (135 screenshots across 18 businesses + platform; defects fixed) | ✅ 20 Dec 2026 |
| User guide (MD + PDF, 23 chapters) and engineering pack (MD + PDF) | ✅ |
| Load test (25 concurrent tills, gap-free numbering, no oversell, idempotency race) | ✅ re-measured on PostgreSQL, see [doc 21](21-qa-report-postgresql.md) |
| Backup / restore drill with checksum verification | ✅ measured |
| Lint (ESLint, type-aware) | ✅ 0 problems, enforced in CI |
| Dependency scan (`pnpm audit --prod`) | ✅ clean (20 Dec 2026) |
| Docker run | ⛔ no Docker on this machine |

## Data layer: PostgreSQL
The data layer moved from MongoDB/Mongoose to PostgreSQL 17 + Prisma 7 (owner decision, 2026-12-22). Design:
[doc 20](20-postgresql-data-layer.md); schema map: [doc 02](02-database-schema.md). The recorded test run is in
[doc 21](21-qa-report-postgresql.md).

| Item | Status | Where |
|---|---|---|
| Relational schema: 249 tables, UUIDv7 keys, `timestamptz(3)`, BIGINT paise, tenant-composite foreign keys | ✅ | `apps/api/prisma/schema/*.prisma` |
| CHECK constraints, partial unique indexes, deferred journal-balance trigger, SaaS invoice immutability trigger | ✅ | `apps/api/prisma/constraints/*.sql`, applied by `scripts/apply-rls.mjs` |
| Row-level security on every tenant table, restricted app role, append-only REVOKEs | ✅ | `apps/api/prisma/rls.sql` |
| Code-level tenant guard, `withoutTenant(reason)` bypass, `inTransaction` with retries and post-commit callbacks | ✅ | `src/db/client.ts`, `src/lib/tenant-context.ts` |
| Test harness: per-run template database, per-file copy, app role with RLS in force | ✅ | `test/global-setup.ts`, `test/helpers.ts` |
| Database tests: foreign keys (incl. cross-tenant), RLS via raw SQL, rollback, deferred balance trigger, concurrent numbering / oversell / idempotency / credit limit / purchase receipts, stock and ledger reconciliation, index use, migration drift | ✅ | `test/database.test.ts` (13 tests) |
| Backup → restore → verify drill (row counts and checksums per table, taken in the dump's snapshot) | ✅ | `scripts/db-backup.mjs`, `test/database.test.ts` (fails in CI if the client tools are missing; CI installs PostgreSQL 17 tools) |
| CI on PostgreSQL 17 (service container, app role, migration drift check) | ✅ | `.github/workflows/ci.yml` |
| Baseline migration in `prisma/migrations` | ✅ | `20261222000000_baseline`; replays to the schema with no drift (tested) |
| MongoDB removed (Mongoose dependency, `src/db.ts`, `src/models/*`, `lib/tenant-plugin.ts`, remaining `_id` / Mongoose uses in tests) | ✅ | No Mongo code, dependency or test left |
| Demo seed (18 businesses) verified on PostgreSQL | ✅ | 18 organisations in 328 s, no negative stock; E2E 20/20 and 135 screens on it |

## Blocked items
| Item | Needed | Next step |
|---|---|---|
| Razorpay test-mode verification | Razorpay test key id/secret + webhook secret | Product owner creates a test account; set `RAZORPAY_*` in a local `.env` |
| Docker image / compose verification | Docker runtime | Run `docker compose up --build` on a machine with Docker, or let CI build the images |
| WhatsApp notifications | Meta Cloud API token, phone number id, approved template `gdf_notification` | Set `WHATSAPP_*` (see docs/10-deployment.md) |
| Email delivery | SMTP host and credentials | Set `SMTP_*` |
