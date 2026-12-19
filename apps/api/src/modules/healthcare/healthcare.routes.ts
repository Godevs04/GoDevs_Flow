/**
 * Clinics: patient registration, doctor schedules, slot booking with no double booking, the walk-in
 * token queue, consultation records (separately permissioned and audited on every read) and visit
 * billing through the shared sales service. Practice management only; not a certified EMR.
 */
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { Branch, User } from '../../models';
import { Customer, Product, SalesInvoice } from '../../models/business';
import { ClinicSettings, ClinicVisit, ConsultationRecord, Doctor, Patient } from '../../models/healthcare';
import { Employee } from '../../models/industry';
import { createSale, quoteSale } from '../sales/sales.service';

export const healthcareRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

export const NOT_EMR = 'GoDevsFlow keeps clinic records for practice management. It is not a certified electronic medical record (EMR) system.';

// ---------------------------------------------------------------- time helpers (clinic-local time)

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`);
const weekdayOf = (day: string) => new Date(`${day}T12:00:00`).getDay();
const dayParam = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : localDay(new Date()));
const ACTIVE = ['booked', 'arrived', 'in_consultation', 'completed'];

type DoctorDoc = { _id: Types.ObjectId; slotMinutes?: number | null; schedule: { weekday?: number | null; start?: string | null; end?: string | null }[] };

/** Every slot a doctor offers on a day, from their weekly schedule. */
export function slotsFor(doc: DoctorDoc, day: string) {
  const len = Math.max(5, doc.slotMinutes ?? 15);
  const out: { start: Date; end: Date }[] = [];
  for (const s of doc.schedule.filter((x) => x.weekday === weekdayOf(day) && x.start && x.end)) {
    const end = at(day, s.end!).getTime();
    for (let t = at(day, s.start!).getTime(); t + len * 60_000 <= end; t += len * 60_000) out.push({ start: new Date(t), end: new Date(t + len * 60_000) });
  }
  return out.sort((a, b) => +a.start - +b.start);
}

/** Zod applies field defaults inside `.partial()`; a PATCH must only touch the fields the client sent. */
function sent<T extends object>(input: T, body: unknown): Partial<T> {
  const keys = body && typeof body === 'object' ? Object.keys(body) : [];
  return Object.fromEntries(Object.entries(input).filter(([k]) => keys.includes(k))) as Partial<T>;
}

const slotKey = (doctorId: Types.ObjectId | string, start: Date) => `${doctorId}|${start.toISOString()}`;

// ---------------------------------------------------------------- settings & billable services

/** The single service product consultation fees are billed on; its GST rate and SAC follow the clinic settings. */
async function consultationProduct() {
  let s = await ClinicSettings.findOne({}).lean();
  if (!s) {
    await ClinicSettings.updateOne({}, { $setOnInsert: { consultationTaxRate: 0, consultationSac: '9993', defaultSlotMinutes: 15 } }, { upsert: true });
    s = (await ClinicSettings.findOne({}).lean())!;
  }
  const existing = s.consultationProductId ? await Product.findById(s.consultationProductId, { _id: 1 }).lean() : await Product.findOne({ sku: 'SRV-CONSULT' }, { _id: 1 }).lean();
  if (existing) {
    if (!s.consultationProductId) await ClinicSettings.updateOne({}, { $set: { consultationProductId: existing._id } });
    return { settings: s, productId: existing._id };
  }
  const [p] = await Product.create([{ name: 'Doctor consultation', sku: 'SRV-CONSULT', kind: 'service', unit: 'visit', taxRate: s.consultationTaxRate ?? 0, priceIncludesTax: true, trackInventory: false, tracking: 'none', hsn: s.consultationSac ?? '9993', attributes: { clinicType: 'consultation' } }]);
  await ClinicSettings.updateOne({}, { $set: { consultationProductId: p!._id } });
  return { settings: s, productId: p!._id };
}

healthcareRouter.get('/clinic/settings', requireAnyPermission(['healthcare.doctor.view', 'healthcare.appointment.view']), async (_req, res) => {
  const { settings, productId } = await consultationProduct();
  const product = await Product.findById(productId, { name: 1, taxRate: 1, hsn: 1 }).lean();
  res.json({ settings, consultationProduct: product, disclaimer: NOT_EMR });
});

healthcareRouter.put('/clinic/settings', requirePermission('healthcare.settings.configure'), async (req, res) => {
  const input = parse(z.object({
    consultationTaxRate: z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800)], { message: 'Choose a GST rate' }),
    consultationSac: z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4 to 8 digit SAC'),
    defaultSlotMinutes: z.number().int().min(5).max(120).default(15),
  }), req.body);
  const { productId, settings } = await consultationProduct();
  await ClinicSettings.updateOne({}, { $set: input });
  await Product.updateOne({ _id: productId }, { $set: { taxRate: input.consultationTaxRate, hsn: input.consultationSac } });
  await audit(req, { action: 'clinic.settings', entity: 'clinicSettings', summary: `Consultation GST ${input.consultationTaxRate / 100}% · SAC ${input.consultationSac}`, changes: { consultationTaxRate: { from: settings.consultationTaxRate, to: input.consultationTaxRate } } });
  res.json(await ClinicSettings.findOne({}).lean());
});

/** Lab tests and procedures the clinic bills: service products other than the consultation fee. */
healthcareRouter.get('/clinic/services', requireAnyPermission(['healthcare.appointment.view', 'healthcare.record.view']), async (_req, res) => {
  const { productId } = await consultationProduct();
  const items = await Product.find({ kind: 'service', status: 'active', _id: { $ne: productId } }, { name: 1, sku: 1, salePriceMinor: 1, taxRate: 1, hsn: 1, attributes: 1 }).sort({ name: 1 }).limit(500).lean();
  res.json({ items });
});

healthcareRouter.post('/clinic/services', requirePermission('healthcare.settings.configure'), async (req, res) => {
  const input = parse(z.object({
    name: z.string().trim().min(2).max(120), priceMinor: minor, taxRate: z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800)]).default(0),
    sac: z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4 to 8 digit SAC').default('9993'), type: z.enum(['lab', 'procedure', 'other']).default('lab'),
  }), req.body);
  const sku = `CLN-${input.type.slice(0, 3).toUpperCase()}-${String((await Product.countDocuments({ sku: /^CLN-/ })) + 1).padStart(4, '0')}`;
  const [p] = await Product.create([{ name: input.name, sku, kind: 'service', unit: 'test', taxRate: input.taxRate, priceIncludesTax: true, salePriceMinor: input.priceMinor, trackInventory: false, tracking: 'none', hsn: input.sac, attributes: { clinicType: input.type } }]);
  await audit(req, { action: 'clinic.service.created', entity: 'product', entityId: p!._id, summary: `${input.name} added to the clinic service list` });
  res.status(201).json(p);
});

// ---------------------------------------------------------------- doctors

const scheduleSchema = z.array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(HHMM, 'Use HH:mm'), end: z.string().regex(HHMM, 'Use HH:mm') }).refine((s) => s.start < s.end, 'Session must end after it starts')).max(28);
const doctorSchema = z.object({
  employeeId: objectId, branchId: objectId, userId: objectId.optional(), specialty: optStr(80), qualification: optStr(120), registrationNo: optStr(40),
  consultationFeeMinor: minor, followUpFeeMinor: minor.optional(), followUpDays: z.number().int().min(0).max(60).default(0),
  slotMinutes: z.number().int().min(5).max(120).default(15), schedule: scheduleSchema.default([]), colour: optStr(20), active: z.boolean().default(true),
});

function overlapping(schedule: z.infer<typeof scheduleSchema>) {
  for (const a of schedule) for (const b of schedule) if (a !== b && a.weekday === b.weekday && a.start < b.end && b.start < a.end) return true;
  return false;
}

healthcareRouter.get('/clinic/doctors', requireAnyPermission(['healthcare.doctor.view', 'healthcare.appointment.view', 'healthcare.record.view']), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchScope(req) };
  if (req.query.all !== 'true') filter.active = true;
  res.json({ items: await Doctor.find(filter).sort({ name: 1 }).lean() });
});

healthcareRouter.post('/clinic/doctors', requirePermission('healthcare.doctor.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(doctorSchema, req.body);
  if (overlapping(input.schedule)) throw new AppError('VALIDATION_FAILED', 'Two sessions on the same day overlap', { fields: { schedule: 'Overlapping sessions' } });
  const emp = await Employee.findById(input.employeeId, { name: 1, status: 1 }).lean();
  if (!emp || emp.status === 'exited') throw notFound('Employee');
  if (input.userId && !(await User.exists({ _id: input.userId }))) throw notFound('User');
  try {
    const [d] = await Doctor.create([{ ...input, name: emp.name }]);
    await audit(req, { action: 'clinic.doctor.created', entity: 'doctor', entityId: d!._id, summary: `${emp.name} set up as a doctor, fee ₹${input.consultationFeeMinor / 100}` });
    res.status(201).json(d);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${emp.name} is already set up as a doctor`);
    throw e;
  }
});

