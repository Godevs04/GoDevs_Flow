# Stage 1: blueprint for the 11 wrong-result defects

31 December 2026, main at `711ae12`. A plan; nothing in it was built for this document. Tests are in [STAGE_1_REGRESSION_TEST_PLAN.md](STAGE_1_REGRESSION_TEST_PLAN.md), risks in [STAGE_1_MIGRATION_AND_RELEASE_RISKS.md](STAGE_1_MIGRATION_AND_RELEASE_RISKS.md).

**Read this first.** The order for this plan treats all 11 as open. Six were corrected in merge request 20 and are live since 31 December 2026, 15:15 IST: 1, 2, 3, 4, 5 and 9. They are described as they are now, with what is still missing. Open are **6, 7, 8, 10 and 11**.

| # | Defect | State | Shown to be wrong by a test? | Database change | Effort |
|---|---|---|---|---|---|
| 1 | Stock count during sales | Live | Yes, before the fix | No | Done |
| 2 | Stock value, goods on the way | Live, one gap in a report | Yes, before the fix | No | Gap: S |
| 3 | Stock value after supplier returns | Live | Yes, before the fix | No | Done |
| 4 | Invoice number over 16 characters | Live for new businesses; old ones are warned | Yes, before the fix | No | Done |
| 5 | Input GST without a supplier GSTIN | Live; further GST rules planned separately | Yes, before the fix | No | Done |
| 6 | Cancelled bill, open delivery note | **Open** | Yes, in the audit | No | S |
| 7 | CSV dates around midnight | **Open** | Yes, in the audit | No | S |
| 8 | Two browser tabs signed out | **Open** | Yes, in the audit | No | S |
| 9 | Closing a stock place with stock | Live | Yes, before the fix | No | Done |
| 10 | Sales register over 20,000 bills | **Open** | **No, from the code only** | No | M |
| 11 | Exports stuck after a crash | **Open** | **No, from the code only** | No | S to M |

S: up to about a day of work for a developer, M: a few days. Paths start at `apps/api/src/` unless another folder is given.

---

## 1. Stock count while sales occur: live
1. **Where:** `modules/inventory/operations.service.ts`, `saveCount()` line 308, `postCount()` line 329. Web: `CountsPage.tsx`.
2. **Now:** each quantity is compared with the stock at the moment it is saved. Posting books that difference, whatever was sold since.
3. **To reproduce the old fault:** 10 in stock, start a count, sell 1, enter 9, post. Old result 8, now 9.
4. **Correct:** sales during a count are not a difference.
5. **Cause:** the system quantity was fixed when the count began.
6. **Correction:** done.
7. **Database:** none.
8. **Tests:** exist (`stock-and-gst.test.ts:26,41`; browser test `p11`).
9. **Customers and history:** counts posted earlier stay as they are. A wrong one shows as an adjustment with the reason "count".
10. **Going back:** previous server version; brings the fault back.
11. **Effort:** done.
12. **Depends on:** nothing.
- **Still true:** a sale between looking at the shelf and typing the number is still taken for a difference. Counting on paper and typing it in later has this problem. The user guide should say: enter while counting.

## 2. Stock value with goods in transit: live, one gap
1. **Where:** `modules/inventory/stock.service.ts`, `owned()`, `updateAverageCost()`; `costing.ts`.
2. **Now:** the average counts goods on the shelf and on the way, and the item is locked while it changes.
3. **To reproduce the old fault:** two places, send part of the stock, buy more at another price before it arrives. Books 3,000, report 4,000.
4. **Correct:** report and books show the same value.
5. **Cause:** goods on the way were left out of the average.
6. **Correction:** done. **Gap:** while goods are on the way, `buildStockValuation()` in `modules/reports/reports.routes.ts` lists only what lies in a place. The books include the goods on the way. Proposal: a separate line "On the way between places".
7. **Database:** none.
8. **Tests:** exist (`stock-and-gst.test.ts:56,119`). Missing: the report while goods are on the way.
9. **History:** old averages were not recalculated and must not be.
10. **Going back:** previous server version. Averages written since stay valid.
11. **Effort for the gap:** S.
12. **Depends on:** nothing.

