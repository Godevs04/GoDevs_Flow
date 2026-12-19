import { Router, type Request } from 'express';
import { type Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, page } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch } from '../../models';
import { Product, StockBalance } from '../../models/business';
import { Bom, WorkOrder } from '../../models/industry';
import { postJournal } from '../accounting/ledger.service';
import { allocateBatches, moveStock, updateAverageCost, warehouseOf } from '../inventory/stock.service';

export const manufacturingRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

// ---------------------------------------------------------------- bills of materials

const bomSchema = z.object({
  productId: objectId, name: optStr(80), outputQtyMilli: qtyMilli.default(1000),
  components: z.array(z.object({ productId: objectId, qtyMilli, scrapRate: rate.default(0) })).min(1, 'Add at least one component').max(100),
  operations: z.array(z.object({ name: z.string().trim().min(1).max(60), workCentre: optStr(60), minutes: z.number().int().min(0).max(100_000).default(0), costMinor: minor.default(0) })).max(50).default([]),
  overheadMinor: minor.default(0),
});

async function bomCost(b: { outputQtyMilli?: number | null; components: { productId?: unknown; qtyMilli?: number | null; scrapRate?: number | null }[]; operations?: { costMinor?: number | null }[]; overheadMinor?: number | null }) {
  const prods = new Map((await Product.find({ _id: { $in: b.components.map((c) => c.productId) } }, { name: 1, unit: 1, avgCostMinor: 1, purchasePriceMinor: 1 }).lean()).map((p) => [String(p._id), p]));
  const lines = b.components.map((c) => {
    const p = prods.get(String(c.productId));
    const gross = Math.round(((c.qtyMilli ?? 0) * (10_000 + (c.scrapRate ?? 0))) / 10_000);
    const unit = p?.avgCostMinor || p?.purchasePriceMinor || 0;
    return { productId: c.productId, name: p?.name, unit: p?.unit, qtyMilli: c.qtyMilli, grossQtyMilli: gross, scrapRate: c.scrapRate, unitCostMinor: unit, costMinor: Math.round((unit * gross) / 1000) };
  });
  const material = lines.reduce((a, l) => a + l.costMinor, 0);
  const conversion = (b.operations ?? []).reduce((a, o) => a + (o.costMinor ?? 0), 0) + (b.overheadMinor ?? 0);
  const out = b.outputQtyMilli ?? 1000;
  return { lines, materialMinor: material, conversionMinor: conversion, unitCostMinor: Math.round(((material + conversion) * 1000) / out) };
}

manufacturingRouter.get('/boms', requirePermission('manufacturing.bom.view'), async (_req, res) => {
  const boms = await Bom.find({ status: 'active' }).sort({ createdAt: -1 }).lean();
  const products = new Map((await Product.find({ _id: { $in: boms.map((b) => b.productId) } }, { name: 1, sku: 1, unit: 1, salePriceMinor: 1 }).lean()).map((p) => [String(p._id), p]));
  const items = [];
  for (const b of boms) items.push({ ...b, product: products.get(String(b.productId)), cost: await bomCost(b) });
  res.json({ items });
});

manufacturingRouter.get('/boms/:id', requirePermission('manufacturing.bom.view'), async (req, res) => {
  const b = await Bom.findById(idParam(req, 'id', 'BOM')).lean();
  if (!b) throw notFound('BOM');
  res.json({ bom: b, product: await Product.findById(b.productId, { name: 1, sku: 1, unit: 1 }).lean(), cost: await bomCost(b) });
});

manufacturingRouter.post('/boms', requirePermission('manufacturing.bom.manage'), async (req, res) => {
  const input = parse(bomSchema, req.body);
  if (input.components.some((c) => c.productId === input.productId)) throw new AppError('VALIDATION_FAILED', 'A product cannot be its own component');
  const p = await Product.findById(input.productId).lean();
  if (!p) throw notFound('Product');
  const prev = await Bom.findOne({ productId: input.productId, status: 'active' }).lean();
  if (prev) await Bom.updateOne({ _id: prev._id }, { $set: { status: 'archived' } });
  const [b] = await Bom.create([{ ...input, name: input.name ?? p.name, version: (prev?.version ?? 0) + 1 }]);
  await audit(req, { action: 'bom.saved', entity: 'bom', entityId: b!._id, summary: `BOM v${b!.version} for ${p.name} saved` });
  res.status(201).json(b);
});

