# QA Report — Phase 0 and Phase 1

> Historical report from the MongoDB era; the data layer is now PostgreSQL (see docs/20).

Run date: 19 Dec 2026 · Branch `phase-1/foundation` · macOS arm64, Node 22.23, MongoDB 8.3 (single-node replica set), Chrome stable.
Every number below comes from a run on this date against the committed code. Nothing is extrapolated.

## Summary
| Test area | Result |
|---|---|
| Unit tests (`packages/shared`) | **27 passed / 0 failed** (money, permissions, module catalogue, schemas) |
| Integration tests (`apps/api`, real MongoDB replica set in memory) | **45 passed / 0 failed** across auth (12), tenancy (9), RBAC (10), modules (6), platform (8) |
| E2E browser tests (Playwright, real Chrome against the running stack) | **16 passed / 0 failed** (tenant 11, platform 5) |
| Typecheck (all packages) | clean |
| Production builds | API bundle built and started (`/readyz` ready); web build OK |
| Dependency audit (`pnpm audit --audit-level high`) | no known vulnerabilities |
| Security tests | see below. No open critical findings |
| Tenant isolation | see below. No leaks found |
| Financial calculations | money library only (bigint minor units), 9 unit tests. No financial postings exist yet |
| Inventory consistency | **not applicable yet**: inventory is Phase 2 |
| Visual QA | done on 21 screenshots, desktop 1440×900 and mobile 390×844. Defects found and fixed are listed below |
| Performance | **not measured yet**: load testing is scheduled for Phase 7 |
| Deployment | API bundle and seed verified locally. **Docker images, compose and CI not executed** (no Docker on this machine) |

## Security checks performed (automated unless noted)
- Passwords stored as Argon2id; password hash never returned by any endpoint (auth.test).
- Same error for unknown email and wrong password; lockout after 5 failures, audited (auth.test, e2e).
- Refresh-token rotation; reuse of an old token revokes the whole family; concurrent refresh with the same token: exactly one succeeds (auth.test).
- Refresh and logout require the `x-gdf-client` header (CSRF defence); cookies are httpOnly, `SameSite=Strict`, path-scoped.
- Logout, user disable and tenant suspension end sessions immediately, including outstanding access tokens (auth.test, platform.test).
- Tenant tokens rejected on platform routes and vice versa (separate secrets and audiences) (tenancy.test, platform.test, e2e).
- Privilege escalation through role edits, role assignment, user edits and the Owner role is refused (rbac.test).
- Security headers present: CSP, HSTS, nosniff, frame-deny, referrer policy (manual curl smoke check).
- Credential endpoint rate limit verified to trigger (observed in E2E reruns: HTTP 429 with a readable message).
- Seed/reset refuses non-local hosts and `NODE_ENV=production` (manual check of the built bundle).

## Tenant isolation
- Structural: querying a tenant model without tenant context throws; filters or saves targeting another organisation are refused; aggregates are scoped (tenancy.test).
- HTTP: another tenant's branch, warehouse, user and role ids return 404; another tenant's role or branch cannot be assigned; search never crosses tenants; malformed ids return 404, not 500 (tenancy.test).
- Platform console shows tenant metadata only: counts, subscription, profile. It has no routes that read tenant business records (platform.test).

## Visual QA: defects found and fixed in this pass
| Defect | Fix |
|---|---|
| Platform console rendered blank under `/platform-admin/*` | Relative nested routes |
| Field label read "PIN codeoptional" to screen readers | Separate " (optional)" marker |
| Filter controls stretched full width (caller classes lost to component defaults) | `cn()` with tailwind-merge in UI primitives |
| Login audit entries read "Priya Venkatesh Priya Venkatesh signed in" | Summary no longer repeats the actor |
| "1 tenants" | `countOf()` pluralisation helper |
| Audit IPs shown as `::ffff:127.0.0.1` | Stored as plain IPv4 |
| API production build failed (invalid tsup CLI flag) | `tsup.config.ts`; bundle built and started |
| Screenshots captured mid-render or mid-transition | Tests wait for content; screenshots finish CSS transitions |

Screens inspected: sign-in, registration (step 2), home (desktop and mobile), branches + location drawer + validation, roles permission matrix,
user drawer, users list (desktop and mobile), permission-denied, organisation settings, audit log, modules (empty state),
platform overview, tenants, tenant detail, plan drawer, plans, module catalogue, platform audit.
Regenerate them with `pnpm test:e2e`; they are written to `tests/e2e/screenshots/`, which is not committed.

## Known limitations (explicit)
1. **No business modules yet.** POS, inventory, purchasing, accounting, HRM, payroll and all industry packs are catalogued but not implemented. The platform refuses to publish them and tenants cannot activate them, so the customer app currently offers platform administration only.
2. Rate limiting uses an in-memory store, so it only holds for a single API instance. A Redis store is required before horizontal scaling.
3. Docker images, compose stack and CI workflow are untested (BLOCKED: no Docker runtime here; next step: run `docker compose up --build`, or push to GitHub so Actions runs).
4. Razorpay, WhatsApp and email integrations: not started; Razorpay is BLOCKED on test-mode keys.
5. Exceptional support access (time-limited, customer-visible) is not built yet.
6. No load or performance measurements yet.
7. The web bundle's main chunk is about 390 KB minified (before gzip). Route-level splitting already separates the tenant and platform apps; further splitting comes as modules land.
