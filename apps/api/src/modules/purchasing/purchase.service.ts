import { calculateDocument, stateCodeOf, type CalcLineInput, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawExecute } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { requireTenant } from '../../lib/tenant-context';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { moveStock, receiveSerials, updateAverageCost, upsertBatch } from '../inventory/stock.service';
import { branchContext } from '../sales/sales.service';
import { PAYMENT_INCLUDE, purchaseReceiptOut, RECEIPT_INCLUDE, supplierColumns, supplierPaymentOut } from './views';

export interface PurchaseLineInput {
  productId: string;
  qtyMilli: number;
  freeQtyMilli?: number;
  unitPriceMinor: number;
  discountRate?: number;
  taxRate?: number;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  mrpMinor?: number;
  salePriceMinor?: number;
  serialNos?: string[];
}

export interface ReceiptInput {
  supplierId: string;
  branchId: string;
  warehouseId?: string;
  supplierInvoiceNo?: string;
  supplierInvoiceDate?: string;
  purchaseOrderId?: string;
  lines: PurchaseLineInput[];
  paid?: { method: string; amountMinor: number; reference?: string };
  note?: string;
  idempotencyKey?: string;
}

async function supplierContext(supplierId: string, sellerState?: string | null) {
  const supplier = await db().supplier.findFirst({ where: { id: supplierId, archivedAt: null } });
  if (!supplier) throw notFound('Supplier');
  const supState = supplier.stateCode ?? stateCodeOf(supplier.gstin ?? undefined);
  return { supplier, interState: Boolean(supState && sellerState && supState !== sellerState) };
}

/** A goods receipt or debit note in the API shape. */
export async function loadPurchaseReceipt(id: string) {
  const rc = await db().purchaseReceipt.findUnique({ where: { id }, include: RECEIPT_INCLUDE });
  return rc ? purchaseReceiptOut(rc) : null;
}

/**
 * Goods receipt with the supplier's bill: stock comes in (batches, expiry, serials), average cost is
 * updated from the taxable value, input GST is claimed and the supplier is credited.
 */
