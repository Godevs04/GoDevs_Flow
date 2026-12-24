# Moving the API to AWS

For developers and the owner. **A plan only. Nothing here may be carried out before the startup credits are approved and the owner agrees.**

## In short

Only the API moves, from Render to one EC2 server. The website stays on Vercel, the phone app stays the same, and the address `api.godevsflow.com` stays the same. Neon stays at first. Moving one thing at a time means that a fault has one possible cause.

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
- Also count disk, snapshots, public address, traffic and logs, not only the server. Use the AWS calculator for the chosen region; no figures are given here because none were checked.
- With Render closed, 7 to 25 US dollars a month are saved.

## Security concerns

A server of our own means that **we** install security updates, watch it and answer at night. Render does this today. Name a person before the move.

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
