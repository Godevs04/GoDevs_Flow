# How it is built

## 1. Architecture

```mermaid
flowchart TB
  Web[Website] --> API
  Phone[Phone app] --> API
  API --> Gate[Sign-in, business, branch, right, module, plan]
  Gate --> Shared
  subgraph Packs[Trade packs: data and settings, no engine of their own]
    Reg[Registry: footwear, dairy, status pilot]
    Conf[Trade settings, checked and logged]
    Det[Facts of an item, checked]
  end
  Reg --> Shared
  Conf --> Shared
  Det --> Shared
  subgraph Shared[Shared services for every trade]
    Items --> Stock[Stock ledger, batches, held stock]
    Buying --> Stock
    Selling --> Stock
    Orders[Sales orders] --> Selling
    Prices[Price lists] --> Selling
    Quarantine --> Stock
    Transfers --> Stock
    Stock --> Books[Double-entry books]
    Selling --> Books
    Buying --> Books
  end
  Shared --> PG[(One PostgreSQL, row security for each business)]
```

A pack is a set of values in `packages/shared/src/industry`: words, groups, roles, first steps, reports, usual unit and tracking. The
shared services ask for a setting ("must returned goods be inspected?") and never for a trade.

## 2. Tables

```mermaid
erDiagram
  PRODUCTS ||--o{ PRODUCTS : "style has sizes"
  PRODUCTS ||--o{ BATCHES : has
  SUPPLIERS ||--o{ BATCHES : delivered
  PRODUCTS ||--o{ STOCK_BALANCES : "stands in"
  PRODUCTS ||--o{ STOCK_HOLDS : "is kept back"
  BATCHES ||--o{ STOCK_HOLDS : "is kept back"
  WAREHOUSES ||--o{ STOCK_HOLDS : at
  STOCK_TRANSFERS ||--|{ STOCK_TRANSFER_LINES : moves
  PRICE_LISTS ||--|{ PRICE_LIST_ITEMS : agrees
  PRODUCTS ||--o{ PRICE_LIST_ITEMS : priced
  PRICE_LISTS ||--o{ CUSTOMERS : "applies to"
  CUSTOMERS ||--o{ SALES_ORDERS : places
  SALES_ORDERS ||--|{ SALES_ORDER_LINES : has
  PRODUCTS ||--o{ SALES_ORDER_LINES : ordered
  SALES_ORDERS ||--o{ SALES_INVOICES : "billed in parts"
  SALES_ORDERS ||--o{ STOCK_RESERVATIONS : holds
  SIZE_RUNS }o--|| ORGANIZATIONS : "usual mix of"
```

New: `size_runs`, `price_lists`, `price_list_items`, `stock_holds`, `sales_orders`, `sales_order_lines`. Money is kept in whole paise
and quantities in thousandths, as everywhere. JSON is used only for the facts of an item, the trade settings and the sizes of a usual mix.

## 3. Migration

There is one: `20261231090000_footwear_dairy_foundation`. It only adds: 6 tables, 4 lists of states, new columns that are empty or have a
default, and 5 new values in two existing lists. No row is rewritten. The new tables are covered by the row security script, which
protects each table with a business column.

## 4. Endpoints

All under `/api/v1`. The right that is needed stands behind each.

| Area | Endpoints |
|---|---|
| Size table | `GET` and `PATCH /products/:id/grid` (view, edit), `POST /products/:id/copy` (create) |
| Usual mixes | `GET`, `POST`, `PATCH`, `DELETE /size-runs` (view, create, edit) |
| Lists | `POST /products/import` (create; now with sizes), `GET /products/export` (view; cost only with the right to see it) |
| Batches | `GET /stock/batches/:id`, `POST /stock/batches/:id/status` (`inventory.hold.create`) |
| Quarantine | `GET /stock/holds`, `GET /stock/holds/:id` (`inventory.hold.view`), `POST /stock/holds` (`.create`), `POST /stock/holds/:id/decide` (`.approve`) |
| Transfers | `GET /stock/transfer-places`, `POST /stock/transfers/request`, `/:id/decide`, `/:id/dispatch`, `/:id/receive`, `/:id/cancel` |
| Price lists | `GET`, `POST`, `PUT`, `DELETE /price-lists` (`wholesale.pricelist.view`, `.manage`) |
| Sales orders | `GET /sales-orders`, `GET /:id`, `POST`, `PUT /:id`, `/preview`, `/:id/confirm`, `/:id/hold`, `/:id/deliver`, `/:id/end` (`wholesale.order.view`, `.create`) |
| Returns | `GET /sales/for-return` finds a bill of another branch; `POST /sales/:id/return` and `/exchange` take the state of the goods |
| Settings and reports | `GET /settings/trade`, and `GET /reports/` with sizes, colours, size-curve, stock-ageing, margins, returns, channels, suppliers, batches, losses, buy-sell |

## 5. Reused and new services

| Service | Reused or new | Why |
|---|---|---|
| Stock ledger, batch choice, held stock | Reused | A second one would give two answers to "how many are left" |
| Bills, returns, exchange, offers, tax | Reused, with optional inputs | Without the new inputs they do what they did |
| Purchase orders, receipts, supplier accounts | Reused, with dates and refused goods | |
| Books, numbering, audit, repeated-request guard, plans | Reused as they are | |
| Quarantine | New | No place existed for goods that are here but may not be sold |
| Sales orders | New | A quotation holds no stock, and a bill takes it at once. The delivery itself is an ordinary bill |
| Price lists | New | There was only one wholesale price for each item |

## 6. Security

| Checked | Result |
|---|---|
| Another business through each new address | Refused; test in `pack-safety.test.ts` and in the browser |
| A person of one branch | Sees and moves only the goods of that branch. When asking for stock, another branch shows its name only, no quantities |
| Prices and cost | Cost and margin only with the right to see them, also in the downloaded list |
| Prices sent by the phone or website | Not trusted; the server works out the price, the offer and the agreed price |
| Two requests at the same moment | Orders, batches and items are locked. Two deliveries together never send more than was ordered |
| Downloaded lists | Cells that a spreadsheet would run as a formula are made harmless |
| Pack details and settings | Unknown fields are refused; every change of the settings is in the audit log |

Two weaknesses were found and fixed: the batch list and the age-of-stock report took time with the square of the number of items (18
seconds for the batch list in a very large shop). A few such requests could have kept the server busy. The batch list was already in
the live version. No open finding is known. An outside security test has not been done.
