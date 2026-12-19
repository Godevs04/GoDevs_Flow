/** Sales quotations (estimates): priced like invoices, no stock or ledger effect until converted. */
import { lineTaxDef, ObjectId, taxSummaryDef, tenantModel, totalsDef } from './tenant-model';

export const QUOTATION_STATUSES = ['draft', 'sent', 'accepted', 'declined', 'converted', 'cancelled'] as const;

export const Quotation = tenantModel('Quotation', 'quotations', {
  number: { type: String, required: true },
  revision: { type: Number, default: 1 },
  date: { type: Date, required: true },
  validUntil: { type: Date, required: true },
  branchId: { type: ObjectId, ref: 'Branch', required: true },
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  customer: { name: String, phone: String, gstin: String, address: String, stateCode: String },
  placeOfSupply: String,
  interState: { type: Boolean, default: false },
  lines: [{
    _id: false,
    productId: { type: ObjectId, ref: 'Product', required: true },
    name: String, sku: String, hsn: String, unit: String,
    qtyMilli: Number, unitPriceMinor: Number, listPriceMinor: Number, mrpMinor: Number, discountRate: Number,
    taxRate: Number, cessRate: Number, priceIncludesTax: Boolean, note: String,
    ...lineTaxDef,
  }],
  billDiscountMinor: { type: Number, default: 0 },
  ...totalsDef,
  taxSummary: taxSummaryDef,
  notes: String,
  terms: String,
  status: { type: String, enum: QUOTATION_STATUSES, default: 'draft' },
  sentAt: Date,
  decidedAt: Date,
  declineReason: String,
  convertedInvoiceId: ObjectId,
  convertedInvoiceNumber: String,
  convertedAt: Date,
  /** Set on a quotation made with "Copy to new quotation". */
  copiedFrom: { _id: false, id: ObjectId, number: String },
  cancelledAt: Date,
  createdBy: { type: ObjectId, ref: 'User' },
  createdByName: String,
}, [[{ number: 1 }, { unique: true }], [{ status: 1, date: -1 }], [{ customerId: 1, date: -1 }], [{ branchId: 1, date: -1 }]]);
