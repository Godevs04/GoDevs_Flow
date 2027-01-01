import { indiaDay, calculateDocument, lineTax, ordersInPlan, stateCodeOf, type CalcLineInput, type LineTax, type TaxedItem, mrpError, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawExecute } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { separatesInputGst } from '../../lib/gst';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { requireTenant } from '../../lib/tenant-context';
import { itemMrpProblem } from '../catalog/mrp';
import { boughtIn, loadPacks } from '../catalog/packs';
import { cashPaidOut, cashPutBack, type DrawerChoice } from '../sales/cash-drawer';
import { cancelCredit, returnCredit, startCredit } from '../accounting/gst-credit.service';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { moveStock, receiveSerials, shiftSerials, takeOutAtCost, updateAverageCost, upsertBatch } from '../inventory/stock.service';
import { branchContext, inCurrentGstMonth } from '../sales/sales.service';
import { noteSettled, oldBillsOut, openOldBills, reopenOld, type Settled, takeFromOld } from '../opening/old-bills';
import { assertNewDelivery, lockSupplierReceipts, type SeparateFrom } from './duplicates';
import { PAYMENT_INCLUDE, purchaseReceiptOut, RECEIPT_INCLUDE, supplierColumns, supplierPaymentOut } from './views';

export interface PurchaseLineInput {
  productId: string;
  /** In packs when `unitId` is given, like `freeQtyMilli` and the price. MRP and selling price stay per unit of the item. */
  qtyMilli: number;
  unitId?: string;
  freeQtyMilli?: number;
  unitPriceMinor: number;
  discountRate?: number;
  taxRate?: number;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  packedDate?: string;
  bestBeforeDate?: string;
  /** Came but was refused at the door, in the item's own unit: not in stock, not on the bill, still to come on the order. */
  rejectedQtyMilli?: number;
  rejectReason?: string;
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
  paid?: { method: string; amountMinor: number; reference?: string } & DrawerChoice;
  note?: string;
  idempotencyKey?: string;
  separateFrom?: SeparateFrom;
  /** Only for a business without credit at its own rate: these goods are sold on as they are, so their GST is credit after all. */
  gstForResale?: boolean;
  /** Produce bought from a farmer: the bill number is our own slip, and there is never an order. */
  farmGate?: boolean;
  alikeSupplierIds?: string[];
}

type Taxes = { taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number };
type TaxUse = 'credit' | 'cost';
/** What a line or a bill is worth in the books: without its GST where that is input credit, else with it. */
const bookedValue = (use: TaxUse, c: Taxes) => c.taxableMinor + (use === 'cost' ? c.cgstMinor + c.sgstMinor + c.igstMinor + c.cessMinor : 0);
const headsOf = (c: Taxes) => ({ cgst: c.cgstMinor, sgst: c.sgstMinor, igst: c.igstMinor, cess: c.cessMinor });
/** The input GST accounts, where purchases older than the states of credit were booked. */
const creditOf = (use: TaxUse, c: Taxes) => (use === 'cost' ? [] : [{ account: '1301', amount: c.cgstMinor }, { account: '1302', amount: c.sgstMinor }, { account: '1303', amount: c.igstMinor }, { account: '1304', amount: c.cessMinor }]);

const day = (v: string | undefined) => (v ? new Date(v) : null);

/**
 * The GST of a line on a supplier's bill. Only a registered supplier can charge it, and without their GSTIN it can never be claimed,
 * so it is not booked: the rate is 0, and a rate typed all the same is refused with the way out. Otherwise the typed rate, or the item's.
 */
