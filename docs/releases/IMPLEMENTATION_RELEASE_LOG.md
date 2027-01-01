# Release log

What was released, who approved it, and what was seen on live. One line for each merge request. Built functions are in the [tracker](../product/COMPETITIVE_FEATURE_TRACKER.md), test results in the [regression matrix](../qa/REGRESSION_TEST_MATRIX.md).

**A merge into `main` is a publication**: server and website follow by themselves within minutes. Times are Indian time.

## Requests

| Request | Content | Tracker | Approved | Merged | Database | Seen on live |
|---|---|---|---|---|---|---|
| 11 to 15 | Phone corrections, Footwear and Dairy, wholesale, safe migration, storage | several | Owner, 28 Dec | 28 Dec | Two migrations, before the merge | [Evidence](../professional-wholesale/08-RELEASE-EVIDENCE.md) |
| 16, 17 | Footwear: wording and sign-up | ORG-02 | Owner, 31 Dec | 31 Dec, 12:08 and 12:38 | – | Sign-up opened, read only |
| 18 | Plan box: arrow over the text | – | Owner, 31 Dec | 31 Dec, 13:27 | – | Page looked at |
| 19 | Questions at sign-up for every trade | ORG-02 | Owner, 31 Dec | 31 Dec, 14:11 | – | Questions looked at, nothing sent |
| 20 | Stock and GST: defects 1 to 5 and 9; phone app 1.1.0 | STK-06, STK-16, STK-17, POS-10, POS-16, ORG-06 | Owner, 31 Dec | 31 Dec, 15:12 | – | Pages open. **The corrected sums were not tried on live**; that would need test records there |
| 23 | Tabs take turns to renew the sign-in | TEC-10 | Owner, 31 Dec | 31 Dec, 17:37 | – | **Yes:** three tabs renewed together, all stay signed in |
| 25 | Stuck exports | DOC-11 | Owner, 31 Dec | 31 Dec, 17:41 | – | Pages and data as before. No stuck export exists there to try |
| 22 | Indian day in files | RPT-12 | Owner, 31 Dec | 31 Dec, 17:42 | – | **Yes:** 0 of 7 lines with a wrong day; 3 before |
| 28 | Audit and papers on several businesses | – | Owner, 31 Dec | 31 Dec, 18:14 | – | No program |
| 27 | A page left while it renews the sign-in | TEC-10 | Owner, 31 Dec | 31 Dec, 18:16 | – | **Yes:** three tabs left pages during the renewal, all stay signed in |
| 26 | Complete reports | RPT-01, APP-07 | Owner, 31 Dec | 31 Dec, 18:18 | – | **Yes:** page by page works; sums as before, and equal to the rows |
| 24 | Cancelling a bill with a delivery note | POS-23 | Owner, 31 Dec | 31 Dec, 18:37 | – | The new window is published; data, sums and sign-in as before. **Cancelling was not tried**, it would change a record |
| 29 | Order of sizes | IND-01 | Owner, 31 Dec | 31 Dec, 20:26 | – | Lists and sales totals as before. The order itself was not seen: the review shop has no products with sizes |
| 21 | GST of a shop without a GSTIN | ACC-31 | Owner, 31 Dec | 31 Dec, 20:53 | `20270102090000_purchase_tax_use`, run at 20:53 before the merge | The new field is there, and every purchase, list and sum as before. A purchase in a shop without a GSTIN was not tried, it would add a record |
| 30 | Papers of Phase Zero | – | Owner, 31 Dec | 31 Dec, 20:48 | – | No program |
| 31 | The server stops when a database step is missing | TEC-10 | Owner, 31 Dec | 31 Dec, 21:55 | – | **Partly:** started cleanly, no error in the log, pages and signed-in reading work. A missing step was tried only on a test system |
| (this one) | A server that lacks its database step does not start | TEC-13 | Not yet | – | – | – |

## Changes on live without a merge

| When | What | Approved |
|---|---|---|
| 31 Dec | Dairy opened for new customers | Owner |
| 31 Dec, 12:52 | Footwear opened for new customers, before the trial in a shop | Owner |

## Phone app

| Version | iPhone | Android | Stores |
|---|---|---|---|
| 1.1.0 (8) | TestFlight, runs out on 31 March 2027 | Not in the Play store | None. The changes of requests 21 and 24 need a new build |

## Backups before a release

| Backup of live | Restored and compared |
|---|---|
| 27 Dec, 17:19 and 28 Dec, 00:02 | Yes, every table |
| 31 Dec, 12:51 | Yes: restored again on 31 December in a separate database, every table matches. The copy was removed |
| 31 Dec, 20:51, the newest | Yes, right after: every table matches. The database step of request 21 was tried on this copy first. The copy was removed |

For the next database step a fresh one is taken on the day.

## A new line needs

The request, the tracker IDs, the approval with its date, the result of the checks, the database step, and what was seen on live. "Not tried" is a valid entry. A guess is not.
