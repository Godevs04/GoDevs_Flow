import { Types } from 'mongoose';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { nextNumber } from '../../lib/sequence';
import { Batch, Product, StockAdjustment, StockBalance, StockCount, StockTransfer } from '../../models/business';
import { Branch } from '../../models';
import { postJournal } from '../accounting/ledger.service';
import { moveStock, updateAverageCost, upsertBatch, warehouseOf } from './stock.service';

export interface AdjustmentInput {
  warehouseId: string;
  reason: 'damage' | 'expiry' | 'theft' | 'wastage' | 'correction' | 'opening' | 'count' | 'other';
  note?: string;
  lines: { productId: string; qtyMilli: number; batchId?: string; batchNo?: string; expiryDate?: string; unitCostMinor?: number }[];
}

/** Signed adjustments. Increases at a cost update average cost; value differences post to shrinkage (or opening equity). */
export async function createAdjustment(ctx: Ctx, input: AdjustmentInput, extra: { countRef?: Types.ObjectId } = {}) {
  const { session } = ctx;
  const wh = await warehouseOf(ctx, input.warehouseId);
  const branch = await Branch.findById(wh.branchId, { code: 1 }, { session }).lean();
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  const number = await nextNumber(session, 'ADJ', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
  const id = new Types.ObjectId();
  const ref = { kind: 'stock_adjustment', id, number };
  let value = 0;
  const lines = [];
  for (const [i, l] of input.lines.entries()) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
    if (!Number.isSafeInteger(l.qtyMilli) || l.qtyMilli === 0) throw new AppError('VALIDATION_FAILED', `Enter a quantity for ${p.name}`);
    if (p.tracking === 'serial') throw new AppError('VALIDATION_FAILED', `${p.name} is serialised. Receive or return serial numbers through purchases.`);
    let batchId = l.batchId ? new Types.ObjectId(l.batchId) : undefined;
    let batchNo: string | undefined;
    if (p.tracking === 'batch') {
      if (!batchId && l.batchNo) batchId = (await upsertBatch(ctx, p._id, { batchNo: l.batchNo, expiryDate: l.expiryDate ? new Date(l.expiryDate) : null, costMinor: l.unitCostMinor }))._id;
      if (!batchId) throw new AppError('VALIDATION_FAILED', `Choose the batch for ${p.name}`);
      batchNo = (await Batch.findById(batchId, { batchNo: 1 }, { session }).lean())?.batchNo;
    }
    const unitCost = l.qtyMilli > 0 && l.unitCostMinor != null ? l.unitCostMinor : p.avgCostMinor ?? 0;
    if (l.qtyMilli > 0 && l.unitCostMinor != null) await updateAverageCost(ctx, p._id, l.qtyMilli, l.unitCostMinor);
    await moveStock(ctx, { productId: p._id, warehouseId: wh._id, branchId: wh.branchId, batchId, qtyMilli: l.qtyMilli, type: input.reason === 'opening' ? 'opening' : input.reason === 'count' ? 'count' : input.reason === 'wastage' ? 'wastage' : 'adjustment', unitCostMinor: unitCost, ref, reason: input.note ?? input.reason, productName: p.name, allowNegative: false });
    value += Math.round((unitCost * l.qtyMilli) / 1000);
    lines.push({ productId: p._id, name: p.name, sku: p.sku, batchId, batchNo, qtyMilli: l.qtyMilli, unitCostMinor: unitCost });
  }
  const [adj] = await StockAdjustment.create([{ _id: id, number, branchId: wh.branchId, warehouseId: wh._id, reason: input.reason, note: input.note, lines, valueMinor: value, createdBy: ctx.userId }], { session });
  const counter = input.reason === 'opening' ? '3200' : input.reason === 'wastage' ? '5300' : '5200';
  await postJournal(ctx, { memo: `Stock ${input.reason} ${number}`, source: ref, postingKey: `adjustment:${id}`, branchId: wh.branchId, lines: value >= 0 ? [{ account: '1200', debit: value }, { account: counter, credit: value }] : [{ account: counter, debit: -value }, { account: '1200', credit: -value }] });
  void extra;
  return (await StockAdjustment.findById(adj!._id, null, { session: ctx.session }).lean())!;
}

