# Phase Zero: report

31 December 2026. For the owner. It covers steps 1 to 10 of "How to start" and parts 4.1 to 4.5 of the programme.

**The owner's nine points of the same evening are answered in the [acceptance report](PHASE_ZERO_ACCEPTANCE_REPORT.md).** Where the two differ, that one is newer.

## In short

- **The program is ready:** every test passes on main joined with all requests. Nothing was skipped.
- **All 11 wrong results are corrected and live.** The last one, GST for shops without a GSTIN, followed on 31 December in the evening (request 21, with its database step).
- **What is left needs you:** four safety settings, the server's log and the accountant's answers.
- No new function was started.

## What we need from you

| # | Decision | Our advice |
|---|---|---|
| 1 | Fresh backup of live, then the small database change, then merging request 21 | **Done on 31 December, 20:53**, with your yes |
| 2 | GitHub: allow a merge only when "5. CI summary" is green | Yes. Today a request with failed tests can be merged |
| 3 | Switch on the nightly backup | Yes, before the first paying customer. It is built and has never run |
| 4 | Render and Vercel: publish by hand, not at every merge | Yes, both together. Then a merge can no longer overtake its database step |
| 5 | A free service that reports errors | Yes. Today customers would find faults first |
| 6 | Read the Render log since 28 December | Before 3 January; the host keeps it for about seven days |
| 7 | Send the nine GST questions to the accountant | Yes. Old records stay untouched until the answer |
| 8 | Accept Phase Zero | – |

You can do 2, 3, 4 and 6 only yourself, in your own accounts. How: [deployment controls](../infrastructure/DEPLOYMENT_CONTROLS.md), [nightly backup](../infrastructure/NIGHTLY_BACKUP.md).

## The 11 defects, looked at again

Old reports were not trusted. Each defect has a test that fails on the old program and passes on today's.

| # | Defect | Request | Test | On live |
|---|---|---|---|---|
| 1 | Count while the shop sells | 20 | stock-and-gst, p11-stock-and-gst | Published. Not tried there |
| 2 | Stock value with goods on the way | 20 | stock-and-gst | Published. Not tried there |
| 3 | Stock value after a return to the supplier | 20 | stock-and-gst | Published. Not tried there |
| 4 | Bill number too long | 20 | numbering, stock-and-gst | Published. Not tried there |
| 5 | Input GST: supplier without a GSTIN | 20 | stock-and-gst | Published. Not tried there |
| 5b | Input GST: **shop** without a GSTIN | 21 | shop-without-gstin, p12 | Published. Not tried there |
| 6 | Cancelled bill, open delivery note | 24 | p13-bill-and-challan, dispatch | Published. Cancelling was not tried there |
| 7 | Wrong day in files | 22 | csv-dates | **Seen working** |
| 8 | Two tabs sign each other out | 23, 27 | p13-two-tabs, p14 | **Seen working** |
| 9 | Closing a stock place with goods in it | 20 | stock-and-gst | Published. Not tried there |
| 10 | Reports above 20,000 bills | 26 | complete-reports, p13 | **Seen working**, with few bills |
| 11 | Stuck exports | 25 | jobs-stuck, p13 | Published. No stuck export there |

"Not tried there" is on purpose: it would need test records on the live system.

**Found on the way:** the sizes of a shoe could change places in an order after an edit. Amounts and quantities were right. Corrected in request 29, merged on 31 December. The new order is proven by tests; it was not seen on live, because the review shop has no products with sizes.

## GST request 21

| Asked in 4.1 | Result |
|---|---|
| Shop without a GSTIN: GST is part of the cost | Passed |
| Registered shop: credit as before | Passed |
| Stock value, returns and cancellations follow the first posting, also after a change of registration | Passed, also in 70 random steps |
| Expenses, trips, crops, projects, claims, contractor bills | Passed |
| Old records unchanged, businesses separate | Passed. 833 lines of totals of 21 businesses were the same before and after the migration |
| Texts on website and phone | Passed on the website and in phone tests. **The phone needs a new build** |
| The migration | Adds one column, 0.25 seconds. Today's server works with it; the new server fails without it. **So: database first** |

**Going back has a limit.** The old server ignores the new column. It would count the GST of purchases booked as cost as credit in the GST summary, and book a return of them wrongly. After going back, no such purchase may be returned until the new version is live again. Repairing forward is better.

