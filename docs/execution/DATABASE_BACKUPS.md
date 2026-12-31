# Backups of the local database

Rule of the owner, 24 December 2026: **before any database operation, take a fresh backup and prove that it can be read.** Each one below was restored into an empty database, where the row count and the content checksum of every table were compared with the backup. The empty database was then removed.

All are of `godevsflow` on this computer (PostgreSQL 17, port 5433). No production database exists.

| Backup in `.data/backups/` | Taken (UTC) | Read back (UTC) | Result | Before |
|---|---|---|---|---|
| `godevsflow-2026-12-24T04-34-45-057Z` | 04:34:45 | 04:34:58 | Every table matches. 13 migrations | Running the tests |
| `godevsflow-2026-12-24T04-38-34-828Z` | 04:38:34 | 04:38:38 | Every table matches. 13 migrations | Migration `20261227093000_plan_change_after_payment` |
| `godevsflow-2026-12-24T04-46-09-350Z` | 04:46:09 | 04:46:15 | Every table matches. 14 migrations | Making a separate database for the browser tests |
| `godevsflow-2026-12-24T04-56-17-056Z` | 04:56:17 | 04:56:21 | Every table matches. 14 migrations | A separate, empty database to check that the migrations give the schema |
| `godevsflow-2026-12-24T05-20-53-809Z` | 05:20:53 | 05:20:58 | Every table matches. 14 migrations | Repeating the phone's sale test |
| `godevsflow-2026-12-24T05-24-16-285Z` | 05:24:16 | 05:24:20 | Every table matches. 14 migrations | Migration `20261227094000_bill_key_on_every_system` |
| `godevsflow-2026-12-24T05-30-08-344Z` | 05:30:08 | 05:30:12 | Every table matches. 15 migrations | A separate, empty database to check that the migrations give the schema |
| `godevsflow-2026-12-24T07-01-14-545Z` | 07:01:14 | 07:01:18 | Every table matches. 15 migrations | Before the launch work; no change followed |
| `godevsflow-2026-12-24T08-25-18-235Z` | 08:25:18 | 08:25:21 | Every table matches. 15 migrations | The four launch migrations, up to `20261228093000_order_closed_and_photo_size` |
| `neondb-2026-12-24T09-27-24-154Z` (**Neon**, empty) | 09:27:24 | Straight after | Every table matches: there were none | Creating `gdf_app` and the tables on Neon |
| `neondb-2026-12-24T09-59-12-123Z` (**Neon**, tables without data) | 09:59:12 | 10:00:55 at the latest | Every table matches. 19 migrations | Copying the demo data to Neon |

SHA-256 of `database.dump`, in the same order:

```
b33f93f580b1153f61ee46c6e080bb52568362272775723133f68cd264869962
6573c77e85a16a5d98ec9873008a90f7c22d58f9eca7301f06cfeff2b96021be
d7045aa56bf529b058759fd0c02cddf7e4509dbd3ca79bb49882a68d9279572d
018ba30be7c52d993d5feb297661de2bf04d6316468f48a96a21f36db4f6d3ad
3ede200277cf51e493493f6f01237264a00e314d6aefd2255fe044e0206f9a94
142616ea3219e4e50f458ee97ea86b98be3c721ed9b694df740e42ed71eef31c
915456b987ec27c9bd655823e259c6841f6660ad805c39a9eb4e35c90b0c2154
f31689a26592e3668c89e152f1afb9be9cd3458ed6996f241781153ce18c848e
14f553b13bf67a2e6dece61ce479cb7397a85536d86cc88be2b83579503d6855
12e27414bf254e03474eea28abfc0d07a109fdefce2bde14f63a742941a11ba5
26aec67bca80a0934143e198948fb5a35116947050d758b8b081ee910ab8901e
```

**After the migration** the database was compared with the second backup. All tables were equal except `saas_invoices`, which has the same 4 rows and one new, empty column.

**After migration `20261227094000_bill_key_on_every_system`** the database was compared with the backup taken just before it: every table is equal.

These files are on this computer only and Git ignores them. They protect against a mistake, not against losing the computer.

