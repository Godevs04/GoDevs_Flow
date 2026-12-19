/**
 * Clinic (healthcare pack) models. Same conventions as business.ts: tenant-scoped, integer paise,
 * branch-scoped where the record belongs to a branch.
 *
 * Clinical content (vitals, complaints, diagnosis, prescriptions) lives only in `ConsultationRecord`,
 * which is served by routes guarded by `healthcare.record.*` and audited on every read. Patients and
 * visits carry no clinical notes so the front desk can work without seeing them.
 * This is practice-management software, not a certified EMR.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

/** One per organisation: how consultations and clinic services are billed. Rates are set by the clinic, not assumed. */
export const ClinicSettings = tenantModel('ClinicSettings', 'clinicSettings', {
  consultationProductId: ObjectId,
  /** GST rate for the consultation fee in RATE_SCALE (0 when the clinic treats it as exempt). */
  consultationTaxRate: { type: Number, default: 0 },
  consultationSac: { type: String, default: '9993' },
  defaultSlotMinutes: { type: Number, default: 15 },
  disclaimer: String,
}, [[{}, { unique: true }]]);

export const Doctor = tenantModel('Doctor', 'doctors', {
  employeeId: { type: ObjectId, required: true },
  name: { type: String, required: true },
  userId: ObjectId,
  branchId: { type: ObjectId, required: true },
  specialty: String,
  qualification: String,
  registrationNo: String,
  consultationFeeMinor: { type: Number, default: 0 },
  followUpFeeMinor: Number,
  followUpDays: { type: Number, default: 0 },
  slotMinutes: { type: Number, default: 15 },
  /** Weekly sessions; a day may have several (morning and evening). Times are HH:mm in the clinic's time zone. */
  schedule: [{ _id: false, weekday: { type: Number, min: 0, max: 6 }, start: String, end: String }],
  colour: String,
  active: { type: Boolean, default: true },
}, [[{ employeeId: 1 }, { unique: true }], [{ branchId: 1, active: 1 }]]);

export const Patient = tenantModel('Patient', 'patients', {
  mrn: { type: String, required: true },
  customerId: { type: ObjectId, required: true },
  name: { type: String, required: true, trim: true },
  phone: String,
  gender: { type: String, enum: ['female', 'male', 'other'] },
  dob: Date,
  bloodGroup: String,
  /** Safety alert shown to everyone who handles the patient (front desk included). */
  allergies: [String],
  address: String,
  emergencyContact: String,
  branchId: ObjectId,
  lastVisitAt: Date,
  visitCount: { type: Number, default: 0 },
  createdBy: userRef,
}, [[{ mrn: 1 }, { unique: true }], [{ phone: 1 }], [{ customerId: 1 }], [{ name: 1 }]]);

export const VISIT_STATUS = ['booked', 'arrived', 'in_consultation', 'completed', 'no_show', 'cancelled'] as const;

/** An appointment or walk-in, from booking to bill. No clinical content. */
export const ClinicVisit = tenantModel('ClinicVisit', 'clinicVisits', {
  number: { type: String, required: true },
  branchId: { type: ObjectId, required: true },
  patientId: { type: ObjectId, required: true },
  patient: { _id: false, name: String, mrn: String, phone: String, allergies: [String] },
  doctorId: { type: ObjectId, required: true },
  doctorName: String,
  kind: { type: String, enum: ['appointment', 'walk_in'], required: true },
  /** Clinic-local day, YYYY-MM-DD. */
  day: { type: String, required: true },
  start: Date,
  end: Date,
  /** `${doctorId}|${start ISO}` while the slot is held; unset when it is released. Unique: no double booking. */
  slotKey: String,
  token: Number,
  status: { type: String, enum: VISIT_STATUS, default: 'booked' },
  purpose: String,
  arrivedAt: Date,
  consultStartedAt: Date,
  completedAt: Date,
  /** Billable services the doctor ordered (lab tests, procedures). Names only; the reasons stay in the record. */
  orders: [{ _id: false, productId: ObjectId, name: String, qtyMilli: { type: Number, default: 1000 } }],
  feeMinor: Number,
  invoiceId: ObjectId,
  invoiceNumber: String,
  history: [{ _id: false, status: String, at: Date, by: String }],
  createdBy: userRef,
}, [
  [{ number: 1 }, { unique: true }],
  [{ slotKey: 1 }, { unique: true, partialFilterExpression: { slotKey: { $type: 'string' } } }],
  [{ branchId: 1, day: 1, doctorId: 1 }],
  [{ patientId: 1, day: -1 }],
]);

export const ConsultationRecord = tenantModel('ConsultationRecord', 'consultationRecords', {
  visitId: { type: ObjectId, required: true },
  patientId: { type: ObjectId, required: true },
  doctorId: { type: ObjectId, required: true },
  doctorName: String,
  branchId: ObjectId,
  vitals: {
    _id: false,
    bpSystolic: Number, bpDiastolic: Number, pulse: Number, respRate: Number, spo2: Number,
    /** Tenths of a degree Celsius (e.g. 372 = 37.2 °C). */
    tempDeciC: Number,
    weightGrams: Number,
    heightCm: Number,
  },
  complaints: String,
  history: String,
  examination: String,
  diagnosis: String,
  notes: String,
  advice: String,
  followUpOn: String,
  prescription: [{ _id: false, productId: ObjectId, drug: String, dose: String, frequency: String, duration: String, instructions: String }],
  status: { type: String, enum: ['draft', 'final'], default: 'draft' },
  finalisedAt: Date,
  finalisedBy: String,
  addenda: [{ _id: false, at: Date, by: String, text: String }],
  createdBy: userRef,
  updatedByName: String,
}, [[{ visitId: 1 }, { unique: true }], [{ patientId: 1, createdAt: -1 }]]);
