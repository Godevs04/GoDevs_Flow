# Business Data Migration & Opening Balances: scope

31 December 2026. Module 1 of the shared foundation. Tracker: ACC-05, INT-10 and part of ITM-10.

**State: approved by the owner on 31 December 2026,** with our advice on all nine decisions and the eight changes of the [accounting review](../compliance/OPENING_BALANCES_ACCOUNTING_REVIEW.md). Building goes on a branch. Merging, the live database and publishing each need a separate yes.

## 1. Why

A shop that changes to us today can bring its items. It cannot bring its customers, its suppliers, what is owed on either side, or its bank balance. So it must keep the old software open, or start with books that are wrong from the first day.

**After this module** a shop can move in within a day: lists in, dues in, totals compared with the old software, start.

## 2. What exists and what is missing

| Part | Today | Gap |
|---|---|---|
| Items | CSV with check before saving, 5,000 rows, all or nothing | Existing items are never changed. No opening stock with batch or serial number from a file |
| Opening stock | Books stock against account 3200 *Opening balance equity* | Always dated today; no way to give a start date |
| Customers | Typed one by one. A phone number can exist once per business, also on archived customers | No import |
| Suppliers | Typed one by one. **Nothing stops the same supplier twice** | No import |
| What customers owe | Comes only from our own bills | Old bills cannot be entered. A manual journal refuses this account, rightly |
| What we owe suppliers | Comes only from our own purchases | The same |
| Other balances | Manual journal | No guidance, no comparison with the old software |
| Undo | – | None |

## 3. What is in and what is out

**In**
1. Import of customers
2. Import of suppliers
3. Unpaid customer bills and advances from customers
4. Unpaid supplier bills and advances to suppliers
5. Opening balances of the other accounts: cash, bank, loans, capital, GST credit
6. A start date for all of it, including opening stock
7. Check before saving, handling of duplicates, undo, a record of who did what
8. A comparison with the old software's totals, and a formal end: "opening is finished"
9. One opening balance typed by hand, for small shops without a file

**Out, each a later decision**
- Old paid bills, sales history and old GST returns
- Changing existing items by file, bulk price changes (ITM-11)
- Opening stock with batches and serial numbers from a file (rest of ITM-10)
- Price lists, employees, loyalty points, gift vouchers
- Direct connection to Tally or other programs. Their Excel exports are enough for this step
- Returns of goods sold before the start: the shop finishes them as today, without a link to the old bill
- Copying lists from one business to another

## 4. Requirements

| No. | Requirement |
|---|---|
| M1 | The user chooses the **start date**, the first day with us. Balances are booked at the end of the day before |
| M2 | A file is a CSV, or rows copied in Excel and pasted. The reader already understands both |
| M3 | Our headings and the usual ones of other programs are recognised ("Party name", "Bill no", "Pending amount"). Unknown columns are shown, never silently dropped |
| M4 | **Nothing is saved before the user has seen the result of the check** |
| M5 | Every row ends as *new*, *exists already*, *please decide* or *problem*, with the line number and the reason |
| M6 | Data of an existing customer or supplier is never overwritten. Only dues are added |
| M7 | Saving is all or nothing for one file |
| M8 | The same file or the same old bill cannot be booked twice, also when two people press at the same moment |
| M9 | Old bills appear in ageing, statement and credit limit, and a payment settles them, the oldest first |
| M10 | **Old bills never count as sales, purchases, GST or profit** |
| M11 | Each import can be undone as a whole while nothing builds on it |
| M12 | At every moment: the dues of all customers together equal the account 1100, and those of all suppliers equal 2000 |
| M13 | "Finished" needs a comparison with the old software's totals. Afterwards changes need the owner and a reason |

## 5. How the user does it

**Page: Settings → Moving in.** Six steps with a tick for each. A shop may skip a step and come back.

1. **Start date.** Proposed: today. For a new financial year: 1 April.
2. **Items and stock.** The import of today, now with the start date.
3. **Customers and what they owe.** One file. A row is a customer; bill number, bill date, due date and amount are optional. Several rows of one customer are several bills.
4. **Suppliers and what you owe them.** The same.
5. **Cash, bank and other balances.** A short form with the accounts a shop has. The rest is under "More accounts".
6. **Compare and finish.** Our totals beside the totals the user reads off the old software. Differences are shown in rupees.

