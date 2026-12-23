# Technical architecture

Everything named "proposed" does not exist yet.

## Kept

Express API as a modular monolith, PostgreSQL with row-level security, Prisma, React web, Expo mobile, shared TypeScript package, BullMQ on Redis, S3-compatible files, whole-paise money, reversal-only accounting.

No microservices. Sales, stock and ledger must save together, and the measured limits come from caching, paging and a single live-update server, not from service size.

## Target

```
Website (pre-built) ─┐
Web app ─────────────┤
Mobile app ──────────┼─> API (several copies) ──> PostgreSQL
Portals ─────────────┤        │  outbox
Public API ──────────┘        v
                         Redis ──> Worker ──> email, payments, connectors, imports, exports
                                   AI worker (P3)
Files: S3-compatible        Monitoring, backups: outside the main server
```

API, worker and AI worker run the **same code** as separate processes.

## Changes by phase

| ID | Change | Reuses | Phase |
|---|---|---|---|
| ARC-1 | Production setup command | Catalogue sync | P0 |
| ARC-2 | Hosting, staging, automatic deploy and rollback | Dockerfiles, hosting guide | P0 |
| ARC-3 | Monitoring, scheduled encrypted backup, restore drill | Backup script, health checks | P0 |
| ARC-4 | Entitlement service, plan versions | Entitlement tables | P1 |
| ARC-5 | Event outbox | After-commit hooks | P1 |
| ARC-6 | Full API description, generated types | Existing generator | P1 |
| ARC-7 | Cache for session and permissions | Redis | P1 |
| ARC-8 | Several API copies: shared live updates and limits | Redis | P1 |
| ARC-9 | Paged lists, streamed reports, search indexes | List helpers, export jobs | P1 |
| ARC-10 | Import engine | Job runs, shared schemas | P1 |
| ARC-11 | Template layers | Versioned configuration | P1 |
| ARC-12 | Usage metering | Redis, jobs | P2 |
| ARC-13 | Daily summary tables | Outbox | P2 |
| ARC-14 | Time zone and currency per business | Stored but unused fields | P2 design, P4 use |
| ARC-15 | Enterprise deployment automation, control database | Same images | P4; manual procedure earlier |

## Main designs

**Entitlements (proposed).** `planVersion`, `planFeature`, `planLimit`, `entitlementOverride`, `usageCounter`. One function returns the full answer; one locked function reserves a limit. Existing checks are switched over one at a time, comparing old and new answers in tests first.

**Outbox (proposed).** A row is written in the same transaction as the business change. The worker delivers it at least once; receivers ignore repeats. Workflows, notifications, webhooks and analytics subscribe. Order is kept per record.

**Branch safety.** Loading a record for a write takes the person's branch access as an argument, so forgetting it does not compile.

**Repeat safety.** Every money or stock write requires a key. Both apps create it when a form opens, keep it through retries, and discard it after a definite answer. During the change, older phone versions without a key are still accepted.

**Accounts and login.** Password reset, invitation, verification and portal links share one single-use token design. MFA adds a second step to the existing session code.

**Regional design.** Country rules (tax, numbering, statutory payroll) sit behind an interface with India as the first version. No second country until India is complete.

**Enterprise.** Same release images, separate server, database, storage and keys. A control database, owned by TeamGoDevs, records customers, versions, health and licences, but no business data. The installation keeps working if the control service is unreachable.

## Code health

- Move logic out of the five largest route files when a feature touches them, not as a separate project.
- Merge duplicates as shared capabilities arrive: advances, expense posting, supplier payment, bookings, commission.
- Declare the undeclared module dependencies.
- Split the web download by area.

## Database changes

Add first, fill in the background, switch, remove later. Each migration is tested on a copy with production-like size. New tenant tables get row-level security, checked by the existing test. Production migrations need approval.

## Scale targets to prove (not measured yet)

200 tenants and 1,000 active users: common reads under 300 ms and a 10-line bill under 500 ms at the 95th percentile; reports over a million lines without memory growth. The only recorded test was one server on a laptop.

## Environments

Development, automated test, staging (production-like, invented data), production. Mobile has matching builds. Secrets live in a vault, never in the repository.
