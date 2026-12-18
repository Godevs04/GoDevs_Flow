# Deployment and Environment Configuration

> **Verification status:** the API production bundle (`pnpm --filter @godevsflow/api build`) and the web build were built and
> started locally. The Dockerfiles, `docker-compose.yml` and the CI workflow are written but **have not been executed**:
> Docker is not available on the development machine and the repository has not been pushed to CI yet.

## Topologies
| Mode | Description | `DEPLOYMENT_MODE` |
|---|---|---|
| Shared SaaS | One API fleet and one MongoDB replica set; tenants isolated by `organizationId` enforced in the data layer | `shared` |
| Dedicated | Same images and version, separate API + database for one customer | `dedicated` |

Both run the same versioned images. Nothing in business logic depends on a cloud provider.

## Images
```bash
docker build -f apps/api/Dockerfile -t godevsflow-api:<version> .
docker build -f apps/web/Dockerfile -t godevsflow-web:<version> .
```
The web image is Nginx serving the SPA and proxying `/api` and `/socket.io` to the API on the same origin, which keeps
refresh cookies `SameSite=Strict`. Terminate TLS in front of it and set `TRUST_PROXY` to the number of proxies.

## Environment
| Variable | Required in prod | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` disables dev secret fallbacks and the seed script |
| `MONGODB_URI` | yes | Must be a **replica set** (transactions). Use a managed cluster or 3-node set |
| `JWT_SECRET`, `PLATFORM_JWT_SECRET` | yes | ≥ 32 chars each, different values (`openssl rand -base64 48`). The API refuses to start without them in production |
| `CORS_ORIGINS` | yes | Comma-separated exact origins |
| `TRUST_PROXY` | yes behind a proxy | Number of hops; drives client IP for rate limits and audit |
| `ACCESS_TOKEN_TTL_SECONDS` / `REFRESH_TOKEN_TTL_DAYS` | no | 900 / 14 |
| `AUTH_RATE_LIMIT` | no | Credential attempts per IP per 15 min, default 30 |
| `LOG_LEVEL` | no | pino level; auth headers, cookies and passwords are redacted |
| `DEPLOYMENT_MODE` | no | `shared` or `dedicated` |
| `SEED_PASSWORD`, `SEED_ALLOW_HOSTS` | dev only | Ignored / refused when `NODE_ENV=production` |

Secrets are injected by the platform's secret store (environment), never baked into images or committed.

## Release procedure
1. CI green on the release commit (typecheck, unit + integration tests, build, audit, E2E).
2. Build and tag images with the version.
3. Take a database snapshot (see below).
4. Deploy API; on start it syncs indexes and the module catalogue (idempotent). Readiness is `/readyz`.
5. Deploy web. Hashed assets are immutable; `index.html` is `no-cache`.
6. Graceful shutdown: SIGTERM stops accepting connections, drains, then closes MongoDB.

## Backups and restore
- Managed MongoDB: enable continuous backup with point-in-time restore.
- Self-hosted: `mongodump --uri "$MONGODB_URI" --oplog --gzip --archive=godevsflow-$(date +%F).gz` daily, kept 30 days off-host.
- Restore drill (must be run before go-live and quarterly): restore into a scratch cluster with
  `mongorestore --uri "$SCRATCH_URI" --oplogReplay --gzip --archive=<file>`, start an API against it, sign in, compare tenant counts.
- Seed and reset scripts refuse any non-local host and any production environment.

## Local container stack
```bash
docker compose up --build                       # web on http://localhost:8080
docker compose exec api node dist/seed.js --reset
```