/** Two-step transfer: dispatch takes stock out now; the receiving location confirms receipt. */
export async function dispatchTransfer(ctx: Ctx, input: { fromWarehouseId: string; toWarehouseId: string; note?: string; lines: { productId: string; qtyMilli: number; batchId?: string }[] }) {
  const { session } = ctx;
  if (input.fromWarehouseId === input.toWarehouseId) throw new AppError('VALIDATION_FAILED', 'Choose two different locations', { fields: { toWarehouseId: 'Must differ from the source' } });
  const from = await warehouseOf(ctx, input.fromWarehouseId);
  const to = await warehouseOf(ctx, input.toWarehouseId);
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  const branch = await Branch.findById(from.branchId, { code: 1 }, { session }).lean();
  const number = await nextNumber(session, 'TRF', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
  const id = new Types.ObjectId();
  const ref = { kind: 'stock_transfer', id, number };
  const lines = [];
  for (const l of input.lines) {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', 'Item not found');
    if (p.tracking === 'serial') throw new AppError('VALIDATION_FAILED', `${p.name} is serialised and cannot be transferred in bulk yet`);
    if (p.tracking === 'batch' && !l.batchId) throw new AppError('VALIDATION_FAILED', `Choose the batch of ${p.name} to send`);
    const batchId = l.batchId ? new Types.ObjectId(l.batchId) : undefined;
    await moveStock(ctx, { productId: p._id, warehouseId: from._id, branchId: from.branchId, batchId, qtyMilli: -l.qtyMilli, type: 'transfer_out', unitCostMinor: p.avgCostMinor ?? 0, ref, productName: p.name, allowNegative: false });
    const batchNo = batchId ? (await Batch.findById(batchId, { batchNo: 1 }, { session }).lean())?.batchNo : undefined;
    lines.push({ productId: p._id, name: p.name, sku: p.sku, batchId, batchNo, qtyMilli: l.qtyMilli, unitCostMinor: p.avgCostMinor ?? 0 });
  }
  const [t] = await StockTransfer.create([{ _id: id, number, fromWarehouseId: from._id, toWarehouseId: to._id, fromBranchId: from.branchId, toBranchId: to.branchId, lines, note: input.note, createdBy: ctx.userId }], { session });
  return (await StockTransfer.findById(t!._id, null, { session: ctx.session }).lean())!;
}

export async function receiveTransfer(ctx: Ctx, id: Types.ObjectId) {
  const { session } = ctx;
  const t = await StockTransfer.findOneAndUpdate({ _id: id, status: 'in_transit' }, { $set: { status: 'received', receivedBy: ctx.userId, receivedAt: new Date() } }, { returnDocument: 'after', session }).lean();
  if (!t) throw new AppError('INVALID_STATE', 'This transfer is not in transit');
  const to = await warehouseOf(ctx, t.toWarehouseId as Types.ObjectId);
  for (const l of t.lines) {
    await moveStock(ctx, { productId: l.productId as Types.ObjectId, warehouseId: to._id, branchId: to.branchId, batchId: (l.batchId as Types.ObjectId) ?? null, qtyMilli: l.qtyMilli!, type: 'transfer_in', unitCostMinor: l.unitCostMinor ?? 0, ref: { kind: 'stock_transfer', id: t._id, number: t.number } });
  }
  return t;
}

export async function cancelTransfer(ctx: Ctx, id: Types.ObjectId) {
  const { session } = ctx;
  const t = await StockTransfer.findOneAndUpdate({ _id: id, status: 'in_transit' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after', session }).lean();
  if (!t) throw new AppError('INVALID_STATE', 'Only transfers in transit can be cancelled');
  const from = await warehouseOf(ctx, t.fromWarehouseId as Types.ObjectId);
  for (const l of t.lines) {
    await moveStock(ctx, { productId: l.productId as Types.ObjectId, warehouseId: from._id, branchId: from.branchId, batchId: (l.batchId as Types.ObjectId) ?? null, qtyMilli: l.qtyMilli!, type: 'transfer_in', unitCostMinor: l.unitCostMinor ?? 0, ref: { kind: 'stock_transfer', id: t._id, number: t.number }, reason: 'Transfer cancelled' });
  }
  return t;
}

/** Starts a physical count with the system quantities frozen at this moment. */
export async function startCount(ctx: Ctx, input: { warehouseId: string; categoryId?: string; note?: string }) {
  const { session } = ctx;
  const wh = await warehouseOf(ctx, input.warehouseId);
  const filter: Record<string, unknown> = { status: 'active', trackInventory: { $ne: false }, kind: { $nin: ['service', 'menu_item'] }, tracking: { $ne: 'serial' } };
  if (input.categoryId) filter.categoryId = new Types.ObjectId(input.categoryId);
  const products = await Product.find(filter, { name: 1, sku: 1, tracking: 1 }, { session }).sort({ name: 1 }).limit(2000).lean();
  const balances = await StockBalance.find({ warehouseId: wh._id, productId: { $in: products.map((p) => p._id) } }, null, { session }).lean();
  const batches = new Map((await Batch.find({ _id: { $in: balances.map((b) => b.batchId).filter(Boolean) } }, { batchNo: 1 }, { session }).lean()).map((b) => [String(b._id), b.batchNo]));
  const lines = [];
  for (const p of products) {
    const rows = balances.filter((b) => String(b.productId) === String(p._id));
    if (p.tracking === 'batch') for (const b of rows.filter((r) => r.qtyMilli !== 0)) lines.push({ productId: p._id, name: p.name, sku: p.sku, batchId: b.batchId, batchNo: batches.get(String(b.batchId)), systemQtyMilli: b.qtyMilli });
    else lines.push({ productId: p._id, name: p.name, sku: p.sku, systemQtyMilli: rows.reduce((a, r) => a + r.qtyMilli, 0) });
  }
  const branch = await Branch.findById(wh.branchId, { code: 1 }, { session }).lean();
  const number = await nextNumber(session, 'CNT', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
  const [c] = await StockCount.create([{ number, branchId: wh.branchId, warehouseId: wh._id, lines, note: input.note, createdBy: ctx.userId }], { session });
  return (await StockCount.findById(c!._id, null, { session: ctx.session }).lean())!;
}

export async function saveCount(ctx: Ctx, id: Types.ObjectId, counted: { index: number; countedQtyMilli: number | null }[]) {
  const c = await StockCount.findOne({ _id: id, status: 'draft' }, null, { session: ctx.session }).lean();
  if (!c) throw new AppError('INVALID_STATE', 'Only draft counts can be edited');
  const set: Record<string, number | null> = {};
  for (const x of counted) {
    if (!c.lines[x.index]) continue;
    if (x.countedQtyMilli != null && (!Number.isSafeInteger(x.countedQtyMilli) || x.countedQtyMilli < 0)) throw new AppError('VALIDATION_FAILED', 'Counted quantity cannot be negative');
    set[`lines.${x.index}.countedQtyMilli`] = x.countedQtyMilli;
  }
  await StockCount.updateOne({ _id: id }, { $set: set }, { session: ctx.session });
  return StockCount.findById(id, null, { session: ctx.session }).lean();
}

/** Posts the differences between counted and system quantity as one adjustment. */
export async function postCount(ctx: Ctx, id: Types.ObjectId) {
  const c = await StockCount.findOneAndUpdate({ _id: id, status: 'draft' }, { $set: { status: 'posted', postedBy: ctx.userId } }, { returnDocument: 'after', session: ctx.session }).lean();
  if (!c) throw new AppError('INVALID_STATE', 'This count is already posted');
  const diffs = c.lines
    .filter((l) => l.countedQtyMilli != null && l.countedQtyMilli !== l.systemQtyMilli)
    .map((l) => ({ productId: String(l.productId), qtyMilli: (l.countedQtyMilli ?? 0) - (l.systemQtyMilli ?? 0), batchId: l.batchId ? String(l.batchId) : undefined }));
  if (!diffs.length) return { count: c, adjustment: null };
  const adjustment = await createAdjustment(ctx, { warehouseId: String(c.warehouseId), reason: 'count', note: `Physical count ${c.number}`, lines: diffs });
  await StockCount.updateOne({ _id: id }, { $set: { adjustmentId: adjustment._id } }, { session: ctx.session });
  return { count: c, adjustment };
}

export { notFound };
