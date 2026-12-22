# Database Design (PostgreSQL)

GoDevsFlow stores all data in one PostgreSQL 17 database, accessed through Prisma ORM 7. This document describes
the relational schema: the tables of each domain, their keys, foreign keys, constraints and indexes. The
conventions, tenant isolation and code patterns behind them are in
[doc 20, PostgreSQL data layer](20-postgresql-data-layer.md). Doc 20 is the canonical reference for how the data layer
works; this document is the map of what is stored.

Sources of truth. This document is written from these files; where they disagree with it, the files are right.

| What | Where |
|---|---|
| Tables, columns, keys, foreign keys, plain and unique indexes | `apps/api/prisma/schema/*.prisma` (one file per module; `base.prisma` has the generator and datasource) |
| CHECK constraints, partial unique indexes, triggers, extra grants | `apps/api/prisma/constraints/<module>.sql` |
| Row-level security policies, app-role grants, append-only REVOKEs | `apps/api/prisma/rls.sql` |
| Which models are tenant tables | `apps/api/src/db/schema-meta.generated.ts` (`TENANT_MODELS`, generated from the schema) |

Size at the time of writing: 249 tables, 177 enums, about 370 secondary indexes declared with `@@index`, and about
250 named CHECK constraints in 26 constraint files.

## 1. Conventions (summary)

The full rules are in doc 20 §2. In short:

| Topic | Rule |
|---|---|
| Table names | snake_case plural through `@@map` (`sales_invoices`). Columns keep their camelCase field names, so raw SQL quotes them (`"organizationId"`). |
| Primary keys | `id uuid`, UUIDv7 (`@default(uuid(7))`), time-ordered so new rows append to the index. The API returns it as `id`, a UUID string; there is no `_id`. Link tables (`user_roles`, `user_branches`, `role_permissions`), `payslip_lines` and the `sequences` counter use a composite primary key instead. |
| Timestamps | `createdAt` / `updatedAt` as `timestamptz(3)`. Calendar dates with no time of day (date of birth, joining date, attendance day) are `date`. |
| Tenant column | Every tenant table has `"organizationId" uuid NOT NULL DEFAULT (nullif(current_setting('app.org_id', true), ''))::uuid`, so a row inserted inside a tenant transaction, nested child rows included, gets its tenant from the transaction setting. |
| Tenant-safe references | Every tenant table has `UNIQUE ("organizationId", id)`. Foreign keys between tenant tables are composite: `("organizationId", "xId") REFERENCES x ("organizationId", id)`. A row can therefore never reference another tenant's row: PostgreSQL checks foreign keys without row-level security, and the composite key makes a cross-tenant reference a missing parent (SQLSTATE 23503). References to platform tables (plans, module definitions) are plain foreign keys. |
| Money | `bigint`, integer paise, columns named `…Minor`. Never `float`, `numeric` or `decimal`. |
| Rates | `integer` basis points: `taxRate` 1800 = 18 %. CHECKs keep them in `0 … 10000`. |
| Quantities | Integer milli-units (1000 = 1 unit), columns named `…Milli`. Balances, the stock ledger and other running totals are `bigint`; quantities on document lines (invoice, receipt, transfer lines) are `integer`. |
| Enumerations | A PostgreSQL enum (Prisma `enum`) for closed sets the code switches on; `text` plus a CHECK where the set is configurable. |
| Child tables | Lines, payments, tax summaries and similar are child tables with a composite FK to the parent, `ON DELETE CASCADE` where the child has no life of its own, and an ordering column (`lineNo` or `seq`) unique per parent. |
| JSONB | Only for genuinely flexible data (§14). Never for data that is filtered, joined, summed or referenced. |
| Indexes | Lead with `"organizationId"`, then follow the module's real filters and sort order (usually `date DESC`). |

## 2. Table groups and row-level security

| Group | Tables | Row-level security |
|---|---|---|
| Platform scope (TeamGoDevs) | `platform_users`, `module_definitions`, `subscription_plans`, `sessions`, `platform_audit_logs`, `platform_billing_settings`, `platform_sequences`, `platform_releases`, `dedicated_deployments`, `deployment_versions` | None. These tables have no required `organizationId`. `sessions` is looked up by refresh-token hash before the tenant is known; `dedicated_deployments.organizationId` is optional. |
| Tenant root | `organizations` | Policy on `id`: a tenant sees only its own organisation row. |
| Tenant tables | The other 238 tables, including TeamGoDevs' billing records about a tenant (`saas_billing_accounts`, `saas_invoices`, `marketplace_orders`, `support_grants`, …) | One `tenant_isolation` policy per table on `"organizationId"`, created automatically by `rls.sql` for every table with a NOT NULL `organizationId` column. |

