/**
 * Logistics / transport: fleet and drivers, shipments (LR / consignment notes), trips with dispatch,
 * proof of delivery, trip expenses posted to the ledger as expenses, freight billing through the
 * normal GST sales invoice (single or consolidated), and reports.
 *
 * Shipment flow: booked → picked_up → in_transit → delivered (POD) | failed → booked (re-attempt) | returned.
 * Booked shipments can be cancelled while not invoiced. Trip flow: planned → dispatched → completed; planned → cancelled.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { LogisticsShipmentStatus, LogisticsTripExpenseType, PaymentMethod } from '../../generated/prisma/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { branchOrOrgWide, branchScope, dateRange, page, search, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { expenseRecordedAfterCommit } from '../customization/hooks';
import { sellerOf } from '../printing/seller';
import { createSale, quoteSale } from '../sales/sales.service';
import { SHIPMENT_INCLUDE, shipmentView, TRIP_INCLUDE, tripExpenseView, tripView } from './views';

export const FREIGHT_TERMS = ['paid', 'to_pay', 'billed'] as const;
export const TRIP_EXPENSE_TYPES = ['fuel', 'toll', 'bata', 'loading', 'repair', 'other'] as const;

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
const list = (v: unknown) => (typeof v === 'string' && v ? v.split(',') : undefined);

const payments = z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]);
const rupees = (m: number) => `₹${(m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

/** Branch scope as a SQL fragment for raw aggregates (same rule as branchScope). */
function branchSql(req: Request) {
  const s = branchScope(req) as { branchId?: string | { in: string[] } };
  if (s.branchId === undefined) return Prisma.empty;
  if (typeof s.branchId === 'string') return Prisma.sql`AND "branchId" = ${s.branchId}::uuid`;
  return s.branchId.in.length ? Prisma.sql`AND "branchId" = ANY(${s.branchId.in}::uuid[])` : Prisma.sql`AND false`;
}

// ---------------------------------------------------------------- settings & freight product

async function settings() {
  const s = await db().logisticsSettings.findFirst();
  return { freightTaxRate: s?.freightTaxRate ?? 500, reverseCharge: s?.reverseCharge ?? false, invoiceNote: s?.invoiceNote ?? '', sac: s?.sac ?? '996511' };
}

/**
 * The service product freight is invoiced on. Its GST rate is whatever the business configured in
 * logistics settings; with reverse charge on, freight is invoiced on a zero-rated line and the
 * business's own note is printed. Nothing here decides the legal position for the business.
 */
async function freightProductId() {
  const s = await settings();
  const sku = s.reverseCharge ? 'SRV-FREIGHT-RC' : 'SRV-FREIGHT';
  const taxRate = s.reverseCharge ? 0 : s.freightTaxRate;
  const found = await db().product.findFirst({ where: { sku }, select: { id: true, taxRate: true, hsn: true } });
  if (found) {
    if (found.taxRate !== taxRate || found.hsn !== s.sac) await db().product.update({ where: { id: found.id }, data: { taxRate, hsn: s.sac } });
    return { id: found.id, note: s.reverseCharge ? s.invoiceNote : '' };
  }
  const p = await db().product.create({ data: { name: s.reverseCharge ? 'Freight charges (reverse charge)' : 'Freight charges', sku, kind: 'service', unit: 'trip', taxRate, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: s.sac } });
  return { id: p.id, note: s.reverseCharge ? s.invoiceNote : '' };
}

logisticsRouter.get('/logistics/settings', requirePermission('logistics.shipment.view'), async (_req, res) => {
  res.json(await settings());
});

