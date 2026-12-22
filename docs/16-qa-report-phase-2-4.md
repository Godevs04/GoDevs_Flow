# QA Report — Phases 2 to 4

> Historical report from the MongoDB era; the data layer is now PostgreSQL (see docs/20).

**Build:** branch `phase-2/business-modules` · **Run date:** 19 December 2026 · **Environment:** macOS, Node 22,
MongoDB replica set (local, port 27027), Chrome via Playwright. Test data: `pnpm db:seed:reset` (8 synthetic
organisations, about 110 s, verified balanced trial balance and no negative stock at the end of the seed).

Every result below comes from a run on the date above. Nothing is reported as passing that was not executed.

## Summary

| Test area | Result |
|---|---|
| Unit tests (`packages/shared`: money, billing/GST, payroll, permissions, modules, schemas) | **40 passed, 0 failed** |
| Integration tests (`apps/api`, real MongoDB replica set in memory, HTTP via Supertest) | **65 passed, 0 failed** |
| E2E browser tests (`tests/e2e`, running app, Chrome) | **20 passed, 0 failed** |
| Typecheck (API and web, `tsc --noEmit`) | Clean |
| Visual QA | 62 screens captured at 1440 × 900 and inspected; 0 console errors, 0 API errors ≥ 400 in the final capture; defects found and fixed are listed below |
| Security tests | Tenant isolation, RBAC, privilege escalation, session rotation and reuse detection, lockout, CSRF header, plan limits — all passing (see list). No dependency scan or penetration test was run |
| Tenant isolation | Structural (plugin refuses cross-tenant filters and saves) and HTTP-level (ids, search, reports, business data) — passing |
| Financial calculations | Integer paise throughout; GST CGST+SGST / IGST by place of supply; returns, voids, payroll and manufacturing all leave the trial balance balanced — passing |
| Inventory consistency | Concurrent billing never oversells and numbers invoices without gaps; FEFO; expired batches refused; two-step transfers; counts post differences — passing |
| Performance | **Not measured.** Only the concurrency test above; no load test was run |
| Deployment | **Not verified.** Docker is not installed on this machine |

## Integration tests (65)

Grouped by file; every test listed passed.

- **tenancy (9):** tenant plugin refuses queries without context, cross-tenant filters and saves; aggregates are scoped; another tenant's ids return 404; roles/branches of another tenant cannot be assigned; search never crosses tenants; tenant tokens cannot reach platform routes; malformed ids are 404.
- **auth (12):** registration creates org, branch, warehouse, roles, trial; weak password / bad GSTIN rejected with field errors; login never returns the hash; same error for unknown email and wrong password; lockout after 5 failures with audit; organisation chooser; bearer token required; client header required on refresh; refresh rotation with family revocation on reuse; only one of two concurrent refreshes succeeds; logout revokes; disabling a user ends sessions.
- **modules (6):** only published modules listed; dependency enforcement both ways; permissions unlock and lock with activation; plan and draft modules refused; lapsed trial disables paid modules but keeps data; platform suspension cannot be overridden by the tenant.
- **rbac (10):** denied operations name the missing permission; navigation lists only what the user may open; custom roles apply on the next request; privilege escalation blocked; Owner role and account protected; roles in use cannot be deleted; branch-scoped users restricted; branch-scoped admin cannot grant all-branch access; branch limit from the plan; duplicate branch codes rejected.
- **platform (8):** platform/tenant token separation; role gates; tenant list without business records; suspension blocks login immediately and reactivation restores it; paid subscription updates limits; plan validation; unimplemented modules cannot be published.
- **billing (8):** server-side GST, stock deduction and balanced journals; cashier price and discount limits; IGST for another state; credit limits; **no overselling under concurrent billing and gap-free numbering**; partial return as credit note with restock and revenue reversal; void reverses stock and journals; register shift expected cash.
- **operations (12):** batch purchase with input GST, FEFO sale, supplier payment; prescription required for scheduled drugs; two-step transfer and count differences; PO approval and partial receipt; restaurant table order → KOTs → kitchen states → split bill; BOM → work order → issue → output with rejects, WIP balanced; job card through repair to invoice (preview equals final amount); **tailoring job delivered with a GST invoice, refused before ready, idempotent on retry**; attendance → leave → payroll with statutory deductions → ledger; template version snapshotted on invoices and ESC/POS bytes; CSV export with formula-injection protection; business data never crosses organisations.

## Browser E2E tests (20)

