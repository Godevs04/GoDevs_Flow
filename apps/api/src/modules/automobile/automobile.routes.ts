/**
 * Automobile workshop: vehicle register with service history, workshop jobs opened from a vehicle
 * (intake odometer, complaints and inspection checklists), estimate approval, parts issued from
 * stock, technicians and labour hours, warranty, insurance claim details and service reminders.
 *
 * Jobs are service job cards: status moves, delivery and billing use /jobs/:id/status and
 * /jobs/:id/deliver (services pack), which apply the workshop rules in workshop.service.ts.
 */
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchOrOrgWide, branchScope, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { FUELS, ServiceReminderLog, Vehicle, WorkshopSettings } from '../../models/automobile';
import { Customer, Product } from '../../models/business';
import { StockReservation } from '../../models/ecommerce';
import { endHolds, freeStock, reserve } from '../inventory/reservations.service';
import { Employee, JobCard } from '../../models/industry';
import { ADVANCE_METHODS, postAdvanceReceipt } from '../sales/advances.service';
import { branchContext, quoteSale } from '../sales/sales.service';
import { chargeableEstimate, workshopInvoiceLines, workshopSettings } from './workshop.service';

export const automobileRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const normReg = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const OPEN = ['open', 'diagnosed', 'awaiting_parts', 'in_progress', 'ready'];
const kmInt = z.number().int('Use whole kilometres').min(0).max(5_000_000);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const atNoon = (d: string) => new Date(`${d}T12:00:00`);

// ---------------------------------------------------------------- settings & people

automobileRouter.get('/workshop/settings', requirePermission('automobile.job.view'), async (_req, res) => {
  res.json(await workshopSettings());
});

automobileRouter.put('/workshop/settings', requirePermission('automobile.reminder.manage'), async (req, res) => {
  const input = parse(z.object({
    serviceIntervalMonths: z.number().int().min(1).max(36), serviceIntervalKm: z.number().int().min(500).max(100_000),
    labourWarrantyMonths: z.number().int().min(0).max(36), labourWarrantyKm: z.number().int().min(0).max(100_000), labourRateMinor: minor,
    inspectionItems: z.array(z.string().trim().min(2).max(60)).min(1).max(40).optional(),
  }), req.body);
  await WorkshopSettings.updateOne({}, { $set: input }, { upsert: true });
  await audit(req, { action: 'workshop.settings', entity: 'workshopSettings', summary: `Service every ${input.serviceIntervalMonths} months / ${input.serviceIntervalKm} km` });
  res.json(await workshopSettings());
});

/**
 * Staff of the branch (and staff not tied to a branch), so a job is assigned to people who work there.
 * `?branchId=` narrows to one branch; users limited to some branches see only theirs.
 */
const staffScope = (req: Request) => branchOrOrgWide(req);

/** Names only, so service advisors can assign technicians without seeing HR records. */
automobileRouter.get('/workshop/technicians', requirePermission('automobile.job.view'), async (req, res) => {
  const items = await Employee.find({ status: { $in: ['active', 'on_notice'] }, ...staffScope(req), ...(typeof req.query.department === 'string' ? { department: req.query.department } : {}) }, { name: 1, designation: 1, department: 1, branchId: 1 }).sort({ name: 1 }).lean();
  res.json({ items });
});

/** The register of the user's branches (vehicles registered without a branch are visible to all-branch users only). */
const vehicleScope = (req: Request) => branchOrOrgWide(req);
async function loadVehicle(req: Request, id: Types.ObjectId | string) {
  const v = await Vehicle.findOne({ _id: id, ...vehicleScope(req) }).lean();
  if (!v) throw notFound('Vehicle');
  return v;
}
/** A new vehicle belongs to the chosen branch, or the user's own branch when they work at one. */
function vehicleBranch(req: Request, chosen?: string) {
  const a = req.auth!.branchAccess;
  if (chosen && !a.all && !a.branchIds.includes(chosen)) throw new AppError('FORBIDDEN', 'You do not have access to this branch', { branchId: chosen });
  return chosen ?? (a.all ? undefined : a.branchIds[0]);
}

// ---------------------------------------------------------------- vehicle register

const vehicleSchema = z.object({
  registrationNo: z.string().trim().min(4, 'Enter the registration number').max(20),
  make: z.string().trim().min(2, 'Enter the make').max(40), model: z.string().trim().min(1, 'Enter the model').max(60), variant: optStr(60),
  fuel: z.enum(FUELS).optional(), year: z.number().int().min(1950).max(2100).optional(), colour: optStr(30),
  vin: optStr(30), engineNo: optStr(30), odometerKm: kmInt.optional(),
  customerId: objectId.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
  insurer: optStr(80), insuranceExpiry: dateOnly.optional(), nextServiceDate: dateOnly.optional(), nextServiceKm: kmInt.optional(), notes: optStr(500), branchId: objectId.optional(),
});

