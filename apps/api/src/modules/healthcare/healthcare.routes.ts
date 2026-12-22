/**
 * Clinics: patient registration, doctor schedules, slot booking with no double booking, the walk-in
 * token queue, consultation records (separately permissioned and audited on every read) and visit
 * billing through the shared sales service. Practice management only; not a certified EMR.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, inTransaction } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, page, search, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { productOut } from '../catalog/product-view';
import { createSale, quoteSale } from '../sales/sales.service';
import { INVOICE_INCLUDE, invoiceOut } from '../sales/views';
import { dayDate, dayStr, DOCTOR_INCLUDE, doctorOut, RECORD_INCLUDE, recordOut, VISIT_INCLUDE, visitOut } from './views';

export const healthcareRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const orgId = () => currentTenant()!.organizationId;

export const NOT_EMR = 'GoDevsFlow keeps clinic records for practice management. It is not a certified electronic medical record (EMR) system.';

// ---------------------------------------------------------------- time helpers (clinic-local time)

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`);
const weekdayOf = (day: string) => new Date(`${day}T12:00:00`).getDay();
const dayParam = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : localDay(new Date()));

type DoctorSlots = { slotMinutes?: number | null; schedule: { weekday?: number | null; start?: string | null; end?: string | null }[] };

/** Every slot a doctor offers on a day, from their weekly schedule. */
export function slotsFor(doc: DoctorSlots, day: string) {
  const len = Math.max(5, doc.slotMinutes ?? 15);
  const out: { start: Date; end: Date }[] = [];
  for (const s of doc.schedule.filter((x) => x.weekday === weekdayOf(day) && x.start && x.end)) {
    const end = at(day, s.end!).getTime();
    for (let t = at(day, s.start!).getTime(); t + len * 60_000 <= end; t += len * 60_000) out.push({ start: new Date(t), end: new Date(t + len * 60_000) });
  }
  return out.sort((a, b) => +a.start - +b.start);
}

const slotKey = (doctorId: string, start: Date) => `${doctorId}|${start.toISOString()}`;
const timeOf = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

// ---------------------------------------------------------------- settings & billable services

const CONSULT_SKU = 'SRV-CONSULT';

/** The single service product consultation fees are billed on; its GST rate and SAC follow the clinic settings. */
async function consultationProduct() {
  const s = await db().clinicSettings.upsert({ where: { organizationId: orgId() }, create: {}, update: {} });
  const existing = s.consultationProductId
    ? await db().product.findUnique({ where: { id: s.consultationProductId }, select: { id: true } })
    : await db().product.findFirst({ where: { sku: CONSULT_SKU }, select: { id: true } });
  let productId = existing?.id;
  if (!productId) {
    try {
      productId = (await db().product.create({
        data: { name: 'Doctor consultation', sku: CONSULT_SKU, kind: 'service', unit: 'visit', taxRate: s.consultationTaxRate, priceIncludesTax: true, trackInventory: false, tracking: 'none', hsn: s.consultationSac, attributes: { clinicType: 'consultation' } },
        select: { id: true },
      })).id;
    } catch (e) {
      // Two first requests at once: the other one created it.
      if (!isDuplicateKey(e)) throw e;
      productId = (await db().product.findFirst({ where: { sku: CONSULT_SKU }, select: { id: true } }))!.id;
    }
  }
  if (s.consultationProductId !== productId) await db().clinicSettings.update({ where: { id: s.id }, data: { consultationProductId: productId } });
  return { settings: { ...s, consultationProductId: productId }, productId };
}

healthcareRouter.get('/clinic/settings', requireAnyPermission(['healthcare.doctor.view', 'healthcare.appointment.view']), async (_req, res) => {
  const { settings, productId } = await consultationProduct();
  const product = await db().product.findUnique({ where: { id: productId }, select: { id: true, name: true, taxRate: true, hsn: true } });
  res.json({ settings, consultationProduct: product, disclaimer: NOT_EMR });
});

const GST = z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800)], { message: 'Choose a GST rate' });
const SAC = z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4 to 8 digit SAC');

healthcareRouter.put('/clinic/settings', requirePermission('healthcare.settings.configure'), async (req, res) => {
  const input = parse(z.object({ consultationTaxRate: GST, consultationSac: SAC, defaultSlotMinutes: z.number().int().min(5).max(120).default(15) }), req.body);
  const { productId, settings } = await consultationProduct();
  const out = await inTransaction(async (tx) => {
    const s = await tx.clinicSettings.update({ where: { id: settings.id }, data: input });
    await tx.product.update({ where: { id: productId }, data: { taxRate: input.consultationTaxRate, hsn: input.consultationSac } });
    return s;
  });
  await audit(req, { action: 'clinic.settings', entity: 'clinicSettings', summary: `Consultation GST ${input.consultationTaxRate / 100}% · SAC ${input.consultationSac}`, changes: { consultationTaxRate: { from: settings.consultationTaxRate, to: input.consultationTaxRate } } });
  res.json(out);
});