- **platform.spec (5):** super-admin login and overview, tenant list and suspension, plan creation with exact rupee pricing, module catalogue refuses publishing unreleased modules (with platform audit), platform/tenant separation.
- **tenant.spec (11):** inline sign-in errors; owner home with live figures; branch and stock location creation; custom role with permission grid assigned to a branch-scoped user; that user sees only what the role allows; organisation profile validation and audit; modules screen lists released modules only; command palette; session survives reload and sign-out ends it; registration creates a working organisation; mobile layout collapses navigation into a drawer.
- **daily-operations.spec (4, new):**
  1. Boutique cashier bills two items for cash, opens the invoice and prints the receipt (GST summary, amount in words).
  2. Restaurant: seat a free table, order two dishes, send KOT (routed to two stations), a second browser signed in as the kitchen sees both tickets live and marks them ready, the waiter's screen updates, the bill shows CGST + SGST from the server, settles, and the table is free again.
  3. Pharmacy: a Schedule H medicine forces prescription capture before the sale completes.
  4. Supermarket: receive a batch with expiry from a supplier; it appears on the goods receipt and in the stock ledger.

## Defects found and fixed during this QA pass

| # | Found by | Defect | Fix |
|---|---|---|---|
| 1 | Code review | Restaurant bill, job-card delivery and appointment billing showed amounts **before GST**, so a cashier would under-collect | Dialogs now ask the server for the exact amount (`preview: true`) and show the tax breakdown; test asserts preview equals the invoice |
| 2 | Visual QA | Default branch was the godown, so Home showed ₹0 and the floor and kitchen looked empty | Seed marks the selling branch as default; session prefers the default branch |
| 3 | Visual QA | Owners could only see one branch's figures | **This branch / All branches** switch on Home |
| 4 | Visual QA | Kitchen display stuck on "Polling" in development | Dev proxy did not forward WebSocket upgrades (`ws: true`); production Nginx already did |
| 5 | Visual QA | Goods-receipt estimate panel cut off at the right edge | All two-column layouts use `minmax(0,1fr)` so wide tables cannot push the side panel out |
| 6 | Visual QA | Journal numbers wrapped onto two lines in ledgers | Document-number cells no longer wrap |
| 7 | Visual QA | Place of supply shown as a bare code on the sale page | Shows state name and code |
| 8 | Visual QA | Payroll run header read "rules vdefault" | Reads "default statutory rules" or "statutory rules vN" |
| 9 | Console | React warning on Settings (form-field props spread onto a native `textarea`) | Explicit id / aria props |
| 10 | Console | A typo in Home crashed the page to React Router's raw error screen | Fixed; every app route now has an in-shell error screen so one broken page never blanks the app |
| 11 | Workflow review | Boutique alterations could be marked delivered **without billing** — the shop would need a second billing system | New `POST /alterations/:id/deliver` issues a GST invoice (preview, payments, idempotency); "Delivered" can no longer be set without it |
| 12 | Workflow review | Pharmacy expiry screen empty in the demo because the short-dated stock had sold before it expired | Demo data now includes a clearance lot that partly expires on the shelf; the screen and **Write off expired** are exercised |
| 13 | Accessibility | Discount box on purchase lines had no accessible name | Labelled |
| 14 | Earlier passes | Expiry list forbidden for pharmacist role; missing idempotency keys on goods receipts and returns | `requireAnyPermission`; keys added |

Older E2E assertions were updated where the product had intentionally changed (new home greeting, Payroll now released,
modules screen lists real modules, setup checklist hides once complete).

## Screens inspected

62 screenshots in `docs/user-guide/screenshots/`, one per screen and business, all embedded in the user guide.
The capture script (`node scripts/capture-screens.mjs`) records console errors and failed API calls per screen
in `report.json`; the final run reported none.

## Known limitations

See `docs/user-guide/14-limitations.md` (customer-facing) and `docs/08-implementation-checklist.md`
(engineering). The most important:

1. Ten industry packs and the no-code builders are not built; they stay in draft and are invisible to customers.
2. Razorpay and WhatsApp are **BLOCKED** on credentials — next step: add Razorpay test-mode keys and a webhook
   secret to `.env`, then run the adapter's end-to-end test; choose a WhatsApp provider.
3. Advances on job cards and tailoring jobs are not posted as receipts when taken.
4. No bank reconciliation, period close or fixed assets yet.
5. No load test, dependency scan, backup/restore drill or Docker run has been performed — production readiness is
   **not** claimed.
