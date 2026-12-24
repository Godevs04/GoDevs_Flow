# Backups of the local database

Rule of the owner, 24 December 2026: **before any database operation, take a fresh backup and prove that it can be read.** Each one below was restored into an empty database, where the row count and the content checksum of every table were compared with the backup. The empty database was then removed.

All are of `godevsflow` on this computer (PostgreSQL 17, port 5433). No production database exists.

| Backup in `.data/backups/` | Taken (UTC) | Read back (UTC) | Result | Before |
|---|---|---|---|---|
| `godevsflow-2026-12-24T04-34-45-057Z` | 04:34:45 | 04:34:58 | Every table matches. 13 migrations | Running the tests |
| `godevsflow-2026-12-24T04-38-34-828Z` | 04:38:34 | 04:38:38 | Every table matches. 13 migrations | Migration `20261227093000_plan_change_after_payment` |
| `godevsflow-2026-12-24T04-46-09-350Z` | 04:46:09 | 04:46:15 | Every table matches. 14 migrations | Making a separate database for the browser tests |
| `godevsflow-2026-12-24T04-56-17-056Z` | 04:56:17 | 04:56:21 | Every table matches. 14 migrations | A separate, empty database to check that the migrations give the schema |

SHA-256 of `database.dump`, in the same order:

```
b33f93f580b1153f61ee46c6e080bb52568362272775723133f68cd264869962
6573c77e85a16a5d98ec9873008a90f7c22d58f9eca7301f06cfeff2b96021be
d7045aa56bf529b058759fd0c02cddf7e4509dbd3ca79bb49882a68d9279572d
018ba30be7c52d993d5feb297661de2bf04d6316468f48a96a21f36db4f6d3ad
```

**After the migration** the database was compared with the second backup. All tables were equal except `saas_invoices`, which has the same 4 rows and one new, empty column.

These files are on this computer only and Git ignores them. They protect against a mistake, not against losing the computer.

## The same for the server, later

```
node scripts/db-backup.mjs backup  <address> <folder>
node scripts/db-backup.mjs restore <folder>/<backup> <address of an empty database>
node scripts/db-backup.mjs verify  <folder>/<backup> <address of that database>
```

Migrate only when the last line says that every table matches. Keep a copy away from the server.
