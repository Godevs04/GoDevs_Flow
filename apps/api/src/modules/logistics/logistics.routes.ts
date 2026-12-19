/**
 * Logistics / transport: fleet and drivers, shipments (LR / consignment notes), trips with dispatch,
 * proof of delivery, trip expenses posted to the ledger as expenses, freight billing through the
 * normal GST sales invoice (single or consolidated), and reports.
 *
 * Shipment flow: booked → picked_up → in_transit → delivered (POD) | failed → booked (re-attempt) | returned.
 * Booked shipments can be cancelled while not invoiced. Trip flow: planned → dispatched → completed; planned → cancelled.
 */
import { Router, type Request, type Response } from 'express';
import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchOrOrgWide, branchScope, dateRange, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, rate } from '../../lib/z';
import { evaluate } from '@godevsflow/shared/permissions';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Account, Customer, Expense, Product, SalesInvoice } from '../../models/business';
import { Employee } from '../../models/industry';
import { Driver, FleetVehicle, FREIGHT_TERMS, LogisticsSettings, Shipment, TRIP_EXPENSE_TYPES, Trip } from '../../models/logistics';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { createSale, quoteSale } from '../sales/sales.service';
import { sellerOf } from '../printing/seller';
import { expenseRecordedAfterCommit } from '../customization/hooks';

export const logisticsRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const normReg = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const atNoon = (d: string) => new Date(`${d}T12:00:00`);
const kmInt = z.number().int('Use whole kilometres').min(0).max(10_000_000);
/** A PATCH changes only the fields the client sent (zod `.partial()` would still fill `.default()`s). */
function sent<T extends object>(input: T, body: unknown): Partial<T> {
  const keys = body && typeof body === 'object' ? Object.keys(body) : [];
  return Object.fromEntries(Object.entries(input).filter(([k]) => keys.includes(k))) as Partial<T>;
}

const payments = z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]);
const rupees = (m: number) => `₹${(m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

// ---------------------------------------------------------------- settings & freight product

async function settings(session?: ClientSession) {
  const s = await LogisticsSettings.findOne({}, null, { session }).lean();
  return { freightTaxRate: s?.freightTaxRate ?? 500, reverseCharge: s?.reverseCharge ?? false, invoiceNote: s?.invoiceNote ?? '', sac: s?.sac ?? '996511' };
}

/**
 * The service product freight is invoiced on. Its GST rate is whatever the business configured in
 * logistics settings; with reverse charge on, freight is invoiced on a zero-rated line and the
 * business's own note is printed. Nothing here decides the legal position for the business.
 */
async function freightProductId(session: ClientSession | undefined) {
  const s = await settings(session);
  const sku = s.reverseCharge ? 'SRV-FREIGHT-RC' : 'SRV-FREIGHT';
  const taxRate = s.reverseCharge ? 0 : s.freightTaxRate;
  const found = await Product.findOne({ sku }, { _id: 1, taxRate: 1, hsn: 1 }, { session }).lean();
  if (found) {
    if (found.taxRate !== taxRate || found.hsn !== s.sac) await Product.updateOne({ _id: found._id }, { $set: { taxRate, hsn: s.sac } }, { session });
    return { id: found._id, note: s.reverseCharge ? s.invoiceNote : '' };
  }
  const [p] = await Product.create([{ name: s.reverseCharge ? 'Freight charges (reverse charge)' : 'Freight charges', sku, kind: 'service', unit: 'trip', taxRate, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: s.sac }], { session });
  return { id: p!._id, note: s.reverseCharge ? s.invoiceNote : '' };
}

logisticsRouter.get('/logistics/settings', requirePermission('logistics.shipment.view'), async (_req, res) => {
  res.json(await settings());
});

logisticsRouter.put('/logistics/settings', requirePermission('logistics.freight.configure'), async (req, res) => {
  const input = parse(z.object({ freightTaxRate: rate, reverseCharge: z.boolean(), invoiceNote: optStr(300), sac: z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4–8 digit SAC') }), req.body);
  if (input.reverseCharge && !input.invoiceNote) throw new AppError('VALIDATION_FAILED', 'Write the note to print on reverse-charge invoices', { fields: { invoiceNote: 'Required with reverse charge' } });
  await LogisticsSettings.updateOne({}, { $set: input }, { upsert: true });
  await audit(req, { action: 'logistics.settings', entity: 'logisticsSettings', summary: `Freight GST ${input.freightTaxRate / 100}%${input.reverseCharge ? ', reverse charge' : ''}, SAC ${input.sac}` });
  res.json(await settings());
});

// ---------------------------------------------------------------- fleet & drivers

const vehicleSchema = z.object({
  registrationNo: z.string().trim().min(4, 'Enter the registration number').max(20), type: z.enum(['truck', 'trailer', 'container', 'lcv', 'tempo', 'van', 'pickup', 'other']).default('truck'),
  make: optStr(40), model: optStr(60), capacityKg: z.number().int().min(0).max(100_000).default(0), ownership: z.enum(['own', 'attached', 'hired']).default('own'), ownerName: optStr(120),
  branchId: objectId.optional(), odometerKm: kmInt.optional(), fitnessExpiry: dateOnly.optional(), insuranceExpiry: dateOnly.optional(), permitExpiry: dateOnly.optional(),
  status: z.enum(['available', 'maintenance', 'inactive']).optional(), notes: optStr(300),
});
const vehicleDates = (v: { fitnessExpiry?: string; insuranceExpiry?: string; permitExpiry?: string }) =>
  Object.fromEntries((['fitnessExpiry', 'insuranceExpiry', 'permitExpiry'] as const).filter((k) => v[k]).map((k) => [k, atNoon(v[k]!)]));

/**
 * Fleet vehicles and drivers belong to a branch. Users limited to some branches see and use only
 * theirs; records without a branch (older data) are visible to all-branch users only.
 */
const fleetScope = (req: Request) => branchOrOrgWide(req);
function fleetBranch(req: Request, chosen?: string) {
  const a = req.auth!.branchAccess;
  if (chosen && !a.all && !a.branchIds.includes(chosen)) throw new AppError('FORBIDDEN', 'You do not have access to this branch', { branchId: chosen });
  return chosen ?? (a.all ? undefined : a.branchIds[0]);
}
const usableAt = (doc: { branchId?: unknown }, branchId: string) => !doc.branchId || String(doc.branchId) === branchId;

logisticsRouter.get('/logistics/vehicles', requirePermission('logistics.fleet.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...fleetScope(req), ...search(req, ['registrationNo', 'make', 'model', 'ownerName']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await FleetVehicle.find(filter).sort({ registrationNo: 1 }).limit(500).lean();
  const onTrip = await Trip.find({ vehicleId: { $in: items.map((v) => v._id) }, status: { $in: ['planned', 'dispatched'] } }, { vehicleId: 1, number: 1, status: 1, destination: 1 }).lean();
  const by = new Map(onTrip.map((t) => [String(t.vehicleId), t]));
  res.json({ items: items.map((v) => ({ ...v, currentTrip: by.get(String(v._id)) ?? null })) });
});

logisticsRouter.post('/logistics/vehicles', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const input = parse(vehicleSchema, req.body);
  try {
    const [v] = await FleetVehicle.create([{ ...input, branchId: fleetBranch(req, input.branchId), ...vehicleDates(input), registrationNo: normReg(input.registrationNo) }]);
    await audit(req, { action: 'fleet.vehicle_created', entity: 'fleetVehicle', entityId: v!._id, summary: `Vehicle ${v!.registrationNo} added to the fleet` });
    res.status(201).json(v);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${normReg(input.registrationNo)} is already in the fleet`, { fields: { registrationNo: 'Already in the fleet' } });
    throw e;
  }
});

