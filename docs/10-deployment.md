# Deployment and Environment Configuration

> **Verification status:** the API production bundle (`pnpm --filter @godevsflow/api build`) and the web build were built and
> started locally. On 24 December 2026 the steps of the API image were repeated on a Mac without Docker: install, build, package,
> migrate twice, start in production mode, encrypted backup and restore all passed. **The images themselves have not been built
> yet**, because Docker is not available there. CI does it in the job `image` (`infrastructure/production/smoke-test.sh`).

## Topologies
| Mode | Description | `DEPLOYMENT_MODE` |
|---|---|---|
| Shared SaaS | One API fleet and one PostgreSQL 18 database; tenants isolated by `organizationId`, enforced in the data layer and again by PostgreSQL row-level security | `shared` |
| Dedicated | Same images and version, separate API + database for one customer | `dedicated` |

Both run the same versioned images. Nothing in business logic depends on a cloud provider.

## Images
```bash
docker build -f apps/api/Dockerfile -t godevsflow-api:<version> .
docker build -f apps/api/Dockerfile --target ops -t godevsflow-ops:<version> .   # backup and restore tools
docker build -f apps/web/Dockerfile -t godevsflow-web:<version> .
```
The web image is Nginx serving the SPA and proxying `/api` and `/socket.io` to the API on the same origin, which keeps
refresh cookies `SameSite=Strict`. Terminate TLS in front of it and set `TRUST_PROXY` to the number of proxies.

## Render, Vercel and Neon first
The first hosting is described in [docs/infrastructure](infrastructure/TEMPORARY_HOSTING_ARCHITECTURE.md). The next section is for the server on AWS that follows.

## Production on one server
`docker-compose.prod.yml` runs the API and Redis; `docker-compose.prod-db.yml` adds PostgreSQL 18, and is left out with a managed
database. Neither has a default password. Needs Docker Compose 2.20 or later.

1. Copy the repository at the released commit to `/opt/godevsflow`. Copy the three templates from `infrastructure/production/` to
   `/etc/godevsflow/` as `compose.env`, `api.env` and `ops.env` (owner root, mode 600) and fill them in.
2. For short: `gdf="docker compose --env-file /etc/godevsflow/compose.env -f docker-compose.prod.yml -f docker-compose.prod-db.yml"`

| Task | Command |
|---|---|
| Build | `$gdf --profile tools build api ops` |
| Start database and Redis | `$gdf up -d --wait postgres redis` |
| Migrate, before every new version | `$gdf run --rm migrate` |
| Start or replace the API | `$gdf up -d --wait api` |
| First setup | `$gdf run --rm -v "$PWD/catalogue.json:/tmp/catalogue.json:ro" api node dist/setup.js --catalogue /tmp/catalogue.json` |
| Backup now, list | `$gdf run --rm ops backup`, `$gdf run --rm ops list` |
| Closed businesses: list, erase one | `$gdf run --rm purge-closed`, `$gdf run --rm purge-closed --confirm <reference>` |
| Go back | Put the previous `GDF_VERSION` in `compose.env`, then start the API |

The API is reachable on `127.0.0.1:4000` only; Nginx stands in front of it. Logs are limited to 200 MB for each container.
`infrastructure/production/godevsflow.cron` is an example for the nightly backup and the weekly list of closed businesses.

## Environment
In production the API names every missing setting marked "yes" and does not start.

