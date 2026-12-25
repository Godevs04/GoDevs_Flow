# Moving the API to AWS

For developers and the owner. Costs and diagrams added on 25 December 2026. **A plan only. Nothing here may be carried out before the owner agrees. No AWS account was opened and nothing was created.**

## In short

Only the API moves, from Render to one EC2 server. The website stays on Vercel, the phone app stays the same, and the address `api.godevsflow.com` stays the same. Neon stays at first. Moving one thing at a time means that a fault has one possible cause.

## Today and on AWS

**Today** (measured on 25 December 2026)

```mermaid
flowchart LR
  B[Browser] --> V[Website: Vercel]
  B --> R[API: Render Free, Singapore, 1 instance]
  P[Phone app] --> R
  R --> N[(Database: Neon Free, Singapore, PostgreSQL 18)]
  R --> S[(Files: Sevalla R2)]
  R --> M[Mail: Brevo]
  Z[Razorpay] -. switched off .-> R
  U[Uptime Robot, every 13 min] --> R
```

**Recommended**

```mermaid
flowchart LR
  B[Browser] --> V[Website: Vercel, unchanged]
  B --> X
  P[Phone app] --> X
  subgraph AWS Singapore
    X[Nginx, HTTPS, ports 80 and 443 only] --> A[API container, 127.0.0.1:4000]
    A --> Q[(Redis container, not reachable from outside)]
    C[Nightly backup, encrypted]
  end
  A --> N[(Neon, Singapore, unchanged)]
  A --> S[(Files: Sevalla R2, unchanged)]
  A --> M[Mail: Brevo, unchanged]
  Z[Razorpay] --> X
  C --> O[(Second storage, another account)]
```

