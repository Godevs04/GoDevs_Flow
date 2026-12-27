# Release evidence: backup, migration review, way back

**Released on 28 December 2026 (India time).** The result comes first; everything from section 1 on was written before the release.

## Result

| Step | Time (UTC, 27 December) | Commit | Result |
|---|---|---|---|
| Migrations and rules step on live | 18:35:15 to 18:35:19 | | All 281 old tables the same as in the backup; structure as rehearsed |
| Request 11 | 18:44 | `5313227` | Website new; public checks passed |
| Request 12 | 18:46 | `b139328` | Server new after 134 seconds, 64 calls meanwhile, none failed |
| Request 13 | 18:49 | `34602fc` | Server new after 122 seconds, 46 calls meanwhile, none failed |

Checked on live after the last step:

- Sales, purchases, stock, accounts, customers and subscriptions: same rows and content as in the backup. Debit equals credit in every business, and every stock balance equals its movements.
- Plans, prices, entitlements and add-ons: the same. Starter and Growth are on sale, Professional is not. Footwear and Dairy are closed.
- What did change: the descriptions of two modules (expected), and what our own 11 test sign-ins with the review demo accounts left behind: sessions, log entries and times of the last sign-in.
- Five roles signed in. Each was refused where it should be. Five reports open. Price lists, sales orders and dealer classes are refused in the demo business, as planned.
- Seven pages in a browser, desktop and phone size, without an error of ours.

A merge into `main` published both the website and the server by itself, although `render.yaml` says that this is off for the server.

**Not checked:** Render's log (only the owner can see it), the phone app on a real phone, making a new bill on live, real photo storage and real expiry emails.

---

For the owner, before the first yes. Written 27 December 2026. Live had only been read then: for the backup, and to compare it with the backup.

Every number below was measured on copies on our own computer, unless it says "live".

## 1. The backup

**The backup to use is the newer one,** `neondb-2026-12-27T18-32-25-611Z`, usable until 18:33 UTC on 28 December ([log](../execution/DATABASE_BACKUPS.md)). It differs from the one below only in `sessions`: three new rows and two renewed ones. The trials below were made on the earlier one, and the migration was rehearsed again on the newer one.

| | |
|---|---|
| Folder | `~/GoDevsFlow-backups/neondb-2026-12-27T11-49-30-703Z` |
| Database | `neondb`, PostgreSQL 18.7, our Neon project. 19 businesses, 21 migrations |
| Taken from live | 27 December 2026, 11:49:30 UTC (17:19 in India) |
| Size | 6,231,941 bytes, 281 tables, 131,040 rows |
| SHA-256 of `database.dump` | `1f0cb1dc17bc742844f5cfbd815187379775e537208120700f9e91fa21787aa8` |
| Restored | Into an empty PostgreSQL 18 on this computer, apart from live |
| Compared after restoring | 281 of 281 tables: same rows, same content |
| Compared with live at 11:57 and 12:23 UTC | 281 of 281 tables the same |
| Compared with live at 18:26 UTC | 280 the same. `sessions` has three more rows: somebody signed in |

**It can be used until 11:49 UTC (17:19 in India) on 28 December.** Our migration tool refuses an older one. Right before the migration, live is compared with it again. If anything but sign-ins (`sessions`) was added since, a new backup is needed, and that needs your yes.

## 2. What the migration changes

The files:

1. [20261231090000_footwear_dairy_foundation](../../apps/api/prisma/migrations/20261231090000_footwear_dairy_foundation/migration.sql) (302 lines)
2. [20270101090000_advanced_wholesale](../../apps/api/prisma/migrations/20270101090000_advanced_wholesale/migration.sql) (238 lines)

After them the tool runs the rules step ([apply-rls.mjs](../../apps/api/scripts/apply-rls.mjs)): it separates the businesses from each other in the new tables and sets the checks on amounts.

