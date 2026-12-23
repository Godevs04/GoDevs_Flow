# 02. Repository inventory

Audited at commit `374651b` (`main`), 23 December 2026. The audit was read-only: no source file was changed, nothing was installed, migrated or deployed.

## How evidence is cited in these reports

- `path:line` refers to the code at that commit. To keep tables readable, three prefixes are used in every report:
  - `API/` = `apps/api/src/modules/`
  - `WEB/` = `apps/web/src/app/`
  - `SHARED/` = `packages/shared/src/`
- "Confirmed" means read in the code. The app was not exercised by hand for this audit.
- "Missing" means a search of the API, web, mobile, shared package and database schema found nothing.
- Test results come from GitHub Actions run 51305360296 on this commit. Tests were not re-run locally, because the API suite applies migrations to temporary databases.

## Structure

| Path | What it is |
|---|---|
| `apps/api` | Node 22 / Express 5 REST API with Prisma 7 on PostgreSQL 17 |
| `apps/web` | React 19 / Vite single-page app: public site, tenant app, platform console, tenants' online shops |
| `apps/mobile` | Expo SDK 58 / React Native app for iOS and Android |
| `packages/shared` | Zod schemas, permissions, module catalogue, tax and payroll arithmetic, customisation rules |
| `infrastructure` | Nginx configuration, PostgreSQL role script |
| `scripts` | Backup, API document, load test, screenshots, reviewer accounts |
| `tests/e2e` | Playwright browser tests |
| `docs` | Architecture, QA reports, user guide, mobile and release documents |

984 tracked files; about 84,000 lines of TypeScript under `apps` and `packages`, tests and seed data included.

## Entry points

| Process | Entry | Notes |
|---|---|---|
| API | `apps/api/src/server.ts:11` | Connects the database, syncs the module catalogue, starts live updates and jobs, listens |
| HTTP app | `apps/api/src/app.ts:62` | Security headers, logging, CORS, rate limits, routers, error handler |
| Web | `apps/web/src/main.tsx:22` | Seven lazily loaded root routes |
| Mobile | `apps/mobile/src/app/_layout.tsx` | Expo Router |
| Demo seed | `apps/api/src/scripts/seed.ts` | Refuses production |
| Erase closed accounts | `accounts:purge` script | Run by hand |

## Database

| Item | Value | Evidence |
|---|---|---|
| Models | 250 | `apps/api/prisma/schema/*.prisma` |
| Migrations | 3 (baseline, idempotent writes, account deletion) | `apps/api/prisma/migrations` |
| Indexes in the baseline | 750 | `apps/api/prisma/migrations/20261222000000_baseline/migration.sql` |
| Money | `BIGINT` paise; no floating-point money column. The only `DOUBLE PRECISION` columns are a print width and a parcel weight | same file |
| Row-level security | One policy on every table with a required `organizationId`, plus `organizations` | `apps/api/prisma/rls.sql:33-50` |
| Extra constraints | 26 SQL files: checks, partial unique indexes, journal balance trigger | `apps/api/prisma/constraints` |

## API organisation

- One Express app; 45 files declare routes across 30 module folders. 656 documented operations (`apps/api/openapi.json`).
- Version prefix `/api/v1`. No second version or deprecation policy exists.
- Route files hold validation, authorisation and much of the business logic. The largest are `API/realestate/realestate.routes.ts` (1,001 lines), `API/construction/construction.routes.ts` (925) and `API/hotel/hotel.routes.ts` (905). There is no controller layer; 21 `*.service.ts` files hold the shared logic.
- The API document describes request bodies but **not response bodies** (every success response has an empty schema).

## Background work

| Job | Interval | Evidence |
|---|---|---|
| Approval escalation | 5 min | `API/jobs/schedules.ts:19` |
| Hotel night audit | 5 min check | `API/jobs/schedules.ts:21` |
| Release lapsed online-order stock | 1 min | `API/jobs/schedules.ts:23` |
| Subscription renewals | 60 min default | `API/jobs/schedules.ts:25` |
| CSV exports, email and WhatsApp sending | On demand | `API/jobs/runs.service.ts:78`, `API/customization/notify.service.ts:114` |

With `REDIS_URL` jobs run on BullMQ; without it they run inside the API process and are lost if it stops (`apps/api/src/lib/jobs/queue.ts:208`).

## Deployment

| Item | State |
|---|---|
| API and web Dockerfiles, `docker-compose.yml` | Written, never run (`docs/10-deployment.md`) |
| API server Nginx file, Vercel file | Written, never used on a real server |
| CI | Types, lint, unit, API, mobile and browser tests, dependency audit |
| Automatic deployment | None |
| Live environment | None found |

## Tests (GitHub Actions, this commit)

| Suite | Result |
|---|---|
| Shared package | 62 passed |
| API | 273 passed in 43 files |
| Mobile | 57 passed |
| Browser | 24 passed |
| Dependency audit | 6 moderate, none high or critical |

No code-coverage measurement is configured. There are no recorded device tests, and Android has never been compiled.

## Audit limits

- Production settings, prices and data could not be inspected, because no production environment exists. Plans and prices quoted here come from the seed script.
- Screenshots in `docs/user-guide` predate the current design in places, so visual findings rest mainly on code.
- Four external services have no credentials here (payment gateway, email, WhatsApp, S3), so their live behaviour is unknown.