export function supplierTax(supplier: { name: string; gstin?: string | null }, p: (TaxedItem & { cessRate?: number | null }) | undefined, typed: number | undefined, i: number, day?: string): LineTax & { cessRate: number } {
  if (!supplier.gstin?.trim()) {
    if (typed) throw new AppError('VALIDATION_FAILED', `${supplier.name} has no GSTIN on record, so there is no GST to claim. Enter their GSTIN on the supplier's page, or set the GST rate to 0%.`, { fields: { [`lines.${i}.taxRate`]: 'The supplier has no GSTIN' } });
    return { taxRate: 0, cessRate: 0 };
  }
  return { ...(typed != null ? { taxRate: typed } : lineTax(p, day)), cessRate: p?.cessRate ?? 0 };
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

export async function findReceiptByKey(idempotencyKey: string) {
  const rc = await db().purchaseReceipt.findFirst({ where: { idempotencyKey, kind: 'receipt' }, select: { id: true } });
  return rc && loadPurchaseReceipt(rc.id);
}

/**
 * Goods receipt with the supplier's bill: stock comes in (batches, expiry, serials), average cost is
 * updated from the taxable value, the GST is put aside as waiting credit and the supplier is credited. A branch without
 * a GSTIN has no credit: there the GST is part of what the goods cost.
 */
export async function createReceipt(ctx: Ctx, input: ReceiptInput) {
  if (!input.lines.length) throw new AppError('VALIDATION_FAILED', 'Add the items received');
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.purchaseReceipt.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadPurchaseReceipt(existing.id))!;
    }
    await lockSupplierReceipts(input.supplierId);
    const ordersOnly = ctx.settings.requirePurchaseOrder && ordersInPlan(ctx.heldBack) && !input.farmGate;
    if (ordersOnly && !input.purchaseOrderId) throw new AppError('PURCHASE_ORDER_REQUIRED', 'Your business takes goods in only against a purchase order. Choose the order these goods came for.');
    const { branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);
    const { supplier, interState } = await supplierContext(input.supplierId, sellerState);
    const products = new Map((await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } })).map((p) => [p.id, p]));

    // From here on quantities are in the item's own unit; what was bought in packs is noted beside them.
    const packs = await loadPacks(input.lines);
    const bought = input.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
      return boughtIn(packs, p, l, i);
    });
    const received = input.lines.map((l, i) => ({ ...l, qtyMilli: bought[i]!.qtyMilli, freeQtyMilli: bought[i]!.freeQtyMilli, unitPriceMinor: bought[i]!.unitPriceMinor }));

    // The day of the bill decides about its GST.
    const billDate = input.supplierInvoiceDate ? new Date(input.supplierInvoiceDate) : undefined;
    const gstDate = billDate ?? new Date();
    const calcLines: CalcLineInput[] = received.map((l, i) => {
      const p = products.get(l.productId)!;
      if (p.tracking === 'batch' && !l.batchNo?.trim()) throw new AppError('VALIDATION_FAILED', `Enter the batch number for ${p.name}`, { fields: { [`lines.${i}.batchNo`]: 'Required' } });
      if (p.kind === 'medicine' && !l.expiryDate) throw new AppError('VALIDATION_FAILED', `Enter the expiry date for ${p.name}`, { fields: { [`lines.${i}.expiryDate`]: 'Required' } });
      const until = l.expiryDate ?? l.bestBeforeDate;
      const least = ctx.settings.trade.minDaysOnReceipt;
      if (least !== null && until && p.tracking === 'batch') {
        const days = Math.floor((new Date(`${until.slice(0, 10)}T23:59:59`).getTime() - Date.now()) / 86_400_000);
        if (days < least && !ctx.can('inventory.hold.approve')) throw new AppError('VALIDATION_FAILED', days < 0 ? `${p.name} has already expired. Refuse it, or ask a manager to take it in.` : `${p.name} has only ${days} days left; your shop takes in goods with at least ${least}. Refuse it, or ask a manager to take it in.`, { fields: { [`lines.${i}.expiryDate`]: 'Too close to its date' } });
      }
      const whole = wholeQtyError(p, l.qtyMilli) ?? wholeQtyError(p, l.freeQtyMilli ?? 0);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      if (p.tracking === 'serial' && (l.serialNos?.length ?? 0) * 1000 !== l.qtyMilli + (l.freeQtyMilli ?? 0)) throw new AppError('VALIDATION_FAILED', `Enter one serial number per unit of ${p.name}`, { fields: { [`lines.${i}.serialNos`]: 'Serial count must match quantity' } });
      return { qtyMilli: input.lines[i]!.qtyMilli, unitsMilli: l.qtyMilli, unitPriceMinor: input.lines[i]!.unitPriceMinor, discountRate: l.discountRate, ...supplierTax(supplier, p, l.taxRate, i, indiaDay(gstDate)), priceIncludesTax: false };
    });
    let calc;
    try {
      calc = calculateDocument(calcLines, { interState, roundToRupee: ctx.settings.roundToRupee });
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message);
    }

    // Receipts against one order queue on its row before anything is read, so the received quantities and the status are decided one at a time.
    if (input.purchaseOrderId) await tx.$queryRaw(Prisma.sql`SELECT id FROM purchase_orders WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${input.purchaseOrderId}::uuid FOR UPDATE`);
    const po = input.purchaseOrderId ? await tx.purchaseOrder.findFirst({ where: { id: input.purchaseOrderId, supplierId: supplier.id, branchId: branch.id }, include: { lines: { orderBy: { lineNo: 'asc' } } } }) : null;
    if (input.purchaseOrderId) {
      if (!po) throw notFound('Purchase order');
      if (!['approved', 'partially_received'].includes(po.status)) throw new AppError('INVALID_STATE', 'Only approved purchase orders can be received');
      for (const [i, l] of received.entries()) {
        const ordered = po.lines.filter((x) => x.productId === l.productId);
        if (!ordered.length && ordersOnly) throw new AppError('PURCHASE_ORDER_REQUIRED', `${products.get(l.productId)!.name} is not on ${po.number}. Your business takes in only what was ordered: leave it out, or raise an order for it.`, { fields: { [`lines.${i}.productId`]: 'Not on the order' } });
        if (!ordered.length) continue;
        const left = ordered.reduce((a, x) => a + Math.max(0, x.qtyMilli - x.receivedQtyMilli), 0);
        const now = received.filter((x) => x.productId === l.productId).reduce((a, x) => a + x.qtyMilli, 0);
        if (now > left) throw new AppError('VALIDATION_FAILED', `Only ${left / 1000} of ${products.get(l.productId)!.name} is still to come on ${po.number}. ${ordersOnly ? 'Raise another order for anything extra.' : 'Record anything extra as a separate goods receipt.'}`, { fields: { [`lines.${i}.qtyMilli`]: 'More than ordered' } });
      }
    }

    const bill = await assertNewDelivery(ctx, { supplierId: supplier.id, alikeSupplierIds: input.alikeSupplierIds, branchId: branch.id, purchaseOrderId: input.purchaseOrderId, billNo: input.farmGate ? undefined : input.supplierInvoiceNo, billDate, lines: received }, input.separateFrom);

    const taxUse: TaxUse = (await separatesInputGst(branch.id, gstDate, input.gstForResale)) ? 'credit' : 'cost';
    const number = await nextNumber('GRN', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const receiptId = newId();
    const ref = { kind: 'purchase_receipt', id: receiptId, number };
    let stockValue = 0;
    let expenseValue = 0;
    const lines = [];
    for (const [i, l] of received.entries()) {
      const p = products.get(l.productId)!;
      const c = calc.lines[i]!;
      const totalQty = l.qtyMilli + (l.freeQtyMilli ?? 0);
      const value = bookedValue(taxUse, c);
      const unitCost = Math.round((value * 1000) / totalQty);
      const stocked = p.kind !== 'service' && p.trackInventory;
      if (stocked) {
        // The last price paid is kept before GST, whatever the cost: it fills in the next bill, where GST comes on top.
        await updateAverageCost(ctx, p.id, totalQty, Math.round((c.taxableMinor * 1000) / totalQty), { valueMinor: value });
        let batchId: string | undefined;
        if (p.tracking === 'batch') {
          const b = await upsertBatch(ctx, p.id, { batchNo: l.batchNo!, expiryDate: l.expiryDate ? new Date(l.expiryDate) : null, mfgDate: day(l.mfgDate), packedDate: day(l.packedDate), bestBeforeDate: day(l.bestBeforeDate), supplierId: supplier.id, mrpMinor: l.mrpMinor, costMinor: unitCost });
          batchId = b.id;
        }
        const serials = p.tracking === 'serial' ? await receiveSerials(ctx, p.id, warehouse.id, l.serialNos ?? [], unitCost, { receiptId, number, supplierName: supplier.name }) : undefined;
        await moveStock(ctx, { productId: p.id, warehouseId: warehouse.id, branchId: branch.id, batchId, qtyMilli: totalQty, type: 'purchase', unitCostMinor: unitCost, valueMinor: value, ref, serialNos: serials });
        stockValue += value;
      } else expenseValue += value;
      const priceUpdate: { mrpMinor?: number; salePriceMinor?: number } = {};
      if (l.mrpMinor && l.mrpMinor !== p.mrpMinor) priceUpdate.mrpMinor = l.mrpMinor;
      if (l.salePriceMinor && l.salePriceMinor !== p.salePriceMinor) priceUpdate.salePriceMinor = l.salePriceMinor;
      if (Object.keys(priceUpdate).length && !ctx.can('catalog.price.edit')) throw new AppError('FORBIDDEN', `You cannot change the price of ${p.name}. Receive it without a new MRP or selling price, or ask someone who can.`, { permission: 'catalog.price.edit' });
      const above = Object.keys(priceUpdate).length ? itemMrpProblem({ ...p, ...priceUpdate }) : null;
      if (above) {
        // A batch carries its own MRP, and older batches keep theirs. Only a new selling price has to fit it.
        if (p.tracking === 'batch' && !priceUpdate.salePriceMinor) delete priceUpdate.mrpMinor;
        else throw new AppError('VALIDATION_FAILED', `${mrpError(p, priceUpdate.salePriceMinor ?? p.salePriceMinor, priceUpdate.mrpMinor ?? p.mrpMinor) ?? above.message} Enter a selling price up to the MRP, or correct the MRP.`, { fields: { [`lines.${i}.${l.salePriceMinor ? 'salePriceMinor' : 'mrpMinor'}`]: 'Above MRP' }, mrp: true });
      }
      if (Object.keys(priceUpdate).length) await tx.product.update({ where: { id: p.id }, data: priceUpdate });
      lines.push({
        lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, hsn: p.hsn, unit: p.unit, qtyMilli: l.qtyMilli, freeQtyMilli: l.freeQtyMilli ?? 0, unitPriceMinor: l.unitPriceMinor, ...(bought[i]!.pack ?? {}),
        discountRate: l.discountRate, cessRate: calcLines[i]!.cessRate ?? 0, priceIncludesTax: false, ...c,
        batchNo: l.batchNo?.trim().toUpperCase(), expiryDate: l.expiryDate ? new Date(l.expiryDate) : undefined, mfgDate: l.mfgDate ? new Date(l.mfgDate) : undefined,
        packedDate: day(l.packedDate), bestBeforeDate: day(l.bestBeforeDate), rejectedQtyMilli: l.rejectedQtyMilli ?? 0, rejectReason: l.rejectedQtyMilli ? l.rejectReason ?? null : null,
        mrpMinor: l.mrpMinor, salePriceMinor: l.salePriceMinor, serialNos: l.serialNos?.map((x) => x.trim().toUpperCase()) ?? [],
      });
      // The received quantity fills the order's lines for this item in turn.
      let got = l.qtyMilli;
      for (const x of po?.lines.filter((y) => y.productId === p.id) ?? []) {
        const take = Math.min(got, Math.max(0, x.qtyMilli - x.receivedQtyMilli));
        if (!take) continue;
        x.receivedQtyMilli += take;
        got -= take;
        await tx.purchaseOrderLine.update({ where: { id: x.id }, data: { receivedQtyMilli: { increment: take } } });
      }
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
        supplierInvoiceNo: input.supplierInvoiceNo, supplierInvoiceDate: billDate, ...bill, date: new Date(),
        purchaseOrderId: input.purchaseOrderId, branchId: branch.id, warehouseId: warehouse.id, interState,
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor,
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, taxUse, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        paidMinor: paid, balanceMinor: calc.totalMinor - paid, dueDate: due, note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId,
        lines: { create: lines },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
      },
    });

    const party = { type: 'supplier' as const, id: supplier.id };
    const waiting = taxUse === 'credit' ? await startCredit({ receiptId }, { branchId: branch.id, billDate: gstDate }, headsOf(calc)) : [];
    await postJournal(ctx, {
      memo: `Purchase ${number} from ${supplier.name}${input.supplierInvoiceNo ? ` (bill ${input.supplierInvoiceNo})` : ''}`, source: ref, postingKey: `purchase:${receiptId}`, branchId: branch.id,
      lines: [
        { account: '1200', debit: stockValue }, { account: '6500', debit: expenseValue },
        ...waiting,
        { account: '6400', debit: calc.roundOffMinor },
        { account: '2000', credit: calc.totalMinor, party },
      ],
    });
    if (paid > 0) {
      const { fromDrawer, cashMovementId, separateCash } = input.paid!;
      await cashPaidOut(ctx, branch.id, input.paid!.method, { source: 'supplier_payment', amountMinor: paid, reason: `Paid ${supplier.name} on ${number}`, ref: { id: receiptId, number } }, { fromDrawer, cashMovementId, separateCash });
      await postJournal(ctx, { memo: `Paid on purchase ${number}`, source: ref, postingKey: `purchase-paid:${receiptId}`, branchId: branch.id, lines: [{ account: '2000', debit: paid, party }, { account: METHOD_ACCOUNT[input.paid!.method] ?? '1000', credit: paid }] });
    }
    return (await loadPurchaseReceipt(receiptId))!;
  });
}