## 25 December 2026: a live backup restored, and one step without a backup

| Backup in `~/GoDevsFlow-backups/` | Taken (UTC) | Read back | Result |
|---|---|---|---|
| `neondb-2026-12-25T02-53-51-329Z` (**live, Neon**) | 02:53:51 | The same evening, into an empty PostgreSQL 18 on this computer, in 1.5 seconds | Every table matches (rows and content). 20 migrations. The copy was then removed |
| `godevsflow-2026-12-25T18-23-06-028Z` (this computer) | 18:23:06 | Compared with the running database | Every table matches. 21 migrations |

SHA-256: `0e2fd42d18323f9eeaaf463631639a83d8980479bf401ef0c1d3225955abadc5` and `087cad7d6efe72bdda4d58cfd396e38cf8cf4bef8e160353a84b2e060072f5a7`.

**A mistake:** at 18:21 UTC the migrations `system_mails` and `agreed_prices` reached the development database on this computer before a new backup was taken. A test meant for an empty database was started with `DATABASE_URL`, but `prisma.config.ts` prefers `DATABASE_MIGRATE_URL` from `.env`. Both migrations only add things; nothing was lost, and the backup above was taken right after. **Live was not touched.** For a test, always set `DATABASE_MIGRATE_URL` itself.

**Still missing:** no backup runs by itself. Every one so far was started by hand and lies on one computer.

## 25 December 2026, 21:26 UTC: before the agreed prices on live

| Backup in `~/GoDevsFlow-backups/` | Taken (UTC) | Read back | Result |
|---|---|---|---|
| `neondb-2026-12-25T21-26-52-111Z` (**live, Neon**) | 21:26:52 | Right after, into an empty PostgreSQL 18 on this computer | All 281 tables match (rows and content) |

SHA-256: `d2aab608a0c9f160a4d509d48e32f1ced7207d07add429d9579b8b043a71d3bf`.

The migration `20261230090000_agreed_prices` was tried on that copy first. Only `subscriptions` differed from the backup, by its two new columns. Then it ran on live, with the owner's approval. Afterwards no row count on live had changed in any of the 281 tables, and all 19 subscriptions hold the price their plan had. No price in the catalogue was changed.

## 26 December 2026, 13:17 UTC: before Growth's new price on live

| Backup in `~/GoDevsFlow-backups/` | Taken (UTC) | Read back | Result |
|---|---|---|---|
| `neondb-2026-12-26T13-17-48-988Z` (**live, Neon**) | 13:17:48 | Right after, into an empty PostgreSQL 18 on this computer | All 281 tables match (rows and content) |

SHA-256: `0cfb65013d97e3876ec083765382f354c127cbecb00a44665e12bb687ac95d0e`.

With the owner's approval, Growth went from 2,499 to 1,999 rupees a month and from 24,990 to 19,990 a year. It was tried on that copy first: only `subscription_plans` and the staff log differed. The change checks itself and is undone as a whole if anything is not as expected. The 10 businesses on Growth keep 2,499. No plan was published.

## 27 December 2026, 00:31 UTC: before a test user on live

| Backup in `~/GoDevsFlow-backups/` | Taken (UTC) | Read back | Result |
|---|---|---|---|
| `neondb-2026-12-27T00-31-25-214Z` (**live, Neon**) | 00:31:25 | Right after, into an empty PostgreSQL 18 on this computer | Every table matches (rows and content) |

SHA-256: `4b0dcf3faf6c304b0651c6a81fb45e382e64e58201be1efdfbd665af1068093b`.

With the owner's approval, the user "Recording Test" (role Employee) was added to **GoDevsFlow Review Demo**. It exists to be deleted in the video for Apple. Nothing else was changed.

## 27 December 2026, 03:21 UTC: before our own seller profile lost its GSTIN

| Backup in `~/GoDevsFlow-backups/` | Taken (UTC) | Read back | Result |
|---|---|---|---|
| `neondb-2026-12-27T03-21-34-880Z` (**live, Neon**) | 03:21:34 | Right after, into an empty PostgreSQL 18 on this computer | Every table matches (rows and content) |

