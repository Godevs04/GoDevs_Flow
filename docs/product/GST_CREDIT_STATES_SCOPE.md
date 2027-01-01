# GST step 3, credit in states: scope

1 January 2027. Tracker: ACC-26. Gaps L1, L10 and part of L12. Decision D8.

**State: approved by the owner on 1 January 2027, built, not released.** Branch `gst/3-credit-states`. Merging, the database step on live and the release each need their own yes.

| Part | State |
|---|---|
| 1. Database, rules, reading the file | Written and tested |
| 2. Server | Written and tested. All 18 planned cases pass |
| 3. Website | Written and tested, also in the browser on desktop and phone size |
| 4. Phone | Written and tested. The GSTR-2B file is read on the website only |
| 5. All tests, guide, acceptance report, trial on a copy of live | Done: [acceptance report](../qa/MODULE_ACCEPTANCE_REPORTS/06-gst-3-credit-states.md) |

## 1. Why

Today the program counts GST on a purchase as credit on the day the goods come in. The law allows it only later: the supplier must have reported the bill, and it must stand in the buyer's GSTR-2B ([register, Q8](../compliance/GST_LEGAL_RESEARCH_REGISTER.md)). So the tax to pay can look **too low**. Request 39 only makes the words honest. This step makes the figure right.

## 2. What it depends on

| Needs | State on 1 January 2027 |
|---|---|
| Request 40: GSTIN with dates | Live since 1 January 2027 |
| Request 41: schemes, "GST is cost" | Live since 1 January 2027 |
| Database steps of requests 34 to 38, 40, 41 | Done on live on 1 January 2027 |
| A real GSTR-2B file from the portal | **Missing.** The form of the file is known only from two public sources, not from the portal. Needed before the release, not before building |