The policy expression is `gdf_tenant_visible("organizationId")`: true when the row's organisation equals the
transaction setting `app.org_id`, or when `app.bypass` is `on`. With neither set nothing is visible, so a query that
escapes the code-level tenant filter fails closed. The API connects as `gdf_app` (`NOSUPERUSER NOBYPASSRLS`); the
schema owner runs migrations and is not subject to the policies. Details: doc 20 §3.

## 3. Core entity-relationship overview

The diagram shows the core tables and their main relationships. Every relationship between tenant tables is a
composite foreign key on `("organizationId", <parent>Id)`; the diagram names only the parent id column. Column lists
are abridged.

```mermaid
erDiagram
  organizations ||--o{ branches : has
  organizations ||--o{ users : has
  organizations ||--o{ roles : has
  branches ||--o{ warehouses : has
  users ||--o{ user_roles : holds
  roles ||--o{ user_roles : "granted by"
  users ||--o{ user_branches : "may access"
  branches ||--o{ user_branches : "accessible by"
  products ||--o{ stock_balances : "stocked as"
  warehouses ||--o{ stock_balances : holds
  products ||--o{ stock_movements : "moved in"
  warehouses ||--o{ stock_movements : "moved at"
  branches ||--o{ sales_invoices : issues
  warehouses ||--o{ sales_invoices : "ships from"
  customers |o--o{ sales_invoices : "billed to"
  sales_invoices ||--|{ sales_invoice_lines : contains
  products |o--o{ sales_invoice_lines : "sold as"
  sales_invoices ||--o{ sales_invoice_payments : "settled by"
  suppliers ||--o{ purchase_receipts : supplies
  warehouses ||--o{ purchase_receipts : "received into"
  purchase_receipts ||--|{ purchase_receipt_lines : contains
  products ||--o{ purchase_receipt_lines : "received as"
  journal_entries ||--|{ journal_lines : "balanced by"
  accounts ||--o{ journal_lines : "posted to"
  branches |o--o{ journal_entries : "booked at"
  branches |o--o{ employees : employs
  users |o--o{ employees : "signs in as"
  payroll_runs ||--o{ payslips : produces
  employees ||--o{ payslips : "paid by"

  organizations {
    uuid id PK
    text slug UK
    text industry
    enum status
  }
  branches {
    uuid id PK
    uuid organizationId FK
    text code "unique per organisation"
  }
  warehouses {
    uuid id PK
    uuid organizationId FK
    uuid branchId FK
    text code "unique per organisation"
  }
  users {
    uuid id PK
    uuid organizationId FK
    text email "unique per organisation, lower case"
    boolean allBranches
  }
  roles {
    uuid id PK
    uuid organizationId FK
    text key "unique per organisation"
  }
  products {
    uuid id PK
    uuid organizationId FK
    text sku "unique per organisation"
    bigint salePriceMinor
    bigint avgCostMinor
  }
  stock_balances {
    uuid id PK
    uuid productId FK
    uuid warehouseId FK
    uuid batchId FK "NULL for untracked stock"
    bigint qtyMilli
  }
  stock_movements {
    uuid id PK
    uuid productId FK
    uuid warehouseId FK
    enum type
    bigint qtyMilli "signed"
    text refKind "polymorphic source"
    uuid refId
  }
  customers {
    uuid id PK
    uuid organizationId FK
    bigint creditLimitMinor
    bigint balanceMinor
  }
  suppliers {
    uuid id PK
    uuid organizationId FK
    bigint balanceMinor
  }
  sales_invoices {
    uuid id PK
    text number "unique per organisation"
    enum kind "invoice or credit_note"
    bigint totalMinor
    bigint balanceMinor
    text idempotencyKey "unique per organisation"
  }
  sales_invoice_lines {
    uuid id PK
    uuid invoiceId FK
    int lineNo "unique per invoice"
    int qtyMilli
    bigint totalMinor
  }
  sales_invoice_payments {
    uuid id PK
    uuid invoiceId FK
    enum method
    bigint amountMinor
  }
  purchase_receipts {
    uuid id PK
    text number "unique per organisation"
    enum kind "receipt or return"
    bigint totalMinor
  }
  purchase_receipt_lines {
    uuid id PK
    uuid receiptId FK
    int qtyMilli
  }
  accounts {
    uuid id PK
    text code "unique per organisation"
    enum type
  }
  journal_entries {
    uuid id PK
    text number "unique per organisation"
    text postingKey "unique per organisation"
    bigint totalMinor
    uuid reversedBy FK
  }
  journal_lines {
    uuid id PK
    uuid entryId FK
    uuid accountId FK
    bigint debitMinor
    bigint creditMinor
    uuid partyId "polymorphic party"
  }
  employees {
    uuid id PK
    text code "unique per organisation"
    uuid userId FK
    bigint monthlyCtcMinor
  }
  payroll_runs {
    uuid id PK
    text period "YYYY-MM"
    enum status
  }
  payslips {
    uuid id PK
    uuid runId FK
    uuid employeeId FK
    bigint netMinor
  }
```

