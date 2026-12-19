import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { stateCodeOf } from '@godevsflow/shared/billing';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchOrOrgWide, branchScope, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Warehouse } from '../../models';
import { Customer, Product, SalesInvoice, StockBalance } from '../../models/business';
import { HotelReservation, HotelSettings, HousekeepingLog, ID_PROOFS, Room, RoomInventoryNight, RoomNight, RoomTypeNight, RoomType } from '../../models/hotel';
import { DiningTable, Employee, RestaurantOrder } from '../../models/industry';
import { quoteSale } from '../sales/sales.service';
import { manualAudit, nightAuditRouter } from './night-audit';
import {
  addDays, businessDate, collectDeposit, DEPOSIT_METHODS, depositLeft, fmtNight, holdRoom, holdType, hotelSettings, invoiceLines, isDay, linkRestaurantOrders, loadStay, logRoom, maskId,
  nightCharges, nightsOf, planSettlement, refundDeposit, releaseRoom, releaseStay, releaseType, settleFolio, slabRate, snapshotRooms, type ChargeDoc,
} from './hotel.service';
import { sellerOf } from '../printing/seller';

export const hotelRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : typeof req.query.branchId === 'string' ? req.query.branchId : undefined);
const day = z.string().refine(isDay, 'Use a date (YYYY-MM-DD)');
const payments = z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]);
const refundChoice = z.enum([...DEPOSIT_METHODS, 'keep']).default('keep');
const keyOf = (req: Request) => req.get('idempotency-key')?.slice(0, 80);

async function findStay(req: Request, id: Types.ObjectId) {
  const s = await HotelReservation.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!s) throw notFound('Reservation');
  return s;
}
const roomTypeLite = { name: 1, code: 1, rateMinor: 1, extraBedRateMinor: 1, maxOccupancy: 1, maxExtraBeds: 1, productId: 1, branchId: 1 };

async function resolveGuest(input: { customerId?: string; customer?: { name?: string; phone?: string; email?: string; gstin?: string } }) {
  if (input.customerId) {
    const c = await Customer.findOne({ _id: input.customerId, archivedAt: null }).lean();
    if (!c) throw notFound('Guest');
    return c;
  }
  const g = input.customer;
  if (g?.phone) {
    const c = await Customer.findOne({ phone: g.phone }).lean();
    if (c) return c;
  }
  if (!g?.name || g.name.length < 2) throw new AppError('VALIDATION_FAILED', 'Choose a guest or enter their name', { fields: { 'customer.name': 'Required' } });
  try {
    const gstin = g.gstin?.toUpperCase();
    const [n] = await Customer.create([{ name: g.name, phone: g.phone, email: g.email, gstin, stateCode: stateCodeOf(gstin), group: 'Hotel guests' }]);
    return n!.toObject();
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another guest has this phone number', { fields: { 'customer.phone': 'Already registered' } });
    throw e;
  }
}

const folioTotal = (charges: ChargeDoc[]) => charges.filter((c) => !c.voidedAt).reduce((a, c) => a + c.amountMinor, 0);
function summarise<T extends object>(s: T) {
  const x = s as { idProof?: { type?: string | null; number?: string | null } | null; charges?: ChargeDoc[] };
  return { ...s, charges: undefined, idProof: x.idProof?.number ? { type: x.idProof.type, number: maskId(x.idProof.number) } : undefined, folioMinor: folioTotal(x.charges ?? []) };
}

/** Nights the stay has actually used and the departure night when checking out on `today`. */
function stayedNights(s: { checkIn: string; checkOut: string }, today: string) {
  const end = today >= s.checkOut ? s.checkOut : today > s.checkIn ? today : addDays(s.checkIn, 1);
  return nightsOf(s.checkIn, end);
}

// ================================================================= settings

hotelRouter.get('/hotel/settings', requirePermission('hotel.reservation.view'), async (_req, res) => {
  res.json(await hotelSettings());
});

/** GST slab table for room nights (by tariff per night). An empty table means "use each room type's GST rate". */
hotelRouter.put('/hotel/settings', requirePermission('hotel.room.manage'), async (req, res) => {
  const input = parse(z.object({
    gstSlabs: z.array(z.object({ upToMinor: minor.refine((v) => v > 0, 'Enter the upper limit').nullable(), taxRate: rate })).max(8),
  }), req.body);
  const limits = input.gstSlabs.map((x) => x.upToMinor);
  if (input.gstSlabs.length) {
    if (limits.filter((x) => x === null).length !== 1 || limits.at(-1) !== null) throw new AppError('VALIDATION_FAILED', 'The last slab must have no upper limit, and only the last', { fields: { gstSlabs: 'Last slab has no limit' } });
    for (let i = 1; i < limits.length - 1; i++) if ((limits[i] as number) <= (limits[i - 1] as number)) throw new AppError('VALIDATION_FAILED', 'Upper limits must increase from slab to slab', { fields: { gstSlabs: 'Limits must increase' } });
  }
  const before = await hotelSettings();
  await HotelSettings.updateOne({}, { $set: { gstSlabs: input.gstSlabs, updatedBy: req.auth!.userName } }, { upsert: true });
  const fmt = (x: { upToMinor: number | null; taxRate: number }[]) => x.map((y) => `${y.upToMinor === null ? 'above' : `≤ ₹${(y.upToMinor / 100).toFixed(0)}`}: ${y.taxRate / 100}%`).join(', ') || 'room type rates';
  await audit(req, { action: 'hotel.settings.gst', entity: 'hotelSettings', summary: `Room GST slabs: ${fmt(before.gstSlabs)} → ${fmt(input.gstSlabs)}` });
  res.json(await hotelSettings());
});

// ================================================================= room types & rooms

hotelRouter.get('/hotel/room-types', requirePermission('hotel.reservation.view'), async (req, res) => {
  const types = await RoomType.find({ ...branchScope(req), archivedAt: null }).sort({ rateMinor: 1 }).lean();
  const [products, counts] = await Promise.all([
    Product.find({ _id: { $in: types.map((t) => t.productId) } }, { taxRate: 1, hsn: 1, sku: 1 }).lean(),
    Room.aggregate([{ $match: { ...branchScope(req), archivedAt: null } }, { $group: { _id: '$roomTypeId', n: { $sum: 1 } } }]),
  ]);
  const pm = new Map(products.map((p) => [String(p._id), p]));
  const cm = new Map(counts.map((c) => [String(c._id), c.n as number]));
  res.json({ items: types.map((t) => ({ ...t, taxRate: pm.get(String(t.productId))?.taxRate ?? 0, sac: pm.get(String(t.productId))?.hsn, sku: pm.get(String(t.productId))?.sku, rooms: cm.get(String(t._id)) ?? 0 })) });
});

const typeSchema = z.object({
  branchId: objectId, name: z.string().trim().min(2).max(60), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,10}$/, '2–10 letters or digits'),
  rateMinor: minor.refine((v) => v > 0, 'Enter the tariff'), extraBedRateMinor: minor.default(0), maxOccupancy: z.number().int().min(1).max(12).default(2), maxExtraBeds: z.number().int().min(0).max(4).default(1),
  /** GST rate on the tariff (RATE_SCALE). Required: the applicable slab is the hotel's decision, not a default. */
  taxRate: rate, sac: z.string().trim().regex(/^\d{4,8}$/, '4–8 digits').default('996311'), description: optStr(300),
});

hotelRouter.post('/hotel/room-types', requirePermission('hotel.room.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(typeSchema, req.body);
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  if (!branch) throw notFound('Branch');
  if (await RoomType.exists({ branchId: input.branchId, code: input.code })) throw new AppError('VALIDATION_FAILED', 'This code is already used', { fields: { code: 'Already used' } });
  const t = await inTransaction(async (session) => {
    const sku = `ROOM-${branch.code}-${input.code}`.slice(0, 40);
    const existing = await Product.findOne({ sku }, null, { session }).lean();
    const product = existing ?? (await Product.create([{ name: `Room tariff — ${input.name}`, sku, kind: 'service', unit: 'night', hsn: input.sac, taxRate: input.taxRate, priceIncludesTax: false, salePriceMinor: input.rateMinor, trackInventory: false, tracking: 'none' }], { session }))[0]!;
    const [x] = await RoomType.create([{ branchId: input.branchId, name: input.name, code: input.code, rateMinor: input.rateMinor, extraBedRateMinor: input.extraBedRateMinor, maxOccupancy: input.maxOccupancy, maxExtraBeds: input.maxExtraBeds, description: input.description, productId: product._id }], { session });
    return x!;
  });
  await audit(req, { action: 'hotel.roomtype.created', entity: 'roomType', entityId: t._id, summary: `Room type ${input.name} at ₹${(input.rateMinor / 100).toFixed(2)} + GST ${input.taxRate / 100}%` });
  res.status(201).json(t);
});

