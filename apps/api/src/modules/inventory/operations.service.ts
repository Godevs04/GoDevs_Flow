import { db, inTransaction, type Prisma } from '../../db/client';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { postJournal } from '../accounting/ledger.service';
import { strip } from '../sales/views';
import { costOf } from './costing';
import { cleanSerials, moveStock, shiftSerials, updateAverageCost, upsertBatch, warehouseOf } from './stock.service';

export interface AdjustmentInput {
  warehouseId: string;
  reason: 'damage' | 'expiry' | 'theft' | 'wastage' | 'correction' | 'opening' | 'count' | 'other';
  note?: string;
  idempotencyKey?: string;
  lines: { productId: string; qtyMilli: number; batchId?: string; batchNo?: string; expiryDate?: string; unitCostMinor?: number; serialNos?: string[] }[];
}

const LINES = { lines: { orderBy: { lineNo: 'asc' as const } } };

/** A stock document with its child rows as the `lines` array (bookkeeping columns dropped). */
export function withLines<T extends { lines: object[] }>(d: T) {
  return { ...d, lines: d.lines.map((l) => strip(l)) };
}

/** Serial-tracked lines name each unit: one serial per 1 unit of quantity. */
function serialsFor(p: { name: string; tracking?: string | null }, qtyMilli: number, serialNos: string[] | undefined) {
  if (p.tracking !== 'serial') {
    if (serialNos?.length) throw new AppError('VALIDATION_FAILED', `${p.name} is not tracked by serial number`);
    return undefined;
  }
  const clean = cleanSerials(serialNos ?? []);
  if (!clean.length) throw new AppError('VALIDATION_FAILED', `Choose the serial numbers of ${p.name}`);
  if (clean.length * 1000 !== Math.abs(qtyMilli)) throw new AppError('VALIDATION_FAILED', `${p.name}: ${clean.length} serial number(s) chosen for a quantity of ${Math.abs(qtyMilli) / 1000}`);
  return clean;
}

async function productsById(ids: string[]) {
  return new Map((await db().product.findMany({ where: { id: { in: [...new Set(ids)] } } })).map((p) => [p.id, p]));
}

async function branchCode(branchId: string) {
  return (await db().branch.findUnique({ where: { id: branchId }, select: { code: true } }))?.code ?? undefined;
}

export async function findAdjustmentByKey(idempotencyKey: string) {
  const a = await db().stockAdjustment.findFirst({ where: { idempotencyKey }, include: LINES });
  return a && withLines(a);
}
export async function findTransferByKey(idempotencyKey: string) {
  const t = await db().stockTransfer.findFirst({ where: { idempotencyKey }, include: LINES });
  return t && withLines(t);
}

