import { Router, type Request } from 'express';
import { z } from 'zod';
import { stateCodeOf } from '@godevsflow/shared/billing';
import { assertPriceMrp } from '../catalog/mrp';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { newId } from '../../lib/ids';
import { branchOrOrgWide, branchScope, page, search, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, uuid, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { quoteSale } from '../sales/sales.service';
import { manualAudit, nightAuditRouter } from './night-audit';
import { addDays, businessDate, chargeRows, collectDeposit, DEPOSIT_METHODS, depositLeft, findStayWhere, fmtNight, holdRoom, holdType, hotelSettings, invoiceLines, isDay, linkRestaurantOrders, loadInvoice, loadStay, lockStay, logRoom, maskId, nightCharges, nightsOf, planSettlement, postCharges, refundDeposit, releaseRoom, releaseStay, releaseType, roomCountsByType, roomOut, saveGstSlabs, settleFolio, slabRate, snapshotRooms, type ChargeDoc, type InvoiceOut } from './hotel.service';
import { sellerOf } from '../printing/seller';

export const hotelRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : typeof req.query.branchId === 'string' ? req.query.branchId : undefined);
const day = z.string().refine(isDay, 'Use a date (YYYY-MM-DD)');
const payments = z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]);
const refundChoice = z.enum([...DEPOSIT_METHODS, 'keep']).default('keep');
const keyOf = (req: Request) => req.get('idempotency-key')?.slice(0, 80);
const STAY_STATUSES = ['booked', 'checked_in', 'checked_out', 'cancelled', 'no_show'] as const;
type StayStatus = (typeof STAY_STATUSES)[number];
type Scope = { branchId?: string | { in: string[] } };

async function findStay(req: Request, id: string) {
  const s = await findStayWhere({ id, ...branchScope(req) });
  if (!s) throw notFound('Reservation');
  return s;
}
const roomTypeLite = { id: true, name: true, code: true, rateMinor: true, extraBedRateMinor: true, maxOccupancy: true, maxExtraBeds: true, productId: true, branchId: true } as const;
const addHistory = (reservationId: string, status: StayStatus, by: string | undefined, note?: string) => db().hotelReservationEvent.create({ data: { reservationId, status, by, note } });

async function resolveGuest(input: { customerId?: string; customer?: { name?: string; phone?: string; email?: string; gstin?: string } }) {
  const pick = { id: true, name: true, phone: true } as const;
  if (input.customerId) {
    const c = await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null }, select: pick });
    if (!c) throw notFound('Guest');
    return c;
  }
  const g = input.customer;
  if (g?.phone) {
    const c = await db().customer.findFirst({ where: { phone: g.phone }, select: pick });
    if (c) return c;
  }
  if (!g?.name || g.name.length < 2) throw new AppError('VALIDATION_FAILED', 'Choose a guest or enter their name', { fields: { 'customer.name': 'Required' } });
  try {
    const gstin = g.gstin?.toUpperCase();
    return await db().customer.create({ data: { name: g.name, phone: g.phone, email: g.email, gstin, stateCode: stateCodeOf(gstin), group: 'Hotel guests' }, select: pick });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another guest has this phone number', { fields: { 'customer.phone': 'Already registered' } });
    throw e;
  }
}

const folioTotal = (charges: { amountMinor: number; voidedAt?: Date | null }[]) => charges.filter((c) => !c.voidedAt).reduce((a, c) => a + c.amountMinor, 0);

/** Lists: the reservation row in the API shape, ID masked, folio total instead of the charges. */
const listInclude = { charges: { select: { amountMinor: true, voidedAt: true } } } as const;
function summarise<T extends { guestName: string | null; guestPhone: string | null; idProofType: string | null; idProofNumber: string | null; charges: { amountMinor: number; voidedAt: Date | null }[] }>(s: T) {
  const { guestName, guestPhone, idProofType, idProofNumber, charges, ...rest } = s;
  return { ...rest, guest: { name: guestName, phone: guestPhone }, idProof: idProofNumber ? { type: idProofType, number: maskId(idProofNumber) } : undefined, folioMinor: folioTotal(charges) };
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
  await saveGstSlabs(input.gstSlabs, req.auth!.userName);
  const fmt = (x: { upToMinor: number | null; taxRate: number }[]) => x.map((y) => `${y.upToMinor === null ? 'above' : `≤ ₹${(y.upToMinor / 100).toFixed(0)}`}: ${y.taxRate / 100}%`).join(', ') || 'room type rates';
  await audit(req, { action: 'hotel.settings.gst', entity: 'hotelSettings', summary: `Room GST slabs: ${fmt(before.gstSlabs)} → ${fmt(input.gstSlabs)}` });
  res.json(await hotelSettings());
});

// ================================================================= room types & rooms

hotelRouter.get('/hotel/room-types', requirePermission('hotel.reservation.view'), async (req, res) => {
  const types = await db().hotelRoomType.findMany({ where: { ...branchScope(req), archivedAt: null }, orderBy: { rateMinor: 'asc' } });
  const [products, counts] = await Promise.all([
    db().product.findMany({ where: { id: { in: types.map((t) => t.productId) } }, select: { id: true, taxRate: true, hsn: true, sku: true } }),
    roomCountsByType(branchScope(req)),
  ]);
  const pm = new Map(products.map((p) => [p.id, p]));
  res.json({ items: types.map((t) => ({ ...t, taxRate: pm.get(t.productId)?.taxRate ?? 0, sac: pm.get(t.productId)?.hsn, sku: pm.get(t.productId)?.sku, rooms: counts.get(t.id)?.n ?? 0 })) });
});

const typeSchema = z.object({
  branchId: uuid, name: z.string().trim().min(2).max(60), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,10}$/, '2–10 letters or digits'),
  rateMinor: minor.refine((v) => v > 0, 'Enter the tariff'), extraBedRateMinor: minor.default(0), maxOccupancy: z.number().int().min(1).max(12).default(2), maxExtraBeds: z.number().int().min(0).max(4).default(1),
  /** GST rate on the tariff (RATE_SCALE). Required: the applicable slab is the hotel's decision, not a default. */
  taxRate: rate, sac: z.string().trim().regex(/^\d{4,8}$/, '4–8 digits').default('996311'), description: optStr(300),
});

hotelRouter.post('/hotel/room-types', requirePermission('hotel.room.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(typeSchema, req.body);
  const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const taken = () => new AppError('VALIDATION_FAILED', 'This code is already used', { fields: { code: 'Already used' } });
  if (await db().hotelRoomType.findFirst({ where: { branchId: input.branchId, code: input.code }, select: { id: true } })) throw taken();
  const t = await inTransaction(async () => {
    const sku = `ROOM-${branch.code}-${input.code}`.slice(0, 40);
    const product = (await db().product.findFirst({ where: { sku }, select: { id: true } }))
      ?? (await db().product.create({ data: { name: `Room tariff — ${input.name}`, sku, kind: 'service', unit: 'night', hsn: input.sac, taxRate: input.taxRate, priceIncludesTax: false, salePriceMinor: input.rateMinor, trackInventory: false, tracking: 'none' }, select: { id: true } }));
    return db().hotelRoomType.create({ data: { branchId: input.branchId, name: input.name, code: input.code, rateMinor: input.rateMinor, extraBedRateMinor: input.extraBedRateMinor, maxOccupancy: input.maxOccupancy, maxExtraBeds: input.maxExtraBeds, description: input.description, productId: product.id } });
  }).catch((e: unknown) => {
    throw isDuplicateKey(e) ? taken() : e;
  });
  await audit(req, { action: 'hotel.roomtype.created', entity: 'roomType', entityId: t.id, summary: `Room type ${input.name} at ₹${(input.rateMinor / 100).toFixed(2)} + GST ${input.taxRate / 100}%` });
  res.status(201).json(t);
});

