# Going back after a bad version

For the person on call. Prepared on 24 December 2026; it has not been practised on the hosted services yet.

## In short

1. **Is money or stock wrong, or can one business see another's data?** Suspend the API in Render at once. Then investigate.
2. **Is only something broken?** Put the previous API or website version back. This takes minutes and loses nothing.
3. **Do not restore the database to undo a bad version.** It would erase every sale made since. It is the last resort and needs the owner's decision.

## Current status

The steps follow the providers' documentation and the tools in this repository. The backup and restore program was tested on a Mac, but not against the hosted database with real data.

## Per part

| Part | How | Limits |
|---|---|---|
| Website | Vercel: Deployments → previous one → Instant Rollback | The version must fit the API's |
| API | Render: Events → previous deployment → Rollback | The free workspace keeps the last 5 builds. Settings are not rolled back |
| Setting or secret | Put the old value back, deploy again | Note who changed what |
| Database structure | **Forward only.** Write a new migration that corrects it | There are no backward migrations |
| Database contents | See below | Owner decides |
| Files | From the bucket's own versions or copy | Must be switched on beforehand |
| Phone app | Halt the staged rollout in the store; correct with a new version | An installed version cannot be taken back |
| DNS | Put the old record back | Works after the record's TTL. Use 300 seconds during a move |

**Why the previous API version works with the newer database:** migrations only add. A migration that removes or renames something must wait for the version after the one that stopped using it. Check this in every review.

## Every deployment

1. CI is green for exactly this version.
2. Backup, and its check: `node scripts/db-backup.mjs backup env:DATABASE_URL_UNPOOLED <folder>`, then `verify`. During business hours `verify` reports differences for tables that changed meanwhile, so do this when nobody is billing.
3. `node --env-file=.env.neon scripts/hosted-db.mjs migrate --backup <folder>`
4. Deploy the API, open `/health`, sign in, open a bill.
5. Deploy the website.
6. Write down the version, time and backup folder.

**If the migration fails:** the old API keeps running. Do not deploy. Read the message; Prisma does not continue until the failed migration is resolved.

## Restoring the database

Only when data is damaged and cannot be corrected with entries.

1. Suspend the API, so that nothing new is written.
2. **Neon:** make a new branch from the moment before the damage. **On the free plan this reaches back only 6 hours**, on Launch 7 days.
   **Or from a backup:** `db-backup.mjs restore` into a new, empty database. It never overwrites one that has tables unless told to.
3. Compare the new database with the damaged one. List the sales in between, for entering again.
4. Give the API the new address, start it, check `/health` and the reports of one business.
5. Compare Razorpay's payments of the time in between.
6. Keep the damaged database until everything is settled.

## External dependencies

Access to Render, Vercel, Neon and DNS for **two** people. One of them must always be reachable.

## Cost considerations

A longer history in Neon and a second copy of files cost a little. A lost day of bills costs a customer much more.

## Security concerns

- Backups contain every customer's data. Encrypt them, and keep them away from the computer that made them.
- If a secret leaked, going back does not help. Change the secret.
- A rollback can bring an old security fault back. Note it, and correct it soon.

## Test requirements

Before the first customer: put an older API version back once, put an older website back once, restore one backup into a second database and compare it. Write down how long each took. Repeat the restore every three months.

## Migration considerations

On AWS, the API goes back with the previous `GDF_VERSION` in `compose.env`. During the move itself, Render stays ready and only the DNS record goes back. See the [AWS plan](AWS_MIGRATION_PLAN.md#going-back).
