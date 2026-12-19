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

## Phase 2 — Universal business foundation 🟡
Tested by `apps/api/test/{billing,operations,tenancy,rbac}.test.ts` and `tests/e2e/daily-operations.spec.ts` (see `docs/16-qa-report-phase-2-4.md`).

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
| Quotations / sales orders / delivery challans | ◻ | Model stub only |

## Phase 3 — Accounting and people 🟡
| Item | Status | Note |
|---|---|---|
| Chart of accounts, automatic balanced postings from every document, manual journals, reversals | ✅ | |
| Ledgers, trial balance, P&L, balance sheet, cash flow, GST summary | ✅ | Statement CSV is built in the browser |
| Expenses with input GST | ✅ | |
| Bank reconciliation, financial periods and closing entries, fixed assets/depreciation | ◻ | |
| Employees (sensitive fields permission-gated), attendance, leave with approval | ✅ | Document uploads ◻ |
| Payroll: CTC proration, LOP, configurable PF/ESI/PT/TDS, advances, approval → ledger, payslips | ✅ | |
| Reimbursements, performance reviews, exit settlement | ◻ | |

## Phase 4 — Industry packs 🟡
Released (implemented, tested, publishable): **restaurant, retail/boutique, supermarket, wholesale, pharmacy, electronics, manufacturing, services**.
Kept in draft and invisible to customers: hotel, clinics, salon, automobile, construction, education, logistics, real estate, agriculture, e-commerce.

| Pack | Daily workflow covered | Status |
|---|---|---|
| Restaurant | Floor, tables, reservations, takeaway/delivery tokens, KOT per station, live KDS (Socket.IO), move/merge, split bill, recipe deduction, food cost | ✅ (API + E2E) — recipe wastage % ◻ |
| Boutique | Variants, alterations/stitching with measurements, deliver & bill (GST invoice) | ✅ — advance not posted as receipt 🟡 |
| Supermarket | Batches/expiry, weighed items, DC → store transfers, counts, reorder | ✅ |
| Wholesale | Price tiers, credit limits, outstanding, receipts | ✅ — challans/dispatch ◻ |
| Pharmacy | FEFO, expired refused, Schedule H/H1/X prescription capture, expiry list, write-off | ✅ — per-item non-returnable flag ◻ |
| Electronics/services | Job cards, warranty from serial, parts + labour invoice, appointments | ✅ — advance not posted as receipt 🟡 |
| Manufacturing | BOM with scrap/operations, work orders, issue, output with rejects, WIP costing | ✅ |

## Phase 5 — Customisation and marketplace 🟡
Marketplace checkout · subscription invoices/renewal · dedicated deployment tooling · support access.
Plans, module catalogue with draft/publish gate, per-tenant module switches and plan limits exist from Phase 1.

| No-code customisation (configuration only, never customer code) | Status | Evidence / notes |
|---|---|---|
| Custom fields on customer, supplier, product, employee, sales invoice (6 types, required, min/max, length, preset or ReDoS-checked regex, help text), validated on the API, shown in forms/detail views and on printed bills | ✅ | customization.test, shared customization.test |
| Form builder with conditional fields, submissions, CSV export (formula-injection guarded) | ✅ | No file-upload fields: there is no document storage yet |
| Workflows: fixed trigger catalogue → structured conditions → approval (blocks PO approve/receive), notify, assign, escalation (in-process 5-min worker) + approvals inbox | ✅ | Leave approval is a gate on the existing leave decision |
| Dashboard per user / per role default / org default, widget catalogue on real report endpoints, drag-and-drop + keyboard reorder | ✅ | |
| Navigation hide/reorder (cannot grant access; admin pages unhideable) | ✅ | |
| Notification rules (in-app; email adapter logs without SMTP; WhatsApp blocked), bell with unread count over socket.io | ✅ | No SMTP transport yet |
| Every configuration Zod-validated, versioned with history + rollback, audited | ✅ | |

## Phase 6 — Integrations and reporting 🟡
| Item | Status |
|---|---|
| Sales/stock/GST reports with CSV export (formula-injection safe) | ✅ |
| Barcode labels and scanning, weighed-item label parsing | ✅ |
| ESC/POS byte rendering (58/80 mm) | ✅ — local print connector ◻ |
| Razorpay | ⛔ test keys |
| WhatsApp / email | ⛔ provider account / ◻ SMTP |
| Background jobs (BullMQ/Redis) for heavy reports | ◻ |

## Phase 7 — QA and production readiness 🟡
| Item | Status |
|---|---|
| Unit + integration tests (shared 40, API 65) | ✅ run 19 Dec 2026 |
| Browser E2E (20 tests incl. daily operations) | ✅ run 19 Dec 2026 |
| Visual QA of every screen (62 screenshots inspected; defects fixed) | ✅ |
| User guide (MD + PDF, 62 pages) and engineering pack (MD + PDF) | ✅ |
| Load testing, dependency scanning in CI, backup/restore drill, Docker run | ◻ |

## Blocked items
| Item | Needed | Next step |
|---|---|---|
| Razorpay test-mode verification | Razorpay test key id/secret + webhook secret | Product owner creates a test account; set `RAZORPAY_*` in a local `.env` |
| Docker image / compose verification | Docker runtime | Run `docker compose up --build` on a machine with Docker, or let CI build the images |
| WhatsApp notifications | Business API provider account | Choose provider (Meta Cloud API or a BSP) |
