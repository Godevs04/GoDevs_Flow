/**
 * Hotel domain rules: business dates, room-night holds (the double-booking guard), deposits as real
 * customer receipts, night audit postings and settling a folio into one GST invoice.
 */
import type { ClientSession } from 'mongoose';
import { type Types } from 'mongoose';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { isDuplicateKey } from '../../lib/http';
import { nextNumber } from '../../lib/sequence';
import { CustomerReceipt, SalesInvoice } from '../../models/business';
import { HotelReservation, HotelSettings, HousekeepingLog, Room, RoomInventoryNight, RoomNight, RoomType, RoomTypeNight } from '../../models/hotel';
import { RestaurantOrder } from '../../models/industry';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { createSale, quoteSale, type SaleLineInput } from '../sales/sales.service';

export type Stay = NonNullable<Awaited<ReturnType<typeof loadStay>>>;
const loadStay = (id: Types.ObjectId, session?: ClientSession) => HotelReservation.findById(id, null, { session }).lean();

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

// ------------------------------------------------------------------ holds

/** Sellable rooms of a type: rooms on the books that are not out of order. */
async function capacityOf(roomTypeId: Types.ObjectId, session?: ClientSession) {
  return Room.countDocuments({ roomTypeId, archivedAt: null, status: { $ne: 'out_of_order' } }).session(session ?? null);
}

