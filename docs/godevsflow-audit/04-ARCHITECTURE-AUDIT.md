# 04. Architecture audit

Path prefixes are defined in [report 02](02-REPOSITORY-INVENTORY.md); IDs such as S2 and P1 in [report 07](07-SECURITY-AND-PERFORMANCE-AUDIT.md).

## Current architecture

```
Browser app ─┐
Mobile app ──┼─> one Express API ──> one PostgreSQL database (all tenants, row-level security)
Online shop ─┘        │
                      ├─> job runner (inside the API, or BullMQ on Redis)
                      ├─> live updates (one server only)
                      └─> files (local disk or S3-compatible)
```

It is a modular monolith: one deployable API whose folders are business modules.

**Working well**

- Every industry pack bills through the same `createSale` (`API/sales/sales.service.ts:123`), moves stock through `moveStock` (`API/inventory/stock.service.ts:29`) and posts through `postJournal` (`API/accounting/ledger.service.ts:105`).
- Tenant context, transactions and retries are handled in one place (`apps/api/src/db/client.ts`).
- Module dependencies are declared and checked for cycles (`SHARED/modules/dependencies.ts:36`).

**Weak points**

| Issue | Effect | Evidence |
|---|---|---|
| Business logic sits in very large route files | Hard to reuse from a public API, automation or AI | five route files over 800 lines |
| Undeclared dependencies: education and real estate declare only CRM, projects declare nothing, yet all create invoices | Invoices can exist while Sales and Accounts are switched off | `SHARED/modules/catalog.ts`; `API/education/education.routes.ts:716` |
| The credit-limit override belongs to the wholesale pack | Without it even an owner cannot override, and four other places grant it to themselves to work around that | `API/sales/sales.service.ts:210` |
| Pharmacy and electronics routes live in the retail module | Unclear ownership | `API/retail/retail.routes.ts:219` |
| Repeated logic: advances (sales, hotel), expense posting (3 places), supplier payment (2), appointment clash check (2), commission (2) | Fixes must be made several times | `API/sales/advances.service.ts:50`, `API/hotel/hotel.service.ts:244`, `API/projects/costing.ts:114` |
| Core and industry code import the customisation module directly | Tight coupling; events cannot reach other listeners | `API/sales/sales.service.ts:10` |

No module cycle was found in the declared catalogue. Import-level cycles were not checked with a tool.

## Recommendation: keep the modular monolith

Nothing in the evidence calls for microservices. Billing, stock and accounts must commit together, which one database transaction does well. The measured limits are missing caching, unpaged reads and single-server live updates; splitting services would fix none of them.

Separate **processes**, not services, from the same code:

| Process | Why | Already possible? |
|---|---|---|
| API | Requests | Yes |
| Worker | Exports, email, renewals; later automation and connectors | Yes: `JOBS_WORKER=0` on API servers |
| AI and document processing worker | Slow, costly, needs its own limits | Later |

Then draw clearer lines inside the code: move logic from routes to services, and publish domain events that customisation, webhooks and analytics can all receive.

## Multi-tenancy against the confirmed hybrid model

| Capability | Today | Gap |
|---|---|---|
| Shared database with strict isolation | Working, in two layers | Startup check on the database role |
| Central tenant registry | `organizations` in the business database | No separate registry; no region, database or version recorded |
| Tenant lifecycle | Trial, active, past due, suspended, cancelled, closing | No archive or export-on-exit |
| Provisioning | Automatic, one transaction (`API/core/onboarding.service.ts:22`) | Modules start switched off |
| Database routing | **None**: one `DATABASE_URL` per process (`apps/api/src/server.ts:12`) | All |
| Dedicated database assignment | A manual register (`API/platform/platform-ops.routes.ts:323`) | Nothing is created or connected |
| Migration orchestration | One command, one database | Version tracking and rollout across many databases |
| Backup management | Script for a whole database | Schedule, off-site copy, restore of a single tenant |
| Suspension and restoration | Working (`API/platform/platform.routes.ts:175`) | Live connections stay open (S2) |
| Moving a tenant between databases | None | Export, import, verification, cut-over |

`DEPLOYMENT_MODE` is only written to the startup log (`apps/api/src/server.ts:21`). It changes no behaviour.

### Options for enterprise databases (owner decision 4 in report 10)

| | A. Separate deployment per enterprise | B. One API, routed to many databases |
|---|---|---|
| How | Same images, own database and address | API looks up the tenant and picks a connection |
| Code change | Small | Large: sign-in, sessions, plans, jobs and platform reports all assume one database |
| Isolation | Strongest | Strong for data; shared processes |
| Running cost | Higher per customer | Lower per customer |
| Supports "dedicated deployment" | Yes | No |

