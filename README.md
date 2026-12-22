# GoDevsFlow

Modular, multi-tenant business platform (ERP · POS · inventory · accounts · HRM) by **TeamGoDevs**.
India-first (GST, ₹, Indian number grouping), international-ready.

> **Status: Phase 1 (platform foundation) complete.** Business modules (POS, inventory, accounting, HRM, industry packs)
> are catalogued but **not yet implemented**; the platform refuses to publish or activate them until they ship.
> See [`docs/08-implementation-checklist.md`](docs/08-implementation-checklist.md) for the real status.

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
cp .env.example .env          # dev falls back to clearly-labelled dev-only JWT secrets
pnpm dev:db                   # creates the app role and database, runs migrations + row-level security
pnpm db:seed:reset            # synthetic demo organisations (refuses non-local / production targets)
pnpm dev:api                  # http://127.0.0.1:4000  (/healthz, /readyz)
pnpm dev:web                  # http://127.0.0.1:5173  (/app, /platform-admin)
```

The baseline migration in `apps/api/prisma/migrations` is still pending (see the "Data layer: PostgreSQL" section of
the implementation checklist); until it is committed, `pnpm dev:db` creates the role and database but has no migration to apply.

Demo sign-ins are listed in `docs/local-dev-credentials.md`, which is created locally and never committed.

## Checks

```bash
pnpm -r typecheck
pnpm -r test                  # shared unit tests + API integration tests (PostgreSQL 17 on localhost; TEST_PG_ADMIN_URL overrides)
AUTH_RATE_LIMIT=5000 pnpm dev:api   # then, with dev:web running:
pnpm db:seed:reset && pnpm test:e2e
pnpm docs:rbac                # regenerate the RBAC matrix from code
```

## Documentation

| # | Document |
|---|---|
| 01 | [System architecture](docs/01-system-architecture.md) |
| 02 | [Database schema](docs/02-database-schema.md) |
| 03 | [API standards & inventory](docs/03-api-standards-and-inventory.md) |
| 04 | [Modules, dependency map & screens](docs/04-modules-and-screens.md) |
| 05 | [RBAC & permission matrix](docs/05-rbac-permission-matrix.md) (generated) |
| 06 | [Design system](docs/06-design-system.md) |
| 07 | [Testing strategy](docs/07-testing-strategy.md) |
| 08 | [Implementation checklist](docs/08-implementation-checklist.md) |
| 09 | [Risks & external dependencies](docs/09-risks-and-dependencies.md) |
| 10 | [Deployment & environment configuration](docs/10-deployment.md) |
| 11 | [QA report — Phase 1](docs/11-qa-report-phase-1.md) |
| 12 | [System design](docs/12-system-design.md) |
| 13 | [Data flow diagrams](docs/13-data-flow-diagrams.md) |
| 14 | [Class and ER diagrams](docs/14-class-and-er-diagrams.md) |
| 15 | [Sequence diagrams](docs/15-sequence-diagrams.md) |
| 16 | [QA report — Phases 2 to 4](docs/16-qa-report-phase-2-4.md) |
| 17 | [QA report — Phases 5 to 7](docs/17-qa-report-phase-5-7.md) |
| 18 | [QA report — Gap-closure release](docs/18-qa-report-gap-closure.md) |
| 19 | [API endpoint inventory](docs/19-api-endpoint-inventory.md) |
| 20 | [PostgreSQL data layer](docs/20-postgresql-data-layer.md) |
