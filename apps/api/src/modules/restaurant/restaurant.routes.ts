import { grossWithWastage } from '@godevsflow/shared/billing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { anyChargesGst } from '../../lib/gst';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, uuid, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { emit } from '../../realtime';
import { assertPriceMrp } from '../catalog/mrp';
import { productOut } from '../catalog/product-view';
import { createSale, quoteSale, priceFor } from '../sales/sales.service';
import { lineTotal, modifiersOf, ORDER_INCLUDE, orderOut, summarise, type Modifier, type OrderRow } from './views';

export const restaurantRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : typeof req.query.branchId === 'string' ? req.query.branchId : undefined);
const ORDER_STATUS = ['open', 'billed', 'cancelled'] as const;

async function loadOrder(req: Request, id: string) {
  const o = await db().restaurantOrder.findFirst({ where: { id, ...branchScope(req) }, include: ORDER_INCLUDE });
  if (!o) throw notFound('Order');
  return o;
}

const fullOrder = async (id: string) => orderOut((await db().restaurantOrder.findUniqueOrThrow({ where: { id }, include: ORDER_INCLUDE })));

/** Locks the order row for the rest of the transaction (item numbering, merge, billing). */
async function lockOrder(id: string) {
  const [row] = await rawQuery<{ status: string; covers: number | null }>(Prisma.sql`
    SELECT status::text, covers FROM restaurant_orders WHERE "organizationId" = ${currentTenant()!.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  return row;
}

async function nextLineNo(orderId: string) {
  const agg = await db().restaurantOrderItem.aggregate({ where: { orderId }, _max: { lineNo: true } });
  return (agg._max.lineNo ?? -1) + 1;
}

/** Frees a table whose order closed or moved. */
const freeTable = (tableId: string | null | undefined) => (tableId ? db().diningTable.updateMany({ where: { id: tableId }, data: { status: 'free', currentOrderId: null } }) : null);

function broadcast(req: Request, branchId: string, event: string, payload: unknown, channels: ('kitchen' | 'floor')[] = ['kitchen', 'floor']) {
  emit(req.auth!.organizationId, branchId, channels, event, payload);
}

// ---------------------------------------------------------------- floor plan

restaurantRouter.get('/restaurant/floor', requirePermission('restaurant.order.view', { branchFrom: bodyBranch }), async (req, res) => {
  const branchId = uid(req.query.branchId);
  if (!branchId) throw new AppError('VALIDATION_FAILED', 'Choose a branch');
  const [floors, tables, orders, reservations] = await Promise.all([
    db().floor.findMany({ where: { branchId }, orderBy: [{ sort: 'asc' }, { name: 'asc' }] }),
    db().diningTable.findMany({ where: { branchId, archivedAt: null }, orderBy: { name: 'asc' } }),
    db().restaurantOrder.findMany({ where: { branchId, status: 'open' }, include: ORDER_INCLUDE }),
    db().tableReservation.findMany({ where: { branchId, status: 'booked', at: { gte: new Date(Date.now() - 3600_000), lte: new Date(Date.now() + 12 * 3600_000) } }, orderBy: { at: 'asc' } }),
  ]);
  const views = orders.map(orderOut);
  const byTable = new Map(views.filter((o) => o.tableId).map((o) => [o.tableId!, o]));
  res.json({
    floors,
    tables: tables.map((t) => {
      const o = byTable.get(t.id);
      return { ...t, order: o ? { id: o.id, number: o.number, covers: o.covers, openedAt: o.openedAt, waiterName: o.waiterName, ...summarise(o) } : null, reservation: reservations.find((r) => r.tableId === t.id) ?? null };
    }),
    takeaway: views.filter((o) => !o.tableId).map((o) => ({ id: o.id, number: o.number, token: o.token, type: o.type, customer: o.customer, openedAt: o.openedAt, ...summarise(o) })),
    reservations,
  });
});

async function assertBranch(branchId: string) {
  const b = await db().branch.findUnique({ where: { id: branchId }, select: { id: true, code: true } });
  if (!b) throw notFound('Branch');
  return b;
}

restaurantRouter.post('/restaurant/floors', requirePermission('restaurant.table.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, name: z.string().trim().min(1).max(40), sort: z.number().int().min(0).optional() }), req.body);
  await assertBranch(input.branchId);
  try {
    const f = await db().floor.create({ data: input });
    res.status(201).json(f);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A floor with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

async function assertFloor(floorId: string, branchId: string) {
  const f = await db().floor.findFirst({ where: { id: floorId, branchId }, select: { id: true } });
  if (!f) throw new AppError('VALIDATION_FAILED', 'Choose a floor of this branch', { fields: { floorId: 'Not found' } });
}

restaurantRouter.post('/restaurant/tables', requirePermission('restaurant.table.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, floorId: uuid, name: z.string().trim().min(1).max(20), seats: z.number().int().min(1).max(40).default(4), shape: z.enum(['square', 'round', 'long']).default('square'), x: z.number().int().min(0).max(40).default(0), y: z.number().int().min(0).max(40).default(0) }), req.body);
  await assertFloor(input.floorId, input.branchId);
  try {
    const t = await db().diningTable.create({ data: input });
    await audit(req, { action: 'table.created', entity: 'diningTable', entityId: t.id, summary: `Table ${input.name} added` });
    res.status(201).json(t);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A table with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

restaurantRouter.patch('/restaurant/tables/:id', requirePermission('restaurant.table.manage'), async (req, res) => {
  const input = parsePatch(z.object({ name: z.string().trim().min(1).max(20), seats: z.number().int().min(1).max(40), shape: z.enum(['square', 'round', 'long']), x: z.number().int().min(0).max(40), y: z.number().int().min(0).max(40), floorId: uuid }).partial(), req.body);
  const t = await db().diningTable.findFirst({ where: { id: idParam(req, 'id', 'Table'), ...branchScope(req) } });
  if (!t) throw notFound('Table');
  if (input.floorId) await assertFloor(input.floorId, t.branchId);
  try {
    res.json(await db().diningTable.update({ where: { id: t.id }, data: input }));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A table with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

restaurantRouter.delete('/restaurant/tables/:id', requirePermission('restaurant.table.manage'), async (req, res) => {
  const t = await db().diningTable.findFirst({ where: { id: idParam(req, 'id', 'Table'), ...branchScope(req) } });
  if (!t) throw notFound('Table');
  if (t.status === 'occupied') throw new AppError('INVALID_STATE', 'Close the open order on this table first');
  await db().diningTable.update({ where: { id: t.id }, data: { archivedAt: new Date(), name: `${t.name}~${Date.now()}` } });
  res.status(204).end();
});

// ---------------------------------------------------------------- orders

const itemInput = z.object({ productId: uuid, qtyMilli, modifiers: z.array(z.string().trim().max(60)).max(20).default([]), note: optStr(140) });

async function priceItems(items: z.infer<typeof itemInput>[]) {
  const products = new Map((await db().product.findMany({ where: { id: { in: items.map((i) => i.productId) }, status: 'active' } })).map((p) => [p.id, p]));
  return items.map((i) => {
    const p = products.get(i.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', 'This item is no longer on the menu');
    const options = modifiersOf(p.menuModifiers);
    const mods: Modifier[] = i.modifiers.map((name) => {
      const m = options.find((x) => x.name === name);
      if (!m) throw new AppError('VALIDATION_FAILED', `${name} is not an option for ${p.name}`);
      return { name: m.name, priceMinor: m.priceMinor ?? 0 };
    });
    assertPriceMrp(p, priceFor(p), 'items');
    return { productId: p.id, name: p.name, qtyMilli: i.qtyMilli, unitPriceMinor: priceFor(productOut(p)), modifiers: mods, note: i.note, station: p.menuStation ?? 'Kitchen', foodType: p.menuFoodType ?? undefined, status: 'new' as const };
  });
}

restaurantRouter.post('/restaurant/orders', requirePermission('restaurant.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: uuid, type: z.enum(['dine_in', 'takeaway', 'delivery']), tableId: uuid.optional(), covers: z.number().int().min(1).max(60).optional(),
    customer: z.object({ name: optStr(80), phone: optStr(20), address: optStr(200) }).optional(), items: z.array(itemInput).max(100).default([]),
  }), req.body);
  if (input.type === 'dine_in' && !input.tableId) throw new AppError('VALIDATION_FAILED', 'Choose a table', { fields: { tableId: 'Required for dine-in' } });
  if (input.type === 'delivery' && !input.customer?.phone) throw new AppError('VALIDATION_FAILED', 'Enter the customer phone for delivery', { fields: { 'customer.phone': 'Required' } });
  const items = await priceItems(input.items);
  const branch = await assertBranch(input.branchId);
  const order = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    let table: { id: string; name: string } | null = null;
    if (input.tableId) {
      // Taking the table is the conditional update: two waiters cannot open the same table.
      const took = await db().diningTable.updateMany({ where: { id: input.tableId, branchId: input.branchId, status: { in: ['free', 'reserved'] }, archivedAt: null }, data: { status: 'occupied' } });
      if (took.count !== 1) throw new AppError('INVALID_STATE', 'This table already has an open order');
      table = await db().diningTable.findUniqueOrThrow({ where: { id: input.tableId }, select: { id: true, name: true } });
    }
    const number = await nextNumber('ORD', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const today = new Date().toISOString().slice(0, 10);
    const token = input.type === 'dine_in' ? undefined : Number(await nextNumber(`TOKEN-${today}`, { pad: 1, plain: true })) || undefined;
    const o = await db().restaurantOrder.create({
      data: {
        number, token, branchId: input.branchId, type: input.type, tableId: table?.id, tableName: table?.name, covers: input.covers,
        customerName: input.customer?.name, customerPhone: input.customer?.phone, customerAddress: input.customer?.address,
        waiterName: req.auth!.userName, createdBy: req.auth!.userId, createdByName: req.auth!.userName,
        items: { create: items.map((i, n) => ({ ...i, lineNo: n })) },
      },
    });
    if (table) await db().diningTable.update({ where: { id: table.id }, data: { currentOrderId: o.id } });
    return fullOrder(o.id);
  });
  broadcast(req, order.branchId, 'order.updated', { orderId: order.id }, ['floor']);
  res.status(201).json(order);
});

restaurantRouter.get('/restaurant/orders/:id', requirePermission('restaurant.order.view'), async (req, res) => {
  const o = orderOut(await loadOrder(req, idParam(req, 'id', 'Order')));
  res.json({ ...o, ...summarise(o), items: o.items.map((i) => ({ ...i, totalMinor: lineTotal(i) })) });
});

restaurantRouter.get('/restaurant/orders', requirePermission('restaurant.order.view'), async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'open';
  if (!(ORDER_STATUS as readonly string[]).includes(status)) {
    res.json({ items: [] });
    return;
  }
  const items = await db().restaurantOrder.findMany({ where: { ...branchScope(req), status: status as (typeof ORDER_STATUS)[number] }, include: ORDER_INCLUDE, orderBy: { openedAt: 'desc' }, take: 200 });
  res.json({ items: items.map(orderOut).map((o) => ({ ...o, ...summarise(o) })) });
});

restaurantRouter.post('/restaurant/orders/:id/items', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const input = parse(z.object({ items: z.array(itemInput).min(1).max(100) }), req.body);
  const items = await priceItems(input.items);
  const o0 = await loadOrder(req, id);
  const o = await inTransaction(async () => {
    if ((await lockOrder(id))?.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
    const from = await nextLineNo(id);
    await db().restaurantOrderItem.createMany({ data: items.map((i, n) => ({ ...i, orderId: id, lineNo: from + n })) });
    return fullOrder(id);
  });
  broadcast(req, o0.branchId, 'order.updated', { orderId: id }, ['floor']);
  res.json({ ...o, ...summarise(o) });
});

restaurantRouter.patch('/restaurant/orders/:id/items/:itemId', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const itemId = idParam(req, 'itemId', 'Item');
  const input = parse(z.object({ qtyMilli: qtyMilli.optional(), note: optStr(140) }), req.body);
  const data: Prisma.RestaurantOrderItemUpdateManyMutationInput = { updatedAt: new Date() };
  if (input.qtyMilli) data.qtyMilli = input.qtyMilli;
  if (input.note !== undefined) data.note = input.note;
  const r = await db().restaurantOrderItem.updateMany({ where: { id: itemId, orderId: id, status: 'new', order: { status: 'open', ...branchScope(req) } }, data });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only items not yet sent to the kitchen can be changed');
  const o = await fullOrder(id);
  res.json({ ...o, ...summarise(o) });
});

/** Unsent items are removed; items already in the kitchen are cancelled with a reason (needs void permission). */
restaurantRouter.post('/restaurant/orders/:id/items/:itemId/cancel', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const itemId = idParam(req, 'itemId', 'Item');
  const o = await loadOrder(req, id);
  const item = o.items.find((i) => i.id === itemId);
  if (!item || item.status === 'cancelled' || item.billedInvoiceId) throw notFound('Item');
  if (item.status === 'new') {
    await db().restaurantOrderItem.deleteMany({ where: { id: itemId, orderId: id, status: 'new', order: { status: 'open' } } });
  } else {
    const { evaluate } = await import('@godevsflow/shared/permissions');
    if (!evaluate(req.auth!, 'restaurant.order.void').allowed) throw new AppError('FORBIDDEN', 'A manager must cancel items already sent to the kitchen', { permission: 'restaurant.order.void' });
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(140) }), req.body);
    await db().restaurantOrderItem.updateMany({ where: { id: itemId, orderId: id, billedInvoiceId: null }, data: { status: 'cancelled', cancelReason: reason } });
    await audit(req, { action: 'order.item_cancelled', entity: 'restaurantOrder', entityId: id, summary: `${item.name} cancelled on ${o.number}: ${reason}` });
    broadcast(req, o.branchId, 'kitchen.updated', { orderId: id });
  }
  const after = await fullOrder(id);
  res.json({ ...after, ...summarise(after) });
});

/** Sends every unsent item to the kitchen, one KOT per station. */
restaurantRouter.post('/restaurant/orders/:id/kot', requirePermission('restaurant.order.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const o = await loadOrder(req, id);
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
  const pending = o.items.filter((i) => i.status === 'new');
  if (!pending.length) throw new AppError('INVALID_STATE', 'Nothing new to send to the kitchen');
  const branch = await db().branch.findUnique({ where: { id: o.branchId }, select: { code: true } });
  const stations = [...new Set(pending.map((i) => i.station ?? 'Kitchen'))];
  const kots = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    if ((await lockOrder(id))?.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
    const out = [];
    for (const station of stations) {
      const no = await nextNumber('KOT', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
      const lines = pending.filter((i) => (i.station ?? 'Kitchen') === station);
      const at = new Date();
      const r = await db().restaurantOrderItem.updateMany({ where: { id: { in: lines.map((i) => i.id) }, orderId: id, status: 'new' }, data: { status: 'sent', kotNo: no, sentAt: at } });
      if (r.count !== lines.length) throw new AppError('CONFLICT', 'The order changed; try again');
      await db().restaurantKot.create({ data: { orderId: id, no, at, station, by: req.auth!.userName } });
      out.push({ no, station, at, table: o.tableName, type: o.type, token: o.token, orderNumber: o.number, items: lines.map((i) => ({ name: i.name, qtyMilli: i.qtyMilli, note: i.note, modifiers: modifiersOf(i.modifiers).map((m) => m.name) })) });
    }
    return out;
  });
  broadcast(req, o.branchId, 'kitchen.updated', { orderId: id, kots: kots.map((k) => k.no) });
  res.json({ kots });
});

restaurantRouter.post('/restaurant/orders/:id/transfer', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const { tableId } = parse(z.object({ tableId: uuid }), req.body);
  const o = await loadOrder(req, id);
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
  const out = await inTransaction(async () => {
    if ((await lockOrder(id))?.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
    const took = await db().diningTable.updateMany({ where: { id: tableId, branchId: o.branchId, status: { in: ['free', 'reserved'] }, archivedAt: null }, data: { status: 'occupied', currentOrderId: id } });
    if (took.count !== 1) throw new AppError('INVALID_STATE', 'That table is not free');
    const to = await db().diningTable.findUniqueOrThrow({ where: { id: tableId }, select: { id: true, name: true } });
    await freeTable(o.tableId);
    await db().restaurantOrder.update({ where: { id }, data: { tableId: to.id, tableName: to.name, type: 'dine_in' } });
    return fullOrder(id);
  });
  await audit(req, { action: 'order.transferred', entity: 'restaurantOrder', entityId: id, summary: `${o.number} moved from ${o.tableName ?? o.type} to another table` });
  broadcast(req, o.branchId, 'order.updated', { orderId: id });
  res.json(out);
});

/** Merges another open order (e.g. a neighbouring table) into this one and frees its table. */
restaurantRouter.post('/restaurant/orders/:id/merge', requirePermission('restaurant.order.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const { fromOrderId } = parse(z.object({ fromOrderId: uuid }), req.body);
  if (fromOrderId === id) throw new AppError('VALIDATION_FAILED', 'Choose a different order');
  const target = await loadOrder(req, id);
  const out = await inTransaction(async () => {
    const closed = await db().restaurantOrder.updateMany({ where: { id: fromOrderId, branchId: target.branchId, status: 'open' }, data: { status: 'cancelled', closedAt: new Date() } });
    if (closed.count !== 1) throw new AppError('INVALID_STATE', 'The other order is not open');
    const src = await db().restaurantOrder.findUniqueOrThrow({ where: { id: fromOrderId }, include: ORDER_INCLUDE });
    if (src.items.some((i) => i.billedInvoiceId)) throw new AppError('INVALID_STATE', 'The other order is partly billed; bill it separately');
    const locked = await lockOrder(id);
    if (locked?.status !== 'open') throw new AppError('INVALID_STATE', 'This order is closed');
    // The items and KOTs move to this order, appended after its own.
    const from = await nextLineNo(id);
    for (const [n, i] of src.items.entries()) await db().restaurantOrderItem.update({ where: { id: i.id }, data: { orderId: id, lineNo: from + n } });
    await db().restaurantKot.updateMany({ where: { orderId: fromOrderId }, data: { orderId: id } });
    await db().restaurantOrder.update({ where: { id }, data: { covers: (locked.covers ?? 0) + (src.covers ?? 0) } });
    await freeTable(src.tableId);
    return fullOrder(id);
  });
  await audit(req, { action: 'order.merged', entity: 'restaurantOrder', entityId: id, summary: `Order merged into ${target.number}` });
  broadcast(req, target.branchId, 'order.updated', { orderId: id });
  res.json(out);
});

/** Bills the whole order or selected items (split bill). Closes the order when nothing is left. */
restaurantRouter.post('/restaurant/orders/:id/bill', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const input = parse(z.object({
    itemIds: z.array(uuid).optional(), customerId: uuid.optional(), newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20) }).optional(),
    billDiscountMinor: minor.optional(), discountRate: rate.optional(),
    payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80), creditNoteId: uuid.optional() })).max(10).default([]),
    tenderedMinor: minor.optional(), serviceChargeRate: rate.optional(), notes: optStr(300), preview: z.boolean().optional(),
  }), req.body);
  const o = await loadOrder(req, id);
  if (o.status !== 'open') throw new AppError('INVALID_STATE', 'This order is already closed');
  const open = o.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  const chosen = input.itemIds ? open.filter((i) => input.itemIds!.includes(i.id)) : open;
  if (!chosen.length) throw new AppError('VALIDATION_FAILED', 'Nothing to bill');
  if (chosen.some((i) => i.status === 'new')) throw new AppError('INVALID_STATE', 'Send the remaining items to the kitchen, or remove them, before billing');
  const key = req.get('idempotency-key')?.slice(0, 80);
  const billLines = chosen.map((i) => {
    const mods = modifiersOf(i.modifiers);
    return {
      productId: i.productId, qtyMilli: i.qtyMilli, unitPriceMinor: i.unitPriceMinor + mods.reduce((a, m) => a + (m.priceMinor ?? 0), 0),
      name: mods.length ? `${i.name} + ${mods.map((m) => m.name).join(', ')}` : i.name, note: i.note ?? undefined, discountRate: input.discountRate,
    };
  });
  if (input.preview) {
    res.json(await quoteSale(await ctxFrom(req), { branchId: o.branchId, customerId: input.customerId, lines: billLines, billDiscountMinor: input.billDiscountMinor, intraState: true }));
    return;
  }
  const inv = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    if ((await lockOrder(id))?.status !== 'open') throw new AppError('INVALID_STATE', 'This order is already closed');
    const sale = await createSale(ctx, {
      branchId: o.branchId, customerId: input.customerId, newCustomer: input.newCustomer ?? (o.customerPhone && o.customerName ? { name: o.customerName, phone: o.customerPhone } : undefined),
      lines: billLines, billDiscountMinor: input.billDiscountMinor, payments: input.payments, tenderedMinor: input.tenderedMinor, notes: input.notes ?? (o.tableName ? `Table ${o.tableName}` : `${o.type} #${o.token ?? ''}`),
      idempotencyKey: key, source: { kind: 'restaurant_order', id: o.id, number: o.number }, trustedPrices: true, intraState: true,
    });
    const ids = chosen.map((i) => i.id);
    const billed = await db().restaurantOrderItem.updateMany({ where: { id: { in: ids }, orderId: id, billedInvoiceId: null, status: { not: 'cancelled' } }, data: { billedInvoiceId: sale.id, status: 'served' } });
    if (billed.count !== ids.length) throw new AppError('CONFLICT', 'The order changed; reload');
    const left = await db().restaurantOrderItem.count({ where: { orderId: id, status: { not: 'cancelled' }, billedInvoiceId: null } });
    if (!left) {
      await db().restaurantOrder.update({ where: { id }, data: { status: 'billed', closedAt: new Date(), invoiceId: sale.id, invoiceNumber: sale.number } });
      await freeTable(o.tableId);
    }
    return sale;
  });
  await audit(req, { action: 'invoice.created', entity: 'salesInvoice', entityId: inv.id, summary: `Invoice ${inv.number} for ${o.number} (₹${(inv.totalMinor / 100).toFixed(2)})` });
  broadcast(req, o.branchId, 'order.updated', { orderId: id }, ['floor']);
  res.status(201).json(inv);
});

