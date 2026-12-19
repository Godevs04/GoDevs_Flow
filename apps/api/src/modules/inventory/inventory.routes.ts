import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, oid, page, search } from '../../lib/list';
import { minor, objectId, optStr } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { Batch, Product, Serial, StockAdjustment, StockBalance, StockCount, StockMovement, StockTransfer } from '../../models/business';
import { Warehouse } from '../../models';
import { reservedAt } from './reservations.service';
import { cancelTransfer, createAdjustment, dispatchTransfer, postCount, receiveTransfer, saveCount, startCount } from './operations.service';

export const inventoryRouter = Router();

/** Warehouses the user can see (through branch access). */
async function visibleWarehouses(req: Parameters<typeof branchScope>[0]) {
  return Warehouse.find({ archivedAt: null, ...branchScope(req) }, { _id: 1, name: 1, code: 1, branchId: 1, type: 1 }).lean();
}

/** Stock by item, with low-stock flags and value at average cost. */
inventoryRouter.get('/stock', requirePermission('inventory.stock.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const whs = await visibleWarehouses(req);
  const wh = oid(req.query.warehouseId);
  const whIds = wh ? whs.filter((w) => String(w._id) === String(wh)).map((w) => w._id) : whs.map((w) => w._id);
  const pFilter: Record<string, unknown> = { status: 'active', trackInventory: { $ne: false }, kind: { $nin: ['service', 'menu_item'] }, ...search(req, ['name', 'sku', 'barcode']) };
  if (oid(req.query.categoryId)) pFilter.categoryId = oid(req.query.categoryId);
  const products = await Product.find(pFilter, { name: 1, sku: 1, unit: 1, avgCostMinor: 1, reorderLevelMilli: 1, reorderQtyMilli: 1, tracking: 1, categoryId: 1, salePriceMinor: 1 }).sort({ name: 1 }).lean();
  const bal = await StockBalance.aggregate<{ _id: { p: Types.ObjectId; w: Types.ObjectId }; q: number }>([
    { $match: { warehouseId: { $in: whIds }, productId: { $in: products.map((x) => x._id) } } },
    { $group: { _id: { p: '$productId', w: '$warehouseId' }, q: { $sum: '$qtyMilli' } } },
  ]);
  const byP = new Map<string, { total: number; byWarehouse: Record<string, number> }>();
  for (const b of bal) {
    const e = byP.get(String(b._id.p)) ?? { total: 0, byWarehouse: {} };
    e.total += b.q;
    e.byWarehouse[String(b._id.w)] = b.q;
    byP.set(String(b._id.p), e);
  }
  // Held for open workshop jobs and confirmed online orders: on hand, but not free to sell.
  const held = new Map<string, number>();
  for (const r of await reservedAt({}, whIds, products.map((x) => x._id))) held.set(String(r.productId), (held.get(String(r.productId)) ?? 0) + (r.qtyMilli ?? 0));
  let rows = products.map((x) => {
    const s = byP.get(String(x._id)) ?? { total: 0, byWarehouse: {} };
    const reservedMilli = held.get(String(x._id)) ?? 0;
    return { ...x, qtyMilli: s.total, reservedMilli, availableMilli: s.total - reservedMilli, byWarehouse: s.byWarehouse, valueMinor: Math.round(((x.avgCostMinor ?? 0) * s.total) / 1000), low: (x.reorderLevelMilli ?? 0) > 0 && s.total <= (x.reorderLevelMilli ?? 0) };
  });
  if (req.query.filter === 'low') rows = rows.filter((r) => r.low);
  if (req.query.filter === 'out') rows = rows.filter((r) => r.qtyMilli <= 0);
  if (req.query.filter === 'negative') rows = rows.filter((r) => r.qtyMilli < 0);
  const summary = { items: rows.length, valueMinor: rows.reduce((a, r) => a + r.valueMinor, 0), low: rows.filter((r) => r.low).length, out: rows.filter((r) => r.qtyMilli <= 0).length };
  res.json({ items: rows.slice(skip, skip + limit), total: rows.length, page: p, limit, summary, warehouses: whs });
});

inventoryRouter.get('/stock/movements', requirePermission('inventory.stock.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const whs = await visibleWarehouses(req);
  const filter: Record<string, unknown> = { warehouseId: { $in: whs.map((w) => w._id) }, ...dateRange(req) };
  if (oid(req.query.productId)) filter.productId = oid(req.query.productId);
  if (oid(req.query.warehouseId)) filter.warehouseId = oid(req.query.warehouseId);
  if (typeof req.query.type === 'string' && req.query.type) filter.type = req.query.type;
  const [items, total] = await Promise.all([StockMovement.find(filter).sort({ date: -1, _id: -1 }).skip(skip).limit(limit).lean(), StockMovement.countDocuments(filter)]);
  const products = new Map((await Product.find({ _id: { $in: items.map((i) => i.productId) } }, { name: 1, sku: 1, unit: 1 }).lean()).map((x) => [String(x._id), x]));
  const batches = new Map((await Batch.find({ _id: { $in: items.map((i) => i.batchId).filter(Boolean) } }, { batchNo: 1 }).lean()).map((x) => [String(x._id), x.batchNo]));
  const wn = new Map(whs.map((w) => [String(w._id), w.name]));
  res.json({ items: items.map((i) => ({ ...i, product: products.get(String(i.productId)), batchNo: batches.get(String(i.batchId)), warehouseName: wn.get(String(i.warehouseId)) })), total, page: p, limit });
});

