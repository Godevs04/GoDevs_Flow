# 03. Feature matrix

Path prefixes and the meaning of "confirmed" are defined in [report 02](02-REPOSITORY-INVENTORY.md). Defects marked F1 to F20 are described in [report 07](07-SECURITY-AND-PERFORMANCE-AUDIT.md).

**Status values:** Fully implemented, Partially implemented, UI only, Backend only, Mock or placeholder, Missing. "Fully implemented" means the screen, API and database are connected in code; it does not mean defect-free.

**Priority:** P0 before any paying customer; P1 before broad self-service launch; P2 competitive need; P3 later.

## Core

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| Organisation settings | Partially implemented | `WEB/pages/SettingsPage.tsx:23` | `API/core/org.routes.ts:35` | Time zone and currency are stored but not used by the business logic; industry cannot be changed | P2 |
| Branches | Fully implemented | `WEB/pages/BranchesPage.tsx:37` | `API/core/org.routes.ts:55` | Restoring an archived branch skips the plan limit | P1 |
| Warehouses | Partially implemented | `WEB/pages/BranchesPage.tsx:95` | `API/core/org.routes.ts:89` | Editing and archiving exist only in the API | P2 |
| Users | Partially implemented | `WEB/pages/UsersPage.tsx:50` | `API/core/users.routes.ts:54` | **No password change or reset for anyone**; no email invitation; re-enabling a user skips the plan limit | P0 |
| Roles and permissions | Fully implemented | `WEB/pages/RolesPage.tsx:137` | `API/core/users.routes.ts:151` | Same 25 roles for every industry | P2 |
| Dashboard | Fully implemented | `WEB/pages/HomePage.tsx:185` | `API/reports/reports.routes.ts:69` | Margin ignores returns; same widgets for every industry | P1 |
| Notifications | Partially implemented | `WEB/modules/customize/NotificationBell.tsx:23` | `API/customization/notify.service.ts:78` | No push or SMS; email and WhatsApp need accounts; staff only, never customers | P1 |

## Accounting

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| Chart of accounts | Partially implemented | `WEB/modules/money/AccountsPage.tsx:20` | `API/accounting/accounting.routes.ts:33` | Archiving, groups | P2 |
| General ledger | Partially implemented | `WEB/modules/money/AccountsPage.tsx:128` | `API/accounting/accounting.routes.ts:62` | Wrong closing balance above 2,000 lines (F1); paging | P0 |
| Journals | Fully implemented | `WEB/modules/money/JournalsPage.tsx:26` | `API/accounting/accounting.routes.ts:88` | Recurring journals | P2 |
| Double entry | Fully implemented | `WEB/modules/money/JournalsPage.tsx:134` | `API/accounting/ledger.service.ts:105`; `apps/api/prisma/constraints/accounting.sql:17` | None | n/a |
| Accounts payable | Partially implemented | `WEB/modules/buy/SuppliersPage.tsx:141` | `API/purchasing/purchase.service.ts:244` | Ageing report, payment correction, bill selection, use of advances | P1 |
| Accounts receivable | Partially implemented | `WEB/modules/sell/ReportsPage.tsx:23` | `API/reports/reports.routes.ts:222` | Ageing by due date, receipt correction, reminders, use of advances | P1 |
| Bank reconciliation | Partially implemented | `WEB/modules/money/BooksPages.tsx:44` | `API/accounting/books.routes.ts:215` | File upload, split matching, sign-off (F16) | P2 |
| GST summary | Partially implemented | `WEB/modules/money/FinancialsPage.tsx:235` | `API/accounting/statements.ts:120` | Expense input credit is left out (F10); voids alter past months (F7) | P0 |
| GSTR-1 / GSTR-3B files | Missing | None | None | Portal files, 2B matching | P1 |
| E-invoice (IRN) | Missing | None | None | Provider, IRN and QR, cancellation | P1 |
| E-way bill | Partially implemented | `WEB/modules/sell/DispatchPage.tsx:152` | `API/sales/dispatch.routes.ts:108` | Number is typed by hand; no generation | P2 |
| Financial reports | Fully implemented | `WEB/modules/money/FinancialsPage.tsx:47` | `API/accounting/statements.ts:41` | Comparisons, branch view | P2 |
| Cash flow statement | Fully implemented | `WEB/modules/money/FinancialsPage.tsx:170` | `API/accounting/statements.ts:90` | Operating/investing/financing split, forecast | P3 |
| Fixed assets | Fully implemented | `WEB/modules/money/BooksPages.tsx:350` | `API/accounting/books.routes.ts:427` | Credit purchase creates no bill | P3 |
| Expenses | Fully implemented | `WEB/modules/money/ExpensesPage.tsx:31` | `API/accounting/accounting.routes.ts:145` | Approval before posting, unpaid expenses | P2 |
| Budgets, cost centres | Missing | None | None (project budgets only) | All | P2 |
| Multi-currency | Missing | Label only: `WEB/pages/SettingsPage.tsx:94` | None | Rates, foreign documents, gain and loss | P3 |

