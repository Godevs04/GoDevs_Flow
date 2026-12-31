/**
 * Automobile workshop: vehicle register with service history, workshop jobs opened from a vehicle
 * (intake odometer, complaints and inspection checklists), estimate approval, parts issued from
 * stock, technicians and labour hours, warranty, insurance claim details and service reminders.
 *
 * Jobs are service job cards: status moves, delivery and billing use /jobs/:id/status and
 * /jobs/:id/deliver (services pack), which apply the workshop rules in workshop.service.ts. Job card
 * reads and writes go through job-store.ts.
 */
import { gstRule } from '@godevsflow/shared/billing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { assertPriceMrp } from '../catalog/mrp';
import { db, inTransaction } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchOrOrgWide, branchScope, page, search, searchText, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, uuid, optStr, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { endHolds, freeStock, reserve } from '../inventory/reservations.service';
import { ADVANCE_METHODS, postAdvanceReceipt } from '../sales/advances.service';
import { branchContext, quoteSale } from '../sales/sales.service';
import { type LabourInput, type PartInput, type WorkshopJob, workshopJobs } from './job-store';
import { vehicleView } from './views';
import { chargeableEstimate, workshopInvoiceLines, workshopSettings } from './workshop.service';

export const FUELS = ['petrol', 'diesel', 'cng', 'lpg', 'electric', 'hybrid'] as const;

export const automobileRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const normReg = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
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
  await db().workshopSettings.upsert({ where: { organizationId: req.auth!.organizationId }, update: input, create: input });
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
  const items = await db().employee.findMany({
    where: { status: { in: ['active', 'on_notice'] }, ...staffScope(req), ...(typeof req.query.department === 'string' ? { department: req.query.department } : {}) },
    select: { id: true, name: true, designation: true, department: true, branchId: true }, orderBy: { name: 'asc' },
  });
  res.json({ items });
});

/** The register of the user's branches (vehicles registered without a branch are visible to all-branch users only). */
const vehicleScope = (req: Request) => branchOrOrgWide(req);
async function loadVehicle(req: Request, id: string) {
  const v = await db().vehicle.findFirst({ where: { id, ...vehicleScope(req) } });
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
  customerId: uuid.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
  insurer: optStr(80), insuranceExpiry: dateOnly.optional(), nextServiceDate: dateOnly.optional(), nextServiceKm: kmInt.optional(), notes: optStr(500), branchId: uuid.optional(),
});

async function ownerFor(input: { customerId?: string; customer?: { name?: string; phone?: string } }) {
  if (input.customerId) {
    const c = await db().customer.findFirst({ where: { id: input.customerId } });
    if (!c) throw notFound('Customer');
    return c;
  }
  if (!input.customer?.name) throw new AppError('VALIDATION_FAILED', 'Choose or enter the owner', { fields: { customer: 'Required' } });
  if (input.customer.phone) {
    const c = await db().customer.findFirst({ where: { phone: input.customer.phone } });
    if (c) return c;
  }
  return db().customer.create({ data: { name: input.customer.name, phone: input.customer.phone } });
}

automobileRouter.get('/workshop/vehicles', requirePermission('automobile.vehicle.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const q = searchText(req);
  const text = search(req, ['registrationNo', 'make', 'model', 'customerName', 'customerPhone', 'vin']) as { OR?: object[] };
  // "TN 39-AK" finds TN39AK4521: registrations are stored without spaces or dashes.
  if (text.OR && normReg(q).length >= 3) text.OR.push({ registrationNo: { contains: normReg(q) } });
  const customerId = uid(req.query.customerId);
  const where = { archivedAt: null, AND: [vehicleScope(req), text], ...(customerId ? { customerId } : {}) };
  const [items, total] = await Promise.all([
    db().vehicle.findMany({ where, orderBy: { updatedAt: 'desc' }, skip, take: limit }),
    db().vehicle.count({ where }),
  ]);
  const ids = items.map((v) => v.id);
  const [open, visits] = await Promise.all([workshopJobs.openFor(ids), workshopJobs.deliveredCounts(ids)]);
  const openBy = new Map(open.map((j) => [j.vehicleId, { id: j.id, number: j.number, status: j.status }]));
  res.json({ items: items.map((v) => ({ ...vehicleView(v), openJob: openBy.get(v.id) ?? null, visits: visits.get(v.id) ?? 0 })), total, page: p, limit });
});

