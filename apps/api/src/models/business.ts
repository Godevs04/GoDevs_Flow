/**
 * Business-domain models (catalogue, parties, inventory, sales, purchasing, accounting, printing).
 * Conventions: money = integer minor units (`…Minor`), quantity = milli-units (`…Milli`),
 * tax rates = RATE_SCALE (1800 = 18%). Every model is tenant-scoped through `tenantModel`.
 */
import { Schema } from 'mongoose';
import { addressDef, lineTaxDef, ObjectId, taxSummaryDef, tenantModel, totalsDef } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

// ------------------------------------------------------------------ settings

export const BusinessSettings = tenantModel('BusinessSettings', 'businessSettings', {
  negativeStock: { type: String, enum: ['block', 'allow'], default: 'block' },
  roundToRupee: { type: Boolean, default: true },
  /** Discount a user without pos.discount.approve may give, RATE_SCALE (1000 = 10%). */
  cashierDiscountLimitRate: { type: Number, default: 1000 },
  /** Loyalty points earned per ₹100 billed (0 disables). */
  loyaltyPointsPer100: { type: Number, default: 1 },
  /** Value of one loyalty point in paise when redeemed. */
  loyaltyPointValueMinor: { type: Number, default: 100 },
  fyStartMonth: { type: Number, default: 4 },
  /** Consignment value above which a dispatch needs an e-way bill number (or a recorded exemption). */
  ewayBillThresholdMinor: { type: Number, default: 5_000_000 },
  upiId: String,
  invoiceTerms: String,
  defaultTemplates: { type: Map, of: ObjectId, default: {} },
  /** Invoice / credit-note number rules (see modules/sales/numbering.ts). Empty = the original INV/{BRANCH}/{FY}/{SEQ}. */
  numberRules: [{ _id: false, series: { type: String, enum: ['INV', 'CN'], required: true }, branchId: ObjectId, pattern: { type: String, required: true }, pad: { type: Number, default: 5 } }],
}, [[{}, { unique: true }]]);

// ------------------------------------------------------------------ catalogue

export const Category = tenantModel('Category', 'categories', {
  name: { type: String, required: true, trim: true },
  parentId: { type: ObjectId, ref: 'Category' },
  /** Items in this category cannot be returned (e.g. innerwear, cut fabric); printed on invoice terms. */
  nonReturnable: { type: Boolean, default: false },
  archivedAt: Date,
}, [[{ name: 1 }, { unique: true }]]);

export const PRODUCT_KINDS = ['standard', 'service', 'raw_material', 'semi_finished', 'finished_good', 'menu_item', 'ingredient', 'medicine'] as const;

export const Product = tenantModel('Product', 'products', {
  name: { type: String, required: true, trim: true },
  sku: { type: String, required: true, trim: true },
  barcode: { type: String, trim: true },
  kind: { type: String, enum: PRODUCT_KINDS, default: 'standard' },
  categoryId: { type: ObjectId, ref: 'Category' },
  brand: String,
  unit: { type: String, default: 'pcs' },
  hsn: String,
  taxRate: { type: Number, default: 0 },
  cessRate: { type: Number, default: 0 },
  priceIncludesTax: { type: Boolean, default: true },
  salePriceMinor: { type: Number, default: 0 },
  mrpMinor: Number,
  wholesalePriceMinor: Number,
  purchasePriceMinor: { type: Number, default: 0 },
  /** Weighted average cost per unit (minor), maintained by stock receipts. */
  avgCostMinor: { type: Number, default: 0 },
  trackInventory: { type: Boolean, default: true },
  tracking: { type: String, enum: ['none', 'batch', 'serial'], default: 'none' },
  reorderLevelMilli: { type: Number, default: 0 },
  reorderQtyMilli: { type: Number, default: 0 },
  isWeighed: { type: Boolean, default: false },
  /** 6-digit item code used in variable-weight barcodes. */
  pluCode: String,
  variantGroupId: { type: ObjectId, ref: 'Product' },
  attributes: { type: Map, of: String, default: undefined },
  offer: { priceMinor: Number, from: Date, to: Date },
  warrantyMonths: Number,
  drug: { genericName: String, manufacturer: String, schedule: { type: String, enum: ['OTC', 'H', 'H1', 'X', 'G'] }, composition: String, packSize: String },
  menu: { station: String, foodType: { type: String, enum: ['veg', 'non_veg', 'egg'] }, modifiers: [{ _id: false, name: String, priceMinor: Number }] },
  description: String,
  /** Not accepted back on returns (its category can also be non-returnable); printed on invoice terms. */
  nonReturnable: { type: Boolean, default: false },
  /** Org-defined custom field values (validated against the customisation config). */
  custom: { type: Object, default: undefined },
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
}, [
  [{ sku: 1 }, { unique: true }],
  [{ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } }],
  [{ pluCode: 1 }, { unique: true, partialFilterExpression: { pluCode: { $type: 'string' } } }],
  [{ name: 1 }],
  [{ categoryId: 1 }],
  [{ variantGroupId: 1 }],
]);