| Variable | Required in prod | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` disables dev secret fallbacks and the seed script |
| `DATABASE_URL` | yes | The restricted app role (`NOSUPERUSER NOBYPASSRLS`, not the table owner), so row-level security applies |
| `DATABASE_MIGRATE_URL` | release job only | Schema owner, used by `prisma migrate deploy` and `apply-rls.mjs`; never given to the running API |
| `DB_APP_ROLE` | no | Role that `apply-rls.mjs` grants to, default `gdf_app` |
| `DATABASE_POOL_MAX` | no | Connections per API process, default 20. Keep instances × pool under the server's `max_connections` (or use PgBouncer in transaction mode) |
| `JWT_SECRET`, `PLATFORM_JWT_SECRET` | yes | ≥ 32 chars each, different values (`openssl rand -base64 48`). The API refuses to start without them in production |
| `MFA_ENCRYPTION_KEY` | yes | Encrypts the authenticator secrets of TeamGoDevs staff and the signing secrets of customers' webhooks. A separate secret of its own; the API refuses to start in production without it. Keep it with the backups' secrets: if it is lost or changed, every staff member must set up their authenticator again (`mfa-reset`), and customers must make new webhook secrets |
| `CORS_ORIGINS` | yes | Comma-separated exact origins, `https` only in production |
| `APP_PUBLIC_URL` | yes | Address of the website, `https` in production. Links in messages start with it |
| `TRUST_PROXY` | yes | Number of proxies, `0` for none; drives client IP for rate limits and audit |
| `ACCESS_TOKEN_TTL_SECONDS` / `REFRESH_TOKEN_TTL_DAYS` | no | 900 / 14 |
| `AUTH_RATE_LIMIT` | no | Credential attempts per IP per 15 min, default 30 |
| `REGISTER_RATE_LIMIT` | no | New businesses per IP per hour, default 10 |
| `API_RATE_LIMIT` | no | Requests per minute per client IP across the API, default 600 (min 60) |
| `PUBLIC_API_RATE_LIMIT` | no | Requests per minute for each key of the public API, default 120 |
| `LOG_LEVEL` | no | pino level; auth headers, cookies and passwords are redacted |
| `DEPLOYMENT_MODE` | no | `shared` or `dedicated` |
| `SEED_PASSWORD`, `SEED_ALLOW_HOSTS` | dev only | Ignored / refused when `NODE_ENV=production` |

Secrets are injected by the platform's secret store (environment), never baked into images or committed.
An empty value in `.env` (e.g. `SMTP_HOST=`) counts as not set. The API reads the `.env` in the root and `apps/api/.env`; when both exist, `apps/api/.env` wins.

### Database time zone
The API runs every database session in UTC (`-c TimeZone=UTC`, added to `DATABASE_URL` in `apps/api/src/db/client.ts`), because
the Prisma pg adapter sends timestamps as UTC text without an offset. It checks this at startup and refuses to run if the
session is not UTC. A pooler that drops startup options (PgBouncer with `ignore_startup_parameters = options`) causes that;
set the zone on the role instead: `ALTER ROLE gdf_app SET TimeZone = 'UTC'`.

**Databases written before this fix.** If the server's zone was not UTC, the API stored every time it wrote early by the
zone's offset (5h30 on `Asia/Kolkata`). The API read its own values back correctly, so nothing looked wrong; after the
upgrade those rows display early by that offset. Check each existing database before upgrading its API:

```sql
-- As the app role, with the old connection settings (no options). UTC or Etc/UTC: nothing to do.
SELECT current_setting('TimeZone');
-- Server, database and role defaults, to see where a non-UTC zone comes from.
SELECT name, setting, source FROM pg_settings WHERE name = 'TimeZone';
SELECT d.datname, r.rolname, s.setconfig FROM pg_db_role_setting s
  LEFT JOIN pg_database d ON d.oid = s.setdatabase LEFT JOIN pg_roles r ON r.oid = s.setrole;
