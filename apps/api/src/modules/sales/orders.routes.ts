import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { branchIdsFor, branchScope, dateRange, page, search, uid } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, optDay, optStr, PAY_METHOD, qtyMilli, rate, uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { requireFeature } from '../../lib/entitlements';
import { hasAdvanced } from '../crm/dealer-terms';
import { freeStock } from '../inventory/reservations.service';
import { allocateBackOrders, backOrders, confirmOrder, createOrder, dealerCredit, deliverOrder, editOrder, endOrder, holdMore, loadOrder, ORDER_INCLUDE, priceOrder, returnFromOrder } from './orders.service';
import { assertPolicy, returnLine } from './return-policy';
import { INVOICE_INCLUDE, invoiceOut } from './views';

export const ordersRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const STATUSES = ['draft', 'confirmed', 'part_fulfilled', 'fulfilled', 'closed', 'cancelled'];
const orderSchema = z.object({
  branchId: uuid, warehouseId: uuid.optional(), customerId: uuid, customerRef: optStr(60), promisedAt: optDay, note: optStr(500),
  lines: z.array(z.object({ productId: uuid, qtyMilli, unitPriceMinor: minor.optional(), discountRate: rate.optional() })).min(1, 'Add at least one item').max(500),
});
const rupee = (m: number) => `₹${(m / 100).toFixed(2)}`;

