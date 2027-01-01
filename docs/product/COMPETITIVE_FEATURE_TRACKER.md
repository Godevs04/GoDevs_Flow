# Competitive feature tracker

The one list of what GoDevsFlow can do, what is missing and what we decided. State of 31 December 2026, main `b2cd69e`.

**How it was made:** the [audit list](../competitive-audit/CURRENT_IMPLEMENTATION_MATRIX.md) of the same day, brought up to today's code (requests 19 to 30), plus 12 functions that the programme names and the audit did not list, and 5 from the [GST research](../compliance/GST_LEGAL_RESEARCH_REGISTER.md). 298 functions, and one more on 1 January (ACC-38).

## Read this first

- **Decision and priority are proposals.** The owner approved one scope so far, moving in (ACC-05, INT-10), on 31 December. A row becomes `APPROVED_FOR_IMPLEMENTATION` only when the owner says so.
- **A change of status needs evidence** in the last column, and a line in the [release log](../releases/IMPLEMENTATION_RELEASE_LOG.md).
- **An ID never changes** and is never used twice.
- What is said about LOGIC ERP is **advertised on its public pages**. Nobody used its software. No function of it was verified.

| Status | Meaning | Functions |
|---|---|---|
| `ALREADY_BUILT` | Existing function, checked by the audit and by automated tests. Not proven by real shops | 104 |
| `IMPROVEMENT_NEEDED` | Has gaps, or does not exist yet. **No scope is approved** | 126 |
| `APPROVED_FOR_IMPLEMENTATION` | The owner approved the scope | 0 |
| `IN_PROGRESS` | Being built | 0 |
| `IMPLEMENTED` | Code exists, acceptance not finished | 6 |
| `TESTING` | Acceptance and regression tests running | 0 |
| `VERIFIED_IN_TEST` | All required tests passed on a test system | 1 |
| `RELEASE_APPROVED` | The owner approved the release. Where it is already live, its behaviour there was not proven | 6 |
| `VERIFIED_IN_PRODUCTION` | Seen working on live, with evidence | 3 |
| `DEFERRED` | Postponed on purpose | 50 |
| `REJECTED` | Does not fit GoDevsFlow | 3 |

| Priority of the open work | P0 essential | P1 growth | P2 difference | P3 only on demand |
|---|---|---|---|---|
| Functions, corrected defects and postponed ones included | 19 | 70 | 67 | 39 |

## The columns

| Column | Meaning |
|---|---|
| Ref | The LOGIC ERP page nearest to the subject (list at the end). **It does not prove that the page names this very function.** What the pages do name: [trade matrix](INDUSTRY_COVERAGE_MATRIX.md) and [comparison](../competitive-audit/COMPETITOR_GAP_MATRIX.md) |
| Today | Result of the audit, corrected where the code changed since |
| Needs first | IDs or outside conditions that come before |
| S D W P T | Server, database, website, phone app, automated test. `y` yes, `n` no, `?` not recorded by the audit |
| Production | "On live" means that the code is there. Only "Checked on live" means that somebody saw it work there |
| Evidence | Row of the audit list; then files, tests or requests. Short names as explained in the audit list |

**Four separate records:** what is built is in this file; test results are in the [module reports](../qa/MODULE_ACCEPTANCE_REPORTS/README.md); release approvals and checks on live are in the [release log](../releases/IMPLEMENTATION_RELEASE_LOG.md).

## Functions

### ORG · Organisation setup

