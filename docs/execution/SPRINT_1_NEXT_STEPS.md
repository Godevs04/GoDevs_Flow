# After Sprint 1

## Proposed Sprint 2: ready for a pilot

| # | Work | Needs |
|---|---|---|
| 1 | Merge `phase-5/sprint-1` into `main` | Owner's yes, after green checks. See the [commit plan](../mobile-development/COMMIT_PLAN.md) |
| 2 | Test on a real Android phone and iPhone, correct what is found | Accounts or Android tools |
| 3 | Test server with HTTPS, monitoring, and daily backups away from the server | Server, domain |
| 4 | Supplier's payments by branch | Owner's decision |
| 5 | Two pilot shops in one trade, with help on the first days | Owner finds them with the [checklist](PILOT_RECRUITMENT_CHECKLIST.md) |
| 6 | Prices and limits entered in the console | Owner |

After that: Razorpay, then the website texts, then the other two trades.

**Ready for a controlled pilot** when 1 to 3 are done and the real-phone test has no wrong stock or money. It is **not** ready for production today.

## Before any production database is migrated

1. `node scripts/db-backup.mjs backup <address of the database> <folder>`. Without the address it writes nothing.
2. Check that the folder exists and is not empty.
3. Restore it into an empty database, migrate that copy, and compare the counts.
4. Only then migrate. Keep the backup away from the server.

How it was done here: [record of backups](DATABASE_BACKUPS.md).
