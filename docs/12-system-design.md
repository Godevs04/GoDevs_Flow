# 12 — System Design

Status: updated 2026-12-19 from the code on branch `phase-2/business-modules`. This document describes **what exists**. Anything planned is labelled **(planned)**. Doc 01 has the Phase 0 baseline and the reasons behind the decisions. This document is the current, detailed design.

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
  DB[("MongoDB 8 replica set<br/>transactions")]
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
| API | Node 22, Express 5, Mongoose 9, Zod 4, pino, helmet, socket.io 4 | A single deployable. The business modules are folders under `src/modules`. |
| Database | MongoDB 8.3, single-node replica set `rs0` in development | A replica set is required for multi-document transactions. |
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
| `moveStock` | `modules/inventory/stock.service.ts` | Changes a stock balance atomically and writes the matching `stockMovements` row. |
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
  participant DB as MongoDB
  C->>A: POST /api/v1/sales (Bearer JWT, Idempotency-Key)
  A->>A: verify JWT audience "tenant", session still live
  A->>ALS: runWithTenant({organizationId from token})
  A->>DB: load user, roles, subscription, entitlements (tenant-filtered)
  A->>P: req.auth = {grants, activeModules, branchAccess, standing}
  P->>P: evaluate(module active? grant? branch allowed?)
  P-->>C: 403 FORBIDDEN / MODULE_INACTIVE / SUBSCRIPTION_INACTIVE
  P->>S: Zod-validated input
  S->>DB: startSession + withTransaction
  S->>DB: number, stock, invoice, journal, audit (all in one transaction)
  DB-->>S: commit
  S-->>C: 201 JSON
```

The organisation comes **only** from the verified token. Tenant-owned models use `tenantScopedPlugin`, which adds `organizationId` to every query, update, aggregate and insert. A query that has no tenant context throws `TenantIsolationError`. The only exception is code running inside `withoutTenant(reason)`, which is used by seeds, migrations and platform jobs, so every bypass can be found with grep. `bulkWrite` on tenant models is refused because the plugin cannot scope it. Callers use per-row `updateOne` instead.

## 5. Tenancy and deployment views

```mermaid
flowchart LR
  subgraph Shared["Shared SaaS (one deployment)"]
    API1[API x N] --> DB1[("godevsflow DB<br/>every doc has organizationId")]
  end
  subgraph Dedicated["Dedicated (per enterprise customer)"]
    API2[same image<br/>DEPLOYMENT_MODE=dedicated] --> DB2[("customer DB")]
  end
```

Both deployment types run the same image and versioned codebase, with no forks. Platform users (`platformUsers`) and tenant users (`users`) are different collections with different JWT audiences, so a token for one can never be used on the other's routes. Platform routes read only commercial and tenant metadata, never tenants' business documents.

## 6. Numbers, money and quantities

| Kind | Representation | Example |
|---|---|---|
| Money | Integer minor units (paise); `bigint` in arithmetic (`packages/shared/src/money`) | `₹1,180.00` → `118000` |
| Tax / discount rate | `RATE_SCALE = 10000` | `1800` = 18 % |
| Quantity | Integer milli-units | `1.25 kg` → `1250` |
| Document number | `SERIES/SCOPE/FY/NNNNN` | `INV/MAIN/26-27/00042` |

`calculateDocument` (shared) handles each line in turn: price including or excluding tax, line discount, CGST/SGST or IGST split, cess, an invoice-level discount allocated across lines without losing paise (`allocate`), and optional rounding to the rupee. **Only the API calls it for posting.** The web client renders whatever the API returns.

## 7. Integrity mechanisms

| Concern | Mechanism (code) |
|---|---|
| Double-spend / duplicate submit | The `Idempotency-Key` header is stored on `salesInvoices.idempotencyKey` (unique partial index). A retry returns the original document. Purchase receipts work the same way. Automatic journals use a unique `postingKey` (`sale:<id>`, `cogs:<id>`, …). |
| Overselling | `moveStock` decrements with the conditional `findOneAndUpdate({qtyMilli: {$gte: need}}, {$inc})`. If that fails it raises `INSUFFICIENT_STOCK` (409) and the whole transaction aborts. Negative stock is a per-organisation setting and is never allowed for batches. |
| Invoice numbering under concurrency | `nextNumber` increments `sequences` inside the document's transaction. Aborted documents never use a number, and concurrent sales get distinct, consecutive numbers. Test: 12 parallel sales against 5 units give 5 invoices numbered 1–5 and 7 × 409. |
| Ledger immutability | `journalEntries` are never updated except for the `reversedBy` link. Corrections use `reverseJournal` / `reverseSource`. Entries that don't balance are rejected. |
| Stock auditability | Each quantity change writes one immutable `stockMovements` row with `balanceAfterMilli`, the source reference and the user. |
| Audit | `auditLogs` records logins, role and permission changes, invoices, voids, refunds, adjustments, purchase approvals, payroll and module activation. |
| Template history | Sales invoices snapshot `template {id, version}`. `documentTemplateVersions` keeps every saved version. |

## 8. Printing pipeline

```mermaid
flowchart LR
  T["documentTemplates<br/>(paper preset + settings, versioned)"] --> R["GET /print/sales/:id<br/>invoice + seller + template@version"]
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
