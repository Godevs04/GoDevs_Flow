import { grossWithWastage } from '@godevsflow/shared/billing';
import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { minor, objectId, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Warehouse } from '../../models';
import { Product, Recipe, StockMovement } from '../../models/business';
import { DiningTable, Floor, Reservation, RestaurantOrder } from '../../models/industry';
import { emit } from '../../realtime';
import { createSale, quoteSale, priceFor } from '../sales/sales.service';

export const restaurantRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : typeof req.query.branchId === 'string' ? req.query.branchId : undefined);

function lineTotal(i: { qtyMilli?: number | null; unitPriceMinor?: number | null; modifiers?: { priceMinor?: number | null }[] }) {
  const unit = (i.unitPriceMinor ?? 0) + (i.modifiers ?? []).reduce((a, m) => a + (m.priceMinor ?? 0), 0);
  return Math.round((unit * (i.qtyMilli ?? 0)) / 1000);
}

function summarise(o: { items: { status?: string | null; qtyMilli?: number | null; unitPriceMinor?: number | null; modifiers?: { priceMinor?: number | null }[]; billedInvoiceId?: unknown }[] }) {
  const live = o.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  return {
    amountMinor: live.reduce((a, i) => a + lineTotal(i), 0),
    itemCount: live.length,
    unsent: live.filter((i) => i.status === 'new').length,
    cooking: live.filter((i) => i.status === 'sent' || i.status === 'preparing').length,
    ready: live.filter((i) => i.status === 'ready').length,
  };
}

async function loadOrder(req: Request, id: Types.ObjectId) {
  const o = await RestaurantOrder.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!o) throw notFound('Order');
  return o;
}

function broadcast(req: Request, branchId: Types.ObjectId, event: string, payload: unknown, channels: ('kitchen' | 'floor')[] = ['kitchen', 'floor']) {
  emit(req.auth!.organizationId, branchId, channels, event, payload);
}

// ---------------------------------------------------------------- floor plan

restaurantRouter.get('/restaurant/floor', requirePermission('restaurant.order.view', { branchFrom: bodyBranch }), async (req, res) => {
  const branchId = typeof req.query.branchId === 'string' && Types.ObjectId.isValid(req.query.branchId) ? new Types.ObjectId(req.query.branchId) : undefined;
  if (!branchId) throw new AppError('VALIDATION_FAILED', 'Choose a branch');
  const [floors, tables, orders, reservations] = await Promise.all([
    Floor.find({ branchId }).sort({ sort: 1, name: 1 }).lean(),
    DiningTable.find({ branchId, archivedAt: null }).sort({ name: 1 }).lean(),
    RestaurantOrder.find({ branchId, status: 'open' }).lean(),
    Reservation.find({ branchId, status: 'booked', at: { $gte: new Date(Date.now() - 3600_000), $lte: new Date(Date.now() + 12 * 3600_000) } }).sort({ at: 1 }).lean(),
  ]);
  const byTable = new Map(orders.filter((o) => o.tableId).map((o) => [String(o.tableId), o]));
  res.json({
    floors,
    tables: tables.map((t) => { const o = byTable.get(String(t._id)); return { ...t, order: o ? { _id: o._id, number: o.number, covers: o.covers, openedAt: o.openedAt, waiterName: o.waiterName, ...summarise(o) } : null, reservation: reservations.find((r) => String(r.tableId) === String(t._id)) ?? null }; }),
    takeaway: orders.filter((o) => !o.tableId).map((o) => ({ _id: o._id, number: o.number, token: o.token, type: o.type, customer: o.customer, openedAt: o.openedAt, ...summarise(o) })),
    reservations,
  });
});