// ------------------------------------------------------------------ parties

export const Customer = tenantModel('Customer', 'customers', {
  name: { type: String, required: true, trim: true },
  phone: String,
  email: String,
  gstin: String,
  address: addressDef,
  stateCode: String,
  group: String,
  priceTier: { type: String, enum: ['retail', 'wholesale'], default: 'retail' },
  creditLimitMinor: { type: Number, default: 0 },
  creditDays: { type: Number, default: 0 },
  loyaltyPoints: { type: Number, default: 0 },
  /** Boutique/tailoring measurements, e.g. { chest: "38in" }. */
  measurements: { type: Map, of: String, default: undefined },
  /** Receivable balance (minor). Maintained atomically with each posting; the ledger is the audit trail. */
  balanceMinor: { type: Number, default: 0 },
  notes: String,
  /** Org-defined custom field values (validated against the customisation config). */
  custom: { type: Object, default: undefined },
  archivedAt: Date,
}, [[{ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } }], [{ name: 1 }]]);

export const Supplier = tenantModel('Supplier', 'suppliers', {
  name: { type: String, required: true, trim: true },
  phone: String,
  email: String,
  gstin: String,
  address: addressDef,
  stateCode: String,
  paymentTermsDays: { type: Number, default: 0 },
  /** Payable balance (minor). */
  balanceMinor: { type: Number, default: 0 },
  notes: String,
  /** Org-defined custom field values (validated against the customisation config). */
  custom: { type: Object, default: undefined },
  archivedAt: Date,
}, [[{ name: 1 }]]);

// ------------------------------------------------------------------ inventory

export const Batch = tenantModel('Batch', 'batches', {
  productId: { type: ObjectId, ref: 'Product', required: true },
  batchNo: { type: String, required: true },
  expiryDate: Date,
  mfgDate: Date,
  mrpMinor: Number,
  costMinor: Number,
}, [[{ productId: 1, batchNo: 1 }, { unique: true }], [{ expiryDate: 1 }]]);

export const Serial = tenantModel('Serial', 'serials', {
  productId: { type: ObjectId, ref: 'Product', required: true },
  serialNo: { type: String, required: true },
  // in_transit: dispatched on a stock transfer, not yet received; damaged / written_off: taken out by a stock adjustment.
  status: { type: String, enum: ['in_stock', 'sold', 'returned_to_supplier', 'in_transit', 'damaged', 'written_off'], default: 'in_stock' },
  warehouseId: { type: ObjectId, ref: 'Warehouse' },
  /** The transfer carrying it (in_transit) or the adjustment that took it out (damaged / written_off). */
  movedBy: { kind: String, id: ObjectId, number: String, date: Date, reason: String },
  costMinor: Number,
  purchase: { receiptId: ObjectId, number: String, date: Date, supplierName: String },
  sale: { invoiceId: ObjectId, number: String, date: Date, customerName: String, customerPhone: String },
  warrantyUntil: Date,
}, [[{ productId: 1, serialNo: 1 }, { unique: true }], [{ serialNo: 1 }]]);

