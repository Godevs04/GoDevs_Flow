import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { calculateDocument, stateCodeOf } from '@godevsflow/shared/billing';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, dateRange, oid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Subscription, Warehouse } from '../../models';
import { Product, PurchaseOrder, StockBalance, Supplier } from '../../models/business';
import { Contract, DailyProgress, LABOUR_TRADES, LabourSheet, MaterialRequest, Project, ProjectCost, RaBill, SiteIssue } from '../../models/projects';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { dispatchTransfer } from '../inventory/operations.service';
import { branchContext } from '../sales/sales.service';
import { ensurePackAccounts, issueStock, PACK_ACCOUNTS, paySupplierDirect } from '../projects/costing';
import { assertOpen, loadProject, projectActuals } from '../projects/projects.routes';

export const constructionRouter = Router();
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;
const day = (s: string) => new Date(`${s}T12:00:00`);
const who = (req: Request) => ({ kind: 'user' as const, id: req.auth!.userId, name: req.auth!.userName });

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
      { $match: { projectId: { $in: ids }, date: { $gte: new Date(Date.now() - 7 * 86_400_000) } } }, { $unwind: '$lines' },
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

constructionRouter.get('/construction/material-requests', requirePermission('construction.material.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter: Record<string, unknown> = { ...projectFilter(req, projects) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const items = await MaterialRequest.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({ items: items.map((m) => ({ ...m, project: names.get(String(m.projectId)) })) });
});

constructionRouter.post('/construction/material-requests', requirePermission('construction.material.create'), async (req, res) => {
  const input = parse(z.object({ projectId: objectId, requiredBy: dateStr.optional(), note: optStr(300), lines: z.array(mrLine).min(1, 'Add the materials needed').max(100) }), req.body);
  const p = await siteProject(req, input.projectId);
  assertOpen(p);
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

/**
 * Fulfils an approved request through the existing flows: a purchase order delivered to the site store,
 * or a two-step stock transfer from the central store to the site.
 */
constructionRouter.post('/construction/material-requests/:id/fulfil', requirePermission('construction.material.approve'), async (req, res) => {
  const { mr, p } = await loadRequest(req);
  if (!['approved', 'ordered'].includes(mr.status)) throw new AppError('INVALID_STATE', 'Approve the request before ordering or transferring material');
  const input = parse(z.discriminatedUnion('via', [
    z.object({ via: z.literal('purchase_order'), supplierId: objectId, expectedDate: dateStr.optional(), lines: z.array(z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor, taxRate: rate.optional() })).min(1).max(100) }),
    z.object({ via: z.literal('transfer'), fromWarehouseId: objectId, lines: z.array(z.object({ productId: objectId, qtyMilli })).min(1).max(100) }),
  ]), req.body);
  const allowed = new Set(mr.lines.map((l) => String(l.productId)));
  for (const l of input.lines) if (!allowed.has(l.productId)) throw new AppError('VALIDATION_FAILED', 'Only items on the request can be supplied against it');
  const ctx0 = await ctxFrom(req);
  const result = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    if (input.via === 'purchase_order') {
      if (!ctx0.can('purchasing.order.create')) throw new AppError('FORBIDDEN', 'You cannot raise purchase orders', { permission: 'purchasing.order.create' });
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
        branchId: p.branchId, warehouseId: p.site!.warehouseId, interState, expectedDate: input.expectedDate ? day(input.expectedDate) : undefined, note: `${mr.number} · ${p.code} site`,
        lines: input.lines.map((l, i) => {
          const x = products.get(l.productId)!;
          return { productId: x._id, name: x.name, sku: x.sku, hsn: x.hsn, unit: x.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, priceIncludesTax: false, ...calc.lines[i] };
        }),
        subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
        status: approve ? 'approved' : 'pending_approval', approvedBy: approve ? ctx.userId : undefined, approvedAt: approve ? new Date() : undefined, createdBy: ctx.userId,
      }], { session });
      return { kind: 'purchase_order' as const, id: po!._id, number: po!.number, doc: po! };
    }
    if (!ctx0.can('inventory.transfer.create')) throw new AppError('FORBIDDEN', 'You cannot transfer stock', { permission: 'inventory.transfer.create' });
    const from = await Warehouse.findOne({ _id: input.fromWarehouseId, ...branchScope(req) }, null, { session }).lean();
    if (!from) throw notFound('Source location');
    const t = await dispatchTransfer(ctx, { fromWarehouseId: input.fromWarehouseId, toWarehouseId: String(p.site!.warehouseId), note: `${mr.number} · ${p.code} site`, lines: input.lines });
    return { kind: 'transfer' as const, id: t._id, number: t.number, doc: t };
  });
  const out = await MaterialRequest.findOneAndUpdate({ _id: mr._id }, { $set: { status: 'ordered' }, $push: { fulfilments: { kind: result.kind, id: result.id, number: result.number, at: new Date() } } }, { returnDocument: 'after' }).lean();
  await audit(req, { action: 'material_request.fulfilled', entity: 'materialRequest', entityId: mr._id, summary: `${mr.number}: ${result.kind === 'transfer' ? 'transfer' : 'purchase order'} ${result.number}` });
  res.status(201).json({ request: out, document: result.doc });
});

