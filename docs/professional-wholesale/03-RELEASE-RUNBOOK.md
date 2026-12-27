# Release: backup, migration, merge and the way back

For the person who releases, together with the owner. A row with **Your yes** waits for a separate yes; one yes never covers the next row. What was measured before the release is in [08 Release evidence](08-RELEASE-EVIDENCE.md).

**All ten steps were done on 28 December 2026** ([result](08-RELEASE-EVIDENCE.md#result)). The order stays here for the next release.

## Order

| # | Step | Your yes |
|---|---|---|
| 1 | Review of the code, all checks on GitHub green | |
| 2 | Review of the two migrations (below) | |
| 3 | Backup of the live database | **Yes** |
| 4 | Restore the backup into an empty database, compare every table, run the migrations on that copy | |
| 5 | Migration of the live database | **Yes** |
| 6 | Check live: tables, row counts, sums, row security. The version that is live now keeps running | |
| 7 | Merge request 12 (it contains 11), at the agreed commit. Render and Vercel then publish by themselves | **Yes** |
| 8 | Check live as in "After each merge". Report. Not before that goes on | |
| 9 | Point request 13 at main and merge it, at the agreed commit | **Yes** |
| 10 | Check live again. Report | |

**Not part of this release,** each with a yes of its own later: the plan records and the additions for Growth customers ([how](01-PLANS.md)), Footwear, Dairy.

The migration comes before the merge, because the new server needs the new tables and Render starts it right after a merge.

## The two migrations

| Migration | What it does |
|---|---|
| `20261231090000_footwear_dairy_foundation` | 6 new tables, new columns |
| `20270101090000_advanced_wholesale` | 8 new tables, new columns |

- They only add. Nothing is dropped, renamed or made stricter, and no row is rewritten.
- After them the tool writes all 28 rule files again. One present rule changes: a converted quotation needs a bill **or** a sales order.
- **The version that is live today works with them.** Its own 74 browser tests passed on an upgraded copy. So there is no moment in which the shop stands still, and the old version can come back after the merge.
- Tried on a demo database with 20 businesses, 4,570 bills and 28,339 journal lines: every table has the same number of rows, and bills, journal, subscriptions and plans have the same content as before. Only the 8 new tables and the list of migrations differ.

This trial covered the second migration. Both together were tried on a fresh copy of the live data: all 281 tables kept their rows and content.

## Backup and proof that it can be restored

A backup that was only written proves nothing. It counts when it was restored and compared.

```
node --env-file=.env.neon scripts/db-backup.mjs backup env:DATABASE_URL_UNPOOLED ~/GoDevsFlow-backups
node scripts/db-backup.mjs restore <backup folder> <address of an empty local database>
node scripts/db-backup.mjs verify  <backup folder> <address of that database>
```

1. The last line of `verify` must say that every table matches, rows and content.
2. Run both migrations and the row security on that restored copy, and compare the row counts again.
3. Write folder, time and result into [DATABASE_BACKUPS.md](../execution/DATABASE_BACKUPS.md).
4. Keep one more copy outside this computer. The backup holds customer data, so it never goes into Git or a chat.

**Stop** if a table differs, if the backup is older than 24 hours at the time of the migration, or if the check on GitHub is red.

## Migration on live

```
node --env-file=.env.neon scripts/hosted-db.mjs migrate --backup <backup folder> --together
node --env-file=.env.neon scripts/hosted-db.mjs check
```

Always with `--together`: both migrations are in, or none is. Without it the tool refuses, because a failure would leave half of a migration behind. It gives up after 5 seconds if a table is busy; then try again in a quieter minute.

A message without an error is not the proof. Compare with the backup afterwards:

- 23 migrations; 14 new tables, all with row security
- the same number of rows in each old table, apart from what customers entered meanwhile
- the same sums of bills, dues, journal and stock
- the live website signs in, opens a bill, the stock and a report

## After each merge

1. The health address answers, and Render shows the new version.
2. Sign in as a Starter, a Growth and a TeamGoDevs user.
3. Open bills, stock and a report in the test business and compare them with before. Make a bill on live only if the owner allows it.
4. The pricing page shows Starter and Growth as before. Professional is not there until its plan is published.
5. Footwear and Dairy cannot be chosen at sign-up.
6. The log shows no new errors for an hour.

## Way back

| What went wrong | What to do |
|---|---|
| The migration fails | With `--together` nothing has changed. If only the rules step failed, the new tables are there and the old version works with them. Do not merge; find the cause |
| The new version has a fault | Render and Vercel: put the previous version back. Leave the new tables; the old version ignores them |
| Money or stock is wrong, or data shows to the wrong business | Suspend the server first, then look |
| The new tables must go | Old version first, then [undo-release.sql](undo-release.sql), then the rules step of the old version. The script stops by itself once anything was entered in the new functions. Needs the owner's yes |
| Wrong plan record | Take the plan off sale. Present customers keep their own copy |

**Before going back,** count orders that hold stock, kept-back goods and transfers in steps. The old version does not know them. If there are any, finish them first or correct the fault with a new version.

**Restoring the backup is the last resort.** Everything entered after it would be lost. Only the owner decides it.
