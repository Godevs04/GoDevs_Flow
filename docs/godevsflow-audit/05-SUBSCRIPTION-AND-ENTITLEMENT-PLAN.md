# 05. Subscription and entitlement plan

Path prefixes are defined in [report 02](02-REPOSITORY-INVENTORY.md); IDs in [report 07](07-SECURITY-AND-PERFORMANCE-AUDIT.md). The four tiers are proposals. No price is decided here.

## What exists today

Plans created by the seed script (`apps/api/src/scripts/seed.ts:65-82`). Production has none until someone creates them.

| | Starter | Growth | Enterprise |
|---|---|---|---|
| Trial | 14 days | 14 days (default plan) | 30 days |
| Users / branches / warehouses | 3 / 1 / 2 | 15 / 5 / 10 | 200 / 50 / 100 |
| Modules | Catalogue, customers, inventory, POS | Adds purchasing, accounting, people, documents | All, including industry packs |

There is no Professional plan. **Industry packs come only with Enterprise or as paid add-ons.** An add-on ordered during a trial is not switched on until payment is confirmed (`API/platform/billing.service.ts:571`), so a restaurant trying Growth cannot try the restaurant pack.

## Engine capability

| Requirement | Status | Evidence or gap |
|---|---|---|
| Plan and module entitlements | Working | Checked on every permission (`apps/api/src/middleware/auth.ts:98`) |
| Feature entitlements inside a module (API, AI, builder) | Missing | No feature concept |
| User, branch, warehouse limits | Partial | Enforced on creation; bypasses in S8 |
| Storage, API, AI, automation, integration limits | Missing | Nothing is metered |
| Upgrade and downgrade | Working | Prorated, with credit (`API/platform/billing.service.ts:341`) |
| Add-on purchase and removal | Working | Manual payment |
| Trial start, expiry | Working | Expiry applies at once (`apps/api/src/lib/subscription.ts:19`) |
| Trial reminders, any billing message | Missing | Billing code sends no notification or email |
| Trial to paid | Working | Manual payment |
| Skip trial and pay at signup | Missing | Registration always starts a trial (`API/core/onboarding.service.ts:65`) |
| Renewals | Working | Hourly job, no duplicate invoice for a period (`API/platform/billing.service.ts:795`) |
| Grace and suspension | Working | 7 days by default; data kept |
| Cancellation | Working | At period end, can be withdrawn |
| Refunds | Missing | Only unpaid invoices can be voided |
| Billing history, GST invoices | Working | Numbered, immutable once issued |
| Part payments | Missing | Confirmation always marks the full amount paid (`:681`) |
| Online payment, webhooks, reconciliation | Missing | B4 |
| Coupons, negotiated prices | Missing | |

**Separation of money flows.** Subscription billing uses its own tables and never posts to a customer's books (`API/platform/billing.service.ts:12`). Customers' own online payments use a different adapter (`API/ecommerce/payment-gateway.ts`). Keep them apart: separate gateway accounts, keys and webhook addresses.

## Problems to fix in the current engine

1. **Starter cannot bill** (B3). Either include Accounting in Starter or let POS post to the books without the Accounting screens.
2. **Access starts before payment.** Subscribing or upgrading switches everything on at once and issues an invoice due later (`API/platform/billing.service.ts:424`). With default settings that allows about 14 days unpaid: 7 days' terms plus 7 days' grace. That may be intended for bank transfer, but not for card payment.
3. **Entitlement logic is repeated.** Granting plan modules is written three times (`API/core/onboarding.service.ts:69`, `API/platform/platform.routes.ts:229`, `API/platform/billing.service.ts:292`). Limits are checked in four places (`API/core/org.routes.ts:18`, `API/core/users.routes.ts:70`, `API/construction/construction.routes.ts:127`, `API/platform/billing.service.ts:269`).
4. **The console's plan change behaves differently** from the customer's: it neither checks limits nor removes modules the new plan lacks (`API/platform/platform.routes.ts:228`).
5. **Grace is defined twice:** fixed at 7 days (`apps/api/src/lib/subscription.ts:10`) and as a billing setting (`apps/api/prisma/schema/platform.prisma:32`).
6. **Cancelled orders lose credit** (F15).
7. **An order can be cancelled after the customer has reported payment**, leaving money received against a void invoice (`API/platform/billing.service.ts:600`).
8. **The ended-trial banner says "Contact TeamGoDevs"** although customers can subscribe themselves (`WEB/AppShell.tsx:86`).

