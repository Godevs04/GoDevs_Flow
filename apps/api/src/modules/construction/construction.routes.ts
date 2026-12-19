import { Router, type Request } from 'express';
import { Types, type ClientSession } from 'mongoose';
import { z } from 'zod';
import { calculateDocument, stateCodeOf } from '@godevsflow/shared/billing';
import { GSTIN_RE } from '@godevsflow/shared/schemas';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, dateRange, oid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Subscription, Warehouse } from '../../models';
import { Product, PurchaseOrder, StockBalance, StockTransfer, Supplier } from '../../models/business';
import { Contract, DailyProgress, LABOUR_TRADES, LabourSheet, MaterialRequest, Project, ProjectCost, RaBill, SiteIssue } from '../../models/projects';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { dispatchTransfer } from '../inventory/operations.service';
import { branchContext } from '../sales/sales.service';
import { actor, ensurePackAccounts, issueStock, PACK_ACCOUNTS, paySupplierDirect, returnIssuedStock } from '../projects/costing';
import { fyStart, loadPackSettings, savePackSettings, tdsOn } from '../projects/pack-settings';
import { assertOpen, loadProject, projectActuals } from '../projects/projects.routes';

export const constructionRouter = Router();
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;
const day = (s: string) => new Date(`${s}T12:00:00`);
const who = (req: Request) => ({ kind: 'user' as const, id: req.auth!.userId, name: req.auth!.userName });
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });
/** Posted (not reversed) records; older records carry no status. */
const LIVE = { $ne: 'reversed' };

/** A construction project with a site (stock location), or a clear error. */
async function siteProject(req: Request, id: string | Types.ObjectId) {
  const p = await loadProject(req, id);
  if (!p.site?.warehouseId) throw new AppError('INVALID_STATE', `Set up the site for ${p.code} first`, { fields: { projectId: 'No site yet' } });
  return p;
}

/** Projects the caller can see, for scoping list endpoints. */
async function visibleProjects(req: Request, extra: Record<string, unknown> = {}) {
  return Project.find({ ...branchScope(req), ...extra }, { code: 1, name: 1, site: 1, branchId: 1, status: 1 }).lean();
}
function projectFilter(req: Request, projects: { _id: Types.ObjectId }[]) {
  const ids = projects.map((p) => p._id);
  const want = oid(req.query.projectId);
  return { projectId: want ? (ids.some((i) => String(i) === String(want)) ? want : { $in: [] }) : { $in: ids } };
}

// ---------------------------------------------------------------- dashboard and sites

constructionRouter.get('/construction/dashboard', requirePermission('construction.site.view'), async (req, res) => {
  const projects = await Project.find({ ...branchScope(req), kind: 'construction' }).sort({ status: 1, createdAt: -1 }).limit(200).lean();
  const ids = projects.map((p) => p._id);
  const ctx = await ctxFrom(req);
  const [actuals, dprs, stock, labour, pendingMr, pendingRa] = await Promise.all([
    projectActuals(ids),
    DailyProgress.find({ projectId: { $in: ids } }).sort({ date: -1 }).lean(),
    StockBalance.aggregate<{ _id: Types.ObjectId; v: number; n: number }>([
      { $match: { warehouseId: { $in: projects.map((p) => p.site?.warehouseId).filter(Boolean) }, qtyMilli: { $gt: 0 } } },
      { $lookup: { from: 'products', localField: 'productId', foreignField: '_id', as: 'p' } }, { $unwind: '$p' },
      { $group: { _id: '$warehouseId', v: { $sum: { $round: [{ $divide: [{ $multiply: ['$qtyMilli', { $ifNull: ['$p.avgCostMinor', 0] }] }, 1000] }, 0] } }, n: { $sum: 1 } } },
    ]),
    LabourSheet.aggregate<{ _id: Types.ObjectId; heads: number; amount: number; last: Date }>([
      { $match: { projectId: { $in: ids }, status: LIVE, date: { $gte: new Date(Date.now() - 7 * 86_400_000) } } }, { $unwind: '$lines' },
      { $group: { _id: '$projectId', heads: { $sum: '$lines.headcount' }, amount: { $sum: '$lines.amountMinor' }, last: { $max: '$date' } } },
    ]),
    MaterialRequest.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { projectId: { $in: ids }, status: 'submitted' } }, { $group: { _id: '$projectId', n: { $sum: 1 } } }]),
    RaBill.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { projectId: { $in: ids }, status: 'submitted' } }, { $group: { _id: '$projectId', n: { $sum: 1 } } }]),
  ]);
  const canCost = ctx.can('projects.cost.view');
  const stockBy = new Map(stock.map((s) => [String(s._id), s]));
  res.json({
    canSeeCosts: canCost,
    items: projects.map((p) => {
      const id = String(p._id);
      const latest = dprs.find((d) => String(d.projectId) === id);
      // Overall progress: latest reported % for each activity across all DPRs, averaged.
      const pct = new Map<string, number>();
      for (const d of dprs.filter((x) => String(x.projectId) === id).reverse()) for (const a of d.activities) if (a.name) pct.set(a.name, a.percent ?? 0);
      const progress = pct.size ? Math.round([...pct.values()].reduce((a, b) => a + b, 0) / pct.size) : null;
      const s = p.site?.warehouseId ? stockBy.get(String(p.site.warehouseId)) : undefined;
      const l = labour.find((x) => String(x._id) === id);
      return {
        _id: p._id, code: p.code, name: p.name, status: p.status, customer: p.customer, site: p.site, startDate: p.startDate, endDate: p.endDate,
        progress, activities: [...pct.entries()].map(([name, percent]) => ({ name, percent })),
        lastReport: latest ? { date: latest.date, weather: latest.weather, notes: latest.notes, hindrances: latest.hindrances } : null,
        siteStock: { items: s?.n ?? 0, valueMinor: canCost ? s?.v ?? 0 : undefined },
        labour7d: { manDays: l?.heads ?? 0, amountMinor: canCost ? l?.amount ?? 0 : undefined },
        pendingRequests: pendingMr.find((x) => String(x._id) === id)?.n ?? 0, pendingBills: pendingRa.find((x) => String(x._id) === id)?.n ?? 0,
        money: canCost ? { budgetMinor: p.budgetMinor, budget: p.budget, contractValueMinor: p.contractValueMinor, ...actuals.get(id)! } : null,
      };
    }),
  });
});

