# Stage 1: test results

31 December 2026, on this computer, with a separate test database. Only tests that really ran are listed as passed. GitHub's own checks have not run, because the branch is not pushed.

## Final results

| Tests | Passed | Failed | Skipped |
|---|---|---|---|
| Server, all | 919 | 0 | 3 |
| Shared rules, all | 138 | 0 | 0 |
| Website units, all | 118 | 0 | 0 |
| Phone app, all | 253 | 0 | 0 |
| Browser, all, desktop and phone size | 107 | 0 | 0 |

The three skipped server tests are one in `jobs.test.ts` and the two speed measurements, which this run does not switch on.

Types, lint, the API description, the exported database layout and the repository rules: no errors. Server and website build. The phone app's program files for iPhone and Android were produced; **no installable app was built.**

## The required cases

"S" is `apps/api/test/shop-without-gstin.test.ts`.

| Case | Where | Result |
|---|---|---|
| Registered shop, unregistered supplier | S: full price is the cost, a typed rate is refused | Passed |
| Shop without GSTIN, unregistered supplier | S: the same | Passed |
| Registered shop, regular supplier | S: credit as before, cost without GST | Passed |
| Shop without GSTIN, regular supplier | S: no credit in books or report, bill unchanged | Passed |
| Supplier under composition | S: a bill at 0% stays 0% for both kinds of shop | Passed. The scheme itself is not known to the app |
| Reverse charge | S: an unregistered supplier's purchase uses no reverse charge account. Existing freight tests | Passed |
| Totals and journal | S: every case; plus 70 random steps of purchases, sales, returns and cancellations with changing registration, where report and books must agree | Passed |
| Return and cancellation, also after a change of registration | S | Passed |
| IGST, cess, free pieces, batches, serial numbers, services | S | Passed |
| Expenses, projects, trips, crops, contractor bills | S | Passed |
| Staff claims | `hr-completeness.test.ts` | Passed |
| Receipts from before this version | S: keep "credit" | Passed |
| One business cannot see or return another's purchase | S | Passed |
| Shoe quotation | `stock-and-gst.test.ts`, two tests | Passed |
| Notices for price and HSN | `gst.test.ts`, three tests | Passed |
| Website | `p12-shop-without-gstin.spec.ts`, three tests in two sizes | Passed |
| Phone app | GRN-030, GRN-031, ITEM-040 | Passed |

## Proof that the tests find the fault

The new server tests were also run against the old program. Ten failed, as they should, for example:

| | Old program | Right |
|---|---|---|
| Credit of a shop without GSTIN | ₹180.00 | ₹0 |
| Value of its stock | ₹600.00 | ₹708.00 |
| An expense with GST | ₹1,000.00 | ₹1,180.00 |

Three of those ten failures came at least partly from how the test was prepared for the old program (the old program does not know the new column, and one test lacked a field). They are not counted as proof. The quotation test also failed on the old program, with the false rate change.

## Runs that failed on the way

1. **One server test failed once.** In a full run while the phone app was being built on the same computer, "leaves a bill either cancelled or returned, never both" ended with an error on an ordinary sale. Four unrelated tests in four files stopped for about 26 seconds at the same moment, longer than the 20 seconds one booking may take. Normally this test needs 0.35 seconds. It then passed four times by itself and in the full run without other work. This points to the computer, not to the program, but the cause of the stall was not found.
2. **37 browser tests failed at once** because one of three test websites had not started. They were run again on a working one, and all passed.
3. **The new quotation test in the browser failed three times** because of mistakes in the test itself. The page was right.

## Not tested

- Real phones, and the phone app against a real server with this version.
- The live database and website.
- Many users at the same time. The change adds one small query per purchase or expense; its speed was not measured.
- GST returns on the government portal.
- From the earlier test plan: F12 (return of a pair sold at 18% after its price fell) and F13 (return of one of three pairs with a bill discount). The program for returns was not changed here.
