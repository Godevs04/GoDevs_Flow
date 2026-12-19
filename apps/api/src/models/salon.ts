/**
 * Salon & spa pack models. Services are catalogue products of kind `service` (duration in the
 * product's `minutes` attribute, as the shared appointment book reads it); bookings use the shared
 * `Appointment` model. These add what a salon needs on top: commission rates, prepaid packages,
 * memberships and client preferences.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

/** Per-service commission rate (RATE_SCALE). Services without one fall back to the stylist's own rate. */
export const SalonServiceConfig = tenantModel('SalonServiceConfig', 'salonServiceConfigs', {
  productId: { type: ObjectId, required: true },
  commissionRate: { type: Number, default: 0 },
}, [[{ productId: 1 }, { unique: true }]]);

/** A package the salon sells, e.g. "Facial pack — 5 sessions". Billed through its own service product. */
export const SalonPackagePlan = tenantModel('SalonPackagePlan', 'salonPackagePlans', {
  name: { type: String, required: true },
  productId: { type: ObjectId, required: true },
  items: [{ _id: false, serviceId: { type: ObjectId, required: true }, name: String, sessions: { type: Number, required: true } }],
  validityDays: { type: Number, default: 180 },
  active: { type: Boolean, default: true },
}, [[{ name: 1 }]]);

/** A package sold to a client: prepaid sessions with what is left. */
export const SalonPackage = tenantModel('SalonPackage', 'salonPackages', {
  number: { type: String, required: true },
  planId: { type: ObjectId, required: true },
  name: String,
  branchId: { type: ObjectId, required: true },
  customerId: { type: ObjectId, required: true },
  customer: { _id: false, name: String, phone: String },
  items: [{
    _id: false, serviceId: ObjectId, name: String, sessions: Number, used: { type: Number, default: 0 },
    /** Taxable value of one session (package taxable value spread over its sessions), used for commission. */
    sessionValueMinor: { type: Number, default: 0 },
  }],
  priceMinor: Number,
  taxableMinor: Number,
  invoiceId: ObjectId,
  invoiceNumber: String,
  soldAt: Date,
  expiresAt: Date,
  status: { type: String, enum: ['active', 'exhausted', 'cancelled'], default: 'active' },
  redemptions: [{ _id: false, at: Date, serviceId: ObjectId, name: String, staffId: ObjectId, staffName: String, invoiceId: ObjectId, invoiceNumber: String, appointmentId: ObjectId, sessionValueMinor: Number }],
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ customerId: 1, status: 1 }]]);

export const SalonMembershipPlan = tenantModel('SalonMembershipPlan', 'salonMembershipPlans', {
  name: { type: String, required: true },
  productId: { type: ObjectId, required: true },
  /** Discount in RATE_SCALE (1000 = 10%) applied at billing. */
  discountRate: { type: Number, required: true },
  appliesTo: { type: String, enum: ['services', 'all'], default: 'services' },
  validityDays: { type: Number, default: 365 },
  active: { type: Boolean, default: true },
}, [[{ name: 1 }]]);

export const SalonMembership = tenantModel('SalonMembership', 'salonMemberships', {
  number: { type: String, required: true },
  planId: { type: ObjectId, required: true },
  name: String,
  branchId: ObjectId,
  customerId: { type: ObjectId, required: true },
  customer: { _id: false, name: String, phone: String },
  discountRate: Number,
  appliesTo: String,
  startsAt: Date,
  endsAt: Date,
  invoiceId: ObjectId,
  invoiceNumber: String,
  status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ customerId: 1, endsAt: -1 }]]);

export const SalonClientProfile = tenantModel('SalonClientProfile', 'salonClientProfiles', {
  customerId: { type: ObjectId, required: true },
  preferredStaffId: ObjectId,
  preferredStaffName: String,
  hairType: String,
  skinType: String,
  preferences: String,
  /** Product sensitivities the stylist must know (e.g. ammonia hair colour). */
  sensitivities: String,
  updatedByName: String,
}, [[{ customerId: 1 }, { unique: true }]]);
