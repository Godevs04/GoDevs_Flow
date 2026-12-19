import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { calculateDocument, stateCodeOf, wholeQtyError } from '@godevsflow/shared/billing';
import { audit, diff } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse, parsePatch } from '../../lib/http';
import { branchScope, dateRange, oid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Product, PurchaseOrder, PurchaseReceipt, Supplier, SupplierPayment, JournalEntry } from '../../models/business';
import { branchContext } from '../sales/sales.service';
import { createPurchaseReturn, createReceipt, paySupplier } from './purchase.service';
import { customFromBody } from '../customization/custom-fields';
import { onPurchaseOrderSaved, purchaseOrderHold } from '../customization/hooks';

export const purchasingRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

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
  const filter = { archivedAt: null, ...search(req, ['name', 'phone', 'gstin']) };
  const [items, total] = await Promise.all([Supplier.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(), Supplier.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

purchasingRouter.get('/suppliers/:id', requirePermission('purchasing.supplier.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const supplier = await Supplier.findById(id).lean();
  if (!supplier) throw notFound('Supplier');
  const [receipts, payments, orders, ledger] = await Promise.all([
    PurchaseReceipt.find({ supplierId: id }, { lines: 0, taxSummary: 0 }).sort({ date: -1 }).limit(50).lean(),
    SupplierPayment.find({ supplierId: id }).sort({ date: -1 }).limit(30).lean(),
    PurchaseOrder.find({ supplierId: id }, { lines: 0 }).sort({ date: -1 }).limit(30).lean(),
    JournalEntry.aggregate([{ $match: { 'lines.partyId': id } }, { $unwind: '$lines' }, { $match: { 'lines.partyId': id, 'lines.accountCode': '2000' } }, { $sort: { date: 1, _id: 1 } }, { $project: { date: 1, number: 1, memo: 1, debit: '$lines.debitMinor', credit: '$lines.creditMinor' } }]),
  ]);
  let running = 0;
  res.json({ supplier, receipts, payments, orders, ledger: ledger.map((l) => ({ ...l, balance: (running += (l.credit ?? 0) - (l.debit ?? 0)) })) });
});

purchasingRouter.post('/suppliers', requirePermission('purchasing.supplier.create'), async (req, res) => {
  const input = parse(supplierSchema, req.body);
  const custom = await customFromBody(req, 'supplier');
  const [s] = await Supplier.create([{ ...input, ...(custom && { custom }), stateCode: stateCodeOf(input.gstin) ?? stateCodeOf(input.address?.state) }]);
  await audit(req, { action: 'supplier.created', entity: 'supplier', entityId: s!._id, summary: `Supplier ${s!.name} added` });
  res.status(201).json(s);
});

purchasingRouter.patch('/suppliers/:id', requirePermission('purchasing.supplier.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const input = parsePatch(supplierSchema.partial(), req.body);
  const before = await Supplier.findById(id).lean();
  if (!before) throw notFound('Supplier');
  const merged = { ...before, ...input };
  const custom = await customFromBody(req, 'supplier', before);
  const s = await Supplier.findOneAndUpdate({ _id: id }, { $set: { ...input, ...(custom && { custom }), stateCode: stateCodeOf(merged.gstin) ?? stateCodeOf(merged.address?.state) } }, { returnDocument: 'after' }).lean();
  const changes = diff(before as never, s as never, ['name', 'phone', 'gstin', 'paymentTermsDays']);
  if (Object.keys(changes).length) await audit(req, { action: 'supplier.updated', entity: 'supplier', entityId: id, changes, summary: `Supplier ${s!.name} updated` });
  res.json(s);
});

purchasingRouter.post('/suppliers/:id/payments', requirePermission('purchasing.payment.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Supplier');
  const input = parse(z.object({ amountMinor: minor, method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300) }), req.body);
  const pay = await inTransaction(async (session) => paySupplier(await ctxFrom(req, session), { ...input, supplierId: String(id) }));
  await audit(req, { action: 'supplier.paid', entity: 'supplier', entityId: id, summary: `Payment ${pay.number} of ₹${(input.amountMinor / 100).toFixed(2)}` });
  res.status(201).json(pay);
});

// ---- purchase orders

const poLine = z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor, discountRate: rate.optional(), taxRate: rate.optional() });
const poSchema = z.object({ supplierId: objectId, branchId: objectId, warehouseId: objectId.optional(), expectedDate: dateStr.optional(), note: optStr(500), lines: z.array(poLine).min(1, 'Add at least one item').max(300), submit: z.boolean().default(false) });

