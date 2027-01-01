import { Router, type Request } from 'express';
import { z } from 'zod';
import { calculateDocument, stateCodeOf, wholeQtyError } from '@godevsflow/shared/billing';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit, diff } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { emptied, idParam, inTransaction, parse, parsePatch } from '../../lib/http';
import { jsonValue } from '../../lib/json';
import { branchScope, dateRange, uid, page, search } from '../../lib/list';
import { idemKey, idFromKey, once } from '../../lib/once';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, uuid, optDay, optStr, qtyMilli, rate } from '../../lib/z';
import { requireOwner, requirePermission } from '../../middleware/auth';
import { boughtIn, loadPacks } from '../catalog/packs';
import { drawerChoice, leftDrawer } from '../sales/cash-drawer';
import { branchContext } from '../sales/sales.service';
import { createPurchaseReturn, createReceipt, findReceiptByKey, findSupplierPaymentByKey, paySupplier, supplierTax, voidPurchaseReceipt, voidSupplierPayment } from './purchase.service';
import type { SeparateFrom } from './duplicates';
import { customFromBody } from '../customization/custom-fields';
import { onPurchaseOrderSaved, purchaseOrderHold } from '../customization/hooks';
import { oldBillsOf } from '../opening/old-bills';
import { PAYMENT_INCLUDE, PO_INCLUDE, purchaseHead, purchaseOrderOut, purchaseReceiptOut, RECEIPT_INCLUDE, supplierColumns, supplierPaymentOut } from './views';

export const purchasingRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PO_STATUSES = ['draft', 'pending_approval', 'approved', 'partially_received', 'received', 'closed', 'cancelled'];
const stateOf = (c: { gstin?: string | null; address?: unknown }) => stateCodeOf(c.gstin ?? undefined) ?? stateCodeOf((c.address as { state?: string } | null | undefined)?.state) ?? null;

const voidSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });

const supplierSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: optStr(20),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'GSTIN format is invalid').optional().or(z.literal('').transform(() => undefined)),
  address: z.object({ line1: optStr(160), city: optStr(80), state: optStr(80), postalCode: optStr(12) }).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(0),
  notes: optStr(1000),
});

purchasingRouter.get('/suppliers', requirePermission('purchasing.supplier.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.SupplierWhereInput = { archivedAt: null, ...search(req, ['name', 'phone', 'gstin']) };
  const [items, total] = await Promise.all([db().supplier.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip, take: limit }), db().supplier.count({ where })]);
  res.json({ items, total, page: p, limit });
});

purchasingRouter.get('/suppliers/:id', requirePermission('purchasing.supplier.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const supplier = await db().supplier.findUnique({ where: { id } });
  if (!supplier) throw notFound('Supplier');
  const [receipts, payments, orders, oldBills, ledger] = await Promise.all([
    db().purchaseReceipt.findMany({ where: { supplierId: id, ...branchScope(req) }, orderBy: { date: 'desc' }, take: 50 }),
    db().supplierPayment.findMany({ where: { supplierId: id }, include: PAYMENT_INCLUDE, orderBy: { date: 'desc' }, take: 30 }),
    db().purchaseOrder.findMany({ where: { supplierId: id, ...branchScope(req) }, orderBy: { date: 'desc' }, take: 30 }),
    oldBillsOf({ supplierId: id }, branchScope(req)),
    rawQuery<{ id: string; date: Date; number: string; memo: string | null; debit: bigint; credit: bigint }>(Prisma.sql`
      SELECT e.id, e.date, e.number, CASE WHEN e."sourceKind" = 'opening' THEN COALESCE(l.note, e.memo) ELSE e.memo END AS memo, l."debitMinor" AS debit, l."creditMinor" AS credit
      FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
      WHERE l."organizationId" = ${req.auth!.organizationId}::uuid AND l."partyId" = ${id}::uuid AND l."accountCode" = '2000'
      ORDER BY e.date, e.id, l."lineNo"`),
  ]);
  let running = 0;
  res.json({
    supplier, oldBills, receipts: receipts.map(purchaseHead), payments: payments.map(supplierPaymentOut), orders: orders.map(purchaseHead),
    ledger: ledger.map((l) => {
      const debit = Number(l.debit);
      const credit = Number(l.credit);
      return { id: l.id, date: l.date, number: l.number, memo: l.memo ?? undefined, debit, credit, balance: (running += credit - debit) };
    }),
  });
});

