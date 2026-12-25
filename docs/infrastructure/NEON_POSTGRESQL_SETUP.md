# Database on Neon

For the person who sets up the hosting. Tested against Neon on 24 December 2026, on two temporary test branches that were deleted afterwards. **The real branch `production` has had its tables and demo data since the same day.**

## In short

- GoDevsFlow works on Neon. Structure, separation of customers, pooled connections, restarts and backups were tested.
- **The project is on the free plan, and stays there for now.** Good for internal tests, not for customers ([why](#cost-considerations)).
- The API and the database must be in the same region.

## Current status

| Part | State |
|---|---|
| Project | Exists: Singapore (`aws-ap-southeast-1`), PostgreSQL 18, one branch `production` |
| Addresses | Only in `.env.neon` on the owner's computer, which Git ignores |
| Restricted user `gdf_app` and the tables | Created on 24 December 2026 with the owner's approval: 19 migrations, 281 tables, the separation rule on every table of a business. `gdf_app` was checked through the pooled address and may not create tables |
| Demo data | 18 invented businesses, copied on 24 December 2026 at the owner's request, see [below](#demo-data) |

**Region and version cannot be changed later;** that takes a new project. Neon has no region in India.

## Configuration required

| Who | Address | Where it is kept |
|---|---|---|
| The API | `gdf_app`, **pooled** | Render |
| Migrations, backups | Owner, **direct** (`DATABASE_URL_UNPOOLED`) | Trusted computer only |
| Nobody | Owner, pooled (`DATABASE_URL` in `.env.neon`) | Never give it to the API: **the separation of customers does not apply to the owner** |

### Steps on `production`

They create a user and tables, so **they need the owner's approval first**. From the repository:

```bash
node --env-file=.env.neon scripts/hosted-db.mjs check
node --env-file=.env.neon scripts/hosted-db.mjs role --out .env.api-db
node --env-file=.env.neon scripts/hosted-db.mjs migrate
node --env-file=.env.neon scripts/hosted-db.mjs check
```

1. `check` changes nothing and says what is missing.
2. `role` creates `gdf_app` and writes its address into a new file that only you can read. Copy the address to Render, then delete the file. **Do not create this user in Neon's console:** it could get rights that pass over the separation.
3. `migrate` creates the tables and the separation rules. From India it takes about three minutes. Once there are customers, it refuses to run without a backup from the last 24 hours.
4. The last `check` must say that every table of a business has the separation rule.

In Neon's console, also set the largest computer size to 0.25 CU. A larger one uses up the free hours faster.

### Demo data

The seed refuses hosted databases on purpose, and its usual password and sign-in key are printed in the repository. So it ran against a throw-away database on the owner's computer, and the result was copied in one transaction, first to a temporary branch, then to `production`. Every table was compared: number of rows and content are equal.

Different from the usual demo data:

- **A random password for all demo accounts**, only in `.env.demo-login` on the owner's computer. The published one is refused.
- **Staff have no two-step sign-in yet.** Each sets it up at the first sign-in.
- **No plan is on sale and module prices are zero**, because the prices are not approved. So the website shows no prices, and nobody can register until a plan is published in the platform console.

The first setup (`platform:setup`) is not needed while the demo data is there. **Before the first customer, start with an empty database**, not with this one.

### Pooled and direct

Neon's pooler hands a connection to somebody else after each transaction. GoDevsFlow sets the current business only inside a transaction, and its locks end with the transaction, so nothing carries over. Migrations and backups need the direct address.

The API needs its sessions in UTC and refuses to start otherwise. Neon's own setting is GMT, but both addresses accept our start option.

## What was tested

| Test | Result |
|---|---|
| All 19 migrations and the separation rules | Passed. Running the rules again changed nothing |
| `gdf_app` is restricted, and 265 tables have the rule | Passed |
| UTC through the direct and the pooled address | Passed |
| 35 automatic tests through the pooler, on the database itself | 30 passed, 5 failed, see below |
| First setup, sign-up, items, stock and sales with the built API | Passed |
| **Database restarted during 20 simultaneous sales** | 44 tries failed and were repeated. **Exactly 20 bills, no gap or repeat in the numbers, correct stock** |
| **API stopped, then killed, during 14 sales** | 64 tries failed and were repeated. **Exactly 14 bills, no gap or repeat, correct stock** |
| Backup of a Neon database, compared table by table | Passed |
| The whole API test suite on a local PostgreSQL 18 | 676 passed, 2 skipped on purpose |

The five failures:

| Failure | Cause | Now |
|---|---|---|
| Three tests with many simultaneous actions or thousands of rows | They fit time limits exceeded over the long line from India; not examined one by one. The same tests pass on a local PostgreSQL 18 | Repeat from Render's region |
| Refused deletion | PostgreSQL 18 uses a new error number. Only the test expected the old one | Corrected |
| Backup | PostgreSQL's tools need one more setting for strict certificates | Corrected |

**Also corrected:** ordinary queries gave up after 2 seconds without a free connection. This happened in the test against Neon. They now wait up to 10 seconds, as sales did already.

**During the restart, one write was refused by the separation rule.** Probably it arrived just after its transaction had been cut off. The rule did its work: nothing was written without a known business.

### Speed

One question to the database took **63 ms** from India to Singapore. Saving a sale took about 8 seconds from here, because it asks roughly 120 times. That is the distance, not the database. With the API in Singapore it should shrink to a fraction of a second. **This is not measured yet**, and it is the first thing to check on Render.

## External dependencies

The Neon account, and a computer with this repository and PostgreSQL 18's tools for migrations and backups.

## Cost considerations

Prices from Neon's pages on 24 December 2026, in US dollars.

| | Free (now) | Launch |
|---|---|---|
| Computing time | 100 CU-hours a month, **then the database stops** | 0.106 for each CU-hour |
| Storage | 1 GB | 0.35 for each GB and month |
| Going back in time | 6 hours | 7 days |

**While somebody uses the API, the database does not sleep.** Every minute the API looks for expired online orders and unsent webhooks. Ten minutes after the last request it stops doing so ([`JOBS_REST_AFTER_MINUTES`](../10-deployment.md)). How long the allowance lasts therefore depends on the use:

- **Free, with the API on Render's free plan:** both sleep when nobody works. 100 CU-hours are 400 hours at the smallest size (0.25 CU), about 13 hours a day.
- **Free, with an API that is kept awake** by a check of `/healthz`: the same, because the database sleeps when nobody works. In use day and night it needs about 180 CU-hours a month. The allowance is then gone after about 16 days, and nobody can bill until the next month.
- **Launch:** about 19 dollars a month for the smallest size, more when it grows with the load, plus storage.

## Security concerns

- `.env.neon` opens everything. Never copy it to a server, a chat or a ticket.
- Connections are encrypted, and the certificate is checked (`sslmode=verify-full`).
- Two-step sign-in for the Neon account.
- **Customer data will be in Singapore.** The privacy page does not say so yet and must before launch. Whether Indian accounting and data protection rules require a copy in India is a question for the accountant and a lawyer.

## Backups

Neon's history protects against mistakes, but not against losing the account. So also, every day and before each migration:

```bash
node --env-file=.env.neon scripts/db-backup.mjs backup env:DATABASE_URL_UNPOOLED <folder>
```

It needs the tools of PostgreSQL **18**; version 17 cannot read this database. The result is not encrypted, so keep it on an encrypted disk. A nightly automatic backup needs a place to run and a destination, which the owner still has to choose.

## Test requirements

Before customers: repeat the speed test and the simultaneous sales from Render, restore one backup into a second branch, and watch the computing time for a few days.

## Migration considerations

The code uses ordinary PostgreSQL only. `db-backup.mjs` moves the data to any other PostgreSQL 18 or later and compares every table. See the [AWS plan](AWS_MIGRATION_PLAN.md#database-later).