| Change | Exactly |
|---|---|
| 14 new tables | `size_runs` `product_images` `stock_holds` `sales_orders` `sales_order_lines` `price_lists` `price_list_items` `price_list_versions` `price_list_rules` `price_list_assignments` `dealer_classes` `dealer_branches` `expiry_subscriptions` `expiry_notices` |
| 32 new columns in 11 present tables | `batches` 7, `stock_transfers` 6, `purchase_receipt_lines` 4, `customers` 3, `stock_transfer_lines` 3, `products` 2, `quotations` 2, `sales_invoice_lines` 2, `business_settings` 1, `stock_reservations` 1, `platform_billing_settings` 1. All empty or with a standard value |
| 5 new words in 2 present lists | Transfers: asked for, agreed, refused. Reasons for held stock: sales order, quality |
| 3 foreign keys and 1 index on present tables | `batches` to its supplier, `customers` to a price list and to a dealer class; the index is on the dealer class |
| 5 new checks on present tables, all about the new columns | `batches` `customers` `products` `purchase_receipt_lines` `stock_transfer_lines` |
| 1 present rule becomes looser | A converted quotation needs a bill **or** a sales order. Before, it needed a bill |
| Dropped, renamed or made narrower | Nothing |
| Rows rewritten | None |

The rules step writes all 28 rule files again, also those that did not change. Compared line by line, the rule on quotations is the only one with a different meaning.

## 3. The trial on the restored backup

| Check | Result |
|---|---|
| Migrations | 21 before, 23 after, none failed |
| The 281 present tables | Same number of rows and same content in each |
| New tables | 14, all empty, all with the separation rule |
| Time, over a line as slow as the one to live | About 3 seconds for the whole command, two trials |
| Locks | The rules step locks up to 289 tables for about 2 seconds |
| Customers who work meanwhile (about 150 reads and writes on ten busy tables) | The longest waited 1.5 seconds. No error |
| One transaction | PostgreSQL's own transaction number is the same for both files: every new table, column and word, and both entries in the list of migrations |
| The connection cut after the first file | Nothing changed |
| A failure forced half way | Nothing changed. After the cause was removed, the migration went through |
| A table kept busy by somebody else | The migrations gave up after 5 seconds, and nothing changed. The same in the rules step: the migrations stayed, the rules were as before, and a second try went through |
| Plans, subscriptions, modules and add-ons, billing settings | Same content before and after. The list of open trades is empty |

**This trial found a fault in the plan, and it is corrected.** With the usual command, a migration that fails leaves its first changes behind, and trying again does not work without repair. So the tool has a new mode, `--together`: both migrations are in, or none is. Once there are businesses in a database, the tool refuses to work without it, so it cannot fall back to the old way. Prisma's own command has no part in this mode. The rules step comes after it, as a transaction of its own. It is in [hosted-db.mjs](../../scripts/hosted-db.mjs), which runs on our computer only and is not part of the website or the server.

There is no planned standstill. Live may take a few seconds longer than the trial, because its computer is smaller. A quiet minute is best.

## 4. Does the version that is live now work with the new tables?

Yes, in everything we tried.