logisticsRouter.patch('/logistics/vehicles/:id', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Vehicle');
  const input = sent(parse(vehicleSchema.partial(), req.body), req.body);
  const v = await FleetVehicle.findOne({ _id: id, ...fleetScope(req) }).lean();
  if (!v) throw notFound('Vehicle');
  if (input.branchId) fleetBranch(req, input.branchId);
  if (input.status && v.status === 'on_trip') throw new AppError('INVALID_STATE', 'This vehicle is on a trip; complete the trip first');
  const set: Record<string, unknown> = { ...input, ...vehicleDates(input) };
  if (input.registrationNo) set.registrationNo = normReg(input.registrationNo);
  try {
    res.json(await FleetVehicle.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: 'after' }).lean());
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'Another vehicle has this registration number', { fields: { registrationNo: 'Already in the fleet' } });
    throw e;
  }
});

const driverSchema = z.object({
  name: optStr(120), phone: optStr(20), licenseNo: optStr(30), licenseExpiry: dateOnly.optional(), employeeId: objectId.optional(), branchId: objectId.optional(),
  bataPerDayMinor: minor.default(0), status: z.enum(['available', 'off_duty', 'inactive']).optional(),
});

logisticsRouter.get('/logistics/drivers', requirePermission('logistics.fleet.view'), async (req, res) => {
  const items = await Driver.find({ ...fleetScope(req), ...search(req, ['name', 'phone', 'licenseNo']) }).sort({ name: 1 }).limit(500).lean();
  res.json({ items });
});

/** Drivers can be linked to an HR employee (attendance, payroll); name and phone then come from HR. */
logisticsRouter.post('/logistics/drivers', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const input = parse(driverSchema, req.body);
  let name = input.name;
  let phone = input.phone;
  if (input.employeeId) {
    const e = await Employee.findById(input.employeeId, { name: 1, phone: 1 }).lean();
    if (!e) throw notFound('Employee');
    if (await Driver.exists({ employeeId: e._id })) throw new AppError('CONFLICT', `${e.name} is already a driver`);
    name = e.name;
    phone = phone ?? e.phone ?? undefined;
  }
  if (!name || name.length < 2) throw new AppError('VALIDATION_FAILED', 'Enter the driver name or choose an employee', { fields: { name: 'Required' } });
  const [d] = await Driver.create([{ ...input, branchId: fleetBranch(req, input.branchId), name, phone, licenseNo: input.licenseNo?.toUpperCase(), licenseExpiry: input.licenseExpiry ? atNoon(input.licenseExpiry) : undefined }]);
  await audit(req, { action: 'fleet.driver_created', entity: 'driver', entityId: d!._id, summary: `Driver ${name} added` });
  res.status(201).json(d);
});

logisticsRouter.patch('/logistics/drivers/:id', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Driver');
  const input = sent(parse(driverSchema.partial(), req.body), req.body);
  const d = await Driver.findOne({ _id: id, ...fleetScope(req) }).lean();
  if (!d) throw notFound('Driver');
  if (input.branchId) fleetBranch(req, input.branchId);
  if (input.status && d.status === 'on_trip') throw new AppError('INVALID_STATE', 'This driver is on a trip');
  const set: Record<string, unknown> = { ...input };
  if (input.licenseExpiry) set.licenseExpiry = atNoon(input.licenseExpiry);
  if (input.licenseNo) set.licenseNo = input.licenseNo.toUpperCase();
  res.json(await Driver.findOneAndUpdate({ _id: id }, { $set: set }, { returnDocument: 'after' }).lean());
});

// ---------------------------------------------------------------- shipments

const partyInput = z.object({ customerId: objectId.optional(), name: optStr(120), phone: optStr(20), gstin: optStr(15), address: optStr(200), city: optStr(60) });

/** Consignor/consignee: an existing customer, or a new one saved for next time (a phone makes them findable). */
async function resolveParty(p: z.infer<typeof partyInput>, label: string, session: ClientSession) {
  if (p.customerId) {
    const c = await Customer.findById(p.customerId, null, { session }).lean();
    if (!c) throw notFound(label);
    return { customerId: c._id, name: c.name, phone: c.phone ?? undefined, gstin: c.gstin ?? undefined, address: p.address ?? c.address?.line1 ?? undefined, city: p.city ?? c.address?.city ?? undefined };
  }
  if (!p.name) throw new AppError('VALIDATION_FAILED', `Choose or enter the ${label.toLowerCase()}`, { fields: { [label.toLowerCase()]: 'Required' } });
  const existing = p.phone ? await Customer.findOne({ phone: p.phone }, null, { session }).lean() : null;
  const c = existing ?? (await Customer.create([{ name: p.name, phone: p.phone, gstin: p.gstin?.toUpperCase(), address: { line1: p.address, city: p.city } }], { session }))[0]!.toObject();
  return { customerId: c._id, name: c.name, phone: c.phone ?? undefined, gstin: c.gstin ?? undefined, address: p.address, city: p.city };
}

const shipmentSchema = z.object({
  branchId: objectId, date: dateOnly.optional(), consignor: partyInput, consignee: partyInput,
  origin: z.string().trim().min(2, 'Enter the origin').max(60), destination: z.string().trim().min(2, 'Enter the destination').max(60),
  packages: z.number().int().min(1, 'At least one package').max(100_000), packaging: optStr(40), description: optStr(200),
  weightGrams: z.number().int().min(0).max(100_000_000), chargedWeightGrams: z.number().int().min(0).max(100_000_000).optional(),
  declaredValueMinor: minor.default(0), invoiceRef: optStr(60), ewayBillNo: optStr(20),
  freightTerms: z.enum(FREIGHT_TERMS), billToCustomerId: objectId.optional(), freightMinor: minor.refine((v) => v > 0, 'Enter the freight'), otherChargesMinor: minor.default(0), expectedBy: dateOnly.optional(),
});

