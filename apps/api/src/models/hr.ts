/**
 * HR completeness: expense reimbursements, performance review cycles and reviews, and employee exits
 * with the full-and-final (F&F) settlement. Same conventions as industry.ts: money in paise, ratings
 * as whole numbers 1–5, dates of the working calendar as YYYY-MM-DD strings.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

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

// Review cycles, performance reviews, exit settlements and settlement policies are PostgreSQL tables now
// (prisma/schema/hr.prisma). Reimbursement stays here until the Documents module is converted.