ordersRouter.get('/sales-orders', requirePermission('wholesale.order.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.SalesOrderWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'customerName', 'customerPhone', 'customerRef']) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((s) => STATUSES.includes(s)) as 'draft'[] };
  if (uid(req.query.customerId)) where.customerId = uid(req.query.customerId);
  const [items, total, counts] = await Promise.all([
    db().salesOrder.findMany({ where, include: { lines: { select: { qtyMilli: true, fulfilledQtyMilli: true, heldQtyMilli: true } } }, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().salesOrder.count({ where }), db().salesOrder.groupBy({ by: ['status'], where: branchScope(req), _count: { _all: true } }),
  ]);
  const sum = (l: { qtyMilli: number; fulfilledQtyMilli: number; heldQtyMilli: number }[], k: 'qtyMilli' | 'fulfilledQtyMilli' | 'heldQtyMilli') => l.reduce((a, x) => a + x[k], 0);
  res.json({ items: items.map(({ lines, ...o }) => ({ ...o, orderedMilli: sum(lines, 'qtyMilli'), deliveredMilli: sum(lines, 'fulfilledQtyMilli'), keptMilli: sum(lines, 'heldQtyMilli') })), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) });
});

async function inScope(req: Request) {
  const id = idParam(req, 'id', 'Sales order');
  if (!(await db().salesOrder.findFirst({ where: { id, ...branchScope({ auth: req.auth, query: {} }) }, select: { id: true } }))) throw notFound('Sales order');
  return id;
}
ordersRouter.get('/sales-orders/:id', requirePermission('wholesale.order.view'), async (req, res) => {
  const id = await inScope(req);
  const o = await loadOrder(id);
  const ctx = await ctxFrom(req);
  const advanced = hasAdvanced(ctx);
  const [free, bills, customer, credit, history] = await Promise.all([
    freeStock({}, o.warehouseId, o.lines.map((l) => l.productId)),
    db().salesInvoice.findMany({ where: { sourceKind: 'sales_order', sourceId: id }, select: { id: true, number: true, date: true, totalMinor: true, balanceMinor: true, status: true, lines: { select: { productId: true, returnedQtyMilli: true } }, challans: { select: { id: true, number: true, status: true, dispatchedAt: true, deliveredAt: true, receivedBy: true, transporter: true, vehicleNo: true, lrNumber: true }, orderBy: { date: 'asc' } } }, orderBy: { date: 'asc' } }),
    db().customer.findUnique({ where: { id: o.customerId }, select: { id: true, name: true, phone: true, creditLimitMinor: true, balanceMinor: true } }),
    advanced ? dealerCredit(ctx, o.customerId, id) : null,
    db().auditLog.findMany({ where: { action: { startsWith: 'sales_order.' }, entityId: id }, select: { id: true, at: true, action: true, summary: true, actorName: true }, orderBy: { at: 'asc' }, take: 100 }),
  ]);
  const returned = (productId: string) => bills.filter((b) => b.status !== 'void').reduce((a, b) => a + b.lines.reduce((x, l) => x + (l.productId === productId ? l.returnedQtyMilli : 0), 0), 0);
  const tracking = new Map((await db().product.findMany({ where: { id: { in: o.lines.map((l) => l.productId) } }, select: { id: true, tracking: true, variantGroupId: true, attributes: true } })).map((p) => [p.id, p]));
  res.json({ order: { ...o, lines: o.lines.map((l) => ({ ...l, returnedQtyMilli: returned(l.productId), freeMilli: free.get(l.productId)?.free ?? 0, tracking: tracking.get(l.productId)?.tracking ?? 'none', variantGroupId: tracking.get(l.productId)?.variantGroupId ?? null, attributes: tracking.get(l.productId)?.attributes ?? null })) }, bills: bills.map(({ lines: _l, challans: _c, ...b }) => b), challans: bills.flatMap((b) => b.challans.map((c) => ({ ...c, invoiceNumber: b.number }))), customer, credit, history });
});

ordersRouter.post('/sales-orders/preview', requirePermission('wholesale.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const x = await priceOrder(await ctxFrom(req), parse(orderSchema, req.body));
  res.json({ ...x.head, units: x.units, belowMinimum: x.belowMinimum, lines: x.lines });
});
ordersRouter.post('/sales-orders', requirePermission('wholesale.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(orderSchema, req.body);
  const { row, replayed } = await once(req, (idempotencyKey) => db().salesOrder.findFirst({ where: { idempotencyKey }, include: ORDER_INCLUDE }), async (idempotencyKey) => createOrder(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'sales_order.created', entity: 'salesOrder', entityId: row.id, branchId: row.branchId, summary: `Sales order ${row.number} for ${row.customerName}, ${rupee(row.totalMinor)}` });
  res.status(201).json(row);
});
ordersRouter.put('/sales-orders/:id', requirePermission('wholesale.order.create'), async (req, res) => {
  const input = parse(orderSchema, req.body);
  const o = await editOrder(await ctxFrom(req), await inScope(req), input);
  await audit(req, { action: 'sales_order.changed', entity: 'salesOrder', entityId: o.id, branchId: o.branchId, summary: `Sales order ${o.number} changed, now ${rupee(o.totalMinor)}` });
  res.json(o);
});
ordersRouter.post('/sales-orders/:id/confirm', requirePermission('wholesale.order.create'), async (req, res) => {
  const o = await confirmOrder(await ctxFrom(req), await inScope(req));
  await audit(req, { action: 'sales_order.confirmed', entity: 'salesOrder', entityId: o.id, branchId: o.branchId, summary: `Sales order ${o.number} confirmed; stock kept for ${o.lines.filter((l) => l.heldQtyMilli > 0).length} of ${o.lines.length} items${o.creditApprovedByName ? `; over the credit limit, approved by ${o.creditApprovedByName}` : ''}` });
  res.json(o);
});
ordersRouter.post('/sales-orders/:id/hold', requirePermission('wholesale.order.create'), async (req, res) => {
  const o = await holdMore(await ctxFrom(req), await inScope(req));
  await audit(req, { action: 'sales_order.stock_kept', entity: 'salesOrder', entityId: o.id, branchId: o.branchId, summary: `Sales order ${o.number}: free stock kept for it` });
  res.json(o);
});
/** Makes a bill, so it needs the right to bill as well. */
ordersRouter.post('/sales-orders/:id/deliver', requirePermission('wholesale.order.create'), requirePermission('pos.sale.create'), async (req, res) => {
  const input = parse(z.object({
    lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli, batchId: uuid.optional(), serialNos: z.array(z.string().trim().min(1).max(40)).max(500).optional() })).min(1, 'Choose what is delivered').max(500),
    payments: z.array(z.object({ method: PAY_METHOD.extract(['cash', 'upi', 'card', 'bank']), amountMinor: minor, reference: optStr(80) })).max(5).default([]), notes: optStr(300),
  }), req.body);
  const id = await inScope(req);
  const { row, replayed } = await once(req, async (key) => {
    const sale = await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: INVOICE_INCLUDE });
    return sale ? { order: await loadOrder(id), sale: invoiceOut(sale) as Awaited<ReturnType<typeof deliverOrder>>['sale'] } : null;
  }, async (idempotencyKey) => deliverOrder(await ctxFrom(req), id, { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'sales_order.delivered', entity: 'salesOrder', entityId: id, branchId: row.order.branchId, summary: `Sales order ${row.order.number}: bill ${row.sale.number} for ${rupee(row.sale.totalMinor)}${row.order.status === 'fulfilled' ? ', complete' : ', rest still open'}` });
  res.status(201).json(row);
});
ordersRouter.post('/sales-orders/:id/end', requirePermission('wholesale.order.create'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const o = await endOrder(await ctxFrom(req), await inScope(req), reason);
  await audit(req, { action: `sales_order.${o.status}`, entity: 'salesOrder', entityId: o.id, branchId: o.branchId, summary: `Sales order ${o.number} ${o.status}: ${reason}` });
  res.json(o);
});

