# QA Report — PostgreSQL data layer

Covers the move from MongoDB/Mongoose to PostgreSQL 17 with Prisma 7 (see [doc 20](20-postgresql-data-layer.md)).
Every figure below comes from a run on the integrated branch (`feat/postgres` with all module branches merged),
on a local PostgreSQL 17.12, macOS arm64, on 22 December 2026. Nothing below was estimated.

## Summary

| Test area | Result |
|---|---|
| Typecheck (shared, API, web) | 0 errors |
| Lint (`pnpm lint`) | exit 0, 0 warnings |
| Unit tests (shared package) | 62 / 62 passed |
| API integration tests | 37 files, 243 passed, 0 failed, 1 skipped in the default run (BullMQ on Redis, needs `TEST_REDIS_URL`); run separately against a local Redis: passed. CI now provides Redis, so it runs there too |
| Database tests (`test/database.test.ts`) | 13 / 13 passed |
| Browser E2E (Playwright, Chrome) | 20 / 20 passed |
| Demo seed | 18 organisations seeded through the API in 328 s, no failed events |
| Visual QA | 135 screens captured, 0 page or console errors; 2 defects found and fixed |
| Load and concurrency check | passed (figures below); 1 defect found and fixed |
| OpenAPI document | 650 operations, `--check` up to date |
| Build (`pnpm -r build`) | succeeded |

## Database tests

| Requirement | Test | Result |
|---|---|---|
| Foreign-key integrity | A line cannot point at a missing product; a product cannot be deleted while lines use it; a sale cannot reference another organisation's customer (composite `(organizationId, id)` keys) | passed |
| Tenant isolation | Raw SQL as the app role (no `BYPASSRLS`): reads see one organisation only; inserting a row for another organisation fails with `42501`; no tenant context sees 0 rows; the reviewed bypass sees both | passed |
| Transaction rollback | A failure part-way through a sale leaves no invoice, no stock movement and no journal | passed |
| Financial journal balancing | An unbalanced journal is refused at commit by the deferred `journal_lines_balanced` trigger | passed |
| Concurrent invoice creation | 20 simultaneous sales: 20 invoices, numbers gapless and unique | passed |
| Concurrent inventory updates | 12 checkouts racing for 5 units: exactly 5 succeed, stock ends at 0, never negative | passed |
| Idempotency | 10 simultaneous submits with one key: all succeed, one invoice | passed (after fix, see below) |
| Credit limit | Concurrent credit sales cannot together exceed the customer's limit | passed (after fix, see below) |
| Purchase receipts | Two receipts racing on one PO leave the correct received quantities and status | passed |
| Stock reconciliation | Every stock balance equals the sum of its movements; every journal balances; trial balance totals agree | passed |
| Query performance | 3,000 products: a filtered list returns in under the 1.5 s budget and `EXPLAIN` shows an index scan | passed |
| Migration correctness | Replaying `prisma/migrations` into an empty database produces exactly `prisma/schema` (`migrate diff --exit-code`, no drift) | passed |
| Backup and restoration | `db-backup` → restore into an empty database → every table's row count and checksum match the backup manifest | passed (pg_dump 17.12) |

## Defects found and fixed in this pass

1. **Credit limit could be exceeded under concurrency.** Two credit sales for the same customer each read the balance
   before either wrote it. The test failed 3 out of 3 runs. Fix: the sale locks the customer row (`SELECT … FOR UPDATE`) before
   the limit check. The test passes.
2. **Duplicate submissions with one idempotency key returned 500.** Found by the load test: 10 parallel submits
   gave one invoice (correct), but the late arrivals got a unique-key error instead of the bill. Fix in the data layer
   (`src/db/client.ts`): inside a transaction, a lookup by idempotency key first takes a transaction-scoped advisory
   lock on (model, organisation, key). Later arrivals wait for the first to commit, then replay its record. This covers every
   idempotent write path in every module (sales, purchasing, advances, platform billing and the industry packs), not only sales. The database test now requires every submit to
   succeed. It fails without the fix and passes with it.
3. **Backup manifest taken outside the dump's snapshot.** The checksums were computed after `pg_dump` finished, so a write
   in between made a good backup fail verification. The manifest is now computed in the same REPEATABLE READ snapshot.
4. **Purchase-order receipt race.** It could not be reproduced: receipts were already serialised by the stock-row locks.
   An explicit `FOR UPDATE` on the purchase order was added anyway, so correctness does not depend on that ordering.
5. **Visual: payroll net pay looked wrong.** Net pay included a non-taxable reimbursement the table did not show. The
   payroll table now has a *Reimbursed* column (shown only when a payslip has one), and the Net pay figure says how much
   of it was reimbursed.
6. **Visual: the dashboard showed "Upi"** in the payment mix. It now uses the shared payment-method labels ("UPI").
7. **Harvested produce made stock value negative.** Found by the plain-SQL checks (`database/sql/04`, check D7)
   run against the demo seed. A harvest brings produce in at zero book value (its cultivation cost was already
   expensed), but the average cost was only re-computed for receipts with a cost. A farm that also bought the same
   produce kept the bought-in average, so every harvested unit it sold was costed at that price. In the demo,
   Banana G9 had 2,230 kg on hand with a stock value of −₹4,50,405.60, and cost of sales was overstated by
   the same amount. Fix: every harvest re-averages, at zero cost too, without overwriting the product's last
   purchase price. A new test (`pack-gaps.test.ts`) fails on the old code and passes now. After reseeding, check D7
   returns no rows.