**What is known about the file.** There is no official description. Two sample files of the open source project [India Compliance](https://github.com/resilient-tech/india-compliance) show an older form (taxes per rate) and a newer one (taxes on the bill, rejected bills apart). Only the names of the fields were taken over, no program code. The program reads both and refuses anything else with the place where it stands. Not known: how the portal marks a file in several parts, and what its letters for "not available" mean. The program therefore counts the bills against the summary in the file, and shows the letter without explaining it.

## 3. Exact scope

**In**

1. GST on a new purchase starts as **waiting**. It does not lower the tax to pay.
2. Import of the GSTR-2B file (JSON) on the computer, also in several parts. A file of another GSTIN is refused. A newer file for the same month replaces the older one.
3. Comparison with our purchases: found, amount differs, not in our books, not in GSTR-2B, marked "not available" by the portal.
4. A person claims: chooses purchases and the month of the return, and confirms that the goods came and are for the business. The claim is the smaller of the two amounts.
5. Without a file: a person confirms "I saw this bill in GSTR-2B on the portal". Also on the phone.
6. Taking back a mistaken claim.
7. Warning when a claimed bill is unpaid for 180 days. A person books the giving back, for the unpaid part. After payment it can be claimed again, up to that amount.
8. Warning before the last day for a claim. Afterwards a person books the rest as cost.
9. GST report and Money page: claimed credit counts, waiting credit is shown beside it.
10. Bills of subcontractors (construction) follow the same way.

**Out**

| Not in this step | Why |
|---|---|
| Changing old purchases or entries | No change of history without a decision of its own (step 7) |
| Credit on expenses | Stays unclaimed, as today. Which expense qualifies needs its own list |
| Reverse charge | Step 4 |
| Sharing credit between taxed and tax-free sales (rules 42, 43) | Needs a professional |
| Claiming again after the last day | Sources contradict each other. The program warns, and does not decide |
| Interest | Not worked out. The screen says so |
| Filing, or a connection to the portal | Needs a paid, licensed partner |
| File import on the phone | Your decision 4 |

## 4. Database

One migration, `20270106090000_gst_credit_states`. It only adds.

| New | For what |
|---|---|
| Table `gst_credits` | One line per new purchase bill: waiting, claimed, given back, lost; for each of the four taxes. **A purchase without a line is an old one** and counts as before |
| Table `gst_credit_entries` | Each step with month, amount, reason, person and journal. Never changed, only added to |
| Table `gst_statements` | Each imported file: GSTIN, month, day it was made, fingerprint |
| Table `gst_statement_documents` | The bills in it |

- The three new accounts are found by their kind, not by a number, because a shop may use 1305 for something of its own.
- Every table belongs to one business, with the separation rule.
- The database itself refuses negative amounts, more claimed than there was, and two valid files for one GSTIN and month.
- No existing row changes. There is no fill-in for old purchases.
- No present list, table or column changes. So the program before this one can still read every purchase (section 8).

## 5. Accounting

Example: goods for ₹1,000 plus ₹180 GST in the same state.

| Event | Debit | Credit | Tax to pay |
|---|---|---|---|
| Purchase | Stock 1,000; **GST waiting 180** | Supplier 1,180 | Unchanged |
| Claim for January | Input CGST 90; Input SGST 90 | GST waiting 180 | 180 less |
| 180 days, half unpaid | GST given back 90 | Input CGST 45; Input SGST 45 | 90 more |
| Paid, claimed again | Input CGST 45; Input SGST 45 | GST given back 90 | 90 less |
| Last day passed, never claimed | GST not claimable (cost) 180 | GST waiting 180 | Unchanged |
| Return to the supplier | Supplier | Stock; GST waiting first, then input tax | Only for the claimed part |

- New accounts: *GST on purchases, waiting* (asset), *GST given back* (asset), *GST not claimable* (cost).
- Profit and stock value do not change by waiting or claiming. Only a lost credit is a cost.
- **What shops will notice:** from the release on, the estimated tax to pay is higher until they claim. That is right, but it needs a notice on the page.
- A purchase with a claim on it cannot be cancelled. The claim is taken back first.
- Locked months stay locked: a claim is dated today and carries its return month.

## 6. Accepted when

1. A new purchase changes the tax to pay by exactly ₹0.
2. Claimed credit counts once, in the month chosen, also when two people press at the same moment.
3. Never more claimed than waiting, than GSTR-2B shows, or than was given back.
4. Old purchases give the same GST report as before, to the paisa, on a copy of live.
5. After every step the books balance, and the three new accounts equal the sums in `gst_credits`.
6. One business never sees another's credit or files.
7. A business without a GSTIN, under composition or at a rate without credit has nothing waiting, except goods for resale.
8. Claiming needs a right of its own. Cashiers do not have it. No plan or price changes.
9. Website and phone show the same figures.
10. The page says what the program does not decide, and never "ready to file".

## 7. Tests

- **The 18 cases I1 to I18** of the [test plan](../compliance/GST_REGRESSION_TEST_PLAN.md).
- Reading the file: old and new form, parts missing, wrong month, broken file, other GSTIN, 5,000 bills.
- Comparing: spellings of a bill number, two deliveries on one bill, corrected bills, credit notes, one paisa to ₹1 of difference.
- Returns and cancelling before and after a claim; change of GSTIN and of scheme between purchase and claim.
- Separation of businesses on all new addresses; rights; two claims at the same moment.
- **All suites again:** server, website, shared rules, phone, browser. GST report, Money page and balance sheet of the demo shops compared before and after.
- The migration on a copy of live: normal, broken in the middle, busy table, undo.

## 8. Way back

| Case | What to do | Lost |
|---|---|---|
| The migration fails | Everything is taken back by itself. No merge | Nothing |
| Fault before anybody bought anything | Put the earlier program back. Leave the tables | Nothing |
| Fault after new purchases | **Prefer a correction forward.** If the earlier program must come back, it reads every purchase, but it counts waiting GST as credit again, and a return lowers the wrong account | No record. The tax to pay looks too low again, and entries made meanwhile need a check |
| The tables must go | Undo script. It stops by itself once anything was entered | Nothing |
| Data is wrong | Restore the backup | Everything entered after it |

**Needed before the release:** proof on a copy of live that the earlier program works with purchases made by the new one, and a list that finds the entries to check.

## 9. Order of work

1. Database, rules, reading the file. 2. Server. 3. Website. 4. Phone. 5. Tests, guide, acceptance report. Then a request of its own, and a stop.