purchasingRouter.post('/suppliers', requirePermission('purchasing.supplier.create'), async (req, res) => {
  const input = parse(supplierSchema, req.body);
  const custom = await customFromBody(req, 'supplier');
  const { address, ...rest } = input;
  const s = await db().supplier.create({ data: { ...rest, address: jsonValue(address), ...(custom && { custom: custom as Prisma.InputJsonValue }), stateCode: stateOf(input) } });
  await audit(req, { action: 'supplier.created', entity: 'supplier', entityId: s.id, summary: `Supplier ${s.name} added` });
  res.status(201).json(s);
});

purchasingRouter.patch('/suppliers/:id', requirePermission('purchasing.supplier.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const input = parsePatch(supplierSchema.partial(), req.body);
  const before = await db().supplier.findUnique({ where: { id } });
  if (!before) throw notFound('Supplier');
  const stateCode = stateOf({ gstin: 'gstin' in input ? input.gstin : before.gstin, address: 'address' in input ? input.address : before.address });
  const custom = await customFromBody(req, 'supplier', before);
  const { address, ...rest } = input;
  const s = await db().supplier.update({ where: { id }, data: { ...rest, ...emptied(rest, ['phone', 'email', 'gstin', 'notes']), address: jsonValue(address), ...(custom && { custom: custom as Prisma.InputJsonValue }), stateCode } });
  const changes = diff(before as never, s as never, ['name', 'phone', 'gstin', 'paymentTermsDays']);
  if (Object.keys(changes).length) await audit(req, { action: 'supplier.updated', entity: 'supplier', entityId: id, changes, summary: `Supplier ${s.name} updated` });
  res.json(s);
});