/** Cancels an order with nothing billed; manager-only once items reached the kitchen. */
restaurantRouter.post('/restaurant/orders/:id/cancel', requirePermission('restaurant.order.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Order');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(140) }), req.body);
  const o = await loadOrder(req, id);
  if (o.items.some((i) => i.billedInvoiceId)) throw new AppError('INVALID_STATE', 'Part of this order is billed; cancel the remaining items instead');
  await inTransaction(async () => {
    const r = await db().restaurantOrder.updateMany({ where: { id, status: 'open' }, data: { status: 'cancelled', closedAt: new Date() } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'This order is not open');
    await db().restaurantOrderItem.updateMany({ where: { orderId: id }, data: { status: 'cancelled' } });
    await freeTable(o.tableId);
  });
  await audit(req, { action: 'order.cancelled', entity: 'restaurantOrder', entityId: id, summary: `Order ${o.number} cancelled: ${reason}` });
  broadcast(req, o.branchId, 'kitchen.updated', { orderId: id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- kitchen display

const KITCHEN = ['sent', 'preparing', 'ready'] as const;

restaurantRouter.get('/restaurant/kitchen', requirePermission('restaurant.kitchen.view', { branchFrom: bodyBranch }), async (req, res) => {
  const branchId = uid(req.query.branchId);
  if (!branchId) throw new AppError('VALIDATION_FAILED', 'Choose a branch');
  const station = typeof req.query.station === 'string' && req.query.station ? req.query.station : undefined;
  const recent = new Date(Date.now() - 20 * 60_000);
  const orders: OrderRow[] = await db().restaurantOrder.findMany({
    where: { branchId, OR: [{ status: 'open' }, { closedAt: { gte: recent } }], items: { some: { status: { in: [...KITCHEN] } } } },
    include: { items: { where: { status: { in: [...KITCHEN] } }, orderBy: { lineNo: 'asc' } }, kots: true },
  });
  const tickets = new Map<string, { kotNo: string; orderId: string; orderNumber: string; table?: string | null; type: string; token?: number | null; station: string; sentAt: Date; items: unknown[] }>();
  for (const o of orders) {
    for (const i of o.items) {
      if (i.status === 'ready' && i.readyAt && i.readyAt < recent) continue;
      if (station && i.station !== station) continue;
      const k = i.kotNo ?? 'KOT';
      const t = tickets.get(k) ?? { kotNo: k, orderId: o.id, orderNumber: o.number, table: o.tableName, type: o.type, token: o.token, station: i.station ?? 'Kitchen', sentAt: i.sentAt ?? o.openedAt, items: [] };
      t.items.push({ id: i.id, name: i.name, qtyMilli: i.qtyMilli, note: i.note, modifiers: modifiersOf(i.modifiers).map((m) => m.name), status: i.status, foodType: i.foodType });
      tickets.set(k, t);
    }
  }
  const stations = [...new Set((await db().product.findMany({ where: { kind: 'menu_item', status: 'active' }, select: { menuStation: true } })).map((p) => p.menuStation ?? 'Kitchen'))];
  res.json({ tickets: [...tickets.values()].sort((a, b) => +new Date(a.sentAt) - +new Date(b.sentAt)), stations, serverTime: new Date() });
});

restaurantRouter.post('/restaurant/kitchen/:orderId/items/:itemId', requirePermission('restaurant.kitchen.edit'), async (req, res) => {
  const orderId = idParam(req, 'orderId', 'Order');
  const itemId = idParam(req, 'itemId', 'Item');
  const { status } = parse(z.object({ status: z.enum(['preparing', 'ready', 'served', 'sent']) }), req.body);
  const from: Record<string, ('sent' | 'preparing' | 'ready')[]> = { preparing: ['sent'], ready: ['sent', 'preparing'], served: ['ready'], sent: ['preparing', 'ready'] };
  const r = await db().restaurantOrderItem.updateMany({
    where: { id: itemId, orderId, status: { in: from[status] }, order: branchScope(req) },
    data: { status, ...(status === 'ready' ? { readyAt: new Date() } : {}) },
  });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'This item has already moved on');
  const item = await db().restaurantOrderItem.findUniqueOrThrow({ where: { id: itemId }, select: { name: true, order: { select: { branchId: true, tableName: true } } } });
  broadcast(req, item.order.branchId, 'kitchen.updated', { orderId, itemId, status, table: item.order.tableName, name: item.name });
  res.json({ ok: true, status });
});

// ---------------------------------------------------------------- reservations

restaurantRouter.get('/restaurant/reservations', requirePermission('restaurant.order.view'), async (req, res) => {
  const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : new Date().toISOString().slice(0, 10);
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from.getTime() + 86_400_000);
  res.json({ items: await db().tableReservation.findMany({ where: { ...branchScope(req), at: { gte: from, lt: to } }, orderBy: { at: 'asc' } }) });
});

restaurantRouter.post('/restaurant/reservations', requirePermission('restaurant.order.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, name: z.string().trim().min(2).max(80), phone: optStr(20), at: z.string().datetime({ local: true, offset: true }), covers: z.number().int().min(1).max(60), tableId: uuid.optional(), note: optStr(200) }), req.body);
  await assertBranch(input.branchId);
  if (input.tableId && !(await db().diningTable.findFirst({ where: { id: input.tableId, branchId: input.branchId }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a table of this branch', { fields: { tableId: 'Not found' } });
  const r = await db().tableReservation.create({ data: { ...input, at: new Date(input.at) } });
  res.status(201).json(r);
});

restaurantRouter.post('/restaurant/reservations/:id/:status', requirePermission('restaurant.order.create'), async (req, res) => {
  const status = String(req.params.status);
  if (status !== 'seated' && status !== 'cancelled' && status !== 'no_show') throw notFound('Route');
  const id = idParam(req, 'id', 'Reservation');
  const r = await db().tableReservation.updateMany({ where: { id, status: 'booked', ...branchScope(req) }, data: { status } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'This reservation is no longer open');
  res.json(await db().tableReservation.findUniqueOrThrow({ where: { id } }));
});

// ---------------------------------------------------------------- food cost

restaurantRouter.get('/restaurant/food-cost', requirePermission('restaurant.recipe.view'), async (_req, res) => {
  const registered = await anyChargesGst();
  const menu = await db().product.findMany({ where: { kind: 'menu_item', status: 'active' }, select: { id: true, name: true, salePriceMinor: true, taxRate: true, priceIncludesTax: true, categoryId: true, menuStation: true }, orderBy: { name: 'asc' } });
  const recipes = await db().recipe.findMany({ where: { productId: { in: menu.map((m) => m.id) } }, include: { ingredients: { orderBy: { lineNo: 'asc' } } } });
  const ing = new Map((await db().product.findMany({ where: { id: { in: recipes.flatMap((r) => r.ingredients.map((i) => i.productId)) } }, select: { id: true, name: true, unit: true, avgCostMinor: true, purchasePriceMinor: true } })).map((p) => [p.id, p]));
  const rows = menu.map((m) => {
    const r = recipes.find((x) => x.productId === m.id);
    const lines = (r?.ingredients ?? []).map((i) => {
      const p = ing.get(i.productId);
      const unit = p?.avgCostMinor || p?.purchasePriceMinor || 0;
      const gross = grossWithWastage(i.qtyMilli, i.wastageRate ?? 0);
      return { productId: i.productId, name: p?.name, unit: p?.unit, qtyMilli: i.qtyMilli, wastageRate: i.wastageRate ?? 0, grossQtyMilli: gross, costMinor: Math.round((unit * gross) / 1000) };
    });
    const cost = lines.reduce((a, l) => a + l.costMinor, 0);
    const net = registered && m.priceIncludesTax ? Math.round((m.salePriceMinor * 10_000) / (10_000 + m.taxRate)) : m.salePriceMinor;
    return { id: m.id, name: m.name, station: m.menuStation, priceMinor: m.salePriceMinor, netPriceMinor: net, costMinor: cost, foodCostPct: net ? Math.round((cost * 1000) / net) / 10 : null, hasRecipe: Boolean(r), ingredients: lines };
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
  const range = { gte: new Date(`${from}T00:00:00+05:30`), lte: new Date(`${to}T23:59:59.999+05:30`) };
  const whId = uid(req.query.warehouseId);
  const warehouses = await db().warehouse.findMany({ where: { ...branchScope(req), ...(whId ? { id: whId } : {}) }, select: { id: true } });
  const ingIds = (await db().recipeIngredient.findMany({ distinct: ['productId'], select: { productId: true } })).map((i) => i.productId);
  const base = { productId: { in: ingIds }, warehouseId: { in: warehouses.map((w) => w.id) }, date: range };

  const recipeMoves = await db().stockMovement.findMany({ where: { ...base, type: 'sale', reason: { startsWith: 'Recipe: ' } }, select: { productId: true, qtyMilli: true, refId: true } });
  const soldRefs = [...new Set(recipeMoves.map((m) => m.refId).filter((x): x is string => Boolean(x)))];
  const voids = soldRefs.length ? await db().stockMovement.findMany({ where: { ...base, type: 'sale_return', refKind: 'sales_invoice_void', refId: { in: soldRefs } }, select: { productId: true, qtyMilli: true } }) : [];
  const losses = await db().stockMovement.findMany({ where: { ...base, type: { in: ['wastage', 'count', 'adjustment'] } }, select: { productId: true, qtyMilli: true, type: true } });

  const rows = new Map<string, { theoreticalMilli: number; wastageMilli: number; countMilli: number; adjustmentMilli: number }>();
  const row = (k: string) => {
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
  const products = new Map((await db().product.findMany({ where: { id: { in: [...rows.keys()] } }, select: { id: true, name: true, unit: true, avgCostMinor: true, purchasePriceMinor: true } })).map((p) => [p.id, p]));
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
