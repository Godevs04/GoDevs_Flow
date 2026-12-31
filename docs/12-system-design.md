# 12 — System Design

Status: updated 2026-12-19 from the code on branch `phase-2/business-modules`. The data layer sections (§2, §4, §5, §7) were updated on 2026-12-22 for the move to PostgreSQL 17 + Prisma 7; see [doc 20](20-postgresql-data-layer.md) for the data layer itself. This document describes **what exists**. Anything planned is labelled **(planned)**. Doc 01 has the Phase 0 baseline and the reasons behind the decisions. This document is the current, detailed design.

## 1. System context

```mermaid
flowchart LR
  subgraph People
    OWN["Business owner / admin"]
    STAFF["Cashiers, waiters, kitchen,<br/>storekeepers, accountants, HR"]
    TGD["TeamGoDevs operators"]
  end
  GDF(["GoDevsFlow platform"])
  PRN["Receipt / invoice printers<br/>(browser print, ESC/POS bytes)"]
  SCALE["Label scales<br/>(weighed barcodes)"]
  SCAN["Barcode scanners<br/>(keyboard wedge)"]
  PG["Razorpay (planned, BLOCKED: no keys)"]
  MSG["Email / WhatsApp (planned)"]
  OWN --> GDF
  STAFF --> GDF
  TGD --> GDF
  SCAN --> GDF
  SCALE -. "printed barcode 2+PLU+grams" .-> GDF
  GDF --> PRN
  GDF -.-> PG
  GDF -.-> MSG
```

## 2. Containers

```mermaid
flowchart TB
  subgraph Browser
    SPA["React 19 SPA (Vite)<br/>/app/* tenant app<br/>/platform-admin/* console"]
  end
  subgraph Edge
    NGX["Nginx (config written, not run here)<br/>static files + /api proxy + websocket upgrade"]
  end
  subgraph API["apps/api — Express 5 modular monolith (Node 22)"]
    HTTP["REST /api/v1"]
    RT["Socket.IO /api/v1/realtime"]
  end
  DB[("PostgreSQL 17<br/>row-level security")]
  REDIS[("Redis (planned: shared rate-limit store, BullMQ jobs)")]
  SPA -- "HTTPS JSON, Bearer access token,<br/>httpOnly refresh cookie" --> NGX --> HTTP
  SPA -- "WebSocket (token in handshake)" --> NGX --> RT
  HTTP --> DB
  RT --> DB
  HTTP -.-> REDIS
```

| Container | Technology | Notes |
|---|---|---|
| Web | React 19, Vite 8, React Router 8, TanStack Query 5, Zustand, Tailwind 4, motion | One build with two lazily loaded route trees: the tenant app and the platform console. |
| API | Node 22, Express 5, Prisma 7 (`@prisma/adapter-pg`), Zod 4, pino, helmet, socket.io 4 | A single deployable. The business modules are folders under `src/modules`. |
| Database | PostgreSQL 17 | One database for all tenants (shared SaaS). The API connects as the restricted role `gdf_app`, so row-level security applies; migrations run as the schema owner. |
| Shared | `packages/shared` | Permission catalogue and evaluator, module catalogue, money and tax maths, billing helpers, printing schema, payroll calculator. |
| Redis / BullMQ | — | **(planned)** The rate limiter is in-memory today, so it is correct only with a single API instance. |

## 3. Components inside the API

```mermaid
flowchart LR
  subgraph Pipeline
    H[helmet] --> RID[request id + pino] --> CORS --> JSON["json 1mb"] --> RL[rate limit] --> R{router}
  end
  R -->|/platform/*| PLAT[platform.routes]
  R -->|/auth/*| AUTH[auth.routes]
  R -->|everything else| AUTHN["authenticate<br/>(JWT + live session + ALS tenant)"]
  AUTHN --> CORE[core: org, users, roles, modules, audit]
  AUTHN --> CAT[catalog] & CRM[crm] & INV[inventory] & SAL[sales/POS] & PUR[purchasing] & ACC[accounting] & PRT[printing] & REP[reports]
  AUTHN --> RES[restaurant] & RET[retail/pharmacy/electronics] & MFG[manufacturing] & SRV[services] & HRM[hrm] & PAY[payroll]
  SAL --> STK[stock.service] & LED[ledger.service] & SEQ[sequence]
  PUR --> STK & LED & SEQ
  RES --> SAL
  SRV --> SAL
  MFG --> STK & LED
  PAY --> LED
  INV --> STK & LED
```

