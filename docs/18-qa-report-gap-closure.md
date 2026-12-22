# QA Report — Gap-closure release (20 Dec 2026)

> Historical report from the MongoDB era; the data layer is now PostgreSQL (see docs/20).

This release finishes everything that was listed as "not built" or as a known gap after phases 5–7, except the
items that need external credentials (configured last, by the product owner's decision). It was built as six
work packages on separate branches, merged into `main`, and verified on the merged code.

## Summary

| Test area | Result |
|---|---|
| Lint (ESLint, type-aware rules, react-hooks) | **0 problems** (`pnpm lint`, enforced in CI) |
| Type check (shared, API, web) | clean |
| Shared unit tests | **62 / 62 passed** |
| API integration tests | **218 passed, 1 skipped, 0 failed** (34 files, `--maxWorkers=3`) |
| Redis-only test (BullMQ export, retries, repeating schedule) | passed against a local `redis-server` during development; skipped in the default run |
| Browser E2E | **20 / 20 passed** on the reseeded demo data. One earlier run had 1 failure ("the scoped user sees only what the role allows") with 6 tests not run; the immediate re-run of that file and of the whole suite passed. Treated as flaky; not reproduced |
| Dependency scan (`pnpm audit --prod`) | no known vulnerabilities |
| Demo seed | 18 businesses + platform billing in ~300 s; no balance or negative-stock warnings |
| Visual QA | 135 screens captured and opened, 0 console errors / failed API calls after fixes |

## What this release adds

| Area | Built | Tests |
|---|---|---|
| SaaS billing | Subscription invoices (GST 18 %, SAC 998315), renewals on the scheduler, grace → suspension → reactivation, proration in paise, marketplace checkout with dependencies, owner-granted time-limited support access, dedicated deployment/release registry | saas-billing.test (22) |
| Background jobs | BullMQ on Redis with in-process fallback, background CSV exports with signed short-lived links, scheduled night audit / escalations / renewals / storefront hold sweep, Redis rate limits, `/health` | jobs.test (10 + 1 Redis) |
| Delivery adapters | SMTP email and WhatsApp Cloud API with retries and delivery log; S3 document storage | delivery.test (10) — real SMTP conversation with a local server, mocked WhatsApp and S3 |
| Workshop, service desk, hotel, logistics | Advances as receipts; generic stock reservations; cancel from any stage; hotel GST slab setting, discount, out-of-order capacity, nightly room counts; dispatch document/capacity checks with audited override; bata; LR, job card, estimate, token and registration card prints | job-advances.test, hotel.test, logistics.test, automobile.test |
| Construction, farm, real estate, education | 194C TDS and GSTIN-based input credit; reversals; material-request tracking; work-order revise/close; crop P&L fixes; commissions on collection with 194H; late-payment interest; attendance lock; refunds; batch transfer | pack-gaps.test (11) |
| Commerce and customisation | Hooks fire once from every module after commit; quotation cancel/copy and GST-rate choice at conversion; storefront holds and atomic coupons; prepaid refund postings; attachments panels; bill numbering patterns; non-returnable items | hooks.test, ecommerce-holds.test, numbering.test, quotations.test |
| HR and stock | Expense claims, performance reviews, exit and full-and-final settlement; serial-level adjustments and transfers; recipe wastage and usage variance; designer column order and per-type previews | hr-completeness.test, serial-stock.test, recipe-wastage.test, print-designer.test |
| Whole quantities | Counted goods (pcs, box, strip…) cannot be sold, ordered or received in fractions; measured units can | billing.test, shared whole-qty.test |

## Merge review

The six branches touched shared files; conflicts were resolved by keeping both sides, and these behaviours were
reconciled by hand and re-tested:

- **Night audit.** The jobs package moved the audit into a shared service (manual and scheduled); the hotel
  package added the nightly room-count snapshot to the old manual route. Both paths now post the night and write
  the snapshot.
- **Per-line GST rate.** Hotel bills carry the slab rate for each night; quotation conversion chooses quoted vs
  current rate. `quoteSale` honours a per-line rate only when asked (`trustedRates`), and the hotel folio passes it.
- **Schedules.** Subscription renewals and the storefront hold sweep run on the job scheduler instead of their own
  timers, so they run once with several API instances.
- **Trip expenses** (including automatic bata) fire the "Expense recorded" hook.

## Defects found and fixed during visual QA

| Defect | Fix |
|---|---|
| Full-and-final statement page crashed (the organisation address object was rendered as text) | Address formatted on one line |
| Expense-claim totals summed only the current tab, so Approved and Paid always showed ₹0 on "Awaiting approval" | Totals cover every status in the same scope |
| Guest registration card printed the full Aadhaar number for front-office users | Aadhaar is always masked to the last four digits; test updated |
| Subscription page told an active paid business "Your free trial costs nothing" | Trial wording only during a trial |
| "1 branches", "1 invoices" | Singular/plural |
| Deployments table clipped its action buttons at 1440 px | Releases list moves below the table except on very wide screens |
| Reserved stock was refused correctly but not shown on any screen | Stock screen shows "held · free" under on-hand |
| Demo data showed fractions of countable goods (0.2 of a kurti, 3.2 TV boards) and the API accepted them | Whole-quantity rule on sales, purchase orders and receipts; seed buys and splits whole units |
| Boutique chapter still told staff to include the alteration advance in payments | Rewritten for receipts applied automatically |

## Test infrastructure note

The machine ran with under 1 GB of free disk for most of this work. MongoDB refuses to build indexes with less
than 500 MB free, so the API suite was run with a test-only mongod wrapper that lowers that threshold
(`--setParameter indexBuildMinAvailableDiskSpaceMB=50`, via `MONGOMS_SYSTEM_BINARY`). It affects only the
throw-away test databases. With normal free disk the suite runs without it.

## Not verified here

- Real SMTP, WhatsApp, Razorpay and S3 accounts (credentials pending — see the user guide's *Known limitations*).
- Docker images (no Docker on this machine).
- socket.io across several API instances (needs the Redis adapter, not built).
