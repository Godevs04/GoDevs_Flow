# Self-service architecture

Goal: an authorised customer can run their account end to end. Items marked "exists" are reused.

## Control centre

A single **Settings and account** area on web and mobile, replacing separate administration pages with six sections. Existing pages move in; their addresses keep working.

### 1. Organisation

| Capability | Today | To build | Phase |
|---|---|---|---|
| Business profile, legal name, GSTIN, logo | Exists | Contact person | P1 |
| Branches | Exists | Limit on restore | P1 |
| Warehouses | Add only on screen | Edit, archive | P1 |
| Invoice numbering | Exists for invoices and credit notes | Other documents | P2 |
| Tax settings | Per product | Default rates in setup | P1 |
| Business hours, closed days | HR holidays only | Hours per branch; used by booking and support | P2 |
| Industry | Read only | Change, with preview | P1 |
| Ownership transfer | Missing | See below | P1 |
| Close the business | Exists, 30 days | Data export first | P1 |

**Ownership transfer.** Owner confirms password and MFA; an existing administrator accepts by email link; both are notified; the old owner keeps an administrator role unless removed. A cooling-off period lets either side cancel. If the owner is unreachable, TeamGoDevs follows a documented identity check.

### 2. Subscription

View plan, entitlements and usage; start or end a trial; buy, upgrade, downgrade; add and remove add-ons; invoices, GST download, history; retry a failed payment; request a refund; cancel or resume. Rules are in [SUBSCRIPTION-AND-ENTITLEMENT-MODEL](SUBSCRIPTION-AND-ENTITLEMENT-MODEL.md). Reuses the existing subscription page, invoices and orders.

### 3. Modules

| Capability | Today | To build | Phase |
|---|---|---|---|
| Browse, price, order | Exists | Clear "included", "add-on" and "locked, because" | P1 |
| Activate with dependencies | One by one; add-on orders already resolve them | One tap, all in order | P1 |
| Deactivate, keep data | Exists | Explain the effect first | P1 |
| Preview a locked module | Missing | Sample screens with sample data | P2 |

### 4. People and security

| Capability | Today | Phase |
|---|---|---|
| Invite by email; the person sets their own password | Missing | P1 |
| Password change, reset | Missing | P0 |
| Roles, branch access | Exists | |
| MFA, devices, login history | Missing | P1 |
| Audit history | Exists | Export in P2 |

The administrator's "initial password" field is removed once invitations work. Staff without email can receive a one-time code shown once to the administrator, who never learns the final password.

### 5. Data

**Import** (P1): products, customers, suppliers, opening stock, opening balances.

1. Download a template or upload CSV or Excel.
2. Match columns; the choice is remembered.
3. Check without saving: errors by row, possible duplicates (barcode or SKU, phone, GSTIN).
4. Choose: skip, update or create.
5. Import in the background with progress.
6. Result file with every row's outcome.

Repeat-safe: each row has a stable key, so running the same file twice adds nothing. Opening balances post through the ledger against an opening account, once, dated by the customer. Limits on file size and rows protect the service. Imports respect permissions, plan limits and branch access.

**Undo:** an import can be reversed only while none of its records has been used.

**Export** (P1): everything the user may view, as spreadsheets in one archive, prepared in the background with an expiring link. Reuses the export jobs.

**Backup and restore:** customers get full export, a 30-day bin for archived records where safe, and closure protection. Shared-database customers are not offered "restore my database"; Enterprise restore is a TeamGoDevs procedure.

### 6. Help

See [CUSTOMER-SUPPORT-CENTRE](CUSTOMER-SUPPORT-CENTRE.md).

## Where people are still involved, by choice

| Task | Why |
|---|---|
| Bank-transfer matching | Fraud risk |
| Refund approval | Policy |
| Owner recovery without email | Identity check |
| Enterprise installation | Separate deployment |
| Unresolved support | Customers must reach a person |

Everything else the audit listed as needing TeamGoDevs is removed in P0 and P1.

## Setup state

One stored checklist per organisation drives the wizard, home reminder and mobile alike. Steps come from the industry template, complete from real data rather than ticks, can be skipped, and never require a GSTIN.
