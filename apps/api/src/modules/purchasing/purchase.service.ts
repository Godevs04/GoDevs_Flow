import { Types } from 'mongoose';
import { calculateDocument, stateCodeOf, type CalcLineInput, wholeQtyError } from '@godevsflow/shared/billing';
import { AppError, notFound } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { nextNumber } from '../../lib/sequence';
import { Product, PurchaseOrder, PurchaseReceipt, Serial, Supplier, SupplierPayment } from '../../models/business';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { branchContext } from '../sales/sales.service';
import { moveStock, receiveSerials, updateAverageCost, upsertBatch } from '../inventory/stock.service';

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

async function supplierContext(ctx: Ctx, supplierId: string, sellerState?: string) {
  const supplier = await Supplier.findOne({ _id: supplierId, archivedAt: null }, null, { session: ctx.session }).lean();
  if (!supplier) throw notFound('Supplier');
  const supState = supplier.stateCode ?? stateCodeOf(supplier.gstin);
  return { supplier, interState: Boolean(supState && sellerState && supState !== sellerState) };
}

/**
 * Goods receipt with the supplier's bill: stock comes in (batches, expiry, serials), average cost is
 * updated from the taxable value, input GST is claimed and the supplier is credited.
 */
export async function createReceipt(ctx: Ctx, input: ReceiptInput) {
  const { session } = ctx;
  if (input.idempotencyKey) {
    const existing = await PurchaseReceipt.findOne({ idempotencyKey: input.idempotencyKey }, null, { session }).lean();
    if (existing) return existing;
  }
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add the items received');
  const { branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);
  const { supplier, interState } = await supplierContext(ctx, input.supplierId, sellerState);
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));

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

  if (input.purchaseOrderId) {
    const po = await PurchaseOrder.findOne({ _id: input.purchaseOrderId, supplierId: supplier._id }, null, { session }).lean();
    if (!po) throw notFound('Purchase order');
    if (!['approved', 'partially_received'].includes(po.status)) throw new AppError('INVALID_STATE', 'Only approved purchase orders can be received');
  }

  const number = await nextNumber(session, 'GRN', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
  const receiptId = new Types.ObjectId();
  const ref = { kind: 'purchase_receipt', id: receiptId, number };
  let stockValue = 0;
  let expenseValue = 0;
  const lines = [];
  for (const [i, l] of input.lines.entries()) {
    const p = products.get(l.productId)!;
    const c = calc.lines[i]!;
    const totalQty = l.qtyMilli + (l.freeQtyMilli ?? 0);
    const unitCost = Math.round((c.taxableMinor * 1000) / totalQty);
    const stocked = p.kind !== 'service' && p.trackInventory !== false;
    if (stocked) {
      await updateAverageCost(ctx, p._id, totalQty, unitCost);
      let batchId: Types.ObjectId | undefined;
      if (p.tracking === 'batch') {
        const b = await upsertBatch(ctx, p._id, { batchNo: l.batchNo!, expiryDate: l.expiryDate ? new Date(l.expiryDate) : null, mfgDate: l.mfgDate ? new Date(l.mfgDate) : null, mrpMinor: l.mrpMinor, costMinor: unitCost });
        batchId = b._id;
      }
      const serials = p.tracking === 'serial' ? await receiveSerials(ctx, p._id, warehouse._id, l.serialNos ?? [], unitCost, { receiptId, number, supplierName: supplier.name }) : undefined;
      await moveStock(ctx, { productId: p._id, warehouseId: warehouse._id, branchId: branch._id, batchId, qtyMilli: totalQty, type: 'purchase', unitCostMinor: unitCost, ref, serialNos: serials });
      stockValue += c.taxableMinor;
    } else expenseValue += c.taxableMinor;
    const priceUpdate: Record<string, number> = {};
    if (l.mrpMinor) priceUpdate.mrpMinor = l.mrpMinor;
    if (l.salePriceMinor) priceUpdate.salePriceMinor = l.salePriceMinor;
    if (Object.keys(priceUpdate).length) await Product.updateOne({ _id: p._id }, { $set: priceUpdate }, { session });
    lines.push({
      productId: p._id, name: p.name, sku: p.sku, hsn: p.hsn, unit: p.unit, qtyMilli: l.qtyMilli, freeQtyMilli: l.freeQtyMilli ?? 0, unitPriceMinor: l.unitPriceMinor,
      discountRate: l.discountRate, cessRate: p.cessRate, priceIncludesTax: false, ...c,
      batchNo: l.batchNo?.trim().toUpperCase(), expiryDate: l.expiryDate ? new Date(l.expiryDate) : undefined, mfgDate: l.mfgDate ? new Date(l.mfgDate) : undefined,
      mrpMinor: l.mrpMinor, salePriceMinor: l.salePriceMinor, serialNos: l.serialNos?.map((s) => s.trim().toUpperCase()),
    });
    if (input.purchaseOrderId) {
      await PurchaseOrder.updateOne({ _id: input.purchaseOrderId, 'lines.productId': p._id }, { $inc: { 'lines.$.receivedQtyMilli': l.qtyMilli } }, { session });
    }
  }
  if (input.purchaseOrderId) {
    const po = await PurchaseOrder.findById(input.purchaseOrderId, null, { session }).lean();
    const done = po!.lines.every((l) => (l.receivedQtyMilli ?? 0) >= (l.qtyMilli ?? 0));
    await PurchaseOrder.updateOne({ _id: po!._id }, { $set: { status: done ? 'received' : 'partially_received' } }, { session });
  }

  const paid = input.paid && input.paid.amountMinor > 0 ? Math.min(input.paid.amountMinor, calc.totalMinor) : 0;
  const due = new Date(Date.now() + (supplier.paymentTermsDays ?? 0) * 86_400_000);
  const [rc] = await PurchaseReceipt.create([{
    _id: receiptId, number, kind: 'receipt', supplierId: supplier._id,
    supplier: { name: supplier.name, phone: supplier.phone, gstin: supplier.gstin, stateCode: supplier.stateCode },
    supplierInvoiceNo: input.supplierInvoiceNo, supplierInvoiceDate: input.supplierInvoiceDate ? new Date(input.supplierInvoiceDate) : undefined,
    purchaseOrderId: input.purchaseOrderId, branchId: branch._id, warehouseId: warehouse._id, interState, lines,
    subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
    igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor, taxSummary: calc.taxSummary,
    paidMinor: paid, balanceMinor: calc.totalMinor - paid, dueDate: due, note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId,
  }], { session });

  const party = { type: 'supplier' as const, id: supplier._id };
  await postJournal(ctx, {
    memo: `Purchase ${number} from ${supplier.name}${input.supplierInvoiceNo ? ` (bill ${input.supplierInvoiceNo})` : ''}`, source: ref, postingKey: `purchase:${receiptId}`, branchId: branch._id,
    lines: [
      { account: '1200', debit: stockValue }, { account: '6500', debit: expenseValue },
      { account: '1301', debit: calc.cgstMinor }, { account: '1302', debit: calc.sgstMinor }, { account: '1303', debit: calc.igstMinor }, { account: '1304', debit: calc.cessMinor },
      { account: '6400', debit: calc.roundOffMinor },
      { account: '2000', credit: calc.totalMinor, party },
    ],
  });
  if (paid > 0) {
    await postJournal(ctx, { memo: `Paid on purchase ${number}`, source: ref, postingKey: `purchase-paid:${receiptId}`, lines: [{ account: '2000', debit: paid, party }, { account: METHOD_ACCOUNT[input.paid!.method] ?? '1000', credit: paid }] });
  }
  return (await PurchaseReceipt.findById(rc!._id, null, { session: ctx.session }).lean())!;
}