restaurantRouter.post('/restaurant/floors', requirePermission('restaurant.table.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, name: z.string().trim().min(1).max(40), sort: z.number().int().optional() }), req.body);
  try {
    const f = await Floor.create(input);
    res.status(201).json(f);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A floor with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

restaurantRouter.post('/restaurant/tables', requirePermission('restaurant.table.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, floorId: objectId, name: z.string().trim().min(1).max(20), seats: z.number().int().min(1).max(40).default(4), shape: z.enum(['square', 'round', 'long']).default('square'), x: z.number().int().min(0).max(40).default(0), y: z.number().int().min(0).max(40).default(0) }), req.body);
  try {
    const [t] = await DiningTable.create([input]);
    await audit(req, { action: 'table.created', entity: 'diningTable', entityId: t!._id, summary: `Table ${input.name} added` });
    res.status(201).json(t);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A table with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

restaurantRouter.patch('/restaurant/tables/:id', requirePermission('restaurant.table.manage'), async (req, res) => {
  const input = parsePatch(z.object({ name: z.string().trim().min(1).max(20), seats: z.number().int().min(1).max(40), shape: z.enum(['square', 'round', 'long']), x: z.number().int().min(0).max(40), y: z.number().int().min(0).max(40), floorId: objectId }).partial(), req.body);
  const t = await DiningTable.findOneAndUpdate({ _id: idParam(req, 'id', 'Table'), ...branchScope(req) }, { $set: input }, { returnDocument: 'after' }).lean();
  if (!t) throw notFound('Table');
  res.json(t);
});

restaurantRouter.delete('/restaurant/tables/:id', requirePermission('restaurant.table.manage'), async (req, res) => {
  const t = await DiningTable.findOne({ _id: idParam(req, 'id', 'Table'), ...branchScope(req) }).lean();
  if (!t) throw notFound('Table');
  if (t.status === 'occupied') throw new AppError('INVALID_STATE', 'Close the open order on this table first');
  await DiningTable.updateOne({ _id: t._id }, { $set: { archivedAt: new Date(), name: `${t.name}~${Date.now()}` } });
  res.status(204).end();
});

// ---------------------------------------------------------------- orders

const itemInput = z.object({ productId: objectId, qtyMilli, modifiers: z.array(z.string().trim().max(60)).max(20).default([]), note: optStr(140) });

async function priceItems(items: z.infer<typeof itemInput>[]) {
  const products = new Map((await Product.find({ _id: { $in: items.map((i) => i.productId) }, status: 'active' }).lean()).map((p) => [String(p._id), p]));
  return items.map((i) => {
    const p = products.get(i.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', 'This item is no longer on the menu');
    const mods = i.modifiers.map((name) => {
      const m = p.menu?.modifiers?.find((x) => x.name === name);
      if (!m) throw new AppError('VALIDATION_FAILED', `${name} is not an option for ${p.name}`);
      return { name: m.name!, priceMinor: m.priceMinor ?? 0 };
    });
    return { _id: new Types.ObjectId(), productId: p._id, name: p.name, qtyMilli: i.qtyMilli, unitPriceMinor: priceFor(p), modifiers: mods, note: i.note, station: p.menu?.station ?? 'Kitchen', foodType: p.menu?.foodType, status: 'new' as const };
  });
}

restaurantRouter.post('/restaurant/orders', requirePermission('restaurant.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, type: z.enum(['dine_in', 'takeaway', 'delivery']), tableId: objectId.optional(), covers: z.number().int().min(1).max(60).optional(),
    customer: z.object({ name: optStr(80), phone: optStr(20), address: optStr(200) }).optional(), items: z.array(itemInput).max(100).default([]),
  }), req.body);
  if (input.type === 'dine_in' && !input.tableId) throw new AppError('VALIDATION_FAILED', 'Choose a table', { fields: { tableId: 'Required for dine-in' } });
  if (input.type === 'delivery' && !input.customer?.phone) throw new AppError('VALIDATION_FAILED', 'Enter the customer phone for delivery', { fields: { 'customer.phone': 'Required' } });
  const items = await priceItems(input.items);
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  const order = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    let table = null;
    if (input.tableId) {
      table = await DiningTable.findOneAndUpdate({ _id: input.tableId, branchId: input.branchId, status: { $in: ['free', 'reserved'] }, archivedAt: null }, { $set: { status: 'occupied' } }, { session, returnDocument: 'after' }).lean();
      if (!table) throw new AppError('INVALID_STATE', 'This table already has an open order');
    }
    const number = await nextNumber(session, 'ORD', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const today = new Date().toISOString().slice(0, 10);
    const token = input.type === 'dine_in' ? undefined : Number((await nextNumber(session, `TOKEN-${today}`, { pad: 1, plain: true })).replace(/\D/g, '')) || undefined;
    const [o] = await RestaurantOrder.create([{ number, token, branchId: input.branchId, type: input.type, tableId: table?._id, tableName: table?.name, covers: input.covers, customer: input.customer, waiterName: req.auth!.userName, items, createdBy: req.auth!.userId, createdByName: req.auth!.userName }], { session });
    if (table) await DiningTable.updateOne({ _id: table._id }, { $set: { currentOrderId: o!._id } }, { session });
    return o!.toObject();
  });
  broadcast(req, order.branchId as Types.ObjectId, 'order.updated', { orderId: order._id }, ['floor']);
  res.status(201).json(order);
});

restaurantRouter.get('/restaurant/orders/:id', requirePermission('restaurant.order.view'), async (req, res) => {
  const o = await loadOrder(req, idParam(req, 'id', 'Order'));
  res.json({ ...o, ...summarise(o), items: o.items.map((i) => ({ ...i, totalMinor: lineTotal(i) })) });
});

restaurantRouter.get('/restaurant/orders', requirePermission('restaurant.order.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchScope(req) };
  filter.status = typeof req.query.status === 'string' ? req.query.status : 'open';
  const items = await RestaurantOrder.find(filter).sort({ openedAt: -1 }).limit(200).lean();
  res.json({ items: items.map((o) => ({ ...o, ...summarise(o) })) });
});

restaurantRouter.post('/restaurant/orders/:id/items', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const input = parse(z.object({ items: z.array(itemInput).min(1).max(100) }), req.body);
  const items = await priceItems(input.items);
  const o = await RestaurantOrder.findOneAndUpdate({ _id: id, status: 'open', ...branchScope(req) }, { $push: { items: { $each: items } } }, { returnDocument: 'after' }).lean();
  if (!o) throw new AppError('INVALID_STATE', 'This order is closed');
  broadcast(req, o.branchId as Types.ObjectId, 'order.updated', { orderId: id }, ['floor']);
  res.json({ ...o, ...summarise(o) });
});

restaurantRouter.patch('/restaurant/orders/:id/items/:itemId', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const itemId = idParam(req, 'itemId', 'Item');
  const input = parse(z.object({ qtyMilli: qtyMilli.optional(), note: optStr(140) }), req.body);
  const set: Record<string, unknown> = {};
  if (input.qtyMilli) set['items.$.qtyMilli'] = input.qtyMilli;
  if (input.note !== undefined) set['items.$.note'] = input.note;
  const o = await RestaurantOrder.findOneAndUpdate({ _id: id, status: 'open', ...branchScope(req), items: { $elemMatch: { _id: itemId, status: 'new' } } }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!o) throw new AppError('INVALID_STATE', 'Only items not yet sent to the kitchen can be changed');
  res.json({ ...o, ...summarise(o) });
});

/** Unsent items are removed; items already in the kitchen are cancelled with a reason (needs void permission). */
restaurantRouter.post('/restaurant/orders/:id/items/:itemId/cancel', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const itemId = idParam(req, 'itemId', 'Item');
  const o = await loadOrder(req, id);
  const item = o.items.find((i) => String(i._id) === String(itemId));
  if (!item || item.status === 'cancelled' || item.billedInvoiceId) throw notFound('Item');
  if (item.status === 'new') {
    await RestaurantOrder.updateOne({ _id: id, status: 'open' }, { $pull: { items: { _id: itemId, status: 'new' } } });
  } else {
    const { evaluate } = await import('@godevsflow/shared/permissions');
    if (!evaluate(req.auth!, 'restaurant.order.void').allowed) throw new AppError('FORBIDDEN', 'A manager must cancel items already sent to the kitchen', { permission: 'restaurant.order.void' });
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(140) }), req.body);
    await RestaurantOrder.updateOne({ _id: id, 'items._id': itemId }, { $set: { 'items.$.status': 'cancelled', 'items.$.cancelReason': reason } });
    await audit(req, { action: 'order.item_cancelled', entity: 'restaurantOrder', entityId: id, summary: `${item.name} cancelled on ${o.number}: ${reason}` });
    broadcast(req, o.branchId as Types.ObjectId, 'kitchen.updated', { orderId: id });
  }
  const after = await RestaurantOrder.findById(id).lean();
  res.json({ ...after, ...summarise(after!) });
});