**Customer problem of the module:** A new owner must be able to start alone and correct mistakes later.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ORG-01 | Registration | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | A1; api/core/auth.routes.ts:88; api/core/onboarding.service.ts; t:auth, t:p0-setup "a business can register and bill" … |
| ORG-02 | Industry choice and change | All | – | – | Complete | Since request 19 every trade is asked up to four questions, and the answers can be changed later | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | A2; request 19 `fba3b9a`; setup-answers.test.ts, p10-setup-answers.spec.ts |
| ORG-03 | Setup guide | All | New owners do not know what to set up first | – | Partial | Steps ticked from real records for the 5 trades; other kinds of business get only profile, branches, team and modules. | Improve | P2 | IND stage | `IMPROVEMENT_NEEDED` | y y y y y | On live | A3; api/core/experience.service.ts (setupGuide); admin.routes.ts:81; t:p1-industries; e2e:p1-industries |
| ORG-04 | Business profile | All | A mistyped GSTIN is found only when the customer complains | – | Partial | Name, address, GSTIN, logo work. GSTIN checked by pattern only: no check digit, no lookup. | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | A4; api/core/org.routes.ts:32; shared/schemas/index.ts (GSTIN_RE); t:gst-registration, t:bill-heading |
| ORG-05 | Branches | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | A5; org.routes.ts:63,73-91; web/pages/BranchesPage.tsx:38,150; t:rbac "enforces the branch limit", t:p2-access |
| ORG-06 | Warehouses (stock locations) | All | A closed godown cannot be renamed or hidden by its owner | [X10](https://www.logicerp.com/modules/warehouse-management-software) | Partial | A place with goods in it can no longer be closed (request 20). Still open: the website cannot rename, close or reopen a place | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | A6; request 20 `a9fd718`; stock-and-gst.test.ts |
| ORG-07 | Financial year | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | A7; web/pages/settings-billing.tsx:87; api/printing/printing.routes.ts; api/accounting/books.routes.ts; t:books |
| ORG-08 | Tax settings | All | When a GST rate changes, hundreds of items must be edited one by one | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | GST and cess rate are typed on each item. No tax class, no HSN rate master, so a changed fixed rate means editing items one by one. Rates that follow a rule change by themselves (ACC-33). | Improve | P1 | ITM-11 | `IMPROVEMENT_NEEDED` | y y ? n y | On live | A8; apps/api/prisma/schema/catalog.prisma:74-76; search taxSlab, tax_class, hsnMaster: none; t:gst-registration |
| ORG-09 | Currency | All | None for shops in India | – | Partial | INR and India only. | Reject | P3 | – | `REJECTED` | y y ? – n | On live | A9; core.prisma (currency default); not in the update schema |
| ORG-10 | Document numbering | All | Own number form also for orders and delivery notes | – | Partial | Own pattern by series and branch for invoices and credit notes only; PO, receipt, transfer, order, challan numbers are fixed. | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y n y | On live | A10; api/sales/numbering.ts; web/pages/settings-numbering.tsx; t:numbering |
| ORG-11 | Business settings | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | A11; api/printing/printing.routes.ts:80-100; web/pages/settings-billing.tsx; t:p4-receiving-safety, t:pack-footwear |
| ORG-12 | Several businesses and companies of one owner | All | An owner with a boutique, a pharmacy and a restaurant wants one sign-in, and separate books | [D10](https://www.logicerp.com/industries/distribution) | Missing | Branches exist; independent businesses need separate sign-ins today | Build | P1 | owner: architecture | `IMPROVEMENT_NEEDED` | n n n n n | No | Added 31 December; MULTI_BUSINESS_DESIGN.md; see below |
| ORG-13 | Settings of each branch | All | Branches differ in address, GSTIN and bill numbers | – | Partial | GSTIN, address, print and number series can differ; return, discount and rounding rules cannot | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y n y | On live | Added 31 December; printing.routes.ts:95-119; gst-registration.test.ts |

### USR · Users, roles, rights

**Customer problem of the module:** Several people work with one set of books; each may do only what the owner allows.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| USR-01 | Adding and inviting users | All | The owner must invent and tell a password for each employee | – | Partial | The administrator types the password for the new person. No invitation e-mail or link. Limits hold under concurrency. | Improve | P1 | DOC-05 | `IMPROVEMENT_NEEDED` | y y ? n y | On live | B1; api/core/users.routes.ts:70; t:p2-access |
| USR-02 | Roles and templates | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | B2; shared/permissions/system-roles.ts; users.routes.ts:155-206; t:rbac; e2e:tenant |
| USR-03 | Permission check on the server | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | B3; apps/api/src/middleware/auth.ts; shared/permissions/evaluate.ts; t:rbac, t:pack-safety, t:p5-entitlements |
| USR-04 | Branch-level access | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | B4; t:p0-branch-access, t:p2-access, t:p4-customer-branches, t:p3-items-access |
| USR-05 | Warehouse-level access | All | Large firms want a godown keeper to see one godown only | [X10](https://www.logicerp.com/modules/warehouse-management-software) | Missing | Access stops at the branch; everybody in a branch sees all its locations. | Defer | P3 | – | `DEFERRED` | n n n n n | No | B5; Only user_branches; search warehouseAccess, userWarehouse: none |
| USR-06 | Approval permissions | All | Stock can be corrected without a second person looking | – | Partial | PO, transfer, count, quarantine, credit, discount, price list, leave. A stock adjustment has no approval although the role editor shows inventory.adjustment.approve … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | B6; purchasing.routes.ts:205-233; inventory.routes.ts:163,223,316; holds.routes.ts:58; t:customization, t:operations |
| USR-07 | Financial permissions | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | B7; app.ts:150 hideCosts; purchasing.routes.ts:108,308; t:p0-decisions, t:p3-items-access, t:pack-review |
| USR-08 | Permissions without effect | All | A ticked right that does nothing gives false safety | – | Partial | About 20 keys can be ticked in a role and do nothing, e.g. core.audit.export, catalog.product.export (the export needs only view), purchasing.supplier.delete … | Improve | P1 | USR-06 | `IMPROVEMENT_NEEDED` | y y ? n n | On live | B8; catalog.routes.ts:240; script comparison of the catalogue with server use |
| USR-09 | Audit trail | All | The accountant wants the change history as a file | – | Partial | Append-only in the database, with before and after values and a web page. No export. | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | B9; apps/api/prisma/rls.sql:20; admin.routes.ts:64; t:tenancy "append-only" |
| USR-10 | Sessions | All | A lost phone cannot be signed out from elsewhere | – | Partial | Rotation, reuse detection, lock after 5 wrong passwords, end on disable. No list of devices, no "sign out everywhere" … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | B10; auth.routes.ts:201,208; t:auth, t:launch-account-links; search /sessions, change-password: none |
| USR-11 | Two-step sign-in for customers' users | All | A stolen password opens the whole business | – | Missing | Exists only for TeamGoDevs staff. | Build | P1 | USR-01 | `IMPROVEMENT_NEEDED` | n n n n n | No | B11; api/platform/staff-mfa.service.ts; t:p0-staff-mfa; no field on model User |

### ITM · Items

**Customer problem of the module:** Thousands of items, sizes and prices must be entered once and stay right.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ITM-01 | Categories | All | A main category leaves out the items of its sub-categories in lists | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | Main and sub-categories work. Stock list and stock count take the exact category only, so choosing a main category leaves out its sub-categories' items. | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | C1; catalog.routes.ts:34-67; inventory.routes.ts:40-45; operations.service.ts:275; t:p3-items-access |
| ITM-02 | Brands | All | The same brand written in two ways splits the reports | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | Free text on the item, with a list for filtering; no brand master, so spellings can differ. | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | C2; catalog.routes.ts:249; t:p3-items-access |
| ITM-03 | Units and packs | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | C3; packs.routes.ts:59-99; t:p2-packs |
| ITM-04 | Attributes and variants | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | C4; catalog.routes.ts:340; grid.routes.ts:34-169; t:pack-footwear; e2e:p7-footwear |
| ITM-05 | SKU and own barcodes | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | C5; shared/billing/barcode.ts; catalog.routes.ts:255; t:p3-items-access; mt:items |
| ITM-06 | GS1-128 / DataMatrix | All | Medicine and import codes hold batch and expiry | – | Missing | A code holding batch, expiry and GTIN is not split. | Defer | P3 | – | `DEFERRED` | n n n n n | No | C6; Search gs1, datamatrix: none functional |
| ITM-07 | Weighing-scale barcodes | All | Shops own other scales, with the price in the barcode | [R4](https://www.logicerp.com/retail/fmcg/hypermarkets-retail-software) | Partial | One fixed format: 2 + 6-digit PLU + 5-digit grams. No price-in-barcode, no other prefix, no scale connection. Server route has no test of its own found … | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y y y | On live | C7; catalog.routes.ts:273-277; apps/web/test/supermarket.test.tsx; mt:sale |
| ITM-08 | Barcode labels | All | Label printers need their own language and sizes | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Partial | 3 paper sizes through browser print. No label designer, no direct printer language (ZPL, TSPL). | Improve | P2 | POS-17 | `IMPROVEMENT_NEEDED` | y y y n y | On live | C8; web LabelsPage.tsx; e2e:p1-industries; apps/web/test/industries.test.tsx |
| ITM-09 | Photos | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | C9; catalog/photo.ts:86-176; t:pack-photos-expiry |
| ITM-10 | Import and export | All | Moving in with an Excel list, and updating it later | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | CSV only (5,000 rows, 900 KB). Adds new items; existing items are never changed. No batch or serial opening stock. | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | C10; catalog/product-import.ts; catalog.routes.ts:240,380; t:p1-trade-workflows, t:pack-footwear; the branch module/data-migration adds the GST question to the item import |
| ITM-11 | Bulk edit and bulk price change | All | A supplier's new price list means typing item by item | [X2](https://www.logicerp.com/modules/inventory-management-software) | Missing | Many items change at once only inside one style's grid. | Build | P1 | ITM-10 | `IMPROVEMENT_NEEDED` | n n n n n | No | C11; grid.routes.ts:78 is the only bulk write; search "bulk" |
| ITM-12 | Price management | All | A price from next Monday cannot be prepared | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Partial | Sale, MRP, wholesale, purchase, dated offer price, minimum advertised price, MRP guard, offers. No price change from a future date for normal prices … | Improve | P1 | ITM-11 | `IMPROVEMENT_NEEDED` | y y ? y y | On live | C12; t:p2-mrp, t:p2-offers; promotions.routes.ts:105-159 |
| ITM-13 | Status | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | C13; catalog.routes.ts:463; t:pack-footwear; mt:items |

### STK · Stock

**Customer problem of the module:** What is on the shelf, what is it worth, and what is missing?

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| STK-01 | Balances and movements | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | D1; stock.service.ts:39-90; rls.sql:23; t:database "never sells stock it does not have" |
| STK-02 | Balances agree with movements | All | A difference between stock and movements stays hidden | – | Partial | Checked by one test and by a hand-run SQL script. No scheduled check, no constraint, no alarm. | Build | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | D2; t:database:215; database/sql/04_checks_and_reports.sql:248-256; api/jobs/schedules.ts (no stock check) |
| STK-03 | Adjustments | All | Losses can be written off by one person | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | Reason, ledger entry, serial and batch. No approval, also not through workflows. | Improve | P1 | USR-06 | `IMPROVEMENT_NEEDED` | y y ? y y | On live | D3; operations.service.ts:57; inventory.routes.ts:163; t:serial-stock, t:operations |
| STK-04 | Transfers | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | D4; operations.service.ts:142-268; t:pack-footwear, t:serial-stock; mt:trade-packs STK-020 to 023 |
| STK-05 | Transfers between GST registrations | All | Goods sent to an own branch in another state need a tax invoice | [X6](https://www.logicerp.com/modules/logistics-management-software) | Missing | No tax invoice, transfer price, challan or e-way bill for a transfer between branches with different GSTINs. | Build | P2 | ACC-28 | `IMPROVEMENT_NEEDED` | n n n n n | No | D5; No gst or interState in operations.service.ts; challans only from sales (dispatch.routes.ts) |
| STK-06 | Stock count | All | A count in opening hours changed the stock wrongly | – | Complete | Fixed: goods sold while counting are no difference | Correct | P0 | – | `RELEASE_APPROVED` | y y ? n y | On live | D6; request 20 `a9fd718`; stock-and-gst.test.ts, p11-stock-and-gst.spec.ts |
| STK-07 | Count features | All | Counting with paper takes an evening | [X10](https://www.logicerp.com/modules/warehouse-management-software) | Partial | No barcode scanning, serial items left out without notice, a batch not known at that place cannot be entered, system quantity shown (not blind), not on the phone. | Improve | P1 | STK-06 | `IMPROVEMENT_NEEDED` | y y ? n n | On live | D7; operations.service.ts:275,295; CountsPage.tsx |
| STK-08 | Reservations | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | In no live plan | D8; inventory/reservations.service.ts:28-122; t:pack-wholesale, t:ecommerce-holds |
| STK-09 | Reorder levels | All | Each branch needs its own reorder level | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | One level and quantity per item for the whole business, not per branch or location. | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y y y y | On live | D9; catalog.prisma:90-91; web ReorderPage.tsx; t:p1-industries; mt:orders PUR-022 |
| STK-10 | Forecast and automatic replenishment | All | One branch has too much, the other too little | [X2](https://www.logicerp.com/modules/inventory-management-software) | Missing | Search forecast, lead time, safety stock, moving average, demand: none. No suggested transfer between branches. | Build | P2 | STK-09 | `IMPROVEMENT_NEEDED` | n n n n n | No | D10; - |
| STK-11 | Ageing, slow stock, size gaps | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | D11; reports/trade-reports.ts:153-157; stock-trade-reports.ts:190-198; t:p1-industries, t:pack-footwear:179, t:pack-dairy:121 |
| STK-12 | Batches and expiry | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | D12; stock.service.ts:155; expiry-notices.ts; holds.routes.ts; t:pack-dairy, t:pack-photos-expiry |
| STK-13 | Serial numbers, IMEI | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | D13; stock.service.ts:186-250; t:serial-stock, t:p1-trade-workflows |
| STK-14 | Bin and rack locations | All | Large godowns lose time searching | [X10](https://www.logicerp.com/modules/warehouse-management-software) | Missing | No field or table; search rack, bin, aisle: only the hotel rack rate. | Defer | P3 | – | `DEFERRED` | n n n n n | No | D14; apps/api/prisma/schema/*.prisma |
| STK-15 | Valuation method | All | Value of each branch is not visible | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | Weighted average for the whole business only; no FIFO and no value per branch. | Improve | P2 | BUY-12 | `IMPROVEMENT_NEEDED` | y y ? y y | On live | D15; inventory/costing.ts; t:p2-packs, t:p0-money, t:pack-gaps |
| STK-16 | Average cost while goods are in transit | All | Profit was wrong while goods travelled | – | Complete | Fixed: goods on the way count in the average cost | Correct | P0 | – | `RELEASE_APPROVED` | y y ? n y | On live | D16; request 20 `a9fd718`; stock-and-gst.test.ts |
| STK-17 | Average cost after a purchase return | All | Profit was wrong after a return | – | Complete | Fixed: returned goods leave at their own cost, and report and books agree. Values from before stay as they were | Correct | P0 | – | `RELEASE_APPROVED` | y y ? n y | On live | D17; request 20 `a9fd718`; stock-and-gst.test.ts |
| STK-18 | Goods kept back, batch recall | All | Bad goods must not be sold | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y ? y | On live | Added 31 December; holds.service.ts:91; pack-dairy, pack-safety tests |

### BUY · Purchasing

**Customer problem of the module:** Order, receive, check the bill, pay on time.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BUY-01 | Suppliers | All | Old suppliers cannot be hidden | [X12](https://www.logicerp.com/solutions/vendor-management-system) | Partial | Create, edit, ledger, terms, outstanding. No route to archive one. | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | E1; purchasing.routes.ts:43-98; t:operations; mt:suppliers |
| BUY-02 | Request for quotation | All | Larger buyers ask several suppliers for a price | – | Missing | Search rfq, supplier quotation: none. | Defer | P3 | – | `DEFERRED` | n n n n n | No | E2; - |
| BUY-03 | Supplier comparison | All | Who sells this item cheapest? | [X12](https://www.logicerp.com/solutions/vendor-management-system) | Missing | No comparison of prices for one item between suppliers; the reorder page shows only the last supplier and price. The "Suppliers compared" report compares deliveries … | Improve | P2 | – | `IMPROVEMENT_NEEDED` | n n n n n | No | E3; - |
| BUY-04 | Purchase request | All | Branches ask the head office to buy | – | Missing | Search requisition, indent: none (construction has its own site request). | Defer | P3 | – | `DEFERRED` | n n n n n | No | E4; - |
| BUY-05 | Purchase orders and approval | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | E5; purchasing.routes.ts:149-233 (:214); t:operations, t:customization; mt:orders |
| BUY-06 | Receiving, partial receiving | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | E6; purchasing.routes.ts:284; duplicates.ts; t:p4-receiving-safety, t:p0-money F8/F9, t:p4-bill-photos; e2e:p4-receiving |
| BUY-07 | Supplier invoice | All | In wholesale the goods come first and the bill later | – | Partial | Receipt and bill are one document: goods cannot come first and the bill later, nor one bill for several deliveries. | Improve | P1 | ACC-08 | `IMPROVEMENT_NEEDED` | y y ? y n | On live | E7; purchase.service.ts |
| BUY-08 | Three-way match | All | A supplier charges more than was ordered | – | Partial | Quantity is checked against the order; price and total are not compared with it. | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n n | On live | E8; purchase.service.ts (no price comparison) |
| BUY-09 | Purchase returns | All | Return goods from several deliveries at once | – | Partial | Debit note against one receipt from the same place; no free return. The cost fault is fixed | Improve | P2 | BUY-07 | `IMPROVEMENT_NEEDED` | y y ? n y | On live | E9; request 20 `a9fd718` |
| BUY-10 | Payments and outstanding | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | E10; purchasing.routes.ts:98-108; t:p0-money, t:p0-decisions |
| BUY-11 | Supplier performance | All | Is this supplier on time, and are prices rising? | [X12](https://www.logicerp.com/solutions/vendor-management-system) | Partial | Report with deliveries, bought and refused; no on-time or price trend. | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | E11; reports/stock-trade-reports.ts:195; t:pack-footwear:176 |
| BUY-12 | Landed cost | All | Freight is part of the true cost | – | Missing | No freight or other charge on a receipt, so it is not in the item cost. | Build | P1 | STK-15 | `IMPROVEMENT_NEEDED` | n n n n n | No | E12; Search landed, freight: logistics only |
| BUY-13 | Import of supplier bills | All | Typing long supplier bills | – | Missing | No CSV, photo reading or GSTR-2B. ai.ocr is planned. | Defer | P2 | ACC-26 | `DEFERRED` | n n n n n | No | E13; shared/entitlements/index.ts |

### IND · Trades and wholesale

**Customer problem of the module:** Each trade has work that a general program does not know.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| IND-01 | Styles, sizes UK/US/EU/CM, colour, width, matrix, SKU, barcode, photos | Footwear | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F1; shared/industry/sizes.ts; t:pack-footwear:24-60,226-305; e2e:p7-footwear |
| IND-02 | Purchase, stock and transfer by size | Footwear | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F2; t:pack-footwear:63,152; mt:trade-packs SHOE-003/004 |
| IND-03 | Counter sale and exchange | Footwear | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F3; sales.routes.ts:176-184; t:pack-footwear:81-137 |
| IND-04 | Dealers and agreed prices | Footwear, wholesale | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | In no live plan | F4; crm/price-lists.service.ts; dealers.routes.ts; t:pack-wholesale, t:pack-advanced-wholesale; e2e:p8-wholesale |
| IND-05 | Season and collection | Footwear | Last season's shoes must leave first | [R2](https://www.logicerp.com/retail/footwear-retail-software) | Partial | Two free-text fields; no master, filter or report found. | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y y n | On live | F5; shared/industry/details.ts:14 |
| IND-06 | Pack size, batch, packing and expiry dates, shelf life, first-expiry-first-out, alerts, damage, quarantine, receiving, billing | Dairy, FMCG | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F6; t:pack-dairy, t:pack-photos-expiry; e2e:p7-dairy; mt:trade-packs FOOD-001 to 003 |
| IND-07 | Milk collection, fat/SNF price, route delivery, daily subscription, crates | Dairy | Milk collection is a different business; not promised | – | Missing | Search milk, snf, fat: only descriptions. | Reject | P3 | – | `REJECTED` | n n n n n | No | F7; - |
| IND-08 | Sales orders, part delivery, returns | Wholesale | A dealer changes an order after confirming it | [D4](https://www.logicerp.com/distribution/apparel-and-footwear-distribution-software) | Partial | Works with stock holds and credit limit. A confirmed order cannot be changed; it must be closed and written again. | Improve | P1 | owner: plan | `IMPROVEMENT_NEEDED` | y y y y y | In no live plan | F8; sales/orders.service.ts:84-264 (:96); t:pack-wholesale |
| IND-09 | Back orders and allocation | Wholesale | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | In no live plan | F9; orders.service.ts:264-293; t:pack-advanced-wholesale:177 |
| IND-10 | Dispatch and challans | Wholesale | The e-way number is typed by hand | [X6](https://www.logicerp.com/modules/logistics-management-software) | Partial | Loads, vehicle, proof of delivery. E-way bill number is typed in; none is generated. | Improve | P1 | ACC-28 | `IMPROVEMENT_NEEDED` | y y y n y | On live | F10; sales/dispatch.routes.ts:51-227 (:108,:187); t:dispatch |
| IND-11 | Salesperson on bills, targets, commission | Wholesale | Pay salesmen by what they sold | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Missing | Commission only for salon and real estate. | Build | P1 | POS-29 | `IMPROVEMENT_NEEDED` | n n n n n | No | F11; Search salesman, salesperson: real estate only |
| IND-12 | Beat and route plan, salesman app | Wholesale | Salesmen visit shops on fixed days | [D1](https://www.logicerp.com/industries/distribution/fmcg-distribution-software) | Missing | Search beat, route plan, field force: none. The general app takes orders. | Build | P2 | IND-08 | `IMPROVEMENT_NEEDED` | n n n n n | No | F12; - |
| IND-13 | Van sales | Wholesale | Goods are sold from the van | [D1](https://www.logicerp.com/industries/distribution/fmcg-distribution-software) | Missing | Search van sale: none. | Build | P2 | IND-12 | `IMPROVEMENT_NEEDED` | n n n n n | No | F13; - |
| IND-14 | Trade schemes and scheme claims | Wholesale | Company schemes are paid back only with proof | [D1](https://www.logicerp.com/industries/distribution/fmcg-distribution-software) | Missing | Counter offers skip wholesale prices; free goods only on receipts. | Build | P2 | IND-08 | `IMPROVEMENT_NEEDED` | n n n n n | No | F14; t:p2-offers:88; search scheme: none |
| IND-15 | Secondary sales, sub-dealers | Wholesale | What do dealers sell on? | [D10](https://www.logicerp.com/industries/distribution) | Missing | Search secondary sale, sub-dealer: none. | Defer | P3 | IND-12 | `DEFERRED` | n n n n n | No | F15; - |
| IND-16 | Franchise | Wholesale | Royalties and rules for franchise shops | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Missing | Search franchis: none. | Defer | P3 | MULTI | `DEFERRED` | n n n n n | No | F16; - |
| IND-17 | Consignment stock | Wholesale | Goods stay the supplier's until sold | – | Missing | "Consignment" is only the transporter's note. | Defer | P3 | – | `DEFERRED` | n n n n n | No | F17; logistics.routes.ts |
| IND-18 | Size and colour, exchange | Apparel | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F18; t:p1-industries, t:p1-trade-workflows |
| IND-19 | Alterations and tailoring | Apparel | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | F19; api/retail/retail.routes.ts; web/modules/ops/AlterationsPage.tsx; t:operations:236, t:job-advances |
| IND-20 | Season and collection for apparel | Apparel | Clothes age with the season | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Missing | The fields belong to footwear. | Improve | P2 | IND-05 | `IMPROVEMENT_NEEDED` | n n n n n | No | F20; shared/industry/details.ts:14 |
| IND-21 | Markdown and clearance planning | Apparel, footwear | Which stock needs a lower price now? | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Missing | Only offers and dated offer prices. Search markdown, clearance: none. | Build | P2 | IND-05 | `IMPROVEMENT_NEEDED` | n n n n n | No | F21; - |
| IND-22 | Job work (outside tailoring, dyeing) | Apparel | Cloth goes out and comes back as garments | [D3](https://www.logicerp.com/distribution/readymade-garments-distribution-software) | Missing | Search job work: none. | Defer | P2 | IND-32 | `DEFERRED` | n n n n n | No | F22; - |
| IND-23 | Gift cards | Retail | Gifts for festivals | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Missing | Search gift card, gift voucher: none. Coupons only in the online store. | Build | P2 | CRM-12 | `IMPROVEMENT_NEEDED` | n n n n n | No | F23; - |
| IND-24 | Supermarket | Supermarket | Scales with other barcode forms | [R4](https://www.logicerp.com/retail/fmcg/hypermarkets-retail-software) | Partial | Weighed items, departments, busy hours, expiry, offers. Limits: C7 and C6. | Improve | P2 | ITM-07 | `IMPROVEMENT_NEEDED` | y y y y y | On live | F24; shared/industry/index.ts:61; t:p1-industries:216; e2e:p2-supermarket |
| IND-25 | Electronics | Electronics | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F25; api/electronics; t:p1-trade-workflows:120-152 |
| IND-26 | Pharmacy | Pharmacy | A pharmacist must show the prescription register | [R5](https://www.logicerp.com/retail/pharma-and-healthcare/pharmacy-retail-software) | Partial | Prescription needed for scheduled drugs at the counter. The prescription register and the substitutes route have no web screen; no substitutes test; no prepared setup. | Improve | P1 | legal check | `IMPROVEMENT_NEEDED` | y y y n y | Trade without own setup | F26; retail.routes.ts:219,237; web PosPage.tsx:680; t:operations:70 |
| IND-27 | Restaurant | All | Restaurants; strong special competitors | [R11](https://www.logicerp.com/retail/food-and-beverage-retail-software) | Partial | Floor, tables, KOT, kitchen screen, split bill, reservations, recipes, food cost | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F27; t:operations, t:recipe-wastage |
| IND-28 | Hotel | All | Hotels; keep closed | – | Partial | Room chart, bookings, folio, night audit, housekeeping | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F28; t:hotel (9) |
| IND-29 | Clinic | All | Clinics; patient data, keep closed | – | Partial | Patients, queue, consultation, record, bill. No laboratory or in-patients | Defer | P3 | legal check | `DEFERRED` | y y y n y | Trade without own setup | F29; t:healthcare (3) |
| IND-30 | Salon | All | Salon staff need the calendar on the phone | [R12](https://www.logicerp.com/retail/wellnessandsalon) | Partial | Calendar, packages, memberships, commission | Improve | P2 | CRM-14 | `IMPROVEMENT_NEEDED` | y y y n y | Trade without own setup | F30; t:salon (3) |
| IND-31 | Automobile workshop | All | Workshops | [R15](https://www.logicerp.com/erp/auto-parts-erp-software) | Partial | Vehicles, job board, estimate, parts, reminders. No dealership | Defer | P2 | – | `DEFERRED` | y y y n y | Trade without own setup | F31; t:automobile (3) |
| IND-32 | Manufacturing | All | Factories need planning; never without demand | [M10](https://www.logicerp.com/industries/manufacturing) | Partial | BOM, work order, issue, output, rejects. No MRP planning, capacity or quality plan | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F32; t:operations:181 (1) |
| IND-33 | Construction | All | Construction; far from our customers | – | Partial | Site stock, contractors, RA bills, retention, labour, daily report | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F33; t:pack-gaps, t:projects |
| IND-34 | Logistics | All | Transport firms; keep closed | – | Partial | Lorry receipts, trips, fleet, billing | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F34; t:logistics (7) |
| IND-35 | Education | All | Schools; keep closed | – | Partial | Courses, batches, attendance, fees. No exams or timetable | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F35; t:education (3), t:pack-gaps |
| IND-36 | Real estate | All | Real estate; keep closed | – | Partial | Units, leads, bookings, demands, commission | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F36; t:realestate (3), t:pack-gaps |
| IND-37 | Services | All | Repair counters beside a shop | [R14](https://www.logicerp.com/retail/electrical-and-electronics/mobile-phone-and-accessories-retail-software) | Partial | Job cards, appointments, commission | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y n y | Trade without own setup | F37; t:operations, t:job-advances (5) |
| IND-38 | Agriculture | All | Farms; keep closed | – | Partial | Plots, crop cycles, harvest, farmer buying, profit per crop | Defer | P3 | – | `DEFERRED` | y y y n y | Trade without own setup | F38; t:projects, t:pack-gaps |
| IND-39 | E-commerce (own online shop) | All | Shoppers cannot pay online | [X13](https://www.logicerp.com/solutions/omnichannel-retail) | Partial | Storefront, listings, coupons, order steps. No marketplace link (Amazon, Flipkart, Shopify) was found in its routes | Improve | P2 | INT-03 | `IMPROVEMENT_NEEDED` | y y y n y | Trade without own setup | F39; t:ecommerce (7), t:ecommerce-holds |
| IND-40 | Factory: parts lists of several levels, material planning | Manufacturing | What must I buy to deliver the order? | [M10](https://www.logicerp.com/industries/manufacturing) | Missing | One level only; no planning over open orders | Defer | P3 | own stage 5 | `DEFERRED` | n n n n n | No | Added 31 December; manufacturing.prisma (Bom, BomComponent) |
| IND-41 | Factory: capacity and scheduling | Manufacturing | When will it be ready? | [M10](https://www.logicerp.com/industries/manufacturing) | Missing | A work centre is a word on an order; no calendar or load | Defer | P3 | IND-40 | `DEFERRED` | n n n n n | No | Added 31 December; manufacturing.prisma (BomOperation) |
| IND-42 | Factory: tracing from raw batch to finished batch | Food, pharmacy | Which customers got the bad batch? | [M6](https://www.logicerp.com/manufacturing/food-and-beverages-manufacturing-software) | Missing | Work orders do not link raw and finished batches | Defer | P3 | IND-32 | `DEFERRED` | n n n n n | No | Added 31 December; manufacturing.prisma (WorkOrderMaterial) |

### POS · Selling and billing

**Customer problem of the module:** Bill fast, with lawful tax, and settle money correctly.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| POS-01 | Item search and lookup | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F1; W/sell/pos/PosPage.tsx; T supermarket e2e tests/e2e/p2-supermarket.spec.ts:21, tests/e2e/daily-operations.spec.ts:8 |
| POS-02 | Barcode: hand scanner (keyboard type) | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F2; W/sell/pos/PosPage.tsx; P/billing/index.ts:192; packages/shared/test/billing.test.ts:60 |
| POS-03 | Barcode: camera | All | Scan with the computer's camera | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | Phone app has it (expo-camera). Web counter has none (searched BarcodeDetector, getUserMedia) | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? y n | On live | F3; M/ui/Scanner.tsx |
| POS-04 | Cart | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F4; W/sell/pos/draft.ts:55-123; apps/web/test/counter.test.tsx:76-133; apps/mobile/test/sale.test.ts (SALE-003 to 010) |
| POS-05 | Customer choice at the counter | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F5; W/sell/pos/PosPage.tsx; apps/api/prisma/schema/crm.prisma:83; T/billing.test.ts:134 (newCustomer) |
| POS-06 | Line and bill discounts | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | F6; P/billing/index.ts:70-137; packages/shared/test/billing.test.ts:26,42 |
| POS-07 | Discount approval | All | The customer waits while the owner is called for a discount | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | A limit is enforced on the server (default 10 percent, right pos.discount.approve) … | Improve | P1 | DOC-03 | `IMPROVEMENT_NEEDED` | y y ? y y | On live | F7; S/sales/sales.service.ts:208-212; T/billing.test.ts:68; T/p2-offers.test.ts:114 |
| POS-08 | CGST/SGST/IGST, price with or without tax | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | F8; P/billing/index.ts:70-137; apps/api/src/lib/gst.ts; packages/shared/test/billing.test.ts:5-26; T/billing.test.ts:90 … |
| POS-09 | Cess | All | Cess per piece concerns few goods | – | Partial | Percentage cess only; no cess per unit (cessRate only) | Defer | P3 | – | `DEFERRED` | y y ? y y | On live | F9; P/billing/index.ts:70-137; T/gst-registration.test.ts:19-35 |
| POS-10 | GST rate choices | All | A quick way to put many items on a new rate | – | Partial | Rates are now 0, 0.25, 3, 5, 18 and 40 percent, and one that follows the price of shoes and clothes. Still open: a rate change from a date, and many items at once | Improve | P1 | ORG-08 | `IMPROVEMENT_NEEDED` | y y y y n | On live | F10; request 20 `a9fd718`; `packages/shared/src/billing/gst.ts` |
| POS-11 | Composition scheme / bill of supply | All | Small shops under the composition scheme may not charge GST | – | Built, not released | Bill of supply with the words of the law, GST paid is cost, no sale or transfer to another state, one PAN. The shop still owes tax on its turnover (CMP-08): not worked out. Open: credit on stock at a change. [Checked against the law](../compliance/BILL_OF_SUPPLY_CHECKLIST.md). [Report](../qa/MODULE_ACCEPTANCE_REPORTS/04-gst-2-schemes.md) | Improve | P1 | – | `IMPLEMENTED` | y y y y y | No | api/lib/gst.ts; T/gst-scheme.test.ts |
| POS-12 | Payment methods | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F12; W/sell/pos/PosPage.tsx:22-27; S/sales/sales.service.ts:221-234; T/billing.test.ts |
| POS-13 | Split payment | All | Part cash, part UPI on the phone | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | Web and API (up to 10). Phone takes one method per bill | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y y n n | On live | F13; W/sell/pos/PosPage.tsx:661; M/app/pos/checkout.tsx:24 |
| POS-14 | Paying with store credit or loyalty points | All | Points and credit are earned and cannot be spent | [X7](https://www.logicerp.com/modules/crm-loyalty-management-software) | Partial | API supports and tests it, but no web or phone screen offers it. The counter shows 4 methods only. Points and store credit pile up with no way to spend them … | Build | P0 | – | `IMPROVEMENT_NEEDED` | y y y n y | On live | F14; S/sales/sales.service.ts:266-283; W/sell/pos/PosPage.tsx:22-27,545; M/app/pos/checkout.tsx:24 … |
| POS-15 | Credit sales | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | F15; S/sales/sales.service.ts:237-258; T/billing.test.ts:105; T/database.test.ts:177 |
| POS-16 | Invoice numbers | All | The GST portal refuses longer numbers | – | Complete | Fixed for new businesses: at most 16 characters. Existing ones see a warning and choose; nobody is renumbered | Correct | P0 | – | `RELEASE_APPROVED` | y y ? y y | On live | F16; request 20 `a9fd718`; numbering tests |
| POS-17 | Receipt printing: A4, A5, 80 mm, 58 mm | All | A print window at each bill slows the queue | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | Browser print works, template version is frozen per bill. Direct thermal printing is not finished: the web only downloads a .bin file for a "print connector" that does no … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y y y y | On live | F17; W/sell/print/PrintSalePage.tsx:57-65; S/printing/printing.routes.ts:246-289; docs/user-guide/02-billing-counter.md:202 … |
| POS-18 | Print designer | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | F18; W/sell/print/PrintDesignerPage.tsx; S/printing/printing.routes.ts:39-48,142-206; T/print-designer.test.ts:7 |
| POS-19 | Cashier shift, cash opening and closing | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | F19; S/sales/cash-drawer.ts:196-240; S/sales/sales.routes.ts:212-285; T/p1-cash-drawer.test.ts; T/billing.test.ts:173 … |
| POS-20 | Cash difference and manual cash in/out in the books | All | Cash missing in the drawer never reaches the books | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | Neither closing a shift nor POST /registers/:id/cash writes a journal. Cash short or over never reaches account 1000 … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y n | On live | F20; S/sales/cash-drawer.ts:196-217; S/sales/sales.routes.ts:250-264 (no postJournal in either) |
| POS-21 | Returns and refunds | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | F21; S/sales/sales.service.ts:431-597; T/p0-money.test.ts:117-168,391,496; T/numbering.test.ts:82; T/p0-decisions.test.ts:47 |
| POS-22 | Exchange | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F22; S/sales/sales.service.ts:622-668; W/sell/ExchangeDialog.tsx; T/p1-trade-workflows.test.ts:27-109 … |
| POS-23 | Void a bill | All | A cancelled bill left its delivery note open | – | Complete | Fixed: a load that has not left is cancelled with the bill; after dispatch the bill stays | Correct | P0 | – | `RELEASE_APPROVED` | y y ? y y | On live | F23; request 24 `f085e5e`; p13-bill-and-challan.spec.ts |
| POS-24 | Daily reconciliation by payment method | All | Did all UPI money arrive? | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | Shift totals by method and a payments report. No matching of UPI or card receipts to a settlement file, other than general bank reconciliation | Improve | P2 | POS-34 | `IMPROVEMENT_NEEDED` | y y ? y n | On live | F24; S/sales/cash-drawer.ts:150; S/reports/reports.routes.ts:218-225 |
| POS-25 | Hold bill | All | A bill put aside at one till is needed at another | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | Web only, in the browser of that computer: not on the server, not on another till. Phone keeps one draft | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y n y | On live | F25; W/sell/pos/draft.ts:98-104; apps/web/test/counter.test.tsx:83; apps/mobile/test/cart-draft.test.ts |
| POS-26 | Offline billing | All | No internet, no bill | [X13](https://www.logicerp.com/solutions/omnichannel-retail) | Missing | Both apps refuse when offline; by design nothing is queued | Defer | P2 | own design | `DEFERRED` | n n n n n | No | F26; apps/web/src/lib/api.ts:112; M/api/client.ts:98; apps/mobile/test/sale.test.ts:101 |
| POS-27 | Offers: multi-buy, buy X get Y, combo, percent, amount, on the bill, dates, days, hours, branch, customer tier | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | F27; P/billing/offers.ts; S/sales/promotions.routes.ts:105-159; packages/shared/test/offers.test.ts (about 25 tests) … |
| POS-28 | Quantity slab prices | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | In no live plan | F28; S/sales/pricing.service.ts:124; T/pack-advanced-wholesale.test.ts:33-54 |
| POS-29 | Salesperson on a bill, commission | All | Who sold this? | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Partial | The API stores staffId per line, but the counter has no choice of salesperson, and there is no commission or target for retail or wholesale … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | F29; S/sales/sales.routes.ts:36; S/sales/sales.service.ts:297; S/salon/salon.routes.ts; T/salon.test.ts:58 |
| POS-30 | Quotations | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | F30; S/sales/quotations.routes.ts; W/sell/QuotationsPage.tsx; T/quotations.test.ts; T/p0-money.test.ts:348 |
| POS-31 | Quotation to sales order | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | In no live plan | F31; S/sales/quotations.routes.ts:338; T/pack-advanced-wholesale.test.ts:165 |
| POS-32 | Sales orders with reserved stock, part delivery, back orders | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | In no live plan | F32; S/sales/orders.service.ts; W/sell/SalesOrdersPage.tsx; T/pack-wholesale.test.ts:41-106 … |
| POS-33 | Delivery challan and dispatch | All | Goods leave before the bill is written | [X3](https://www.logicerp.com/modules/order-management-software) | Partial | Part loads, vehicle, LR, proof of delivery. Gaps: only against an existing bill (no challan before the bill, no job-work or approval challan) … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y y n y | On live | F33; S/sales/dispatch.routes.ts:1-5,112-155,195-220; W/sell/DispatchPage.tsx; T/dispatch.test.ts:26,74 |
| POS-34 | UPI QR | All | The amount is typed again in the UPI app | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | A upi://pay QR is printed on the bill. No QR on the counter screen for the open amount found, and no payment confirmation | Improve | P2 | provider | `IMPROVEMENT_NEEDED` | y y y n n | On live | F34; W/sell/print/InvoiceDocument.tsx:79; S/printing/escpos.ts:97 |
| POS-35 | Card machine / payment terminal | All | Card amounts are typed twice | [X1](https://www.logicerp.com/modules/retail-pos-software) | Missing | Searched pine labs, paytm, phonepe, edc, terminal | Build | P2 | provider | `IMPROVEMENT_NEEDED` | n n n n n | No | F35; - |
| POS-36 | Bill by WhatsApp, SMS or email | All | Customers want the bill on WhatsApp | [X1](https://www.logicerp.com/modules/retail-pos-software) | Partial | Phone shares a PDF through the phone's own share sheet. The server never sends a bill to a customer: messages go to users of the business only. SMS is planned | Improve | P1 | provider, consent | `IMPROVEMENT_NEEDED` | y y ? y n | On live | F36; M/features/sales/share.ts:56-63; S/customization/notify.service.ts:37-46; P/entitlements/index.ts:59 |
| POS-37 | Customer display | All | The customer wants to see the amounts | [X1](https://www.logicerp.com/modules/retail-pos-software) | Missing | Searched customer display, second screen | Defer | P3 | – | `DEFERRED` | n n n n n | No | F37; - |
| POS-38 | Kiosk / self checkout | All | Not needed by small shops | [R1](https://www.logicerp.com/retail/apparel-retail-software) | Missing | Searched kiosk, self checkout | Reject | P3 | – | `REJECTED` | n n n n n | No | F38; - |
| POS-39 | MRP ceiling | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | F39; S/sales/pricing.service.ts:107; T/p2-mrp.test.ts; tests/e2e/p2-supermarket.spec.ts:96 |
| POS-40 | Pick lists and packing | Wholesale | The godown needs a list to collect the order | [X10](https://www.logicerp.com/modules/warehouse-management-software) | Missing | Dispatch exists; no list for collecting and packing | Build | P2 | IND-08 | `IMPROVEMENT_NEEDED` | n n n n n | No | Added 31 December; search pick list, packing slip: none |
| POS-41 | Taking old goods in payment | Electronics | Customers bring the old phone | [R14](https://www.logicerp.com/retail/electrical-and-electronics/mobile-phone-and-accessories-retail-software) | Missing | None | Defer | P3 | – | `DEFERRED` | n n n n n | No | Added 31 December; search trade-in: none |
| POS-42 | Sets sold as one item | Electronics, gifts | Phone with case as one code | [R6](https://www.logicerp.com/retail/electrical-and-electronics-retail-software) | Missing | Combo offers exist; no item that takes its parts from stock | Defer | P2 | – | `DEFERRED` | n n n n n | No | Added 31 December; search bundle, kit: none |

### ACC · Accounts and GST

**Customer problem of the module:** Books the accountant accepts, and returns filed without typing again.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ACC-01 | Chart of accounts | All | Groups of accounts as the accountant knows them | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | About 50 default accounts, add and rename. No parent groups, no archive route, no opening balance field | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? y n | On live | G1; S/accounting/ledger.service.ts:8-57; S/accounting/accounting.routes.ts:39-65 |
| ACC-02 | Manual journals | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G2; S/accounting/accounting.routes.ts:111-148; T/books.test.ts; T/database.test.ts:215 |
| ACC-03 | Double entry enforced | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G3; S/accounting/ledger.service.ts:116-118; apps/api/prisma/constraints/accounting.sql:28-30; T/database.test.ts:112 |
| ACC-04 | Automatic posting: sale, cost, return, exchange, receipt, purchase, purchase return, supplier payment, stock adjustment, expense, payroll, assets | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G4; posting keys at S/sales/sales.service.ts:382,395,586,593,789; S/purchasing/purchase.service.ts:218,229,301,411 … |
| ACC-05 | Opening balances of customers and suppliers | All | A shop cannot bring what its customers owe | – | Built, not released | Old bills, advances and other balances with check, comparison and undo. Open: files of three real programs, one real shop | Build | P0 | ITM-10 | `IMPLEMENTED` | y y y y y | No | G5; branch module/data-migration; S/opening/; t:opening-bills, opening-import, opening-random, opening-finish; e2e:p15-moving-in; [report](../qa/MODULE_ACCEPTANCE_REPORTS/01-data-migration.md) |
| ACC-06 | Receivables and receipts | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | G6; S/sales/sales.service.ts:753-829; T/p0-money.test.ts:215,361-391; T/p0-decisions.test.ts:203 |
| ACC-07 | Receivables ageing | All | Dues are counted from the bill, not from the due date | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | 0-30/31-60/61-90/90+ by bill date, not by due date. Bills have no due date. Ageing by credit days exists only in the report dealer-dues | Improve | P1 | CRM-05 | `IMPROVEMENT_NEEDED` | y y ? y y | In no live plan | G7; S/reports/reports.routes.ts:177-194; S/reports/wholesale-reports.ts:36-50; T/p4-customer-branches.test.ts:89 |
| ACC-08 | Payables and supplier payments | All | Money paid in advance is not used for the next bill | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | Pays oldest first, once. Gap: money paid above the open bills, and a debit note on a bill already paid, are never applied to the next bill … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | G8; S/purchasing/purchase.service.ts:309-313,396-405 (no advance logic in createReceipt, 80-233) … |
| ACC-09 | Payables ageing report | All | Whom must I pay this week? | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Missing | Due date is stored; the dashboard shows only total and overdue. Searched ageing, payables in reports | Build | P1 | ACC-08 | `IMPROVEMENT_NEEDED` | n n n n n | No | G9; S/purchasing/purchase.service.ts:210; S/reports/reports.routes.ts:36-62 |
| ACC-10 | Bank reconciliation | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | On live | G10; S/accounting/books.routes.ts:196-376; W/money/BooksPages.tsx; T/books.test.ts:109; T/p0-money.test.ts:443 |
| ACC-11 | Expenses | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | G11; S/accounting/accounting.routes.ts:178-228; T/p1-cash-drawer.test.ts:123-145; T/p0-decisions.test.ts:102 |
| ACC-12 | Profit and loss | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | G12; S/accounting/statements.ts:63; T/p0-starter-accounts.test.ts:81 |
| ACC-13 | Balance sheet | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G13; S/accounting/statements.ts:78; T/books.test.ts:41-70 |
| ACC-14 | Trial balance | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G14; S/accounting/statements.ts:48; T/billing.test.ts:9 |
| ACC-15 | Cash flow | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G15; S/accounting/statements.ts:96-118; T/p0-starter-accounts.test.ts:90 |
| ACC-16 | Period lock | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G16; S/accounting/ledger.service.ts:157-163; S/accounting/books.routes.ts:83; T/books.test.ts:93 |
| ACC-17 | Year close and reopen | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G17; S/accounting/books.routes.ts:100-169; T/books.test.ts:41 |
| ACC-18 | Accounts by branch | All | Branch profit leaves out salaries | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | Every statement can be filtered by branch, but payroll is posted without a branch, so branch profit leaves out salaries | Improve | P1 | HRM-06 | `IMPROVEMENT_NEEDED` | y y ? n n | On live | G18; S/accounting/statements.ts:49-160; S/payroll/payroll.routes.ts:162-169 (no branchId) |
| ACC-19 | Cost centres | All | Larger firms split costs by department | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Missing | Searched cost centre, cost_center. Projects have their own costing, a separate module | Defer | P3 | – | `DEFERRED` | n n n n n | No | G19; - |
| ACC-20 | Fixed assets | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G20; S/accounting/books.routes.ts:388-587; T/books.test.ts:26,164 |
| ACC-21 | TDS | All | TDS on supplier bills | – | Partial | A typed monthly amount for each employee, contractor TDS (194C) in construction, commission in real estate. Nothing on ordinary supplier bills | Improve | P2 | accountant | `IMPROVEMENT_NEEDED` | y y ? n y | On live | G21; P/payroll/index.ts; S/construction/construction.routes.ts:662; T/pack-gaps.test.ts:36,54 |
| ACC-22 | TCS | All | TCS concerns few shops | – | Missing | Searched tcs | Defer | P3 | accountant | `DEFERRED` | n n n n n | No | G22; - |
| ACC-23 | GST summary | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | G23; S/accounting/statements.ts:127-162; T/p0-money.test.ts:334; T/p0-decisions.test.ts:102 |
| ACC-24 | GSTR-1 export | All | The accountant types every bill again for GSTR-1 | [R5](https://www.logicerp.com/retail/pharma-and-healthcare/pharmacy-retail-software) | Partial | Only the rate summary "GSTR-1 style" and a sales register with GSTIN. No table per invoice in portal form (B2B, B2CL, CDNR, documents issued), no JSON … | Build | P1 | accountant | `IMPROVEMENT_NEEDED` | y y ? n n | On live | G24; S/accounting/statements.ts:127-162,180-228; S/reports/reports.routes.ts:83 |
| ACC-25 | GSTR-3B export | All | The monthly 3B figures | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | The figures for net tax can be read from the summary; no 3B tables, no set-off between IGST, CGST and SGST | Improve | P1 | ACC-24 | `IMPROVEMENT_NEEDED` | y y ? n n | On live | G25; same |
| ACC-26 | GSTR-2B matching | All | Claimed credit that the supplier never reported | [D2](https://www.logicerp.com/industries/distribution/pharma-distribution-software) | Missing | Searched gstr, 2b. [Credit in states: D8](../compliance/GST_PRODUCT_DECISION_MATRIX.md) | Build | P2 | ACC-24 | `IMPROVEMENT_NEEDED` | n n n n n | No | G26; - |
| ACC-27 | E-invoice (IRN, signed QR) | All | Needed above 5 crore turnover | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Missing | Searched e-invoice, einvoice, irn | Build | P1 | provider, paid | `IMPROVEMENT_NEEDED` | n n n n n | No | G27; - |
| ACC-28 | E-way bill | All | Goods above the limit need an e-way bill | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Partial | The number is typed by hand (12 digits) or a reason is given; above a limit (default 50,000 rupees) dispatch is stopped without one. Not generated, no JSON | Build | P1 | provider, paid | `IMPROVEMENT_NEEDED` | y y ? n y | On live | G28; S/sales/dispatch.routes.ts:108; apps/api/src/lib/context.ts:44; T/dispatch.test.ts:26 |
| ACC-29 | HSN summary | All | The portal asks for the unit in the HSN summary | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Untested | By HSN and rate, credit notes taken off. No unit code (UQC), and no test names it | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n n | On live | G29; S/accounting/statements.ts:142-149 |
| ACC-30 | Tally export | All | The accountant works in Tally | – | Missing | Searched tally. CSV only | Build | P1 | – | `IMPROVEMENT_NEEDED` | n n n n n | No | G30; - |
| ACC-31 | Input GST from suppliers without a GSTIN | All | Credit was booked that the law does not give | – | Broken | Supplier without a GSTIN: fixed and live (request 20). Shop without a GSTIN: corrected and live (request 21); not tried there | Correct | P0 | – | `VERIFIED_IN_TEST` | y y y y y | Half | G31; request 21 `4c398ba`; shop-without-gstin.test.ts, p12-shop-without-gstin.spec.ts |
| ACC-32 | Budgets and profit centres | All | Plan against result | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Missing | Budgets only inside projects and construction | Defer | P3 | ACC-19 | `DEFERRED` | n n n n n | No | Added 31 December; search budget: projects, construction |
| ACC-33 | GST rules with dates | All | A change of law must not touch old bills | – | Built, not released | Rules in a table with dates and approval; GSTIN with history, and kept on each bill. Open: many items at once (POS-10). [Report](../qa/MODULE_ACCEPTANCE_REPORTS/03-gst-1-rules-with-dates.md) | Improve | P1 | – | `IMPLEMENTED` | y y y y y | No | shared/billing/gst-rules.ts; api/core/gst-registration.ts; T/gst-rules.test.ts |
| ACC-34 | Reverse charge on purchases and expenses | All | A shop with an unregistered landlord owes 18% on the rent | – | Missing | Only a setting for freight sales. [D6](../compliance/GST_PRODUCT_DECISION_MATRIX.md) | Build | P1 | ACC-33, ACC-26 | `IMPROVEMENT_NEEDED` | n n n n n | No | Research of 31 December; api/lib/gst.ts |
| ACC-35 | Trades at a rate without credit | All | Restaurants, hotels and beauty services at 5% may take no credit | – | Built, not released | GST paid is cost; a purchase can say that its goods are sold on as they are. Open: sharing of common costs. [Report](../qa/MODULE_ACCEPTANCE_REPORTS/04-gst-2-schemes.md) | Improve | P1 | ACC-33 | `IMPLEMENTED` | y y y y y | No | api/lib/gst.ts; T/gst-scheme.test.ts |
| ACC-36 | GST on advances for services | All | GST is due when the money comes | – | Missing | Advances carry no GST. [D12](../compliance/GST_PRODUCT_DECISION_MATRIX.md) | Build | P1 | ACC-33 | `IMPROVEMENT_NEEDED` | n n n n n | No | Research of 31 December; api/sales/advances.service.ts |
| ACC-37 | Discount after the sale | All | A credit note without returned goods | – | Missing | Allowed more easily since 1 November 2026. [D4](../compliance/GST_PRODUCT_DECISION_MATRIX.md) | Build | P2 | ACC-33 | `IMPROVEMENT_NEEDED` | n n n n n | No | Research of 31 December |
| ACC-38 | 5% for beauty and wellness services | Salons | The law allows no 18% here since 22 September 2025 | – | Built, not released | Rule with its first day, waits for a super admin. Afterwards new services of SAC group 99972 start at 5%, and the page lists old ones. Nothing changes by itself. [Report](../qa/MODULE_ACCEPTANCE_REPORTS/05-gst-2b-beauty-services.md) | Correct | P0 | ACC-33, ACC-35 | `IMPLEMENTED` | y y y y y | No | Owner's review of 1 January; T/gst-rules.test.ts |

### CRM · Customers

**Customer problem of the module:** Know who owes money, and bring customers back.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CRM-01 | Customer profile | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | On live | H1; S/crm/crm.routes.ts:21-109; W/sell/CustomersPage.tsx; T/p4-customer-branches.test.ts |
| CRM-02 | Groups and classes | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y y y | In no live plan | H2; S/crm/dealers.routes.ts:20-57; T/pack-advanced-wholesale.test.ts:33,216; tests/e2e/p8-wholesale.spec.ts:15 |
| CRM-03 | History and statement | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | H3; S/crm/crm.routes.ts:40-86; T/p4-customer-branches.test.ts:33-73 |
| CRM-04 | Credit limit | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | H4; S/sales/sales.service.ts:237-258; S/sales/orders.service.ts:40-46,128-134; T/database.test.ts:177 … |
| CRM-05 | Credit days | All | Customers pay late and nobody is told | [D4](https://www.logicerp.com/distribution/apparel-and-footwear-distribution-software) | Partial | Stored and shown; used only in dealer-dues. No due date on the bill, no stop for overdue dues, no reminder | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? y n | In no live plan | H5; S/reports/wholesale-reports.ts:36-50; S/sales/orders.service.ts:40-46 returns days, nothing blocks on them |
| CRM-06 | Outstanding | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | H6; S/accounting/ledger.service.ts:148-153; T/p0-money.test.ts:118 |
| CRM-07 | Prices per customer | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | In no live plan | H7; S/sales/pricing.service.ts:58-138; S/crm/price-lists.routes.ts:24-85; T/pack-wholesale.test.ts:27 … |
| CRM-08 | Messages to customers | All | Reminders are typed by hand | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Missing | No email, SMS or WhatsApp from the business to its customers; the workshop module has a wa.me link typed by a person | Build | P1 | provider, consent | `IMPROVEMENT_NEEDED` | n n n n n | No | H8; S/customization/notify.service.ts:37-46; W/workshop/shared.tsx:62 |
| CRM-09 | Loyalty points | All | Points without end, value or use | [X7](https://www.logicerp.com/modules/crm-loyalty-management-software) | Partial | Earned by one flat rate, taken back on return and void. Cannot be spent from any screen (F14). No expiry, no tiers, no liability in the books | Improve | P1 | POS-14 | `IMPROVEMENT_NEEDED` | y y y y y | On live | H9; S/sales/sales.service.ts:276-283,337-338; apps/web/src/app/pages/settings-billing.tsx:90-91; T/p0-money.test.ts:409 |
| CRM-10 | Rewards catalogue | All | Gifts for points | [X7](https://www.logicerp.com/modules/crm-loyalty-management-software) | Missing | Searched reward | Defer | P3 | CRM-09 | `DEFERRED` | n n n n n | No | H10; - |
| CRM-11 | Coupons | All | Coupons work online only | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Partial | Only for the online shop; not at the counter | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? n y | On live | H11; S/ecommerce/ecommerce.routes.ts:181-199; T/ecommerce.test.ts:202; T/ecommerce-holds.test.ts:81 |
| CRM-12 | Gift vouchers and gift cards | All | Vouchers for festivals | [X7](https://www.logicerp.com/modules/crm-loyalty-management-software) | Missing | Searched gift, voucher | Build | P2 | accountant | `IMPROVEMENT_NEEDED` | n n n n n | No | H12; - |
| CRM-13 | Store credit | All | Credit from a return cannot be spent | [X7](https://www.logicerp.com/modules/crm-loyalty-management-software) | Partial | Given on return and kept safe to one customer; spending needs a screen (F14) | Improve | P0 | POS-14 | `IMPROVEMENT_NEEDED` | y y ? y y | On live | H13; S/sales/sales.service.ts:266-275; T/p0-money.test.ts:147,174 |
| CRM-14 | Memberships and packages | All | Memberships outside salons | [R12](https://www.logicerp.com/retail/wellnessandsalon) | Partial | Only in the salon module | Defer | P2 | IND-30 | `DEFERRED` | y y ? n y | On live | H14; S/salon/salon.routes.ts; T/salon.test.ts:58 |
| CRM-15 | Segments | All | Who has not come for three months? | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Missing | Searched segment, rfm. Only a free-text group | Defer | P2 | CRM-08 | `DEFERRED` | n n n n n | No | H15; - |
| CRM-16 | Campaigns | All | A message to a group of customers | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Missing | Searched campaign | Defer | P2 | CRM-15 | `DEFERRED` | n n n n n | No | H16; - |
| CRM-17 | Feedback | All | Was the customer happy? | [X7](https://www.logicerp.com/modules/crm-loyalty-management-software) | Missing | Searched feedback: only generic custom forms, nothing for customer feedback | Defer | P3 | – | `DEFERRED` | n n n n n | No | H17; - |
| CRM-18 | Leads | All | Enquiries before a sale | – | Partial | Only in the real-estate module | Defer | P3 | – | `DEFERRED` | y y y n n | On live | H18; W/realestate/LeadsPage.tsx; S/realestate/realestate.routes.ts |
| CRM-19 | Portal for customers and dealers | Wholesale | Dealers want to see bills and dues themselves | [X3](https://www.logicerp.com/modules/order-management-software) | Missing | Planned only (portal.customer) | Defer | P2 | CRM-05 | `DEFERRED` | n n n n n | No | Added 31 December; entitlements/index.ts |
| CRM-20 | Birthday messages | Retail | A reason to come back | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Missing | No birthday on the customer | Defer | P3 | CRM-08 | `DEFERRED` | n n n n n | No | Added 31 December; search birthday: restaurant bookings only |

### HRM · Staff and payroll

**Customer problem of the module:** Attendance, leave and salary in the same books.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| HRM-01 | Employees | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | I1; S/hrm/hrm.routes.ts:92-197; T/once.test.ts:101 |
| HRM-02 | Attendance | All | Attendance is written by hand | [X8](https://www.logicerp.com/modules/payroll-management-software) | Partial | Marked by hand, with times and a month grid. No fingerprint device, no location, no own check-in found (searched biometric, geofence, latitude) | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y y y y | On live | I2; S/hrm/hrm.routes.ts:209-265; W/people/AttendancePage.tsx; T/operations.test.ts:270 |
| HRM-03 | Work shifts and rosters | All | Who works when? | [X8](https://www.logicerp.com/modules/payroll-management-software) | Missing | Searched roster, shift pattern | Defer | P3 | HRM-02 | `DEFERRED` | n n n n n | No | I3; - |
| HRM-04 | Overtime | All | Overtime is written down and never paid | [X8](https://www.logicerp.com/modules/payroll-management-software) | Partial | Minutes are saved but payroll never reads them | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? n n | On live | I4; S/hrm/hrm.routes.ts:245; S/payroll/payroll.routes.ts:90 (selects status and note only) … |
| HRM-05 | Leave and holidays | All | Yearly leave is counted by hand | [X8](https://www.logicerp.com/modules/payroll-management-software) | Partial | Request, approval, balance, attendance marks. No yearly credit or carry forward found (searched accrual, carry forward); all days in the range count | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? y y | On live | I5; S/hrm/hrm.routes.ts:135,267,272-357 (12 casual + 12 sick given once, when the employee is added) … |
| HRM-06 | Salary structure | All | Staff with different pay parts | [X8](https://www.logicerp.com/modules/payroll-management-software) | Partial | One structure for the whole business; only the monthly amount differs per person | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? n y | In no live plan | I6; S/payroll/payroll.routes.ts:43-64; packages/shared/test/payroll.test.ts:7,33 |
| HRM-07 | Payroll run, approval, payment | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | In no live plan | I7; S/payroll/payroll.routes.ts:78-199; T/operations.test.ts:270; T/p0-money.test.ts:473-485 |
| HRM-08 | Payslips | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y n y | In no live plan | I8; W/people/PayrollPage.tsx:203-259; T/hr-completeness.test.ts:96 |
| HRM-09 | PF, ESI, professional tax | All | Files for PF and ESI | [X8](https://www.logicerp.com/modules/payroll-management-software) | Partial | Calculated by settings and booked. One professional-tax table for all states. No ECR, ESI or other filing file | Improve | P2 | accountant | `IMPROVEMENT_NEEDED` | y y ? n y | In no live plan | I9; P/payroll/index.ts; packages/shared/test/payroll.test.ts:14-28 |
| HRM-10 | Income tax (TDS) on salary | All | Income tax of employees | [X8](https://www.logicerp.com/modules/payroll-management-software) | Partial | A typed amount per employee. No tax calculation, declarations, 24Q or Form 16 | Defer | P2 | accountant | `DEFERRED` | y y ? n n | In no live plan | I10; S/payroll/payroll.routes.ts:104,155 |
| HRM-11 | Salary advances | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | In no live plan | I11; S/payroll/payroll.routes.ts:208-225,171-179; T/hr-completeness.test.ts:236 |
| HRM-12 | Expense claims of staff | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | I12; S/hrm/reimbursements.routes.ts; T/hr-completeness.test.ts:50-162 |
| HRM-13 | Reviews | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | I13; S/hrm/reviews.routes.ts; T/hr-completeness.test.ts:178 |
| HRM-14 | Exit and full and final settlement | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? n y | On live | I14; S/hrm/exits.routes.ts; T/hr-completeness.test.ts:236,308 |
| HRM-15 | Bank file for salaries | All | Pay all salaries with one bank file | [X8](https://www.logicerp.com/modules/payroll-management-software) | Missing | Not seen in the payroll routes; payment only books a journal | Build | P2 | – | `IMPROVEMENT_NEEDED` | n n n n n | No | I15; S/payroll/payroll.routes.ts:185-199 |

### RPT · Reports

**Customer problem of the module:** Answers the owner can act on.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RPT-01 | Sales register | All | Long reports left bills out | – | Complete | Fixed: the whole period, page by page, totals from the database | Correct | P0 | – | `VERIFIED_IN_PRODUCTION` | y y y ? y | **Checked on live** | J1; request 26 `e4a357a`; p13-complete-reports.spec.ts; read on live 31 December |
| RPT-02 | Item sales with margin | All | Margin per item must be proven right | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Untested | Grouped in SQL, cost and margin only with the cost right. No test names the route item-sales | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | J2; reports.routes.ts:90-115 |
| RPT-03 | Collections, cashiers, category, brand, hour, offers | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | J3; reports.routes.ts, trade-reports.ts; tests operations, p1-cash-drawer, p1-industries, p2-offers, items-speed |
| RPT-04 | Purchase register | All | Purchases for the accountant must be proven right | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Untested | Built, no test names it | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | J4; request 26 did not change it |
| RPT-05 | Stock value, slow stock, reorder, expiry, batches, losses, age of stock | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | J5; stock-trade-reports.ts; tests items-speed, p2-packs, p4-large-catalogue, p1-industries, pack-dairy, pack-speed |
| RPT-06 | Finance statements | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | J6; apps/api/src/modules/accounting/statements.ts; tests books, p0-money … |
| RPT-07 | Customer dues and ageing | All | Which dues are late? | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Partial | Ages from the bill date, not the due date; all open bills are read into memory. Dealer dues use the agreed credit days (separate report, Professional) | Improve | P1 | ACC-07 | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | J7; reports.routes.ts:179-194; tests p4-customer-branches, pack-advanced-wholesale |
| RPT-08 | Supplier reports | All | What do I owe, and since when? | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Partial | "Suppliers compared" exists. No payables ageing report; the dashboard shows only total and overdue | Improve | P1 | ACC-09 | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | J8; reports.routes.ts:36-38; report list in ReportsPage.tsx; no "payables" report found |
| RPT-09 | Branch report | All | Which branch earns money? | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Partial | Sales, tax and expenses by branch. Branches without a sale are left out. No profit per branch in this report; statements can be limited to a branch | Improve | P2 | ACC-18 | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | J9; reports.routes.ts:196-213; statements.ts:33 |
| RPT-10 | Profitability | All | Profit by cashier, customer and branch | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Partial | By item, category, brand, dealer and whole business. The separate margins report shows only for trades that list it. No profit by branch … | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | J10; trade-reports.ts:19-30, wholesale-reports.ts; apps/mobile/src/features/reports.ts |
| RPT-11 | Dashboard and personal layout | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | J11; customization.routes.ts:343-366; test customization ("saves a personal dashboard limited to widgets the user may see") |
| RPT-12 | CSV export | All | The file showed another day than the bill | – | Complete | Fixed: the file shows the Indian day | Correct | P0 | – | `VERIFIED_IN_PRODUCTION` | y y ? ? y | **Checked on live** | J12; request 22 `cf6c978`; read on live 31 December, 0 of 7 days wrong (before: 3) |
| RPT-13 | Excel and PDF export of reports | All | Owners and accountants want Excel and PDF | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Missing | No xlsx or PDF library in any package.json. Bills can be printed; reports cannot be saved as Excel or PDF by the app | Build | P1 | – | `IMPROVEMENT_NEEDED` | n n n n n | No | J13; search xlsx |
| RPT-14 | Scheduled reports by mail | All | The owner wants the day by mail at night | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Missing | 12 schedules exist, none sends a report | Build | P1 | RPT-13 | `IMPROVEMENT_NEEDED` | n n n n n | No | J14; apps/api/src/modules/jobs/schedules.ts |
| RPT-15 | Custom report builder | All | Own reports | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Missing | analytics.advanced is planned; the server refuses it in a plan | Defer | P3 | – | `DEFERRED` | n n n n n | No | J15; packages/shared/src/entitlements/index.ts |
| RPT-16 | AI | All | Forecasts; more promise than need | – | Missing | ai.assistant, ai.ocr are planned. No AI service call found | Defer | P3 | – | `DEFERRED` | n n n n n | No | J16; search openai |

### DOC · Documents and workflows

**Customer problem of the module:** Papers, approvals, messages and background work.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| DOC-01 | Attachments on records | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | K1; documents.routes.ts, sniff.ts; test documents (4 cases), storage-security |
| DOC-02 | File access | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | K2; documents.routes.ts parentAccess, verifyLink, /files/:token; test "requires access to the parent record and never crosse … |
| DOC-03 | Approval workflows | All | Discounts, expenses and credit without a second look | – | Partial | Only purchase orders and leave can be held. Bills, discounts, expenses, credit and stock corrections cannot. 7 triggers in all … | Improve | P1 | USR-06 | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | K3; packages/shared/src/customization/index.ts:323-352 (blockable: true for 3 triggers); workflow.service.ts handlers … |
| DOC-04 | In-app notifications | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | K4; notify.service.ts:73-117; test customization ("notifies through the bell") |
| DOC-05 | Mail | All | A mail can be lost when the server stops | – | Partial | Works with Brevo or SMTP, for the business's own users only. All businesses share 300 mails a day; alerts may use two thirds, one business a sixth (50) … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | K5; render.yaml MAIL_DAILY_LIMIT; notify.service.ts:105,118-126; tests delivery, system-mail |
| DOC-06 | WhatsApp alerts | All | Alerts on WhatsApp for the owner | – | Partial | Meta Cloud adapter for own users is built and tested. render.yaml has no WhatsApp setting, so on live alerts should be "skipped: not configured" … | Defer | P2 | provider | `DEFERRED` | y y ? ? y | On live | K6; delivery.adapters.ts; test delivery; render.yaml |
| DOC-07 | Phone push | All | A closed app tells nothing | – | Missing | No expo-notifications; a closed app gets nothing | Build | P2 | new phone build | `IMPROVEMENT_NEEDED` | n n n n n | No | K7; apps/mobile/package.json |
| DOC-08 | SMS | All | SMS | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Missing | messages.sms is planned | Defer | P3 | provider | `DEFERRED` | n n n n n | No | K8; entitlements/index.ts |
| DOC-09 | Audit log | All | History as a file | – | Partial | Append-only by database rights, searchable. Each entry can hold the changes. No export route found | Improve | P2 | USR-09 | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | K9; core/admin.routes.ts:64-79; prisma/rls.sql; test tenancy ("keeps the audit trail append-only") |
| DOC-10 | Background jobs | All | Jobs sleep with the free server | – | Partial | 12 schedules with leases and retries. Without Redis they live in the one process, rest after 10 idle minutes and stop while Render sleeps | Improve | P1 | server decision | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | K10; lib/jobs/queue.ts, idle.ts; tests jobs, jobs-rest |
| DOC-11 | Background exports after a crash | All | A person could start no export any more | – | Complete | Fixed: an export whose server stopped ends with a reason and frees its place | Correct | P0 | – | `RELEASE_APPROVED` | y y ? ? y | On live | K11; request 25 `6a94d44`; p13-stuck-export.spec.ts |

### SAS · Subscription

**Customer problem of the module:** Plans, trial, payment and the separation of businesses.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SAS-01 | Plan catalogue | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | L1; platform/plans.ts, catalogue.routes.ts; test p5-entitlements |
| SAS-02 | Server enforcement | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | L2; tests p5-entitlements, rbac, p5-public-api |
| SAS-03 | Trial | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | L3; lib/subscription.ts; tests billing, system-mail, p5-entitlements |
| SAS-04 | Online payment | All | Nobody has paid with real money yet | – | Partial | Razorpay orders, signature, webhook, repeat checks, refunds and disputes are built with 40+ cases against a fake Razorpay. Not proven with real money … | Improve | P0 | owner: real payment | `IMPROVEMENT_NEEDED` | y y y ? n | On live | L4; razorpay.ts, online-payments.service.ts; apps/web/src/home/pricing/content.ts:24 … |
| SAS-05 | Renewal | All | Customers must pay by hand each month | – | Partial | Renewal invoice, 7 days grace, suspension and return are built. No automatic charge: no mandate or subscription call to Razorpay … | Defer | P2 | SAS-04 | `DEFERRED` | y y ? ? n | On live | L5; billing.service.ts; search mandate |
| SAS-06 | Upgrade, downgrade, credit, cancellation | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | L6; tests saas-billing, p5-payment-first, p5-entitlements |
| SAS-07 | Add-ons and paid modules | All | Extra modules cannot be bought | – | Partial | Engine complete. Industry packs cannot be bought: INDUSTRY_PACKS_READY = false | Defer | P3 | owner | `DEFERRED` | y y ? ? y | On live | L7; packages/shared/src/billing/plans.ts:6; test p5-entitlements |
| SAS-08 | Usage limits | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? n | On live | L8; core/limits.ts, documents/room.ts, public-api.routes.ts:88 |
| SAS-09 | Billing history | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | L9; test saas-billing ("numbers invoices gap-free", "keeps an issued invoice immutable") |
| SAS-10 | Tenant separation | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | L10; test tenancy (12 cases) |
| SAS-11 | Closing a business | All | Erasing a closed business is done by hand | – | Partial | Request and reminder are built; erasing is a script a person must run | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | L11; closure-watch.ts:9, scripts/purge-closed.ts; test account-deletion |

### INT · Links to other systems

**Customer problem of the module:** Avoid typing the same thing twice.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| INT-01 | Public API | All | Other programs cannot send orders | [X13](https://www.logicerp.com/solutions/omnichannel-retail) | Partial | 8 endpoints with keys, scopes and logs. Only POST /customers writes; no orders, bills or stock can be sent in. Professional only | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? ? y | In no live plan | M1; integrations/public-api.routes.ts; test p5-public-api |
| INT-02 | Webhooks | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y y ? y | In no live plan | M2; webhooks.service.ts, webhook-send.ts; test p5-public-api |
| INT-03 | Own online shop | All | Shoppers cannot pay online | [X13](https://www.logicerp.com/solutions/omnichannel-retail) | Partial | Shop, orders, stock holds, cash on delivery. No online payment by shoppers: the gateway is a stub | Improve | P2 | provider | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | M3; ecommerce/payment-gateway.ts:4,25-39; tests ecommerce, ecommerce-holds |
| INT-04 | Shopify, WooCommerce, Amazon, Flipkart | All | Stock in two shops, online and offline | [X13](https://www.logicerp.com/solutions/omnichannel-retail) | Missing | No connector | Defer | P2 | INT-01 | `DEFERRED` | n n n n n | No | M4; search of those names; only the storage library and comments match "Amazon" |
| INT-06 | Couriers | All | Parcel numbers are typed | [X6](https://www.logicerp.com/modules/logistics-management-software) | Missing | Courier name and number are typed in. No Shiprocket or Delhivery call; Delhivery is demo data | Defer | P3 | INT-04 | `DEFERRED` | n n n n n | No | M6; ecommerce.service.ts:340; scripts/seed/orgs/kanchi.ts:133 |
| INT-07 | Tally | All | See ACC-30 | – | Missing | No match for "tally" in api, web, phone, shared | Build | P1 | ACC-30 | `IMPROVEMENT_NEEDED` | n n n n n | No | M7; search |
| INT-08 | GST services (e-invoice, e-way bill, GSTR filing) | All | See ACC-24, ACC-27, ACC-28 | [X4](https://www.logicerp.com/modules/accounts-finance-management-software) | Missing | The dispatch page asks for an e-way bill number above a value; the number is typed in. No IRN, QR or portal link, no GSTR file | Build | P1 | ACC-24 | `IMPROVEMENT_NEEDED` | n n n n n | No | M8; sales/dispatch.routes.ts:108,187; search irn |
| INT-09 | WhatsApp to customers | All | See CRM-08 | [X9](https://www.logicerp.com/modules/promotion-campaign-management-software) | Missing | Only a wa.me link in the workshop | Build | P1 | CRM-08 | `IMPROVEMENT_NEEDED` | n n n n n | No | M9; apps/web/src/app/modules/workshop/shared.tsx:62 |
| INT-10 | Imports | All | Customers, suppliers and dues cannot be imported | [X2](https://www.logicerp.com/modules/inventory-management-software) | Partial | On the branch: customers, suppliers and old bills from CSV or by pasting, on the website only. Missing: price lists, Excel files as such | Improve | P0 | ACC-05 | `IMPLEMENTED` | y y y n y | Items and bank statements only | M10; catalog.routes.ts:380, books.routes.ts:215; branch module/data-migration: S/opening/party-import.ts; t:opening-import; [report](../qa/MODULE_ACCEPTANCE_REPORTS/01-data-migration.md) |

### APP · Phone app

**Customer problem of the module:** Work away from the desk.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| APP-01 | Billing, scan, return, exchange, cash shift | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | N1; app/pos/*, features/sales/*; tests sale, cart-draft, cash-shift, sides |
| APP-02 | Items, photos, sizes, packs | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | N2; app/products/*; tests items, supermarket |
| APP-03 | Receiving with bill photos, purchase orders | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | N3; features/receiving/*, features/orders/*; tests receiving, orders |
| APP-04 | Stock, transfers, corrections, quarantine | All | Counting with the phone | [X10](https://www.logicerp.com/modules/warehouse-management-software) | Partial | No stock count on the phone. A direct send of serial-numbered items is not possible; asking for them is | Improve | P1 | STK-07 | `IMPROVEMENT_NEEDED` | y y ? y y | On live | N4; app/stock/transfer-new.tsx:37,47; test stock |
| APP-05 | Sales orders, dealers, price lists | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | In no live plan | N5; features/wholesale.tsx, dealers.tsx; tests dealers, trade-packs |
| APP-06 | Approvals | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? y y | On live | N6; apps/mobile/src/app/(tabs)/approvals.tsx; test ui (opens and reads an approval) |
| APP-07 | Reports | All | Send a report from the phone | [X11](https://www.logicerp.com/modules/mis-reporting-management-software) | Partial | 35 reports on screen; no export from the phone found. The limit of 20,000 bills is gone | Improve | P2 | RPT-13 | `IMPROVEMENT_NEEDED` | y y ? y n | On live | N7; request 26 `e4a357a` |
| APP-08 | Staff: attendance, leave, claims | All | Payroll on the phone | – | Partial | No payroll, no adding staff | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? y n | On live | N8; app/attendance.tsx, leave, claims |
| APP-09 | Offline | All | See POS-26 | – | Partial | Drafts and one unanswered bill, receipt or order are kept and sent again safely. Without a network nothing can be sold: "You are offline … | Defer | P2 | POS-26 | `DEFERRED` | y y y y y | On live | N9; lib/outbox.ts, lib/kept.ts, api/client.ts (send); no service worker in apps/web; tests sale, cart-draft |
| APP-10 | Printing | All | Receipt printer from the phone | – | Partial | Plain A4 bill through the phone's print window and PDF sharing. No receipt printer and not the business's own print layout | Improve | P1 | POS-17 | `IMPROVEMENT_NEEDED` | y y ? y n | On live | N10; features/sales/share.ts:13-53 |
| APP-12 | Forced or suggested update | All | Old app versions keep running with a new server | – | Missing | No minimum version check and no over-the-air update | Build | P1 | store release | `IMPROVEMENT_NEEDED` | n n n n n | No | N12; search minVersion |

### TEC · Technical base

**Customer problem of the module:** Safe, fast and recoverable.

| ID | Capability | Industry | Customer problem | Ref | Today | Gap | Decision | Prio | Needs first | Status | S D W P T | Production | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TEC-01 | Schema | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | O1; apps/api/prisma/schema; tests database, tenancy |
| TEC-02 | Speed of queries | All | Lists and statements get slow after a year or two | – | Partial | Measured 31 December with 60,000 sizes and 40,000 bills: every screen under 0.7 s, but the batch list sends 10 MB and the stock age report 7 MB at once. About 750 indexes. Text search uses none, by choice. 649 findMany, 278 without take or an id list (heuristic; many are small tables). No row limit: purchase register … | Improve | P1 | – | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O2; lib/list.ts; reports.routes.ts:157,181; statements.ts:33-46 |
| TEC-03 | Money safety | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | O3; db/client.ts; tests once, p0-money, p4-integrity, numbering |
| TEC-04 | API versions | All | Old phone apps are not told to update | – | Partial | /api/v1 only; openapi.json 0.1.0 with 870 operations. Nothing tells an old phone app to update | Improve | P1 | APP-12 | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O4; app.ts; N12 |
| TEC-05 | Validation and errors | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | O5; app.ts:177; tests patch, logged-request |
| TEC-06 | Tenant rules in the database | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? y | On live | O6; prisma/rls.sql; scripts/hosted-db.mjs; tests tenancy. The server does not check its own role at start |
| TEC-07 | Bypass in code | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? n | On live | O7; search |
| TEC-08 | Rate limits | All | Limits are forgotten at a restart | – | Partial | In memory; reset by every restart. Not shared if a second server is added | Improve | P2 | server decision | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O8; middleware/security.ts |
| TEC-09 | Sign-in | All | See USR-10, USR-11 | – | Partial | argon2id, 15 minute tokens, lock after 5 wrong passwords, reset by mail. No second factor for business owners; only TeamGoDevs staff have it | Improve | P1 | USR-11 | `IMPROVEMENT_NEEDED` | y y ? ? y | On live | O9; auth.routes.ts; core.prisma:25-31 (PlatformUser); tests auth, p0-staff-mfa |
| TEC-10 | Session renewal | All | Two tabs signed each other out | – | Complete | Fixed: tabs take turns, also when a page is left during the renewal. A phone that loses an answer is still signed out at its next renewal | Correct | P0 | – | `VERIFIED_IN_PRODUCTION` | y y y ? y | **Checked on live** | O10; requests 23 `b0c61e8` and 27 `0c4bd95`; p13-two-tabs, p14-leave-while-renewing; three tabs tried on live 31 December |
| TEC-11 | Logs and alerts | All | Customers find faults before we do | – | Partial | Structured logs without passwords. No error tracker, metrics or alert in the code | Improve | P0 | free service | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O11; search sentry |
| TEC-12 | Backup and restore | All | Backups are made by hand; files have no second copy | – | Partial | Encrypted backup and restore scripts, tested in CI on an empty system. The nightly job runs only if BACKUP_ENABLED is set; docs say it is not … | Improve | P0 | owner: switch on | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O12; .github/workflows/backup.yml:21; docs/infrastructure/NIGHTLY_BACKUP.md, DATABASE_BACKUPS.md, SEVALLA_R2_AUDIT.md:11 |
| TEC-13 | CI and release | All | A merge goes live before its database step | – | Partial | Strong checks. But a merge to main published the server by itself on 27 December although render.yaml says off, so code can go live before its database step. Written, not merged: a server that lacks its database step does not start | Improve | P0 | owner: settings | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O13; .github/workflows/ci.yml; render.yaml autoDeployTrigger; 08-RELEASE-EVIDENCE.md:22; database-step.test.ts |
| TEC-14 | Migrations | All | – | – | Complete | None found | Keep | - | – | `ALREADY_BUILT` | y y ? ? n | On live | O14; scripts/hosted-db.mjs; docs/professional-wholesale/undo-release.sql |
| TEC-15 | Packages | All | Very new versions of all libraries | – | Partial | pnpm audit --audit-level high in CI. Very new major versions everywhere (Prisma 7, React 19, Vite 8, Expo 58) | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O15; ci.yml |
| TEC-16 | Hot spots | All | Very large files make changes risky | – | Partial | billing.service.ts 1,329 lines, realestate.routes.ts 1,002, construction.routes.ts 926, hotel.routes.ts 908, sales.service.ts 835, PosPage.tsx 745 | Improve | P2 | – | `IMPROVEMENT_NEEDED` | y y ? ? n | On live | O16; line counts |

## ORG-12: several businesses and companies of one owner

The direction was approved on 31 December 2026. **The architecture is not approved yet, and nothing is built.**

- **Goal:** one sign-in for boutique, pharmacy and restaurant, as divisions of one company or as separate companies. Each keeps its own books, stock, numbers, people and plan.
- **Papers:** [audit](MULTI_BUSINESS_AUDIT.md), [design](MULTI_BUSINESS_DESIGN.md), [decisions](MULTI_BUSINESS_APPROVAL.md).
- **Waiting for:** seven decisions of the owner. The accountant's first answer is needed before step 4, the others before phase 2.
- **Finished when:** tests G1 to G21 pass, real phones included. Until then it is not called ready and not advertised.

| Step | Phase | State |
|---|---|---|
| 1 Person, joining logins, two-step sign-in | 1 | Not started |
| 2 Session per person and switching | 1 | Not started |
| 3 Account, group, legal entity, GST registration | 1 | Not started |
| 4 Add a business, prefix, reserved numbers | 1 | Not started |
| 5 People over several businesses | 1 | Not started |
| 6 Central dashboard and drill-down | 1 | Not started |
| 7 GST summary per GSTIN over divisions | 1 | Not started |
| 8 More number formats | 1 | Not started |
| 9 Subscriptions in one list, console | 1 | Not started |
| 10 Acceptance and trial | 1 | Not started |
| 11 Statement of one company over its divisions | 2 | Not started |
| 12 Trade between own companies | 2 | Not started |
| 13 Settlements between own companies | 2 | Not started |
| 14 Consolidated statements | 2 | Not started |
| 15 One invoice for the account | 2 | Not started |

Each step needs its own approval to merge, and a separate one for a change of the live database.

## LOGIC ERP pages used

Read on 31 December 2026. All statements are advertising of the maker.

- R1: <https://www.logicerp.com/retail/apparel-retail-software>
- R2: <https://www.logicerp.com/retail/footwear-retail-software>
- R4: <https://www.logicerp.com/retail/fmcg/hypermarkets-retail-software>
- R5: <https://www.logicerp.com/retail/pharma-and-healthcare/pharmacy-retail-software>
- R6: <https://www.logicerp.com/retail/electrical-and-electronics-retail-software>
- R11: <https://www.logicerp.com/retail/food-and-beverage-retail-software>
- R12: <https://www.logicerp.com/retail/wellnessandsalon>
- R14: <https://www.logicerp.com/retail/electrical-and-electronics/mobile-phone-and-accessories-retail-software>
- R15: <https://www.logicerp.com/erp/auto-parts-erp-software>
- D1: <https://www.logicerp.com/industries/distribution/fmcg-distribution-software>
- D2: <https://www.logicerp.com/industries/distribution/pharma-distribution-software>
- D3: <https://www.logicerp.com/distribution/readymade-garments-distribution-software>
- D4: <https://www.logicerp.com/distribution/apparel-and-footwear-distribution-software>
- D10: <https://www.logicerp.com/industries/distribution>
- M6: <https://www.logicerp.com/manufacturing/food-and-beverages-manufacturing-software>
- M10: <https://www.logicerp.com/industries/manufacturing>
- X1: <https://www.logicerp.com/modules/retail-pos-software>
- X2: <https://www.logicerp.com/modules/inventory-management-software>
- X3: <https://www.logicerp.com/modules/order-management-software>
- X4: <https://www.logicerp.com/modules/accounts-finance-management-software>
- X6: <https://www.logicerp.com/modules/logistics-management-software>
- X7: <https://www.logicerp.com/modules/crm-loyalty-management-software>
- X8: <https://www.logicerp.com/modules/payroll-management-software>
- X9: <https://www.logicerp.com/modules/promotion-campaign-management-software>
- X10: <https://www.logicerp.com/modules/warehouse-management-software>
- X11: <https://www.logicerp.com/modules/mis-reporting-management-software>
- X12: <https://www.logicerp.com/solutions/vendor-management-system>
- X13: <https://www.logicerp.com/solutions/omnichannel-retail>