constructionRouter.post('/construction/material-requests/:id/close', requirePermission('construction.material.approve'), async (req, res) => {
  const { mr } = await loadRequest(req);
  const out = await MaterialRequest.findOneAndUpdate({ _id: mr._id, status: { $in: ['approved', 'ordered', 'submitted'] } }, { $set: { status: mr.status === 'submitted' ? 'cancelled' : 'closed' } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', 'This request is already closed');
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

// ---------------------------------------------------------------- contractors: work orders, RA bills, retention, payments

constructionRouter.get('/construction/contracts', requirePermission('construction.contract.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter = projectFilter(req, projects);
  const [items, bills] = await Promise.all([Contract.find(filter).sort({ createdAt: -1 }).limit(300).lean(), RaBill.find(filter).sort({ date: -1 }).limit(1000).lean()]);
  const names = new Map(projects.map((p) => [String(p._id), { code: p.code, name: p.name }]));
  res.json({ items: items.map((c) => ({ ...c, project: names.get(String(c.projectId)), outstandingMinor: c.payableMinor - c.paidMinor, retentionBalanceMinor: c.retentionHeldMinor - c.retentionReleasedMinor, bills: bills.filter((b) => String(b.contractId) === String(c._id)) })) });
});

constructionRouter.post('/construction/contracts', requirePermission('construction.contract.create'), async (req, res) => {
  const input = parse(z.object({ projectId: objectId, supplierId: objectId, scope: z.string().trim().min(3, 'Describe the scope of work').max(300), valueMinor: minor.refine((v) => v > 0, 'Enter the contract value'), taxRate: rate.default(1800), retentionRate: z.number().int().min(0).max(2000, 'Retention above 20% is not allowed').default(500) }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const s = await Supplier.findOne({ _id: input.supplierId, archivedAt: null }).lean();
  if (!s) throw notFound('Contractor');
  const branch = await Branch.findById(p.branchId, { code: 1 }).lean();
  const c = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'WO', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await Contract.create([{ number, projectId: p._id, branchId: p.branchId, supplierId: s._id, supplier: { name: s.name, gstin: s.gstin, stateCode: s.stateCode ?? stateCodeOf(s.gstin) }, scope: input.scope, valueMinor: input.valueMinor, taxRate: input.taxRate, retentionRate: input.retentionRate, createdBy: ctx.userId }], { session });
    return x!;
  });
  await audit(req, { action: 'contract.created', entity: 'contract', entityId: c._id, summary: `Work order ${c.number}: ${s.name} — ${input.scope} (₹${(input.valueMinor / 100).toFixed(2)})` });
  res.status(201).json(c);
});

async function loadContract(req: Request, id = idParam(req, 'id', 'Work order')) {
  const c = await Contract.findById(id).lean();
  if (!c) throw notFound('Work order');
  const p = await loadProject(req, c.projectId as Types.ObjectId);
  return { c, p };
}

/** Running-account bill against a work order: work done this period, GST on it, retention held back. */
constructionRouter.post('/construction/contracts/:id/bills', requirePermission('construction.contract.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  if (c.status !== 'active') throw new AppError('INVALID_STATE', 'This work order is closed');
  const input = parse(z.object({ date: dateStr.optional(), periodFrom: dateStr.optional(), periodTo: dateStr.optional(), description: optStr(300), workDoneMinor: minor.refine((v) => v > 0, 'Enter the value of work done') }), req.body);
  const key = idemKey(req);
  if (key) {
    const prior = await RaBill.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  const claimed = (await RaBill.aggregate<{ t: number }>([{ $match: { contractId: c._id, status: { $ne: 'rejected' } } }, { $group: { _id: null, t: { $sum: '$workDoneMinor' } } }]))[0]?.t ?? 0;
  if (claimed + input.workDoneMinor > c.valueMinor) throw new AppError('VALIDATION_FAILED', `Bills would exceed the work order value (₹${((c.valueMinor - claimed) / 100).toFixed(2)} left)`, { fields: { workDoneMinor: 'More than the balance of the work order' } });
  const bill = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const { sellerState } = await branchContext(ctx, String(p.branchId));
    const interState = Boolean(c.supplier?.stateCode && sellerState && c.supplier.stateCode !== sellerState);
    const calc = calculateDocument([{ qtyMilli: 1000, unitPriceMinor: input.workDoneMinor, taxRate: c.taxRate ?? 0, priceIncludesTax: false }], { interState, roundToRupee: false });
    const retention = Math.round((input.workDoneMinor * (c.retentionRate ?? 0)) / 10_000);
    const seq = await Contract.findOneAndUpdate({ _id: c._id }, { $inc: { raSeq: 1 } }, { returnDocument: 'after', session }).lean();
    const number = `${c.number}/RA-${seq!.raSeq}`;
    const [b] = await RaBill.create([{
      number, raNo: seq!.raSeq, contractId: c._id, projectId: p._id, supplierId: c.supplierId, date: input.date ? day(input.date) : new Date(),
      periodFrom: input.periodFrom ? day(input.periodFrom) : undefined, periodTo: input.periodTo ? day(input.periodTo) : undefined, description: input.description,
      workDoneMinor: input.workDoneMinor, interState, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, taxMinor: calc.taxMinor,
      retentionMinor: retention, netPayableMinor: input.workDoneMinor + calc.taxMinor - retention, idempotencyKey: key, createdBy: ctx.userId,
    }], { session });
    return b!;
  });
  await audit(req, { action: 'ra_bill.submitted', entity: 'contract', entityId: c._id, summary: `${bill.number} for ₹${(input.workDoneMinor / 100).toFixed(2)} work done` });
  res.status(201).json(bill);
});

/** Approving an RA bill books it: subcontract cost and input GST against the contractor's payable, with retention held separately. */
constructionRouter.post('/construction/ra-bills/:id/approve', requirePermission('construction.contract.approve'), async (req, res) => {
  const b = await RaBill.findById(idParam(req, 'id', 'RA bill')).lean();
  if (!b) throw notFound('RA bill');
  const { c, p } = await loadContract(req, b.contractId as Types.ObjectId);
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const x = await RaBill.findOneAndUpdate({ _id: b._id, status: 'submitted' }, { $set: { status: 'approved', approvedBy: who(req), approvedAt: new Date() } }, { returnDocument: 'after', session }).lean();
    if (!x) throw new AppError('INVALID_STATE', 'Only submitted bills can be approved');
    await ensurePackAccounts(ctx);
    const party = { type: 'supplier' as const, id: c.supplierId as Types.ObjectId };
    const ref = { kind: 'ra_bill', id: b._id, number: b.number };
    await postJournal(ctx, {
      date: b.date ?? undefined, memo: `RA bill ${b.number} — ${c.supplier?.name ?? ''} (${p.code})`, source: ref, postingKey: `ra-bill:${b._id}`, branchId: p.branchId as Types.ObjectId,
      lines: [
        { account: PACK_ACCOUNTS.subcontract.code, debit: b.workDoneMinor }, { account: '1301', debit: b.cgstMinor }, { account: '1302', debit: b.sgstMinor }, { account: '1303', debit: b.igstMinor },
        { account: '2000', credit: b.netPayableMinor, party }, { account: PACK_ACCOUNTS.retention.code, credit: b.retentionMinor },
      ],
    });
    await Contract.updateOne({ _id: c._id }, { $inc: { billedMinor: b.workDoneMinor, retentionHeldMinor: b.retentionMinor, payableMinor: b.netPayableMinor } }, { session });
    await ProjectCost.create([{ projectId: p._id, kind: 'subcontract', category: c.scope, date: b.date ?? new Date(), amountMinor: b.workDoneMinor, description: `${c.supplier?.name ?? ''} — ${c.scope}`.slice(0, 300), source: ref, createdBy: ctx.userId }], { session });
    return x;
  });
  await audit(req, { action: 'ra_bill.approved', entity: 'contract', entityId: c._id, summary: `${b.number} approved: net ₹${(b.netPayableMinor / 100).toFixed(2)}, retention ₹${(b.retentionMinor / 100).toFixed(2)}` });
  res.json(out);
});

constructionRouter.post('/construction/ra-bills/:id/reject', requirePermission('construction.contract.approve'), async (req, res) => {
  const b = await RaBill.findById(idParam(req, 'id', 'RA bill')).lean();
  if (!b) throw notFound('RA bill');
  await loadContract(req, b.contractId as Types.ObjectId);
  const out = await RaBill.findOneAndUpdate({ _id: b._id, status: 'submitted' }, { $set: { status: 'rejected' } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('INVALID_STATE', 'Only submitted bills can be rejected');
  res.json(out);
});

constructionRouter.post('/construction/contracts/:id/release-retention', requirePermission('construction.payment.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const { amountMinor, note } = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount'), note: optStr(200) }), req.body);
  const key = idemKey(req);
  if (key && c.payments.some((x) => x.idempotencyKey === key)) return void res.json(c);
  const held = c.retentionHeldMinor - c.retentionReleasedMinor;
  if (amountMinor > held) throw new AppError('VALIDATION_FAILED', `Only ₹${(held / 100).toFixed(2)} of retention is held`, { fields: { amountMinor: 'More than retention held' } });
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await Contract.updateOne({ _id: c._id, retentionReleasedMinor: c.retentionReleasedMinor }, { $inc: { retentionReleasedMinor: amountMinor, payableMinor: amountMinor }, $push: { payments: { kind: 'retention_release', date: new Date(), amountMinor, reference: note, idempotencyKey: key } } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    await ensurePackAccounts(ctx);
    const id = new Types.ObjectId();
    await postJournal(ctx, { memo: `Retention released — ${c.number} ${c.supplier?.name ?? ''}${note ? ` (${note})` : ''}`, source: { kind: 'retention_release', id, number: c.number }, postingKey: `retention:${id}`, branchId: p.branchId as Types.ObjectId, lines: [{ account: PACK_ACCOUNTS.retention.code, debit: amountMinor }, { account: '2000', credit: amountMinor, party: { type: 'supplier', id: c.supplierId as Types.ObjectId } }] });
    return Contract.findById(c._id, null, { session }).lean();
  });
  await audit(req, { action: 'contract.retention_released', entity: 'contract', entityId: c._id, summary: `${c.number}: retention ₹${(amountMinor / 100).toFixed(2)} released` });
  res.json(out);
});