```

The official `postgres` container image defaults to UTC, so the container stack is not affected. A Homebrew or
distribution install usually takes the machine's zone and is.

If a database is affected, do not shift it blindly: it is mixed. Times written by Prisma are early, but times written by
`now()` inside SQL (some `updatedAt` values on stock balances, reservations, coupons and billing accounts, and everything the
account purge script writes) are already right, and `DATE` columns were never affected. Take a backup, stop the API, and
correct it column by column, or reseed if it is demo data (`pnpm db:seed:reset` erases and rebuilds a local database).

### API reference (Swagger)
`/api/docs` serves Swagger UI for the API, from `openapi.json` shipped in the image. It is off in production
unless `API_DOCS=true`. If you turn it on for a public server, consider restricting `/api/docs` at Nginx to your
office or VPN addresses: it publishes the full route map, although every route still needs a session.

### Background jobs and running more than one API instance
| Variable | Required in prod | Notes |
|---|---|---|
| `REDIS_URL` | yes for more than one instance | BullMQ queues and repeatable schedules, and shared rate-limit counters. Unset = jobs and schedules run in-process, which is only correct for a single instance |
| `JOBS_WORKER` | no | `1` (default) processes jobs and schedules; set `0` on request-only replicas that should enqueue but not process |
| `JOBS_REST_AFTER_MINUTES` | no | Only without Redis. After this many minutes without a request under `/api/`, default 10, the timed jobs rest, so that a database such as Neon can sleep. They go on within a minute of the next request, and run once every six hours meanwhile. `0` = never rest |

Health endpoints: `/healthz` is liveness (process up, no dependency checks); `/readyz` checks PostgreSQL;
`/health` reports PostgreSQL and Redis (`database`, `redis`, `jobs` mode) and returns 503 if either is down — point load
balancers and monitoring at `/health`.

Repeatable schedules registered on the job scheduler:

| Schedule | Interval | What it does |
|---|---|---|
| `workflow.escalations` | 5 min | Escalates overdue workflow approvals |
| `hotel.night-audit` | 5 min check | Runs each hotel's automatic night audit when its set IST time has passed |
| `ecommerce.release-holds` | 1 min | Releases lapsed online-order stock holds |
| `saas.renewals` | `SAAS_RENEWAL_INTERVAL_MINUTES` | Subscription renewals and overdue handling |

Background CSV exports (reports, financial statements) are jobs too; result files are kept 24 hours.

Real-time updates (socket.io) are **not yet shared across instances**: running several API servers needs a
socket.io Redis adapter, which is not built. Until then, live updates reach only clients connected to the same
instance (screens still refresh on their polling fallback).

### Email
| Variable | Notes |
|---|---|
| `BREVO_API_KEY` | Sends through Brevo's API. Used first when `SMTP_HOST` is set too |
| `SMTP_FROM`, `SMTP_REPLY_TO` | The sender (needed for Brevo too), and where answers go if not to the sender |
| `MAIL_DAILY_LIMIT` | Emails in 24 hours; alerts of businesses stop at two thirds of it |
| `SMTP_HOST`, `SMTP_PORT` (default 587), `SMTP_USER`, `SMTP_PASS` | Another mail server. Neither this nor `BREVO_API_KEY` set = email shown as "not set up"; deliveries are recorded as not sent |
| `SMTP_SECURE` | `1` for implicit TLS (port 465); otherwise STARTTLS. With `SMTP_USER` set, a server that offers no encryption is refused |

### WhatsApp (Meta WhatsApp Cloud API)
| Variable | Notes |
|---|---|
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Both needed; until set, WhatsApp is shown as "not set up" |
| `WHATSAPP_TEMPLATE` | Approved template name, default `gdf_notification`. It must have two body parameters: `{{1}}` the title, `{{2}}` the details/link |
| `WHATSAPP_TEMPLATE_LANG` | Template language code, default `en` |
| `WHATSAPP_API_BASE` | Default `https://graph.facebook.com/v21.0` |
| `APP_PUBLIC_URL` | Public web address used for links inside email and WhatsApp messages. Production: `https://godevsflow.com` |

