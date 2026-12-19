/**
 * Delivery challans: the dispatch record for goods already invoiced. Stock left the books when the
 * invoice was raised, so a challan moves no stock and posts nothing. It tracks what went on which
 * vehicle, the e-way bill, and proof of delivery, and allows an invoice to go out in several loads.
 */
import { ObjectId, tenantModel } from './tenant-model';

export const CHALLAN_STATUSES = ['prepared', 'dispatched', 'delivered', 'cancelled'] as const;

export const DeliveryChallan = tenantModel('DeliveryChallan', 'deliveryChallans', {
  number: { type: String, required: true },
  date: { type: Date, required: true },
  branchId: { type: ObjectId, ref: 'Branch', required: true },
  invoiceId: { type: ObjectId, ref: 'SalesInvoice', required: true },
  invoiceNumber: String,
  customerId: { type: ObjectId, ref: 'Customer' },
  customer: { name: String, phone: String, gstin: String },
  shipTo: String,
  lines: [{
    _id: false,
    lineIndex: Number,
    productId: { type: ObjectId, ref: 'Product' },
    name: String, sku: String, hsn: String, unit: String,
    qtyMilli: Number,
    /** Share of the invoice line value carried on this load (for the e-way bill). */
    valueMinor: Number,
  }],
  valueMinor: { type: Number, default: 0 },
  packages: Number,
  weightKg: Number,
  transporter: String,
  vehicleNo: String,
  driverName: String,
  driverPhone: String,
  lrNumber: String,
  ewayBillNo: String,
  ewayExemptReason: String,
  note: String,
  status: { type: String, enum: CHALLAN_STATUSES, default: 'prepared' },
  dispatchedAt: Date,
  dispatchedByName: String,
  deliveredAt: Date,
  receivedBy: String,
  deliveryNote: String,
  cancelledAt: Date,
  cancelReason: String,
  createdBy: { type: ObjectId, ref: 'User' },
  createdByName: String,
}, [[{ number: 1 }, { unique: true }], [{ invoiceId: 1 }], [{ status: 1, date: -1 }], [{ branchId: 1, date: -1 }]]);