hotelRouter.patch('/hotel/room-types/:id', requirePermission('hotel.room.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room type');
  const input = parsePatch(typeSchema.omit({ branchId: true, code: true }).partial(), req.body);
  const t = await RoomType.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!t) throw notFound('Room type');
  const prodSet: Record<string, unknown> = {};
  if (input.taxRate != null) prodSet.taxRate = input.taxRate;
  if (input.sac) prodSet.hsn = input.sac;
  if (input.rateMinor != null) prodSet.salePriceMinor = input.rateMinor;
  if (input.name) prodSet.name = `Room tariff — ${input.name}`;
  const { taxRate: _t, sac: _s, ...own } = input;
  void _t; void _s;
  const out = await inTransaction(async (session) => {
    if (Object.keys(prodSet).length) await Product.updateOne({ _id: t.productId }, { $set: prodSet }, { session });
    return RoomType.findOneAndUpdate({ _id: id }, { $set: own }, { returnDocument: 'after', session }).lean();
  });
  await audit(req, { action: 'hotel.roomtype.updated', entity: 'roomType', entityId: id, summary: `Room type ${out!.name} updated`, changes: input });
  res.json(out);
});

hotelRouter.get('/hotel/rooms', requirePermission('hotel.reservation.view'), async (req, res) => {
  const items = await Room.find({ ...branchScope(req), archivedAt: null }).sort({ floor: 1, number: 1 }).lean();
  res.json({ items });
});

hotelRouter.post('/hotel/rooms', requirePermission('hotel.room.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, number: z.string().trim().min(1).max(10), roomTypeId: objectId, floor: z.string().trim().min(1).max(30).default('Ground') }), req.body);
  const t = await RoomType.findOne({ _id: input.roomTypeId, branchId: input.branchId, archivedAt: null }).lean();
  if (!t) throw new AppError('VALIDATION_FAILED', 'Choose a room type of this branch', { fields: { roomTypeId: 'Not found' } });
  try {
    const [r] = await Room.create([{ ...input, status: 'vacant_clean' }]);
    await audit(req, { action: 'hotel.room.created', entity: 'room', entityId: r!._id, summary: `Room ${r!.number} (${t.name}) added` });
    res.status(201).json(r);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'This room number already exists', { fields: { number: 'Already exists' } });
    throw e;
  }
});

hotelRouter.patch('/hotel/rooms/:id', requirePermission('hotel.room.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const input = parse(z.object({ roomTypeId: objectId.optional(), floor: z.string().trim().min(1).max(30).optional() }), req.body);
  const r = await Room.findOne({ _id: id, ...branchScope(req), archivedAt: null }).lean();
  if (!r) throw notFound('Room');
  if (input.roomTypeId && input.roomTypeId !== String(r.roomTypeId)) {
    const t = await RoomType.findOne({ _id: input.roomTypeId, branchId: r.branchId, archivedAt: null }).lean();
    if (!t) throw new AppError('VALIDATION_FAILED', 'Choose a room type of this branch', { fields: { roomTypeId: 'Not found' } });
    if (await HotelReservation.exists({ roomId: r._id, status: { $in: ['booked', 'checked_in'] } })) throw new AppError('INVALID_STATE', `Room ${r.number} has open reservations; move them first`);
  }
  const out = await Room.findOneAndUpdate({ _id: id }, { $set: input }, { returnDocument: 'after' }).lean();
  res.json(out);
});

hotelRouter.delete('/hotel/rooms/:id', requirePermission('hotel.room.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const r = await Room.findOne({ _id: id, ...branchScope(req), archivedAt: null }).lean();
  if (!r) throw notFound('Room');
  if (await HotelReservation.exists({ roomId: r._id, status: { $in: ['booked', 'checked_in'] } })) throw new AppError('INVALID_STATE', `Room ${r.number} has open reservations`);
  await Room.updateOne({ _id: id }, { $set: { archivedAt: new Date() } });
  await audit(req, { action: 'hotel.room.archived', entity: 'room', entityId: id, summary: `Room ${r.number} retired` });
  res.status(204).end();
});

// ================================================================= availability, chart, front desk

/** Free rooms of every type for each night of [from, to): rooms in service (not out of order) minus reservations held. */
async function availability(req: Request, branchId: string | undefined, from: string, to: string) {
  const scope = branchId ? { branchId: new Types.ObjectId(branchId) } : branchScope(req);
  const types = await RoomType.find({ ...scope, archivedAt: null }, roomTypeLite).sort({ rateMinor: 1 }).lean();
  const counts = await Room.aggregate([{ $match: { ...scope, archivedAt: null } }, { $group: { _id: '$roomTypeId', n: { $sum: 1 }, ooo: { $sum: { $cond: [{ $eq: ['$status', 'out_of_order'] }, 1, 0] } } } }]);
  const held = await RoomTypeNight.find({ roomTypeId: { $in: types.map((t) => t._id) }, night: { $gte: from, $lt: to } }).lean();
  const nights = nightsOf(from, to);
  return types.map((t) => {
    const c = counts.find((x) => String(x._id) === String(t._id));
    const rooms = c?.n ?? 0;
    // Out-of-order rooms cannot be sold: they reduce the type's capacity for every night shown.
    const sellable = rooms - (c?.ooo ?? 0);
    const free = Object.fromEntries(nights.map((n) => [n, Math.max(0, sellable - (held.find((h) => String(h.roomTypeId) === String(t._id) && h.night === n)?.held ?? 0))]));
    return { _id: t._id, name: t.name, code: t.code, rateMinor: t.rateMinor, maxOccupancy: t.maxOccupancy, rooms, outOfOrder: c?.ooo ?? 0, sellable, free, minFree: Math.min(...Object.values(free), sellable) };
  });
}

hotelRouter.get('/hotel/availability', requirePermission('hotel.reservation.view'), async (req, res) => {
  const from = isDay(req.query.from) ? req.query.from : businessDate();
  const to = isDay(req.query.to) && req.query.to > from ? req.query.to : addDays(from, 1);
  if (nightsOf(from, to).length > 62) throw new AppError('VALIDATION_FAILED', 'Choose at most 62 nights');
  const branchId = typeof req.query.branchId === 'string' && Types.ObjectId.isValid(req.query.branchId) ? req.query.branchId : undefined;
  const types = await availability(req, branchId, from, to);
  // rooms free for the whole range (for allocation pickers)
  const scope = branchId ? { branchId: new Types.ObjectId(branchId) } : branchScope(req);
  const rooms = await Room.find({ ...scope, archivedAt: null }, { number: 1, floor: 1, roomTypeId: 1, status: 1 }).sort({ number: 1 }).lean();
  const busy = new Set((await RoomNight.find({ roomId: { $in: rooms.map((r) => r._id) }, night: { $gte: from, $lt: to } }, { roomId: 1 }).lean()).map((n) => String(n.roomId)));
  res.json({ from, to, types, rooms: rooms.map((r) => ({ ...r, free: !busy.has(String(r._id)) && r.status !== 'out_of_order' })) });
});

hotelRouter.get('/hotel/chart', requirePermission('hotel.reservation.view'), async (req, res) => {
  const from = isDay(req.query.from) ? req.query.from : addDays(businessDate(), -2);
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 31);
  const to = addDays(from, days);
  const scope = branchScope(req);
  const [rooms, types, stays] = await Promise.all([
    Room.find({ ...scope, archivedAt: null }, { number: 1, floor: 1, roomTypeId: 1, status: 1, hk: 1 }).sort({ number: 1 }).lean(),
    availability(req, undefined, from, to),
    HotelReservation.find({ ...scope, status: { $in: ['booked', 'checked_in', 'checked_out'] }, checkIn: { $lt: to }, checkOut: { $gt: from } },
      { number: 1, guest: 1, roomId: 1, roomNumber: 1, roomTypeId: 1, checkIn: 1, checkOut: 1, status: 1, adults: 1, children: 1, depositMinor: 1, source: 1, checkedOutAt: 1 }).lean(),
  ]);
  res.json({ from, to, today: businessDate(), rooms, types, stays });
});

