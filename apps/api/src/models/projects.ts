/**
 * Projects & tasks (universal), construction and agriculture models. Same conventions as business.ts:
 * every model is tenant-scoped through `tenantModel`, money is integer paise, quantities are milli-units.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };
const refDef = { _id: false, kind: String, id: ObjectId, number: String };
const personDef = { _id: false, kind: { type: String, enum: ['user', 'employee'] }, id: ObjectId, name: String };
/** Who reversed a posted record, when and why (reversals post contra entries; nothing is deleted). */
const reversalDef = { _id: false, at: Date, by: personDef, reason: String };
const postedStatus = { type: String, enum: ['posted', 'reversed'], default: 'posted' };

// ------------------------------------------------------------------ projects

export const PROJECT_STATUS = ['planning', 'active', 'on_hold', 'completed', 'cancelled'] as const;
export const COST_KINDS = ['material', 'labour', 'subcontract', 'expense'] as const;

export const Project = tenantModel('Project', 'projects', {
  code: { type: String, required: true },
  name: { type: String, required: true, trim: true },
  kind: { type: String, enum: ['general', 'construction'], default: 'general' },
  branchId: { type: ObjectId, required: true },
  customerId: ObjectId,
  customer: { _id: false, name: String, phone: String },
  manager: personDef,
  startDate: Date,
  endDate: Date,
  /** Total approved budget and its split by cost head (paise). */
  budgetMinor: { type: Number, default: 0 },
  budget: { _id: false, labourMinor: { type: Number, default: 0 }, materialMinor: { type: Number, default: 0 }, subcontractMinor: { type: Number, default: 0 }, expenseMinor: { type: Number, default: 0 } },
  /** Value of the contract with the client (pre-tax), for profitability. */
  contractValueMinor: { type: Number, default: 0 },
  status: { type: String, enum: PROJECT_STATUS, default: 'planning' },
  description: String,
  /** Construction: the site is an inventory warehouse in the project's branch. */
  site: { _id: false, warehouseId: ObjectId, name: String, address: String, city: String },
  billingProductId: ObjectId,
  taskSeq: { type: Number, default: 0 },
  createdBy: userRef,
}, [[{ code: 1 }, { unique: true }], [{ branchId: 1, status: 1 }], [{ customerId: 1 }]]);

export const Milestone = tenantModel('Milestone', 'milestones', {
  projectId: { type: ObjectId, required: true },
  name: { type: String, required: true },
  dueDate: Date,
  /** Amount billable to the client when this milestone is reached (pre-tax, paise). */
  amountMinor: { type: Number, default: 0 },
  status: { type: String, enum: ['pending', 'completed', 'billed'], default: 'pending' },
  completedAt: Date,
  invoiceId: ObjectId,
  invoiceNumber: String,
  billedAt: Date,
  sort: { type: Number, default: 0 },
}, [[{ projectId: 1, sort: 1 }]]);

export const TASK_STATUS = ['todo', 'in_progress', 'review', 'done'] as const;

export const ProjectTask = tenantModel('ProjectTask', 'projectTasks', {
  projectId: { type: ObjectId, required: true },
  number: { type: String, required: true },
  title: { type: String, required: true },
  description: String,
  milestoneId: ObjectId,
  assignee: personDef,
  dueDate: Date,
  priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
  status: { type: String, enum: TASK_STATUS, default: 'todo' },
  /** Order inside its kanban column. */
  rank: { type: Number, default: 0 },
  estimateHoursMilli: Number,
  completedAt: Date,
  createdBy: userRef,
}, [[{ projectId: 1, status: 1, rank: 1 }], [{ projectId: 1, number: 1 }, { unique: true }], [{ 'assignee.id': 1, status: 1 }]]);

export const Timesheet = tenantModel('Timesheet', 'timesheets', {
  projectId: { type: ObjectId, required: true },
  taskId: ObjectId,
  taskTitle: String,
  date: { type: Date, required: true },
  person: personDef,
  hoursMilli: { type: Number, required: true },
  /** Cost of one hour of this person's time (paise). */
  costRateMinor: { type: Number, default: 0 },
  costMinor: { type: Number, default: 0 },
  note: String,
  createdBy: userRef,
}, [[{ projectId: 1, date: -1 }], [{ 'person.id': 1, date: -1 }]]);