healthcareRouter.patch('/clinic/doctors/:id', requirePermission('healthcare.doctor.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Doctor');
  const input = sent(parse(doctorSchema.omit({ employeeId: true }).partial(), req.body), req.body);
  if (input.schedule && overlapping(input.schedule)) throw new AppError('VALIDATION_FAILED', 'Two sessions on the same day overlap', { fields: { schedule: 'Overlapping sessions' } });
  const before = await Doctor.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!before) throw notFound('Doctor');
  const d = await Doctor.findOneAndUpdate({ _id: id }, { $set: input }, { returnDocument: 'after' }).lean();
  await audit(req, { action: 'clinic.doctor.updated', entity: 'doctor', entityId: id, summary: `${before.name}: ${Object.keys(input).join(', ')} updated` });
  res.json(d);
});

// ---------------------------------------------------------------- patients

// MRNs never restart: the sequence is pinned to one fixed financial-year bucket.
const MRN_EPOCH = new Date('2000-06-01T00:00:00Z');

const patientSchema = z.object({
  name: z.string().trim().min(2, 'Enter the patient name').max(120), phone: z.string().trim().regex(/^[0-9+\- ]{8,16}$/, 'Enter a valid phone').optional(),
  gender: z.enum(['female', 'male', 'other']).optional(), dob: z.string().regex(DAY, 'Use YYYY-MM-DD').optional(), bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional(),
  allergies: z.array(z.string().trim().min(2).max(80)).max(20).default([]), address: optStr(300), emergencyContact: optStr(120), branchId: objectId.optional(), customerId: objectId.optional(),
});