/** Holds one room of the type for each night. Refuses when the type is sold out on any night. */
export async function holdType(session: ClientSession, roomTypeId: Types.ObjectId, typeName: string, nights: string[]) {
  if (!nights.length) return;
  const cap = await capacityOf(roomTypeId, session);
  for (const night of nights) {
    await RoomTypeNight.updateOne({ roomTypeId, night }, { $setOnInsert: { held: 0 } }, { upsert: true, session });
    const r = await RoomTypeNight.updateOne({ roomTypeId, night, held: { $lt: cap } }, { $inc: { held: 1 } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', `No ${typeName} room is free on the night of ${fmtNight(night)}`, { night });
  }
}

export async function releaseType(session: ClientSession, roomTypeId: Types.ObjectId, nights: string[]) {
  for (const night of nights) await RoomTypeNight.updateOne({ roomTypeId, night, held: { $gt: 0 } }, { $inc: { held: -1 } }, { session });
}

/**
 * Holds a specific room for each night. The unique (room, night) index makes this safe under
 * concurrency: two requests can never both own a night, whatever the timing.
 */
export async function holdRoom(session: ClientSession, stay: { _id: Types.ObjectId; branchId: Types.ObjectId }, room: { _id: Types.ObjectId; number: string }, nights: string[]) {
  if (!nights.length) return;
  const clash = await RoomNight.findOne({ roomId: room._id, night: { $in: nights }, reservationId: { $ne: stay._id } }, { night: 1 }, { session }).lean();
  if (clash) throw new AppError('CONFLICT', `Room ${room.number} is already booked for the night of ${fmtNight(clash.night)}`, { night: clash.night });
  try {
    await RoomNight.insertMany(nights.map((night) => ({ branchId: stay.branchId, roomId: room._id, night, reservationId: stay._id })), { session, ordered: true });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Room ${room.number} was just booked by someone else for one of these nights`);
    throw e;
  }
}

export async function releaseRoom(session: ClientSession, reservationId: Types.ObjectId, fromNight?: string) {
  await RoomNight.deleteMany({ reservationId, ...(fromNight ? { night: { $gte: fromNight } } : {}) }, { session });
}

/** Releases every hold of a stay from `fromNight` on (all of them when omitted). */
export async function releaseStay(session: ClientSession, stay: Stay, fromNight?: string) {
  const nights = nightsOf(fromNight && fromNight > stay.checkIn ? fromNight : stay.checkIn, stay.checkOut);
  await releaseType(session, stay.roomTypeId as Types.ObjectId, nights);
  await releaseRoom(session, stay._id, fromNight);
}

export async function logRoom(session: ClientSession | undefined, room: { _id: Types.ObjectId; branchId: Types.ObjectId; number: string }, e: { from?: string | null; to?: string; action: 'status' | 'assign' | 'checkout' | 'checkin'; by?: string; note?: string; assigneeName?: string }) {
  await HousekeepingLog.create([{ branchId: room.branchId, roomId: room._id, roomNumber: room.number, from: e.from ?? undefined, to: e.to, action: e.action, by: e.by, note: e.note, assigneeName: e.assigneeName }], { session });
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

export async function hotelSettings(session?: ClientSession) {
  const s = await HotelSettings.findOne({}, null, { session }).lean();
  const slabs: GstSlab[] = s?.gstSlabs ? s.gstSlabs.map((x) => ({ upToMinor: x.upToMinor ?? null, taxRate: x.taxRate })) : DEFAULT_GST_SLABS;
  return { gstSlabs: slabs, configured: Boolean(s?.gstSlabs), updatedBy: s?.updatedBy ?? undefined };
}

/** GST rate for a night's tariff; undefined when the table is empty (room type rate applies). */
export function slabRate(slabs: GstSlab[], tariffMinor: number) {
  if (!slabs.length) return undefined;
  const sorted = [...slabs].sort((a, b) => (a.upToMinor ?? Infinity) - (b.upToMinor ?? Infinity));
  return (sorted.find((x) => x.upToMinor === null || tariffMinor <= x.upToMinor) ?? sorted.at(-1)!).taxRate;
}

// ------------------------------------------------------------------ room inventory snapshots

/** Records the rooms on the books (and out of order) for each branch on `night`; the night audit calls it. */
export async function snapshotRooms(branchIds: Types.ObjectId[], night: string) {
  for (const branchId of branchIds) {
    const rows = await Room.aggregate<{ _id: Types.ObjectId; n: number; ooo: number }>([
      { $match: { branchId, archivedAt: null } },
      { $group: { _id: '$roomTypeId', n: { $sum: 1 }, ooo: { $sum: { $cond: [{ $eq: ['$status', 'out_of_order'] }, 1, 0] } } } },
    ]);
    const rooms = rows.reduce((a, r) => a + r.n, 0);
    const outOfOrder = rows.reduce((a, r) => a + r.ooo, 0);
    const snap = { rooms, outOfOrder, byType: rows.map((r) => ({ roomTypeId: r._id, rooms: r.n, outOfOrder: r.ooo })), at: new Date() };
    // Tonight's audit records the rooms as they are now; a late audit of a past night keeps what was recorded then.
    await RoomInventoryNight.updateOne({ branchId, night }, night >= businessDate() ? { $set: snap } : { $setOnInsert: snap }, { upsert: true });
  }
}

// ------------------------------------------------------------------ deposits

export const DEPOSIT_METHODS = ['cash', 'upi', 'card', 'bank'] as const;

/**
 * An advance is a real customer receipt: money in (cash/bank) against the guest's receivable, so the
 * customer's ledger shows a credit until the stay is invoiced. Idempotent on `key`.
 */
export async function collectDeposit(ctx: Ctx, stay: Stay, input: { amountMinor: number; method: string; reference?: string; key: string }) {
  const { session } = ctx;
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!METHOD_ACCOUNT[input.method] || !(DEPOSIT_METHODS as readonly string[]).includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how the guest paid');
  if (stay.deposits.some((d) => d.key === input.key)) return null;
  if (!['booked', 'checked_in'].includes(stay.status)) throw new AppError('INVALID_STATE', 'Deposits are taken only on open reservations');
  const number = await nextNumber(session, 'RCT', { fyStartMonth: ctx.settings.fyStartMonth });
  const [rc] = await CustomerReceipt.create([{
    number, customerId: stay.customerId, amountMinor: input.amountMinor, method: input.method, reference: input.reference,
    note: `Advance for reservation ${stay.number}`, allocations: [], branchId: stay.branchId, createdBy: ctx.userId,
  }], { session });
  await postJournal(ctx, {
    memo: `Advance ${number} for ${stay.number} (${stay.guest?.name ?? 'guest'})`, source: { kind: 'customer_receipt', id: rc!._id, number }, postingKey: `receipt:${rc!._id}`, branchId: stay.branchId as Types.ObjectId,
    lines: [{ account: METHOD_ACCOUNT[input.method]!, debit: input.amountMinor }, { account: '1100', credit: input.amountMinor, party: { type: 'customer', id: stay.customerId as Types.ObjectId } }],
  });
  const r = await HotelReservation.updateOne(
    { _id: stay._id, status: { $in: ['booked', 'checked_in'] }, 'deposits.key': { $ne: input.key } },
    { $push: { deposits: { key: input.key, receiptId: rc!._id, number, amountMinor: input.amountMinor, method: input.method, reference: input.reference, at: new Date(), by: ctx.userName } }, $inc: { depositMinor: input.amountMinor } },
    { session },
  );
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
  return rc!;
}

export const depositLeft = (s: { depositMinor?: number | null; depositAppliedMinor?: number | null; refundedMinor?: number | null }) => (s.depositMinor ?? 0) - (s.depositAppliedMinor ?? 0) - (s.refundedMinor ?? 0);

/** Pays unapplied advance back to the guest (or nothing, when kept on account). */
export async function refundDeposit(ctx: Ctx, stay: Stay, amountMinor: number, method: string, note: string, key: string) {
  if (amountMinor <= 0) return null;
  if (!ctx.can('hotel.folio.refund')) throw new AppError('FORBIDDEN', 'You cannot refund advances', { permission: 'hotel.folio.refund' });
  if (!METHOD_ACCOUNT[method] || !(DEPOSIT_METHODS as readonly string[]).includes(method)) throw new AppError('VALIDATION_FAILED', 'Choose how the advance is refunded');
  const je = await postJournal(ctx, {
    memo: `Advance refund for ${stay.number} (${stay.guest?.name ?? 'guest'})`, source: { kind: 'hotel_advance_refund', id: stay._id, number: stay.number }, postingKey: `hotel-refund:${stay._id}:${key}`, branchId: stay.branchId as Types.ObjectId,
    lines: [{ account: '1100', debit: amountMinor, party: { type: 'customer', id: stay.customerId as Types.ObjectId } }, { account: METHOD_ACCOUNT[method]!, credit: amountMinor }],
  });
  const r = await HotelReservation.updateOne({ _id: stay._id, refundedMinor: stay.refundedMinor ?? 0 }, { $push: { refunds: { key, journalId: je?._id, amountMinor, method, at: new Date(), by: ctx.userName, note } }, $inc: { refundedMinor: amountMinor } }, { session: ctx.session });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This reservation changed; reload');
  return je;
}

// ------------------------------------------------------------------ night audit

export interface ChargeDoc { _id?: Types.ObjectId; kind: string; night?: string | null; productId: Types.ObjectId; name: string; qtyMilli: number; unitPriceMinor: number; amountMinor: number; voidedAt?: Date | null; ref?: { kind?: string | null; id?: Types.ObjectId | null; number?: string | null } | null; note?: string | null }

/** Room (and extra-bed) charges for the given nights, built from the stay's agreed tariff. */
export async function nightCharges(stay: Stay, nights: string[], session?: ClientSession) {
  const type = await RoomType.findById(stay.roomTypeId, { productId: 1, name: 1 }, { session }).lean();
  if (!type) throw notFound('Room type');
  const posted = new Set(stay.charges.filter((c) => c.kind === 'room').map((c) => c.night));
  const out: Omit<ChargeDoc, '_id'>[] = [];
  for (const night of nights) {
    if (posted.has(night)) continue;
    out.push({ kind: 'room', night, productId: type.productId as Types.ObjectId, name: `Room ${stay.roomNumber ?? ''} · ${type.name} — ${fmtNight(night)}`, qtyMilli: 1000, unitPriceMinor: stay.rateMinor, amountMinor: stay.rateMinor });
    if ((stay.extraBeds ?? 0) > 0 && (stay.extraBedRateMinor ?? 0) > 0) {
      const q = stay.extraBeds! * 1000;
      out.push({ kind: 'extra_bed', night, productId: type.productId as Types.ObjectId, name: `Extra bed — ${fmtNight(night)}`, qtyMilli: q, unitPriceMinor: stay.extraBedRateMinor!, amountMinor: Math.round((stay.extraBedRateMinor! * q) / 1000) });
    }
  }
  return out;
}

/** Posts the room night `night` to the folio once; returns false if already posted or not in house. */
export async function postNight(session: ClientSession | undefined, stay: Stay, night: string, by?: string) {
  if (stay.status !== 'checked_in' || night < stay.checkIn || night >= stay.checkOut) return false;
  const charges = await nightCharges(stay, [night], session);
  if (!charges.length) return false;
  const r = await HotelReservation.updateOne(
    { _id: stay._id, status: 'checked_in', charges: { $not: { $elemMatch: { kind: 'room', night } } } },
    { $push: { charges: { $each: charges.map((c) => ({ ...c, postedBy: by ?? 'Night audit', date: new Date() })) } } },
    { session },
  );
  return r.modifiedCount === 1;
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
      lines.push({ productId: String(c.productId), qtyMilli: c.qtyMilli, unitPriceMinor: c.unitPriceMinor, name: c.name, note: c.note ?? undefined });
    }
  }
  const rooms = [...grouped.values()].map(({ c, qty, nights, taxRate }) => {
    const sorted = nights.sort();
    const span = sorted.length ? (sorted.length === 1 ? fmtNight(sorted[0]!) : `${fmtNight(sorted[0]!)} – ${fmtNight(sorted.at(-1)!)}`) : '';
    const n = sorted.length;
    const name = c.kind === 'room'
      ? `Room ${stay.roomNumber ?? ''} · ${stay.roomTypeName ?? 'Room'} — ${n} night${n === 1 ? '' : 's'}${span ? ` (${span})` : ''}`
      : `Extra bed — ${n} night${n === 1 ? '' : 's'}${span ? ` (${span})` : ''}`;
    return { productId: String(c.productId), qtyMilli: qty, unitPriceMinor: c.unitPriceMinor, name, ...(taxRate !== undefined ? { taxRate } : {}) };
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

/**
 * Invoices folio lines through createSale (GST, ledger, stock for minibar items, idempotency), then
 * adjusts the guest's advance against the invoice exactly like a CRM receipt allocation would.
 */
export async function settleFolio(ctx: Ctx, stay: Stay, input: SettleInput) {
  const { session } = ctx;
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'There is nothing to bill on this folio');
  const base = { branchId: String(stay.branchId), customerId: String(stay.customerId), lines: input.lines, billDiscountMinor: input.billDiscountMinor, intraState: true };
  // Folio lines carry the GST slab rate for each night's tariff (server-computed), so the quote honours it.
  const quote = await quoteSale(ctx, base, { trustedRates: true });
  const plan = planSettlement(quote.totalMinor, depositLeft(stay), input.payments);
  // A bill fully covered by advance + payments is not a credit sale, whatever the guest's credit limit.
  const saleCtx: Ctx = plan.short === 0 ? { ...ctx, can: (p) => p === 'wholesale.credit.approve' || ctx.can(p) } : ctx;
  const sale = await createSale(saleCtx, {
    ...base, payments: plan.payments, tenderedMinor: input.payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amountMinor, 0) || undefined,
    notes: plan.apply ? `${input.notes} · Advance adjusted ₹${(plan.apply / 100).toFixed(2)}` : input.notes,
    idempotencyKey: input.idempotencyKey, source: { kind: 'hotel_stay', id: stay._id, number: stay.number }, trustedPrices: true,
  });
  if (plan.apply > 0) {
    const after = (sale.balanceMinor ?? 0) - plan.apply;
    if (after < 0) throw new AppError('INVALID_STATE', 'The advance is larger than the invoice balance');
    const r = await SalesInvoice.updateOne({ _id: sale._id, balanceMinor: sale.balanceMinor }, { $inc: { balanceMinor: -plan.apply, paidMinor: plan.apply }, $set: { status: after === 0 ? 'paid' : 'partial' } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The invoice changed; reload');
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
      await CustomerReceipt.updateOne({ _id: d.receiptId }, { $push: { allocations: { invoiceId: sale._id, number: sale.number, amountMinor: take } } }, { session });
      left -= take;
    }
  }
  const inv = (await SalesInvoice.findById(sale._id, null, { session }).lean())!;
  return { invoice: inv, plan };
}

/** On check-out: restaurant orders posted to the room now point at the invoice that billed them. */
export async function linkRestaurantOrders(session: ClientSession, stay: Stay, invoice: { _id: Types.ObjectId; number: string }) {
  const ids = [...new Set(stay.charges.filter((c) => !c.voidedAt && c.ref?.kind === 'restaurant_order' && c.ref.id).map((c) => String(c.ref!.id)))];
  for (const id of ids) {
    await RestaurantOrder.updateOne({ _id: id }, { $set: { invoiceId: invoice._id, invoiceNumber: invoice.number, 'items.$[i].billedInvoiceId': invoice._id } }, { arrayFilters: [{ 'i.status': { $ne: 'cancelled' } }], session });
  }
}

export { loadStay };