automobileRouter.post('/workshop/vehicles', requirePermission('automobile.vehicle.create'), async (req, res) => {
  const input = parse(vehicleSchema, req.body);
  const c = await ownerFor(input);
  const { customer: _owner, customerId: _cid, insuranceExpiry, nextServiceDate, ...rest } = input;
  try {
    const v = await db().vehicle.create({
      data: {
        ...rest, branchId: vehicleBranch(req, input.branchId), registrationNo: normReg(input.registrationNo), vin: input.vin?.toUpperCase(), engineNo: input.engineNo?.toUpperCase(),
        customerId: c.id, customerName: c.name, customerPhone: c.phone,
        insuranceExpiry: insuranceExpiry ? atNoon(insuranceExpiry) : undefined, nextServiceDate: nextServiceDate ? atNoon(nextServiceDate) : undefined, odometerAt: input.odometerKm ? new Date() : undefined,
      },
    });
    await audit(req, { action: 'vehicle.created', entity: 'vehicle', entityId: v.id, summary: `Vehicle ${v.registrationNo} (${input.make} ${input.model}) for ${c.name}` });
    res.status(201).json(vehicleView(v));
  } catch (e) {
    if (isDuplicateKey(e)) {
      const mine = await db().vehicle.findFirst({ where: { registrationNo: normReg(input.registrationNo), ...vehicleScope(req) }, select: { id: true } });
      throw new AppError('CONFLICT', `${normReg(input.registrationNo)} is already in the vehicle register${mine ? '' : ' of another branch'}`, { fields: { registrationNo: 'Already registered' } });
    }
    throw e;
  }
});

