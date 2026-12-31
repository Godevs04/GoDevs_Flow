# Stage 1: consolidated release plan

31 December 2026. For the owner. Nothing in this plan has been executed on live. The live database was only read.

## 1. Where things stand

| Work | Branch | Commit | State |
|---|---|---|---|
| GST of shops without a GSTIN | `fix/gst-unregistered-shops` | `4c398ba` (3 commits kept) | Pushed, merge request 21 open, checks green, not merged |
| CSV dates | `fix/csv-dates` | `cf6c978` | Pushed, merge request 22 open, not merged |
| Sign-in with two browser tabs | `fix/two-tabs` | `b0c61e8` | Pushed, merge request 23 open, not merged |
| Cancelling a bill with a delivery note | `fix/bill-with-delivery-note` | `f085e5e` | Pushed, merge request 24 open, not merged |
| Stuck exports | `fix/stuck-exports` | `6a94d44` | Pushed, merge request 25 open, not merged |
| Complete reports | `fix/complete-reports` | `7a58673` | Pushed, merge request 26 open, not merged |

All start from `711ae12`, which is `main` today. Only the GST branch changes the database.

## 2. Order

**A merge is a deployment.** Render and Vercel publish `main` by themselves, and their settings stay as they are. So each yes to a merge is also a yes to its deployment.

| Step | What | Why here |
|---|---|---|
| 1 | `fix/csv-dates` | Small. Needed by step 5 |
| 2 | `fix/two-tabs` | Website only. Depends on nothing |
| 3 | `fix/bill-with-delivery-note` | Depends on nothing |
| 4 | `fix/stuck-exports` | Needed by step 5 |
| 5 | `fix/complete-reports` | Contains steps 1 and 4. After them, its request shows only its own change |
| 6 | Live database: backup, check, migration | Must come before step 7 |
| 7 | GST, merge request 21 | Last, because it is the only one that cannot be taken back without limits |

One step at a time: merge, wait for the deployment, check live, then the next.

**Dependencies.** Step 5 needs 1 and 4. Step 7 needs 6. Steps 2 and 3 can move freely. GST and complete reports touch the same three files; Git joins them without a conflict. All six were joined on a local trial branch without any conflict.

GST could go first instead if you want it sooner. Today it affects very few purchases, so waiting costs little.

## 3. The database change (steps 6 and 7)

The migration `20270102090000_purchase_tax_use` adds one column, `taxUse`, to `purchase_receipts`. Its value for all old rows is `credit`, which is how they were booked.

Tried today with the real migration tool on a local copy in the same state as live:

| Check | Result |
|---|---|
| Duration, with the security rules step | 0.25 seconds |
| 295 tables with 204,976 rows, before and after | Identical |
| Table busy during the migration | Gives up after 5 seconds, nothing changed |
| Separation of businesses | 280 rules before and after |

Tried earlier: the old server works with the new column. The new server fails without it. **So: database first, then merge.**

Sequence for step 6, each part only after your yes:

1. Take a fresh backup of live.
2. Restore it into a separate database and compare every table with live.
3. Compare again right before the migration. New rows are listed, not overwritten.
4. Run `hosted-db.mjs migrate --backup <folder> --together`. All of it succeeds, or none of it.
5. Compare all tables again, check the server, and report. Then stop.

The newest backup is from 31 December, 12:51 IST. It is not enough: a fresh one is needed on the day.

## 4. Going back

| Step | How | Limit |
|---|---|---|
| 1, 2, 5 | Take the merge back | None. No data is written differently |
| 3 | Take the merge back | Delivery notes already cancelled with their bill stay cancelled, which is right |
| 4 | Take the merge back | Exports already marked as failed stay so. They can be started again |
| 6 | Leave the column. The old server ignores it | Never restore the backup over live: later bills would be lost |
| 7 | Take the merge back, keep the column | **Purchases booked as cost after step 7:** the old version shows their GST as credit in the GST summary and books a return of them wrongly. Cancelling stays right. Better to repair forward than to go back |

If step 7 must go back, first list all purchases with `taxUse = 'cost'`, and make no returns on them until the new version is live again.

## 5. Tests

**Before each merge:** the checks on GitHub are green, the request has your approval, and `main` has not moved in between.

**Results on this computer, all six branches together:**

| Part | Result |
|---|---|
| Server | 950 passed, 3 skipped |
| Shared rules | 138 passed |
| Website | 123 passed |
| Phone app | 257 passed |
| Browser | 113 passed, 3 skipped |
| Types, style, generated files | Clean |

The three skipped browser tests need a test mailbox and a pretend Razorpay, which were not set up here: confirming a mail address, paying for a plan, and a refund. The three skipped server tests are also not counted as passed.

