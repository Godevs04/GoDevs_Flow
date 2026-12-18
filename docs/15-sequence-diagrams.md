# 15 — Sequence Diagrams

These sequences describe how the API's route handlers and services behave today. "TX" marks a MongoDB transaction (`inTransaction` → `session.withTransaction`).

## 1. Login and refresh-token rotation

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant API as /api/v1/auth
  participant DB as users / sessions
  B->>API: POST /auth/login {email, password}
  API->>DB: find user (tenant resolved from email / chosen org)
  API->>API: Argon2id verify (dummy verify on unknown user)
  alt bad credentials
    API->>DB: audit auth.login_failed (account locked after repeated failures)
    API-->>B: 401 (also rate limited per IP)
  else ok
    API->>DB: create session {familyId, sha256(refresh)}
    API-->>B: 200 {accessToken 15 min, session}<br/>Set-Cookie refresh (httpOnly, SameSite=Strict, path /api/v1/auth)
  end
  Note over B: access token kept in memory only
  B->>API: POST /auth/refresh (cookie + x-gdf-client header)
  API->>DB: atomically mark token rotated (only if not rotated/revoked/expired)
  alt token was already rotated (reuse)
    API->>DB: revoke whole family (reuse_detected)
    API-->>B: 401 sign in again
  else first use
    API->>DB: new session in same family
    API-->>B: 200 new access token + rotated cookie
  end
```

## 2. POS sale (`POST /sales`)

```mermaid
sequenceDiagram
  autonumber
  participant POS as POS screen
  participant R as sales.routes
  participant S as createSale
  participant DB as MongoDB (TX)
  POS->>R: lines, customer, payments, Idempotency-Key
  R->>R: requirePermission(pos.sale.create, branch) + Zod
  R->>DB: startTransaction
  R->>S: createSale(ctx{session, settings, can})
  S->>DB: salesInvoices.findOne({idempotencyKey})
  alt replay
    S-->>POS: original invoice (no new effects)
  end
  S->>DB: load products, customer, recipes
  S->>S: priceFor(tier/offer) + discount-limit check (pos.discount.approve)
  S->>S: calculateDocument → CGST/SGST or IGST, cess, rounding
  S->>S: credit-limit check for unpaid balance
  loop each line
    S->>DB: allocateBatches (FEFO) / sellSerials / recipe ingredients
    S->>DB: moveStock: conditional $inc (qty >= need) + stockMovement
  end
  S->>DB: nextNumber("INV", branch, FY) on sequences
  S->>DB: insert salesInvoice (+ template {id, version})
  S->>DB: postJournal sale:{id} (Dr cash/bank/AR, Cr sales, output GST)
  S->>DB: postJournal cogs:{id} (Dr 5000 Cr 1200)
  S->>DB: customer balance / loyalty, audit
  DB-->>R: commit (or abort everything on any error)
  R-->>POS: 201 invoice
  POS->>R: GET /print/sales/:id → render template / ESC/POS
```

## 3. Goods receipt and supplier payment

```mermaid
sequenceDiagram
  autonumber
  participant U as Storekeeper
  participant P as createReceipt
  participant DB as MongoDB (TX)
  U->>P: POST /purchases {supplier, bill no, PO id, lines with batch/expiry/serials}
  P->>P: validate batch+expiry for batch items, serial count = qty, PO open qty
  P->>DB: nextNumber("GRN")
  loop each line
    P->>DB: upsertBatch / receiveSerials
    P->>DB: moveStock +qty (purchase)
    P->>DB: updateAverageCost
  end
  P->>DB: insert purchaseReceipt (balance, due date)
  P->>DB: postJournal: Dr 1200 Inventory (or 6500), Dr input GST 1301-1304, Cr 2000 AP (supplier)
  P->>DB: PO received qty → partially_received / received
  DB-->>U: 201 GRN
  U->>DB: POST /suppliers/:id/payments {amount, method}
  Note over DB: paySupplier (TX): allocate to oldest open bills,<br/>Dr 2000 AP / Cr cash or bank, PAY number