// ---------------------------------------------------------------- work orders

manufacturingRouter.get('/work-orders', requirePermission('manufacturing.workorder.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const [items, total] = await Promise.all([WorkOrder.find(filter, { materials: 0 }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), WorkOrder.countDocuments(filter)]);
  res.json({ items, total, page: p, limit });
});

manufacturingRouter.get('/work-orders/:id', requirePermission('manufacturing.workorder.view'), async (req, res) => {
  const w = await WorkOrder.findOne({ _id: idParam(req, 'id', 'Work order'), ...branchScope(req) }).lean();
  if (!w) throw notFound('Work order');
  const stock = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { warehouseId: w.warehouseId, productId: { $in: w.materials.map((m) => m.productId) } } }, { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]);
  const m = new Map(stock.map((s) => [String(s._id), s.q]));
  res.json({ ...w, materials: w.materials.map((x) => ({ ...x, availableMilli: m.get(String(x.productId)) ?? 0 })) });
});

manufacturingRouter.post('/work-orders', requirePermission('manufacturing.workorder.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, warehouseId: objectId.optional(), bomId: objectId, plannedQtyMilli: qtyMilli, startDate: dateStr.optional(), dueDate: dateStr.optional(), workCentre: optStr(60), note: optStr(300) }), req.body);
  const bom = await Bom.findOne({ _id: input.bomId, status: 'active' }).lean();
  if (!bom) throw notFound('Active BOM');
  const product = await Product.findById(bom.productId, { name: 1 }).lean();
  const cost = await bomCost(bom);
  const factor = (q: number) => Math.round((q * input.plannedQtyMilli) / (bom.outputQtyMilli ?? 1000));
  const branch = await Branch.findById(input.branchId, { code: 1 }).lean();
  const w = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const wh = input.warehouseId ? await warehouseOf(ctx, input.warehouseId) : await (await import('../sales/sales.service')).branchContext(ctx, input.branchId).then((b) => b.warehouse);
    const number = await nextNumber(session, 'WO', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await WorkOrder.create([{
      number, branchId: input.branchId, warehouseId: wh._id, bomId: bom._id, productId: bom.productId, productName: product?.name, plannedQtyMilli: input.plannedQtyMilli,
      startDate: input.startDate ? new Date(input.startDate) : new Date(), dueDate: input.dueDate ? new Date(input.dueDate) : undefined, workCentre: input.workCentre, note: input.note,
      materials: cost.lines.map((l) => ({ productId: l.productId, name: l.name, requiredQtyMilli: factor(l.grossQtyMilli) })),
      operations: (bom.operations ?? []).map((o) => ({ name: o.name, workCentre: o.workCentre })),
      conversionCostMinor: Math.round((cost.conversionMinor * input.plannedQtyMilli) / (bom.outputQtyMilli ?? 1000)), createdBy: req.auth!.userId,
    }], { session });
    return x!;
  });
  await audit(req, { action: 'workorder.created', entity: 'workOrder', entityId: w._id, summary: `Work order ${w.number}: ${input.plannedQtyMilli / 1000} × ${product?.name}` });
  res.status(201).json(w);
});

manufacturingRouter.post('/work-orders/:id/release', requirePermission('manufacturing.workorder.approve'), async (req, res) => {
  const w = await WorkOrder.findOneAndUpdate({ _id: idParam(req, 'id', 'Work order'), status: 'planned', ...branchScope(req) }, { $set: { status: 'released' } }, { returnDocument: 'after' }).lean();
  if (!w) throw new AppError('INVALID_STATE', 'Only planned work orders can be released');
  await audit(req, { action: 'workorder.released', entity: 'workOrder', entityId: w._id, summary: `Work order ${w.number} released to the floor` });
  res.json(w);
});