export const StockBalance = tenantModel('StockBalance', 'stockBalances', {
  productId: { type: ObjectId, ref: 'Product', required: true },
  warehouseId: { type: ObjectId, ref: 'Warehouse', required: true },
  branchId: { type: ObjectId, ref: 'Branch', required: true },
  batchId: { type: ObjectId, ref: 'Batch', default: null },
  qtyMilli: { type: Number, default: 0 },
}, [[{ productId: 1, warehouseId: 1, batchId: 1 }, { unique: true }], [{ warehouseId: 1 }], [{ branchId: 1 }]]);

export const MOVEMENT_TYPES = ['opening', 'purchase', 'purchase_return', 'sale', 'sale_return', 'adjustment', 'transfer_out', 'transfer_in', 'production_issue', 'production_receipt', 'wastage', 'count', 'service_consumption'] as const;

/** Immutable stock ledger. Every quantity change writes exactly one movement per product/warehouse/batch. */
export const StockMovement = tenantModel('StockMovement', 'stockMovements', {
  date: { type: Date, default: Date.now },
  productId: { type: ObjectId, ref: 'Product', required: true },
  warehouseId: { type: ObjectId, ref: 'Warehouse', required: true },
  branchId: { type: ObjectId, ref: 'Branch', required: true },
  batchId: { type: ObjectId, ref: 'Batch', default: null },
  serialNos: [String],
  type: { type: String, enum: MOVEMENT_TYPES, required: true },
  qtyMilli: { type: Number, required: true },
  unitCostMinor: { type: Number, default: 0 },
  valueMinor: { type: Number, default: 0 },
  balanceAfterMilli: Number,
  ref: { kind: String, id: ObjectId, number: String },
  reason: String,
  userId: userRef,
}, [[{ productId: 1, date: -1 }], [{ warehouseId: 1, date: -1 }], [{ 'ref.id': 1 }], [{ date: -1 }]]);

const stockLineDef = [{
  _id: false,
  productId: { type: ObjectId, ref: 'Product', required: true },
  name: String,
  sku: String,
  batchId: ObjectId,
  batchNo: String,
  serialNos: [String],
  qtyMilli: Number,
  unitCostMinor: Number,
  systemQtyMilli: Number,
  countedQtyMilli: Number,
}];

export const StockAdjustment = tenantModel('StockAdjustment', 'stockAdjustments', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  reason: { type: String, enum: ['damage', 'expiry', 'theft', 'wastage', 'correction', 'opening', 'count', 'other'], required: true },
  note: String,
  lines: stockLineDef,
  valueMinor: Number,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ date: -1 }]]);

export const StockTransfer = tenantModel('StockTransfer', 'stockTransfers', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  fromWarehouseId: { type: ObjectId, required: true },
  toWarehouseId: { type: ObjectId, required: true },
  fromBranchId: ObjectId,
  toBranchId: ObjectId,
  status: { type: String, enum: ['in_transit', 'received', 'cancelled'], default: 'in_transit' },
  lines: stockLineDef,
  note: String,
  createdBy: userRef,
  receivedBy: userRef,
  receivedAt: Date,
}, [[{ number: 1 }, { unique: true }], [{ status: 1, date: -1 }]]);

export const StockCount = tenantModel('StockCount', 'stockCounts', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  status: { type: String, enum: ['draft', 'posted'], default: 'draft' },
  lines: stockLineDef,
  note: String,
  adjustmentId: ObjectId,
  createdBy: userRef,
  postedBy: userRef,
}, [[{ number: 1 }, { unique: true }]]);

// ------------------------------------------------------------------ sales

const partySnapshotDef = { name: String, phone: String, gstin: String, address: String, stateCode: String };

export const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other'] as const;