**Recommendation: A first**, with a small central registry recording each customer's address, version and health. Consider B when the number of enterprise customers makes A costly. Either way, move plans, subscriptions and the registry into a control database that TeamGoDevs owns; today a separate deployment would hold its own copy of plans and billing.

## Subscription engine

Described in [report 05](05-SUBSCRIPTION-AND-ENTITLEMENT-PLAN.md). In short: billing records are careful and transactional, but entitlements stop at whole modules plus three limits, and money is confirmed by hand.

## Background jobs

| Topic | Finding |
|---|---|
| Retries | Export 2 attempts, messages 5, with growing delays |
| Durability | Only with Redis. Make Redis mandatory in production |
| Business events | Raised after commit but in memory; a crash loses the workflow or notification |
| Visibility | No screen for failed or waiting jobs, though counts exist (`apps/api/src/lib/jobs/queue.ts:234`) |

Recommended: write events to an "outbox" table in the same transaction, and let the worker deliver them. Webhooks, automation, connectors and AI can then all rely on it.

## API

| Topic | Finding |
|---|---|
| Errors | Consistent shape with code and request id (`apps/api/src/app.ts:135`) |
| Validation | Consistent, shared schemas |
| Documentation | Requests only; response shapes missing, so no reliable SDK or partner contract can be generated |
| Versioning | `/v1` prefix; no change policy |
| Success shapes | Mixed: some lists return `page` and `total`, others only `items` |
| Rate limits | Per internet address, not per tenant, user or plan |

## Integrations and portals

| Capability | Status |
|---|---|
| API keys, OAuth, public API | Missing |
| Outgoing and incoming webhooks | Missing |
| Connector registry, permissions, logs, retries, discovery | Missing |
| Razorpay | Placeholder that refuses (`API/platform/payment-adapters.ts:45`) |
| WhatsApp Business | Adapter for staff alerts; needs an account (`API/customization/delivery.adapters.ts`) |
| Email | SMTP adapter; needs an account |
| SMS, Tally, Shopify, WooCommerce, shipping, Google Workspace, Microsoft 365 | Missing |
| Customer and supplier portals | Missing. Online order tracking by secret link is the only external access |

Build order: outbox, webhooks, API keys, connector framework, then connectors. Portals need their own kind of login. Do not reuse staff accounts, which count towards user limits and carry internal permissions.

## AI, automation and smart documents

| Area | Today | Needed first |
|---|---|---|
| AI assistant | Nothing | Read-only business queries that apply the user's own permissions, usage metering, consent and provider choice |
| Forecasts and anomaly detection | Nothing | Daily summary tables, several months of clean data |
| Business Health Score | Nothing | Agreed formula; can be plain arithmetic, no AI |
| Automation | Trigger, condition, action engine with versions, rollback, run history and escalation | More triggers, schedules, webhooks, ordered steps, retries, visual builder, templates |
| Smart documents | Upload, versions, access control | OCR provider, review screen, duplicate check |

Rules to keep: AI goes through the same permission checks as a person. It prepares drafts; a person approves financial postings, payments, payroll and deletions. The approval engine already blocks self-approval except for full-access users (`API/customization/workflow.service.ts:224`), and that exception needs review.

Order: metering, more triggers and templates, visual builder, smart purchase bills, read-only assistant, forecasts.

## Mobile

The native app exists (Expo, TypeScript, Expo Router) and uses the same API and permission rules. It is not a WebView. Gaps:

- Response types are written by hand (`apps/mobile/src/api/types.ts`) and only the billing, money and permission packages are shared. Generating them from a complete API document would fix this for web and mobile together.
- No industry screens, push notifications or offline work.
- Android has never been built, and no test has run on a real phone.

## Platform administration

| Capability | Status |
|---|---|
| Tenants, suspend and restore, plans, module catalogue and prices | Working |
| Billing, orders, manual payment confirmation, renewals | Working |
| Support access: owner-granted, time-limited, read-only, audited | Working, and a real strength (`API/platform/support-access.ts:13`) |
| Audit log | Working |
| TeamGoDevs staff accounts | Missing (B2) |
| Usage, storage and API metering | Missing |
| Provisioning status, database assignment | Missing; manual register only |
| Integration management, health, job monitoring, announcements, support tickets | Missing |

Platform and customer administration are properly separate: different accounts, signing keys, cookies and routes (`apps/api/src/lib/auth-tokens.ts:25`).
