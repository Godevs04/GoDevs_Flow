/**
 * Quarantine. Goods put aside for a check stay on hand and in the books, but are reserved, so no sale, transfer or job can take
 * them. Somebody who may approve then decides: back on the shelf, written off, or back to the supplier. A whole batch can be
 * kept back or recalled as well, wherever its stock is.
 */
import { needsWholeQty, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { createPurchaseReturn } from '../purchasing/purchase.service';
import { createAdjustment } from './operations.service';
import { endHolds, reserve } from './reservations.service';
import { warehouseOf } from './stock.service';

export interface HoldInput { warehouseId: string; productId: string; batchId?: string | null; qtyMilli: number; reason: string; ref?: { kind: string; id: string; number: string }; idempotencyKey?: string }

export async function createHold(ctx: Ctx, input: HoldInput) {
  return inTransaction(async (tx) => {
    const wh = await warehouseOf(ctx, input.warehouseId);
    const p = await tx.product.findUnique({ where: { id: input.productId } });
    if (!p || p.kind === 'service' || !p.trackInventory) throw new AppError('VALIDATION_FAILED', 'Only goods kept in stock can be put aside', { fields: { productId: 'Not a stock item' } });
    if (p.tracking === 'serial') throw new AppError('VALIDATION_FAILED', `${p.name} has serial numbers. Mark the number as damaged with an adjustment instead.`, { fields: { productId: 'Has serial numbers' } });
    if (p.tracking === 'batch' && !input.batchId) throw new AppError('VALIDATION_FAILED', `Choose the batch of ${p.name}`, { fields: { batchId: 'Required' } });
    if (input.batchId && !(await tx.batch.findFirst({ where: { id: input.batchId, productId: p.id }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', `Batch not found for ${p.name}`, { fields: { batchId: 'Not found' } });
    const whole = needsWholeQty(p) ? wholeQtyError(p, input.qtyMilli) : null;
    if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { qtyMilli: 'Whole number' } });
    const branch = await tx.branch.findUnique({ where: { id: wh.branchId }, select: { code: true } });
    const number = await nextNumber('QH', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    await reserve(ctx, { kind: 'quality_hold', holderId: id, label: `quarantine ${number}`, warehouseId: wh.id, productId: p.id, qtyMilli: input.qtyMilli, productName: p.name, batchId: input.batchId });
    return tx.stockHold.create({ data: {
      id, number, productId: p.id, warehouseId: wh.id, branchId: wh.branchId, batchId: input.batchId ?? null, qtyMilli: input.qtyMilli, reason: input.reason,
      refKind: input.ref?.kind, refId: input.ref?.id, refNumber: input.ref?.number, createdBy: ctx.userId, idempotencyKey: input.idempotencyKey,
    } });
  });
}

export type HoldDecision =
  | { action: 'release'; note?: string }
  | { action: 'write_off'; reason: 'damage' | 'expiry' | 'wastage' | 'other'; note?: string }
  | { action: 'return_to_supplier'; receiptId: string; note?: string };

/** Ends a hold once. The write-off and the debit note are the ordinary documents, so stock and accounts stay with their own rules. */
export async function decideHold(ctx: Ctx, id: string, d: HoldDecision) {
  return inTransaction(async (tx) => {
    const to = d.action === 'release' ? 'released' : d.action === 'write_off' ? 'written_off' : 'returned_to_supplier';
    const done = await tx.stockHold.updateMany({ where: { id, status: 'open' }, data: { status: to, decidedAt: new Date(), decidedBy: ctx.userId, decisionNote: d.note ?? null } });
    if (done.count !== 1) throw new AppError('INVALID_STATE', 'This was already decided');
    const h = (await tx.stockHold.findUnique({ where: { id }, include: { batch: true, product: { select: { name: true } } } }))!;
    if (d.action === 'release' && h.batch) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      if (h.batch.expiryDate && h.batch.expiryDate < today) throw new AppError('INVALID_STATE', `Batch ${h.batch.batchNo} has expired. Write it off or return it to the supplier.`);
      if (h.batch.status !== 'active') throw new AppError('INVALID_STATE', `Batch ${h.batch.batchNo} as a whole is still kept back. Release the batch first.`);
    }
    await endHolds(ctx, id, d.action === 'release' ? 'released' : 'consumed');
    let result: { kind: string; id: string; number: string } | null = null;
    if (d.action === 'write_off') {
      const a = await createAdjustment(ctx, { warehouseId: h.warehouseId, reason: d.reason, note: `Quarantine ${h.number}: ${d.note ?? h.reason}`, lines: [{ productId: h.productId, qtyMilli: -h.qtyMilli, batchId: h.batchId ?? undefined }] });
      result = { kind: 'stock_adjustment', id: a.id, number: a.number };
    } else if (d.action === 'return_to_supplier') {
      const rc = await tx.purchaseReceipt.findFirst({ where: { id: d.receiptId, kind: 'receipt', status: 'posted', branchId: h.branchId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
      if (!rc) throw notFound('Goods receipt');
      if (rc.warehouseId !== h.warehouseId) throw new AppError('INVALID_STATE', `${rc.number} came into another stock location. Transfer the goods there first.`);
      let left = h.qtyMilli;
      const lines = rc.lines.flatMap((l, index) => {
        if (l.productId !== h.productId || (h.batch && l.batchNo !== h.batch.batchNo)) return [];
        const take = Math.min(left, l.qtyMilli - l.returnedQtyMilli);
        left -= Math.max(0, take);
        return take > 0 ? [{ index, qtyMilli: take }] : [];
      });
      if (left > 0) throw new AppError('INVALID_STATE', `${rc.number} has only ${(h.qtyMilli - left) / 1000} of ${h.product.name}${h.batch ? ` in batch ${h.batch.batchNo}` : ''} left to return. Choose another receipt, or write it off.`);
      const dn = await createPurchaseReturn(ctx, rc.id, { lines, reason: `Quarantine ${h.number}: ${d.note ?? h.reason}` });
      result = { kind: 'purchase_return', id: dn.id, number: dn.number };
    }
    return tx.stockHold.update({ where: { id }, data: result ? { resultKind: result.kind, resultId: result.id, resultNumber: result.number } : {} });
  });
}

/** Receipts these goods may have come from, newest first, with what can still be returned on each. */
export async function receiptsFor(h: { productId: string; warehouseId: string; batchNo?: string | null }) {
  const rows = await db().purchaseReceipt.findMany({
    where: { kind: 'receipt', status: 'posted', warehouseId: h.warehouseId, lines: { some: { productId: h.productId, ...(h.batchNo ? { batchNo: h.batchNo } : {}) } } },
    select: { id: true, number: true, date: true, supplierName: true, supplierInvoiceNo: true, lines: { where: { productId: h.productId, ...(h.batchNo ? { batchNo: h.batchNo } : {}) }, select: { qtyMilli: true, returnedQtyMilli: true } } },
    orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 20,
  });
  return rows.map(({ lines, ...r }) => ({ ...r, leftMilli: lines.reduce((a, l) => a + l.qtyMilli - l.returnedQtyMilli, 0) })).filter((r) => r.leftMilli > 0);
}

/** Keeps a whole batch back, recalls it, or lets it go again. It counts from the next sale on, at every branch. */
export async function setBatchStatus(ctx: Ctx, batchId: string, input: { status: 'active' | 'quarantined' | 'recalled'; reason: string }, mine?: string[]) {
  return inTransaction(async (tx) => {
    const before = await tx.batch.findUnique({ where: { id: batchId } });
    if (!before) throw notFound('Batch');
    if (before.status === input.status) throw new AppError('INVALID_STATE', 'The batch already has this status');
    // It counts at every branch. Who sees only some of them may stop goods they have or had, and release only what no other branch holds.
    if (mine) {
      const at = await tx.stockBalance.findMany({ where: { batchId }, select: { warehouseId: true, qtyMilli: true } });
      if (input.status === 'active' ? at.some((x) => x.qtyMilli !== 0 && !mine.includes(x.warehouseId)) : !at.some((x) => mine.includes(x.warehouseId))) throw new AppError('FORBIDDEN', 'This batch is at a branch you have no access to. Ask somebody who sees all branches.', { allBranches: true });
    }
    const n = await tx.batch.updateMany({ where: { id: batchId, status: before.status }, data: { status: input.status, statusReason: input.reason, statusAt: new Date(), statusBy: ctx.userId } });
    if (n.count !== 1) throw new AppError('CONFLICT', 'The batch changed meanwhile. Reload and try again.');
    return { before, batch: (await tx.batch.findUnique({ where: { id: batchId } }))! };
  });
}

/** Where a batch came from, where it is, and which bills it went out on. */
export async function traceBatch(batchId: string, o: { warehouseIds: string[]; branchIds?: string[]; buyers: boolean; purchases: boolean }) {
  const batch = await db().batch.findUnique({ where: { id: batchId }, include: { product: { select: { id: true, name: true, sku: true, unit: true } }, supplier: { select: { id: true, name: true } } } });
  if (!batch) throw notFound('Batch');
  const branch = o.branchIds ? { branchId: { in: o.branchIds } } : {};
  const [stock, holds, receipts, sold] = await Promise.all([
    db().stockBalance.findMany({ where: { batchId, qtyMilli: { not: 0 }, warehouseId: { in: o.warehouseIds } }, select: { warehouseId: true, qtyMilli: true, warehouse: { select: { name: true } } } }),
    db().stockHold.findMany({ where: { batchId, warehouseId: { in: o.warehouseIds } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    o.purchases ? db().purchaseReceipt.findMany({ where: { kind: 'receipt', status: 'posted', ...branch, lines: { some: { productId: batch.productId, batchNo: batch.batchNo } } }, select: { id: true, number: true, date: true, supplierName: true, supplierInvoiceNo: true }, orderBy: { date: 'desc' }, take: 50 }) : [],
    o.buyers ? db().salesInvoiceLineBatch.findMany({
      where: { batchId, line: { invoice: { kind: 'invoice', status: { not: 'void' }, ...branch } } }, take: 1000, orderBy: { id: 'desc' },
      select: { qtyMilli: true, line: { select: { returnedQtyMilli: true, invoice: { select: { id: true, number: true, date: true, customerName: true, customerPhone: true } } } } },
    }) : [],
  ]);
  return {
    batch, stock: stock.map((s) => ({ warehouseId: s.warehouseId, warehouseName: s.warehouse.name, qtyMilli: s.qtyMilli })), holds, receipts,
    bills: sold.map((s) => ({ ...s.line.invoice, qtyMilli: s.qtyMilli, someReturned: s.line.returnedQtyMilli > 0 })),
  };
}