/** Issues raw material to the order (FEFO for batch items). Omit lines to issue everything still required. */
manufacturingRouter.post('/work-orders/:id/issue', requirePermission('manufacturing.workorder.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const input = parse(z.object({ lines: z.array(z.object({ productId: objectId, qtyMilli })).max(100).optional() }), req.body);
  const w = await WorkOrder.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!w) throw notFound('Work order');
  if (!['released', 'in_progress'].includes(w.status)) throw new AppError('INVALID_STATE', 'Release the work order before issuing material');
  const wanted = input.lines ?? w.materials.map((m) => ({ productId: String(m.productId), qtyMilli: Math.max(0, (m.requiredQtyMilli ?? 0) - (m.issuedQtyMilli ?? 0)) })).filter((l) => l.qtyMilli > 0);
  if (!wanted.length) throw new AppError('INVALID_STATE', 'All material is already issued');
  const ref = { kind: 'work_order', id: w._id, number: w.number };
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    let total = 0;
    for (const l of wanted) {
      const p = await Product.findById(l.productId, null, { session }).lean();
      if (!p) throw notFound('Material');
      const unit = p.avgCostMinor ?? 0;
      if (p.tracking === 'batch') {
        for (const a of await allocateBatches(ctx, p._id, w.warehouseId as Types.ObjectId, l.qtyMilli)) await moveStock(ctx, { productId: p._id, warehouseId: w.warehouseId as Types.ObjectId, branchId: w.branchId as Types.ObjectId, batchId: a.batchId, qtyMilli: -a.qtyMilli, type: 'production_issue', unitCostMinor: unit, ref, productName: p.name, allowNegative: false });
      } else {
        await moveStock(ctx, { productId: p._id, warehouseId: w.warehouseId as Types.ObjectId, branchId: w.branchId as Types.ObjectId, qtyMilli: -l.qtyMilli, type: 'production_issue', unitCostMinor: unit, ref, productName: p.name });
      }
      const cost = Math.round((unit * l.qtyMilli) / 1000);
      total += cost;
      const r = await WorkOrder.updateOne({ _id: id, 'materials.productId': p._id }, { $inc: { 'materials.$.issuedQtyMilli': l.qtyMilli, 'materials.$.costMinor': cost } }, { session });
      if (!r.matchedCount) await WorkOrder.updateOne({ _id: id }, { $push: { materials: { productId: p._id, name: p.name, requiredQtyMilli: 0, issuedQtyMilli: l.qtyMilli, costMinor: cost } } }, { session });
    }
    await WorkOrder.updateOne({ _id: id }, { $inc: { materialCostMinor: total }, $set: { status: 'in_progress' } }, { session });
    if (total > 0) await postJournal(ctx, { memo: `Material issued to ${w.number}`, source: ref, postingKey: `wo-issue:${id}:${Date.now()}`, branchId: w.branchId as Types.ObjectId, lines: [{ account: '1210', debit: total }, { account: '1200', credit: total }] });
    return total;
  });
  await audit(req, { action: 'workorder.material_issued', entity: 'workOrder', entityId: id, summary: `Material worth ₹${(result / 100).toFixed(2)} issued to ${w.number}` });
  res.json(await WorkOrder.findById(id).lean());
});