healthcareRouter.get('/clinic/patients', requirePermission('healthcare.patient.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter = search(req, ['name', 'mrn', 'phone']);
  const [items, total] = await Promise.all([Patient.find(filter).sort({ lastVisitAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(), Patient.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

healthcareRouter.post('/clinic/patients', requirePermission('healthcare.patient.create'), async (req, res) => {
  const input = parse(patientSchema, req.body);
  const out = await inTransaction(async (session) => {
    // Billing goes to a CRM customer: the given one, the one with this phone, or a new one.
    const found = input.customerId ? await Customer.findById(input.customerId, { _id: 1 }, { session }).lean() : input.phone ? await Customer.findOne({ phone: input.phone }, { _id: 1 }, { session }).lean() : null;
    if (input.customerId && !found) throw notFound('Customer');
    let customerId = found?._id;
    if (!customerId) {
      const [c] = await Customer.create([{ name: input.name, phone: input.phone, group: 'Patients' }], { session });
      customerId = c!._id;
    }
    const n = await nextNumber(session, 'MRN', { date: MRN_EPOCH, plain: true });
    const [pt] = await Patient.create([{ ...input, dob: input.dob ? new Date(`${input.dob}T00:00:00`) : undefined, mrn: `MRN-${n.padStart(6, '0')}`, customerId, createdBy: req.auth!.userId }], { session });
    return pt!;
  });
  await audit(req, { action: 'patient.registered', entity: 'patient', entityId: out._id, summary: `Patient ${out.mrn} registered` });
  res.status(201).json(out);
});

healthcareRouter.get('/clinic/patients/:id', requirePermission('healthcare.patient.view'), async (req, res) => {
  const pt = await Patient.findById(idParam(req, 'id', 'Patient')).lean();
  if (!pt) throw notFound('Patient');
  const [visits, customer] = await Promise.all([
    ClinicVisit.find({ patientId: pt._id, ...branchScope(req) }, { number: 1, day: 1, start: 1, doctorName: 1, kind: 1, status: 1, token: 1, purpose: 1, invoiceId: 1, invoiceNumber: 1, feeMinor: 1, orders: 1 }).sort({ day: -1, start: -1 }).limit(100).lean(),
    Customer.findById(pt.customerId, { name: 1, phone: 1, balanceMinor: 1 }).lean(),
  ]);
  const invoices = await SalesInvoice.find({ _id: { $in: visits.map((v) => v.invoiceId).filter(Boolean) } }, { number: 1, totalMinor: 1, balanceMinor: 1, status: 1 }).lean();
  res.json({ patient: pt, customer, visits, invoices });
});

healthcareRouter.patch('/clinic/patients/:id', requirePermission('healthcare.patient.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Patient');
  const input = sent(parse(patientSchema.omit({ customerId: true }).partial(), req.body), req.body);
  const pt = await Patient.findOneAndUpdate({ _id: id }, { $set: { ...input, ...(input.dob ? { dob: new Date(`${input.dob}T00:00:00`) } : {}) } }, { returnDocument: 'after' }).lean();
  if (!pt) throw notFound('Patient');
  await audit(req, { action: 'patient.updated', entity: 'patient', entityId: id, summary: `${pt.mrn}: ${Object.keys(input).join(', ')} updated` });
  res.json(pt);
});

// ---------------------------------------------------------------- the day: slots, booking, walk-ins

/** Reception calendar: doctors at the branch, their slots for the day and every visit. */
healthcareRouter.get('/clinic/day', requirePermission('healthcare.appointment.view'), async (req, res) => {
  const day = dayParam(req.query.day);
  const [doctors, visits] = await Promise.all([
    Doctor.find({ ...branchScope(req), active: true }).sort({ name: 1 }).lean(),
    ClinicVisit.find({ ...branchScope(req), day }).sort({ start: 1, token: 1 }).lean(),
  ]);
  const lanes = doctors.map((d) => {
    const mine = visits.filter((v) => String(v.doctorId) === String(d._id));
    const held = new Map(mine.filter((v) => v.slotKey).map((v) => [+v.start!, v]));
    return {
      doctor: d,
      sessions: d.schedule.filter((s) => s.weekday === weekdayOf(day)),
      slots: slotsFor(d, day).map((s) => ({ start: s.start, end: s.end, visitId: held.get(+s.start)?._id ?? null })),
    };
  });
  res.json({ day, lanes, visits });
});

healthcareRouter.post('/clinic/appointments', requirePermission('healthcare.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, patientId: objectId, doctorId: objectId, start: z.string().min(10), purpose: optStr(160) }), req.body);
  const start = new Date(input.start);
  if (isNaN(+start)) throw new AppError('VALIDATION_FAILED', 'Choose a valid slot', { fields: { start: 'Invalid' } });
  const [doctor, pt, branch] = await Promise.all([Doctor.findOne({ _id: input.doctorId, branchId: input.branchId, active: true }).lean(), Patient.findById(input.patientId).lean(), Branch.findById(input.branchId, { code: 1 }).lean()]);
  if (!doctor) throw notFound('Doctor at this branch');
  if (!pt) throw notFound('Patient');
  const day = localDay(start);
  const slot = slotsFor(doctor, day).find((s) => +s.start === +start);
  if (!slot) throw new AppError('VALIDATION_FAILED', `${doctor.name} does not have a slot at that time`, { fields: { start: 'Not a slot in the doctor’s schedule' } });
  if (+slot.end < Date.now()) throw new AppError('VALIDATION_FAILED', 'That slot is in the past', { fields: { start: 'In the past' } });
  try {
    const v = await inTransaction(async (session) => {
      const ctx = await ctxFrom(req, session);
      const number = await nextNumber(session, 'OPD', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
      const [x] = await ClinicVisit.create([{
        number, branchId: input.branchId, patientId: pt._id, patient: { name: pt.name, mrn: pt.mrn, phone: pt.phone, allergies: pt.allergies }, doctorId: doctor._id, doctorName: doctor.name,
        kind: 'appointment', day, start: slot.start, end: slot.end, slotKey: slotKey(doctor._id, slot.start), status: 'booked', purpose: input.purpose,
        history: [{ status: 'booked', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId,
      }], { session });
      return x!;
    });
    await audit(req, { action: 'clinic.appointment.booked', entity: 'clinicVisit', entityId: v._id, summary: `${v.number}: ${pt.mrn} with ${doctor.name} at ${slot.start.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` });
    res.status(201).json(v);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `That slot with ${doctor.name} was just taken. Choose another.`);
    throw e;
  }
});

async function nextToken(session: Parameters<typeof nextNumber>[0], doctorId: Types.ObjectId, day: string) {
  return Number(await nextNumber(session, 'TOKEN', { scope: `${doctorId}-${day}`, plain: true }));
}

healthcareRouter.post('/clinic/walk-ins', requirePermission('healthcare.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, patientId: objectId, doctorId: objectId, purpose: optStr(160) }), req.body);
  const [doctor, pt, branch] = await Promise.all([Doctor.findOne({ _id: input.doctorId, branchId: input.branchId, active: true }).lean(), Patient.findById(input.patientId).lean(), Branch.findById(input.branchId, { code: 1 }).lean()]);
  if (!doctor) throw notFound('Doctor at this branch');
  if (!pt) throw notFound('Patient');
  const now = new Date();
  const day = localDay(now);
  const open = await ClinicVisit.findOne({ patientId: pt._id, doctorId: doctor._id, day, status: { $in: ['arrived', 'in_consultation'] } }, { token: 1 }).lean();
  if (open) throw new AppError('CONFLICT', `${pt.name} is already in ${doctor.name}'s queue (token ${open.token})`);
  const v = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'OPD', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const token = await nextToken(session, doctor._id, day);
    const [x] = await ClinicVisit.create([{
      number, branchId: input.branchId, patientId: pt._id, patient: { name: pt.name, mrn: pt.mrn, phone: pt.phone, allergies: pt.allergies }, doctorId: doctor._id, doctorName: doctor.name,
      kind: 'walk_in', day, token, status: 'arrived', arrivedAt: now, purpose: input.purpose, history: [{ status: 'arrived', at: now, by: req.auth!.userName }], createdBy: req.auth!.userId,
    }], { session });
    return x!;
  });
  await audit(req, { action: 'clinic.walk_in', entity: 'clinicVisit', entityId: v._id, summary: `Token ${v.token} for ${pt.mrn} with ${doctor.name}` });
  res.status(201).json(v);
});

healthcareRouter.get('/clinic/visits', requirePermission('healthcare.appointment.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchScope(req), day: dayParam(req.query.day) };
  if (typeof req.query.doctorId === 'string' && Types.ObjectId.isValid(req.query.doctorId)) filter.doctorId = new Types.ObjectId(req.query.doctorId);
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await ClinicVisit.find(filter).sort({ token: 1, start: 1 }).lean();
  res.json({ items });
});

healthcareRouter.get('/clinic/visits/:id', requirePermission('healthcare.appointment.view'), async (req, res) => {
  const v = await ClinicVisit.findOne({ _id: idParam(req, 'id', 'Visit'), ...branchScope(req) }).lean();
  if (!v) throw notFound('Visit');
  res.json(v);
});

// Front-desk transitions. Consultation start and completion happen from the clinical record.
const DESK_FLOW: Record<string, string[]> = { booked: ['arrived', 'no_show', 'cancelled'], arrived: ['cancelled'], in_consultation: [], completed: [], no_show: [], cancelled: [] };

healthcareRouter.post('/clinic/visits/:id/status', requirePermission('healthcare.appointment.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const { status } = parse(z.object({ status: z.enum(['arrived', 'no_show', 'cancelled']) }), req.body);
  const v = await ClinicVisit.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!v) throw notFound('Visit');
  if (!DESK_FLOW[v.status]?.includes(status)) throw new AppError('INVALID_STATE', `A visit that is ${v.status.replace('_', ' ')} cannot be marked ${status.replace('_', ' ')}`);
  if (status === 'cancelled' && v.invoiceId) throw new AppError('INVALID_STATE', 'This visit is billed. Issue a return on the invoice first.');
  const now = new Date();
  const out = await inTransaction(async (session) => {
    const set: Record<string, unknown> = { status };
    const unset: Record<string, 1> = {};
    if (status === 'arrived') {
      set.arrivedAt = now;
      set.token = v.token ?? (await nextToken(session, v.doctorId as Types.ObjectId, v.day));
    } else unset.slotKey = 1; // the slot is free again
    const r = await ClinicVisit.findOneAndUpdate({ _id: id, status: v.status }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), $push: { history: { status, at: now, by: req.auth!.userName } } }, { returnDocument: 'after', session }).lean();
    if (!r) throw new AppError('CONFLICT', 'This visit changed; reload');
    return r;
  });
  await audit(req, { action: `clinic.visit.${status}`, entity: 'clinicVisit', entityId: id, summary: `${v.number} ${status.replace('_', ' ')}${out.token && status === 'arrived' ? ` · token ${out.token}` : ''}` });
  res.json(out);
});

// ---------------------------------------------------------------- clinical record (sensitive)

async function auditRecordView(req: Request, rec: { _id: unknown; patientId: unknown }, mrn?: string, what = 'consultation record') {
  await audit(req, { action: 'clinical_record.viewed', entity: 'consultationRecord', entityId: String(rec._id), summary: `${req.auth!.userName} opened the ${what} of ${mrn ?? 'a patient'}` });
}

/** Starts the consultation: the patient leaves the queue and a draft record is opened. */
healthcareRouter.post('/clinic/visits/:id/consult', requirePermission('healthcare.record.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const v = await ClinicVisit.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!v) throw notFound('Visit');
  if (v.status !== 'arrived' && v.status !== 'in_consultation') throw new AppError('INVALID_STATE', v.status === 'booked' ? 'Mark the patient arrived first' : `This visit is ${v.status.replace('_', ' ')}`);
  const now = new Date();
  await inTransaction(async (session) => {
    if (v.status === 'arrived') {
      const r = await ClinicVisit.updateOne({ _id: id, status: 'arrived' }, { $set: { status: 'in_consultation', consultStartedAt: now }, $push: { history: { status: 'in_consultation', at: now, by: req.auth!.userName } } }, { session });
      if (!r.modifiedCount) throw new AppError('CONFLICT', 'This visit changed; reload');
    }
    await ConsultationRecord.updateOne({ visitId: id }, { $setOnInsert: { visitId: id, patientId: v.patientId, doctorId: v.doctorId, doctorName: v.doctorName, branchId: v.branchId, status: 'draft', createdBy: req.auth!.userId } }, { upsert: true, session });
  });
  const rec = await ConsultationRecord.findOne({ visitId: id }).lean();
  await auditRecordView(req, rec!, v.patient?.mrn ?? undefined);
  res.json({ visit: await ClinicVisit.findById(id).lean(), record: rec });
});

healthcareRouter.get('/clinic/visits/:id/record', requirePermission('healthcare.record.view'), async (req, res) => {
  const v = await ClinicVisit.findOne({ _id: idParam(req, 'id', 'Visit'), ...branchScope(req) }).lean();
  if (!v) throw notFound('Visit');
  const rec = await ConsultationRecord.findOne({ visitId: v._id }).lean();
  if (rec) await auditRecordView(req, rec, v.patient?.mrn ?? undefined);
  res.json({ visit: v, record: rec, disclaimer: NOT_EMR });
});

const n = (min: number, max: number) => z.number().int().min(min).max(max).optional().nullable();
const recordSchema = z.object({
  vitals: z.object({ bpSystolic: n(40, 300), bpDiastolic: n(20, 200), pulse: n(20, 250), respRate: n(4, 80), spo2: n(50, 100), tempDeciC: n(300, 450), weightGrams: n(300, 400_000), heightCm: n(30, 250) }).partial().default({}),
  complaints: optStr(2000), history: optStr(2000), examination: optStr(2000), diagnosis: optStr(1000), notes: optStr(4000), advice: optStr(2000),
  followUpOn: z.string().regex(DAY).optional().nullable(),
  prescription: z.array(z.object({ productId: objectId.optional().nullable(), drug: z.string().trim().min(2, 'Enter the medicine').max(160), dose: optStr(60), frequency: optStr(60), duration: optStr(60), instructions: optStr(200) })).max(40).default([]),
  orders: z.array(z.object({ productId: objectId, qtyMilli: qtyMilli.default(1000) })).max(30).default([]),
  finalise: z.boolean().default(false),
});

healthcareRouter.put('/clinic/visits/:id/record', requirePermission('healthcare.record.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const input = parse(recordSchema, req.body);
  const v = await ClinicVisit.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!v) throw notFound('Visit');
  if (v.status !== 'in_consultation') throw new AppError('INVALID_STATE', v.status === 'completed' ? 'This consultation is closed. Add an addendum instead.' : 'Start the consultation first');
  const services = await Product.find({ _id: { $in: input.orders.map((o) => o.productId) }, kind: 'service' }, { name: 1 }).lean();
  if (services.length !== new Set(input.orders.map((o) => o.productId)).size) throw new AppError('VALIDATION_FAILED', 'Orders must be clinic services', { fields: { orders: 'Unknown service' } });
  const drugs = input.prescription.filter((p) => p.productId).map((p) => p.productId!);
  if (drugs.length && (await Product.countDocuments({ _id: { $in: drugs } })) !== new Set(drugs).size) throw new AppError('VALIDATION_FAILED', 'A prescribed item is not in the catalogue', { fields: { prescription: 'Unknown item' } });
  const byId = new Map(services.map((s) => [String(s._id), s.name]));
  const now = new Date();
  const { finalise, orders, ...clinical } = input;
  await inTransaction(async (session) => {
    const r = await ConsultationRecord.updateOne({ visitId: id, status: 'draft' }, { $set: { ...clinical, updatedByName: req.auth!.userName, ...(finalise ? { status: 'final', finalisedAt: now, finalisedBy: req.auth!.userName } : {}) } }, { session });
    if (!r.matchedCount) throw new AppError('INVALID_STATE', 'This record is final. Add an addendum instead.');
    await ClinicVisit.updateOne({ _id: id }, {
      $set: { orders: orders.map((o) => ({ productId: new Types.ObjectId(o.productId), name: byId.get(o.productId), qtyMilli: o.qtyMilli })), ...(finalise ? { status: 'completed', completedAt: now } : {}) },
      ...(finalise ? { $push: { history: { status: 'completed', at: now, by: req.auth!.userName } } } : {}),
    }, { session });
    if (finalise) await Patient.updateOne({ _id: v.patientId }, { $set: { lastVisitAt: now }, $inc: { visitCount: 1 } }, { session });
  });
  await audit(req, { action: finalise ? 'clinical_record.finalised' : 'clinical_record.saved', entity: 'consultationRecord', entityId: id, summary: `${v.number} (${v.patient?.mrn}) record ${finalise ? 'finalised' : 'saved'}` });
  res.json({ visit: await ClinicVisit.findById(id).lean(), record: await ConsultationRecord.findOne({ visitId: id }).lean() });
});

healthcareRouter.post('/clinic/visits/:id/record/addenda', requirePermission('healthcare.record.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const { text } = parse(z.object({ text: z.string().trim().min(3).max(2000) }), req.body);
  const v = await ClinicVisit.findOne({ _id: id, ...branchScope(req) }, { number: 1 }).lean();
  if (!v) throw notFound('Visit');
  const rec = await ConsultationRecord.findOneAndUpdate({ visitId: id, status: 'final' }, { $push: { addenda: { at: new Date(), by: req.auth!.userName, text } } }, { returnDocument: 'after' }).lean();
  if (!rec) throw new AppError('INVALID_STATE', 'Addenda are for finalised records; edit the draft instead');
  await audit(req, { action: 'clinical_record.addendum', entity: 'consultationRecord', entityId: rec._id, summary: `Addendum on ${v.number}` });
  res.status(201).json(rec);
});

/** The patient's clinical history across visits. Every call is audited. */
healthcareRouter.get('/clinic/patients/:id/records', requirePermission('healthcare.record.view'), async (req, res) => {
  const pt = await Patient.findById(idParam(req, 'id', 'Patient'), { mrn: 1 }).lean();
  if (!pt) throw notFound('Patient');
  const items = await ConsultationRecord.find({ patientId: pt._id, ...branchScope(req) }).sort({ createdAt: -1 }).limit(50).lean();
  const visits = new Map((await ClinicVisit.find({ _id: { $in: items.map((r) => r.visitId) } }, { number: 1, day: 1 }).lean()).map((v) => [String(v._id), v]));
  await audit(req, { action: 'clinical_record.viewed', entity: 'patient', entityId: pt._id, summary: `${req.auth!.userName} opened the clinical history of ${pt.mrn} (${items.length} records)` });
  res.json({ items: items.map((r) => ({ ...r, visit: visits.get(String(r.visitId)) })), disclaimer: NOT_EMR });
});

// ---------------------------------------------------------------- billing

async function feeFor(v: { patientId: Types.ObjectId; doctorId: Types.ObjectId; day: string; _id: Types.ObjectId }, doctor: { consultationFeeMinor?: number | null; followUpFeeMinor?: number | null; followUpDays?: number | null }) {
  const fee = doctor.consultationFeeMinor ?? 0;
  if (!doctor.followUpDays || doctor.followUpFeeMinor == null) return { feeMinor: fee, followUp: false };
  const since = new Date(`${v.day}T00:00:00`);
  since.setDate(since.getDate() - doctor.followUpDays);
  const prior = await ClinicVisit.exists({ _id: { $ne: v._id }, patientId: v.patientId, doctorId: v.doctorId, status: 'completed', invoiceId: { $exists: true }, day: { $gte: localDay(since), $lte: v.day } });
  return prior ? { feeMinor: doctor.followUpFeeMinor, followUp: true } : { feeMinor: fee, followUp: false };
}

/**
 * One GST invoice for the visit: the consultation fee plus the services ordered (and any added at the desk).
 * `preview: true` prices it without writing anything. A visit can be billed once (again only if that invoice was voided).
 */
healthcareRouter.post('/clinic/visits/:id/bill', requirePermission('pos.sale.create'), requirePermission('healthcare.appointment.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const input = parse(z.object({
    payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]),
    extra: z.array(z.object({ productId: objectId, qtyMilli: qtyMilli.default(1000) })).max(30).default([]),
    waiveFee: z.boolean().default(false), billDiscountMinor: minor.optional(), preview: z.boolean().optional(), tenderedMinor: minor.optional(),
  }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (key && !input.preview) {
    const done = await SalesInvoice.findOne({ idempotencyKey: key }).lean();
    if (done) { res.status(201).json(done); return; } // a retry of a bill that went through
  }
  const v = await ClinicVisit.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!v) throw notFound('Visit');
  if (['booked', 'no_show', 'cancelled'].includes(v.status)) throw new AppError('INVALID_STATE', v.status === 'booked' ? 'Mark the patient arrived before billing' : 'This visit did not take place');
  if (v.invoiceId) {
    const prev = await SalesInvoice.findById(v.invoiceId, { status: 1, number: 1 }).lean();
    if (prev && prev.status !== 'void') throw new AppError('INVALID_STATE', `Already billed on ${prev.number}`);
  }
  const doctor = await Doctor.findById(v.doctorId).lean();
  if (!doctor) throw notFound('Doctor');
  const pt = await Patient.findById(v.patientId, { customerId: 1, mrn: 1, name: 1 }).lean();
  const { productId } = await consultationProduct();
  const { feeMinor, followUp } = await feeFor(v as unknown as Parameters<typeof feeFor>[0], doctor);
  const extra = input.extra.filter((e) => !v.orders.some((o) => String(o.productId) === e.productId));
  const svc = await Product.find({ _id: { $in: extra.map((e) => e.productId) }, kind: 'service' }, { _id: 1 }).lean();
  if (svc.length !== new Set(extra.map((e) => e.productId)).size) throw new AppError('VALIDATION_FAILED', 'Only clinic services can be added to a visit bill', { fields: { extra: 'Not a service' } });
  const staffId = String(doctor.employeeId);
  const lines = [
    ...(input.waiveFee || feeMinor === 0 ? [] : [{ productId: String(productId), qtyMilli: 1000, unitPriceMinor: feeMinor, name: `${followUp ? 'Follow-up consultation' : 'Consultation'} — ${doctor.name}`, staffId }]),
    ...v.orders.map((o) => ({ productId: String(o.productId), qtyMilli: o.qtyMilli ?? 1000, staffId })),
    ...extra.map((e) => ({ productId: e.productId, qtyMilli: e.qtyMilli, staffId })),
  ];
  if (!lines.length) throw new AppError('VALIDATION_FAILED', 'Nothing to bill on this visit');
  const base = { branchId: String(v.branchId), customerId: pt?.customerId ? String(pt.customerId) : undefined, lines, billDiscountMinor: input.billDiscountMinor };
  if (input.preview) {
    res.json({ ...(await quoteSale(await ctxFrom(req), base)), feeMinor, followUp, lines: lines.map((l) => ({ productId: l.productId, name: 'name' in l ? l.name : undefined, qtyMilli: l.qtyMilli })) });
    return;
  }
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const sale = await createSale(ctx, { ...base, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: `${v.number} · ${pt?.mrn ?? ''} · ${doctor.name}`, idempotencyKey: key, source: { kind: 'clinic_visit', id: v._id, number: v.number }, trustedPrices: true });
    const r = await ClinicVisit.updateOne({ _id: id, $or: [{ invoiceId: { $exists: false } }, { invoiceId: v.invoiceId ?? null }, { invoiceId: sale._id }] }, { $set: { invoiceId: sale._id, invoiceNumber: sale.number, feeMinor: input.waiveFee ? 0 : feeMinor } }, { session });
    if (!r.matchedCount) throw new AppError('CONFLICT', 'This visit was billed by someone else; reload');
    return sale;
  });
  await audit(req, { action: 'clinic.visit.billed', entity: 'clinicVisit', entityId: id, summary: `${v.number} billed on ${inv.number}` });
  res.status(201).json(inv);
});