## 4. Core, identity and subscriptions (`core.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `organizations` | PK `id`; `slug` unique | Tenant root. `address` is a JSONB value object. `ownerUserId` is a plain uuid (no FK). Index on `status`. |
| `branches` | `(organizationId, code)` unique; FK `organizationId → organizations` (cascade) | `isDefault`, `archivedAt` (soft delete). |
| `warehouses` | `(organizationId, code)` unique; FK `(organizationId, branchId) → branches` | `type` enum: store, warehouse, kitchen, transit, production. |
| `roles` | `(organizationId, key)` unique | `system`, `locked` flags. |
| `role_permissions` | PK `(roleId, permission)`; FK → `roles` (cascade) | One row per permission key a role grants (`module.resource.action`, `module.*`, `*`). |
| `users` | `(organizationId, email)` unique; index on `email` (sign-in lookup across organisations) | CHECK `email = lower(email)`. `allBranches`, `failedLoginCount`, `lockedUntil`. |
| `user_roles`, `user_branches` | PK `(userId, roleId)` / `(userId, branchId)`; composite FKs to both sides (cascade) | Link tables: the roles a user holds and the branches a user may access. |
| `module_entitlements` | `(organizationId, moduleId)` unique; FK `moduleId → module_definitions.moduleId` | `status`: available, activated, suspended, deactivated; `source`: plan, addon, trial, manual. |
| `subscriptions` | `organizationId` unique (one current subscription); FK `planId → subscription_plans` | Period, trial and grace dates; per-tenant limit overrides. |
| `audit_logs` | Indexes `(organizationId, at DESC)`, `(organizationId, action, at DESC)` | Append-only: the app role has no UPDATE or DELETE. |
| `sequences` | PK `(organizationId, key)` | Gap-free numbering counter (`lib/sequence.ts`). CHECK `value >= 0`. |
| `business_settings` | `organizationId` unique | One row per tenant: negative-stock policy, rounding, discount limit, loyalty, financial-year start, e-way bill threshold. `defaultTemplates` and `numberRules` are JSONB configuration. CHECKs on ranges. |
| `platform_users` | `email` unique | CHECK lower-case email. Platform scope. |
| `module_definitions` | `moduleId` unique | Synced from the code catalogue at boot; lifecycle and prices. CHECK prices ≥ 0. |
| `subscription_plans` | `code` unique | CHECK prices, setup fee and trial days ≥ 0. |
| `sessions` | `refreshHash` unique; indexes on `subjectId`, `familyId`, `expiresAt` | Refresh-token families for tenant and platform users. Not row-level secured (see §2). |
| `platform_audit_logs` | Indexes on `action`, `organizationId`, `at DESC` | Append-only for the app role. |