| Must happen before the first paying customer | Can wait |
|---|---|
| An API that does not sleep, on terms that allow business use. Render writes of its free service: ["Do not use them for production applications"](https://render.com/docs/free) | A second server and a load balancer |
| Neon on a paid plan: the free one gives [100 CU-hours](https://neon.com/pricing), about 16 days of use day and night, and 6 hours of history | Moving the database to RDS |
| A backup every night that runs by itself, copied to a second place | Automatic deployment |
| An alarm by mail or phone when the service is down | CloudWatch panels |

**The first column does not need AWS.** Render's 512 MB service (7 dollars) and Neon's paid plan do it within an hour, without a server to look after. AWS is worth its work when the credits are there or when the API needs more than 2 GB of memory.

## Current status

| Part | State |
|---|---|
| Image, start file, Nginx file, backup program | [Written](../10-deployment.md#production-on-one-server) for exactly this server |
| Tested together | The CI job `image` starts API, database and Redis and restores a backup. Never run on a real server |
| Automatic deployment | Not written |
| AWS account and credits | Not there yet |

## Where

**The server must be in the same region as the database.** The API asks the database several times for each click. From India to Singapore, one question took 63 ms in our test on 24 December 2026; inside one region it is far less.

- Neon stays: EC2 in **Singapore** (`ap-southeast-1`).
- Data must be in India: EC2 **and** the database in Mumbai (`ap-south-1`). Neon has no region in India, so this also means a different database.

Decide this first. See [Database](#database-later).

## Configuration required

### Server

| Topic | Choice |
|---|---|
| Size | 2 CPU and 4 GB (`t3.medium`) for API, Redis and Nginx, with room to build and restore. With PostgreSQL on it as well: 2 CPU and 8 GB (`t3.large`). Measure on Render first |
| Processor | x86, as in CI. ARM is cheaper but would need its own test |
| System | Ubuntu LTS, automatic security updates |
| Disk | 40 GB gp3, encrypted, with daily snapshots |
| Address | One Elastic IP |
| Software | Docker with Compose 2.20 or later, Nginx, Certbot |

### Network and access

| Topic | Choice |
|---|---|
| Security group | Inbound 80 and 443 from everywhere. **Nothing else** |
| Access for administrators | AWS Session Manager, so that port 22 stays closed. If SSH is needed: keys only, own user for each person, port 22 only from known addresses |
| API | Listens on `127.0.0.1:4000` only; Nginx stands in front. `TRUST_PROXY=1` |
| AWS account | Two-step sign-in, root user not used, an instance role with only the rights it needs, a budget alarm |

### Nginx and certificates

`infrastructure/nginx/api.godevsflow.com.conf` is ready: 11 MB for uploads, WebSockets, real client address. Certbot renews by itself; test it with `certbot renew --dry-run`. **For the first certificate, `api` must already point to the server**, or use the DNS method to have it before the move. The DNS method avoids an interruption.

### Secrets

`/etc/godevsflow/api.env` and `ops.env`, readable by root only, from the [templates](../../infrastructure/production/). Later perhaps AWS Parameter Store. Take over `MFA_ENCRYPTION_KEY` from Render, otherwise staff are locked out, and both token secrets.

### Health, logs and monitoring

- An outside check of `https://api.godevsflow.com/health`, from another provider than AWS.
- CloudWatch agent: disk, memory, and alarms for both. Copy the container logs there and set how long they are kept.
- `BACKUP_PING_URL`: an alarm when no backup arrived for a day.

### Backup

`ops backup` every night, encrypted, to a bucket in another account or provider. Neon's own history stays as the second way. Practise restoring before the move.

## Deployment with GitHub Actions (to be built)

1. Start by hand only, for a commit whose CI is green.
2. Build the image once, name it by its commit, and put it into a private registry (GHCR or ECR).
3. A GitHub "environment" named `production` that a person must approve.
4. Sign in to AWS with a short-lived token (OIDC), without stored AWS keys.
5. On the server: backup → `migrate` → new version → wait for `/readyz` → check `/health`.
6. If that check fails, start the previous version and raise an alarm.

One server means a few seconds of interruption for each version. Avoiding it needs a second instance, and before that Redis and the [missing adapter for live updates](UPSTASH_REDIS_DECISION.md#when-it-becomes-necessary).

## The move

**A week before**

1. Set up the server and run it for several days with a copy of the test database.
2. Set the DNS time (TTL) of `api` to 300 seconds.
3. Get the certificate with the DNS method.
4. Run the [test list](#test-requirements).

**On the day, outside business hours**

1. Backup and check.
2. Give the AWS server the live settings, with `JOBS_WORKER=0`, and start it. `/health` must be fine.
3. Suspend the API on Render. **From here the service is down.** Without this step, renewals and webhooks would run twice.
4. Start the AWS API with `JOBS_WORKER=1`.
5. Point the DNS record `api` to the Elastic IP.
6. Check sign-in, a sale, an upload, live updates, and a Razorpay test message.
7. Watch for one day. Close the Render service after two weeks.

### Going back

Stop the API on AWS, resume Render, point DNS back. Because both use the same Neon database and the same bucket, **no data is lost**.

## Database, later

| | Stay with Neon | Amazon RDS | PostgreSQL on the server |
|---|---|---|---|
| Work | None | Medium | Low to set up, high to run |
| Region | Singapore | Mumbai possible | Mumbai possible |
| Point-in-time recovery | Included, by plan | Included | Must be built |
| If the server fails | Unaffected | Unaffected | Database is gone until restored |
| Covered by AWS credits | No | Usually, check the terms | Yes |

**Recommendation:** stay with Neon for the move. Afterwards, compare its bill with RDS. Do not run customers' books on the same single server only to save money.

Changing the database: suspend the API → `db-backup.mjs backup` → create `gdf_app` in the new one → `restore` → `verify` (compares every table) → change `DATABASE_URL` → start. The new database must be PostgreSQL **18** or later.

**Files** stay in their bucket. **Redis** runs in the container on the server.

## External dependencies

AWS account and credits, DNS access, a registry for images.

## Cost considerations

- Credits end. Set a budget alarm now for what the service costs **after** them.
- Prices for one month without interruption (730 hours), before tax, at 92.95 rupees for a dollar. AWS's figures come from [its public price files](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json) of 25 December 2026, the others from the pages of [Neon](https://neon.com/pricing), [Render](https://render.com/pricing) and [Lightsail](https://aws.amazon.com/lightsail/pricing/). Rounded.

| Part | US dollars | Rupees |
|---|---|---|
| EC2 `t3.medium`, Singapore: 2 CPU, 4 GB | 38.54 | 3,580 |
| Disk 40 GB gp3 | 3.84 | 360 |
| Snapshots, about 20 GB | 1.00 | 90 |
| Public address | 3.65 | 340 |
| **Server altogether** | **47.03** | **4,370** |
| Logs 5 GB and 10 alarms (CloudWatch) | 4.50 | 420 |
| Neon, paid, 0.25 CU day and night, 1 GB | 19.70 | 1,830 |
| **Recommended set-up altogether** | **71.23** | **6,620** |

Traffic: the first 100 GB a month out of AWS are free. We use far less.

| Other ways | Dollars | Rupees | Remark |
|---|---|---|---|
| **No move: Render 512 MB and Neon paid** | 26.70 | 2,480 | The least work. Enough for the first shops |
| Render 2 GB and Neon paid | 44.70 | 4,150 | |
| AWS Lightsail 4 GB (disk, address and 4 TB traffic included) and Neon paid | 43.70 | 4,060 | Simpler and cheaper than EC2. **Check whether the credits cover it** |
| EC2 `t4g.medium` in place of `t3.medium` | 63.64 | 5,920 | ARM: needs its own image and test |
| EC2 and RDS `db.t4g.small` 20 GB, Singapore, in place of Neon | 91.52 | 8,510 | Point-in-time recovery up to 35 days, one bill, covered by credits |

An API and a database on one `t3.large` are possible too, but customers' books on a single server are not recommended.

- **With 1,000 dollars of credits** the server and logs (51.53 dollars) are paid for about 19 months, but not longer than the credits are valid. Neon, Brevo and Sevalla are never covered.
- With Render closed, 7 to 25 US dollars a month are saved.

## Security concerns

A server of our own means that **we** install security updates, watch it and answer at night. Render does this today. Name a person before the move.

**Checklist before traffic arrives**

- [ ] Root user has two-step sign-in and no access keys; people sign in with their own user.
- [ ] A budget with mails at 50, 80 and 100 percent, counted before credits.
- [ ] Security group: 80 and 443 only. No port for PostgreSQL (5432), Redis (6379), the API (4000) or SSH (22).
- [ ] Instance metadata only by version 2 (IMDSv2), disk encrypted.
- [ ] `api.env` and `ops.env` belong to root with mode 600. The API file holds no address of the database owner.
- [ ] `MFA_ENCRYPTION_KEY` and both token secrets taken over from Render; a copy in the owner's password manager.
- [ ] `TRUST_PROXY=1`, tested from two networks: a wrong value blocks everybody together or lets attackers hide.
- [ ] Automatic security updates and a day for restarts.
- [ ] Nightly backup to a second account, and one restore from exactly that copy.
- [ ] Alarm from outside AWS.

## If something fails

| What | What to do | Data lost | Back after |
|---|---|---|---|
| New version is faulty | Start the previous image. Migrations only add things, so the old version keeps working | None | Minutes |
| Server is gone | New server from the same files, or switch Render on again | None: data is at Neon and Sevalla | 1 to 2 hours |
| Data deleted or changed by mistake | Neon's history (free 6 hours, paid up to 7 days), into a new branch | Up to the chosen moment | About an hour |
| Neon is gone altogether | Newest nightly backup into any PostgreSQL 18 | Up to one day | 1 to 2 hours |
| Certificate has run out | `certbot renew` | None | Minutes |

The times are estimates until they have been practised. Restoring a live backup was practised on 25 December 2026: [1.5 seconds, every table equal](../execution/DATABASE_BACKUPS.md).

## Risks

| Risk | What reduces it |
|---|---|
| One server is one point of failure | Data is elsewhere; Render stays ready for two weeks |
| Nobody updates the server | Name a person before the move, or stay with Render |
| Credits end unnoticed | Budget before credits, dates in the calendar |
| Renewals run twice during the move | Suspend Render first, `JOBS_WORKER=0` on the new server until then |
| Staff locked out | Take over `MFA_ENCRYPTION_KEY` |
| Slow because of distance | API and database in the same region |

## Test requirements

1. `infrastructure/production/smoke-test.sh` on the server.
2. Restart the server: everything comes back by itself.
3. A port scan from outside finds only 80 and 443.
4. The address test for `TRUST_PROXY` from the [Render guide](RENDER_BACKEND_DEPLOYMENT.md#trust_proxy).
5. Backup, restore on another computer, `verify`.
6. A deployment and the way back, both timed.
7. The usual work of a shop on Android, iPhone and in the browser.

## Migration considerations

Nothing in the business code knows Render, Vercel, Neon, Upstash or AWS. Specific are only `render.yaml`, `apps/web/vercel.json`, one check in `vite.config.ts`, and the pooled address that `scripts/hosted-db.mjs` makes for Neon.
