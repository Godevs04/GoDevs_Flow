/**
 * Hotel domain rules: business dates, room-night holds (the double-booking guard), deposits as real
 * customer receipts, night audit postings and settling a folio into one GST invoice.
 *
 * Services call db(): inside inTransaction it is the open transaction, so no session is passed around.
 */
import { db, inTransaction, isDuplicateKey, rawQuery, Prisma } from '../../db/client';
import type { PaymentMethod } from '../../generated/prisma/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { cashGivenBack, cashReceived } from '../sales/cash-drawer';
import { createSale, quoteSale, type SaleLineInput } from '../sales/sales.service';

const orgId = () => currentTenant()!.organizationId;

// ------------------------------------------------------------------ business dates

export const TZ = 'Asia/Kolkata';
/** Today's hotel business date in India (YYYY-MM-DD). */
export const businessDate = (d: Date = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ });
export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`));
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Nights from `from` (inclusive) to `to` (exclusive). */
export function nightsOf(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d < to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
export const fmtNight = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const maskId = (n?: string | null) => (n ? `•••• ${n.slice(-4)}` : undefined);

// ------------------------------------------------------------------ API shapes

/** Child rows of a reservation, in the order the folio shows them. */
export const stayInclude = {
  charges: { orderBy: [{ date: 'asc' }, { id: 'asc' }] },
  deposits: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
  refunds: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
  history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.HotelReservationInclude;

const fetchStay = (where: Prisma.HotelReservationWhereInput) => db().hotelReservation.findFirst({ where, include: stayInclude });
type StayRow = NonNullable<Awaited<ReturnType<typeof fetchStay>>>;
type ChargeRow = StayRow['charges'][number];

/** A folio charge as the API returns it: `ref: { kind, id, number }` for charges posted from another record. */
export function chargeOut(c: ChargeRow) {
  const { refKind, refId, refNumber, ...rest } = c;
  return { ...rest, ref: refKind ? { kind: refKind, id: refId, number: refNumber } : null };
}

/**
 * A reservation as the API returns it (the API shape): `guest` and `idProof` as
 * objects; charges, deposits, refunds and history (child tables) under their old property names.
 */
export function stayOut(r: StayRow) {
  const { guestName, guestPhone, idProofType, idProofNumber, charges, deposits, refunds, history, ...rest } = r;
  return {
    ...rest,
    guest: { name: guestName, phone: guestPhone },
    idProof: idProofType || idProofNumber ? { type: idProofType, number: idProofNumber } : null,
    charges: charges.map(chargeOut),
    deposits: deposits.map((d) => ({ key: d.key, receiptId: d.receiptId, number: d.number, amountMinor: d.amountMinor, method: d.method, reference: d.reference, at: d.at, by: d.by })),
    refunds: refunds.map((d) => ({ key: d.key, journalId: d.journalId, amountMinor: d.amountMinor, method: d.method, at: d.at, by: d.by, note: d.note })),
    history: history.map((h) => ({ status: h.status, at: h.at, by: h.by, note: h.note })),
  };
}
export type Stay = ReturnType<typeof stayOut>;

export async function loadStay(id: string) {
  const r = await fetchStay({ id });
  return r ? stayOut(r) : null;
}

/** A reservation within a where (tenant, branch scope), in the API shape. */
export async function findStayWhere(where: Prisma.HotelReservationWhereInput) {
  const r = await fetchStay(where);
  return r ? stayOut(r) : null;
}

/**
 * Locks the reservation row for the rest of the transaction and returns its status: every change to a
 * stay's folio or state takes this lock, so the night audit, check-out and charges never interleave.
 */
export async function lockStay(id: string) {
  const rows = await rawQuery<{ status: string }>(Prisma.sql`SELECT status::text AS status FROM hotel_reservations WHERE "organizationId" = ${orgId()}::uuid AND id = ${id}::uuid FOR UPDATE`);
  return rows[0]?.status ?? null;
}

/** A room as the API returns it: housekeeping state under `hk`. */
export function roomOut<T extends { hkAssigneeId?: string | null; hkAssigneeName?: string | null; hkAssignedAt?: Date | null; hkNote?: string | null; hkSince?: Date | null }>(r: T) {
  const { hkAssigneeId, hkAssigneeName, hkAssignedAt, hkNote, hkSince, ...rest } = r;
  return { ...rest, hk: { assigneeId: hkAssigneeId ?? null, assigneeName: hkAssigneeName ?? null, assignedAt: hkAssignedAt ?? null, note: hkNote ?? null, since: hkSince ?? null } };
}

// ------------------------------------------------------------------ holds

/** Sellable rooms of a type: rooms on the books that are not out of order. */
async function capacityOf(roomTypeId: string) {
  return db().hotelRoom.count({ where: { roomTypeId, archivedAt: null, status: { not: 'out_of_order' } } });
}

/**
 * Holds one room of the type for each night. Refuses when the type is sold out on any night. The
 * increment is a conditional UPDATE (`held < capacity`): PostgreSQL row-locks the night and re-checks
 * the condition after a concurrent booking commits, so two requests can never both take the last room.
 */
export async function holdType(roomTypeId: string, typeName: string, nights: string[]) {
  if (!nights.length) return;
  const cap = await capacityOf(roomTypeId);
  const sorted = [...nights].sort(); // one lock order for every booking: no deadlocks between them
  await db().hotelRoomTypeNight.createMany({ data: sorted.map((night) => ({ roomTypeId, night, held: 0 })), skipDuplicates: true });
  for (const night of sorted) {
    const r = await db().hotelRoomTypeNight.updateMany({ where: { roomTypeId, night, held: { lt: cap } }, data: { held: { increment: 1 } } });
    if (r.count !== 1) throw new AppError('CONFLICT', `No ${typeName} room is free on the night of ${fmtNight(night)}`, { night });
  }
}

export async function releaseType(roomTypeId: string, nights: string[]) {
  if (!nights.length) return;
  await db().hotelRoomTypeNight.updateMany({ where: { roomTypeId, night: { in: nights }, held: { gt: 0 } }, data: { held: { decrement: 1 } } });
}

/**
 * Holds a specific room for each night. The unique (room, night) key makes this safe under concurrency:
 * a concurrent insert of the same night waits for the other transaction and is then skipped, so the
 * count tells us someone else owns a night, whatever the timing.
 */
export async function holdRoom(stay: { id: string; branchId: string }, room: { id: string; number: string }, nights: string[]) {
  if (!nights.length) return;
  const clash = await db().hotelRoomNight.findFirst({ where: { roomId: room.id, night: { in: nights }, reservationId: { not: stay.id } }, select: { night: true }, orderBy: { night: 'asc' } });
  if (clash) throw new AppError('CONFLICT', `Room ${room.number} is already booked for the night of ${fmtNight(clash.night)}`, { night: clash.night });
  const r = await db().hotelRoomNight.createMany({ data: [...nights].sort().map((night) => ({ branchId: stay.branchId, roomId: room.id, night, reservationId: stay.id })), skipDuplicates: true });
  if (r.count !== nights.length) throw new AppError('CONFLICT', `Room ${room.number} was just booked by someone else for one of these nights`);
}

export async function releaseRoom(reservationId: string, fromNight?: string) {
  await db().hotelRoomNight.deleteMany({ where: { reservationId, ...(fromNight ? { night: { gte: fromNight } } : {}) } });
}

/** Releases every hold of a stay from `fromNight` on (all of them when omitted). */
export async function releaseStay(stay: Pick<Stay, 'id' | 'checkIn' | 'checkOut' | 'roomTypeId'>, fromNight?: string) {
  const nights = nightsOf(fromNight && fromNight > stay.checkIn ? fromNight : stay.checkIn, stay.checkOut);
  await releaseType(stay.roomTypeId, nights);
  await releaseRoom(stay.id, fromNight);
}

type RoomStatus = 'vacant_clean' | 'vacant_dirty' | 'occupied' | 'out_of_order';

export async function logRoom(room: { id: string; branchId: string; number: string }, e: { from?: RoomStatus | null; to?: RoomStatus; action: 'status' | 'assign' | 'checkout' | 'checkin'; by?: string; note?: string; assigneeName?: string }) {
  await db().hotelHousekeepingLog.create({ data: { branchId: room.branchId, roomId: room.id, roomNumber: room.number, from: e.from ?? null, to: e.to, action: e.action, by: e.by, note: e.note, assigneeName: e.assigneeName } });
}

// ------------------------------------------------------------------ GST slabs

export interface GstSlab { upToMinor: number | null; taxRate: number }

/**
 * Starting slab table for hotel accommodation, by the tariff charged per room per night (before GST).
 * These mirror the rates notified with effect from 22 September 2025 (tariff up to ₹7,500: 5% without
 * input tax credit; above ₹7,500: 18%). They are a convenience, not law built into the product: rates
 * and thresholds change by notification, so the hotel must check them with its tax adviser and edit the
 * table (Rooms → GST slabs). An empty table falls back to the GST rate set on each room type.
 */
export const DEFAULT_GST_SLABS: GstSlab[] = [
  { upToMinor: 750_000, taxRate: 500 },
  { upToMinor: null, taxRate: 1800 },
];

export async function hotelSettings() {
  const s = await db().hotelSettings.findFirst({ include: { gstSlabs: { orderBy: { lineNo: 'asc' } } } });
  const slabs: GstSlab[] = s ? s.gstSlabs.map((x) => ({ upToMinor: x.upToMinor ?? null, taxRate: x.taxRate })) : DEFAULT_GST_SLABS;
  return { gstSlabs: slabs, configured: Boolean(s), updatedBy: s?.updatedBy ?? undefined };
}

/** Replaces the slab table (creating the settings row on first save). */
export async function saveGstSlabs(slabs: GstSlab[], updatedBy?: string) {
  await inTransaction(async () => {
    const s = await db().hotelSettings.upsert({ where: { organizationId: orgId() }, create: { updatedBy }, update: { updatedBy } });
    await db().hotelGstSlab.deleteMany({ where: { settingsId: s.id } });
    if (slabs.length) await db().hotelGstSlab.createMany({ data: slabs.map((x, lineNo) => ({ settingsId: s.id, lineNo, upToMinor: x.upToMinor, taxRate: x.taxRate })) });
  });
}

/** GST rate for a night's tariff; undefined when the table is empty (room type rate applies). */
export function slabRate(slabs: GstSlab[], tariffMinor: number) {
  if (!slabs.length) return undefined;
  const sorted = [...slabs].sort((a, b) => (a.upToMinor ?? Infinity) - (b.upToMinor ?? Infinity));
  return (sorted.find((x) => x.upToMinor === null || tariffMinor <= x.upToMinor) ?? sorted.at(-1)!).taxRate;
}

// ------------------------------------------------------------------ room counts

/** Rooms on the books (and out of order) per room type, for the given filter. */
export async function roomCountsByType(where: Prisma.HotelRoomWhereInput) {
  const rows = await db().hotelRoom.groupBy({ by: ['roomTypeId', 'status'], where: { ...where, archivedAt: null }, _count: { _all: true } });
  const out = new Map<string, { n: number; ooo: number }>();
  for (const r of rows) {
    const c = out.get(r.roomTypeId) ?? { n: 0, ooo: 0 };
    c.n += r._count._all;
    if (r.status === 'out_of_order') c.ooo += r._count._all;
    out.set(r.roomTypeId, c);
  }
  return out;
}

// ------------------------------------------------------------------ room inventory snapshots

/** Records the rooms on the books (and out of order) for each branch on `night`; the night audit calls it. */
export async function snapshotRooms(branchIds: string[], night: string) {
  for (const branchId of branchIds) {
    const byType = [...(await roomCountsByType({ branchId })).entries()].map(([roomTypeId, c]) => ({ roomTypeId, rooms: c.n, outOfOrder: c.ooo }));
    const rooms = byType.reduce((a, r) => a + r.rooms, 0);
    const outOfOrder = byType.reduce((a, r) => a + r.outOfOrder, 0);
    const where = { organizationId_branchId_night: { organizationId: orgId(), branchId, night } };
    // Tonight's audit records the rooms as they are now; a late audit of a past night keeps what was recorded then.
    if (night < businessDate() && (await db().hotelRoomInventoryNight.findUnique({ where, select: { id: true } }))) continue;
    try {
      await inTransaction(async () => {
        const inv = await db().hotelRoomInventoryNight.upsert({ where, create: { branchId, night, rooms, outOfOrder }, update: { rooms, outOfOrder, at: new Date() } });
        await db().hotelRoomInventoryType.deleteMany({ where: { inventoryId: inv.id } });
        if (byType.length) await db().hotelRoomInventoryType.createMany({ data: byType.map((b) => ({ ...b, inventoryId: inv.id })) });
      });
    } catch (e) {
      if (!isDuplicateKey(e)) throw e; // a concurrent audit of the same night recorded it
    }
  }
}

// ------------------------------------------------------------------ deposits

export const DEPOSIT_METHODS = ['cash', 'upi', 'card', 'bank'] as const;

/**
 * An advance is a real customer receipt: money in (cash/bank) against the guest's receivable, so the
 * customer's ledger shows a credit until the stay is invoiced. Idempotent on `key`. Call inside a transaction.
 */
export async function collectDeposit(ctx: Ctx, stay: Stay, input: { amountMinor: number; method: string; reference?: string; key: string }) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!METHOD_ACCOUNT[input.method] || !(DEPOSIT_METHODS as readonly string[]).includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how the guest paid');
  if (stay.deposits.some((d) => d.key === input.key)) return null;
  if (!['booked', 'checked_in'].includes(stay.status)) throw new AppError('INVALID_STATE', 'Deposits are taken only on open reservations');
  const number = await nextNumber('RCT', { fyStartMonth: ctx.settings.fyStartMonth });
  const rc = await db().customerReceipt.create({
    data: {
      number, customerId: stay.customerId, amountMinor: input.amountMinor, method: input.method as PaymentMethod, reference: input.reference,
      note: `Advance for reservation ${stay.number}`, branchId: stay.branchId, createdBy: ctx.userId,
    },
  });
  await postJournal(ctx, {
    memo: `Advance ${number} for ${stay.number} (${stay.guest.name ?? 'guest'})`, source: { kind: 'customer_receipt', id: rc.id, number }, postingKey: `receipt:${rc.id}`, branchId: stay.branchId,
    lines: [{ account: METHOD_ACCOUNT[input.method]!, debit: input.amountMinor }, { account: '1100', credit: input.amountMinor, party: { type: 'customer', id: stay.customerId } }],
  });
  const r = await db().hotelReservation.updateMany({ where: { id: stay.id, status: { in: ['booked', 'checked_in'] } }, data: { depositMinor: { increment: input.amountMinor } } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
  try {
    await db().hotelDeposit.create({ data: { reservationId: stay.id, key: input.key, receiptId: rc.id, number, amountMinor: input.amountMinor, method: input.method, reference: input.reference, by: ctx.userName } });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'This advance was just recorded; reload');
    throw e;
  }
  await cashReceived(ctx, stay.branchId, input.method, { source: 'hotel_deposit', amountMinor: input.amountMinor, reason: `Deposit ${number} for ${stay.number} (${stay.guest.name ?? 'guest'})`, ref: stay, customerId: stay.customerId, receiptId: rc.id });
  return rc;
}

export const depositLeft = (s: { depositMinor?: number | null; depositAppliedMinor?: number | null; refundedMinor?: number | null }) => (s.depositMinor ?? 0) - (s.depositAppliedMinor ?? 0) - (s.refundedMinor ?? 0);

/** Pays unapplied advance back to the guest (or nothing, when kept on account). Call inside a transaction. */
export async function refundDeposit(ctx: Ctx, stay: Stay, amountMinor: number, method: string, note: string, key: string) {
  if (amountMinor <= 0) return null;
  if (!ctx.can('hotel.folio.refund')) throw new AppError('FORBIDDEN', 'You cannot refund advances', { permission: 'hotel.folio.refund' });
  if (!METHOD_ACCOUNT[method] || !(DEPOSIT_METHODS as readonly string[]).includes(method)) throw new AppError('VALIDATION_FAILED', 'Choose how the advance is refunded');
  const je = await postJournal(ctx, {
    memo: `Advance refund for ${stay.number} (${stay.guest.name ?? 'guest'})`, source: { kind: 'hotel_advance_refund', id: stay.id, number: stay.number }, postingKey: `hotel-refund:${stay.id}:${key}`, branchId: stay.branchId,
    lines: [{ account: '1100', debit: amountMinor, party: { type: 'customer', id: stay.customerId } }, { account: METHOD_ACCOUNT[method]!, credit: amountMinor }],
  });
  const r = await db().hotelReservation.updateMany({ where: { id: stay.id, refundedMinor: stay.refundedMinor ?? 0 }, data: { refundedMinor: { increment: amountMinor } } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
  await db().hotelRefund.create({ data: { reservationId: stay.id, key, journalId: je?.id ?? null, amountMinor, method, by: ctx.userName, note } });
  await cashGivenBack(ctx, stay.branchId, method, { source: 'deposit_refund', amountMinor, reason: `Deposit refunded for ${stay.number} (${stay.guest.name ?? 'guest'})`, ref: stay, customerId: stay.customerId });
  return je;
}

// ------------------------------------------------------------------ night audit

export interface ChargeDoc {
  id?: string; kind: 'room' | 'extra_bed' | 'laundry' | 'minibar' | 'fnb' | 'other' | 'cancellation'; night?: string | null; productId: string; name: string; qtyMilli: number; unitPriceMinor: number; amountMinor: number;
  voidedAt?: Date | null; ref?: { kind?: string | null; id?: string | null; number?: string | null } | null; note?: string | null;
}

/** Room (and extra-bed) charges for the given nights, built from the stay's agreed tariff. */
export async function nightCharges(stay: Stay, nights: string[]) {
  const type = await db().hotelRoomType.findUnique({ where: { id: stay.roomTypeId }, select: { productId: true, name: true } });
  if (!type) throw notFound('Room type');
  const posted = new Set(stay.charges.filter((c) => c.kind === 'room').map((c) => c.night));
  const out: Omit<ChargeDoc, 'id'>[] = [];
  for (const night of nights) {
    if (posted.has(night)) continue;
    out.push({ kind: 'room', night, productId: type.productId, name: `Room ${stay.roomNumber ?? ''} · ${type.name} — ${fmtNight(night)}`, qtyMilli: 1000, unitPriceMinor: stay.rateMinor, amountMinor: stay.rateMinor });
    if ((stay.extraBeds ?? 0) > 0 && (stay.extraBedRateMinor ?? 0) > 0) {
      const q = stay.extraBeds * 1000;
      out.push({ kind: 'extra_bed', night, productId: type.productId, name: `Extra bed — ${fmtNight(night)}`, qtyMilli: q, unitPriceMinor: stay.extraBedRateMinor, amountMinor: Math.round((stay.extraBedRateMinor * q) / 1000) });
    }
  }
  return out;
}

/** Charge rows to insert for a reservation. */
export const chargeRows = (reservationId: string, charges: Omit<ChargeDoc, 'id'>[], postedBy?: string) =>
  charges.map((c) => ({
    reservationId, kind: c.kind, night: c.night ?? null, productId: c.productId, name: c.name, qtyMilli: c.qtyMilli, unitPriceMinor: c.unitPriceMinor, amountMinor: c.amountMinor,
    note: c.note ?? null, refKind: c.ref?.kind ?? null, refId: c.ref?.id ?? null, refNumber: c.ref?.number ?? null, postedBy, date: new Date(),
  }));

/** Posts charges to the folio. Call inside a transaction holding lockStay, with charges built from the locked stay. */
export async function postCharges(reservationId: string, charges: Omit<ChargeDoc, 'id'>[], by?: string) {
  if (!charges.length) return 0;
  // The partial unique index on (stay, night) for room charges backs this up: a room night is never posted twice.
  await db().hotelCharge.createMany({ data: chargeRows(reservationId, charges, by) });
  return charges.filter((c) => c.kind === 'room').length;
}

/** Posts the room night `night` to the folio once; returns false if already posted or not in house. */
export async function postNight(stayId: string, night: string, by?: string) {
  return inTransaction(async () => {
    if ((await lockStay(stayId)) !== 'checked_in') return false;
    const stay = (await loadStay(stayId))!;
    if (night < stay.checkIn || night >= stay.checkOut) return false;
    return (await postCharges(stay.id, await nightCharges(stay, [night]), by ?? 'Night audit')) > 0;
  });
}

// ------------------------------------------------------------------ settlement

const active = (c: ChargeDoc) => !c.voidedAt;

/**
 * Folio charges grouped into invoice lines: room nights of the same rate (and GST rate) become one line.
 * With a GST slab table, each night's room and extra-bed charges carry the rate of that night's tariff.
 */
export function invoiceLines(stay: { roomNumber?: string | null; roomTypeName?: string | null }, charges: ChargeDoc[], slabs: GstSlab[] = []): SaleLineInput[] {
  const lines: SaleLineInput[] = [];
  const grouped = new Map<string, { c: ChargeDoc; qty: number; nights: string[]; taxRate?: number }>();
  const tariff = new Map<string, number>();
  for (const c of charges.filter(active)) if ((c.kind === 'room' || c.kind === 'extra_bed') && c.night) tariff.set(c.night, (tariff.get(c.night) ?? 0) + c.amountMinor);
  for (const c of charges.filter(active)) {
    if (c.kind === 'room' || c.kind === 'extra_bed') {
      const taxRate = slabRate(slabs, c.night ? tariff.get(c.night) ?? c.unitPriceMinor : c.unitPriceMinor);
      const k = `${c.kind}:${c.productId}:${c.unitPriceMinor}:${taxRate ?? ''}`;
      const g = grouped.get(k) ?? { c, qty: 0, nights: [], taxRate };
      g.qty += c.qtyMilli;
      if (c.night) g.nights.push(c.night);
      grouped.set(k, g);
    } else {
      lines.push({ productId: c.productId, qtyMilli: c.qtyMilli, unitPriceMinor: c.unitPriceMinor, name: c.name, note: c.note ?? undefined });
    }
  }
  const rooms = [...grouped.values()].map(({ c, qty, nights, taxRate }) => {
    const sorted = nights.sort();
    const span = sorted.length ? (sorted.length === 1 ? fmtNight(sorted[0]!) : `${fmtNight(sorted[0]!)} – ${fmtNight(sorted.at(-1)!)}`) : '';
    const n = sorted.length;
    const name = c.kind === 'room'
      ? `Room ${stay.roomNumber ?? ''} · ${stay.roomTypeName ?? 'Room'} — ${n} night${n === 1 ? '' : 's'}${span ? ` (${span})` : ''}`
      : `Extra bed — ${n} night${n === 1 ? '' : 's'}${span ? ` (${span})` : ''}`;
    return { productId: c.productId, qtyMilli: qty, unitPriceMinor: c.unitPriceMinor, name, ...(taxRate !== undefined ? { taxRate } : {}) };
  });
  return [...rooms, ...lines];
}

export interface SettleInput {
  lines: SaleLineInput[];
  payments: { method: string; amountMinor: number; reference?: string }[];
  billDiscountMinor?: number;
  idempotencyKey?: string;
  notes: string;
}

/** Splits what the guest hands over between the bill and change, once the advance is taken off. */
export function planSettlement(totalMinor: number, available: number, payments: SettleInput['payments']) {
  const apply = Math.max(0, Math.min(available, totalMinor));
  const due = totalMinor - apply;
  const list = payments.filter((p) => p.amountMinor > 0).map((p) => ({ ...p }));
  const paying = list.reduce((a, p) => a + p.amountMinor, 0);
  let change = 0;
  if (paying > due) {
    const over = paying - due;
    const cash = list.find((p) => p.method === 'cash');
    if (!cash || cash.amountMinor < over) throw new AppError('VALIDATION_FAILED', 'Payments are more than the amount due after the advance');
    cash.amountMinor -= over;
    change = over;
  }
  const paid = Math.min(paying, due);
  return { apply, due, payments: list.filter((p) => p.amountMinor > 0), change, short: due - paid, excess: available - apply };
}

/** An invoice as the hotel routes return it: header with lines, tax summary and payments. */
export function loadInvoice(id: string) {
  return db().salesInvoice.findUnique({
    where: { id },
    include: { lines: { orderBy: { lineNo: 'asc' } }, taxSummary: true, payments: true },
  });
}
export type InvoiceOut = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>;

/**
 * Invoices folio lines through createSale (GST, ledger, stock for minibar items, idempotency), then
 * adjusts the guest's advance against the invoice exactly like a CRM receipt allocation would.
 * Call inside a transaction.
 */
export async function settleFolio(ctx: Ctx, stay: Stay, input: SettleInput) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'There is nothing to bill on this folio');
  const base = { branchId: stay.branchId, customerId: stay.customerId, lines: input.lines, billDiscountMinor: input.billDiscountMinor, intraState: true };
  // Folio lines carry the GST slab rate for each night's tariff (server-computed), so the quote honours it.
  const quote = await quoteSale(ctx, base, { trustedRates: true });
  const plan = planSettlement(quote.totalMinor, depositLeft(stay), input.payments);
  // A bill fully covered by advance + payments is not a credit sale, whatever the guest's credit limit.
  const saleCtx: Ctx = plan.short === 0 ? { ...ctx, can: (p) => p === 'wholesale.credit.approve' || ctx.can(p) } : ctx;
  const sale = await createSale(saleCtx, {
    ...base, payments: plan.payments, tenderedMinor: input.payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amountMinor, 0) || undefined,
    notes: plan.apply ? `${input.notes} · Advance adjusted ₹${(plan.apply / 100).toFixed(2)}` : input.notes,
    idempotencyKey: input.idempotencyKey, source: { kind: 'hotel_stay', id: stay.id, number: stay.number }, trustedPrices: true,
  });
  if (plan.apply > 0) {
    const balance = sale.balanceMinor ?? 0;
    const after = balance - plan.apply;
    if (after < 0) throw new AppError('INVALID_STATE', 'The advance is larger than the invoice balance');
    const r = await db().salesInvoice.updateMany({ where: { id: sale.id, balanceMinor: balance }, data: { balanceMinor: { decrement: plan.apply }, paidMinor: { increment: plan.apply }, status: after === 0 ? 'paid' : 'partial' } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The invoice changed; reload');
    // Allocate the advance receipts (oldest first) to the invoice, as CRM receipts do.
    let left = plan.apply;
    let alreadyUsed = stay.depositAppliedMinor ?? 0;
    for (const d of stay.deposits) {
      const amt = d.amountMinor ?? 0;
      const usedHere = Math.min(alreadyUsed, amt);
      alreadyUsed -= usedHere;
      const free = amt - usedHere;
      if (free <= 0 || left <= 0) continue;
      const take = Math.min(free, left);
      await db().customerReceiptAllocation.create({ data: { receiptId: d.receiptId, invoiceId: sale.id, number: sale.number, amountMinor: take } });
      left -= take;
    }
  }
  const inv = (await loadInvoice(sale.id))!;
  return { invoice: inv, plan };
}

/**
 * On check-out: restaurant orders posted to the room now point at the invoice that billed them.
 * Uses the restaurant pack's tables (RestaurantOrder with its RestaurantOrderItem child rows).
 */
export async function linkRestaurantOrders(stay: Stay, invoice: { id: string; number: string }) {
  const ids = [...new Set(stay.charges.filter((c) => !c.voidedAt && c.ref?.kind === 'restaurant_order' && c.ref.id).map((c) => c.ref!.id!))];
  for (const id of ids) {
    await db().restaurantOrder.updateMany({ where: { id }, data: { invoiceId: invoice.id, invoiceNumber: invoice.number } });
    await db().restaurantOrderItem.updateMany({ where: { orderId: id, status: { not: 'cancelled' } }, data: { billedInvoiceId: invoice.id } });
  }
}
