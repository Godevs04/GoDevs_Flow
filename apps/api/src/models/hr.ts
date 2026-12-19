/**
 * HR completeness: expense reimbursements, performance review cycles and reviews, and employee exits
 * with the full-and-final (F&F) settlement. Same conventions as industry.ts: money in paise, ratings
 * as whole numbers 1–5, dates of the working calendar as YYYY-MM-DD strings.
 */
import { Schema } from 'mongoose';
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };
const lineDef = [{ _id: false, code: String, name: String, amountMinor: Number, note: String }];

// ------------------------------------------------------------------ reimbursements

export const REIMBURSEMENT_CATEGORIES = ['travel', 'local_conveyance', 'fuel', 'food', 'lodging', 'medical', 'phone_internet', 'office_supplies', 'training', 'other'] as const;
export const REIMBURSEMENT_STATUSES = ['submitted', 'approved', 'rejected', 'paid', 'cancelled'] as const;

export const Reimbursement = tenantModel('Reimbursement', 'reimbursements', {
  number: { type: String, required: true },
  employeeId: { type: ObjectId, required: true },
  employeeName: String,
  employeeCode: String,
  /** The employee's user login, when linked (used for "my claims" and to stop self-approval). */
  employeeUserId: ObjectId,
  branchId: ObjectId,
  category: { type: String, enum: REIMBURSEMENT_CATEGORIES, required: true },
  expenseDate: { type: String, required: true },
  description: { type: String, required: true },
  /** Bill total including GST. */
  amountMinor: { type: Number, required: true },
  /** GST shown on the bill (part of amountMinor). */
  gstMinor: { type: Number, default: 0 },
  vendorName: String,
  vendorGstin: String,
  /** Input credit is claimed only when the bill is in the business's GSTIN. */
  claimInputCredit: { type: Boolean, default: false },
  status: { type: String, enum: REIMBURSEMENT_STATUSES, default: 'submitted' },
  approvedMinor: Number,
  payout: { type: String, enum: ['payroll', 'direct'] },
  submittedBy: userRef,
  submittedByName: String,
  decidedBy: userRef,
  decidedByName: String,
  decidedAt: Date,
  decisionNote: String,
  /** Set while the claim sits in a payroll run (draft, approved or paid). */
  payrollRunId: ObjectId,
  payrollPeriod: String,
  exitId: ObjectId,
  paidAt: Date,
  paidVia: String,
  paymentReference: String,
  /** Idempotency key of the payment request. */
  paymentKey: String,
}, [[{ number: 1 }, { unique: true }], [{ employeeId: 1, createdAt: -1 }], [{ status: 1, payout: 1 }], [{ employeeUserId: 1, createdAt: -1 }]]);

// ------------------------------------------------------------------ performance reviews

const reviewItemDef = { _id: false, key: { type: String, required: true }, title: String, kind: { type: String, enum: ['goal', 'competency'] }, description: String, weight: Number };
const ratingDef = [{ _id: false, key: String, rating: Number, comment: String }];

export const ReviewCycle = tenantModel('ReviewCycle', 'reviewCycles', {
  name: { type: String, required: true },
  periodFrom: { type: String, required: true },
  periodTo: { type: String, required: true },
  selfDue: String,
  managerDue: String,
  status: { type: String, enum: ['draft', 'active', 'closed'], default: 'draft' },
  items: [reviewItemDef],
  createdBy: userRef,
  launchedAt: Date,
  closedAt: Date,
}, [[{ name: 1 }, { unique: true }], [{ status: 1 }]]);

export const PerformanceReview = tenantModel('PerformanceReview', 'performanceReviews', {
  cycleId: { type: ObjectId, required: true },
  cycleName: String,
  employeeId: { type: ObjectId, required: true },
  employeeName: String,
  employeeCode: String,
  designation: String,
  department: String,
  /** The employee's own login, when linked; only this user writes the self review. */
  employeeUserId: ObjectId,
  reviewerUserId: { type: ObjectId, required: true },
  reviewerName: String,
  status: { type: String, enum: ['self_review', 'manager_review', 'hr_review', 'completed'], default: 'self_review' },
  self: { _id: false, ratings: ratingDef, summary: String, submittedAt: Date, savedAt: Date },
  manager: { _id: false, ratings: ratingDef, summary: String, overallRating: Number, submittedAt: Date, savedAt: Date },
  finalRating: Number,
  finalComment: String,
  finalizedBy: userRef,
  finalizedByName: String,
  finalizedAt: Date,
}, [[{ cycleId: 1, employeeId: 1 }, { unique: true }], [{ employeeUserId: 1 }], [{ reviewerUserId: 1 }]]);

// ------------------------------------------------------------------ exits & full and final

export const ExitSettlement = tenantModel('ExitSettlement', 'exitSettlements', {
  number: { type: String, required: true },
  employeeId: { type: ObjectId, required: true },
  employee: { _id: false, code: String, name: String, designation: String, department: String, joinDate: String, pan: String, uan: String, bankAccount: String, employmentType: String },
  branchId: ObjectId,
  type: { type: String, enum: ['resignation', 'termination', 'retirement'], required: true },
  reason: String,
  /** Day the resignation was handed in or the termination notice given. */
  noticeDate: { type: String, required: true },
  lastWorkingDay: { type: String, required: true },
  noticePeriodDays: Number,
  noticeServedDays: Number,
  shortfallDays: Number,
  waiveNoticeRecovery: { type: Boolean, default: false },
  noticePayInLieu: { type: Boolean, default: true },
  status: { type: String, enum: ['notice', 'computed', 'approved', 'paid', 'cancelled'], default: 'notice' },
  /** Computed settlement (frozen once approved). */
  salaryPeriods: [{ _id: false, period: String, from: String, to: String, daysInMonth: Number, paidDaysMilli: Number, grossMinor: Number }],
  earnings: lineDef,
  deductions: lineDef,
  employer: lineDef,
  reimbursements: lineDef,
  reimbursementIds: [ObjectId],
  advanceIds: [ObjectId],
  leaveEncashment: { _id: false, daysMilli: Number, perDayBasisMinor: Number, amountMinor: Number },
  gratuity: { _id: false, eligible: Boolean, serviceYears: Number, countedYears: Number, basisMinor: Number, amountMinor: Number, capped: Boolean, reason: String },
  service: { _id: false, years: Number, months: Number, days: Number },
  adjustments: [{ _id: false, name: String, kind: { type: String, enum: ['earning', 'deduction'] }, amountMinor: Number }],
  grossMinor: Number,
  totalDeductionsMinor: Number,
  netMinor: Number,
  policy: { type: Schema.Types.Mixed },
  computedAt: Date,
  computedBy: String,
  approvedBy: String,
  approvedAt: Date,
  paidAt: Date,
  paidVia: String,
  paymentReference: String,
  paymentKey: String,
  cancelledAt: Date,
  cancelReason: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ employeeId: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['notice', 'computed', 'approved', 'paid'] } } }], [{ status: 1, lastWorkingDay: 1 }]]);

/** Full-and-final settlement rules for the organisation (one document); see DEFAULT_FNF_POLICY. */
export const SettlementPolicy = tenantModel('SettlementPolicy', 'settlementPolicies', {
  policy: { type: Schema.Types.Mixed, required: true },
  version: { type: Number, default: 1 },
  updatedBy: userRef,
}, [[{}, { unique: true }]]);