purchasingRouter.post('/suppliers/:id/payments', requirePermission('purchasing.payment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const input = parse(z.object({ amountMinor: minor, method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300), /** Whose books it is paid from. */ branchId: uuid.optional(), ...drawerChoice }), req.body);
  const mine = req.auth!.branchAccess;
  if (!mine.all && mine.branchIds.length === 1) input.branchId ??= mine.branchIds[0];
  const { row: pay, replayed } = await once(req, findSupplierPaymentByKey, async (idempotencyKey) => paySupplier(await ctxFrom(req), { ...input, supplierId: id, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'supplier.paid', entity: 'supplier', entityId: id, summary: `Payment ${pay.number} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json({ ...pay, fromDrawer: await leftDrawer(pay.id) });
});

purchasingRouter.post('/suppliers/:id/payments/:paymentId/void', requireOwner('purchasing.payment.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const { reason } = parse(voidSchema, req.body);
  const { payment, reopened } = await voidSupplierPayment(await ctxFrom(req), id, idParam(req, 'paymentId', 'Payment'), reason);
  await audit(req, { action: 'supplier.payment_voided', entity: 'supplier', entityId: id, summary: `Payment ${payment.number} of ₹${(payment.amountMinor / 100).toFixed(2)} cancelled: ${reason}${reopened.length ? ` (due again: ${reopened.join(', ')})` : ''}` });
  res.json(payment);
});

// ---- purchase orders

const poLine = z.object({ productId: uuid, qtyMilli, unitId: uuid.optional(), unitPriceMinor: minor, discountRate: rate.optional(), taxRate: rate.optional() });
const poSchema = z.object({ supplierId: uuid, branchId: uuid, warehouseId: uuid.optional(), expectedDate: dateStr.optional(), note: optStr(500), lines: z.array(poLine).min(1, 'Add at least one item').max(300), submit: z.boolean().default(false) });

/** Prices an order: header columns (supplier snapshot, totals) and its lines. */
async function buildPo(req: Request, input: z.infer<typeof poSchema>) {
  const { warehouse, sellerState } = await branchContext(await ctxFrom(req), input.branchId, input.warehouseId);
  const supplier = await db().supplier.findUnique({ where: { id: input.supplierId } });
  if (!supplier) throw notFound('Supplier');
  const interState = Boolean(supplier.stateCode && sellerState && supplier.stateCode !== sellerState);
  const products = new Map((await db().product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } })).map((p) => [p.id, p]));
  const packs = await loadPacks(input.lines);
  const bought = input.lines.map((l, i) => {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
    return boughtIn(packs, p, l, i);
  });
  const calc = calculateDocument(input.lines.map((l, i) => ({ ...l, ...supplierTax(supplier, products.get(l.productId), l.taxRate, i), unitsMilli: bought[i]!.qtyMilli, priceIncludesTax: false })), { interState });
  return {
    head: {
      supplierId: supplier.id, ...supplierColumns(supplier),
      branchId: input.branchId, warehouseId: warehouse.id, interState, expectedDate: input.expectedDate ? new Date(input.expectedDate) : null, note: input.note ?? null,
      subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
    },
    lines: input.lines.map((l, i) => {
      const p = products.get(l.productId)!;
      const b = bought[i]!;
      const whole = wholeQtyError(p, b.qtyMilli);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      return { lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, hsn: p.hsn, unit: p.unit, qtyMilli: b.qtyMilli, unitPriceMinor: b.unitPriceMinor, ...(b.pack ?? {}), discountRate: l.discountRate, priceIncludesTax: false, ...calc.lines[i]! };
    }),
  };
}

const loadPo = async (id: string) => purchaseOrderOut((await db().purchaseOrder.findUnique({ where: { id }, include: PO_INCLUDE }))!);

purchasingRouter.get('/purchase-orders', requirePermission('purchasing.order.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.PurchaseOrderWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'supplierName']) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((x) => PO_STATUSES.includes(x)) as 'draft'[] };
  if (uid(req.query.supplierId)) where.supplierId = uid(req.query.supplierId);
  const [items, total] = await Promise.all([db().purchaseOrder.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }), db().purchaseOrder.count({ where })]);
  res.json({ items: items.map(purchaseHead), total, page: p, limit });
});

purchasingRouter.get('/purchase-orders/:id', requirePermission('purchasing.order.view'), async (req, res) => {
  const po = await db().purchaseOrder.findFirst({ where: { id: idParam(req, 'id', 'Purchase order'), ...branchScope(req) }, include: PO_INCLUDE });
  if (!po) throw notFound('Purchase order');
  res.json(purchaseOrderOut(po));
});

purchasingRouter.post('/purchase-orders', requirePermission('purchasing.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(poSchema, req.body);
  let id: string | undefined;
  const { row: po, replayed } = await once(req, async (key) => {
    id = await idFromKey('purchaseOrder', req.auth!.organizationId, key);
    return (await db().purchaseOrder.findUnique({ where: { id }, select: { id: true } })) && loadPo(id);
  }, async () => {
    const { head, lines } = await buildPo(req, input);
    const ctx = await ctxFrom(req);
    const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
    const number = await nextNumber('PO', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const x = await db().purchaseOrder.create({ data: { id, ...head, number, status: input.submit ? 'pending_approval' : 'draft', createdBy: req.auth!.userId, lines: { create: lines } }, select: { id: true } });
    return loadPo(x.id);
  });
  if (!replayed) {
    await audit(req, { action: 'purchase_order.created', entity: 'purchaseOrder', entityId: po.id, summary: `Purchase order ${po.number} for ₹${(po.totalMinor / 100).toFixed(2)}` });
    await onPurchaseOrderSaved(req, po, { created: true, submitted: input.submit });
  }
  res.status(201).json(po);
});

purchasingRouter.patch('/purchase-orders/:id', requirePermission('purchasing.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Purchase order');
  const existing = await db().purchaseOrder.findFirst({ where: { id, ...branchScope(req) }, select: { status: true } });
  if (!existing) throw notFound('Purchase order');
  if (!['draft', 'pending_approval'].includes(existing.status)) throw new AppError('INVALID_STATE', 'Approved orders cannot be edited');
  const input = parse(poSchema, req.body);
  const { head, lines } = await buildPo(req, input);
  const po = await inTransaction(async (tx) => {
    // Conditional on the order still being editable: an approval in between makes this match nothing.
    const done = await tx.purchaseOrder.updateMany({ where: { id, status: { in: ['draft', 'pending_approval'] } }, data: { ...head, status: input.submit ? 'pending_approval' : 'draft' } });
    if (done.count !== 1) throw new AppError('INVALID_STATE', 'Approved orders cannot be edited');
    await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
    await tx.purchaseOrderLine.createMany({ data: lines.map((l) => ({ ...l, orderId: id })) });
    return loadPo(id);
  });
  await onPurchaseOrderSaved(req, po, { created: false, submitted: input.submit });
  res.json(po);
});

/** Approval: a configured workflow rule — orders need purchasing.order.approve; approvers cannot approve their own order above ₹50,000. */
for (const action of ['approve', 'reject', 'cancel'] as const) purchasingRouter.post(`/purchase-orders/:id/${action}`, async (req, res, next) => {
  const perm = action === 'cancel' ? 'purchasing.order.edit' : `purchasing.order.${action}`;
  return requirePermission(perm)(req, res, async () => {
    try {
      const id = idParam(req, 'id', 'Purchase order');
      const po = await db().purchaseOrder.findFirst({ where: { id, ...branchScope(req) } });
      if (!po) throw notFound('Purchase order');
      const allowedFrom: Record<string, string[]> = { approve: ['draft', 'pending_approval'], reject: ['pending_approval'], cancel: ['draft', 'pending_approval', 'approved'] };
      if (!allowedFrom[action]!.includes(po.status)) throw new AppError('INVALID_STATE', `This order cannot be ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled'} now`);
      if (action === 'approve' && po.createdBy === req.auth!.userId && po.totalMinor > 5_000_000 && !req.auth!.grants.includes('*')) {
        throw new AppError('FORBIDDEN', 'Orders above ₹50,000 need approval from someone other than the creator');
      }
      if (action === 'approve') {
        const hold = await purchaseOrderHold(req, po);
        if (hold) throw hold;
      }
      const status = action === 'approve' ? 'approved' : action === 'reject' ? 'draft' : 'cancelled';
      const done = await db().purchaseOrder.updateMany({ where: { id, status: po.status }, data: { status, ...(action === 'approve' ? { approvedBy: req.auth!.userId, approvedAt: new Date() } : {}) } });
      if (done.count !== 1) throw new AppError('CONFLICT', 'This order changed. Reload and try again.');
      await audit(req, { action: `purchase_order.${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled'}`, entity: 'purchaseOrder', entityId: id, summary: `Purchase order ${po.number} ${status === 'draft' ? 'sent back' : status}` });
      res.json(await loadPo(id));
    } catch (e) {
      next(e);
    }
  });
});

