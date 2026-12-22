/**
 * DEPRECATED (MongoDB era): the automobile module uses prisma/schema/automobile.prisma. Kept only while
 * modules/services/services.routes.ts still imports Vehicle; delete when that import is gone.
 *
 * Automobile workshop: the vehicle register and service-reminder log. Workshop jobs themselves are
 * service job cards (`JobCard` in industry.ts) carrying the workshop extension fields.
 */
import { ObjectId, tenantModel } from './tenant-model';

export const FUELS = ['petrol', 'diesel', 'cng', 'lpg', 'electric', 'hybrid'] as const;

export const Vehicle = tenantModel('Vehicle', 'vehicles', {
  /** Stored normalised: upper case, no spaces or dashes (TN37AB1234). */
  registrationNo: { type: String, required: true },
  make: { type: String, required: true },
  model: { type: String, required: true },
  variant: String,
  fuel: { type: String, enum: FUELS },
  year: Number,
  colour: String,
  vin: String,
  engineNo: String,
  odometerKm: { type: Number, default: 0 },
  odometerAt: Date,
  customerId: { type: ObjectId, required: true },
  customer: { _id: false, name: String, phone: String },
  branchId: ObjectId,
  insurer: String,
  insuranceExpiry: Date,
  lastServiceAt: Date,
  lastJobId: ObjectId,
  nextServiceDate: Date,
  nextServiceKm: Number,
  lastReminder: { _id: false, at: Date, by: String, outcome: String, note: String },
  notes: String,
  archivedAt: Date,
}, [[{ registrationNo: 1 }, { unique: true }], [{ customerId: 1 }], [{ nextServiceDate: 1 }], [{ vin: 1 }]]);

/** Every reminder call or message made to a vehicle owner (append-only log). */
export const ServiceReminderLog = tenantModel('ServiceReminderLog', 'serviceReminderLogs', {
  vehicleId: { type: ObjectId, required: true },
  registrationNo: String,
  at: { type: Date, default: () => new Date() },
  by: String,
  channel: { type: String, enum: ['call', 'sms', 'whatsapp', 'email', 'visit'], default: 'call' },
  outcome: { type: String, enum: ['booked', 'call_back', 'not_reachable', 'declined', 'serviced_elsewhere'], required: true },
  note: String,
  followUpOn: Date,
}, [[{ vehicleId: 1, at: -1 }]]);

/** Workshop defaults (one per organisation). */
export const WorkshopSettings = tenantModel('WorkshopSettings', 'workshopSettings', {
  serviceIntervalMonths: { type: Number, default: 6 },
  serviceIntervalKm: { type: Number, default: 10_000 },
  labourWarrantyMonths: { type: Number, default: 1 },
  labourWarrantyKm: { type: Number, default: 1_000 },
  labourRateMinor: { type: Number, default: 60_000 },
  inspectionItems: { type: [String], default: undefined },
}, [[{}, { unique: true }]]);