| Check | Result |
|---|---|
| 3,785 pages of data in 17 businesses, before and after the migration | 3,782 the same. 3 have the same rows in another order |
| A day of work in 5 shops, 118 checks: sign-in, cash and credit bills, receipts, returns, goods received, stock count, rights of a cashier, another branch refused, books in balance, stock right | 118 of 118 the same |
| Subscriptions, plans and add-ons | Same content, before and after, with today's version, with request 12 and with request 13 |
| Old website with the new server (74 browser tests) | 74 of 74 passed |
| New website with the old server (22 browser tests: sign-in, a shop's day, separation of businesses, corrections) | 22 of 22 passed |

The last two rows matter because the website and the server do not change in the same second.

Not covered: CoolCare is suspended, and one demo business has no owner sign-in. Their data was compared (section 3), their pages were not opened.

**The phone app.** The app that is out now uses the same addresses as today's website. None was removed. It was not tried on a phone against the new server.

## 5. Way back

| Case | What to do | What is lost |
|---|---|---|
| A migration fails | Both are taken back by themselves. Do not merge; find the cause | Nothing |
| The migrations are in, but the rules step fails | The rules step is also done completely or not at all. Today's version does not use the new tables. Do not merge; correct it and run it again | Nothing |
| The new version has a fault | Put the version before it back in Render and Vercel. Leave the tables | Nothing. First finish open sales orders, held goods and transfers in steps, because the old version does not know them |
| The tables themselves must go, and nobody has used them | With the old version back: [undo-release.sql](undo-release.sql), then the rules step **of the old version** | Nothing. If anything was entered in the new tables or columns, the script stops and deletes nothing |
| Data is wrong | Suspend the server, then restore the backup | Everything entered after the backup |

Taking the tables away was tried on copies, from a complete migration and from eight points half way, and with entries in the new tables and columns, where it stopped as it should. After an undo, the 281 tables have the same content, and columns, rules, indexes and rights are the same as before. Only the 5 new words stay in their lists, unused. **The script alone is not enough:** it takes the check on quotation amounts with it, and the rules step brings it back.

The last two ways need your yes at that moment.

## 6. The order, with a stop after each step

| Step | Your yes | Then |
|---|---|---|
| 1. Compare live with the backup | | Different or older than 24 hours: stop, ask for a new backup |
| 2. Migration of live | **Yes** | Section 7, part A. Report. Stop |
| 3. Merge request 12 (it contains request 11) | **Yes** | Part B. Report. Stop |
| 4. Merge request 13 | **Yes** | Part B again. Report. Stop |

The exact versions:

| Request | Commit | Content |
|---|---|---|
| 12, into main | `1fd2d245784fc76cb9a5ed13cdfbf31eaddff779` | 14 commits, 192 files |
| 13, on top of 12 | `88b79dbd1e712209d21e9299beda34d4908c0cbb` | 9 commits, 150 files. Before its merge it is pointed at main |

If a commit is not one of these two, I stop and tell you. A merge makes Vercel publish the website. Render has also published the server by itself after earlier merges, although its settings file says that this is off. So a merge is a release.

## 7. Checks on live

**A, after the migration** (reads only)

- 23 migrations, 295 tables of the app and the list of migrations, the separation rule on every table of a business
- each of the 281 old tables against the backup, rows and content of the old columns; every difference is named and explained
- customers, subscriptions, invoices, stock and journal one by one, and that the journal is in balance
- the public checks of part B with today's version

**B, after each merge**

| You asked for | How it is checked |
|---|---|
| Website | Home, pricing, sign-in, sign-up, privacy, terms |
| Server and database | Health addresses, and that the new version is the one that runs |
| Sign-in, present customers | The accounts of "GoDevsFlow Review Demo" sign in and see the same numbers as before |
| Billing, subscriptions | Subscriptions, plans, prices and add-ons have the same content as in the backup |
| Stock and sales | Lists, totals and reports of the demo business as before |
| Rights | A cashier is refused where they were refused before |
| Phone app | The addresses that the phone app uses still answer in the same form |
| Logs | **Only you can see them, in Render.** We have no access and no error service. I tell you what to look for |

Signing in writes one session line for each account. No bill is made on live unless you allow it; making bills was tested on the copies.

Before the release (27 December, about 12:15 UTC) all public checks passed: 6 pages, server, database, the two plans at ₹999 and ₹1,999, and no footwear or dairy at sign-up.

## 8. What people will notice

These are expected after the merges and are not faults:

| What | Difference |
|---|---|
| Days left on a batch | One more than before, because the last day counts |
| Stock list | Entries that only group sizes are left out: 5 in Vastra, 5 in Kanchi. All have no stock. Their sizes are still there |
| Menu | "Quarantine" for everybody, "Batches & expiry" for the supermarket |
| Roles | More rights to choose from. Present roles stay as they are until an owner accepts the suggestion |

When the new server starts, it updates the descriptions of the modules in the database. It does not touch prices, plans or subscriptions. Expiry messages are off until a business switches them on.

## 9. Not in this release

Professional is not published. Growth, its price and what it contains stay. No subscription changes. The add-ons that nine Growth demo businesses pay for (payroll in all nine, wholesale in one) go on as they are. Footwear and Dairy stay closed: with request 12 and with request 13, signing up for either was refused in the trial. Each of these needs its own yes later.