/** Returns goods to the supplier (debit note): stock out, input tax and payable reduced. */
export async function createPurchaseReturn(ctx: Ctx, receiptId: Types.ObjectId, input: { lines: { index: number; qtyMilli: number }[]; reason: string }) {
  const { session } = ctx;
  const rc = await PurchaseReceipt.findOne({ _id: receiptId, kind: 'receipt', status: 'posted' }, null, { session }).lean();
  if (!rc) throw notFound('Goods receipt');
  const products = new Map((await Product.find({ _id: { $in: rc.lines.map((l) => l.productId) } }, null, { session }).lean()).map((p) => [String(p._id), p]));
  const calcLines: CalcLineInput[] = [];
  const picked = input.lines.map((r) => {
    const l = rc.lines[r.index];
    if (!l) throw new AppError('VALIDATION_FAILED', `Line ${r.index + 1} does not exist`);
    const left = (l.qtyMilli ?? 0) - (l.returnedQtyMilli ?? 0);
    if (r.qtyMilli <= 0 || r.qtyMilli > left) throw new AppError('VALIDATION_FAILED', `You can return at most ${left / 1000} of ${l.name}`);
    calcLines.push({ qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor ?? 0, discountRate: l.discountRate ?? undefined, taxRate: l.taxRate ?? 0, cessRate: l.cessRate ?? 0, priceIncludesTax: false });
    return { r, l };
  });
  if (!picked.length) throw new AppError('VALIDATION_FAILED', 'Choose the items being returned');
  const calc = calculateDocument(calcLines, { interState: rc.interState ?? false, roundToRupee: ctx.settings.roundToRupee });
  const number = await nextNumber(session, 'DN', { fyStartMonth: ctx.settings.fyStartMonth });
  const id = new Types.ObjectId();
  const ref = { kind: 'purchase_return', id, number };
  const branchId = rc.branchId as Types.ObjectId;
  const warehouseId = rc.warehouseId as Types.ObjectId;
  let stockValue = 0;
  const lines = [];
  for (const [i, { r, l }] of picked.entries()) {
    const p = products.get(String(l.productId));
    const c = calc.lines[i]!;
    if (p && p.kind !== 'service' && p.trackInventory !== false) {
      let batchId: Types.ObjectId | undefined;
      if (l.batchNo) batchId = (await (await import('../../models/business')).Batch.findOne({ productId: p._id, batchNo: l.batchNo }, { _id: 1 }, { session }).lean())?._id;
      let serials: string[] | undefined;
      if (l.serialNos?.length) {
        const n = r.qtyMilli / 1000;
        const candidates = await Serial.find({ productId: p._id, serialNo: { $in: l.serialNos }, status: 'in_stock', warehouseId }, null, { session }).limit(n).lean();
        if (candidates.length < n) throw new AppError('INVALID_STATE', `Only ${candidates.length} of these serials are still in stock`);
        serials = candidates.map((s) => s.serialNo);
        await Serial.updateMany({ _id: { $in: candidates.map((s) => s._id) } }, { $set: { status: 'returned_to_supplier' } }, { session });
      }
      await moveStock(ctx, { productId: p._id, warehouseId, branchId, batchId, qtyMilli: -r.qtyMilli, type: 'purchase_return', unitCostMinor: Math.round((c.taxableMinor * 1000) / r.qtyMilli), ref, serialNos: serials, allowNegative: false, productName: p.name });
      stockValue += c.taxableMinor;
    }
    const guard = await PurchaseReceipt.updateOne({ _id: rc._id, [`lines.${r.index}.returnedQtyMilli`]: { $lte: (l.qtyMilli ?? 0) - r.qtyMilli } }, { $inc: { [`lines.${r.index}.returnedQtyMilli`]: r.qtyMilli } }, { session });
    if (guard.modifiedCount !== 1) throw new AppError('INVALID_STATE', `${l.name} was already returned`);
    lines.push({ productId: l.productId, name: l.name, sku: l.sku, hsn: l.hsn, unit: l.unit, qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, cessRate: l.cessRate, priceIncludesTax: false, ...c, batchNo: l.batchNo });
  }
  const [dn] = await PurchaseReceipt.create([{
    _id: id, number, kind: 'return', supplierId: rc.supplierId, supplier: rc.supplier, originalReceiptId: rc._id, branchId, warehouseId, interState: rc.interState, lines,
    subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
    igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor, taxSummary: calc.taxSummary,
    note: input.reason, createdBy: ctx.userId,
  }], { session });
  await postJournal(ctx, {
    memo: `Purchase return ${number} against ${rc.number}`, source: ref, postingKey: `purchase-return:${id}`, branchId,
    lines: [
      { account: '2000', debit: calc.totalMinor, party: { type: 'supplier', id: rc.supplierId as Types.ObjectId } },
      { account: '1200', credit: stockValue }, { account: '6500', credit: calc.taxableMinor - stockValue },
      { account: '1301', credit: calc.cgstMinor }, { account: '1302', credit: calc.sgstMinor }, { account: '1303', credit: calc.igstMinor }, { account: '1304', credit: calc.cessMinor },
      { account: '6400', credit: calc.roundOffMinor },
    ],
  });
  // The debit note reduces what we owe on the original bill.
  await PurchaseReceipt.updateOne({ _id: rc._id }, { $inc: { balanceMinor: -Math.min(calc.totalMinor, rc.balanceMinor ?? 0) } }, { session });
  return (await PurchaseReceipt.findById(dn!._id, null, { session: ctx.session }).lean())!;
}

