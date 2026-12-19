/**
 * Industry-pack and people models: restaurant, boutique alterations, manufacturing, service jobs,
 * appointments, HRM and payroll. Same conventions as business.ts.
 */
import { Schema } from 'mongoose';
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

// ------------------------------------------------------------------ restaurant

export const Floor = tenantModel('Floor', 'floors', {
  branchId: { type: ObjectId, required: true },
  name: { type: String, required: true },
  sort: { type: Number, default: 0 },
}, [[{ branchId: 1, name: 1 }, { unique: true }]]);

export const DiningTable = tenantModel('DiningTable', 'diningTables', {
  branchId: { type: ObjectId, required: true },
  floorId: { type: ObjectId, required: true },
  name: { type: String, required: true },
  seats: { type: Number, default: 4 },
  shape: { type: String, enum: ['square', 'round', 'long'], default: 'square' },
  x: { type: Number, default: 0 },
  y: { type: Number, default: 0 },
  status: { type: String, enum: ['free', 'occupied', 'billing', 'reserved'], default: 'free' },
  currentOrderId: ObjectId,
  archivedAt: Date,
}, [[{ branchId: 1, name: 1 }, { unique: true }]]);

export const ORDER_ITEM_STATUS = ['new', 'sent', 'preparing', 'ready', 'served', 'cancelled'] as const;

export const RestaurantOrder = tenantModel('RestaurantOrder', 'restaurantOrders', {
  number: { type: String, required: true },
  token: Number,
  branchId: { type: ObjectId, required: true },
  type: { type: String, enum: ['dine_in', 'takeaway', 'delivery'], required: true },
  tableId: ObjectId,
  tableName: String,
  covers: Number,
  customer: { _id: false, id: ObjectId, name: String, phone: String, address: String },
  waiterName: String,
  status: { type: String, enum: ['open', 'billed', 'cancelled'], default: 'open' },
  items: [{
    productId: { type: ObjectId, required: true },
    name: String,
    qtyMilli: Number,
    unitPriceMinor: Number,
    modifiers: [{ _id: false, name: String, priceMinor: Number }],
    note: String,
    station: String,
    foodType: String,
    status: { type: String, enum: ORDER_ITEM_STATUS, default: 'new' },
    kotNo: String,
    sentAt: Date,
    readyAt: Date,
    cancelReason: String,
    billedInvoiceId: ObjectId,
  }],
  kots: [{ _id: false, no: String, at: Date, station: String, by: String }],
  invoiceId: ObjectId,
  invoiceNumber: String,
  openedAt: { type: Date, default: () => new Date() },
  closedAt: Date,
  createdBy: userRef,
  createdByName: String,
}, [[{ number: 1 }, { unique: true }], [{ branchId: 1, status: 1 }], [{ 'items.status': 1 }]]);

export const Reservation = tenantModel('Reservation', 'reservations', {
  branchId: { type: ObjectId, required: true },
  name: { type: String, required: true },
  phone: String,
  at: { type: Date, required: true },
  covers: Number,
  tableId: ObjectId,
  note: String,
  status: { type: String, enum: ['booked', 'seated', 'cancelled', 'no_show'], default: 'booked' },
}, [[{ branchId: 1, at: 1 }]]);

/**
 * Customer advances taken against a job (job cards, alterations): real receipts on account, applied
 * to the delivery invoice, refunded or kept on account on cancellation (sales/advances.service.ts).
 * `advanceMinor` on the record is the total received.
 */
const advanceDef = {
  advances: [{ _id: false, key: String, receiptId: ObjectId, number: String, amountMinor: Number, method: String, reference: String, at: Date, by: String }],
  advanceRefunds: [{ _id: false, key: String, journalId: ObjectId, amountMinor: Number, method: String, at: Date, by: String, note: String }],
  advanceAppliedMinor: { type: Number, default: 0 },
  advanceRefundedMinor: { type: Number, default: 0 },
  /** Left on the customer's account when the job closed without using it. */
  advanceKeptMinor: { type: Number, default: 0 },
} as const;

// ------------------------------------------------------------------ boutique: alterations & tailoring