/**
 * Cost ledger of a project (or crop cycle): one row per posted source document — a stock issue,
 * an accounting expense, a labour sheet or a contractor bill. Budget vs actual reads from here and
 * from timesheets; the general ledger already holds the matching journal.
 */
export const ProjectCost = tenantModel('ProjectCost', 'projectCosts', {
  projectId: ObjectId,
  cropCycleId: ObjectId,
  kind: { type: String, enum: COST_KINDS, required: true },
  category: String,
  date: { type: Date, default: Date.now },
  amountMinor: { type: Number, required: true },
  description: String,
  source: refDef,
  expenseId: ObjectId,
  equipmentId: ObjectId,
  status: { type: String, enum: ['posted', 'void'], default: 'posted' },
  idempotencyKey: String,
  createdBy: userRef,
}, [[{ projectId: 1, date: -1 }], [{ cropCycleId: 1, date: -1 }], [{ expenseId: 1 }], [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }]]);

// ------------------------------------------------------------------ construction

const stockLineDef = [{ _id: false, productId: ObjectId, name: String, sku: String, unit: String, qtyMilli: Number, unitCostMinor: Number, valueMinor: Number }];

export const MaterialRequest = tenantModel('MaterialRequest', 'materialRequests', {
  number: { type: String, required: true },
  projectId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  requiredBy: Date,
  lines: [{ _id: false, productId: ObjectId, name: String, sku: String, unit: String, qtyMilli: Number, note: String }],
  /** `partly_ordered` until every line is ordered or transferred in full. */
  status: { type: String, enum: ['submitted', 'approved', 'rejected', 'partly_ordered', 'ordered', 'closed', 'cancelled'], default: 'submitted' },
  note: String,
  decisionNote: String,
  requestedBy: personDef,
  approvedBy: personDef,
  approvedAt: Date,
  /** Each purchase order or transfer raised against the request, with the quantities it covers. */
  fulfilments: [{ _id: false, kind: { type: String, enum: ['purchase_order', 'transfer'] }, id: ObjectId, number: String, at: Date, lines: [{ _id: false, productId: ObjectId, qtyMilli: Number }] }],
}, [[{ number: 1 }, { unique: true }], [{ projectId: 1, status: 1 }]]);

export const SiteIssue = tenantModel('SiteIssue', 'siteIssues', {
  number: { type: String, required: true },
  projectId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  date: { type: Date, default: Date.now },
  activity: String,
  lines: stockLineDef,
  valueMinor: { type: Number, default: 0 },
  note: String,
  status: postedStatus,
  reversal: reversalDef,
  idempotencyKey: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ projectId: 1, date: -1 }], [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }]]);

export const Contract = tenantModel('Contract', 'contracts', {
  number: { type: String, required: true },
  projectId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  supplierId: { type: ObjectId, required: true },
  supplier: { _id: false, name: String, gstin: String, stateCode: String },
  scope: { type: String, required: true },
  valueMinor: { type: Number, required: true },
  taxRate: { type: Number, default: 0 },
  retentionRate: { type: Number, default: 0 },
  /** TDS u/s 194C: the rate follows the contractor type (organisation settings); `none` = not deducted (e.g. lower-deduction certificate). */
  contractorType: { type: String, enum: ['individual_huf', 'other', 'none'], default: 'other' },
  status: { type: String, enum: ['active', 'closed'], default: 'active' },
  closed: { _id: false, at: Date, by: personDef, reason: String },
  /** Amendments to value or scope, oldest first. */
  revisions: [{ _id: false, at: Date, by: personDef, fromValueMinor: Number, toValueMinor: Number, fromScope: String, toScope: String, reason: String }],
  /** TDS deducted on approved bills (payable to the government, not the contractor). */
  tdsMinor: { type: Number, default: 0 },
  billedMinor: { type: Number, default: 0 },
  retentionHeldMinor: { type: Number, default: 0 },
  retentionReleasedMinor: { type: Number, default: 0 },
  /** Net payable booked to the contractor (bills net of retention, plus released retention). */
  payableMinor: { type: Number, default: 0 },
  paidMinor: { type: Number, default: 0 },
  raSeq: { type: Number, default: 0 },
  payments: [{ _id: false, paymentId: ObjectId, number: String, date: Date, amountMinor: Number, method: String, reference: String, kind: { type: String, enum: ['payment', 'retention_release'], default: 'payment' }, idempotencyKey: String, tdsToDateMinor: Number }],
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ projectId: 1 }], [{ supplierId: 1 }]]);