/** Pays a supplier, settling their oldest open bills first. */
export async function paySupplier(ctx: Ctx, input: { supplierId: string; amountMinor: number; method: string; reference?: string; note?: string }) {
  const { session } = ctx;
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!['cash', 'bank', 'upi', 'card', 'other'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how you paid');
  const supplier = await Supplier.findById(input.supplierId, null, { session }).lean();
  if (!supplier) throw notFound('Supplier');
  const open = await PurchaseReceipt.find({ supplierId: supplier._id, kind: 'receipt', balanceMinor: { $gt: 0 }, status: 'posted' }, null, { session }).sort({ date: 1 }).lean();
  let left = input.amountMinor;
  const allocations = [];
  for (const b of open) {
    if (left <= 0) break;
    const take = Math.min(left, b.balanceMinor ?? 0);
    await PurchaseReceipt.updateOne({ _id: b._id, balanceMinor: b.balanceMinor }, { $inc: { balanceMinor: -take, paidMinor: take } }, { session });
    allocations.push({ receiptId: b._id, number: b.number, amountMinor: take });
    left -= take;
  }
  const number = await nextNumber(session, 'PAY', { fyStartMonth: ctx.settings.fyStartMonth });
  const [pay] = await SupplierPayment.create([{ number, supplierId: supplier._id, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: input.note, allocations, createdBy: ctx.userId }], { session });
  await postJournal(ctx, {
    memo: `Payment ${number} to ${supplier.name}`, source: { kind: 'supplier_payment', id: pay!._id, number }, postingKey: `supplier-payment:${pay!._id}`,
    lines: [{ account: '2000', debit: input.amountMinor, party: { type: 'supplier', id: supplier._id } }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  return (await SupplierPayment.findById(pay!._id, null, { session: ctx.session }).lean())!;
}