One fixed plan name exists in business logic: the default trial plan `growth` (`API/core/onboarding.service.ts:9`). No feature is tied to a plan name in code, which is good.

## Proposed model

Replace "module on or off plus three limits" with one entitlement service that every check uses.

| Part | Purpose | Examples |
|---|---|---|
| Module | Business area | `pos`, `restaurant` |
| Feature | Capability that can be on or off | `api.access`, `automation.builder`, `ai.assistant`, `portal.customer` |
| Limit | Standing number | users, branches, storage |
| Meter | Use per period | API calls, AI credits, automation runs, messages |

Rules:

- What a customer may use = plan + add-ons + agreed overrides, worked out in one function on the server.
- Limits are checked inside the same transaction as the change, under a lock.
- Meters count in Redis and are saved to the database; each has a warning level and an agreed action at 100%.
- Plans are versioned, so a price change does not alter existing customers unless you decide it should.
- Screens hide or explain locked features, but the server always decides.

## Proposed plans against today's product

Ready = can be sold now after the P0 fixes. Build = must exist before it is advertised.

| Plan | Ready | Build before advertising |
|---|---|---|
| **Starter** | Dashboard, sales and invoicing, basic inventory, standard reports, user and branch limits | Basic accounting inside the plan (B3), prebuilt workflow templates, customer portal |
| **Growth** | More users and branches, approval workflows for purchase orders and leave | Public API and webhooks, integration marketplace, visual builder, advanced reports, both portals, AI assistant, a priority support process |
| **Professional** | Custom roles, audit log | The plan itself, AI insights, forecasts, smart documents, custom reports, metered limits, advanced industry settings |
| **Enterprise** | High limits | Dedicated database and deployment (tested at least once), single sign-on and security policies, retention rules, SLA with monitoring behind it |

**Do not advertise yet:** AI of any kind, public API, webhooks, marketplace connectors, portals, visual automation, custom reports, card payment, e-invoicing, dedicated databases, SLAs.

The homepage already mentions a dedicated deployment for Enterprise (`apps/web/src/home/LandingPage.tsx:565`). The software can be installed separately, but this has never been done.

## Add-ons and usage pricing

| Type | Candidates | Ready? |
|---|---|---|
| Module add-ons | Payroll, projects, industry packs | Yes, once payment is automatic |
| Extra users or branches | Packs of users, each branch | Needs limit overrides |
| Usage | AI credits, API calls, automation runs, WhatsApp and SMS, storage | Needs metering |

## Target lifecycle

1. **Sign up**: choose industry, plan and add-ons, verify email.
2. **Choose** a 14-day trial (no card) or pay now.
3. **Pay now**: create the gateway order on the server; switch on access only after a verified webhook or a server check with the gateway.
4. **Trial**: messages at 7 days, 2 days and on expiry, each linking to Subscribe.
5. **Renew**: charge automatically where the customer has agreed, otherwise send a payment link.
6. **Failure**: retry, notify, grace, suspend; keep data.
7. **Cancel or refund**: credit note, gateway refund, audit entry.

Safeguards: store each webhook event id once; a unique gateway payment id; process webhooks in a job with retries; compare gateway settlements with invoices daily; put unmatched payments in a review list. The existing dedupe keys, invoice locks and idempotent order creation can be reused.

## Trial decisions already confirmed

- 14 days for all plans: Enterprise is seeded at 30 and must change.
- Trial or immediate purchase at signup: only the trial exists.