export const RaBill = tenantModel('RaBill', 'raBills', {
  number: { type: String, required: true },
  raNo: Number,
  contractId: { type: ObjectId, required: true },
  projectId: { type: ObjectId, required: true },
  supplierId: { type: ObjectId, required: true },
  date: { type: Date, default: Date.now },
  periodFrom: Date,
  periodTo: Date,
  description: String,
  workDoneMinor: { type: Number, required: true },
  interState: Boolean,
  cgstMinor: { type: Number, default: 0 },
  sgstMinor: { type: Number, default: 0 },
  igstMinor: { type: Number, default: 0 },
  taxMinor: { type: Number, default: 0 },
  /** Input GST is claimed only when the contractor has a valid GSTIN; otherwise GST is part of the cost. */
  itc: { type: Boolean, default: true },
  contractorGstin: String,
  /** TDS u/s 194C: rate (RATE_SCALE), the amount it was worked out on (may include earlier bills once the yearly limit is crossed) and the deduction. */
  tdsSection: String,
  tdsRate: { type: Number, default: 0 },
  tdsBaseMinor: { type: Number, default: 0 },
  tdsMinor: { type: Number, default: 0 },
  /** Set on an earlier bill of the year whose TDS was caught up by a later bill crossing the yearly limit. */
  tdsCoveredBy: ObjectId,
  retentionMinor: { type: Number, default: 0 },
  /** Work done + GST − retention − TDS. */
  netPayableMinor: { type: Number, default: 0 },
  status: { type: String, enum: ['submitted', 'approved', 'rejected', 'reversed'], default: 'submitted' },
  approvedBy: personDef,
  approvedAt: Date,
  reversal: reversalDef,
  idempotencyKey: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ contractId: 1, raNo: 1 }], [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }]]);

export const LABOUR_TRADES = ['mason', 'helper', 'carpenter', 'bar_bender', 'electrician', 'plumber', 'painter', 'welder', 'operator', 'other'] as const;

export const LabourSheet = tenantModel('LabourSheet', 'labourSheets', {
  number: { type: String, required: true },
  projectId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  date: { type: Date, required: true },
  lines: [{ _id: false, trade: { type: String, enum: LABOUR_TRADES }, headcount: Number, wageMinor: Number, amountMinor: Number }],
  totalMinor: { type: Number, default: 0 },
  /** Paid in cash/bank/UPI on the day, or booked payable to a labour contractor (supplier). */
  method: { type: String, enum: ['cash', 'bank', 'upi', 'payable'] },
  supplierId: ObjectId,
  supplierName: String,
  note: String,
  status: postedStatus,
  reversal: reversalDef,
  idempotencyKey: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ projectId: 1, date: -1 }], [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }]]);

export const DailyProgress = tenantModel('DailyProgress', 'dailyProgress', {
  projectId: { type: ObjectId, required: true },
  date: { type: Date, required: true },
  weather: { type: String, enum: ['sunny', 'cloudy', 'light_rain', 'heavy_rain', 'hot'], default: 'sunny' },
  activities: [{ _id: false, name: String, percent: Number, note: String }],
  notes: String,
  hindrances: String,
  by: personDef,
}, [[{ projectId: 1, date: 1 }, { unique: true }]]);

// ------------------------------------------------------------------ agriculture

export const Plot = tenantModel('Plot', 'plots', {
  code: { type: String, required: true },
  name: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  village: String,
  surveyNo: String,
  areaMilliAcres: { type: Number, required: true },
  soil: String,
  irrigation: { type: String, enum: ['borewell', 'canal', 'drip', 'sprinkler', 'rainfed', 'open_well'], default: 'borewell' },
  tenure: { type: String, enum: ['owned', 'leased'], default: 'owned' },
  archivedAt: Date,
}, [[{ code: 1 }, { unique: true }], [{ branchId: 1 }]]);

