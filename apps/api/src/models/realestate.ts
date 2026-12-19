/**
 * Real-estate pack (a developer or agency selling units): projects, unit inventory, leads with
 * site visits, channel partners, and bookings with a milestone payment schedule.
 *
 * Money owed by a buyer lives in the ledger, not here: each milestone is billed as a demand note
 * (a GST invoice through createSale, on the buyer's receivable account) and receipts are CRM
 * customer receipts allocated to that invoice. A booking only keeps references to those documents.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

export const Project = tenantModel('ReProject', 'reProjects', {
  code: { type: String, required: true },
  name: { type: String, required: true, trim: true },
  branchId: { type: ObjectId, required: true },
  kind: { type: String, enum: ['apartments', 'villas', 'plots', 'commercial'], default: 'apartments' },
  location: String,
  city: String,
  /** Authority registration number as entered by the developer (stored, not verified). */
  registrationNo: String,
  blocks: [String],
  /** GST treatment chosen by the developer for demand notes; GST is added over the milestone amount. */
  gst: { _id: false, mode: { type: String, enum: ['exempt', 'taxable'], default: 'taxable' }, rate: { type: Number, default: 0 }, sac: String },
  /** Default payment plan: percentages (RATE_SCALE, sum 10000) of the agreement value after the booking amount. */
  milestones: [{ _id: false, key: String, label: String, shareRate: Number }],
  defaultBookingAmountMinor: { type: Number, default: 0 },
  productId: ObjectId,
  status: { type: String, enum: ['launched', 'under_construction', 'ready', 'closed'], default: 'under_construction' },
}, [[{ code: 1 }, { unique: true }], [{ branchId: 1 }]]);

export const UNIT_STATUS = ['available', 'hold', 'blocked', 'booked', 'sold'] as const;

export const Unit = tenantModel('ReUnit', 'reUnits', {
  projectId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  block: { type: String, required: true },
  floor: { type: Number, required: true },
  number: { type: String, required: true },
  type: String,
  facing: String,
  carpetSqft: Number,
  superSqft: Number,
  basePriceMinor: { type: Number, required: true },
  status: { type: String, enum: UNIT_STATUS, default: 'available' },
  hold: { _id: false, until: Date, leadId: ObjectId, name: String, by: String, at: Date },
  blockedReason: String,
  bookingId: ObjectId,
  bookingNumber: String,
  customerName: String,
}, [[{ projectId: 1, block: 1, number: 1 }, { unique: true }], [{ projectId: 1, status: 1 }], [{ branchId: 1 }]]);