/** Creates the project's site as a stock location (warehouse) in the project's branch, so site stock lives in the real stock ledger. */
constructionRouter.post('/construction/projects/:id/site', requirePermission('construction.site.manage'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  if (p.site?.warehouseId) throw new AppError('INVALID_STATE', `${p.code} already has a site (${p.site.name})`);
  const input = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Letters, digits and dashes').optional(), address: optStr(200), city: optStr(60) }), req.body);
  const sub = await Subscription.findOne({}).lean();
  const limit = sub?.limits?.warehouses;
  if (limit != null && (await Warehouse.countDocuments({ archivedAt: null })) >= limit) throw new AppError('LIMIT_REACHED', `Your plan allows ${limit} warehouses. Upgrade to add a site store.`, { kind: 'warehouses', limit });
  const name = input.name ?? `Site — ${p.name}`.slice(0, 80);
  const code = input.code ?? `SITE-${p.code}`.slice(0, 20);
  if (await Warehouse.exists({ code })) throw new AppError('CONFLICT', `Location code ${code} is already used`, { fields: { code: 'Already used' } });
  const out = await inTransaction(async (session) => {
    const [w] = await Warehouse.create([{ name, code, branchId: p.branchId, type: 'warehouse' }], { session });
    const x = await Project.findOneAndUpdate({ _id: p._id, 'site.warehouseId': null }, { $set: { kind: 'construction', site: { warehouseId: w!._id, name, address: input.address, city: input.city } } }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('CONFLICT', 'The project changed; reload');
    return x;
  });
  await audit(req, { action: 'site.created', entity: 'project', entityId: p._id, branchId: p.branchId as Types.ObjectId, summary: `${p.code}: site store ${name} (${code}) created` });
  res.status(201).json(out);
});

constructionRouter.get('/construction/projects/:id/site-stock', requirePermission('construction.material.view'), async (req, res) => {
  const p = await siteProject(req, idParam(req, 'id', 'Project'));
  const bal = await StockBalance.find({ warehouseId: p.site!.warehouseId, qtyMilli: { $ne: 0 } }).lean();
  const products = new Map((await Product.find({ _id: { $in: bal.map((b) => b.productId) } }, { name: 1, sku: 1, unit: 1, avgCostMinor: 1 }).lean()).map((x) => [String(x._id), x]));
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const items = bal.map((b) => {
    const x = products.get(String(b.productId));
    return { productId: b.productId, name: x?.name, sku: x?.sku, unit: x?.unit, qtyMilli: b.qtyMilli, valueMinor: canCost ? Math.round(((x?.avgCostMinor ?? 0) * b.qtyMilli) / 1000) : undefined };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  res.json({ warehouseId: p.site!.warehouseId, items });
});

// ---------------------------------------------------------------- material requests

const mrLine = z.object({ productId: objectId, qtyMilli, note: optStr(120) });

type MrDoc = { lines: { productId?: Types.ObjectId | null; qtyMilli?: number | null }[]; fulfilments: { kind?: string | null; id?: Types.ObjectId | null; lines: { productId?: Types.ObjectId | null; qtyMilli?: number | null }[] }[] };

/**
 * Per line of a request: quantity requested, ordered or transferred against it, and received at site.
 * Read from the purchase orders and transfers themselves, so a cancelled order frees its quantity
 * (less anything already received) and receipts show up as soon as they are posted.
 */
async function requestProgress(mrs: MrDoc[], session?: ClientSession) {
  const poIds = mrs.flatMap((m) => m.fulfilments.filter((f) => f.kind === 'purchase_order').map((f) => f.id));
  const trIds = mrs.flatMap((m) => m.fulfilments.filter((f) => f.kind === 'transfer').map((f) => f.id));
  const [pos, trs] = await Promise.all([
    PurchaseOrder.find({ _id: { $in: poIds } }, { status: 1, lines: 1 }, { session }).lean(),
    StockTransfer.find({ _id: { $in: trIds } }, { status: 1 }, { session }).lean(),
  ]);
  const po = new Map(pos.map((x) => [String(x._id), x]));
  const tr = new Map(trs.map((x) => [String(x._id), x]));
  return mrs.map((m) => {
    // Quantities per product, then spread over the request's lines in order (a product may appear twice).
    const ordered = new Map<string, number>();
    const received = new Map<string, number>();
    const add = (map: Map<string, number>, k: string, q: number) => map.set(k, (map.get(k) ?? 0) + q);
    for (const f of m.fulfilments) {
      for (const l of f.lines) {
        const k = String(l.productId);
        const q = l.qtyMilli ?? 0;
        if (f.kind === 'purchase_order') {
          const doc = po.get(String(f.id));
          const got = Math.min(q, doc?.lines.filter((x) => String(x.productId) === k).reduce((a, x) => a + (x.receivedQtyMilli ?? 0), 0) ?? 0);
          add(ordered, k, doc?.status === 'cancelled' ? got : q);
          add(received, k, got);
        } else {
          const doc = tr.get(String(f.id));
          add(ordered, k, doc?.status === 'cancelled' ? 0 : q);
          if (doc?.status === 'received') add(received, k, q);
        }
      }
    }
    return m.lines.map((l) => {
      const k = String(l.productId);
      const want = l.qtyMilli ?? 0;
      const o = Math.min(want, ordered.get(k) ?? 0);
      const r = Math.min(want, received.get(k) ?? 0);
      ordered.set(k, (ordered.get(k) ?? 0) - o);
      received.set(k, (received.get(k) ?? 0) - r);
      return { orderedMilli: o, receivedMilli: r, outstandingMilli: want - o };
    });
  });
}

constructionRouter.get('/construction/material-requests', requirePermission('construction.material.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter: Record<string, unknown> = { ...projectFilter(req, projects) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await MaterialRequest.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const progress = await requestProgress(items);
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({ items: items.map((m, i) => ({ ...m, project: names.get(String(m.projectId)), lines: m.lines.map((l, j) => ({ ...l, ...progress[i]![j]! })) })) });
});

constructionRouter.post('/construction/material-requests', requirePermission('construction.material.create'), async (req, res) => {
  const input = parse(z.object({ projectId: objectId, requiredBy: dateStr.optional(), note: optStr(300), lines: z.array(mrLine).min(1, 'Add the materials needed').max(100) }), req.body);
  const p = await siteProject(req, input.projectId);
  assertOpen(p);
  if (new Set(input.lines.map((l) => l.productId)).size !== input.lines.length) throw new AppError('VALIDATION_FAILED', 'Each material appears once per request; add the quantities together', { fields: { lines: 'Repeated item' } });
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }).lean()).map((x) => [String(x._id), x]));
  const lines = input.lines.map((l, i) => {
    const x = products.get(l.productId);
    if (!x || x.kind === 'service' || x.trackInventory === false) throw new AppError('VALIDATION_FAILED', `Line ${i + 1} is not a stocked material`, { fields: { [`lines.${i}.productId`]: 'Not a stocked item' } });
    return { productId: x._id, name: x.name, sku: x.sku, unit: x.unit, qtyMilli: l.qtyMilli, note: l.note };
  });
  const branch = await Branch.findById(p.branchId, { code: 1 }).lean();
  const mr = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'MR', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await MaterialRequest.create([{ number, projectId: p._id, branchId: p.branchId, warehouseId: p.site!.warehouseId, requiredBy: input.requiredBy ? day(input.requiredBy) : undefined, lines, note: input.note, requestedBy: who(req) }], { session });
    return x!;
  });
  await audit(req, { action: 'material_request.created', entity: 'materialRequest', entityId: mr._id, summary: `${mr.number} for ${p.code}: ${lines.length} item(s)` });
  res.status(201).json(mr);
});

async function loadRequest(req: Request) {
  const mr = await MaterialRequest.findById(idParam(req, 'id', 'Material request')).lean();
  if (!mr) throw notFound('Material request');
  const p = await loadProject(req, mr.projectId as Types.ObjectId);
  return { mr, p };
}

