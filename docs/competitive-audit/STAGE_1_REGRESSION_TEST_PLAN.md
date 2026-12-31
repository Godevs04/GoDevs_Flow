# Stage 1: test plan for the 11 defects

31 December 2026. This is a plan. **None of the tests marked "new" is written or was run.** "Exists" means it is in the code and passed today for `017b4e6`, which is what is live, on this computer and at GitHub.

Each new test must first **fail** on today's code and then pass with the correction. Both results go into the release report.

## Open defects

### 6. Cancelled bill with a delivery note (`apps/api/test/dispatch.test.ts`)
| ID | Case | Expected |
|---|---|---|
| D6-1 | Note prepared, bill cancelled | Both cancelled, stock back once, reason and audit entry |
| D6-2 | Note dispatched | Refused, naming the note; bill, stock, journal unchanged |
| D6-3 | Note delivered | As D6-2; a return works |
| D6-4 | Two notes, one prepared, one dispatched | Refused as a whole; the prepared one stays |
| D6-5 | Cancelling and dispatching at the same moment, 20 times | One wins; never a void bill with a dispatched note |
| D6-6 | Bill from a sales order | The order can be delivered again |
| D6-7 | Another business, and a user without the right | Refused, nothing changes |

### 7. Dates in files (`apps/api/test`, one unit test file and one for reports)
| ID | Case | Expected |
|---|---|---|
| D7-1 | 1 January at 00:00, 02:00, 05:29, 05:30 and 23:59 IST | 1 January each time |
| D7-2 | A pure date column (midnight UTC) | Same day |
| D7-3 | Sales and purchase register: file and screen | Same day and same rows |
| D7-4 | Server set to UTC | Same result |
| D7-5 | Form answers and file names at 02:00 | Indian date and time |

### 8. Two tabs (`tests/e2e`, real browser; `apps/web/test`)
| ID | Case | Expected |
|---|---|---|
| D8-1 | Two tabs, short pass run out, both ask at once | Both go on; one session family; nobody signed out |
| D8-2 | Ten tabs | As D8-1 |
| D8-3 | First tab frozen during the renewal | Second goes on after the limit |
| D8-4 | A used token sent from outside | Whole session ends, as today (`auth.test.ts`, unchanged) |
| D8-5 | Sign out in one tab | The other is signed out at its next request |
| D8-6 | Browser without locks | Works as today |

### 10. Large sales register (`apps/api/test`)
| ID | Case | Expected |
|---|---|---|
| D10-1 | 20,001 bills inserted directly in the test database | Totals and count cover all |
| D10-2 | All pages one after another | Every bill once, none missing, same order |
| D10-3 | Several bills with the same second | As D10-2 |
| D10-4 | A bill made while someone turns pages | No bill twice, none skipped |
| D10-5 | File of 20,001 rows | All rows; sum equals the totals |
| D10-6 | Rows and totals made to differ on purpose | Export fails with a message; no file |
| D10-7 | Old request without a page | Right totals and `truncated: true` |
| D10-8 | Credit notes, void bills, one branch only, another business | Signs and rights as today |

Also measured: time and memory with 100,000 bills, within the 512 MB of the present server.

### 11. Exports after a crash (`apps/api/test/jobs*.test.ts`)
| ID | Case | Expected |
|---|---|---|
| D11-1 | Five dead runs, start a sixth | Dead ones end as failed; the sixth starts |
| D11-2 | A long run with a sign of life | Not touched |
| D11-3 | Server process ended hard during an export, started again | Failed with the message within the time limit |
| D11-4 | A late worker finishes after the clean-up | State stays; its file is deleted |
| D11-5 | The same job delivered twice | One run, one file |
| D11-6 | Two servers overlap during a release | Work of the old one is finished |
| D11-7 | Clean-up twice at the same time | Same result |
| D11-8 | Someone else's runs, another business | Untouched and invisible |

## Corrected defects
| # | Exists | New |
|---|---|---|
| 1 | Count with sales before, during and after; browser test | Same number entered again after a sale |
| 2 | Goods on the way in the average; mixed operations | Value report while goods are on the way |
| 3 | Return at another price, last pieces, cancelled receipt | Return after a transfer to another place |
| 4 | New and old businesses | Number growing beyond 16 characters; two bills at the same moment |
| 5 | Supplier with and without GSTIN | See [STAGE_1_GST_REGRESSION_TESTS.md](STAGE_1_GST_REGRESSION_TESTS.md) |
| 9 | Place with stock or an open transfer | Goods arriving while the place is being closed |

## One random test for stock and accounts
A smaller one exists (`stock-and-gst.test.ts:119`): 110 operations, one after another, two items, two places. It compares value and books **only at the end**, and has no counts, no part deliveries and nothing at the same time. The new one replaces it.

**Set-up:** one business, two branches, three places. Items: plain, with batches, with serial numbers, bought in cases. Two suppliers. The random numbers start from a printed seed, so each failure can be repeated.

**Operations:** order and part delivery · purchase · return to supplier · cancelled receipt · sale · customer return · exchange · cancelled bill · transfer sent, received, received short, cancelled · correction · production · count started, entered, posted while others sell.

**Own bookkeeping:** the test keeps its own simple list of pieces per item, place and batch, and never reads it from the program.

**After every operation:**
| Check | Rule |
|---|---|
| Pieces | Program = own list, per item, place and batch; goods on the way separately |
| Movements | Sum of all movements = stock in each place; the balance noted at each movement fits |
| Value | Average × pieces, with goods on the way = account 1200, at most 1 paisa per booking so far |
| Journal | Each entry balances; all accounts together are zero |
| Customers and suppliers | Balance = open bills = accounts 1100 and 2000 |
| Places and branches | Places add up to the branch, branches to the business |
| Refused operations | Change nothing at all |

**Two forms**
1. *One after another:* 300 operations with 3 fixed seeds in each GitHub check; 5,000 with a new seed at night on the test computer.
2. *At the same time:* rounds of 6 operations together on the same item, among them a count. The checks run after each round. The order is not fixed, so only the rules are checked, not an exact result.

**When it fails** it prints the seed, the last 20 operations and the first broken rule.

**Limit:** GitHub's checks must not grow by more than about 2 minutes. Never on the live database.

## Before each release
All existing tests (server, website, phone, shared code, browser), types and style. New screens at 360, 390 and 1280 width. A real phone where the phone app changes; today none was tested.