/** The supplier will not send the rest. What was received stays as it is; cancelling one of its receipts opens the order again. */
purchasingRouter.post('/purchase-orders/:id/close', requirePermission('purchasing.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Purchase order');
  const { reason } = parse(z.object({ reason: optStr(300) }), req.body ?? {});
  const po = await db().purchaseOrder.findFirst({ where: { id, ...branchScope(req) }, select: { number: true, branchId: true } });
  if (!po) throw notFound('Purchase order');
  await inTransaction(async (tx) => {
    // A receipt being saved for this order holds its row, so this waits and then sees the outcome.
    const done = await tx.purchaseOrder.updateMany({ where: { id, status: 'partially_received' }, data: { status: 'closed' } });
    if (done.count !== 1) throw new AppError('INVALID_STATE', 'Only an order that was partly received can be closed. Cancel one of which nothing has come.');
    const lines = await tx.purchaseOrderLine.findMany({ where: { orderId: id }, select: { qtyMilli: true, receivedQtyMilli: true } });
    const short = lines.filter((l) => l.receivedQtyMilli < l.qtyMilli).length;
    await audit(req, { action: 'purchase_order.closed', entity: 'purchaseOrder', entityId: id, branchId: po.branchId, summary: `Purchase order ${po.number} closed with ${short} ${short === 1 ? 'item' : 'items'} not fully received${reason ? `: ${reason}` : ''}` });
  });
  res.json(await loadPo(id));
});

// ---- goods receipts (with supplier bill) and returns

const receiptLine = z.object({
  productId: uuid, qtyMilli, unitId: uuid.optional(), freeQtyMilli: z.number().int().min(0).optional(), unitPriceMinor: minor, discountRate: rate.optional(), taxRate: rate.optional(),
  batchNo: optStr(40), expiryDate: optDay, mfgDate: optDay, packedDate: optDay, bestBeforeDate: optDay, rejectedQtyMilli: z.number().int().min(0).max(1_000_000_000).optional(), rejectReason: optStr(200), mrpMinor: minor.optional(), salePriceMinor: minor.optional(), serialNos: z.array(z.string().trim().min(1).max(40)).max(1000).optional(),
});

/** The person's word that goods which look already entered are another delivery. */
export const separateFrom = z.object({ receiptIds: z.array(uuid).min(1).max(50), reason: z.string().trim().min(3, 'Give a reason').max(300) }).optional();