for (const action of ['approve', 'reject'] as const) {
  constructionRouter.post(`/construction/material-requests/:id/${action}`, requirePermission('construction.material.approve'), async (req, res) => {
    const { mr, p } = await loadRequest(req);
    const { note } = parse(z.object({ note: optStr(300) }), req.body);
    const out = await MaterialRequest.findOneAndUpdate({ _id: mr._id, status: 'submitted' }, { $set: { status: action === 'approve' ? 'approved' : 'rejected', decisionNote: note, approvedBy: who(req), approvedAt: new Date() } }, { returnDocument: 'after' }).lean();
    if (!out) throw new AppError('INVALID_STATE', `Only submitted requests can be ${action === 'approve' ? 'approved' : 'rejected'}`);
    await audit(req, { action: `material_request.${action}d`, entity: 'materialRequest', entityId: mr._id, summary: `${mr.number} (${p.code}) ${action}d` });
    res.json(out);
  });
}

const FULFILLABLE = ['approved', 'partly_ordered', 'ordered'];

/**
 * Fulfils an approved request through the existing flows: a purchase order delivered to the site store,
 * or a two-step stock transfer from the central store to the site. Quantities cannot exceed what is still
 * outstanding on each line; the request is updated in the same transaction as the order or transfer.
 */
constructionRouter.post('/construction/material-requests/:id/fulfil', requirePermission('construction.material.approve'), async (req, res) => {
  const { mr, p } = await loadRequest(req);
  if (!FULFILLABLE.includes(mr.status)) throw new AppError('INVALID_STATE', mr.status === 'submitted' ? 'Approve the request before ordering or transferring material' : `This request is ${mr.status}`);
  const input = parse(z.discriminatedUnion('via', [
    z.object({ via: z.literal('purchase_order'), supplierId: objectId, expectedDate: dateStr.optional(), lines: z.array(z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor, taxRate: rate.optional() })).min(1).max(100) }),
    z.object({ via: z.literal('transfer'), fromWarehouseId: objectId, lines: z.array(z.object({ productId: objectId, qtyMilli })).min(1).max(100) }),
  ]), req.body);
  const allowed = new Set(mr.lines.map((l) => String(l.productId)));
  for (const l of input.lines) if (!allowed.has(l.productId)) throw new AppError('VALIDATION_FAILED', 'Only items on the request can be supplied against it');
  const ctx0 = await ctxFrom(req);
  if (input.via === 'purchase_order' && !ctx0.can('purchasing.order.create')) throw new AppError('FORBIDDEN', 'You cannot raise purchase orders', { permission: 'purchasing.order.create' });
  if (input.via === 'transfer' && !ctx0.can('inventory.transfer.create')) throw new AppError('FORBIDDEN', 'You cannot transfer stock', { permission: 'inventory.transfer.create' });
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    // Re-read inside the transaction: the outstanding check and the status change must see the same request.
    const cur = await MaterialRequest.findById(mr._id, null, { session }).lean();
    if (!cur || !FULFILLABLE.includes(cur.status)) throw new AppError('CONFLICT', 'The request changed; reload');
    const before = (await requestProgress([cur], session))[0]!;
    const outstanding = new Map<string, number>();
    cur.lines.forEach((l, i) => outstanding.set(String(l.productId), (outstanding.get(String(l.productId)) ?? 0) + before[i]!.outstandingMilli));
    const asked = new Map<string, number>();
    for (const l of input.lines) asked.set(l.productId, (asked.get(l.productId) ?? 0) + l.qtyMilli);
    for (const [k, q] of asked) {
      const left = outstanding.get(k) ?? 0;
      if (q > left) {
        const name = cur.lines.find((l) => String(l.productId) === k)?.name ?? 'an item';
        throw new AppError('VALIDATION_FAILED', `Only ${left / 1000} of ${name} is still outstanding on ${cur.number}`, { fields: { lines: `More than outstanding for ${name}` }, productId: k, outstandingMilli: left });
      }
    }
    let doc: { kind: 'purchase_order' | 'transfer'; id: Types.ObjectId; number: string; doc: unknown };
    if (input.via === 'purchase_order') {
      const supplier = await Supplier.findById(input.supplierId, null, { session }).lean();
      if (!supplier) throw notFound('Supplier');
      const { sellerState } = await branchContext(ctx, String(p.branchId), String(p.site!.warehouseId));
      const interState = Boolean(supplier.stateCode && sellerState && supplier.stateCode !== sellerState);
      const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) } }, null, { session }).lean()).map((x) => [String(x._id), x]));
      const calc = calculateDocument(input.lines.map((l) => ({ qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, taxRate: l.taxRate ?? products.get(l.productId)?.taxRate ?? 0, priceIncludesTax: false })), { interState });
      const branch = await Branch.findById(p.branchId, { code: 1 }, { session }).lean();
      const number = await nextNumber(session, 'PO', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
      const approve = ctx0.can('purchasing.order.approve');
      const [po] = await PurchaseOrder.create([{
        number, supplierId: supplier._id, supplier: { name: supplier.name, phone: supplier.phone, gstin: supplier.gstin, stateCode: supplier.stateCode },
        branchId: p.branchId, warehouseId: p.site!.warehouseId, interState, expectedDate: input.expectedDate ? day(input.expectedDate) : undefined, note: `${cur.number} · ${p.code} site`,
        lines: input.lines.map((l, i) => {
          const x = products.get(l.productId)!;
          return { productId: x._id, name: x.name, sku: x.sku, hsn: x.hsn, unit: x.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, priceIncludesTax: false, ...calc.lines[i] };
        }),
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        status: approve ? 'approved' : 'pending_approval', approvedBy: approve ? ctx.userId : undefined, approvedAt: approve ? new Date() : undefined, createdBy: ctx.userId,
      }], { session });
      doc = { kind: 'purchase_order', id: po!._id, number: String(po!.number), doc: po! };
    } else {
      const from = await Warehouse.findOne({ _id: input.fromWarehouseId, ...branchScope(req) }, null, { session }).lean();
      if (!from) throw notFound('Source location');
      const t = await dispatchTransfer(ctx, { fromWarehouseId: input.fromWarehouseId, toWarehouseId: String(p.site!.warehouseId), note: `${cur.number} · ${p.code} site`, lines: input.lines });
      doc = { kind: 'transfer', id: t._id, number: t.number, doc: t };
    }
    const fulfilment = { kind: doc.kind, id: doc.id, number: doc.number, at: new Date(), lines: input.lines.map((l) => ({ productId: new Types.ObjectId(l.productId), qtyMilli: l.qtyMilli })) };
    const full = [...outstanding].every(([k, left]) => left - (asked.get(k) ?? 0) <= 0);
    const out = await MaterialRequest.findOneAndUpdate(
      { _id: cur._id, status: cur.status, fulfilments: { $size: cur.fulfilments.length } },
      { $set: { status: full ? 'ordered' : 'partly_ordered' }, $push: { fulfilments: fulfilment } },
      { returnDocument: 'after', session },
    ).lean();
    if (!out) throw new AppError('CONFLICT', 'The request changed; reload');
    return { ...doc, request: out };
  });
  await audit(req, { action: 'material_request.fulfilled', entity: 'materialRequest', entityId: mr._id, summary: `${mr.number}: ${result.kind === 'transfer' ? 'transfer' : 'purchase order'} ${result.number}` });
  const progress = (await requestProgress([result.request]))[0]!;
  res.status(201).json({ request: { ...result.request, lines: result.request.lines.map((l, j) => ({ ...l, ...progress[j]! })) }, document: result.doc });
});

