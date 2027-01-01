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
import { evaluate } from '@godevsflow/shared/permissions';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { StockMovementType } from '../../generated/prisma/enums';
import { designIds } from '../catalog/designs';
import { productOut } from '../catalog/product-view';
import { costOf, stockTotals } from './costing';
import { reservedAt } from './reservations.service';
import { cancelTransfer, createAdjustment, decideTransfer, dispatchTransfer, requestTransfer, sendTransfer, findAdjustmentByKey, findTransferByKey, postCount, receiveTransfer, saveCount, startCount, withLines } from './operations.service';
import { daysUntil, movementOut } from './stock.service';

export const inventoryRouter = Router();

const TRANSFER_STATUSES = ['requested', 'approved', 'rejected', 'in_transit', 'received', 'cancelled'];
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
  const [onHand, designs] = await Promise.all([stockTotals({ warehouseIds: whIds }), designIds(org)]);
  let rows = (await rawQuery<{ id: string; cost: bigint; fine: bigint | null; level: bigint }>(Prisma.sql`
    SELECT p.id, p."avgCostMinor" AS cost, p."avgCostMilli" AS fine, p."reorderLevelMilli" AS level
    FROM products p
    WHERE p."organizationId" = ${org}::uuid AND p.status = 'active' AND p."trackInventory" AND p.kind NOT IN ('service', 'menu_item')
      ${category ? Prisma.sql`AND p."categoryId" = ${category}::uuid` : Prisma.empty} ${wordsSql(req, [Prisma.sql`p.name`, Prisma.sql`p.sku`, Prisma.sql`p.barcode`, Prisma.sql`p.brand`])}
    ORDER BY p.name, p.id`)).map((r) => {
    const qtyMilli = onHand.get(r.id) ?? 0;
    return { id: r.id, qtyMilli, valueMinor: costOf({ avgCostMinor: r.cost, avgCostMilli: r.fine }, qtyMilli), low: Number(r.level) > 0 && qtyMilli <= Number(r.level) };
  });
  rows = rows.filter((r) => r.qtyMilli !== 0 || !designs.has(r.id));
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
  const inStock = { warehouseId: { in: whs.map((w) => w.id) }, qtyMilli: { gt: 0 } };
  const bal = new Map<string, { warehouseId: string; qtyMilli: number }[]>();
  for (const x of await db().stockBalance.findMany({ where: { ...inStock, batchId: { not: null } }, select: { batchId: true, warehouseId: true, qtyMilli: true } })) bal.set(x.batchId!, [...(bal.get(x.batchId!) ?? []), x]);
  const batches = await db().batch.findMany({
    where: { balances: { some: inStock }, ...(req.query.all === 'true' ? {} : { OR: [{ expiryDate: { lte: horizon } }, { expiryDate: null, bestBeforeDate: { lte: horizon } }, { status: { not: 'active' as const } }] }) },
    include: { supplier: { select: { id: true, name: true } } },
    orderBy: { expiryDate: { sort: 'asc', nulls: 'last' } },
  });
  const productRows = await db().product.findMany({
    where: { id: { in: [...new Set(batches.map((b) => b.productId))] } },
    select: { id: true, name: true, sku: true, unit: true, avgCostMinor: true, avgCostMilli: true, drugGenericName: true, drugManufacturer: true, drugSchedule: true, drugComposition: true, drugPackSize: true },
  });
  const products = new Map(productRows.map((x) => [x.id, productOut(x)]));
  const wn = new Map(whs.map((w) => [w.id, w.name]));
  const heldRows = await db().stockHold.groupBy({ by: ['batchId', 'warehouseId'], where: { status: 'open', batchId: { in: batches.map((b) => b.id) }, warehouseId: { in: whs.map((w) => w.id) } }, _sum: { qtyMilli: true } });
  const heldAt = new Map(heldRows.map((h) => [`${h.batchId}:${h.warehouseId}`, Number(h._sum.qtyMilli ?? 0)]));
  const items = batches.flatMap((b) => (bal.get(b.id) ?? []).map((x) => ({
    batchId: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, bestBeforeDate: b.bestBeforeDate, packedDate: b.packedDate, mfgDate: b.mfgDate, status: b.status, statusReason: b.statusReason, supplier: b.supplier, quarantinedMilli: heldAt.get(`${b.id}:${x.warehouseId}`) ?? 0, mrpMinor: b.mrpMinor, product: products.get(b.productId), qtyMilli: x.qtyMilli,
    warehouseId: x.warehouseId, warehouseName: wn.get(x.warehouseId),
    daysLeft: b.expiryDate ?? b.bestBeforeDate ? daysUntil((b.expiryDate ?? b.bestBeforeDate)!) : null,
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
  const input = parse(z.object({ warehouseId: uuid, reason: z.enum(['damage', 'expiry', 'theft', 'wastage', 'correction', 'opening', 'other']), note: optStr(300), costsWithGst: z.boolean().optional(), lines: z.array(adjLine).min(1).max(300) }).refine((v) => !v.costsWithGst || v.reason === 'opening', { path: ['costsWithGst'], message: 'Only for opening stock' }), req.body);
  const wh = (await visibleWarehouses(req)).find((w) => w.id === input.warehouseId);
  if (!wh) throw notFound('Stock location');
  const { row: adj, replayed } = await once(req, findAdjustmentByKey, async (idempotencyKey) => createAdjustment(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'stock.adjusted', entity: 'stockAdjustment', entityId: adj.id, branchId: wh.branchId, summary: `Stock adjustment ${adj.number} (${input.reason}), ${adj.lines.length} item(s)` });
  res.status(201).json(adj);
});

// ---- transfers

const warehouseNames = async (ids: string[]) => new Map((await db().warehouse.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));

/** Names of every place goods may come from. A person of one branch asks another for goods, so names are shown, never its stock. */
inventoryRouter.get('/stock/transfer-places', requirePermission('inventory.transfer.create'), async (req, res) => {
  const a = req.auth!.branchAccess;
  const rows = await db().warehouse.findMany({ where: { archivedAt: null, branch: { archivedAt: null } }, select: { id: true, name: true, branchId: true, branch: { select: { name: true } } }, orderBy: { name: 'asc' } });
  res.json({ items: rows.map((w) => ({ id: w.id, name: w.name, branchName: w.branch.name, mine: a.all || a.branchIds.includes(w.branchId) })) });
});

inventoryRouter.get('/stock/transfers', requirePermission('inventory.transfer.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const a = req.auth!.branchAccess;
  const scope: Prisma.StockTransferWhereInput = a.all ? {} : { OR: [{ fromBranchId: { in: [...a.branchIds] } }, { toBranchId: { in: [...a.branchIds] } }] };
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
  const where: Prisma.StockTransferWhereInput = { ...scope, ...(status ? { status: TRANSFER_STATUSES.includes(status) ? (status as 'in_transit') : { in: [] } } : {}) };
  const [items, total, open] = await Promise.all([
    db().stockTransfer.findMany({ where, include: { lines: { orderBy: { lineNo: 'asc' } } }, orderBy: [{ date: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().stockTransfer.count({ where }),
    db().stockTransfer.groupBy({ by: ['status'], where: { ...scope, status: { in: ['requested', 'approved', 'in_transit'] } }, _count: { _all: true } }),
  ]);
  const names = await warehouseNames(items.flatMap((t) => [t.fromWarehouseId, t.toWarehouseId]));
  const mine = (id: string) => a.all || a.branchIds.includes(id);
  res.json({ items: items.map((t) => ({ ...withLines(t), fromName: names.get(t.fromWarehouseId), toName: names.get(t.toWarehouseId), mySide: { from: mine(t.fromBranchId), to: mine(t.toBranchId) } })), total, page: p, limit, open: Object.fromEntries(open.map((o) => [o.status, o._count._all])) });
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

const requestLine = z.object({ productId: uuid, qtyMilli: z.number().int().positive() });
/** The branch that needs goods asks; the branch that has them decides and sends. */
inventoryRouter.post('/stock/transfers/request', requirePermission('inventory.transfer.create'), async (req, res) => {
  const input = parse(z.object({ fromWarehouseId: uuid, toWarehouseId: uuid, note: optStr(300), lines: z.array(requestLine).min(1).max(300) }), req.body);
  if (!(await visibleWarehouses({ auth: req.auth, query: {} })).some((w) => w.id === input.toWarehouseId)) throw notFound('Receiving location');
  const { row: t, replayed } = await once(req, findTransferByKey, async (idempotencyKey) => requestTransfer(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'stock.transfer_requested', entity: 'stockTransfer', entityId: t.id, summary: `Transfer ${t.number} requested, ${t.lines.length} item(s)` });
  res.status(201).json(t);
});

inventoryRouter.post('/stock/transfers/:id/decide', requirePermission('inventory.transfer.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const input = parse(z.object({ approve: z.boolean(), note: optStr(300), lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli: z.number().int().min(0) })).max(300).optional() }).refine((d) => d.approve || (d.note?.length ?? 0) >= 3, { message: 'Say why it is refused', path: ['note'] }), req.body);
  const t = await inTransaction(async () => {
    await transferAt(req, id, 'fromBranchId');
    return decideTransfer(await ctxFrom(req), id, input);
  });
  await audit(req, { action: `stock.transfer_${input.approve ? 'approved' : 'rejected'}`, entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} ${input.approve ? 'agreed' : `refused: ${input.note}`}` });
  res.json(t);
});

inventoryRouter.post('/stock/transfers/:id/dispatch', requirePermission('inventory.transfer.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0), qtyMilli: z.number().int().min(0), batchId: uuid.optional(), serialNos: serialNosSchema })).min(1).max(600).optional() }), req.body ?? {});
  const t = await inTransaction(async () => {
    await transferAt(req, id, 'fromBranchId');
    return sendTransfer(await ctxFrom(req), id, input.lines);
  });
  await audit(req, { action: 'stock.transfer_dispatched', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} dispatched` });
  res.json(t);
});

inventoryRouter.get('/stock/transfers/:id', requirePermission('inventory.transfer.view'), async (req, res) => {
  const a = req.auth!.branchAccess;
  const t = await db().stockTransfer.findFirst({ where: { id: idParam(req, 'id', 'Transfer'), ...(a.all ? {} : { OR: [{ fromBranchId: { in: [...a.branchIds] } }, { toBranchId: { in: [...a.branchIds] } }] }) }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
  if (!t) throw notFound('Transfer');
  const names = await warehouseNames([t.fromWarehouseId, t.toWarehouseId]);
  // Which side the person is on decides what they can do next.
  res.json({ ...withLines(t), fromName: names.get(t.fromWarehouseId), toName: names.get(t.toWarehouseId), mySide: { from: a.all || a.branchIds.includes(t.fromBranchId), to: a.all || a.branchIds.includes(t.toBranchId) } });
});

inventoryRouter.post('/stock/transfers/:id/receive', requirePermission('inventory.transfer.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  /** Left out: everything arrived as sent. */
  const count = parse(z.object({ note: optStr(300), lines: z.array(z.object({ index: z.number().int().min(0), receivedQtyMilli: z.number().int().min(0), damagedQtyMilli: z.number().int().min(0).default(0) })).max(600).refine((a) => new Set(a.map((x) => x.index)).size === a.length, 'A line is there twice').optional() }), req.body ?? {});
  const t = await inTransaction(async () => {
    await transferAt(req, id, 'toBranchId');
    return receiveTransfer(await ctxFrom(req), id, count.lines ? { lines: count.lines, note: count.note } : undefined);
  });
  await audit(req, { action: 'stock.transfer_received', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} received${t.adjustments.length ? `, with differences written off (${t.adjustments.map((a) => a.number).join(', ')})` : ''}` });
  res.json(t);
});

inventoryRouter.post('/stock/transfers/:id/cancel', requireAnyPermission(['inventory.transfer.approve', 'inventory.transfer.create']), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const t = await inTransaction(async () => {
    // A request may be withdrawn by whoever asked. Goods on the way are called back by the sender, with the right to approve.
    const asked = await db().stockTransfer.findFirst({ where: { id, status: { in: ['requested', 'approved'] }, ...branchScope(req, 'toBranchId') }, select: { id: true } });
    if (!asked) {
      if (!evaluate(req.auth!, 'inventory.transfer.approve').allowed) throw new AppError('FORBIDDEN', 'You cannot cancel transfers', { permission: 'inventory.transfer.approve' });
      await transferAt(req, id, 'fromBranchId');
    }
    return cancelTransfer(await ctxFrom(req), id);
  });
  await audit(req, { action: 'stock.transfer_cancelled', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} cancelled${t.dispatchedAt || !t.requestedAt ? '; stock returned to source' : ''}` });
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
