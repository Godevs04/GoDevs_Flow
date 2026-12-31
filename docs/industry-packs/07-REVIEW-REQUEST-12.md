# Review of request 12: footwear and dairy packs

Written on 31 December 2026. **This is a review afterwards, not before the merge:** request 12 was merged on 27 December 2026 at 18:46 UTC
(00:16 on the 28th in India), together with 11 and 13, after the owner had asked for all of them to be merged. It has been live since.

## What was merged

| | |
|---|---|
| Reviewed version | `1fd2d24`, approved by Godevs04 on 27 December at 11:47 UTC. The same version was merged; nothing was added after the approval |
| Merge | `b139328` |
| Size | 184 files on top of request 11: 13,073 lines added, 2,227 removed. The largest part is the generated description of the interface (`openapi.json`) |
| Parts | Server 40 files, phone 39, website 32, database 13, tests 13, 27 pictures, guides |
| Secrets, videos, backups, environment files | None found |

## Database

One migration, `20261231090000_footwear_dairy_foundation`: 6 new tables, new columns, new kinds and new indexes. It deletes nothing and changes no existing entry.
It ran on live **before** the merge, on 27 December at 18:35 UTC, with a verified backup, all or nothing. All 281 older tables were identical afterwards;
the evidence is in [08-RELEASE-EVIDENCE.md](../professional-wholesale/08-RELEASE-EVIDENCE.md).

## Checks

| Check | Result |
|---|---|
| All parts on GitHub for `1fd2d24`: types, server, image, website, browser, phone | Passed |
| On `main` directly after this merge | Stopped by GitHub, because request 13 followed three minutes later. The run for 13, which contains 12, passed |
| Tests before the merge | [03-TEST-RESULTS.md](03-TEST-RESULTS.md): 822 server tests, 3 skipped; 85 browser tests |
| Live after the merge | Server new after about two minutes, 64 calls, none failed; pages and data unchanged |
| 31 December: opening both trades in a separate copy | Both can be chosen and signed up for on Starter and Growth; separation of two shops passed |

## What it did not change on live

Plans, prices, subscriptions and add-ons. Both trades stayed closed. Growth on live has no dealer price lists and no sales orders.

## Findings

| # | Finding | Weight | State |
|---|---|---|---|
| 1 | The sign-up text of Footwear promised dealers, which no plan on sale has | Must be right before Footwear opens | Corrected on a branch, not merged |
| 2 | While a trade is closed, not even staff can set up one shop for a trial | Blocks the Footwear trial | Open, the owner decides |
| 3 | The phone screens were never used on a real phone, and the builds in use are older than them | Blocks the Footwear trial | Open |
| 4 | No real shop has worked with either pack | Do not advertise either as proven | Open |
| 5 | 184 files in one request are hard to review. Merging 12 and 13 three minutes apart meant that 12 was never checked alone on `main` | For the next release | Smaller requests; one at a time |

## Way back

The program can go back to the version before. The database additions do no harm to it and can stay. They are removed only with
[undo-release.sql](../professional-wholesale/undo-release.sql), which stops as soon as anything was entered in the new tables.