async function ownerFor(input: { customerId?: string; customer?: { name?: string; phone?: string } }) {
  if (input.customerId) {
    const c = await Customer.findById(input.customerId).lean();
    if (!c) throw notFound('Customer');
    return c;
  }
  if (!input.customer?.name) throw new AppError('VALIDATION_FAILED', 'Choose or enter the owner', { fields: { customer: 'Required' } });
  if (input.customer.phone) {
    const c = await Customer.findOne({ phone: input.customer.phone }).lean();
    if (c) return c;
  }
  const [c] = await Customer.create([{ name: input.customer.name, phone: input.customer.phone }]);
  return c!.toObject();
}

automobileRouter.get('/workshop/vehicles', requirePermission('automobile.vehicle.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const filter: Record<string, unknown> = { archivedAt: null, ...vehicleScope(req), ...search(req, ['registrationNo', 'make', 'model', 'customer.name', 'customer.phone', 'vin']) };
  if (q && normReg(q).length >= 3) (filter.$or as object[] | undefined)?.push({ registrationNo: { $regex: normReg(q) } });
  if (typeof req.query.customerId === 'string' && Types.ObjectId.isValid(req.query.customerId)) filter.customerId = new Types.ObjectId(req.query.customerId);
  const [items, total] = await Promise.all([Vehicle.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(), Vehicle.countDocuments(filter)]);
  const open = await JobCard.find({ vehicleId: { $in: items.map((v) => v._id) }, status: { $in: OPEN } }, { vehicleId: 1, number: 1, status: 1 }).lean();
  const openBy = new Map(open.map((j) => [String(j.vehicleId), { _id: j._id, number: j.number, status: j.status }]));
  const visits = await JobCard.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { vehicleId: { $in: items.map((v) => v._id) }, status: 'delivered' } }, { $group: { _id: '$vehicleId', n: { $sum: 1 } } }]);
  const visitsBy = new Map(visits.map((v) => [String(v._id), v.n]));
  res.json({ items: items.map((v) => ({ ...v, openJob: openBy.get(String(v._id)) ?? null, visits: visitsBy.get(String(v._id)) ?? 0 })), total, page: p, limit });
});

automobileRouter.post('/workshop/vehicles', requirePermission('automobile.vehicle.create'), async (req, res) => {
  const input = parse(vehicleSchema, req.body);
  const c = await ownerFor(input);
  try {
    const [v] = await Vehicle.create([{
      ...input, branchId: vehicleBranch(req, input.branchId), registrationNo: normReg(input.registrationNo), vin: input.vin?.toUpperCase(), engineNo: input.engineNo?.toUpperCase(), customerId: c._id, customer: { name: c.name, phone: c.phone },
      insuranceExpiry: input.insuranceExpiry ? atNoon(input.insuranceExpiry) : undefined, nextServiceDate: input.nextServiceDate ? atNoon(input.nextServiceDate) : undefined, odometerAt: input.odometerKm ? new Date() : undefined,
    }]);
    await audit(req, { action: 'vehicle.created', entity: 'vehicle', entityId: v!._id, summary: `Vehicle ${v!.registrationNo} (${input.make} ${input.model}) for ${c.name}` });
    res.status(201).json(v);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${normReg(input.registrationNo)} is already in the vehicle register${(await Vehicle.exists({ registrationNo: normReg(input.registrationNo), ...vehicleScope(req) })) ? '' : ' of another branch'}`, { fields: { registrationNo: 'Already registered' } });
    throw e;
  }
});

automobileRouter.patch('/workshop/vehicles/:id', requirePermission('automobile.vehicle.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Vehicle');
  const input = parsePatch(vehicleSchema.partial(), req.body);
  const v = await loadVehicle(req, id);
  if (input.branchId) vehicleBranch(req, input.branchId);
  const set: Record<string, unknown> = { ...input };
  delete set.customer;
  if (input.registrationNo) set.registrationNo = normReg(input.registrationNo);
  if (input.customerId || input.customer?.name) {
    const c = await ownerFor(input);
    Object.assign(set, { customerId: c._id, customer: { name: c.name, phone: c.phone } });
  }
  if (input.odometerKm != null && input.odometerKm < (v.odometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Odometer cannot go below the last reading (${v.odometerKm} km)`, { fields: { odometerKm: 'Lower than last reading' } });
  for (const k of ['insuranceExpiry', 'nextServiceDate'] as const) if (input[k]) set[k] = atNoon(input[k]!);
  try {
    const out = await Vehicle.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: 'after' }).lean();
    await audit(req, { action: 'vehicle.updated', entity: 'vehicle', entityId: id, summary: `Vehicle ${out!.registrationNo} updated` });
    res.json(out);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'Another vehicle has this registration number', { fields: { registrationNo: 'Already registered' } });
    throw e;
  }
});

