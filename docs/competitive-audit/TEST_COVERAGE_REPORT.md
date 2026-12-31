# Tests: what they prove and what they do not

## Run on 31 December 2026

| Tests | Result | Where |
|---|---|---|
| Server | 880 passed, 3 skipped, in 92 files | Test computer, real PostgreSQL, branch with the new sign-up questions |
| Phone app | 248 passed in 23 files | Pretended server, no real phone |
| Shared code | 127 passed in 16 files | |
| Website | 118 passed in 14 files | |
| Browser, chosen parts | 24 passed, 1 skipped: sign-up, invitation, trades, homepage, menus | Chrome |
| All of GitHub's checks for request 18 | Passed; phone and server parts skipped because nothing in them changed | GitHub |
| Defects reproduced for this audit | 9 of 9 tried | Temporary test, not kept in the project |

The three skipped server tests are two speed tests with much data and one for a job system we do not use (Redis). The skipped browser test needs a mail program.

## Well covered

Money sums, tax, offers; double entry; repeated requests; selling the last piece from several tills; separation of businesses; rights and branches; plan limits; subscription billing with a pretended Razorpay; shoes, dairy and dealer orders.

## Gaps that hid the defects

| Missing test | Defect it would have caught |
|---|---|
| Count while selling | 1 |
| Stock value against the books after **every** kind of movement, in random order | 2, 3 |
| Invoice number form | 4 |
| Buying from an unregistered supplier | 5 |
| Cancelling a bill with a delivery note | 6 |
| Times between midnight and 05:30 in files | 7 |
| Two tabs renewing at once | 8. A present test expects the sign-out, as protection against theft |
| Reports with more than 20,000 bills | 10 |

**The most useful single test:** make hundreds of random purchases, transfers, returns, counts and sales, and compare stock, stock value and books after each. It would have found 1, 2 and 3.

## Thin or missing

| Area | State |
|---|---|
| Real phones, printers, scanners, scales | Never tested, as far as the papers show |
| Workshop, education, clinic, salon, real estate | 3 tests each |
| Delivery notes 2, print designer 1, recipes 1 | Thin |
| HSN summary, item sales, purchase register | No test names them |
| Safari and Firefox | Only Chrome is tested |
| 12 written phone walk-throughs | Not run automatically |
| Speed on the hosted server | One measurement, on a Mac: 74.6 bills a second |

## Advice, in order

1. The random stock and books test, together with the fixes 1 to 3.
2. One test for each other defect, written before its fix.
3. The device test plan on one Android phone and one iPhone, with a receipt printer and a scanner.
4. Safari in the browser tests: many owners use iPhones and Macs.
5. A speed test with 100,000 items and two years of bills on a copy of the hosted system. Never on live.
