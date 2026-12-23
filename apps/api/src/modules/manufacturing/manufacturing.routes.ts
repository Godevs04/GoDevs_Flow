import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, page } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { dateStr, minor, uuid, optStr, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { postJournal } from '../accounting/ledger.service';
import { costOf } from '../inventory/costing';
import { allocateBatches, moveStock, updateAverageCost, warehouseOf } from '../inventory/stock.service';
import { branchContext } from '../sales/sales.service';
import { BOM_INCLUDE, bomOut, WORK_ORDER_INCLUDE, workOrderOut } from './views';

export const manufacturingRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const WO_STATUS = ['planned', 'released', 'in_progress', 'completed', 'cancelled'] as const;
type WoStatus = (typeof WO_STATUS)[number];

const fullWorkOrder = async (id: string) => workOrderOut(await db().workOrder.findUniqueOrThrow({ where: { id }, include: WORK_ORDER_INCLUDE }));

// ---------------------------------------------------------------- bills of materials

const bomSchema = z.object({
  productId: uuid, name: optStr(80), outputQtyMilli: qtyMilli.default(1000),
  components: z.array(z.object({ productId: uuid, qtyMilli, scrapRate: rate.default(0) })).min(1, 'Add at least one component').max(100),
  operations: z.array(z.object({ name: z.string().trim().min(1).max(60), workCentre: optStr(60), minutes: z.number().int().min(0).max(100_000).default(0), costMinor: minor.default(0) })).max(50).default([]),
  overheadMinor: minor.default(0),
});

async function bomCost(b: { outputQtyMilli: number; components: { productId: string; qtyMilli: number; scrapRate: number }[]; operations: { costMinor: number }[]; overheadMinor: number }) {
  const prods = new Map((await db().product.findMany({ where: { id: { in: b.components.map((c) => c.productId) } }, select: { id: true, name: true, unit: true, avgCostMinor: true, purchasePriceMinor: true } })).map((p) => [p.id, p]));
  const lines = b.components.map((c) => {
    const p = prods.get(c.productId);
    const gross = Math.round((c.qtyMilli * (10_000 + c.scrapRate)) / 10_000);
    const unit = p?.avgCostMinor || p?.purchasePriceMinor || 0;
    return { productId: c.productId, name: p?.name, unit: p?.unit, qtyMilli: c.qtyMilli, grossQtyMilli: gross, scrapRate: c.scrapRate, unitCostMinor: unit, costMinor: Math.round((unit * gross) / 1000) };
  });
  const material = lines.reduce((a, l) => a + l.costMinor, 0);
  const conversion = b.operations.reduce((a, o) => a + o.costMinor, 0) + b.overheadMinor;
  const out = b.outputQtyMilli || 1000;
  return { lines, materialMinor: material, conversionMinor: conversion, unitCostMinor: Math.round(((material + conversion) * 1000) / out) };
}

manufacturingRouter.get('/boms', requirePermission('manufacturing.bom.view'), async (_req, res) => {
  const boms = await db().bom.findMany({ where: { status: 'active' }, include: BOM_INCLUDE, orderBy: { createdAt: 'desc' } });
  const products = new Map((await db().product.findMany({ where: { id: { in: boms.map((b) => b.productId) } }, select: { id: true, name: true, sku: true, unit: true, salePriceMinor: true } })).map((p) => [p.id, p]));
  const items = [];
  for (const b of boms) items.push({ ...bomOut(b), product: products.get(b.productId), cost: await bomCost(b) });
  res.json({ items });
});

manufacturingRouter.get('/boms/:id', requirePermission('manufacturing.bom.view'), async (req, res) => {
  const b = await db().bom.findUnique({ where: { id: idParam(req, 'id', 'BOM') }, include: BOM_INCLUDE });
  if (!b) throw notFound('BOM');
  res.json({ bom: bomOut(b), product: await db().product.findUnique({ where: { id: b.productId }, select: { id: true, name: true, sku: true, unit: true } }), cost: await bomCost(b) });
});

manufacturingRouter.post('/boms', requirePermission('manufacturing.bom.manage'), async (req, res) => {
  const input = parse(bomSchema, req.body);
  if (input.components.some((c) => c.productId === input.productId)) throw new AppError('VALIDATION_FAILED', 'A product cannot be its own component');
  const p = await db().product.findUnique({ where: { id: input.productId }, select: { id: true, name: true } });
  if (!p) throw notFound('Product');
  const found = await db().product.count({ where: { id: { in: [...new Set(input.components.map((c) => c.productId))] } } });
  if (found !== new Set(input.components.map((c) => c.productId)).size) throw new AppError('VALIDATION_FAILED', 'Choose components from the product list', { fields: { components: 'Unknown product' } });
  const b = await inTransaction(async () => {
    // One active BOM per product: the product row is the lock, so two saves cannot both become v2.
    await rawQuery(Prisma.sql`SELECT id FROM products WHERE "organizationId" = ${currentTenant()!.organizationId}::uuid AND id = ${p.id}::uuid FOR UPDATE`);
    const prev = await db().bom.findFirst({ where: { productId: p.id, status: 'active' }, select: { id: true, version: true } });
    if (prev) await db().bom.update({ where: { id: prev.id }, data: { status: 'archived' } });
    return db().bom.create({
      data: {
        productId: p.id, name: input.name ?? p.name, outputQtyMilli: input.outputQtyMilli, overheadMinor: input.overheadMinor, version: (prev?.version ?? 0) + 1,
        components: { create: input.components.map((c, n) => ({ ...c, lineNo: n })) },
        operations: { create: input.operations.map((o, n) => ({ ...o, lineNo: n })) },
      },
      include: BOM_INCLUDE,
    });
  });
  await audit(req, { action: 'bom.saved', entity: 'bom', entityId: b.id, summary: `BOM v${b.version} for ${p.name} saved` });
  res.status(201).json(bomOut(b));
});

// ---------------------------------------------------------------- work orders

manufacturingRouter.get('/work-orders', requirePermission('manufacturing.workorder.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.WorkOrderWhereInput = { ...branchScope(req) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((s): s is WoStatus => (WO_STATUS as readonly string[]).includes(s)) };
  const [items, total] = await Promise.all([
    db().workOrder.findMany({ where, include: { operations: { orderBy: { lineNo: 'asc' } }, qc: { orderBy: { at: 'asc' } } }, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    db().workOrder.count({ where }),
  ]);
  res.json({ items: items.map(workOrderOut), total, page: p, limit });
});

manufacturingRouter.get('/work-orders/:id', requirePermission('manufacturing.workorder.view'), async (req, res) => {
  const w = await db().workOrder.findFirst({ where: { id: idParam(req, 'id', 'Work order'), ...branchScope(req) }, include: WORK_ORDER_INCLUDE });
  if (!w) throw notFound('Work order');
  const stock = await db().stockBalance.groupBy({ by: ['productId'], where: { warehouseId: w.warehouseId, productId: { in: w.materials.map((m) => m.productId) } }, _sum: { qtyMilli: true } });
  const m = new Map(stock.map((s) => [s.productId, Number(s._sum.qtyMilli ?? 0)]));
  const out = workOrderOut(w);
  res.json({ ...out, materials: w.materials.map((x, i) => ({ ...out.materials![i], availableMilli: m.get(x.productId) ?? 0 })) });
});

manufacturingRouter.post('/work-orders', requirePermission('manufacturing.workorder.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, warehouseId: uuid.optional(), bomId: uuid, plannedQtyMilli: qtyMilli, startDate: dateStr.optional(), dueDate: dateStr.optional(), workCentre: optStr(60), note: optStr(300) }), req.body);
  const bom = await db().bom.findFirst({ where: { id: input.bomId, status: 'active' }, include: BOM_INCLUDE });
  if (!bom) throw notFound('Active BOM');
  const product = await db().product.findUnique({ where: { id: bom.productId }, select: { name: true } });
  const cost = await bomCost(bom);
  const factor = (q: number) => Math.round((q * input.plannedQtyMilli) / (bom.outputQtyMilli || 1000));
  const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const w = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const wh = input.warehouseId ? await warehouseOf(ctx, input.warehouseId) : (await branchContext(ctx, input.branchId)).warehouse;
    const number = await nextNumber('WO', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    return db().workOrder.create({
      data: {
        number, branchId: input.branchId, warehouseId: wh.id, bomId: bom.id, productId: bom.productId, productName: product?.name, plannedQtyMilli: input.plannedQtyMilli,
        startDate: input.startDate ? new Date(input.startDate) : new Date(), dueDate: input.dueDate ? new Date(input.dueDate) : undefined, workCentre: input.workCentre, note: input.note,
        conversionCostMinor: Math.round((cost.conversionMinor * input.plannedQtyMilli) / (bom.outputQtyMilli || 1000)), createdBy: req.auth!.userId,
        materials: { create: cost.lines.map((l, n) => ({ lineNo: n, productId: l.productId, name: l.name, requiredQtyMilli: factor(l.grossQtyMilli) })) },
        operations: { create: bom.operations.map((o, n) => ({ lineNo: n, name: o.name, workCentre: o.workCentre })) },
      },
      include: WORK_ORDER_INCLUDE,
    });
  });
  await audit(req, { action: 'workorder.created', entity: 'workOrder', entityId: w.id, summary: `Work order ${w.number}: ${input.plannedQtyMilli / 1000} × ${product?.name}` });
  res.status(201).json(workOrderOut(w));
});

/** Moves a work order from one of `from` to `to` (conditional update), or returns null when it is not in `from`. */
async function transition(req: Request, id: string, from: WoStatus[], to: WoStatus) {
  const r = await db().workOrder.updateMany({ where: { id, status: { in: from }, ...branchScope(req) }, data: { status: to } });
  return r.count === 1 ? fullWorkOrder(id) : null;
}

manufacturingRouter.post('/work-orders/:id/release', requirePermission('manufacturing.workorder.approve'), async (req, res) => {
  const w = await transition(req, idParam(req, 'id', 'Work order'), ['planned'], 'released');
  if (!w) throw new AppError('INVALID_STATE', 'Only planned work orders can be released');
  await audit(req, { action: 'workorder.released', entity: 'workOrder', entityId: w.id, summary: `Work order ${w.number} released to the floor` });
  res.json(w);
});

/** Locks the work order for the rest of the transaction and returns it fresh. */
async function lockWorkOrder(id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM work_orders WHERE "organizationId" = ${currentTenant()!.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  return db().workOrder.findUniqueOrThrow({ where: { id }, include: WORK_ORDER_INCLUDE });
}

/** Issues raw material to the order (FEFO for batch items). Omit lines to issue everything still required. */
manufacturingRouter.post('/work-orders/:id/issue', requirePermission('manufacturing.workorder.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const input = parse(z.object({ lines: z.array(z.object({ productId: uuid, qtyMilli })).max(100).optional() }), req.body);
  const w0 = await db().workOrder.findFirst({ where: { id, ...branchScope(req) }, select: { id: true, number: true } });
  if (!w0) throw notFound('Work order');
  const ref = { kind: 'work_order', id, number: w0.number };
  const result = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const w = await lockWorkOrder(id);
    if (w.status !== 'released' && w.status !== 'in_progress') throw new AppError('INVALID_STATE', 'Release the work order before issuing material');
    const wanted = input.lines ?? w.materials.map((m) => ({ productId: m.productId, qtyMilli: Math.max(0, m.requiredQtyMilli - m.issuedQtyMilli) })).filter((l) => l.qtyMilli > 0);
    if (!wanted.length) throw new AppError('INVALID_STATE', 'All material is already issued');
    let total = 0;
    let nextLine = w.materials.reduce((a, m) => Math.max(a, m.lineNo + 1), 0);
    for (const l of wanted) {
      const p = await db().product.findUnique({ where: { id: l.productId } });
      if (!p) throw notFound('Material');
      const unit = p.avgCostMinor;
      if (p.tracking === 'batch') {
        for (const a of await allocateBatches(ctx, p.id, w.warehouseId, l.qtyMilli)) await moveStock(ctx, { productId: p.id, warehouseId: w.warehouseId, branchId: w.branchId, batchId: a.batchId, qtyMilli: -a.qtyMilli, type: 'production_issue', unitCostMinor: unit, ref, productName: p.name, allowNegative: false });
      } else {
        await moveStock(ctx, { productId: p.id, warehouseId: w.warehouseId, branchId: w.branchId, qtyMilli: -l.qtyMilli, type: 'production_issue', unitCostMinor: unit, valueMinor: costOf(p, l.qtyMilli), ref, productName: p.name });
      }
      const cost = costOf(p, l.qtyMilli);
      total += cost;
      const line = w.materials.find((m) => m.productId === p.id);
      if (line) await db().workOrderMaterial.update({ where: { id: line.id }, data: { issuedQtyMilli: { increment: l.qtyMilli }, costMinor: { increment: cost } } });
      else await db().workOrderMaterial.create({ data: { workOrderId: id, lineNo: nextLine++, productId: p.id, name: p.name, requiredQtyMilli: 0, issuedQtyMilli: l.qtyMilli, costMinor: cost } });
    }
    await db().workOrder.update({ where: { id }, data: { materialCostMinor: { increment: total }, status: 'in_progress' } });
    if (total > 0) await postJournal(ctx, { memo: `Material issued to ${w.number}`, source: ref, postingKey: `wo-issue:${id}:${Date.now()}`, branchId: w.branchId, lines: [{ account: '1210', debit: total }, { account: '1200', credit: total }] });
    return total;
  });
  await audit(req, { action: 'workorder.material_issued', entity: 'workOrder', entityId: id, summary: `Material worth ₹${(result / 100).toFixed(2)} issued to ${w0.number}` });
  res.json(await fullWorkOrder(id));
});

/** Records output after quality check: good units go to stock at material cost, rejects are recorded as wastage. */
manufacturingRouter.post('/work-orders/:id/produce', requirePermission('manufacturing.workorder.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const input = parse(z.object({ goodQtyMilli: z.number().int().min(0).max(1_000_000_000), rejectedQtyMilli: z.number().int().min(0).max(1_000_000_000).default(0), note: optStr(300), complete: z.boolean().default(false) }), req.body);
  if (input.goodQtyMilli + input.rejectedQtyMilli === 0 && !input.complete) throw new AppError('VALIDATION_FAILED', 'Enter the quantity produced');
  const w0 = await db().workOrder.findFirst({ where: { id, ...branchScope(req) }, select: { id: true, number: true } });
  if (!w0) throw notFound('Work order');
  const ref = { kind: 'work_order', id, number: w0.number };
  await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const w = await lockWorkOrder(id);
    if (w.status !== 'in_progress') throw new AppError('INVALID_STATE', 'Issue material before recording output');
    const doneBefore = w.producedQtyMilli + w.rejectedQtyMilli;
    const unabsorbed = w.materialCostMinor - w.absorbedCostMinor;
    const expectedLeft = Math.max(w.plannedQtyMilli - doneBefore, input.goodQtyMilli + input.rejectedQtyMilli);
    const thisRun = input.goodQtyMilli + input.rejectedQtyMilli;
    // Spread remaining material cost over expected remaining output; on completion absorb everything.
    const share = input.complete ? unabsorbed : thisRun ? Math.round((unabsorbed * thisRun) / expectedLeft) : 0;
    const goodCost = thisRun ? Math.round((share * input.goodQtyMilli) / thisRun) : 0;
    const rejectCost = share - goodCost;
    if (input.goodQtyMilli > 0) {
      const unit = Math.round((goodCost * 1000) / input.goodQtyMilli);
      await updateAverageCost(ctx, w.productId, input.goodQtyMilli, unit, { valueMinor: goodCost });
      await moveStock(ctx, { productId: w.productId, warehouseId: w.warehouseId, branchId: w.branchId, qtyMilli: input.goodQtyMilli, type: 'production_receipt', unitCostMinor: unit, valueMinor: goodCost, ref });
    }
    const lines = [];
    if (goodCost) lines.push({ account: '1200', debit: goodCost });
    if (rejectCost) lines.push({ account: '5300', debit: rejectCost });
    if (share) lines.push({ account: '1210', credit: share });
    if (share) await postJournal(ctx, { memo: `Output from ${w.number}`, source: ref, postingKey: `wo-output:${id}:${Date.now()}`, branchId: w.branchId, lines });
    await db().workOrder.update({
      where: { id },
      data: {
        producedQtyMilli: { increment: input.goodQtyMilli }, rejectedQtyMilli: { increment: input.rejectedQtyMilli }, absorbedCostMinor: { increment: share },
        ...(input.complete ? { status: 'completed' as const } : {}),
        qc: { create: { by: req.auth!.userName, passedQtyMilli: input.goodQtyMilli, rejectedQtyMilli: input.rejectedQtyMilli, note: input.note } },
      },
    });
    if (input.complete) await db().workOrderOperation.updateMany({ where: { workOrderId: id }, data: { done: true } });
  });
  await audit(req, { action: 'workorder.output', entity: 'workOrder', entityId: id, summary: `${w0.number}: ${input.goodQtyMilli / 1000} good, ${input.rejectedQtyMilli / 1000} rejected${input.complete ? '; completed' : ''}` });
  res.json(await fullWorkOrder(id));
});

manufacturingRouter.post('/work-orders/:id/operations/:index', requirePermission('manufacturing.workorder.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index > 50) throw notFound('Operation');
  const { done } = parse(z.object({ done: z.boolean() }), req.body);
  const w = await db().workOrder.findFirst({ where: { id, ...branchScope(req), status: { in: ['released', 'in_progress'] } }, select: { id: true } });
  if (!w) throw new AppError('INVALID_STATE', 'This work order is not active');
  const r = await db().workOrderOperation.updateMany({ where: { workOrderId: id, lineNo: index }, data: { done } });
  if (r.count !== 1) throw notFound('Operation');
  res.json(await fullWorkOrder(id));
});

manufacturingRouter.post('/work-orders/:id/cancel', requirePermission('manufacturing.workorder.approve'), async (req, res) => {
  const id = idParam(req, 'id', 'Work order');
  const w = await transition(req, id, ['planned', 'released'], 'cancelled');
  if (!w) throw new AppError('INVALID_STATE', 'Work orders with issued material must be completed, not cancelled');
  await audit(req, { action: 'workorder.cancelled', entity: 'workOrder', entityId: id, summary: `Work order ${w.number} cancelled` });
  res.json(w);
});