export const Alteration = tenantModel('Alteration', 'alterations', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  customerId: ObjectId,
  customer: { _id: false, name: String, phone: String },
  invoiceId: ObjectId,
  invoiceNumber: String,
  kind: { type: String, enum: ['alteration', 'stitching'], default: 'alteration' },
  items: [{ _id: false, garment: String, work: String, measurements: { type: Map, of: String }, chargeMinor: Number }],
  tailor: String,
  dueDate: Date,
  status: { type: String, enum: ['received', 'in_progress', 'ready', 'delivered', 'cancelled'], default: 'received' },
  chargeMinor: { type: Number, default: 0 },
  advanceMinor: { type: Number, default: 0 },
  /** GST invoice issued for the work on delivery (distinct from `invoiceId`, the bill the garment was bought on). */
  billInvoiceId: ObjectId,
  billInvoiceNumber: String,
  note: String,
  history: [{ _id: false, status: String, at: Date, by: String, note: String }],
  cancelReason: String,
  createdBy: userRef,
  ...advanceDef,
}, [[{ number: 1 }, { unique: true }], [{ status: 1, dueDate: 1 }]]);

// ------------------------------------------------------------------ manufacturing

export const Bom = tenantModel('Bom', 'boms', {
  productId: { type: ObjectId, required: true },
  name: String,
  outputQtyMilli: { type: Number, default: 1000 },
  components: [{ _id: false, productId: { type: ObjectId, required: true }, qtyMilli: { type: Number, required: true }, scrapRate: { type: Number, default: 0 } }],
  operations: [{ _id: false, name: String, workCentre: String, minutes: Number, costMinor: { type: Number, default: 0 } }],
  overheadMinor: { type: Number, default: 0 },
  version: { type: Number, default: 1 },
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
}, [[{ productId: 1, status: 1 }]]);

export const WorkOrder = tenantModel('WorkOrder', 'workOrders', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  bomId: { type: ObjectId, required: true },
  productId: { type: ObjectId, required: true },
  productName: String,
  plannedQtyMilli: { type: Number, required: true },
  producedQtyMilli: { type: Number, default: 0 },
  rejectedQtyMilli: { type: Number, default: 0 },
  status: { type: String, enum: ['planned', 'released', 'in_progress', 'completed', 'cancelled'], default: 'planned' },
  startDate: Date,
  dueDate: Date,
  workCentre: String,
  materials: [{ _id: false, productId: ObjectId, name: String, requiredQtyMilli: Number, issuedQtyMilli: { type: Number, default: 0 }, costMinor: { type: Number, default: 0 } }],
  operations: [{ _id: false, name: String, workCentre: String, done: { type: Boolean, default: false } }],
  qc: [{ _id: false, at: Date, by: String, passedQtyMilli: Number, rejectedQtyMilli: Number, note: String }],
  materialCostMinor: { type: Number, default: 0 },
  absorbedCostMinor: { type: Number, default: 0 },
  conversionCostMinor: { type: Number, default: 0 },
  note: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ status: 1 }]]);

// ------------------------------------------------------------------ service businesses (job cards, appointments)

/** Automobile workshop: per-line warranty given (months/km) and lines billed at zero as a warranty claim. */
const workshopLineDef = { warrantyCovered: Boolean, warrantyMonths: Number, warrantyKm: Number } as const;

/** Automobile workshop extension of a job card; set only for jobs opened from the vehicle register. */
const workshopJobDef = {
  vehicleId: ObjectId,
  odometerKm: Number,
  fuelLevel: String,
  complaints: [{ _id: false, text: String, resolved: { type: Boolean, default: false } }],
  inspection: [{ _id: false, item: String, result: { type: String, enum: ['ok', 'attention', 'replace', 'na'], default: 'ok' }, note: String }],
  estimate: {
    _id: false,
    status: { type: String, enum: ['draft', 'sent', 'approved', 'rejected'] },
    revision: Number, sentAt: Date, sentMinor: Number, decidedAt: Date, decidedBy: String, via: String, note: String, approvedMinor: Number, recordedBy: String,
    log: [{ _id: false, action: String, at: Date, by: String, amountMinor: Number, note: String }],
  },
  technicians: [{ _id: false, employeeId: ObjectId, name: String }],
  insurance: { _id: false, insurer: String, policyNo: String, claimNo: String, surveyor: String, approvedMinor: Number, status: { type: String, enum: ['intimated', 'surveyed', 'approved', 'settled', 'rejected'] } },
  nextService: { _id: false, dueDate: Date, dueKm: Number },
} as const;