logisticsRouter.get('/logistics/shipments', requirePermission('logistics.shipment.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const filter: Record<string, unknown> = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'consignor.name', 'consignee.name', 'origin', 'destination', 'invoiceRef', 'ewayBillNo', 'tripNumber']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (req.query.unassigned === '1') filter.tripId = null;
  if (req.query.unbilled === '1') filter.invoiceId = null;
  if (typeof req.query.billTo === 'string' && Types.ObjectId.isValid(req.query.billTo)) filter.billToCustomerId = new Types.ObjectId(req.query.billTo);
  if (typeof req.query.terms === 'string' && req.query.terms) filter.freightTerms = { $in: req.query.terms.split(',') };
  const [items, total, counts] = await Promise.all([
    Shipment.find(filter).sort({ date: -1, number: -1 }).skip(skip).limit(limit).lean(),
    Shipment.countDocuments(filter),
    Shipment.aggregate([{ $match: branchScope(req) }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  res.json({ items, total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
});

logisticsRouter.post('/logistics/shipments', requirePermission('logistics.shipment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(shipmentSchema, req.body);
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  if (!branch) throw notFound('Branch');
  const s = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const consignor = await resolveParty(input.consignor, 'Consignor', session);
    const consignee = await resolveParty(input.consignee, 'Consignee', session);
    let billTo = input.freightTerms === 'paid' ? consignor : input.freightTerms === 'to_pay' ? consignee : null;
    if (input.freightTerms === 'billed') {
      if (input.billToCustomerId) {
        const c = await Customer.findById(input.billToCustomerId, null, { session }).lean();
        if (!c) throw notFound('Billing account');
        billTo = { customerId: c._id, name: c.name } as typeof consignor;
      } else billTo = consignor;
    }
    const date = input.date ? atNoon(input.date) : new Date();
    const number = await nextNumber(session, 'LR', { scope: branch.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await Shipment.create([{
      ...input, number, date, consignor, consignee, billToCustomerId: billTo!.customerId, billToName: billTo!.name, chargedWeightGrams: input.chargedWeightGrams ?? input.weightGrams,
      expectedBy: input.expectedBy ? atNoon(input.expectedBy) : undefined, history: [{ status: 'booked', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId,
    }], { session });
    return x!;
  });
  await audit(req, { action: 'shipment.booked', entity: 'shipment', entityId: s._id, summary: `${s.number}: ${s.origin} → ${s.destination}, ${s.packages} pkg, freight ${rupees(input.freightMinor)} (${input.freightTerms.replace('_', '-')})` });
  res.status(201).json(s);
});

logisticsRouter.get('/logistics/shipments/:id', requirePermission('logistics.shipment.view'), async (req, res) => {
  const s = await Shipment.findOne({ _id: idParam(req, 'id', 'Shipment'), ...branchScope(req) }).lean();
  if (!s) throw notFound('Shipment');
  const trip = s.tripId ? await Trip.findById(s.tripId, { number: 1, vehicleNo: 1, driverName: 1, status: 1, startedAt: 1 }).lean() : null;
  res.json({ shipment: s, trip });
});

/**
 * Lorry receipt / consignment note for printing: consignor, consignee, goods, weights, freight terms
 * and amount, the trip (vehicle, driver) once loaded, and the GTA tax settings printed on it.
 */
logisticsRouter.get('/logistics/shipments/:id/print', requirePermission('logistics.shipment.view'), async (req, res) => {
  const s = await Shipment.findOne({ _id: idParam(req, 'id', 'Shipment'), ...branchScope(req) }).lean();
  if (!s) throw notFound('Shipment');
  const [{ seller, terms }, trip, settings] = await Promise.all([
    sellerOf(req, s.branchId),
    s.tripId ? Trip.findById(s.tripId, { number: 1, vehicleNo: 1, driverName: 1, status: 1, plannedStart: 1, startedAt: 1 }).lean() : null,
    LogisticsSettings.findOne({}).lean(),
  ]);
  res.json({
    seller, terms, shipment: s, trip,
    tax: { sac: settings?.sac ?? '996511', freightTaxRate: settings?.freightTaxRate ?? 500, reverseCharge: settings?.reverseCharge ?? false, note: settings?.invoiceNote },
  });
});

logisticsRouter.patch('/logistics/shipments/:id', requirePermission('logistics.shipment.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Shipment');
  const input = sent(parse(shipmentSchema.pick({ packages: true, packaging: true, description: true, weightGrams: true, chargedWeightGrams: true, declaredValueMinor: true, invoiceRef: true, ewayBillNo: true, freightMinor: true, otherChargesMinor: true, expectedBy: true, destination: true }).partial(), req.body), req.body);
  const s = await Shipment.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!s) throw notFound('Shipment');
  if (s.invoiceId) throw new AppError('INVALID_STATE', 'This shipment is invoiced; raise a credit note to change the freight');
  if (!['booked', 'picked_up'].includes(s.status)) throw new AppError('INVALID_STATE', 'Only shipments not yet in transit can be edited');
  const set: Record<string, unknown> = { ...input };
  if (input.expectedBy) set.expectedBy = atNoon(input.expectedBy);
  const out = await Shipment.findOneAndUpdate({ _id: id, status: s.status, invoiceId: null }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The shipment changed; reload');
  await audit(req, { action: 'shipment.updated', entity: 'shipment', entityId: id, summary: `${s.number} updated` });
  res.json(out);
});

const SHIP_FLOW: Record<string, string[]> = {
  booked: ['picked_up', 'cancelled'], picked_up: ['in_transit', 'booked'], in_transit: ['delivered', 'failed'], failed: ['booked', 'returned', 'in_transit'], delivered: [], returned: [], cancelled: [],
};

logisticsRouter.post('/logistics/shipments/:id/status', requirePermission('logistics.trip.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Shipment');
  const input = parse(z.object({
    status: z.enum(['picked_up', 'in_transit', 'delivered', 'failed', 'returned', 'booked', 'cancelled']), note: optStr(300),
    pod: z.object({ receiverName: z.string().trim().min(2, 'Enter who received it').max(120), receiverPhone: optStr(20), at: z.string().optional(), remarks: optStr(300), packagesReceived: z.number().int().min(0).max(100_000).optional() }).optional(),
  }), req.body);
  if (input.status === 'cancelled' && !evaluateCan(req, 'logistics.shipment.void')) throw new AppError('FORBIDDEN', 'You cannot cancel shipments', { permission: 'logistics.shipment.void' });
  const s = await Shipment.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!s) throw notFound('Shipment');
  if (!SHIP_FLOW[s.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `A ${s.status.replace('_', ' ')} shipment cannot move to ${input.status.replace('_', ' ')}`);
  const trip = s.tripId ? await Trip.findById(s.tripId).lean() : null;
  const set: Record<string, unknown> = { status: input.status };
  const unset: Record<string, 1> = {};
  if (input.status === 'picked_up' && !trip) throw new AppError('INVALID_STATE', 'Assign the shipment to a trip before pick-up');
  if (input.status === 'in_transit' && trip?.status !== 'dispatched') throw new AppError('INVALID_STATE', 'Dispatch the trip to put its shipments in transit');
  if (input.status === 'delivered') {
    if (!input.pod) throw new AppError('VALIDATION_FAILED', 'Record the proof of delivery', { fields: { 'pod.receiverName': 'Required' } });
    const at = input.pod.at ? new Date(input.pod.at) : new Date();
    if (isNaN(+at) || +at > Date.now() + 5 * 60_000) throw new AppError('VALIDATION_FAILED', 'Delivery time cannot be in the future', { fields: { 'pod.at': 'Invalid time' } });
    set.pod = { ...input.pod, at, recordedBy: req.auth!.userName };
  }
  if (input.status === 'failed') {
    if (!input.note) throw new AppError('VALIDATION_FAILED', 'Note why delivery failed', { fields: { note: 'Required' } });
    set.failReason = input.note;
  }
  if (input.status === 'cancelled' && s.invoiceId) throw new AppError('INVALID_STATE', 'This shipment is invoiced; raise a credit note first');
  // Back to booked (pick-up undone, or a failed delivery to re-attempt on another trip): it leaves its trip.
  if (input.status === 'booked' || input.status === 'cancelled') Object.assign(unset, { tripId: 1, tripNumber: 1 });
  const out = await inTransaction(async (session) => {
    const r = await Shipment.findOneAndUpdate({ _id: id, status: s.status }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), $push: { history: { status: input.status, at: new Date(), by: req.auth!.userName, note: input.note ?? (input.pod ? `Received by ${input.pod.receiverName}` : undefined) } } }, { returnDocument: 'after', session }).lean();
    if (!r) throw new AppError('CONFLICT', 'The shipment changed; reload');
    if (unset.tripId && trip && trip.status === 'planned') await Trip.updateOne({ _id: trip._id }, { $pull: { shipmentIds: id } }, { session });
    return r;
  });
  await audit(req, { action: 'shipment.status', entity: 'shipment', entityId: id, summary: `${s.number} → ${input.status.replace('_', ' ')}${input.pod ? ` (POD: ${input.pod.receiverName})` : ''}` });
  res.json(out);
});

const evaluateCan = (req: Request, permission: string) => Boolean(req.auth && evaluate(req.auth, permission).allowed);

// ---------------------------------------------------------------- freight billing

type ShipmentDoc = NonNullable<Awaited<ReturnType<typeof loadShipments>>>[number];
async function loadShipments(req: Request, ids: Types.ObjectId[], session?: ClientSession) {
  return Shipment.find({ _id: { $in: ids }, ...branchScope(req) }, null, { session }).lean();
}

const shipmentLine = (s: ShipmentDoc, productId: string) => ({
  productId, qtyMilli: 1000, unitPriceMinor: s.freightMinor + (s.otherChargesMinor ?? 0),
  name: `LR ${s.number}: ${s.origin} → ${s.destination}, ${s.packages} pkg, ${(s.chargedWeightGrams / 1000).toLocaleString('en-IN')} kg`.slice(0, 120),
});

function checkBillable(list: ShipmentDoc[], customerId: string) {
  for (const s of list) {
    if (s.invoiceId) throw new AppError('INVALID_STATE', `${s.number} is already invoiced (${s.invoiceNumber})`);
    if (s.status === 'cancelled') throw new AppError('INVALID_STATE', `${s.number} is cancelled`);
    if (String(s.billToCustomerId) !== customerId) throw new AppError('VALIDATION_FAILED', `${s.number} is billed to ${s.billToName}, not this customer`);
  }
}

async function billShipments(req: Request, list: ShipmentDoc[], customerId: string, body: { payments: z.infer<typeof payments>; preview?: boolean; billDiscountMinor?: number }, res: Response) {
  const branchId = String(list[0]!.branchId);
  if (list.some((s) => String(s.branchId) !== branchId)) throw new AppError('VALIDATION_FAILED', 'Bill shipments of one branch at a time');
  if (body.preview) {
    const fp = await freightProductId(undefined);
    res.json(await quoteSale(await ctxFrom(req), { branchId, customerId, lines: list.map((s) => shipmentLine(s, String(fp.id))), billDiscountMinor: body.billDiscountMinor }));
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const inv = await inTransaction(async (session) => {
    const ctx: Ctx = await ctxFrom(req, session);
    if (key) {
      const existing = await SalesInvoice.findOne({ idempotencyKey: key }, null, { session }).lean();
      if (existing) return existing;
    }
    const fresh = await loadShipments(req, list.map((s) => s._id), session);
    checkBillable(fresh, customerId);
    const fp = await freightProductId(session);
    const sale = await createSale(ctx, {
      branchId, customerId, lines: fresh.map((s) => shipmentLine(s, String(fp.id))), payments: body.payments, billDiscountMinor: body.billDiscountMinor,
      notes: [fresh.length > 1 ? `Freight for ${fresh.length} consignments` : `Freight for LR ${fresh[0]!.number} (${fresh[0]!.freightTerms.replace('_', '-')})`, fp.note].filter(Boolean).join('\n'),
      idempotencyKey: key, source: { kind: fresh.length > 1 ? 'freight_bill' : 'shipment', id: fresh.length > 1 ? undefined : fresh[0]!._id, number: fresh.length > 1 ? undefined : fresh[0]!.number }, trustedPrices: true,
    });
    const r = await Shipment.updateMany({ _id: { $in: fresh.map((s) => s._id) }, invoiceId: null }, { $set: { invoiceId: sale._id, invoiceNumber: sale.number } }, { session });
    if (r.modifiedCount !== fresh.length) throw new AppError('CONFLICT', 'A shipment was billed by someone else; reload');
    return sale;
  });
  await audit(req, { action: 'freight.invoiced', entity: 'salesInvoice', entityId: inv._id, summary: `Freight invoice ${inv.number} for ${list.length} shipment(s): ${list.map((s) => s.number).join(', ')}` });
  res.status(201).json(inv);
}

/** A retried request (same idempotency key) gets the invoice the first attempt created. */
async function replayed(req: Request, res: Response) {
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (!key || req.body?.preview) return false;
  const prior = await SalesInvoice.findOne({ idempotencyKey: key }).lean();
  if (prior) res.status(201).json(prior);
  return Boolean(prior);
}

/** Invoices one shipment to its paying party (consignor for paid, consignee for to-pay, the account for billed). */
logisticsRouter.post('/logistics/shipments/:id/invoice', requirePermission('logistics.freight.create'), async (req, res) => {
  const input = parse(z.object({ payments, preview: z.boolean().optional(), billDiscountMinor: minor.optional() }), req.body);
  const list = await loadShipments(req, [idParam(req, 'id', 'Shipment')]);
  if (!list.length) throw notFound('Shipment');
  const s = list[0]!;
  if (!s.billToCustomerId) throw new AppError('VALIDATION_FAILED', 'This shipment has no paying party');
  if (await replayed(req, res)) return;
  if (!input.preview) checkBillable(list, String(s.billToCustomerId));
  await billShipments(req, list, String(s.billToCustomerId), input, res);
});

/** One invoice for many shipments of one account (typically "billed" consignments for the month). */
logisticsRouter.post('/logistics/billing/consolidated', requirePermission('logistics.freight.create'), async (req, res) => {
  const input = parse(z.object({ customerId: objectId, shipmentIds: z.array(objectId).min(1, 'Choose shipments').max(200), payments, preview: z.boolean().optional(), billDiscountMinor: minor.optional() }), req.body);
  if (await replayed(req, res)) return;
  const ids = [...new Set(input.shipmentIds)].map((x) => new Types.ObjectId(x));
  const list = await loadShipments(req, ids);
  if (list.length !== ids.length) throw notFound('Shipment');
  checkBillable(list, input.customerId);
  await billShipments(req, list.sort((a, b) => +a.date - +b.date), input.customerId, input, res);
});

/** Unbilled, non-cancelled shipments grouped by paying party. */
logisticsRouter.get('/logistics/billing/unbilled', requirePermission('logistics.freight.create'), async (req, res) => {
  const rows = await Shipment.aggregate<{ _id: Types.ObjectId; name: string; n: number; delivered: number; freight: number; terms: string[]; oldest: Date }>([
    { $match: { ...branchScope(req), invoiceId: null, status: { $ne: 'cancelled' } } },
    { $group: { _id: '$billToCustomerId', name: { $first: '$billToName' }, n: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } }, freight: { $sum: { $add: ['$freightMinor', { $ifNull: ['$otherChargesMinor', 0] }] } }, terms: { $addToSet: '$freightTerms' }, oldest: { $min: '$date' } } },
    { $sort: { freight: -1 } },
  ]);
  const customers = new Map((await Customer.find({ _id: { $in: rows.map((r) => r._id) } }, { balanceMinor: 1, creditLimitMinor: 1, gstin: 1, phone: 1 }).lean()).map((c) => [String(c._id), c]));
  res.json({ items: rows.map((r) => ({ customerId: r._id, name: r.name, shipments: r.n, delivered: r.delivered, freightMinor: r.freight, terms: r.terms, oldest: r.oldest, customer: customers.get(String(r._id)) ?? null })) });
});

// ---------------------------------------------------------------- trips

logisticsRouter.get('/logistics/trips', requirePermission('logistics.trip.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['number', 'vehicleNo', 'driverName', 'origin', 'destination']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const [items, total] = await Promise.all([Trip.find(filter).sort({ plannedStart: -1, createdAt: -1 }).skip(skip).limit(limit).lean(), Trip.countDocuments(filter)]);
  const ships = await Shipment.find({ tripId: { $in: items.map((t) => t._id) } }, { tripId: 1, status: 1, packages: 1, chargedWeightGrams: 1, freightMinor: 1, otherChargesMinor: 1 }).lean();
  const agg = new Map<string, { n: number; delivered: number; weight: number; freight: number }>();
  for (const s of ships) {
    const a = agg.get(String(s.tripId)) ?? { n: 0, delivered: 0, weight: 0, freight: 0 };
    a.n++; a.delivered += s.status === 'delivered' ? 1 : 0; a.weight += s.chargedWeightGrams ?? 0; a.freight += s.freightMinor + (s.otherChargesMinor ?? 0);
    agg.set(String(s.tripId), a);
  }
  res.json({ items: items.map((t) => ({ ...t, load: agg.get(String(t._id)) ?? { n: 0, delivered: 0, weight: 0, freight: 0 }, expenseMinor: t.expenses.reduce((a, e) => a + (e.amountMinor ?? 0), 0) })), total, page: p, limit });
});

async function assignable(req: Request, ids: string[], session: ClientSession) {
  const list = await Shipment.find({ _id: { $in: ids }, ...branchScope(req) }, null, { session }).lean();
  if (list.length !== new Set(ids).size) throw notFound('Shipment');
  for (const s of list) {
    if (s.status !== 'booked') throw new AppError('INVALID_STATE', `${s.number} is ${s.status.replace('_', ' ')}, not waiting for dispatch`);
    if (s.tripId) throw new AppError('INVALID_STATE', `${s.number} is already on trip ${s.tripNumber}`);
  }
  return list;
}

logisticsRouter.post('/logistics/trips', requirePermission('logistics.trip.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, vehicleId: objectId, driverId: objectId, origin: z.string().trim().min(2).max(60), destination: z.string().trim().min(2).max(60), plannedStart: z.string().optional(), shipmentIds: z.array(objectId).max(200).default([]), note: optStr(300) }), req.body);
  const [v, d, branch] = await Promise.all([FleetVehicle.findOne({ _id: input.vehicleId, ...fleetScope(req) }).lean(), Driver.findOne({ _id: input.driverId, ...fleetScope(req) }).lean(), Branch.findById(input.branchId, { code: 1 }).lean()]);
  if (!v) throw notFound('Vehicle');
  if (!d) throw notFound('Driver');
  if (!branch) throw notFound('Branch');
  if (!usableAt(v, input.branchId)) throw new AppError('VALIDATION_FAILED', `${v.registrationNo} belongs to another branch`, { fields: { vehicleId: 'Another branch' } });
  if (!usableAt(d, input.branchId)) throw new AppError('VALIDATION_FAILED', `${d.name} works at another branch`, { fields: { driverId: 'Another branch' } });
  if (['maintenance', 'inactive'].includes(v.status)) throw new AppError('INVALID_STATE', `${v.registrationNo} is ${v.status}`);
  if (d.status === 'inactive') throw new AppError('INVALID_STATE', `${d.name} is inactive`);
  const t = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const ships = await assignable(req, input.shipmentIds, session);
    const number = await nextNumber(session, 'TRP', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const plannedStart = input.plannedStart ? new Date(input.plannedStart) : new Date();
    const [x] = await Trip.create([{ number, branchId: input.branchId, vehicleId: v._id, vehicleNo: v.registrationNo, driverId: d._id, driverName: d.name, origin: input.origin, destination: input.destination, plannedStart: isNaN(+plannedStart) ? new Date() : plannedStart, shipmentIds: ships.map((s) => s._id), note: input.note, history: [{ status: 'planned', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId }], { session });
    if (ships.length) await Shipment.updateMany({ _id: { $in: ships.map((s) => s._id) } }, { $set: { tripId: x!._id, tripNumber: number } }, { session });
    return x!;
  });
  await audit(req, { action: 'trip.planned', entity: 'trip', entityId: t._id, summary: `Trip ${t.number}: ${v.registrationNo} with ${d.name}, ${input.shipmentIds.length} shipment(s) to ${input.destination}` });
  res.status(201).json(t);
});

async function tripView(id: Types.ObjectId) {
  const t = await Trip.findById(id).lean();
  if (!t) return null;
  const [ships, expenses, vehicle, driver] = await Promise.all([
    Shipment.find({ tripId: t._id }).sort({ number: 1 }).lean(),
    Expense.find({ _id: { $in: t.expenses.map((e) => e.expenseId) } }, { status: 1, number: 1 }).lean(),
    FleetVehicle.findById(t.vehicleId, { registrationNo: 1, type: 1, capacityKg: 1, odometerKm: 1, status: 1, fitnessExpiry: 1, insuranceExpiry: 1, permitExpiry: 1 }).lean(),
    Driver.findById(t.driverId, { name: 1, phone: 1, licenseNo: 1, licenseExpiry: 1, status: 1, bataPerDayMinor: 1 }).lean(),
  ]);
  const status = new Map(expenses.map((e) => [String(e._id), e.status]));
  const exp = t.expenses.map((e) => ({ ...e, status: status.get(String(e.expenseId)) ?? 'posted' }));
  const freight = ships.filter((s) => s.status !== 'cancelled').reduce((a, s) => a + s.freightMinor + (s.otherChargesMinor ?? 0), 0);
  const cost = exp.filter((e) => e.status === 'posted').reduce((a, e) => a + (e.amountMinor ?? 0), 0);
  const weight = ships.reduce((a, s) => a + (s.chargedWeightGrams ?? 0), 0);
  const checks = t.status === 'planned' ? dispatchIssues(t, vehicle, driver, ships) : [];
  return { trip: { ...t, expenses: exp }, shipments: ships, vehicle, driver, checks, totals: { freightMinor: freight, expenseMinor: cost, profitMinor: freight - cost, weightGrams: weight, km: t.endOdometerKm && t.startOdometerKm ? t.endOdometerKm - t.startOdometerKm : null, loadPct: vehicle?.capacityKg ? Math.round((weight / 1000 / vehicle.capacityKg) * 100) : null } };
}

async function loadTrip(req: Request) {
  const t = await Trip.findOne({ _id: idParam(req, 'id', 'Trip'), ...branchScope(req) }).lean();
  if (!t) throw notFound('Trip');
  return t;
}

logisticsRouter.get('/logistics/trips/:id', requirePermission('logistics.trip.view'), async (req, res) => {
  const t = await loadTrip(req);
  res.json(await tripView(t._id));
});

logisticsRouter.post('/logistics/trips/:id/shipments', requirePermission('logistics.trip.edit'), async (req, res) => {
  const input = parse(z.object({ add: z.array(objectId).max(200).default([]), remove: z.array(objectId).max(200).default([]) }), req.body);
  const t = await loadTrip(req);
  if (t.status !== 'planned') throw new AppError('INVALID_STATE', 'Shipments can be changed only before the trip is dispatched');
  await inTransaction(async (session) => {
    const add = await assignable(req, input.add, session);
    if (add.length) {
      await Shipment.updateMany({ _id: { $in: add.map((s) => s._id) }, tripId: null }, { $set: { tripId: t._id, tripNumber: t.number } }, { session });
      await Trip.updateOne({ _id: t._id }, { $addToSet: { shipmentIds: { $each: add.map((s) => s._id) } } }, { session });
    }
    if (input.remove.length) {
      const ids = input.remove.map((x) => new Types.ObjectId(x));
      const r = await Shipment.updateMany({ _id: { $in: ids }, tripId: t._id, status: { $in: ['booked', 'picked_up'] } }, { $set: { status: 'booked' }, $unset: { tripId: 1, tripNumber: 1 } }, { session });
      if (r.modifiedCount !== ids.length) throw new AppError('INVALID_STATE', 'Only shipments of this trip that are not in transit can be removed');
      await Trip.updateOne({ _id: t._id }, { $pull: { shipmentIds: { $in: ids } } }, { session });
    }
  });
  res.json(await tripView(t._id));
});

const IST = 'Asia/Kolkata';
const dayOf = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: IST });
const fmtDay = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST });

