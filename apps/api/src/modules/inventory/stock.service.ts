import { type Types } from 'mongoose';
import { AppError } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { Batch, Product, Serial, StockBalance, StockMovement, type MOVEMENT_TYPES } from '../../models/business';
import { Warehouse } from '../../models';
import { assertNotReserved, RESERVATION_GUARDED } from './reservations.service';

type MovementType = (typeof MOVEMENT_TYPES)[number];
export interface Ref { kind: string; id: Types.ObjectId; number?: string }

export async function warehouseOf(ctx: Ctx, warehouseId: Types.ObjectId | string) {
  const w = await Warehouse.findOne({ _id: warehouseId, archivedAt: null }, null, { session: ctx.session }).lean();
  if (!w) throw new AppError('NOT_FOUND', 'Stock location not found');
  return w;
}

/**
 * The single write path for stock. Applies a signed quantity to one balance row atomically and
 * appends an immutable movement. When stock may not go negative, the decrement is conditional on
 * the available quantity, so concurrent sales can never oversell.
 */
export async function moveStock(ctx: Ctx, m: {
  productId: Types.ObjectId; warehouseId: Types.ObjectId; branchId: Types.ObjectId; batchId?: Types.ObjectId | null;
  qtyMilli: number; type: MovementType; unitCostMinor?: number; ref?: Ref; reason?: string; serialNos?: string[];
  allowNegative?: boolean; productName?: string; date?: Date;
  /** Internal moves that consume their own reservation pass true (none today: holders end the hold first). */
  ignoreReservations?: boolean;
}) {
  if (!Number.isSafeInteger(m.qtyMilli) || m.qtyMilli === 0) throw new AppError('VALIDATION_FAILED', 'Quantity must be a non-zero whole number of milli-units');
  const batchId = m.batchId ?? null;
  const key = { productId: m.productId, warehouseId: m.warehouseId, batchId };
  const allowNegative = m.allowNegative ?? (ctx.settings.negativeStock === 'allow' && !batchId);
  let bal;
  if (m.qtyMilli > 0 || allowNegative) {
    bal = await StockBalance.findOneAndUpdate(key, { $inc: { qtyMilli: m.qtyMilli }, $setOnInsert: { branchId: m.branchId } }, { upsert: true, returnDocument: 'after', session: ctx.session });
  } else {
    bal = await StockBalance.findOneAndUpdate({ ...key, qtyMilli: { $gte: -m.qtyMilli } }, { $inc: { qtyMilli: m.qtyMilli } }, { returnDocument: 'after', session: ctx.session });
    if (!bal) {
      const have = (await StockBalance.findOne(key, { qtyMilli: 1 }, { session: ctx.session }).lean())?.qtyMilli ?? 0;
      const name = m.productName ?? (await Product.findById(m.productId, { name: 1 }, { session: ctx.session }).lean())?.name ?? 'item';
      throw new AppError('INSUFFICIENT_STOCK', `Not enough stock of ${name}: ${fmtQty(have)} available, ${fmtQty(-m.qtyMilli)} needed`, { productId: String(m.productId), availableMilli: have });
    }
  }
  // Reserved units (confirmed online orders, parts on open workshop jobs) are not for sale.
  if (m.qtyMilli < 0 && !m.ignoreReservations && RESERVATION_GUARDED.has(m.type)) await assertNotReserved(ctx, { productId: m.productId, warehouseId: m.warehouseId, movedMilli: -m.qtyMilli, productName: m.productName });
  const unitCost = m.unitCostMinor ?? 0;
  await StockMovement.create([{
    date: m.date ?? new Date(), productId: m.productId, warehouseId: m.warehouseId, branchId: m.branchId, batchId, serialNos: m.serialNos,
    type: m.type, qtyMilli: m.qtyMilli, unitCostMinor: unitCost, valueMinor: Math.round((unitCost * m.qtyMilli) / 1000),
    balanceAfterMilli: bal!.qtyMilli, ref: m.ref, reason: m.reason, userId: ctx.userId,
  }], { session: ctx.session });
  return bal!;
}

const fmtQty = (milli: number) => (milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3));