export const SalesInvoice = tenantModel('SalesInvoice', 'salesInvoices', {
  number: { type: String, required: true },
  kind: { type: String, enum: ['invoice', 'credit_note'], default: 'invoice' },
  date: { type: Date, default: Date.now },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  shiftId: ObjectId,
  customerId: { type: ObjectId, ref: 'Customer' },
  customer: partySnapshotDef,
  placeOfSupply: String,
  interState: { type: Boolean, default: false },
  lines: [{
    _id: false,
    productId: { type: ObjectId, ref: 'Product' },
    name: String, sku: String, hsn: String, unit: String,
    qtyMilli: Number, unitPriceMinor: Number, mrpMinor: Number,
    discountRate: Number,
    taxRate: Number, cessRate: Number, priceIncludesTax: Boolean,
    ...lineTaxDef,
    costMinor: { type: Number, default: 0 },
    batches: [{ _id: false, batchId: ObjectId, batchNo: String, expiryDate: Date, qtyMilli: Number }],
    serialNos: [String],
    returnedQtyMilli: { type: Number, default: 0 },
    note: String,
    staffId: ObjectId,
    lineRef: String,
    /** Snapshot at sale time: the item (or its category) was non-returnable. Returns refuse the line. */
    nonReturnable: Boolean,
  }],
  billDiscountMinor: { type: Number, default: 0 },
  ...totalsDef,
  taxSummary: taxSummaryDef,
  payments: [{ _id: false, method: { type: String, enum: PAYMENT_METHODS }, amountMinor: Number, reference: String, creditNoteId: ObjectId }],
  paidMinor: { type: Number, default: 0 },
  /** Outstanding (credit sale) amount. For credit notes: store credit still available. */
  balanceMinor: { type: Number, default: 0 },
  tenderedMinor: Number,
  changeMinor: Number,
  status: { type: String, enum: ['paid', 'partial', 'unpaid', 'void', 'refunded', 'store_credit'], default: 'paid' },
  originalInvoiceId: ObjectId,
  originalNumber: String,
  source: { kind: String, id: ObjectId, number: String },
  prescription: { doctorName: String, rxNo: String, patientName: String },
  loyaltyEarned: Number,
  loyaltyRedeemed: Number,
  notes: String,
  idempotencyKey: String,
  template: { id: ObjectId, version: Number },
  costMinor: { type: Number, default: 0 },
  /** Org-defined custom field values (validated against the customisation config). */
  custom: { type: Object, default: undefined },
  /** Required custom fields missing on an invoice raised automatically by another module (not blocked; shown as a warning). */
  customWarnings: { type: [String], default: undefined },
  createdBy: userRef,
  createdByName: String,
  voidedAt: Date,
  voidReason: String,
  /** Dispatch progress for invoices delivered by the seller (wholesale). Absent = not yet looked at. */
  dispatch: { state: { type: String, enum: ['pending', 'partial', 'complete', 'collected'] }, seq: { type: Number, default: 0 } },
}, [
  [{ number: 1 }, { unique: true }],
  [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }],
  [{ date: -1 }],
  [{ branchId: 1, date: -1 }],
  [{ customerId: 1, date: -1 }],
  [{ 'lines.serialNos': 1 }],
  [{ 'source.id': 1 }],
]);

export const CustomerReceipt = tenantModel('CustomerReceipt', 'customerReceipts', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  branchId: ObjectId,
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  amountMinor: { type: Number, required: true },
  method: { type: String, enum: PAYMENT_METHODS },
  reference: String,
  allocations: [{ _id: false, invoiceId: ObjectId, number: String, amountMinor: Number }],
  note: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ customerId: 1, date: -1 }]]);

export const RegisterShift = tenantModel('RegisterShift', 'registerShifts', {
  branchId: { type: ObjectId, required: true },
  register: { type: String, default: 'Counter 1' },
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  openedBy: userRef, openedByName: String, openedAt: { type: Date, default: Date.now },
  openingFloatMinor: { type: Number, default: 0 },
  cashMovements: [{ _id: false, kind: { type: String, enum: ['in', 'out'] }, amountMinor: Number, reason: String, at: Date, by: String }],
  closedBy: userRef, closedByName: String, closedAt: Date,
  countedCashMinor: Number,
  expectedCashMinor: Number,
  differenceMinor: Number,
  totals: { type: Map, of: Number, default: undefined },
  billCount: Number,
  note: String,
}, [[{ branchId: 1, register: 1, status: 1 }], [{ openedAt: -1 }]]);

