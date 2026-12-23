# Product requirements

## What exists today

Built and connected on the web unless noted. Full evidence is in `docs/godevsflow-audit/03-FEATURE-MATRIX.md`; defects are in [SECURITY-AND-COMPLIANCE-PLAN](SECURITY-AND-COMPLIANCE-PLAN.md).

| Area | Exists | Main gaps |
|---|---|---|
| Sales | POS, invoices, quotations, returns, challans | Sales orders, recurring bills, offline |
| Stock | Items, variants, batches, serials, counts, transfers | Units, labels, import |
| Purchasing | Suppliers, orders, receipts, returns | Corrections, ageing |
| Money | Double-entry ledger, statements, bank matching, assets | GST files, budgets |
| People | Employees, attendance, leave, payroll | Self-service, statutory files |
| Industry packs | 18 industries covered to different depths | Real experiences |
| Customisation | Fields, forms, workflows, menus, dashboards | Drafts, canvas, reports |
| SaaS | Registration, trial, plans, renewals, invoices, console | Online payment, metering |
| Mobile | Sales, stock, approvals, people basics | See [WEB-MOBILE-PARITY](WEB-MOBILE-PARITY.md) |
| Not started | | Support centre, public API, connectors, portals, AI |

## Common requirements

These apply to every feature and are not repeated below.

- **Web and mobile** both, unless on the agreed exception list.
- **Permission** checked by the server; tenant and branch respected.
- **Validation** shared by both apps and enforced by the server, with messages beside the field.
- **States:** loading, empty with a next step, error with retry and request id, no permission, locked by plan, offline.
- **Audit** entry for every change to money, access, settings or subscription.
- **Accessibility:** keyboard, screen reader, contrast, touch size.
- **Design:** the existing system and the repository's UI guidance. Fewer cards, clear next action.
- **Tests:** API, web, mobile, permission, tenant isolation. **Help article** before release.

Routes below marked † are proposals, not existing endpoints.

## P0 features

### REQ-1 Account recovery
- **Purpose:** nobody is locked out, and nobody knows another person's password.
- **People:** everyone.
- **Story:** as a cashier, I can reset a forgotten password from the sign-in page in minutes. As an administrator, I can send a reset, but never see the password.
- **Permission:** own account; sending a reset for others needs user-edit rights and cannot target someone with greater rights.
- **Data:** single-use token, stored as a hash, short expiry.
- **API:** `POST /auth/password/forgot` †, `/auth/password/reset` †, `/auth/password/change` †.
- **Screens:** forgot, reset, change; mobile opens the emailed link in the app.
- **Accept:** second use fails; other sessions end; unknown email gives the same reply; requests are limited.

### REQ-2 Production setup
- **Purpose:** a new server can go live safely.
- **People:** TeamGoDevs operator.
- **Accept:** empty database gains the first admin by one-time link, plans and published modules; repeat runs change nothing; no default password exists.

### REQ-3 Correct money
- **Purpose:** drawer, bills, stock, ledger and GST agree.
- **Scope:** fixes SEC-F1 to F7 and F10, on API, web and mobile.
- **Story:** as an owner, when I refund or cancel, every report shows the same truth.
- **Accept:** a test per defect fails before and passes after; a nightly check finds no difference between ledger and documents.

### REQ-4 Correct access
- **Scope:** branch checks on every write, instant revocation, MFA for TeamGoDevs staff.
- **Accept:** the one-branch user in the verification test is refused all five actions; a disabled user's live connection closes within seconds.

### REQ-5 Safe counter
- **Purpose:** no lost or doubled bill.
- **Story:** as a cashier, if the browser reloads or the network drops, my bill is still there and is saved once.
- **Data:** held bills on the server, per branch and person; a local draft tied to the user and removed at sign-out.
- **Accept:** reload keeps the bill; retry after a lost reply gives one invoice; the next user sees nothing; shown shortcut keys work.

### REQ-6 Bill on every plan
- **Purpose:** remove the Starter blocker.
- **Accept:** a new business on each plan makes a bill without visiting the module page; the ledger has the entry; full accounting stays locked on Starter.

### REQ-7 Run it safely
- **Scope:** staging, production, monitoring, encrypted off-site backups, restore drill, rollback.
- **Accept:** a test alert reaches a person; a restore passes the ledger check; a bad release is rolled back in rehearsal.

### REQ-8 Online subscription payment
- **Purpose:** income without manual work.
- **Story:** as an owner, I pay by UPI and my plan is active when the bank confirms.
- **Permission:** subscription management.
- **Data:** gateway order, payment, event, refund, all linked to the existing invoice.
- **API:** `POST /billing/checkout` †, `POST /webhooks/razorpay` †.
- **Accept:** a false "paid" from the browser changes nothing; a repeated webhook changes nothing; a failure can be retried.

## P1 features

| ID | Feature | Story | Key rules and data | Accept |
|---|---|---|---|---|
| REQ-9 | Email verification and invitations | I invite a colleague, who sets their own password | Invitation: email, roles, branches, expiry; resend, cancel | Limit counted on acceptance under a lock; administrators never set passwords |
| REQ-10 | Entitlement service | I see what my plan includes and why something is locked | See the subscription model | Parallel requests cannot pass a limit |
| REQ-11 | Trial, buy now, messages, refunds | I choose trial or pay at signup | One trial per verified business | Each message links to the right action |
| REQ-12 | Industry templates | My ERP speaks my trade | Three-layer configuration | Update never changes a customer's choice |
| REQ-13 | Setup guide | I reach my first bill quickly | Shared progress, steps from real data | Completed without help by five test users |
| REQ-14 | Launch industries | Retail, supermarket, electronics complete | Industry definitions | "Ready" checklist passed |
| REQ-15 | Import and export | I bring 5,000 products and see every error | Import run, row results, stable keys | Same file twice adds nothing |
| REQ-16 | Security centre | I see my devices and sign one out | MFA, sessions, login history | Signed-out device stops at once |
| REQ-17 | Support centre | I raise a ticket with a screenshot and get a reply | Conversation, messages, internal notes | No cross-tenant access; note never leaks |
| REQ-18 | Ownership transfer | I hand the business to my partner | Two confirmations, cooling-off | Exactly one owner at all times |
| REQ-19 | Corrections and dues | I use an advance on a bill and see whom I must pay | Allocation, ageing | Party balance equals open items less advances |
| REQ-20 | Resilient apps | A bad network never signs me out | Drafts, error screen, unsaved warning | Simulated failures lose nothing |
| REQ-21 | Mobile catch-up | I can do on my phone what I do on the web | MOB-1 to MOB-6 | Parity test passes |
| REQ-22 | Website and help | I understand the product before signing up | Website plan | Every claim has proof |
| REQ-23 | Platform console | TeamGoDevs manages staff, usage, jobs, health, refunds | Platform roles | Every action audited |
| REQ-24 | Public-launch quality | Fast for hundreds of businesses | ARC-5 to ARC-9 | Load targets met on staging |

## P2 to P4

Scope is in the topic documents and [IMPLEMENTATION-ROADMAP](IMPLEMENTATION-ROADMAP.md). Each feature gets a full specification, in the REQ-1 format, before its development starts. Writing them all now would be guesswork, because the first customers will change priorities.