**Every file goes the same way:** download a sample → choose or paste → check → decide the open rows → save → result with a list of rows that were left out, to download, correct and send again.

**If only one total per customer is known,** it becomes one bill named "Opening balance", dated the day before the start. The page says what that means: ageing starts at that date.

### Two examples

*Ravi Stores owes ₹12,500 on two old bills, 1021 (₹8,000, 12 Feb) and 1044 (₹4,500, 3 Mar). Start on 1 April.* Two open bills are kept with their own dates. Ravi pays ₹10,000 on 5 April: 1021 is settled, ₹2,500 remain on 1044. Sales of April: unchanged. GST of April: unchanged.

*A customer paid ₹2,000 in advance to the old software.* The row has the amount in the column "Advance". The customer has ₹2,000 to their credit, and the next bill on credit uses it, as with an advance taken in our program.

## 6. Duplicates

| Found | Customers | Suppliers |
|---|---|---|
| Same phone number | *Exists already* | *Exists already* when the name fits too, otherwise *please decide* |
| Same GSTIN | *Please decide*: branches of one company may share it | *Exists already* when the name fits too, otherwise *please decide* |
| Same name, no number to compare | *Please decide* | *Please decide* |
| The phone number belongs to an archived customer | *Please decide*: bring back or leave the number out | – |
| Twice in the file, same person | One person, several bills | The same |
| Twice in the file, one phone number, two names | *Please decide*. Common in old lists | The same |
| Old bill already booked: same party, number and financial year | *Problem*, not booked again | The same |

"Please decide" offers: **use the existing one, make a new one, leave out**. One click can answer for all rows of the same kind. Nothing is guessed.

## 7. Checks

- Name present. Phone number and GSTIN by the rules used today; a wrong GSTIN is a problem, a missing one is not.
- Amounts exact in paise. "1,25,000.50" is understood, "12k" is refused.
- Dates: day first, as in India. 03/04/2027 is 3 April. The check shows a sample date in words. A date that fits only the other way round is a problem.
- Bill date before the start date. Due date not before the bill date.
- "Dr" and "Cr" are understood. A minus sign alone is asked about, because programs differ.
- Up to 5,000 rows and 900 KB per file, the limits of the item import. Larger lists in several files.
- A cell that begins like a formula stays plain text, also in the files we give back.

## 8. Books

One rule: **everything goes against 3200 *Opening balance equity*.** Opening stock does this already.

| Case | Debit | Credit |
|---|---|---|
| Customer owes | 1100 Receivable, with the customer | 3200 |
| Advance of a customer | 3200 | 1100, with the customer |
| We owe a supplier | 3200 | 2000 Payable, with the supplier |
| Advance to a supplier | 2000, with the supplier | 3200 |
| Cash, bank | 1000, 1010 | 3200 |
| Loan, GST to pay | 3200 | The account |
| Opening stock (as today) | 1200 | 3200 |

- After all steps, 3200 holds what the owner has in the business. On "finish" the user may move it to *Owner's capital*. This is one entry, shown before it is booked, never by itself.
- Accounts 1100, 2000 and 1200 cannot be typed in step 5. They come only from the lists. So the lists and the books cannot differ.
- Entries are dated the day before the start. If that period is locked, the import stops and says so. It never opens a period.
- Entries go through the one function that books everything today. It refuses an entry that does not balance; the database checks again.

### Compare and finish

| Line | From us | From the old software | Difference |
|---|---|---|---|
| Customers owe | Sum of open old bills less advances = account 1100 | Typed | Shown |
| We owe suppliers | The same = account 2000 | Typed | Shown |
| Stock | Account 1200 = stock valuation | Typed | Shown |
| Cash, bank, others | Per account | Typed | Shown |
| Debit = credit | Must be true | Must be true | – |

Finishing with a difference is possible with a written reason. It is recorded and stays visible for the accountant.

### GST