Services that more than one module uses:

| Service | File | Responsibility |
|---|---|---|
| `moveStock` | `modules/inventory/stock.service.ts` | Changes a stock balance atomically and appends the matching `stock_movements` row. |
| `allocateBatches`, `sellSerials`, `receiveSerials`, `upsertBatch`, `updateAverageCost` | same file | Batch selection (earliest expiry first), serial tracking and weighted-average cost. |
| `postJournal`, `reverseJournal`, `reverseSource`, `ensureChartOfAccounts` | `modules/accounting/ledger.service.ts` | Balanced, idempotent, immutable double-entry postings. |
| `createSale`, `createReturn`, `voidSale`, `receivePayment` | `modules/sales/sales.service.ts` | The only path that creates an invoice. Restaurant billing and job-card delivery call it too. |
| `createReceipt`, `createPurchaseReturn`, `paySupplier` | `modules/purchasing/purchase.service.ts` | Goods receipt with the supplier bill, debit notes and supplier payments. |
| `createAdjustment`, `dispatchTransfer`, `receiveTransfer`, `startCount`, `postCount` | `modules/inventory/operations.service.ts` | Stock operations. |
| `nextNumber` | `lib/sequence.ts` | Gap-free document numbering per tenant, per series and per financial year. |
| `audit` | `lib/audit.ts` | Append-only audit log. |
| `activateModule`, `deactivateModule` | `modules/core/module.service.ts` | Module lifecycle, including dependency checks. |

## 4. Request lifecycle (tenant route)

```mermaid
sequenceDiagram
  autonumber
  participant C as SPA
  participant A as authenticate
  participant ALS as AsyncLocalStorage
  participant P as requirePermission
  participant S as service
  participant DB as PostgreSQL
  C->>A: POST /api/v1/sales (Bearer JWT, Idempotency-Key)
  A->>A: verify JWT audience "tenant", session still live
  A->>ALS: runWithTenant({organizationId from token})
  A->>DB: load user, roles, subscription, entitlements (tenant-filtered)
  A->>P: req.auth = {grants, activeModules, branchAccess, standing}
  P->>P: evaluate(module active? grant? branch allowed?)
  P-->>C: 403 FORBIDDEN / MODULE_INACTIVE / SUBSCRIPTION_INACTIVE
  P->>S: Zod-validated input
  S->>DB: BEGIN, then set_config(app.org_id) for row-level security
  S->>DB: number, stock, invoice, journal (all in one transaction)
  DB-->>S: COMMIT (deferred journal-balance trigger checked here)
  S->>DB: audit log row
  S-->>C: 201 JSON
```

The organisation comes **only** from the verified token. The `tenantGuard` Prisma extension adds `organizationId` to every filter and write on tenant models and refuses one that names another organisation. A query on a tenant model with no tenant context throws `TenantIsolationError`. The only exception is code running inside `withoutTenant(reason)`, which is used by seeds, sign-in lookups and platform jobs, so every bypass can be found with grep. Underneath, PostgreSQL row-level security applies the same rule to every statement, raw SQL included: each transaction sets `app.org_id`, and the `tenant_isolation` policy on every tenant table admits only that organisation's rows. Foreign keys between tenant tables are composite (`organizationId`, id), so a row cannot reference another tenant's row either.

## 5. Tenancy and deployment views

```mermaid
flowchart LR
  subgraph Shared["Shared SaaS (one deployment)"]
    API1[API x N] --> DB1[("godevsflow DB<br/>every tenant row has organizationId,<br/>row-level security")]
  end
  subgraph Dedicated["Dedicated (per enterprise customer)"]
    API2[same image<br/>DEPLOYMENT_MODE=dedicated] --> DB2[("customer DB")]
  end
```

Both deployment types run the same image and versioned codebase, with no forks. Platform users (`platform_users`) and tenant users (`users`) are different tables with different JWT audiences, so a token for one can never be used on the other's routes. Platform routes read only commercial and tenant metadata, never tenants' business documents.

## 6. Numbers, money and quantities

| Kind | Representation | Example |
|---|---|---|
| Money | Integer minor units (paise); `bigint` in arithmetic (`packages/shared/src/money`) | `₹1,180.00` → `118000` |
| Tax / discount rate | `RATE_SCALE = 10000` | `1800` = 18 % |
| Quantity | Integer milli-units | `1.25 kg` → `1250` |
| Document number | `SERIES/SCOPE/FY/NNNNN`; invoices and credit notes of a new business without the scope, for GST's 16 characters | `PO/MAIN/26-27/00042`, `INV/26-27/00042` |

