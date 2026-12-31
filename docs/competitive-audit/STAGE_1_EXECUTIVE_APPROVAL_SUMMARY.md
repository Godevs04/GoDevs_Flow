# Stage 1: summary for approval

For the owner. 31 December 2026.

## Where we are
Of the 11 defects that gave wrong results, **six are corrected and live since today**. Five are open. None of the five needs a change of the database.

| # | Defect | What a shop notices | State |
|---|---|---|---|
| 1 | Stock count during sales | Stock wrong after counting | Live |
| 2, 3 | Value of stock | Report and accounts differed | Live |
| 4 | Invoice number too long | Not accepted under GST rules | Live for new shops, warning for old ones |
| 5 | Input GST without a supplier GSTIN | Credit that does not exist | Live |
| 9 | Closing a stock place with goods | Goods vanish from lists | Live |
| 8 | Two browser tabs | Suddenly signed out | **Open** |
| 7 | Night bills in files | Wrong day, maybe wrong month | **Open** |
| 6 | Cancelled bill, open delivery note | Goods can still be sent out | **Open** |
| 11 | Exports after a crash | "You already have 5 exports", for ever | **Open** |
| 10 | More than 20,000 bills in a report | Total too low without a word | **Open** |

Defects 10 and 11 were found by reading the code and have not been reproduced. The others were shown by a test.

## Decisions I need
| | Question | My advice |
|---|---|---|
| A | Correct 7 and 8 first? | Yes. Small, and people meet them every day |
| B | Bill with a delivery note: refuse if goods have left, cancel the note together with the bill if it is only prepared? | Yes |
| C | Correct 11 and then 10? | Yes, in this order |
| D | Two tabs: only in the browser, protection against stolen passes unchanged? | Yes |
| E | Stuck exports: end them with a message, and the person starts again? | Yes. Restarting by itself could make double files |
| F | Tell existing shops by mail about long invoice numbers? | Yes, before 1 April. Needs its own yes and text |
| G | May I look into the live database, reading only, for shops touched by 6, 10 and 11? | Yes, counts only |

## For the accountant
1. Longer invoice numbers already issued: keep them and change from the next month?
2. E-way bills of cancelled delivery notes: which time limit applies?
3. Files with night bills on the wrong day: does a filed return need a look?
4. The eight GST questions in [STAGE_1_GST_DECISIONS_REQUIRED.md](STAGE_1_GST_DECISIONS_REQUIRED.md).

## What will not happen
No bill is renumbered. No old stock value, journal or tax figure is changed. No plan, price or trade is touched. Each step is its own merge request with its own yes.

## Details
[Blueprint](STAGE_1_REMEDIATION_BLUEPRINT.md) · [Test plan](STAGE_1_REGRESSION_TEST_PLAN.md) · [Database and release risks](STAGE_1_MIGRATION_AND_RELEASE_RISKS.md)