async function buildPo(req: Request, input: z.infer<typeof poSchema>) {
  const { warehouse, sellerState } = await branchContext(await ctxFrom(req), input.branchId, input.warehouseId);
  const supplier = await Supplier.findById(input.supplierId).lean();
  if (!supplier) throw notFound('Supplier');
  const interState = Boolean(supplier.stateCode && sellerState && supplier.stateCode !== sellerState);
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }).lean()).map((p) => [String(p._id), p]));
  const calc = calculateDocument(input.lines.map((l) => ({ ...l, taxRate: l.taxRate ?? products.get(l.productId)?.taxRate ?? 0, priceIncludesTax: false })), { interState });
  return {
    supplierId: supplier._id, supplier: { name: supplier.name, phone: supplier.phone, gstin: supplier.gstin, stateCode: supplier.stateCode },
    branchId: new Types.ObjectId(input.branchId), warehouseId: warehouse._id, interState, expectedDate: input.expectedDate ? new Date(input.expectedDate) : undefined, note: input.note,
    lines: input.lines.map((l, i) => {
      const p = products.get(l.productId);
      if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} not found`);
      const whole = wholeQtyError(p, l.qtyMilli);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      return { productId: p._id, name: p.name, sku: p.sku, hsn: p.hsn, unit: p.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: l.discountRate, priceIncludesTax: false, ...calc.lines[i] };
    }),
    subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
  };
}

purchasingRouter.get('/purchase-orders', requirePermission('purchasing.order.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'supplier.name']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (oid(req.query.supplierId)) filter.supplierId = oid(req.query.supplierId);
  const [items, total] = await Promise.all([PurchaseOrder.find(filter, { lines: 0 }).sort({ date: -1 }).skip(skip).limit(limit).lean(), PurchaseOrder.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

purchasingRouter.get('/purchase-orders/:id', requirePermission('purchasing.order.view'), async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: idParam(req, 'id', 'Purchase order'), ...branchScope(req) }).lean();
  if (!po) throw notFound('Purchase order');
  res.json(po);
});

purchasingRouter.post('/purchase-orders', requirePermission('purchasing.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(poSchema, req.body);
  const doc = await buildPo(req, input);
  const ctx = await ctxFrom(req);
  const branch = await (await import('../../models')).Branch.findById(input.branchId, { code: 1 }).lean();
  const po = await inTransaction(async (session) => {
    const number = await nextNumber(session, 'PO', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await PurchaseOrder.create([{ ...doc, number, status: input.submit ? 'pending_approval' : 'draft', createdBy: req.auth!.userId }], { session });
    return x!;
  });
  await audit(req, { action: 'purchase_order.created', entity: 'purchaseOrder', entityId: po._id, summary: `Purchase order ${po.number} for ₹${(doc.totalMinor / 100).toFixed(2)}` });
  await onPurchaseOrderSaved(req, po, { created: true, submitted: input.submit });
  res.status(201).json(po);
});

purchasingRouter.patch('/purchase-orders/:id', requirePermission('purchasing.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Purchase order');
  const existing = await PurchaseOrder.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!existing) throw notFound('Purchase order');
  if (!['draft', 'pending_approval'].includes(existing.status)) throw new AppError('INVALID_STATE', 'Approved orders cannot be edited');
  const input = parse(poSchema, req.body);
  const doc = await buildPo(req, input);
  const po = await PurchaseOrder.findOneAndUpdate({ _id: id }, { $set: { ...doc, status: input.submit ? 'pending_approval' : 'draft' } }, { returnDocument: 'after' }).lean();
  if (po) await onPurchaseOrderSaved(req, po, { created: false, submitted: input.submit });
  res.json(po);
});

/** Approval: a configured workflow rule — orders need purchasing.order.approve; approvers cannot approve their own order above ₹50,000. */
for (const action of ['approve', 'reject', 'cancel'] as const) purchasingRouter.post(`/purchase-orders/:id/${action}`, async (req, res, next) => {
  const perm = action === 'cancel' ? 'purchasing.order.edit' : `purchasing.order.${action}`;
  return requirePermission(perm)(req, res, async () => {
    try {
      const id = idParam(req, 'id', 'Purchase order');
      const po = await PurchaseOrder.findOne({ _id: id, ...branchScope(req) }).lean();
      if (!po) throw notFound('Purchase order');
      const allowedFrom: Record<string, string[]> = { approve: ['draft', 'pending_approval'], reject: ['pending_approval'], cancel: ['draft', 'pending_approval', 'approved'] };
      if (!allowedFrom[action]!.includes(po.status)) throw new AppError('INVALID_STATE', `This order cannot be ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled'} now`);
      if (action === 'approve' && String(po.createdBy) === String(req.auth!.userId) && (po.totalMinor ?? 0) > 5_000_000 && !req.auth!.grants.includes('*')) {
        throw new AppError('FORBIDDEN', 'Orders above ₹50,000 need approval from someone other than the creator');
      }
      if (action === 'approve') {
        const hold = await purchaseOrderHold(req, po);
        if (hold) throw hold;
      }
      const status = action === 'approve' ? 'approved' : action === 'reject' ? 'draft' : 'cancelled';
      const updated = await PurchaseOrder.findOneAndUpdate({ _id: id, status: po.status }, { $set: { status, ...(action === 'approve' ? { approvedBy: req.auth!.userId, approvedAt: new Date() } : {}) } }, { returnDocument: 'after' }).lean();
      await audit(req, { action: `purchase_order.${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled'}`, entity: 'purchaseOrder', entityId: id, summary: `Purchase order ${po.number} ${status === 'draft' ? 'sent back' : status}` });
      res.json(updated);
    } catch (e) {
      next(e);
    }
  });
});

