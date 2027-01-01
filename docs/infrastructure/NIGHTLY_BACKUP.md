# Nightly backup of the live database

**Status: built, not switched on.** The job is `.github/workflows/backup.yml`. It has never run against the live database. The program it starts, `scripts/ops-backup.mjs`, is tested with every change of the production image: backup, encryption, and a restore into a second database.

Every night at 2:00 it makes a copy, encrypts it, stores it in a bucket, reads it back and compares it. Copies older than 30 days are deleted.

**The time is not exact.** The job is set for 2:00 in India. GitHub started the four nights so far at 5:35, 8:36, 6:56 and 6:41; all four were skipped, because the job is switched off. GitHub may start timed jobs late, and under heavy load drop one. So watch for a missing backup (`BACKUP_PING_URL`), not only for a failed one.

## Before you switch it on

- **Make the repository private again first**, or accept that anybody can see that the job ran. No data and no names are in its log.
- **But private has its price on GitHub's free plan.** Test time is free only for public repositories; a private one has about 2,000 minutes a month (our calculation from GitHub's price page). One full test run took 47 minutes of it, so about 42 full runs a month. And the merge rules may stop working: GitHub's page names paid plans for them. After the change, check that a request with a red check still cannot be merged.
- The address of the database owner goes into GitHub's secrets. Everybody who may change `main` could then reach the database.

## Set-up, once

1. **Key.** On your computer: `brew install age`, then `age-keygen -o ~/GoDevsFlow-keys/backup.key`. The file is the only way to open the backups. Keep a second copy away from this computer, for example on a USB stick.
2. **Bucket.** In Sevalla make a **new** bucket only for backups, with its own access key. Do not use the bucket with the customers' files.
3. **GitHub**, Settings → Secrets and variables → Actions:

   | Kind | Name | Value |
   |---|---|---|
   | Secret | `BACKUP_DATABASE_URL` | `DATABASE_URL_UNPOOLED` from `.env.neon`, ending in `sslmode=verify-full` |
   | Secret | `BACKUP_S3_ENDPOINT` | The endpoint of the bucket |
   | Secret | `BACKUP_S3_BUCKET` | Its name |
   | Secret | `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | Its key |
   | Secret, optional | `BACKUP_PING_URL` | An address of a monitor that notices when no backup came |
   | Variable | `BACKUP_AGE_RECIPIENT` | The public key, `age1…`, shown in step 1 |
   | Variable | `BACKUP_ENABLED` | `true` |

4. **Try it:** Actions → Nightly backup → Run workflow. It ends with a line `✓ godevsflow-… encrypted, copied and compared`.
5. **Restore one** into an empty database on this computer, as described at the top of `scripts/ops-backup.mjs`. A backup counts only after this.

GitHub sends a mail when a night fails. In a public repository it stops timed jobs after 60 days without a change.

## Until then

Make a copy by hand before every change of the live database: [Database backups](../execution/DATABASE_BACKUPS.md).