/** Lab tests and procedures the clinic bills: service products other than the consultation fee. */
healthcareRouter.get('/clinic/services', requireAnyPermission(['healthcare.appointment.view', 'healthcare.record.view']), async (_req, res) => {
  const { productId } = await consultationProduct();
  const items = await db().product.findMany({
    where: { kind: 'service', status: 'active', id: { not: productId } },
    select: { id: true, name: true, sku: true, salePriceMinor: true, taxRate: true, hsn: true, attributes: true },
    orderBy: { name: 'asc' }, take: 500,
  });
  res.json({ items });
});

healthcareRouter.post('/clinic/services', requirePermission('healthcare.settings.configure'), async (req, res) => {
  const input = parse(z.object({
    name: z.string().trim().min(2).max(120), priceMinor: minor, taxRate: GST.default(0),
    sac: SAC.default('9993'), type: z.enum(['lab', 'procedure', 'other']).default('lab'),
  }), req.body);
  const sku = `CLN-${input.type.slice(0, 3).toUpperCase()}-${String((await db().product.count({ where: { sku: { startsWith: 'CLN-' } } })) + 1).padStart(4, '0')}`;
  const p = await db().product.create({ data: { name: input.name, sku, kind: 'service', unit: 'test', taxRate: input.taxRate, priceIncludesTax: true, salePriceMinor: input.priceMinor, trackInventory: false, tracking: 'none', hsn: input.sac, attributes: { clinicType: input.type } } });
  await audit(req, { action: 'clinic.service.created', entity: 'product', entityId: p.id, summary: `${input.name} added to the clinic service list` });
  res.status(201).json(productOut(p));
});

// ---------------------------------------------------------------- doctors

const scheduleSchema = z.array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(HHMM, 'Use HH:mm'), end: z.string().regex(HHMM, 'Use HH:mm') }).refine((s) => s.start < s.end, 'Session must end after it starts')).max(28);
const doctorSchema = z.object({
  employeeId: objectId, branchId: objectId, userId: objectId.optional(), specialty: optStr(80), qualification: optStr(120), registrationNo: optStr(40),
  consultationFeeMinor: minor, followUpFeeMinor: minor.optional(), followUpDays: z.number().int().min(0).max(60).default(0),
  slotMinutes: z.number().int().min(5).max(120).default(15), schedule: scheduleSchema.default([]), colour: optStr(20), active: z.boolean().default(true),
});
type Schedule = z.infer<typeof scheduleSchema>;

function overlapping(schedule: Schedule) {
  for (const a of schedule) for (const b of schedule) if (a !== b && a.weekday === b.weekday && a.start < b.end && b.start < a.end) return true;
  return false;
}
const sessionRows = (schedule: Schedule) => schedule.map((s, lineNo) => ({ lineNo, weekday: s.weekday, start: s.start, end: s.end }));

healthcareRouter.get('/clinic/doctors', requireAnyPermission(['healthcare.doctor.view', 'healthcare.appointment.view', 'healthcare.record.view']), async (req, res) => {
  const items = await db().doctor.findMany({ where: { ...branchScope(req), ...(req.query.all === 'true' ? {} : { active: true }) }, include: DOCTOR_INCLUDE, orderBy: { name: 'asc' } });
  res.json({ items: items.map(doctorOut) });
});

