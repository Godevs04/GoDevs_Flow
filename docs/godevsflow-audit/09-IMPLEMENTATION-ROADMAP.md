# 09. Implementation roadmap

A proposal for the joint scope review. Nothing here has been started. IDs refer to [report 07](07-SECURITY-AND-PERFORMANCE-AUDIT.md) and [report 06](06-UI-UX-AND-WEBSITE-AUDIT.md). No dates are given, because team size is unknown.

**Priority:** P0 before any paying customer; P1 before broad self-service launch; P2 competitive need; P3 later. **Complexity:** Low, Medium, High.

## Phase 1: SaaS foundation

Goal: a stranger can sign up, pay, bill correctly and recover their account without a person helping.

| Item | Priority | Business value | Complexity | Depends on | Acceptance criteria | Reuse |
|---|---|---|---|---|---|---|
| Correct the money defects (F1 to F7, F10) | P0 | Books customers can trust | Medium | None | A failing test for each first, then passing; drawer, ledger and GST agree after returns and voids | `postJournal`, reversal logic, `once()` |
| Password change, reset and admin reset (B1) | P0 | Prevents lockout | Low | Email account | Single-use link that expires; other sessions end; same reply for unknown emails | SMTP adapter, sessions |
| Production setup command (B2) | P0 | Makes launch possible | Low | None | Empty production database gets a first admin and plans; running it twice changes nothing; no default password | Catalogue sync |
| Plan contents and one-click activation (B3) | P0 | First bill in one sitting | Medium | Decisions 1, 2 | New tenant on every plan makes a bill without visiting Modules | Dependency resolver |
| Branch access gaps, live disconnect (S2, S5) | P0 | Staff see only what they should | Medium | None | A test covers every write route with a one-branch user; disabled user disconnected within seconds | `requirePermission` |
| Billing counter safety (F5, S4, U3) | P0 | No lost or double bills | Medium | None | Reload keeps the draft; retry after a lost reply gives one bill; no data left for the next user | Idempotency keys |
| Hosting, scheduled backups, monitoring (B5) | P0 | Reliability | Medium | Domain, server | Alert reaches a person; restore drill passes on production-like data | Dockerfiles, backup script, health checks |
| Online payment and webhooks (B4) | P0 | Self-service revenue | High | Gateway account, decision 3 | Duplicate and out-of-order webhooks are harmless; access starts only on verified payment; daily reconciliation | Payment adapter, invoice locks |
| Email verification, trial and billing messages (S3) | P1 | Fewer fake trials, better conversion | Medium | Email account | Messages at 7 days, 2 days and expiry; each links to payment | Job queue |
| Single entitlement service (S8) | P1 | Lets plans be sold accurately | High | Decision 1 | One function answers every check; parallel requests cannot pass a limit | Entitlement tables |
| MFA for platform staff, then owners (S1) | P1 | Protects all tenants | Medium | None | Platform sign-in impossible without it | Session model |
| Data import | P0 | Removes the biggest barrier to switching | Medium | None | 5,000 products with a preview and row-level errors; safe to repeat | Shared schemas, job runs |

## Phase 2: Universal ERP experience

Goal: each customer feels the product was made for their trade.

| Item | Priority | Business value | Complexity | Depends on | Acceptance criteria | Reuse |
|---|---|---|---|---|---|---|
| Industry templates | P1 | Core differentiator | High | Entitlement service | Wave 1 industries set up from data only; customer changes are never overwritten | Versioned configuration |
| Setup wizard | P1 | Activation | Medium | Templates | Median new user makes a first bill in one session (measured) | Checklist, registration |
| Invitations by email | P1 | Team adoption | Low | Password reset | No admin ever knows a colleague's password | Users, roles |
| GSTR-1 and 3B files, e-invoice, e-way bill | P1 | Required by many Indian businesses | High | Provider choice (decision 7) | Files accepted by the official tool; IRN stored and cancellable | GST data, challans |
| Sales orders, units, price lists | P1 | Opens wholesale and pharmacy | High | None | Order to part delivery to invoice balances with stock | Reservations, quotations |
| Payables ageing, corrections, advances (F6, F12) | P1 | Complete receivables and payables | Medium | Phase 1 defects | Party balance always equals open items less advances | Allocations |
| Resilient app shell (U1, U2, U4) | P1 | Trust | Low | None | Simulated crash and outage lose no session or form | Error component |
| Website pages, help centre, legal review | P1 | Acquisition | Medium | Company details | Pages readable without JavaScript; claims match the product | User guide |
| Search, sorting, export, saved filters | P2 | Daily speed | Medium | Text index | Record search p95 under 300 ms at agreed volume | List helpers |