## 5. Catalogue and parties (`catalog.prisma`, `crm.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `categories` | `(organizationId, name)` unique; self-FK `(organizationId, parentId)` | Tree; `nonReturnable`. |
| `products` | `(organizationId, sku)`, `(organizationId, barcode)`, `(organizationId, pluCode)` unique; FKs to `categories` and to `products` (variant group) | Goods, services, menu items, medicines. Industry attributes the packs filter on (drug schedule, menu station, food type) are columns; `attributes`, `menuModifiers` and `custom` are JSONB. CHECKs: money ≥ 0, rates in 0…10000, `pluCode` is six digits, a service is never stocked or tracked, a weighed item is never serialised, offer dates in order. Indexes `(organizationId, status, name)`, `(organizationId, categoryId)`, `(organizationId, variantGroupId)`. |
| `recipes`, `recipe_ingredients` | One recipe per product; ingredients `(recipeId, lineNo)` unique, FK to `products` | Ingredient quantity per portion and expected wastage (CHECK 0…9000 bp). |
| `customers` | `(organizationId, phone)` unique; indexes on name and `balanceMinor` | Credit limit, credit days, loyalty points, receivable `balanceMinor` (negative = advance). `address`, `measurements` and `custom` are JSONB. |
| `suppliers` | Index on name | Payment terms, payable `balanceMinor`, JSONB `address` and `custom`. |

Customer and supplier balances are maintained in the same transaction as the journal posting that changes them
(`postJournal`); the ledger is the audit trail.

## 6. Inventory (`inventory.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `batches` | `(organizationId, productId, batchNo)` unique; FK → `products`; index on expiry | CHECK money ≥ 0. |
| `serials` | `(organizationId, productId, serialNo)` unique; FKs → `products`, `warehouses` | Status enum (in_stock, sold, returned_to_supplier, in_transit, damaged, written_off). `movedBy`, `purchase`, `sale` are JSONB history snapshots. |
| `stock_balances` | Partial key `stock_balances_key_uq` on `(organizationId, productId, warehouseId, batchId) NULLS NOT DISTINCT`; FKs → products, warehouses, branches, batches | One row per product × location × batch (`batchId` NULL for untracked stock). `qtyMilli bigint`. CHECK: a batch row can never go below zero; untracked stock may go negative only when the tenant allows it (enforced in code). |
| `stock_movements` | FKs → products, warehouses, branches, batches; indexes `(organizationId, productId, date DESC)`, `(organizationId, warehouseId, date DESC)`, `(organizationId, refId)`, `(organizationId, date DESC)` | The stock ledger. Append-only: the app role has no UPDATE or DELETE. CHECKs: quantity ≠ 0; inbound types (purchase, sale_return, transfer_in, production_receipt) positive, outbound types (sale, purchase_return, transfer_out, production_issue, service_consumption) negative. The source document is polymorphic (`refKind`, `refId`, `refNumber`; §12). |
| `stock_adjustments` + `stock_adjustment_lines` | Header `(organizationId, number)` unique; lines `(adjustmentId, lineNo)` unique, cascade | Signed line quantity (CHECK ≠ 0). |
| `stock_transfers` + `stock_transfer_lines` | Header FKs to source and destination warehouse and branch | Two-step transfer (in_transit → received / cancelled). CHECK source ≠ destination; line quantity > 0. |
| `stock_counts` + `stock_count_lines` | Optional FK to the posted `stock_adjustments` row | System quantity frozen at count start; counted quantity NULL until counted. |
| `stock_reservations` | Indexes on holder, `(productId, warehouseId, status)`, `(status, expiresAt)` | One hold per online order or workshop job card. The holder is polymorphic (`kind` + `orderId`; §12). |
| `reserved_stock` | `(organizationId, productId, warehouseId)` unique | Running reserved total per item and location; CHECK ≥ 0. |

