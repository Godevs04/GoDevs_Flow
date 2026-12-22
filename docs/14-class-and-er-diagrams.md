# 14 — Class and Entity-Relationship Diagrams

> These class diagrams were drawn from the Mongoose models before the move to PostgreSQL and have not been redrawn. For the
> current relational schema (tables, keys, foreign keys, ER overview) see [doc 02](02-database-schema.md) and [doc 20](20-postgresql-data-layer.md).

The diagrams below are taken from `apps/api/src/models/{index,business,industry}.ts`. The field lists are abridged to the fields that matter for behaviour.

The models follow these conventions:

- Every business model is built with `tenantModel()`, so it carries `organizationId` and the tenant plugin. That field is omitted from the diagrams.
- `…Minor` fields hold paise, `…Milli` fields hold thousandths of a unit, and `rate` fields use the scale where 10000 = 100 %.

## 1. Platform and core

```mermaid
classDiagram
  class PlatformUser {
    email
    name
    role: super_admin/operator/support
    status
  }
  class Organization {
    name
    slug
    industry
    gstin
    currency
    status
    logoUrl
  }
  class Branch {
    name
    code
    address
    stateCode
    isDefault
  }
  class Warehouse {
    name
    code
    branchId
    isDefault
  }
  class User {
    email
    name
    passwordHash
    roleIds[]
    branchAccess: all,  branchIds[]
    status
  }
  class Role {
    name
    key
    permissions[]
    system
  }
  class Session {
    subjectType
    subjectId
    familyId
    refreshHash
    rotatedAt
    revokedAt
    expiresAt
  }
  class SubscriptionPlan {
    code
    name
    priceMonthlyMinor
    priceAnnualMinor
    trialDays
    includedModules[]
    limits
  }
  class Subscription {
    planCode
    status: trialing/active/past_due/suspended/cancelled
    interval
    currentPeriodEnd
    trialEndsAt
    graceEndsAt
    limits
  }
  class ModuleDefinition {
    moduleId
    lifecycle: draft/published
    priceMinor
    version
  }
  class ModuleEntitlement {
    moduleId
    status: available/activated/suspended/deactivated
    source
  }
  class Sequence {
    key
    value
  }
  class AuditLog {
    action
    entity
    entityId
    summary
    userId
    ip
    at
  }
  Organization "1" --> "*" Branch
  Branch "1" --> "*" Warehouse
  Organization "1" --> "*" User
  User "*" --> "*" Role
  User "1" --> "*" Session
  Organization "1" --> "1" Subscription
  Subscription "*" --> "1" SubscriptionPlan
  Organization "1" --> "*" ModuleEntitlement
  ModuleEntitlement "*" --> "1" ModuleDefinition
  Organization "1" --> "*" AuditLog
```

## 2. Catalogue and inventory

```mermaid
classDiagram
  class Category {
    name
    parentId
  }
  class Product {
    name
    sku
    barcode
    kind
    unit
    hsn
    taxRate
    priceIncludesTax
    salePriceMinor
    wholesalePriceMinor
    avgCostMinor
    tracking: none/batch/serial
    reorderLevelMilli
    isWeighed
    pluCode
    attributes
    variantGroupId
    drug
    menu
    warrantyMonths
  }
  class Recipe {
    productId
    ingredients: productId, qtyMilli
  }
  class Batch {
    productId
    batchNo
    expiryDate
    mrpMinor
    costMinor
  }
  class Serial {
    productId
    serialNo
    status
    warehouseId
    purchase
    sale
    warrantyUntil
  }
  class StockBalance {
    productId
    warehouseId
    batchId
    qtyMilli
  }
  class StockMovement {
    date
    type
    qtyMilli
    unitCostMinor
    balanceAfterMilli
    ref: kind, id, number
    userId
  }
  class StockAdjustment {
    number
    reason
    lines[]
    valueMinor
  }
  class StockTransfer {
    number
    fromWarehouseId
    toWarehouseId
    status: in_transit/received/cancelled
    lines[]
  }
  class StockCount {
    number
    warehouseId
    status: draft/posted
    lines: systemQty, countedQty
    adjustmentId
  }
  Category "1" --> "*" Product
  Product "1" --> "0..1" Recipe
  Product "1" --> "*" Batch
  Product "1" --> "*" Serial
  Product "1" --> "*" StockBalance
  Batch "0..1" --> "*" StockBalance
  StockBalance ..> StockMovement : every change writes one
  StockAdjustment ..> StockMovement
  StockTransfer ..> StockMovement
  StockCount --> StockAdjustment : posts
```