constructionRouter.post('/construction/contracts/:id/payments', requirePermission('construction.payment.create'), async (req, res) => {
  const { c } = await loadContract(req);
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount'), method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80) }), req.body);
  const key = idemKey(req);
  if (key && c.payments.some((x) => x.idempotencyKey === key)) return void res.status(201).json(c);
  const due = c.payableMinor - c.paidMinor;
  if (input.amountMinor > due) throw new AppError('VALIDATION_FAILED', `Only ₹${(due / 100).toFixed(2)} is payable on this work order`, { fields: { amountMinor: 'More than the amount payable' } });
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const r = await Contract.updateOne({ _id: c._id, paidMinor: c.paidMinor }, { $inc: { paidMinor: input.amountMinor } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    const pay = await paySupplierDirect(ctx, { supplierId: c.supplierId as Types.ObjectId, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: `Work order ${c.number}` });
    await Contract.updateOne({ _id: c._id }, { $push: { payments: { kind: 'payment', paymentId: pay._id, number: pay.number, date: new Date(), amountMinor: input.amountMinor, method: input.method, reference: input.reference, idempotencyKey: key } } }, { session });
    return Contract.findById(c._id, null, { session }).lean();
  });
  await audit(req, { action: 'contract.paid', entity: 'contract', entityId: c._id, summary: `${c.number}: paid ₹${(input.amountMinor / 100).toFixed(2)} to ${c.supplier?.name ?? ''}` });
  res.status(201).json(out);
});

