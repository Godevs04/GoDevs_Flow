# Several businesses under one owner: architecture (stage B)

31 December 2026. **The owner has approved the direction, not yet this architecture. Nothing is built.** No structural database change may start before the owner approves it. The findings behind it are in `MULTI_BUSINESS_AUDIT.md`.

The nine points the owner asked for are sections 1 to 9.

## 1. Existing model

One tenant (`organizations`) is one business: one trade, own books, stock, numbers, people, settings and subscription. PostgreSQL itself separates the tenants in 278 tables. Nothing exists above a business: no account, no group, no legal company. A person has a separate login in each business.

## 2. Target model

| Layer | Meaning | Today |
|---|---|---|
| Person | One human, one login | Missing |
| Customer account | Ownership and the relation to TeamGoDevs | Missing |
| Business group | Businesses looked at together | Missing |
| Legal entity | The registered company or proprietor, with PAN and financial year | Only text fields on the business |
| GST registration | One GSTIN of a legal entity | Only a text field on business and branch |
| **Business** | **A shop or division with its own trade, stock, people and books. The tenant** | `organizations` |
| Branch, stock place | As today | Exist |
| Subscription, add-ons, trade | Per business, as today | Exist |

```mermaid
erDiagram
  PERSON ||--o{ ACCOUNT_MEMBER : "belongs to"
  PERSON ||--o{ USER : "is, in each business"
  PERSON ||--o{ SESSION : "signs in"
  CUSTOMER_ACCOUNT ||--o{ ACCOUNT_MEMBER : has
  CUSTOMER_ACCOUNT ||--o{ BUSINESS_GROUP : has
  CUSTOMER_ACCOUNT ||--o{ LEGAL_ENTITY : owns
  CUSTOMER_ACCOUNT ||--o{ ACCOUNT_AUDIT : records
  LEGAL_ENTITY ||--o{ GST_REGISTRATION : has
  LEGAL_ENTITY ||--o{ BUSINESS : operates
  BUSINESS_GROUP ||--o{ BUSINESS : shows
  GST_REGISTRATION ||--o{ NUMBER_PREFIX : reserves
  BUSINESS ||--o{ NUMBER_PREFIX : uses
  BUSINESS ||--|| SUBSCRIPTION : has
  BUSINESS ||--o{ ADDON : has
  BUSINESS ||--o{ USER : employs
  BUSINESS ||--o{ BRANCH : has
  BRANCH ||--o{ STOCK_PLACE : has
  USER }o--o{ ROLE : has
```

**Why the business stays the tenant.** Then the separation, the books, the stock and the counters of today go on unchanged. The other way, several divisions inside one tenant, needs a new filter in 278 tables and in every query. One forgotten filter would mix books.

New tables: `persons`, `customer_accounts`, `account_members`, `account_invitations`, `account_audit_logs`, `business_groups`, `legal_entities`, `gst_registrations`, `number_prefixes`.
New optional columns: `users.personId`, `sessions.personId`, and `accountId`, `groupId`, `legalEntityId` on `organizations`. The database makes sure that group, legal entity and business belong to the same account.

## 3. Business group and legal entity

They answer different questions. The **group** says what the owner wants to see together. The **legal entity** says who is liable, who files and whose books they are. A group may contain several legal entities, and a legal entity may have businesses in several groups.

| | Case 1: one company, three divisions | Case 2: three companies, one owner |
|---|---|---|
| Legal entities | 1 | 3 |
| PAN | One | Three |
| GSTIN | Often one for all three | Three |
| Books | One set by law. Each division keeps its part, and the company's statement adds the parts | Three sets, never added |
| GST return | One per GSTIN, over all divisions with it | One per company and GSTIN |
| Invoice numbers | Must differ between divisions with the same GSTIN | Independent |
| Goods from one to the other | Movement inside one company, but between two sets of records | Sale and purchase with an invoice |

### What the audit says about the phases

| Topic | Your phase | Finding | Proposal |
|---|---|---|---|
| Separate GSTINs | 2 | Every business has this today | Phase 1, nothing to build |
| Separate accounting books | 2 | Every business has this today | Phase 1, nothing to build |
| Record of the legal entity | 2 | Needed to know which businesses share a PAN or a GSTIN | Foundation in phase 1 |
| Different numbers under one GSTIN | – | Without it, two divisions could both issue `INV/26-27/00001` | **Phase 1, required** |
| GST summary for one GSTIN over divisions | – | Without it, one division's summary looks like the whole return | **Phase 1, required** |
| Statement of one company over its divisions | 2 | Needs accounts between divisions | Phase 2 |
| Trade, settlements and eliminations between companies | 2 | Needs the accountant | Phase 2 |

So **separate companies are the easy case** in this system, and divisions of one company are the harder one. Until phase 2, the app says on the profit and loss account and the balance sheet of a division: "These books are one part of *company name*."