8. **Scripts still using Mongo `_id`.** `capture-screens.mjs` and `load-test.mjs` were fixed to use `id`.

## Load and concurrency check

`scripts/load-test.mjs` against the API on the seeded database (one Node process, pool of 20 connections, same Mac):

| Scenario | Result |
|---|---|
| Billing burst: 300 bills, 25 concurrent cashiers, the same 8 items | 300 / 300 succeeded, 74.6 bills/s, p50 187 ms, p95 1,127 ms, p99 1,825 ms |
| Invoice numbers | 300 unique, 0 gaps |
| Stock | fell by exactly the quantity sold |
| Idempotency race | 10 parallel submits, 1 invoice, all 201 |
| Read mix (40 readers, 20 s: product search, stock, sales list, dashboard, trial balance, customers) | 5,510 / 5,510 succeeded, 274 req/s, p50 144 ms, p95 207 ms, p99 227 ms |
| Books after the run | trial balance balanced |

The billing burst deliberately makes every cashier contend for the same 8 stock rows, which explains the p95. Real
counters sell different items. The default API rate limit (600 requests per minute per client) was raised for this run
only. With it in place, the read mix is throttled with 429s, as intended.

## Security and tenant isolation

- 239 of 249 tables are under row-level security. Seven of the other 10 are platform tables with no organisation column
  (plans, module catalogue, platform users, releases, deployment versions, billing settings, platform sequences).
  Three have one but are deliberately left out: `sessions` (read during sign-in and token refresh, before a tenant is
  known), and `dedicated_deployments` and `platform_audit_logs` (written and read only by the Super Admin
  console, never through a tenant route).
- The application connects as `gdf_app` (`NOSUPERUSER NOBYPASSRLS`). Migrations use a separate owner role.
- Tenant isolation is enforced twice: the Prisma extension adds `organizationId` to every query and refuses
  cross-tenant writes, and PostgreSQL RLS still confines raw SQL that skips the extension (tested above).
- Every raw query is parameterised (`Prisma.sql`). No request input is ever turned into SQL text.
- The existing tenant-isolation, permission, support-access and platform tests (part of the 242) all pass on PostgreSQL.

## Deployment

- One baseline migration, `20261222000000_baseline` (249 tables), plus the constraint and RLS files that
  `scripts/apply-rls.mjs` applies. CI checks on every push that the migrations reproduce the schema.
- Dedicated deployments get their own database from the same migrations. Shared and dedicated stay schema-compatible.
- The backup drill above is the recovery procedure in [doc 10](10-deployment.md). CI installs matching
  PostgreSQL 17 client tools, so the drill runs there and fails the build instead of skipping.

## Known limitations

- **Audit lines are written after commit.** If the process dies between commit and the audit write, the change exists without its
  audit line. The financial records themselves (journals, stock movements) are never affected.
- **Polymorphic links are checked in code, not by foreign key**: journal source document, project member (employee
  or contact), year-close and fixed-asset journal links.
- **Lock order between ending table holds and POS checkout** can, in theory, deadlock. PostgreSQL detects it and
  `inTransaction` retries (40P01). It was not observed in any run.
- **Prisma's pg adapter logs a deprecation warning** ("client.query() when the client is already executing") during the
  seed. It comes from the adapter's batching, not our code. `pg` is pinned to 8.x until the adapter is updated (risk 12 in doc 09).
- **External integrations** (payment gateway, SMTP, WhatsApp, S3 storage) remain **BLOCKED** pending credentials. Their
  code paths are tested with fakes only.

## UI redesign pass (2026-12-22)

The interface was redesigned to the product owner's reference ("Workspace", [doc 06](06-design-system.md) revision 4)
in three waves: tokens/kit/shell/Home, then the daily screens, then the industry packs and the platform console.

| Check | Result |
|---|---|
| `pnpm lint` (`--max-warnings=0`) | 0 problems |
| Web typecheck | clean |
| Playwright E2E (21 tests) | 21 passed. Two assertions were updated for intended UI changes: the greeting has no full stop, and the plan name now shows in the sidebar trial card. |
| Visual sweep: 17 businesses, 6 screens each (Home plus the industry-specific screens) | Reviewed on contact sheets. Defects found and fixed: solid gradient blocks on the clinic reception, clinic queue and crop timeline (now soft tinted bars), and white-on-tint token badges. |
| User-guide screenshots | 139 recaptured against a freshly reseeded database (18 organisations), 0 capture errors. The landing hero and pricing shots are now part of `scripts/capture-screens.mjs`, so they no longer go stale. |
| PDFs | Engineering and User Guide rebuilt. |

CoolCare Services refusing sign-in during the sweep is intended: it is the demo's suspended tenant.
The kitchen display keeps its dark theme on purpose, as a wall screen viewed from a distance.