/** Goods of an order that come back, whichever of its bills they were on. */
ordersRouter.post('/sales-orders/:id/return', requirePermission('wholesale.order.view'), requirePermission('pos.sale.refund'), requireFeature('wholesale.advanced'), async (req, res) => {
  const input = parse(z.object({ lines: z.array(returnLine).min(1, 'Choose what comes back').max(500), refundMethod: z.enum(['cash', 'upi', 'card', 'bank', 'store_credit']), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  const id = await inScope(req);
  const beyond = new Set<string>();
  const r = await returnFromOrder(await ctxFrom(req), id, { ...input, idempotencyKey: req.get('idempotency-key')?.slice(0, 80) }, async (billId) => { const why = await assertPolicy(req, billId, input); if (why) beyond.add(why); });
  if (!r.replayed) await audit(req, { action: 'sales_order.returned', entity: 'salesOrder', entityId: id, branchId: r.order.branchId, summary: `Sales order ${r.order.number}: goods back on ${r.notes.map((n) => n.number).join(', ')} for ${rupee(r.notes.reduce((a, n) => a + n.totalMinor, 0))}: ${input.reason}${beyond.size ? ` (approved although ${[...beyond].join('; ')})` : ''}` });
  res.status(201).json({ creditNotes: r.notes });
});

ordersRouter.get('/back-orders', requirePermission('wholesale.backorder.view'), async (req, res) => {
  res.json({ items: await backOrders(branchIdsFor(req)) });
});
ordersRouter.post('/back-orders/allocate', requirePermission('wholesale.backorder.manage'), async (req, res) => {
  const { warehouseId, productId } = parse(z.object({ warehouseId: uuid, productId: uuid.optional() }), req.body);
  const w = await db().warehouse.findFirst({ where: { id: warehouseId, archivedAt: null, ...branchScope({ auth: req.auth, query: {} }) }, select: { branchId: true, name: true } });
  if (!w) throw notFound('Stock location');
  const r = await allocateBackOrders(await ctxFrom(req), warehouseId, productId);
  if (r.orders) await audit(req, { action: 'back_orders.allocated', entity: 'warehouse', entityId: warehouseId, branchId: w.branchId, summary: `${r.qtyMilli / 1000} units at ${w.name} kept for ${r.orders} waiting ${r.orders === 1 ? 'order' : 'orders'}` });
  res.json(r);
});