/** Warranty still running on parts and labour from delivered jobs (by date, and by km when the odometer is known). */
function activeWarranties(jobs: { _id: Types.ObjectId; number: string; invoiceNumber?: string | null; odometerKm?: number | null; history: { status?: string | null; at?: Date | null }[]; parts: { name?: string | null; warrantyMonths?: number | null; warrantyKm?: number | null; warrantyCovered?: boolean | null }[]; labour: { name?: string | null; warrantyMonths?: number | null; warrantyKm?: number | null; warrantyCovered?: boolean | null }[] }[], currentKm: number) {
  const out: { jobId: Types.ObjectId; jobNumber: string; invoiceNumber?: string | null; item: string; kind: 'part' | 'labour'; until?: Date; untilKm?: number }[] = [];
  const now = Date.now();
  for (const j of jobs) {
    const delivered = j.history.find((h) => h.status === 'delivered')?.at;
    if (!delivered) continue;
    for (const [kind, lines] of [['part', j.parts], ['labour', j.labour]] as const) {
      for (const l of lines) {
        if (l.warrantyCovered || (!l.warrantyMonths && !l.warrantyKm)) continue;
        const until = l.warrantyMonths ? new Date(new Date(delivered).setMonth(new Date(delivered).getMonth() + l.warrantyMonths)) : undefined;
        const untilKm = l.warrantyKm && j.odometerKm ? j.odometerKm + l.warrantyKm : undefined;
        if (until && +until < now) continue;
        if (untilKm && currentKm > untilKm) continue;
        out.push({ jobId: j._id, jobNumber: j.number, invoiceNumber: j.invoiceNumber, item: l.name ?? '', kind, until, untilKm });
      }
    }
  }
  return out;
}

automobileRouter.get('/workshop/vehicles/:id', requirePermission('automobile.vehicle.view'), async (req, res) => {
  const v = await loadVehicle(req, idParam(req, 'id', 'Vehicle'));
  const [jobs, reminders] = await Promise.all([
    JobCard.find({ vehicleId: v._id }, { number: 1, status: 1, createdAt: 1, odometerKm: 1, complaints: 1, complaint: 1, diagnosis: 1, parts: 1, labour: 1, estimateMinor: 1, invoiceId: 1, invoiceNumber: 1, technicians: 1, history: 1, insurance: 1, estimate: 1 }).sort({ createdAt: -1 }).limit(100).lean(),
    ServiceReminderLog.find({ vehicleId: v._id }).sort({ at: -1 }).limit(20).lean(),
  ]);
  res.json({ vehicle: v, jobs, warranties: activeWarranties(jobs, v.odometerKm ?? 0), reminders });
});

// ---------------------------------------------------------------- reminders

/**
 * Vehicles due for service within `days` by date, or by km where the odometer is projected from the
 * vehicle's own readings (average km/day between its first and latest recorded visit).
 */
automobileRouter.get('/workshop/reminders', requirePermission('automobile.reminder.view'), async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const horizon = new Date(Date.now() + days * 86_400_000);
  const vehicles = await Vehicle.find({ archivedAt: null, ...vehicleScope(req), $or: [{ nextServiceDate: { $ne: null } }, { nextServiceKm: { $ne: null } }] }).limit(2000).lean();
  const readings = await JobCard.aggregate<{ _id: Types.ObjectId; first: number; firstAt: Date; last: number; lastAt: Date }>([
    { $match: { vehicleId: { $in: vehicles.map((v) => v._id) }, odometerKm: { $gt: 0 } } }, { $sort: { createdAt: 1 } },
    { $group: { _id: '$vehicleId', first: { $first: '$odometerKm' }, firstAt: { $first: '$createdAt' }, last: { $last: '$odometerKm' }, lastAt: { $last: '$createdAt' } } },
  ]);
  const rate = new Map(readings.map((r) => {
    const d = (+r.lastAt - +r.firstAt) / 86_400_000;
    return [String(r._id), d >= 20 && r.last > r.first ? (r.last - r.first) / d : null];
  }));
  const open = new Set((await JobCard.find({ vehicleId: { $in: vehicles.map((v) => v._id) }, status: { $in: OPEN } }, { vehicleId: 1 }).lean()).map((j) => String(j.vehicleId)));
  const now = Date.now();
  const items = vehicles.flatMap((v) => {
    const perDay = rate.get(String(v._id)) ?? null;
    const projectedKm = perDay && v.odometerAt ? Math.round((v.odometerKm ?? 0) + perDay * ((now - +v.odometerAt) / 86_400_000)) : null;
    const byDate = Boolean(v.nextServiceDate && +v.nextServiceDate <= +horizon);
    const byKm = Boolean(v.nextServiceKm && projectedKm != null && projectedKm >= v.nextServiceKm - Math.round((perDay ?? 0) * days));
    if (!byDate && !byKm) return [];
    return [{
      _id: v._id, registrationNo: v.registrationNo, make: v.make, model: v.model, customer: v.customer, customerId: v.customerId, lastServiceAt: v.lastServiceAt,
      nextServiceDate: v.nextServiceDate, nextServiceKm: v.nextServiceKm, odometerKm: v.odometerKm, projectedKm, kmPerDay: perDay ? Math.round(perDay) : null,
      dueBy: byDate && byKm ? 'date_km' : byDate ? 'date' : 'km', overdue: Boolean((v.nextServiceDate && +v.nextServiceDate < now) || (v.nextServiceKm && projectedKm != null && projectedKm >= v.nextServiceKm)),
      lastReminder: v.lastReminder, inWorkshop: open.has(String(v._id)),
    }];
  }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || +(a.nextServiceDate ?? horizon) - +(b.nextServiceDate ?? horizon));
  res.json({ items, days });
});