## 7. Sales (`sales.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `sales_invoices` | `(organizationId, number)` and `(organizationId, idempotencyKey)` unique; FKs → branches, warehouses, register_shifts, customers, document_templates, and to itself (`originalInvoiceId`, credit note → invoice) | Invoices and credit notes (`kind`). The customer is snapshotted on the document. CHECKs: all amounts ≥ 0; `taxMinor` = CGST + SGST + IGST + cess, and either CGST + SGST (intra-state) or IGST (inter-state), never both; a credit note names its original; a void invoice has `voidedAt` and zero balance. The originating pack record is polymorphic (`sourceKind`, `sourceId`; §12). Indexes by date, branch + date, customer + date, `sourceId`, `shiftId`, `originalInvoiceId`. |
| `sales_invoice_lines` | `(invoiceId, lineNo)` unique; FKs → invoice (cascade), products | CHECKs: quantity > 0, returned quantity within 0…quantity, rates 0…10000, amounts ≥ 0. GIN index on `serialNos`. |
| `sales_invoice_line_batches` | `(lineId, seq)` unique | Batches a line was sold from (FEFO), so a return restores the right batch. |
| `sales_invoice_taxes` | `(invoiceId, seq)` unique | GST summary by rate. |
| `sales_invoice_payments` | `(invoiceId, lineNo)` unique; optional FK `creditNoteId → sales_invoices` | CHECK: a `creditNoteId` only with method `credit_note`. |
| `customer_receipts` + `customer_receipt_allocations` | Receipt number unique; allocations FK → receipt (cascade) and → invoice | CHECK amounts > 0. |
| `register_shifts` + `register_cash_movements` | Partial unique indexes: one open shift per cashier (`openedBy`) and one per branch register | A closed shift must have `closedAt` and counted cash. |
| `quotations` + `quotation_lines` + `quotation_taxes` | Number unique; FKs → customers, branches, converted invoice, copied-from quotation | No stock or ledger effect. CHECK: a converted quotation names its invoice. |
| `delivery_challans` + `delivery_challan_lines` | Number unique; FK → invoice | Dispatch of invoiced goods; e-way bill fields. Line `lineIndex` refers to the invoice line position. |

## 8. Purchasing (`purchasing.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `purchase_orders` + `purchase_order_lines` | Number unique; FKs → suppliers, branches, warehouses; lines → products | Approval workflow statuses; `receivedQtyMilli` per line. |
| `purchase_receipts` | Number and `idempotencyKey` unique per organisation; FKs → suppliers, purchase_orders, branches, warehouses, and to itself (`originalReceiptId`, debit note → receipt) | Goods receipt with the supplier's bill (`kind = receipt`) or a purchase return (`kind = return`). CHECKs: amounts ≥ 0, `paidMinor ≤ totalMinor`, a return names its original receipt. |
| `purchase_receipt_lines` + `purchase_receipt_taxes` | `(receiptId, lineNo)` / `(receiptId, seq)` unique | Batch number, expiry, MRP and serials as received. CHECK returned quantity within 0…quantity. |
| `supplier_payments` + `supplier_payment_allocations` | Number unique; allocations → receipt | CHECK amounts > 0. |

## 9. Accounting (`accounting.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `accounts` | `(organizationId, code)` unique | Chart of accounts. CHECK code is 4–6 digits. `subtype` (cash, bank, receivable, payable, …) drives posting rules. |
| `journal_entries` | `(organizationId, number)`, `(organizationId, postingKey)`, `(organizationId, reversedBy)` unique; self-FKs `reversalOf` and `reversedBy`; FK → branches | `postingKey` makes automatic postings idempotent (one posting per source event, e.g. `sale:<id>`). CHECKs: `totalMinor > 0`; a reversal names what it reverses; an entry cannot reverse itself. Append-only: the app role may update only the `reversedBy` column. The source document is polymorphic (`sourceKind`, `sourceId`, `sourceNumber`; §12). |
| `journal_lines` | `(entryId, lineNo)` unique; FKs → entry, accounts | CHECK: exactly one of `debitMinor` / `creditMinor` is positive, neither negative. Append-only. The party is polymorphic (`partyType` + `partyId`: customer, supplier or employee; §12). Indexes on entry, account, party. |
| Balance trigger | `journal_lines_balanced`, a deferred constraint trigger (`DEFERRABLE INITIALLY DEFERRED`) on insert, update and delete of `journal_lines` | At commit, every affected entry must have debits = credits = `totalMinor`; otherwise the transaction fails with SQLSTATE 23514. This holds even if application code is wrong. |
| `expenses` | Number unique; FKs → accounts, branches | CHECK amount > 0 and 0 ≤ tax < amount. |
| `books_locks` | `organizationId` unique | Nothing may be posted on or before `lockedThrough` (checked in `postJournal`). |
| `year_closes` | Partial unique index: one `closed` row per `(organizationId, start)` | CHECK `start < end`. Journal ids stored as plain uuids. |
| `bank_statement_lines` | `(organizationId, accountId, fingerprint)` unique (re-import is not duplicated); `(organizationId, accountId, journalId)` unique (a journal clears one statement line per account) | CHECK amount ≠ 0, and `matched` if and only if `journalId` is set. |
| `fixed_assets`, `depreciation_runs`, `depreciation_lines` | Asset code unique; one run per month; `(runId, assetId)` unique | CHECKs: cost > 0, salvage < cost, accumulated depreciation within bounds, SLM needs a useful life and WDV a rate. |