## 3. Sales and purchasing

```mermaid
classDiagram
  class Customer {
    name
    phone
    gstin
    stateCode
    priceTier
    creditLimitMinor
    loyaltyPoints
    measurements
    balanceMinor
  }
  class Supplier {
    name
    gstin
    stateCode
    paymentTermsDays
    balanceMinor
  }
  class SalesInvoice {
    number
    kind: invoice/credit_note
    branchId
    warehouseId
    lines[]
    totals
    taxSummary
    payments[]
    balanceMinor
    status
    idempotencyKey
    template: id, version
    originalInvoiceId
  }
  class CustomerReceipt {
    number
    amountMinor
    method
    allocations[]
  }
  class RegisterShift {
    register
    status
    openingFloatMinor
    cashMovements[]
    expectedCashMinor
    countedCashMinor
    differenceMinor
  }
  class PurchaseOrder {
    number
    supplierId
    lines: receivedQtyMilli
    status: draft/pending_approval/approved/partially_received/received/cancelled
  }
  class PurchaseReceipt {
    number
    kind: receipt/return
    supplierInvoiceNo
    lines: batchNo, expiry, serialNos
    balanceMinor
    dueDate
    idempotencyKey
  }
  class SupplierPayment {
    number
    amountMinor
    method
    allocations[]
  }
  Customer "1" --> "*" SalesInvoice
  SalesInvoice "1" --> "*" SalesInvoice : credit notes (originalInvoiceId)
  Customer "1" --> "*" CustomerReceipt
  CustomerReceipt ..> SalesInvoice : allocates to
  RegisterShift "1" --> "*" SalesInvoice : shiftId
  Supplier "1" --> "*" PurchaseOrder
  PurchaseOrder "1" --> "*" PurchaseReceipt
  PurchaseReceipt "1" --> "*" PurchaseReceipt : returns (originalReceiptId)
  Supplier "1" --> "*" SupplierPayment
  SupplierPayment ..> PurchaseReceipt : allocates to
```

## 4. Accounting and printing

```mermaid
classDiagram
  class Account {
    code
    name
    type: asset/liability/equity/income/expense
    subtype
    system
  }
  class JournalEntry {
    number
    date
    kind: auto/manual/reversal
    source: kind, id, number
    postingKey
    lines[]
    totalMinor
    reversalOf
    reversedBy
  }
  class JournalLine {
    accountId
    debitMinor
    creditMinor
    partyType
    partyId
  }
  class Expense {
    number
    accountId
    payee
    amountMinor
    taxMinor
    method
    status
  }
  class DocumentTemplate {
    name
    docType
    paper: preset, widthMm, marginMm
    settings
    version
    isDefault
    branchIds[]
  }
  class DocumentTemplateVersion {
    templateId
    version
    paper
    settings
  }
  class PrinterProfile {
    name
    kind
    widthMm
    charsPerLine
    connection
  }
  JournalEntry "1" *-- "2..*" JournalLine
  JournalLine "*" --> "1" Account
  JournalEntry "0..1" --> "0..1" JournalEntry : reversal
  Expense ..> JournalEntry : posts
  DocumentTemplate "1" --> "*" DocumentTemplateVersion
```

## 5. HR and payroll

