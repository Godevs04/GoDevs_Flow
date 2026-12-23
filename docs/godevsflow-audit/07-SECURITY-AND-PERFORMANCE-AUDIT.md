# 07. Security, financial integrity and performance

Path prefixes are defined in [report 02](02-REPOSITORY-INVENTORY.md). This report describes weaknesses in detail. **The GitHub repository is public**, so decide whether to publish it before pushing.

**Severity:** Critical blocks launch. High must be fixed before paying customers rely on the feature. Medium should be planned. Low is minor.

IDs: **B** launch blocker, **F** financial, **S** security, **P** performance. Other reports refer to these IDs.

## Launch blockers

| ID | Finding | Evidence |
|---|---|---|
| B1 | **Nobody can change or reset a password.** The only code that sets a password is account creation. An owner who forgets it is locked out, and TeamGoDevs has no tool to help | `API/core/users.routes.ts:79`; no password field at `SHARED/schemas/index.ts:116` |
| B2 | **A production server has no supported way to create its first TeamGoDevs admin or publish plans.** Only the demo seed creates admins, and it refuses production. Without an active plan, registration is refused | `apps/api/src/scripts/seed.ts:97`, `:34-46`; `API/core/onboarding.service.ts:26` |
| B3 | **Starter customers cannot switch on billing** with the seeded plans. POS needs Accounting, which Starter does not include | `SHARED/modules/catalog.ts:73`; `apps/api/src/scripts/seed.ts:69`; `API/core/module.service.ts:51` |
| B4 | **No online subscription payment.** Each payment is confirmed by hand | `API/platform/payment-adapters.ts:41` |
| B5 | **No monitoring, alerting or error reporting**, and no scheduled backup. A backup script exists and a restore drill passed | `scripts/db-backup.mjs`; no monitoring library found |

## Financial integrity

### What is sound

- Money is integer paise end to end; tax and totals are recalculated on the server with `BigInt` (`SHARED/billing/index.ts:63`).
- Journals must balance in code (`API/accounting/ledger.service.ts:105`) and again in a database trigger at commit (`apps/api/prisma/constraints/accounting.sql:17`).
- The API's database role cannot change or delete journal lines, stock movements or audit rows (`apps/api/prisma/rls.sql:19-25`). Corrections are reversals.
- Overselling is prevented by a conditional stock update (`API/inventory/stock.service.ts:50`). Credit limits are checked under a row lock (`API/sales/sales.service.ts:207`).
- Document numbers are unique and gap-free under concurrent use, with a recorded test (`docs/21-qa-report-postgresql.md`).
- No floating-point money error, client-trusted total or editable posted entry was found.

### Defects

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| F1 | High | An account ledger stops at 2,000 lines and shows the balance at that point as the closing balance, with no warning | `API/accounting/accounting.routes.ts:78-85` |
| F2 | High | Cash refunds are not linked to the cashier's shift, so the expected drawer cash is too high after any cash refund | `API/sales/sales.service.ts:443`; `API/sales/sales.routes.ts:149` |
| F3 | High | A return on an unpaid credit invoice can be refunded in cash or store credit. Only "adjust balance" is checked | `API/sales/sales.service.ts:392` |
| F4 | High | A credit note can be spent on another customer's bill; ownership is not checked | `API/sales/sales.service.ts:224` |
| F5 | High | Retrying after a lost response can record twice. Supplier payments have no protection; the web app sends no key for customer receipts, core expenses, adjustments, transfers or leave. POS creates a new key each time the payment window reopens | `API/purchasing/purchasing.routes.ts:91`; `WEB/modules/sell/pos/PosPage.tsx:548` |
| F6 | High | A wrong customer receipt, supplier payment or goods receipt cannot be cancelled | No route in `API/crm`, `API/purchasing` |
| F7 | High | Voiding an old invoice removes it from that past month's GST summary while the ledger reverses it today. A month already filed changes, and the two disagree | `API/sales/sales.service.ts:476`; `API/accounting/statements.ts:128` |
| F8 | Medium | Goods received can exceed the quantity ordered. Order status is checked on a copy read before the row lock | `API/purchasing/purchase.service.ts:86-134` |
| F9 | Medium | Receiving goods can change MRP and sale price without the price-edit permission | `API/purchasing/purchase.service.ts:117` |
| F10 | Medium | GST paid on expenses is missing from the input credit shown | `API/accounting/accounting.routes.ts:161`; `API/accounting/statements.ts:130` |
| F11 | Medium | A quotation's bill discount is applied twice when converted. Reachable through the API only; the web form has no such field | `API/sales/quotations.routes.ts:255` |
| F12 | Medium | Ordinary advances are never applied to later bills, so ageing overstates dues | `API/sales/sales.service.ts:566` |
| F13 | Medium | A second part-return of a bill line drawn from several batches restocks the first batch again | `API/sales/sales.service.ts:414` |
| F14 | Medium | Returns do not take back loyalty points earned | `API/sales/sales.service.ts:365` |
| F15 | Medium | Cancelling a module order does not give back account credit used on it. Voiding the invoice does | `API/platform/billing.service.ts:602`, compare `:723` |
| F16 | Medium | A bank line that was booked and unmatched cannot be booked again | `API/accounting/books.routes.ts:336` |
| F17 | Medium | Dashboard margin ignores returns | `API/reports/reports.routes.ts:79` |
| F18 | Medium | Payroll cost posts in the month of approval, not the month worked | `API/payroll/payroll.routes.ts:133` |
| F19 | Medium | Net pay can go negative; unmarked attendance is paid as present | `SHARED/payroll/index.ts:126`; `API/payroll/payroll.service.ts:21` |
| F20 | Low | Several part-returns, each rounded to a rupee, can refund slightly more than was billed | `API/sales/sales.service.ts:390` |

