# Testing Strategy

| Layer | Tool | Scope | Runs against |
|---|---|---|---|
| Unit | Vitest | money arithmetic, permission evaluator, module dependency resolver, tax engine | pure functions |
| Integration (API) | Vitest + Supertest | every route: auth, validation, permission denial, tenant isolation, transactions | PostgreSQL 17: a template database built once per run (schema, row-level security, constraints), copied per test file, connected to as the restricted app role |
| Database guarantees | Vitest (`apps/api/test/database.test.ts`) | foreign keys incl. cross-tenant, row-level security through raw SQL, rollback, deferred journal-balance trigger, stock/ledger reconciliation, index use, backup → restore → verify | same per-file database; owner connection where a check needs to see every tenant |
| Concurrency | Vitest + Supertest | parallel invoice numbering, stock deduction and idempotent replays (`Promise.all` N requests) | same per-file database |
| Component | React Testing Library | complex widgets (permission matrix, POS ticket, designer) | jsdom |
| E2E | Playwright (Chrome channel) | real browser vs running API + web, seeded DB; screenshots stored in `tests/e2e/screenshots` | local dev stack |
| Security | `pnpm audit`, header assertions, tenant-isolation suite | | CI |

Rules
- A feature is "done" only when its API integration tests and at least one E2E path pass.
- Tenant isolation suite creates two orgs and asserts every list/get/update/delete endpoint returns 404/empty for the other org's ids.
- Tests never hit external services; payment gateways use adapter fakes with recorded webhook payloads; real-credential tests are marked **BLOCKED** until sandbox keys exist.
- Integration tests run with row-level security in force: the API under test connects as `gdf_app` (`NOSUPERUSER NOBYPASSRLS`); only checks that must see every tenant (reconciliation, backup) open a separate owner connection. Set `TEST_PG_ADMIN_URL` to point the suite at a cluster (default: the OS user on `localhost:5432`); runs use random database names, so parallel runs can share a cluster. Details: doc 20 §6.
- Results are recorded in `docs/qa-report.md` with exact commands and counts — never summarised as "all green" without output.