/** Total on-hand quantity of a product across the organisation (or one warehouse). */
export async function onHand(ctx: Ctx, productId: Types.ObjectId, warehouseId?: Types.ObjectId) {
  const [r] = await StockBalance.aggregate<{ q: number }>([
    { $match: { productId, ...(warehouseId ? { warehouseId } : {}) } },
    { $group: { _id: null, q: { $sum: '$qtyMilli' } } },
  ]).session(ctx.session ?? null);
  return r?.q ?? 0;
}

/** Updates weighted average cost before a receipt of `qtyMilli` at `unitCostMinor` is applied. */
export async function updateAverageCost(ctx: Ctx, productId: Types.ObjectId, qtyMilli: number, unitCostMinor: number) {
  const product = await Product.findById(productId, { avgCostMinor: 1 }, { session: ctx.session }).lean();
  if (!product) return;
  const current = Math.max(0, await onHand(ctx, productId));
  const avg = current <= 0 ? unitCostMinor : Math.round((current * (product.avgCostMinor ?? 0) + qtyMilli * unitCostMinor) / (current + qtyMilli));
  await Product.updateOne({ _id: productId }, { $set: { avgCostMinor: avg, purchasePriceMinor: unitCostMinor } }, { session: ctx.session });
}

/** Finds or creates a batch row for a receipt. */
export async function upsertBatch(ctx: Ctx, productId: Types.ObjectId, b: { batchNo: string; expiryDate?: Date | null; mfgDate?: Date | null; mrpMinor?: number; costMinor?: number }) {
  const batch = await Batch.findOneAndUpdate(
    { productId, batchNo: b.batchNo.trim().toUpperCase() },
    { $setOnInsert: { expiryDate: b.expiryDate ?? undefined, mfgDate: b.mfgDate ?? undefined }, $set: { ...(b.mrpMinor != null ? { mrpMinor: b.mrpMinor } : {}), ...(b.costMinor != null ? { costMinor: b.costMinor } : {}) } },
    { upsert: true, returnDocument: 'after', session: ctx.session },
  );
  return batch!;
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

/**
 * First-expiry-first-out allocation for batch-tracked items. Expired batches are never sold.
 * When `batchId` is given, only that batch is used.
 */
export async function allocateBatches(ctx: Ctx, productId: Types.ObjectId, warehouseId: Types.ObjectId, qtyMilli: number, opts: { batchId?: Types.ObjectId; productName?: string } = {}) {
  const balances = await StockBalance.find({ productId, warehouseId, batchId: opts.batchId ?? { $ne: null }, qtyMilli: { $gt: 0 } }, null, { session: ctx.session }).lean();
  const batches = await Batch.find({ _id: { $in: balances.map((b) => b.batchId) } }, null, { session: ctx.session }).lean();
  const byId = new Map(batches.map((b) => [String(b._id), b]));
  const today = startOfToday();
  const usable = balances
    .map((bal) => ({ bal, batch: byId.get(String(bal.batchId))! }))
    .filter((x) => x.batch && !(x.batch.expiryDate && x.batch.expiryDate < today))
    .sort((a, b) => (a.batch.expiryDate?.getTime() ?? Infinity) - (b.batch.expiryDate?.getTime() ?? Infinity));
  if (opts.batchId && balances.length && !usable.length) throw new AppError('INVALID_STATE', `Batch ${byId.get(String(opts.batchId))?.batchNo ?? ''} has expired and cannot be sold`);
  const out: { batchId: Types.ObjectId; batchNo: string; expiryDate?: Date | null; qtyMilli: number }[] = [];
  let left = qtyMilli;
  for (const { bal, batch } of usable) {
    if (left <= 0) break;
    const take = Math.min(left, bal.qtyMilli);
    out.push({ batchId: batch._id, batchNo: batch.batchNo, expiryDate: batch.expiryDate, qtyMilli: take });
    left -= take;
  }
  if (left > 0) {
    const have = qtyMilli - left;
    throw new AppError('INSUFFICIENT_STOCK', `Not enough unexpired stock of ${opts.productName ?? 'item'}: ${fmtQty(have)} available, ${fmtQty(qtyMilli)} needed`, { productId: String(productId), availableMilli: have });
  }
  return out;
}

/** Marks serials sold (they must be in stock at the warehouse) and returns their cost. */
export async function sellSerials(ctx: Ctx, productId: Types.ObjectId, warehouseId: Types.ObjectId, serialNos: string[], sale: { invoiceId: Types.ObjectId; number: string; customerName?: string; customerPhone?: string }, warrantyMonths?: number | null) {
  const clean = [...new Set(serialNos.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (clean.length !== serialNos.length) throw new AppError('VALIDATION_FAILED', 'Serial numbers must be unique');
  const until = warrantyMonths ? new Date(new Date().setMonth(new Date().getMonth() + warrantyMonths)) : undefined;
  for (const sn of clean) {
    const r = await Serial.updateOne(
      { productId, serialNo: sn, status: 'in_stock', warehouseId },
      { $set: { status: 'sold', sale: { ...sale, date: new Date() }, ...(until ? { warrantyUntil: until } : {}) } },
      { session: ctx.session },
    );
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', `Serial ${sn} is not in stock at this location`);
  }
  return clean;
}

export async function receiveSerials(ctx: Ctx, productId: Types.ObjectId, warehouseId: Types.ObjectId, serialNos: string[], costMinor: number, purchase?: { receiptId: Types.ObjectId; number: string; supplierName?: string }) {
  const clean = [...new Set(serialNos.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (clean.length !== serialNos.length) throw new AppError('VALIDATION_FAILED', 'Serial numbers must be unique');
  for (const sn of clean) {
    const existing = await Serial.findOne({ productId, serialNo: sn }, null, { session: ctx.session }).lean();
    if (existing && existing.status === 'in_stock') throw new AppError('CONFLICT', `Serial ${sn} is already in stock`);
    if (existing && existing.status === 'in_transit') throw new AppError('CONFLICT', `Serial ${sn} is on a stock transfer; receive or cancel the transfer first`);
    if (existing) await Serial.updateOne({ _id: existing._id }, { $set: { status: 'in_stock', warehouseId, costMinor }, $unset: { sale: 1 } }, { session: ctx.session });
    else await Serial.create([{ productId, serialNo: sn, warehouseId, costMinor, status: 'in_stock', purchase: purchase ? { ...purchase, date: new Date() } : undefined }], { session: ctx.session });
  }
  return clean;
}

/** Upper-cases and de-duplicates serial numbers; refuses repeats. */
export function cleanSerials(serialNos: string[]) {
  const clean = [...new Set(serialNos.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (clean.length !== serialNos.length) throw new AppError('VALIDATION_FAILED', 'Serial numbers must be unique and not blank');
  return clean;
}

/**
 * Moves specific serials from one state/location to another, all or nothing. Every serial must
 * currently match `from`; otherwise the whole operation is refused naming the first one that does not.
 */
export async function shiftSerials(
  ctx: Ctx, productId: Types.ObjectId, serialNos: string[],
  from: { status: string | string[]; warehouseId?: Types.ObjectId | null },
  to: { status: string; warehouseId?: Types.ObjectId | null; movedBy?: { kind: string; id: Types.ObjectId; number: string; reason?: string } | null },
  label: string,
) {
  const statuses = Array.isArray(from.status) ? from.status : [from.status];
  const filter: Record<string, unknown> = { productId, serialNo: { $in: serialNos }, status: { $in: statuses } };
  if (from.warehouseId) filter.warehouseId = from.warehouseId;
  const found = await Serial.find(filter, { serialNo: 1 }, { session: ctx.session }).lean();
  if (found.length !== serialNos.length) {
    const have = new Set(found.map((f) => f.serialNo));
    const missing = serialNos.find((s) => !have.has(s));
    throw new AppError('INVALID_STATE', `Serial ${missing} is not ${label}`, { serialNo: missing });
  }
  const set: Record<string, unknown> = { status: to.status };
  if (to.warehouseId !== undefined) set.warehouseId = to.warehouseId;
  const update: Record<string, unknown> = { $set: set };
  if (to.movedBy) set.movedBy = { ...to.movedBy, date: new Date() };
  else if (to.movedBy === null) update.$unset = { movedBy: 1 };
  const r = await Serial.updateMany({ ...filter, _id: { $in: found.map((f) => f._id) } }, update, { session: ctx.session });
  if (r.modifiedCount !== serialNos.length) throw new AppError('CONFLICT', 'Serial numbers changed while saving; try again');
}