Still missing by law: [the remaining gaps](../competitive-audit/STAGE_1_REMAINING_GST_GAPS.md). The most important: a shop under the composition scheme gets credit it may not take.

## Old GST records

Read only, nothing changed. Confirmed and possible cases are kept apart in [the review](../competitive-audit/STAGE_1_HISTORICAL_GST_REVIEW.md); figures of customers are not in this repository. No correction before the accountant and you agree.

## Safety of the live system

| Asked in 4.4 | Found | Judgement |
|---|---|---|
| Render | The file says "publish by hand". In fact it publishes at every merge | **Open** |
| Vercel | Publishes at every merge | **Open** |
| GitHub | One approval is needed, main cannot be deleted or overwritten. **No check is required**, and an approval stays valid after new commits | **Open** |
| Order of database and program | Kept by hand; worked on 28 and 31 December. New: a server that lacks its database step does not start | Better. [How](../infrastructure/DEPLOYMENT_CONTROLS.md) |
| Making a backup | By hand. The nightly job ran no night: it is switched off | **Open** |
| Restoring a backup | Two were restored today, the second one right before the database step: every table matches | Good |
| Copy of the stored files | None | **Open** |
| Alerts | None. Errors stand only in the server's log | **Open** |
| Log of the server | Not readable from here | **Open**, owner |
| Database and server | Both answer: `healthz` and `readyz` 200 | Good |
| Jobs and exports | Tested, also with Redis. They run while the server is awake; a monitor keeps it awake (seen in the log) | Good |
| Sign-in | Tabs work. Owners have no second step at sign-in | USR-11, later module |

## Tests

Main `5afb748` joined with requests 21, 24 and 29, on a test computer.

| | Passed | Failed | Skipped |
|---|---|---|---|
| Server | 956 | 0 | 0 |
| Shared rules | 139 | 0 | 0 |
| Website units | 126 | 0 | 0 |
| Phone app, pretended server | 257 | 0 | 0 |
| Browser | 117 | 0 | 0 |

Types, lint, generated papers, migrations against the described database, and all builds: no error. Packages: no high risk, 11 moderate and 2 low. Formatting: the project has no such check. Details: [regression matrix](../qa/REGRESSION_TEST_MATRIX.md).

**One failure on the way:** the mail test failed once, because the test server used a port that Node refuses. With another port it passed.

**GitHub:** the browser part of request 24 failed twice for reasons outside that request: a test that found two buttons of the same name, and the order of sizes. Both are repaired in request 29.

**Not tested:** real phones, printers and scanners; Safari and Firefox; many people at once on the hosted server; a real payment; a real shop.

## Where reports and program disagreed

| Paper | Said | Is |
|---|---|---|
| Technical debt | Defects 6, 7, 8, 10, 11 open | See the table above |
| Function list | 11 functions broken | 2 at most; the tracker has today's state |
| Release plan, implementation report | Nothing pushed or merged | Requests 21 to 30 are merged |
| Regression results | GitHub's checks have not run | They ran and are green for request 21 |
| `render.yaml` | Publish by hand | Publishes by itself |
| Code of Footwear and Dairy | "Pilot" | Open for everybody, by your order; the setting on live counts |

The old papers stay as they were. From now on the [tracker](../product/COMPETITIVE_FEATURE_TRACKER.md) and the [release log](IMPLEMENTATION_RELEASE_LOG.md) count.

## What was written

[Tracker](../product/COMPETITIVE_FEATURE_TRACKER.md) with 298 functions · [36 trades](../product/INDUSTRY_COVERAGE_MATRIX.md) against 48 public pages of LOGIC ERP · [dependencies](../product/ERP_MODULE_DEPENDENCY_MAP.md) · [shared modules](../product/SHARED_MODULE_ARCHITECTURE.md) · [work of each trade](../product/INDUSTRY_WORKFLOW_SPECIFICATIONS.md) · [regression matrix](../qa/REGRESSION_TEST_MATRIX.md) · [module gate](../qa/MODULE_ACCEPTANCE_REPORTS/README.md) · [technical decisions](../architecture/TECHNICAL_DECISIONS.md)

## After acceptance

Your order begins with the shared foundation. **We suggest as its first module: moving in** (ACC-05, INT-10, ITM-10): import of customers, suppliers and what they owe. Without it, no shop can leave its old software, and every later module gains from the import. It would start with its scope for your approval, not with code.
