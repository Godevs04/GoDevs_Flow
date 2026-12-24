import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, uid, page, wordsSql } from '../../lib/list';
import { once } from '../../lib/once';
import { minor, uuid, optDay, optStr } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { StockMovementType } from '../../generated/prisma/enums';
import { productOut } from '../catalog/product-view';
import { costOf, stockTotals } from './costing';
import { reservedAt } from './reservations.service';
import { cancelTransfer, createAdjustment, dispatchTransfer, findAdjustmentByKey, findTransferByKey, postCount, receiveTransfer, saveCount, startCount, withLines } from './operations.service';
import { movementOut } from './stock.service';

export const inventoryRouter = Router();

const SERIAL_STATUSES = ['in_stock', 'sold', 'returned_to_supplier', 'in_transit', 'damaged', 'written_off'];

/** Warehouses the user can see (through branch access). */
async function visibleWarehouses(req: Parameters<typeof branchScope>[0]) {
  return db().warehouse.findMany({ where: { archivedAt: null, ...branchScope(req) }, select: { id: true, name: true, code: true, branchId: true, type: true }, orderBy: { name: 'asc' } });
}

/** Stock by item, with low-stock flags and value at average cost. */
inventoryRouter.get('/stock', requirePermission('inventory.stock.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const whs = await visibleWarehouses(req);
  const wh = uid(req.query.warehouseId);
  const whIds = wh ? whs.filter((w) => w.id === wh).map((w) => w.id) : whs.map((w) => w.id);
  // Totals need every item, so only what they are made of is read for all; the rest is loaded for the page asked for.
  const org = req.auth!.organizationId;
  const category = uid(req.query.categoryId);
  const onHand = await stockTotals({ warehouseIds: whIds });
  let rows = (await rawQuery<{ id: string; cost: bigint; fine: bigint | null; level: bigint }>(Prisma.sql`
    SELECT p.id, p."avgCostMinor" AS cost, p."avgCostMilli" AS fine, p."reorderLevelMilli" AS level
    FROM products p
    WHERE p."organizationId" = ${org}::uuid AND p.status = 'active' AND p."trackInventory" AND p.kind NOT IN ('service', 'menu_item')
      ${category ? Prisma.sql`AND p."categoryId" = ${category}::uuid` : Prisma.empty} ${wordsSql(req, [Prisma.sql`p.name`, Prisma.sql`p.sku`, Prisma.sql`p.barcode`, Prisma.sql`p.brand`])}
    ORDER BY p.name, p.id`)).map((r) => {
    const qtyMilli = onHand.get(r.id) ?? 0;
    return { id: r.id, qtyMilli, valueMinor: costOf({ avgCostMinor: r.cost, avgCostMilli: r.fine }, qtyMilli), low: Number(r.level) > 0 && qtyMilli <= Number(r.level) };
  });
  if (req.query.filter === 'low') rows = rows.filter((r) => r.low);
  if (req.query.filter === 'out') rows = rows.filter((r) => r.qtyMilli <= 0);
  if (req.query.filter === 'negative') rows = rows.filter((r) => r.qtyMilli < 0);
  const summary = { items: rows.length, valueMinor: rows.reduce((a, r) => a + r.valueMinor, 0), low: rows.filter((r) => r.low).length, out: rows.filter((r) => r.qtyMilli <= 0).length };
  const shown = rows.slice(skip, skip + limit);
  const ids = shown.map((x) => x.id);
  const [products, bal, reserved] = await Promise.all([
    db().product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, sku: true, unit: true, avgCostMinor: true, reorderLevelMilli: true, reorderQtyMilli: true, tracking: true, categoryId: true, salePriceMinor: true } }),
    db().stockBalance.groupBy({ by: ['productId', 'warehouseId'], where: { warehouseId: { in: whIds }, productId: { in: ids } }, _sum: { qtyMilli: true } }),
    reservedAt({}, whIds, ids),
  ]);
  const byId = new Map(products.map((x) => [x.id, x]));
  const places = new Map<string, Record<string, number>>();
  for (const b of bal) places.set(b.productId, { ...places.get(b.productId), [b.warehouseId]: Number(b._sum.qtyMilli ?? 0) });
  // Held for open workshop jobs and confirmed online orders: on hand, but not free to sell.
  const held = new Map<string, number>();
  for (const r of reserved) held.set(r.productId, (held.get(r.productId) ?? 0) + r.qtyMilli);
  const items = shown.flatMap(({ id, ...x }) => {
    const item = byId.get(id);
    const reservedMilli = held.get(id) ?? 0;
    return item ? [{ ...item, ...x, reservedMilli, availableMilli: x.qtyMilli - reservedMilli, byWarehouse: places.get(id) ?? {} }] : [];
  });
  res.json({ items, total: rows.length, page: p, limit, summary, warehouses: whs });
});