// ---------------------------------------------------------------- reports

healthcareRouter.get('/clinic/reports', requirePermission('healthcare.report.view'), async (req, res) => {
  const now = new Date();
  const from = typeof req.query.from === 'string' && DAY.test(req.query.from) ? req.query.from : localDay(new Date(now.getFullYear(), now.getMonth(), 1));
  const to = typeof req.query.to === 'string' && DAY.test(req.query.to) ? req.query.to : localDay(now);
  const scope = branchScope(req);
  const [byDoctor, revenue, services, doctors] = await Promise.all([
    ClinicVisit.aggregate([{ $match: { ...scope, day: { $gte: from, $lte: to } } }, { $group: { _id: { doctorId: '$doctorId', status: '$status', kind: '$kind' }, n: { $sum: 1 } } }]),
    SalesInvoice.aggregate([
      { $match: { ...scope, kind: 'invoice', status: { $ne: 'void' }, 'source.kind': 'clinic_visit', date: { $gte: new Date(`${from}T00:00:00`), $lte: new Date(`${to}T23:59:59.999`) } } },
      { $unwind: '$lines' }, { $group: { _id: '$lines.staffId', taxable: { $sum: '$lines.taxableMinor' }, total: { $sum: '$lines.totalMinor' }, invoices: { $addToSet: '$_id' } } },
    ]),
    SalesInvoice.aggregate([
      { $match: { ...scope, kind: 'invoice', status: { $ne: 'void' }, 'source.kind': 'clinic_visit', date: { $gte: new Date(`${from}T00:00:00`), $lte: new Date(`${to}T23:59:59.999`) } } },
      { $unwind: '$lines' }, { $group: { _id: '$lines.productId', name: { $first: '$lines.name' }, count: { $sum: { $divide: ['$lines.qtyMilli', 1000] } }, taxable: { $sum: '$lines.taxableMinor' }, total: { $sum: '$lines.totalMinor' } } }, { $sort: { total: -1 } },
    ]),
    Doctor.find({ ...scope }, { name: 1, employeeId: 1, specialty: 1 }).lean(),
  ]);
  const { productId } = await consultationProduct();
  const rows = doctors.map((d) => {
    const mine = byDoctor.filter((r) => String(r._id.doctorId) === String(d._id));
    const count = (pred: (r: (typeof mine)[number]) => boolean) => mine.filter(pred).reduce((a, r) => a + r.n, 0);
    const rev = revenue.find((r) => String(r._id) === String(d.employeeId));
    return {
      doctorId: d._id, name: d.name, specialty: d.specialty,
      visits: count(() => true), appointments: count((r) => r._id.kind === 'appointment'), walkIns: count((r) => r._id.kind === 'walk_in'),
      completed: count((r) => r._id.status === 'completed'), noShow: count((r) => r._id.status === 'no_show'), cancelled: count((r) => r._id.status === 'cancelled'),
      invoices: rev?.invoices.length ?? 0, taxableMinor: rev?.taxable ?? 0, revenueMinor: rev?.total ?? 0,
    };
  });
  res.json({
    from, to, doctors: rows,
    // Consultation lines carry the doctor's name in the line, so group them as one "Consultation" row.
    services: Object.values(services.reduce<Record<string, { productId: unknown; name: string; count: number; taxableMinor: number; revenueMinor: number }>>((acc, s) => {
      const k = String(s._id);
      const name = k === String(productId) ? 'Consultation fees' : s.name;
      acc[k] ??= { productId: s._id, name, count: 0, taxableMinor: 0, revenueMinor: 0 };
      acc[k].count += s.count; acc[k].taxableMinor += s.taxable; acc[k].revenueMinor += s.total;
      return acc;
    }, {})).sort((a, b) => b.revenueMinor - a.revenueMinor),
  });
});