The first browser run had two failures in `p8-wholesale.spec.ts`. The test data had been used in earlier runs, and these tests only work once per data set. On fresh data they pass, and the numbers above are from a full run on fresh data.

Merge request 21 alone: all checks on GitHub are green.

**Each fix by itself.** Every new test was also run on the old code, to prove that it finds the defect.

| Defect | Files | New tests | On the old code |
|---|---|---|---|
| CSV dates | 5 | 5 server | 4 fail |
| Two tabs | 3 | Website tests and 2 in the browser | All ten tabs signed out |
| Bill with delivery note | 11 | 10 server, 2 phone, 2 browser | 8 of 10 server tests fail |
| Stuck exports | 9 | 10 server, 1 browser | 9 of 10 server tests fail |
| Complete reports | 20 | 8 server, 2 phone, 1 browser | All 8 server tests fail. They also ask for the new totals, so this is stricter than the defect alone |

With 100,000 bills the first page of the sales register took 42 ms. The whole file took 0.5 seconds and 93 MB of memory. Its sums equal the totals. Render's free server is slower than this computer.

The full set ran on the joined code, not on each fix branch alone. GitHub runs it for each merge request.

**After each merge, on live, without writing data:**

| Step | Check |
|---|---|
| All | Server answers, sign-in page opens, website shows the new version, no new errors in the Render log |
| 1 | CSV of a day with bills after midnight shows the right day |
| 2 | Two tabs stay signed in for more than one renewal |
| 3 | The cancel window opens and explains itself. Do not press the button |
| 4 | One export finishes |
| 5 | Totals in the sales register equal the file |
| 7 | GST summary of a registered shop is the same as before |

Checks 1, 2, 4 and 5 need a demo shop on live. An export writes one entry in the list of exports, so it needs your yes.

**Not tested:** real phones, live, many users at once, and the live server's memory.

## 6. What live shows today

Read on 31 December 2026. The figures and the businesses behind them are confidential. They are in the owner's private copy, not in this repository.

In short: the GST and date defects touch very few records, and no business had reports or exports that were cut or stuck. The owner has the list for the accountant.

**How it was read.** Live has no login that can only read. The provider refused a switch to PostgreSQL's own reader role, and making a new role would be a change. So the owner login was used, as decision G allows ("if available"), in a session and a transaction that the database held to read-only. A real read-only login for the future needs its own yes.

The queries are in `STAGE_1_READ_ONLY_COUNTS.mjs`. They use SELECT only and print counts and shortened IDs. They print no names, addresses, GSTINs or bill numbers.

## 7. Mail about invoice numbers

The draft is in `STAGE_1_INVOICE_NUMBER_MAIL_DRAFT.md`. The rule is for registered businesses, so only registered customers are possible recipients. Nothing was sent.

The mail depends on no merge: the setting it explains is already live. The GST change (step 7) needs no mail; a customer it touches should be told personally.

## 8. iPhone test build 1.1.0 (8)

| Point | Found |
|---|---|
| Build | Valid, in internal testing, runs from iOS 16.4, ends on 31 March 2027 |
| Version page in the App Store | **Still says 1.0**, rejected on 25 December, with build 5 |
| Fits together? | **Not yet.** Build 8 can only be chosen after the page says 1.1.0 |
| Release | Set to "after approval": Apple's yes would publish the app at once |

Before the next submission: change the page to 1.1.0, choose build 8, answer Apple's open points, and choose manual release if you want to decide the day. Nothing was changed or submitted.

Build 8 does not contain the phone changes from these six branches. It gets the same kind of answers from the new server as before; this was not tried on a phone. The phone changes need a new build later, with its own yes.

## 9. Still open

- Two lists on the screen still stop at a fixed number: contractor bills (1,000) and property commissions. They were not part of the approval.
- Some screens still use the day by world time instead of Indian time: restaurant, salon, services, farm, support and staff.
- Reports with one row per item or dealer have no pages yet. They are complete, but a very large shop would load them slowly.
- Waiting for the accountant: composition suppliers, reverse charge, credit until the supplier files, old entries, and long numbers already issued.

## 10. Approvals still needed

Each is a separate yes.

1. Done on 31 December 2026: the five fix branches are pushed, merge requests 22 to 26.
2. Merge and deploy step 1, then 2, 3, 4 and 5, one by one.
3. Fresh backup of live, restored and compared.
4. The migration on live.
5. Merge and deploy merge request 21.
6. Mail: text, recipient, date, and what it says about old bills.
7. Later: App Store page to 1.1.0 and submission, and a new phone build.

**Not done, as you asked:** no merge, no deployment, no migration on live, no renumbering, no change to old journals, plans, prices, trades, Render or Vercel, and no mail.