`calculateDocument` (shared) handles each line in turn: price including or excluding tax, line discount, CGST/SGST or IGST split, cess, an invoice-level discount allocated across lines without losing paise (`allocate`), and optional rounding to the rupee. **Only the API calls it for posting.** The web client renders whatever the API returns.

## 7. Integrity mechanisms

| Concern | Mechanism (code) |
|---|---|
| Double-spend / duplicate submit | The `Idempotency-Key` header is stored on `sales_invoices.idempotencyKey` (unique per organisation). A retry returns the original document; a concurrent duplicate loses on the unique key. Purchase receipts work the same way. Automatic journals use a `postingKey` unique per organisation (`sale:<id>`, `cogs:<id>`, …). |
| Overselling | `moveStock` decrements with a conditional `UPDATE stock_balances SET "qtyMilli" = "qtyMilli" - need … WHERE "qtyMilli" >= need`. PostgreSQL re-checks the condition after waiting for a competing writer's row lock, so two sales cannot both take the last unit. If no row is updated it raises `INSUFFICIENT_STOCK` (409) and the whole transaction rolls back. Negative stock is a per-organisation setting for untracked stock; a CHECK constraint forbids it for batches. |
| Invoice numbering under concurrency | `nextNumber` increments the `sequences` row with `INSERT … ON CONFLICT DO UPDATE` inside the document's transaction; the row stays locked until commit or rollback. Aborted documents never use a number, and concurrent sales get distinct, consecutive numbers (`database.test.ts`: 20 simultaneous sales, gap-free). |
| Ledger immutability | The app role has no UPDATE or DELETE on `journal_lines` and may update only `reversedBy` on `journal_entries`. Corrections use `reverseJournal` / `reverseSource`. `postJournal` refuses an unbalanced entry, and a deferred constraint trigger checks every entry's lines at commit. |
| Stock auditability | Each quantity change appends one `stock_movements` row (no UPDATE or DELETE for the app role) with `balanceAfterMilli`, the source reference and the user. CHECKs enforce the sign of each movement type. |
| Audit | `audit_logs` (append-only) records logins, role and permission changes, invoices, voids, refunds, adjustments, purchase approvals, payroll and module activation. |
| Template history | Sales invoices record `templateId` and `templateVersion`. `document_template_versions` keeps every saved version. |

## 8. Printing pipeline

```mermaid
flowchart LR
  T["document_templates<br/>(paper preset + settings, versioned)"] --> R["GET /print/sales/:id<br/>invoice + seller + template@version"]
  R --> H["React print renderer<br/>(@page size, mm units, print CSS)"]
  H --> B["Browser print dialog / Save as PDF"]
  R2["GET /print/sales/:id/escpos?width=58|80&drawer="] --> E["ESC/POS byte stream<br/>32 / 48 columns, cut, drawer kick"]
  E -.-> LC["Local print connector (planned)"]
```

Paper presets come from `packages/shared/src/printing`: 58 mm (32 columns), 80 mm (48 columns), A4, A5, Letter and custom sizes. Settings are validated by `templateSettingsSchema` on save. GoDevsFlow does not claim to work with every printer. Silent printing requires the local connector **(planned)**.

## 9. Realtime (KOT / KDS)

Socket.IO is served at `/api/v1/realtime`. The handshake carries the same access token, which is verified against a live session. `join {branchId, channel}` checks `restaurant.kitchen.view` or `restaurant.order.view` for that branch. Rooms are named `org:{org}:{branch}:{channel}`, so events never cross tenants or unauthorised branches. Events are emitted after commit by the order, KOT, kitchen-bump, bill and cancel routes.

## 10. Planned items (not built)

- Redis-backed rate limiting and BullMQ background jobs: reports, notifications, subscription renewals.
- Razorpay adapter and webhooks. **BLOCKED** until test keys are available.
- WhatsApp and email notifications.
- Local print connector for silent ESC/POS printing.
- No-code form, workflow and dashboard builders.
- The industry packs whose `implemented` flag is `false` in the module catalogue: hotel, healthcare, salon, automobile, construction, education, logistics, real estate, agriculture and e-commerce. Projects and documents are also not built.