automobileRouter.post('/workshop/vehicles/:id/reminders', requirePermission('automobile.reminder.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Vehicle');
  const input = parse(z.object({ channel: z.enum(['call', 'sms', 'whatsapp', 'email', 'visit']).default('call'), outcome: z.enum(['booked', 'call_back', 'not_reachable', 'declined', 'serviced_elsewhere']), note: optStr(300), followUpOn: dateOnly.optional() }), req.body);
  const v = await loadVehicle(req, id);
  const at = new Date();
  const [log] = await ServiceReminderLog.create([{ vehicleId: id, registrationNo: v.registrationNo, at, by: req.auth!.userName, channel: input.channel, outcome: input.outcome, note: input.note, followUpOn: input.followUpOn ? atNoon(input.followUpOn) : undefined }]);
  await Vehicle.updateOne({ _id: id }, { $set: { lastReminder: { at, by: req.auth!.userName, outcome: input.outcome, note: input.note } } });
  await audit(req, { action: 'vehicle.reminded', entity: 'vehicle', entityId: id, summary: `Service reminder for ${v.registrationNo}: ${input.outcome.replace('_', ' ')}` });
  res.status(201).json(log);
});

// ---------------------------------------------------------------- workshop jobs

const inspectionSchema = z.array(z.object({ item: z.string().trim().min(2).max(60), result: z.enum(['ok', 'attention', 'replace', 'na']), note: optStr(200) })).max(40);
const complaintsSchema = z.array(z.object({ text: z.string().trim().min(2).max(200), resolved: z.boolean().default(false) })).max(30);
const insuranceSchema = z.object({ insurer: optStr(80), policyNo: optStr(40), claimNo: optStr(40), surveyor: optStr(80), approvedMinor: minor.optional(), status: z.enum(['intimated', 'surveyed', 'approved', 'settled', 'rejected']).optional() });

/** Technicians must work at the job's branch (or not be tied to a branch). */
async function technicianRefs(ids: string[], branchId: Types.ObjectId | string) {
  if (!ids.length) return [];
  const emps = await Employee.find({ _id: { $in: ids }, $or: [{ branchId }, { branchId: null }] }, { name: 1 }).lean();
  if (emps.length !== new Set(ids).size) throw new AppError('VALIDATION_FAILED', 'Choose technicians who work at this branch', { fields: { technicianIds: 'Not at this branch' } });
  return emps.map((e) => ({ employeeId: e._id, name: e.name }));
}

