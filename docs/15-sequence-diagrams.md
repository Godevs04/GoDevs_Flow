# 15 — Sequence Diagrams

These sequences describe how the API's route handlers and services behave today. "TX" marks one PostgreSQL transaction opened by `inTransaction` (`src/db/client.ts`): `BEGIN`, then `set_config('app.org_id', …)` so row-level security applies, then the work, then `COMMIT`. Services called inside it use `db()` and join the same transaction; there is no session object to pass. Serialization failures and deadlocks are retried (up to 3 attempts). Doc 20 §4 has the patterns.

## 1. Login and refresh-token rotation

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant API as /api/v1/auth
  participant DB as users / sessions
  B->>API: POST /auth/login {email, password}
  API->>DB: withoutTenant("login: resolve account by email"): find users by email across organisations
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
  API->>DB: UPDATE sessions SET rotatedAt WHERE refreshHash = h AND not rotated, revoked or expired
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
  participant DB as PostgreSQL (TX)
  POS->>R: lines, customer, payments, Idempotency-Key
  R->>R: requirePermission(pos.sale.create, branch) + Zod
  R->>DB: inTransaction: BEGIN, set app.org_id
  R->>S: createSale(ctx{settings, can})
  S->>DB: sales_invoices WHERE idempotencyKey = key
  alt replay
    S-->>POS: original invoice (no new effects)
  end
  S->>DB: load products, customer, categories
  S->>S: priceFor(tier/offer) + discount-limit check (pos.discount.approve)
  S->>S: calculateDocument → CGST/SGST or IGST, cess, rounding
  S->>S: credit-limit check for unpaid balance
  S->>DB: nextNumber INV: INSERT INTO sequences … ON CONFLICT DO UPDATE value + 1 (row locked until commit)
  S->>DB: store credit / loyalty: UPDATE … WHERE balance >= amount
  loop each line
    S->>DB: allocateBatches (FEFO) / sellSerials / recipe ingredients
    S->>DB: moveStock: UPDATE stock_balances … WHERE qtyMilli >= need, INSERT stock_movements
  end
  S->>DB: INSERT sales_invoices with lines, batches, taxes, payments
  S->>DB: postJournal sale:{id} (Dr cash/bank/AR, Cr sales, output GST) + customer balance
  S->>DB: postJournal cogs:{id} (Dr 5000 Cr 1200)
  S->>S: afterCommit(workflow triggers)
  DB-->>R: COMMIT, deferred journal-balance trigger checked (or ROLLBACK everything on any error)
  R->>DB: INSERT audit_logs invoice.created
  R-->>POS: 201 invoice
  POS->>R: GET /print/sales/:id → render template / ESC/POS
```

## 3. Goods receipt and supplier payment

```mermaid
sequenceDiagram
  autonumber
  participant U as Storekeeper
  participant P as createReceipt
  participant DB as PostgreSQL (TX)
  U->>P: POST /purchases {supplier, bill no, PO id, lines with batch/expiry/serials}
  P->>DB: purchase_receipts WHERE idempotencyKey = key (replay returns the original)
  P->>P: validate batch+expiry for batch items, serial count = qty, PO open qty
  P->>DB: nextNumber("GRN") on the locked sequences row
  loop each line
    P->>DB: upsertBatch / receiveSerials (conditional on current serial status)
    P->>DB: updateAverageCost: SELECT products … FOR UPDATE, then update avgCostMinor
    P->>DB: moveStock +qty (purchase): INSERT … ON CONFLICT DO UPDATE stock_balances, INSERT stock_movements
  end
  P->>DB: INSERT purchase_receipts with lines and taxes (balance, due date)
  P->>DB: postJournal: Dr 1200 Inventory (or 6500), Dr input GST 1301-1304, Cr 2000 AP (supplier)
  P->>DB: PO received qty → partially_received / received
  DB-->>U: 201 GRN
  U->>DB: POST /suppliers/:id/payments {amount, method}
  Note over DB: paySupplier (TX): allocate to oldest open bills, each with<br/>UPDATE purchase_receipts … WHERE balanceMinor >= take,<br/>Dr 2000 AP / Cr cash or bank, PAY number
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
  API->>API: UPDATE dining_tables SET occupied WHERE status in (free, reserved)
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
  participant DB as PostgreSQL (TX)
  PL->>API: POST /work-orders {bomId, plannedQty}
  API->>DB: materials = BOM components × qty × (1 + scrap)
  PL->>API: POST /work-orders/:id/release
  PL->>API: POST /work-orders/:id/issue {lines}
  API->>DB: SELECT work_orders … FOR UPDATE (one issue or output at a time)
  API->>DB: FEFO batches, moveStock − (production_issue)
  API->>DB: postJournal Dr 1210 WIP / Cr 1200 Inventory
  PL->>API: POST /work-orders/:id/produce {passed, rejected}
  API->>DB: SELECT work_orders … FOR UPDATE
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
  participant DB as PostgreSQL (TX)
  HR->>API: POST /payroll/runs {period}
  loop active employees
    API->>DB: attendance + leave → paid days (unmarked = present, join/exit prorated)
    API->>API: computePayslip (components, PF ceiling, ESI threshold, PT slab, TDS, advance recovery)
  end
  API->>DB: INSERT payroll_runs (draft) + payslips + payslip_lines, link approved reimbursements
  Note over DB: partial unique index payroll_runs_period_live_key:<br/>a concurrent second run for the period fails, reported as 409
  HR->>API: POST /payroll/runs/:id/approve
  API->>DB: UPDATE payroll_runs SET approved WHERE id AND status = draft (count must be 1)
  API->>DB: postJournal Dr 6000/6010/6020, Cr 2310 PF, 2320 ESI, 2330 PT, 2340 TDS, 1150 advances, 2300 salaries payable
  HR->>API: POST /payroll/runs/:id/pay {method}
  API->>DB: UPDATE payroll_runs SET paid WHERE status = approved, postJournal Dr 2300 / Cr bank or cash
```

## 7. Module activation with dependency check

```mermaid
sequenceDiagram
  autonumber
  participant OA as Org admin
  participant API as admin.routes
  participant M as activateModule
  participant DB as PostgreSQL
  OA->>API: POST /modules/:id/activate (core.module.configure)
  API->>M: activateModule(moduleId)
  M->>DB: moduleDefinitions: published? code implemented?
  M->>DB: subscription standing ≠ lapsed
  M->>DB: entitlement exists (plan/add-on) and not suspended
  M->>DB: active entitlements → missingDependencies()
  alt dependencies missing
    M-->>OA: 409 "Activate catalog, inventory, crm, accounting first"
  else ok
    M->>DB: UPDATE module_entitlements SET activated, then audit
    M-->>OA: 200, next session payload includes new navigation
  end
```