- Old bills were reported from the old software. They are **not** in our GST summary, HSN list or sales register.
- The balance of GST credit is only an account balance. The program does not claim it.
- A correction of an old bill belongs to the old bill's return. The accountant decides; the page says so.

## 9. Data

Only new tables and optional columns. No existing row changes.

| New | Purpose |
|---|---|
| `opening_setups` | One per business: start date, state (open, finished), who and when, the typed totals, the reason for a difference |
| `migration_batches` | One per file: kind, fingerprint of the content, counts, state (saved, undone), who, when, the entries it made |
| `migration_rows` | Line number, result, the record it made or used. **Not the raw content of the line** |
| `opening_bills` | Customer or supplier, bill or advance, old number, date, due date, amount, open amount, branch, batch |
| `opening_bill_settlements` | Which payment settled which old bill, and how much |
| Optional `date` for opening stock | So that stock and balances have the same day |

Unique in the database: business + party + old number + financial year + kind, and business + fingerprint for batches that were not undone.

**Why a table of its own for old bills.** The other way is to store them among our own bills. 38 program files read those in 152 places, and purchases are read in 14 files. Each would have to leave the old bills out; one forgotten place puts them into a GST report. With an own table about a dozen places must learn about them:

taking a payment · cancelling it · using an advance · paying a supplier · cancelling that · customer ageing · dealers' dues and overdue · the customer page · the start page's dues · supplier dues · change of trade · the public interface

This list is the first thing to be checked again when building starts.

**Way back:** the tables are only added. An older server ignores them. But it would also ignore open old bills when a payment comes in. So after going back, payments of customers with old bills must wait, or we repair forward. This is written into the release plan.

## 10. Undo

| State | Undo |
|---|---|
| Nothing builds on the file | The whole file: opposite entries on the same date, old bills closed as undone, new customers and suppliers of this file archived |
| A payment settled an old bill of it | Refused, with the list of payments. Cancel these first |
| A customer of the file has a new bill or order | Their dues are taken back, the customer stays |
| "Finished" was pressed | First open it again: owner only, with a reason |
| The period was locked or the year closed | Refused. An accountant opens the period first |

Nothing is deleted. The first entry and its opposite both stay in the books.

## 11. Rights, plans, record

| | Rule |
|---|---|
| New right `accounting.opening.manage` | Owner and accountant get it by themselves, because they hold all accounting rights. It must also work where the accounting module is not in the plan, as for expenses |
| Also needed to import people | The right to add customers or suppliers. **The accountant role does not have it today.** So an accountant can enter dues of existing customers, the other balances and the comparison, but not bring new customers (decision 9) |
| Branches | Only somebody who may see all branches. Each file is for one branch; without a choice, the main one |
| **Plans** | **In every plan, without extra price and without a new entitlement.** Moving in is the beginning of every sale. No plan, price or subscription changes |
| Phone app | From Growth on, as today |
| Record | Checked, saved, undone, finished, opened again: who, when, how many, which sum, fingerprint of the file. Never phone numbers or names of a whole list |

**Personal data.** The file is read and not stored. The page says that the user must be allowed to bring the data. Rows left out are given back to the user and not kept.

## 12. Several businesses

- A file belongs to exactly one business. The page shows its name and GSTIN beside the save button, because an owner of two shops can take the wrong file.
- The new tables get the database's own separation rule, like every table of a business. Tests try to read and undo a file of another business.
- When several businesses come under one owner ([design](MULTI_BUSINESS_DESIGN.md)), each still has its own start date, lists and books. A customer of two businesses is two customers. Nothing is matched or added across them.
- This module does not wait for that design and does not decide anything in it.

## 13. Interface of the server

All under `/api/v1`, all with the usual protection against sending twice.

| Call | Does |
|---|---|
| `GET /opening` | State, start date, steps, totals |
| `PUT /opening` | Start date, only while nothing is booked |
| `POST /opening/import/customers`, `…/suppliers` | `commit: false` checks and returns rows and a fingerprint; `commit: true` needs that fingerprint and the decisions |
| `POST /opening/bills` | One old bill or advance by hand |
| `PUT /opening/accounts` | The other balances |
| `GET /opening/batches`, `POST /opening/batches/:id/undo` | List, undo |
| `GET /opening/reconciliation` | The comparison |
| `POST /opening/finish`, `POST /opening/reopen` | End, open again |