### Numbers

- Each business keeps its own counters. Existing numbers and formats do not change.
- When a business is added, the owner chooses a prefix. `BTQ-INV-{SEQ}` with six digits gives `BTQ-INV-000001` and works with today's rules.
- The start of a format is **reserved per GSTIN**. A second business with that GSTIN cannot save a format that could give the same number. The database enforces it, also when two people save at once.
- Numbers issued earlier under the same GSTIN are checked when a business joins.
- Phase 1 also opens formats for purchase orders, quotations, sales orders, delivery notes, goods received, returns, receipts and payments.
- A format with `{FY}` starts again each financial year. Internal IDs stay unique everywhere, and no document number is a key.

## 4. Subscriptions and add-ons

**Every business keeps its own subscription.** This fits today's billing, and no price, contract or entitlement changes.

| Question | Answer |
|---|---|
| Included for the account | One login, switching, list of businesses, central dashboard |
| Per business | Plan, trade, modules, integrations, users, branches, stock places |
| Trade pack | For one business. The pharmacy pack gives the boutique nothing |
| Extra users, branches, places | Count where they were bought |
| Shared add-ons | Not in phase 1. Later only for add-ons marked as shareable |
| Upgrade, downgrade, cancellation, renewal | Only that business |
| One business does not pay | Only that business is limited |
| One person in three businesses | One user in each |
| Phone app | Depends on the plan of the open business |

One common invoice for the whole account is a later project, because it changes invoices, payments, refunds and our own GST.

The planned feature "Additional industry", a second trade in the same books, is dropped.

## 5. Central dashboard and reports

### How figures are read

The server asks each business separately, inside that business's separation and with the person's own rights there. Only the results are placed side by side. **There is no query over several businesses.**

A business that cannot be read shows the reason, never zero, and the sum names what is missing. Phase 1 allows up to 10 businesses per account, to keep the free server quick.

### Four levels

| Level | Shows |
|---|---|
| Group | Chosen businesses side by side, sums for sales and operations |
| Business | The reports of today |
| Branch | The same, by branch |
| Record | The invoice, payment or purchase itself. The app switches to that business first, and its rights decide |

### One meaning for each figure

All trades make their bills in the same way, and all businesses share the same standard accounts. So the figures can be compared.

| Figure | Source | Sum over businesses |
|---|---|---|
| Gross sales, without GST | Bills before discount | Yes |
| Discounts, without GST | Bills | Yes |
| Returns | Credit notes | Yes |
| **Net sales** | Gross sales − discounts − returns. Must equal accounts 4000 and 4100 | Yes |
| Tax collected | Bills minus credit notes | Per GSTIN only |
| Cost of goods sold | Accounts of the group "cost of goods" | Yes |
| Operating expenses | Other expense accounts, without interest and disposal of assets | Yes |
| Operating profit | Net sales − cost − operating expenses | Only as "Sum of operating profits, not consolidated" |
| Receivables and payables | Customer and supplier balances | Yes, own companies marked |
| Balance sheet, GST return | – | **Never** in phase 1 |

Three things need care:

1. **Gross sales and discounts are stored as entered.** If prices include GST, these amounts include it too. For comparison they are worked out without GST, line by line. Stored bills do not change.
2. **Today's dashboard shows sales with GST.** It stays as it is. The central dashboard shows net sales and says so.
3. **Manual entries** on sales accounts make bills and books differ. The difference is shown, not hidden.

Trades keep their own categories, such as table sales or prescriptions, below the common ones. Accounts a business has added itself appear under their type until the owner assigns them.

Different currencies are never added. Different financial years are pointed out; the period is always a range of dates.

### Phase 2: consolidated statements

- **Divisions of one company:** add the parts and remove balances between divisions.
- **Several companies:** needs marked trade between them, matching balances, and removal of sales, purchases, balances and profit in unsold stock. A statement is shown only when both sides match.

## 6. Database migration

| Step | What | Existing rows |
|---|---|---|
| 1 | New tables with their own separation rules | None touched |
| 2 | Optional columns, empty | None rewritten |
| 3 | Account, group and legal entity are made when an owner adds a second business or accepts an invitation | Only that owner's business |
| 4 | Later, as a separate approval: create them for everybody | One row per business |

- Live today: **no address in two businesses**. Nothing has to be joined or split.
- Before each change on live: fresh backup, restored and compared, trial on a copy, your yes. Database first, then the merge.
- **Going back:** a switch hides the function at once. The old server ignores the new columns. When accounts are joined, the password is also kept on the old rows, so nobody is locked out.
- **A business is sold:** it moves to another account after its new owner has signed in. Books, numbers and people stay with it. If it was a division, its legal entity must change first; that is refused while phase 2 is not there.

## 7. Security and rights

**The one rule: account, group or legal entity open no business.** Every request needs an active user in that business, with its roles and branches there.