## Sales and CRM

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| Quotations | Fully implemented | `WEB/modules/sell/QuotationsPage.tsx:44` | `API/sales/quotations.routes.ts:99` | "Sent" is only a status; discount defect in the API (F11) | P1 |
| Sales orders | Missing | None | None (online orders only) | Order, reservation, part delivery | P1 |
| Invoices | Fully implemented | `WEB/modules/sell/SalesPages.tsx:35` | `API/sales/sales.routes.ts:38` | Emailing, server-made PDF | P1 |
| Customer payments | Partially implemented | `WEB/modules/sell/SalesPages.tsx:306` | `API/sales/sales.service.ts:537` | Correction route (F6), online payment | P0 |
| Returns and credit notes | Partially implemented | `WEB/modules/sell/SalesPages.tsx:232` | `API/sales/sales.service.ts:365` | Defects F2 to F4 | P0 |
| Recurring invoices | Missing | None | None | All | P2 |
| Customers | Fully implemented | `WEB/modules/sell/CustomersPage.tsx:39` | `API/crm/crm.routes.ts:42` | Bulk import | P1 |
| CRM pipeline, activities, campaigns | Missing | None | None (leads exist in the real-estate pack only) | All | P2 |
| Customer portal | Missing | None | None (online order tracking only) | All | P2 |

## Inventory and purchasing

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| Products and variants | Fully implemented | `WEB/modules/stock/ProductsPage.tsx:48` | `API/catalog/catalog.routes.ts:126` | Bulk import, barcode label printing | P1 |
| Categories | Fully implemented | `WEB/modules/stock/CategoriesPage.tsx:24` | `API/catalog/catalog.routes.ts:22` | Hierarchy | P3 |
| Stock movements and ledger | Fully implemented | `WEB/modules/stock/MovementsPage.tsx:37` | `API/inventory/inventory.routes.ts:60` | None | n/a |
| Stock on hand | Fully implemented | `WEB/modules/stock/StockPage.tsx:31` | `API/inventory/inventory.routes.ts:28` | Loads all matching products, then pages in memory | P1 |
| Adjustments, counts | Fully implemented | `WEB/modules/stock/AdjustmentsPage.tsx:27` | `API/inventory/inventory.routes.ts:133` | Approval; branch check on counts (S5) | P1 |
| Transfers | Fully implemented | `WEB/modules/stock/TransfersPage.tsx:29` | `API/inventory/inventory.routes.ts:154` | Short receipt; branch check (S5) | P1 |
| Purchase requisitions | Missing | None | None (construction pack only) | All | P3 |
| Purchase orders | Fully implemented | `WEB/modules/buy/PurchaseOrdersPage.tsx:43` | `API/purchasing/purchasing.routes.ts:130` | Emailing; over-receipt control (F8) | P1 |
| Suppliers | Fully implemented | `WEB/modules/buy/SuppliersPage.tsx:40` | `API/purchasing/purchasing.routes.ts:36` | Bulk import | P1 |
| Goods receipt | Fully implemented | `WEB/modules/buy/PurchasesPage.tsx:147` | `API/purchasing/purchase.service.ts:86` | Correction route; separate supplier bill | P1 |
| Supplier portal | Missing | None | None | All | P2 |

## People

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| Employees | Fully implemented | `WEB/modules/people/EmployeesPage.tsx:34` | `API/hrm/hrm.routes.ts:83` | Encryption of bank and identity numbers | P1 |
| Attendance | Partially implemented | `WEB/modules/people/AttendancePage.tsx:37` | `API/hrm/hrm.routes.ts:200` | Self check-in, device or location input | P2 |
| Leave | Partially implemented | `WEB/modules/people/LeavePage.tsx:23` | `API/hrm/hrm.routes.ts:263` | Employee self-service; branch limits | P1 |
| Payroll | Fully implemented | `WEB/modules/people/PayrollPage.tsx:53` | `API/payroll/payroll.routes.ts:60` | Month of posting (F18), negative net pay (F19), bank file | P1 |
| Payslips | Partially implemented | `WEB/modules/people/PayrollPage.tsx:209` | `API/payroll/payroll.routes.ts:172` | Browser print only; no email or "my payslips" | P1 |
| Self-service | Partially implemented | `WEB/modules/people/ReimbursementsPage.tsx:32` | `API/hrm/reimbursements.routes.ts:48` | Claims and own reviews only | P2 |
| Approvals | Fully implemented | `WEB/modules/customize/ApprovalsPage.tsx:27` | `API/customization/workflow.service.ts:219` | Ordered multi-step approval | P2 |
| PF, ESI, TDS files | Missing | None | Calculation only: `SHARED/payroll/index.ts:98` | All filing formats | P2 |