inventoryRouter.get('/stock/movements', requirePermission('inventory.stock.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const whs = await visibleWarehouses(req);
  const visible = whs.map((w) => w.id);
  const requested = uid(req.query.warehouseId);
  const where: Prisma.StockMovementWhereInput = { warehouseId: requested ? (visible.includes(requested) ? requested : { in: [] }) : { in: visible }, ...dateRange(req) };
  if (uid(req.query.productId)) where.productId = uid(req.query.productId);
  if (typeof req.query.type === 'string' && req.query.type) where.type = (Object.values(StockMovementType) as string[]).includes(req.query.type) ? (req.query.type as StockMovementType) : { in: [] };
  const [items, total] = await Promise.all([db().stockMovement.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }), db().stockMovement.count({ where })]);
  const products = new Map((await db().product.findMany({ where: { id: { in: [...new Set(items.map((i) => i.productId))] } }, select: { id: true, name: true, sku: true, unit: true } })).map((x) => [x.id, x]));
  const batchIds = items.map((i) => i.batchId).filter((b): b is string => Boolean(b));
  const batches = new Map((await db().batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, batchNo: true } })).map((x) => [x.id, x.batchNo]));
  const wn = new Map(whs.map((w) => [w.id, w.name]));
  res.json({ items: items.map((i) => ({ ...movementOut(i), product: products.get(i.productId), batchNo: i.batchId ? batches.get(i.batchId) : undefined, warehouseName: wn.get(i.warehouseId) })), total, page: p, limit });
});

/** Batches with stock, sorted by expiry — pharmacy and grocery expiry control. */
inventoryRouter.get('/stock/batches', requireAnyPermission(['inventory.stock.view', 'pharmacy.batch.view']), async (req, res) => {
  const whs = await visibleWarehouses(req);
  const days = Math.min(Number(req.query.days) || 90, 3650);
  const horizon = new Date(Date.now() + days * 86_400_000);
  const bal = await db().stockBalance.findMany({ where: { warehouseId: { in: whs.map((w) => w.id) }, batchId: { not: null }, qtyMilli: { gt: 0 } } });
  const batches = await db().batch.findMany({
    where: { id: { in: bal.map((b) => b.batchId!) }, ...(req.query.all === 'true' ? {} : { expiryDate: { lte: horizon } }) },
    orderBy: { expiryDate: { sort: 'asc', nulls: 'last' } },
  });
  const productRows = await db().product.findMany({
    where: { id: { in: [...new Set(batches.map((b) => b.productId))] } },
    select: { id: true, name: true, sku: true, unit: true, avgCostMinor: true, avgCostMilli: true, drugGenericName: true, drugManufacturer: true, drugSchedule: true, drugComposition: true, drugPackSize: true },
  });
  const products = new Map(productRows.map((x) => [x.id, productOut(x)]));
  const wn = new Map(whs.map((w) => [w.id, w.name]));
  const now = Date.now();
  const items = batches.flatMap((b) => bal.filter((x) => x.batchId === b.id).map((x) => ({
    batchId: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, mrpMinor: b.mrpMinor, product: products.get(b.productId), qtyMilli: x.qtyMilli,
    warehouseId: x.warehouseId, warehouseName: wn.get(x.warehouseId),
    daysLeft: b.expiryDate ? Math.floor((b.expiryDate.getTime() - now) / 86_400_000) : null,
    valueMinor: products.has(b.productId) ? costOf(products.get(b.productId)!, x.qtyMilli) : 0,
  })));
  res.json({ items, horizonDays: days });
});

