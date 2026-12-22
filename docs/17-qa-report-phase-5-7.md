# QA Report — Phases 5 to 7

> Historical report from the MongoDB era; the data layer is now PostgreSQL (see docs/20).

**Build:** branch `phase-5/industry-packs-builders` · **Run date:** 19 December 2026 · **Environment:** macOS (Mac mini),
Node 22, MongoDB replica set (local, port 27027), Chrome via Playwright. Test data: `pnpm db:seed:reset`
(18 synthetic organisations plus the platform, 300 s).

Every result below comes from a run on the date above. Nothing is reported as passing that was not executed.
Results for phases 2–4 are in `16-qa-report-phase-2-4.md`; this report covers what was added since.

## Summary

| Test area | Result |
|---|---|
| Unit tests (`packages/shared`) | **51 passed, 0 failed** |
| Integration tests (`apps/api`, 22 files, real MongoDB replica set in memory, HTTP via Supertest) | **123 passed, 0 failed** (run with `--maxWorkers=3`; see "Test infrastructure") |
| E2E browser tests (`tests/e2e`, running app against the 18-business seed, Chrome) | **20 passed, 0 failed** |
| Typecheck (shared, API, web) | Clean |
| Visual QA | 117 screens captured at 1440 × 900 across 18 businesses and the platform console; 0 console errors and 0 failed API calls in the capture; every new screen opened and inspected; defects below |
| Dependency scan | `pnpm audit --prod`: no known vulnerabilities |
| Tenant isolation | Every new pack has a test that another tenant's records return 404. Branch-access gaps found while documenting were fixed (see defects) |
| Financial calculations | Integer paise throughout, including depreciation (BigInt for WDV); year-end close, asset disposal, bank bookings, folio, fee, freight, RA-bill and online-order postings leave the trial balance balanced |
| Inventory consistency | Online-order reservations never oversell; dispatch never sends more than was invoiced (concurrent race tested); site and farm stock move through the stock ledger |
| Performance | Measured, see below |
| Backup and restore | Drill run and verified, see below |
| Deployment | **Not verified.** Docker is not installed on this machine |

## Integration tests added in this phase (58)

Every test listed passed.

- **quotations (2):** price, revise, send, accept, convert to a GST invoice once (retry with the same key returns the same invoice; any other second attempt is refused); expired quotes cannot be accepted; decline needs a reason; roles and tenant isolation.
- **dispatch (2):** an invoice split across loads; over-dispatch refused; e-way bill required above the configured value (or an exemption reason); two concurrent loads for the last quantity → one 201, one 422; cancelling restores the quantity; roles; tenant 404.
- **patch (2):** editing one field of an employee or product keeps every other field (this test fails without the fix).
- **books (5):** SLM and WDV maths; year-end close to retained earnings, lock, reopen by reversal; period lock by date, refused for a cashier; bank statement import without duplicates, auto-match, booking bank charges, reconciliation; asset capitalisation, monthly depreciation with catch-up, disposal with gain.
- **hotel (5), healthcare (3), salon (3), automobile (3), logistics (3), education (3), realestate (3), projects (4, incl. construction and agriculture), ecommerce (7), documents (3), customization (10):** each pack's daily workflow end to end through the HTTP API, its permission rules, and tenant isolation.

## Browser tests (20)

Re-run against the new 18-business seed. One test had to change: it asserted that the hotel pack could not be
published, which was true while hotel was unbuilt. It now checks that a shipped pack is publishable; refusing an
unbuilt pack stays covered by the API test, which marks a pack unbuilt for the duration of the check.

## Performance (measured)

`scripts/load-test.mjs` against a seeded wholesale business, one API process, local MongoDB.

| Scenario | Result |
|---|---|
| 25 concurrent tills, 300 bills on 8 hot items | 300/300 saved, 66 bills/s, p50 128 ms, p95 1.65 s, p99 3.1 s. Invoice numbers unique with no gaps; stock fell by exactly the quantity sold; trial balance balanced |
| 5 concurrent tills, 200 bills | 200/200, 70 bills/s, p50 57 ms, p95 142 ms, p99 332 ms |
| Selling past zero stock | 253 bills refused with 409 *insufficient stock*; no oversell |
| 10 parallel submits with one idempotency key | 1 invoice |
| 40 readers for 20 s (search, stock, sales list, dashboard, trial balance, customers) | 12,151/12,151 ok, 606 req/s, p50 60 ms, p95 95 ms, p99 214 ms |