// ---- goods receipts (with supplier bill) and returns

const receiptLine = z.object({
  productId: objectId, qtyMilli, freeQtyMilli: z.number().int().min(0).optional(), unitPriceMinor: minor, discountRate: rate.optional(), taxRate: rate.optional(),
  batchNo: optStr(40), expiryDate: optStr(10), mfgDate: optStr(10), mrpMinor: minor.optional(), salePriceMinor: minor.optional(), serialNos: z.array(z.string().trim().min(1).max(40)).max(1000).optional(),
});

purchasingRouter.get('/purchases', requirePermission('purchasing.receipt.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'supplier.name', 'supplierInvoiceNo']) };
  if (typeof req.query.kind === 'string' && req.query.kind) filter.kind = req.query.kind;
  if (req.query.due === 'true') filter.balanceMinor = { $gt: 0 };
  if (oid(req.query.supplierId)) filter.supplierId = oid(req.query.supplierId);
  const [items, total] = await Promise.all([PurchaseReceipt.find(filter, { lines: 0, taxSummary: 0 }).sort({ date: -1 }).skip(skip).limit(limit).lean(), PurchaseReceipt.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

purchasingRouter.get('/purchases/:id', requirePermission('purchasing.receipt.view'), async (req, res) => {
  const rc = await PurchaseReceipt.findOne({ _id: idParam(req, 'id', 'Goods receipt'), ...branchScope(req) }).lean();
  if (!rc) throw notFound('Goods receipt');
  const returns = await PurchaseReceipt.find({ originalReceiptId: rc._id }, { number: 1, date: 1, totalMinor: 1 }).lean();
  res.json({ receipt: rc, returns });
});

purchasingRouter.post('/purchases', requirePermission('purchasing.receipt.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    supplierId: objectId, branchId: objectId, warehouseId: objectId.optional(), supplierInvoiceNo: optStr(40), supplierInvoiceDate: optStr(10), purchaseOrderId: objectId.optional(),
    lines: z.array(receiptLine).min(1, 'Add the items received').max(500), paid: z.object({ method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), amountMinor: minor, reference: optStr(80) }).optional(), note: optStr(500),
  }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const rc = await inTransaction(async (session) => createReceipt(await ctxFrom(req, session), { ...input, idempotencyKey: key }));
  await audit(req, { action: 'purchase.received', entity: 'purchaseReceipt', entityId: rc._id, branchId: rc.branchId as Types.ObjectId, summary: `Goods receipt ${rc.number} from ${rc.supplier?.name} for ₹${(rc.totalMinor / 100).toFixed(2)}` });
  res.status(201).json(rc);
});

purchasingRouter.post('/purchases/:id/return', requirePermission('purchasing.return.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Goods receipt');
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli })).min(1), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const dn = await inTransaction(async (session) => createPurchaseReturn(await ctxFrom(req, session), id, input));
  await audit(req, { action: 'purchase.returned', entity: 'purchaseReceipt', entityId: id, summary: `Debit note ${dn.number}: ${input.reason}` });
  res.status(201).json(dn);
});