## 10. People and payroll (`hr.prisma`)

| Table | Keys and foreign keys | Notes and constraints |
|---|---|---|
| `employees` | `(organizationId, code)` unique; FKs → branches, users; partial unique index: one current (not exited) employee per user login | CHECKs: money ≥ 0, commission rate 0…10000, notice days 0…365, an exited employee has an exit date, weekly-off days within 0…6. `custom` is JSONB. |
| `attendance` | `(organizationId, employeeId, date)` unique | `date` column. |
| `leave_requests`, `employee_leave_balances`, `holidays` | FKs → employees | Leave days in milli-days. |
| `payroll_settings` | `organizationId` unique | Salary components, statutory rules and leave policy are versioned JSONB configuration. |
| `payroll_runs` | Partial unique index: one live (not cancelled) run per `(organizationId, period)` | Draft → approved → paid, each step a conditional update. |
| `payslips` + `payslip_lines` | `(organizationId, runId, employeeId)` unique; lines PK `(payslipId, kind, lineNo)` | Employee details snapshotted; bank account masked. |
| `salary_advances` | Partial unique index: one open advance per employee | Recovery per month. |
| `reimbursements` | Number unique; FKs → employees, branches, payroll_runs, exit_settlements | Paid through payroll or directly. |
| `review_cycles`, `review_cycle_items`, `performance_reviews`, `performance_ratings` | `(cycleId, employeeId)` unique | Self, reviewer and HR stages. |
| `exit_settlements`, `exit_settlement_lines`, `exit_salary_periods`, `settlement_policies` | Partial unique index: one live settlement per employee | Full-and-final settlement; policy is JSONB. |

## 11. Other modules

