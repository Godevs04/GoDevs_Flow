/**
 * Stock reservations shared by every pack that holds stock before it is invoiced (online orders once
 * confirmed, parts issued to an open workshop job).
 *
 *  - `ReservedStock` keeps the running total per item and stock location; `StockReservation` keeps
 *    one row per hold so it can be consumed or released exactly once.
 *  - Reserving refuses when on hand would drop below the reserved total.
 *  - Every guarded stock decrement (sales, transfers out, production issues, purchase returns) checks
 *    the reserved total in `moveStock`, so the counter, POS or any other sale cannot sell held units.
 *  - The holder consumes its reservation in the same transaction as the invoice that deducts the
 *    stock (the reservation ends first, then the sale moves the stock), or releases it on cancel.
 */
import type { Types } from 'mongoose';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { Product, StockBalance } from '../../models/business';
import { ReservedStock, StockReservation } from '../../models/ecommerce';

export type HolderKind = 'online_order' | 'job_card';

const fmtQty = (milli: number) => (milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3));

/** On hand, reserved and free (milli-units) per item at one stock location. */
export async function freeStock(ctx: Pick<Ctx, 'session'>, warehouseId: Types.ObjectId, productIds: Types.ObjectId[]) {
  const [onHand, reserved] = await Promise.all([
    StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { warehouseId, productId: { $in: productIds } } }, { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]).session(ctx.session ?? null),
    ReservedStock.find({ warehouseId, productId: { $in: productIds } }, { productId: 1, qtyMilli: 1 }, { session: ctx.session }).lean(),
  ]);
  const out = new Map<string, { onHand: number; reserved: number; free: number }>();
  for (const id of productIds) out.set(String(id), { onHand: 0, reserved: 0, free: 0 });
  for (const r of onHand) out.get(String(r._id))!.onHand = r.q;
  for (const r of reserved) {
    const e = out.get(String(r.productId));
    if (e) e.reserved = r.qtyMilli ?? 0;
  }
  for (const v of out.values()) v.free = v.onHand - v.reserved;
  return out;
}

/** Reserved quantity per item at one stock location (items with nothing reserved are absent). */
export async function reservedAt(ctx: Pick<Ctx, 'session'>, warehouseIds: Types.ObjectId[], productIds?: Types.ObjectId[]) {
  const rows = await ReservedStock.find({ warehouseId: { $in: warehouseIds }, qtyMilli: { $gt: 0 }, ...(productIds ? { productId: { $in: productIds } } : {}) }, { productId: 1, warehouseId: 1, qtyMilli: 1 }, { session: ctx.session }).lean();
  return rows;
}

/**
 * Holds `qtyMilli` of an item for a holder. Fails (and the caller's transaction aborts) when the
 * location does not have that much free stock. Items that are services or not stocked are ignored.
 */
export async function reserve(ctx: Ctx, h: { kind: HolderKind; holderId: Types.ObjectId; label?: string; warehouseId: Types.ObjectId; productId: Types.ObjectId; qtyMilli: number; productName?: string }) {
  const { session } = ctx;
  if (!Number.isSafeInteger(h.qtyMilli) || h.qtyMilli <= 0) throw new AppError('VALIDATION_FAILED', 'Quantity must be more than zero');
  const p = await Product.findById(h.productId, { kind: 1, trackInventory: 1, name: 1 }, { session }).lean();
  if (!p || p.kind === 'service' || p.trackInventory === false) return null;
  const counter = await ReservedStock.findOneAndUpdate({ productId: h.productId, warehouseId: h.warehouseId }, { $inc: { qtyMilli: h.qtyMilli } }, { upsert: true, returnDocument: 'after', session }).lean();
  const [bal] = await StockBalance.aggregate<{ q: number }>([{ $match: { productId: h.productId, warehouseId: h.warehouseId } }, { $group: { _id: null, q: { $sum: '$qtyMilli' } } }]).session(session ?? null);
  const onHand = bal?.q ?? 0;
  const total = counter?.qtyMilli ?? h.qtyMilli;
  if (onHand < total) {
    const free = Math.max(0, onHand - (total - h.qtyMilli));
    throw new AppError('INSUFFICIENT_STOCK', `Only ${fmtQty(free)} of ${h.productName ?? p.name} is free in stock`, { productId: String(h.productId), availableMilli: free });
  }
  const [r] = await StockReservation.create([{ productId: h.productId, warehouseId: h.warehouseId, orderId: h.holderId, kind: h.kind, label: h.label, qtyMilli: h.qtyMilli }], { session });
  return r!;
}

