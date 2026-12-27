# Phase 0: audit and plan for the footwear and dairy packs

Date: 27 December 2026. Branch `phase-7/footwear-dairy`, on top of request 11. Written before any feature code.

How this was checked: the item, stock, buying, selling, pricing, dispatch, reservation, report, entitlement and trade-setup code was read line by line. The other areas were checked by their tables, endpoints, screens and test files, and against [the earlier audit](../godevsflow-audit/03-FEATURE-MATRIX.md). A row says **read** or **counted** accordingly.

## 1. Result in short

1. GoDevsFlow already has one shared engine for stock, batches, buying, selling, exchange, offers and accounts. Both packs can be built on it. No second engine is needed.
2. A trade registry already exists (`packages/shared/src/industry/index.ts`) with stable keys, versions and a setup that never touches a customer's own changes. It holds three trades. It has no opening status and no settings of its own.
3. Much of what the brief asks for works today: sizes and colours with their own SKU, barcode, price and stock; labels; part receipts; exchange against the original bill; batches with first-expiry-first-out; expired stock that cannot be sold; receiving without an order.
4. The real gaps are listed in section 6.
5. Nothing in this work changes the live system. There is one new migration, and it only adds.

## 2. Module inventory

Status words are those of the brief. "Tests" names the main test files.

| # | Area | Tables | Endpoints | Web | Phone | Tests | How checked | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Organisation setup | core 21 | core 40 | Settings, Industry | Read only | p0-setup, p2-industry-change | read | Fully implemented and tested |
| 2 | Branches and stock locations | in core | in core | Branches | Choosing only | p0-branch-access, tenancy | counted | Fully implemented and tested |
| 3 | Users and roles | in core | in core | Users, Roles | Profile | rbac, p2-access | counted | Fully implemented and tested |
| 4 | Dashboard and notices | customization 9 | reports 11, customization 26 | Home, bell | Home, notices | p1-industries, hooks | read in part | Fully implemented and tested |
| 5 | Items | catalog 5 | 21 | Items, categories, labels, import | Items, variants, photo | p2-packs, p2-mrp, p3-items-access | read | Fully implemented and tested |
| 6 | Stock | inventory 12 | 16 | Stock, transfers, counts, expiry | Stock, transfers, adjust, expiring | operations, serial-stock | read | Implemented; transfers have no request step and no difference on receipt |
| 7 | Purchasing | purchasing 7 | 21 | Suppliers, orders, receipts | The same | p4-receiving-safety, once | read | Fully implemented and tested |
| 8 | Sales and billing | sales 18 | 39 | Billing, sales, offers, quotations | Billing, sales, returns, exchange | p0-money, p2-offers, quotations | read | Fully implemented; sales orders are missing |
| 9 | Customers | crm 2 | 8 | Customers | Customers | p4-customer-branches | read in part | Implemented; one wholesale price only |
| 10 | Accounts | accounting 10 | 32 | Money, journals, statements | Money, finance | books, p0-money | counted | Fully implemented and tested |
| 11 | People and payroll | hr 20 | hrm 43, payroll 11 | People, payroll | Attendance, leave | hr-completeness | counted | Fully implemented and tested |
| 12 | Projects | projects 6 | 20 | Projects, timesheets | None | projects | counted | Implemented, web only |
| 13 | Documents | documents 3 | 11 | Documents | Documents | documents, storage-security | counted | Fully implemented and tested |
| 14 | Reports | none | in reports | Reports | Reports | p1-trade-workflows | read | Implemented; no size, colour, ageing or return reports |
| 15 | Workflows and approvals | in customization | in customization | Builders, approvals | Approvals | customization | counted | Fully implemented and tested |
| 16 | Subscription and entitlements | platform 16, entitlements 11 | platform 96 | Subscription, console | Plan | p5-entitlements, saas-billing | read | Fully implemented and tested |
| 17 | Integrations and public API | entitlements 11 | integrations 20 | Integrations | None | p5-public-api | counted | Built, held back on purpose (Professional is hidden) |
| 18 | Customer and supplier portals | none | none | None | None | none | read (registry says planned) | Planned but not implemented |
| 19 | Phone app | none | uses the same API | n/a | 60 screens | 215 app tests | counted | Implemented; real-device testing by the owner is still open |
| 20 | Automation and AI | customization 9 | in customization | Workflow builder | None | hooks, customization | counted | Workflows implemented; AI is planned but not implemented |

Trade modules already in the code: restaurant, retail, supermarket, wholesale, pharmacy, electronics, manufacturing, services, hotel, clinics, salon, workshop, construction, education, logistics, real estate, agriculture, online shop. Three trades are sold today; the others say "in preparation".

Nothing marked deprecated was found.

## 3. How it fits together today

```mermaid
flowchart LR
  Web[Website app] --> API
  Phone[Phone app] --> API
  API --> MW[Sign-in, business, branch, permission, module, plan]
  MW --> Items & Stock & Buying & Selling & People
  Buying --> Stock
  Selling --> Stock
  Buying --> Ledger[Double-entry ledger]
  Selling --> Ledger
  Stock --> Ledger
  API --> PG[(PostgreSQL, row security per business)]
```