healthcareRouter.post('/clinic/doctors', requirePermission('healthcare.doctor.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const { schedule, ...input } = parse(doctorSchema, req.body);
  if (overlapping(schedule)) throw new AppError('VALIDATION_FAILED', 'Two sessions on the same day overlap', { fields: { schedule: 'Overlapping sessions' } });
  const emp = await db().employee.findUnique({ where: { id: input.employeeId }, select: { name: true, status: true } });
  if (!emp || emp.status === 'exited') throw notFound('Employee');
  if (input.userId && !(await db().user.findUnique({ where: { id: input.userId }, select: { id: true } }))) throw notFound('User');
  if (!(await db().branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) throw notFound('Branch');
  try {
    const d = await db().doctor.create({ data: { ...input, name: emp.name, schedule: { create: sessionRows(schedule) } }, include: DOCTOR_INCLUDE });
    await audit(req, { action: 'clinic.doctor.created', entity: 'doctor', entityId: d.id, summary: `${emp.name} set up as a doctor, fee ₹${input.consultationFeeMinor / 100}` });
    res.status(201).json(doctorOut(d));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${emp.name} is already set up as a doctor`);
    throw e;
  }
});

healthcareRouter.patch('/clinic/doctors/:id', requirePermission('healthcare.doctor.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Doctor');
  const { schedule, ...input } = parsePatch(doctorSchema.omit({ employeeId: true }).partial(), req.body);
  if (schedule && overlapping(schedule)) throw new AppError('VALIDATION_FAILED', 'Two sessions on the same day overlap', { fields: { schedule: 'Overlapping sessions' } });
  const before = await db().doctor.findFirst({ where: { id, ...branchScope(req) }, select: { name: true } });
  if (!before) throw notFound('Doctor');
  if (input.userId && !(await db().user.findUnique({ where: { id: input.userId }, select: { id: true } }))) throw notFound('User');
  if (input.branchId && !(await db().branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) throw notFound('Branch');
  const d = await db().doctor.update({
    where: { id },
    data: { ...input, ...(schedule ? { schedule: { deleteMany: {}, create: sessionRows(schedule) } } : {}) },
    include: DOCTOR_INCLUDE,
  });
  await audit(req, { action: 'clinic.doctor.updated', entity: 'doctor', entityId: id, summary: `${before.name}: ${[...Object.keys(input), ...(schedule ? ['schedule'] : [])].join(', ')} updated` });
  res.json(doctorOut(d));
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
  const where = search(req, ['name', 'mrn', 'phone']);
  const [items, total] = await Promise.all([
    db().patient.findMany({ where, orderBy: [{ lastVisitAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], skip, take: limit }),
    db().patient.count({ where }),
  ]);
  res.json({ items, total, page: p, limit });
});

healthcareRouter.post('/clinic/patients', requirePermission('healthcare.patient.create'), async (req, res) => {
  const { customerId: givenCustomer, dob, ...input } = parse(patientSchema, req.body);
  if (input.branchId && !(await db().branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) throw notFound('Branch');
  const out = await inTransaction(async (tx) => {
    // Billing goes to a CRM customer: the given one, the one with this phone, or a new one.
    const found = givenCustomer
      ? await tx.customer.findUnique({ where: { id: givenCustomer }, select: { id: true } })
      : input.phone ? await tx.customer.findFirst({ where: { phone: input.phone }, select: { id: true } }) : null;
    if (givenCustomer && !found) throw notFound('Customer');
    const customerId = found?.id ?? (await tx.customer.create({ data: { name: input.name, phone: input.phone, group: 'Patients' }, select: { id: true } })).id;
    const n = await nextNumber('MRN', { date: MRN_EPOCH, plain: true });
    return tx.patient.create({ data: { ...input, dob: dob ? dayDate(dob) : undefined, mrn: `MRN-${n.padStart(6, '0')}`, customerId, createdBy: req.auth!.userId } });
  });
  await audit(req, { action: 'patient.registered', entity: 'patient', entityId: out.id, summary: `Patient ${out.mrn} registered` });
  res.status(201).json(out);
});

healthcareRouter.get('/clinic/patients/:id', requirePermission('healthcare.patient.view'), async (req, res) => {
  const pt = await db().patient.findUnique({ where: { id: idParam(req, 'id', 'Patient') } });
  if (!pt) throw notFound('Patient');
  const [visits, customer] = await Promise.all([
    db().clinicVisit.findMany({
      where: { patientId: pt.id, ...branchScope(req) },
      select: { id: true, number: true, day: true, start: true, doctorName: true, kind: true, status: true, token: true, purpose: true, invoiceId: true, invoiceNumber: true, feeMinor: true, orders: VISIT_INCLUDE.orders },
      orderBy: [{ day: 'desc' }, { start: { sort: 'desc', nulls: 'last' } }], take: 100,
    }),
    db().customer.findUnique({ where: { id: pt.customerId }, select: { id: true, name: true, phone: true, balanceMinor: true } }),
  ]);
  const invoiceIds = visits.map((v) => v.invoiceId).filter((x): x is string => Boolean(x));
  const invoices = invoiceIds.length ? await db().salesInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, number: true, totalMinor: true, balanceMinor: true, status: true } }) : [];
  res.json({ patient: pt, customer, visits: visits.map(visitOut), invoices });
});

healthcareRouter.patch('/clinic/patients/:id', requirePermission('healthcare.patient.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Patient');
  const { dob, ...input } = parsePatch(patientSchema.omit({ customerId: true }).partial(), req.body);
  if (!(await db().patient.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Patient');
  if (input.branchId && !(await db().branch.findUnique({ where: { id: input.branchId }, select: { id: true } }))) throw notFound('Branch');
  const pt = await db().patient.update({ where: { id }, data: { ...input, ...(dob ? { dob: dayDate(dob) } : {}) } });
  await audit(req, { action: 'patient.updated', entity: 'patient', entityId: id, summary: `${pt.mrn}: ${[...Object.keys(input), ...(dob ? ['dob'] : [])].join(', ')} updated` });
  res.json(pt);
});

// ---------------------------------------------------------------- the day: slots, booking, walk-ins

/** Reception calendar: doctors at the branch, their slots for the day and every visit. */
healthcareRouter.get('/clinic/day', requirePermission('healthcare.appointment.view'), async (req, res) => {
  const day = dayParam(req.query.day);
  const [doctors, visits] = await Promise.all([
    db().doctor.findMany({ where: { ...branchScope(req), active: true }, include: DOCTOR_INCLUDE, orderBy: { name: 'asc' } }),
    db().clinicVisit.findMany({ where: { ...branchScope(req), day: dayDate(day) }, include: VISIT_INCLUDE, orderBy: [{ start: { sort: 'asc', nulls: 'first' } }, { token: { sort: 'asc', nulls: 'first' } }] }),
  ]);
  const lanes = doctors.map((d) => {
    const mine = visits.filter((v) => v.doctorId === d.id);
    const held = new Map(mine.filter((v) => v.slotKey && v.start).map((v) => [+v.start!, v.id]));
    return {
      doctor: doctorOut(d),
      sessions: d.schedule.filter((s) => s.weekday === weekdayOf(day)).map((s) => ({ weekday: s.weekday, start: s.start, end: s.end })),
      slots: slotsFor(d, day).map((s) => ({ start: s.start, end: s.end, visitId: held.get(+s.start) ?? null })),
    };
  });
  res.json({ day, lanes, visits: visits.map(visitOut) });
});

async function deskTargets(input: { branchId: string; patientId: string; doctorId: string }) {
  const [doctor, pt, branch] = await Promise.all([
    db().doctor.findFirst({ where: { id: input.doctorId, branchId: input.branchId, active: true }, include: DOCTOR_INCLUDE }),
    db().patient.findUnique({ where: { id: input.patientId } }),
    db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } }),
  ]);
  if (!doctor) throw notFound('Doctor at this branch');
  if (!pt) throw notFound('Patient');
  return { doctor, pt, branch };
}

const patientSnapshot = (pt: { name: string; mrn: string; phone: string | null; allergies: string[] }) => ({ patientName: pt.name, patientMrn: pt.mrn, patientPhone: pt.phone, patientAllergies: pt.allergies });

healthcareRouter.post('/clinic/appointments', requirePermission('healthcare.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, patientId: objectId, doctorId: objectId, start: z.string().min(10), purpose: optStr(160) }), req.body);
  const start = new Date(input.start);
  if (isNaN(+start)) throw new AppError('VALIDATION_FAILED', 'Choose a valid slot', { fields: { start: 'Invalid' } });
  const { doctor, pt, branch } = await deskTargets(input);
  const day = localDay(start);
  const slot = slotsFor(doctor, day).find((s) => +s.start === +start);
  if (!slot) throw new AppError('VALIDATION_FAILED', `${doctor.name} does not have a slot at that time`, { fields: { start: 'Not a slot in the doctor’s schedule' } });
  if (+slot.end < Date.now()) throw new AppError('VALIDATION_FAILED', 'That slot is in the past', { fields: { start: 'In the past' } });
  try {
    const v = await inTransaction(async (tx) => {
      const ctx = await ctxFrom(req);
      const number = await nextNumber('OPD', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
      return tx.clinicVisit.create({
        data: {
          number, branchId: input.branchId, patientId: pt.id, ...patientSnapshot(pt), doctorId: doctor.id, doctorName: doctor.name,
          kind: 'appointment', day: dayDate(day), start: slot.start, end: slot.end, slotKey: slotKey(doctor.id, slot.start), status: 'booked', purpose: input.purpose,
          history: { create: [{ status: 'booked', at: new Date(), by: req.auth!.userName }] }, createdBy: req.auth!.userId,
        },
        include: VISIT_INCLUDE,
      });
    });
    await audit(req, { action: 'clinic.appointment.booked', entity: 'clinicVisit', entityId: v.id, summary: `${v.number}: ${pt.mrn} with ${doctor.name} at ${timeOf(slot.start)}` });
    res.status(201).json(visitOut(v));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `That slot with ${doctor.name} was just taken. Choose another.`);
    throw e;
  }
});

async function nextToken(doctorId: string, day: string) {
  return Number(await nextNumber('TOKEN', { scope: `${doctorId}-${day}`, plain: true }));
}

healthcareRouter.post('/clinic/walk-ins', requirePermission('healthcare.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, patientId: objectId, doctorId: objectId, purpose: optStr(160) }), req.body);
  const { doctor, pt, branch } = await deskTargets(input);
  const now = new Date();
  const day = localDay(now);
  const open = await db().clinicVisit.findFirst({ where: { patientId: pt.id, doctorId: doctor.id, day: dayDate(day), status: { in: ['arrived', 'in_consultation'] } }, select: { token: true } });
  if (open) throw new AppError('CONFLICT', `${pt.name} is already in ${doctor.name}'s queue (token ${open.token})`);
  const v = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const number = await nextNumber('OPD', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const token = await nextToken(doctor.id, day);
    return tx.clinicVisit.create({
      data: {
        number, branchId: input.branchId, patientId: pt.id, ...patientSnapshot(pt), doctorId: doctor.id, doctorName: doctor.name,
        kind: 'walk_in', day: dayDate(day), token, status: 'arrived', arrivedAt: now, purpose: input.purpose,
        history: { create: [{ status: 'arrived', at: now, by: req.auth!.userName }] }, createdBy: req.auth!.userId,
      },
      include: VISIT_INCLUDE,
    });
  });
  await audit(req, { action: 'clinic.walk_in', entity: 'clinicVisit', entityId: v.id, summary: `Token ${v.token} for ${pt.mrn} with ${doctor.name}` });
  res.status(201).json(visitOut(v));
});

const VISIT_STATUS = ['booked', 'arrived', 'in_consultation', 'completed', 'no_show', 'cancelled'] as const;
type VisitStatus = (typeof VISIT_STATUS)[number];

healthcareRouter.get('/clinic/visits', requirePermission('healthcare.appointment.view'), async (req, res) => {
  const doctorId = uid(req.query.doctorId);
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status.split(',').filter((s): s is VisitStatus => (VISIT_STATUS as readonly string[]).includes(s)) : undefined;
  const items = await db().clinicVisit.findMany({
    where: { ...branchScope(req), day: dayDate(dayParam(req.query.day)), ...(doctorId ? { doctorId } : {}), ...(status ? { status: { in: status } } : {}) },
    include: VISIT_INCLUDE,
    orderBy: [{ token: { sort: 'asc', nulls: 'first' } }, { start: { sort: 'asc', nulls: 'first' } }],
  });
  res.json({ items: items.map(visitOut) });
});

healthcareRouter.get('/clinic/visits/:id', requirePermission('healthcare.appointment.view'), async (req, res) => {
  const v = await db().clinicVisit.findFirst({ where: { id: idParam(req, 'id', 'Visit'), ...branchScope(req) }, include: VISIT_INCLUDE });
  if (!v) throw notFound('Visit');
  res.json(visitOut(v));
});

// Front-desk transitions. Consultation start and completion happen from the clinical record.
const DESK_FLOW: Record<VisitStatus, VisitStatus[]> = { booked: ['arrived', 'no_show', 'cancelled'], arrived: ['cancelled'], in_consultation: [], completed: [], no_show: [], cancelled: [] };

healthcareRouter.post('/clinic/visits/:id/status', requirePermission('healthcare.appointment.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const { status } = parse(z.object({ status: z.enum(['arrived', 'no_show', 'cancelled']) }), req.body);
  const v = await db().clinicVisit.findFirst({ where: { id, ...branchScope(req) } });
  if (!v) throw notFound('Visit');
  if (!DESK_FLOW[v.status].includes(status)) throw new AppError('INVALID_STATE', `A visit that is ${v.status.replace('_', ' ')} cannot be marked ${status.replace('_', ' ')}`);
  if (status === 'cancelled' && v.invoiceId) throw new AppError('INVALID_STATE', 'This visit is billed. Issue a return on the invoice first.');
  const now = new Date();
  const out = await inTransaction(async (tx) => {
    const data = status === 'arrived'
      ? { status, arrivedAt: now, token: v.token ?? (await nextToken(v.doctorId, dayStr(v.day))) }
      : { status, slotKey: null }; // the slot is free again
    const r = await tx.clinicVisit.updateMany({ where: { id, status: v.status }, data });
    if (!r.count) throw new AppError('CONFLICT', 'This visit changed; reload');
    await tx.clinicVisitEvent.create({ data: { visitId: id, status, at: now, by: req.auth!.userName } });
    return (await tx.clinicVisit.findUnique({ where: { id }, include: VISIT_INCLUDE }))!;
  });
  await audit(req, { action: `clinic.visit.${status}`, entity: 'clinicVisit', entityId: id, summary: `${v.number} ${status.replace('_', ' ')}${out.token && status === 'arrived' ? ` · token ${out.token}` : ''}` });
  res.json(visitOut(out));
});

// ---------------------------------------------------------------- clinical record (sensitive)

async function auditRecordView(req: Request, rec: { id: string }, mrn?: string, what = 'consultation record') {
  await audit(req, { action: 'clinical_record.viewed', entity: 'consultationRecord', entityId: rec.id, summary: `${req.auth!.userName} opened the ${what} of ${mrn ?? 'a patient'}` });
}

/** Starts the consultation: the patient leaves the queue and a draft record is opened. */
healthcareRouter.post('/clinic/visits/:id/consult', requirePermission('healthcare.record.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const v = await db().clinicVisit.findFirst({ where: { id, ...branchScope(req) } });
  if (!v) throw notFound('Visit');
  if (v.status !== 'arrived' && v.status !== 'in_consultation') throw new AppError('INVALID_STATE', v.status === 'booked' ? 'Mark the patient arrived first' : `This visit is ${v.status.replace('_', ' ')}`);
  const now = new Date();
  const { visit, record } = await inTransaction(async (tx) => {
    if (v.status === 'arrived') {
      const r = await tx.clinicVisit.updateMany({ where: { id, status: 'arrived' }, data: { status: 'in_consultation', consultStartedAt: now } });
      if (!r.count) throw new AppError('CONFLICT', 'This visit changed; reload');
      await tx.clinicVisitEvent.create({ data: { visitId: id, status: 'in_consultation', at: now, by: req.auth!.userName } });
    }
    const rec = await tx.consultationRecord.upsert({
      where: { organizationId_visitId: { organizationId: orgId(), visitId: id } },
      create: { visitId: id, patientId: v.patientId, doctorId: v.doctorId, doctorName: v.doctorName, branchId: v.branchId, status: 'draft', createdBy: req.auth!.userId },
      update: {},
      include: RECORD_INCLUDE,
    });
    return { visit: (await tx.clinicVisit.findUnique({ where: { id }, include: VISIT_INCLUDE }))!, record: rec };
  });
  await auditRecordView(req, record, v.patientMrn);
  res.json({ visit: visitOut(visit), record: recordOut(record) });
});

healthcareRouter.get('/clinic/visits/:id/record', requirePermission('healthcare.record.view'), async (req, res) => {
  const v = await db().clinicVisit.findFirst({ where: { id: idParam(req, 'id', 'Visit'), ...branchScope(req) }, include: VISIT_INCLUDE });
  if (!v) throw notFound('Visit');
  const rec = await db().consultationRecord.findFirst({ where: { visitId: v.id }, include: RECORD_INCLUDE });
  if (rec) await auditRecordView(req, rec, v.patientMrn);
  res.json({ visit: visitOut(v), record: rec ? recordOut(rec) : null, disclaimer: NOT_EMR });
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
  const v = await db().clinicVisit.findFirst({ where: { id, ...branchScope(req) } });
  if (!v) throw notFound('Visit');
  if (v.status !== 'in_consultation') throw new AppError('INVALID_STATE', v.status === 'completed' ? 'This consultation is closed. Add an addendum instead.' : 'Start the consultation first');
  const services = await db().product.findMany({ where: { id: { in: input.orders.map((o) => o.productId) }, kind: 'service' }, select: { id: true, name: true } });
  if (services.length !== new Set(input.orders.map((o) => o.productId)).size) throw new AppError('VALIDATION_FAILED', 'Orders must be clinic services', { fields: { orders: 'Unknown service' } });
  const drugs = input.prescription.filter((p) => p.productId).map((p) => p.productId!);
  if (drugs.length && (await db().product.count({ where: { id: { in: drugs } } })) !== new Set(drugs).size) throw new AppError('VALIDATION_FAILED', 'A prescribed item is not in the catalogue', { fields: { prescription: 'Unknown item' } });
  const byId = new Map(services.map((s) => [s.id, s.name]));
  const now = new Date();
  const { finalise, orders, vitals, prescription, followUpOn, ...notes } = input;
  const { visit, record } = await inTransaction(async (tx) => {
    const r = await tx.consultationRecord.updateMany({
      where: { visitId: id, status: 'draft' },
      data: {
        ...notes,
        // vitals are replaced as a whole: a reading left out is cleared
        bpSystolic: vitals.bpSystolic ?? null, bpDiastolic: vitals.bpDiastolic ?? null, pulse: vitals.pulse ?? null, respRate: vitals.respRate ?? null,
        spo2: vitals.spo2 ?? null, tempDeciC: vitals.tempDeciC ?? null, weightGrams: vitals.weightGrams ?? null, heightCm: vitals.heightCm ?? null,
        ...(followUpOn !== undefined ? { followUpOn: followUpOn ? dayDate(followUpOn) : null } : {}),
        updatedByName: req.auth!.userName,
        ...(finalise ? { status: 'final' as const, finalisedAt: now, finalisedBy: req.auth!.userName } : {}),
      },
    });
    if (!r.count) throw new AppError('INVALID_STATE', 'This record is final. Add an addendum instead.');
    const rec = (await tx.consultationRecord.findFirst({ where: { visitId: id }, select: { id: true } }))!;
    await tx.consultationPrescription.deleteMany({ where: { recordId: rec.id } });
    if (prescription.length) await tx.consultationPrescription.createMany({ data: prescription.map((p, lineNo) => ({ recordId: rec.id, lineNo, ...p, productId: p.productId ?? null })) });
    await tx.clinicVisitOrder.deleteMany({ where: { visitId: id } });
    if (orders.length) await tx.clinicVisitOrder.createMany({ data: orders.map((o, lineNo) => ({ visitId: id, lineNo, productId: o.productId, name: byId.get(o.productId)!, qtyMilli: o.qtyMilli })) });
    if (finalise) {
      await tx.clinicVisit.update({ where: { id }, data: { status: 'completed', completedAt: now } });
      await tx.clinicVisitEvent.create({ data: { visitId: id, status: 'completed', at: now, by: req.auth!.userName } });
      await tx.patient.update({ where: { id: v.patientId }, data: { lastVisitAt: now, visitCount: { increment: 1 } } });
    }
    return {
      visit: (await tx.clinicVisit.findUnique({ where: { id }, include: VISIT_INCLUDE }))!,
      record: (await tx.consultationRecord.findUnique({ where: { id: rec.id }, include: RECORD_INCLUDE }))!,
    };
  });
  await audit(req, { action: finalise ? 'clinical_record.finalised' : 'clinical_record.saved', entity: 'consultationRecord', entityId: record.id, summary: `${v.number} (${v.patientMrn}) record ${finalise ? 'finalised' : 'saved'}` });
  res.json({ visit: visitOut(visit), record: recordOut(record) });
});

healthcareRouter.post('/clinic/visits/:id/record/addenda', requirePermission('healthcare.record.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Visit');
  const { text } = parse(z.object({ text: z.string().trim().min(3).max(2000) }), req.body);
  const v = await db().clinicVisit.findFirst({ where: { id, ...branchScope(req) }, select: { number: true } });
  if (!v) throw notFound('Visit');
  const final = await db().consultationRecord.findFirst({ where: { visitId: id, status: 'final' }, select: { id: true } });
  if (!final) throw new AppError('INVALID_STATE', 'Addenda are for finalised records; edit the draft instead');
  await db().consultationAddendum.create({ data: { recordId: final.id, at: new Date(), by: req.auth!.userName, text } });
  const rec = (await db().consultationRecord.findUnique({ where: { id: final.id }, include: RECORD_INCLUDE }))!;
  await audit(req, { action: 'clinical_record.addendum', entity: 'consultationRecord', entityId: rec.id, summary: `Addendum on ${v.number}` });
  res.status(201).json(recordOut(rec));
});

