# Technical decisions

One entry for each decision that is hard to turn back. New entries go to the end; an old one is never rewritten, only replaced by a newer number.

| State | Meaning |
|---|---|
| In force | The code follows it |
| Waiting | Needs the owner's yes |

| No. | Decision | Why | Price | State |
|---|---|---|---|---|
| 1 | One program with modules, not many small services | A small team; one sale touches stock, money and books together | One process; a second server needs work first (no. 13) | In force |
| 2 | Money as whole paise, quantities as thousandths | No rounding by the computer | Conversion at every edge | In force |
| 3 | The business is in every key, and the database has its own rule for the separation | One forgotten filter must not show foreign data | The database owner stands outside this rule; the server uses a weaker login | In force |
| 4 | Stock and books are lists of entries that stay. Corrections are new entries | An auditor can follow everything | Reports add up many rows | In force |
| 5 | One average cost for each item and business | Simple, and understood by accountants | No cost for each branch, no FIFO | In force |
| 6 | Average cost: goods on the way count; returned goods leave at their own cost | Report and books differed before (request 20) | Old values stay as they were | In force |
| 7 | GST rates are in the program, not in a table | Few changes; tests cover them | A new rate needs a release, also of the phone app. ORG-08 may replace this | In force |
| 8 | Bill numbers: at most 16 characters for new businesses; **nobody is renumbered** | GST rule on invoice numbers | Older customers keep long numbers until they choose | In force |
| 9 | A purchase remembers whether its GST was credit or cost | A return must follow the original, also after a change of registration | One column; database before program | In force, request 21 |
| 10 | A trade is a setup over shared modules | One defect is repaired once | Discipline: no copy of a shared part | In force |
| 11 | Database first, then program, when a release has both. Migrations only add | A merge publishes by itself; the old program must run with the new database | Two approvals and a wait | In force |
| 12 | Files outside the server, over the S3 interface; provider Sevalla R2 | The server's disk is lost at every start | Files have no second copy yet | In force |
| 13 | Jobs, limits and live messages inside the one process, without Redis | No cost | They rest while the free server sleeps | In force |
| 14 | A renewal pass is used once. Tabs take turns; a readable random mark tells a new page that a renewal has finished | Keeps the protection against stolen passes; ends the sign-outs | One more cookie. It opens nothing | In force, requests 23 and 27 |
| 15 | A report covers its whole period. The screen reads page by page; the file is written in blocks and compared with the totals | Rows were left out above 20,000 bills | More code in one report | In force, request 26 |
| 16 | Goods that have left stop the cancelling of a bill | Stock and books must not go back while goods are on the road | The user makes a return instead | In force, request 24 |
| 17 | Sizes are sorted by the program, colour by colour | The database gives rows in any order | – | In force, request 29 |
| 18 | Several businesses: the business stays as it is, new layers come above it | Existing customers notice nothing | Large work; see [the design](../product/MULTI_BUSINESS_DESIGN.md) | **Waiting** |
| 19 | In production, a server that finds a table, column or list value missing does not start | A merge publishes by itself and can overtake its database step. The host then keeps the version that runs | A forgotten step stops the release until it is done. A newer database is accepted | With the request of this entry |

## Open questions that need a decision before their module

| Question | Before |
|---|---|
| Sales without internet: which numbers, whose stock, what happens to a conflict? | POS-26 |
| Which provider for e-invoice and e-way bill, and who pays? | ACC-27, ACC-28 |
| Paid server: when, and does Redis come with it? | First paying customers |
| GST rates in a table with start dates? | ORG-08 |