/** Batches with stock, sorted by expiry — pharmacy and grocery expiry control. */
inventoryRouter.get('/stock/batches', requireAnyPermission(['inventory.stock.view', 'pharmacy.batch.view']), async (req, res) => {
  const whs = await visibleWarehouses(req);
  const days = Math.min(Number(req.query.days) || 90, 3650);
  const horizon = new Date(Date.now() + days * 86_400_000);
  const bal = await StockBalance.find({ warehouseId: { $in: whs.map((w) => w._id) }, batchId: { $ne: null }, qtyMilli: { $gt: 0 } }).lean();
  const batches = await Batch.find({ _id: { $in: bal.map((b) => b.batchId) }, ...(req.query.all === 'true' ? {} : { expiryDate: { $lte: horizon } }) }).sort({ expiryDate: 1 }).lean();
  const products = new Map((await Product.find({ _id: { $in: batches.map((b) => b.productId) } }, { name: 1, sku: 1, unit: 1, avgCostMinor: 1, drug: 1 }).lean()).map((x) => [String(x._id), x]));
  const wn = new Map(whs.map((w) => [String(w._id), w.name]));
  const now = Date.now();
  const items = batches.flatMap((b) => bal.filter((x) => String(x.batchId) === String(b._id)).map((x) => ({
    batchId: b._id, batchNo: b.batchNo, expiryDate: b.expiryDate, mrpMinor: b.mrpMinor, product: products.get(String(b.productId)), qtyMilli: x.qtyMilli,
    warehouseId: x.warehouseId, warehouseName: wn.get(String(x.warehouseId)),
    daysLeft: b.expiryDate ? Math.floor((b.expiryDate.getTime() - now) / 86_400_000) : null,
    valueMinor: Math.round(((products.get(String(b.productId))?.avgCostMinor ?? 0) * x.qtyMilli) / 1000),
  })));
  res.json({ items, horizonDays: days });
});

/** Serial numbers of one item by state and location (for pickers and audits). */
inventoryRouter.get('/stock/serials', requirePermission('inventory.stock.view'), async (req, res) => {
  const productId = typeof req.query.productId === 'string' && Types.ObjectId.isValid(req.query.productId) ? new Types.ObjectId(req.query.productId) : null;
  if (!productId) throw new AppError('VALIDATION_FAILED', 'Choose an item', { fields: { productId: 'Required' } });
  const visible = (await visibleWarehouses(req)).map((w) => w._id);
  const filter: Record<string, unknown> = { productId };
  const wh = typeof req.query.warehouseId === 'string' && Types.ObjectId.isValid(req.query.warehouseId) ? new Types.ObjectId(req.query.warehouseId) : null;
  if (wh) {
    if (!visible.some((v) => String(v) === String(wh))) throw notFound('Stock location');
    filter.warehouseId = wh;
  } else filter.$or = [{ warehouseId: { $in: visible } }, { status: 'in_transit' }];
  const statuses = typeof req.query.status === 'string' && req.query.status ? req.query.status.split(',') : ['in_stock'];
  filter.status = { $in: statuses };
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toUpperCase() : '';
  if (q) filter.serialNo = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
  const items = await Serial.find(filter, { serialNo: 1, status: 1, warehouseId: 1, movedBy: 1, costMinor: 1 }).sort({ serialNo: 1 }).limit(1000).lean();
  res.json({ items });
});

inventoryRouter.get('/serials/:serialNo', requirePermission('inventory.stock.view'), async (req, res) => {
  const s = await Serial.findOne({ serialNo: String(req.params.serialNo).trim().toUpperCase() }).lean();
  if (!s) throw notFound('Serial number');
  const product = await Product.findById(s.productId, { name: 1, sku: 1, warrantyMonths: 1 }).lean();
  res.json({ serial: s, product, underWarranty: s.warrantyUntil ? s.warrantyUntil > new Date() : false });
});

// ---- adjustments

const serialNosSchema = z.array(z.string().trim().min(1).max(60)).max(500).optional();
const adjLine = z.object({ productId: objectId, qtyMilli: z.number().int().refine((v) => v !== 0, 'Cannot be zero'), batchId: objectId.optional(), batchNo: optStr(40), expiryDate: optStr(10), unitCostMinor: minor.optional(), serialNos: serialNosSchema });

