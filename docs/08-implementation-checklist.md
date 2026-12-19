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

## Phase 3 — Accounting and people 🟡
| Item | Status | Note |
|---|---|---|
| Chart of accounts, automatic balanced postings from every document, manual journals, reversals | ✅ | |
| Ledgers, trial balance, P&L, balance sheet, cash flow, GST summary | ✅ | Statement CSV is built in the browser |
| Expenses with input GST | ✅ | |
| Bank reconciliation (CSV import with duplicate detection, auto-match, book bank-only items, reconciliation statement) | ✅ | books.test |
| Books lock, year-end close to retained earnings, reopen with reversal | ✅ | books.test |
| Fixed assets: SLM/WDV in integer paise, monthly depreciation with catch-up, disposal gain/loss | ✅ | books.test |
| Employees (sensitive fields permission-gated), attendance, leave with approval | ✅ | File attachments via document management ✅ (documents.test) |
| Payroll: CTC proration, LOP, configurable PF/ESI/PT/TDS, advances, approval → ledger, payslips | ✅ | |
| Reimbursements, performance reviews, exit settlement | ◻ | |

## Phase 4 — Industry packs ✅
All 18 packs in the catalogue are implemented, tested and publishable, each with a seeded demo business (18 organisations in `pnpm db:seed:reset`). The API test for the publish gate now marks a pack as unbuilt for the duration of the check.

| Pack | Daily workflow covered | Status |
|---|---|---|
| Restaurant | Floor, tables, reservations, takeaway/delivery tokens, KOT per station, live KDS (Socket.IO), move/merge, split bill, recipe deduction, food cost | ✅ (API + E2E) — recipe wastage % ◻ |
| Boutique | Variants, alterations/stitching with measurements, deliver & bill (GST invoice) | ✅ — advance not posted as receipt 🟡 |
| Supermarket | Batches/expiry, weighed items, DC → store transfers, counts, reorder | ✅ |
| Wholesale | Price tiers, credit limits, outstanding, receipts, quotations, delivery challans with e-way bill rule | ✅ |
| Pharmacy | FEFO, expired refused, Schedule H/H1/X prescription capture, expiry list, write-off | ✅ — per-item non-returnable flag ◻ |
| Electronics/services | Job cards, warranty from serial, parts + labour invoice, appointments | ✅ — advance not posted as receipt 🟡 |
| Manufacturing | BOM with scrap/operations, work orders, issue, output with rejects, WIP costing | ✅ |
| Hotel | Room types/tariffs, reservations, room chart, check-in/out, folio charges, housekeeping, night audit, GST invoice, occupancy/ADR/RevPAR | ✅ (hotel.test) |
| Clinic | Patients with MRN, doctor schedules, slot booking, walk-in tokens, queue, consultation records (separate permission, audited), billing | ✅ (healthcare.test) — not a certified EMR |
| Salon & spa | Stylist calendar (no double booking), service menu, packages and memberships, client history, commissions | ✅ (salon.test) |
| Automobile workshop | Vehicle register, job cards with estimate approval, parts + labour invoice, service reminders by date or projected km | ✅ (automobile.test) |
| Construction | Sites, material requests → transfer/PO, site stock and consumption, labour register, daily progress, contractor work orders with RA bills and retention | ✅ (projects.test) |
| Projects & tasks | Projects, kanban tasks, milestones, timesheets costed per person, budget vs actual, milestone billing | ✅ (projects.test) |
| Agriculture | Plots, crop cycles, input application from farm stock, farm expenses, graded harvests, produce sales and procurement, crop P&L | ✅ (projects.test) |
| Education | Admissions, batches, attendance register, fee plans and instalments, fee counter (tax invoice), dues ageing | ✅ (education.test) |
| Logistics | LR booking, trips and dispatch board, POD, freight billing (single/consolidated), fleet and document expiry, trip profitability | ✅ (logistics.test) |
| Real estate | Projects/blocks/units with holds, lead pipeline, bookings, demand notes by milestone, collections, commissions | ✅ (realestate.test) |
| E-commerce | Public storefront, cart/checkout with server-priced coupons, orders board, stock reservation on confirm, invoice at shipping, COD/online (UTR), RTO and returns | ✅ (ecommerce.test) — Razorpay ⛔ |

## Phase 5 — Customisation and marketplace 🟡
Marketplace checkout · subscription invoices/renewal · dedicated deployment tooling · support access.
Plans, module catalogue with draft/publish gate, per-tenant module switches and plan limits exist from Phase 1.

| No-code customisation (configuration only, never customer code) | Status | Evidence / notes |
|---|---|---|
| Custom fields on customer, supplier, product, employee, sales invoice (6 types, required, min/max, length, preset or ReDoS-checked regex, help text), validated on the API, shown in forms/detail views and on printed bills | ✅ | customization.test, shared customization.test |
| Form builder with conditional fields, submissions, CSV export (formula-injection guarded) | ✅ | No file-upload field type yet |
| Document management: folders, attachments on records, versions, signed 5-minute download links, soft delete | ✅ | documents.test; local disk storage (S3 adapter interface only) |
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
| Unit + integration tests (shared 51, API 123 in 22 files) | ✅ run 19 Dec 2026 |
| Browser E2E (20 tests incl. daily operations) | ✅ run 19 Dec 2026 against the 18-business seed |
| Visual QA of every screen (117 screenshots across 18 businesses + platform; defects fixed) | ✅ |
| User guide (MD + PDF, 22 chapters) and engineering pack (MD + PDF) | ✅ |
| Load test (25 concurrent tills, gap-free numbering, no oversell, idempotency race) | ✅ measured, see QA report |
| Backup / restore drill with checksum verification | ✅ measured |
| Dependency scan (`pnpm audit --prod`) | ✅ clean |
| Docker run | ⛔ no Docker on this machine |

## Blocked items
| Item | Needed | Next step |
|---|---|---|
| Razorpay test-mode verification | Razorpay test key id/secret + webhook secret | Product owner creates a test account; set `RAZORPAY_*` in a local `.env` |
| Docker image / compose verification | Docker runtime | Run `docker compose up --build` on a machine with Docker, or let CI build the images |
| WhatsApp notifications | Business API provider account | Choose provider (Meta Cloud API or a BSP) |
