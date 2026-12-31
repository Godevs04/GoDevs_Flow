# Stage 1: database changes and release risks

31 December 2026. Nothing here was run. Live was not used for this plan.

## Result
**None of the five open defects needs a database change.** The columns and indexes they use exist already. Only the further GST rules need changes; they are listed below so that nothing is a surprise.

| Defect | Tables changed | Old and new server together? | Release order |
|---|---|---|---|
| 6 | None | Yes. An old server could still cancel a bill the old way for some minutes | Server only |
| 7 | None | Yes | Server only |
| 8 | None | Yes. Tabs opened before the release keep the old behaviour until reloaded | Website only |
| 10 | None | Yes. Old website and phone app 1.1.0 keep working | Server first, then website |
| 11 | None | Yes, with one risk, see below | Server only |
| 1, 2, 3, 4, 5, 9 | None | Already live | – |

Website and server go live by themselves about a minute and two minutes after a merge. "Server first" therefore means: the new website must also work with the old server for a few minutes, or the change needs two merge requests. For defect 10 I recommend **two requests**.

## Risks by defect
| Defect | Risk | How it is kept small |
|---|---|---|
| 6 | A shop used to cancel bills whose goods had left | Clear message with the way out; text in the user guide |
| 7 | New files differ from old ones for the same period | Tell the accountant; say it in the release notes |
| 8 | A lock that is never given back | Time limit; the browser frees it when a tab closes |
| 10 | Long questions slow a small free database | Blocks of 2,000, one export per person at a time, measured with 100,000 bills first |
| 10 | Totals on screen and in the file differ | The file is compared with the totals and refused if they differ |
| 11 | A living export is ended by mistake | Sign of life every 20 seconds, limit 2 minutes |
| 11 | During the first release the **old** server gives no sign of life | The clean-up starts 15 minutes after the first start of the new version |

## Database changes for GST rules (not part of the 11)
All only add. None is written into the live database without its own yes.

| Change | Exact scope | Old server on the new database | New server on the old database |
|---|---|---|---|
| Shop without a GSTIN | One column on `purchase_receipts`, how the GST of the bill was used; standard value "credit", which is what was booked until now | Works | **Fails** |
| Kind of supplier | New table `supplier_registrations` with dates | Works | Fails |
| Rates with dates | New table `tax_rules` | Works | Fails |
| Credit in stages | Columns on `purchase_receipts`, new accounts | Works, but would claim at once | Fails |
| Reverse charge | Table `rcm_categories`, columns, accounts | Works | Fails |
| Seller on the bill | Columns on `sales_invoices` | Works | Fails |

So for all of them: **database first, then the merge.** A merge before the database change would stop purchases on live, because the server goes live by itself.

Adding a column with a fixed standard value does not rewrite the table in PostgreSQL 11 and later. The lock is short. Each new table with business data gets the same row security as the others, and a test for it.

## Backup and return, for each database change
1. Fresh backup, read back, restored into a separate database, all tables compared.
2. The change on that copy, then all tests and a comparison of row counts and tax sums.
3. Your separate yes.
4. Comparison of live with the backup again, then the change, with a time limit for locks.
5. Check of live; report; stop.

**Going back:** the previous server version. New columns stay, unused. A backup is **not** put over live once customers have worked on it, because their work would be lost.

## What a return cannot undo
| Case | Remains |
|---|---|
| 6 | Notes that were cancelled with their bill |
| 11 | Export records marked "failed" |
| GST for shops without a GSTIN | Purchases already booked at cost including GST. They are right, but the old version would treat their returns wrongly. After the first such purchase, correct forward instead of going back |

## Unknown
- Whether any live business has more than 20,000 bills in a period, void bills with open notes, or stuck exports. Read-only questions could answer it; that needs your yes.
- Whether the automatic releases at Render and Vercel can be switched off by you. Until then each merge is a release.
- How large the live tables will be at the time of a change.
- Automatic nightly backups: the papers say they are off.