/** Returns goods to the supplier (debit note): stock out, input tax and payable reduced. The GST goes back where the receipt booked it. */
export async function createPurchaseReturn(ctx: Ctx, receiptId: string, input: { lines: { index: number; qtyMilli: number }[]; reason: string; idempotencyKey?: string }) {
  return inTransaction(async (tx) => {
    if (input.idempotencyKey) {
      const existing = await tx.purchaseReceipt.findFirst({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
      if (existing) return (await loadPurchaseReceipt(existing.id))!;
    }
    // Returns and the cancelling of one receipt queue on its row.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM purchase_receipts WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${receiptId}::uuid FOR UPDATE`);
    const rc = await tx.purchaseReceipt.findFirst({ where: { id: receiptId, kind: 'receipt', status: 'posted' }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!rc) throw notFound('Goods receipt');
    const products = new Map((await tx.product.findMany({ where: { id: { in: rc.lines.map((l) => l.productId) } } })).map((p) => [p.id, p]));
    const calcLines: CalcLineInput[] = [];
    const picked = input.lines.map((r) => {
      const l = rc.lines[r.index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${r.index + 1} does not exist`);
      const left = l.qtyMilli - l.returnedQtyMilli;
      if (r.qtyMilli <= 0 || r.qtyMilli > left) throw new AppError('VALIDATION_FAILED', `You can return at most ${left / 1000} of ${l.name}`);
      // Part of a line bought in packs is its share of what the packs cost, so returning it bit by bit adds up to the bill.
      const upTo = (qty: number) => Math.round((l.grossMinor * qty) / l.qtyMilli);
      const grossMinor = l.packName != null ? upTo(l.returnedQtyMilli + r.qtyMilli) - upTo(l.returnedQtyMilli) : undefined;
      calcLines.push({ qtyMilli: r.qtyMilli, unitPriceMinor: l.unitPriceMinor, grossMinor, discountRate: l.discountRate ?? undefined, taxRate: l.taxRate, cessRate: l.cessRate, priceIncludesTax: false });
      return { r, l };
    });
    if (!picked.length) throw new AppError('VALIDATION_FAILED', 'Choose the items being returned');
    const calc = calculateDocument(calcLines, { interState: rc.interState, roundToRupee: ctx.settings.roundToRupee });
    const number = await nextNumber('DN', { fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'purchase_return', id, number };
    const { branchId, warehouseId } = rc;
    let stockValue = 0;
    let costDifference = 0;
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
        // The goods leave at what the supplier credits, and the average of the rest follows.
        const value = bookedValue(rc.taxUse, c);
        const out = await takeOutAtCost(p.id, r.qtyMilli, value);
        await moveStock(ctx, { productId: p.id, warehouseId, branchId, batchId, qtyMilli: -r.qtyMilli, type: 'purchase_return', unitCostMinor: Math.round((out * 1000) / r.qtyMilli), valueMinor: out, ref, serialNos: serials, allowNegative: false, productName: p.name });
        stockValue += out;
        costDifference += value - out;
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
        igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, taxUse: rc.taxUse, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        note: input.reason, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId,
        lines: { create: lines },
        taxSummary: { create: calc.taxSummary.map((t, n) => ({ seq: n + 1, ...t })) },
      },
    });
    const back = rc.taxUse === 'credit' ? await returnCredit(ctx, rc.id, headsOf(calc), `Returned with ${number}`) : null;
    await postJournal(ctx, {
      memo: `Purchase return ${number} against ${rc.number}`, source: ref, postingKey: `purchase-return:${id}`, branchId,
      lines: [
        { account: '2000', debit: calc.totalMinor, party: { type: 'supplier', id: rc.supplierId } },
        { account: '1200', credit: stockValue }, { account: '6500', credit: bookedValue(rc.taxUse, calc) - stockValue - costDifference },
        ...(costDifference > 0 ? [{ account: '5200', credit: costDifference }] : costDifference < 0 ? [{ account: '5200', debit: -costDifference }] : []),
        ...(back ?? creditOf(rc.taxUse, calc).map((x) => ({ account: x.account, credit: x.amount }))),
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

/**
 * Cancels a goods receipt entered by mistake, in the month it was entered: the goods leave stock again, average cost,
 * the purchase order, the supplier's account and the input GST go back. Refused once any of it was sold, returned or paid for.
 */
export async function voidPurchaseReceipt(ctx: Ctx, receiptId: string, reason: string) {
  return inTransaction(async (tx) => {
    const orgId = requireTenant().organizationId;
    await tx.$queryRaw(Prisma.sql`SELECT id FROM purchase_receipts WHERE "organizationId" = ${orgId}::uuid AND id = ${receiptId}::uuid FOR UPDATE`);
    const rc = await tx.purchaseReceipt.findFirst({ where: { id: receiptId, kind: 'receipt' }, include: { lines: { orderBy: { lineNo: 'asc' } }, returns: { select: { id: true } }, allocations: { select: { id: true } } } });
    if (!rc) throw notFound('Goods receipt');
    if (rc.status === 'void') throw new AppError('INVALID_STATE', 'This goods receipt is already cancelled');
    if (!inCurrentGstMonth(rc.date)) throw new AppError('INVALID_STATE', `${rc.number} belongs to an earlier month, whose GST return may already be filed. Make a purchase return instead; it counts in this month.`);
    if (rc.returns.length) throw new AppError('INVALID_STATE', 'Items on this goods receipt were returned. Return the rest instead of cancelling.');
    if (rc.allocations.length) throw new AppError('INVALID_STATE', 'A supplier payment was made against this bill. Cancel that payment first.');
    await cancelCredit(ctx, { receiptId: rc.id }, reason);
    const ref = { kind: 'purchase_receipt_void', id: rc.id, number: rc.number };
    let costDifference = 0;
    for (const m of await tx.stockMovement.findMany({ where: { refId: rc.id, type: 'purchase' }, orderBy: { date: 'asc' } })) {
      if (m.serialNos.length) await shiftSerials(ctx, m.productId, m.serialNos, { status: 'in_stock', warehouseId: m.warehouseId }, { status: 'returned_to_supplier' }, 'still in stock');
      const out = await takeOutAtCost(m.productId, m.qtyMilli, m.valueMinor);
      costDifference += m.valueMinor - out;
      await moveStock(ctx, { productId: m.productId, warehouseId: m.warehouseId, branchId: m.branchId, batchId: m.batchId, qtyMilli: -m.qtyMilli, type: 'purchase_return', unitCostMinor: m.unitCostMinor, valueMinor: out, ref, reason: `Cancelled: ${reason}`.slice(0, 200), serialNos: m.serialNos, allowNegative: false });
    }
    if (rc.purchaseOrderId) {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM purchase_orders WHERE "organizationId" = ${orgId}::uuid AND id = ${rc.purchaseOrderId}::uuid FOR UPDATE`);
      const ordered = await tx.purchaseOrderLine.findMany({ where: { orderId: rc.purchaseOrderId }, orderBy: { lineNo: 'desc' } });
      for (const l of rc.lines) {
        let back = l.qtyMilli;
        for (const x of ordered.filter((y) => y.productId === l.productId)) {
          const take = Math.min(back, x.receivedQtyMilli);
          if (!take) continue;
          x.receivedQtyMilli -= take;
          back -= take;
          await tx.purchaseOrderLine.update({ where: { id: x.id }, data: { receivedQtyMilli: { decrement: take } } });
        }
      }
      await tx.purchaseOrder.updateMany({ where: { id: rc.purchaseOrderId, status: { in: ['received', 'partially_received', 'closed'] } }, data: { status: ordered.some((x) => x.receivedQtyMilli > 0) ? 'partially_received' : 'approved' } });
    }
    await tx.purchaseReceipt.update({ where: { id: rc.id }, data: { status: 'void', voidedAt: new Date(), voidReason: reason, voidedBy: ctx.userId, paidMinor: 0, balanceMinor: 0 } });
    await cashPutBack(ctx, 'supplier_payment', { id: rc.id, number: rc.number }, `Cancelled goods receipt ${rc.number}`);
    await reverseSource(ctx, rc.id, `Cancelled goods receipt ${rc.number}: ${reason}`);
    // The posting goes back in full. Where the goods were worth something else by now, stock keeps the value of what is left.
    if (costDifference) await postJournal(ctx, { memo: `Stock value after cancelling ${rc.number}`, source: ref, postingKey: `purchase-void-cost:${rc.id}`, branchId: rc.branchId, lines: costDifference > 0 ? [{ account: '1200', debit: costDifference }, { account: '5200', credit: costDifference }] : [{ account: '5200', debit: -costDifference }, { account: '1200', credit: -costDifference }] });
    return (await loadPurchaseReceipt(rc.id))!;
  });
}

export async function findSupplierPaymentByKey(idempotencyKey: string) {
  const p = await db().supplierPayment.findFirst({ where: { idempotencyKey }, include: PAYMENT_INCLUDE });
  return p && supplierPaymentOut(p);
}

/** Cancels a supplier payment entered by mistake: the bills it paid are due again and its posting is reversed. */
export async function voidSupplierPayment(ctx: Ctx, supplierId: string, paymentId: string, reason: string) {
  return inTransaction(async (tx) => {
    const pay = await tx.supplierPayment.findFirst({ where: { id: paymentId, supplierId }, include: { ...PAYMENT_INCLUDE, _count: { select: { contractPayments: true } } } });
    if (!pay) throw notFound('Payment');
    if (pay._count.contractPayments) throw new AppError('INVALID_STATE', 'This payment belongs to a subcontract. Correct it from the contract.');
    const done = await tx.supplierPayment.updateMany({ where: { id: pay.id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason, voidedBy: ctx.userId, voidedAllocations: [...pay.allocations.map((a) => ({ receiptId: a.receiptId, number: a.number, amountMinor: a.amountMinor })), ...oldBillsOut(pay.oldBills).map((s) => ({ ...s }))] } });
    if (done.count !== 1) throw new AppError('INVALID_STATE', 'This payment is already cancelled');
    for (const a of pay.allocations) {
      const bill = await tx.purchaseReceipt.findUniqueOrThrow({ where: { id: a.receiptId }, select: { number: true, returns: { select: { id: true } } } });
      if (bill.returns.length) throw new AppError('INVALID_STATE', `Items on ${bill.number} were returned, so this payment cannot be cancelled.`);
      const r = await tx.purchaseReceipt.updateMany({ where: { id: a.receiptId, status: 'posted', paidMinor: { gte: a.amountMinor } }, data: { paidMinor: { decrement: a.amountMinor }, balanceMinor: { increment: a.amountMinor } } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Bill ${bill.number} changed while saving; try again`);
    }
    const old = await reopenOld({ paymentId: pay.id });
    await tx.supplierPaymentAllocation.deleteMany({ where: { paymentId: pay.id } });
    await cashPutBack(ctx, 'supplier_payment', { id: pay.id, number: pay.number }, `Cancelled payment ${pay.number}`);
    await reverseSource(ctx, pay.id, `Cancelled payment ${pay.number}: ${reason}`);
    return { payment: supplierPaymentOut(await tx.supplierPayment.findUniqueOrThrow({ where: { id: pay.id }, include: PAYMENT_INCLUDE })), reopened: [...old, ...pay.allocations].map((a) => a.number) };
  });
}

/** Pays a supplier, settling their oldest open bills first, those from before the start among them. */
export async function paySupplier(ctx: Ctx, input: { supplierId: string; amountMinor: number; method: string; reference?: string; note?: string; branchId?: string; idempotencyKey?: string } & DrawerChoice) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter an amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!['cash', 'bank', 'upi', 'card', 'other'].includes(input.method)) throw new AppError('VALIDATION_FAILED', 'Choose how you paid');
  return inTransaction(async (tx) => {
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) throw notFound('Supplier');
    const open = await tx.purchaseReceipt.findMany({ where: { supplierId: supplier.id, kind: 'receipt', balanceMinor: { gt: 0 }, status: 'posted' }, orderBy: [{ date: 'asc' }, { id: 'asc' }], select: { id: true, number: true, date: true, balanceMinor: true } });
    const old = (await openOldBills({ supplierId: supplier.id })).map((b) => ({ ...b, before: true }));
    let left = input.amountMinor;
    const allocations = [];
    const settled: Settled[] = [];
    for (const b of [...open.map((o) => ({ ...o, before: false })), ...old].sort((x, y) => x.date.getTime() - y.date.getTime())) {
      if (left <= 0) break;
      if (b.before) {
        settled.push(await takeFromOld(b, Math.min(left, b.balanceMinor)));
        left -= settled.at(-1)!.amountMinor;
        continue;
      }
      const take = Math.min(left, b.balanceMinor);
      // Conditional on the balance still covering this share, so two payments cannot both settle it.
      const r = await tx.purchaseReceipt.updateMany({ where: { id: b.id, balanceMinor: { gte: take } }, data: { balanceMinor: { decrement: take }, paidMinor: { increment: take } } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Bill ${b.number} was paid by someone else meanwhile. Reload and try again.`);
      allocations.push({ receiptId: b.id, number: b.number, amountMinor: take });
      left -= take;
    }
    const number = await nextNumber('PAY', { fyStartMonth: ctx.settings.fyStartMonth });
    const pay = await tx.supplierPayment.create({
      data: { number, supplierId: supplier.id, amountMinor: input.amountMinor, method: input.method as 'cash', reference: input.reference, note: input.note, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, allocations: { create: allocations } },
    });
    await noteSettled({ paymentId: pay.id }, settled);
    const shift = await cashPaidOut(ctx, input.branchId, input.method, { source: 'supplier_payment', amountMinor: input.amountMinor, reason: `Paid ${supplier.name}: ${number}`, ref: { id: pay.id, number } }, input);
    await postJournal(ctx, {
      memo: `Payment ${number} to ${supplier.name}`, source: { kind: 'supplier_payment', id: pay.id, number }, postingKey: `supplier-payment:${pay.id}`, branchId: input.branchId ?? shift?.branchId,
      lines: [{ account: '2000', debit: input.amountMinor, party: { type: 'supplier', id: supplier.id } }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
    });
    return supplierPaymentOut((await tx.supplierPayment.findUnique({ where: { id: pay.id }, include: PAYMENT_INCLUDE }))!);
  });
}