If something changed between check and save, the save is refused with "check again".

## 14. Screens

**Website:** the page "Moving in" with six steps; the check as a table with filters for the four results; the comparison; a line on the start page of new businesses. On the customer and supplier page: old bills with the mark "from before". Also usable at phone width.

**Phone app:** state of moving in, comparison, one opening balance by hand, old bills on the customer and supplier page, and payments on them. Choosing a file stays on the computer in this proposal (decision 3).

## 15. Acceptance

The module is accepted only when each line is proven.

| No. | Proof |
|---|---|
| A1 | 5,000 customers with 8,000 old bills in two files are checked and saved, each within 60 seconds, on a database as slow as the hosted one |
| A2 | After import, payment, cancelling, advance, new bills and undo in random order: customers = 1100, suppliers = 2000, debit = credit, every time |
| A3 | Sales, purchases, GST summary, HSN list, sales register, profit: the same before and after an import, to the paisa |
| A4 | The same file twice, two people at once, a broken connection while saving: booked once |
| A5 | A file with every mistake of sections 6 and 7: each is named with its line, nothing is saved |
| A6 | Undo gives the same balances as before; refused in each case of section 10 |
| A7 | Another business, another branch, a role without the right: refused, also with a known ID |
| A8 | Ageing uses the old bill's own date, in the customer list, dealer list and phone |
| A9 | Locked period and closed year are respected |
| A10 | Real exports of at least three common programs are read. The files come from shops with their consent, or are made by us without real names |
| A11 | All earlier tests stay green; website and phone app at small and large size |
| A12 | One real shop moves in on a test system and its totals match its old software |

## 16. Risks

| Risk | Answer |
|---|---|
| A place that forgets old bills shows too little owed | The list in section 9, plus test A2 comparing the reports with the books |
| Wrong start date noticed late | Start date can change only while nothing is booked; undo exists |
| Dates or Dr/Cr misunderstood | Sample in words, question in case of doubt, comparison with the old total |
| A long save on the free server | One step for one file, measured (A1). If too slow, smaller files, not half-saved ones |
| Wrong file for the wrong business | Name and GSTIN beside the button; undo |
| Accounting details | [Accounting review](../compliance/OPENING_BALANCES_ACCOUNTING_REVIEW.md) |

## 17. Work in parts

Each part is its own merge request, tested alone, and needs its own approval to merge. The database step comes first and is its own approval.

| Part | Content |
|---|---|
| 1 | Tables, start date, old bills by hand, payments and ageing with them |
| 2 | Customer and supplier import with check, duplicates, undo |
| 3 | Other balances, comparison, finish |
| 4 | Phone app |
| 5 | Guide for shops, sample files, trial with a shop |

Nothing is shown to customers before parts 1 to 3 are accepted together.

## 18. Decisions needed

| No. | Question | Our advice |
|---|---|---|
| 1 | In every plan, without extra price? | Yes |
| 2 | CSV and pasting from Excel first, real `.xlsx` files later? | Yes. Pasting covers Excel without a new library that opens foreign files |
| 3 | File import only on the computer, everything else also on the phone? | Yes. It departs from "every function also on the phone", so it needs your word |
| 4 | Finish with a difference, if a reason is written? | Yes, visible for the accountant |
| 5 | May the owner still undo after "finished"? | Yes, after opening it again with a reason |
| 6 | Take the eight changes of the [accounting review](../compliance/OPENING_BALANCES_ACCOUNTING_REVIEW.md) into this scope? | Yes. Most important: in the middle of a year, 3200 is **not** moved to capital, and old GST credit starts as "not checked". This replaces what sections 8 and 9 say about both |
| 7 | Opening stock with batches and serial numbers: in this module or right after? | Right after. Pharmacies and phone shops need it, others do not |
| 8 | Which three programs do your first shops use? | We need this for A10 |
| 9 | May the accountant role also bring new customers and suppliers? | No change of the role. The owner imports the lists, or gives a person both rights |