hotelRouter.get('/hotel/front-desk', requirePermission('hotel.reservation.view'), async (req, res) => {
  const today = businessDate();
  const scope = branchScope(req);
  const fields = { number: 1, guest: 1, roomId: 1, roomNumber: 1, roomTypeName: 1, roomTypeId: 1, checkIn: 1, checkOut: 1, nights: 1, status: 1, adults: 1, children: 1, depositMinor: 1, depositAppliedMinor: 1, refundedMinor: 1, rateMinor: 1, source: 1, note: 1, charges: 1, checkedInAt: 1, checkedOutAt: 1 };
  const [arrivals, inHouse, departedToday, rooms] = await Promise.all([
    HotelReservation.find({ ...scope, status: 'booked', checkIn: { $lte: today } }, fields).sort({ checkIn: 1, number: 1 }).lean(),
    HotelReservation.find({ ...scope, status: 'checked_in' }, fields).sort({ roomNumber: 1 }).lean(),
    HotelReservation.find({ ...scope, status: 'checked_out', checkedOutAt: { $gte: new Date(`${today}T00:00:00+05:30`) } }, fields).sort({ checkedOutAt: -1 }).lean(),
    Room.aggregate([{ $match: { ...scope, archivedAt: null } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  type Row = { status: string; checkIn: string; checkOut: string; charges?: unknown };
  const lite = (x: unknown) => { const s = x as Row; return { ...summarise(s), overdue: s.status === 'booked' ? s.checkIn < today : s.checkOut < today }; };
  const status: Record<string, number> = Object.fromEntries(rooms.map((r: { _id: string; n: number }) => [r._id, r.n]));
  const total = Object.values(status).reduce((a, b) => a + b, 0);
  res.json({
    today, arrivals: arrivals.map(lite), departures: inHouse.filter((s) => (s.checkOut as string) <= today).map(lite), inHouse: inHouse.map(lite), departedToday: departedToday.map(lite),
    rooms: { total, ...status }, occupancyRate: total ? Math.round(((status.occupied ?? 0) * 10_000) / total) : 0,
  });
});

// ================================================================= reservations

hotelRouter.get('/hotel/reservations', requirePermission('hotel.reservation.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...search(req, ['number', 'guest.name', 'guest.phone', 'roomNumber', 'invoiceNumber']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (isDay(req.query.from)) filter.checkOut = { $gt: req.query.from };
  if (isDay(req.query.to)) filter.checkIn = { $lte: req.query.to };
  const [items, total] = await Promise.all([HotelReservation.find(filter).sort({ checkIn: -1, number: -1 }).skip(skip).limit(limit).lean(), HotelReservation.countDocuments(filter)]);
  res.json({ items: items.map(summarise), total, page: p, limit });
});

hotelRouter.get('/hotel/reservations/:id', requirePermission('hotel.reservation.view'), async (req, res) => {
  const s = await findStay(req, idParam(req, 'id', 'Reservation'));
  const ctx = await ctxFrom(req);
  const today = businessDate();
  const [type, room, customer, invoices] = await Promise.all([
    RoomType.findById(s.roomTypeId, roomTypeLite).lean(),
    s.roomId ? Room.findById(s.roomId, { number: 1, floor: 1, status: 1 }).lean() : null,
    Customer.findById(s.customerId, { name: 1, phone: 1, email: 1, gstin: 1, balanceMinor: 1, address: 1 }).lean(),
    SalesInvoice.find({ 'source.kind': 'hotel_stay', 'source.id': s._id }, { number: 1, totalMinor: 1, balanceMinor: 1, status: 1, date: 1 }).sort({ date: 1 }).lean(),
  ]);
  const pending = s.status === 'checked_in' ? await nightCharges(s, stayedNights(s, today)) : [];
  const showId = ctx.can('hotel.reservation.edit');
  res.json({
    reservation: { ...s, idProof: s.idProof?.number ? { type: s.idProof.type, number: showId ? s.idProof.number : maskId(s.idProof.number) } : undefined },
    roomType: type, room, customer, invoices, today,
    folio: { postedMinor: folioTotal(s.charges), pending, pendingMinor: pending.reduce((a, c) => a + c.amountMinor, 0), depositLeftMinor: depositLeft(s) },
  });
});

/**
 * Guest registration card (printed at check-in for the guest's signature): the stay, guest and ID
 * proof (shown in full only to users who may edit reservations), room and tariff, advances taken.
 */
hotelRouter.get('/hotel/reservations/:id/registration-card', requirePermission('hotel.reservation.view'), async (req, res) => {
  const s = await findStay(req, idParam(req, 'id', 'Reservation'));
  const ctx = await ctxFrom(req);
  const [{ seller, terms }, customer, type, room, settings] = await Promise.all([
    sellerOf(req, s.branchId),
    Customer.findById(s.customerId, { name: 1, phone: 1, email: 1, gstin: 1, address: 1 }).lean(),
    RoomType.findById(s.roomTypeId, { name: 1, code: 1, maxOccupancy: 1, productId: 1 }).lean(),
    s.roomId ? Room.findById(s.roomId, { number: 1, floor: 1 }).lean() : null,
    hotelSettings(),
  ]);
  const product = type ? await Product.findById(type.productId, { taxRate: 1, hsn: 1 }).lean() : null;
  const tariff = (s.rateMinor ?? 0) + (s.extraBeds ?? 0) * (s.extraBedRateMinor ?? 0);
  const showId = ctx.can('hotel.reservation.edit');
  res.json({
    seller, terms, customer, roomType: type, room,
    reservation: {
      _id: s._id, number: s.number, status: s.status, guest: s.guest, checkIn: s.checkIn, checkOut: s.checkOut, nights: s.nights, adults: s.adults, children: s.children, extraBeds: s.extraBeds,
      rateMinor: s.rateMinor, extraBedRateMinor: s.extraBedRateMinor, source: s.source, note: s.note, roomNumber: s.roomNumber, roomTypeName: s.roomTypeName, checkedInAt: s.checkedInAt,
      // An Aadhaar number is never printed in full (UIDAI: show at most the last four digits); other IDs in full only with edit rights.
      idProof: s.idProof?.number ? { type: s.idProof.type, number: showId && s.idProof.type !== 'aadhaar' ? s.idProof.number : maskId(s.idProof.number) } : undefined,
      deposits: s.deposits.map((d) => ({ number: d.number, amountMinor: d.amountMinor, method: d.method, at: d.at })), depositMinor: s.depositMinor, depositLeftMinor: depositLeft(s),
    },
    gst: { tariffMinor: tariff, taxRate: slabRate(settings.gstSlabs, tariff) ?? product?.taxRate ?? 0, sac: product?.hsn },
  });
});

const guestSchema = z.object({ name: optStr(120), phone: z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)), email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)), gstin: optStr(15) });

hotelRouter.post('/hotel/reservations', requirePermission('hotel.reservation.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, customerId: objectId.optional(), customer: guestSchema.optional(), roomTypeId: objectId, roomId: objectId.optional(),
    checkIn: day, checkOut: day, adults: z.number().int().min(1).max(12).default(1), children: z.number().int().min(0).max(8).default(0),
    rateMinor: minor.optional(), source: z.enum(['walk_in', 'phone', 'website', 'ota', 'corporate', 'travel_agent']).default('phone'), note: optStr(500),
    deposit: z.object({ amountMinor: minor, method: z.enum(DEPOSIT_METHODS), reference: optStr(80) }).optional(),
  }), req.body);
  const today = businessDate();
  if (input.checkIn < today) throw new AppError('VALIDATION_FAILED', 'Arrival cannot be in the past', { fields: { checkIn: 'In the past' } });
  if (input.checkOut <= input.checkIn) throw new AppError('VALIDATION_FAILED', 'Departure must be after arrival', { fields: { checkOut: 'After arrival' } });
  const nights = nightsOf(input.checkIn, input.checkOut);
  if (nights.length > 60) throw new AppError('VALIDATION_FAILED', 'A reservation can be at most 60 nights', { fields: { checkOut: 'Too long' } });
  const type = await RoomType.findOne({ _id: input.roomTypeId, branchId: input.branchId, archivedAt: null }).lean();
  if (!type) throw new AppError('VALIDATION_FAILED', 'Choose a room type of this branch', { fields: { roomTypeId: 'Not found' } });
  if (input.adults + input.children > type.maxOccupancy + (type.maxExtraBeds ?? 0)) throw new AppError('VALIDATION_FAILED', `A ${type.name} room sleeps at most ${type.maxOccupancy + (type.maxExtraBeds ?? 0)} with extra beds`, { fields: { adults: 'Too many guests' } });
  if (input.rateMinor != null && input.rateMinor !== type.rateMinor && !(await ctxFrom(req)).can('hotel.room.manage')) throw new AppError('FORBIDDEN', 'You cannot change the tariff', { permission: 'hotel.room.manage' });
  if (input.deposit && !(await ctxFrom(req)).can('hotel.folio.create')) throw new AppError('FORBIDDEN', 'You cannot collect deposits', { permission: 'hotel.folio.create' });
  const room = input.roomId ? await Room.findOne({ _id: input.roomId, branchId: input.branchId, archivedAt: null }).lean() : null;
  if (input.roomId && !room) throw new AppError('VALIDATION_FAILED', 'Choose a room of this branch', { fields: { roomId: 'Not found' } });
  if (room && String(room.roomTypeId) !== String(type._id)) throw new AppError('VALIDATION_FAILED', `Room ${room.number} is not a ${type.name} room`, { fields: { roomId: 'Different room type' } });
  if (room?.status === 'out_of_order') throw new AppError('INVALID_STATE', `Room ${room.number} is out of order`);
  const guest = await resolveGuest(input);
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  const key = keyOf(req);
  if (key) {
    const prior = await HotelReservation.findOne({ idempotencyKey: key }).lean();
    if (prior) { res.status(201).json(prior); return; }
  }
  const stay = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'RES', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [s] = await HotelReservation.create([{
      number, branchId: input.branchId, customerId: guest._id, guest: { name: guest.name, phone: guest.phone }, roomTypeId: type._id, roomTypeName: type.name,
      roomId: room?._id, roomNumber: room?.number, checkIn: input.checkIn, checkOut: input.checkOut, nights: nights.length, adults: input.adults, children: input.children,
      rateMinor: input.rateMinor ?? type.rateMinor, extraBedRateMinor: type.extraBedRateMinor ?? 0, source: input.source, note: input.note,
      history: [{ status: 'booked', at: new Date(), by: req.auth!.userName }], createdBy: req.auth!.userId, idempotencyKey: key,
    }], { session });
    await holdType(session, type._id, type.name, nights);
    if (room) await holdRoom(session, { _id: s!._id, branchId: room.branchId as Types.ObjectId }, room, nights);
    if (input.deposit && input.deposit.amountMinor > 0) await collectDeposit(ctx, (await loadStay(s!._id, session))!, { ...input.deposit, key: `res:${key ?? new Types.ObjectId()}` });
    return (await loadStay(s!._id, session))!;
  });
  await audit(req, { action: 'hotel.reservation.created', entity: 'hotelReservation', entityId: stay._id, summary: `${stay.number}: ${guest.name}, ${type.name}${room ? ` room ${room.number}` : ''}, ${fmtNight(input.checkIn)} → ${fmtNight(input.checkOut)}` });
  res.status(201).json(stay);
});