SHA-256: `89cb29833853504983d5384ddc9ee36511b23c2d924300f83ed86ff24d5e4034`.

As the owner instructed, TeamGoDevs is not registered for GST: the made-up GSTIN was removed from the seller settings and the rate stays 0. It was tried on the copy first. The legal name, PAN and billing email are still those of the demo company, so the plans were **not** published.

## 27 December 2026, 04:59 UTC: before Starter and Growth went on sale

| Backup | Time (UTC) | Restored | Result |
|---|---|---|---|
| `neondb-2026-12-27T04-59-36-742Z` (**live, Neon**) | 04:59:36 | Right after, into an empty PostgreSQL 18 on this computer | Every table matches (rows and content) |

With the owner's approval, in one step, after a trial on the copy:

- The rest of the demo company left the seller settings: legal name, address, phone, PAN, email and bank details. The seller is now "TeamGoDevs", Tamil Nadu, hi@godevsflow.com, without a GSTIN and with a GST rate of 0.
- Starter (₹999) and Growth (₹1,999) were published. The live website offers both with a 14-day trial, and says that no GST is added.
- Checked in the same step: no subscription, invoice, price or other plan changed.

Open: "Private Limited" is left out of the name until the company is registered. The owner adds the address. The website says that paid plans are open (`ONLINE_PAYMENTS_LIVE`) only after one real payment and one refund have worked.

## 27 December 2026, 11:49 UTC: before the release of requests 12 and 13

| Backup | Time (UTC) | Restored | Result |
|---|---|---|---|
| `neondb-2026-12-27T11-49-30-703Z` (**live, Neon**) | 11:49:30 | Right after, into an empty PostgreSQL 18 on this computer | Every table matches (rows and content): 281 tables, 131,040 rows |

SHA-256: `1f0cb1dc17bc742844f5cfbd815187379775e537208120700f9e91fa21787aa8`.

Both migrations and the way back were tried on the restored copy ([evidence](../professional-wholesale/08-RELEASE-EVIDENCE.md)). Live itself was not changed.

### Taken again at 18:32 UTC, for the same release

| Backup | Time (UTC) | Restored | Result |
|---|---|---|---|
| `neondb-2026-12-27T18-32-25-611Z` (**live, Neon**) | 18:32:25 | Right after, into an empty PostgreSQL 18 on this computer | Every table matches (rows and content): 281 tables, 131,043 rows |

SHA-256: `2ff9e1e2540113ca7b3ba7e989ab993bf897f1e6442331e5ed46781eabe7934f`.

Reason: before the approved migration, live differed from the first backup in more than the owner had been told. Besides three new rows in `sessions`, two older sessions were marked as renewed. The migration was not started. Against the first backup, only `sessions` differs. At 18:33 UTC live was the same as this backup in all 281 tables. The whole migration was rehearsed on a copy of it without a difference.

## 31 December 2026, 15:21 UTC: before the database step of request 21

| Backup | Time (UTC) | Restored | Result |
|---|---|---|---|
| `neondb-2026-12-31T15-21-01-780Z` (**live, Neon**) | 15:21:01 | Right after, into an empty PostgreSQL 18 on this computer | Every table matches (rows and content): 296 tables |

SHA-256: `001b4e9c7cd76dc7364a8769efb076cea3abd282b8a6e0dc7bdc1db165280bf0`.

The step (`20270102090000_purchase_tax_use`) was tried on the restored copy, also with a purchase written the old way. Directly before the step on live, live was the same as this backup in every table. After it, only the new column and the entry of the migration were different. The server answered at each of 25 questions meanwhile. The copy was removed.

**Do not use** the two folders `neondb-2026-12-26T14-37-30-057Z` and `neondb-2026-12-26T14-48-46-101Z`: those backups were interrupted and are not complete.

## The same for the server, later

```
node scripts/db-backup.mjs backup  <address> <folder>
node scripts/db-backup.mjs restore <folder>/<backup> <address of an empty database>
node scripts/db-backup.mjs verify  <folder>/<backup> <address of that database>
```

Migrate only when the last line says that every table matches. Keep a copy away from the server.