/** Sends every unsent item to the kitchen, one KOT per station. */
restaurantRouter.post('/restaurant/orders/:id/kot', requirePermission('restaurant.order.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const o = await loadOrder(req, id);
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
  const pending = o.items.filter((i) => i.status === 'new');
  if (!pending.length) throw new AppError('INVALID_STATE', 'Nothing new to send to the kitchen');
  const branch = await Branch.findById(o.branchId, { code: 1 }).lean();
  const stations = [...new Set(pending.map((i) => i.station ?? 'Kitchen'))];
  const kots = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const out = [];
    for (const station of stations) {
      const no = await nextNumber(session, 'KOT', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
      const ids = pending.filter((i) => (i.station ?? 'Kitchen') === station).map((i) => i._id);
      const at = new Date();
      const r = await RestaurantOrder.updateOne({ _id: id, status: 'open' }, { $set: { 'items.$[i].status': 'sent', 'items.$[i].kotNo': no, 'items.$[i].sentAt': at }, $push: { kots: { no, at, station, by: req.auth!.userName } } }, { arrayFilters: [{ 'i._id': { $in: ids }, 'i.status': 'new' }], session });
      if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The order changed; try again');
      out.push({ no, station, at, table: o.tableName, type: o.type, token: o.token, orderNumber: o.number, items: pending.filter((i) => ids.some((x) => String(x) === String(i._id))).map((i) => ({ name: i.name, qtyMilli: i.qtyMilli, note: i.note, modifiers: i.modifiers?.map((m) => m.name) })) });
    }
    return out;
  });
  broadcast(req, o.branchId as Types.ObjectId, 'kitchen.updated', { orderId: id, kots: kots.map((k) => k.no) });
  res.json({ kots });
});