// ------------------------------------------------------------------ purchasing

const purchaseLineDef = [{
  _id: false,
  productId: { type: ObjectId, ref: 'Product', required: true },
  name: String, sku: String, hsn: String, unit: String,
  qtyMilli: Number, freeQtyMilli: { type: Number, default: 0 },
  unitPriceMinor: Number, discountRate: Number, taxRate: Number, cessRate: Number, priceIncludesTax: Boolean,
  ...lineTaxDef,
  batchNo: String, expiryDate: Date, mfgDate: Date, mrpMinor: Number, salePriceMinor: Number,
  serialNos: [String],
  receivedQtyMilli: { type: Number, default: 0 },
  returnedQtyMilli: { type: Number, default: 0 },
}];

export const PurchaseOrder = tenantModel('PurchaseOrder', 'purchaseOrders', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  expectedDate: Date,
  supplierId: { type: ObjectId, ref: 'Supplier', required: true },
  supplier: partySnapshotDef,
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  interState: Boolean,
  lines: purchaseLineDef,
  ...totalsDef,
  status: { type: String, enum: ['draft', 'pending_approval', 'approved', 'partially_received', 'received', 'cancelled'], default: 'draft' },
  approvedBy: userRef, approvedAt: Date,
  note: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ supplierId: 1, date: -1 }], [{ status: 1 }]]);

export const PurchaseReceipt = tenantModel('PurchaseReceipt', 'purchaseReceipts', {
  number: { type: String, required: true },
  kind: { type: String, enum: ['receipt', 'return'], default: 'receipt' },
  date: { type: Date, default: Date.now },
  supplierId: { type: ObjectId, ref: 'Supplier', required: true },
  supplier: partySnapshotDef,
  supplierInvoiceNo: String,
  supplierInvoiceDate: Date,
  purchaseOrderId: ObjectId,
  originalReceiptId: ObjectId,
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  interState: Boolean,
  lines: purchaseLineDef,
  ...totalsDef,
  taxSummary: taxSummaryDef,
  paidMinor: { type: Number, default: 0 },
  balanceMinor: { type: Number, default: 0 },
  dueDate: Date,
  status: { type: String, enum: ['posted', 'void'], default: 'posted' },
  note: String,
  idempotencyKey: String,
  createdBy: userRef,
}, [
  [{ number: 1 }, { unique: true }],
  [{ supplierId: 1, date: -1 }],
  [{ date: -1 }],
  [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }],
]);

export const SupplierPayment = tenantModel('SupplierPayment', 'supplierPayments', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  supplierId: { type: ObjectId, ref: 'Supplier', required: true },
  amountMinor: { type: Number, required: true },
  method: { type: String, enum: PAYMENT_METHODS },
  reference: String,
  allocations: [{ _id: false, receiptId: ObjectId, number: String, amountMinor: Number }],
  note: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ supplierId: 1, date: -1 }]]);

// ------------------------------------------------------------------ accounting

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const;

export const Account = tenantModel('Account', 'accounts', {
  code: { type: String, required: true },
  name: { type: String, required: true },
  type: { type: String, enum: ACCOUNT_TYPES, required: true },
  subtype: String,
  system: { type: Boolean, default: false },
  archivedAt: Date,
}, [[{ code: 1 }, { unique: true }]]);

/**
 * Journal entries are immutable. Corrections are made with reversal entries (`reversalOf`).
 * `postingKey` makes automatic postings idempotent (one posting per source event).
 */
export const JournalEntry = tenantModel('JournalEntry', 'journalEntries', {
  number: { type: String, required: true },
  date: { type: Date, required: true },
  kind: { type: String, enum: ['auto', 'manual', 'reversal'], default: 'auto' },
  source: { kind: String, id: ObjectId, number: String },
  postingKey: String,
  memo: String,
  branchId: ObjectId,
  lines: [{
    _id: false,
    accountId: { type: ObjectId, ref: 'Account', required: true },
    accountCode: String,
    accountName: String,
    debitMinor: { type: Number, default: 0 },
    creditMinor: { type: Number, default: 0 },
    partyType: { type: String, enum: ['customer', 'supplier', 'employee'] },
    partyId: ObjectId,
    note: String,
  }],
  totalMinor: Number,
  reversalOf: ObjectId,
  reversedBy: ObjectId,
  createdBy: userRef,
}, [
  [{ number: 1 }, { unique: true }],
  [{ postingKey: 1 }, { unique: true, partialFilterExpression: { postingKey: { $type: 'string' } } }],
  [{ date: -1 }],
  [{ 'lines.accountId': 1, date: 1 }],
  [{ 'lines.partyId': 1, date: 1 }],
  [{ 'source.id': 1 }],
]);

