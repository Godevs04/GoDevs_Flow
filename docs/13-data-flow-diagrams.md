# 13 — Data Flow Diagrams

Notation (Gane–Sarson, drawn in Mermaid):

- **Rounded boxes** are processes: `P1`, `P2.1`, and so on.
- **Cylinders** are data stores: `D1`, `D2`, and so on. Each maps to MongoDB collections.
- **Rectangles** are external entities.

Every flow inside the tenant boundary is filtered by `organizationId`, as described in doc 12 §4.

## Data store key

| Id | Store | Collections |
|---|---|---|
| D1 | Identity & access | users, roles, sessions, platformUsers |
| D2 | Organisation | organizations, branches, warehouses, businessSettings, sequences |
| D3 | Commercial | subscriptionPlans, subscriptions, moduleDefinitions, moduleEntitlements |
| D4 | Catalogue | products, categories, recipes, boms |
| D5 | Parties | customers, suppliers |
| D6 | Stock | stockBalances, stockMovements, batches, serials, stockAdjustments, stockTransfers, stockCounts |
| D7 | Sales | salesInvoices (invoices and credit notes), customerReceipts, registerShifts |
| D8 | Purchasing | purchaseOrders, purchaseReceipts (GRN, bills and returns), supplierPayments |
| D9 | Ledger | accounts, journalEntries, expenses |
| D10 | People | employees, attendance, leaveRequests, holidays, payrollSettings, payrollRuns, payslips, salaryAdvances |
| D11 | Operations | floors, diningTables, restaurantOrders, reservations, workOrders, jobCards, appointments, alterations |
| D12 | Documents | documentTemplates, documentTemplateVersions, printerProfiles |
| D13 | Audit | auditLogs, platformAuditLogs |

## Level 0 — context diagram

```mermaid
flowchart LR
  CUST[Customer]
  SUP[Supplier]
  STAFF[Staff user]
  OWNER[Owner / admin]
  EMP[Employee]
  TGD[TeamGoDevs operator]
  BANK[Bank / payment channel]
  P0(("0<br/>GoDevsFlow"))
  CUST -- "order, payment, returns" --> P0
  P0 -- "invoice, receipt, credit note, statement" --> CUST
  SUP -- "goods, supplier bill" --> P0
  P0 -- "purchase order, debit note, payment advice" --> SUP
  STAFF -- "bills, KOTs, stock ops, attendance" --> P0
  P0 -- "screens, KDS tickets, printouts" --> STAFF
  OWNER -- "settings, roles, approvals" --> P0
  P0 -- "dashboards, reports, financial statements" --> OWNER
  EMP -- "leave requests" --> P0
  P0 -- "payslips" --> EMP
  P0 -- "salary / supplier payouts (recorded)" --> BANK
  TGD -- "plans, module catalogue, tenant status" --> P0
  P0 -- "tenant & subscription metrics" --> TGD
```

## Level 1 — major processes

The Level 1 view is split across two diagrams to keep it readable. P1 to P4 are the trade and stock processes. P5 to P10 are the people, operations and administration processes. P1, P2, P3, P5 and P9 also append to **D13 Audit**; that flow is not drawn.

### Level 1a — trade, stock and ledger

```mermaid
flowchart LR
  CUST[Customer] --> P1
  STAFF[Staff] --> P1
  SUP[Supplier] --> P2
  P1("P1 Sell & bill<br/>POS, returns, receipts, registers")
  P2("P2 Buy<br/>PO, GRN + bill, returns, supplier pay")
  P3("P3 Manage stock<br/>adjust, transfer, count")
  P4("P4 Account<br/>journals, expenses, statements, GST")
  D4[("D4 Catalogue")]
  D5[("D5 Parties")]
  D6[("D6 Stock")]
  D7[("D7 Sales")]
  D8[("D8 Purchasing")]
  D9[("D9 Ledger")]
  D4 -- "price, tax, recipe" --> P1
  P1 <-- "balance, loyalty" --> D5
  P1 -- "sale movements" --> D6
  P1 -- "invoice" --> D7
  P1 -- "revenue, GST, COGS" --> D9
  P2 <-- "supplier balance" --> D5
  P2 -- "GRN, bill, PO" --> D8
  P2 -- "purchase movements" --> D6
  P2 -- "avg cost" --> D4
  P2 -- "AP, input GST" --> D9
  P3 <--> D6
  P3 -- "shrinkage, opening" --> D9
  P4 <--> D9
  P4 -- "statements, GST" --> OWNER[Owner]
```