automobileRouter.patch('/workshop/vehicles/:id', requirePermission('automobile.vehicle.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Vehicle');
  const input = parsePatch(vehicleSchema.partial(), req.body);
  const v = await loadVehicle(req, id);
  if (input.branchId) vehicleBranch(req, input.branchId);
  const { customer: _owner, customerId: _cid, insuranceExpiry, nextServiceDate, ...rest } = input;
  const data: Record<string, unknown> = { ...rest };
  if (input.registrationNo) data.registrationNo = normReg(input.registrationNo);
  if (input.vin) data.vin = input.vin.toUpperCase();
  if (input.engineNo) data.engineNo = input.engineNo.toUpperCase();
  if (input.customerId || input.customer?.name) {
    const c = await ownerFor(input);
    Object.assign(data, { customerId: c.id, customerName: c.name, customerPhone: c.phone });
  }
  if (input.odometerKm != null && input.odometerKm < (v.odometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Odometer cannot go below the last reading (${v.odometerKm} km)`, { fields: { odometerKm: 'Lower than last reading' } });
  if (insuranceExpiry) data.insuranceExpiry = atNoon(insuranceExpiry);
  if (nextServiceDate) data.nextServiceDate = atNoon(nextServiceDate);
  try {
    const out = await db().vehicle.update({ where: { id }, data });
    await audit(req, { action: 'vehicle.updated', entity: 'vehicle', entityId: id, summary: `Vehicle ${out.registrationNo} updated` });
    res.json(vehicleView(out));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'Another vehicle has this registration number', { fields: { registrationNo: 'Already registered' } });
    throw e;
  }
});

/** Warranty still running on parts and labour from delivered jobs (by date, and by km when the odometer is known). */
function activeWarranties(jobs: Pick<WorkshopJob, 'id' | 'number' | 'invoiceNumber' | 'odometerKm' | 'history' | 'parts' | 'labour'>[], currentKm: number) {
  const out: { jobId: string; jobNumber: string; invoiceNumber?: string | null; item: string; kind: 'part' | 'labour'; until?: Date; untilKm?: number }[] = [];
  const now = Date.now();
  for (const j of jobs) {
    const delivered = j.history.find((h) => h.status === 'delivered')?.at;
    if (!delivered) continue;
    for (const [kind, lines] of [['part', j.parts], ['labour', j.labour]] as const) {
      for (const l of lines as (PartInput | LabourInput)[]) {
        if (l.warrantyCovered || (!l.warrantyMonths && !l.warrantyKm)) continue;
        const until = l.warrantyMonths ? new Date(new Date(delivered).setMonth(new Date(delivered).getMonth() + l.warrantyMonths)) : undefined;
        const untilKm = l.warrantyKm && j.odometerKm ? j.odometerKm + l.warrantyKm : undefined;
        if (until && +until < now) continue;
        if (untilKm && currentKm > untilKm) continue;
        out.push({ jobId: j.id, jobNumber: j.number, invoiceNumber: j.invoiceNumber, item: l.name ?? '', kind, until, untilKm });
      }
    }
  }
  return out;
}

automobileRouter.get('/workshop/vehicles/:id', requirePermission('automobile.vehicle.view'), async (req, res) => {
  const v = await loadVehicle(req, idParam(req, 'id', 'Vehicle'));
  const [jobs, reminders] = await Promise.all([
    workshopJobs.ofVehicle(v.id, { limit: 100 }),
    db().serviceReminderLog.findMany({ where: { vehicleId: v.id }, orderBy: { at: 'desc' }, take: 20 }),
  ]);
  res.json({ vehicle: vehicleView(v), jobs, warranties: activeWarranties(jobs, v.odometerKm ?? 0), reminders });
});

// ---------------------------------------------------------------- reminders

/**
 * Vehicles due for service within `days` by date, or by km where the odometer is projected from the
 * vehicle's own readings (average km/day between its first and latest recorded visit).
 */
automobileRouter.get('/workshop/reminders', requirePermission('automobile.reminder.view'), async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const horizon = new Date(Date.now() + days * 86_400_000);
  const vehicles = await db().vehicle.findMany({ where: { archivedAt: null, AND: [vehicleScope(req), { OR: [{ nextServiceDate: { not: null } }, { nextServiceKm: { not: null } }] }] }, take: 2000 });
  const ids = vehicles.map((v) => v.id);
  const readings = await workshopJobs.odometerReadings(ids);
  const rate = new Map(readings.map((r) => {
    const d = (+r.lastAt - +r.firstAt) / 86_400_000;
    return [r.vehicleId, d >= 20 && r.last > r.first ? (r.last - r.first) / d : null];
  }));
  const open = new Set((await workshopJobs.openFor(ids)).map((j) => j.vehicleId));
  const now = Date.now();
  const items = vehicles.flatMap((v) => {
    const perDay = rate.get(v.id) ?? null;
    const projectedKm = perDay && v.odometerAt ? Math.round((v.odometerKm ?? 0) + perDay * ((now - +v.odometerAt) / 86_400_000)) : null;
    const byDate = Boolean(v.nextServiceDate && +v.nextServiceDate <= +horizon);
    const byKm = Boolean(v.nextServiceKm && projectedKm != null && projectedKm >= v.nextServiceKm - Math.round((perDay ?? 0) * days));
    if (!byDate && !byKm) return [];
    const view = vehicleView(v);
    return [{
      id: v.id, registrationNo: v.registrationNo, make: v.make, model: v.model, customer: view.customer, customerId: v.customerId, lastServiceAt: v.lastServiceAt,
      nextServiceDate: v.nextServiceDate, nextServiceKm: v.nextServiceKm, odometerKm: v.odometerKm, projectedKm, kmPerDay: perDay ? Math.round(perDay) : null,
      dueBy: byDate && byKm ? 'date_km' : byDate ? 'date' : 'km', overdue: Boolean((v.nextServiceDate && +v.nextServiceDate < now) || (v.nextServiceKm && projectedKm != null && projectedKm >= v.nextServiceKm)),
      lastReminder: view.lastReminder, inWorkshop: open.has(v.id),
    }];
  }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || +(a.nextServiceDate ?? horizon) - +(b.nextServiceDate ?? horizon));
  res.json({ items, days });
});

automobileRouter.post('/workshop/vehicles/:id/reminders', requirePermission('automobile.reminder.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Vehicle');
  const input = parse(z.object({ channel: z.enum(['call', 'sms', 'whatsapp', 'email', 'visit']).default('call'), outcome: z.enum(['booked', 'call_back', 'not_reachable', 'declined', 'serviced_elsewhere']), note: optStr(300), followUpOn: dateOnly.optional() }), req.body);
  const v = await loadVehicle(req, id);
  const at = new Date();
  const by = req.auth!.userName;
  const log = await inTransaction(async () => {
    const x = await db().serviceReminderLog.create({ data: { vehicleId: id, registrationNo: v.registrationNo, at, by, channel: input.channel, outcome: input.outcome, note: input.note, followUpOn: input.followUpOn ? atNoon(input.followUpOn) : undefined } });
    await db().vehicle.update({ where: { id }, data: { lastReminderAt: at, lastReminderBy: by, lastReminderOutcome: input.outcome, lastReminderNote: input.note ?? null } });
    return x;
  });
  await audit(req, { action: 'vehicle.reminded', entity: 'vehicle', entityId: id, summary: `Service reminder for ${v.registrationNo}: ${input.outcome.replace('_', ' ')}` });
  res.status(201).json(log);
});

// ---------------------------------------------------------------- workshop jobs

const inspectionSchema = z.array(z.object({ item: z.string().trim().min(2).max(60), result: z.enum(['ok', 'attention', 'replace', 'na']), note: optStr(200) })).max(40);
const complaintsSchema = z.array(z.object({ text: z.string().trim().min(2).max(200), resolved: z.boolean().default(false) })).max(30);
const insuranceSchema = z.object({ insurer: optStr(80), policyNo: optStr(40), claimNo: optStr(40), surveyor: optStr(80), approvedMinor: minor.optional(), status: z.enum(['intimated', 'surveyed', 'approved', 'settled', 'rejected']).optional() });

/** Technicians must work at the job's branch (or not be tied to a branch). */
async function technicianRefs(ids: string[], branchId: string) {
  if (!ids.length) return [];
  const emps = await db().employee.findMany({ where: { id: { in: ids }, OR: [{ branchId }, { branchId: null }] }, select: { id: true, name: true } });
  if (emps.length !== new Set(ids).size) throw new AppError('VALIDATION_FAILED', 'Choose technicians who work at this branch', { fields: { technicianIds: 'Not at this branch' } });
  return emps.map((e) => ({ employeeId: e.id, name: e.name }));
}

automobileRouter.post('/workshop/jobs', requirePermission('automobile.job.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: uuid, vehicleId: uuid, odometerKm: kmInt, fuelLevel: z.enum(['empty', 'quarter', 'half', 'three_quarter', 'full']).optional(),
    complaints: z.array(z.string().trim().min(2).max(200)).min(1, 'Record at least one complaint').max(30), inspection: inspectionSchema.default([]),
    technicianIds: z.array(uuid).max(6).default([]), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'), promisedAt: z.string().optional(),
    /** Taken at intake as a customer receipt on account (cash unless `advanceMethod` says otherwise); applied at delivery. */
    advanceMinor: minor.default(0), advanceMethod: z.enum(ADVANCE_METHODS).default('cash'), advanceReference: optStr(80),
    insurance: insuranceSchema.optional(), notes: optStr(300),
  }), req.body);
  const v = await loadVehicle(req, input.vehicleId);
  if (input.advanceMinor > 0 && !(await ctxFrom(req)).can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Collecting an advance needs billing access', { permission: 'pos.sale.create' });
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (input.odometerKm < (v.odometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Odometer is lower than the last recorded reading (${(v.odometerKm ?? 0).toLocaleString('en-IN')} km)`, { fields: { odometerKm: 'Lower than last reading' } });
  const [open] = await workshopJobs.openFor([v.id]);
  if (open) throw new AppError('CONFLICT', `${v.registrationNo} already has an open job (${open.number})`, { jobId: open.id });
  const technicians = await technicianRefs(input.technicianIds, input.branchId);
  const branch = await db().branch.findFirst({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const promised = input.promisedAt ? new Date(input.promisedAt) : undefined;
  const by = req.auth!.userName;
  const j = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const number = await nextNumber('JOB', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const x = await workshopJobs.create({
      number, branchId: input.branchId, customerId: v.customerId, customer: { name: v.customerName, phone: v.customerPhone }, vehicleId: v.id,
      asset: { kind: 'Vehicle', brand: v.make, model: [v.model, v.variant].filter(Boolean).join(' '), registrationNo: v.registrationNo, serialNo: v.vin ?? null, notes: input.notes ?? null },
      complaint: input.complaints.join('; '), complaints: input.complaints.map((text) => ({ text, resolved: false })), inspection: input.inspection,
      odometerKm: input.odometerKm, fuelLevel: input.fuelLevel, technicians, technician: technicians[0]?.name, priority: input.priority, promisedAt: promised && !isNaN(+promised) ? promised : undefined,
      insurance: input.insurance, estimate: { status: 'draft', revision: 1, log: [{ action: 'opened', at: new Date(), by, amountMinor: 0 }] },
      history: [{ status: 'open', at: new Date(), by, note: `Odometer ${input.odometerKm.toLocaleString('en-IN')} km` }], createdBy: req.auth!.userId,
    });
    await db().vehicle.update({ where: { id: v.id }, data: { odometerKm: input.odometerKm, odometerAt: new Date() } });
    if (input.advanceMinor > 0) {
      const posted = await postAdvanceReceipt(ctx, x, 'job', { amountMinor: input.advanceMinor, method: input.advanceMethod, reference: input.advanceReference, key: `intake:${key ?? x.id}` });
      if (posted) return (await workshopJobs.update(x.id, {}, { advance: posted.entry }))!;
    }
    return x;
  });
  await audit(req, { action: 'job.created', entity: 'jobCard', entityId: j.id, summary: `Workshop job ${j.number} for ${v.registrationNo} at ${input.odometerKm} km${input.advanceMinor ? `, advance ₹${(input.advanceMinor / 100).toFixed(2)} (${input.advanceMethod})` : ''}` });
  res.status(201).json(j);
});

automobileRouter.get('/workshop/board', requirePermission('automobile.job.view'), async (req, res) => {
  const items = await workshopJobs.board({ branchWhere: branchScope(req), q: searchText(req), limit: 300 });
  const now = Date.now();
  const delivered = await workshopJobs.countDelivered({ branchWhere: branchScope(req), since: new Date(now - 30 * 86_400_000) });
  res.json({
    items: items.map((j) => ({
      id: j.id, number: j.number, status: j.status, customer: j.customer, asset: j.asset, vehicleId: j.vehicleId, odometerKm: j.odometerKm, complaints: j.complaints, technicians: j.technicians, priority: j.priority,
      promisedAt: j.promisedAt, estimateMinor: j.estimateMinor, estimate: { status: j.estimate?.status, approvedMinor: j.estimate?.approvedMinor }, createdAt: j.createdAt, insurance: Boolean(j.insurance?.claimNo),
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
async function availability(branchId: string, productIds: string[], exceptJob?: string) {
  if (!productIds.length) return new Map<string, number>();
  const ctx = { settings: {} } as never;
  const { warehouse } = await branchContext(ctx, branchId);
  const [free, own] = await Promise.all([
    freeStock(ctx, warehouse.id, productIds),
    exceptJob ? db().stockReservation.findMany({ where: { orderId: exceptJob, status: 'active' }, select: { productId: true, qtyMilli: true } }) : [],
  ]);
  const ownBy = new Map<string, number>();
  for (const r of own) ownBy.set(r.productId, (ownBy.get(r.productId) ?? 0) + r.qtyMilli);
  return new Map(productIds.map((id) => [id, (free.get(id)?.free ?? 0) + (ownBy.get(id) ?? 0)]));
}

async function loadJob(req: Request) {
  const j = await workshopJobs.find(idParam(req, 'id', 'Job'), branchScope(req));
  if (!j) throw notFound('Workshop job');
  return j;
}

automobileRouter.get('/workshop/jobs/:id', requirePermission('automobile.job.view'), async (req, res) => {
  const j = await loadJob(req);
  const productIds = [...new Set(j.parts.map((p) => p.productId).filter((x): x is string => Boolean(x)))];
  const [v, settings, products] = await Promise.all([
    j.vehicleId ? db().vehicle.findFirst({ where: { id: j.vehicleId } }) : null,
    workshopSettings(),
    db().product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, sku: true, trackInventory: true, kind: true, warrantyMonths: true } }),
  ]);
  const avail = await availability(j.branchId, productIds, j.id);
  const prior = j.vehicleId ? await workshopJobs.ofVehicle(j.vehicleId, { status: 'delivered', excludeId: j.id, limit: 30 }) : [];
  res.json({ job: j, vehicle: v ? vehicleView(v) : null, settings, stock: Object.fromEntries(avail), products, warranties: activeWarranties(prior, v?.odometerKm ?? 0) });
});

/** The service line workshop labour is billed on (same product the job-card delivery falls back to). GST rate and SAC are editable in Products. */
async function labourProductId() {
  const found = await db().product.findFirst({ where: { sku: 'SRV-LABOUR' }, select: { id: true } });
  if (found) return found.id;
  try {
    const p = await db().product.create({ data: { name: 'Labour charges', sku: 'SRV-LABOUR', kind: 'service', unit: 'hr', taxRate: gstRule('usual').rate, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: '998714' } });
    return p.id;
  } catch (e) {
    if (!isDuplicateKey(e)) throw e;
    return (await db().product.findFirst({ where: { sku: 'SRV-LABOUR' }, select: { id: true } }))!.id;
  }
}

const labourInput = z.object({
  productId: uuid.optional(), name: z.string().trim().min(2).max(80), hoursMilli: qtyMilli, unitPriceMinor: minor, technicianId: uuid.optional(),
  warrantyCovered: z.boolean().default(false), warrantyMonths: z.number().int().min(0).max(60).optional(), warrantyKm: z.number().int().min(0).max(200_000).optional(),
});

/** Applies an estimate change: a sent estimate goes back to draft; an approved one does if the amount rises. */
function estimateAfterChange(j: WorkshopJob, newMinor: number, by: string) {
  const st = j.estimate?.status ?? 'draft';
  const reopen = st === 'sent' || st === 'rejected' || (st === 'approved' && newMinor > (j.estimate?.approvedMinor ?? 0));
  if (!reopen) return {};
  return {
    estimate: { status: 'draft' as const, revision: (j.estimate?.revision ?? 1) + 1 },
    estimateLog: { action: st === 'approved' ? 'additional_work' : 'revised', at: new Date(), by, amountMinor: newMinor },
  };
}

automobileRouter.patch('/workshop/jobs/:id', requirePermission('automobile.job.edit'), async (req, res) => {
  const input = parse(z.object({
    complaints: complaintsSchema.optional(), inspection: inspectionSchema.optional(), diagnosis: optStr(1000), technicianIds: z.array(uuid).max(6).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), promisedAt: z.string().optional(), insurance: insuranceSchema.optional(),
    nextService: z.object({ dueDate: dateOnly.optional(), dueKm: kmInt.optional() }).optional(), labour: z.array(labourInput).max(50).optional(),
  }), req.body);
  const j = await loadJob(req);
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const set: NonNullable<Parameters<typeof workshopJobs.update>[2]['set']> = {};
  if (input.complaints) Object.assign(set, { complaints: input.complaints, complaint: input.complaints.map((c) => c.text).join('; ') });
  if (input.inspection) set.inspection = input.inspection;
  if (input.diagnosis !== undefined) set.diagnosis = input.diagnosis;
  if (input.priority) set.priority = input.priority;
  if (input.insurance) set.insurance = input.insurance;
  if (input.promisedAt) set.promisedAt = new Date(input.promisedAt);
  if (input.nextService) set.nextService = { dueDate: input.nextService.dueDate ? atNoon(input.nextService.dueDate) : null, dueKm: input.nextService.dueKm ?? null };
  if (input.technicianIds) {
    const t = await technicianRefs(input.technicianIds, j.branchId);
    Object.assign(set, { technicians: t, technician: t[0]?.name ?? null });
  }
  let patch: Parameters<typeof workshopJobs.update>[2] = { set };
  if (input.labour) {
    const techIds = [...new Set(input.labour.map((l) => l.technicianId).filter(Boolean) as string[])];
    const techs = new Map((await technicianRefs(techIds, j.branchId)).map((t) => [t.employeeId, t.name]));
    const fallback = input.labour.some((l) => !l.productId) ? await labourProductId() : undefined;
    const labour: LabourInput[] = input.labour.map((l) => ({
      productId: l.productId ?? fallback ?? null, name: l.name, hoursMilli: l.hoursMilli, unitPriceMinor: l.unitPriceMinor, warrantyCovered: l.warrantyCovered,
      warrantyMonths: l.warrantyMonths ?? null, warrantyKm: l.warrantyKm ?? null, technicianId: l.technicianId ?? null, technician: l.technicianId ? techs.get(l.technicianId) ?? null : null,
    }));
    const newMinor = chargeableEstimate(j.parts, labour);
    set.estimateMinor = newMinor;
    patch = { ...patch, labour, ...estimateAfterChange(j, newMinor, req.auth!.userName) };
  }
  const out = await workshopJobs.update(j.id, { status: j.status }, patch);
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  res.json(out);
});

automobileRouter.post('/workshop/jobs/:id/parts', requirePermission('automobile.job.edit'), async (req, res) => {
  const input = parse(z.object({
    productId: uuid, qtyMilli, unitPriceMinor: minor.optional(), warrantyCovered: z.boolean().default(false),
    warrantyMonths: z.number().int().min(0).max(60).optional(), warrantyKm: z.number().int().min(0).max(200_000).optional(),
  }), req.body);
  const j = await loadJob(req);
  if (['delivered', 'cancelled', 'ready'].includes(j.status)) throw new AppError('INVALID_STATE', j.status === 'ready' ? 'Move the job back to in repair to add parts' : 'This job is closed');
  const p = await db().product.findFirst({ where: { id: input.productId, status: 'active' } });
  if (!p) throw notFound('Part');
  if (p.tracking === 'serial') throw new AppError('VALIDATION_FAILED', `${p.name} is serial-tracked; sell it at the counter with its serial number`);
  if (input.unitPriceMinor !== undefined && input.unitPriceMinor !== (p.salePriceMinor ?? 0) && !(await ctxFrom(req)).can('catalog.price.edit')) {
    throw new AppError('FORBIDDEN', 'You cannot change the price of a part', { permission: 'catalog.price.edit' });
  }
  assertPriceMrp(p, input.unitPriceMinor ?? p.salePriceMinor);
  const line: PartInput = {
    productId: p.id, name: p.name, qtyMilli: input.qtyMilli, unitPriceMinor: input.unitPriceMinor ?? p.salePriceMinor ?? 0, warrantyCovered: input.warrantyCovered,
    warrantyMonths: input.warrantyMonths ?? p.warrantyMonths ?? null, warrantyKm: input.warrantyKm ?? null, issuedAt: null, issuedBy: null,
  };
  const newMinor = chargeableEstimate([...j.parts, line], j.labour);
  const out = await workshopJobs.update(j.id, { status: j.status, partsCount: j.parts.length }, { addPart: line, set: { estimateMinor: newMinor }, ...estimateAfterChange(j, newMinor, req.auth!.userName) });
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  res.status(201).json(out);
});

function partAt(j: WorkshopJob, raw: unknown) {
  const i = Number(raw);
  const part = Number.isInteger(i) ? j.parts[i] : undefined;
  if (!part) throw notFound('Part line');
  return { i, part };
}

automobileRouter.delete('/workshop/jobs/:id/parts/:index', requirePermission('automobile.job.edit'), async (req, res) => {
  const j = await loadJob(req);
  const { i, part } = partAt(j, req.params.index);
  if (part.issuedAt) throw new AppError('INVALID_STATE', 'Return the part to stock before removing it');
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const parts = j.parts.filter((_, k) => k !== i);
  const out = await workshopJobs.update(j.id, { partsCount: j.parts.length, part: { index: i, productId: part.productId, issuedAt: null } }, { parts, set: { estimateMinor: chargeableEstimate(parts, j.labour) } });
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
  const { i, part } = partAt(j, req.params.index);
  if (!['in_progress', 'awaiting_parts'].includes(j.status)) throw new AppError('INVALID_STATE', j.estimate?.status !== 'approved' ? 'Parts are issued after the customer approves the estimate' : 'Start the repair before issuing parts');
  if (part.issuedAt) throw new AppError('INVALID_STATE', 'This part is already issued');
  if (j.estimate?.status !== 'approved') throw new AppError('INVALID_STATE', 'The revised estimate is waiting for the customer\'s approval');
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const { warehouse } = await branchContext(ctx, j.branchId);
    // The part is reserved at the branch's stock location: the counter and any other sale cannot sell it.
    if (part.productId) await reserve(ctx, { kind: 'job_card', holderId: j.id, label: `job ${j.number}`, warehouseId: warehouse.id, productId: part.productId, qtyMilli: part.qtyMilli, productName: part.name ?? undefined });
    const x = await workshopJobs.update(j.id, { part: { index: i, productId: part.productId, issuedAt: null } }, { partIssue: { index: i, issuedAt: new Date(), issuedBy: req.auth!.userName } });
    if (!x) throw new AppError('CONFLICT', 'The job changed; reload');
    return x;
  });
  await audit(req, { action: 'job.part_issued', entity: 'jobCard', entityId: j.id, summary: `${j.number}: issued ${part.qtyMilli / 1000} × ${part.name}` });
  res.json(out);
});

automobileRouter.post('/workshop/jobs/:id/parts/:index/return', requirePermission('automobile.job.edit'), async (req, res) => {
  const j = await loadJob(req);
  const { i, part } = partAt(j, req.params.index);
  if (!part.issuedAt) throw new AppError('INVALID_STATE', 'This part was not issued');
  if (['delivered', 'cancelled'].includes(j.status)) throw new AppError('INVALID_STATE', 'This job is closed');
  const out = await inTransaction(async () => {
    const x = await workshopJobs.update(j.id, { part: { index: i, productId: part.productId, issuedAt: part.issuedAt } }, { partIssue: { index: i, issuedAt: null, issuedBy: null } });
    if (!x) throw new AppError('CONFLICT', 'The job changed; reload');
    if (part.productId) await endHolds(await ctxFrom(req), j.id, 'released', { productId: part.productId, qtyMilli: part.qtyMilli });
    return x;
  });
  await audit(req, { action: 'job.part_returned', entity: 'jobCard', entityId: j.id, summary: `${j.number}: returned ${part.name} to stores` });
  res.json(out);
});

const ESTIMATE_FLOW: Record<string, Record<string, 'draft' | 'sent' | 'approved' | 'rejected'>> = {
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
  const by = req.auth!.userName;
  const estimate: NonNullable<Parameters<typeof workshopJobs.update>[2]['estimate']> = { status: to };
  if (input.action === 'send') Object.assign(estimate, { sentAt: now, sentMinor: j.estimateMinor });
  if (input.action === 'approve' || input.action === 'reject') Object.assign(estimate, { decidedAt: now, decidedBy: input.decidedBy ?? null, via: input.via ?? null, note: input.note ?? null, recordedBy: by });
  if (input.action === 'approve') estimate.approvedMinor = j.estimateMinor;
  if (input.action === 'revise') estimate.revision = (j.estimate?.revision ?? 1) + 1;
  // Sending the estimate means the vehicle is diagnosed.
  const diagnosed = input.action === 'send' && j.status === 'open';
  const out = await workshopJobs.update(j.id, { estimateStatus: j.estimate?.status ?? null, status: j.status }, {
    estimate,
    estimateLog: { action: input.action, at: now, by: input.decidedBy ? `${input.decidedBy} (recorded by ${by})` : by, amountMinor: j.estimateMinor, note: input.note },
    ...(diagnosed ? { set: { status: 'diagnosed' as const }, history: { status: 'diagnosed', at: now, by, note: 'Estimate sent to customer' } } : {}),
  });
  if (!out) throw new AppError('CONFLICT', 'The job changed; reload');
  await audit(req, { action: `estimate.${input.action}`, entity: 'jobCard', entityId: j.id, summary: `${j.number} estimate ${to} at ₹${(j.estimateMinor / 100).toFixed(2)}${input.decidedBy ? ` by ${input.decidedBy}` : ''}` });
  res.json(out);
});

/** The estimate with GST as the invoice will compute it (nothing is created). */
automobileRouter.get('/workshop/jobs/:id/quote', requirePermission('automobile.estimate.view'), async (req, res) => {
  const j = await loadJob(req);
  const lines = workshopInvoiceLines(j, j.labour.some((l) => !l.productId) ? await labourProductId() : '');
  if (!lines.length) {
    res.json({ subtotalMinor: 0, discountMinor: 0, taxableMinor: 0, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, taxMinor: 0, roundOffMinor: 0, totalMinor: 0, interState: false });
    return;
  }
  res.json(await quoteSale(await ctxFrom(req), { branchId: j.branchId, customerId: j.customerId ?? undefined, lines }));
});