## Other functionality

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| POS billing | Fully implemented | `WEB/modules/sell/pos/PosPage.tsx:571` | `API/sales/sales.service.ts:123` | Draft bill lost on reload; duplicate-sale risk (F5) | P0 |
| POS held bills | UI only | `WEB/modules/sell/pos/PosPage.tsx:48` | None | Server storage; shared-browser leak (S4) | P0 |
| POS offline | Missing | None | None | All | P2 |
| Cash shifts | Partially implemented | `WEB/modules/sell/RegistersPage.tsx:22` | `API/sales/sales.routes.ts:141` | Refunds missing from drawer count (F2) | P0 |
| Workflow automation | Partially implemented | `WEB/modules/customize` | `API/customization/workflow.service.ts:68` | 7 triggers, 4 actions; no visual builder, schedule, webhook, branching or retry | P2 |
| Documents | Fully implemented | `WEB/modules/documents/DocumentsPage.tsx:26` | `API/documents/documents.routes.ts:157` | Content search, storage limits | P2 |
| Reports | Partially implemented | `WEB/modules/sell/ReportsPage.tsx:16` | `API/reports/reports.routes.ts:135` | Custom and scheduled reports, paging | P2 |
| Global search | Missing | Screen names only: `WEB/AppShell.tsx:100` | None | Record search | P2 |
| Bulk data import | Missing | Bank statement only | `API/accounting/books.routes.ts:215` | Products, customers, suppliers, opening balances | P0 |
| Online shop | Partially implemented | `WEB/modules/online/StorefrontPage.tsx:206` | `API/ecommerce/storefront.routes.ts:34` | Online payment is a placeholder (`API/ecommerce/payment-gateway.ts:25`); courier link | P1 |
| Integration marketplace | Missing | The "marketplace" sells GoDevsFlow modules only | `API/platform/tenant-billing.routes.ts:157` | All connectors | P2 |
| Public API, keys, webhooks | Missing | None | None | All | P2 |
| AI assistant and insights | Missing | None | None | All | P3 |
| OCR and smart documents | Missing | None | None | All | P3 |
| Mobile app | Partially implemented | `apps/mobile/src/app` | Same API | Industry screens, push, Android build, device tests | P1 |

## SaaS platform

| Feature | Current status | Frontend evidence | Backend evidence | Missing work | Priority |
|---|---|---|---|---|---|
| Registration and automatic workspace | Fully implemented | `WEB/auth-pages.tsx:160` | `API/core/onboarding.service.ts:22` | Email verification | P1 |
| Guided onboarding | Partially implemented | `WEB/pages/HomePage.tsx:26` | None | Four-link checklist; modules are not switched on | P0 |
| Subscription changes and renewals | Fully implemented | `WEB/pages/SubscriptionPage.tsx:94` | `API/platform/billing.service.ts:341` | See report 05 | P0 |
| Online subscription payment | Mock or placeholder | `WEB/pages/SubscriptionPage.tsx:282` | `API/platform/payment-adapters.ts:41` | Gateway, webhooks, automatic confirmation | P0 |
| Platform console | Partially implemented | `apps/web/src/platform/pages` | `API/platform/platform.routes.ts` | Staff management, usage, health, jobs, announcements | P1 |
| Dedicated customer deployments | Mock or placeholder | `apps/web/src/platform/pages/OpsPages.tsx:206` | `API/platform/platform-ops.routes.ts:307` | A register only; nothing is created or routed | P2 |

## Documentation that does not match the code

- `docs/08-implementation-checklist.md` lists "Barcode labels and scanning" as done. Scanning exists; no label printing was found.
- The Supermarket pack promises "replenishment and department reports" (`SHARED/modules/catalog.ts:105`). It has no route, screen or permission of its own.
- The restaurant order API accepts a service charge rate that nothing uses (`API/restaurant/restaurant.routes.ts:330`).
- The mobile sign-in screen and the user guide tell staff to ask their administrator for a new password. Administrators cannot set one.