```mermaid
classDiagram
  class Employee {
    code
    name
    joinDate
    exitDate
    status
    department
    designation
    branchId
    monthlyCtcMinor
    pf/esi/ptApplicable
    tdsMonthlyMinor
    bank
    ids
    leaveBalance
    commissionRate
  }
  class Attendance {
    employeeId
    date YYYY-MM-DD
    status
    checkIn
    checkOut
    overtimeMinutes
  }
  class LeaveRequest {
    employeeId
    type
    from
    to
    daysMilli
    status
  }
  class Holiday {
    date
    name
    optional
  }
  class PayrollSettings {
    components
    statutory
    leavePolicy
    daysBasis
    version
  }
  class PayrollRun {
    period YYYY-MM
    status: draft/approved/paid/cancelled
    grossMinor
    netMinor
    settingsVersion
  }
  class Payslip {
    period
    employee snapshot
    paidDaysMilli
    lopDaysMilli
    earnings[]
    deductions[]
    employer[]
    netMinor
  }
  class SalaryAdvance {
    employeeId
    amountMinor
    monthlyRecoveryMinor
    recoveredMinor
    status: open/closed
  }
  Employee "1" --> "*" Attendance
  Employee "1" --> "*" LeaveRequest
  PayrollRun "1" --> "*" Payslip
  Payslip "*" --> "1" Employee
  PayrollRun ..> PayrollSettings : settingsVersion
  Employee "1" --> "*" SalaryAdvance
```

## 6. Industry operations

```mermaid
classDiagram
  class Floor {
    branchId
    name
    sort
  }
  class DiningTable {
    floorId
    name
    seats
    shape
    status: free/occupied/billing/reserved
    currentOrderId
  }
  class RestaurantOrder {
    number
    token
    type: dine_in/takeaway/delivery
    tableId
    items: status,kotNo,modifiers,billedInvoiceId
    kots[]
    status
  }
  class Reservation {
    name
    at
    covers
    tableId
    status
  }
  class Bom {
    productId
    outputQtyMilli
    components: qtyMilli, scrapRate
    operations[]
    overheadMinor
    version
  }
  class WorkOrder {
    number
    bomId
    plannedQtyMilli
    producedQtyMilli
    materials: required, issued
    qc[]
    materialCostMinor
    absorbedCostMinor
    status
  }
  class JobCard {
    number
    asset: serialNo, registrationNo
    complaint
    technician
    parts[]
    labour[]
    status
    warranty
    invoiceId
  }
  class Appointment {
    staffId
    start
    end
    services[]
    status
    invoiceId
  }
  class Alteration {
    number
    items: garment, work, measurements
    tailor
    dueDate
    status
    advanceMinor
  }
  Floor "1" --> "*" DiningTable
  DiningTable "1" --> "0..1" RestaurantOrder : current
  RestaurantOrder ..> SalesInvoice : billed via createSale
  Bom "1" --> "*" WorkOrder
  JobCard ..> SalesInvoice : delivered via createSale
  Appointment ..> SalesInvoice : billed via createSale
  class SalesInvoice
```

## 7. Entity-relationship overview

