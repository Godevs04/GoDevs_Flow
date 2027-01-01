# Moving in (data migration): acceptance report

1 January 2027 · branch `module/data-migration`, on top of request 32 · tracker ACC-05, INT-10, part of ITM-10

**Asked of the owner:** accept / do not accept. **Open before release:** conditions A10 and A12 (they need files and a shop from outside), a look on real phones, and the database step on live.

## Scope

Asked: [Business data migration](../../product/BUSINESS_DATA_MIGRATION_SCOPE.md), with its nine decisions and the eight changes of the [accounting review](../../compliance/OPENING_BALANCES_ACCOUNTING_REVIEW.md). The owner chose "all as advised" on 31 December 2026.

Left out on purpose: old paid bills, Excel files as such (CSV and pasting instead), batches and serial numbers in the item file, returns and discounts on old bills, GST credit that is "waiting" or "given back" (comes with the GST steps).

## What a shop notices

**Settings → Moving in** leads through six steps. Example: Ravi Stores owes ₹12,500 from two bills in the old program. The list is checked, a question is answered, and it is saved. Ravi's page shows both bills under "From before your start". When Ravi pays ₹4,500 for bill 1044, that bill is settled. Sales, GST and profit do not move.

## What was built

| Surface | Change | Where |
|---|---|---|
| Server | Start date, old bills, import with check and undo, other balances, comparison, finish, open again | `apps/api/src/modules/opening/` |
| Server | Old bills counted in payments, ageing, credit limit, statements, dealer dues, dashboards | sales, purchasing, crm, wholesale, accounting |
| Database | Five new tables, two migrations. **No existing table or row is changed** | `20270103090000`, `20270103100000` |
| Website | Page "Moving in"; old bills on customer and supplier pages; GST question in item import and opening stock; notes in balance sheet and year end | `apps/web/src/app/pages/moving-in/` |
| Phone app | State and comparison, one balance by hand, old bills, payment on one old bill, **paying a supplier** (new on the phone) | `apps/mobile/src/app/moving-in.tsx`, `features/opening.tsx` |
| Guide | New chapter, sample files | [Moving in](../../user-guide/25-moving-in.md) |

## Conditions for acceptance

| # | Condition | Proof | Result |
|---|---|---|---|
| A1 | Large files within 60 seconds on a slow database | 4,000 bills of 2,500 people: check 0.3 s, save 2.7 s, undo 6.0 s, with 5 ms added to every database answer. The test takes two such files | Passed in test. Not measured on the hosted server |
| A2 | Dues equal the books after any order of steps | `opening-random`: 3 orders of 90 steps, compared after every step | Passed |
| A3 | Sales, purchases, GST, HSN, profit unchanged | `opening-finish`, "are the same before and after every opening balance" | Passed |
| A4 | Same file twice, two people, broken connection | `opening-import`, "are saved once", "a repeat after a lost connection" | Passed |
| A5 | Every mistake named with its line | `opening-import`, "every mistake is named with its line" | Passed |
| A6 | Undo restores, and is refused where something builds on it | `opening-import`, `opening-bills` | Passed |
| A7 | Other business, one branch only, no right: refused | "who may" in all three files | Passed |
| A8 | Ageing by the old bill's own date | `opening-bills`, "stand in the ageing at their own age", "dealers" | Passed on the server. The phone shows due dates, tested with made-up answers |
| A9 | Locked period respected | `opening-bills`, `opening-finish` | Passed |
| A10 | Real exports of three common programs | – | **Open.** Usual headings and ways of writing amounts and dates are tested, but no file from a real program was seen. Decision 8 is needed |
| A11 | Earlier tests green, small and large screens | Below | Passed on clean demo data. The page and both lists were also tested at phone size |
| A12 | One real shop moves in on a test system | – | **Open.** Needs a shop |

## Tests

| Set | Passed | Failed | Skipped, and why |
|---|---|---|---|
| Server, all | 1,056 | 0 | 3: two speed tests with very large lists and the queue on Redis run only when asked for |
| Phone app, all | 266 | 0 | 0 |
| Website units and shared rules | 139 and 126 | 0 | 0 |
| Website in the browser, all 119 | 116 | 0 | 3: one needs a mail service, two need a payment provider. The test servers have neither |
| Types and style: server, website, phone app | clean | | |

Found and repaired while testing in the browser: after finishing, every difference was shown as "—"; the comparison and the list of old bills were cut off on a phone; the GST credit was called "not checked" after it was confirmed; an entry by hand for a supplier stood in the list of customers; the sample file had dates after the start.

**Two notes on the browser tests.** In the first run three tests failed. Reports open with "this month", which was empty just after midnight on 1 January. The tests now ask for the last 90 days; that repair is a request of its own, because main has the same weakness. Two wholesale tests pass only once on the same demo data, so the full run was made on a freshly filled database, as on GitHub.

**Found by GitHub, not by us:** the plain SQL copies of the database (`database/sql`) had not been made again after the two migrations. They are now, in parts 1 and 3.

**Not tested:** real phones and simulators (the app was tested by its test programs and packed for iPhone, not looked at on a device), the hosted server and database, files from other programs, a real shop.

## Books and stock

Every balance is booked on the evening before the start against account 3200 "Opening balance equity". Customers in 1100, suppliers in 2000, stock in 1200. Old GST credit waits in an account of its own (1305) and moves to the input credit accounts only when a person has compared it with the portal. Undo books opposite entries on the same day; nothing is deleted.

## Security

One right, *Moving in: opening balances*, and access to all branches. New people from a list also need the right to add them. Only the owner opens a finished move again. Every step is in the change history, without names of customers. Businesses are kept apart by the database, as everywhere.

## Decisions taken while building

The owner should read these.

1. The start date can be tomorrow at the latest.
2. A file with a line that needs a decision cannot be saved until it is decided or left out.
3. The other balances are one list. Saving it again replaces it.
4. Cash cannot be below nothing. A bank account can be overdrawn.
5. Customers, suppliers and stock must be compared before finishing. Anything else that differs or was not compared needs a written reason.
6. The net worth goes to capital only after a start on the first day of a financial year, or after that year is closed.
7. Advances are named under the balance sheet, but its totals are as before. Showing them in lines of their own is a question for a chartered accountant.
8. The phone app can now pay a supplier, because old bills had to be payable there.

## Known limits

- An old bill cannot be lowered for a return or a later discount. The page says so.
- One list: 5,000 lines, about 850 KB.
- The profit of the same year from the old program is a note, not a booking.

## Release

| Needs | State |
|---|---|
| Order of database and program | Database first. The present program runs on the new database, because only tables are added |
| Fresh backup, restored and compared | Not done. Needed right before the live step |
| Way back and its limits | The program can go back. The new tables then stay unused. After a shop has moved in, going back would hide its old bills: then only forward |
| Message to customers | None planned |
| Approval: scope · acceptance · merge · database · publishing | yes, 31 December · open · open · open · open |