### Document storage
| Variable | Notes |
|---|---|
| `DOCUMENT_STORAGE` | `local` (default, server disk) or `s3` |
| `DOCUMENT_STORAGE_DIR` | Folder for `local`. Required in production, on a disk that is kept and backed up |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION` (default `auto`) | For `s3`. The bucket is Sevalla's (Cloudflare R2). Without `S3_ENDPOINT` nothing is stored |
| `S3_FORCE_PATH_STYLE=1` | Only for stores that want the bucket in the path (MinIO). Not for Sevalla |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | From the Settings page of the bucket in Sevalla. The ID is the shorter one |
| `RECEIPT_PHOTOS_PER_RECEIPT` (6), `RECEIPT_PHOTO_MAX_MB` (5), `RECEIPT_PHOTOS_TOTAL_MB` (2048) | Limits for pictures of supplier bills. The total is for each organisation without the Documents module |

Keep the bucket private (no public access) with default encryption on; files are served through signed links
from the API.

### SaaS billing
| Variable | Notes |
|---|---|
| `SAAS_RENEWAL_INTERVAL_MINUTES` | Minutes between renewal runs (`saas.renewals` schedule), default 60; `0` turns the schedule off |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Online payment of subscription invoices. Until all three are set, paying is refused in plain words and everything else works. Production accepts only a live key, every other server only a test key. Webhook address: `<API address>/api/v1/webhooks/razorpay`; the proxy must pass the body on unchanged. Steps: `docs/launch/BILLING_AND_TRIAL_AUDIT.md` |
| `RAZORPAY_ALLOW_TEST_KEY` | `1` only on a staging server that runs in production mode, so that it accepts a test key. Default `0` |

## Release procedure
1. CI green on the release commit (typecheck, unit + integration tests, build, audit, E2E).
2. Build and tag images with the version.
3. Take a database snapshot (see below).
4. Run the migration job with the owner URL: `prisma migrate deploy && node scripts/apply-rls.mjs` (in the API image; the
   compose `migrate` service does this). Migrations are reviewed in the pull request; a migration that drops or rewrites
   data needs a fresh backup and explicit sign-off before it runs.
5. Deploy API; on start it syncs the module catalogue (idempotent). Readiness is `/readyz`.
   **First release only:** set up the empty database before anyone signs up. Copy `setup/catalogue.example.json`, fill in
   every price (in paise) and limit, check it with `node dist/setup.js --check catalogue.json`, then run
   `node dist/setup.js --catalogue catalogue.json` in the API image (`pnpm platform:setup --catalogue …` from the repository).
   The plans stay hidden and nobody can sign up until they are published in the platform console; `--publish` does it at once.
   It asks for the first administrator's email, name and password; for an unattended run set `SETUP_ADMIN_EMAIL`,
   `SETUP_ADMIN_NAME` and `SETUP_ADMIN_PASSWORD` for that one command and remove them afterwards. There is no default
   password or price. Running it again changes nothing that exists.
   The administrator then signs in at `/platform-admin` straight away and links an authenticator app: until that is done,
   anyone who has the password could link theirs. If someone loses their phone and recovery codes, run
   `node dist/mfa-reset.js <email>` (`pnpm platform:mfa-reset <email>` from the repository).
6. Deploy web. Hashed assets are immutable; `index.html` is `no-cache`.
7. Graceful shutdown: SIGTERM stops accepting connections, drains, then closes the database pool.

## Backups and restore
- Managed PostgreSQL: enable continuous backup with point-in-time recovery (WAL archiving).
- Self-hosted: `ops backup` every night (`scripts/ops-backup.mjs`, in the `ops` image). It takes a snapshot with `db-backup.mjs`
  (a `pg_dump` file plus a manifest of row counts and checksums), adds the uploaded files when they are on this server, encrypts
  everything with [age](https://age-encryption.org), copies it with [rclone](https://rclone.org) to the place in `BACKUP_REMOTE`,
  reads the copy back, and only then deletes copies older than `BACKUP_KEEP_DAYS`. No provider is chosen; all settings are in
  `infrastructure/production/ops.env.example`. The key that opens the backups must not be on the server. With `s3` storage the
  bucket needs its own versioning or copy. Add WAL archiving (e.g. pgBackRest) for point-in-time recovery.
- Getting one back: create the role `gdf_app`, an empty database, and an empty folder for files. Then, with the secret key mounted:
  `$gdf run --rm -v /safe/key.txt:/key.txt:ro -v /srv/restored:/restored -e BACKUP_AGE_IDENTITY_FILE=/key.txt
  -e RESTORE_DATABASE_URL=… -e RESTORE_FILES_DIR=/restored -e GDF_ALLOW_REMOTE_RESTORE=yes ops restore <name>`. The user of the
  image (id 1000) must be able to read the key and write the folder. It refuses a database or folder that is not empty and
  compares every table at the end.
- Restore drill (before go-live and quarterly): `createdb scratch`, then
  `node scripts/db-backup.mjs restore <dir> postgresql://owner@host/scratch` and
  `node scripts/db-backup.mjs verify <dir> postgresql://owner@host/scratch` (every table's count and checksum must match);
  start an API against it, sign in, compare tenant counts. Restore refuses non-local targets unless
  `GDF_ALLOW_REMOTE_RESTORE=yes`, and a non-empty database unless `--drop`.
- Dedicated deployments get their own database (and own backups) with the same migrations.
- Seed and reset scripts refuse any non-local host and any production environment.

## Local container stack
```bash
docker compose up --build                       # web on http://localhost:8080
docker compose run --rm api node dist/seed.js --reset   # after the migrate service has finished
```