The tail latency at 25 tills comes from transaction write conflicts on the branch's invoice sequence and on hot stock
balances (MongoDB retries the transaction). It is acceptable for realistic till counts per branch; a business with
dozens of tills in one branch would need a sequence-block allocator.

## Backup and restore drill

`node scripts/db-backup.mjs backup` wrote an 856 KB archive (gzip EJSON with a checksum manifest) of a two-business
database (61 collections). Restoring into an empty database took 40 s including indexes; the verify step matched
every collection by count and SHA-256. The API started on the restored database: owner sign-ins worked, trial
balance and balance sheet balanced for both businesses, and sales counts were intact. The restore refuses a
non-empty target without `--drop` and a non-local host without `GDF_ALLOW_REMOTE_RESTORE=yes`.

## Visual QA

All 117 screens were captured with `node scripts/capture-screens.mjs` and opened. New screens covered: hotel (5),
clinic (5), salon (5), construction and projects (8), agriculture (4), workshop (3), logistics (5), education (4),
real estate (4), online store and documents (4), wholesale quotations, quotation print, dispatch, approvals, forms
and customisation, and the bank reconciliation, fixed assets and year-end screens.

## Defects found and fixed in this phase

| Defect | Fix |
|---|---|
| Editing a record without sending every field reset the missing ones to their defaults (an employee's pay and PF/ESI flags, a product's tax flags), because Zod 4 applies defaults inside `.partial()` | A shared `parsePatch` keeps only the fields the client sent; applied to 14 endpoints; regression test |
| Two sidebar items highlighted at once on nested pages (Workshop bays with Vehicles or Service reminders) | An item matches exactly when another item's path nests under it |
| Customer receipts always settled the oldest invoice first, so a repeat online shopper's COD payment could settle the wrong order | Receipts can name the invoice to settle first |
| Storefront sent a coupon the server had rejected, failing checkout | Only server-accepted coupons are sent |
| Online order status page counted the discount twice | Fixed |
| Quotation editor showed the retail price instead of the customer's price tier | Shows the server-priced rate |
| Quotation convert dialog clipped the payment row | Stacked layout |
| Dispatch table wrapped badly; stat tiles overflowed on mobile | Fixed widths and two-column tiles on small screens |
| Trial balance and balance sheet without an end date cut off at the current time, so documents dated today were missing before noon | Default end is the end of today |
| Demo seed occasionally failed with "session expired" for events placed later than the real clock | Today's events are placed before the moment of seeding |
| Voiding a milestone or fee invoice left the milestone *Billed* and the student's fees *Paid* | The void puts them back (regression tests); invoices from records that have moved on (delivered job card, checked-out stay, shipped order and others) refuse a void and point to a return (test) |
| Dispatch detail and "collected at counter" did not check branch access | Branch-scoped |
| A single approval could be opened by anyone with approval view | Visible only to its assignee, requester, decider or a customisation admin |
| Employee attachments did not check branch access | Branch-scoped like invoices and online orders |
| Workshop part prices could be overridden without the price-edit permission | Needs `catalog.price.edit` |
| Anyone who could book time could delete anyone's timesheet entry | Own entries only, unless the user can edit the project |
| The Farm Manager role could not create produce items | Granted `catalog.product.create` |

## Test infrastructure

At the default parallelism (one worker per CPU core) the API suite intermittently fails its database setup hooks
with timeouts when the machine is busy, because every file starts an in-memory replica set and builds every index. The suite passes reliably with `--maxWorkers=3`, and `vitest.config.ts` now caps workers at 4 with a
120 s hook timeout. This is a test-harness limit, not an application defect.

## Known limitations

See the user guide chapter *Known limitations* (`docs/user-guide/14-limitations.md`), which lists what is not built,
what is blocked on external accounts, and the gaps in built modules.
