# Integration and developer platform

None of this exists today, apart from an email adapter, a WhatsApp adapter for staff alerts and two payment placeholders.

## Build in this order

| Step | Capability | Why first | Phase |
|---|---|---|---|
| 1 | **Event outbox** | Events are held in memory after saving, so a crash loses them | P1 |
| 2 | **Connection vault** | Secrets need encryption, rotation, audit | P1 |
| 3 | **Complete API description** | Replies are undocumented today | P1 |
| 4 | API keys | | P2 |
| 5 | Webhooks out | | P2 |
| 6 | Connector framework, marketplace | | P2 |
| 7 | OAuth, sandbox, third-party extensions | | P3 |

## Public API (P2)

**A first version is built and hidden:** see [API rules](../saas-packaging/API_ENTITLEMENT_RULES.md).

- Built on the same services and permission checks as the apps, with a smaller, stable set of operations: customers, products, stock, sales, payments, purchases.
- A key belongs to an organisation, has chosen permissions and branches, can expire, is shown once, stored as a hash, and never exceeds its creator's rights.
- Limits per key and plan. Writes need an idempotency key.
- **Versioning:** additions do not change the version. A breaking change gets a new version and at least 12 months' notice (proposed).

## Webhooks (P2)

Signed with a secret and timestamp; unique event id; retries with growing delays over about a day; then marked failed with manual resend; delivery log; automatic pause after repeated failure. Private network addresses are refused, to stop misuse of our servers. Order is not guaranteed, so each event carries a version.

## Connectors

Every connector supplies: connection method, permissions it needs, what it reads and writes, matching rules, schedule, error messages, and a test account. The framework supplies: vault, jobs, retry, log, health, entitlement check.

| Connector | Direction | Notes | Phase |
|---|---|---|---|
| Razorpay, subscriptions | In | TeamGoDevs' account | P1 |
| Razorpay, a business's own | In | Their account | P2 |
| Email, WhatsApp Business | Out | Consent and approved templates | P2 |
| Tally | Out first | File export first, live sync later | P2 |
| GST, e-invoice, e-way bill | Both | Through a licensed provider | P2 |
| SMS | Out | Indian sender registration needed | P2 |
| Shopify, WooCommerce | Both | One source of truth for stock | P3 |
| Shipping | Both | One aggregator first | P3 |
| Google Workspace, Microsoft 365 | Out | Calendar, files, sign-in | P3 |

**Safety:** repeat runs create no duplicates; stock and money conflicts stop and ask; disconnecting stops access and deletes secrets; no connector can post directly to the ledger.

## Marketplace

Separate from the module list, or in a clearly labelled section of it. Each entry states what data is shared, plan needed, status and setup guide. Only working connectors are listed.

## Portals (P2)

| | Customer portal | Supplier portal |
|---|---|---|
| See | Quotations, orders, bills, balance, payments | Purchase orders, payment status |
| Do | Accept a quotation, pay, download, ask for service | Confirm, submit a bill, update delivery, upload documents |
| Reuses | Statements, quotations, documents | Purchase orders, receipts, documents |

- Portal people are a **separate kind of account**, tied to one customer or supplier. They do not count as staff users and cannot reach staff routes.
- Sign in by emailed link or code. Bill links can be opened once without an account, and expire.
- A supplier's bill arrives as a draft for a person to approve.
- Portals are responsive web pages. The business manages them from web and mobile.

## Employee self-service

Not a portal: staff already have accounts. Add own leave, payslip, attendance and documents, limited to their own record, phone first (P2).

## Automation

Extend the existing workflow engine; do not add a second one.

| Phase | Adds |
|---|---|
| P1 | Reliable events through the outbox |
| P2 | More triggers, schedules, webhook action, ordered approvals, retry, ready-made templates |
| P3 | Visual canvas, branches, test run, sharing templates |

A workflow runs with the rights of its publisher, limited by its own scope. Loops are detected and stopped. It can draft documents, but posting money needs a person's approval.

## Developer site (P3)

Reference generated from the API description, guides, examples, change log, sandbox with sample data.