/** Signed adjustments. Increases at a cost update average cost; value differences post to shrinkage (or opening equity). */
export async function createAdjustment(ctx: Ctx, input: AdjustmentInput, _extra: { countRef?: string } = {}) {
  return inTransaction(async (tx) => {
    const wh = await warehouseOf(ctx, input.warehouseId);
    if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
    const products = await productsById(input.lines.map((l) => l.productId));
    const number = await nextNumber('ADJ', { scope: await branchCode(wh.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'stock_adjustment', id, number };
    let value = 0;
    const lines = [];
    for (const [i, l] of input.lines.entries()) {
      const p = products.get(l.productId);
      if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
      if (!Number.isSafeInteger(l.qtyMilli) || l.qtyMilli === 0) throw new AppError('VALIDATION_FAILED', `Enter a quantity for ${p.name}`);
      const serialNos = serialsFor(p, l.qtyMilli, l.serialNos);
      let batchId = l.batchId;
      let batchNo: string | undefined;
      if (p.tracking === 'batch') {
        if (!batchId && l.batchNo) batchId = (await upsertBatch(ctx, p.id, { batchNo: l.batchNo, expiryDate: l.expiryDate ? new Date(l.expiryDate) : null, costMinor: l.unitCostMinor })).id;
        if (!batchId) throw new AppError('VALIDATION_FAILED', `Choose the batch for ${p.name}`);
        const batch = await tx.batch.findFirst({ where: { id: batchId, productId: p.id }, select: { batchNo: true } });
        if (!batch) throw new AppError('VALIDATION_FAILED', `Batch not found for ${p.name}`);
        batchNo = batch.batchNo;
      }
      const given = l.qtyMilli > 0 ? l.unitCostMinor : undefined;
      const unitCost = given ?? p.avgCostMinor;
      const worth = given != null ? Math.round((given * l.qtyMilli) / 1000) : costOf(p, l.qtyMilli);
      if (l.qtyMilli > 0 && l.unitCostMinor != null) await updateAverageCost(ctx, p.id, l.qtyMilli, l.unitCostMinor);
      if (serialNos && l.qtyMilli < 0) {
        // Out: the named units must be on the shelf here; damage marks them damaged, anything else writes them off.
        await shiftSerials(ctx, p.id, serialNos, { status: 'in_stock', warehouseId: wh.id }, { status: input.reason === 'damage' ? 'damaged' : 'written_off', movedBy: { kind: 'stock_adjustment', id, number, reason: input.note ?? input.reason } }, `in stock at ${wh.name}`);
      } else if (serialNos) {
        // In: new units, or damaged / written-off units found or repaired. Sold, returned or travelling units cannot come back this way.
        const existing = await tx.serial.findMany({ where: { productId: p.id, serialNo: { in: serialNos } }, select: { serialNo: true, status: true } });
        const blocked = existing.find((x) => !['damaged', 'written_off'].includes(x.status));
        if (blocked) throw new AppError('INVALID_STATE', `Serial ${blocked.serialNo} is ${String(blocked.status).replace(/_/g, ' ')}; it cannot be added by an adjustment`, { serialNo: blocked.serialNo });
        if (existing.length) await shiftSerials(ctx, p.id, existing.map((x) => x.serialNo), { status: ['damaged', 'written_off'] }, { status: 'in_stock', warehouseId: wh.id, movedBy: null }, 'damaged or written off');
        const fresh = serialNos.filter((sn) => !existing.some((x) => x.serialNo === sn));
        if (fresh.length) await tx.serial.createMany({ data: fresh.map((serialNo) => ({ productId: p.id, serialNo, warehouseId: wh.id, costMinor: unitCost, status: 'in_stock' as const })) });
      }
      await moveStock(ctx, { productId: p.id, warehouseId: wh.id, branchId: wh.branchId, batchId, qtyMilli: l.qtyMilli, type: input.reason === 'opening' ? 'opening' : input.reason === 'count' ? 'count' : input.reason === 'wastage' ? 'wastage' : 'adjustment', unitCostMinor: unitCost, valueMinor: worth, ref, reason: input.note ?? input.reason, productName: p.name, allowNegative: false, serialNos });
      value += worth;
      lines.push({ lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, batchId, batchNo, serialNos: serialNos ?? [], qtyMilli: l.qtyMilli, unitCostMinor: unitCost });
    }
    const adj = await tx.stockAdjustment.create({
      data: { id, number, branchId: wh.branchId, warehouseId: wh.id, reason: input.reason, note: input.note, idempotencyKey: input.idempotencyKey, valueMinor: value, createdBy: ctx.userId, lines: { create: lines } },
      include: LINES,
    });
    const counter = input.reason === 'opening' ? '3200' : input.reason === 'wastage' ? '5300' : '5200';
    await postJournal(ctx, { memo: `Stock ${input.reason} ${number}`, source: ref, postingKey: `adjustment:${id}`, branchId: wh.branchId, lines: value >= 0 ? [{ account: '1200', debit: value }, { account: counter, credit: value }] : [{ account: counter, debit: -value }, { account: '1200', credit: -value }] });
    return withLines(adj);
  });
}

/** Two-step transfer: dispatch takes stock out now; the receiving location confirms receipt. */
export async function dispatchTransfer(ctx: Ctx, input: { fromWarehouseId: string; toWarehouseId: string; note?: string; idempotencyKey?: string; lines: { productId: string; qtyMilli: number; batchId?: string; serialNos?: string[] }[] }) {
  if (input.fromWarehouseId === input.toWarehouseId) throw new AppError('VALIDATION_FAILED', 'Choose two different locations', { fields: { toWarehouseId: 'Must differ from the source' } });
  return inTransaction(async (tx) => {
    const from = await warehouseOf(ctx, input.fromWarehouseId);
    const to = await warehouseOf(ctx, input.toWarehouseId);
    if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add at least one item');
    const products = await productsById(input.lines.map((l) => l.productId));
    const number = await nextNumber('TRF', { scope: await branchCode(from.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'stock_transfer', id, number };
    const lines = [];
    for (const [i, l] of input.lines.entries()) {
      const p = products.get(l.productId);
      if (!p) throw new AppError('VALIDATION_FAILED', 'Item not found');
      const serialNos = serialsFor(p, l.qtyMilli, l.serialNos);
      if (p.tracking === 'batch' && !l.batchId) throw new AppError('VALIDATION_FAILED', `Choose the batch of ${p.name} to send`);
      const batchId = l.batchId;
      if (serialNos) await shiftSerials(ctx, p.id, serialNos, { status: 'in_stock', warehouseId: from.id }, { status: 'in_transit', movedBy: { kind: 'stock_transfer', id, number } }, `in stock at ${from.name}`);
      await moveStock(ctx, { productId: p.id, warehouseId: from.id, branchId: from.branchId, batchId, qtyMilli: -l.qtyMilli, type: 'transfer_out', unitCostMinor: p.avgCostMinor, ref, productName: p.name, allowNegative: false, serialNos });
      const batchNo = batchId ? (await tx.batch.findUnique({ where: { id: batchId }, select: { batchNo: true } }))?.batchNo : undefined;
      lines.push({ lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, batchId, batchNo, serialNos: serialNos ?? [], qtyMilli: l.qtyMilli, unitCostMinor: p.avgCostMinor });
    }
    const t = await tx.stockTransfer.create({
      data: { id, number, fromWarehouseId: from.id, toWarehouseId: to.id, fromBranchId: from.branchId, toBranchId: to.branchId, note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, lines: { create: lines } },
      include: LINES,
    });
    return withLines(t);
  });
}

/** Flips a transfer out of `in_transit` exactly once (conditional update) and returns it with lines. */
async function closeTransfer(id: string, data: { status: 'received' | 'cancelled'; receivedBy?: string; receivedAt?: Date }, refusal: string) {
  const r = await db().stockTransfer.updateMany({ where: { id, status: 'in_transit' }, data });
  if (r.count !== 1) throw new AppError('INVALID_STATE', refusal);
  return (await db().stockTransfer.findUnique({ where: { id }, include: LINES }))!;
}

export async function receiveTransfer(ctx: Ctx, id: string) {
  return inTransaction(async () => {
    const t = await closeTransfer(id, { status: 'received', receivedBy: ctx.userId, receivedAt: new Date() }, 'This transfer is not in transit');
    const to = await warehouseOf(ctx, t.toWarehouseId);
    for (const l of t.lines) {
      if (l.serialNos.length) await shiftSerials(ctx, l.productId, l.serialNos, { status: 'in_transit' }, { status: 'in_stock', warehouseId: to.id, movedBy: null }, 'on this transfer');
      await moveStock(ctx, { productId: l.productId, warehouseId: to.id, branchId: to.branchId, batchId: l.batchId, qtyMilli: l.qtyMilli, type: 'transfer_in', unitCostMinor: l.unitCostMinor, ref: { kind: 'stock_transfer', id: t.id, number: t.number } });
    }
    return withLines(t);
  });
}

export async function cancelTransfer(ctx: Ctx, id: string) {
  return inTransaction(async () => {
    const t = await closeTransfer(id, { status: 'cancelled' }, 'Only transfers in transit can be cancelled');
    const from = await warehouseOf(ctx, t.fromWarehouseId);
    for (const l of t.lines) {
      if (l.serialNos.length) await shiftSerials(ctx, l.productId, l.serialNos, { status: 'in_transit' }, { status: 'in_stock', warehouseId: from.id, movedBy: null }, 'on this transfer');
      await moveStock(ctx, { productId: l.productId, warehouseId: from.id, branchId: from.branchId, batchId: l.batchId, qtyMilli: l.qtyMilli, type: 'transfer_in', unitCostMinor: l.unitCostMinor, ref: { kind: 'stock_transfer', id: t.id, number: t.number }, reason: 'Transfer cancelled' });
    }
    return withLines(t);
  });
}

const COUNT_ITEMS = 2000;

/** Starts a physical count with the system quantities frozen at this moment. A larger range is counted in parts, never cut off silently. */
export async function startCount(ctx: Ctx, input: { warehouseId: string; categoryId?: string; note?: string; part?: number }) {
  return inTransaction(async (tx) => {
    const wh = await warehouseOf(ctx, input.warehouseId);
    const where: Prisma.ProductWhereInput = { status: 'active', trackInventory: true, kind: { notIn: ['service', 'menu_item'] }, tracking: { not: 'serial' }, ...(input.categoryId ? { categoryId: input.categoryId } : {}) };
    const items = await tx.product.count({ where });
    const parts = Math.max(1, Math.ceil(items / COUNT_ITEMS));
    if (parts > 1 && !input.part) throw new AppError('LIMIT_REACHED', `There are ${items} items here, and one count holds ${COUNT_ITEMS}. Choose a category, or count them in ${parts} parts.`, { items, parts });
    const part = input.part ?? 1;
    if (part > parts) throw new AppError('VALIDATION_FAILED', `There are only ${parts} parts`, { fields: { part: 'Not found' } });
    const note = [parts > 1 ? `Part ${part} of ${parts}` : '', input.note ?? ''].filter(Boolean).join(' · ') || undefined;
    const products = await tx.product.findMany({
      where,
      select: { id: true, name: true, sku: true, tracking: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (part - 1) * COUNT_ITEMS,
      take: COUNT_ITEMS,
    });
    const balances = await tx.stockBalance.findMany({ where: { warehouseId: wh.id, productId: { in: products.map((p) => p.id) } } });
    const batchIds = balances.map((b) => b.batchId).filter((b): b is string => Boolean(b));
    const batches = new Map((await tx.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, batchNo: true } })).map((b) => [b.id, b.batchNo]));
    const lines: { lineNo: number; productId: string; name: string; sku: string; batchId?: string | null; batchNo?: string; systemQtyMilli: number }[] = [];
    for (const p of products) {
      const rows = balances.filter((b) => b.productId === p.id);
      if (p.tracking === 'batch') for (const b of rows.filter((r) => r.qtyMilli !== 0)) lines.push({ lineNo: lines.length + 1, productId: p.id, name: p.name, sku: p.sku, batchId: b.batchId, batchNo: b.batchId ? batches.get(b.batchId) : undefined, systemQtyMilli: b.qtyMilli });
      else lines.push({ lineNo: lines.length + 1, productId: p.id, name: p.name, sku: p.sku, systemQtyMilli: rows.reduce((a, r) => a + r.qtyMilli, 0) });
    }
    const number = await nextNumber('CNT', { scope: await branchCode(wh.branchId), fyStartMonth: ctx.settings.fyStartMonth });
    const c = await tx.stockCount.create({ data: { number, branchId: wh.branchId, warehouseId: wh.id, note, createdBy: ctx.userId, lines: { create: lines } }, include: LINES });
    return withLines(c);
  });
}

/** Lines are addressed by their position in the count (`index`, 0-based) as before. */
export async function saveCount(_ctx: Ctx, id: string, counted: { index: number; countedQtyMilli: number | null }[]) {
  return inTransaction(async (tx) => {
    // Lock the count row so a concurrent post cannot slip between the check and the line updates.
    const c = await tx.stockCount.findFirst({ where: { id, status: 'draft' }, include: LINES });
    if (!c) throw new AppError('INVALID_STATE', 'Only draft counts can be edited');
    await tx.stockCount.update({ where: { id }, data: { updatedAt: new Date() } });
    for (const x of counted) {
      const line = c.lines[x.index];
      if (!line) continue;
      if (x.countedQtyMilli != null && (!Number.isSafeInteger(x.countedQtyMilli) || x.countedQtyMilli < 0)) throw new AppError('VALIDATION_FAILED', 'Counted quantity cannot be negative');
      await tx.stockCountLine.update({ where: { id: line.id }, data: { countedQtyMilli: x.countedQtyMilli } });
    }
    const after = await tx.stockCount.findFirst({ where: { id, status: 'draft' }, include: LINES });
    if (!after) throw new AppError('INVALID_STATE', 'Only draft counts can be edited');
    return withLines(after);
  });
}

/** Posts the differences between counted and system quantity as one adjustment. */
export async function postCount(ctx: Ctx, id: string) {
  return inTransaction(async (tx) => {
    const r = await tx.stockCount.updateMany({ where: { id, status: 'draft' }, data: { status: 'posted', postedBy: ctx.userId } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This count is already posted');
    const c = (await tx.stockCount.findUnique({ where: { id }, include: LINES }))!;
    const diffs = c.lines
      .filter((l) => l.countedQtyMilli != null && l.countedQtyMilli !== l.systemQtyMilli)
      .map((l) => ({ productId: l.productId, qtyMilli: (l.countedQtyMilli ?? 0) - l.systemQtyMilli, batchId: l.batchId ?? undefined }));
    if (!diffs.length) return { count: withLines(c), adjustment: null };
    const adjustment = await createAdjustment(ctx, { warehouseId: c.warehouseId, reason: 'count', note: `Physical count ${c.number}`, lines: diffs });
    const updated = await tx.stockCount.update({ where: { id }, data: { adjustmentId: adjustment.id }, include: LINES });
    return { count: withLines(updated), adjustment };
  });
}

export { notFound };