restaurantRouter.post('/restaurant/orders/:id/transfer', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const { tableId } = parse(z.object({ tableId: objectId }), req.body);
  const o = await loadOrder(req, id);
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
  await inTransaction(async (session) => {
    const to = await DiningTable.findOneAndUpdate({ _id: tableId, branchId: o.branchId, status: { $in: ['free', 'reserved'] }, archivedAt: null }, { $set: { status: 'occupied', currentOrderId: id } }, { session, returnDocument: 'after' }).lean();
    if (!to) throw new AppError('INVALID_STATE', 'That table is not free');
    if (o.tableId) await DiningTable.updateOne({ _id: o.tableId }, { $set: { status: 'free' }, $unset: { currentOrderId: 1 } }, { session });
    await RestaurantOrder.updateOne({ _id: id }, { $set: { tableId: to._id, tableName: to.name, type: 'dine_in' } }, { session });
  });
  await audit(req, { action: 'order.transferred', entity: 'restaurantOrder', entityId: id, summary: `${o.number} moved from ${o.tableName ?? o.type} to another table` });
  broadcast(req, o.branchId as Types.ObjectId, 'order.updated', { orderId: id });
  res.json(await RestaurantOrder.findById(id).lean());
});

/** Merges another open order (e.g. a neighbouring table) into this one and frees its table. */
restaurantRouter.post('/restaurant/orders/:id/merge', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const { fromOrderId } = parse(z.object({ fromOrderId: objectId }), req.body);
  if (fromOrderId === String(id)) throw new AppError('VALIDATION_FAILED', 'Choose a different order');
  const target = await loadOrder(req, id);
  await inTransaction(async (session) => {
    const src = await RestaurantOrder.findOneAndUpdate({ _id: fromOrderId, branchId: target.branchId, status: 'open' }, { $set: { status: 'cancelled', closedAt: new Date() } }, { session }).lean();
    if (!src) throw new AppError('INVALID_STATE', 'The other order is not open');
    if (src.items.some((i) => i.billedInvoiceId)) throw new AppError('INVALID_STATE', 'The other order is partly billed; bill it separately');
    const r = await RestaurantOrder.updateOne({ _id: id, status: 'open' }, { $push: { items: { $each: src.items }, kots: { $each: src.kots } }, $inc: { covers: src.covers ?? 0 } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'This order is closed');
    if (src.tableId) await DiningTable.updateOne({ _id: src.tableId }, { $set: { status: 'free' }, $unset: { currentOrderId: 1 } }, { session });
  });
  await audit(req, { action: 'order.merged', entity: 'restaurantOrder', entityId: id, summary: `Order merged into ${target.number}` });
  broadcast(req, target.branchId as Types.ObjectId, 'order.updated', { orderId: id });
  res.json(await RestaurantOrder.findById(id).lean());
});