export const JobCard = tenantModel('JobCard', 'jobCards', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  customerId: ObjectId,
  customer: { _id: false, name: String, phone: String },
  asset: { _id: false, kind: String, brand: String, model: String, serialNo: String, registrationNo: String, notes: String },
  complaint: String,
  diagnosis: String,
  technician: String,
  priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
  status: { type: String, enum: ['open', 'diagnosed', 'awaiting_parts', 'in_progress', 'ready', 'delivered', 'cancelled'], default: 'open' },
  promisedAt: Date,
  slaHours: Number,
  parts: [{ _id: false, productId: ObjectId, name: String, qtyMilli: Number, unitPriceMinor: Number, ...workshopLineDef, issuedAt: Date, issuedBy: String }],
  labour: [{ _id: false, productId: ObjectId, name: String, hoursMilli: Number, unitPriceMinor: Number, ...workshopLineDef, technicianId: ObjectId, technician: String }],
  estimateMinor: { type: Number, default: 0 },
  advanceMinor: { type: Number, default: 0 },
  warranty: { type: Boolean, default: false },
  invoiceId: ObjectId,
  invoiceNumber: String,
  history: [{ _id: false, status: String, at: Date, by: String, note: String }],
  cancelReason: String,
  createdBy: userRef,
  ...workshopJobDef,
  ...advanceDef,
}, [[{ number: 1 }, { unique: true }], [{ status: 1, promisedAt: 1 }], [{ 'asset.serialNo': 1 }], [{ vehicleId: 1, createdAt: -1 }]]);

export const Appointment = tenantModel('Appointment', 'appointments', {
  branchId: { type: ObjectId, required: true },
  customerId: ObjectId,
  customer: { _id: false, name: String, phone: String },
  serviceIds: [ObjectId],
  services: [{ _id: false, productId: ObjectId, name: String, minutes: Number, priceMinor: Number }],
  staffId: ObjectId,
  staffName: String,
  start: { type: Date, required: true },
  end: { type: Date, required: true },
  status: { type: String, enum: ['booked', 'confirmed', 'arrived', 'completed', 'cancelled', 'no_show'], default: 'booked' },
  note: String,
  invoiceId: ObjectId,
  jobCardId: ObjectId,
}, [[{ branchId: 1, start: 1 }], [{ staffId: 1, start: 1 }]]);

// ------------------------------------------------------------------ HRM

export const Employee = tenantModel('Employee', 'employees', {
  code: { type: String, required: true },
  name: { type: String, required: true },
  phone: String,
  email: String,
  gender: String,
  dob: Date,
  joinDate: { type: Date, required: true },
  exitDate: Date,
  exitReason: String,
  department: String,
  designation: String,
  branchId: ObjectId,
  userId: ObjectId,
  status: { type: String, enum: ['active', 'on_notice', 'exited'], default: 'active' },
  employmentType: { type: String, enum: ['full_time', 'part_time', 'contract', 'intern'], default: 'full_time' },
  monthlyCtcMinor: { type: Number, default: 0 },
  structureId: ObjectId,
  pfApplicable: { type: Boolean, default: true },
  esiApplicable: { type: Boolean, default: true },
  ptApplicable: { type: Boolean, default: true },
  tdsMonthlyMinor: { type: Number, default: 0 },
  bank: { _id: false, accountName: String, accountNo: String, ifsc: String },
  ids: { _id: false, pan: String, uan: String, esiNo: String },
  address: String,
  emergencyContact: String,
  weeklyOff: { type: [Number], default: [0] },
  leaveBalance: { type: Map, of: Number, default: {} },
  documents: [{ _id: false, name: String, kind: String, note: String, addedAt: Date }],
  isCommissionEarner: { type: Boolean, default: false },
  commissionRate: { type: Number, default: 0 },
  /** Notice period in days from the appointment letter (blank = the settlement rules' default). */
  noticePeriodDays: Number,
  /** Org-defined custom field values (validated against the customisation config). */
  custom: { type: Object, default: undefined },
}, [[{ code: 1 }, { unique: true }], [{ status: 1, name: 1 }]]);