/** The patient's clinical history across visits. Every call is audited. */
healthcareRouter.get('/clinic/patients/:id/records', requirePermission('healthcare.record.view'), async (req, res) => {
  const pt = await db().patient.findUnique({ where: { id: idParam(req, 'id', 'Patient') }, select: { id: true, mrn: true } });
  if (!pt) throw notFound('Patient');
  const items = await db().consultationRecord.findMany({
    where: { patientId: pt.id, ...branchScope(req) }, include: { ...RECORD_INCLUDE, visit: { select: { id: true, number: true, day: true } } }, orderBy: { createdAt: 'desc' }, take: 50,
  });
  await audit(req, { action: 'clinical_record.viewed', entity: 'patient', entityId: pt.id, summary: `${req.auth!.userName} opened the clinical history of ${pt.mrn} (${items.length} records)` });
  res.json({ items: items.map(({ visit, ...r }) => ({ ...recordOut(r), visit: { id: visit.id, number: visit.number, day: dayStr(visit.day) } })), disclaimer: NOT_EMR });
});

// ---------------------------------------------------------------- billing

async function feeFor(v: { id: string; patientId: string; doctorId: string; day: Date }, doctor: { consultationFeeMinor: number; followUpFeeMinor: number | null; followUpDays: number }) {
  const fee = doctor.consultationFeeMinor;
  if (!doctor.followUpDays || doctor.followUpFeeMinor == null) return { feeMinor: fee, followUp: false };
  const since = new Date(v.day.getTime() - doctor.followUpDays * 86_400_000);
  const prior = await db().clinicVisit.findFirst({
    where: { id: { not: v.id }, patientId: v.patientId, doctorId: v.doctorId, status: 'completed', invoiceId: { not: null }, day: { gte: since, lte: v.day } },
    select: { id: true },
  });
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
    const done = await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: INVOICE_INCLUDE });
    if (done) { res.status(201).json(invoiceOut(done)); return; } // a retry of a bill that went through
  }
  const v = await db().clinicVisit.findFirst({ where: { id, ...branchScope(req) }, include: VISIT_INCLUDE });
  if (!v) throw notFound('Visit');
  if (['booked', 'no_show', 'cancelled'].includes(v.status)) throw new AppError('INVALID_STATE', v.status === 'booked' ? 'Mark the patient arrived before billing' : 'This visit did not take place');
  if (v.invoiceId) {
    const prev = await db().salesInvoice.findUnique({ where: { id: v.invoiceId }, select: { status: true, number: true } });
    if (prev && prev.status !== 'void') throw new AppError('INVALID_STATE', `Already billed on ${prev.number}`);
  }
  const doctor = await db().doctor.findUnique({ where: { id: v.doctorId } });
  if (!doctor) throw notFound('Doctor');
  const pt = await db().patient.findUnique({ where: { id: v.patientId }, select: { customerId: true, mrn: true, name: true } });
  const { productId } = await consultationProduct();
  const { feeMinor, followUp } = await feeFor(v, doctor);
  const extra = input.extra.filter((e) => !v.orders.some((o) => o.productId === e.productId));
  const svc = await db().product.findMany({ where: { id: { in: extra.map((e) => e.productId) }, kind: 'service' }, select: { id: true } });
  if (svc.length !== new Set(extra.map((e) => e.productId)).size) throw new AppError('VALIDATION_FAILED', 'Only clinic services can be added to a visit bill', { fields: { extra: 'Not a service' } });
  const staffId = doctor.employeeId;
  const lines = [
    ...(input.waiveFee || feeMinor === 0 ? [] : [{ productId, qtyMilli: 1000, unitPriceMinor: feeMinor, name: `${followUp ? 'Follow-up consultation' : 'Consultation'} — ${doctor.name}`, staffId }]),
    ...v.orders.map((o) => ({ productId: o.productId, qtyMilli: o.qtyMilli, staffId })),
    ...extra.map((e) => ({ productId: e.productId, qtyMilli: e.qtyMilli, staffId })),
  ];
  if (!lines.length) throw new AppError('VALIDATION_FAILED', 'Nothing to bill on this visit');
  const base = { branchId: v.branchId, customerId: pt?.customerId ?? undefined, lines, billDiscountMinor: input.billDiscountMinor };
  if (input.preview) {
    res.json({ ...(await quoteSale(await ctxFrom(req), base)), feeMinor, followUp, lines: lines.map((l) => ({ productId: l.productId, name: 'name' in l ? l.name : undefined, qtyMilli: l.qtyMilli })) });
    return;
  }
  const inv = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const sale = await createSale(ctx, { ...base, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: `${v.number} · ${pt?.mrn ?? ''} · ${doctor.name}`, idempotencyKey: key, source: { kind: 'clinic_visit', id: v.id, number: v.number }, trustedPrices: true });
    const r = await tx.clinicVisit.updateMany({
      where: { id, OR: [{ invoiceId: null }, ...(v.invoiceId ? [{ invoiceId: v.invoiceId }] : []), { invoiceId: sale.id }] },
      data: { invoiceId: sale.id, invoiceNumber: sale.number, feeMinor: input.waiveFee ? 0 : feeMinor },
    });
    if (!r.count) throw new AppError('CONFLICT', 'This visit was billed by someone else; reload');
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
  const invoiceWhere = { ...scope, kind: 'invoice' as const, status: { not: 'void' as const }, sourceKind: 'clinic_visit', date: { gte: new Date(`${from}T00:00:00`), lte: new Date(`${to}T23:59:59.999`) } };
  const [byDoctor, byStaff, byService, doctors, { productId }] = await Promise.all([
    db().clinicVisit.groupBy({ by: ['doctorId', 'status', 'kind'], where: { ...scope, day: { gte: dayDate(from), lte: dayDate(to) } }, _count: { _all: true } }),
    db().salesInvoiceLine.groupBy({ by: ['staffId', 'invoiceId'], where: { invoice: invoiceWhere }, _sum: { taxableMinor: true, totalMinor: true } }),
    db().salesInvoiceLine.groupBy({ by: ['productId'], where: { invoice: invoiceWhere }, _sum: { qtyMilli: true, taxableMinor: true, totalMinor: true } }),
    db().doctor.findMany({ where: { ...scope }, select: { id: true, name: true, employeeId: true, specialty: true } }),
    consultationProduct(),
  ]);
  const revenue = new Map<string, { taxable: number; total: number; invoices: number }>();
  for (const r of byStaff) {
    const k = String(r.staffId);
    const row = revenue.get(k) ?? { taxable: 0, total: 0, invoices: 0 };
    row.taxable += Number(r._sum.taxableMinor ?? 0); row.total += Number(r._sum.totalMinor ?? 0); row.invoices += 1;
    revenue.set(k, row);
  }
  const rows = doctors.map((d) => {
    const mine = byDoctor.filter((r) => r.doctorId === d.id);
    const count = (pred: (r: (typeof mine)[number]) => boolean) => mine.filter(pred).reduce((a, r) => a + r._count._all, 0);
    const rev = revenue.get(d.employeeId);
    return {
      doctorId: d.id, name: d.name, specialty: d.specialty,
      visits: count(() => true), appointments: count((r) => r.kind === 'appointment'), walkIns: count((r) => r.kind === 'walk_in'),
      completed: count((r) => r.status === 'completed'), noShow: count((r) => r.status === 'no_show'), cancelled: count((r) => r.status === 'cancelled'),
      invoices: rev?.invoices ?? 0, taxableMinor: rev?.taxable ?? 0, revenueMinor: rev?.total ?? 0,
    };
  });
  const names = new Map((await db().product.findMany({ where: { id: { in: byService.map((s) => s.productId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  res.json({
    from, to, doctors: rows,
    // Consultation lines carry the doctor's name in the line, so they are reported as one "Consultation fees" row.
    services: byService.map((s) => ({
      productId: s.productId, name: s.productId === productId ? 'Consultation fees' : (names.get(s.productId ?? '') ?? '—'),
      count: Number(s._sum.qtyMilli ?? 0) / 1000, taxableMinor: Number(s._sum.taxableMinor ?? 0), revenueMinor: Number(s._sum.totalMinor ?? 0),
    })).sort((a, b) => b.revenueMinor - a.revenueMinor),
  });
});