```mermaid
erDiagram
  ORGANIZATION ||--|{ BRANCH : has
  BRANCH ||--|{ WAREHOUSE : has
  ORGANIZATION ||--|{ USER : employs
  USER }o--o{ ROLE : holds
  ORGANIZATION ||--o{ MODULE_ENTITLEMENT : owns
  ORGANIZATION ||--|| SUBSCRIPTION : pays
  CATEGORY ||--o{ PRODUCT : groups
  PRODUCT ||--o{ BATCH : "tracked in"
  PRODUCT ||--o{ SERIAL : "tracked as"
  PRODUCT ||--o{ STOCK_BALANCE : "held as"
  WAREHOUSE ||--o{ STOCK_BALANCE : stores
  PRODUCT ||--o{ STOCK_MOVEMENT : "moves via"
  CUSTOMER ||--o{ SALES_INVOICE : buys
  SALES_INVOICE ||--o{ STOCK_MOVEMENT : causes
  SALES_INVOICE ||--o{ JOURNAL_ENTRY : posts
  SUPPLIER ||--o{ PURCHASE_ORDER : receives
  PURCHASE_ORDER ||--o{ PURCHASE_RECEIPT : "fulfilled by"
  PURCHASE_RECEIPT ||--o{ JOURNAL_ENTRY : posts
  SUPPLIER ||--o{ SUPPLIER_PAYMENT : "paid by"
  ACCOUNT ||--o{ JOURNAL_ENTRY : "lines reference"
  EMPLOYEE ||--o{ ATTENDANCE : marks
  EMPLOYEE ||--o{ LEAVE_REQUEST : requests
  PAYROLL_RUN ||--|{ PAYSLIP : contains
  EMPLOYEE ||--o{ PAYSLIP : receives
  PRODUCT ||--o| RECIPE : "made with"
  PRODUCT ||--o{ BOM : "built by"
  BOM ||--o{ WORK_ORDER : "used by"
  DINING_TABLE ||--o| RESTAURANT_ORDER : seats
  RESTAURANT_ORDER ||--o{ SALES_INVOICE : "billed as"
  JOB_CARD ||--o| SALES_INVOICE : "billed as"
  DOCUMENT_TEMPLATE ||--|{ DOCUMENT_TEMPLATE_VERSION : versions
```

## 8. Service layer

```mermaid
classDiagram
  class SalesService {
    +createSale(ctx, input) SalesInvoice
    +createReturn(ctx, invoiceId, input) CreditNote
    +voidSale(ctx, invoiceId, reason)
    +receivePayment(ctx, input) CustomerReceipt
    +priceFor(product, tier) Minor
    +branchContext(ctx, branchId, warehouseId)
  }
  class PurchaseService {
    +createReceipt(ctx, input) PurchaseReceipt
    +createPurchaseReturn(ctx, receiptId, input)
    +paySupplier(ctx, input) SupplierPayment
  }
  class StockService {
    +moveStock(ctx, movement) StockBalance
    +allocateBatches(ctx, productId, warehouseId, qty)
    +sellSerials(ctx, ...)
    +receiveSerials(ctx, ...)
    +upsertBatch(ctx, productId, batch)
    +updateAverageCost(ctx, productId, qty, cost)
    +onHand(ctx, productId, warehouseId)
  }
  class InventoryOperations {
    +createAdjustment(ctx, input)
    +dispatchTransfer(ctx, input)
    +receiveTransfer(ctx, id)
    +cancelTransfer(ctx, id)
    +startCount(ctx, input)
    +saveCount(ctx, id, counted)
    +postCount(ctx, id)
  }
  class LedgerService {
    +ensureChartOfAccounts(session)
    +postJournal(ctx, entry) JournalEntry
    +reverseJournal(ctx, id, memo)
    +reverseSource(ctx, sourceId, memo)
  }
  class ModuleService {
    +listModulesForTenant()
    +activateModule(moduleId, actor)
    +deactivateModule(moduleId)
  }
  class Sequence {
    +nextNumber(session, series, opts) string
  }
  class Ctx {
    session
    userId
    userName
    settings
    can(permission)
  }
  SalesService --> StockService
  SalesService --> LedgerService
  SalesService --> Sequence
  PurchaseService --> StockService
  PurchaseService --> LedgerService
  PurchaseService --> Sequence
  InventoryOperations --> StockService
  InventoryOperations --> LedgerService
  SalesService ..> Ctx
  PurchaseService ..> Ctx
```

Restaurant billing (`POST /restaurant/orders/:id/bill`), job-card delivery and appointment billing all call `SalesService.createSale`. Every invoice in the system therefore follows the same tax, stock and posting rules.