## 3. Stock value after supplier returns: live
1. **Where:** `modules/purchasing/purchase.service.ts`, `createPurchaseReturn()`, `voidPurchaseReceipt()`; `takeOutAtCost()` in `stock.service.ts`.
2. **Now:** goods leave at the price of their receipt, and the average of the rest follows. A remainder goes to account 5200.
3. **To reproduce the old fault:** buy 10 at 100 and 10 at 200, return the 10 at 200. Report 1,500, books 1,000.
4. **Correct:** both 1,000.
5. **Cause:** goods left at the average, the books at the receipt price.
6. **Correction:** done.
7. **Database:** none.
8. **Tests:** exist (`stock-and-gst.test.ts:66,75,86,119`).
9. **History:** untouched. Businesses with earlier returns may still have a difference between report and account 1200.
10. **Going back:** as in 2.
11. **Effort:** done.
12. **Depends on:** 2.

## 4. Invoice number over 16 characters: live for new businesses
1. **Where:** `modules/sales/numbering.ts`, `FIRST_RULES`, `MAX_NUMBER`; web `settings-numbering.tsx`.
2. **Now:** new businesses start with `INV/26-27/00001`, 15 characters. Existing ones keep theirs and see a warning in Settings.
3. **To reproduce:** a business from before today without its own rule gets `INV/MAIN/26-27/00001`, 20 characters.
4. **Correct:** at most 16 characters, unique in the financial year. Source: CGST Rules, rule 46(b), read at CBIC.
5. **Cause:** the old standard included the branch code.
6. **Correction:** done for new businesses. **Issued bills are never renumbered.**
7. **Database:** none.
8. **Tests:** exist (`stock-and-gst.test.ts:191,202`, `numbering.test.ts`). Missing: a rule that passes 16 characters only when the number grows, for example after 99,999.
9. **Customers:** existing businesses must change the setting themselves, best at the start of a month or on 1 April. **Accountant:** what to do about longer numbers already issued and reported.
10. **Going back:** previous version. Numbers already issued stay valid.
11. **Effort:** done; a mail or notice to existing owners is S and needs its own yes.
12. **Depends on:** nothing.

## 5. Input GST from suppliers without a GSTIN: live
1. **Where:** `purchase.service.ts`, `supplierTax()` line 62; web `buy/lines.tsx`; phone `features/receiving/draft.ts`.
2. **Now:** without a supplier GSTIN the rate is 0, and a typed rate is refused with an explanation.
3. **To reproduce the old fault:** supplier without a GSTIN, item with 18%, goods for 1,000. Old: 180 input GST and a payable of 1,180.
4. **Correct:** cost 1,000, payable 1,000, no credit.
5. **Cause:** the item's rate was used for every supplier.
6. **Correction:** done. **A GSTIN alone does not prove a credit.** The conditions of section 16(2) and what is missing are in [STAGE_1_GST_LEGAL_RULES.md](STAGE_1_GST_LEGAL_RULES.md) part B, the steps in [STAGE_1_GST_IMPLEMENTATION_PLAN.md](STAGE_1_GST_IMPLEMENTATION_PLAN.md).
7. **Database:** none here. The next step (our own customer has no GSTIN) needs one column.
8. **Tests:** exist (`stock-and-gst.test.ts:166,181`).
9. **History:** untouched. Affected receipts can be listed: GST above 0 and no supplier GSTIN.
10. **Going back:** previous version; phone app 1.1.0 needs the new server.
11. **Effort:** done.
12. **Depends on:** nothing.

**Shoes and clothes** belong here too: 5% up to ₹2,500 a piece, 18% above, is live and checked against Notification 9/2025. The limit is still a constant in `packages/shared/src/billing/gst.ts`. A table with dates is step 5 of the GST plan. **Accountant:** prices from ₹2,625.01 to ₹2,950 with GST included.

---

## 6. Cancelling a bill that has a delivery note: OPEN
1. **Where:** `modules/sales/sales.service.ts`, `voidSale()` line 675; `modules/sales/dispatch.routes.ts`, `/dispatch/:id/dispatch`, `/deliver`, `/cancel`.
2. **Now:** the bill becomes void and the stock comes back. The delivery note stays "prepared", "dispatched" or "delivered", and can still be sent out.
3. **Reproduce:** bill for a customer, create a delivery note, cancel the bill, open Dispatch.
4. **Correct:** a cancelled bill has no live delivery note. Goods that already left are not put back in stock by a click.
5. **Cause:** `voidSale()` never reads `deliveryChallan`. The later steps of a note check its own state only, not the bill. A **new** note for a void bill is already refused (`status: { not: 'void' }`).
6. **Correction, inside the same transaction and row lock:**
   - A note that is **dispatched or delivered** refuses the cancelling: "Goods left with challan DC/… . Cancel the challan when they are back, or make a return."
   - A note that is only **prepared** is cancelled together with the bill, with the reason and an entry in the audit log. The change is conditional on "prepared", so a note loaded at the same second wins or loses cleanly.
   - `/dispatch` and `/deliver` also refuse a note whose bill is void.
   - If the note has an e-way bill number, the message says that it must be cancelled on the government portal too. **Accountant:** time limit for that.
