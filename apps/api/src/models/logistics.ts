/**
 * Logistics / transport: fleet, drivers, shipments (consignment notes), trips and freight settings.
 * Freight is billed through the normal sales invoice; trip expenses are normal expenses with ledger postings.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

export const FleetVehicle = tenantModel('FleetVehicle', 'fleetVehicles', {
  registrationNo: { type: String, required: true },
  type: { type: String, enum: ['truck', 'trailer', 'container', 'lcv', 'tempo', 'van', 'pickup', 'other'], default: 'truck' },
  make: String,
  model: String,
  capacityKg: { type: Number, default: 0 },
  ownership: { type: String, enum: ['own', 'attached', 'hired'], default: 'own' },
  ownerName: String,
  branchId: ObjectId,
  odometerKm: { type: Number, default: 0 },
  fitnessExpiry: Date,
  insuranceExpiry: Date,
  permitExpiry: Date,
  status: { type: String, enum: ['available', 'on_trip', 'maintenance', 'inactive'], default: 'available' },
  notes: String,
}, [[{ registrationNo: 1 }, { unique: true }], [{ status: 1 }], [{ branchId: 1 }]]);

export const Driver = tenantModel('Driver', 'drivers', {
  name: { type: String, required: true },
  phone: String,
  licenseNo: String,
  licenseExpiry: Date,
  employeeId: ObjectId,
  branchId: ObjectId,
  bataPerDayMinor: { type: Number, default: 0 },
  status: { type: String, enum: ['available', 'on_trip', 'off_duty', 'inactive'], default: 'available' },
}, [[{ name: 1 }], [{ employeeId: 1 }], [{ branchId: 1 }]]);

export const SHIPMENT_STATUS = ['booked', 'picked_up', 'in_transit', 'delivered', 'failed', 'returned', 'cancelled'] as const;
export const FREIGHT_TERMS = ['paid', 'to_pay', 'billed'] as const;

const partyDef = { _id: false, customerId: ObjectId, name: String, phone: String, gstin: String, address: String, city: String } as const;

export const Shipment = tenantModel('Shipment', 'shipments', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  date: { type: Date, default: () => new Date() },
  consignor: partyDef,
  consignee: partyDef,
  origin: { type: String, required: true },
  destination: { type: String, required: true },
  packages: { type: Number, default: 1 },
  packaging: String,
  description: String,
  /** Actual and charged weight in grams (integers). */
  weightGrams: { type: Number, default: 0 },
  chargedWeightGrams: { type: Number, default: 0 },
  declaredValueMinor: { type: Number, default: 0 },
  invoiceRef: String,
  ewayBillNo: String,
  freightTerms: { type: String, enum: FREIGHT_TERMS, required: true },
  /** Who pays the freight: derived from the terms (paid → consignor, to-pay → consignee, billed → the account). */
  billToCustomerId: ObjectId,
  billToName: String,
  /** Agreed freight before GST, and other charges (loading, door delivery…), integer paise. */
  freightMinor: { type: Number, required: true },
  otherChargesMinor: { type: Number, default: 0 },
  status: { type: String, enum: SHIPMENT_STATUS, default: 'booked' },
  tripId: ObjectId,
  tripNumber: String,
  expectedBy: Date,
  pod: { _id: false, receiverName: String, receiverPhone: String, at: Date, remarks: String, recordedBy: String, packagesReceived: Number },
  failReason: String,
  invoiceId: ObjectId,
  invoiceNumber: String,
  history: [{ _id: false, status: String, at: Date, by: String, note: String }],
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ status: 1, date: -1 }], [{ tripId: 1 }], [{ billToCustomerId: 1, invoiceId: 1 }]]);

export const TRIP_STATUS = ['planned', 'dispatched', 'completed', 'cancelled'] as const;
export const TRIP_EXPENSE_TYPES = ['fuel', 'toll', 'bata', 'loading', 'repair', 'other'] as const;

export const Trip = tenantModel('Trip', 'trips', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  vehicleId: { type: ObjectId, required: true },
  vehicleNo: String,
  driverId: { type: ObjectId, required: true },
  driverName: String,
  origin: String,
  destination: String,
  plannedStart: Date,
  startedAt: Date,
  completedAt: Date,
  startOdometerKm: Number,
  endOdometerKm: Number,
  status: { type: String, enum: TRIP_STATUS, default: 'planned' },
  shipmentIds: [ObjectId],
  expenses: [{ _id: false, expenseId: ObjectId, number: String, type: { type: String, enum: TRIP_EXPENSE_TYPES }, amountMinor: Number, method: String, date: Date, note: String, /** idempotency key of the request that recorded it */ key: String }],
  note: String,
  history: [{ _id: false, status: String, at: Date, by: String, note: String }],
  /** Dispatched despite expired documents or overload, by someone allowed to override (with the reason). */
  dispatchOverride: { _id: false, by: String, at: Date, reason: String, issues: [String] },
  /** Driver bata posted automatically when the trip closed. */
  bata: { _id: false, days: Number, ratePerDayMinor: Number, amountMinor: Number, expenseId: ObjectId },
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ status: 1, plannedStart: -1 }], [{ vehicleId: 1, startedAt: -1 }]]);

/** Freight GST settings (one per organisation). The rate and reverse-charge choice are the business's own; nothing is assumed. */
export const LogisticsSettings = tenantModel('LogisticsSettings', 'logisticsSettings', {
  freightTaxRate: { type: Number, default: 500 },
  reverseCharge: { type: Boolean, default: false },
  /** Printed on freight invoices when reverse charge is on; written by the business. */
  invoiceNote: String,
  sac: { type: String, default: '996511' },
}, [[{}, { unique: true }]]);