### Level 1b — people, operations and administration

```mermaid
flowchart LR
  EMP[Employee] --> P5
  WAIT[Waiter / kitchen] --> P6
  PLAN[Planner] --> P7
  DESK[Service desk] --> P8
  ADMIN[Org admin] --> P9
  TGD[TeamGoDevs] --> P10
  P5("P5 People & payroll<br/>attendance, leave, payroll run")
  P6("P6 Restaurant<br/>orders, KOT, KDS, bill")
  P7("P7 Manufacture<br/>BOM, issue, produce")
  P8("P8 Service desk<br/>job cards, appointments, alterations")
  P9("P9 Administer<br/>org, users, roles, modules")
  P10("P10 Platform admin<br/>tenants, plans, catalogue")
  P1("P1 Sell & bill")
  D10[("D10 People")]
  D11[("D11 Operations")]
  D6[("D6 Stock")]
  D9[("D9 Ledger")]
  D1[("D1 Identity")]
  D3[("D3 Commercial")]
  P5 <--> D10
  P5 -- "salary, statutory" --> D9
  P6 <--> D11
  P6 -- "bill" --> P1
  P7 <--> D11
  P7 -- "issue, receipt" --> D6
  P7 -- "WIP" --> D9
  P8 <--> D11
  P8 -- "deliver, bill" --> P1
  P9 <--> D1
  P9 <--> D3
  P10 <--> D3
```

## Level 2 — P1 Sell & bill (POST /sales)

```mermaid
flowchart TB
  CASH[Cashier] -- "lines, customer, payments,<br/>Idempotency-Key" --> P11
  P11("P1.1 Authorise<br/>pos.sale.create + branch") --> P12
  D7[("D7 Sales")]
  P12("P1.2 Replay check<br/>idempotencyKey exists?") -- "yes: return original" --> CASH
  P12 -- "no" --> P13
  D4[("D4 Catalogue")] -- "price, tax rate, tracking, recipe" --> P13
  D5[("D5 Parties")] -- "tier, credit limit, state" --> P13
  P13("P1.3 Price & tax<br/>calculateDocument, discount limits, place of supply") --> P14
  P14("P1.4 Allocate stock<br/>FEFO batches / serials / recipe ingredients") --> P15
  D6[("D6 Stock")]
  P14 -- "conditional decrement + movement" --> D6
  P15("P1.5 Number & save<br/>INV/BRANCH/FY/n") --> D7
  D2[("D2 sequences")] <--> P15
  P15 --> P16("P1.6 Post journals<br/>sale:id, cogs:id")
  P16 --> D9[("D9 Ledger")]
  P16 -- "customer balance (credit)" --> D5
  P15 --> P17("P1.7 Loyalty & audit") --> D13[("D13 Audit")]
  P17 -- "invoice + template version" --> CASH
```

All of P1.2 to P1.7 run in **one MongoDB transaction**. If any step fails, the whole bill rolls back, including the stock change and the invoice number.

## Level 2 — P2 Purchase receipt (POST /purchases)

```mermaid
flowchart TB
  SK[Storekeeper] -- "supplier bill no, lines,<br/>batch/expiry/serials, PO ref" --> P21
  P21("P2.1 Authorise & validate<br/>batch+expiry for batch items, serial count = qty") --> P22
  D8[("D8 Purchasing")] -- "PO open qty" --> P22
  P22("P2.2 Tax & totals<br/>input CGST/SGST/IGST") --> P23
  P23("P2.3 Receive stock<br/>upsert batch, receive serials, +movement") --> D6[("D6 Stock")]
  P23 --> P24("P2.4 Update average cost") --> D4[("D4 Catalogue")]
  P24 --> P25("P2.5 Save GRN/bill<br/>GRN number, balance, due date") --> D8
  P25 --> P26("P2.6 Post AP journal<br/>Dr 1200 / 6500 + input tax, Cr 2000 (supplier)")
  P26 --> D9[("D9 Ledger")]
  P26 -- "supplier balance" --> D5[("D5 Parties")]
  P25 --> P27("P2.7 Update PO received qty / status") --> D8
  PAY[Accountant] -- "amount, method" --> P28("P2.8 Pay supplier<br/>FIFO allocation to open bills")
  P28 --> D8
  P28 -- "Dr 2000 Cr cash/bank" --> D9
```