export const CropCycle = tenantModel('CropCycle', 'cropCycles', {
  number: { type: String, required: true },
  plotId: { type: ObjectId, required: true },
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  crop: { type: String, required: true },
  variety: String,
  season: { type: String, enum: ['kharif', 'rabi', 'summer', 'annual', 'perennial'], default: 'kharif' },
  areaMilliAcres: { type: Number, required: true },
  sowingDate: { type: Date, required: true },
  expectedHarvestDate: Date,
  expectedYieldMilli: Number,
  produceProductId: ObjectId,
  status: { type: String, enum: ['planned', 'growing', 'harvesting', 'closed', 'failed'], default: 'growing' },
  closedAt: Date,
  note: String,
}, [[{ number: 1 }, { unique: true }], [{ plotId: 1, sowingDate: -1 }], [{ status: 1 }]]);

export const InputApplication = tenantModel('InputApplication', 'inputApplications', {
  number: { type: String, required: true },
  cycleId: { type: ObjectId, required: true },
  plotId: ObjectId,
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  date: { type: Date, default: Date.now },
  method: { type: String, enum: ['basal', 'top_dressing', 'spray', 'drip', 'seed_treatment', 'sowing', 'other'], default: 'other' },
  lines: stockLineDef,
  valueMinor: { type: Number, default: 0 },
  note: String,
  status: postedStatus,
  reversal: reversalDef,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ cycleId: 1, date: -1 }]]);

export const Harvest = tenantModel('Harvest', 'harvests', {
  number: { type: String, required: true },
  cycleId: { type: ObjectId, required: true },
  plotId: ObjectId,
  branchId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  date: { type: Date, default: Date.now },
  lines: [{ _id: false, productId: ObjectId, name: String, unit: String, grade: String, qtyMilli: Number, unitCostMinor: Number, valueMinor: Number }],
  qtyMilli: { type: Number, default: 0 },
  valueMinor: { type: Number, default: 0 },
  note: String,
  status: postedStatus,
  reversal: reversalDef,
  idempotencyKey: String,
  createdBy: userRef,
}, [[{ number: 1 }, { unique: true }], [{ cycleId: 1, date: -1 }], [{ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }]]);

export const CropSale = tenantModel('CropSale', 'cropSales', {
  cycleId: ObjectId,
  invoiceId: { type: ObjectId, required: true },
  invoiceNumber: String,
  date: { type: Date, default: Date.now },
  customerName: String,
  qtyMilli: Number,
  taxableMinor: Number,
  totalMinor: Number,
}, [[{ cycleId: 1, date: -1 }], [{ invoiceId: 1 }, { unique: true }]]);

export const Equipment = tenantModel('Equipment', 'equipment', {
  code: { type: String, required: true },
  name: { type: String, required: true },
  kind: { type: String, enum: ['tractor', 'power_tiller', 'sprayer', 'pump', 'harvester', 'boiler', 'polisher', 'vehicle', 'other'], default: 'other' },
  branchId: ObjectId,
  ownership: { type: String, enum: ['owned', 'hired'], default: 'owned' },
  purchaseDate: Date,
  costMinor: Number,
  status: { type: String, enum: ['in_use', 'idle', 'under_repair', 'disposed'], default: 'in_use' },
  note: String,
}, [[{ code: 1 }, { unique: true }], [{ branchId: 1 }]]);

// ------------------------------------------------------------------ pack settings

/**
 * Organisation settings for the projects, construction, agriculture, real-estate and education packs
 * (one document per tenant). Statutory rates are the organisation's own settings, not hard-coded law:
 * `PACK_SETTING_DEFAULTS` holds the starting values and must be checked against current law.
 */
export const PackSettings = tenantModel('PackSettings', 'packSettings', {
  tds194c: { _id: false, enabled: Boolean, individualRate: Number, otherRate: Number, singleThresholdMinor: Number, annualThresholdMinor: Number },
  tds194h: { _id: false, enabled: Boolean, rate: Number, annualThresholdMinor: Number },
  lateInterest: { _id: false, annualRate: Number, graceDays: Number },
  attendanceEditDays: Number,
  updatedBy: personDef,
}, [[{}, { unique: true }]]);
