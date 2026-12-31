# What GoDevsFlow has today

Audit of 31 December 2026, read only. Version audited: main `5fc6fa2` (the reviews read `67870aa`, which holds the same code). The
sign-up questions built the same day on a separate branch are not counted.

## How to read it

- **COMPLETE**: server and screen exist and an automated test covers them. It does not mean that real shops have proved it.
- **PARTIAL**: usable, with the gap that is named. **MISSING**: searched for by the words listed, not found.
- **BROKEN**: gives a wrong result. *Reproduced* means a test on a test computer showed it on 31 December. *Read, not reproduced* means it follows from the code only.
- **UNTESTED**: built, no test names it.
- Short names in the evidence: Part A: `api/` = apps/api/src/modules/, `web/` = apps/web/src/app/, `t:` = apps/api/test, `e2e:` = tests/e2e, `mt:` = apps/mobile/test. Part B: `S/` = apps/api/src/modules/, `W/` = apps/web/src/app/modules/, `M/` = apps/mobile/src/, `T/` = apps/api/test/, `P/` = packages/shared/src/.

## Result

281 functions: **103 complete, 108 partial, 56 missing, 11 broken, 3 untested.**

Score = (complete × 1 + untested × 0.75 + partial × 0.5 + broken × 0.25) ÷ functions. All functions count the same, so it shows where work is
left. It is not a mark against LOGIC ERP, and a small shop does not need every line.

| Area | Functions | Complete | Partial | Missing | Broken | Untested | Score |
|---|---|---|---|---|---|---|---|
| A A. Organisation setup | 11 | 5 | 5 | 0 | 1 | 0 | 70 |
| A B. Users, roles, permissions | 11 | 4 | 5 | 2 | 0 | 0 | 59 |
| A C. Products | 13 | 5 | 6 | 2 | 0 | 0 | 62 |
| A D. Inventory | 17 | 6 | 5 | 3 | 3 | 0 | 54 |
| A E. Purchasing | 13 | 3 | 5 | 5 | 0 | 0 | 42 |
| A F1. Footwear (pilot; purchasing and wholesale included) | 5 | 4 | 1 | 0 | 0 | 0 | 90 |
| A F2. Dairy and packaged food (pilot; supermarket module included) | 2 | 1 | 0 | 1 | 0 | 0 | 50 |
| A F3. Wholesale and distribution | 10 | 1 | 2 | 7 | 0 | 0 | 20 |
| A F4. Apparel and boutique | 6 | 2 | 0 | 4 | 0 | 0 | 33 |
| A F5. Supermarket, electronics, pharmacy | 3 | 1 | 2 | 0 | 0 | 0 | 67 |
| A F6. Other industries | 13 | 0 | 13 | 0 | 0 | 0 | 50 |
| B F. Sales and POS | 39 | 18 | 14 | 5 | 2 | 0 | 65 |
| B G. Accounting and GST | 31 | 14 | 8 | 7 | 1 | 1 | 61 |
| B H. CRM and loyalty | 18 | 6 | 6 | 6 | 0 | 0 | 50 |
| B I. HRM and payroll (modules hrm and payroll: Growth, not Starter) | 15 | 7 | 6 | 2 | 0 | 0 | 67 |
| C J. Reports and analytics | 16 | 4 | 4 | 4 | 2 | 2 | 50 |
| C K. Documents and workflows | 11 | 3 | 5 | 2 | 1 | 0 | 52 |
| C L. SaaS | 11 | 7 | 4 | 0 | 0 | 0 | 82 |
| C M. Integrations | 9 | 1 | 3 | 5 | 0 | 0 | 28 |
| C N. Phone app | 11 | 5 | 5 | 1 | 0 | 0 | 68 |
| C O. Technical and security | 16 | 6 | 9 | 0 | 1 | 0 | 67 |
| **All** | **281** | **103** | **108** | **56** | **11** | **3** | **58** |

## Corrections to the evidence below