/** Serial numbers of one item by state and location (for pickers and audits). */
inventoryRouter.get('/stock/serials', requirePermission('inventory.stock.view'), async (req, res) => {
  const productId = uid(req.query.productId);
  if (!productId) throw new AppError('VALIDATION_FAILED', 'Choose an item', { fields: { productId: 'Required' } });
  const visible = (await visibleWarehouses(req)).map((w) => w.id);
  const where: Prisma.SerialWhereInput = { productId };
  const wh = uid(req.query.warehouseId);
  if (wh) {
    if (!visible.includes(wh)) throw notFound('Stock location');
    where.warehouseId = wh;
  } else where.OR = [{ warehouseId: { in: visible } }, { status: 'in_transit' }];
  const statuses = typeof req.query.status === 'string' && req.query.status ? req.query.status.split(',') : ['in_stock'];
  where.status = { in: statuses.filter((x) => SERIAL_STATUSES.includes(x)) as Prisma.EnumSerialStatusFilter['in'] };
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toUpperCase() : '';
  if (q) where.serialNo = { contains: q };
  const items = await db().serial.findMany({ where, select: { id: true, serialNo: true, status: true, warehouseId: true, movedBy: true, costMinor: true }, orderBy: { serialNo: 'asc' }, take: 1000 });
  res.json({ items });
});

inventoryRouter.get('/serials/:serialNo', requirePermission('inventory.stock.view'), async (req, res) => {
  const s = await db().serial.findFirst({ where: { serialNo: String(req.params.serialNo).trim().toUpperCase() }, orderBy: { updatedAt: 'desc' } });
  if (!s) throw notFound('Serial number');
  const product = await db().product.findUnique({ where: { id: s.productId }, select: { id: true, name: true, sku: true, warrantyMonths: true } });
  res.json({ serial: s, product, underWarranty: s.warrantyUntil ? s.warrantyUntil > new Date() : false });
});

// ---- adjustments

const serialNosSchema = z.array(z.string().trim().min(1).max(60)).max(500).optional();
const adjLine = z.object({ productId: uuid, qtyMilli: z.number().int().refine((v) => v !== 0, 'Cannot be zero'), batchId: uuid.optional(), batchNo: optStr(40), expiryDate: optDay, unitCostMinor: minor.optional(), serialNos: serialNosSchema });