automobileRouter.post('/workshop/jobs', requirePermission('automobile.job.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, vehicleId: objectId, odometerKm: kmInt, fuelLevel: z.enum(['empty', 'quarter', 'half', 'three_quarter', 'full']).optional(),
    complaints: z.array(z.string().trim().min(2).max(200)).min(1, 'Record at least one complaint').max(30), inspection: inspectionSchema.default([]),
    technicianIds: z.array(objectId).max(6).default([]), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), promisedAt: z.string().optional(),
    /** Taken at intake as a customer receipt on account (cash unless `advanceMethod` says otherwise); applied at delivery. */
    advanceMinor: minor.default(0), advanceMethod: z.enum(ADVANCE_METHODS).default('cash'), advanceReference: optStr(80),
    insurance: insuranceSchema.optional(), notes: optStr(300),
  }), req.body);
  const v = await loadVehicle(req, input.vehicleId);
  if (input.advanceMinor > 0 && !(await ctxFrom(req)).can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Collecting an advance needs billing access', { permission: 'pos.sale.create' });
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (input.odometerKm < (v.odometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Odometer is lower than the last recorded reading (${(v.odometerKm ?? 0).toLocaleString('en-IN')} km)`, { fields: { odometerKm: 'Lower than last reading' } });
  const open = await JobCard.findOne({ vehicleId: v._id, status: { $in: OPEN } }, { number: 1 }).lean();
  if (open) throw new AppError('CONFLICT', `${v.registrationNo} already has an open job (${open.number})`, { jobId: open._id });
  const technicians = await technicianRefs(input.technicianIds, input.branchId);
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  if (!branch) throw notFound('Branch');
  const promised = input.promisedAt ? new Date(input.promisedAt) : undefined;
  const j = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'JOB', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await JobCard.create([{
      number, branchId: input.branchId, customerId: v.customerId, customer: v.customer, vehicleId: v._id,
      asset: { kind: 'Vehicle', brand: v.make, model: [v.model, v.variant].filter(Boolean).join(' '), registrationNo: v.registrationNo, serialNo: v.vin ?? undefined, notes: input.notes },
      complaint: input.complaints.join('; '), complaints: input.complaints.map((text) => ({ text, resolved: false })), inspection: input.inspection,
      odometerKm: input.odometerKm, fuelLevel: input.fuelLevel, technicians, technician: technicians[0]?.name, priority: input.priority, promisedAt: promised && !isNaN(+promised) ? promised : undefined,
      advanceMinor: 0, insurance: input.insurance, parts: [], labour: [], estimateMinor: 0,
      estimate: { status: 'draft', revision: 1, log: [{ action: 'opened', at: new Date(), by: req.auth!.userName, amountMinor: 0 }] },
      history: [{ status: 'open', at: new Date(), by: req.auth!.userName, note: `Odometer ${input.odometerKm.toLocaleString('en-IN')} km` }], createdBy: req.auth!.userId,
    }], { session });
    await Vehicle.updateOne({ _id: v._id }, { $set: { odometerKm: input.odometerKm, odometerAt: new Date() } }, { session });
    if (input.advanceMinor > 0) {
      const fresh = (await JobCard.findById(x!._id, null, { session }).lean())!;
      const k = `intake:${key ?? x!._id}`;
      const posted = await postAdvanceReceipt(ctx, fresh, 'job', { amountMinor: input.advanceMinor, method: input.advanceMethod, reference: input.advanceReference, key: k });
      if (posted) await JobCard.updateOne({ _id: x!._id }, { $push: { advances: posted.entry }, $inc: { advanceMinor: input.advanceMinor } }, { session });
    }
    return (await JobCard.findById(x!._id, null, { session }).lean())!;
  });
  await audit(req, { action: 'job.created', entity: 'jobCard', entityId: j._id, summary: `Workshop job ${j.number} for ${v.registrationNo} at ${input.odometerKm} km${input.advanceMinor ? `, advance ₹${(input.advanceMinor / 100).toFixed(2)} (${input.advanceMethod})` : ''}` });
  res.status(201).json(j);
});

automobileRouter.get('/workshop/board', requirePermission('automobile.job.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchScope(req), vehicleId: { $ne: null }, status: { $in: OPEN }, ...search(req, ['number', 'asset.registrationNo', 'customer.name', 'customer.phone', 'asset.model']) };
  const items = await JobCard.find(filter, { number: 1, status: 1, customer: 1, asset: 1, vehicleId: 1, odometerKm: 1, complaints: 1, technicians: 1, priority: 1, promisedAt: 1, estimateMinor: 1, estimate: 1, parts: 1, labour: 1, createdAt: 1, insurance: 1 }).sort({ promisedAt: 1, createdAt: 1 }).limit(300).lean();
  const now = Date.now();
  const since = new Date(now - 30 * 86_400_000);
  const delivered = await JobCard.countDocuments({ ...branchScope(req), vehicleId: { $ne: null }, status: 'delivered', updatedAt: { $gte: since } });
  res.json({
    items: items.map((j) => ({
      _id: j._id, number: j.number, status: j.status, customer: j.customer, asset: j.asset, vehicleId: j.vehicleId, odometerKm: j.odometerKm, complaints: j.complaints, technicians: j.technicians, priority: j.priority,
      promisedAt: j.promisedAt, estimateMinor: j.estimateMinor, estimate: { status: j.estimate?.status, approvedMinor: j.estimate?.approvedMinor }, createdAt: (j as { createdAt?: Date }).createdAt, insurance: Boolean(j.insurance?.claimNo),
      partsPending: j.parts.filter((p) => !p.issuedAt).length, partsIssued: j.parts.filter((p) => p.issuedAt).length, labourHoursMilli: j.labour.reduce((a, l) => a + (l.hoursMilli ?? 0), 0),
      overdue: Boolean(j.promisedAt && +j.promisedAt < now && j.status !== 'ready'),
    })),
    deliveredLast30: delivered,
  });
});

/**
 * Free stock at the branch's stock location for this job: on hand less everything reserved there
 * (parts issued to open jobs, confirmed online orders), with this job's own holds added back.
 */
async function availability(branchId: Types.ObjectId, productIds: Types.ObjectId[], exceptJob?: Types.ObjectId) {
  if (!productIds.length) return new Map<string, number>();
  const ctx = { settings: {} } as never;
  const { warehouse } = await branchContext(ctx, String(branchId));
  const [free, own] = await Promise.all([
    freeStock({}, warehouse._id, productIds),
    exceptJob ? StockReservation.find({ orderId: exceptJob, status: 'active' }, { productId: 1, qtyMilli: 1 }).lean() : [],
  ]);
  const ownBy = new Map<string, number>();
  for (const r of own) ownBy.set(String(r.productId), (ownBy.get(String(r.productId)) ?? 0) + r.qtyMilli);
  return new Map(productIds.map((id) => [String(id), (free.get(String(id))?.free ?? 0) + (ownBy.get(String(id)) ?? 0)]));
}

async function loadJob(req: Request) {
  const j = await JobCard.findOne({ _id: idParam(req, 'id', 'Job'), vehicleId: { $ne: null }, ...branchScope(req) }).lean();
  if (!j) throw notFound('Workshop job');
  return j;
}

automobileRouter.get('/workshop/jobs/:id', requirePermission('automobile.job.view'), async (req, res) => {
  const j = await loadJob(req);
  const [v, settings, products] = await Promise.all([
    Vehicle.findById(j.vehicleId).lean(),
    workshopSettings(),
    Product.find({ _id: { $in: j.parts.map((p) => p.productId) } }, { name: 1, sku: 1, trackInventory: 1, kind: 1, warrantyMonths: 1 }).lean(),
  ]);
  const avail = await availability(j.branchId, j.parts.map((p) => p.productId!).filter(Boolean), j._id);
  const prior = await JobCard.find({ vehicleId: j.vehicleId, _id: { $ne: j._id }, status: 'delivered' }, { number: 1, invoiceNumber: 1, odometerKm: 1, history: 1, parts: 1, labour: 1 }).sort({ createdAt: -1 }).limit(30).lean();
  res.json({ job: j, vehicle: v, settings, stock: Object.fromEntries(avail), products, warranties: activeWarranties(prior, v?.odometerKm ?? 0) });
});

/** The service line workshop labour is billed on (same product the job-card delivery falls back to). GST rate and SAC are editable in Products. */
async function labourProductId() {
  const found = await Product.findOne({ sku: 'SRV-LABOUR' }, { _id: 1 }).lean();
  if (found) return found._id;
  const [p] = await Product.create([{ name: 'Labour charges', sku: 'SRV-LABOUR', kind: 'service', unit: 'hr', taxRate: 1800, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: '998714' }]);
  return p!._id;
}

const labourInput = z.object({
  productId: objectId.optional(), name: z.string().trim().min(2).max(80), hoursMilli: qtyMilli, unitPriceMinor: minor, technicianId: objectId.optional(),
  warrantyCovered: z.boolean().default(false), warrantyMonths: z.number().int().min(0).max(60).optional(), warrantyKm: z.number().int().min(0).max(200_000).optional(),
});

/** Applies an estimate change: a sent estimate goes back to draft; an approved one does if the amount rises. */
function estimateAfterChange(j: { estimate?: { status?: string | null; approvedMinor?: number | null; revision?: number | null } | null }, newMinor: number, by: string) {
  const st = j.estimate?.status ?? 'draft';
  const reopen = st === 'sent' || st === 'rejected' || (st === 'approved' && newMinor > (j.estimate?.approvedMinor ?? 0));
  if (!reopen) return {};
  return {
    set: { 'estimate.status': 'draft', 'estimate.revision': (j.estimate?.revision ?? 1) + 1 },
    log: { action: st === 'approved' ? 'additional_work' : 'revised', at: new Date(), by, amountMinor: newMinor },
  };
}

automobileRouter.patch('/workshop/jobs/:id', requirePermission('automobile.job.edit'), async (req, res) => {
  const input = parse(z.object({
    complaints: complaintsSchema.optional(), inspection: inspectionSchema.optional(), diagnosis: optStr(1000), technicianIds: z.array(objectId).max(6).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), promisedAt: z.string().optional(), insurance: insuranceSchema.optional(),
    nextService: z.object({ dueDate: dateOnly.optional(), dueKm: kmInt.optional() }).optional(), labour: z.array(labourInput).max(50).optional(),
  }), req.body);
  const j = await loadJob(req);
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const set: Record<string, unknown> = {};
  for (const k of ['complaints', 'inspection', 'diagnosis', 'priority', 'insurance'] as const) if (input[k] !== undefined) set[k] = input[k];
  if (input.complaints) set.complaint = input.complaints.map((c) => c.text).join('; ');
  if (input.promisedAt) set.promisedAt = new Date(input.promisedAt);
  if (input.nextService) set.nextService = { dueDate: input.nextService.dueDate ? atNoon(input.nextService.dueDate) : undefined, dueKm: input.nextService.dueKm };
  if (input.technicianIds) {
    const t = await technicianRefs(input.technicianIds, j.branchId);
    Object.assign(set, { technicians: t, technician: t[0]?.name });
  }
  const push: Record<string, unknown> = {};
  if (input.labour) {
    const techIds = [...new Set(input.labour.map((l) => l.technicianId).filter(Boolean) as string[])];
    const techs = new Map((await technicianRefs(techIds, j.branchId)).map((t) => [String(t.employeeId), t.name]));
    const fallback = input.labour.some((l) => !l.productId) ? await labourProductId() : undefined;
    const labour = input.labour.map((l) => ({ ...l, productId: l.productId ?? fallback, technician: l.technicianId ? techs.get(l.technicianId) : undefined }));
    const newMinor = chargeableEstimate(j.parts, labour);
    Object.assign(set, { labour, estimateMinor: newMinor });
    const ch = estimateAfterChange(j, newMinor, req.auth!.userName);
    if (ch.set) { Object.assign(set, ch.set); push['estimate.log'] = ch.log; }
  }
  const out = await JobCard.findOneAndUpdate({ _id: j._id, status: j.status }, { $set: set, ...(Object.keys(push).length ? { $push: push } : {}) }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  res.json(out);
});

automobileRouter.post('/workshop/jobs/:id/parts', requirePermission('automobile.job.edit'), async (req, res) => {
  const input = parse(z.object({
    productId: objectId, qtyMilli, unitPriceMinor: minor.optional(), warrantyCovered: z.boolean().default(false),
    warrantyMonths: z.number().int().min(0).max(60).optional(), warrantyKm: z.number().int().min(0).max(200_000).optional(),
  }), req.body);
  const j = await loadJob(req);
  if (['delivered', 'cancelled', 'ready'].includes(j.status)) throw new AppError('INVALID_STATE', j.status === 'ready' ? 'Move the job back to in repair to add parts' : 'This job is closed');
  const p = await Product.findOne({ _id: input.productId, status: 'active' }).lean();
  if (!p) throw notFound('Part');
  if (p.tracking === 'serial') throw new AppError('VALIDATION_FAILED', `${p.name} is serial-tracked; sell it at the counter with its serial number`);
  if (input.unitPriceMinor !== undefined && input.unitPriceMinor !== (p.salePriceMinor ?? 0) && !(await ctxFrom(req)).can('catalog.price.edit')) {
    throw new AppError('FORBIDDEN', 'You cannot change the price of a part', { permission: 'catalog.price.edit' });
  }
  const line = { productId: p._id, name: p.name, qtyMilli: input.qtyMilli, unitPriceMinor: input.unitPriceMinor ?? p.salePriceMinor ?? 0, warrantyCovered: input.warrantyCovered, warrantyMonths: input.warrantyMonths ?? p.warrantyMonths ?? undefined, warrantyKm: input.warrantyKm };
  const parts = [...j.parts, line];
  const newMinor = chargeableEstimate(parts, j.labour);
  const ch = estimateAfterChange(j, newMinor, req.auth!.userName);
  const out = await JobCard.findOneAndUpdate({ _id: j._id, status: j.status }, { $push: { parts: line, ...(ch.log ? { 'estimate.log': ch.log } : {}) }, $set: { estimateMinor: newMinor, ...(ch.set ?? {}) } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  res.status(201).json(out);
});

automobileRouter.delete('/workshop/jobs/:id/parts/:index', requirePermission('automobile.job.edit'), async (req, res) => {
  const j = await loadJob(req);
  const i = Number(req.params.index);
  const part = Number.isInteger(i) ? j.parts[i] : undefined;
  if (!part) throw notFound('Part line');
  if (part.issuedAt) throw new AppError('INVALID_STATE', 'Return the part to stock before removing it');
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const parts = j.parts.filter((_, k) => k !== i);
  const out = await JobCard.findOneAndUpdate({ _id: j._id, parts: j.parts }, { $set: { parts, estimateMinor: chargeableEstimate(parts, j.labour) } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  res.json(out);
});

/**
 * Issues a part from the stores to the job. Stock leaves the books when the job is delivered and
 * invoiced (the same moment the customer is charged); until then the issued quantity is a stock
 * reservation, so no other job, the billing counter or any other sale can take it.
 */
automobileRouter.post('/workshop/jobs/:id/parts/:index/issue', requirePermission('automobile.job.edit'), async (req, res) => {
  const j = await loadJob(req);
  const i = Number(req.params.index);
  const part = Number.isInteger(i) ? j.parts[i] : undefined;
  if (!part) throw notFound('Part line');
  if (!['in_progress', 'awaiting_parts'].includes(j.status)) throw new AppError('INVALID_STATE', j.estimate?.status !== 'approved' ? 'Parts are issued after the customer approves the estimate' : 'Start the repair before issuing parts');
  if (part.issuedAt) throw new AppError('INVALID_STATE', 'This part is already issued');
  if (j.estimate?.status !== 'approved') throw new AppError('INVALID_STATE', 'The revised estimate is waiting for the customer\'s approval');
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const { warehouse } = await branchContext(ctx, String(j.branchId));
    // The part is reserved at the branch's stock location: the counter and any other sale cannot sell it.
    await reserve(ctx, { kind: 'job_card', holderId: j._id, label: `job ${j.number}`, warehouseId: warehouse._id, productId: part.productId as Types.ObjectId, qtyMilli: part.qtyMilli ?? 0, productName: part.name ?? undefined });
    const x = await JobCard.findOneAndUpdate({ _id: j._id, [`parts.${i}.productId`]: part.productId, [`parts.${i}.issuedAt`]: null }, { $set: { [`parts.${i}.issuedAt`]: new Date(), [`parts.${i}.issuedBy`]: req.auth!.userName } }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('CONFLICT', 'The job changed; reload');
    return x;
  });
  await audit(req, { action: 'job.part_issued', entity: 'jobCard', entityId: j._id, summary: `${j.number}: issued ${(part.qtyMilli ?? 0) / 1000} × ${part.name}` });
  res.json(out);
});

automobileRouter.post('/workshop/jobs/:id/parts/:index/return', requirePermission('automobile.job.edit'), async (req, res) => {
  const j = await loadJob(req);
  const i = Number(req.params.index);
  const part = Number.isInteger(i) ? j.parts[i] : undefined;
  if (!part) throw notFound('Part line');
  if (!part.issuedAt) throw new AppError('INVALID_STATE', 'This part was not issued');
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const out = await inTransaction(async (session) => {
    const x = await JobCard.findOneAndUpdate({ _id: j._id, [`parts.${i}.issuedAt`]: part.issuedAt }, { $unset: { [`parts.${i}.issuedAt`]: 1, [`parts.${i}.issuedBy`]: 1 } }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('CONFLICT', 'The job changed; reload');
    await endHolds(await ctxFrom(req, session), j._id, 'released', { productId: part.productId as Types.ObjectId, qtyMilli: part.qtyMilli ?? undefined });
    return x;
  });
  await audit(req, { action: 'job.part_returned', entity: 'jobCard', entityId: j._id, summary: `${j.number}: returned ${part.name} to stores` });
  res.json(out);
});

const ESTIMATE_FLOW: Record<string, Record<string, string>> = {
  send: { draft: 'sent' }, approve: { sent: 'approved' }, reject: { sent: 'rejected' }, revise: { rejected: 'draft', approved: 'draft', sent: 'draft' },
};

/** Estimate approval: draft → sent → approved | rejected; revising returns it to draft. Work cannot start until approved. */
automobileRouter.post('/workshop/jobs/:id/estimate', (req, res, next) => requirePermission(['approve', 'reject'].includes(req.body?.action) ? 'automobile.estimate.approve' : 'automobile.job.edit')(req, res, next), async (req, res) => {
  const input = parse(z.object({ action: z.enum(['send', 'approve', 'reject', 'revise']), decidedBy: optStr(120), via: z.enum(['in_person', 'phone', 'whatsapp', 'sms', 'email']).optional(), note: optStr(300) }), req.body);
  const j = await loadJob(req);
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const from = j.estimate?.status ?? 'draft';
  const to = ESTIMATE_FLOW[input.action]![from];
  if (!to) throw new AppError('INVALID_STATE', `Cannot ${input.action} an estimate that is ${from}`, { estimateStatus: from });
  if (input.action === 'send' && !j.parts.length && !j.labour.length) throw new AppError('VALIDATION_FAILED', 'Add parts or labour to the estimate before sending it');
  if (['approve', 'reject'].includes(input.action) && (!input.decidedBy || !input.via)) throw new AppError('VALIDATION_FAILED', 'Record who decided and how', { fields: { ...(input.decidedBy ? {} : { decidedBy: 'Required' }), ...(input.via ? {} : { via: 'Required' }) } });
  if (input.action === 'reject' && !input.note) throw new AppError('VALIDATION_FAILED', 'Note why the customer declined', { fields: { note: 'Required' } });
  const now = new Date();
  const set: Record<string, unknown> = { 'estimate.status': to };
  if (input.action === 'send') Object.assign(set, { 'estimate.sentAt': now, 'estimate.sentMinor': j.estimateMinor });
  if (input.action === 'approve' || input.action === 'reject') Object.assign(set, { 'estimate.decidedAt': now, 'estimate.decidedBy': input.decidedBy, 'estimate.via': input.via, 'estimate.note': input.note, 'estimate.recordedBy': req.auth!.userName });
  if (input.action === 'approve') set['estimate.approvedMinor'] = j.estimateMinor;
  if (input.action === 'revise') set['estimate.revision'] = (j.estimate?.revision ?? 1) + 1;
  const push: Record<string, unknown> = { 'estimate.log': { action: input.action, at: now, by: input.decidedBy ? `${input.decidedBy} (recorded by ${req.auth!.userName})` : req.auth!.userName, amountMinor: j.estimateMinor, note: input.note } };
  // Sending the estimate means the vehicle is diagnosed.
  if (input.action === 'send' && j.status === 'open') {
    Object.assign(set, { status: 'diagnosed' });
    push.history = { status: 'diagnosed', at: now, by: req.auth!.userName, note: 'Estimate sent to customer' };
  }
  const out = await JobCard.findOneAndUpdate({ _id: j._id, 'estimate.status': j.estimate?.status ?? null, status: j.status }, { $set: set, $push: push }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  await audit(req, { action: `estimate.${input.action}`, entity: 'jobCard', entityId: j._id, summary: `${j.number} estimate ${to} at ₹${(j.estimateMinor / 100).toFixed(2)}${input.decidedBy ? ` by ${input.decidedBy}` : ''}` });
  res.json(out);
});

/** The estimate with GST as the invoice will compute it (nothing is created). */
automobileRouter.get('/workshop/jobs/:id/quote', requirePermission('automobile.estimate.view'), async (req, res) => {
  const j = await loadJob(req);
  const lines = workshopInvoiceLines(j, j.labour.some((l) => !l.productId) ? String(await labourProductId()) : '');
  if (!lines.length) {
    res.json({ subtotalMinor: 0, discountMinor: 0, taxableMinor: 0, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, taxMinor: 0, roundOffMinor: 0, totalMinor: 0, interState: false });
    return;
  }
  res.json(await quoteSale(await ctxFrom(req), { branchId: String(j.branchId), customerId: j.customerId ? String(j.customerId) : undefined, lines }));
});