export const Attendance = tenantModel('Attendance', 'attendance', {
  employeeId: { type: ObjectId, required: true },
  date: { type: String, required: true }, // YYYY-MM-DD in org time zone
  status: { type: String, enum: ['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off'], required: true },
  checkIn: String,
  checkOut: String,
  overtimeMinutes: { type: Number, default: 0 },
  note: String,
  markedBy: String,
}, [[{ employeeId: 1, date: 1 }, { unique: true }], [{ date: 1 }]]);

export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid', 'comp_off'] as const;

export const LeaveRequest = tenantModel('LeaveRequest', 'leaveRequests', {
  employeeId: { type: ObjectId, required: true },
  employeeName: String,
  type: { type: String, enum: LEAVE_TYPES, required: true },
  from: { type: String, required: true },
  to: { type: String, required: true },
  halfDay: { type: Boolean, default: false },
  daysMilli: Number,
  reason: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
  decidedBy: String,
  decidedAt: Date,
  decisionNote: String,
}, [[{ employeeId: 1, from: 1 }], [{ status: 1 }]]);

export const Holiday = tenantModel('Holiday', 'holidays', {
  date: { type: String, required: true },
  name: { type: String, required: true },
  optional: { type: Boolean, default: false },
}, [[{ date: 1 }, { unique: true }]]);

// ------------------------------------------------------------------ payroll

export const PayrollSettings = tenantModel('PayrollSettings', 'payrollSettings', {
  components: { type: Schema.Types.Mixed },
  statutory: { type: Schema.Types.Mixed },
  leavePolicy: { type: Schema.Types.Mixed },
  /** Paid days basis: calendar days in month or fixed 30/26. */
  daysBasis: { type: String, enum: ['calendar', '30', '26'], default: 'calendar' },
  version: { type: Number, default: 1 },
}, [[{}, { unique: true }]]);

export const PayrollRun = tenantModel('PayrollRun', 'payrollRuns', {
  period: { type: String, required: true }, // YYYY-MM
  status: { type: String, enum: ['draft', 'approved', 'paid', 'cancelled'], default: 'draft' },
  employeeCount: Number,
  grossMinor: Number,
  deductionsMinor: Number,
  netMinor: Number,
  employerMinor: Number,
  reimbursementMinor: { type: Number, default: 0 },
  settingsVersion: Number,
  approvedBy: String,
  approvedAt: Date,
  paidAt: Date,
  paidVia: String,
  createdBy: userRef,
}, [[{ period: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['draft', 'approved', 'paid'] } } }]]);

export const Payslip = tenantModel('Payslip', 'payslips', {
  runId: { type: ObjectId, required: true },
  period: { type: String, required: true },
  employeeId: { type: ObjectId, required: true },
  employee: { _id: false, code: String, name: String, designation: String, department: String, pan: String, uan: String, bankAccount: String },
  daysInMonth: Number,
  paidDaysMilli: Number,
  lopDaysMilli: Number,
  earnings: [{ _id: false, code: String, name: String, amountMinor: Number }],
  deductions: [{ _id: false, code: String, name: String, amountMinor: Number }],
  employer: [{ _id: false, code: String, name: String, amountMinor: Number }],
  /** Approved expense claims paid with this salary (not wages: outside gross, PF, ESI and PT). */
  reimbursements: [{ _id: false, code: String, name: String, amountMinor: Number }],
  reimbursementMinor: { type: Number, default: 0 },
  grossMinor: Number,
  totalDeductionsMinor: Number,
  netMinor: Number,
}, [[{ runId: 1, employeeId: 1 }, { unique: true }], [{ employeeId: 1, period: -1 }]]);

export const SalaryAdvance = tenantModel('SalaryAdvance', 'salaryAdvances', {
  employeeId: { type: ObjectId, required: true },
  employeeName: String,
  date: { type: Date, default: () => new Date() },
  amountMinor: { type: Number, required: true },
  monthlyRecoveryMinor: { type: Number, required: true },
  recoveredMinor: { type: Number, default: 0 },
  method: String,
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  note: String,
}, [[{ employeeId: 1, status: 1 }]]);
