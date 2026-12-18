# Testing Strategy

| Layer | Tool | Scope | Runs against |
|---|---|---|---|
| Unit | Vitest | money arithmetic, permission evaluator, module dependency resolver, tax engine | pure functions |
| Integration (API) | Vitest + Supertest | every route: auth, validation, permission denial, tenant isolation, transactions | `mongodb-memory-server` replica set, fresh DB per file |
| Concurrency | Vitest + Supertest | parallel invoice numbering & stock deduction (`Promise.all` N requests) | replica set |
| Component | React Testing Library | complex widgets (permission matrix, POS ticket, designer) | jsdom |
| E2E | Playwright (Chrome channel) | real browser vs running API + web, seeded DB; screenshots stored in `tests/e2e/screenshots` | local dev stack |
| Security | `pnpm audit`, header assertions, tenant-isolation suite | | CI |

Rules
- A feature is "done" only when its API integration tests and at least one E2E path pass.
- Tenant isolation suite creates two orgs and asserts every list/get/update/delete endpoint returns 404/empty for the other org's ids.
- Tests never hit external services; payment gateways use adapter fakes with recorded webhook payloads; real-credential tests are marked **BLOCKED** until sandbox keys exist.
- Results are recorded in `docs/qa-report.md` with exact commands and counts — never summarised as "all green" without output.