export async function createReceipt(ctx: Ctx, input: ReceiptInput) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add the items received');
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.purchaseReceipt.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadPurchaseReceipt(existing.id))!;
    }
    const { branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);
    const { supplier, interState } = await supplierContext(input.supplierId, sellerState);
    const products = new Map((await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } })).map((p) => [p.id, p]));

    const calcLines: CalcLineInput[] = input.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
      if (p.tracking === 'batch' && !l.batchNo?.trim()) throw new AppError('VALIDATION_FAILED', `Enter the batch number for ${p.name}`, { fields: { [`lines.${i}.batchNo`]: 'Required' } });
      if (p.kind === 'medicine' && !l.expiryDate) throw new AppError('VALIDATION_FAILED', `Enter the expiry date for ${p.name}`, { fields: { [`lines.${i}.expiryDate`]: 'Required' } });
      const whole = wholeQtyError(p, l.qtyMilli) ?? wholeQtyError(p, l.freeQtyMilli ?? 0);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      if (p.tracking === 'serial' && (l.serialNos?.length ?? 0) * 1000 !== l.qtyMilli + (l.freeQtyMilli ?? 0)) throw new AppError('VALIDATION_FAILED', `Enter one serial number per unit of ${p.name}`, { fields: { [`lines.${i}.serialNos`]: 'Serial count must match quantity' } });
      return { qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: l.discountRate, taxRate: l.taxRate ?? p.taxRate ?? 0, cessRate: p.cessRate ?? 0, priceIncludesTax: false };
    });
    let calc;
    try {
      calc = calculateDocument(calcLines, { interState, roundToRupee: ctx.settings.roundToRupee });
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message);
    }

    const po = input.purchaseOrderId ? await tx.purchaseOrder.findFirst({ where: { id: input.purchaseOrderId, supplierId: supplier.id }, include: { lines: { orderBy: { lineNo: 'asc' } } } }) : null;
    // Receipts against one order queue on its row, so the received quantities and the status are decided one at a time.
    if (po) await tx.$queryRaw(Prisma.sql`SELECT id FROM purchase_orders WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${po.id}::uuid FOR UPDATE`);
    if (input.purchaseOrderId) {
      if (!po) throw notFound('Purchase order');
      if (!['approved', 'partially_received'].includes(po.status)) throw new AppError('INVALID_STATE', 'Only approved purchase orders can be received');
    }

    const number = await nextNumber('GRN', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const receiptId = newId();
    const ref = { kind: 'purchase_receipt', id: receiptId, number };
    let stockValue = 0;
    let expenseValue = 0;
    const lines = [];
    for (const [i, l] of input.lines.entries()) {
      const p = products.get(l.productId)!;
      const c = calc.lines[i]!;
      const totalQty = l.qtyMilli + (l.freeQtyMilli ?? 0);
      const unitCost = Math.round((c.taxableMinor * 1000) / totalQty);
      const stocked = p.kind !== 'service' && p.trackInventory;
      if (stocked) {
        await updateAverageCost(ctx, p.id, totalQty, unitCost);
        let batchId: string | undefined;
        if (p.tracking === 'batch') {
          const b = await upsertBatch(ctx, p.id, { batchNo: l.batchNo!, expiryDate: l.expiryDate ? new Date(l.expiryDate) : null, mfgDate: l.mfgDate ? new Date(l.mfgDate) : null, mrpMinor: l.mrpMinor, costMinor: unitCost });
          batchId = b.id;
        }
        const serials = p.tracking === 'serial' ? await receiveSerials(ctx, p.id, warehouse.id, l.serialNos ?? [], unitCost, { receiptId, number, supplierName: supplier.name }) : undefined;
        await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, batchId, qtyMilli: totalQty, type: 'purchase', unitCostMinor: unitCost, ref, serialNos: serials });
        stockValue += c.taxableMinor;
      } else expenseValue += c.taxableMinor;
      const priceUpdate: { mrpMinor?: number; salePriceMinor?: number } = {};
      if (l.mrpMinor) priceUpdate.mrpMinor = l.mrpMinor;
      if (l.salePriceMinor) priceUpdate.salePriceMinor = l.salePriceMinor;
      if (Object.keys(priceUpdate).length) await tx.product.update({ where: { id: p.id }, data: priceUpdate });
      lines.push({
        lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, hsn: p.hsn, unit: p.unit, qtyMilli: l.qtyMilli, freeQtyMilli: l.freeQtyMilli ?? 0, unitPriceMinor: l.unitPriceMinor,
        discountRate: l.discountRate, cessRate: p.cessRate ?? 0, priceIncludesTax: false, ...c,
        batchNo: l.batchNo?.trim().toUpperCase(), expiryDate: l.expiryDate ? new Date(l.expiryDate) : undefined, mfgDate: l.mfgDate ? new Date(l.mfgDate) : undefined,
        mrpMinor: l.mrpMinor, salePriceMinor: l.salePriceMinor, serialNos: l.serialNos?.map((x) => x.trim().toUpperCase()) ?? [],
      });
      // The received quantity counts against the first order line for this item.
      const poLine = po?.lines.find((x) => x.productId === p.id);
      if (poLine) await tx.purchaseOrderLine.update({ where: { id: poLine.id }, data: { receivedQtyMilli: { increment: l.qtyMilli } } });
    }
    if (po) {
      const after = await tx.purchaseOrderLine.findMany({ where: { orderId: po.id }, select: { qtyMilli: true, receivedQtyMilli: true } });
      const done = after.every((x) => x.receivedQtyMilli >= x.qtyMilli);
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: done ? 'received' : 'partially_received' } });
    }

    const paid = input.paid && input.paid.amountMinor > 0 ? Math.min(input.paid.amountMinor, calc.totalMinor) : 0;
    const due = new Date(Date.now() + supplier.paymentTermsDays * 86_400_000);
    await tx.purchaseReceipt.create({
      data: {
        id: receiptId, number, kind: 'receipt', supplierId: supplier.id, ...supplierColumns(supplier),
        supplierInvoiceNo: input.supplierInvoiceNo, supplierInvoiceDate: input.supplierInvoiceDate ? new Date(input.supplierInvoiceDate) : undefined,
        purchaseOrderId: input.purchaseOrderId, branchId: branch.id, warehouseId: warehouse.id, interState,
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        paidMinor: paid, balanceMinor: calc.totalMinor - paid, dueDate: due, note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId,
        lines: { create: lines },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
      },
    });

    const party = { type: 'supplier' as const, id: supplier.id };
    await postJournal(ctx, {
      memo: `Purchase ${number} from ${supplier.name}${input.supplierInvoiceNo ? ` (bill ${input.supplierInvoiceNo})` : ''}`, source: ref, postingKey: `purchase:${receiptId}`, branchId: branch.id,
      lines: [
        { account: '1200', debit: stockValue }, { account: '6500', debit: expenseValue },
        { account: '1301', debit: calc.cgstMinor }, { account: '1302', debit: calc.sgstMinor }, { account: '1303', debit: calc.igstMinor }, { account: '1304', debit: calc.cessMinor },
        { account: '6400', debit: calc.roundOffMinor },
        { account: '2000', credit: calc.totalMinor, party },
      ],
    });
    if (paid > 0) {
      await postJournal(ctx, { memo: `Paid on purchase ${number}`, source: ref, postingKey: `purchase-paid:${receiptId}`, branchId: branch.id, lines: [{ account: '2000', debit: paid, party }, { account: METHOD_ACCOUNT[input.paid!.method] ?? '1000', credit: paid }] });
    }
    return (await loadPurchaseReceipt(receiptId))!;
  });
}