hotelRouter.patch('/hotel/room-types/:id', requirePermission('hotel.room.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room type');
  const input = parsePatch(typeSchema.omit({ branchId: true, code: true }).partial(), req.body);
  const t = await db().hotelRoomType.findFirst({ where: { id, ...branchScope(req) } });
  if (!t) throw notFound('Room type');
  const prodSet: { taxRate?: number; hsn?: string; salePriceMinor?: number; name?: string } = {};
  if (input.taxRate != null) prodSet.taxRate = input.taxRate;
  if (input.sac) prodSet.hsn = input.sac;
  if (input.rateMinor != null) prodSet.salePriceMinor = input.rateMinor;
  if (input.name) prodSet.name = `Room tariff — ${input.name}`;
  const { taxRate: _t, sac: _s, ...own } = input;
  void _t; void _s;
  const out = await inTransaction(async () => {
    if (Object.keys(prodSet).length) await db().product.update({ where: { id: t.productId }, data: prodSet });
    return db().hotelRoomType.update({ where: { id }, data: own });
  });
  await audit(req, { action: 'hotel.roomtype.updated', entity: 'roomType', entityId: id, summary: `Room type ${out.name} updated`, changes: input });
  res.json(out);
});

hotelRouter.get('/hotel/rooms', requirePermission('hotel.reservation.view'), async (req, res) => {
  const items = await db().hotelRoom.findMany({ where: { ...branchScope(req), archivedAt: null }, orderBy: [{ floor: 'asc' }, { number: 'asc' }] });
  res.json({ items: items.map(roomOut) });
});

hotelRouter.post('/hotel/rooms', requirePermission('hotel.room.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, number: z.string().trim().min(1).max(10), roomTypeId: uuid, floor: z.string().trim().min(1).max(30).default('Ground') }), req.body);
  const t = await db().hotelRoomType.findFirst({ where: { id: input.roomTypeId, branchId: input.branchId, archivedAt: null } });
  if (!t) throw new AppError('VALIDATION_FAILED', 'Choose a room type of this branch', { fields: { roomTypeId: 'Not found' } });
  try {
    const r = await db().hotelRoom.create({ data: { ...input, status: 'vacant_clean' } });
    await audit(req, { action: 'hotel.room.created', entity: 'room', entityId: r.id, summary: `Room ${r.number} (${t.name}) added` });
    res.status(201).json(roomOut(r));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'This room number already exists', { fields: { number: 'Already exists' } });
    throw e;
  }
});

const openStatuses: StayStatus[] = ['booked', 'checked_in'];

hotelRouter.patch('/hotel/rooms/:id', requirePermission('hotel.room.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const input = parse(z.object({ roomTypeId: uuid.optional(), floor: z.string().trim().min(1).max(30).optional() }), req.body);
  const r = await db().hotelRoom.findFirst({ where: { id, ...branchScope(req), archivedAt: null } });
  if (!r) throw notFound('Room');
  if (input.roomTypeId && input.roomTypeId !== r.roomTypeId) {
    const t = await db().hotelRoomType.findFirst({ where: { id: input.roomTypeId, branchId: r.branchId, archivedAt: null }, select: { id: true } });
    if (!t) throw new AppError('VALIDATION_FAILED', 'Choose a room type of this branch', { fields: { roomTypeId: 'Not found' } });
    if (await db().hotelReservation.findFirst({ where: { roomId: r.id, status: { in: openStatuses } }, select: { id: true } })) throw new AppError('INVALID_STATE', `Room ${r.number} has open reservations; move them first`);
  }
  const out = await db().hotelRoom.update({ where: { id }, data: input });
  res.json(roomOut(out));
});

hotelRouter.delete('/hotel/rooms/:id', requirePermission('hotel.room.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const r = await db().hotelRoom.findFirst({ where: { id, ...branchScope(req), archivedAt: null } });
  if (!r) throw notFound('Room');
  if (await db().hotelReservation.findFirst({ where: { roomId: r.id, status: { in: openStatuses } }, select: { id: true } })) throw new AppError('INVALID_STATE', `Room ${r.number} has open reservations`);
  await db().hotelRoom.update({ where: { id }, data: { archivedAt: new Date() } });
  await audit(req, { action: 'hotel.room.archived', entity: 'room', entityId: id, summary: `Room ${r.number} retired` });
  res.status(204).end();
});

// ================================================================= availability, chart, front desk

/** Free rooms of every type for each night of [from, to): rooms in service (not out of order) minus reservations held. */
async function availability(req: Request, branchId: string | undefined, from: string, to: string) {
  const scope = branchId ? { branchId } : branchScope(req);
  const types = await db().hotelRoomType.findMany({ where: { ...scope, archivedAt: null }, select: roomTypeLite, orderBy: { rateMinor: 'asc' } });
  const counts = await roomCountsByType(scope);
  const held = await db().hotelRoomTypeNight.findMany({ where: { roomTypeId: { in: types.map((t) => t.id) }, night: { gte: from, lt: to } }, select: { roomTypeId: true, night: true, held: true } });
  const nights = nightsOf(from, to);
  return types.map((t) => {
    const c = counts.get(t.id);
    const rooms = c?.n ?? 0;
    // Out-of-order rooms cannot be sold: they reduce the type's capacity for every night shown.
    const sellable = rooms - (c?.ooo ?? 0);
    const free = Object.fromEntries(nights.map((n) => [n, Math.max(0, sellable - (held.find((h) => h.roomTypeId === t.id && h.night === n)?.held ?? 0))]));
    return { id: t.id, name: t.name, code: t.code, rateMinor: t.rateMinor, maxOccupancy: t.maxOccupancy, rooms, outOfOrder: c?.ooo ?? 0, sellable, free, minFree: Math.min(...Object.values(free), sellable) };
  });
}

hotelRouter.get('/hotel/availability', requirePermission('hotel.reservation.view'), async (req, res) => {
  const from = isDay(req.query.from) ? req.query.from : businessDate();
  const to = isDay(req.query.to) && req.query.to > from ? req.query.to : addDays(from, 1);
  if (nightsOf(from, to).length > 62) throw new AppError('VALIDATION_FAILED', 'Choose at most 62 nights');
  const branchId = uid(req.query.branchId);
  const types = await availability(req, branchId, from, to);
  // rooms free for the whole range (for allocation pickers)
  const scope = branchId ? { branchId } : branchScope(req);
  const rooms = await db().hotelRoom.findMany({ where: { ...scope, archivedAt: null }, select: { id: true, number: true, floor: true, roomTypeId: true, status: true }, orderBy: { number: 'asc' } });
  const busy = new Set((await db().hotelRoomNight.findMany({ where: { roomId: { in: rooms.map((r) => r.id) }, night: { gte: from, lt: to } }, select: { roomId: true }, distinct: ['roomId'] })).map((n) => n.roomId));
  res.json({ from, to, types, rooms: rooms.map((r) => ({ ...r, free: !busy.has(r.id) && r.status !== 'out_of_order' })) });
});

const guestOf = <T extends { guestName: string | null; guestPhone: string | null }>({ guestName, guestPhone, ...rest }: T) => ({ ...rest, guest: { name: guestName, phone: guestPhone } });