- **Footwear and Dairy are open to everybody on live** since 31 December 2026 (Footwear at 12:52 IST, by the owner's order). Lines that call them closed or pilot describe the code's start value. The audit request also still called Footwear closed.
- **Live Growth is smaller than Growth in the code.** The public price list on 31 December shows for Growth: items, customers, stock, billing, purchasing, accounting, HR, documents, with phone app, purchase orders and approvals. Payroll, projects, price lists and sales orders are not in it. "G+" below means the plan in the code.
- A shoe shop has the dealer screens because its trade brings the module, but price lists and sales orders need the plan switch, which live Growth lacks.

# Part A: Setup, users, products, stock, purchasing, industries

## A. Organisation setup

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| A1 | Registration | COMPLETE | One transaction makes the business, main branch, main store, roles, owner, trial and trade setup. A business can start without a developer. | api/core/auth.routes.ts:88; api/core/onboarding.service.ts; t:auth, t:p0-setup "a business can register and bill"; e2e:front-door | Sign-in only | All |
| A2 | Industry choice and change | COMPLETE | 5 trades have a prepared setup; footwear and dairy are `pilot` and must be opened in the console or by invitation. | shared/industry/index.ts:50-95; api/core/industry-change.service.ts:64; admin.routes.ts:119-128; t:p2-industry-change, t:pack-footwear-signup | No | All |
| A3 | Setup guide | PARTIAL | Steps ticked from real records for the 5 trades; other kinds of business get only profile, branches, team and modules. | api/core/experience.service.ts (setupGuide); admin.routes.ts:81; t:p1-industries; e2e:p1-industries | Yes (list) | All |
| A4 | Business profile | PARTIAL | Name, address, GSTIN, logo work. GSTIN checked by pattern only: no check digit, no lookup. | api/core/org.routes.ts:32; shared/schemas/index.ts (GSTIN_RE); t:gst-registration, t:bill-heading | No | All |
| A5 | Branches | COMPLETE | Create, edit, archive, restore, limits. Archiving does not check for stock or an open shift. | org.routes.ts:63,73-91; web/pages/BranchesPage.tsx:38,150; t:rbac "enforces the branch limit", t:p2-access | No | Limits 1/5/10 |
| A6 | Warehouses (stock locations) | **BROKEN** (reproduced) | Web can only add one: no edit, archive or restore. By API, `archived:true` is accepted with stock inside, no check and no way back; its stock then disappears from lists and cannot be moved, and a transfer on the way to it cannot be received. API only, so low exposure today. | org.routes.ts:113-126; inventory.routes.ts:27; stock.service.ts:14-18; operations.service.ts:230; BranchesPage.tsx:96. No test for archiving | No | Limits 2/10/20 |
| A7 | Financial year | COMPLETE | Start month in settings; year close and lock in the books. | web/pages/settings-billing.tsx:87; api/printing/printing.routes.ts; api/accounting/books.routes.ts; t:books | No | Close: G+ |
| A8 | Tax settings | PARTIAL | GST and cess rate are typed on each item. No tax class, no HSN rate master, no rate change from a date, so a GST change means editing items one by one. | apps/api/prisma/schema/catalog.prisma:74-76; search taxSlab, tax_class, hsnMaster: none; t:gst-registration | No | All |
| A9 | Currency | PARTIAL | INR and India only. | core.prisma (currency default); not in the update schema | NA | All |
| A10 | Document numbering | PARTIAL | Own pattern by series and branch for invoices and credit notes only; PO, receipt, transfer, order, challan numbers are fixed. | api/sales/numbering.ts; web/pages/settings-numbering.tsx; t:numbering | No | All |
| A11 | Business settings | COMPLETE | Negative stock, rounding, cashier discount limit, e-way limit, compulsory PO, return policy, near-expiry days. | api/printing/printing.routes.ts:80-100; web/pages/settings-billing.tsx; t:p4-receiving-safety, t:pack-footwear | No | All |

## B. Users, roles, permissions

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| B1 | Adding and inviting users | PARTIAL | The administrator types the password for the new person. No invitation e-mail or link. Limits hold under concurrency. | api/core/users.routes.ts:70; t:p2-access | No | 3/15/30 users |
| B2 | Roles and templates | COMPLETE | About 26 system roles plus own roles; nobody can grant more than they hold; owner protected. | shared/permissions/system-roles.ts; users.routes.ts:155-206; t:rbac; e2e:tenant | Follows | All |
| B3 | Permission check on the server | COMPLETE | Routes carry a guard; plan restrictions apply to the owner too. | apps/api/src/middleware/auth.ts; shared/permissions/evaluate.ts; t:rbac, t:pack-safety, t:p5-entitlements | Follows | All |
| B4 | Branch-level access | COMPLETE | Enforced on lists, single records, live connections and reports. | t:p0-branch-access, t:p2-access, t:p4-customer-branches, t:p3-items-access | Follows | All |
| B5 | Warehouse-level access | MISSING | Access stops at the branch; everybody in a branch sees all its locations. | Only `user_branches`; search warehouseAccess, userWarehouse: none | No | - |
| B6 | Approval permissions | PARTIAL | PO, transfer, count, quarantine, credit, discount, price list, leave. A stock adjustment has no approval although the role editor shows `inventory.adjustment.approve`, which no route uses. | purchasing.routes.ts:205-233; inventory.routes.ts:163,223,316; holds.routes.ts:58; t:customization, t:operations | Yes (approvals) | Workflows G+ |
| B7 | Financial permissions | COMPLETE | Cost hidden from those without the right; only an owner voids receipts and supplier payments; cash refund needs an open shift. | app.ts:150 hideCosts; purchasing.routes.ts:108,308; t:p0-decisions, t:p3-items-access, t:pack-review | Yes | All |
| B8 | Permissions without effect | PARTIAL | About 20 keys can be ticked in a role and do nothing, e.g. core.audit.export, catalog.product.export (the export needs only view), purchasing.supplier.delete, crm.customer.export. | catalog.routes.ts:240; script comparison of the catalogue with server use | - | - |
| B9 | Audit trail | PARTIAL | Append-only in the database, with before and after values and a web page. No export. | apps/api/prisma/rls.sql:20; admin.routes.ts:64; t:tenancy "append-only" | No | All |
| B10 | Sessions | PARTIAL | Rotation, reuse detection, lock after 5 wrong passwords, end on disable. No list of devices, no "sign out everywhere", no change of own password while signed in (only by forgot-password mail). | auth.routes.ts:201,208; t:auth, t:launch-account-links; search /sessions, change-password: none | Same | All |
| B11 | Two-step sign-in for customers' users | MISSING | Exists only for TeamGoDevs staff. | api/platform/staff-mfa.service.ts; t:p0-staff-mfa; no field on model User | No | - |

## C. Products

One shared product engine: yes. A single `products` table (apps/api/prisma/schema/catalog.prisma) serves every trade; dishes, medicines and services are kinds or fields of it.

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| C1 | Categories | PARTIAL | Main and sub-categories work. Stock list and stock count take the exact category only, so choosing a main category leaves out its sub-categories' items. | catalog.routes.ts:34-67; inventory.routes.ts:40-45; operations.service.ts:275; t:p3-items-access | Yes | All |
| C2 | Brands | PARTIAL | Free text on the item, with a list for filtering; no brand master, so spellings can differ. | catalog.routes.ts:249; t:p3-items-access | Yes | All |
| C3 | Units and packs | COMPLETE | Unit is free text; packs (box, case) have own code, price and MRP and work in buying and selling. | packs.routes.ts:59-99; t:p2-packs | Yes | All |
| C4 | Attributes and variants | COMPLETE | 4 attributes, 200 combinations; grid for price, code, reorder level; copy a style; carton mixes. | catalog.routes.ts:340; grid.routes.ts:34-169; t:pack-footwear; e2e:p7-footwear | Yes | All |
| C5 | SKU and own barcodes | COMPLETE | Automatic SKU, own EAN-13, check-digit advice, UPC and EAN treated alike. | shared/billing/barcode.ts; catalog.routes.ts:255; t:p3-items-access; mt:items | Yes | All |
| C6 | GS1-128 / DataMatrix | MISSING | A code holding batch, expiry and GTIN is not split. | Search gs1, datamatrix: none functional | No | - |
| C7 | Weighing-scale barcodes | PARTIAL | One fixed format: 2 + 6-digit PLU + 5-digit grams. No price-in-barcode, no other prefix, no scale connection. Server route has no test of its own found; phone and web tests exist. | catalog.routes.ts:273-277; apps/web/test/supermarket.test.tsx; mt:sale | Yes | All |
| C8 | Barcode labels | PARTIAL | 3 paper sizes through browser print. No label designer, no direct printer language (ZPL, TSPL). | web LabelsPage.tsx; e2e:p1-industries; apps/web/test/industries.test.tsx | No | All |
| C9 | Photos | COMPLETE | Up to 8 per item, order, signed links, counted in storage. | catalog/photo.ts:86-176; t:pack-photos-expiry | Yes | All |
| C10 | Import and export | PARTIAL | CSV only (5,000 rows, 900 KB). Adds new items; existing items are never changed. No batch or serial opening stock. | catalog/product-import.ts; catalog.routes.ts:240,380; t:p1-trade-workflows, t:pack-footwear | No | All |
| C11 | Bulk edit and bulk price change | MISSING | Many items change at once only inside one style's grid. | grid.routes.ts:78 is the only bulk write; search "bulk" | No | - |
| C12 | Price management | PARTIAL | Sale, MRP, wholesale, purchase, dated offer price, minimum advertised price, MRP guard, offers. No price change from a future date for normal prices, no price-history screen (audit log only), no price per branch. | t:p2-mrp, t:p2-offers; promotions.routes.ts:105-159 | Offers: view | Lists G+ |
| C13 | Status | COMPLETE | Active, archived, restore. Archiving does not warn about stock on hand. | catalog.routes.ts:463; t:pack-footwear; mt:items | Yes | All |

## D. Inventory

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| D1 | Balances and movements | COMPLETE | One write path; append-only ledger; overselling refused under concurrency. | stock.service.ts:39-90; rls.sql:23; t:database "never sells stock it does not have" | Yes | All |
| D2 | Balances agree with movements | PARTIAL | Checked by one test and by a hand-run SQL script. No scheduled check, no constraint, no alarm. | t:database:215; database/sql/04_checks_and_reports.sql:248-256; api/jobs/schedules.ts (no stock check) | - | - |
| D3 | Adjustments | PARTIAL | Reason, ledger entry, serial and batch. No approval, also not through workflows. | operations.service.ts:57; inventory.routes.ts:163; t:serial-stock, t:operations | Yes | All |
| D4 | Transfers | COMPLETE | Request, approve part, send, receive with missing or damaged, cancel. | operations.service.ts:142-268; t:pack-footwear, t:serial-stock; mt:trade-packs STK-020 to 023 | Yes | All |
| D5 | Transfers between GST registrations | MISSING | No tax invoice, transfer price, challan or e-way bill for a transfer between branches with different GSTINs. | No gst or interState in operations.service.ts; challans only from sales (dispatch.routes.ts) | No | - |
| D6 | Stock count | **BROKEN** (reproduced) | Difference = counted minus the quantity at the start, applied to today's stock (:324-333). Example: 10 at start, 1 sold, 9 counted: posts -1 and leaves 8. The page warns about this and asks for quiet hours. | operations.service.ts:272-339; CountsPage.tsx:85; t:operations "posts count differences" does not cover sales in between | No | All |
| D7 | Count features | PARTIAL | No barcode scanning, serial items left out without notice, a batch not known at that place cannot be entered, system quantity shown (not blind), not on the phone. | operations.service.ts:275,295; CountsPage.tsx | No | All |
| D8 | Reservations | COMPLETE | Sales orders, online orders, job cards and quarantine hold stock. | inventory/reservations.service.ts:28-122; t:pack-wholesale, t:ecommerce-holds | Yes | Orders G+ |
| D9 | Reorder levels | PARTIAL | One level and quantity per item for the whole business, not per branch or location. | catalog.prisma:90-91; web ReorderPage.tsx; t:p1-industries; mt:orders PUR-022 | Yes | All |
| D10 | Forecast and automatic replenishment | MISSING | Search forecast, lead time, safety stock, moving average, demand: none. No suggested transfer between branches. | - | No | - |
| D11 | Ageing, slow stock, size gaps | COMPLETE | Reports slow-stock, stock-ageing, size-gaps, size-curve, losses. | reports/trade-reports.ts:153-157; stock-trade-reports.ts:190-198; t:p1-industries, t:pack-footwear:179, t:pack-dairy:121 | Yes | All |
| D12 | Batches and expiry | COMPLETE | First-expiry-first-out, expired never sold, quarantine, recall, notices. | stock.service.ts:155; expiry-notices.ts; holds.routes.ts; t:pack-dairy, t:pack-photos-expiry | Yes | All |
| D13 | Serial numbers, IMEI | COMPLETE | One record per unit from purchase to sale, transfer, return, warranty. | stock.service.ts:186-250; t:serial-stock, t:p1-trade-workflows | Yes | All |
| D14 | Bin and rack locations | MISSING | No field or table; search rack, bin, aisle: only the hotel rack rate. | apps/api/prisma/schema/*.prisma | No | - |
| D15 | Valuation method | PARTIAL | Weighted average for the whole business only; no FIFO and no value per branch. | inventory/costing.ts; t:p2-packs, t:p0-money, t:pack-gaps | View | All |
| D16 | Average cost while goods are in transit | **BROKEN** (reproduced) | The average uses on-hand stock without goods on the way, and arrival does not average again. 10 at 100 on the way, buy 10 at 200, arrival: report says 4,000, books say 3,000. | stock.service.ts:93-111; operations.service.ts:227-234. No test found | - | - |
| D17 | Average cost after a purchase return | **BROKEN** (reproduced) | Goods leave at their purchase price, the average stays. 10 at 100 and 10 at 200, return the first: books 2,000, report 1,500. Cancelling a receipt does it right (:335), a return does not. | purchase.service.ts:283,300-304. No test found for a return | - | - |

## E. Purchasing

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| E1 | Suppliers | PARTIAL | Create, edit, ledger, terms, outstanding. No route to archive one. | purchasing.routes.ts:43-98; t:operations; mt:suppliers | Yes | All |
| E2 | Request for quotation | MISSING | Search rfq, supplier quotation: none. | - | No | - |
| E3 | Supplier comparison | MISSING | No comparison of prices for one item between suppliers; the reorder page shows only the last supplier and price. The "Suppliers compared" report compares deliveries, not offers (E11). | - | No | - |
| E4 | Purchase request | MISSING | Search requisition, indent: none (construction has its own site request). | - | No | - |
| E5 | Purchase orders and approval | COMPLETE | Draft to closed, packs, sizes, workflow. Rule "not your own order above 50,000" is fixed in code. | purchasing.routes.ts:149-233 (:214); t:operations, t:customization; mt:orders | Yes | G+ |
| E6 | Receiving, partial receiving | COMPLETE | Free and refused quantity, batch, serial, more than ordered refused, same bill refused twice, bill photos. | purchasing.routes.ts:284; duplicates.ts; t:p4-receiving-safety, t:p0-money F8/F9, t:p4-bill-photos; e2e:p4-receiving | Yes | All |
| E7 | Supplier invoice | PARTIAL | Receipt and bill are one document: goods cannot come first and the bill later, nor one bill for several deliveries. | purchase.service.ts | Yes | All |
| E8 | Three-way match | PARTIAL | Quantity is checked against the order; price and total are not compared with it. | purchase.service.ts (no price comparison) | - | G+ |
| E9 | Purchase returns | PARTIAL | Debit note against one receipt from the same place; no free return. Cost defect: see D17. | purchase.service.ts:236-318; t:p2-packs, t:p0-money F5, t:pack-dairy | No | All |
| E10 | Payments and outstanding | COMPLETE | Oldest bill first, void by owner, repeats recorded once. | purchasing.routes.ts:98-108; t:p0-money, t:p0-decisions | Yes | All |
| E11 | Supplier performance | PARTIAL | Report with deliveries, bought and refused; no on-time or price trend. | reports/stock-trade-reports.ts:195; t:pack-footwear:176 | Yes | All |
| E12 | Landed cost | MISSING | No freight or other charge on a receipt, so it is not in the item cost. | Search landed, freight: logistics only | No | - |
| E13 | Import of supplier bills | MISSING | No CSV, photo reading or GSTR-2B. ai.ocr is `planned`. | shared/entitlements/index.ts | No | - |

## F1. Footwear (pilot; purchasing and wholesale included)

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| F1 | Styles, sizes UK/US/EU/CM, colour, width, matrix, SKU, barcode, photos | COMPLETE | Size system is kept on the style and followed by all its sizes. | shared/industry/sizes.ts; t:pack-footwear:24-60,226-305; e2e:p7-footwear | Yes | All |
| F2 | Purchase, stock and transfer by size | COMPLETE | Order 5/10/20/15/10, receive in part, rest open. | t:pack-footwear:63,152; mt:trade-packs SHOE-003/004 | Yes | PO G+ |
| F3 | Counter sale and exchange | COMPLETE | Size exchange, price difference, other branch, quarantine. | sales.routes.ts:176-184; t:pack-footwear:81-137 | Yes | All |
| F4 | Dealers and agreed prices | COMPLETE | One price list on Growth; classes, quantity prices and approval on Professional. | crm/price-lists.service.ts; dealers.routes.ts; t:pack-wholesale, t:pack-advanced-wholesale; e2e:p8-wholesale | Yes | G+ / Pro+ |
| F5 | Season and collection | PARTIAL | Two free-text fields; no master, filter or report found. | shared/industry/details.ts:14 | Yes | All |

## F2. Dairy and packaged food (pilot; supermarket module included)

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| F6 | Pack size, batch, packing and expiry dates, shelf life, first-expiry-first-out, alerts, damage, quarantine, receiving, billing | COMPLETE | The packaged-goods shop flow is whole. | t:pack-dairy, t:pack-photos-expiry; e2e:p7-dairy; mt:trade-packs FOOD-001 to 003 | Yes | All |
| F7 | Milk collection, fat/SNF price, route delivery, daily subscription, crates | MISSING | Search milk, snf, fat: only descriptions. | - | No | - |

## F3. Wholesale and distribution

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| F8 | Sales orders, part delivery, returns | PARTIAL | Works with stock holds and credit limit. A confirmed order cannot be changed; it must be closed and written again. | sales/orders.service.ts:84-264 (:96); t:pack-wholesale | Yes | G+ |
| F9 | Back orders and allocation | COMPLETE | First promised, first served. | orders.service.ts:264-293; t:pack-advanced-wholesale:177 | Yes | Pro+ |
| F10 | Dispatch and challans | PARTIAL | Loads, vehicle, proof of delivery. E-way bill number is typed in; none is generated. | sales/dispatch.routes.ts:51-227 (:108,:187); t:dispatch | No | G+ |
| F11 | Salesperson on bills, targets, commission | MISSING | Commission only for salon and real estate. | Search salesman, salesperson: real estate only | No | - |
| F12 | Beat and route plan, salesman app | MISSING | Search beat, route plan, field force: none. The general app takes orders. | - | Orders only | - |
| F13 | Van sales | MISSING | Search van sale: none. | - | No | - |
| F14 | Trade schemes and scheme claims | MISSING | Counter offers skip wholesale prices; free goods only on receipts. | t:p2-offers:88; search scheme: none | No | - |
| F15 | Secondary sales, sub-dealers | MISSING | Search secondary sale, sub-dealer: none. | - | No | - |
| F16 | Franchise | MISSING | Search franchis: none. | - | No | - |
| F17 | Consignment stock | MISSING | "Consignment" is only the transporter's note. | logistics.routes.ts | No | - |

## F4. Apparel and boutique

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| F18 | Size and colour, exchange | COMPLETE | Shared variant engine. | t:p1-industries, t:p1-trade-workflows | Yes | All |
| F19 | Alterations and tailoring | COMPLETE | Measurements, advances, stages, bill at delivery. | api/retail/retail.routes.ts; web/modules/ops/AlterationsPage.tsx; t:operations:236, t:job-advances | No | Retail trade |
| F20 | Season and collection for apparel | MISSING | The fields belong to footwear. | shared/industry/details.ts:14 | No | - |
| F21 | Markdown and clearance planning | MISSING | Only offers and dated offer prices. Search markdown, clearance: none. | - | No | - |
| F22 | Job work (outside tailoring, dyeing) | MISSING | Search job work: none. | - | No | - |
| F23 | Gift cards | MISSING | Search gift card, gift voucher: none. Coupons only in the online store. | - | No | - |

## F5. Supermarket, electronics, pharmacy

| # | Feature | Status | Finding | Evidence | Phone | Plan |
|---|---|---|---|---|---|---|
| F24 | Supermarket | PARTIAL | Weighed items, departments, busy hours, expiry, offers. Limits: C7 and C6. | shared/industry/index.ts:61; t:p1-industries:216; e2e:p2-supermarket | Yes | All |
| F25 | Electronics | COMPLETE | Serial/IMEI, warranty card, repairs, supplier claims. | api/electronics; t:p1-trade-workflows:120-152 | Claims, warranty | Trade |
| F26 | Pharmacy | PARTIAL | Prescription needed for scheduled drugs at the counter. The prescription register and the substitutes route have no web screen; no substitutes test; no prepared setup. | retail.routes.ts:219,237; web PosPage.tsx:680; t:operations:70 | No | Not sold |

## F6. Other industries

All are written on the shared core with their own routes, web pages and tests. All are PARTIAL for a customer, because the pack cannot be bought (see Plans), signing up as that kind gives no pack (t:p1-industries:69), there is no prepared setup and there are no phone screens. Depth is judged from route lists and tests, not from use.

| # | Industry | Status | Built beyond the core | Test (cases) | Depth |
|---|---|---|---|---|---|
| F27 | Restaurant | PARTIAL | Floor, tables, KOT, kitchen screen, split bill, reservations, recipes, food cost | t:operations, t:recipe-wastage | Good |
| F28 | Hotel | PARTIAL | Room chart, bookings, folio, night audit, housekeeping | t:hotel (9) | Deep |
| F29 | Clinic | PARTIAL | Patients, queue, consultation, record, bill. No laboratory or in-patients | t:healthcare (3) | Medium |
| F30 | Salon | PARTIAL | Calendar, packages, memberships, commission | t:salon (3) | Medium |
| F31 | Automobile workshop | PARTIAL | Vehicles, job board, estimate, parts, reminders. No dealership | t:automobile (3) | Medium |
| F32 | Manufacturing | PARTIAL | BOM, work order, issue, output, rejects. No MRP planning, capacity or quality plan | t:operations:181 (1) | Basic |
| F33 | Construction | PARTIAL | Site stock, contractors, RA bills, retention, labour, daily report | t:pack-gaps, t:projects | Deep |
| F34 | Logistics | PARTIAL | Lorry receipts, trips, fleet, billing | t:logistics (7) | Good |
| F35 | Education | PARTIAL | Courses, batches, attendance, fees. No exams or timetable | t:education (3), t:pack-gaps | Medium |
| F36 | Real estate | PARTIAL | Units, leads, bookings, demands, commission | t:realestate (3), t:pack-gaps | Deep |
| F37 | Services | PARTIAL | Job cards, appointments, commission | t:operations, t:job-advances (5) | Good |
| F38 | Agriculture | PARTIAL | Plots, crop cycles, harvest, farmer buying, profit per crop | t:projects, t:pack-gaps | Medium |
| F39 | E-commerce (own online shop) | PARTIAL | Storefront, listings, coupons, order steps. No marketplace link (Amazon, Flipkart, Shopify) was found in its routes | t:ecommerce (7), t:ecommerce-holds | Good |


# Part B: Sales and billing counter, accounts, customers, staff

## F. Sales and POS

| # | Feature | Status | Finding | Evidence and tests | Phone | Plan |
|---|---|---|---|---|---|---|
| F1 | Item search and lookup | COMPLETE | Name, SKU and barcode lookup, quick pick, size picker, packs | `W/sell/pos/PosPage.tsx`; T `supermarket` e2e `tests/e2e/p2-supermarket.spec.ts:21`, `tests/e2e/daily-operations.spec.ts:8` | yes | Starter |
| F2 | Barcode: hand scanner (keyboard type) | COMPLETE | Scan field, exact lookup, weighed EAN-13 codes | `W/sell/pos/PosPage.tsx`; `P/billing/index.ts:192`; `packages/shared/test/billing.test.ts:60` | yes | Starter |
| F3 | Barcode: camera | PARTIAL | Phone app has it (expo-camera). Web counter has none (searched BarcodeDetector, getUserMedia) | `M/ui/Scanner.tsx` | yes | phone app needs Growth (`mobile.access`) |
| F4 | Cart | COMPLETE | Survives reload, private per user and branch, lost reply never makes a second bill | `W/sell/pos/draft.ts:55-123`; `apps/web/test/counter.test.tsx:76-133`; `apps/mobile/test/sale.test.ts` (SALE-003 to 010) | yes | Starter |
| F5 | Customer choice at the counter | COMPLETE | Pick or add, phone number unique per business | `W/sell/pos/PosPage.tsx`; `apps/api/prisma/schema/crm.prisma:83`; `T/billing.test.ts:134` (newCustomer) | yes | Starter |
| F6 | Line and bill discounts | COMPLETE | Percent and amount, bill discount shared to the paisa | `P/billing/index.ts:70-137`; `packages/shared/test/billing.test.ts:26,42` | yes | Starter |
| F7 | Discount approval | PARTIAL | A limit is enforced on the server (default 10 percent, right `pos.discount.approve`). Above it the bill is only refused: no manager PIN and no request for approval at the counter | `S/sales/sales.service.ts:208-212`; `T/billing.test.ts:68`; `T/p2-offers.test.ts:114` | same | Starter |
| F8 | CGST/SGST/IGST, price with or without tax | COMPLETE | Server calculates; whole-number maths; no GSTIN means no tax charged | `P/billing/index.ts:70-137`; `apps/api/src/lib/gst.ts`; `packages/shared/test/billing.test.ts:5-26`; `T/billing.test.ts:90`; `T/gst-registration.test.ts` | yes | Starter |
| F9 | Cess | PARTIAL | Percentage cess only; no cess per unit (`cessRate` only) | `P/billing/index.ts:70-137`; `T/gst-registration.test.ts:19-35` | yes | Starter |
| F10 | GST rate choices | PARTIAL | The list offered is 0, 0.25, 3, 5, 12, 18, 28. A 40 percent rate cannot be chosen on web or phone, although the API accepts 0-100. No rate that follows the price (needed for footwear and garments): searched slab, rateFor; only hotel rooms have one | `P/billing/index.ts:140`; `W/stock/ProductsPage.tsx:229`; `W/buy/lines.tsx:126`; `M/features/items/ItemFields.tsx:55` | same gap | Starter |
| F11 | Composition scheme / bill of supply | MISSING | Searched composition, bill of supply: only medicine composition | `apps/api/src/lib/gst.ts` | no | - |
| F12 | Payment methods | COMPLETE | Cash with change, UPI, card, bank, credit | `W/sell/pos/PosPage.tsx:22-27`; `S/sales/sales.service.ts:221-234`; `T/billing.test.ts` | yes | Starter |
| F13 | Split payment | PARTIAL | Web and API (up to 10). Phone takes one method per bill | `W/sell/pos/PosPage.tsx:661`; `M/app/pos/checkout.tsx:24` | no | Starter |
| F14 | Paying with store credit or loyalty points | PARTIAL | API supports and tests it, but no web or phone screen offers it. The counter shows 4 methods only. Points and store credit pile up with no way to spend them, except store credit inside an exchange | `S/sales/sales.service.ts:266-283`; `W/sell/pos/PosPage.tsx:22-27,545`; `M/app/pos/checkout.tsx:24`; API tests `T/billing.test.ts:134`, `T/p0-money.test.ts:173` | no | Starter |
| F15 | Credit sales | COMPLETE | Customer needed, limit enforced under a row lock | `S/sales/sales.service.ts:237-258`; `T/billing.test.ts:105`; `T/database.test.ts:177` | yes | Starter |
| F16 | Invoice numbers | **BROKEN** (reproduced) | Gap-free and unique under load, but the default is `INV/MAIN/26-27/00001` = 20 characters, and patterns up to 40 characters are accepted without a warning. GST Rule 46(b) allows 16 (rule from general knowledge, not from the repo), so numbers would be refused in GSTR-1 or e-invoice upload. A shorter pattern can be set by hand for invoices and credit notes | `S/sales/numbering.ts:28,38`; `apps/api/src/lib/sequence.ts:26-29`; first branch code MAIN at `S/core/onboarding.service.ts:60`; the test expects this format: `T/numbering.test.ts:28` | same | Starter |
| F17 | Receipt printing: A4, A5, 80 mm, 58 mm | PARTIAL | Browser print works, template version is frozen per bill. Direct thermal printing is not finished: the web only downloads a `.bin` file for a "print connector" that does not exist in the repo, so no silent print and no drawer kick from the counter. Phone prints a fixed A4 layout only | `W/sell/print/PrintSalePage.tsx:57-65`; `S/printing/printing.routes.ts:246-289`; `docs/user-guide/02-billing-counter.md:202`; `M/features/sales/share.ts`; `T/operations.test.ts:308` | part | Starter |
| F18 | Print designer | COMPLETE | Versions, column order, 9 or more document types | `W/sell/print/PrintDesignerPage.tsx`; `S/printing/printing.routes.ts:39-48,142-206`; `T/print-designer.test.ts:7` | no | Starter |
| F19 | Cashier shift, cash opening and closing | COMPLETE | One open shift per user, expected against counted, reason for a difference, manager recount | `S/sales/cash-drawer.ts:196-240`; `S/sales/sales.routes.ts:212-285`; `T/p1-cash-drawer.test.ts`; `T/billing.test.ts:173`; `apps/mobile/test/cash-shift.test.tsx` | yes | Starter |
| F20 | Cash difference and manual cash in/out in the books | PARTIAL | Neither closing a shift nor `POST /registers/:id/cash` writes a journal. Cash short or over never reaches account 1000, so ledger cash drifts from the drawer until somebody writes a manual journal | `S/sales/cash-drawer.ts:196-217`; `S/sales/sales.routes.ts:250-264` (no postJournal in either) | same | Starter |
| F21 | Returns and refunds | COMPLETE | Credit note, never above what was paid, batch and serial restored, good/damaged/quarantine, non-returnable items | `S/sales/sales.service.ts:431-597`; `T/p0-money.test.ts:117-168,391,496`; `T/numbering.test.ts:82`; `T/p0-decisions.test.ts:47` | yes | Starter |
| F22 | Exchange | COMPLETE | One step, pays or refunds the difference | `S/sales/sales.service.ts:622-668`; `W/sell/ExchangeDialog.tsx`; `T/p1-trade-workflows.test.ts:27-109`; `T/p4-integrity.test.ts:41` | yes | Starter |
| F23 | Void a bill | **BROKEN** (reproduced) | Reverses stock, books, points and drawer; this month only. Gap: a bill with a prepared, dispatched or delivered challan can still be voided. Stock comes back and the challan stays live | `S/sales/sales.service.ts:671-718` (no challan check; searched challan, dispatch); `T/billing.test.ts:158`; `T/p0-money.test.ts:281`; `T/p4-integrity.test.ts:59` | yes | Starter |
| F24 | Daily reconciliation by payment method | PARTIAL | Shift totals by method and a payments report. No matching of UPI or card receipts to a settlement file, other than general bank reconciliation | `S/sales/cash-drawer.ts:150`; `S/reports/reports.routes.ts:218-225` | part | Starter |
| F25 | Hold bill | PARTIAL | Web only, in the browser of that computer: not on the server, not on another till. Phone keeps one draft | `W/sell/pos/draft.ts:98-104`; `apps/web/test/counter.test.tsx:83`; `apps/mobile/test/cart-draft.test.ts` | no | Starter |
| F26 | Offline billing | MISSING | Both apps refuse when offline; by design nothing is queued | `apps/web/src/lib/api.ts:112`; `M/api/client.ts:98`; `apps/mobile/test/sale.test.ts:101` | no | - |
| F27 | Offers: multi-buy, buy X get Y, combo, percent, amount, on the bill, dates, days, hours, branch, customer tier | COMPLETE | Strong. Server decides; the bill keeps what it gave | `P/billing/offers.ts`; `S/sales/promotions.routes.ts:105-159`; `packages/shared/test/offers.test.ts` (about 25 tests); `T/p2-offers.test.ts` | read only (`/promotions/today`) | Starter |
| F28 | Quantity slab prices | COMPLETE | On price lists | `S/sales/pricing.service.ts:124`; `T/pack-advanced-wholesale.test.ts:33-54` | yes | Professional (`wholesale.advanced`), closed |
| F29 | Salesperson on a bill, commission | PARTIAL | The API stores `staffId` per line, but the counter has no choice of salesperson, and there is no commission or target for retail or wholesale. Only salon and real estate have commission | `S/sales/sales.routes.ts:36`; `S/sales/sales.service.ts:297`; `S/salon/salon.routes.ts`; `T/salon.test.ts:58` | no | salon module |
| F30 | Quotations | COMPLETE | Revise, expiry, copy, GST-rate change choice, to bill once | `S/sales/quotations.routes.ts`; `W/sell/QuotationsPage.tsx`; `T/quotations.test.ts`; `T/p0-money.test.ts:348` | no | Starter |
| F31 | Quotation to sales order | COMPLETE | At the quoted total, once | `S/sales/quotations.routes.ts:338`; `T/pack-advanced-wholesale.test.ts:165` | no | Professional, closed |
| F32 | Sales orders with reserved stock, part delivery, back orders | COMPLETE | Row locks; the void puts goods back on the order | `S/sales/orders.service.ts`; `W/sell/SalesOrdersPage.tsx`; `T/pack-wholesale.test.ts:41-106`; `tests/e2e/p7-footwear.spec.ts:202` | yes | Growth + wholesale module |
| F33 | Delivery challan and dispatch | PARTIAL | Part loads, vehicle, LR, proof of delivery. Gaps: only against an existing bill (no challan before the bill, no job-work or approval challan), proof is a typed name (no signature or photo), no route or van planning | `S/sales/dispatch.routes.ts:1-5,112-155,195-220`; `W/sell/DispatchPage.tsx`; `T/dispatch.test.ts:26,74` | no | wholesale module |
| F34 | UPI QR | PARTIAL | A `upi://pay` QR is printed on the bill. No QR on the counter screen for the open amount found, and no payment confirmation | `W/sell/print/InvoiceDocument.tsx:79`; `S/printing/escpos.ts:97` | no | Starter |
| F35 | Card machine / payment terminal | MISSING | Searched pine labs, paytm, phonepe, edc, terminal | - | no | - |
| F36 | Bill by WhatsApp, SMS or email | PARTIAL | Phone shares a PDF through the phone's own share sheet. The server never sends a bill to a customer: messages go to users of the business only. SMS is `planned` | `M/features/sales/share.ts:56-63`; `S/customization/notify.service.ts:37-46`; `P/entitlements/index.ts:59` | part | - |
| F37 | Customer display | MISSING | Searched customer display, second screen | - | no | - |
| F38 | Kiosk / self checkout | MISSING | Searched kiosk, self checkout | - | no | - |
| F39 | MRP ceiling | COMPLETE | Nobody can sell above MRP | `S/sales/pricing.service.ts:107`; `T/p2-mrp.test.ts`; `tests/e2e/p2-supermarket.spec.ts:96` | yes | Starter |

## G. Accounting and GST

The accounting screens need the `accounting` module: Growth, not Starter. On Starter the journals are still posted; the "Money" screen shows a summary (`T/p0-starter-accounts.test.ts:53-97`).

| # | Feature | Status | Finding | Evidence and tests | Phone | Plan |
|---|---|---|---|---|---|---|
| G1 | Chart of accounts | PARTIAL | About 50 default accounts, add and rename. No parent groups, no archive route, no opening balance field | `S/accounting/ledger.service.ts:8-57`; `S/accounting/accounting.routes.ts:39-65` | read only | Growth |
| G2 | Manual journals | COMPLETE | Corrected only by reversal | `S/accounting/accounting.routes.ts:111-148`; `T/books.test.ts`; `T/database.test.ts:215` | no | Growth |
| G3 | Double entry enforced | COMPLETE | Three layers: code check, commit-time database trigger, unique posting key | `S/accounting/ledger.service.ts:116-118`; `apps/api/prisma/constraints/accounting.sql:28-30`; `T/database.test.ts:112` | - | all |
| G4 | Automatic posting: sale, cost, return, exchange, receipt, purchase, purchase return, supplier payment, stock adjustment, expense, payroll, assets | COMPLETE | All inside the transaction of the document | posting keys at `S/sales/sales.service.ts:382,395,586,593,789`; `S/purchasing/purchase.service.ts:218,229,301,411`; `S/inventory/operations.service.ts:105-107`; `S/payroll/payroll.routes.ts:163,193`; `T/database.test.ts:215`; `T/operations.test.ts:29,82` | - | all |
| G5 | Opening balances of customers and suppliers | MISSING | Manual journals refuse the receivable, payable and inventory accounts, and no other route was found (searched opening balance, 3200, import). A shop that moves over cannot bring in old dues. Only opening stock and items can be imported | `S/accounting/accounting.routes.ts:127`; `S/inventory/operations.service.ts:105`; `S/catalog/catalog.routes.ts:380` | no | - |
| G6 | Receivables and receipts | COMPLETE | Oldest bill first, advances kept and used, owner-only cancel | `S/sales/sales.service.ts:753-829`; `T/p0-money.test.ts:215,361-391`; `T/p0-decisions.test.ts:203` | yes | Starter |
| G7 | Receivables ageing | PARTIAL | 0-30/31-60/61-90/90+ by bill date, not by due date. Bills have no due date. Ageing by credit days exists only in the report `dealer-dues` | `S/reports/reports.routes.ts:177-194`; `S/reports/wholesale-reports.ts:36-50`; `T/p4-customer-branches.test.ts:89` | yes (report) | dealer-dues: Professional |
| G8 | Payables and supplier payments | PARTIAL | Pays oldest first, once. Gap: money paid above the open bills, and a debit note on a bill already paid, are never applied to the next bill. The supplier balance is right, but later bills stay open and count as overdue | `S/purchasing/purchase.service.ts:309-313,396-405` (no advance logic in `createReceipt`, 80-233); `T/p0-money.test.ts:190,234`; `T/p2-cash.test.ts` | yes | Starter |
| G9 | Payables ageing report | MISSING | Due date is stored; the dashboard shows only total and overdue. Searched ageing, payables in reports | `S/purchasing/purchase.service.ts:210`; `S/reports/reports.routes.ts:36-62` | no | - |
| G10 | Bank reconciliation | COMPLETE | Import rows, auto-match, book bank-only lines. No bank feed | `S/accounting/books.routes.ts:196-376`; `W/money/BooksPages.tsx`; `T/books.test.ts:109`; `T/p0-money.test.ts:443` | no | Growth |
| G11 | Expenses | COMPLETE | Drawer link, void, repeat-safe. GST on expenses is shown apart and never claimed as credit | `S/accounting/accounting.routes.ts:178-228`; `T/p1-cash-drawer.test.ts:123-145`; `T/p0-decisions.test.ts:102` | yes | Starter |
| G12 | Profit and loss | COMPLETE | With branch filter | `S/accounting/statements.ts:63`; `T/p0-starter-accounts.test.ts:81` | yes | Growth |
| G13 | Balance sheet | COMPLETE | Checked around the year close | `S/accounting/statements.ts:78`; `T/books.test.ts:41-70` | no | Growth |
| G14 | Trial balance | COMPLETE | Asserted balanced in many tests | `S/accounting/statements.ts:48`; `T/billing.test.ts:9` | no | Growth |
| G15 | Cash flow | COMPLETE | Direct method by document kind; not split into operating, investing, financing | `S/accounting/statements.ts:96-118`; `T/p0-starter-accounts.test.ts:90` | no | Growth |
| G16 | Period lock | COMPLETE | Any posting dated in a locked period is refused | `S/accounting/ledger.service.ts:157-163`; `S/accounting/books.routes.ts:83`; `T/books.test.ts:93` | no | Growth |
| G17 | Year close and reopen | COMPLETE | Profit to retained earnings; reopen by reversal | `S/accounting/books.routes.ts:100-169`; `T/books.test.ts:41` | no | Growth |
| G18 | Accounts by branch | PARTIAL | Every statement can be filtered by branch, but payroll is posted without a branch, so branch profit leaves out salaries | `S/accounting/statements.ts:49-160`; `S/payroll/payroll.routes.ts:162-169` (no branchId) | no (phone shows all branches) | Growth |
| G19 | Cost centres | MISSING | Searched cost centre, cost_center. Projects have their own costing, a separate module | - | no | - |
| G20 | Fixed assets | COMPLETE | SLM and WDV, catch-up, disposal | `S/accounting/books.routes.ts:388-587`; `T/books.test.ts:26,164` | no | Growth |
| G21 | TDS | PARTIAL | A typed monthly amount for each employee, contractor TDS (194C) in construction, commission in real estate. Nothing on ordinary supplier bills | `P/payroll/index.ts`; `S/construction/construction.routes.ts:662`; `T/pack-gaps.test.ts:36,54` | no | - |
| G22 | TCS | MISSING | Searched tcs | - | no | - |
| G23 | GST summary | COMPLETE | Outward by rate and B2B/B2C, inward, net payable, CSV | `S/accounting/statements.ts:127-162`; `T/p0-money.test.ts:334`; `T/p0-decisions.test.ts:102` | no | Growth |
| G24 | GSTR-1 export | PARTIAL | Only the rate summary "GSTR-1 style" and a sales register with GSTIN. No table per invoice in portal form (B2B, B2CL, CDNR, documents issued), no JSON, no place-of-supply table, no nil or exempt split | `S/accounting/statements.ts:127-162,180-228`; `S/reports/reports.routes.ts:83` | no | Growth |
| G25 | GSTR-3B export | PARTIAL | The figures for net tax can be read from the summary; no 3B tables, no set-off between IGST, CGST and SGST | same | no | Growth |
| G26 | GSTR-2B matching | MISSING | Searched gstr, 2b | - | no | - |
| G27 | E-invoice (IRN, signed QR) | MISSING | Searched e-invoice, einvoice, irn | - | no | - |
| G28 | E-way bill | PARTIAL | The number is typed by hand (12 digits) or a reason is given; above a limit (default 50,000 rupees) dispatch is stopped without one. Not generated, no JSON | `S/sales/dispatch.routes.ts:108`; `apps/api/src/lib/context.ts:44`; `T/dispatch.test.ts:26` | no | wholesale module |
| G29 | HSN summary | UNTESTED | By HSN and rate, credit notes taken off. No unit code (UQC), and no test names it | `S/accounting/statements.ts:142-149` | no | Growth |
| G30 | Tally export | MISSING | Searched tally. CSV only | - | no | - |
| G31 | Input GST from suppliers without a GSTIN | **BROKEN** (reproduced) | A goods receipt takes the item's own GST rate and books input credit, without looking at the supplier's GSTIN or at whether the business itself is registered. Unless the user sets GST to 0 on every line, the supplier's bill total and the claimed credit are too high | `S/purchasing/purchase.service.ts:116` (`l.taxRate ?? p.taxRate`), posting 217-227; web copies the item rate `W/buy/lines.tsx:111`; phone `M/features/receiving/draft.ts:41`. No test found | same | Starter |

Nothing in the areas audited is sent to a government service (GST portal, e-invoice, e-way bill, EPFO, ESIC, income tax). The figures are prepared on screen and as CSV.

## H. CRM and loyalty

| # | Feature | Status | Finding | Evidence and tests | Phone | Plan |
|---|---|---|---|---|---|---|
| H1 | Customer profile | COMPLETE | Phone unique, GSTIN check, address, measurements, own fields | `S/crm/crm.routes.ts:21-109`; `W/sell/CustomersPage.tsx`; `T/p4-customer-branches.test.ts` | yes | Starter |
| H2 | Groups and classes | COMPLETE | Free-text group for all; dealer classes with terms | `S/crm/dealers.routes.ts:20-57`; `T/pack-advanced-wholesale.test.ts:33,216`; `tests/e2e/p8-wholesale.spec.ts:15` | yes | classes: Professional, closed |
| H3 | History and statement | COMPLETE | Running balance, limited to the user's branch. No sending | `S/crm/crm.routes.ts:40-86`; `T/p4-customer-branches.test.ts:33-73` | yes | Starter |
| H4 | Credit limit | COMPLETE | Enforced on the server, also at the same moment; limit 0 = no credit; a right allows more. Open orders count only on Professional | `S/sales/sales.service.ts:237-258`; `S/sales/orders.service.ts:40-46,128-134`; `T/database.test.ts:177`; `T/pack-wholesale.test.ts:85`; `T/pack-advanced-wholesale.test.ts:135,149` | yes | Starter |
| H5 | Credit days | PARTIAL | Stored and shown; used only in `dealer-dues`. No due date on the bill, no stop for overdue dues, no reminder | `S/reports/wholesale-reports.ts:36-50`; `S/sales/orders.service.ts:40-46` returns days, nothing blocks on them | part | dealer-dues: Professional |
| H6 | Outstanding | COMPLETE | Balance per customer follows the ledger | `S/accounting/ledger.service.ts:148-153`; `T/p0-money.test.ts:118` | yes | Starter |
| H7 | Prices per customer | COMPLETE | Wholesale tier (all), price lists (Growth), versions with approval and quantity steps (Professional) | `S/sales/pricing.service.ts:58-138`; `S/crm/price-lists.routes.ts:24-85`; `T/pack-wholesale.test.ts:27`; `T/pack-advanced-wholesale.test.ts:33-102` | yes | as stated |
| H8 | Messages to customers | MISSING | No email, SMS or WhatsApp from the business to its customers; the workshop module has a `wa.me` link typed by a person | `S/customization/notify.service.ts:37-46`; `W/workshop/shared.tsx:62` | no | - |
| H9 | Loyalty points | PARTIAL | Earned by one flat rate, taken back on return and void. Cannot be spent from any screen (F14). No expiry, no tiers, no liability in the books | `S/sales/sales.service.ts:276-283,337-338`; `apps/web/src/app/pages/settings-billing.tsx:90-91`; `T/p0-money.test.ts:409` | shows only | Starter |
| H10 | Rewards catalogue | MISSING | Searched reward | - | no | - |
| H11 | Coupons | PARTIAL | Only for the online shop; not at the counter | `S/ecommerce/ecommerce.routes.ts:181-199`; `T/ecommerce.test.ts:202`; `T/ecommerce-holds.test.ts:81` | no | ecommerce module, not on Growth |
| H12 | Gift vouchers and gift cards | MISSING | Searched gift, voucher | - | no | - |
| H13 | Store credit | PARTIAL | Given on return and kept safe to one customer; spending needs a screen (F14) | `S/sales/sales.service.ts:266-275`; `T/p0-money.test.ts:147,174` | shows only | Starter |
| H14 | Memberships and packages | PARTIAL | Only in the salon module | `S/salon/salon.routes.ts`; `T/salon.test.ts:58` | no | salon module |
| H15 | Segments | MISSING | Searched segment, rfm. Only a free-text group | - | no | - |
| H16 | Campaigns | MISSING | Searched campaign | - | no | - |
| H17 | Feedback | MISSING | Searched feedback: only generic custom forms, nothing for customer feedback | - | no | - |
| H18 | Leads | PARTIAL | Only in the real-estate module | `W/realestate/LeadsPage.tsx`; `S/realestate/realestate.routes.ts` | no | real-estate module |

## I. HRM and payroll (modules hrm and payroll: Growth, not Starter)

| # | Feature | Status | Finding | Evidence and tests | Phone | Plan |
|---|---|---|---|---|---|---|
| I1 | Employees | COMPLETE | Pay and bank details hidden without the payroll right | `S/hrm/hrm.routes.ts:92-197`; `T/once.test.ts:101` | yes | Growth |
| I2 | Attendance | PARTIAL | Marked by hand, with times and a month grid. No fingerprint device, no location, no own check-in found (searched biometric, geofence, latitude) | `S/hrm/hrm.routes.ts:209-265`; `W/people/AttendancePage.tsx`; `T/operations.test.ts:270` | yes | Growth |
| I3 | Work shifts and rosters | MISSING | Searched roster, shift pattern | - | no | - |
| I4 | Overtime | PARTIAL | Minutes are saved but payroll never reads them | `S/hrm/hrm.routes.ts:245`; `S/payroll/payroll.routes.ts:90` (selects status and note only); `S/payroll/payroll.service.ts:25-40` | no | Growth |
| I5 | Leave and holidays | PARTIAL | Request, approval, balance, attendance marks. No yearly credit or carry forward found (searched accrual, carry forward); all days in the range count | `S/hrm/hrm.routes.ts:135,267,272-357` (12 casual + 12 sick given once, when the employee is added); `S/hrm/leave.service.ts:20-39`; `T/operations.test.ts:270`; `T/hooks.test.ts:150` | yes | Growth |
| I6 | Salary structure | PARTIAL | One structure for the whole business; only the monthly amount differs per person | `S/payroll/payroll.routes.ts:43-64`; `packages/shared/test/payroll.test.ts:7,33` | no | Growth |
| I7 | Payroll run, approval, payment | COMPLETE | Draft, approve (books it in the month worked), pay; one run per month | `S/payroll/payroll.routes.ts:78-199`; `T/operations.test.ts:270`; `T/p0-money.test.ts:473-485` | no | Growth |
| I8 | Payslips | COMPLETE | Print or PDF on web; not sent to the employee | `W/people/PayrollPage.tsx:203-259`; `T/hr-completeness.test.ts:96` | no | Growth |
| I9 | PF, ESI, professional tax | PARTIAL | Calculated by settings and booked. One professional-tax table for all states. No ECR, ESI or other filing file | `P/payroll/index.ts`; `packages/shared/test/payroll.test.ts:14-28` | no | Growth |
| I10 | Income tax (TDS) on salary | PARTIAL | A typed amount per employee. No tax calculation, declarations, 24Q or Form 16 | `S/payroll/payroll.routes.ts:104,155` | no | Growth |
| I11 | Salary advances | COMPLETE | One open advance each, recovered in payroll | `S/payroll/payroll.routes.ts:208-225,171-179`; `T/hr-completeness.test.ts:236` | no | Growth |
| I12 | Expense claims of staff | COMPLETE | Approval, paid directly or with salary | `S/hrm/reimbursements.routes.ts`; `T/hr-completeness.test.ts:50-162` | no | Growth |
| I13 | Reviews | COMPLETE | Self, reviewer, final | `S/hrm/reviews.routes.ts`; `T/hr-completeness.test.ts:178` | no | Growth |
| I14 | Exit and full and final settlement | COMPLETE | Gratuity, leave, notice, advance | `S/hrm/exits.routes.ts`; `T/hr-completeness.test.ts:236,308` | no | Growth |
| I15 | Bank file for salaries | MISSING | Not seen in the payroll routes; payment only books a journal | `S/payroll/payroll.routes.ts:185-199` | no | - |


# Part C: Reports, documents, plans, integrations, phone, technical

## J. Reports and analytics

| Feature | Status | Finding | Evidence |
|---|---|---|---|
| J1 Sales register | **BROKEN** (read, not reproduced) | Reads at most 20,000 bills, oldest first, and adds the totals from those rows. No message says that rows are missing. The web page calls it "the basis for GSTR-1". A shop with 55 bills a day passes the cap in a one-year report. The separate GST summary is summed in SQL and has no cap | `apps/api/src/modules/reports/reports.routes.ts:76` (`take: 20000`), `:81-87` totals; `apps/web/src/app/modules/sell/ReportsPage.tsx:18,160`; no hit for a truncation notice in web or phone. Tested only for CSV and rights: `apps/api/test/operations.test.ts:336,357` |
| J2 Item sales with margin | UNTESTED | Grouped in SQL, cost and margin only with the cost right. No test names the route `item-sales` | `reports.routes.ts:90-115` |
| J3 Collections, cashiers, category, brand, hour, offers | COMPLETE | SQL reports with branch scope | `reports.routes.ts`, `trade-reports.ts`; tests `operations`, `p1-cash-drawer`, `p1-industries`, `p2-offers`, `items-speed` |
| J4 Purchase register | UNTESTED | Built, no row limit, no test names it | `reports.routes.ts:155-161` |
| J5 Stock value, slow stock, reorder, expiry, batches, losses, age of stock | COMPLETE | | `stock-trade-reports.ts`; tests `items-speed`, `p2-packs`, `p4-large-catalogue`, `p1-industries`, `pack-dairy`, `pack-speed` |
| J6 Finance statements | COMPLETE | Trial balance, profit and loss, balance sheet, cash flow, GST summary with HSN, from journals | `apps/api/src/modules/accounting/statements.ts`; tests `books`, `p0-money`, `jobs` ("builds financial statement CSVs on the server"), `p2-access` |
| J7 Customer dues and ageing | PARTIAL | Ages from the bill date, not the due date; all open bills are read into memory. Dealer dues use the agreed credit days (separate report, Professional) | `reports.routes.ts:179-194`; tests `p4-customer-branches`, `pack-advanced-wholesale` |
| J8 Supplier reports | PARTIAL | "Suppliers compared" exists. No payables ageing report; the dashboard shows only total and overdue | `reports.routes.ts:36-38`; report list in `ReportsPage.tsx`; no "payables" report found |
| J9 Branch report | PARTIAL | Sales, tax and expenses by branch. Branches without a sale are left out. No profit per branch in this report; statements can be limited to a branch | `reports.routes.ts:196-213`; `statements.ts:33` |
| J10 Profitability | PARTIAL | By item, category, brand, dealer and whole business. The separate `margins` report shows only for trades that list it. No profit by branch, cashier or customer (other than dealers) found | `trade-reports.ts:19-30`, `wholesale-reports.ts`; `apps/mobile/src/features/reports.ts` |
| J11 Dashboard and personal layout | COMPLETE | Widgets per person, limited by rights | `customization.routes.ts:343-366`; test `customization` ("saves a personal dashboard limited to widgets the user may see") |
| J12 CSV export | **BROKEN** (reproduced) | Works, formula-safe, background export for larger ones. Dates are written in UTC, so a bill made between 00:00 and 05:30 India time carries the day before in the file; the screen and the period filter use India time. No test covers it | `apps/api/src/lib/csv.ts:6` (`toISOString().slice(0,10)`), fed by `reports.routes.ts:80` (`date: r.date`), process time zone set in `config.ts:9`; tests `jobs`, `operations` |
| J13 Excel and PDF export of reports | MISSING | No xlsx or PDF library in any package.json. Bills can be printed; reports cannot be saved as Excel or PDF by the app | search `xlsx|exceljs|pdfkit|puppeteer|jspdf` in all package.json |
| J14 Scheduled reports by mail | MISSING | 12 schedules exist, none sends a report | `apps/api/src/modules/jobs/schedules.ts` |
| J15 Custom report builder | MISSING | `analytics.advanced` is `planned`; the server refuses it in a plan | `packages/shared/src/entitlements/index.ts` |
| J16 AI | MISSING | `ai.assistant`, `ai.ocr` are `planned`. No AI service call found | search `openai|anthropic|gemini|ocr` |

## K. Documents and workflows

| Feature | Status | Finding | Evidence |
|---|---|---|---|
| K1 Attachments on records | COMPLETE | Web: customer, bill, claim, employee, online order, supplier, item, goods receipt. Versions, folders, soft delete, type check by content | `documents.routes.ts`, `sniff.ts`; test `documents` (4 cases), `storage-security` |
| K2 File access | COMPLETE | Needs the document right and the right to the parent record and branch. Links are signed, last 5 minutes and check rights again when opened | `documents.routes.ts` `parentAccess`, `verifyLink`, `/files/:token`; test "requires access to the parent record and never crosses tenants" |
| K3 Approval workflows | PARTIAL | Only purchase orders and leave can be held. Bills, discounts, expenses, credit and stock corrections cannot. 7 triggers in all. Price list versions and transfers have their own approval steps | `packages/shared/src/customization/index.ts:323-352` (`blockable: true` for 3 triggers); `workflow.service.ts` handlers; tests `customization`, `hooks` |
| K4 In-app notifications | COMPLETE | Bell, live push over socket to open pages | `notify.service.ts:73-117`; test `customization` ("notifies through the bell") |
| K5 Mail | PARTIAL | Works with Brevo or SMTP, for the business's own users only. All businesses share 300 mails a day; alerts may use two thirds, one business a sixth (50). A mail still queued when the process dies hard is never sent: nothing picks up old `queued` rows | `render.yaml` `MAIL_DAILY_LIMIT`; `notify.service.ts:105,118-126`; tests `delivery`, `system-mail` |
| K6 WhatsApp alerts | PARTIAL | Meta Cloud adapter for own users is built and tested. `render.yaml` has no WhatsApp setting, so on live alerts should be "skipped: not configured". No message to customers (bill, reminder) | `delivery.adapters.ts`; test `delivery`; `render.yaml` |
| K7 Phone push | MISSING | No `expo-notifications`; a closed app gets nothing | `apps/mobile/package.json` |
| K8 SMS | MISSING | `messages.sms` is `planned` | `entitlements/index.ts` |
| K9 Audit log | PARTIAL | Append-only by database rights, searchable. Each entry can hold the changes. No export route found | `core/admin.routes.ts:64-79`; `prisma/rls.sql`; test `tenancy` ("keeps the audit trail append-only") |
| K10 Background jobs | PARTIAL | 12 schedules with leases and retries. Without Redis they live in the one process, rest after 10 idle minutes and stop while Render sleeps | `lib/jobs/queue.ts`, `idle.ts`; tests `jobs`, `jobs-rest` |
| K11 Background exports after a crash | **BROKEN** (read, not reproduced) | A run left `queued` or `running` is never reset. A user with 5 such runs is refused every new export ("You already have 5 exports in progress"). A normal stop waits 10 s for jobs, so this needs a crash, out-of-memory stop, or a long export | `runs.service.ts:67-68`; every use of `jobRun.` listed, none closes old runs; `queue.ts:227-240` |

## L. SaaS

Guard: `packages/shared/src/permissions/evaluate.ts` (module active, then plan, then role, then branch), called by `requirePermission` in `apps/api/src/middleware/auth.ts` on data read fresh for every request.

| Feature | Status | Finding | Evidence |
|---|---|---|---|
| L1 Plan catalogue | COMPLETE | Database record, drafts, publishing by name, own copy per subscription | `platform/plans.ts`, `catalogue.routes.ts`; test `p5-entitlements` |
| L2 Server enforcement | COMPLETE | See the guard list below | tests `p5-entitlements`, `rbac`, `p5-public-api` |
| L3 Trial | COMPLETE | 14 days, reminders, closes afterwards | `lib/subscription.ts`; tests `billing`, `system-mail`, `p5-entitlements` |
| L4 Online payment | PARTIAL | Razorpay orders, signature, webhook, repeat checks, refunds and disputes are built with 40+ cases against a fake Razorpay. Not proven with real money. The website itself says that paying online is not open: `ONLINE_PAYMENTS_LIVE = false`. The server refuses real money until the seller details are real | `razorpay.ts`, `online-payments.service.ts`; `apps/web/src/home/pricing/content.ts:24`; `docs/launch/IMPLEMENTATION_BACKLOG.md:30` "Waiting" |
| L5 Renewal | PARTIAL | Renewal invoice, 7 days grace, suspension and return are built. No automatic charge: no mandate or subscription call to Razorpay, so each customer pays by hand every month | `billing.service.ts`; search `mandate|autopay|/subscriptions` empty; test `saas-billing` ("renews at period end exactly once") |
| L6 Upgrade, downgrade, credit, cancellation | COMPLETE | Obstacles listed first, proration, cancel at period end | tests `saas-billing`, `p5-payment-first`, `p5-entitlements` |
| L7 Add-ons and paid modules | PARTIAL | Engine complete. Industry packs cannot be bought: `INDUSTRY_PACKS_READY = false` | `packages/shared/src/billing/plans.ts:6`; test `p5-entitlements` |
| L8 Usage limits | COMPLETE | Users, branches, locations, storage and API calls are enforced; workflow runs, mail, WhatsApp are only counted | `core/limits.ts`, `documents/room.ts`, `public-api.routes.ts:88` |
| L9 Billing history | COMPLETE | Gap-free numbers, unchangeable invoices | test `saas-billing` ("numbers invoices gap-free", "keeps an issued invoice immutable") |
| L10 Tenant separation | COMPLETE | Code guard and database rules | test `tenancy` (12 cases) |
| L11 Closing a business | PARTIAL | Request and reminder are built; erasing is a script a person must run | `closure-watch.ts:9`, `scripts/purge-closed.ts`; test `account-deletion` |

### Plan matrix (code seed `apps/api/src/scripts/seed.ts:70-92`, `apps/api/setup/catalogue.example.json`, `APPROVED_FEATURES`)

| | Starter | Growth | Professional | Enterprise |
|---|---|---|---|---|
| Month / year | 999 / 9,990 | 1,999 / 19,990 | 3,999 / 39,990 | seed only 9,999 / 99,990; not in the set-up file; docs: by agreement |
| Trial days | 14 | 14 | 14 | 30 (seed) |
| Users / branches / stock locations | 3 / 1 / 2 | 15 / 5 / 10 | 30 / 10 / 20 | 200 / 50 / 100 (seed) |
| Modules | catalog, crm, inventory, pos, purchasing | + accounting, hrm, payroll, projects, documents, wholesale | as Growth | accounting, hrm, payroll, projects, documents, all industry packs |
| Switches | none | phone app, purchase orders, price lists, sales orders, approval workflows | + advanced wholesale, public API, webhooks | as Professional |
| Storage, workflow runs, mail, WhatsApp | no limit | no limit | no limit, API calls no limit | no limit |
| Self-service | yes | yes | yes | no |

Every plan also gets the modules of the business's own trade (`includedModulesFor`). Expenses and the money summary work without the accounting module (`EVERYDAY_MONEY`).

**Different on live (docs claim, not checked):**
- `docs/professional-wholesale/08-RELEASE-EVIDENCE.md:18`: Starter and Growth on sale, Professional not, Footwear and Dairy closed. An auto-memory note says Dairy was opened on 31 December 2026; that note is newer and is not proof either.
- `01-PLANS.md`: the Growth additions (payroll, projects, price lists, sales orders, wholesale) are prepared but not on the live record. A live Growth customer therefore does not have what the code's Growth plan has.
- `01-PLANS.md` also says that a Growth customer who agreed on 2,499 keeps that price.
- 11 features are `planned` and refused in a plan: automation.advanced, analytics.advanced, portal.customer, portal.supplier, industry.additional_pack, ai.assistant, ai.ocr, messages.sms, infrastructure.dedicated, branding.white_label, support.priority.

### Guard coverage

A script of mine read 836 route definitions as text. No unguarded business route was found among those it flagged and I opened.
- Tenant routes with sign-in only, by design: `/account/*`, `/exports` and `/job-runs*` (right checked inside), `/plan-offers/*`, `/settings/trade`, `/support/*`. `/custom-fields/:entity`, workshop estimate and purchase order actions choose the right inside the handler (`customization.routes.ts:160`, `automobile.routes.ts:517`, `purchasing.routes.ts:205`).
- Platform routes: `platformRouter.use(authenticatePlatform)` at `platform.routes.ts:109`; changes ask for a staff role.
- Not enforced as a limit: mail, WhatsApp, workflow runs. `automation.approvals` is checked when a workflow is saved (`config.service.ts:45`), not when it runs.
- The scan is a text search, not a proof.

## M. Integrations

| Feature | Status | Finding | Evidence |
|---|---|---|---|
| M1 Public API | PARTIAL | 8 endpoints with keys, scopes and logs. Only `POST /customers` writes; no orders, bills or stock can be sent in. Professional only | `integrations/public-api.routes.ts`; test `p5-public-api` |
| M2 Webhooks | COMPLETE | Signed, 7 tries, switched off after repeated failure, private addresses refused | `webhooks.service.ts`, `webhook-send.ts`; test `p5-public-api` |
| M3 Own online shop | PARTIAL | Shop, orders, stock holds, cash on delivery. No online payment by shoppers: the gateway is a stub | `ecommerce/payment-gateway.ts:4,25-39`; tests `ecommerce`, `ecommerce-holds` |
| M4 Shopify, WooCommerce, Amazon, Flipkart | MISSING | No connector | search of those names; only the storage library and comments match "Amazon" |
| M5 Subscription payment gateway | see L4 | Counted there | |
| M6 Couriers | MISSING | Courier name and number are typed in. No Shiprocket or Delhivery call; Delhivery is demo data | `ecommerce.service.ts:340`; `scripts/seed/orgs/kanchi.ts:133` |
| M7 Tally | MISSING | No match for "tally" in api, web, phone, shared | search |
| M8 GST services (e-invoice, e-way bill, GSTR filing) | MISSING | The dispatch page asks for an e-way bill number above a value; the number is typed in. No IRN, QR or portal link, no GSTR file | `sales/dispatch.routes.ts:108,187`; search `irn|gsp|einvoice` |
| M9 WhatsApp to customers | MISSING | Only a `wa.me` link in the workshop | `apps/web/src/app/modules/workshop/shared.tsx:62` |
| M10 Imports | PARTIAL | Items and bank statements from CSV. No import of customers, suppliers, opening dues, price lists or old bills; no Excel | `catalog.routes.ts:380`, `books.routes.ts:215`; no other import route |

## N. Phone app

The app is not in the stores: `APP_IN_STORES = false` (`apps/web/src/home/pricing/content.ts:19`). It needs Growth or higher (`mobile.access`). Tests here mean jest tests with a faked server.

| Feature | Status | Finding | Evidence |
|---|---|---|---|
| N1 Billing, scan, return, exchange, cash shift | COMPLETE | Offers and serial numbers included; the batch is chosen by the server, not on the phone | `app/pos/*`, `features/sales/*`; tests `sale`, `cart-draft`, `cash-shift`, `sides` |
| N2 Items, photos, sizes, packs | COMPLETE | | `app/products/*`; tests `items`, `supermarket` |
| N3 Receiving with bill photos, purchase orders | COMPLETE | | `features/receiving/*`, `features/orders/*`; tests `receiving`, `orders` |
| N4 Stock, transfers, corrections, quarantine | PARTIAL | No stock count on the phone. A direct send of serial-numbered items is not possible; asking for them is | `app/stock/transfer-new.tsx:37,47`; test `stock` |
| N5 Sales orders, dealers, price lists | COMPLETE | No quotations | `features/wholesale.tsx`, `dealers.tsx`; tests `dealers`, `trade-packs` |
| N6 Approvals | COMPLETE | | `apps/mobile/src/app/(tabs)/approvals.tsx`; test `ui` (opens and reads an approval) |
| N7 Reports | PARTIAL | 35 reports on screen; no export from the phone found. Same 20,000 row cap | `features/reports.ts` |
| N8 Staff: attendance, leave, claims | PARTIAL | No payroll, no adding staff | `app/attendance.tsx`, `leave`, `claims` |
| N9 Offline | PARTIAL | Drafts and one unanswered bill, receipt or order are kept and sent again safely. Without a network nothing can be sold: "You are offline. Nothing was sent." The web till has no offline mode either | `lib/outbox.ts`, `lib/kept.ts`, `api/client.ts` (`send`); no service worker in `apps/web`; tests `sale`, `cart-draft` |
| N10 Printing | PARTIAL | Plain A4 bill through the phone's print window and PDF sharing. No receipt printer and not the business's own print layout | `features/sales/share.ts:13-53` |
| N11 Push | see K7 | Counted there | |
| N12 Forced or suggested update | MISSING | No minimum version check and no over-the-air update | search `minVersion|expo-updates` |

Web only: quotations, stock counts, dispatch, item import, labels, print design, payroll, projects, full accounts, users, roles, most settings, online orders and all packs other than retail, supermarket, electronics, footwear and dairy.

## O. Technical and security

| Area | Status | Finding | Evidence |
|---|---|---|---|
| O1 Schema | COMPLETE | 295 models, money as whole paise, quantities in thousandths, keys that include the business | `apps/api/prisma/schema`; tests `database`, `tenancy` |
| O2 Speed of queries | PARTIAL | About 750 indexes. Text search uses none, by choice. 649 `findMany`, 278 without `take` or an id list (heuristic; many are small tables). No row limit: purchase register, customer dues. Trial balance and balance sheet add up the whole journal each time | `lib/list.ts`; `reports.routes.ts:157,181`; `statements.ts:33-46` |
| O3 Money safety | COMPLETE | Transactions, retry after conflicts, guarded updates, a bill sent twice is saved once | `db/client.ts`; tests `once`, `p0-money`, `p4-integrity`, `numbering` |
| O4 API versions | PARTIAL | `/api/v1` only; `openapi.json` 0.1.0 with 870 operations. Nothing tells an old phone app to update | `app.ts`; N12 |
| O5 Validation and errors | COMPLETE | zod, one error form, request number | `app.ts:177`; tests `patch`, `logged-request` |
| O6 Tenant rules in the database | COMPLETE | Every table with a required business id has a rule. Without one: 12 platform tables plus sessions, platform_audit_logs, dedicated_deployments. The app role is made NOSUPERUSER NOBYPASSRLS and `hosted-db.mjs check` verifies it. The rules do not bind the owner role (no FORCE), and the app role may set `app.bypass` itself, so an SQL injection could switch them off | `prisma/rls.sql`; `scripts/hosted-db.mjs`; tests `tenancy`. The server does not check its own role at start |
| O7 Bypass in code | COMPLETE | 52 lines call `withoutTenant`, each with a reason | search |
| O8 Rate limits | PARTIAL | In memory; reset by every restart. Not shared if a second server is added | `middleware/security.ts` |
| O9 Sign-in | PARTIAL | argon2id, 15 minute tokens, lock after 5 wrong passwords, reset by mail. No second factor for business owners; only TeamGoDevs staff have it | `auth.routes.ts`; `core.prisma:25-31` (PlatformUser); tests `auth`, `p0-staff-mfa` |
| O10 Session renewal | **BROKEN** (reproduced) | The second use of a renewal token ends the whole session, with no allowance. Two browser tabs that start together send the same cookie: one wins, the other ends both. Tabs do not wait for each other. A phone that loses the answer to a renewal is signed out at its next one. The project's own paper lists it as open | `lib/auth-tokens.ts:108-127`; `apps/web/src/lib/api.ts:78-104` (one at a time only inside a tab; no `navigator.locks`); test `auth` "only one of two concurrent refreshes" shows the 200/401; `docs/execution/SPRINT_1_TEST_RESULTS.md:46` |
| O11 Logs and alerts | PARTIAL | Structured logs without passwords. No error tracker, metrics or alert in the code | search `sentry|prometheus|opentelemetry|datadog` |
| O12 Backup and restore | PARTIAL | Encrypted backup and restore scripts, tested in CI on an empty system. The nightly job runs only if `BACKUP_ENABLED` is set; docs say it is not. Files in the bucket have no second copy (docs claim) | `.github/workflows/backup.yml:21`; `docs/infrastructure/NIGHTLY_BACKUP.md`, `DATABASE_BACKUPS.md`, `SEVALLA_R2_AUDIT.md:11` |
| O13 CI and release | PARTIAL | Strong checks. But a merge to main published the server by itself on 27 December although `render.yaml` says off, so code can go live before its database step | `.github/workflows/ci.yml`; `render.yaml` `autoDeployTrigger`; `08-RELEASE-EVIDENCE.md:22` |
| O14 Migrations | COMPLETE | 23. A search for DROP COLUMN, RENAME and SET NOT NULL finds none, so they mostly add. With businesses in the database all waiting ones run in one transaction after a backup younger than 24 hours. There is no automatic way back; `undo-release.sql` is by hand | `scripts/hosted-db.mjs`; `docs/professional-wholesale/undo-release.sql` |
| O15 Packages | PARTIAL | `pnpm audit --audit-level high` in CI. Very new major versions everywhere (Prisma 7, React 19, Vite 8, Expo 58) | `ci.yml` |
| O16 Hot spots | PARTIAL | billing.service.ts 1,329 lines, realestate.routes.ts 1,002, construction.routes.ts 926, hotel.routes.ts 908, sales.service.ts 835, PosPage.tsx 745 | line counts |

Connections: outside a transaction every tenant query is its own transaction, and `loadTenantAuth` alone reads the business, user, subscription, modules, add-ons and overrides on each request (`middleware/auth.ts:49-80`, `db/client.ts`). The pool on Render is 10. Single points of failure: one API process, one database, one file bucket, one mail account, one person's computer for backups.