Web and phone use the same endpoints. The server decides every price, stock movement and right.

**Purchase to stock.** Order, approval, receipt (part receipts allowed), then in one transaction: average cost, batch or serial, one stock movement, supplier balance, journal. More than was ordered is refused with an explanation. A repeated request returns the first receipt.

**Sale to accounts.** Prices are worked out on the server, batches are taken first-expiry-first-out, stock is reduced by a conditional update that cannot oversell, then the bill, payments and journal are written together. A return is a credit note linked to the bill; the bill is never edited. An exchange is a credit note and a new bill in one transaction.

**Stock.** `moveStock` is the only way to write stock. It adds one permanent movement per change. Held units (online orders, workshop jobs) are kept in `reserved_stock`, and every sale and transfer checks it.

**Entitlement.** Request, sign-in, business, module on, role permission, then what the plan holds back. `packages/shared/src/entitlements` is the only place that decides. A feature marked `preview` is built but can not be published in a plan.

## 4. Tables that matter here

```mermaid
erDiagram
  Product ||--o{ Product : "variants of a style"
  Product ||--o{ ProductUnit : "packs"
  Product ||--o{ Batch : has
  Product ||--o{ StockBalance : "per place and batch"
  Product ||--o{ StockMovement : "permanent ledger"
  Supplier ||--o{ PurchaseOrder : gets
  PurchaseOrder ||--o{ PurchaseReceipt : "received in parts"
  Customer ||--o{ SalesInvoice : buys
  SalesInvoice ||--o{ SalesInvoice : "credit notes"
  SalesInvoice ||--o{ DeliveryChallan : "sent in parts"
```

## 5. What can be reused as it is

| Need | Existing part |
|---|---|
| Size × colour items | `POST /products/:id/variants`, `variantGroupId`, `attributes` |
| Carton and pair | Packs (`product_units`), stock always in the item's own unit |
| Barcode uniqueness per business | Database rule on (business, barcode) and (business, SKU), and a check across packs |
| Labels | Label page with three paper sizes |
| Part receipt, supplier bill, amount owed | Purchase orders and receipts |
| Size exchange linked to the bill | `POST /sales/:id/exchange` with a preview |
| Offers: percent, amount, buy-get, multi-buy, bundle, category, period, wholesale customers | Offer engine |
| First-expiry-first-out, expired never sold | `allocateBatches` |
| Holding goods back | Stock reservations |
| Credit limit and money owed | Customers, credit check when billing |
| Delivery documents | Delivery challans |
| Trade setup, words, start page, steps | Trade registry |

## 6. What is missing

**Both:** trade settings that are checked and recorded; an opening status for a trade; details of an item that belong to a trade; a quarantine list with an inspection result; a return policy; transfers that are requested, approved and received with differences.

**Footwear:** size systems and size order; size × colour grid for viewing, pricing, ordering, receiving and billing; copy a style; size runs (cartons of mixed sizes); lowest advertised price; price lists with a minimum quantity; sales orders with holding of stock and part delivery; reports by size and colour, ageing, returns, supplier performance, wholesale against retail; return at another branch.

**Dairy:** manufacturer, net content, storage advice; packing date and best-before date; supplier on a batch; quarantine and recall of a batch, with who bought from it; settings for "near expiry"; expiry page open to food shops; loss report.

## 7. Risks and how they are kept small

| Risk | Answer |
|---|---|
| Changing `createSale`, `createReturn` or `moveStock` breaks another trade | Only optional inputs are added; without them the code path is unchanged; the full existing test set must pass |
| A new batch state is ignored somewhere | The one function that picks batches filters it, and `moveStock` refuses a sale from a batch that is not active |
| A trade opens to the public too early | New trades have the status `pilot`; signup offers them only when TeamGoDevs opens them in the console |
| Wholesale functions given away by mistake | Price lists and sales orders are entitlement features with a switch of their own. They were off for every plan until your decision of 27 December 2026: Growth has them, Starter does not |
| Existing customers get a new setup | Nothing is applied by itself; setup still needs a click |
| Migration on live | Only new tables and new empty columns. Backup, copy test, row counts and your yes come first |

## 8. Plan

```mermaid
flowchart LR
  A[1 Foundation: status, settings, item details, migration] --> B[2 Footwear items and grid]
  A --> D[4 Dairy batches, quarantine]
  B --> C[3 Footwear buying, exchange, wholesale, transfers]
  A --> C
  C --> E[5 Web and phone screens]
  D --> E
  E --> F[6 Isolation, entitlement, end-to-end tests]
  F --> G[7 Release papers]
```

Order inside each phase: shared rules, database, server, tests, web, phone.

## 9. Decisions only the owner can make

1. When footwear and dairy open for signup.
2. In which plan price lists and sales orders belong, and at what price. **Decided on 27 December 2026:** Growth, at its present price.
3. The number of return days a new shop starts with. The software starts with "no limit set".