/**
 * What stops a trip from leaving: the vehicle's fitness, insurance or permit, or the driver's licence,
 * expired or expiring before the trip date; or a planned load above the vehicle's capacity.
 */
function dispatchIssues(
  t: { plannedStart?: Date | null },
  v: { registrationNo?: string | null; capacityKg?: number | null; fitnessExpiry?: Date | null; insuranceExpiry?: Date | null; permitExpiry?: Date | null } | null,
  d: { name?: string | null; licenseExpiry?: Date | null } | null,
  ships: { status?: string | null; weightGrams?: number | null }[],
) {
  const issues: string[] = [];
  const now = new Date();
  const tripDay = dayOf(t.plannedStart && +t.plannedStart > +now ? t.plannedStart : now);
  const check = (label: string, at?: Date | null) => {
    if (!at) return;
    if (dayOf(at) < dayOf(now)) issues.push(`${label} expired on ${fmtDay(at)}`);
    else if (dayOf(at) < tripDay) issues.push(`${label} expires on ${fmtDay(at)}, before the trip date`);
  };
  if (v) {
    check(`Fitness certificate of ${v.registrationNo}`, v.fitnessExpiry);
    check(`Insurance of ${v.registrationNo}`, v.insuranceExpiry);
    check(`Permit of ${v.registrationNo}`, v.permitExpiry);
  }
  if (d) check(`Driving licence of ${d.name}`, d.licenseExpiry);
  const loadKg = ships.filter((s) => s.status !== 'cancelled').reduce((a, s) => a + (s.weightGrams ?? 0), 0) / 1000;
  if (v?.capacityKg && loadKg > v.capacityKg) issues.push(`Load of ${loadKg.toLocaleString('en-IN')} kg is more than the ${v.capacityKg.toLocaleString('en-IN')} kg capacity of ${v.registrationNo}`);
  return issues;
}