## Phase 3: Business productivity

Goal: the product connects to how customers already work.

| Item | Priority | Business value | Complexity | Depends on | Acceptance criteria | Reuse |
|---|---|---|---|---|---|---|
| Event outbox | P1 | Base for everything below | Medium | Redis in production | No event lost when a server is killed | After-commit hooks |
| Response contracts and API policy | P1 | Reliable partners and mobile | Medium | None | Generated types replace the hand-written ones | OpenAPI generator |
| API keys and webhooks | P2 | Growth plan | High | Outbox, entitlements | Signed, retried, logged; limits by plan | Permissions, rate limiter |
| Automation: triggers, schedules, templates, visual builder | P2 | Key differentiator | High | Outbox | Branching, retries, versions and history; test run without effects | Workflow engine |
| Customer portal, then supplier portal | P2 | Fewer calls, faster payment | High | Separate login type, payments | External user can never reach staff routes or another party's data | Statements, documents |
| WhatsApp and email documents and reminders | P1 | Strong demand in India | Medium | Provider accounts | Consent recorded; delivery state visible | Delivery adapters |
| Connectors: Tally, then Shopify or WooCommerce, shipping | P2 | Marketplace | High | API keys, connector framework | Repeat sync makes no duplicates | Job queue |
| CRM pipeline, recurring invoices | P2 | Opens services | Medium | None | One lead model used by real estate as well | Real-estate leads |
| Employee self-service and payslips | P2 | HR value, mobile use | Medium | None | Employee sees only their own records | HR module |

## Phase 4: Intelligence and differentiation

| Item | Priority | Business value | Complexity | Depends on | Acceptance criteria | Reuse |
|---|---|---|---|---|---|---|
| Usage metering | P2 | Makes usage pricing possible | Medium | Entitlements | Totals match raw events; customer can see them | Redis counters |
| Daily summary tables | P2 | Fast analytics | Medium | Outbox | Agree with the ledger every day | Reports |
| Smart purchase bills and receipts | P2 | Saves typing | High | Metering, OCR provider | Nothing is saved without a person's review; duplicates flagged | Documents, goods receipt |
| Read-only AI assistant | P2 | Differentiator | High | Metering, privacy terms | Cannot return data the user cannot open; every query audited | Permission engine |
| Health score, forecasts, anomaly alerts | P3 | Owner insight | High | Summary tables, enough history | Accuracy measured against a simple baseline and shown | Dashboard widgets |
| Drafted actions with approval | P3 | Advanced AI tier | High | Assistant, approvals | No posting, payment, payroll or deletion without a person | Approval engine |

## Phase 5: Scale and production readiness

Some items must start earlier; each says when.

| Item | Priority | Business value | Complexity | Depends on | Acceptance criteria | Reuse |
|---|---|---|---|---|---|---|
| Several API servers (P3, P7) | P1 | Uptime | Medium | Redis, S3 | Rolling release without lost live updates | Existing Redis support |
| Cache session and permission lookups (P1) | P1 | Capacity | Medium | Redis | Average of one read or fewer; revocation still immediate | Auth middleware |
| Paged, streamed reports (P2) | P1 | Large customers | Medium | None | 1 million lines without memory growth | Export jobs |
| Multi-tenant load test | P1 | Proof | Medium | Staging | Targets in report 07 met, results published | `scripts/load-test.mjs` |
| Field encryption, retention, cleanup (S6, S9) | P1 | Privacy | Medium | Decision 8 | Bank and identity numbers unreadable in a database copy | Purge service |
| Dedicated enterprise deployment | P2 | Enterprise plan | High | Decision 4 | One customer installed, upgraded, backed up and restored from a written procedure | Images, migrations |
| Smaller web downloads (P6) | P2 | Speed on phones | Low | None | Sign-in under 150 KB compressed | Lazy routes |
| Independent security test | P1 | Trust | Low | Staging | No open high findings | Test suites |
| Mobile release | P1 | Reach | Medium | Hosting, accounts | Real-device tests on both platforms | `docs/release` |

## Suggested first release

Phase 1 complete, plus templates and the wizard for the three wave 1 industries, invitations, and the resilient app shell. Offer Starter and Growth only, and advertise only what report 05 marks as ready.