| Module (schema file) | Main tables | Notable keys and constraints |
|---|---|---|
| Printing (`printing.prisma`) | `document_templates`, `document_template_versions`, `printer_profiles` | Template `(docType, name)` unique; versions `(templateId, version)` unique and immutable; `paper` and `settings` are JSONB. Sales invoices reference the template and record the version used. |
| Customisation (`customization.prisma`) | `custom_configs`, `custom_config_versions`, `user_dashboards`, `form_submissions`, `workflow_tasks`, `workflow_runs`, `notifications`, `notification_deliveries`, `notification_delivery_log` | One current config per `(kind, key)` (fields, forms, workflows, dashboard, navigation, notifications) as JSONB; every save writes an immutable version row. `custom_config_versions` and `notification_delivery_log` are append-only for the app role. Workflow tasks point at the record they hold by `entity` + `entityId` (polymorphic). |
| Documents (`documents.prisma`) | `doc_folders`, `stored_documents`, `stored_document_versions` | Attachments point at their record by `entityType` + `entityId` (polymorphic); versions `(documentId, version)` unique. |
| Jobs (`jobs.prisma`) | `job_runs`, `hotel_night_audit_schedules`, `hotel_night_audit_runs` | Night audit: one schedule per branch, one run per branch and night. CHECKs on progress and time formats. |
| SaaS billing (`platform.prisma`) | `saas_billing_accounts`, `saas_billing_addons`, `saas_invoices`, `saas_invoice_lines`, `saas_payments`, `marketplace_orders`, `support_grants`, plus platform-scope `platform_billing_settings`, `platform_sequences`, `platform_releases`, `dedicated_deployments`, `deployment_versions` | Trigger `saas_invoices_immutable`: an issued SaaS invoice changes only in its settlement fields, and never after it is paid or void. The app role may not delete invoices or payments, nor update or delete invoice lines. Support grants last 1–72 hours (CHECK). A deployment stores a URL and a database host label, never credentials (CHECK on format). |
| Restaurant (`restaurant.prisma`) | `floors`, `dining_tables`, `restaurant_orders`, `restaurant_order_items`, `restaurant_kots`, `table_reservations` | Table names unique per branch; items reference the invoice that billed them. |
| Retail (`retail.prisma`) | `alterations`, `alteration_items` | FKs to customer and invoices. |
| Manufacturing (`manufacturing.prisma`) | `boms`, `bom_components`, `bom_operations`, `work_orders`, `work_order_materials`, `work_order_operations`, `work_order_qc` | Partial unique index: one active BOM per product. |
| Services and workshop (`services.prisma`, `automobile.prisma`) | `job_cards` and its parts, labour, technicians, estimate log and status events; `job_advances`, `job_advance_refunds`; `appointments`, `appointment_services`; `vehicles`, `service_reminder_logs`, `workshop_settings` | Advances and refunds keyed by an idempotency `key` per job card or alteration; vehicle registration unique per organisation. |
| Hotel (`hotel.prisma`) | `hotel_room_types`, `hotel_rooms`, `hotel_room_nights`, `hotel_room_type_nights`, `hotel_reservations`, `hotel_charges`, `hotel_deposits`, `hotel_refunds`, `hotel_reservation_events`, `hotel_housekeeping_logs`, `hotel_settings`, `hotel_gst_slabs`, `hotel_room_inventory_nights`, `hotel_room_inventory_types` | A room is booked once per night (`(roomId, night)` unique); partial unique index: a folio gets each room night's charge once. |
| Healthcare (`healthcare.prisma`) | `clinic_settings`, `doctors`, `doctor_sessions`, `patients`, `clinic_visits`, `clinic_visit_orders`, `clinic_visit_events`, `consultation_records`, `consultation_prescriptions`, `consultation_addenda` | Patient `mrn` unique; a booking slot (`slotKey`) unique; one consultation record per visit. |
| Salon (`salon.prisma`) | `salon_service_configs`, package plans and packages with items and redemptions, membership plans and memberships, `salon_client_profiles` | FKs to customers, products, employees, invoices, appointments. |
| Education (`education.prisma`) | `edu_courses`, `edu_course_plans`, `edu_batches`, `edu_students`, `edu_enrolments`, `edu_instalments`, `edu_concessions`, `edu_fee_receipts`, `edu_fee_receipt_allocations`, `edu_refunds`, `edu_class_sessions`, `edu_attendance_marks` | Partial unique index: one active enrolment per student and batch; one class session per batch and date; one mark per session and student. |
| Real estate (`realestate.prisma`) | `re_projects`, `re_project_milestones`, `re_units`, `re_channel_partners`, `re_leads`, `re_site_visits`, `re_lead_history`, `re_bookings`, `re_schedule_rows`, `re_interest_details`, `re_booking_documents`, `re_commissions`, `re_commission_payouts`, `re_receipt_keys` | Unit `(projectId, block, number)` unique; partial unique index: one live booking per unit; a demand invoice backs at most one schedule row. |
| Projects, construction, agriculture (`projects.prisma`, `construction.prisma`, `agriculture.prisma`) | `projects`, `milestones`, `project_tasks`, `timesheets`, `project_costs`, `pack_settings`; material requests and fulfilments, site issues, contracts, RA bills, labour sheets, daily progress; plots, crop cycles, input applications, harvests, crop sales, equipment | Project managers, assignees and timesheet persons are a user or an employee (`…Kind` + `…Id`, polymorphic). Several posting tables carry an `idempotencyKey` unique per organisation. |
| Logistics (`logistics.prisma`) | `fleet_vehicles`, `drivers`, `shipments`, `shipment_events`, `trips`, `trip_events`, `trip_expenses`, `logistics_settings` | Shipment and trip numbers unique; a driver is one employee. |
| E-commerce (`ecommerce.prisma`) | `storefronts`, `online_listings`, `online_listing_variants`, `coupons`, `coupon_uses`, `online_orders`, `online_order_lines`, `online_order_credit_notes`, `online_order_events` | `coupon_uses (couponId, phone)` unique enforces the per-customer coupon limit atomically; order `checkoutKey` and `publicToken` unique. |

## 12. Polymorphic references

A column that may point at rows of more than one table cannot be a foreign key: PostgreSQL has no foreign key to
"one of several tables". These references are stored as a kind column plus an id column (often with a copied
number for display), carry no foreign key, and are **validated in application code** when written. Deleting the
target does not touch them; the tables they live in are append-only or keep historical snapshots, so this is the
intended behaviour.

