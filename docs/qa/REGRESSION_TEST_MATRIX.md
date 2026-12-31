# Which test protects what

State of 31 December 2026. For everybody who changes or releases something.

## The full set, and its last run

Run on 31 December 2026 on a test computer with its own database: main `5afb748` **joined with requests 21, 24 and 29**.

| Check | Command | Result |
|---|---|---|
| Types, four packages | `pnpm -r typecheck` | No error |
| Lint | `pnpm lint` | No error, no warning |
| Formatting | – | **The project has no formatting check.** Only the style rules of the linter |
| API description, SQL export, rules of the checks | see `.github/workflows/ci.yml` | Agree with the code |
| Known holes in packages | `pnpm audit --audit-level high` | None high. 11 moderate, 2 low |
| Shared rules | `pnpm --filter @godevsflow/shared test` | 139 passed |
| Server, with a real PostgreSQL | `pnpm --filter @godevsflow/api exec vitest run` | 956 passed |
| Website units | `pnpm --filter @godevsflow/web test` | 126 passed |
| Phone app, pretended server | `pnpm --filter @godevsflow/mobile test` | 257 passed |
| Browser, website with server | `pnpm test:e2e` | 117 passed |
| Migrations give the described database | `prisma migrate diff` | No difference |
| Builds: server, website, phone program files | `build`, `export:check` | All built. No installable app was made |

**Nothing was skipped in the end.** Six tests need something extra and were run separately: one server test with Redis, two speed measurements, and three browser tests with a local mail catcher and the pretended Razorpay. GitHub's run has Redis and the pretended Razorpay, but not the mail catcher and not the speed measurements.

**Speed on the test computer** (the hosted free server is slower): 20,000 items: every list and search under 0.1 seconds. 60,000 sizes, 40,000 bills and 10,000 batches: most screens under 0.25 seconds, the report on the age of stock 0.65. Two answers are too large and should come page by page: the batch list (10 MB) and the report on the age of stock (7 MB).

## Matrix

File names without ending. Server tests are in `apps/api/test`, browser tests in `tests/e2e`, phone tests in `apps/mobile/test`, shared ones in `packages/shared/test`.

| Area | Server and shared | Browser | Phone | Thin or missing |
|---|---|---|---|---|
| Sign-up, sign-in, sessions | auth, setup-answers, pack-footwear-signup, launch-account-links, p0-staff-mfa | front-door, account-links, p13-two-tabs, p14-leave-while-renewing, p10-setup-answers | session, about-business | Safari, Firefox |
| Separation of businesses | tenancy, database, account-deletion | tenant, platform | – | – |
| Rights and branches | rbac, p0-branch-access, p2-access, permissions | tenant | sides | Rights that do nothing (USR-08) |
| Plans, trial, subscription | p5-entitlements, saas-billing, p5-payment-first, launch-online-payments, billing | p5-plans, subscription-payment | plan | Real money |
| Items, sizes, prices | p3-items-access, p4-large-catalogue, trade-packs, p2-mrp | p3-items | items | Item import with errors in many rows |
| Stock, counts, transfers, value | operations, stock-and-gst, serial-stock, pack-safety, p4-integrity | p11-stock-and-gst, daily-operations | stock | Counting by several people |
| Purchasing | p4-receiving-safety, p2-packs, shop-without-gstin, receiving | p4-receiving, p12-shop-without-gstin | receiving, orders, suppliers | – |
| Bills, returns, exchange, offers | p0-money, once, p2-offers, offers, quotations, bill-heading | daily-operations, p0-corrections | sale, cart-draft, void-bill | Direct receipt printing |
| Cash and shifts | p1-cash-drawer, p2-cash | p0-corrections | cash-shift | Difference in the books (POS-20) |
| GST and bill numbers | gst, gst-registration, numbering, stock-and-gst | gst-registration, p12-shop-without-gstin | items, receiving | HSN summary (ACC-29) |
| Books | books, p0-starter-accounts, p0-money | daily-operations | report-pages | Year close with much data |
| Reports and files | complete-reports, csv-dates, jobs, jobs-stuck, items-speed | p13-complete-reports, p13-stuck-export | report-pages | Item sales, purchase register (RPT-02, RPT-04) |
| Customers and dealers | pack-wholesale, pack-advanced-wholesale, p4-customer-branches, dispatch | p8-wholesale, p13-bill-and-challan | dealers | – |
| Staff and payroll | hr-completeness, payroll | – | sides | **No browser test** |
| Files, mail, messages | storage-security, storage-mail-attacks, documents, delivery, system-mail | – | – | Live delivery |
| Footwear | pack-footwear, trade-packs | p7-footwear, p9-footwear-signup | trade-packs | Real shop |
| Dairy, supermarket | pack-dairy, pack-photos-expiry, p1-industries | p7-dairy, p2-supermarket | supermarket, trade-packs | Real shop, real scale |
| Electronics | p1-trade-workflows, serial-stock | p1-industries | industries | – |
| Trades not on sale | hotel, logistics, salon, healthcare, education, automobile, realestate, projects | – | – | 3 tests in most; one for the factory |
| Links to other systems | p5-public-api, ecommerce, ecommerce-holds | – | – | – |

## Against the programme's test standard

| Asked | State |
|---|---|
| Wrong input, limits, repeats, cancelling, part completion | In the server tests of every area that is open |
| Debit equals credit, reports against books | Yes; also with random steps of purchases, sales, returns and cancellations |
| Many at once | Last piece from several tills, bill numbers, limits, sessions |
| Large data | 20,500 bills exported, 100,000 bills tried by hand once; 20,000 items; 60,000 sizes with 40,000 bills |
| Many users on the hosted server | **Not tested** |
| Phone-size browser | Yes, part of the browser tests |
| Android and iPhone in the hand | **Not tested** |
| Bad network | Phone tests with a pretended server only |
| Outside services: mail, payment, storage | Pretended in tests. Storage was tried on live in December; payment never with real money |

## When to run what

| Moment | Set |
|---|---|
| While working | The tests of the area |
| Before a request | Area, types, lint, shared rules |
| On every request | GitHub runs what the changed files need |
| Before accepting a module | **The full set**, and everything in the row "Always test as well" of the [dependency map](../product/ERP_MODULE_DEPENDENCY_MAP.md) |
| After a release | The short check on live, without writing data; see the [release log](../releases/IMPLEMENTATION_RELEASE_LOG.md) |

**Rules:** a failure is repaired, not hidden. No test is weakened or removed to become green. A new test must fail on the old program. A test that fails now and then is a defect of its own.