export const Expense = tenantModel('Expense', 'expenses', {
  number: { type: String, required: true },
  date: { type: Date, default: Date.now },
  branchId: ObjectId,
  accountId: { type: ObjectId, ref: 'Account', required: true },
  payee: String,
  amountMinor: { type: Number, required: true },
  taxMinor: { type: Number, default: 0 },
  method: { type: String, enum: PAYMENT_METHODS },
  reference: String,
  note: String,
  status: { type: String, enum: ['posted', 'void'], default: 'posted' },
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ date: -1 }]]);

// ------------------------------------------------------------------ printing

export const DOC_TYPES = ['sales_invoice', 'credit_note', 'receipt', 'kot', 'purchase_order', 'quotation', 'payslip', 'job_card', 'delivery_challan'] as const;

export const DocumentTemplate = tenantModel('DocumentTemplate', 'documentTemplates', {
  name: { type: String, required: true },
  docType: { type: String, enum: DOC_TYPES, required: true },
  paper: {
    preset: { type: String, enum: ['58mm', '80mm', 'A4', 'A5', 'letter', 'custom'], default: 'A4' },
    widthMm: Number,
    heightMm: Number,
    orientation: { type: String, enum: ['portrait', 'landscape'], default: 'portrait' },
    marginMm: { type: Number, default: 10 },
  },
  settings: { type: Schema.Types.Mixed, default: {} },
  version: { type: Number, default: 1 },
  isDefault: { type: Boolean, default: false },
  branchIds: [ObjectId],
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
  updatedBy: userRef,
}, [[{ docType: 1, name: 1 }, { unique: true }]]);

/** Every saved version, so historic documents re-render with the template they were issued with. */
export const DocumentTemplateVersion = tenantModel('DocumentTemplateVersion', 'documentTemplateVersions', {
  templateId: { type: ObjectId, required: true },
  version: { type: Number, required: true },
  docType: String,
  paper: Schema.Types.Mixed,
  settings: Schema.Types.Mixed,
  savedBy: userRef,
}, [[{ templateId: 1, version: 1 }, { unique: true }]]);

export const PrinterProfile = tenantModel('PrinterProfile', 'printerProfiles', {
  name: { type: String, required: true },
  kind: { type: String, enum: ['thermal_58', 'thermal_80', 'laser_a4', 'laser_a5', 'custom'], required: true },
  widthMm: Number,
  charsPerLine: Number,
  connection: { type: String, enum: ['browser', 'escpos_connector'], default: 'browser' },
  connectorUrl: String,
  branchId: ObjectId,
  isDefault: { type: Boolean, default: false },
}, [[{ name: 1 }, { unique: true }]]);

// ------------------------------------------------------------------ recipes (restaurant) — consumed by billing

/** Ingredients consumed per 1 unit of a menu item. Billing a menu item deducts these instead of the item. */
export const Recipe = tenantModel('Recipe', 'recipes', {
  productId: { type: ObjectId, ref: 'Product', required: true },
  // qtyMilli is the net quantity that goes into one portion; wastageRate (RATE_SCALE, 2000 = 20%) is the expected
  // loss in preparation, so stock is consumed at grossWithWastage(qtyMilli, wastageRate).
  ingredients: [{ _id: false, productId: { type: ObjectId, ref: 'Product', required: true }, qtyMilli: { type: Number, required: true }, wastageRate: { type: Number, default: 0 } }],
  note: String,
}, [[{ productId: 1 }, { unique: true }]]);