/** Returns goods to the supplier (debit note): stock out, input tax and payable reduced. */
export async function createPurchaseReturn(ctx: Ctx, receiptId: string, input: { lines: { index: number; qtyMilli: number }[]; reason: string }) {
  return inTransaction(async (tx) => {
    const rc = await tx.purchaseReceipt.findFirst({ where: { id: receiptId, kind: 'receipt', status: 'posted' }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!rc) throw notFound('Goods receipt');
    const products = new Map((await tx.product.findMany({ where: { id: { in: rc.lines.map((l) => l.productId) } } })).map((p) => [p.id, p]));
    const calcLines: CalcLineInput[] = [];
    const picked = input.lines.map((r) => {
      const l = rc.lines[r.index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${r.index + 1} does not exist`);
      const left = l.qtyMilli - l.returnedQtyMilli;
      if (r.qtyMilli <= 0 || r.qtyMilli > left) throw new AppError('VALIDATION_FAILED', `You can return at most ${left / 1000} of ${l.name}`);
      calcLines.push({ qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: l.discountRate ?? undefined, taxRate: l.taxRate, cessRate: l.cessRate, priceIncludesTax: false });
      return { r, l };
    });
    if (!picked.length) throw new AppError('VALIDATION_FAILED', 'Choose the items being returned');
    const calc = calculateDocument(calcLines, { interState: rc.interState, roundToRupee: ctx.settings.roundToRupee });
    const number = await nextNumber('DN', { fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'purchase_return', id, number };
    const { branchId, warehouseId } = rc;
    let stockValue = 0;
    const lines = [];
    for (const [i, { r, l }] of picked.entries()) {
      const p = products.get(l.productId);
      const c = calc.lines[i]!;
      if (p && p.kind !== 'service' && p.trackInventory) {
        const batchId = l.batchNo ? (await tx.batch.findFirst({ where: { productId: p.id, batchNo: l.batchNo }, select: { id: true } }))?.id : undefined;
        let serials: string[] | undefined;
        if (l.serialNos.length) {
          const n = r.qtyMilli / 1000;
          const candidates = await tx.serial.findMany({ where: { productId: p.id, serialNo: { in: l.serialNos }, status: 'in_stock', warehouseId }, take: n, orderBy: { serialNo: 'asc' } });
          if (candidates.length < n) throw new AppError('INVALID_STATE', `Only ${candidates.length} of these serials are still in stock`);
          // Conditional on still being in stock: a concurrent sale of one of them makes the count short.
          const moved = await tx.serial.updateMany({ where: { id: { in: candidates.map((x) => x.id) }, status: 'in_stock' }, data: { status: 'returned_to_supplier' } });
          if (moved.count !== candidates.length) throw new AppError('CONFLICT', 'Some of these serials were sold meanwhile. Reload and try again.');
          serials = candidates.map((x) => x.serialNo);
        }
        await moveStock(ctx, { productId: p.id, warehouseId, branchId, batchId, qtyMilli: -r.qtyMilli, type: 'purchase_return', unitCostMinor: Math.round((c.taxableMinor * 1000) / r.qtyMilli), ref, serialNos: serials, allowNegative: false, productName: p.name });
        stockValue += c.taxableMinor;
      }
      const guard = await tx.purchaseReceiptLine.updateMany({ where: { id: l.id, returnedQtyMilli: { lte: l.qtyMilli - r.qtyMilli } }, data: { returnedQtyMilli: { increment: r.qtyMilli } } });
      if (guard.count !== 1) throw new AppError('INVALID_STATE', `${l.name} was already returned`);
      lines.push({ lineNo: i + 1, productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, cessRate: l.cessRate, priceIncludesTax: false, ...c, batchNo: l.batchNo });
    }
    await tx.purchaseReceipt.create({
      data: {
        id, number, kind: 'return', supplierId: rc.supplierId, supplierName: rc.supplierName, supplierPhone: rc.supplierPhone, supplierGstin: rc.supplierGstin, supplierStateCode: rc.supplierStateCode,
        originalReceiptId: rc.id, branchId, warehouseId, interState: rc.interState,
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        note: input.reason, createdBy: ctx.userId,
        lines: { create: lines },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
      },
    });
    await postJournal(ctx, {
      memo: `Purchase return ${number} against ${rc.number}`, source: ref, postingKey: `purchase-return:${id}`, branchId,
      lines: [
        { account: '2000', debit: calc.totalMinor, party: { type: 'supplier', id: rc.supplierId } },
        { account: '1200', credit: stockValue }, { account: '6500', credit: calc.taxableMinor - stockValue },
        { account: '1301', credit: calc.cgstMinor }, { account: '1302', credit: calc.sgstMinor }, { account: '1303', credit: calc.igstMinor }, { account: '1304', credit: calc.cessMinor },
        { account: '6400', credit: calc.roundOffMinor },
      ],
    });
    // The debit note reduces what we owe on the original bill (never below zero), in one statement.
    const orgId = requireTenant().organizationId;
    await rawExecute(Prisma.sql`
      UPDATE purchase_receipts SET "balanceMinor" = "balanceMinor" - LEAST(${calc.totalMinor}::bigint, GREATEST("balanceMinor", 0)), "updatedAt" = now()
      WHERE "organizationId" = ${orgId}::uuid AND id = ${rc.id}::uuid`);
    return (await loadPurchaseReceipt(id))!;
  });
}

/** Pays a supplier, settling their oldest open bills first. */
export async function paySupplier(ctx: Ctx, input: { supplierId: string; amountMinor: number; method: string; reference?: string; note?: string }) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!['cash', 'bank', 'upi', 'card', 'other'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how you paid');
  return inTransaction(async (tx) => {
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) throw notFound('Supplier');
    const open = await tx.purchaseReceipt.findMany({ where: { supplierId: supplier.id, kind: 'receipt', balanceMinor: { gt: 0 }, status: 'posted' }, orderBy: [{ date: 'asc' }, { id: 'asc' }], select: { id: true, number: true, balanceMinor: true } });
    let left = input.amountMinor;
    const allocations = [];
    for (const b of open) {
      if (left <= 0) break;
      const take = Math.min(left, b.balanceMinor);
      // Conditional on the balance still covering this share, so two payments cannot both settle it.
      const r = await tx.purchaseReceipt.updateMany({ where: { id: b.id, balanceMinor: { gte: take } }, data: { balanceMinor: { decrement: take }, paidMinor: { increment: take } } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Bill ${b.number} was paid by someone else meanwhile. Reload and try again.`);
      allocations.push({ receiptId: b.id, number: b.number, amountMinor: take });
      left -= take;
    }
    const number = await nextNumber('PAY', { fyStartMonth: ctx.settings.fyStartMonth });
    const pay = await tx.supplierPayment.create({
      data: { number, supplierId: supplier.id, amountMinor: input.amountMinor, method: input.method as 'cash', reference: input.reference, note: input.note, createdBy: ctx.userId, allocations: { create: allocations } },
    });
    await postJournal(ctx, {
      memo: `Payment ${number} to ${supplier.name}`, source: { kind: 'supplier_payment', id: pay.id, number }, postingKey: `supplier-payment:${pay.id}`,
      lines: [{ account: '2000', debit: input.amountMinor, party: { type: 'supplier', id: supplier.id } }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
    });
    return supplierPaymentOut((await tx.supplierPayment.findUnique({ where: { id: pay.id }, include: PAYMENT_INCLUDE }))!);
  });
}