inventoryRouter.get('/stock/adjustments', requirePermission('inventory.adjustment.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where = { ...branchScope(req), ...dateRange(req) };
  const [items, total] = await Promise.all([
    db().stockAdjustment.findMany({ where, include: { lines: { orderBy: { lineNo: 'asc' } } }, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().stockAdjustment.count({ where }),
  ]);
  res.json({ items: items.map(withLines), total, page: p, limit });
});

inventoryRouter.post('/stock/adjustments', requirePermission('inventory.adjustment.create'), async (req, res) => {
  const input = parse(z.object({ warehouseId: uuid, reason: z.enum(['damage', 'expiry', 'theft', 'wastage', 'correction', 'opening', 'other']), note: optStr(300), lines: z.array(adjLine).min(1).max(300) }), req.body);
  const wh = (await visibleWarehouses(req)).find((w) => w.id === input.warehouseId);
  if (!wh) throw notFound('Stock location');
  const { row: adj, replayed } = await once(req, findAdjustmentByKey, async (idempotencyKey) => createAdjustment(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'stock.adjusted', entity: 'stockAdjustment', entityId: adj.id, branchId: wh.branchId, summary: `Stock adjustment ${adj.number} (${input.reason}), ${adj.lines.length} item(s)` });
  res.status(201).json(adj);
});

// ---- transfers

inventoryRouter.get('/stock/transfers', requirePermission('inventory.transfer.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const a = req.auth!.branchAccess;
  const scope: Prisma.StockTransferWhereInput = a.all ? {} : { OR: [{ fromBranchId: { in: [...a.branchIds] } }, { toBranchId: { in: [...a.branchIds] } }] };
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
  const where: Prisma.StockTransferWhereInput = { ...scope, ...(status ? { status: ['in_transit', 'received', 'cancelled'].includes(status) ? (status as 'in_transit') : { in: [] } } : {}) };
  const [items, total] = await Promise.all([
    db().stockTransfer.findMany({ where, include: { lines: { orderBy: { lineNo: 'asc' } } }, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().stockTransfer.count({ where }),
  ]);
  res.json({ items: items.map(withLines), total, page: p, limit });
});

inventoryRouter.post('/stock/transfers', requirePermission('inventory.transfer.create'), async (req, res) => {
  const input = parse(z.object({ fromWarehouseId: uuid, toWarehouseId: uuid, note: optStr(300), lines: z.array(z.object({ productId: uuid, qtyMilli: z.number().int().positive(), batchId: uuid.optional(), serialNos: serialNosSchema })).min(1).max(300) }), req.body);
  const whs = await visibleWarehouses(req);
  if (!whs.some((w) => w.id === input.fromWarehouseId)) throw notFound('Source location');
  const { row: t, replayed } = await once(req, findTransferByKey, async (idempotencyKey) => dispatchTransfer(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'stock.transfer_dispatched', entity: 'stockTransfer', entityId: t.id, summary: `Transfer ${t.number} dispatched` });
  res.status(201).json(t);
});

/** Goods are received by the branch they were sent to, and called back by the branch that sent them. */
async function transferAt(req: Request, id: string, side: 'fromBranchId' | 'toBranchId') {
  if (!(await db().stockTransfer.findFirst({ where: { id, ...branchScope(req, side) }, select: { id: true } }))) throw notFound('Transfer');
}

inventoryRouter.post('/stock/transfers/:id/receive', requirePermission('inventory.transfer.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const t = await inTransaction(async () => {
    await transferAt(req, id, 'toBranchId');
    return receiveTransfer(await ctxFrom(req), id);
  });
  await audit(req, { action: 'stock.transfer_received', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} received` });
  res.json(t);
});

inventoryRouter.post('/stock/transfers/:id/cancel', requirePermission('inventory.transfer.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const t = await inTransaction(async () => {
    await transferAt(req, id, 'fromBranchId');
    return cancelTransfer(await ctxFrom(req), id);
  });
  await audit(req, { action: 'stock.transfer_cancelled', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} cancelled; stock returned to source` });
  res.json(t);
});

// ---- physical counts

inventoryRouter.get('/stock/counts', requirePermission('inventory.count.view'), async (req, res) => {
  const items = await db().stockCount.findMany({ where: { ...branchScope(req) }, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 100 });
  res.json({ items });
});

inventoryRouter.get('/stock/counts/:id', requirePermission('inventory.count.view'), async (req, res) => {
  const c = await db().stockCount.findFirst({ where: { id: idParam(req, 'id', 'Count'), ...branchScope(req) }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
  if (!c) throw notFound('Count');
  res.json(withLines(c));
});

inventoryRouter.post('/stock/counts', requirePermission('inventory.count.create'), async (req, res) => {
  const input = parse(z.object({ warehouseId: uuid, categoryId: uuid.optional(), note: optStr(300), part: z.number().int().min(1).optional() }), req.body);
  if (!(await visibleWarehouses(req)).some((w) => w.id === input.warehouseId)) throw notFound('Stock location');
  const c = await inTransaction(async () => startCount(await ctxFrom(req), input));
  await audit(req, { action: 'stock.count_started', entity: 'stockCount', entityId: c.id, summary: `Physical count ${c.number} started (${c.lines.length} lines)` });
  res.status(201).json(c);
});

async function countInScope(req: Request, id: string) {
  if (!(await db().stockCount.findFirst({ where: { id, ...branchScope(req) }, select: { id: true } }))) throw notFound('Count');
}

inventoryRouter.patch('/stock/counts/:id', requirePermission('inventory.count.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Count');
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0), countedQtyMilli: z.number().int().min(0).nullable() })).max(5000) }), req.body);
  const c = await inTransaction(async () => {
    await countInScope(req, id);
    return saveCount(await ctxFrom(req), id, input.lines);
  });
  res.json(c);
});

inventoryRouter.post('/stock/counts/:id/post', requirePermission('inventory.count.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Count');
  const r = await inTransaction(async () => {
    await countInScope(req, id);
    return postCount(await ctxFrom(req), id);
  });
  await audit(req, { action: 'stock.count_posted', entity: 'stockCount', entityId: id, summary: `Physical count ${r.count.number} posted${r.adjustment ? ` with adjustment ${r.adjustment.number}` : ' (no differences)'}` });
  res.json(r);
});