/**
 * Dispatches a planned trip. Expired or soon-expiring vehicle documents, an expired driving licence or
 * an overloaded vehicle refuse dispatch; someone with `logistics.override.approve` may dispatch anyway
 * with a reason, which is recorded on the trip and in the audit log.
 */
logisticsRouter.post('/logistics/trips/:id/dispatch', requirePermission('logistics.trip.edit'), async (req, res) => {
  const input = parse(z.object({ startOdometerKm: kmInt.optional(), override: z.object({ reason: z.string().trim().min(5, 'Explain why the trip may leave anyway').max(300) }).optional() }), req.body);
  const t = await loadTrip(req);
  if (t.status !== 'planned') throw new AppError('INVALID_STATE', `A ${t.status} trip cannot be dispatched`);
  if (!t.shipmentIds.length) throw new AppError('VALIDATION_FAILED', 'Load at least one shipment before dispatch');
  const [vehicleDocs, driverDoc, loaded] = await Promise.all([
    FleetVehicle.findById(t.vehicleId, { registrationNo: 1, capacityKg: 1, fitnessExpiry: 1, insuranceExpiry: 1, permitExpiry: 1 }).lean(),
    Driver.findById(t.driverId, { name: 1, licenseExpiry: 1 }).lean(),
    Shipment.find({ tripId: t._id }, { status: 1, weightGrams: 1 }).lean(),
  ]);
  const issues = dispatchIssues(t, vehicleDocs, driverDoc, loaded);
  if (issues.length && !input.override) throw new AppError('INVALID_STATE', `This trip cannot leave: ${issues.join('; ')}`, { issues, canOverride: evaluateCan(req, 'logistics.override.approve') });
  if (issues.length && !evaluateCan(req, 'logistics.override.approve')) throw new AppError('FORBIDDEN', 'Only a manager allowed to override can dispatch this trip', { permission: 'logistics.override.approve', issues });
  const busy = await Trip.findOne({ _id: { $ne: t._id }, status: 'dispatched', $or: [{ vehicleId: t.vehicleId }, { driverId: t.driverId }] }, { number: 1, vehicleId: 1 }).lean();
  if (busy) throw new AppError('CONFLICT', `${String(busy.vehicleId) === String(t.vehicleId) ? t.vehicleNo : t.driverName} is still on trip ${busy.number}`);
  const v = await FleetVehicle.findById(t.vehicleId, { odometerKm: 1, status: 1 }).lean();
  if (v && ['maintenance', 'inactive'].includes(v.status)) throw new AppError('INVALID_STATE', `${t.vehicleNo} is ${v.status}`);
  const start = input.startOdometerKm ?? v?.odometerKm ?? 0;
  if (v && start < (v.odometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Odometer cannot be below ${v.odometerKm} km`, { fields: { startOdometerKm: 'Lower than last reading' } });
  const now = new Date();
  await inTransaction(async (session) => {
    const override = issues.length && input.override ? { by: req.auth!.userName, at: now, reason: input.override.reason, issues } : undefined;
    const r = await Trip.updateOne({ _id: t._id, status: 'planned' }, { $set: { status: 'dispatched', startedAt: now, startOdometerKm: start, ...(override ? { dispatchOverride: override } : {}) }, $push: { history: { status: 'dispatched', at: now, by: req.auth!.userName, ...(override ? { note: `Override: ${override.reason}` } : {}) } } }, { session });
    if (!r.modifiedCount) throw new AppError('CONFLICT', 'The trip changed; reload');
    const ships = await Shipment.find({ tripId: t._id, status: { $in: ['booked', 'picked_up'] } }, { status: 1 }, { session }).lean();
    for (const s of ships) {
      const hist = s.status === 'booked' ? [{ status: 'picked_up', at: now, by: req.auth!.userName, note: `Loaded on ${t.vehicleNo}` }, { status: 'in_transit', at: now, by: req.auth!.userName, note: `Trip ${t.number}` }] : [{ status: 'in_transit', at: now, by: req.auth!.userName, note: `Trip ${t.number}` }];
      await Shipment.updateOne({ _id: s._id }, { $set: { status: 'in_transit' }, $push: { history: { $each: hist } } }, { session });
    }
    await FleetVehicle.updateOne({ _id: t.vehicleId }, { $set: { status: 'on_trip', odometerKm: start } }, { session });
    await Driver.updateOne({ _id: t.driverId }, { $set: { status: 'on_trip' } }, { session });
  });
  await audit(req, { action: 'trip.dispatched', entity: 'trip', entityId: t._id, summary: `Trip ${t.number} dispatched (${t.vehicleNo}, ${t.driverName})` });
  if (issues.length) await audit(req, { action: 'trip.dispatch_override', entity: 'trip', entityId: t._id, summary: `Trip ${t.number} dispatched despite: ${issues.join('; ')}. Reason: ${input.override!.reason}` });
  res.json(await tripView(t._id));
});

/**
 * Closes a dispatched trip. The driver's bata (per-day rate on the driver) for the days on the road is
 * posted as a trip expense, less any bata already recorded on the trip by hand.
 */
logisticsRouter.post('/logistics/trips/:id/complete', requirePermission('logistics.trip.edit'), async (req, res) => {
  const input = parse(z.object({ endOdometerKm: kmInt, bataMethod: z.enum(['cash', 'bank', 'upi']).default('cash') }), req.body);
  const t = await loadTrip(req);
  if (t.status !== 'dispatched') throw new AppError('INVALID_STATE', 'Only a dispatched trip can be completed');
  if (input.endOdometerKm < (t.startOdometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Closing odometer is below the opening reading (${t.startOdometerKm} km)`, { fields: { endOdometerKm: 'Below opening reading' } });
  const pending = await Shipment.find({ tripId: t._id, status: { $in: ['picked_up', 'in_transit'] } }, { number: 1 }).lean();
  if (pending.length) throw new AppError('INVALID_STATE', `Record delivery or failure for ${pending.map((s) => s.number).join(', ')} first`);
  const now = new Date();
  const driver = await Driver.findById(t.driverId, { bataPerDayMinor: 1, name: 1 }).lean();
  const rate = driver?.bataPerDayMinor ?? 0;
  const days = Math.max(1, Math.ceil((+now - +(t.startedAt ?? now)) / 86_400_000));
  const recorded = t.expenses.filter((e) => e.type === 'bata').reduce((a, e) => a + (e.amountMinor ?? 0), 0);
  const bataDue = Math.max(0, rate * days - recorded);
  let bataExpense: { number: string } | null = null;
  await inTransaction(async (session) => {
    const r = await Trip.updateOne({ _id: t._id, status: 'dispatched' }, { $set: { status: 'completed', completedAt: now, endOdometerKm: input.endOdometerKm }, $push: { history: { status: 'completed', at: now, by: req.auth!.userName, note: `${input.endOdometerKm - (t.startOdometerKm ?? 0)} km` } } }, { session });
    if (!r.modifiedCount) throw new AppError('CONFLICT', 'The trip changed; reload');
    if (bataDue > 0) {
      const ctx = await ctxFrom(req, session);
      const e = await recordTripExpense(req, ctx, t, { type: 'bata', amountMinor: bataDue, taxMinor: 0, method: input.bataMethod, note: `${days} day(s) × ${rupees(rate)}${recorded ? ` less ${rupees(recorded)} already paid` : ''}`, payee: t.driverName ?? undefined }, `bata:${t._id}`);
      await Trip.updateOne({ _id: t._id }, { $set: { bata: { days, ratePerDayMinor: rate, amountMinor: bataDue, expenseId: e._id } } }, { session });
      bataExpense = { number: String(e.number) };
    }
    await FleetVehicle.updateOne({ _id: t.vehicleId, status: 'on_trip' }, { $set: { status: 'available', odometerKm: input.endOdometerKm } }, { session });
    await FleetVehicle.updateOne({ _id: t.vehicleId, odometerKm: { $lt: input.endOdometerKm } }, { $set: { odometerKm: input.endOdometerKm } }, { session });
    await Driver.updateOne({ _id: t.driverId, status: 'on_trip' }, { $set: { status: 'available' } }, { session });
  });
  await audit(req, { action: 'trip.completed', entity: 'trip', entityId: t._id, summary: `Trip ${t.number} completed${bataExpense ? `; driver bata ${rupees(bataDue)} for ${days} day(s) posted (${(bataExpense as { number: string }).number})` : ''}` });
  res.json(await tripView(t._id));
});

logisticsRouter.post('/logistics/trips/:id/cancel', requirePermission('logistics.trip.edit'), async (req, res) => {
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(200) }), req.body);
  const t = await loadTrip(req);
  if (t.status !== 'planned') throw new AppError('INVALID_STATE', 'Only a planned trip can be cancelled');
  if (t.expenses.length) throw new AppError('INVALID_STATE', 'This trip has expenses; void them in Expenses first or complete the trip');
  await inTransaction(async (session) => {
    await Trip.updateOne({ _id: t._id, status: 'planned' }, { $set: { status: 'cancelled', shipmentIds: [] }, $push: { history: { status: 'cancelled', at: new Date(), by: req.auth!.userName, note: input.reason } } }, { session });
    await Shipment.updateMany({ tripId: t._id }, { $set: { status: 'booked' }, $unset: { tripId: 1, tripNumber: 1 } }, { session });
  });
  await audit(req, { action: 'trip.cancelled', entity: 'trip', entityId: t._id, summary: `Trip ${t.number} cancelled: ${input.reason}` });
  res.json(await tripView(t._id));
});