| Person | In the account | In the businesses |
|---|---|---|
| Owner | Owner | Owner in all |
| Boutique manager | Nothing | Boutique |
| Pharmacy manager | Nothing | Pharmacy |
| Restaurant cashier | Nothing | Restaurant |
| Group accountant | Viewer | Accountant in the chosen ones |

An account administrator can invite people only to businesses in which they may manage users themselves.

**One login**

1. Existing logins stay as they are.
2. Joining an existing login needs its password **and** a confirmed mail address. The address alone is never enough, because an administrator can create a user with anybody's address.
3. After that, one password. No business administrator sees or changes it.
4. Other people join by an invitation that they accept themselves.
5. Disabled in one business: only that one closes. New password: all sessions end.
6. Two-step sign-in is required for account owners and offered to everybody with several businesses.

**Switching**

- The session belongs to the person. The short-lived key names one business.
- A switch checks user, business and status, and is written to the audit logs of both businesses.
- When a browser tab renews its key, it names its business. Two tabs can work in two businesses, and neither slips into the other.
- Older phone apps name no business and stay where they signed in.

**On the device:** on a switch, lists, rights, settings, searches and notices are emptied. Open bills stay stored under their own business. Late answers from the old business are thrown away. The name and colour of the open business are always visible, also on the bill screen.

**Audit:** every entry keeps business, person and action. Actions on the account have their own log, which can only be added to.

Limits for single stock places do not exist today. They can be added to the user later and are not part of phase 1.

## 8. Phases and steps

Each step is one merge request with its own yes. S is a small change like the CSV dates, M like the delivery notes, L like the sign-up and plan work.

**Phase 1: several businesses**

| Step | What | Size | Database |
|---|---|---|---|
| 1 | Person, joining logins, two-step sign-in | L | Yes |
| 2 | Session per person and switching, web and phone | L | Yes |
| 3 | Account, group, legal entity and GST registration | M | Yes |
| 4 | Add a business: trade, prefix, reserved numbers | M | Yes |
| 5 | Invitations and people over several businesses | M | Yes |
| 6 | Central dashboard, common figures, drill-down, web and phone | L | No |
| 7 | GST summary per GSTIN over divisions, notices on part books | M | No |
| 8 | Eight more document formats | M | No |
| 9 | All subscriptions in one list, TeamGoDevs console | M | No |
| 10 | Acceptance test, security review, trial with a real owner | M | No |

Steps stay hidden behind a switch until step 10 has passed. Steps 1 and 2 are the riskiest, because every customer signs in there. Adding businesses and plans works only on the website, because of Apple's rules on purchases.

**Phase 2: legal entities in full.** Each part needs its own design and the accountant's answers.

| Step | What | Size |
|---|---|---|
| 11 | Accounts between divisions, statement of one company | L |
| 12 | Sale and purchase between own companies, both sides or none | L |
| 13 | Settlements between own companies | M |
| 14 | Consolidated statements with eliminations | L |
| 15 | One invoice for the whole account | L |

Until step 12, the app offers no transfer of stock or money between businesses. Nothing pretends to be an internal transfer.

## 9. Tests

| No. | Test | Expected |
|---|---|---|
| G1 | Sign up once, add boutique, pharmacy and restaurant | One login, three trades, only the right menus |
| G2 | Three formats, 50 bills at the same moment in each | No number twice, no gap |
| G3 | One company, one GSTIN, three divisions | Formats that could collide are refused, also when saved at once |
| G4 | Three companies, three GSTINs | Books, GST and numbers fully apart |
| G5 | Several branches in each, one with its own GSTIN | Right GST on each bill |
| G6 | Each employee tries every address of the other businesses | All refused |
| G7 | A stranger creates a user with the owner's address | No access anywhere else |
| G8 | Two tabs in two businesses, both renew and both bill | Each bill in its own business |
| G9 | Switch while requests are running, web and phone | Nothing of the old business visible or stored |
| G10 | Disabled in one business | Closed there at once, open elsewhere |
| G11 | Every group figure against each business | Equal to the paisa; net sales equal the books |
| G12 | Prices with and without GST in the same group | Net sales comparable |
| G13 | A business without access, suspended, or in another currency | Named, never zero |
| G14 | GST summary of one GSTIN over three divisions | Equals the sum of the three |
| G15 | Drill-down to a bill without the right to see it | Refused |
| G16 | One subscription ends, one is upgraded | The others do not change |
| G17 | Any attempt to move stock or money to another business | Not possible in phase 1 |
| G18 | Existing customer with one business | Same screens, prices, numbers and rights |
| G19 | Phone app 1.1.0 with the new server | Works as before |
| G20 | Back to the old server after logins were joined | Everybody can sign in |
| G21 | Real Android phone and real iPhone | Switching and billing in three businesses |

All existing tests run with every step. Phase 1 is finished only when G1 to G21 pass.