// ---------------------------------------------------------------- labour register

constructionRouter.get('/construction/labour', requirePermission('construction.labour.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter = { ...projectFilter(req, projects), ...dateRange(req) };
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [items, byTrade] = await Promise.all([
    LabourSheet.find(filter).sort({ date: -1, createdAt: -1 }).limit(400).lean(),
    LabourSheet.aggregate<{ _id: string; heads: number; amount: number }>([{ $match: filter }, { $unwind: '$lines' }, { $group: { _id: '$lines.trade', heads: { $sum: '$lines.headcount' }, amount: { $sum: '$lines.amountMinor' } } }, { $sort: { heads: -1 } }]),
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

// ---------------------------------------------------------------- daily progress reports

constructionRouter.get('/construction/dpr', requirePermission('construction.dpr.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const filter = { ...projectFilter(req, projects), ...dateRange(req) };
  const items = await DailyProgress.find(filter).sort({ date: -1 }).limit(120).lean();
  const labour = await LabourSheet.aggregate<{ _id: { p: Types.ObjectId; d: Date }; heads: number }>([{ $match: { projectId: { $in: [...new Set(items.map((i) => String(i.projectId)))].map((x) => new Types.ObjectId(x)) }, date: { $in: items.map((i) => i.date) } } }, { $unwind: '$lines' }, { $group: { _id: { p: '$projectId', d: '$date' }, heads: { $sum: '$lines.headcount' } } }]);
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