hotelRouter.get('/hotel/chart', requirePermission('hotel.reservation.view'), async (req, res) => {
  const from = isDay(req.query.from) ? req.query.from : addDays(businessDate(), -2);
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 31);
  const to = addDays(from, days);
  const scope = branchScope(req);
  const [rooms, types, stays] = await Promise.all([
    db().hotelRoom.findMany({ where: { ...scope, archivedAt: null }, select: { id: true, number: true, floor: true, roomTypeId: true, status: true, hkAssigneeId: true, hkAssigneeName: true, hkAssignedAt: true, hkNote: true, hkSince: true }, orderBy: { number: 'asc' } }),
    availability(req, undefined, from, to),
    db().hotelReservation.findMany({
      where: { ...scope, status: { in: ['booked', 'checked_in', 'checked_out'] }, checkIn: { lt: to }, checkOut: { gt: from } },
      select: { id: true, number: true, guestName: true, guestPhone: true, roomId: true, roomNumber: true, roomTypeId: true, checkIn: true, checkOut: true, status: true, adults: true, children: true, depositMinor: true, source: true, checkedOutAt: true },
    }),
  ]);
  res.json({ from, to, today: businessDate(), rooms: rooms.map(roomOut), types, stays: stays.map(guestOf) });
});

hotelRouter.get('/hotel/front-desk', requirePermission('hotel.reservation.view'), async (req, res) => {
  const today = businessDate();
  const scope = branchScope(req);
  const [arrivals, inHouse, departedToday, rooms] = await Promise.all([
    db().hotelReservation.findMany({ where: { ...scope, status: 'booked', checkIn: { lte: today } }, include: listInclude, orderBy: [{ checkIn: 'asc' }, { number: 'asc' }] }),
    db().hotelReservation.findMany({ where: { ...scope, status: 'checked_in' }, include: listInclude, orderBy: { roomNumber: 'asc' } }),
    db().hotelReservation.findMany({ where: { ...scope, status: 'checked_out', checkedOutAt: { gte: new Date(`${today}T00:00:00+05:30`) } }, include: listInclude, orderBy: { checkedOutAt: 'desc' } }),
    db().hotelRoom.groupBy({ by: ['status'], where: { ...scope, archivedAt: null }, _count: { _all: true } }),
  ]);
  const lite = (s: (typeof arrivals)[number]) => ({ ...summarise(s), overdue: s.status === 'booked' ? s.checkIn < today : s.checkOut < today });
  const status: Record<string, number> = Object.fromEntries(rooms.map((r) => [r.status, r._count._all]));
  const total = Object.values(status).reduce((a, b) => a + b, 0);
  res.json({
    today, arrivals: arrivals.map(lite), departures: inHouse.filter((s) => s.checkOut <= today).map(lite), inHouse: inHouse.map(lite), departedToday: departedToday.map(lite),
    rooms: { total, ...status }, occupancyRate: total ? Math.round(((status.occupied ?? 0) * 10_000) / total) : 0,
  });
});

// ================================================================= reservations

hotelRouter.get('/hotel/reservations', requirePermission('hotel.reservation.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.HotelReservationWhereInput = { AND: [branchScope(req), search(req, ['number', 'guestName', 'guestPhone', 'roomNumber', 'invoiceNumber'])] };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((x): x is StayStatus => (STAY_STATUSES as readonly string[]).includes(x)) };
  if (isDay(req.query.from)) where.checkOut = { gt: req.query.from };
  if (isDay(req.query.to)) where.checkIn = { lte: req.query.to };
  const [items, total] = await Promise.all([
    db().hotelReservation.findMany({ where, include: listInclude, orderBy: [{ checkIn: 'desc' }, { number: 'desc' }], skip, take: limit }),
    db().hotelReservation.count({ where }),
  ]);
  res.json({ items: items.map(summarise), total, page: p, limit });
});

hotelRouter.get('/hotel/reservations/:id', requirePermission('hotel.reservation.view'), async (req, res) => {
  const s = await findStay(req, idParam(req, 'id', 'Reservation'));
  const ctx = await ctxFrom(req);
  const today = businessDate();
  const [type, room, customer, invoices] = await Promise.all([
    db().hotelRoomType.findUnique({ where: { id: s.roomTypeId }, select: roomTypeLite }),
    s.roomId ? db().hotelRoom.findUnique({ where: { id: s.roomId }, select: { id: true, number: true, floor: true, status: true } }) : null,
    db().customer.findUnique({ where: { id: s.customerId }, select: { id: true, name: true, phone: true, email: true, gstin: true, balanceMinor: true, address: true } }),
    db().salesInvoice.findMany({ where: { sourceKind: 'hotel_stay', sourceId: s.id }, select: { id: true, number: true, totalMinor: true, balanceMinor: true, status: true, date: true }, orderBy: { date: 'asc' } }),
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
    db().customer.findUnique({ where: { id: s.customerId }, select: { id: true, name: true, phone: true, email: true, gstin: true, address: true } }),
    db().hotelRoomType.findUnique({ where: { id: s.roomTypeId }, select: { id: true, name: true, code: true, maxOccupancy: true, productId: true } }),
    s.roomId ? db().hotelRoom.findUnique({ where: { id: s.roomId }, select: { id: true, number: true, floor: true } }) : null,
    hotelSettings(),
  ]);
  const product = type ? await db().product.findUnique({ where: { id: type.productId }, select: { taxRate: true, hsn: true } }) : null;
  const tariff = (s.rateMinor ?? 0) + (s.extraBeds ?? 0) * (s.extraBedRateMinor ?? 0);
  const showId = ctx.can('hotel.reservation.edit');
  res.json({
    seller, terms, customer, roomType: type, room,
    reservation: {
      id: s.id, number: s.number, status: s.status, guest: s.guest, checkIn: s.checkIn, checkOut: s.checkOut, nights: s.nights, adults: s.adults, children: s.children, extraBeds: s.extraBeds,
      rateMinor: s.rateMinor, extraBedRateMinor: s.extraBedRateMinor, source: s.source, note: s.note, roomNumber: s.roomNumber, roomTypeName: s.roomTypeName, checkedInAt: s.checkedInAt,
      // An Aadhaar number is never printed in full (UIDAI: show at most the last four digits); other IDs in full only with edit rights.
      idProof: s.idProof?.number ? { type: s.idProof.type, number: showId && s.idProof.type !== 'aadhaar' ? s.idProof.number : maskId(s.idProof.number) } : undefined,
      deposits: s.deposits.map((d) => ({ number: d.number, amountMinor: d.amountMinor, method: d.method, at: d.at })), depositMinor: s.depositMinor, depositLeftMinor: depositLeft(s),
    },
    // A hotel without a GSTIN charges none, so its card names none.
    gst: !seller.gstin ? null : { tariffMinor: tariff, taxRate: slabRate(settings.gstSlabs, tariff) ?? product?.taxRate ?? 0, sac: product?.hsn },
  });
});

const guestSchema = z.object({ name: optStr(120), phone: z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined)), email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)), gstin: optStr(15) });