inventoryRouter.get('/stock/adjustments', requirePermission('inventory.adjustment.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter = { ...branchScope(req), ...dateRange(req) };
  const [items, total] = await Promise.all([StockAdjustment.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(), StockAdjustment.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

inventoryRouter.post('/stock/adjustments', requirePermission('inventory.adjustment.create'), async (req, res) => {
  const input = parse(z.object({ warehouseId: objectId, reason: z.enum(['damage', 'expiry', 'theft', 'wastage', 'correction', 'opening', 'other']), note: optStr(300), lines: z.array(adjLine).min(1).max(300) }), req.body);
  const wh = (await visibleWarehouses(req)).find((w) => String(w._id) === input.warehouseId);
  if (!wh) throw notFound('Stock location');
  const adj = await inTransaction(async (session) => createAdjustment(await ctxFrom(req, session), input));
  await audit(req, { action: 'stock.adjusted', entity: 'stockAdjustment', entityId: adj._id, branchId: wh.branchId, summary: `Stock adjustment ${adj.number} (${input.reason}), ${adj.lines.length} item(s)` });
  res.status(201).json(adj);
});

// ---- transfers

inventoryRouter.get('/stock/transfers', requirePermission('inventory.transfer.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const a = req.auth!.branchAccess;
  const scope = a.all ? {} : { $or: [{ fromBranchId: { $in: a.branchIds.map((x) => new Types.ObjectId(x)) } }, { toBranchId: { $in: a.branchIds.map((x) => new Types.ObjectId(x)) } }] };
  const filter = { ...scope, ...(typeof req.query.status === 'string' && req.query.status ? { status: req.query.status } : {}) };
  const [items, total] = await Promise.all([StockTransfer.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(), StockTransfer.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

inventoryRouter.post('/stock/transfers', requirePermission('inventory.transfer.create'), async (req, res) => {
  const input = parse(z.object({ fromWarehouseId: objectId, toWarehouseId: objectId, note: optStr(300), lines: z.array(z.object({ productId: objectId, qtyMilli: z.number().int().positive(), batchId: objectId.optional(), serialNos: serialNosSchema })).min(1).max(300) }), req.body);
  const whs = await visibleWarehouses(req);
  if (!whs.some((w) => String(w._id) === input.fromWarehouseId)) throw notFound('Source location');
  const t = await inTransaction(async (session) => dispatchTransfer(await ctxFrom(req, session), input));
  await audit(req, { action: 'stock.transfer_dispatched', entity: 'stockTransfer', entityId: t._id, summary: `Transfer ${t.number} dispatched` });
  res.status(201).json(t);
});

inventoryRouter.post('/stock/transfers/:id/receive', requirePermission('inventory.transfer.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const t = await inTransaction(async (session) => receiveTransfer(await ctxFrom(req, session), id));
  await audit(req, { action: 'stock.transfer_received', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} received` });
  res.json(t);
});

inventoryRouter.post('/stock/transfers/:id/cancel', requirePermission('inventory.transfer.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Transfer');
  const t = await inTransaction(async (session) => cancelTransfer(await ctxFrom(req, session), id));
  await audit(req, { action: 'stock.transfer_cancelled', entity: 'stockTransfer', entityId: id, summary: `Transfer ${t.number} cancelled; stock returned to source` });
  res.json(t);
});

// ---- physical counts

inventoryRouter.get('/stock/counts', requirePermission('inventory.count.view'), async (req, res) => {
  const items = await StockCount.find({ ...branchScope(req) }, { lines: 0 }).sort({ date: -1 }).limit(100).lean();
  res.json({ items });
});

inventoryRouter.get('/stock/counts/:id', requirePermission('inventory.count.view'), async (req, res) => {
  const c = await StockCount.findOne({ _id: idParam(req, 'id', 'Count'), ...branchScope(req) }).lean();
  if (!c) throw notFound('Count');
  res.json(c);
});

inventoryRouter.post('/stock/counts', requirePermission('inventory.count.create'), async (req, res) => {
  const input = parse(z.object({ warehouseId: objectId, categoryId: objectId.optional(), note: optStr(300) }), req.body);
  if (!(await visibleWarehouses(req)).some((w) => String(w._id) === input.warehouseId)) throw notFound('Stock location');
  const c = await inTransaction(async (session) => startCount(await ctxFrom(req, session), input));
  await audit(req, { action: 'stock.count_started', entity: 'stockCount', entityId: c._id, summary: `Physical count ${c.number} started (${c.lines.length} lines)` });
  res.status(201).json(c);
});

inventoryRouter.patch('/stock/counts/:id', requirePermission('inventory.count.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Count');
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0), countedQtyMilli: z.number().int().min(0).nullable() })).max(5000) }), req.body);
  const c = await inTransaction(async (session) => saveCount(await ctxFrom(req, session), id, input.lines));
  res.json(c);
});

inventoryRouter.post('/stock/counts/:id/post', requirePermission('inventory.count.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Count');
  const r = await inTransaction(async (session) => postCount(await ctxFrom(req, session), id));
  await audit(req, { action: 'stock.count_posted', entity: 'stockCount', entityId: id, summary: `Physical count ${r.count.number} posted${r.adjustment ? ` with adjustment ${r.adjustment.number}` : ' (no differences)'}` });
  res.json(r);
});