7. **Database:** none. `cancelReason` and `cancelledAt` exist.
8. **Tests:** D6-1 to D6-7.
9. **History:** old cases are not changed. A read-only list "cancelled bills with an open note" lets the shop decide. Today a note that is not delivered can already be cancelled by hand.
10. **Going back:** previous server version. Cancelled notes stay cancelled.
11. **Effort:** S.
12. **Depends on:** nothing. Sales orders use the same function (`undoOrderBill`), so they are tested with it.

## 7. Dates in CSV files around midnight: OPEN
1. **Where:** `lib/csv.ts:6`, `csvCell()`. Same fault: `modules/customization/customization.routes.ts:227` (its own copy writes UTC **times**), and file names in `report-kit.ts:46`, `exports.ts:27`, `customization.routes.ts:243`.
2. **Now:** a bill of 1 January, 02:00 IST is written as 31 December.
3. **Reproduce:** bill between 00:00 and 05:30, export the sales register.
4. **Correct:** the date in India, the same as on the bill.
5. **Cause:** `toISOString()` gives the date in UTC, 5 hours 30 minutes behind.
6. **Correction:** one helper `businessDay(date)` that formats in the business time zone with `Intl`, used in all these places; the second copy of `csvCell` goes. Pure date columns are stored as midnight UTC, which is 05:30 in India on the same day, so they stay right.
7. **Database:** none.
8. **Tests:** D7-1 to D7-5.
9. **History:** stored data is right; only files were wrong. **Files sent to an accountant before may have bills on the wrong day,** even in the wrong month. Totals of a file are not affected.
10. **Going back:** previous version.
11. **Effort:** S.
12. **Depends on:** nothing. Do it before 10, which writes the same file.
- **Not yet checked:** other uses of the UTC date outside CSV, for example `restaurant.routes.ts:172`, `salon.routes.ts:121`, `agriculture.routes.ts:576`, `support.service.ts:60`. They need their own look.

## 8. Two browser tabs: OPEN
1. **Where:** web `apps/web/src/lib/api.ts:79`, `refreshOutcome()`; server `lib/auth-tokens.ts:110`, `rotateSession()`; `modules/core/auth.routes.ts:167`.
2. **Now:** two tabs whose short pass has run out both renew with the same cookie. The second is taken for a thief: the whole session ends, **and its answer deletes the new cookie of the first tab**.
3. **Reproduce:** sign in, open two tabs, wait 15 minutes, use both at once.
4. **Correct:** both tabs go on. A stolen, used token still ends the session.
5. **Cause:** "one renewal at a time" holds inside a tab only (`s.refreshing` is a variable of the page).
6. **Correction, in the browser only:** the renewal runs inside `navigator.locks.request('gdf-refresh-<realm>')`, which all tabs of the website share. The second tab waits, then renews with the new cookie. The server and its protection stay **exactly as they are**.
   - The wait has a limit (the existing 20 seconds), so that a frozen tab cannot block the others.
   - The bare address forwards to www (checked today), so all tabs share one lock.
   - A browser without this function behaves as today.
   - **Not recommended now:** a grace time on the server. If ever wanted: within 10 seconds answer "try again" **without** a token and without ending the session. That delays the alarm for real theft by up to 10 seconds and needs the owner's yes.
7. **Database:** none.
8. **Tests:** D8-1 to D8-6. The existing tests for theft must stay unchanged (`auth.test.ts:86,103`).
9. **Customers:** nobody has to sign in again because of the release.
10. **Going back:** previous website version.
11. **Effort:** S.
12. **Depends on:** nothing.
- **Remains:** if the answer to a renewal is lost on the way, the next try looks like theft and the person must sign in. The same holds for the phone. How often this happens is unknown.

## 9. Closing a stock place that holds stock: live
1. **Where:** `modules/core/org.routes.ts`, change of a warehouse.
2. **Now:** refused while anything other than zero lies there or a transfer is unfinished.
3. **To reproduce the old fault:** archive a place with 5 pieces through the interface for programs.
4. **Correct:** goods never disappear from the lists.
5. **Cause:** no check of the stock.
6. **Correction:** done, with a lock on the place.
7. **Database:** none.
8. **Tests:** exist (`stock-and-gst.test.ts:151`). Missing: goods arriving in the same second. The lock covers the place, not a stock movement that starts meanwhile.
9. **History:** places closed earlier with stock are not reopened. A read-only list can show them.
10. **Going back:** previous version.
11. **Effort:** done; the missing test is S.
12. **Depends on:** nothing.