/** Records output after quality check: good units go to stock at material cost, rejects are recorded as wastage. */
manufacturingRouter.post('/work-orders/:id/produce', requirePermission('manufacturing.workorder.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const input = parse(z.object({ goodQtyMilli: z.number().int().min(0), rejectedQtyMilli: z.number().int().min(0).default(0), note: optStr(300), complete: z.boolean().default(false) }), req.body);
  if (input.goodQtyMilli + input.rejectedQtyMilli === 0 && !input.complete) throw new AppError('VALIDATION_FAILED', 'Enter the quantity produced');
  const w = await WorkOrder.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!w) throw notFound('Work order');
  if (w.status !== 'in_progress') throw new AppError('INVALID_STATE', 'Issue material before recording output');
  const ref = { kind: 'work_order', id: w._id, number: w.number };
  await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const doneBefore = (w.producedQtyMilli ?? 0) + (w.rejectedQtyMilli ?? 0);
    const unabsorbed = (w.materialCostMinor ?? 0) - (w.absorbedCostMinor ?? 0);
    const expectedLeft = Math.max(w.plannedQtyMilli - doneBefore, input.goodQtyMilli + input.rejectedQtyMilli);
    const thisRun = input.goodQtyMilli + input.rejectedQtyMilli;
    // Spread remaining material cost over expected remaining output; on completion absorb everything.
    const share = input.complete ? unabsorbed : thisRun ? Math.round((unabsorbed * thisRun) / expectedLeft) : 0;
    const goodCost = thisRun ? Math.round((share * input.goodQtyMilli) / thisRun) : 0;
    const rejectCost = share - goodCost;
    if (input.goodQtyMilli > 0) {
      const unit = Math.round((goodCost * 1000) / input.goodQtyMilli);
      await updateAverageCost(ctx, w.productId as Types.ObjectId, input.goodQtyMilli, unit);
      await moveStock(ctx, { productId: w.productId as Types.ObjectId, warehouseId: w.warehouseId as Types.ObjectId, branchId: w.branchId as Types.ObjectId, qtyMilli: input.goodQtyMilli, type: 'production_receipt', unitCostMinor: unit, ref });
    }
    const lines = [];
    if (goodCost) lines.push({ account: '1200', debit: goodCost });
    if (rejectCost) lines.push({ account: '5300', debit: rejectCost });
    if (share) lines.push({ account: '1210', credit: share });
    if (share) await postJournal(ctx, { memo: `Output from ${w.number}`, source: ref, postingKey: `wo-output:${id}:${Date.now()}`, branchId: w.branchId as Types.ObjectId, lines });
    await WorkOrder.updateOne({ _id: id }, {
      $inc: { producedQtyMilli: input.goodQtyMilli, rejectedQtyMilli: input.rejectedQtyMilli, absorbedCostMinor: share },
      $push: { qc: { at: new Date(), by: req.auth!.userName, passedQtyMilli: input.goodQtyMilli, rejectedQtyMilli: input.rejectedQtyMilli, note: input.note } },
      ...(input.complete ? { $set: { status: 'completed', 'operations.$[].done': true } } : {}),
    }, { session });
  });
  await audit(req, { action: 'workorder.output', entity: 'workOrder', entityId: id, summary: `${w.number}: ${input.goodQtyMilli / 1000} good, ${input.rejectedQtyMilli / 1000} rejected${input.complete ? '; completed' : ''}` });
  res.json(await WorkOrder.findById(id).lean());
});

manufacturingRouter.post('/work-orders/:id/operations/:index', requirePermission('manufacturing.workorder.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index > 50) throw notFound('Operation');
  const { done } = parse(z.object({ done: z.boolean() }), req.body);
  const w = await WorkOrder.findOneAndUpdate({ _id: id, ...branchScope(req), status: { $in: ['released', 'in_progress'] } }, { $set: { [`operations.${index}.done`]: done } }, { returnDocument: 'after' }).lean();
  if (!w) throw new AppError('INVALID_STATE', 'This work order is not active');
  res.json(w);
});

manufacturingRouter.post('/work-orders/:id/cancel', requirePermission('manufacturing.workorder.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const w = await WorkOrder.findOneAndUpdate({ _id: id, ...branchScope(req), status: { $in: ['planned', 'released'] } }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' }).lean();
  if (!w) throw new AppError('INVALID_STATE', 'Work orders with issued material must be completed, not cancelled');
  await audit(req, { action: 'workorder.cancelled', entity: 'workOrder', entityId: id, summary: `Work order ${w.number} cancelled` });
  res.json(w);
});