```

## 4. Restaurant: order → KOT → kitchen → bill

```mermaid
sequenceDiagram
  autonumber
  participant W as Waiter (floor)
  participant API as restaurant.routes
  participant IO as Socket.IO rooms
  participant K as Kitchen display
  participant S as createSale
  W->>API: POST /restaurant/orders {table, type}
  API->>API: table free→occupied atomically
  W->>API: POST /orders/:id/items (dish, modifiers, note)
  W->>API: POST /orders/:id/kot
  API->>API: group new items by station, assign KOT numbers, status sent
  API->>IO: emit org:branch:kitchen "kot"
  IO-->>K: new ticket
  K->>API: POST /restaurant/kitchen/:orderId/items/:itemId {preparing|ready}
  API->>IO: emit floor + kitchen "item"
  IO-->>W: item ready
  W->>API: POST /orders/:id/bill {itemIds? (split), payments}
  API->>S: createSale(trusted order prices) in TX
  S-->>API: invoice (recipe ingredients deducted)
  API->>API: mark items billed, free table if all billed
  API->>IO: emit floor "table"
```

## 5. Manufacturing: release, issue, produce

```mermaid
sequenceDiagram
  autonumber
  participant PL as Planner
  participant API as manufacturing.routes
  participant DB as MongoDB (TX)
  PL->>API: POST /work-orders {bomId, plannedQty}
  API->>DB: materials = BOM components × qty × (1 + scrap)
  PL->>API: POST /work-orders/:id/release
  PL->>API: POST /work-orders/:id/issue {lines}
  API->>DB: FEFO batches, moveStock − (production_issue)
  API->>DB: postJournal Dr 1210 WIP / Cr 1200 Inventory
  PL->>API: POST /work-orders/:id/produce {passed, rejected}
  API->>DB: moveStock + finished good (production_receipt) at absorbed unit cost
  API->>DB: postJournal Dr 1200 (good) + Dr 5300 (rejects) / Cr 1210 WIP share
  API->>DB: status completed when produced ≥ planned
```

## 6. Payroll run: create, approve, pay

```mermaid
sequenceDiagram
  autonumber
  participant HR as HR / payroll
  participant API as payroll.routes
  participant DB as MongoDB (TX)
  HR->>API: POST /payroll/runs {period}
  API->>DB: reject if an active run exists for period
  loop active employees
    API->>DB: attendance + leave → paid days (unmarked = present, join/exit prorated)
    API->>API: computePayslip (components, PF ceiling, ESI threshold, PT slab, TDS, advance recovery)
  end
  API->>DB: insert payrollRun (draft) + payslips
  HR->>API: POST /payroll/runs/:id/approve
  API->>DB: draft→approved (conditional update)
  API->>DB: postJournal Dr 6000/6010/6020, Cr 2310 PF, 2320 ESI, 2330 PT, 2340 TDS, 1150 advances, 2300 salaries payable
  HR->>API: POST /payroll/runs/:id/pay {method}
  API->>DB: postJournal Dr 2300 / Cr bank or cash, status paid
```

## 7. Module activation with dependency check

```mermaid
sequenceDiagram
  autonumber
  participant OA as Org admin
  participant API as admin.routes
  participant M as activateModule
  participant DB as MongoDB
  OA->>API: POST /modules/:id/activate (core.module.configure)
  API->>M: activateModule(moduleId)
  M->>DB: moduleDefinitions: published? code implemented?
  M->>DB: subscription standing ≠ lapsed
  M->>DB: entitlement exists (plan/add-on) and not suspended
  M->>DB: active entitlements → missingDependencies()
  alt dependencies missing
    M-->>OA: 409 "Activate catalog, inventory, crm, accounting first"
  else ok
    M->>DB: entitlement.status = activated, audit
    M-->>OA: 200, next session payload includes new navigation
  end
```
