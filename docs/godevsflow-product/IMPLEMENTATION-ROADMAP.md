# Implementation roadmap

Nothing starts until the product owner approves. Dates are left out: they depend on decisions, external accounts and pilot customers.

**Complexity:** S small, M medium, L large. **Mobile:** ✓ built for both, A adapted, W proposed web only, n/a no screens.

## P0: critical security, money and launch blockers

| ID | Feature | Size | Depends on | Main risk | Mobile | Acceptance |
|---|---|---|---|---|---|---|
| P0-1 | Money fixes F1 to F7, F10 (with F9, F13) | L | Decisions 9 to 11 | Changing posted behaviour | ✓ | REQ-3 |
| P0-2 | Branch checks everywhere, live revocation | M | None | Blocking legitimate work | ✓ | REQ-4 |
| P0-3 | Password change, reset, admin reset | M | Email service | Email delivery | ✓ | REQ-1 |
| P0-4 | MFA and lockout for TeamGoDevs staff | M | None | Staff lockout; recovery codes | n/a | REQ-4 |
| P0-5 | Safe counter and repeat keys | M | None | Old phone versions | ✓ (sales done) | REQ-5 |
| P0-6 | Hidden ledger, bill on every plan | M | Decision 1 | Module checks spread in code | ✓ | REQ-6 |
| P0-7 | Production setup command | S | None | | n/a | REQ-2 |
| P0-8 | Staging, monitoring, backups, rollback | M | Domain, server | First real deployment | ✓ error reports | REQ-7 |
| P0-9 | Online subscription payment | L | Razorpay, P0-8 | Webhook errors | Decision 3 | REQ-8 |
| P0-10 | Correct website claims | S | None | | n/a | No false claim |

**Status, 23 December 2026:** P0-1, P0-2, P0-4, P0-5, P0-6, P0-7 and P0-10 are built and tested locally, and not released. P0-3 waits for an email service, P0-8 for a server and monitoring account, and P0-9 for the Razorpay account and P0-8; none of the three is started.

**Order:** P0-1, P0-2, P0-5 and P0-7 can start at once, with no outside account. Then P0-6 and P0-4; P0-3 is built against a test mailbox. P0-8 and P0-9 wait for accounts.

**Gate:** supported pilot with a few friendly businesses.

## P1: independent self-service launch

| ID | Feature | Size | Depends on | Main risk | Mobile |
|---|---|---|---|---|---|
| P1-1 | Entitlement service, plan versions | L | P0-6 | Wrongly locking customers | ✓ |
| P1-2 | Event outbox | M | Redis | Double delivery | n/a |
| P1-3 | API description, generated types, parity test | M | None | | ✓ |
| P1-4 | Email verification, invitations | M | P0-3 | | ✓ |
| P1-5 | Trial or buy now, messages, refunds, credit notes | L | P0-9, P1-1 | Tax on refunds | Decision 3 |
| P1-6 | One-tap modules with dependencies | S | P1-1 | | ✓ |
| P1-7 | Industry templates, words, role sets | L | P1-1 | Overwriting changes | ✓ |
| P1-8 | Setup guide | M | P1-7 | | ✓ |
| P1-9 | Import and full export | L | None | Bad data in the ledger | A |
| P1-10 | Units, simple offers, labels | L | None | Quantity errors | A |
| P1-11 | Retail, supermarket, electronics | L | P1-7, P1-10 | Not matching real shops | ✓ |
| P1-12 | Remaining money fixes, corrections, ageing, advances | L | P0-1 | | ✓ |
| P1-13 | Customer MFA, devices, login history | M | P0-4 | | ✓ |
| P1-14 | Ownership transfer | S | P1-4 | Account theft | ✓ |
| P1-15 | Help centre, tickets, email, status page | L | P1-2 | Tenant leak | ✓ |
| P1-16 | Resilient apps, search, sorting | M | None | | ✓ |
| P1-17 | Speed and several servers | L | Redis, staging | Stale permissions | n/a |
| P1-18 | Mobile catch-up and store release (MOB-1 to 6) | L | Accounts, P1-3 | Store review | ✓ |
| P1-19 | Website, legal pages, demo | M | Lawyer | | W |
| P1-20 | Platform console: staff, usage, jobs, refunds | M | P0-4 | | W |
| P1-21 | Field encryption, clean-up jobs, website policy | M | None | Key loss | n/a |
| P1-22 | Independent security test, load test | M | Most of P1 | Late findings | ✓ |

**Status, 23 December 2026:** built and tested locally, not released:

- P1-7 and P1-8 for the three launch industries: templates, words, roles, home figures, reports and setup guide, on web and phone.
- P1-10: labels, packs, offers. P1-11, except trade-in value (decision 34).
- MRP limit on every sale, change of industry (P1-7), and access rules for journals, payroll and the user limit. Plan, priorities, risks and tests: [P1-SUPERMARKET-AND-CONTROLS-PLAN.md](P1-SUPERMARKET-AND-CONTROLS-PLAN.md).
- Part of P1-9: item import. Part of P1-12: advances and deposits in the drawer, shift corrections. Part of P1-18: cash shifts on the phone.
- Part of P1-1: the industry included in every plan, and the parts of a module that Starter holds back.

A real shop of each kind has still to do its daily work in it before that industry is marketed.

**Order:** foundations (1 to 4), then buying and setup (5 to 8), then launch industries and data (9 to 12), alongside support, security and mobile, finishing with 22.

**Gate:** public launch of the plans chosen in decision 2.

## P2: industry experiences and productivity

| ID | Feature | Size | Depends on | Mobile |
|---|---|---|---|---|
| P2-1 | GSTR files, e-invoice, e-way bill | L | Provider | ✓ |
| P2-2 | Sales orders, price lists | L | P1-10 | ✓ |
| P2-3 | Bookings, recurring billing, CRM pipeline | L | P1-2 | ✓ |
| P2-4 | WhatsApp, SMS, email documents and reminders | M | Providers, consent | ✓ |
| P2-5 | Industries 1 to 8 of the expansion list | L | P2-2, P2-3 | ✓ |
| P2-6 | API keys, webhooks, connector framework | L | P1-1 to P1-3 | A |
| P2-7 | Razorpay for businesses, Tally export | M | P2-6 | ✓ |
| P2-8 | Customer portal, then supplier portal | L | P1-4, P2-7 | Browser |
| P2-9 | Workflow triggers, schedules, templates | M | P1-2 | ✓ |
| P2-10 | Studio: drafts, dashboards, fields, templates | L | P1-7 | A |
| P2-11 | Employee self-service, payslips | M | None | ✓ |
| P2-12 | Metering, summaries, health score, alerts | L | P1-2 | ✓ |
| P2-13 | Live chat, guided troubleshooting | M | P1-15, staffing | ✓ |
| P2-14 | Mobile MOB-7, MOB-8 | L | P1-18 | ✓ |

**Risks:** provider delays, regulated industries, several industries at once. Release one industry at a time.

## P3: customisation, ecosystem and AI

| ID | Feature | Size | Depends on |
|---|---|---|---|
| P3-1 | Visual automation canvas | L | P2-9 |
| P3-2 | Report builder | L | P2-12 |
| P3-3 | Template export and sharing, automation marketplace | M | P2-10 |
| P3-4 | Smart documents | L | P2-12, decision 22 |
| P3-5 | Support assistant, then copilot, then drafts | L | P3-4's foundations |
| P3-6 | Forecasts, anomaly detection | L | P2-12, history |
| P3-7 | Shopify, WooCommerce, shipping, Google, Microsoft | L | P2-6 |
| P3-8 | Developer site, OAuth, extensions | L | P2-6 |
| P3-9 | More languages | M | Text separated from code |

Both apps, with building tools adapted on the phone. **Risks:** AI cost and wrong answers, partner API changes.

## P4: enterprise scale and advanced verticals

| ID | Feature | Size | Depends on |
|---|---|---|---|
| P4-1 | Enterprise deployment automation, control database | L | P0-8 |
| P4-2 | Single sign-on, security policies, retention rules | L | P1-13 |
| P4-3 | Franchise and multi-company | L | P2-2 |
| P4-4 | Advanced verticals | L each | P2 capabilities, specialist review |
| P4-5 | White label | M | P4-1 |
| P4-6 | Second country | L | Regional design |
| P4-7 | Advanced analytics, offline billing if demand is proven | L | P2-12 |

An Enterprise customer can be served earlier by a rehearsed manual procedure.

## Postponed on purpose

AI, visual canvas, extensions, franchise, white label, new countries, deep verticals and automatic enterprise installation. Each depends on correct books, entitlements or events that do not exist yet.

## Testing and release

1. Test first for each defect. Existing suites stay green.
2. Every feature: API, web and mobile tests, isolation and permission tests.
3. Release to staging, then pilot customers, then everyone, behind a switch where risky.
4. Web and API can roll back at once. A phone release cannot, so the API supports older versions.
5. Production deployment, store submission, commits and pushes each need explicit approval.