/** Bills the whole order or selected items (split bill). Closes the order when nothing is left. */
restaurantRouter.post('/restaurant/orders/:id/bill', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const input = parse(z.object({
    itemIds: z.array(objectId).optional(), customerId: objectId.optional(), newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20) }).optional(),
    billDiscountMinor: minor.optional(), discountRate: rate.optional(),
    payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80), creditNoteId: objectId.optional() })).max(10).default([]),
    tenderedMinor: minor.optional(), serviceChargeRate: rate.optional(), notes: optStr(300), preview: z.boolean().optional(),
  }), req.body);
  const o = await loadOrder(req, id);
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is already closed');
  const open = o.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  const chosen = input.itemIds ? open.filter((i) => input.itemIds!.includes(String(i._id))) : open;
  if (!chosen.length) throw new AppError('VALIDATION_FAILED', 'Nothing to bill');
  if (chosen.some((i) => i.status === 'new')) throw new AppError('INVALID_STATE', 'Send the remaining items to the kitchen, or remove them, before billing');
  const key = req.get('idempotency-key')?.slice(0, 80);
  const billLines = chosen.map((i) => ({
    productId: String(i.productId), qtyMilli: i.qtyMilli!, unitPriceMinor: (i.unitPriceMinor ?? 0) + (i.modifiers ?? []).reduce((a, m) => a + (m.priceMinor ?? 0), 0),
    name: i.modifiers?.length ? `${i.name} + ${i.modifiers.map((m) => m.name).join(', ')}` : i.name ?? undefined, note: i.note ?? undefined, discountRate: input.discountRate,
  }));
  if (input.preview) {
    res.json(await quoteSale(await ctxFrom(req), { branchId: String(o.branchId), customerId: input.customerId, lines: billLines, billDiscountMinor: input.billDiscountMinor }));
    return;
  }
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const lines = billLines;
    const sale = await createSale(ctx, {
      branchId: String(o.branchId), customerId: input.customerId, newCustomer: input.newCustomer ?? (o.customer?.phone && o.customer?.name ? { name: o.customer.name, phone: o.customer.phone } : undefined),
      lines, billDiscountMinor: input.billDiscountMinor, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: input.notes ?? (o.tableName ? `Table ${o.tableName}` : `${o.type} #${o.token ?? ''}`),
      idempotencyKey: key, source: { kind: 'restaurant_order', id: o._id, number: o.number }, trustedPrices: true,
    });
    const ids = chosen.map((i) => i._id);
    await RestaurantOrder.updateOne({ _id: id }, { $set: { 'items.$[i].billedInvoiceId': sale._id, 'items.$[i].status': 'served' } }, { arrayFilters: [{ 'i._id': { $in: ids } }], session });
    const after = await RestaurantOrder.findById(id, null, { session }).lean();
    const left = after!.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId).length;
    if (!left) {
      await RestaurantOrder.updateOne({ _id: id }, { $set: { status: 'billed', closedAt: new Date(), invoiceId: sale._id, invoiceNumber: sale.number } }, { session });
      if (o.tableId) await DiningTable.updateOne({ _id: o.tableId }, { $set: { status: 'free' }, $unset: { currentOrderId: 1 } }, { session });
    }
    return sale;
  });
  await audit(req, { action: 'invoice.created', entity: 'salesInvoice', entityId: inv._id, summary: `Invoice ${inv.number} for ${o.number} (₹${(inv.totalMinor! / 100).toFixed(2)})` });
  broadcast(req, o.branchId as Types.ObjectId, 'order.updated', { orderId: id }, ['floor']);
  res.status(201).json(inv);
});