## 10. Sales register above 20,000 bills: OPEN
1. **Where:** `modules/reports/reports.routes.ts:76`, `buildSalesRegister()`; `exports.ts` uses the same function; web `ReportsPage.tsx` (its footer adds up the rows it received); phone `app/reports/[key].tsx`.
2. **Now:** the oldest 20,000 bills are read and only they are added up. Nothing tells the user.
3. **Reproduce:** not done. Needs a test business with 20,001 bills.
4. **Correct:** totals cover every bill. The screen shows pages. The file holds every row or does not appear at all.
5. **Cause:** `take: 20000` and a sum over the rows that were read.
6. **Correction:**
   - **Totals and number of rows** by the database over the whole period.
   - **Screen:** pages of 200, sorted by date and id, continuing after the last row and not by counting. New answers carry `total` and `next`. The footer uses the totals of the server.
   - **File:** read in blocks of 2,000 from one consistent snapshot (`REPEATABLE READ`, read only). At the end the rows and their sum are compared with the totals. A difference makes the export fail with a message.
   - **Older apps** ask without a page. They get up to 20,000 rows as today, but the right totals and `truncated: true`.
   - **A download directly from the page** of more than 20,000 rows is refused and points to the background export.
7. **Database:** no change of tables. The index on business and date exists. Whether an index with the id is needed must be measured.
8. **Tests:** D10-1 to D10-8.
9. **History:** stored bills are right. **Totals read or filed from a period with more than 20,000 bills may have been too low.** None is known.
10. **Going back:** previous version.
11. **Effort:** M.
12. **Depends on:** 7 (same file). Together with 11 where possible.
- **The same silence elsewhere:** other reports stop at 2,000 or 5,000 lines (`trade-reports.ts`, `stock-trade-reports.ts`, `wholesale-reports.ts`), and the download of form answers at 20,000. The account page stops at 2,000 lines but shows the right totals. First step for all: say "the first 5,000 of 7,312 are shown".
- The purchase register has no limit. It is complete, but could use much memory.

## 11. Exports stuck after a crash: OPEN
1. **Where:** `modules/jobs/runs.service.ts`, `startTrackedJob()` line 67, job `job.run`; `lib/jobs/queue.ts`; `schedules.ts`.
2. **Now:** without Redis, jobs live in the memory of the server. After a crash or restart the rows stay "queued" or "running" for ever. Five of them block the person with "You already have 5 exports in progress".
3. **Reproduce:** not done. Start an export, end the server process hard, start it again.
4. **Correct:** a dead export is recognised, ended with a clear message, and never blocks. A living one is never touched.
5. **Cause:** no sign of life and no clean-up. Also, a run that is already running can be claimed a second time (`status: in ['queued','running']`), and the end of a run is written without checking who it belongs to.
6. **Correction:**
   - **Sign of life:** while a run works, `updatedAt` is renewed every 20 seconds.
   - **Clean-up** at the start of the server, every 5 minutes, and for the person's own runs before the limit of five is checked. "Running" without a sign of life for 2 minutes becomes "failed": "The server restarted. Start the export again." "Queued" gets 15 minutes.
   - **No automatic restart.** The person starts again, so there are no double files.
   - **Token against late workers:** `attempts` rises with each claim. Progress, end and failure are written only if `attempts` is still one's own and the run is still running. A worker that comes back late changes nothing, and its file is deleted.
   - A run that shows signs of life cannot be claimed again.
   - During a release the old and new server overlap for a short time. The sign of life protects the old one's work.
7. **Database:** none. `updatedAt`, `attempts` and an index on the state exist.
8. **Tests:** D11-1 to D11-8.
9. **History:** rows stuck today end as "failed" at the first clean-up. **This changes the state of old export records.** No business data is touched.
10. **Going back:** previous version; "failed" rows stay.
11. **Effort:** S to M.
12. **Depends on:** nothing. Best before 10, which makes exports longer.

---

## Order of work
| Step | Content | Why |
|---|---|---|
| A | 7 and 8 | Small, separate, met every day |
| B | 6 | Small, touches stock |
| C | 11, then 10 | Longer exports need safe jobs first |
| D | Gaps in 2, 4, 9; the notice about cut lists | Small |

Each step is its own merge request with its own yes.
