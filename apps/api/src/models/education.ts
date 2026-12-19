/**
 * Education pack (coaching centres and institutes): courses, batches, students, enrolments with
 * fee plans, and per-session attendance. Same conventions as business.ts: tenant-scoped, integer
 * paise, branch-scoped where it applies.
 *
 * Fees are billed through createSale at the moment they are collected (one GST invoice per
 * receipt), so the instalment schedule on an enrolment is a plan, not a receivable: nothing is
 * booked in the ledger until money is received.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

export const Course = tenantModel('EduCourse', 'eduCourses', {
  code: { type: String, required: true },
  name: { type: String, required: true, trim: true },
  description: String,
  durationMonths: Number,
  /** Full course fee, customer-facing (GST-inclusive when taxable). */
  feeMinor: { type: Number, required: true },
  /** GST position chosen by the institute; the rate is the institute's own setting. */
  gst: { _id: false, mode: { type: String, enum: ['exempt', 'taxable'], default: 'taxable' }, rate: { type: Number, default: 0 }, sac: String },
  /** Default instalment plan offered at admission (amounts sum to feeMinor). */
  plan: [{ _id: false, label: String, dueAfterDays: Number, amountMinor: Number }],
  /** Service product the fee is invoiced on (created and kept in step with the GST setting). */
  productId: ObjectId,
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
}, [[{ code: 1 }, { unique: true }]]);

export const CourseBatch = tenantModel('EduCourseBatch', 'eduBatches', {
  code: { type: String, required: true },
  name: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  courseId: { type: ObjectId, required: true },
  courseName: String,
  startDate: Date,
  endDate: Date,
  /** Days of week the batch meets (0 = Sunday). */
  days: { type: [Number], default: [1, 2, 3, 4, 5] },
  startTime: String,
  endTime: String,
  room: String,
  facultyIds: [ObjectId],
  facultyNames: [String],
  capacity: { type: Number, required: true },
  /** Active enrolments; incremented atomically against capacity. */
  enrolledCount: { type: Number, default: 0 },
  status: { type: String, enum: ['upcoming', 'running', 'completed', 'cancelled'], default: 'running' },
}, [[{ code: 1 }, { unique: true }], [{ branchId: 1, status: 1 }], [{ courseId: 1 }]]);

export const Student = tenantModel('EduStudent', 'eduStudents', {
  admissionNo: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  name: { type: String, required: true, trim: true },
  dob: Date,
  gender: String,
  phone: String,
  email: String,
  school: String,
  guardian: { _id: false, name: String, relation: String, phone: String },
  address: String,
  /** The CRM customer who pays the fees (usually the guardian); fee invoices are issued to them. */
  customerId: { type: ObjectId, required: true },
  status: { type: String, enum: ['active', 'completed', 'left'], default: 'active' },
  admittedAt: { type: Date, default: () => new Date() },
  notes: String,
  createdBy: userRef,
}, [[{ admissionNo: 1 }, { unique: true }], [{ branchId: 1, status: 1 }], [{ customerId: 1 }], [{ name: 1 }]]);

export const Enrolment = tenantModel('EduEnrolment', 'eduEnrolments', {
  studentId: { type: ObjectId, required: true },
  studentName: String,
  admissionNo: String,
  customerId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  batchId: { type: ObjectId, required: true },
  batchName: String,
  courseId: { type: ObjectId, required: true },
  courseName: String,
  /** `transferred`: moved to another batch (see `transfer`); fees paid were carried to the new enrolment. */
  status: { type: String, enum: ['active', 'completed', 'dropped', 'transferred'], default: 'active' },
  enrolledAt: { type: Date, default: () => new Date() },
  feeMinor: { type: Number, required: true },
  concessionMinor: { type: Number, default: 0 },
  /** feeMinor − concessionMinor. */
  netFeeMinor: { type: Number, required: true },
  paidMinor: { type: Number, default: 0 },
  instalments: [{
    label: String,
    dueDate: Date,
    /** After concessions. */
    amountMinor: Number,
    paidMinor: { type: Number, default: 0 },
  }],
  concessions: [{ _id: false, kind: { type: String, enum: ['concession', 'scholarship'] }, reason: String, amountMinor: Number, at: Date, by: String }],
  receipts: [{ _id: false, invoiceId: ObjectId, number: String, date: Date, amountMinor: Number, allocations: [{ _id: false, instalmentId: ObjectId, label: String, amountMinor: Number }] }],
  droppedAt: Date,
  dropReason: String,
  /** Batch transfer: on the old enrolment, where the student went; on the new one, where they came from and what was carried over. */
  transfer: { _id: false, toEnrolmentId: ObjectId, toBatchName: String, fromEnrolmentId: ObjectId, fromBatchName: String, carriedPaidMinor: Number, carriedConcessionMinor: Number, at: Date, by: String, reason: String },
  /** Refunds to a student who left (or the excess after moving to a cheaper course): credit notes against the fee invoices. */
  refunds: [{ _id: false, creditNoteId: ObjectId, number: String, invoiceNumber: String, date: Date, amountMinor: Number, method: String, reason: String, by: String }],
  createdBy: userRef,
}, [
  [{ studentId: 1, batchId: 1 }, { unique: true, partialFilterExpression: { status: 'active' } }],
  [{ batchId: 1, status: 1 }],
  [{ branchId: 1, status: 1 }],
  [{ 'instalments.dueDate': 1 }],
]);

export const ATTENDANCE_MARKS = ['present', 'absent', 'late', 'excused'] as const;

/** One class session of a batch with every student's mark. */
export const ClassSession = tenantModel('EduClassSession', 'eduClassSessions', {
  batchId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  /** Local calendar day, YYYY-MM-DD. */
  date: { type: String, required: true },
  topic: String,
  marks: [{ _id: false, studentId: ObjectId, enrolmentId: ObjectId, status: { type: String, enum: ATTENDANCE_MARKS } }],
  takenBy: userRef,
  takenByName: String,
  takenAt: Date,
}, [[{ batchId: 1, date: 1 }, { unique: true }], [{ branchId: 1, date: 1 }]]);