Refunds of subscription payments do not exist at all (report 05). F1 to F13, F15 and F18 were checked twice in the code. The others rest on one reading, so confirm them when fixing. None was reproduced in the running app.

## Tenant isolation

Isolation is the strongest part of the platform. The organisation comes only from the signed token (`apps/api/src/middleware/auth.ts:81`). The data layer adds it to every query (`apps/api/src/db/client.ts:33`), and PostgreSQL enforces it again (`apps/api/prisma/rls.sql:27`).

| Area | Result | Evidence |
|---|---|---|
| APIs | Sound. Two layers | above; `apps/api/test/tenancy.test.ts`, `database.test.ts` |
| Reports | Sound. Raw SQL filters by organisation and runs under row-level security | `API/reports/reports.routes.ts` |
| Exports | Sound. Permissions re-checked when the job runs | `API/jobs/runs.service.ts:93` |
| Uploaded files | Sound. Keys start with the organisation; links are signed for 5 minutes | `API/documents/storage.ts:27`, `API/documents/documents.routes.ts:5` |
| Background jobs and queues | Sound. Work re-enters its own tenant and never inherits another | `apps/api/src/lib/jobs/queue.ts:9` |
| Scheduled tasks | Sound. Cross-tenant scans read ids only, except renewals, which act tenant by tenant | `API/platform/billing.service.ts:832` |
| Webhooks | Not applicable: none exist | |
| Notifications | Sound. Recipients resolved inside the tenant | `API/customization/notify.service.ts:35` |
| WebSockets | Tenants are separated, but see S2 | `apps/api/src/realtime.ts:35` |
| Caches | No business data is cached. Redis holds job data and rate-limit counters | `apps/api/src/middleware/security.ts:34` |
| Search indexes | Not applicable: no search engine | |

**Limits to know about**

- The bypass flag can be set by the API's own database role, so protection depends on having no SQL injection. No unsafe raw query was found; the two uses of `Prisma.raw` take fixed names (`API/construction/construction.routes.ts:64`, `API/reports/reports.routes.ts:58`). Reviewers should watch for new ones.
- `sessions`, `platform_audit_logs` and `dedicated_deployments` hold organisation ids without row-level security, by design.
- Isolation fails silently if the API is ever connected as the database owner. Nothing checks this at startup.

## Security

| Area | State | Evidence or gap |
|---|---|---|
| Password storage | Good | Argon2id (`apps/api/src/lib/auth-tokens.ts:28`) |
| Sign-in protection | Good for tenants | Lock after 5 failures (`API/core/auth.routes.ts:19`). Platform admins have only the per-address limit (S1) |
| Sessions | Good | 15-minute access token, rotating refresh token, theft detection (`apps/api/src/lib/auth-tokens.ts:107`) |
| MFA, email verification, session list | Missing | S1 |
| Permissions | Good | Checked on the server per route; nobody can grant more than they hold (`API/core/users.routes.ts:114`) |
| Input validation | Good | Zod on request bodies |
| SQL injection, XSS | No instance found | No unsafe raw query, `dangerouslySetInnerHTML` or `eval` |
| CSRF | Good | Strict cookie plus required header (`apps/api/src/middleware/security.ts:13`) |
| Uploads | Good | Type allow-list and content check, 10 MB (`API/documents/sniff.ts:7`). No virus scan |
| Secrets | Good | Production refuses to start without signing keys (`apps/api/src/config.ts:74`) |
| Audit log | Good | Append-only. Many entries are written after the change commits, so a crash can lose one |
| Encryption at rest | Gap | S6 |
| Dependencies | Acceptable | 6 moderate, none higher, all in mobile build tooling paths shown by the audit |