/**
 * Ends active reservations of a holder: `consumed` when the invoice deducts the stock, `released`
 * on cancel or return. With `productId` (and optionally `qtyMilli`), ends only one matching hold.
 */
export async function endHolds(ctx: Ctx, holderId: Types.ObjectId, to: 'consumed' | 'released', only?: { productId: Types.ObjectId; qtyMilli?: number }) {
  const { session } = ctx;
  const filter: Record<string, unknown> = { orderId: holderId, status: 'active' };
  if (only) Object.assign(filter, { productId: only.productId, ...(only.qtyMilli ? { qtyMilli: only.qtyMilli } : {}) });
  const active = only ? [await StockReservation.findOne(filter, null, { session }).lean()].filter((x) => x !== null) : await StockReservation.find(filter, null, { session }).lean();
  for (const r of active) {
    const done = await StockReservation.updateOne({ _id: r._id, status: 'active' }, { $set: { status: to } }, { session });
    if (done.modifiedCount !== 1) throw new AppError('CONFLICT', 'This record changed; reload');
    await ReservedStock.updateOne({ productId: r.productId, warehouseId: r.warehouseId }, { $inc: { qtyMilli: -r.qtyMilli } }, { session });
  }
  return active.length;
}

/** Stock movement types that sell or send stock away and therefore may not dip into reserved units. */
export const RESERVATION_GUARDED = new Set(['sale', 'transfer_out', 'purchase_return', 'production_issue', 'service_consumption']);

/**
 * Called by `moveStock` after a guarded decrement: refuses when what is left on hand at the location
 * is less than what is reserved there. Writing the counter makes this conflict with a concurrent
 * reservation of the same item, so the two can never both succeed against the same units.
 */
export async function assertNotReserved(ctx: Pick<Ctx, 'session'>, m: { productId: Types.ObjectId; warehouseId: Types.ObjectId; movedMilli: number; productName?: string }) {
  const { session } = ctx;
  const counter = await ReservedStock.findOneAndUpdate({ productId: m.productId, warehouseId: m.warehouseId, qtyMilli: { $gt: 0 } }, { $set: { touchedAt: new Date() } }, { returnDocument: 'after', session, projection: { qtyMilli: 1 } }).lean();
  if (!counter) return;
  const [bal] = await StockBalance.aggregate<{ q: number }>([{ $match: { productId: m.productId, warehouseId: m.warehouseId } }, { $group: { _id: null, q: { $sum: '$qtyMilli' } } }]).session(session ?? null);
  const left = bal?.q ?? 0;
  if (left >= (counter.qtyMilli ?? 0)) return;
  const holds = await StockReservation.find({ productId: m.productId, warehouseId: m.warehouseId, status: 'active' }, { label: 1, kind: 1 }, { session }).limit(5).lean();
  const who = holds.map((h) => h.label ?? (h.kind === 'job_card' ? 'a workshop job' : 'an online order')).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  const name = m.productName ?? (await Product.findById(m.productId, { name: 1 }, { session }).lean())?.name ?? 'item';
  const free = Math.max(0, left + m.movedMilli - (counter.qtyMilli ?? 0));
  throw new AppError('INSUFFICIENT_STOCK', `${fmtQty(counter.qtyMilli ?? 0)} of ${name} is reserved${who ? ` for ${who}` : ''}; only ${fmtQty(free)} is free to sell or move`, { productId: String(m.productId), reservedMilli: counter.qtyMilli, availableMilli: free });
}

