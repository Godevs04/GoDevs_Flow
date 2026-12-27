# Files (Sevalla R2) and email (Brevo): what was done

For the owner of GoDevsFlow and whoever operates it. State: 24 December 2026. The website is online with this version; the API is not deployed yet.

## In short

- **Files:** the real Sevalla bucket was tried on 24 December 2026: one small file saved, read and deleted. Without a key the bucket is closed.
- **Email:** Brevo's records for `godevsflow.com` are in the DNS and answer correctly, with `mail.godevsflow.com` for the links. **No real email has been sent yet.**
- An independent review found two serious ways to misuse our mail. Both are repaired, and so are most of the smaller findings.
- The database has its new table since 24 December 2026, 23:08.

## Completed

| Area | What is new |
|---|---|
| **Email** | Brevo's HTTPS interface with `BREVO_API_KEY`. The usual mail ports are closed on Render's free plan; this way does not need them. Any SMTP server still works instead |
| | One central service: sent after saving, up to 5 tries, once per event, a record without address or text |
| | 23 messages with one look, each also as plain text. New: welcome, trial reminders, plan active, invoice, overdue, suspended, ended, closure, sign-in paused |
| | Staff console → **Email**: what went out, what failed and why, and a test to one's own address |
| **Files** | Downloads that were left half way no longer keep their connection. Before, 50 of them stopped all files until a restart |
| | Time limits, no open database transaction during an upload, clear messages when the bucket does not answer |
| | Reading and saving use separate connections, and one person cannot take all places |
| **Settings** | A production server refuses to start with a wrong kind of Brevo key, without a sender, or with half of the storage settings |
| **Misuse** | Limits for mail to unconfirmed addresses, registrations and alerts; rights are checked again when a link is opened. [All findings](STORAGE_AND_EMAIL_SECURITY_REVIEW.md) |

Not built, on purpose: one-time codes by email (nothing in the product asks for them) and direct links to the bucket (every download goes through our own check).

## Database change

Migration `20261229090000_system_mails` adds one table and one type. It changes and deletes nothing that exists.

| Step | How |
|---|---|
| 1. Backup | `node --env-file=.env.neon scripts/db-backup.mjs backup env:DATABASE_URL_UNPOOLED <folder>`, then restore it into an empty local database and run `verify` there |
| 2. Migrate | `node --env-file=.env.neon scripts/hosted-db.mjs migrate --backup <folder>`. It refuses without a backup from the last 24 hours, and also applies the access rules |
| 3. Then the API | The new version must not start before step 2: it writes to the table with every mail |
| Way back | Start the old version again. It does not know the table and is not disturbed by it. Leave the table where it is |

**Done on Neon on 24 December 2026, with the owner's approval:**

| | |
|---|---|
| Backup | 23:05, `~/GoDevsFlow-backups/neondb-2026-12-24T17-35-04-871Z` on the owner's computer (encrypted disk, readable by the owner only), 6 MB |
| Check of the backup | Restored into an empty local database: all 280 tables, 18 businesses, 265 access rules, 3,782 constraints and 1,128 indexes as on Neon |
| Change | First on that copy, then on Neon, finished 23:08 |
| Afterwards | All 280 tables that existed before still match the backup in rows and contents. The API's restricted user can use the new table |

**Found on the way:** a backup from Neon could not be restored anywhere else, because Neon adds two internal things to it that other PostgreSQL servers refuse. `scripts/db-backup.mjs` now leaves out exactly those two. This also matters for the move to AWS.

## What only the owner can do

In this order:

| # | Step | Why |
|---|---|---|
| 1 | Brevo → Domains: press **Authenticate**, if it is not green yet. Senders: add GoDevsFlow, `hi@godevsflow.com`, and confirm it. [Steps](BREVO_EMAIL_AUDIT.md#domain-steps-for-the-owner) | The DNS records are there; Brevo has to see them |
| 2 | Brevo → Security: switch off the blocking of unknown IP addresses for API keys. [Why](BREVO_API_SECURITY_AND_IP_ALLOWLIST.md) | It can switch itself on after 30 days. Render's addresses are shared and can change |
| 3 | Set up the service on Render and import `apps/api/.env.prod`. [Guide](RENDER_BACKEND_DEPLOYMENT.md) | The database, the bucket and the settings are ready |
| 4 | Staff console → Email → **Send me a test** | The first real mail |

## Decisions for the owner

| Question | Suggestion |
|---|---|
| How much storage does each plan include? Today there is no limit, and storage costs money | A small limit for trials, a larger one for each plan |
| How long are kept: addresses in the alert log, website enquiries | 90 days; 12 months |
| Who erases a closed business after the notice period? Today somebody must start it by hand | A reminder in the console |
| A second copy of the bucket | Before real customers |
| Warranty papers as their own kind of file | Later; today they can be added to the item or the bill |

## Known limits

- Without Redis, a mail that is waiting is lost when the server stops. The console shows it as lost.
- Returned mail and spam reports are seen in Brevo, not in our console.
- Brevo's free plan ends at 300 mails a day. A real launch will need more.
- The phone app cannot yet add files to customers, suppliers, sales bills and employees. The website can.
- Somebody with two businesses and an unconfirmed address gets two mails for a new password that do not name the business.

## Cost

Nothing was bought or upgraded. Sevalla charges for each GB stored and has no free amount, see [the storage audit](SEVALLA_R2_AUDIT.md).

## Moving to AWS

Only settings change: another `S3_ENDPOINT` (always needed), and the same `BREVO_API_KEY` or an SMTP server. Existing files must be copied to the new bucket with the same names.

## Who did what

Three workstreams, as asked: storage and the security review were done by two separate agents, email and the repairs by the main one. The reviewer had not written any of the code and changed none of it.

[Test results](STORAGE_AND_EMAIL_TEST_RESULTS.md) · [All settings](STORAGE_AND_EMAIL_ENVIRONMENT_VARIABLES.md)