export const ChannelPartner = tenantModel('ReChannelPartner', 'reChannelPartners', {
  name: { type: String, required: true, trim: true },
  /** The branch (sales office) the partner works with; partners are not shared across branches. */
  branchId: ObjectId,
  firm: String,
  phone: String,
  registrationNo: String,
  /** Commission on the agreement value, RATE_SCALE (100 = 1%). */
  rate: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, [[{ name: 1 }], [{ branchId: 1 }]]);

export const LEAD_STAGES = ['new', 'contacted', 'visit_scheduled', 'visited', 'negotiation', 'booked', 'lost'] as const;
export const LEAD_SOURCES = ['walk_in', 'website', 'phone', 'referral', 'channel_partner', 'property_portal', 'hoarding', 'social', 'other'] as const;

export const Lead = tenantModel('ReLead', 'reLeads', {
  branchId: { type: ObjectId, required: true },
  projectId: ObjectId,
  name: { type: String, required: true, trim: true },
  phone: String,
  email: String,
  source: { type: String, enum: LEAD_SOURCES, default: 'walk_in' },
  channelPartnerId: ObjectId,
  assignedTo: ObjectId,
  assignedName: String,
  requirement: String,
  budgetMinor: Number,
  stage: { type: String, enum: LEAD_STAGES, default: 'new' },
  lostReason: String,
  nextFollowUp: Date,
  customerId: ObjectId,
  bookingId: ObjectId,
  visits: [{
    scheduledAt: Date,
    status: { type: String, enum: ['scheduled', 'done', 'no_show', 'cancelled'], default: 'scheduled' },
    doneAt: Date,
    withName: String,
    feedback: String,
  }],
  history: [{ _id: false, at: Date, by: String, stage: String, note: String }],
  createdBy: userRef,
}, [[{ branchId: 1, stage: 1 }], [{ phone: 1 }], [{ assignedTo: 1 }]]);

export const BOOKING_DOCS = [
  { key: 'application', label: 'Booking application form' },
  { key: 'kyc_pan', label: 'KYC — PAN' },
  { key: 'kyc_address', label: 'KYC — address proof' },
  { key: 'photos', label: 'Photographs' },
  { key: 'allotment', label: 'Allotment letter issued' },
  { key: 'agreement', label: 'Agreement for sale' },
  { key: 'loan', label: 'Home-loan sanction (if financed)' },
  { key: 'sale_deed', label: 'Sale deed' },
] as const;

export const Booking = tenantModel('ReBooking', 'reBookings', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  projectId: { type: ObjectId, required: true },
  projectName: String,
  unitId: { type: ObjectId, required: true },
  unitLabel: String,
  customerId: { type: ObjectId, required: true },
  customer: { _id: false, name: String, phone: String },
  leadId: ObjectId,
  salesPersonId: ObjectId,
  salesPersonName: String,
  channelPartnerId: ObjectId,
  channelPartnerName: String,
  basePriceMinor: Number,
  discountMinor: { type: Number, default: 0 },
  /** Consideration for the unit, before GST. Sum of the schedule. */
  agreementValueMinor: { type: Number, required: true },
  bookingAmountMinor: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'sold', 'cancelled'], default: 'active' },
  /** True while the booking holds its unit (active or sold); unset on cancellation. */
  live: { type: Boolean, default: true },
  bookedAt: { type: Date, default: () => new Date() },
  agreementDate: Date,
  schedule: [{
    /** `interest`: a late-payment interest demand raised on overdue milestones (never part of the agreement value). */
    kind: { type: String, enum: ['milestone', 'interest'], default: 'milestone' },
    key: String,
    label: String,
    shareRate: Number,
    amountMinor: Number,
    /** Set when the demand note (invoice) is raised. Paid/outstanding are read from that invoice. */
    demandInvoiceId: ObjectId,
    demandNumber: String,
    demandedAt: Date,
    dueDate: Date,
    /** Milestone rows: late-payment interest has been raised up to this day. */
    interestChargedUpTo: Date,
    /** Interest rows: what the interest was worked out on. */
    interestFor: [{ _id: false, demandNumber: String, from: Date, to: Date, days: Number, interestMinor: Number }],
  }],
  documents: [{ _id: false, key: String, label: String, status: { type: String, enum: ['pending', 'received', 'verified', 'not_applicable'], default: 'pending' }, note: String, at: Date, by: String }],
  /**
   * Commission entitlements. Earned in proportion to money collected against the agreement value
   * (accrued); approved amounts become payable; payouts post commission expense, TDS (194H, channel
   * partners) and the bank. `status` is `reversed` once the booking is cancelled (amounts already
   * paid stay on record).
   */
  commissions: [{
    party: { type: String, enum: ['salesperson', 'channel_partner'] }, partyId: ObjectId, name: String, rate: Number, amountMinor: Number,
    status: { type: String, enum: ['active', 'payable', 'reversed'], default: 'active' },
    approvedMinor: { type: Number, default: 0 },
    paidMinor: { type: Number, default: 0 },
    tdsMinor: { type: Number, default: 0 },
    payouts: [{ _id: false, at: Date, grossMinor: Number, tdsMinor: Number, netMinor: Number, method: String, reference: String, journalId: ObjectId, by: String, idempotencyKey: String }],
  }],
  cancel: { _id: false, at: Date, reason: String, by: String, refundMethod: String },
  notes: String,
  /** Idempotency keys of receipts recorded against this booking's demands. */
  receiptKeys: [{ _id: false, key: String, receiptId: ObjectId }],
  createdBy: userRef,
}, [
  [{ number: 1 }, { unique: true }],
  // At most one live booking per unit, whatever happens concurrently.
  [{ unitId: 1 }, { unique: true, partialFilterExpression: { live: true } }],
  [{ projectId: 1, status: 1 }],
  [{ customerId: 1 }],
]);