/** Changes the dates (booked: both; in house: departure only). Holds the new nights, releases the dropped ones. */
hotelRouter.post('/hotel/reservations/:id/dates', requirePermission('hotel.reservation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({ checkIn: day.optional(), checkOut: day }), req.body);
  const s = await findStay(req, id);
  const today = businessDate();
  if (!['booked', 'checked_in'].includes(s.status)) throw new AppError('INVALID_STATE', 'Only open reservations can change dates');
  const checkIn = s.status === 'checked_in' ? s.checkIn : input.checkIn ?? s.checkIn;
  if (s.status === 'checked_in' && input.checkIn && input.checkIn !== s.checkIn) throw new AppError('INVALID_STATE', 'The guest is in house; only the departure can change');
  if (s.status === 'booked' && checkIn < today) throw new AppError('VALIDATION_FAILED', 'Arrival cannot be in the past', { fields: { checkIn: 'In the past' } });
  if (input.checkOut <= checkIn || (s.status === 'checked_in' && input.checkOut <= today && input.checkOut !== s.checkOut)) throw new AppError('VALIDATION_FAILED', 'Departure must be after arrival and not in the past', { fields: { checkOut: 'Invalid' } });
  const before = new Set(nightsOf(s.checkIn, s.checkOut));
  const after = new Set(nightsOf(checkIn, input.checkOut));
  if (after.size > 60) throw new AppError('VALIDATION_FAILED', 'A reservation can be at most 60 nights');
  const added = [...after].filter((n) => !before.has(n));
  const dropped = [...before].filter((n) => !after.has(n));
  const out = await inTransaction(async (session) => {
    const r = await HotelReservation.updateOne({ _id: id, status: s.status, checkIn: s.checkIn, checkOut: s.checkOut }, { $set: { checkIn, checkOut: input.checkOut, nights: after.size }, $push: { history: { status: s.status, at: new Date(), by: req.auth!.userName, note: `Dates ${fmtNight(s.checkIn)}–${fmtNight(s.checkOut)} → ${fmtNight(checkIn)}–${fmtNight(input.checkOut)}` } } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    await releaseType(session, s.roomTypeId as Types.ObjectId, dropped);
    if (s.roomId) {
      await RoomNight.deleteMany({ reservationId: s._id, night: { $in: dropped } }, { session });
    }
    await holdType(session, s.roomTypeId as Types.ObjectId, s.roomTypeName ?? 'room', added);
    if (s.roomId) await holdRoom(session, s, { _id: s.roomId as Types.ObjectId, number: s.roomNumber ?? '' }, added);
    return loadStay(id, session);
  });
  await audit(req, { action: 'hotel.reservation.dates', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${fmtNight(checkIn)} → ${fmtNight(input.checkOut)}` });
  res.json(out);
});

/** Allocates (or changes) the room. For an in-house guest this is a room move from tonight on. */
hotelRouter.post('/hotel/reservations/:id/room', requirePermission('hotel.reservation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const { roomId } = parse(z.object({ roomId: objectId }), req.body);
  const s = await findStay(req, id);
  if (!['booked', 'checked_in'].includes(s.status)) throw new AppError('INVALID_STATE', 'Only open reservations can be allocated a room');
  const room = await Room.findOne({ _id: roomId, branchId: s.branchId, archivedAt: null }).lean();
  if (!room) throw notFound('Room');
  if (String(room._id) === String(s.roomId)) { res.json(s); return; }
  if (room.status === 'out_of_order') throw new AppError('INVALID_STATE', `Room ${room.number} is out of order`);
  const inHouse = s.status === 'checked_in';
  if (inHouse && room.status !== 'vacant_clean') throw new AppError('INVALID_STATE', `Room ${room.number} is not ready (${room.status.replace('_', ' ')})`);
  const today = businessDate();
  const from = inHouse ? (today > s.checkIn ? today : s.checkIn) : s.checkIn;
  const nights = nightsOf(from, s.checkOut);
  const newType = String(room.roomTypeId) !== String(s.roomTypeId) ? await RoomType.findById(room.roomTypeId, roomTypeLite).lean() : null;
  const out = await inTransaction(async (session) => {
    await releaseRoom(session, s._id, from);
    if (newType) {
      await releaseType(session, s.roomTypeId as Types.ObjectId, nights);
      await holdType(session, newType._id, newType.name, nights);
    }
    await holdRoom(session, s, room, nights);
    const r = await HotelReservation.updateOne({ _id: id, status: s.status }, {
      $set: { roomId: room._id, roomNumber: room.number, ...(newType ? { roomTypeId: newType._id, roomTypeName: newType.name } : {}), ...(inHouse ? {} : {}) },
      $push: { history: { status: s.status, at: new Date(), by: req.auth!.userName, note: s.roomNumber ? `Room ${s.roomNumber} → ${room.number}` : `Room ${room.number} allocated` } },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    if (inHouse) {
      if (s.roomId) {
        const old = await Room.findOneAndUpdate({ _id: s.roomId }, { $set: { status: 'vacant_dirty', 'hk.since': new Date() }, $unset: { currentReservationId: 1 } }, { session }).lean();
        if (old) await logRoom(session, old, { from: old.status, to: 'vacant_dirty', action: 'checkout', by: req.auth!.userName, note: `Guest moved to ${room.number}` });
      }
      const ok = await Room.updateOne({ _id: room._id, status: 'vacant_clean' }, { $set: { status: 'occupied', currentReservationId: s._id } }, { session });
      if (ok.modifiedCount !== 1) throw new AppError('CONFLICT', `Room ${room.number} is no longer free`);
      await logRoom(session, room, { from: 'vacant_clean', to: 'occupied', action: 'checkin', by: req.auth!.userName, note: `${s.guest?.name} moved in` });
    }
    return loadStay(id, session);
  });
  await audit(req, { action: 'hotel.reservation.room', entity: 'hotelReservation', entityId: id, summary: `${s.number}: room ${room.number}` });
  res.json(out);
});

hotelRouter.post('/hotel/reservations/:id/deposits', requirePermission('hotel.folio.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(DEPOSIT_METHODS), reference: optStr(80) }), req.body);
  const s = await findStay(req, id);
  const key = keyOf(req) ?? String(new Types.ObjectId());
  const rc = await inTransaction(async (session) => collectDeposit(await ctxFrom(req, session), (await loadStay(id, session))!, { ...input, key }));
  if (rc) await audit(req, { action: 'hotel.deposit', entity: 'hotelReservation', entityId: id, summary: `Advance ${rc.number} of ₹${(input.amountMinor / 100).toFixed(2)} for ${s.number}` });
  res.status(201).json(await loadStay(id));
});

hotelRouter.post('/hotel/reservations/:id/check-in', requirePermission('hotel.reservation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({
    roomId: objectId.optional(), idProof: z.object({ type: z.enum(ID_PROOFS), number: z.string().trim().min(4, 'Enter the ID number').max(30) }),
    adults: z.number().int().min(1).max(12).optional(), children: z.number().int().min(0).max(8).optional(), extraBeds: z.number().int().min(0).max(4).default(0),
  }), req.body);
  const s = await findStay(req, id);
  const today = businessDate();
  if (s.status !== 'booked') throw new AppError('INVALID_STATE', s.status === 'checked_in' ? 'The guest is already checked in' : `A ${s.status.replace('_', ' ')} reservation cannot be checked in`);
  if (today < s.checkIn) throw new AppError('INVALID_STATE', `This reservation arrives on ${fmtNight(s.checkIn)}; change the dates to check in early`);
  if (today >= s.checkOut) throw new AppError('INVALID_STATE', 'The stay dates have passed; change the dates or mark a no-show');
  const type = await RoomType.findById(s.roomTypeId, roomTypeLite).lean();
  if (!type) throw notFound('Room type');
  const adults = input.adults ?? s.adults ?? 1;
  const children = input.children ?? s.children ?? 0;
  if (input.extraBeds > (type.maxExtraBeds ?? 0)) throw new AppError('VALIDATION_FAILED', `A ${type.name} room takes at most ${type.maxExtraBeds ?? 0} extra bed(s)`, { fields: { extraBeds: 'Too many' } });
  if (adults + children > type.maxOccupancy + input.extraBeds) throw new AppError('VALIDATION_FAILED', `${adults + children} guests need ${adults + children - type.maxOccupancy} extra bed(s) in a ${type.name} room`, { fields: { extraBeds: 'Add extra beds' } });
  const roomId = input.roomId ?? (s.roomId ? String(s.roomId) : undefined);
  if (!roomId) throw new AppError('VALIDATION_FAILED', 'Choose a room', { fields: { roomId: 'Required' } });
  const room = await Room.findOne({ _id: roomId, branchId: s.branchId, archivedAt: null }).lean();
  if (!room) throw notFound('Room');
  if (String(room.roomTypeId) !== String(s.roomTypeId)) throw new AppError('VALIDATION_FAILED', `Room ${room.number} is a different room type; allocate it from the reservation first`, { fields: { roomId: 'Different type' } });
  if (room.status !== 'vacant_clean') throw new AppError('INVALID_STATE', `Room ${room.number} is not ready (${room.status.replace(/_/g, ' ')})`);
  const nights = nightsOf(s.checkIn, s.checkOut);
  const out = await inTransaction(async (session) => {
    if (String(room._id) !== String(s.roomId)) {
      await releaseRoom(session, s._id);
      await holdRoom(session, s, room, nights);
    }
    const r = await HotelReservation.updateOne({ _id: id, status: 'booked' }, {
      $set: { status: 'checked_in', roomId: room._id, roomNumber: room.number, idProof: input.idProof, adults, children, guestsCount: adults + children, extraBeds: input.extraBeds, checkedInAt: new Date() },
      $push: { history: { status: 'checked_in', at: new Date(), by: req.auth!.userName, note: `Room ${room.number}` } },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    const ok = await Room.updateOne({ _id: room._id, status: 'vacant_clean' }, { $set: { status: 'occupied', currentReservationId: s._id } }, { session });
    if (ok.modifiedCount !== 1) throw new AppError('CONFLICT', `Room ${room.number} is no longer free`);
    await logRoom(session, room, { from: 'vacant_clean', to: 'occupied', action: 'checkin', by: req.auth!.userName, note: s.guest?.name ?? undefined });
    return loadStay(id, session);
  });
  await audit(req, { action: 'hotel.checkin', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${s.guest?.name} checked in to room ${room.number}` });
  res.json(out);
});

const chargeSchema = z.object({
  kind: z.enum(['laundry', 'minibar', 'fnb', 'extra_bed', 'other']), productId: objectId, qtyMilli: qtyMilli.default(1000), unitPriceMinor: minor.optional(), note: optStr(200),
});

hotelRouter.post('/hotel/reservations/:id/charges', requirePermission('hotel.folio.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(chargeSchema, req.body);
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', 'Charges are posted to in-house guests only');
  const p = await Product.findOne({ _id: input.productId, status: 'active' }).lean();
  if (!p) throw notFound('Item');
  const ctx = await ctxFrom(req);
  const price = input.unitPriceMinor ?? p.salePriceMinor ?? 0;
  if (price !== (p.salePriceMinor ?? 0) && (p.salePriceMinor ?? 0) !== 0 && !ctx.can('catalog.price.edit')) throw new AppError('FORBIDDEN', `You cannot change the price of ${p.name}`, { permission: 'catalog.price.edit' });
  if (p.kind !== 'service' && p.kind !== 'menu_item' && p.trackInventory !== false) {
    // Minibar and shop items leave stock when the folio is invoiced; refuse what the store does not have.
    const wh = await Warehouse.findOne({ branchId: s.branchId, archivedAt: null, type: 'store' }).lean() ?? await Warehouse.findOne({ branchId: s.branchId, archivedAt: null }).lean();
    const onHand = wh ? (await StockBalance.aggregate([{ $match: { productId: p._id, warehouseId: wh._id } }, { $group: { _id: null, q: { $sum: '$qtyMilli' } } }]))[0]?.q ?? 0 : 0;
    const onFolios = (await HotelReservation.aggregate([{ $match: { branchId: s.branchId, status: 'checked_in' } }, { $unwind: '$charges' }, { $match: { 'charges.productId': p._id, 'charges.voidedAt': null } }, { $group: { _id: null, q: { $sum: '$charges.qtyMilli' } } }]))[0]?.q ?? 0;
    if (onHand - onFolios < input.qtyMilli) throw new AppError('INSUFFICIENT_STOCK', `Only ${Math.max(0, onHand - onFolios) / 1000} ${p.unit ?? ''} of ${p.name} is available`);
  }
  const charge = { _id: new Types.ObjectId(), kind: input.kind, date: new Date(), productId: p._id, name: p.name, qtyMilli: input.qtyMilli, unitPriceMinor: price, amountMinor: Math.round((price * input.qtyMilli) / 1000), note: input.note, postedBy: req.auth!.userName };
  const r = await HotelReservation.updateOne({ _id: id, status: 'checked_in' }, { $push: { charges: charge } });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
  await audit(req, { action: 'hotel.charge', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${p.name} ×${input.qtyMilli / 1000} posted (₹${(charge.amountMinor / 100).toFixed(2)})` });
  res.status(201).json(await loadStay(id));
});

hotelRouter.post('/hotel/reservations/:id/charges/:chargeId/void', requirePermission('hotel.folio.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const chargeId = idParam(req, 'chargeId', 'Charge');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(200) }), req.body);
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', 'Only open folios can be corrected; use a credit note after check-out');
  const c = s.charges.find((x) => String(x._id) === String(chargeId));
  if (!c) throw notFound('Charge');
  if (c.voidedAt) throw new AppError('INVALID_STATE', 'This charge is already void');
  const r = await HotelReservation.updateOne({ _id: id, status: 'checked_in', charges: { $elemMatch: { _id: chargeId, voidedAt: null } } }, { $set: { 'charges.$.voidedAt': new Date(), 'charges.$.voidedBy': req.auth!.userName, 'charges.$.voidReason': reason } });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This charge changed; reload');
  await audit(req, { action: 'hotel.charge.void', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${c.name} (₹${(c.amountMinor / 100).toFixed(2)}) voided — ${reason}` });
  res.json(await loadStay(id));
});

/** Moves an open restaurant order onto the guest's folio ("post to room"); it is invoiced with the stay at check-out. */
hotelRouter.post('/hotel/reservations/:id/restaurant-orders', requirePermission('hotel.folio.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const { orderId } = parse(z.object({ orderId: objectId }), req.body);
  const ctx = await ctxFrom(req);
  if (!ctx.can('restaurant.order.view')) throw new AppError('FORBIDDEN', 'Posting restaurant orders needs the restaurant module and order access', { permission: 'restaurant.order.view' });
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', 'Charges are posted to in-house guests only');
  const o = await RestaurantOrder.findOne({ _id: orderId, branchId: s.branchId }).lean();
  if (!o) throw notFound('Order');
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is already closed');
  const live = o.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  if (!live.length) throw new AppError('VALIDATION_FAILED', 'Nothing on this order to post');
  if (live.some((i) => i.status === 'new')) throw new AppError('INVALID_STATE', 'Send the remaining items to the kitchen, or remove them, before posting to the room');
  const charges = live.map((i) => {
    const unit = (i.unitPriceMinor ?? 0) + (i.modifiers ?? []).reduce((a, m) => a + (m.priceMinor ?? 0), 0);
    return {
      _id: new Types.ObjectId(), kind: 'fnb', date: new Date(), productId: i.productId, name: i.modifiers?.length ? `${i.name} + ${i.modifiers.map((m) => m.name).join(', ')}` : i.name!,
      qtyMilli: i.qtyMilli!, unitPriceMinor: unit, amountMinor: Math.round((unit * (i.qtyMilli ?? 0)) / 1000), note: `Restaurant ${o.number}${o.tableName ? ` · ${o.tableName}` : ''}`,
      ref: { kind: 'restaurant_order', id: o._id, number: o.number }, postedBy: req.auth!.userName,
    };
  });
  await inTransaction(async (session) => {
    const closed = await RestaurantOrder.updateOne({ _id: o._id, status: 'open' }, { $set: { status: 'billed', closedAt: new Date(), invoiceNumber: `Room ${s.roomNumber} · ${s.number}`, 'items.$[i].status': 'served' } }, { arrayFilters: [{ 'i.status': { $ne: 'cancelled' } }], session });
    if (closed.modifiedCount !== 1) throw new AppError('CONFLICT', 'The order changed; reload');
    if (o.tableId) {
      await DiningTable.updateOne({ _id: o.tableId }, { $set: { status: 'free' }, $unset: { currentOrderId: 1 } }, { session });
    }
    const r = await HotelReservation.updateOne({ _id: id, status: 'checked_in' }, { $push: { charges: { $each: charges } } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
  });
  await audit(req, { action: 'hotel.charge.restaurant', entity: 'hotelReservation', entityId: id, summary: `${s.number}: restaurant order ${o.number} posted to room ${s.roomNumber}` });
  res.status(201).json(await loadStay(id));
});

/**
 * Check-out: posts any room nights not yet posted, invoices the whole folio as one GST invoice
 * (advance adjusted, split payments, idempotency key), refunds or keeps any unused advance, frees
 * the remaining nights and sends the room to housekeeping. `preview: true` only prices it.
 */
hotelRouter.post('/hotel/reservations/:id/check-out', requirePermission('hotel.reservation.edit'), requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({ payments, billDiscountMinor: minor.optional(), discountReason: optStr(120), excessDeposit: refundChoice, preview: z.boolean().optional() }), req.body);
  if (input.billDiscountMinor && !input.preview && !input.discountReason) throw new AppError('VALIDATION_FAILED', 'Say why the bill is discounted', { fields: { discountReason: 'Required with a discount' } });
  const key = keyOf(req);
  if (key && !input.preview) {
    const prior = await SalesInvoice.findOne({ idempotencyKey: key }).lean();
    if (prior) { res.status(201).json({ invoice: prior, reservation: await loadStay(id) }); return; }
  }
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', s.status === 'checked_out' ? 'The guest has already checked out' : 'Only in-house guests can check out');
  const today = businessDate();
  if (input.preview) {
    const ctx = await ctxFrom(req);
    const all = [...s.charges, ...(await nightCharges(s, stayedNights(s, today)))] as ChargeDoc[];
    const lines = invoiceLines(s, all, (await hotelSettings()).gstSlabs);
    if (!lines.length) { res.json({ totalMinor: 0, depositLeftMinor: depositLeft(s), applyMinor: 0, dueMinor: 0 }); return; }
    const q = await quoteSale(ctx, { branchId: String(s.branchId), customerId: String(s.customerId), lines, billDiscountMinor: input.billDiscountMinor, intraState: true }, { trustedRates: true });
    const plan = planSettlement(q.totalMinor, depositLeft(s), []);
    res.json({ ...q, advanceMinor: plan.apply, depositLeftMinor: depositLeft(s), applyMinor: plan.apply, dueMinor: plan.due, excessDepositMinor: plan.excess, lines });
    return;
  }
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    if (key) {
      const prior = await SalesInvoice.findOne({ idempotencyKey: key }, null, { session }).lean();
      if (prior) return { invoice: prior, change: 0, refunded: 0 };
    }
    const fresh = (await loadStay(id, session))!;
    if (fresh.status !== 'checked_in') throw new AppError('INVALID_STATE', 'The guest has already checked out');
    const pending = await nightCharges(fresh, stayedNights(fresh, today), session);
    if (pending.length) await HotelReservation.updateOne({ _id: id }, { $push: { charges: { $each: pending.map((c) => ({ ...c, postedBy: req.auth!.userName, date: new Date() })) } } }, { session });
    const stay = (await loadStay(id, session))!;
    const { gstSlabs } = await hotelSettings(session);
    const { invoice, plan } = await settleFolio(ctx, stay, { lines: invoiceLines(stay, stay.charges as ChargeDoc[], gstSlabs), payments: input.payments, billDiscountMinor: input.billDiscountMinor, idempotencyKey: key, notes: `Stay ${stay.number} · Room ${stay.roomNumber} · ${fmtNight(stay.checkIn)} – ${fmtNight(today > stay.checkOut ? stay.checkOut : today)}${input.billDiscountMinor ? ` · Discount ₹${(input.billDiscountMinor / 100).toFixed(2)}: ${input.discountReason}` : ''}` });
    const r = await HotelReservation.updateOne({ _id: id, status: 'checked_in' }, {
      $set: { status: 'checked_out', checkedOutAt: new Date(), invoiceId: invoice._id, invoiceNumber: invoice.number, ...(today < stay.checkOut && today > stay.checkIn ? { checkOut: today, nights: nightsOf(stay.checkIn, today).length } : {}) },
      $inc: { depositAppliedMinor: plan.apply }, $push: { invoiceIds: invoice._id, history: { status: 'checked_out', at: new Date(), by: req.auth!.userName, note: `Invoice ${invoice.number}` } },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    let refunded = 0;
    if (plan.excess > 0 && input.excessDeposit !== 'keep') {
      const after = (await loadStay(id, session))!;
      await refundDeposit(ctx, after, plan.excess, input.excessDeposit, 'Unused advance refunded at check-out', `checkout:${invoice._id}`);
      refunded = plan.excess;
    }
    // Early departure gives the unused nights back; the stay keeps the nights it used.
    const leaveFrom = today > stay.checkIn ? today : addDays(stay.checkIn, 1);
    if (leaveFrom < stay.checkOut) {
      await releaseType(session, stay.roomTypeId as Types.ObjectId, nightsOf(leaveFrom, stay.checkOut));
      await releaseRoom(session, stay._id, leaveFrom);
    }
    if (stay.roomId) {
      const room = await Room.findOneAndUpdate({ _id: stay.roomId, currentReservationId: stay._id }, { $set: { status: 'vacant_dirty', 'hk.since': new Date() }, $unset: { currentReservationId: 1 } }, { session }).lean();
      if (room) await logRoom(session, room, { from: 'occupied', to: 'vacant_dirty', action: 'checkout', by: req.auth!.userName, note: `${stay.guest?.name} checked out` });
    }
    await linkRestaurantOrders(session, stay, invoice);
    return { invoice, change: plan.change, refunded };
  });
  await audit(req, { action: 'hotel.checkout', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${s.guest?.name} checked out with invoice ${result.invoice.number} (₹${((result.invoice.totalMinor ?? 0) / 100).toFixed(2)})${input.billDiscountMinor ? `, discount ₹${(input.billDiscountMinor / 100).toFixed(2)} (${input.discountReason})` : ''}` });
  res.status(201).json({ ...result, reservation: await loadStay(id) });
});

/**
 * Cancels a booking or marks a no-show. Optionally bills a retention charge (GST invoice, settled
 * from the advance); any advance left is refunded or kept on the guest's account.
 */
hotelRouter.post('/hotel/reservations/:id/cancel', requirePermission('hotel.reservation.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({
    outcome: z.enum(['cancelled', 'no_show']).default('cancelled'), reason: z.string().trim().min(3, 'Give a reason').max(200),
    chargeMinor: minor.default(0), payments, excessDeposit: refundChoice, preview: z.boolean().optional(),
  }), req.body);
  const s = await findStay(req, id);
  if (s.status !== 'booked') throw new AppError('INVALID_STATE', s.status === 'checked_in' ? 'The guest is in house; check them out instead' : 'This reservation is already closed');
  const today = businessDate();
  if (input.outcome === 'no_show' && today < s.checkIn) throw new AppError('INVALID_STATE', `The guest is due on ${fmtNight(s.checkIn)}; a no-show can be marked from then`);
  const ctx0 = await ctxFrom(req);
  if (input.chargeMinor > 0 && !ctx0.can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Billing a cancellation charge needs billing access', { permission: 'pos.sale.create' });
  const type = await RoomType.findById(s.roomTypeId, roomTypeLite).lean();
  const label = input.outcome === 'no_show' ? 'No-show charge' : 'Cancellation charge';
  // A retention charge takes the GST rate of the room tariff it stands in for.
  const retentionRate = slabRate((await hotelSettings()).gstSlabs, (s.rateMinor ?? 0) + (s.extraBeds ?? 0) * (s.extraBedRateMinor ?? 0));
  const lines = input.chargeMinor > 0 ? [{ productId: String(type!.productId), qtyMilli: 1000, unitPriceMinor: input.chargeMinor, name: `${label} — ${s.number} (${s.roomTypeName}, ${fmtNight(s.checkIn)})`, ...(retentionRate !== undefined ? { taxRate: retentionRate } : {}) }] : [];
  if (input.preview) {
    if (!lines.length) { res.json({ totalMinor: 0, depositLeftMinor: depositLeft(s), applyMinor: 0, dueMinor: 0, excessDepositMinor: depositLeft(s) }); return; }
    const q = await quoteSale(ctx0, { branchId: String(s.branchId), customerId: String(s.customerId), lines, intraState: true }, { trustedRates: true });
    const plan = planSettlement(q.totalMinor, depositLeft(s), []);
    res.json({ ...q, depositLeftMinor: depositLeft(s), applyMinor: plan.apply, dueMinor: plan.due, excessDepositMinor: plan.excess });
    return;
  }
  const key = keyOf(req) ?? `cancel:${s._id}`;
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const stay = (await loadStay(id, session))!;
    if (stay.status !== 'booked') throw new AppError('INVALID_STATE', 'This reservation is already closed');
    let invoice: { _id: Types.ObjectId; number: string } | null = null;
    let apply = 0;
    let excess = depositLeft(stay);
    if (lines.length) {
      const settled = await settleFolio(ctx, stay, { lines, payments: input.payments, idempotencyKey: key, notes: `${label} for ${stay.number}` });
      invoice = settled.invoice;
      apply = settled.plan.apply;
      excess = settled.plan.excess;
    }
    const r = await HotelReservation.updateOne({ _id: id, status: 'booked' }, {
      $set: { status: input.outcome, ...(invoice ? { invoiceId: invoice._id, invoiceNumber: invoice.number } : {}) }, $inc: { depositAppliedMinor: apply },
      $push: { ...(invoice ? { invoiceIds: invoice._id } : {}), history: { status: input.outcome, at: new Date(), by: req.auth!.userName, note: input.reason }, ...(invoice ? { charges: { _id: new Types.ObjectId(), kind: 'cancellation', productId: type!.productId, name: lines[0]!.name, qtyMilli: 1000, unitPriceMinor: input.chargeMinor, amountMinor: input.chargeMinor, postedBy: req.auth!.userName } } : {}) },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    if (excess > 0 && input.excessDeposit !== 'keep') await refundDeposit(ctx, (await loadStay(id, session))!, excess, input.excessDeposit, `Advance refunded on ${input.outcome === 'no_show' ? 'no-show' : 'cancellation'}`, `cancel:${stay._id}`);
    await releaseStay(session, stay);
    return { invoice };
  });
  await audit(req, { action: `hotel.${input.outcome}`, entity: 'hotelReservation', entityId: id, summary: `${s.number} ${input.outcome === 'no_show' ? 'marked no-show' : 'cancelled'}: ${input.reason}${out.invoice ? ` · ${out.invoice.number}` : ''}` });
  res.json({ ...out, reservation: await loadStay(id) });
});

/** Night audit: posts tonight's room (and extra-bed) charge to every in-house folio, once per night. */
hotelRouter.post('/hotel/night-audit', requirePermission('hotel.folio.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId.optional(), night: day.optional() }), req.body);
  const night = input.night ?? businessDate();
  if (night > businessDate()) throw new AppError('VALIDATION_FAILED', 'Future nights cannot be posted');
  // one run record per branch per business date (jobs package: night-audit.ts)
  const scope = input.branchId ? { branchId: new Types.ObjectId(input.branchId) } : branchScope(req);
  const branchIds = (await HotelReservation.distinct('branchId', { ...scope, status: 'checked_in', checkIn: { $lte: night }, checkOut: { $gt: night } })) as Types.ObjectId[];
  const { inHouse, posted } = await manualAudit(req, branchIds, night);
  // Room inventory as it stands tonight (every branch with rooms), so the occupancy report keeps using it after rooms change.
  await snapshotRooms((await Room.distinct('branchId', { ...scope, archivedAt: null })) as Types.ObjectId[], night);
  if (posted) await audit(req, { action: 'hotel.night_audit', entity: 'hotelReservation', summary: `Night audit ${night}: ${posted} room night(s) posted` });
  res.json({ night, inHouse, posted });
});

// automatic night-audit schedule per branch (jobs package)
hotelRouter.use(nightAuditRouter);

// ================================================================= housekeeping

/** Staff of the user's branches (or of `?branchId=`), plus staff not tied to a branch. */
const staffScope = (req: Request) => branchOrOrgWide(req);

hotelRouter.get('/hotel/housekeeping', requirePermission('hotel.housekeeping.view'), async (req, res) => {
  const today = businessDate();
  const scope = branchScope(req);
  const [rooms, types, inHouse, arriving, staff, log] = await Promise.all([
    Room.find({ ...scope, archivedAt: null }).sort({ floor: 1, number: 1 }).lean(),
    RoomType.find({ ...scope }, { name: 1, code: 1 }).lean(),
    HotelReservation.find({ ...scope, status: 'checked_in' }, { roomId: 1, guest: 1, checkOut: 1, adults: 1, children: 1 }).lean(),
    HotelReservation.find({ ...scope, status: 'booked', checkIn: today, roomId: { $ne: null } }, { roomId: 1, guest: 1 }).lean(),
    Employee.find({ status: 'active', ...staffScope(req) }, { name: 1, designation: 1, department: 1, branchId: 1 }).sort({ name: 1 }).lean(),
    HousekeepingLog.find({ ...scope, at: { $gte: new Date(`${today}T00:00:00+05:30`) } }).sort({ at: -1 }).limit(60).lean(),
  ]);
  const tn = new Map(types.map((t) => [String(t._id), t]));
  res.json({
    today,
    rooms: rooms.map((r) => {
      const stay = inHouse.find((s) => String(s.roomId) === String(r._id));
      const arr = arriving.find((s) => String(s.roomId) === String(r._id));
      return { ...r, typeName: tn.get(String(r.roomTypeId))?.name, typeCode: tn.get(String(r.roomTypeId))?.code, guest: stay ? { name: stay.guest?.name, checkOut: stay.checkOut, departing: stay.checkOut <= today } : undefined, arrivalToday: arr ? arr.guest?.name : undefined };
    }),
    staff: staff.filter((e) => /house|room|clean|laundry/i.test(`${e.department} ${e.designation}`)).concat(staff.filter((e) => !/house|room|clean|laundry/i.test(`${e.department} ${e.designation}`))),
    log,
  });
});

const HK_FLOW: Record<string, string[]> = { vacant_dirty: ['vacant_clean', 'out_of_order'], vacant_clean: ['vacant_dirty', 'out_of_order'], out_of_order: ['vacant_dirty', 'vacant_clean'], occupied: [] };

hotelRouter.post('/hotel/rooms/:id/status', requirePermission('hotel.housekeeping.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const input = parse(z.object({ status: z.enum(['vacant_clean', 'vacant_dirty', 'out_of_order']), note: optStr(200) }), req.body);
  const r = await Room.findOne({ _id: id, ...branchScope(req), archivedAt: null }).lean();
  if (!r) throw notFound('Room');
  if (r.status === 'occupied') throw new AppError('INVALID_STATE', `Room ${r.number} is occupied; it changes on check-out`);
  if (!HK_FLOW[r.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `Room ${r.number} is already ${input.status.replace(/_/g, ' ')}`);
  const ctx = await ctxFrom(req);
  if ((input.status === 'out_of_order' || r.status === 'out_of_order') && !ctx.can('hotel.housekeeping.manage')) throw new AppError('FORBIDDEN', 'Taking rooms in or out of service needs the supervisor', { permission: 'hotel.housekeeping.manage' });
  if (input.status === 'out_of_order' && !input.note) throw new AppError('VALIDATION_FAILED', 'Say why the room is out of order', { fields: { note: 'Required' } });
  const set: Record<string, unknown> = { status: input.status, 'hk.since': new Date(), 'hk.note': input.status === 'out_of_order' ? input.note : undefined };
  const unset = input.status === 'vacant_clean' ? { 'hk.assigneeId': 1, 'hk.assigneeName': 1, 'hk.assignedAt': 1 } : {};
  const out = await inTransaction(async (session) => {
    const done = await Room.findOneAndUpdate({ _id: id, status: r.status }, { $set: set, $unset: unset }, { returnDocument: 'after', session }).lean();
    if (!done) throw new AppError('CONFLICT', 'The room changed; reload');
    await logRoom(session, r, { from: r.status, to: input.status, action: 'status', by: req.auth!.userName, note: input.note, assigneeName: r.hk?.assigneeName ?? undefined });
    return done;
  });
  await audit(req, { action: 'hotel.room.status', entity: 'room', entityId: id, summary: `Room ${r.number}: ${r.status.replace(/_/g, ' ')} → ${input.status.replace(/_/g, ' ')}${input.note ? ` (${input.note})` : ''}` });
  res.json(out);
});

hotelRouter.post('/hotel/rooms/:id/assign', requirePermission('hotel.housekeeping.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const { employeeId, note } = parse(z.object({ employeeId: objectId.nullable(), note: optStr(200) }), req.body);
  const r = await Room.findOne({ _id: id, ...branchScope(req), archivedAt: null }).lean();
  if (!r) throw notFound('Room');
  const e = employeeId ? await Employee.findOne({ _id: employeeId, status: 'active', $or: [{ branchId: r.branchId }, { branchId: null }] }, { name: 1 }).lean() : null;
  if (employeeId && !e) throw new AppError('VALIDATION_FAILED', 'Choose a staff member of this hotel', { fields: { employeeId: 'Not at this branch' } });
  const out = await Room.findOneAndUpdate({ _id: id }, e ? { $set: { 'hk.assigneeId': e._id, 'hk.assigneeName': e.name, 'hk.assignedAt': new Date(), ...(note ? { 'hk.note': note } : {}) } } : { $unset: { 'hk.assigneeId': 1, 'hk.assigneeName': 1, 'hk.assignedAt': 1 } }, { returnDocument: 'after' }).lean();
  await logRoom(undefined, r, { from: r.status, to: r.status, action: 'assign', by: req.auth!.userName, assigneeName: e?.name ?? 'Unassigned', note });
  res.json(out);
});

// ================================================================= reports

/**
 * Occupancy, ADR and RevPAR from posted room-night charges (GST-exclusive tariff actually charged).
 * Rooms available on a night = rooms in service that night, from the night audit's room-inventory
 * snapshot; nights without a snapshot use today's room count (less today's out-of-order rooms for
 * today and future nights).
 */
hotelRouter.get('/hotel/reports/occupancy', requirePermission('hotel.report.view'), async (req, res) => {
  const today = businessDate();
  const from = isDay(req.query.from) ? req.query.from : addDays(today, -29);
  const to = isDay(req.query.to) && req.query.to >= from ? req.query.to : today;
  const nights = nightsOf(from, addDays(to, 1));
  if (nights.length > 366) throw new AppError('VALIDATION_FAILED', 'Choose at most a year');
  const scope = branchScope(req);
  const types = await RoomType.find({ ...scope, archivedAt: null }, { name: 1 }).lean();
  const [rooms, ooo, snaps, rows, held] = await Promise.all([
    Room.countDocuments({ ...scope, archivedAt: null }),
    Room.countDocuments({ ...scope, archivedAt: null, status: 'out_of_order' }),
    RoomInventoryNight.find({ ...scope, night: { $gte: from, $lte: to } }, { branchId: 1, night: 1, rooms: 1, outOfOrder: 1 }).lean(),
    HotelReservation.aggregate([
      { $match: { ...scope, status: { $in: ['checked_in', 'checked_out'] }, checkIn: { $lte: to }, checkOut: { $gt: from } } },
      { $unwind: '$charges' },
      { $match: { 'charges.kind': 'room', 'charges.voidedAt': null, 'charges.night': { $gte: from, $lte: to } } },
      { $group: { _id: { night: '$charges.night', type: '$roomTypeId' }, sold: { $sum: 1 }, revenue: { $sum: '$charges.amountMinor' } } },
    ]),
    RoomTypeNight.aggregate([{ $match: { roomTypeId: { $in: types.map((t) => t._id) }, night: { $gte: today, $lte: to } } }, { $group: { _id: '$night', held: { $sum: '$held' } } }]),
  ]);
  // Per-branch room counts today, replaced night by night by what the night audit recorded.
  const perBranch = await Room.aggregate<{ _id: Types.ObjectId; n: number; ooo: number }>([{ $match: { ...scope, archivedAt: null } }, { $group: { _id: '$branchId', n: { $sum: 1 }, ooo: { $sum: { $cond: [{ $eq: ['$status', 'out_of_order'] }, 1, 0] } } } }]);
  const branchKeys = new Set([...perBranch.map((b) => String(b._id)), ...snaps.map((x) => String(x.branchId))]);
  const availableOn = (n: string) => [...branchKeys].reduce((a, b) => {
    const snap = snaps.find((x) => x.night === n && String(x.branchId) === b);
    if (snap) return a + snap.rooms - (snap.outOfOrder ?? 0);
    const cur = perBranch.find((x) => String(x._id) === b);
    return a + (cur ? cur.n - (n >= today ? cur.ooo : 0) : 0);
  }, 0);
  const days = nights.map((n) => {
    const r = rows.filter((x) => x._id.night === n);
    const sold = r.reduce((a, x) => a + x.sold, 0);
    const revenue = r.reduce((a, x) => a + x.revenue, 0);
    const onBooks = n >= today ? held.find((h) => h._id === n)?.held ?? 0 : undefined;
    const avail = availableOn(n);
    return { night: n, available: avail, recorded: snaps.some((x) => x.night === n), sold, revenueMinor: revenue, occupancyRate: avail ? Math.round((sold * 10_000) / avail) : 0, adrMinor: sold ? Math.round(revenue / sold) : 0, onBooks };
  });
  const sold = days.reduce((a, d) => a + d.sold, 0);
  const revenue = days.reduce((a, d) => a + d.revenueMinor, 0);
  const available = days.reduce((a, d) => a + d.available, 0);
  const byType = types.map((t) => {
    const r = rows.filter((x) => String(x._id.type) === String(t._id));
    const s = r.reduce((a, x) => a + x.sold, 0);
    const v = r.reduce((a, x) => a + x.revenue, 0);
    return { roomTypeId: t._id, name: t.name, sold: s, revenueMinor: v, adrMinor: s ? Math.round(v / s) : 0 };
  });
  res.json({ from, to, rooms, outOfOrder: ooo, totals: { available, sold, revenueMinor: revenue, occupancyRate: available ? Math.round((sold * 10_000) / available) : 0, adrMinor: sold ? Math.round(revenue / sold) : 0, revparMinor: available ? Math.round(revenue / available) : 0 }, days, byType });
});

void releaseStay;