hotelRouter.post('/hotel/reservations', requirePermission('hotel.reservation.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: uuid, customerId: uuid.optional(), customer: guestSchema.optional(), roomTypeId: uuid, roomId: uuid.optional(),
    checkIn: day, checkOut: day, adults: z.number().int().min(1).max(12).default(1), children: z.number().int().min(0).max(8).default(0),
    rateMinor: minor.optional(), source: z.enum(['walk_in', 'phone', 'website', 'ota', 'corporate', 'travel_agent']).default('phone'), note: optStr(500),
    deposit: z.object({ amountMinor: minor, method: z.enum(DEPOSIT_METHODS), reference: optStr(80) }).optional(),
  }), req.body);
  const today = businessDate();
  if (input.checkIn < today) throw new AppError('VALIDATION_FAILED', 'Arrival cannot be in the past', { fields: { checkIn: 'In the past' } });
  if (input.checkOut <= input.checkIn) throw new AppError('VALIDATION_FAILED', 'Departure must be after arrival', { fields: { checkOut: 'After arrival' } });
  const nights = nightsOf(input.checkIn, input.checkOut);
  if (nights.length > 60) throw new AppError('VALIDATION_FAILED', 'A reservation can be at most 60 nights', { fields: { checkOut: 'Too long' } });
  const type = await db().hotelRoomType.findFirst({ where: { id: input.roomTypeId, branchId: input.branchId, archivedAt: null } });
  if (!type) throw new AppError('VALIDATION_FAILED', 'Choose a room type of this branch', { fields: { roomTypeId: 'Not found' } });
  if (input.adults + input.children > type.maxOccupancy + (type.maxExtraBeds ?? 0)) throw new AppError('VALIDATION_FAILED', `A ${type.name} room sleeps at most ${type.maxOccupancy + (type.maxExtraBeds ?? 0)} with extra beds`, { fields: { adults: 'Too many guests' } });
  if (input.rateMinor != null && input.rateMinor !== type.rateMinor && !(await ctxFrom(req)).can('hotel.room.manage')) throw new AppError('FORBIDDEN', 'You cannot change the tariff', { permission: 'hotel.room.manage' });
  if (input.deposit && !(await ctxFrom(req)).can('hotel.folio.create')) throw new AppError('FORBIDDEN', 'You cannot collect deposits', { permission: 'hotel.folio.create' });
  const room = input.roomId ? await db().hotelRoom.findFirst({ where: { id: input.roomId, branchId: input.branchId, archivedAt: null } }) : null;
  if (input.roomId && !room) throw new AppError('VALIDATION_FAILED', 'Choose a room of this branch', { fields: { roomId: 'Not found' } });
  if (room && room.roomTypeId !== type.id) throw new AppError('VALIDATION_FAILED', `Room ${room.number} is not a ${type.name} room`, { fields: { roomId: 'Different room type' } });
  if (room?.status === 'out_of_order') throw new AppError('INVALID_STATE', `Room ${room.number} is out of order`);
  const key = keyOf(req);
  const prior = async () => {
    const p = key ? await db().hotelReservation.findFirst({ where: { idempotencyKey: key }, select: { id: true } }) : null;
    return p ? loadStay(p.id) : null;
  };
  const earlier = await prior();
  if (earlier) { res.status(201).json(earlier); return; }
  const guest = await resolveGuest(input);
  const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
  let stay;
  try {
    stay = await inTransaction(async () => {
      const ctx = await ctxFrom(req);
      const number = await nextNumber('RES', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
      const s = await db().hotelReservation.create({
        data: {
          number, branchId: input.branchId, customerId: guest.id, guestName: guest.name, guestPhone: guest.phone, roomTypeId: type.id, roomTypeName: type.name,
          roomId: room?.id, roomNumber: room?.number, checkIn: input.checkIn, checkOut: input.checkOut, nights: nights.length, adults: input.adults, children: input.children,
          rateMinor: input.rateMinor ?? type.rateMinor, extraBedRateMinor: type.extraBedRateMinor ?? 0, source: input.source, note: input.note,
          createdBy: req.auth!.userId, idempotencyKey: key,
        },
        select: { id: true },
      });
      await addHistory(s.id, 'booked', req.auth!.userName);
      await holdType(type.id, type.name, nights);
      if (room) await holdRoom({ id: s.id, branchId: room.branchId }, room, nights);
      if (input.deposit && input.deposit.amountMinor > 0) await collectDeposit(ctx, (await loadStay(s.id))!, { ...input.deposit, key: `res:${key ?? newId()}` });
      return (await loadStay(s.id))!;
    });
  } catch (e) {
    // The same idempotency key raced in from another request: answer with the reservation it made.
    const again = isDuplicateKey(e) ? await prior() : null;
    if (!again) throw e;
    res.status(201).json(again);
    return;
  }
  await audit(req, { action: 'hotel.reservation.created', entity: 'hotelReservation', entityId: stay.id, summary: `${stay.number}: ${guest.name}, ${type.name}${room ? ` room ${room.number}` : ''}, ${fmtNight(input.checkIn)} → ${fmtNight(input.checkOut)}` });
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
  const out = await inTransaction(async () => {
    const r = await db().hotelReservation.updateMany({ where: { id, status: s.status, checkIn: s.checkIn, checkOut: s.checkOut }, data: { checkIn, checkOut: input.checkOut, nights: after.size } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    await addHistory(id, s.status, req.auth!.userName, `Dates ${fmtNight(s.checkIn)}–${fmtNight(s.checkOut)} → ${fmtNight(checkIn)}–${fmtNight(input.checkOut)}`);
    await releaseType(s.roomTypeId, dropped);
    if (s.roomId && dropped.length) await db().hotelRoomNight.deleteMany({ where: { reservationId: s.id, night: { in: dropped } } });
    await holdType(s.roomTypeId, s.roomTypeName ?? 'room', added);
    if (s.roomId) await holdRoom(s, { id: s.roomId, number: s.roomNumber ?? '' }, added);
    return loadStay(id);
  });
  await audit(req, { action: 'hotel.reservation.dates', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${fmtNight(checkIn)} → ${fmtNight(input.checkOut)}` });
  res.json(out);
});

/** Allocates (or changes) the room. For an in-house guest this is a room move from tonight on. */
hotelRouter.post('/hotel/reservations/:id/room', requirePermission('hotel.reservation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const { roomId } = parse(z.object({ roomId: uuid }), req.body);
  const s = await findStay(req, id);
  if (!['booked', 'checked_in'].includes(s.status)) throw new AppError('INVALID_STATE', 'Only open reservations can be allocated a room');
  const room = await db().hotelRoom.findFirst({ where: { id: roomId, branchId: s.branchId, archivedAt: null } });
  if (!room) throw notFound('Room');
  if (room.id === s.roomId) { res.json(s); return; }
  if (room.status === 'out_of_order') throw new AppError('INVALID_STATE', `Room ${room.number} is out of order`);
  const inHouse = s.status === 'checked_in';
  if (inHouse && room.status !== 'vacant_clean') throw new AppError('INVALID_STATE', `Room ${room.number} is not ready (${room.status.replace('_', ' ')})`);
  const today = businessDate();
  const from = inHouse ? (today > s.checkIn ? today : s.checkIn) : s.checkIn;
  const nights = nightsOf(from, s.checkOut);
  const newType = room.roomTypeId !== s.roomTypeId ? await db().hotelRoomType.findUnique({ where: { id: room.roomTypeId }, select: roomTypeLite }) : null;
  const out = await inTransaction(async () => {
    await releaseRoom(s.id, from);
    if (newType) {
      await releaseType(s.roomTypeId, nights);
      await holdType(newType.id, newType.name, nights);
    }
    await holdRoom(s, room, nights);
    const r = await db().hotelReservation.updateMany({ where: { id, status: s.status }, data: { roomId: room.id, roomNumber: room.number, ...(newType ? { roomTypeId: newType.id, roomTypeName: newType.name } : {}) } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    await addHistory(id, s.status, req.auth!.userName, s.roomNumber ? `Room ${s.roomNumber} → ${room.number}` : `Room ${room.number} allocated`);
    if (inHouse) {
      if (s.roomId) {
        const old = await db().hotelRoom.findUnique({ where: { id: s.roomId } });
        if (old) {
          await db().hotelRoom.update({ where: { id: old.id }, data: { status: 'vacant_dirty', hkSince: new Date(), currentReservationId: null } });
          await logRoom(old, { from: old.status, to: 'vacant_dirty', action: 'checkout', by: req.auth!.userName, note: `Guest moved to ${room.number}` });
        }
      }
      const ok = await db().hotelRoom.updateMany({ where: { id: room.id, status: 'vacant_clean' }, data: { status: 'occupied', currentReservationId: s.id } });
      if (ok.count !== 1) throw new AppError('CONFLICT', `Room ${room.number} is no longer free`);
      await logRoom(room, { from: 'vacant_clean', to: 'occupied', action: 'checkin', by: req.auth!.userName, note: `${s.guest.name} moved in` });
    }
    return loadStay(id);
  });
  await audit(req, { action: 'hotel.reservation.room', entity: 'hotelReservation', entityId: id, summary: `${s.number}: room ${room.number}` });
  res.json(out);
});

hotelRouter.post('/hotel/reservations/:id/deposits', requirePermission('hotel.folio.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(DEPOSIT_METHODS), reference: optStr(80) }), req.body);
  const s = await findStay(req, id);
  const key = keyOf(req) ?? newId();
  const rc = await inTransaction(async () => {
    await lockStay(id);
    return collectDeposit(await ctxFrom(req), (await loadStay(id))!, { ...input, key });
  });
  if (rc) await audit(req, { action: 'hotel.deposit', entity: 'hotelReservation', entityId: id, summary: `Advance ${rc.number} of ₹${(input.amountMinor / 100).toFixed(2)} for ${s.number}` });
  res.status(201).json(await loadStay(id));
});

hotelRouter.post('/hotel/reservations/:id/check-in', requirePermission('hotel.reservation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(z.object({
    roomId: uuid.optional(), idProof: z.object({ type: z.enum(['aadhaar', 'passport', 'driving_licence', 'voter_id', 'pan', 'other']), number: z.string().trim().min(4, 'Enter the ID number').max(30) }),
    adults: z.number().int().min(1).max(12).optional(), children: z.number().int().min(0).max(8).optional(), extraBeds: z.number().int().min(0).max(4).default(0),
  }), req.body);
  const s = await findStay(req, id);
  const today = businessDate();
  if (s.status !== 'booked') throw new AppError('INVALID_STATE', s.status === 'checked_in' ? 'The guest is already checked in' : `A ${s.status.replace('_', ' ')} reservation cannot be checked in`);
  if (today < s.checkIn) throw new AppError('INVALID_STATE', `This reservation arrives on ${fmtNight(s.checkIn)}; change the dates to check in early`);
  if (today >= s.checkOut) throw new AppError('INVALID_STATE', 'The stay dates have passed; change the dates or mark a no-show');
  const type = await db().hotelRoomType.findUnique({ where: { id: s.roomTypeId }, select: roomTypeLite });
  if (!type) throw notFound('Room type');
  const adults = input.adults ?? s.adults ?? 1;
  const children = input.children ?? s.children ?? 0;
  if (input.extraBeds > (type.maxExtraBeds ?? 0)) throw new AppError('VALIDATION_FAILED', `A ${type.name} room takes at most ${type.maxExtraBeds ?? 0} extra bed(s)`, { fields: { extraBeds: 'Too many' } });
  if (adults + children > type.maxOccupancy + input.extraBeds) throw new AppError('VALIDATION_FAILED', `${adults + children} guests need ${adults + children - type.maxOccupancy} extra bed(s) in a ${type.name} room`, { fields: { extraBeds: 'Add extra beds' } });
  const roomId = input.roomId ?? s.roomId ?? undefined;
  if (!roomId) throw new AppError('VALIDATION_FAILED', 'Choose a room', { fields: { roomId: 'Required' } });
  const room = await db().hotelRoom.findFirst({ where: { id: roomId, branchId: s.branchId, archivedAt: null } });
  if (!room) throw notFound('Room');
  if (room.roomTypeId !== s.roomTypeId) throw new AppError('VALIDATION_FAILED', `Room ${room.number} is a different room type; allocate it from the reservation first`, { fields: { roomId: 'Different type' } });
  if (room.status !== 'vacant_clean') throw new AppError('INVALID_STATE', `Room ${room.number} is not ready (${room.status.replace(/_/g, ' ')})`);
  const nights = nightsOf(s.checkIn, s.checkOut);
  const out = await inTransaction(async () => {
    if (room.id !== s.roomId) {
      await releaseRoom(s.id);
      await holdRoom(s, room, nights);
    }
    const r = await db().hotelReservation.updateMany({
      where: { id, status: 'booked' },
      data: { status: 'checked_in', roomId: room.id, roomNumber: room.number, idProofType: input.idProof.type, idProofNumber: input.idProof.number, adults, children, guestsCount: adults + children, extraBeds: input.extraBeds, checkedInAt: new Date() },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    await addHistory(id, 'checked_in', req.auth!.userName, `Room ${room.number}`);
    const ok = await db().hotelRoom.updateMany({ where: { id: room.id, status: 'vacant_clean' }, data: { status: 'occupied', currentReservationId: s.id } });
    if (ok.count !== 1) throw new AppError('CONFLICT', `Room ${room.number} is no longer free`);
    await logRoom(room, { from: 'vacant_clean', to: 'occupied', action: 'checkin', by: req.auth!.userName, note: s.guest.name ?? undefined });
    return loadStay(id);
  });
  await audit(req, { action: 'hotel.checkin', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${s.guest.name} checked in to room ${room.number}` });
  res.json(out);
});

const chargeSchema = z.object({
  kind: z.enum(['laundry', 'minibar', 'fnb', 'extra_bed', 'other']), productId: uuid, qtyMilli: qtyMilli.default(1000), unitPriceMinor: minor.optional(), note: optStr(200),
});

hotelRouter.post('/hotel/reservations/:id/charges', requirePermission('hotel.folio.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const input = parse(chargeSchema, req.body);
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', 'Charges are posted to in-house guests only');
  const p = await db().product.findFirst({ where: { id: input.productId, status: 'active' } });
  if (!p) throw notFound('Item');
  const ctx = await ctxFrom(req);
  const price = input.unitPriceMinor ?? p.salePriceMinor ?? 0;
  if (price !== (p.salePriceMinor ?? 0) && (p.salePriceMinor ?? 0) !== 0 && !ctx.can('catalog.price.edit')) throw new AppError('FORBIDDEN', `You cannot change the price of ${p.name}`, { permission: 'catalog.price.edit' });
  assertPriceMrp(p, price);
  const charge = { kind: input.kind, productId: p.id, name: p.name, qtyMilli: input.qtyMilli, unitPriceMinor: price, amountMinor: Math.round((price * input.qtyMilli) / 1000), note: input.note };
  await inTransaction(async () => {
    if ((await lockStay(id)) !== 'checked_in') throw new AppError('CONFLICT', 'This reservation changed; reload');
    if (p.kind !== 'service' && p.kind !== 'menu_item' && p.trackInventory !== false) {
      // Minibar and shop items leave stock when the folio is invoiced; refuse what the store does not have.
      const wh = await db().warehouse.findFirst({ where: { branchId: s.branchId, archivedAt: null, type: 'store' }, select: { id: true } })
        ?? await db().warehouse.findFirst({ where: { branchId: s.branchId, archivedAt: null }, select: { id: true } });
      const onHand = wh ? Number((await db().stockBalance.aggregate({ where: { productId: p.id, warehouseId: wh.id }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0) : 0;
      const onFolios = Number((await db().hotelCharge.aggregate({ where: { productId: p.id, voidedAt: null, reservation: { branchId: s.branchId, status: 'checked_in' } }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0);
      if (onHand - onFolios < input.qtyMilli) throw new AppError('INSUFFICIENT_STOCK', `Only ${Math.max(0, onHand - onFolios) / 1000} ${p.unit ?? ''} of ${p.name} is available`);
    }
    await db().hotelCharge.createMany({ data: chargeRows(id, [charge], req.auth!.userName) });
  });
  await audit(req, { action: 'hotel.charge', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${p.name} ×${input.qtyMilli / 1000} posted (₹${(charge.amountMinor / 100).toFixed(2)})` });
  res.status(201).json(await loadStay(id));
});

hotelRouter.post('/hotel/reservations/:id/charges/:chargeId/void', requirePermission('hotel.folio.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const chargeId = idParam(req, 'chargeId', 'Charge');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(200) }), req.body);
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', 'Only open folios can be corrected; use a credit note after check-out');
  const c = s.charges.find((x) => x.id === chargeId);
  if (!c) throw notFound('Charge');
  if (c.voidedAt) throw new AppError('INVALID_STATE', 'This charge is already void');
  await inTransaction(async () => {
    if ((await lockStay(id)) !== 'checked_in') throw new AppError('CONFLICT', 'This reservation changed; reload');
    const r = await db().hotelCharge.updateMany({ where: { id: chargeId, reservationId: id, voidedAt: null }, data: { voidedAt: new Date(), voidedBy: req.auth!.userName, voidReason: reason } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This charge changed; reload');
  });
  await audit(req, { action: 'hotel.charge.void', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${c.name} (₹${(c.amountMinor / 100).toFixed(2)}) voided — ${reason}` });
  res.json(await loadStay(id));
});

/** Moves an open restaurant order onto the guest's folio ("post to room"); it is invoiced with the stay at check-out. */
hotelRouter.post('/hotel/reservations/:id/restaurant-orders', requirePermission('hotel.folio.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Reservation');
  const { orderId } = parse(z.object({ orderId: uuid }), req.body);
  const ctx = await ctxFrom(req);
  if (!ctx.can('restaurant.order.view')) throw new AppError('FORBIDDEN', 'Posting restaurant orders needs the restaurant module and order access', { permission: 'restaurant.order.view' });
  const s = await findStay(req, id);
  if (s.status !== 'checked_in') throw new AppError('INVALID_STATE', 'Charges are posted to in-house guests only');
  const o = await db().restaurantOrder.findFirst({ where: { id: orderId, branchId: s.branchId }, include: { items: true } });
  if (!o) throw notFound('Order');
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is already closed');
  const live = o.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  if (!live.length) throw new AppError('VALIDATION_FAILED', 'Nothing on this order to post');
  if (live.some((i) => i.status === 'new')) throw new AppError('INVALID_STATE', 'Send the remaining items to the kitchen, or remove them, before posting to the room');
  const charges = live.map((i) => {
    const mods = (Array.isArray(i.modifiers) ? i.modifiers : []) as { name?: string; priceMinor?: number }[];
    const unit = (i.unitPriceMinor ?? 0) + mods.reduce((a, m) => a + (m.priceMinor ?? 0), 0);
    return {
      kind: 'fnb' as const, productId: i.productId, name: mods.length ? `${i.name} + ${mods.map((m) => m.name).join(', ')}` : i.name,
      qtyMilli: i.qtyMilli, unitPriceMinor: unit, amountMinor: Math.round((unit * (i.qtyMilli ?? 0)) / 1000), note: `Restaurant ${o.number}${o.tableName ? ` · ${o.tableName}` : ''}`,
      ref: { kind: 'restaurant_order', id: o.id, number: o.number },
    };
  });
  await inTransaction(async () => {
    const closed = await db().restaurantOrder.updateMany({ where: { id: o.id, status: 'open' }, data: { status: 'billed', closedAt: new Date(), invoiceNumber: `Room ${s.roomNumber} · ${s.number}` } });
    if (closed.count !== 1) throw new AppError('CONFLICT', 'The order changed; reload');
    await db().restaurantOrderItem.updateMany({ where: { orderId: o.id, status: { not: 'cancelled' } }, data: { status: 'served' } });
    if (o.tableId) await db().diningTable.updateMany({ where: { id: o.tableId }, data: { status: 'free', currentOrderId: null } });
    if ((await lockStay(id)) !== 'checked_in') throw new AppError('CONFLICT', 'This reservation changed; reload');
    await postCharges(id, charges, req.auth!.userName);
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
  const priorInvoice = async () => {
    const p = key ? await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, select: { id: true } }) : null;
    return p ? loadInvoice(p.id) : null;
  };
  if (key && !input.preview) {
    const prior = await priorInvoice();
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
    const q = await quoteSale(ctx, { branchId: s.branchId, customerId: s.customerId, lines, billDiscountMinor: input.billDiscountMinor, intraState: true }, { trustedRates: true });
    const plan = planSettlement(q.totalMinor, depositLeft(s), []);
    res.json({ ...q, advanceMinor: plan.apply, depositLeftMinor: depositLeft(s), applyMinor: plan.apply, dueMinor: plan.due, excessDepositMinor: plan.excess, lines });
    return;
  }
  const result = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const prior = await priorInvoice();
    if (prior) return { invoice: prior, change: 0, refunded: 0 };
    if ((await lockStay(id)) !== 'checked_in') throw new AppError('INVALID_STATE', 'The guest has already checked out');
    const fresh = (await loadStay(id))!;
    await postCharges(id, await nightCharges(fresh, stayedNights(fresh, today)), req.auth!.userName);
    const stay = (await loadStay(id))!;
    const { gstSlabs } = await hotelSettings();
    const { invoice, plan } = await settleFolio(ctx, stay, { lines: invoiceLines(stay, stay.charges, gstSlabs), payments: input.payments, billDiscountMinor: input.billDiscountMinor, idempotencyKey: key, notes: `Stay ${stay.number} · Room ${stay.roomNumber} · ${fmtNight(stay.checkIn)} – ${fmtNight(today > stay.checkOut ? stay.checkOut : today)}${input.billDiscountMinor ? ` · Discount ₹${(input.billDiscountMinor / 100).toFixed(2)}: ${input.discountReason}` : ''}` });
    const r = await db().hotelReservation.updateMany({
      where: { id, status: 'checked_in' },
      data: {
        status: 'checked_out', checkedOutAt: new Date(), invoiceId: invoice.id, invoiceNumber: invoice.number, ...(today < stay.checkOut && today > stay.checkIn ? { checkOut: today, nights: nightsOf(stay.checkIn, today).length } : {}),
        depositAppliedMinor: { increment: plan.apply }, invoiceIds: { push: invoice.id },
      },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    await addHistory(id, 'checked_out', req.auth!.userName, `Invoice ${invoice.number}`);
    let refunded = 0;
    if (plan.excess > 0 && input.excessDeposit !== 'keep') {
      await refundDeposit(ctx, (await loadStay(id))!, plan.excess, input.excessDeposit, 'Unused advance refunded at check-out', `checkout:${invoice.id}`);
      refunded = plan.excess;
    }
    // Early departure gives the unused nights back; the stay keeps the nights it used.
    const leaveFrom = today > stay.checkIn ? today : addDays(stay.checkIn, 1);
    if (leaveFrom < stay.checkOut) {
      await releaseType(stay.roomTypeId, nightsOf(leaveFrom, stay.checkOut));
      await releaseRoom(stay.id, leaveFrom);
    }
    if (stay.roomId) {
      const freed = await db().hotelRoom.updateMany({ where: { id: stay.roomId, currentReservationId: stay.id }, data: { status: 'vacant_dirty', hkSince: new Date(), currentReservationId: null } });
      if (freed.count) await logRoom({ id: stay.roomId, branchId: stay.branchId, number: stay.roomNumber ?? '' }, { from: 'occupied', to: 'vacant_dirty', action: 'checkout', by: req.auth!.userName, note: `${stay.guest.name} checked out` });
    }
    await linkRestaurantOrders(stay, invoice);
    return { invoice, change: plan.change, refunded };
  });
  await audit(req, { action: 'hotel.checkout', entity: 'hotelReservation', entityId: id, summary: `${s.number}: ${s.guest.name} checked out with invoice ${result.invoice.number} (₹${((result.invoice.totalMinor ?? 0) / 100).toFixed(2)})${input.billDiscountMinor ? `, discount ₹${(input.billDiscountMinor / 100).toFixed(2)} (${input.discountReason})` : ''}` });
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
  const type = await db().hotelRoomType.findUnique({ where: { id: s.roomTypeId }, select: roomTypeLite });
  const label = input.outcome === 'no_show' ? 'No-show charge' : 'Cancellation charge';
  // A retention charge takes the GST rate of the room tariff it stands in for.
  const retentionRate = slabRate((await hotelSettings()).gstSlabs, (s.rateMinor ?? 0) + (s.extraBeds ?? 0) * (s.extraBedRateMinor ?? 0));
  const lines = input.chargeMinor > 0 ? [{ productId: type!.productId, qtyMilli: 1000, unitPriceMinor: input.chargeMinor, name: `${label} — ${s.number} (${s.roomTypeName}, ${fmtNight(s.checkIn)})`, ...(retentionRate !== undefined ? { taxRate: retentionRate } : {}) }] : [];
  if (input.preview) {
    if (!lines.length) { res.json({ totalMinor: 0, depositLeftMinor: depositLeft(s), applyMinor: 0, dueMinor: 0, excessDepositMinor: depositLeft(s) }); return; }
    const q = await quoteSale(ctx0, { branchId: s.branchId, customerId: s.customerId, lines, intraState: true }, { trustedRates: true });
    const plan = planSettlement(q.totalMinor, depositLeft(s), []);
    res.json({ ...q, depositLeftMinor: depositLeft(s), applyMinor: plan.apply, dueMinor: plan.due, excessDepositMinor: plan.excess });
    return;
  }
  const key = keyOf(req) ?? `cancel:${s.id}`;
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    if ((await lockStay(id)) !== 'booked') throw new AppError('INVALID_STATE', 'This reservation is already closed');
    const stay = (await loadStay(id))!;
    let invoice: InvoiceOut | null = null;
    let apply = 0;
    let excess = depositLeft(stay);
    if (lines.length) {
      const settled = await settleFolio(ctx, stay, { lines, payments: input.payments, idempotencyKey: key, notes: `${label} for ${stay.number}` });
      invoice = settled.invoice;
      apply = settled.plan.apply;
      excess = settled.plan.excess;
    }
    const r = await db().hotelReservation.updateMany({
      where: { id, status: 'booked' },
      data: { status: input.outcome, ...(invoice ? { invoiceId: invoice.id, invoiceNumber: invoice.number, invoiceIds: { push: invoice.id } } : {}), depositAppliedMinor: { increment: apply } },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
    await addHistory(id, input.outcome, req.auth!.userName, input.reason);
    if (invoice) await postCharges(id, [{ kind: 'cancellation', productId: type!.productId, name: lines[0]!.name, qtyMilli: 1000, unitPriceMinor: input.chargeMinor, amountMinor: input.chargeMinor }], req.auth!.userName);
    if (excess > 0 && input.excessDeposit !== 'keep') await refundDeposit(ctx, (await loadStay(id))!, excess, input.excessDeposit, `Advance refunded on ${input.outcome === 'no_show' ? 'no-show' : 'cancellation'}`, `cancel:${stay.id}`);
    await releaseStay(stay);
    return { invoice };
  });
  await audit(req, { action: `hotel.${input.outcome}`, entity: 'hotelReservation', entityId: id, summary: `${s.number} ${input.outcome === 'no_show' ? 'marked no-show' : 'cancelled'}: ${input.reason}${out.invoice ? ` · ${out.invoice.number}` : ''}` });
  res.json({ ...out, reservation: await loadStay(id) });
});

/** Night audit: posts tonight's room (and extra-bed) charge to every in-house folio, once per night. */
hotelRouter.post('/hotel/night-audit', requirePermission('hotel.folio.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid.optional(), night: day.optional() }), req.body);
  const night = input.night ?? businessDate();
  if (night > businessDate()) throw new AppError('VALIDATION_FAILED', 'Future nights cannot be posted');
  // one run record per branch per business date (jobs package: night-audit.ts)
  const scope = input.branchId ? { branchId: input.branchId } : branchScope(req);
  const branchIds = (await db().hotelReservation.findMany({ where: { ...scope, status: 'checked_in', checkIn: { lte: night }, checkOut: { gt: night } }, select: { branchId: true }, distinct: ['branchId'] })).map((x) => x.branchId);
  const { inHouse, posted } = await manualAudit(req, branchIds, night);
  // Room inventory as it stands tonight (every branch with rooms), so the occupancy report keeps using it after rooms change.
  await snapshotRooms((await db().hotelRoom.findMany({ where: { ...scope, archivedAt: null }, select: { branchId: true }, distinct: ['branchId'] })).map((x) => x.branchId), night);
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
    db().hotelRoom.findMany({ where: { ...scope, archivedAt: null }, orderBy: [{ floor: 'asc' }, { number: 'asc' }] }),
    db().hotelRoomType.findMany({ where: scope, select: { id: true, name: true, code: true } }),
    db().hotelReservation.findMany({ where: { ...scope, status: 'checked_in' }, select: { roomId: true, guestName: true, checkOut: true, adults: true, children: true } }),
    db().hotelReservation.findMany({ where: { ...scope, status: 'booked', checkIn: today, roomId: { not: null } }, select: { roomId: true, guestName: true } }),
    db().employee.findMany({ where: { status: 'active', ...staffScope(req) }, select: { id: true, name: true, designation: true, department: true, branchId: true }, orderBy: { name: 'asc' } }),
    db().hotelHousekeepingLog.findMany({ where: { ...scope, at: { gte: new Date(`${today}T00:00:00+05:30`) } }, orderBy: { at: 'desc' }, take: 60 }),
  ]);
  const tn = new Map(types.map((t) => [t.id, t]));
  const hkStaff = (e: { department: string | null; designation: string | null }) => /house|room|clean|laundry/i.test(`${e.department} ${e.designation}`);
  res.json({
    today,
    rooms: rooms.map((r) => {
      const stay = inHouse.find((s) => s.roomId === r.id);
      const arr = arriving.find((s) => s.roomId === r.id);
      return { ...roomOut(r), typeName: tn.get(r.roomTypeId)?.name, typeCode: tn.get(r.roomTypeId)?.code, guest: stay ? { name: stay.guestName, checkOut: stay.checkOut, departing: stay.checkOut <= today } : undefined, arrivalToday: arr ? arr.guestName : undefined };
    }),
    staff: staff.filter(hkStaff).concat(staff.filter((e) => !hkStaff(e))),
    log,
  });
});

const HK_FLOW: Record<string, string[]> = { vacant_dirty: ['vacant_clean', 'out_of_order'], vacant_clean: ['vacant_dirty', 'out_of_order'], out_of_order: ['vacant_dirty', 'vacant_clean'], occupied: [] };

hotelRouter.post('/hotel/rooms/:id/status', requirePermission('hotel.housekeeping.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const input = parse(z.object({ status: z.enum(['vacant_clean', 'vacant_dirty', 'out_of_order']), note: optStr(200) }), req.body);
  const r = await db().hotelRoom.findFirst({ where: { id, ...branchScope(req), archivedAt: null } });
  if (!r) throw notFound('Room');
  if (r.status === 'occupied') throw new AppError('INVALID_STATE', `Room ${r.number} is occupied; it changes on check-out`);
  if (!HK_FLOW[r.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `Room ${r.number} is already ${input.status.replace(/_/g, ' ')}`);
  const ctx = await ctxFrom(req);
  if ((input.status === 'out_of_order' || r.status === 'out_of_order') && !ctx.can('hotel.housekeeping.manage')) throw new AppError('FORBIDDEN', 'Taking rooms in or out of service needs the supervisor', { permission: 'hotel.housekeeping.manage' });
  if (input.status === 'out_of_order' && !input.note) throw new AppError('VALIDATION_FAILED', 'Say why the room is out of order', { fields: { note: 'Required' } });
  const out = await inTransaction(async () => {
    const done = await db().hotelRoom.updateMany({
      where: { id, status: r.status },
      data: {
        status: input.status, hkSince: new Date(), ...(input.status === 'out_of_order' ? { hkNote: input.note } : {}),
        ...(input.status === 'vacant_clean' ? { hkAssigneeId: null, hkAssigneeName: null, hkAssignedAt: null } : {}),
      },
    });
    if (done.count !== 1) throw new AppError('CONFLICT', 'The room changed; reload');
    await logRoom(r, { from: r.status, to: input.status, action: 'status', by: req.auth!.userName, note: input.note, assigneeName: r.hkAssigneeName ?? undefined });
    return db().hotelRoom.findUnique({ where: { id } });
  });
  await audit(req, { action: 'hotel.room.status', entity: 'room', entityId: id, summary: `Room ${r.number}: ${r.status.replace(/_/g, ' ')} → ${input.status.replace(/_/g, ' ')}${input.note ? ` (${input.note})` : ''}` });
  res.json(roomOut(out!));
});

hotelRouter.post('/hotel/rooms/:id/assign', requirePermission('hotel.housekeeping.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Room');
  const { employeeId, note } = parse(z.object({ employeeId: uuid.nullable(), note: optStr(200) }), req.body);
  const r = await db().hotelRoom.findFirst({ where: { id, ...branchScope(req), archivedAt: null } });
  if (!r) throw notFound('Room');
  const e = employeeId ? await db().employee.findFirst({ where: { id: employeeId, status: 'active', OR: [{ branchId: r.branchId }, { branchId: null }] }, select: { id: true, name: true } }) : null;
  if (employeeId && !e) throw new AppError('VALIDATION_FAILED', 'Choose a staff member of this hotel', { fields: { employeeId: 'Not at this branch' } });
  const out = await db().hotelRoom.update({
    where: { id },
    data: e ? { hkAssigneeId: e.id, hkAssigneeName: e.name, hkAssignedAt: new Date(), ...(note ? { hkNote: note } : {}) } : { hkAssigneeId: null, hkAssigneeName: null, hkAssignedAt: null },
  });
  await logRoom(r, { from: r.status, to: r.status, action: 'assign', by: req.auth!.userName, assigneeName: e?.name ?? 'Unassigned', note });
  res.json(roomOut(out));
});

// ================================================================= reports

/** `AND r."branchId" IN (…)` for a branchScope() fragment, on the reservations alias `r`. */
function branchSql(scope: Scope) {
  const b = scope.branchId;
  if (b === undefined) return Prisma.empty;
  const ids = typeof b === 'string' ? [b] : b.in;
  if (!ids.length) return Prisma.sql`AND false`;
  return Prisma.sql`AND r."branchId" IN (${Prisma.join(ids.map((x) => Prisma.sql`${x}::uuid`))})`;
}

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
  const scope = branchScope(req) as Scope;
  const org = currentTenant()!.organizationId;
  const types = await db().hotelRoomType.findMany({ where: { ...scope, archivedAt: null }, select: { id: true, name: true } });
  const [rooms, ooo, snaps, rawRows, held, perBranchRows] = await Promise.all([
    db().hotelRoom.count({ where: { ...scope, archivedAt: null } }),
    db().hotelRoom.count({ where: { ...scope, archivedAt: null, status: 'out_of_order' } }),
    db().hotelRoomInventoryNight.findMany({ where: { ...scope, night: { gte: from, lte: to } }, select: { branchId: true, night: true, rooms: true, outOfOrder: true } }),
    rawQuery<{ night: string; roomTypeId: string; sold: number; revenue: bigint }>(Prisma.sql`
      SELECT c.night, r."roomTypeId"::text AS "roomTypeId", count(*)::int AS sold, coalesce(sum(c."amountMinor"), 0)::bigint AS revenue
      FROM hotel_charges c
      JOIN hotel_reservations r ON r."organizationId" = c."organizationId" AND r.id = c."reservationId"
      WHERE c."organizationId" = ${org}::uuid AND r."organizationId" = ${org}::uuid
        AND r.status IN ('checked_in', 'checked_out') AND r."checkIn" <= ${to} AND r."checkOut" > ${from}
        AND c.kind = 'room' AND c."voidedAt" IS NULL AND c.night >= ${from} AND c.night <= ${to} ${branchSql(scope)}
      GROUP BY c.night, r."roomTypeId"`),
    db().hotelRoomTypeNight.groupBy({ by: ['night'], where: { roomTypeId: { in: types.map((t) => t.id) }, night: { gte: today, lte: to } }, _sum: { held: true } }),
    db().hotelRoom.groupBy({ by: ['branchId', 'status'], where: { ...scope, archivedAt: null }, _count: { _all: true } }),
  ]);
  const rows = rawRows.map((x) => ({ night: x.night, type: x.roomTypeId, sold: Number(x.sold), revenue: Number(x.revenue) }));
  // Per-branch room counts today, replaced night by night by what the night audit recorded.
  const perBranch = new Map<string, { n: number; ooo: number }>();
  for (const b of perBranchRows) {
    const c = perBranch.get(b.branchId) ?? { n: 0, ooo: 0 };
    c.n += b._count._all;
    if (b.status === 'out_of_order') c.ooo += b._count._all;
    perBranch.set(b.branchId, c);
  }
  const branchKeys = new Set([...perBranch.keys(), ...snaps.map((x) => x.branchId)]);
  const availableOn = (n: string) => [...branchKeys].reduce((a, b) => {
    const snap = snaps.find((x) => x.night === n && x.branchId === b);
    if (snap) return a + snap.rooms - (snap.outOfOrder ?? 0);
    const cur = perBranch.get(b);
    return a + (cur ? cur.n - (n >= today ? cur.ooo : 0) : 0);
  }, 0);
  const days = nights.map((n) => {
    const r = rows.filter((x) => x.night === n);
    const sold = r.reduce((a, x) => a + x.sold, 0);
    const revenue = r.reduce((a, x) => a + x.revenue, 0);
    const onBooks = n >= today ? Number(held.find((h) => h.night === n)?._sum.held ?? 0) : undefined;
    const avail = availableOn(n);
    return { night: n, available: avail, recorded: snaps.some((x) => x.night === n), sold, revenueMinor: revenue, occupancyRate: avail ? Math.round((sold * 10_000) / avail) : 0, adrMinor: sold ? Math.round(revenue / sold) : 0, onBooks };
  });
  const sold = days.reduce((a, d) => a + d.sold, 0);
  const revenue = days.reduce((a, d) => a + d.revenueMinor, 0);
  const available = days.reduce((a, d) => a + d.available, 0);
  const byType = types.map((t) => {
    const r = rows.filter((x) => x.type === t.id);
    const s = r.reduce((a, x) => a + x.sold, 0);
    const v = r.reduce((a, x) => a + x.revenue, 0);
    return { roomTypeId: t.id, name: t.name, sold: s, revenueMinor: v, adrMinor: s ? Math.round(v / s) : 0 };
  });
  res.json({ from, to, rooms, outOfOrder: ooo, totals: { available, sold, revenueMinor: revenue, occupancyRate: available ? Math.round((sold * 10_000) / available) : 0, adrMinor: sold ? Math.round(revenue / sold) : 0, revparMinor: available ? Math.round(revenue / available) : 0 }, days, byType });
});
