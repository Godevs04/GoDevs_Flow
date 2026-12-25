# Developer setup

For people of TeamGoDevs who work on the code. No password, key or address of a live service belongs in this file;
settings are described in the example files (`.env.example`) beside each part.

## Repository

```
apps/api          Express 5 + Prisma 7 / PostgreSQL 17 API (modular monolith)
apps/web          React 19 + Vite SPA: customer app (/app) and platform console (/platform-admin)
packages/shared   Permission catalogue & evaluator, module catalogue, money (bigint), Zod schemas
tests/e2e         Playwright browser tests against the running stack
infrastructure/   Nginx config;  Dockerfiles live beside each app
docs/             Architecture, schema, API, RBAC matrix, testing, deployment, QA reports
scripts/          Dev database setup, backup/restore, doc generators, probes
```

## Developer setup

Requirements: Node 22, pnpm 10 (`corepack enable`), PostgreSQL 17 (`brew install postgresql@17 && brew services start postgresql@17`), Chrome for E2E.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # the API's settings; website and phone app need none on this computer
pnpm dev:db                   # creates the app role and database, runs migrations + row-level security
pnpm db:seed:reset            # synthetic demo organisations (refuses non-local / production targets)
pnpm dev:api                  # http://127.0.0.1:4000  (/healthz, /readyz)
pnpm dev:web                  # http://127.0.0.1:5173  (/app, /platform-admin)
```

The seed command prints which demo businesses it made. Sign-in details for them stay on your own computer and are never committed.

## Checks

```bash
pnpm -r typecheck
pnpm -r test                  # shared unit tests + API integration tests (PostgreSQL 17 on localhost; TEST_PG_ADMIN_URL overrides)
AUTH_RATE_LIMIT=5000 REGISTER_RATE_LIMIT=5000 pnpm dev:api   # then, with dev:web running:
pnpm db:seed:reset && pnpm test:e2e
pnpm docs:rbac                # regenerate the RBAC matrix from code
```

## All documents

| # | Document |
|---|---|
| 01 | [System architecture](01-system-architecture.md) |
| 02 | [Database schema](02-database-schema.md) |
| 03 | [API standards & inventory](03-api-standards-and-inventory.md) |
| 04 | [Modules, dependency map & screens](04-modules-and-screens.md) |
| 05 | [RBAC & permission matrix](05-rbac-permission-matrix.md) (generated) |
| 06 | [Design system](06-design-system.md) |
| 07 | [Testing strategy](07-testing-strategy.md) |
| 08 | [Implementation checklist](08-implementation-checklist.md) |
| 09 | [Risks & external dependencies](09-risks-and-dependencies.md) |
| 10 | [Deployment & environment configuration](10-deployment.md) |
| 11 | [QA report — Phase 1](11-qa-report-phase-1.md) |
| 12 | [System design](12-system-design.md) |
| 13 | [Data flow diagrams](13-data-flow-diagrams.md) |
| 14 | [Class and ER diagrams](14-class-and-er-diagrams.md) |
| 15 | [Sequence diagrams](15-sequence-diagrams.md) |
| 16 | [QA report — Phases 2 to 4](16-qa-report-phase-2-4.md) |
| 17 | [QA report — Phases 5 to 7](17-qa-report-phase-5-7.md) |
| 18 | [QA report — Gap-closure release](18-qa-report-gap-closure.md) |
| 19 | [API endpoint inventory](19-api-endpoint-inventory.md) |
| 20 | [PostgreSQL data layer](20-postgresql-data-layer.md) |
| 21 | [QA report — PostgreSQL data layer](21-qa-report-postgresql.md) |
| — | [Plain-SQL scripts: DDL, sample DML, checks, pgAdmin guide](../database/README.md) |