constructionRouter.post('/construction/material-requests/:id/close', requirePermission('construction.material.approve'), async (req, res) => {
  const { mr } = await loadRequest(req);
  const out = await MaterialRequest.findOneAndUpdate({ _id: mr._id, status: { $in: ['approved', 'partly_ordered', 'ordered', 'submitted'] } }, { $set: { status: mr.status === 'submitted' ? 'cancelled' : 'closed' } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', 'This request is already closed');
  await audit(req, { action: 'material_request.closed', entity: 'materialRequest', entityId: mr._id, summary: `${mr.number} ${out.status}` });
  res.json(out);
});

// ---------------------------------------------------------------- material issues (consumption at site)

constructionRouter.get('/construction/issues', requirePermission('construction.material.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const items = await SiteIssue.find({ ...projectFilter(req, projects), ...dateRange(req) }).sort({ date: -1 }).limit(300).lean();
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({ items: items.map((x) => ({ ...x, project: names.get(String(x.projectId)), valueMinor: canCost ? x.valueMinor : undefined, lines: x.lines.map((l) => ({ ...l, unitCostMinor: canCost ? l.unitCostMinor : undefined, valueMinor: canCost ? l.valueMinor : undefined })) })) });
});

/** Material consumed at site: a real stock issue from the site store, charged to the project at average cost. */
constructionRouter.post('/construction/issues', requirePermission('construction.material.create'), async (req, res) => {
  const input = parse(z.object({ projectId: objectId, date: dateStr.optional(), activity: optStr(120), note: optStr(300), lines: z.array(z.object({ productId: objectId, qtyMilli })).min(1, 'Add the materials used').max(100) }), req.body);
  const p = await siteProject(req, input.projectId);
  assertOpen(p);
  const key = idemKey(req);
  if (key) {
    const prior = await SiteIssue.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  const branch = await Branch.findById(p.branchId, { code: 1 }).lean();
  const date = input.date ? day(input.date) : new Date();
  if (+date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Consumption cannot be dated in the future', { fields: { date: 'In the future' } });
  const issue = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'ISS', { scope: branch?.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = new Types.ObjectId();
    const ref = { kind: 'site_issue', id, number };
    const r = await issueStock(ctx, { warehouseId: p.site!.warehouseId as Types.ObjectId, lines: input.lines, ref, reason: `${p.code}${input.activity ? ` — ${input.activity}` : ''}`, debitAccount: PACK_ACCOUNTS.projectMaterials.code, memo: `Material used at ${p.code} site (${number})`, date });
    const [x] = await SiteIssue.create([{ _id: id, number, projectId: p._id, branchId: p.branchId, warehouseId: p.site!.warehouseId, date, activity: input.activity, lines: r.lines, valueMinor: r.valueMinor, note: input.note, idempotencyKey: key, createdBy: ctx.userId }], { session });
    await ProjectCost.create([{ projectId: p._id, kind: 'material', category: input.activity, date, amountMinor: r.valueMinor, description: r.lines.map((l) => `${l.name} ${l.qtyMilli / 1000} ${l.unit ?? ''}`.trim()).join(', ').slice(0, 300), source: ref, createdBy: ctx.userId }], { session });
    return x!;
  });
  await audit(req, { action: 'site.material_issued', entity: 'project', entityId: p._id, summary: `${issue.number}: ${issue.lines.length} item(s) used at ${p.code}` });
  res.status(201).json(issue);
});

/** Voids the project cost rows a reversed document had posted. */
async function voidCosts(ctx: Ctx, sourceId: Types.ObjectId) {
  await ProjectCost.updateMany({ 'source.id': sourceId, status: 'posted' }, { $set: { status: 'void' } }, { session: ctx.session });
}

/** Reverses a site issue: the material goes back into the site store at the cost it left with, the journal is reversed and the project cost dropped. */
constructionRouter.post('/construction/issues/:id/reverse', requirePermission('construction.material.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await SiteIssue.findById(idParam(req, 'id', 'Site issue')).lean();
  if (!x) throw notFound('Site issue');
  const p = await loadProject(req, x.projectId as Types.ObjectId);
  assertOpen(p);
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const done = await SiteIssue.findOneAndUpdate({ _id: x._id, status: LIVE }, { $set: { status: 'reversed', reversal: { at: new Date(), by: actor(ctx), reason } } }, { returnDocument: 'after', session }).lean();
    if (!done) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    await returnIssuedStock(ctx, { warehouseId: x.warehouseId as Types.ObjectId, lines: x.lines, ref: { kind: 'site_issue_reversal', id: x._id, number: x.number }, reason: `Reversal of ${x.number}: ${reason}` });
    await reverseSource(ctx, x._id, `Reversal of site issue ${x.number}: ${reason}`);
    await voidCosts(ctx, x._id);
    return done;
  });
  await audit(req, { action: 'site.material_issue_reversed', entity: 'project', entityId: p._id, summary: `${x.number} reversed (${p.code}): ${reason}` });
  res.json(out);
});

// ---------------------------------------------------------------- contractors: work orders, RA bills, retention, payments

/** Pack settings: TDS on contractor bills (194C). Rates are the organisation's own settings. */
constructionRouter.get('/construction/settings', requirePermission('construction.contract.view'), async (_req, res) => {
  const s = await loadPackSettings();
  res.json({ tds194c: s.tds194c });
});
constructionRouter.patch('/construction/settings', requirePermission('construction.site.manage'), async (req, res) => {
  const s = await savePackSettings(req, ['tds194c']);
  res.json({ tds194c: s.tds194c });
});

const validGstin = (g?: string | null) => Boolean(g && GSTIN_RE.test(g.toUpperCase()));
/** PAN's fourth letter is the holder type: P (individual) or H (HUF) take the lower 194C rate. */
const typeFromGstin = (g?: string | null) => (g && g.length >= 6 ? (['P', 'H'].includes(g.charAt(5).toUpperCase()) ? 'individual_huf' : 'other') : undefined);

constructionRouter.get('/construction/contracts', requirePermission('construction.contract.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter = projectFilter(req, projects);
  const [items, bills] = await Promise.all([Contract.find(filter).sort({ createdAt: -1 }).limit(300).lean(), RaBill.find(filter).sort({ date: -1 }).limit(1000).lean()]);
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({ items: items.map((c) => {
    const mine = bills.filter((b) => String(b.contractId) === String(c._id));
    const claimed = mine.filter((b) => ['submitted', 'approved'].includes(b.status)).reduce((a, b) => a + b.workDoneMinor, 0);
    return { ...c, project: names.get(String(c.projectId)), outstandingMinor: c.payableMinor - c.paidMinor, retentionBalanceMinor: c.retentionHeldMinor - c.retentionReleasedMinor, claimedMinor: claimed, balanceToBillMinor: c.valueMinor - claimed, bills: mine };
  }) });
});

constructionRouter.post('/construction/contracts', requirePermission('construction.contract.create'), async (req, res) => {
  const input = parse(z.object({
    projectId: objectId, supplierId: objectId, scope: z.string().trim().min(3, 'Describe the scope of work').max(300), valueMinor: minor.refine((v) => v > 0, 'Enter the contract value'), taxRate: rate.default(1800),
    retentionRate: z.number().int().min(0).max(2000, 'Retention above 20% is not allowed').default(500), contractorType: z.enum(['individual_huf', 'other', 'none']).optional(),
  }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const s = await Supplier.findOne({ _id: input.supplierId, archivedAt: null }).lean();
  if (!s) throw notFound('Contractor');
  const contractorType = input.contractorType ?? typeFromGstin(s.gstin) ?? 'other';
  const branch = await Branch.findById(p.branchId, { code: 1 }).lean();
  const c = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'WO', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await Contract.create([{ number, projectId: p._id, branchId: p.branchId, supplierId: s._id, supplier: { name: s.name, gstin: s.gstin, stateCode: s.stateCode ?? stateCodeOf(s.gstin) }, scope: input.scope, valueMinor: input.valueMinor, taxRate: input.taxRate, retentionRate: input.retentionRate, contractorType, createdBy: ctx.userId }], { session });
    return x!;
  });
  await audit(req, { action: 'contract.created', entity: 'contract', entityId: c._id, summary: `Work order ${c.number}: ${s.name} — ${input.scope} (${rupees(input.valueMinor)})` });
  res.status(201).json(c);
});

async function loadContract(req: Request, id = idParam(req, 'id', 'Work order')) {
  const c = await Contract.findById(id).lean();
  if (!c) throw notFound('Work order');
  const p = await loadProject(req, c.projectId as Types.ObjectId);
  return { c, p };
}

/** Value of bills that count against the work order: submitted and approved (not rejected or reversed). */
async function claimedOn(contractId: Types.ObjectId, session?: ClientSession) {
  return (await RaBill.aggregate<{ t: number }>([{ $match: { contractId, status: { $in: ['submitted', 'approved'] } } }, { $group: { _id: null, t: { $sum: '$workDoneMinor' } } }]).session(session ?? null))[0]?.t ?? 0;
}

/** Amends a work order's value or scope with a reason; the history is kept. The value cannot go below what has been billed. */
constructionRouter.post('/construction/contracts/:id/revise', requirePermission('construction.contract.approve'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const input = parse(z.object({ valueMinor: minor.refine((v) => v > 0, 'Enter the revised value').optional(), scope: z.string().trim().min(3).max(300).optional(), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  if (c.status !== 'active') throw new AppError('INVALID_STATE', 'A closed work order cannot be revised');
  if (input.valueMinor === undefined && input.scope === undefined) throw new AppError('VALIDATION_FAILED', 'Change the value or the scope', { fields: { valueMinor: 'Nothing to revise' } });
  const value = input.valueMinor ?? c.valueMinor;
  const out = await inTransaction(async (session) => {
    const claimed = await claimedOn(c._id, session);
    if (value < claimed) throw new AppError('VALIDATION_FAILED', `${rupees(claimed)} is already billed on ${c.number}; the value cannot be lower`, { fields: { valueMinor: 'Below the amount billed' }, claimedMinor: claimed });
    const x = await Contract.findOneAndUpdate(
      { _id: c._id, status: 'active', valueMinor: c.valueMinor, scope: c.scope },
      { $set: { valueMinor: value, scope: input.scope ?? c.scope }, $push: { revisions: { at: new Date(), by: who(req), fromValueMinor: c.valueMinor, toValueMinor: value, fromScope: c.scope, toScope: input.scope ?? c.scope, reason: input.reason } } },
      { returnDocument: 'after', session },
    ).lean();
    if (!x) throw new AppError('CONFLICT', 'The work order changed; reload');
    return x;
  });
  await audit(req, { action: 'contract.revised', entity: 'contract', entityId: c._id, summary: `${c.number} (${p.code}) revised ${rupees(c.valueMinor)} → ${rupees(value)}: ${input.reason}` });
  res.json(out);
});

/** Closes a work order: no more RA bills. Payments of what is due and retention release continue. */
constructionRouter.post('/construction/contracts/:id/close', requirePermission('construction.contract.approve'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const { reason } = parse(reasonSchema, req.body);
  if (await RaBill.exists({ contractId: c._id, status: 'submitted' })) throw new AppError('INVALID_STATE', 'Approve or reject the bills waiting on this work order first');
  const out = await Contract.findOneAndUpdate({ _id: c._id, status: 'active' }, { $set: { status: 'closed', closed: { at: new Date(), by: who(req), reason } } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', 'This work order is already closed');
  await audit(req, { action: 'contract.closed', entity: 'contract', entityId: c._id, summary: `${c.number} (${p.code}) closed: ${reason}` });
  res.json(out);
});

/**
 * GST credit and TDS on a bill. Input GST is claimed only when the contractor has a valid GSTIN. TDS u/s
 * 194C is worked out on the work done (GST excluded) at the rate for the contractor type, once the
 * single-bill or yearly limit is crossed; crossing the yearly limit catches up earlier bills of the year.
 */
async function billTaxes(ctx: Ctx, c: { supplierId: unknown; contractorType?: string | null }, bill: { _id?: Types.ObjectId; date: Date; workDoneMinor: number }) {
  const supplier = await Supplier.findById(c.supplierId, { gstin: 1 }, { session: ctx.session }).lean();
  const itc = validGstin(supplier?.gstin);
  const cfg = (await loadPackSettings(ctx.session)).tds194c;
  const none = { itc, gstin: itc ? supplier!.gstin!.toUpperCase() : undefined, tdsRate: 0, tdsBaseMinor: 0, tdsMinor: 0, covered: [] as Types.ObjectId[] };
  if (!cfg.enabled || c.contractorType === 'none') return none;
  const r = c.contractorType === 'individual_huf' ? cfg.individualRate : cfg.otherRate;
  const from = fyStart(bill.date, ctx.settings.fyStartMonth);
  const to = new Date(from.getFullYear() + 1, from.getMonth(), 1);
  const prior = await RaBill.find({ supplierId: c.supplierId as Types.ObjectId, status: 'approved', date: { $gte: from, $lt: to }, ...(bill._id ? { _id: { $ne: bill._id } } : {}) }, { workDoneMinor: 1, tdsMinor: 1, tdsCoveredBy: 1 }, { session: ctx.session }).lean();
  const untaxed = prior.filter((b) => !b.tdsMinor && !b.tdsCoveredBy);
  const t = tdsOn({ amountMinor: bill.workDoneMinor, rate: r, singleThresholdMinor: cfg.singleThresholdMinor, annualThresholdMinor: cfg.annualThresholdMinor, priorTotalMinor: prior.reduce((a, b) => a + b.workDoneMinor, 0), priorUntaxedMinor: untaxed.reduce((a, b) => a + b.workDoneMinor, 0) });
  return { ...none, tdsRate: t.tdsMinor ? r : 0, tdsBaseMinor: t.baseMinor, tdsMinor: t.tdsMinor, covered: t.baseMinor > bill.workDoneMinor ? untaxed.map((b) => b._id) : [] };
}

/** Running-account bill against a work order: work done this period, GST on it, retention held back, TDS deducted. */
constructionRouter.post('/construction/contracts/:id/bills', requirePermission('construction.contract.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  if (c.status !== 'active') throw new AppError('INVALID_STATE', 'This work order is closed');
  const input = parse(z.object({ date: dateStr.optional(), periodFrom: dateStr.optional(), periodTo: dateStr.optional(), description: optStr(300), workDoneMinor: minor.refine((v) => v > 0, 'Enter the value of work done') }), req.body);
  const key = idemKey(req);
  if (key) {
    const prior = await RaBill.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  const claimed = await claimedOn(c._id);
  if (claimed + input.workDoneMinor > c.valueMinor) throw new AppError('VALIDATION_FAILED', `Bills would exceed the work order value (${rupees(c.valueMinor - claimed)} left)`, { fields: { workDoneMinor: 'More than the balance of the work order' } });
  const date = input.date ? day(input.date) : new Date();
  const bill = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const { sellerState } = await branchContext(ctx, String(p.branchId));
    const interState = Boolean(c.supplier?.stateCode && sellerState && c.supplier.stateCode !== sellerState);
    const calc = calculateDocument([{ qtyMilli: 1000, unitPriceMinor: input.workDoneMinor, taxRate: c.taxRate ?? 0, priceIncludesTax: false }], { interState, roundToRupee: false });
    const retention = Math.round((input.workDoneMinor * (c.retentionRate ?? 0)) / 10_000);
    // TDS shown here is an estimate; it is worked out again when the bill is approved (the credit date).
    const tax = await billTaxes(ctx, c, { date, workDoneMinor: input.workDoneMinor });
    const seq = await Contract.findOneAndUpdate({ _id: c._id }, { $inc: { raSeq: 1 } }, { returnDocument: 'after', session }).lean();
    const number = `${c.number}/RA-${seq!.raSeq}`;
    const [b] = await RaBill.create([{
      number, raNo: seq!.raSeq, contractId: c._id, projectId: p._id, supplierId: c.supplierId, date,
      periodFrom: input.periodFrom ? day(input.periodFrom) : undefined, periodTo: input.periodTo ? day(input.periodTo) : undefined, description: input.description,
      workDoneMinor: input.workDoneMinor, interState, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, taxMinor: calc.taxMinor,
      itc: tax.itc, contractorGstin: tax.gstin, tdsSection: tax.tdsMinor ? '194C' : undefined, tdsRate: tax.tdsRate, tdsBaseMinor: tax.tdsBaseMinor, tdsMinor: tax.tdsMinor,
      retentionMinor: retention, netPayableMinor: input.workDoneMinor + calc.taxMinor - retention - tax.tdsMinor, idempotencyKey: key, createdBy: ctx.userId,
    }], { session });
    return b!;
  });
  await audit(req, { action: 'ra_bill.submitted', entity: 'contract', entityId: c._id, summary: `${bill.number} for ${rupees(input.workDoneMinor)} work done` });
  res.status(201).json(bill);
});

/**
 * Approving an RA bill books it: subcontract cost and (for a GST-registered contractor) input GST against
 * the contractor's payable, with retention held separately and TDS u/s 194C credited to TDS payable.
 * For an unregistered contractor GST is part of the cost and no credit is taken.
 */
constructionRouter.post('/construction/ra-bills/:id/approve', requirePermission('construction.contract.approve'), async (req, res) => {
  const b = await RaBill.findById(idParam(req, 'id', 'RA bill')).lean();
  if (!b) throw notFound('RA bill');
  const { c, p } = await loadContract(req, b.contractId as Types.ObjectId);
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const tax = await billTaxes(ctx, c, { _id: b._id, date: b.date ?? new Date(), workDoneMinor: b.workDoneMinor });
    const net = b.workDoneMinor + b.taxMinor - b.retentionMinor - tax.tdsMinor;
    const x = await RaBill.findOneAndUpdate({ _id: b._id, status: 'submitted' }, {
      $set: { status: 'approved', approvedBy: who(req), approvedAt: new Date(), itc: tax.itc, contractorGstin: tax.gstin, tdsSection: tax.tdsMinor ? '194C' : undefined, tdsRate: tax.tdsRate, tdsBaseMinor: tax.tdsBaseMinor, tdsMinor: tax.tdsMinor, netPayableMinor: net },
    }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('INVALID_STATE', 'Only submitted bills can be approved');
    if (tax.covered.length) await RaBill.updateMany({ _id: { $in: tax.covered } }, { $set: { tdsCoveredBy: b._id } }, { session });
    await ensurePackAccounts(ctx);
    const party = { type: 'supplier' as const, id: c.supplierId as Types.ObjectId };
    const ref = { kind: 'ra_bill', id: b._id, number: b.number };
    const cost = b.workDoneMinor + (tax.itc ? 0 : b.taxMinor);
    await postJournal(ctx, {
      date: b.date ?? undefined, memo: `RA bill ${b.number} — ${c.supplier?.name ?? ''} (${p.code})${tax.tdsMinor ? ` · TDS 194C ${rupees(tax.tdsMinor)}` : ''}`, source: ref, postingKey: `ra-bill:${b._id}`, branchId: p.branchId as Types.ObjectId,
      lines: [
        { account: PACK_ACCOUNTS.subcontract.code, debit: cost },
        ...(tax.itc ? [{ account: '1301', debit: b.cgstMinor }, { account: '1302', debit: b.sgstMinor }, { account: '1303', debit: b.igstMinor }] : []),
        { account: '2000', credit: net, party }, { account: PACK_ACCOUNTS.retention.code, credit: b.retentionMinor }, { account: PACK_ACCOUNTS.tds194c.code, credit: tax.tdsMinor },
      ],
    });
    await Contract.updateOne({ _id: c._id }, { $inc: { billedMinor: b.workDoneMinor, retentionHeldMinor: b.retentionMinor, payableMinor: net, tdsMinor: tax.tdsMinor } }, { session });
    await ProjectCost.create([{ projectId: p._id, kind: 'subcontract', category: c.scope, date: b.date ?? new Date(), amountMinor: cost, description: `${c.supplier?.name ?? ''} — ${c.scope}`.slice(0, 300), source: ref, createdBy: ctx.userId }], { session });
    return x;
  });
  await audit(req, { action: 'ra_bill.approved', entity: 'contract', entityId: c._id, summary: `${b.number} approved: net ${rupees(out.netPayableMinor)}, retention ${rupees(b.retentionMinor)}, TDS ${rupees(out.tdsMinor)}${out.itc ? '' : ', GST to cost (no GSTIN)'}` });
  res.json(out);
});

constructionRouter.post('/construction/ra-bills/:id/reject', requirePermission('construction.contract.approve'), async (req, res) => {
  const b = await RaBill.findById(idParam(req, 'id', 'RA bill')).lean();
  if (!b) throw notFound('RA bill');
  await loadContract(req, b.contractId as Types.ObjectId);
  const out = await RaBill.findOneAndUpdate({ _id: b._id, status: 'submitted' }, { $set: { status: 'rejected' } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', 'Only submitted bills can be rejected');
  await audit(req, { action: 'ra_bill.rejected', entity: 'contract', entityId: b.contractId as Types.ObjectId, summary: `${b.number} rejected` });
  res.json(out);
});

/**
 * Reverses an approved bill that has not been paid: its journal is reversed, the work order's billed,
 * payable, retention and TDS figures come down, and the project cost is dropped. Refused once the
 * contractor has been paid (or retention released) out of it.
 */
constructionRouter.post('/construction/ra-bills/:id/reverse', requirePermission('construction.contract.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const b = await RaBill.findById(idParam(req, 'id', 'RA bill')).lean();
  if (!b) throw notFound('RA bill');
  const { c, p } = await loadContract(req, b.contractId as Types.ObjectId);
  if (b.status !== 'approved') throw new AppError('INVALID_STATE', b.status === 'submitted' ? 'Reject a bill that has not been approved' : `This bill is ${b.status}`);
  if (c.payableMinor - c.paidMinor < b.netPayableMinor) throw new AppError('INVALID_STATE', `${c.number} has been paid out of this bill (${rupees(c.payableMinor - c.paidMinor)} unpaid, bill ${rupees(b.netPayableMinor)}). Recover the payment first.`);
  if (c.retentionHeldMinor - c.retentionReleasedMinor < b.retentionMinor) throw new AppError('INVALID_STATE', 'Retention from this bill has already been released');
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const x = await RaBill.findOneAndUpdate({ _id: b._id, status: 'approved' }, { $set: { status: 'reversed', reversal: { at: new Date(), by: actor(ctx), reason } } }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('CONFLICT', 'The bill changed; reload');
    const r = await Contract.updateOne(
      { _id: c._id, $expr: { $and: [{ $gte: [{ $subtract: ['$payableMinor', '$paidMinor'] }, b.netPayableMinor] }, { $gte: [{ $subtract: ['$retentionHeldMinor', '$retentionReleasedMinor'] }, b.retentionMinor] }] } },
      { $inc: { billedMinor: -b.workDoneMinor, retentionHeldMinor: -b.retentionMinor, payableMinor: -b.netPayableMinor, tdsMinor: -(b.tdsMinor ?? 0) } },
      { session },
    );
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The work order was paid just now; reload');
    await RaBill.updateMany({ tdsCoveredBy: b._id }, { $unset: { tdsCoveredBy: 1 } }, { session });
    await reverseSource(ctx, b._id, `Reversal of RA bill ${b.number}: ${reason}`);
    await voidCosts(ctx, b._id);
    return x;
  });
  await audit(req, { action: 'ra_bill.reversed', entity: 'contract', entityId: c._id, summary: `${b.number} (${p.code}) reversed: ${reason}` });
  res.json(out);
});

constructionRouter.post('/construction/contracts/:id/release-retention', requirePermission('construction.payment.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const { amountMinor, note } = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount'), note: optStr(200) }), req.body);
  const key = idemKey(req);
  if (key && c.payments.some((x) => x.idempotencyKey === key)) return void res.json(c);
  const held = c.retentionHeldMinor - c.retentionReleasedMinor;
  if (amountMinor > held) throw new AppError('VALIDATION_FAILED', `Only ${rupees(held)} of retention is held`, { fields: { amountMinor: 'More than retention held' } });
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await Contract.updateOne({ _id: c._id, retentionReleasedMinor: c.retentionReleasedMinor }, { $inc: { retentionReleasedMinor: amountMinor, payableMinor: amountMinor }, $push: { payments: { kind: 'retention_release', date: new Date(), amountMinor, reference: note, idempotencyKey: key } } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    await ensurePackAccounts(ctx);
    const id = new Types.ObjectId();
    await postJournal(ctx, { memo: `Retention released — ${c.number} ${c.supplier?.name ?? ''}${note ? ` (${note})` : ''}`, source: { kind: 'retention_release', id, number: c.number }, postingKey: `retention:${id}`, branchId: p.branchId as Types.ObjectId, lines: [{ account: PACK_ACCOUNTS.retention.code, debit: amountMinor }, { account: '2000', credit: amountMinor, party: { type: 'supplier', id: c.supplierId as Types.ObjectId } }] });
    return Contract.findById(c._id, null, { session }).lean();
  });
  await audit(req, { action: 'contract.retention_released', entity: 'contract', entityId: c._id, summary: `${c.number}: retention ${rupees(amountMinor)} released` });
  res.json(out);
});

/** Pays the contractor what is due. TDS was deducted when bills were approved; the payment advice shows TDS deducted to date. */
constructionRouter.post('/construction/contracts/:id/payments', requirePermission('construction.payment.create'), async (req, res) => {
  const { c } = await loadContract(req);
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount'), method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80) }), req.body);
  const key = idemKey(req);
  if (key && c.payments.some((x) => x.idempotencyKey === key)) return void res.status(201).json(c);
  const due = c.payableMinor - c.paidMinor;
  if (input.amountMinor > due) throw new AppError('VALIDATION_FAILED', `Only ${rupees(due)} is payable on this work order`, { fields: { amountMinor: 'More than the amount payable' } });
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await Contract.updateOne({ _id: c._id, paidMinor: c.paidMinor }, { $inc: { paidMinor: input.amountMinor } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    const tds = c.tdsMinor ?? 0;
    const pay = await paySupplierDirect(ctx, { supplierId: c.supplierId as Types.ObjectId, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: `Work order ${c.number}${tds ? ` (net of TDS u/s 194C ${rupees(tds)} deducted to date)` : ''}` });
    await Contract.updateOne({ _id: c._id }, { $push: { payments: { kind: 'payment', paymentId: pay._id, number: pay.number, date: new Date(), amountMinor: input.amountMinor, method: input.method, reference: input.reference, idempotencyKey: key, tdsToDateMinor: tds } } }, { session });
    return Contract.findById(c._id, null, { session }).lean();
  });
  await audit(req, { action: 'contract.paid', entity: 'contract', entityId: c._id, summary: `${c.number}: paid ${rupees(input.amountMinor)} to ${c.supplier?.name ?? ''}` });
  res.status(201).json(out);
});

// ---------------------------------------------------------------- labour register

constructionRouter.get('/construction/labour', requirePermission('construction.labour.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter = { ...projectFilter(req, projects), ...dateRange(req) };
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [items, byTrade] = await Promise.all([
    LabourSheet.find(filter).sort({ date: -1, createdAt: -1 }).limit(400).lean(),
    LabourSheet.aggregate<{ _id: string; heads: number; amount: number }>([{ $match: { ...filter, status: LIVE } }, { $unwind: '$lines' }, { $group: { _id: '$lines.trade', heads: { $sum: '$lines.headcount' }, amount: { $sum: '$lines.amountMinor' } } }, { $sort: { heads: -1 } }]),
  ]);
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({
    items: items.map((x) => ({ ...x, project: names.get(String(x.projectId)), totalMinor: canCost ? x.totalMinor : undefined })),
    byTrade: byTrade.map((t) => ({ trade: t._id, manDays: t.heads, amountMinor: canCost ? t.amount : undefined })), trades: LABOUR_TRADES, canSeeCosts: canCost,
  });
});

/** A day's labour at site by trade (headcount × daily wage), paid on the day or booked to the labour contractor; charged to the project. */
constructionRouter.post('/construction/labour', requirePermission('construction.labour.create'), async (req, res) => {
  const input = parse(z.object({
    projectId: objectId, date: dateStr, method: z.enum(['cash', 'bank', 'upi', 'payable']).default('cash'), supplierId: objectId.optional(), note: optStr(300),
    lines: z.array(z.object({ trade: z.enum(LABOUR_TRADES), headcount: z.number().int().min(1, 'At least one').max(2000), wageMinor: minor.refine((v) => v > 0, 'Enter the wage') })).min(1, 'Add at least one trade').max(20),
  }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  if (new Set(input.lines.map((l) => l.trade)).size !== input.lines.length) throw new AppError('VALIDATION_FAILED', 'Each trade appears once per sheet');
  if (input.method === 'payable' && !input.supplierId) throw new AppError('VALIDATION_FAILED', 'Choose the labour contractor to book wages to', { fields: { supplierId: 'Required when wages are payable' } });
  const supplier = input.supplierId ? await Supplier.findById(input.supplierId, { name: 1 }).lean() : null;
  if (input.supplierId && !supplier) throw notFound('Labour contractor');
  const date = day(input.date);
  if (+date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Labour cannot be recorded for a future day', { fields: { date: 'In the future' } });
  const key = idemKey(req);
  if (key) {
    const prior = await LabourSheet.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  const lines = input.lines.map((l) => ({ ...l, amountMinor: l.headcount * l.wageMinor }));
  const total = lines.reduce((a, l) => a + l.amountMinor, 0);
  const branch = await Branch.findById(p.branchId, { code: 1 }).lean();
  const sheet = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'LAB', { scope: branch?.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = new Types.ObjectId();
    const ref = { kind: 'labour_sheet', id, number };
    const [x] = await LabourSheet.create([{ _id: id, number, projectId: p._id, branchId: p.branchId, date, lines, totalMinor: total, method: input.method, supplierId: supplier?._id, supplierName: supplier?.name, note: input.note, idempotencyKey: key, createdBy: ctx.userId }], { session });
    await ensurePackAccounts(ctx);
    await postJournal(ctx, {
      date, memo: `Site labour ${number} — ${p.code}${supplier ? ` (${supplier.name})` : ''}`, source: ref, postingKey: `labour:${id}`, branchId: p.branchId as Types.ObjectId,
      lines: [{ account: PACK_ACCOUNTS.projectLabour.code, debit: total }, input.method === 'payable' ? { account: '2000', credit: total, party: { type: 'supplier', id: supplier!._id } } : { account: METHOD_ACCOUNT[input.method]!, credit: total }],
    });
    await ProjectCost.create([{ projectId: p._id, kind: 'labour', category: 'site labour', date, amountMinor: total, description: lines.map((l) => `${l.headcount} ${l.trade.replace('_', ' ')}`).join(', '), source: ref, createdBy: ctx.userId }], { session });
    return x!;
  });
  await audit(req, { action: 'site.labour_recorded', entity: 'project', entityId: p._id, summary: `${sheet.number}: ${lines.reduce((a, l) => a + l.headcount, 0)} workers at ${p.code}` });
  res.status(201).json(sheet);
});

/**
 * Reverses a labour sheet: the wage journal is reversed (cash/bank back, or the contractor's payable
 * reduced) and the project cost dropped. A sheet booked to a contractor is refused once the contractor's
 * balance is below it (it has been paid).
 */
constructionRouter.post('/construction/labour/:id/reverse', requirePermission('construction.labour.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await LabourSheet.findById(idParam(req, 'id', 'Labour sheet')).lean();
  if (!x) throw notFound('Labour sheet');
  const p = await loadProject(req, x.projectId as Types.ObjectId);
  assertOpen(p);
  if (x.method === 'payable' && x.supplierId) {
    const s = await Supplier.findById(x.supplierId, { balanceMinor: 1, name: 1 }).lean();
    if ((s?.balanceMinor ?? 0) < x.totalMinor) throw new AppError('INVALID_STATE', `${s?.name ?? 'The contractor'} has been paid out of these wages; recover the payment first`);
  }
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const done = await LabourSheet.findOneAndUpdate({ _id: x._id, status: LIVE }, { $set: { status: 'reversed', reversal: { at: new Date(), by: actor(ctx), reason } } }, { returnDocument: 'after', session }).lean();
    if (!done) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    await reverseSource(ctx, x._id, `Reversal of labour sheet ${x.number}: ${reason}`);
    await voidCosts(ctx, x._id);
    return done;
  });
  await audit(req, { action: 'site.labour_reversed', entity: 'project', entityId: p._id, summary: `${x.number} reversed (${p.code}): ${reason}` });
  res.json(out);
});

// ---------------------------------------------------------------- daily progress reports

constructionRouter.get('/construction/dpr', requirePermission('construction.dpr.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter = { ...projectFilter(req, projects), ...dateRange(req) };
  const items = await DailyProgress.find(filter).sort({ date: -1 }).limit(120).lean();
  const labour = await LabourSheet.aggregate<{ _id: { p: Types.ObjectId; d: Date }; heads: number }>([{ $match: { projectId: { $in: [...new Set(items.map((i) => String(i.projectId)))].map((x) => new Types.ObjectId(x)) }, date: { $in: items.map((i) => i.date) }, status: LIVE } }, { $unwind: '$lines' }, { $group: { _id: { p: '$projectId', d: '$date' }, heads: { $sum: '$lines.headcount' } } }]);
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({ items: items.map((x) => ({ ...x, project: names.get(String(x.projectId)), manpower: labour.find((l) => String(l._id.p) === String(x.projectId) && +l._id.d === +x.date)?.heads ?? 0 })) });
});

const dprSchema = z.object({
  weather: z.enum(['sunny', 'cloudy', 'light_rain', 'heavy_rain', 'hot']).default('sunny'),
  activities: z.array(z.object({ name: z.string().trim().min(2).max(80), percent: z.number().int().min(0).max(100), note: optStr(200) })).min(1, 'Report at least one activity').max(40),
  notes: optStr(1000), hindrances: optStr(500),
});

constructionRouter.post('/construction/dpr', requirePermission('construction.dpr.create'), async (req, res) => {
  const input = parse(dprSchema.extend({ projectId: objectId, date: dateStr }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const date = day(input.date);
  if (+date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'A progress report cannot be for a future day', { fields: { date: 'In the future' } });
  try {
    const [d] = await DailyProgress.create([{ projectId: p._id, date, weather: input.weather, activities: input.activities, notes: input.notes, hindrances: input.hindrances, by: who(req) }]);
    res.status(201).json(d);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `A progress report for ${input.date} already exists; edit it instead`, { fields: { date: 'Already reported' } });
    throw e;
  }
});

constructionRouter.patch('/construction/dpr/:id', requirePermission('construction.dpr.create'), async (req, res) => {
  const d = await DailyProgress.findById(idParam(req, 'id', 'Progress report')).lean();
  if (!d) throw notFound('Progress report');
  const p = await loadProject(req, d.projectId as Types.ObjectId);
  assertOpen(p);
  if (Date.now() - +d.date > 3 * 86_400_000) throw new AppError('INVALID_STATE', 'Reports older than three days are locked');
  const input = parse(dprSchema, req.body);
  const out = await DailyProgress.findOneAndUpdate({ _id: d._id }, { $set: { ...input, by: who(req) } }, { returnDocument: 'after' }).lean();
  res.json(out);
});