/** Cancels an order with nothing billed; manager-only once items reached the kitchen. */
restaurantRouter.post('/restaurant/orders/:id/cancel', requirePermission('restaurant.order.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(140) }), req.body);
  const o = await loadOrder(req, id);
  if (o.items.some((i) => i.billedInvoiceId)) throw new AppError('INVALID_STATE', 'Part of this order is billed; cancel the remaining items instead');
  await inTransaction(async (session) => {
    const r = await RestaurantOrder.updateOne({ _id: id, status: 'open' }, { $set: { status: 'cancelled', closedAt: new Date(), 'items.$[].status': 'cancelled' } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'This order is not open');
    if (o.tableId) await DiningTable.updateOne({ _id: o.tableId }, { $set: { status: 'free' }, $unset: { currentOrderId: 1 } }, { session });
  });
  await audit(req, { action: 'order.cancelled', entity: 'restaurantOrder', entityId: id, summary: `Order ${o.number} cancelled: ${reason}` });
  broadcast(req, o.branchId as Types.ObjectId, 'kitchen.updated', { orderId: id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- kitchen display

restaurantRouter.get('/restaurant/kitchen', requirePermission('restaurant.kitchen.view', { branchFrom: bodyBranch }), async (req, res) => {
  const branchId = typeof req.query.branchId === 'string' && Types.ObjectId.isValid(req.query.branchId) ? new Types.ObjectId(req.query.branchId) : undefined;
  if (!branchId) throw new AppError('VALIDATION_FAILED', 'Choose a branch');
  const station = typeof req.query.station === 'string' && req.query.station ? req.query.station : undefined;
  const recent = new Date(Date.now() - 20 * 60_000);
  const orders = await RestaurantOrder.find({ branchId, $or: [{ status: 'open' }, { closedAt: { $gte: recent } }], 'items.status': { $in: ['sent', 'preparing', 'ready'] } }).lean();
  const tickets = new Map<string, { kotNo: string; orderId: Types.ObjectId; orderNumber: string; table?: string | null; type: string; token?: number | null; station: string; sentAt: Date; items: unknown[] }>();
  for (const o of orders) {
    for (const i of o.items) {
      if (!['sent', 'preparing', 'ready'].includes(i.status ?? '')) continue;
      if (i.status === 'ready' && i.readyAt && i.readyAt < recent) continue;
      if (station && i.station !== station) continue;
      const k = i.kotNo ?? 'KOT';
      const t = tickets.get(k) ?? { kotNo: k, orderId: o._id, orderNumber: o.number, table: o.tableName, type: o.type, token: o.token, station: i.station ?? 'Kitchen', sentAt: i.sentAt ?? o.openedAt!, items: [] };
      t.items.push({ _id: i._id, name: i.name, qtyMilli: i.qtyMilli, note: i.note, modifiers: i.modifiers?.map((m) => m.name), status: i.status, foodType: i.foodType });
      tickets.set(k, t);
    }
  }
  const stations = [...new Set((await Product.find({ kind: 'menu_item', status: 'active' }, { 'menu.station': 1 }).lean()).map((p) => p.menu?.station ?? 'Kitchen'))];
  res.json({ tickets: [...tickets.values()].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt)), stations, serverTime: new Date() });
});

restaurantRouter.post('/restaurant/kitchen/:orderId/items/:itemId', requirePermission('restaurant.kitchen.edit'), async (req, res) => {
  const orderId = idParam(req, 'orderId', 'Order');
  const itemId = idParam(req, 'itemId', 'Item');
  const { status } = parse(z.object({ status: z.enum(['preparing', 'ready', 'served', 'sent']) }), req.body);
  const from: Record<string, string[]> = { preparing: ['sent'], ready: ['sent', 'preparing'], served: ['ready'], sent: ['preparing', 'ready'] };
  const o = await RestaurantOrder.findOneAndUpdate(
    { _id: orderId, ...branchScope(req), items: { $elemMatch: { _id: itemId, status: { $in: from[status] } } } },
    { $set: { 'items.$.status': status, ...(status === 'ready' ? { 'items.$.readyAt': new Date() } : {}) } },
    { returnDocument: 'after' },
  ).lean();
  if (!o) throw new AppError('INVALID_STATE', 'This item has already moved on');
  const item = o.items.find((i) => String(i._id) === String(itemId));
  broadcast(req, o.branchId as Types.ObjectId, 'kitchen.updated', { orderId, itemId, status, table: o.tableName, name: item?.name });
  res.json({ ok: true, status });
});

// ---------------------------------------------------------------- reservations

restaurantRouter.get('/restaurant/reservations', requirePermission('restaurant.order.view'), async (req, res) => {
  const day = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from.getTime() + 86_400_000);
  res.json({ items: await Reservation.find({ ...branchScope(req), at: { $gte: from, $lt: to } }).sort({ at: 1 }).lean() });
});

restaurantRouter.post('/restaurant/reservations', requirePermission('restaurant.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, name: z.string().trim().min(2).max(80), phone: optStr(20), at: z.string().datetime({ local: true, offset: true }), covers: z.number().int().min(1).max(60), tableId: objectId.optional(), note: optStr(200) }), req.body);
  const [r] = await Reservation.create([{ ...input, at: new Date(input.at) }]);
  res.status(201).json(r);
});

restaurantRouter.post('/restaurant/reservations/:id/:status', requirePermission('restaurant.order.create'), async (req, res) => {
  const status = String(req.params.status);
  if (!['seated', 'cancelled', 'no_show'].includes(status)) throw notFound('Route');
  const r = await Reservation.findOneAndUpdate({ _id: idParam(req, 'id', 'Reservation'), status: 'booked', ...branchScope(req) }, { $set: { status } }, { returnDocument: 'after' }).lean();
  if (!r) throw new AppError('INVALID_STATE', 'This reservation is no longer open');
  res.json(r);
});

// ---------------------------------------------------------------- food cost

restaurantRouter.get('/restaurant/food-cost', requirePermission('restaurant.recipe.view'), async (_req, res) => {
  const menu = await Product.find({ kind: 'menu_item', status: 'active' }, { name: 1, salePriceMinor: 1, taxRate: 1, priceIncludesTax: 1, categoryId: 1, 'menu.station': 1 }).sort({ name: 1 }).lean();
  const recipes = await Recipe.find({ productId: { $in: menu.map((m) => m._id) } }).lean();
  const ing = new Map((await Product.find({ _id: { $in: recipes.flatMap((r) => r.ingredients.map((i) => i.productId)) } }, { name: 1, unit: 1, avgCostMinor: 1, purchasePriceMinor: 1 }).lean()).map((p) => [String(p._id), p]));
  const rows = menu.map((m) => {
    const r = recipes.find((x) => String(x.productId) === String(m._id));
    const lines = (r?.ingredients ?? []).map((i) => {
      const p = ing.get(String(i.productId));
      const unit = p?.avgCostMinor || p?.purchasePriceMinor || 0;
      const gross = grossWithWastage(i.qtyMilli, i.wastageRate ?? 0);
      return { productId: i.productId, name: p?.name, unit: p?.unit, qtyMilli: i.qtyMilli, wastageRate: i.wastageRate ?? 0, grossQtyMilli: gross, costMinor: Math.round((unit * gross) / 1000) };
    });
    const cost = lines.reduce((a, l) => a + l.costMinor, 0);
    const net = m.priceIncludesTax ? Math.round(((m.salePriceMinor ?? 0) * 10_000) / (10_000 + (m.taxRate ?? 0))) : m.salePriceMinor ?? 0;
    return { _id: m._id, name: m.name, station: m.menu?.station, priceMinor: m.salePriceMinor, netPriceMinor: net, costMinor: cost, foodCostPct: net ? Math.round((cost * 1000) / net) / 10 : null, hasRecipe: Boolean(r), ingredients: lines };
  });
  res.json({ items: rows });
});

/**
 * Theoretical vs actual ingredient usage for a period. Theoretical is what the recipes say the
 * dishes sold should have used (including each line's expected wastage), net of voided bills.
 * Actual adds what the kitchen recorded beyond that: wastage entries, stock-count differences and
 * other adjustments of the same ingredients at the same locations. Variance = actual − theoretical.
 */
restaurantRouter.get('/restaurant/food-cost/variance', requirePermission('restaurant.recipe.view'), async (req, res) => {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const to = typeof req.query.to === 'string' && day.test(req.query.to) ? req.query.to : today;
  const from = typeof req.query.from === 'string' && day.test(req.query.from) ? req.query.from : `${to.slice(0, 8)}01`;
  if (from > to) throw new AppError('VALIDATION_FAILED', 'The start date is after the end date', { fields: { from: 'After end' } });
  const range = { $gte: new Date(`${from}T00:00:00+05:30`), $lte: new Date(`${to}T23:59:59.999+05:30`) };
  const scope = branchScope(req);
  const whFilter: Record<string, unknown> = { ...scope };
  if (typeof req.query.warehouseId === 'string' && Types.ObjectId.isValid(req.query.warehouseId)) whFilter._id = new Types.ObjectId(req.query.warehouseId);
  const warehouses = await Warehouse.find(whFilter, { _id: 1 }).lean();
  const whIds = warehouses.map((w) => w._id);
  const recipes = await Recipe.find({}, { ingredients: 1 }).lean();
  const ingIds = [...new Set(recipes.flatMap((r) => r.ingredients.map((i) => String(i.productId))))].map((id) => new Types.ObjectId(id));
  const base = { productId: { $in: ingIds }, warehouseId: { $in: whIds }, date: range };

  const recipeMoves = await StockMovement.find({ ...base, type: 'sale', reason: { $regex: '^Recipe: ' } }, { productId: 1, qtyMilli: 1, 'ref.id': 1, valueMinor: 1 }).lean();
  const soldRefs = [...new Set(recipeMoves.map((m) => String(m.ref?.id)))].map((id) => new Types.ObjectId(id));
  const voids = soldRefs.length ? await StockMovement.find({ ...base, type: 'sale_return', 'ref.kind': 'sales_invoice_void', 'ref.id': { $in: soldRefs } }, { productId: 1, qtyMilli: 1 }).lean() : [];
  const losses = await StockMovement.find({ ...base, type: { $in: ['wastage', 'count', 'adjustment'] } }, { productId: 1, qtyMilli: 1, type: 1 }).lean();

  const rows = new Map<string, { theoreticalMilli: number; wastageMilli: number; countMilli: number; adjustmentMilli: number }>();
  const row = (id: unknown) => {
    const k = String(id);
    if (!rows.has(k)) rows.set(k, { theoreticalMilli: 0, wastageMilli: 0, countMilli: 0, adjustmentMilli: 0 });
    return rows.get(k)!;
  };
  for (const m of recipeMoves) row(m.productId).theoreticalMilli += -m.qtyMilli;
  for (const m of voids) row(m.productId).theoreticalMilli -= m.qtyMilli;
  // Losses are recorded as negative movements; gains (count surplus) reduce actual usage.
  for (const m of losses) {
    const r = row(m.productId);
    if (m.type === 'wastage') r.wastageMilli += -m.qtyMilli;
    else if (m.type === 'count') r.countMilli += -m.qtyMilli;
    else r.adjustmentMilli += -m.qtyMilli;
  }
  const products = new Map((await Product.find({ _id: { $in: [...rows.keys()].map((k) => new Types.ObjectId(k)) } }, { name: 1, unit: 1, avgCostMinor: 1, purchasePriceMinor: 1 }).lean()).map((p) => [String(p._id), p]));
  const items = [...rows.entries()].map(([id, r]) => {
    const p = products.get(id);
    const unitCost = p?.avgCostMinor || p?.purchasePriceMinor || 0;
    const actualMilli = r.theoreticalMilli + r.wastageMilli + r.countMilli + r.adjustmentMilli;
    const varianceMilli = actualMilli - r.theoreticalMilli;
    const val = (q: number) => Math.round((unitCost * q) / 1000);
    return {
      productId: id, name: p?.name ?? 'Removed item', unit: p?.unit, unitCostMinor: unitCost, ...r, actualMilli, varianceMilli,
      theoreticalMinor: val(r.theoreticalMilli), actualMinor: val(actualMilli), varianceMinor: val(varianceMilli),
      variancePct: r.theoreticalMilli ? Math.round((varianceMilli * 1000) / r.theoreticalMilli) / 10 : null,
    };
  }).filter((x) => x.theoreticalMilli || x.actualMilli).sort((a, b) => Math.abs(b.varianceMinor) - Math.abs(a.varianceMinor));
  const totals = items.reduce((a, x) => ({ theoreticalMinor: a.theoreticalMinor + x.theoreticalMinor, actualMinor: a.actualMinor + x.actualMinor, varianceMinor: a.varianceMinor + x.varianceMinor }), { theoreticalMinor: 0, actualMinor: 0, varianceMinor: 0 });
  res.json({ from, to, items, totals: { ...totals, variancePct: totals.theoreticalMinor ? Math.round((totals.varianceMinor * 1000) / totals.theoreticalMinor) / 10 : null } });
});