/** Keeps who decided that goods which looked already entered were another delivery, and why. */
export async function auditSeparate(req: Request, rc: { id: string; number: string; branchId: string }, s: SeparateFrom | undefined) {
  if (!s) return;
  const from = await db().purchaseReceipt.findMany({ where: { id: { in: s.receiptIds } }, select: { number: true }, orderBy: { number: 'asc' } });
  await audit(req, { action: 'purchase.duplicate_confirmed', entity: 'purchaseReceipt', entityId: rc.id, branchId: rc.branchId, summary: `Goods receipt ${rc.number} saved as a delivery separate from ${from.map((r) => r.number).join(', ')}: ${s.reason}` });
}

purchasingRouter.get('/purchases', requirePermission('purchasing.receipt.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.PurchaseReceiptWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'supplierName', 'supplierInvoiceNo']) };
  if (req.query.kind === 'receipt' || req.query.kind === 'return') where.kind = req.query.kind;
  else if (typeof req.query.kind === 'string' && req.query.kind) where.id = { in: [] };
  if (req.query.due === 'true') where.balanceMinor = { gt: 0 };
  if (uid(req.query.supplierId)) where.supplierId = uid(req.query.supplierId);
  const [items, total] = await Promise.all([db().purchaseReceipt.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }), db().purchaseReceipt.count({ where })]);
  res.json({ items: items.map(purchaseHead), total, page: p, limit });
});

purchasingRouter.get('/purchases/:id', requirePermission('purchasing.receipt.view'), async (req, res) => {
  const rc = await db().purchaseReceipt.findFirst({ where: { id: idParam(req, 'id', 'Goods receipt'), ...branchScope(req) }, include: RECEIPT_INCLUDE });
  if (!rc) throw notFound('Goods receipt');
  const returns = await db().purchaseReceipt.findMany({ where: { originalReceiptId: rc.id }, select: { id: true, number: true, date: true, totalMinor: true }, orderBy: { date: 'asc' } });
  res.json({ receipt: purchaseReceiptOut(rc), returns });
});

purchasingRouter.post('/purchases', requirePermission('purchasing.receipt.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    supplierId: uuid, branchId: uuid, warehouseId: uuid.optional(), supplierInvoiceNo: optStr(40), supplierInvoiceDate: optDay, purchaseOrderId: uuid.optional(),
    lines: z.array(receiptLine).min(1, 'Add the items received').max(500), paid: z.object({ method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), amountMinor: minor, reference: optStr(80), ...drawerChoice }).optional(), note: optStr(500), separateFrom,
  }), req.body);
  // Taking goods in and paying for them are separate rights.
  if (input.paid?.amountMinor && !evaluate(req.auth!, 'purchasing.payment.create').allowed) throw new AppError('FORBIDDEN', 'You cannot record payments to suppliers. Save the receipt without a payment.', { permission: 'purchasing.payment.create' });
  const { row: rc, replayed } = await once(req, findReceiptByKey, async (idempotencyKey) => createReceipt(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) {
    await audit(req, { action: 'purchase.received', entity: 'purchaseReceipt', entityId: rc.id, branchId: rc.branchId, summary: `Goods receipt ${rc.number} from ${rc.supplier.name} for ₹${(rc.totalMinor / 100).toFixed(2)}` });
    await auditSeparate(req, rc, input.separateFrom);
  }
  res.status(201).json({ ...rc, fromDrawer: await leftDrawer(rc.id) });
});

purchasingRouter.post('/purchases/:id/return', requirePermission('purchasing.return.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Goods receipt');
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli })).min(1), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  if (!(await db().purchaseReceipt.findFirst({ where: { id, ...branchScope(req) }, select: { id: true } }))) throw notFound('Goods receipt');
  const dn = await createPurchaseReturn(await ctxFrom(req), id, { ...input, idempotencyKey: idemKey(req) });
  await audit(req, { action: 'purchase.returned', entity: 'purchaseReceipt', entityId: id, summary: `Debit note ${dn.number}: ${input.reason}` });
  res.status(201).json(dn);
});

purchasingRouter.post('/purchases/:id/void', requireOwner('purchasing.receipt.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Goods receipt');
  const { reason } = parse(voidSchema, req.body);
  if (!(await db().purchaseReceipt.findFirst({ where: { id, ...branchScope(req) }, select: { id: true } }))) throw notFound('Goods receipt');
  const rc = await voidPurchaseReceipt(await ctxFrom(req), id, reason);
  await audit(req, { action: 'purchase.voided', entity: 'purchaseReceipt', entityId: id, branchId: rc.branchId, summary: `Goods receipt ${rc.number} cancelled: ${reason}` });
  res.json(rc);
});