| ID | Severity | Finding | Recommended action |
|---|---|---|---|
| S1 | High | No multi-factor sign-in, including for TeamGoDevs staff who can suspend tenants and confirm payments. Platform accounts have no lockout and no management screen | Require MFA for platform staff; offer it to owners |
| S2 | High | Live connections check access only when they connect. A disabled user or suspended tenant keeps receiving kitchen orders and notifications until the connection drops (`apps/api/src/realtime.ts:18`) | Disconnect on revocation; re-check periodically |
| S3 | High | Trials can be created without limit, because email is not verified (`API/core/auth.routes.ts:75`) | Verify email; limit by address and phone |
| S4 | High | Held POS bills sit in one browser key shared by every account and survive sign-out, exposing customer names (`WEB/modules/sell/pos/PosPage.tsx:48`) | Store on the server or key by organisation, user and branch |
| S5 | High | Staff limited to one branch can act on others: purchase returns, receiving or cancelling transfers, stock counts, and cash in or out of a colleague's shift (`API/purchasing/purchasing.routes.ts:243`, `API/inventory/inventory.routes.ts:176`, `API/sales/sales.routes.ts:180`) | Apply the branch check and add a test covering every write route |
| S6 | Medium | Employee bank, PAN and UAN numbers and clinic records have no field-level encryption (`apps/api/prisma/schema/hr.prisma:59`) | Encrypt the most sensitive fields; encrypt disks and backups |
| S7 | Medium | The website sends no content security policy and publishes source maps (`apps/web/vercel.json`, `apps/web/vite.config.ts`) | Add a policy; keep maps private |
| S8 | Medium | Plan limits can be bypassed by re-enabling a user or restoring a branch, and by simultaneous requests (`API/core/users.routes.ts:102`, `API/core/org.routes.ts:78`) | One locked limit check used everywhere |
| S9 | Medium | Closed businesses are erased only when someone runs a command; expired export files and old sessions are never removed | Schedule all three |
| S10 | Low | The demo password is in the public seed script (`apps/api/src/scripts/seed.ts:30`). It cannot run in production | Never expose a seeded server |

## Performance

### Recorded measurements

From `docs/21-qa-report-postgresql.md`: one API process and a local database on a Mac, 22 December 2026. They were **not repeated** in this audit and do not predict production.

| Test | Result |
|---|---|
| 300 bills, 25 cashiers, same 8 items | 74.6 bills/s; p95 1,127 ms |
| 40 readers for 20 s | 274 requests/s; p95 207 ms |

No test has used many tenants, large tables or several API servers.

### Findings

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| P1 | High | Every signed-in request first makes five database reads: the session, then organisation, user, subscription and modules, four of them in their own transaction. Nothing is cached | `apps/api/src/middleware/auth.ts:47`, `:78`; `apps/api/src/db/client.ts:145` |
| P2 | High | Reports, statements and stock on hand load everything into memory. The sales register stops silently at 20,000 rows | `API/reports/reports.routes.ts:123`; `API/inventory/inventory.routes.ts:35` |
| P3 | High | Live updates work on one API server only | `apps/api/src/realtime.ts:17` |
| P4 | Medium | Queries inside loops for each bill, receipt, attendance and count line | `API/sales/sales.service.ts:240`; `API/purchasing/purchase.service.ts:100` |
| P5 | Medium | Name search uses "contains" with no matching index | only one GIN index, on serial numbers |
| P6 | Medium | The tenant app is one 1.84 MB file (448 KB compressed). Sign-in and public shop visitors download it too | existing `apps/web/dist`; `apps/web/src/main.tsx:31` |
| P7 | Medium | Shop rate limits are kept per server, not in Redis | `API/ecommerce/storefront.routes.ts:36` |
| P8 | Medium | General limit is 600 requests a minute per internet address, so a large office shares one allowance | `apps/api/src/config.ts:27` |
| P9 | Low | Tenants renew one after another in a single hourly run | `API/platform/billing.service.ts:839` |

### Readiness

| Load | Assessment |
|---|---|
| Tens of small tenants, one server | Plausible after the blockers are fixed |
| Hundreds of tenants, thousands of users | Not shown. Needs P1 to P5 and a multi-tenant load test |
| Several API servers | Not ready: P3, P7 and local file storage |
| Large reports | Not ready: P2 |

### Proposed benchmarks (targets to agree, not measurements)

| Measure | Target |
|---|---|
| Common reads, 200 tenants, 1,000 active users | p95 under 300 ms |
| Saving a 10-line bill | p95 under 500 ms |
| Report over 1 million invoice lines | Finishes as a background job, API memory stays flat |
| Database reads before business logic | 1 or fewer on average |
| First load of sign-in | Under 150 KB of compressed JavaScript |
| Recovery | Lose at most 15 minutes of data; restore within 4 hours, proven by drill |

## Operations

| Area | State |
|---|---|
| Health checks | Present (`apps/api/src/app.ts:82-95`) |
| Logs | Structured, with request ids and secrets hidden |
| Metrics, traces, alerts | Missing |
| Backups | Script and tested restore; not scheduled, stored off-site or encrypted by the project |
| Deployment and rollback | Documented, never rehearsed |