| Table | Columns | Points at |
|---|---|---|
| `journal_entries` | `sourceKind`, `sourceId`, `sourceNumber` | The document that caused the posting (invoice, receipt, payroll run, …) |
| `journal_lines` | `partyType`, `partyId` | A customer, supplier or employee |
| `stock_movements` | `refKind`, `refId`, `refNumber` | The document that moved the stock |
| `stock_reservations` | `kind`, `orderId` | An online order or a job card |
| `sales_invoices` | `sourceKind`, `sourceId`, `sourceNumber` | The pack record the invoice was raised from |
| `projects`, `project_tasks`, `timesheets` | `managerKind` / `assigneeKind` / `personKind` + the id | A user or an HR employee |
| `project_costs` | `sourceKind` + id | The posting source |
| `workflow_tasks` | `entity`, `entityId` (and role-or-user assignee) | The record held for approval |
| `stored_documents` | `entityType`, `entityId` | The record a file is attached to |

Some other id columns are plain uuids without a foreign key because they are history snapshots or links written
once by the posting code (for example `year_closes.journalId`, `fixed_assets.acquisitionJournalId`,
`createdBy` / `approvedBy` user ids on documents).

## 13. Append-only tables, triggers and partial unique indexes

Append-only for the app role (`REVOKE UPDATE, DELETE` in `rls.sql` and `constraints/platform.sql`; corrections are
new rows, for ledgers reversing rows):

| Table | Exception |
|---|---|
| `stock_movements`, `journal_lines` | none |
| `journal_entries` | `UPDATE ("reversedBy")` is granted, so an entry can be linked to its reversal |
| `audit_logs`, `platform_audit_logs`, `custom_config_versions`, `notification_delivery_log` | none |
| `saas_invoice_lines` | none |
| `saas_invoices`, `saas_payments` | no DELETE; invoice updates limited by the `saas_invoices_immutable` trigger |

Triggers: `journal_lines_balanced` (deferred, §9) and `saas_invoices_immutable` (§11).

Partial unique indexes (rules a plain unique key cannot express):

| Index | Rule |
|---|---|
| `stock_balances_key_uq` | One balance row per product, location and batch, `NULLS NOT DISTINCT` so untracked stock (NULL batch) is unique too |
| `register_shifts_open_user_uq`, `register_shifts_open_register_uq` | One open shift per cashier and per branch register |
| `year_closes_closed_uq` | A financial year is closed at most once at a time |
| `employees_user_live_key` | One current employee per user login |
| `payroll_runs_period_live_key` | One live payroll run per month |
| `salary_advances_open_key` | One open advance per employee |
| `exit_settlements_employee_live_key` | One live settlement per employee |
| `boms_one_active_per_product` | One active BOM per product |
| `edu_enrolments_active_student_batch_key` | One active enrolment per student and batch |
| `hotel_charges_room_night_key` | One room charge per reservation and night |
| `re_bookings_live_unit_key` | One live booking per unit |

## 14. JSONB columns

JSONB is used only where the shape is defined by tenant configuration or is a value object always read and written
whole:

| Kind | Columns |
|---|---|
| Custom field values | `custom` on products, customers, suppliers, employees, sales invoices |
| No-code configuration | `custom_configs.data` and its version history (custom field definitions, forms, workflow definitions, role and organisation dashboards, navigation, notification rules); `user_dashboards.data`; `form_submissions.values` |
| Print templates | `document_templates.paper` / `settings` and their versions |
| Payroll and HR policy | `payroll_settings.components` / `statutory` / `leavePolicy`; settlement `policy` |
| Industry attributes and value objects | product `attributes` and `menuModifiers`; customer `measurements`; addresses; workshop `complaints` / `inspection`; serial history snapshots; SaaS invoice seller and bill-to snapshots |
| Tenant settings | `business_settings.defaultTemplates` and `numberRules` |

## 15. Transaction boundaries

Every operation that changes more than one row of financial or stock significance runs in one PostgreSQL
transaction through `inTransaction` (doc 20 §3): a sale (number, invoice and lines, stock decrements and movements,
journal postings, customer balance), a goods receipt, a stock transfer, a payroll approval and payment, organisation
registration. Services nested inside call `db()` and join the open transaction. Rules that must hold under
concurrency are enforced in the database or by conditional updates inside that transaction: the counter row of
`sequences` for gap-free numbering, `UPDATE … WHERE "qtyMilli" >= need` for stock, unique keys for idempotency,
partial unique indexes for "only one live …", and the deferred balance trigger for journals.