logisticsRouter.put('/logistics/settings', requirePermission('logistics.freight.configure'), async (req, res) => {
  const input = parse(z.object({ freightTaxRate: rate, reverseCharge: z.boolean(), invoiceNote: optStr(300), sac: z.string().trim().regex(/^\d{4,8}$/, 'Enter a 4–8 digit SAC') }), req.body);
  if (input.reverseCharge && !input.invoiceNote) throw new AppError('VALIDATION_FAILED', 'Write the note to print on reverse-charge invoices', { fields: { invoiceNote: 'Required with reverse charge' } });
  const data = { ...input, invoiceNote: input.invoiceNote ?? null };
  await db().logisticsSettings.upsert({ where: { organizationId: req.auth!.organizationId }, update: data, create: data });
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
const usableAt = (doc: { branchId?: string | null }, branchId: string) => !doc.branchId || doc.branchId === branchId;

logisticsRouter.get('/logistics/vehicles', requirePermission('logistics.fleet.view'), async (req, res) => {
  const statuses = list(req.query.status);
  const items = await db().fleetVehicle.findMany({
    where: { AND: [fleetScope(req), search(req, ['registrationNo', 'make', 'model', 'ownerName'])], ...(statuses ? { status: { in: statuses as never[] } } : {}) },
    orderBy: { registrationNo: 'asc' }, take: 500,
  });
  const onTrip = await db().trip.findMany({ where: { vehicleId: { in: items.map((v) => v.id) }, status: { in: ['planned', 'dispatched'] } }, select: { id: true, vehicleId: true, number: true, status: true, destination: true } });
  const by = new Map(onTrip.map((t) => [t.vehicleId, t]));
  res.json({ items: items.map((v) => ({ ...v, currentTrip: by.get(v.id) ?? null })) });
});

logisticsRouter.post('/logistics/vehicles', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const input = parse(vehicleSchema, req.body);
  try {
    const v = await db().fleetVehicle.create({ data: { ...input, branchId: fleetBranch(req, input.branchId), ...vehicleDates(input), registrationNo: normReg(input.registrationNo) } });
    await audit(req, { action: 'fleet.vehicle_created', entity: 'fleetVehicle', entityId: v.id, summary: `Vehicle ${v.registrationNo} added to the fleet` });
    res.status(201).json(v);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${normReg(input.registrationNo)} is already in the fleet`, { fields: { registrationNo: 'Already in the fleet' } });
    throw e;
  }
});

logisticsRouter.patch('/logistics/vehicles/:id', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Vehicle');
  const input = sent(parse(vehicleSchema.partial(), req.body), req.body);
  const v = await db().fleetVehicle.findFirst({ where: { id, ...fleetScope(req) } });
  if (!v) throw notFound('Vehicle');
  if (input.branchId) fleetBranch(req, input.branchId);
  if (input.status && v.status === 'on_trip') throw new AppError('INVALID_STATE', 'This vehicle is on a trip; complete the trip first');
  const data: Record<string, unknown> = { ...input, ...vehicleDates(input) };
  if (input.registrationNo) data.registrationNo = normReg(input.registrationNo);
  try {
    res.json(await db().fleetVehicle.update({ where: { id }, data }));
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
  const items = await db().driver.findMany({ where: { AND: [fleetScope(req), search(req, ['name', 'phone', 'licenseNo'])] }, orderBy: { name: 'asc' }, take: 500 });
  res.json({ items });
});

/**
 * HR employees (hr.prisma, HR pack). Until that schema is in this tree the delegate is typed here by the
 * fields this module reads; replace with db().employee once Employee lands.
 */
type EmployeeRef = { id: string; name: string; phone: string | null };
const employees = () => (db() as unknown as { employee: { findFirst(args: { where: { id: string }; select: { id: true; name: true; phone: true } }): Promise<EmployeeRef | null> } }).employee;

/** Drivers can be linked to an HR employee (attendance, payroll); name and phone then come from HR. */
logisticsRouter.post('/logistics/drivers', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const input = parse(driverSchema, req.body);
  let name = input.name;
  let phone = input.phone;
  if (input.employeeId) {
    const e = await employees().findFirst({ where: { id: input.employeeId }, select: { id: true, name: true, phone: true } });
    if (!e) throw notFound('Employee');
    if (await db().driver.findFirst({ where: { employeeId: e.id }, select: { id: true } })) throw new AppError('CONFLICT', `${e.name} is already a driver`);
    name = e.name;
    phone = phone ?? e.phone ?? undefined;
  }
  if (!name || name.length < 2) throw new AppError('VALIDATION_FAILED', 'Enter the driver name or choose an employee', { fields: { name: 'Required' } });
  try {
    const d = await db().driver.create({ data: { ...input, branchId: fleetBranch(req, input.branchId), name, phone, licenseNo: input.licenseNo?.toUpperCase(), licenseExpiry: input.licenseExpiry ? atNoon(input.licenseExpiry) : undefined } });
    await audit(req, { action: 'fleet.driver_created', entity: 'driver', entityId: d.id, summary: `Driver ${name} added` });
    res.status(201).json(d);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `${name} is already a driver`);
    throw e;
  }
});

logisticsRouter.patch('/logistics/drivers/:id', requirePermission('logistics.fleet.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Driver');
  const input = sent(parse(driverSchema.partial(), req.body), req.body);
  const d = await db().driver.findFirst({ where: { id, ...fleetScope(req) } });
  if (!d) throw notFound('Driver');
  if (input.branchId) fleetBranch(req, input.branchId);
  if (input.status && d.status === 'on_trip') throw new AppError('INVALID_STATE', 'This driver is on a trip');
  const data: Record<string, unknown> = { ...input };
  if (input.licenseExpiry) data.licenseExpiry = atNoon(input.licenseExpiry);
  if (input.licenseNo) data.licenseNo = input.licenseNo.toUpperCase();
  try {
    res.json(await db().driver.update({ where: { id }, data }));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'This employee is already a driver');
    throw e;
  }
});

// ---------------------------------------------------------------- shipments

const partyInput = z.object({ customerId: objectId.optional(), name: optStr(120), phone: optStr(20), gstin: optStr(15), address: optStr(200), city: optStr(60) });
type Party = { customerId: string; name: string; phone?: string; gstin?: string; address?: string; city?: string };
type Address = { line1?: string; city?: string } | null;

/** Consignor/consignee: an existing customer, or a new one saved for next time (a phone makes them findable). */
async function resolveParty(p: z.infer<typeof partyInput>, label: string): Promise<Party> {
  if (p.customerId) {
    const c = await db().customer.findFirst({ where: { id: p.customerId } });
    if (!c) throw notFound(label);
    const a = c.address as Address;
    return { customerId: c.id, name: c.name, phone: c.phone ?? undefined, gstin: c.gstin ?? undefined, address: p.address ?? a?.line1 ?? undefined, city: p.city ?? a?.city ?? undefined };
  }
  if (!p.name) throw new AppError('VALIDATION_FAILED', `Choose or enter the ${label.toLowerCase()}`, { fields: { [label.toLowerCase()]: 'Required' } });
  const existing = p.phone ? await db().customer.findFirst({ where: { phone: p.phone } }) : null;
  const c = existing ?? (await db().customer.create({ data: { name: p.name, phone: p.phone, gstin: p.gstin?.toUpperCase(), address: { line1: p.address, city: p.city } } }));
  return { customerId: c.id, name: c.name, phone: c.phone ?? undefined, gstin: c.gstin ?? undefined, address: p.address, city: p.city };
}

const partyColumns = (prefix: 'consignor' | 'consignee', p: Party) => ({
  [`${prefix}CustomerId`]: p.customerId, [`${prefix}Name`]: p.name, [`${prefix}Phone`]: p.phone, [`${prefix}Gstin`]: p.gstin, [`${prefix}Address`]: p.address, [`${prefix}City`]: p.city,
});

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
  const statuses = list(req.query.status);
  const terms = list(req.query.terms);
  const billTo = uid(req.query.billTo);
  const where = {
    AND: [branchScope(req), dateRange(req), search(req, ['number', 'consignorName', 'consigneeName', 'origin', 'destination', 'invoiceRef', 'ewayBillNo', 'tripNumber'])],
    ...(statuses ? { status: { in: statuses as LogisticsShipmentStatus[] } } : {}),
    ...(req.query.unassigned === '1' ? { tripId: null } : {}),
    ...(req.query.unbilled === '1' ? { invoiceId: null } : {}),
    ...(billTo ? { billToCustomerId: billTo } : {}),
    ...(terms ? { freightTerms: { in: terms as (typeof FREIGHT_TERMS)[number][] } } : {}),
  };
  const [items, total, counts] = await Promise.all([
    db().shipment.findMany({ where, include: SHIPMENT_INCLUDE, orderBy: [{ date: 'desc' }, { number: 'desc' }], skip, take: limit }),
    db().shipment.count({ where }),
    db().shipment.groupBy({ by: ['status'], where: branchScope(req), _count: { _all: true } }),
  ]);
  res.json({ items: items.map(shipmentView), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) });
});

logisticsRouter.post('/logistics/shipments', requirePermission('logistics.shipment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(shipmentSchema, req.body);
  const branch = await db().branch.findFirst({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const s = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const consignor = await resolveParty(input.consignor, 'Consignor');
    const consignee = await resolveParty(input.consignee, 'Consignee');
    let billTo: { customerId: string; name: string } = input.freightTerms === 'to_pay' ? consignee : consignor;
    if (input.freightTerms === 'billed' && input.billToCustomerId) {
      const c = await db().customer.findFirst({ where: { id: input.billToCustomerId }, select: { id: true, name: true } });
      if (!c) throw notFound('Billing account');
      billTo = { customerId: c.id, name: c.name };
    }
    const date = input.date ? atNoon(input.date) : new Date();
    const number = await nextNumber('LR', { scope: branch.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const { consignor: _c, consignee: _e, billToCustomerId: _b, chargedWeightGrams, expectedBy, date: _d, ...rest } = input;
    return db().shipment.create({
      data: {
        ...rest, ...partyColumns('consignor', consignor), ...partyColumns('consignee', consignee), number, date,
        billToCustomerId: billTo.customerId, billToName: billTo.name, chargedWeightGrams: chargedWeightGrams ?? input.weightGrams,
        expectedBy: expectedBy ? atNoon(expectedBy) : undefined, createdBy: req.auth!.userId,
        history: { create: [{ status: 'booked', at: new Date(), by: req.auth!.userName }] },
      } as Prisma.ShipmentUncheckedCreateInput,
      include: SHIPMENT_INCLUDE,
    });
  });
  await audit(req, { action: 'shipment.booked', entity: 'shipment', entityId: s.id, summary: `${s.number}: ${s.origin} → ${s.destination}, ${s.packages} pkg, freight ${rupees(input.freightMinor)} (${input.freightTerms.replace('_', '-')})` });
  res.status(201).json(shipmentView(s));
});

const TRIP_BRIEF = { id: true, number: true, vehicleNo: true, driverName: true, status: true, startedAt: true } as const;

logisticsRouter.get('/logistics/shipments/:id', requirePermission('logistics.shipment.view'), async (req, res) => {
  const s = await db().shipment.findFirst({ where: { id: idParam(req, 'id', 'Shipment'), ...branchScope(req) }, include: SHIPMENT_INCLUDE });
  if (!s) throw notFound('Shipment');
  const trip = s.tripId ? await db().trip.findFirst({ where: { id: s.tripId }, select: TRIP_BRIEF }) : null;
  res.json({ shipment: shipmentView(s), trip });
});

/**
 * Lorry receipt / consignment note for printing: consignor, consignee, goods, weights, freight terms
 * and amount, the trip (vehicle, driver) once loaded, and the GTA tax settings printed on it.
 */
logisticsRouter.get('/logistics/shipments/:id/print', requirePermission('logistics.shipment.view'), async (req, res) => {
  const s = await db().shipment.findFirst({ where: { id: idParam(req, 'id', 'Shipment'), ...branchScope(req) }, include: SHIPMENT_INCLUDE });
  if (!s) throw notFound('Shipment');
  const [{ seller, terms }, trip, settings] = await Promise.all([
    sellerOf(req, s.branchId),
    s.tripId ? db().trip.findFirst({ where: { id: s.tripId }, select: { ...TRIP_BRIEF, plannedStart: true } }) : null,
    db().logisticsSettings.findFirst(),
  ]);
  res.json({
    seller, terms, shipment: shipmentView(s), trip,
    tax: { sac: settings?.sac ?? '996511', freightTaxRate: settings?.freightTaxRate ?? 500, reverseCharge: settings?.reverseCharge ?? false, note: settings?.invoiceNote ?? undefined },
  });
});

logisticsRouter.patch('/logistics/shipments/:id', requirePermission('logistics.shipment.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Shipment');
  const input = sent(parse(shipmentSchema.pick({ packages: true, packaging: true, description: true, weightGrams: true, chargedWeightGrams: true, declaredValueMinor: true, invoiceRef: true, ewayBillNo: true, freightMinor: true, otherChargesMinor: true, expectedBy: true, destination: true }).partial(), req.body), req.body);
  const s = await db().shipment.findFirst({ where: { id, ...branchScope(req) } });
  if (!s) throw notFound('Shipment');
  if (s.invoiceId) throw new AppError('INVALID_STATE', 'This shipment is invoiced; raise a credit note to change the freight');
  if (!['booked', 'picked_up'].includes(s.status)) throw new AppError('INVALID_STATE', 'Only shipments not yet in transit can be edited');
  const data: Record<string, unknown> = { ...input };
  if (input.expectedBy) data.expectedBy = atNoon(input.expectedBy);
  const r = await db().shipment.updateMany({ where: { id, status: s.status, invoiceId: null }, data });
  if (!r.count) throw new AppError('CONFLICT', 'The shipment changed; reload');
  await audit(req, { action: 'shipment.updated', entity: 'shipment', entityId: id, summary: `${s.number} updated` });
  res.json(shipmentView((await db().shipment.findFirst({ where: { id }, include: SHIPMENT_INCLUDE }))!));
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
  const s = await db().shipment.findFirst({ where: { id, ...branchScope(req) } });
  if (!s) throw notFound('Shipment');
  if (!SHIP_FLOW[s.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `A ${s.status.replace('_', ' ')} shipment cannot move to ${input.status.replace('_', ' ')}`);
  const trip = s.tripId ? await db().trip.findFirst({ where: { id: s.tripId }, select: { id: true, status: true } }) : null;
  const data: Prisma.ShipmentUncheckedUpdateManyInput = { status: input.status };
  if (input.status === 'picked_up' && !trip) throw new AppError('INVALID_STATE', 'Assign the shipment to a trip before pick-up');
  if (input.status === 'in_transit' && trip?.status !== 'dispatched') throw new AppError('INVALID_STATE', 'Dispatch the trip to put its shipments in transit');
  if (input.status === 'delivered') {
    if (!input.pod) throw new AppError('VALIDATION_FAILED', 'Record the proof of delivery', { fields: { 'pod.receiverName': 'Required' } });
    const at = input.pod.at ? new Date(input.pod.at) : new Date();
    if (isNaN(+at) || +at > Date.now() + 5 * 60_000) throw new AppError('VALIDATION_FAILED', 'Delivery time cannot be in the future', { fields: { 'pod.at': 'Invalid time' } });
    Object.assign(data, { podReceiverName: input.pod.receiverName, podReceiverPhone: input.pod.receiverPhone ?? null, podAt: at, podRemarks: input.pod.remarks ?? null, podPackagesReceived: input.pod.packagesReceived ?? null, podRecordedBy: req.auth!.userName });
  }
  if (input.status === 'failed') {
    if (!input.note) throw new AppError('VALIDATION_FAILED', 'Note why delivery failed', { fields: { note: 'Required' } });
    data.failReason = input.note;
  }
  if (input.status === 'cancelled' && s.invoiceId) throw new AppError('INVALID_STATE', 'This shipment is invoiced; raise a credit note first');
  // Back to booked (pick-up undone, or a failed delivery to re-attempt on another trip): it leaves its trip.
  if (input.status === 'booked' || input.status === 'cancelled') Object.assign(data, { tripId: null, tripNumber: null });
  const out = await inTransaction(async () => {
    const r = await db().shipment.updateMany({ where: { id, status: s.status }, data });
    if (!r.count) throw new AppError('CONFLICT', 'The shipment changed; reload');
    await db().shipmentEvent.create({ data: { shipmentId: id, status: input.status, at: new Date(), by: req.auth!.userName, note: input.note ?? (input.pod ? `Received by ${input.pod.receiverName}` : undefined) } });
    return (await db().shipment.findFirst({ where: { id }, include: SHIPMENT_INCLUDE }))!;
  });
  await audit(req, { action: 'shipment.status', entity: 'shipment', entityId: id, summary: `${s.number} → ${input.status.replace('_', ' ')}${input.pod ? ` (POD: ${input.pod.receiverName})` : ''}` });
  res.json(shipmentView(out));
});

const evaluateCan = (req: Request, permission: string) => Boolean(req.auth && evaluate(req.auth, permission).allowed);

// ---------------------------------------------------------------- freight billing

type ShipmentDoc = Awaited<ReturnType<typeof loadShipments>>[number];
async function loadShipments(req: Request, ids: string[]) {
  return db().shipment.findMany({ where: { id: { in: ids }, ...branchScope(req) } });
}

const shipmentLine = (s: ShipmentDoc, productId: string) => ({
  productId, qtyMilli: 1000, unitPriceMinor: s.freightMinor + (s.otherChargesMinor ?? 0),
  name: `LR ${s.number}: ${s.origin} → ${s.destination}, ${s.packages} pkg, ${(s.chargedWeightGrams / 1000).toLocaleString('en-IN')} kg`.slice(0, 120),
});

function checkBillable(rows: ShipmentDoc[], customerId: string) {
  for (const s of rows) {
    if (s.invoiceId) throw new AppError('INVALID_STATE', `${s.number} is already invoiced (${s.invoiceNumber})`);
    if (s.status === 'cancelled') throw new AppError('INVALID_STATE', `${s.number} is cancelled`);
    if (s.billToCustomerId !== customerId) throw new AppError('VALIDATION_FAILED', `${s.number} is billed to ${s.billToName}, not this customer`);
  }
}

/** The invoice a retried request (same idempotency key) already created. */
const invoiceByKey = (key: string) => db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: { lines: { orderBy: { lineNo: 'asc' } } } });

async function billShipments(req: Request, rows: ShipmentDoc[], customerId: string, body: { payments: z.infer<typeof payments>; preview?: boolean; billDiscountMinor?: number }, res: Response) {
  const branchId = rows[0]!.branchId;
  if (rows.some((s) => s.branchId !== branchId)) throw new AppError('VALIDATION_FAILED', 'Bill shipments of one branch at a time');
  if (body.preview) {
    const fp = await freightProductId();
    res.json(await quoteSale(await ctxFrom(req), { branchId, customerId, lines: rows.map((s) => shipmentLine(s, fp.id)), billDiscountMinor: body.billDiscountMinor }));
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const inv = await inTransaction(async () => {
    const ctx: Ctx = await ctxFrom(req);
    if (key) {
      const existing = await invoiceByKey(key);
      if (existing) return existing;
    }
    const fresh = (await loadShipments(req, rows.map((s) => s.id))).sort((a, b) => +a.date - +b.date);
    checkBillable(fresh, customerId);
    const fp = await freightProductId();
    const sale = await createSale(ctx, {
      branchId, customerId, lines: fresh.map((s) => shipmentLine(s, fp.id)), payments: body.payments, billDiscountMinor: body.billDiscountMinor,
      notes: [fresh.length > 1 ? `Freight for ${fresh.length} consignments` : `Freight for LR ${fresh[0]!.number} (${fresh[0]!.freightTerms.replace('_', '-')})`, fp.note].filter(Boolean).join('\n'),
      idempotencyKey: key, source: { kind: fresh.length > 1 ? 'freight_bill' : 'shipment', id: fresh.length > 1 ? undefined : fresh[0]!.id, number: fresh.length > 1 ? undefined : fresh[0]!.number }, trustedPrices: true,
    });
    const r = await db().shipment.updateMany({ where: { id: { in: fresh.map((s) => s.id) }, invoiceId: null }, data: { invoiceId: sale.id, invoiceNumber: sale.number } });
    if (r.count !== fresh.length) throw new AppError('CONFLICT', 'A shipment was billed by someone else; reload');
    return sale;
  });
  await audit(req, { action: 'freight.invoiced', entity: 'salesInvoice', entityId: inv.id, summary: `Freight invoice ${inv.number} for ${rows.length} shipment(s): ${rows.map((s) => s.number).join(', ')}` });
  res.status(201).json(inv);
}

/** A retried request (same idempotency key) gets the invoice the first attempt created. */
async function replayed(req: Request, res: Response) {
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (!key || req.body?.preview) return false;
  const prior = await invoiceByKey(key);
  if (prior) res.status(201).json(prior);
  return Boolean(prior);
}

/** Invoices one shipment to its paying party (consignor for paid, consignee for to-pay, the account for billed). */
logisticsRouter.post('/logistics/shipments/:id/invoice', requirePermission('logistics.freight.create'), async (req, res) => {
  const input = parse(z.object({ payments, preview: z.boolean().optional(), billDiscountMinor: minor.optional() }), req.body);
  const rows = await loadShipments(req, [idParam(req, 'id', 'Shipment')]);
  if (!rows.length) throw notFound('Shipment');
  const s = rows[0]!;
  if (!s.billToCustomerId) throw new AppError('VALIDATION_FAILED', 'This shipment has no paying party');
  if (await replayed(req, res)) return;
  if (!input.preview) checkBillable(rows, s.billToCustomerId);
  await billShipments(req, rows, s.billToCustomerId, input, res);
});

/** One invoice for many shipments of one account (typically "billed" consignments for the month). */
logisticsRouter.post('/logistics/billing/consolidated', requirePermission('logistics.freight.create'), async (req, res) => {
  const input = parse(z.object({ customerId: objectId, shipmentIds: z.array(objectId).min(1, 'Choose shipments').max(200), payments, preview: z.boolean().optional(), billDiscountMinor: minor.optional() }), req.body);
  if (await replayed(req, res)) return;
  const ids = [...new Set(input.shipmentIds)];
  const rows = await loadShipments(req, ids);
  if (rows.length !== ids.length) throw notFound('Shipment');
  checkBillable(rows, input.customerId);
  await billShipments(req, rows.sort((a, b) => +a.date - +b.date), input.customerId, input, res);
});

/** Unbilled, non-cancelled shipments grouped by paying party. */
logisticsRouter.get('/logistics/billing/unbilled', requirePermission('logistics.freight.create'), async (req, res) => {
  const rows = await rawQuery<{ id: string | null; name: string | null; n: number; delivered: number; freight: bigint; terms: string[]; oldest: Date }>(Prisma.sql`
    SELECT "billToCustomerId" AS id, min("billToName") AS name, count(*)::int AS n,
           (count(*) FILTER (WHERE status = 'delivered'))::int AS delivered,
           sum("freightMinor" + "otherChargesMinor") AS freight,
           array_agg(DISTINCT "freightTerms"::text) AS terms, min(date) AS oldest
      FROM shipments
     WHERE "organizationId" = ${req.auth!.organizationId}::uuid AND "invoiceId" IS NULL AND status <> 'cancelled' ${branchSql(req)}
     GROUP BY "billToCustomerId"
     ORDER BY freight DESC`);
  const ids = rows.map((r) => r.id).filter((x): x is string => Boolean(x));
  const customers = new Map((await db().customer.findMany({ where: { id: { in: ids } }, select: { id: true, balanceMinor: true, creditLimitMinor: true, gstin: true, phone: true } })).map((c) => [c.id, c]));
  res.json({ items: rows.map((r) => ({ customerId: r.id, name: r.name, shipments: r.n, delivered: r.delivered, freightMinor: Number(r.freight), terms: r.terms, oldest: r.oldest, customer: (r.id && customers.get(r.id)) ?? null })) });
});

// ---------------------------------------------------------------- trips

logisticsRouter.get('/logistics/trips', requirePermission('logistics.trip.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const statuses = list(req.query.status);
  const where = { AND: [branchScope(req), search(req, ['number', 'vehicleNo', 'driverName', 'origin', 'destination'])], ...(statuses ? { status: { in: statuses as never[] } } : {}) };
  const [items, total] = await Promise.all([
    db().trip.findMany({ where, include: TRIP_INCLUDE, orderBy: [{ plannedStart: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], skip, take: limit }),
    db().trip.count({ where }),
  ]);
  const ships = await db().shipment.findMany({ where: { tripId: { in: items.map((t) => t.id) } }, select: { tripId: true, status: true, chargedWeightGrams: true, freightMinor: true, otherChargesMinor: true } });
  const agg = new Map<string, { n: number; delivered: number; weight: number; freight: number }>();
  for (const s of ships) {
    const a = agg.get(s.tripId!) ?? { n: 0, delivered: 0, weight: 0, freight: 0 };
    a.n++; a.delivered += s.status === 'delivered' ? 1 : 0; a.weight += s.chargedWeightGrams ?? 0; a.freight += s.freightMinor + (s.otherChargesMinor ?? 0);
    agg.set(s.tripId!, a);
  }
  res.json({ items: items.map((t) => ({ ...tripView(t), load: agg.get(t.id) ?? { n: 0, delivered: 0, weight: 0, freight: 0 }, expenseMinor: t.expenses.reduce((a, e) => a + e.amountMinor, 0) })), total, page: p, limit });
});

async function assignable(req: Request, ids: string[]) {
  const rows = await db().shipment.findMany({ where: { id: { in: ids }, ...branchScope(req) } });
  if (rows.length !== new Set(ids).size) throw notFound('Shipment');
  for (const s of rows) {
    if (s.status !== 'booked') throw new AppError('INVALID_STATE', `${s.number} is ${s.status.replace('_', ' ')}, not waiting for dispatch`);
    if (s.tripId) throw new AppError('INVALID_STATE', `${s.number} is already on trip ${s.tripNumber}`);
  }
  return rows;
}

logisticsRouter.post('/logistics/trips', requirePermission('logistics.trip.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, vehicleId: objectId, driverId: objectId, origin: z.string().trim().min(2).max(60), destination: z.string().trim().min(2).max(60), plannedStart: z.string().optional(), shipmentIds: z.array(objectId).max(200).default([]), note: optStr(300) }), req.body);
  const [v, d, branch] = await Promise.all([
    db().fleetVehicle.findFirst({ where: { id: input.vehicleId, ...fleetScope(req) } }),
    db().driver.findFirst({ where: { id: input.driverId, ...fleetScope(req) } }),
    db().branch.findFirst({ where: { id: input.branchId }, select: { code: true } }),
  ]);
  if (!v) throw notFound('Vehicle');
  if (!d) throw notFound('Driver');
  if (!branch) throw notFound('Branch');
  if (!usableAt(v, input.branchId)) throw new AppError('VALIDATION_FAILED', `${v.registrationNo} belongs to another branch`, { fields: { vehicleId: 'Another branch' } });
  if (!usableAt(d, input.branchId)) throw new AppError('VALIDATION_FAILED', `${d.name} works at another branch`, { fields: { driverId: 'Another branch' } });
  if (['maintenance', 'inactive'].includes(v.status)) throw new AppError('INVALID_STATE', `${v.registrationNo} is ${v.status}`);
  if (d.status === 'inactive') throw new AppError('INVALID_STATE', `${d.name} is inactive`);
  const t = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const ships = await assignable(req, input.shipmentIds);
    const number = await nextNumber('TRP', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const plannedStart = input.plannedStart ? new Date(input.plannedStart) : new Date();
    const x = await db().trip.create({
      data: {
        number, branchId: input.branchId, vehicleId: v.id, vehicleNo: v.registrationNo, driverId: d.id, driverName: d.name, origin: input.origin, destination: input.destination,
        plannedStart: isNaN(+plannedStart) ? new Date() : plannedStart, note: input.note, createdBy: req.auth!.userId,
        history: { create: [{ status: 'planned', at: new Date(), by: req.auth!.userName }] },
      },
    });
    if (ships.length) {
      const r = await db().shipment.updateMany({ where: { id: { in: ships.map((s) => s.id) }, tripId: null, status: 'booked' }, data: { tripId: x.id, tripNumber: number } });
      if (r.count !== ships.length) throw new AppError('CONFLICT', 'A shipment was assigned by someone else; reload');
    }
    return (await db().trip.findFirst({ where: { id: x.id }, include: TRIP_INCLUDE }))!;
  });
  await audit(req, { action: 'trip.planned', entity: 'trip', entityId: t.id, summary: `Trip ${t.number}: ${v.registrationNo} with ${d.name}, ${input.shipmentIds.length} shipment(s) to ${input.destination}` });
  res.status(201).json(tripView(t));
});

const VEHICLE_BRIEF = { id: true, registrationNo: true, type: true, capacityKg: true, odometerKm: true, status: true, fitnessExpiry: true, insuranceExpiry: true, permitExpiry: true } as const;
const DRIVER_BRIEF = { id: true, name: true, phone: true, licenseNo: true, licenseExpiry: true, status: true, bataPerDayMinor: true } as const;

async function tripDetail(id: string) {
  const t = await db().trip.findFirst({ where: { id }, include: TRIP_INCLUDE });
  if (!t) return null;
  const [ships, expenses, vehicle, driver] = await Promise.all([
    db().shipment.findMany({ where: { tripId: t.id }, include: SHIPMENT_INCLUDE, orderBy: { number: 'asc' } }),
    db().expense.findMany({ where: { id: { in: t.expenses.map((e) => e.expenseId) } }, select: { id: true, status: true, number: true } }),
    db().fleetVehicle.findFirst({ where: { id: t.vehicleId }, select: VEHICLE_BRIEF }),
    db().driver.findFirst({ where: { id: t.driverId }, select: DRIVER_BRIEF }),
  ]);
  const status = new Map(expenses.map((e) => [e.id, e.status]));
  const exp = t.expenses.map((e) => ({ ...tripExpenseView(e), status: status.get(e.expenseId) ?? 'posted' }));
  const freight = ships.filter((s) => s.status !== 'cancelled').reduce((a, s) => a + s.freightMinor + (s.otherChargesMinor ?? 0), 0);
  const cost = exp.filter((e) => e.status === 'posted').reduce((a, e) => a + e.amountMinor, 0);
  const weight = ships.reduce((a, s) => a + (s.chargedWeightGrams ?? 0), 0);
  const checks = t.status === 'planned' ? dispatchIssues(t, vehicle, driver, ships) : [];
  return {
    trip: { ...tripView(t), expenses: exp }, shipments: ships.map(shipmentView), vehicle, driver, checks,
    totals: { freightMinor: freight, expenseMinor: cost, profitMinor: freight - cost, weightGrams: weight, km: t.endOdometerKm && t.startOdometerKm ? t.endOdometerKm - t.startOdometerKm : null, loadPct: vehicle?.capacityKg ? Math.round((weight / 1000 / vehicle.capacityKg) * 100) : null },
  };
}

async function loadTrip(req: Request) {
  const t = await db().trip.findFirst({ where: { id: idParam(req, 'id', 'Trip'), ...branchScope(req) }, include: { expenses: true, shipments: { select: { id: true } } } });
  if (!t) throw notFound('Trip');
  return t;
}

logisticsRouter.get('/logistics/trips/:id', requirePermission('logistics.trip.view'), async (req, res) => {
  const t = await loadTrip(req);
  res.json(await tripDetail(t.id));
});

logisticsRouter.post('/logistics/trips/:id/shipments', requirePermission('logistics.trip.edit'), async (req, res) => {
  const input = parse(z.object({ add: z.array(objectId).max(200).default([]), remove: z.array(objectId).max(200).default([]) }), req.body);
  const t = await loadTrip(req);
  if (t.status !== 'planned') throw new AppError('INVALID_STATE', 'Shipments can be changed only before the trip is dispatched');
  await inTransaction(async () => {
    const add = await assignable(req, input.add);
    if (add.length) {
      const r = await db().shipment.updateMany({ where: { id: { in: add.map((s) => s.id) }, tripId: null, status: 'booked' }, data: { tripId: t.id, tripNumber: t.number } });
      if (r.count !== add.length) throw new AppError('CONFLICT', 'A shipment was assigned by someone else; reload');
    }
    if (input.remove.length) {
      const ids = [...new Set(input.remove)];
      const r = await db().shipment.updateMany({ where: { id: { in: ids }, tripId: t.id, status: { in: ['booked', 'picked_up'] } }, data: { status: 'booked', tripId: null, tripNumber: null } });
      if (r.count !== ids.length) throw new AppError('INVALID_STATE', 'Only shipments of this trip that are not in transit can be removed');
    }
  });
  res.json(await tripDetail(t.id));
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
  if (!t.shipments.length) throw new AppError('VALIDATION_FAILED', 'Load at least one shipment before dispatch');
  const [vehicleDocs, driverDoc, loaded] = await Promise.all([
    db().fleetVehicle.findFirst({ where: { id: t.vehicleId }, select: { registrationNo: true, capacityKg: true, fitnessExpiry: true, insuranceExpiry: true, permitExpiry: true } }),
    db().driver.findFirst({ where: { id: t.driverId }, select: { name: true, licenseExpiry: true } }),
    db().shipment.findMany({ where: { tripId: t.id }, select: { status: true, weightGrams: true } }),
  ]);
  const issues = dispatchIssues(t, vehicleDocs, driverDoc, loaded);
  if (issues.length && !input.override) throw new AppError('INVALID_STATE', `This trip cannot leave: ${issues.join('; ')}`, { issues, canOverride: evaluateCan(req, 'logistics.override.approve') });
  if (issues.length && !evaluateCan(req, 'logistics.override.approve')) throw new AppError('FORBIDDEN', 'Only a manager allowed to override can dispatch this trip', { permission: 'logistics.override.approve', issues });
  const busy = await db().trip.findFirst({ where: { id: { not: t.id }, status: 'dispatched', OR: [{ vehicleId: t.vehicleId }, { driverId: t.driverId }] }, select: { number: true, vehicleId: true } });
  if (busy) throw new AppError('CONFLICT', `${busy.vehicleId === t.vehicleId ? t.vehicleNo : t.driverName} is still on trip ${busy.number}`);
  const v = await db().fleetVehicle.findFirst({ where: { id: t.vehicleId }, select: { odometerKm: true, status: true } });
  if (v && ['maintenance', 'inactive'].includes(v.status)) throw new AppError('INVALID_STATE', `${t.vehicleNo} is ${v.status}`);
  const start = input.startOdometerKm ?? v?.odometerKm ?? 0;
  if (v && start < (v.odometerKm ?? 0)) throw new AppError('VALIDATION_FAILED', `Odometer cannot be below ${v.odometerKm} km`, { fields: { startOdometerKm: 'Lower than last reading' } });
  const now = new Date();
  const by = req.auth!.userName;
  await inTransaction(async () => {
    const override = issues.length && input.override ? { overrideBy: by, overrideAt: now, overrideReason: input.override.reason, overrideIssues: issues } : {};
    const r = await db().trip.updateMany({ where: { id: t.id, status: 'planned' }, data: { status: 'dispatched', startedAt: now, startOdometerKm: start, ...override } });
    if (!r.count) throw new AppError('CONFLICT', 'The trip changed; reload');
    await db().tripEvent.create({ data: { tripId: t.id, status: 'dispatched', at: now, by, ...(input.override && issues.length ? { note: `Override: ${input.override.reason}` } : {}) } });
    const ships = await db().shipment.findMany({ where: { tripId: t.id, status: { in: ['booked', 'picked_up'] } }, select: { id: true, status: true } });
    const events: Prisma.ShipmentEventCreateManyInput[] = [];
    for (const s of ships) {
      if (s.status === 'booked') events.push({ shipmentId: s.id, status: 'picked_up', at: now, by, note: `Loaded on ${t.vehicleNo}` });
      events.push({ shipmentId: s.id, status: 'in_transit', at: new Date(+now + 1), by, note: `Trip ${t.number}` });
    }
    if (ships.length) {
      await db().shipment.updateMany({ where: { id: { in: ships.map((s) => s.id) } }, data: { status: 'in_transit' } });
      await db().shipmentEvent.createMany({ data: events });
    }
    await db().fleetVehicle.update({ where: { id: t.vehicleId }, data: { status: 'on_trip', odometerKm: start } });
    await db().driver.update({ where: { id: t.driverId }, data: { status: 'on_trip' } });
  });
  await audit(req, { action: 'trip.dispatched', entity: 'trip', entityId: t.id, summary: `Trip ${t.number} dispatched (${t.vehicleNo}, ${t.driverName})` });
  if (issues.length) await audit(req, { action: 'trip.dispatch_override', entity: 'trip', entityId: t.id, summary: `Trip ${t.number} dispatched despite: ${issues.join('; ')}. Reason: ${input.override!.reason}` });
  res.json(await tripDetail(t.id));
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
  const pending = await db().shipment.findMany({ where: { tripId: t.id, status: { in: ['picked_up', 'in_transit'] } }, select: { number: true } });
  if (pending.length) throw new AppError('INVALID_STATE', `Record delivery or failure for ${pending.map((s) => s.number).join(', ')} first`);
  const now = new Date();
  const driver = await db().driver.findFirst({ where: { id: t.driverId }, select: { bataPerDayMinor: true, name: true } });
  const rate = driver?.bataPerDayMinor ?? 0;
  const days = Math.max(1, Math.ceil((+now - +(t.startedAt ?? now)) / 86_400_000));
  const recorded = t.expenses.filter((e) => e.type === 'bata').reduce((a, e) => a + e.amountMinor, 0);
  const bataDue = Math.max(0, rate * days - recorded);
  let bataExpense: { number: string } | null = null;
  await inTransaction(async () => {
    const r = await db().trip.updateMany({ where: { id: t.id, status: 'dispatched' }, data: { status: 'completed', completedAt: now, endOdometerKm: input.endOdometerKm } });
    if (!r.count) throw new AppError('CONFLICT', 'The trip changed; reload');
    await db().tripEvent.create({ data: { tripId: t.id, status: 'completed', at: now, by: req.auth!.userName, note: `${input.endOdometerKm - (t.startOdometerKm ?? 0)} km` } });
    if (bataDue > 0) {
      const ctx = await ctxFrom(req);
      const e = await recordTripExpense(req, ctx, t, { type: 'bata', amountMinor: bataDue, taxMinor: 0, method: input.bataMethod, note: `${days} day(s) × ${rupees(rate)}${recorded ? ` less ${rupees(recorded)} already paid` : ''}`, payee: t.driverName ?? undefined }, `bata:${t.id}`);
      await db().trip.update({ where: { id: t.id }, data: { bataDays: days, bataRatePerDayMinor: rate, bataAmountMinor: bataDue, bataExpenseId: e.id } });
      bataExpense = { number: e.number };
    }
    await db().fleetVehicle.updateMany({ where: { id: t.vehicleId, status: 'on_trip' }, data: { status: 'available', odometerKm: input.endOdometerKm } });
    await db().fleetVehicle.updateMany({ where: { id: t.vehicleId, odometerKm: { lt: input.endOdometerKm } }, data: { odometerKm: input.endOdometerKm } });
    await db().driver.updateMany({ where: { id: t.driverId, status: 'on_trip' }, data: { status: 'available' } });
  });
  await audit(req, { action: 'trip.completed', entity: 'trip', entityId: t.id, summary: `Trip ${t.number} completed${bataExpense ? `; driver bata ${rupees(bataDue)} for ${days} day(s) posted (${(bataExpense as { number: string }).number})` : ''}` });
  res.json(await tripDetail(t.id));
});

logisticsRouter.post('/logistics/trips/:id/cancel', requirePermission('logistics.trip.edit'), async (req, res) => {
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(200) }), req.body);
  const t = await loadTrip(req);
  if (t.status !== 'planned') throw new AppError('INVALID_STATE', 'Only a planned trip can be cancelled');
  if (t.expenses.length) throw new AppError('INVALID_STATE', 'This trip has expenses; void them in Expenses first or complete the trip');
  await inTransaction(async () => {
    const r = await db().trip.updateMany({ where: { id: t.id, status: 'planned' }, data: { status: 'cancelled' } });
    if (!r.count) throw new AppError('CONFLICT', 'The trip changed; reload');
    await db().tripEvent.create({ data: { tripId: t.id, status: 'cancelled', at: new Date(), by: req.auth!.userName, note: input.reason } });
    await db().shipment.updateMany({ where: { tripId: t.id }, data: { status: 'booked', tripId: null, tripNumber: null } });
  });
  await audit(req, { action: 'trip.cancelled', entity: 'trip', entityId: t.id, summary: `Trip ${t.number} cancelled: ${input.reason}` });
  res.json(await tripDetail(t.id));
});

// ---------------------------------------------------------------- trip expenses (posted to the ledger as expenses)

const EXPENSE_ACCOUNT: Record<(typeof TRIP_EXPENSE_TYPES)[number], { code: string; name: string }> = {
  fuel: { code: '6310', name: 'Vehicle fuel' }, toll: { code: '6320', name: 'Tolls & permits' }, bata: { code: '6330', name: 'Driver bata' },
  loading: { code: '6340', name: 'Loading & unloading' }, repair: { code: '6700', name: 'Repairs & maintenance' }, other: { code: '6300', name: 'Transport & freight' },
};

async function expenseAccount(type: (typeof TRIP_EXPENSE_TYPES)[number]) {
  const def = EXPENSE_ACCOUNT[type];
  const a = await db().account.findFirst({ where: { code: def.code } });
  if (a) return a;
  return db().account.create({ data: { code: def.code, name: def.name, type: 'expense', subtype: 'transport' } });
}

type TripDoc = Awaited<ReturnType<typeof loadTrip>>;

/** Records one trip expense as a posted expense (idempotent on `key`) and lists it on the trip. Runs inside the caller's transaction. */
async function recordTripExpense(req: Request, ctx: Ctx, t: TripDoc, input: { type: LogisticsTripExpenseType; amountMinor: number; taxMinor: number; method: 'cash' | 'bank' | 'upi' | 'card' | 'other'; date?: string; payee?: string; reference?: string; note?: string }, key?: string) {
  if (key) {
    const prior = await db().tripExpense.findFirst({ where: { tripId: t.id, key }, select: { expenseId: true } });
    if (prior) return (await db().expense.findFirst({ where: { id: prior.expenseId } }))!;
  }
  const account = await expenseAccount(input.type);
  const date = input.date ? atNoon(input.date) : new Date();
  const number = await nextNumber('EXP', { date, fyStartMonth: ctx.settings.fyStartMonth });
  const label = `${input.type === 'bata' ? 'Driver bata' : input.type[0]!.toUpperCase() + input.type.slice(1)} — trip ${t.number} (${t.vehicleNo})`;
  const e = await db().expense.create({
    data: {
      number, date, branchId: t.branchId, accountId: account.id, payee: input.payee ?? (input.type === 'bata' ? t.driverName : undefined), amountMinor: input.amountMinor, taxMinor: input.taxMinor,
      method: input.method as PaymentMethod, reference: input.reference, note: [label, input.note].filter(Boolean).join(': '), createdBy: req.auth!.userId,
    },
  });
  await postJournal(ctx, {
    date, memo: `Expense ${number} — ${label}`, source: { kind: 'expense', id: e.id, number }, postingKey: `expense:${e.id}`, branchId: t.branchId,
    lines: [{ account: String(account.code), debit: input.amountMinor - input.taxMinor }, { account: '1300', debit: input.taxMinor }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  await db().tripExpense.create({ data: { tripId: t.id, expenseId: e.id, number, type: input.type, amountMinor: input.amountMinor, method: input.method as PaymentMethod, date, note: input.note, key } });
  expenseRecordedAfterCommit(ctx, e, String(account.name ?? ''));
  return e;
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
  const out = await inTransaction(async () => recordTripExpense(req, await ctxFrom(req), t, input, key));
  await audit(req, { action: 'expense.recorded', entity: 'expense', entityId: out.id, summary: `Trip ${t.number}: ${input.type} ${rupees(input.amountMinor)} (${out.number})` });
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
    db().shipment.groupBy({ by: ['status'], where: { ...scope, date: { gte: from, lte: to } }, _count: { _all: true }, _sum: { chargedWeightGrams: true, freightMinor: true, otherChargesMinor: true, packages: true } }),
    db().trip.findMany({ where: { ...scope, status: { in: ['dispatched', 'completed'] }, startedAt: { gte: from, lte: to } }, include: { expenses: true }, orderBy: { startedAt: 'desc' } }),
    db().fleetVehicle.findMany({ where: fleetScope(req), select: { id: true, registrationNo: true, type: true, capacityKg: true, status: true, ownership: true }, orderBy: { registrationNo: 'asc' } }),
  ]);
  const ships = await db().shipment.findMany({ where: { tripId: { in: trips.map((t) => t.id) }, status: { not: 'cancelled' } }, select: { tripId: true, freightMinor: true, otherChargesMinor: true, chargedWeightGrams: true } });
  const voided = new Set((await db().expense.findMany({ where: { id: { in: trips.flatMap((t) => t.expenses.map((e) => e.expenseId)) }, status: 'void' }, select: { id: true } })).map((e) => e.id));
  const tripRows = trips.map((t) => {
    const mine = ships.filter((s) => s.tripId === t.id);
    const freight = mine.reduce((a, s) => a + s.freightMinor + (s.otherChargesMinor ?? 0), 0);
    const byType: Record<string, number> = {};
    for (const e of t.expenses) if (!voided.has(e.expenseId)) byType[e.type] = (byType[e.type] ?? 0) + e.amountMinor;
    const cost = Object.values(byType).reduce((a, b) => a + b, 0);
    const km = t.endOdometerKm && t.startOdometerKm != null ? t.endOdometerKm - t.startOdometerKm : null;
    return { id: t.id, number: t.number, vehicleId: t.vehicleId, vehicleNo: t.vehicleNo, driverName: t.driverName, route: `${t.origin} → ${t.destination}`, status: t.status, startedAt: t.startedAt, completedAt: t.completedAt, shipments: mine.length, weightGrams: mine.reduce((a, s) => a + (s.chargedWeightGrams ?? 0), 0), freightMinor: freight, expenseMinor: cost, expenseByType: byType, profitMinor: freight - cost, km };
  });
  const util = vehicles.map((v) => {
    const mine = tripRows.filter((t) => t.vehicleId === v.id);
    const busyMs = trips.filter((t) => t.vehicleId === v.id).reduce((a, t) => a + Math.max(0, Math.min(+(t.completedAt ?? now), +to) - Math.max(+t.startedAt!, +from)), 0);
    return {
      id: v.id, registrationNo: v.registrationNo, type: v.type, capacityKg: v.capacityKg, status: v.status, trips: mine.length, km: mine.reduce((a, t) => a + (t.km ?? 0), 0),
      daysOnTrip: Math.round((busyMs / 86_400_000) * 10) / 10, utilisationPct: Math.min(100, Math.round((busyMs / (days * 86_400_000)) * 100)),
      freightMinor: mine.reduce((a, t) => a + t.freightMinor, 0), expenseMinor: mine.reduce((a, t) => a + t.expenseMinor, 0),
      avgLoadPct: v.capacityKg && mine.length ? Math.round((mine.reduce((a, t) => a + t.weightGrams / 1000 / v.capacityKg, 0) / mine.length) * 100) : null,
    };
  });
  res.json({
    from, to, days,
    byStatus: byStatus.map((s) => ({ status: s.status, shipments: s._count._all, weightGrams: Number(s._sum.chargedWeightGrams ?? 0), freightMinor: Number(s._sum.freightMinor ?? 0) + Number(s._sum.otherChargesMinor ?? 0), packages: Number(s._sum.packages ?? 0) })),
    trips: tripRows,
    totals: { freightMinor: tripRows.reduce((a, t) => a + t.freightMinor, 0), expenseMinor: tripRows.reduce((a, t) => a + t.expenseMinor, 0), profitMinor: tripRows.reduce((a, t) => a + t.profitMinor, 0), km: tripRows.reduce((a, t) => a + (t.km ?? 0), 0) },
    vehicles: util,
  });
});