// ---------------------------------------------------------------- trip expenses (posted to the ledger as expenses)

const EXPENSE_ACCOUNT: Record<(typeof TRIP_EXPENSE_TYPES)[number], { code: string; name: string }> = {
  fuel: { code: '6310', name: 'Vehicle fuel' }, toll: { code: '6320', name: 'Tolls & permits' }, bata: { code: '6330', name: 'Driver bata' },
  loading: { code: '6340', name: 'Loading & unloading' }, repair: { code: '6700', name: 'Repairs & maintenance' }, other: { code: '6300', name: 'Transport & freight' },
};

async function expenseAccount(type: (typeof TRIP_EXPENSE_TYPES)[number], session: ClientSession) {
  const def = EXPENSE_ACCOUNT[type];
  const a = await Account.findOne({ code: def.code }, null, { session }).lean();
  if (a) return a;
  const [x] = await Account.create([{ code: def.code, name: def.name, type: 'expense', subtype: 'transport' }], { session });
  return x!.toObject();
}

type TripDoc = NonNullable<Awaited<ReturnType<typeof loadTrip>>>;

/** Records one trip expense as a posted expense (idempotent on `key`) and lists it on the trip. Runs inside the caller's transaction. */
async function recordTripExpense(req: Request, ctx: Ctx, t: TripDoc, input: { type: (typeof TRIP_EXPENSE_TYPES)[number]; amountMinor: number; taxMinor: number; method: 'cash' | 'bank' | 'upi' | 'card' | 'other'; date?: string; payee?: string; reference?: string; note?: string }, key?: string) {
  const session = ctx.session!;
  if (key) {
    const trip = await Trip.findById(t._id, { expenses: 1 }, { session }).lean();
    const prior = trip?.expenses.find((e) => e.key === key);
    if (prior) return (await Expense.findById(prior.expenseId, null, { session }).lean())!;
  }
  const account = await expenseAccount(input.type, session);
  const date = input.date ? atNoon(input.date) : new Date();
  const number = await nextNumber(session, 'EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
  const label = `${input.type === 'bata' ? 'Driver bata' : input.type[0]!.toUpperCase() + input.type.slice(1)} — trip ${t.number} (${t.vehicleNo})`;
  const [e] = await Expense.create([{ number, date, branchId: t.branchId, accountId: account._id, payee: input.payee ?? (input.type === 'bata' ? t.driverName : undefined), amountMinor: input.amountMinor, taxMinor: input.taxMinor, method: input.method, reference: input.reference, note: [label, input.note].filter(Boolean).join(': '), createdBy: req.auth!.userId }], { session });
  await postJournal(ctx, {
    date, memo: `Expense ${number} — ${label}`, source: { kind: 'expense', id: e!._id, number }, postingKey: `expense:${e!._id}`, branchId: t.branchId,
    lines: [{ account: String(account.code), debit: input.amountMinor - input.taxMinor }, { account: '1300', debit: input.taxMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  await Trip.updateOne({ _id: t._id }, { $push: { expenses: { expenseId: e!._id, number, type: input.type, amountMinor: input.amountMinor, method: input.method, date, note: input.note, key } } }, { session });
  expenseRecordedAfterCommit(ctx, e!, String(account.name ?? ''));
  return e!.toObject();
}

logisticsRouter.post('/logistics/trips/:id/expenses', requirePermission('logistics.expense.create'), async (req, res) => {
  const input = parse(z.object({
    type: z.enum(TRIP_EXPENSE_TYPES), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0), method: z.enum(['cash', 'bank', 'upi', 'card', 'other']),
    date: dateOnly.optional(), payee: optStr(120), reference: optStr(80), note: optStr(300),
  }), req.body);
  if (input.taxMinor >= input.amountMinor) throw new AppError('VALIDATION_FAILED', 'Tax must be less than the amount', { fields: { taxMinor: 'Too high' } });
  const t = await loadTrip(req);
  if (t.status === 'cancelled') throw new AppError('INVALID_STATE', 'This trip is cancelled');
  const key = req.get('idempotency-key')?.slice(0, 80);
  const out = await inTransaction(async (session) => recordTripExpense(req, await ctxFrom(req, session), t, input, key));
  await audit(req, { action: 'expense.recorded', entity: 'expense', entityId: out._id, summary: `Trip ${t.number}: ${input.type} ${rupees(input.amountMinor)} (${out.number})` });
  res.status(201).json(out);
});

// ---------------------------------------------------------------- reports

logisticsRouter.get('/logistics/reports', requirePermission('logistics.report.view'), async (req, res) => {
  const now = new Date();
  const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? new Date(`${req.query.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
  const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? new Date(`${req.query.to}T23:59:59.999`) : now;
  const scope = branchScope(req);
  const days = Math.max(1, Math.round((+to - +from) / 86_400_000));
  const [byStatus, trips, vehicles] = await Promise.all([
    Shipment.aggregate<{ _id: string; n: number; weight: number; freight: number; packages: number }>([
      { $match: { ...scope, date: { $gte: from, $lte: to } } },
      { $group: { _id: '$status', n: { $sum: 1 }, weight: { $sum: '$chargedWeightGrams' }, freight: { $sum: { $add: ['$freightMinor', { $ifNull: ['$otherChargesMinor', 0] }] } }, packages: { $sum: '$packages' } } },
    ]),
    Trip.find({ ...scope, status: { $in: ['dispatched', 'completed'] }, startedAt: { $gte: from, $lte: to } }).sort({ startedAt: -1 }).lean(),
    FleetVehicle.find({ ...fleetScope(req) }, { registrationNo: 1, type: 1, capacityKg: 1, status: 1, ownership: 1 }).sort({ registrationNo: 1 }).lean(),
  ]);
  const ships = await Shipment.find({ tripId: { $in: trips.map((t) => t._id) }, status: { $ne: 'cancelled' } }, { tripId: 1, freightMinor: 1, otherChargesMinor: 1, chargedWeightGrams: 1 }).lean();
  const voided = new Set((await Expense.find({ _id: { $in: trips.flatMap((t) => t.expenses.map((e) => e.expenseId)) }, status: 'void' }, { _id: 1 }).lean()).map((e) => String(e._id)));
  const tripRows = trips.map((t) => {
    const mine = ships.filter((s) => String(s.tripId) === String(t._id));
    const freight = mine.reduce((a, s) => a + s.freightMinor + (s.otherChargesMinor ?? 0), 0);
    const byType: Record<string, number> = {};
    for (const e of t.expenses) if (!voided.has(String(e.expenseId))) byType[e.type!] = (byType[e.type!] ?? 0) + (e.amountMinor ?? 0);
    const cost = Object.values(byType).reduce((a, b) => a + b, 0);
    const km = t.endOdometerKm && t.startOdometerKm != null ? t.endOdometerKm - t.startOdometerKm : null;
    return { _id: t._id, number: t.number, vehicleId: t.vehicleId, vehicleNo: t.vehicleNo, driverName: t.driverName, route: `${t.origin} → ${t.destination}`, status: t.status, startedAt: t.startedAt, completedAt: t.completedAt, shipments: mine.length, weightGrams: mine.reduce((a, s) => a + (s.chargedWeightGrams ?? 0), 0), freightMinor: freight, expenseMinor: cost, expenseByType: byType, profitMinor: freight - cost, km };
  });
  const util = vehicles.map((v) => {
    const mine = tripRows.filter((t) => String(t.vehicleId) === String(v._id));
    const busyMs = trips.filter((t) => String(t.vehicleId) === String(v._id)).reduce((a, t) => a + Math.max(0, Math.min(+(t.completedAt ?? now), +to) - Math.max(+t.startedAt!, +from)), 0);
    return {
      _id: v._id, registrationNo: v.registrationNo, type: v.type, capacityKg: v.capacityKg, status: v.status, trips: mine.length, km: mine.reduce((a, t) => a + (t.km ?? 0), 0),
      daysOnTrip: Math.round((busyMs / 86_400_000) * 10) / 10, utilisationPct: Math.min(100, Math.round((busyMs / (days * 86_400_000)) * 100)),
      freightMinor: mine.reduce((a, t) => a + t.freightMinor, 0), expenseMinor: mine.reduce((a, t) => a + t.expenseMinor, 0),
      avgLoadPct: v.capacityKg && mine.length ? Math.round((mine.reduce((a, t) => a + t.weightGrams / 1000 / v.capacityKg!, 0) / mine.length) * 100) : null,
    };
  });
  res.json({
    from, to, days,
    byStatus: byStatus.map((s) => ({ status: s._id, shipments: s.n, weightGrams: s.weight, freightMinor: s.freight, packages: s.packages })),
    trips: tripRows,
    totals: { freightMinor: tripRows.reduce((a, t) => a + t.freightMinor, 0), expenseMinor: tripRows.reduce((a, t) => a + t.expenseMinor, 0), profitMinor: tripRows.reduce((a, t) => a + t.profitMinor, 0), km: tripRows.reduce((a, t) => a + (t.km ?? 0), 0) },
    vehicles: util,
  });
});
