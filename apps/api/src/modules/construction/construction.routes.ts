import { Router, type Request } from 'express';
import { z } from 'zod';
import { calculateDocument, stateCodeOf, gstRule } from '@godevsflow/shared/billing';
import { GSTIN_RE } from '@godevsflow/shared/schemas';
import { costOf } from '../inventory/costing';
import { db, Prisma, rawExecute, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { separatesInputGst } from '../../lib/gst';
import { newId } from '../../lib/ids';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, dateRange, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { requireTenant } from '../../lib/tenant-context';
import { dateStr, minor, uuid, optStr, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { assertRoomFor } from '../core/limits';
import { cancelCredit, startCredit } from '../accounting/gst-credit.service';
import { METHOD_ACCOUNT, postJournal, reverseSource } from '../accounting/ledger.service';
import { dispatchTransfer } from '../inventory/operations.service';
import { drawerChoice } from '../sales/cash-drawer';
import { actor, ensurePackAccounts, issueStock, PACK_ACCOUNTS, paySupplierDirect, returnIssuedStock } from '../projects/costing';
import { fyStart, loadPackSettings, savePackSettings, tdsOn } from '../projects/pack-settings';
import { assertOpen, loadProject, projectActuals, type ProjectRow } from '../projects/projects.routes';
import { projectOut, reversalColumns, sourceColumns } from '../projects/views';
import { CONTRACT_INCLUDE, contractOut, DPR_INCLUDE, dprOut, findContract, findLabourSheet, findMr, findSiteIssue, labourSheetOut, LINES, MR_INCLUDE, mrOut, raBillOut, siteIssueOut, type MrRow } from './views';

export const constructionRouter = Router();
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;
const day = (s: string) => new Date(`${s}T12:00:00`);
const byColumns = (req: Request) => ({ byId: req.auth!.userId, byName: req.auth!.userName });
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });

export const LABOUR_TRADES = ['mason', 'helper', 'carpenter', 'bar_bender', 'electrician', 'plumber', 'painter', 'welder', 'operator', 'other'] as const;

/** A construction project with a site (stock location), or a clear error. */
async function siteProject(req: Request, id: string) {
  const p = await loadProject(req, id);
  if (!p.siteWarehouseId) throw new AppError('INVALID_STATE', `Set up the site for ${p.code} first`, { fields: { projectId: 'No site yet' } });
  return p as ProjectRow & { siteWarehouseId: string };
}

/** Projects the caller can see, for scoping list endpoints. */
async function visibleProjects(req: Request) {
  return db().project.findMany({ where: branchScope(req), select: { id: true, code: true, name: true } });
}
function projectFilter(req: Request, projects: { id: string }[]) {
  const ids = projects.map((p) => p.id);
  const want = uid(req.query.projectId);
  return { projectId: want ? (ids.includes(want) ? want : { in: [] as string[] }) : { in: ids } };
}
const namesOf = (projects: { id: string; code: string; name: string }[]) => new Map(projects.map((p) => [p.id, { code: p.code, name: p.name }]));

const branchCode = async (branchId: string) => (await db().branch.findUnique({ where: { id: branchId }, select: { code: true } }))?.code;

/** The GST state of the selling (here: buying) branch, from its GSTIN or address, else the organisation's. */
async function branchState(branchId: string) {
  const branch = await db().branch.findUnique({ where: { id: branchId }, select: { gstin: true, address: true } });
  const fromBranch = stateCodeOf(branch?.gstin) ?? stateCodeOf((branch?.address as { state?: string } | null)?.state);
  if (fromBranch) return fromBranch;
  const org = await db().organization.findUnique({ where: { id: requireTenant().organizationId }, select: { gstin: true, address: true } });
  return stateCodeOf(org?.gstin) ?? stateCodeOf((org?.address as { state?: string } | null)?.state);
}

/** Serialises writers on one row (work order, material request) for the rest of the transaction. */
async function lockRow(table: 'contracts' | 'material_requests', id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM ${Prisma.raw(table)} WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
}

// ---------------------------------------------------------------- dashboard and sites

constructionRouter.get('/construction/dashboard', requirePermission('construction.site.view'), async (req, res) => {
  const projects = await db().project.findMany({ where: { ...branchScope(req), kind: 'construction' }, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 200 });
  const ids = projects.map((p) => p.id);
  const sites = projects.map((p) => p.siteWarehouseId).filter((x): x is string => Boolean(x));
  const ctx = await ctxFrom(req);
  const [actuals, dprs, stock, labour, pendingMr, pendingRa] = await Promise.all([
    projectActuals(ids),
    db().dailyProgress.findMany({ where: { projectId: { in: ids } }, include: DPR_INCLUDE, orderBy: { date: 'desc' } }),
    db().stockBalance.findMany({ where: { warehouseId: { in: sites }, qtyMilli: { gt: 0 } }, select: { warehouseId: true, qtyMilli: true, product: { select: { avgCostMinor: true, avgCostMilli: true } } } }),
    db().labourSheet.findMany({ where: { projectId: { in: ids }, status: 'posted', date: { gte: new Date(Date.now() - 7 * 86_400_000) } }, select: { projectId: true, lines: { select: { headcount: true, amountMinor: true } } } }),
    db().materialRequest.groupBy({ by: ['projectId'], where: { projectId: { in: ids }, status: 'submitted' }, _count: { _all: true } }),
    db().raBill.groupBy({ by: ['projectId'], where: { projectId: { in: ids }, status: 'submitted' }, _count: { _all: true } }),
  ]);
  const canCost = ctx.can('projects.cost.view');
  const stockBy = new Map<string, { v: number; n: number }>();
  for (const s of stock) {
    const x = stockBy.get(s.warehouseId) ?? { v: 0, n: 0 };
    x.v += s.product ? costOf(s.product, s.qtyMilli) : 0;
    x.n += 1;
    stockBy.set(s.warehouseId, x);
  }
  const labourBy = new Map<string, { heads: number; amount: number }>();
  for (const sh of labour) {
    const x = labourBy.get(sh.projectId) ?? { heads: 0, amount: 0 };
    for (const l of sh.lines) { x.heads += l.headcount; x.amount += l.amountMinor; }
    labourBy.set(sh.projectId, x);
  }
  res.json({
    canSeeCosts: canCost,
    items: projects.map((raw) => {
      const p = projectOut(raw);
      const mine = dprs.filter((d) => d.projectId === raw.id);
      const latest = mine[0];
      // Overall progress: latest reported % for each activity across all DPRs, averaged.
      const pct = new Map<string, number>();
      for (const d of [...mine].reverse()) for (const a of d.activities) if (a.name) pct.set(a.name, a.percent ?? 0);
      const progress = pct.size ? Math.round([...pct.values()].reduce((a, b) => a + b, 0) / pct.size) : null;
      const s = raw.siteWarehouseId ? stockBy.get(raw.siteWarehouseId) : undefined;
      const l = labourBy.get(raw.id);
      return {
        id: raw.id, code: raw.code, name: raw.name, status: raw.status, customer: p.customer, site: p.site, startDate: raw.startDate, endDate: raw.endDate,
        progress, activities: [...pct.entries()].map(([name, percent]) => ({ name, percent })),
        lastReport: latest ? { date: latest.date, weather: latest.weather, notes: latest.notes, hindrances: latest.hindrances } : null,
        siteStock: { items: s?.n ?? 0, valueMinor: canCost ? s?.v ?? 0 : undefined },
        labour7d: { manDays: l?.heads ?? 0, amountMinor: canCost ? l?.amount ?? 0 : undefined },
        pendingRequests: pendingMr.find((x) => x.projectId === raw.id)?._count._all ?? 0, pendingBills: pendingRa.find((x) => x.projectId === raw.id)?._count._all ?? 0,
        money: canCost ? { budgetMinor: raw.budgetMinor, budget: p.budget, contractValueMinor: raw.contractValueMinor, ...actuals.get(raw.id)! } : null,
      };
    }),
  });
});

/** Creates the project's site as a stock location (warehouse) in the project's branch, so site stock lives in the real stock ledger. */
constructionRouter.post('/construction/projects/:id/site', requirePermission('construction.site.manage'), async (req, res) => {
  const p = await loadProject(req, idParam(req, 'id', 'Project'));
  assertOpen(p);
  if (p.siteWarehouseId) throw new AppError('INVALID_STATE', `${p.code} already has a site (${p.siteName})`);
  const input = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Letters, digits and dashes').optional(), address: optStr(200), city: optStr(60) }), req.body);
  const name = input.name ?? `Site — ${p.name}`.slice(0, 80);
  const code = input.code ?? `SITE-${p.code}`.slice(0, 20);
  const taken = () => new AppError('CONFLICT', `Location code ${code} is already used`, { fields: { code: 'Already used' } });
  if (await db().warehouse.findFirst({ where: { code }, select: { id: true } })) throw taken();
  const out = await inTransaction(async () => {
    await assertRoomFor('warehouses', req.auth!.userId);
    const w = await db().warehouse.create({ data: { name, code, branchId: p.branchId, type: 'warehouse' } });
    const r = await db().project.updateMany({ where: { id: p.id, siteWarehouseId: null }, data: { kind: 'construction', siteWarehouseId: w.id, siteName: name, siteAddress: input.address ?? null, siteCity: input.city ?? null } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The project changed; reload');
    return (await db().project.findUnique({ where: { id: p.id } }))!;
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw taken();
    throw e;
  });
  await audit(req, { action: 'site.created', entity: 'project', entityId: p.id, branchId: p.branchId, summary: `${p.code}: site store ${name} (${code}) created` });
  res.status(201).json(projectOut(out));
});

constructionRouter.get('/construction/projects/:id/site-stock', requirePermission('construction.material.view'), async (req, res) => {
  const p = await siteProject(req, idParam(req, 'id', 'Project'));
  const bal = await db().stockBalance.findMany({ where: { warehouseId: p.siteWarehouseId, qtyMilli: { not: 0 } }, select: { productId: true, qtyMilli: true } });
  const products = new Map((await db().product.findMany({ where: { id: { in: bal.map((b) => b.productId) } }, select: { id: true, name: true, sku: true, unit: true, avgCostMinor: true, avgCostMilli: true } })).map((x) => [x.id, x]));
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const items = bal.map((b) => {
    const x = products.get(b.productId);
    return { productId: b.productId, name: x?.name, sku: x?.sku, unit: x?.unit, qtyMilli: b.qtyMilli, valueMinor: canCost ? (x ? costOf(x, b.qtyMilli) : 0) : undefined };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  res.json({ warehouseId: p.siteWarehouseId, items });
});

// ---------------------------------------------------------------- material requests

const mrLine = z.object({ productId: uuid, qtyMilli, note: optStr(120) });

/**
 * Per line of a request: quantity requested, ordered or transferred against it, and received at site.
 * Read from the purchase orders and transfers themselves, so a cancelled order frees its quantity
 * (less anything already received) and receipts show up as soon as they are posted.
 */
async function requestProgress(mrs: MrRow[]) {
  const poIds = mrs.flatMap((m) => m.fulfilments.map((f) => f.purchaseOrderId).filter((x): x is string => Boolean(x)));
  const trIds = mrs.flatMap((m) => m.fulfilments.map((f) => f.transferId).filter((x): x is string => Boolean(x)));
  const [pos, trs] = await Promise.all([
    db().purchaseOrder.findMany({ where: { id: { in: poIds } }, select: { id: true, status: true, lines: { select: { productId: true, receivedQtyMilli: true } } } }),
    db().stockTransfer.findMany({ where: { id: { in: trIds } }, select: { id: true, status: true } }),
  ]);
  const po = new Map(pos.map((x) => [x.id, x]));
  const tr = new Map(trs.map((x) => [x.id, x]));
  return mrs.map((m) => {
    // Quantities per product, then spread over the request's lines in order.
    const ordered = new Map<string, number>();
    const received = new Map<string, number>();
    const add = (map: Map<string, number>, k: string, q: number) => map.set(k, (map.get(k) ?? 0) + q);
    for (const f of m.fulfilments) {
      for (const l of f.lines) {
        const k = l.productId;
        const q = l.qtyMilli;
        if (f.kind === 'purchase_order') {
          const doc = f.purchaseOrderId ? po.get(f.purchaseOrderId) : undefined;
          const got = Math.min(q, doc?.lines.filter((x) => x.productId === k).reduce((a, x) => a + x.receivedQtyMilli, 0) ?? 0);
          add(ordered, k, doc?.status === 'cancelled' ? got : q);
          add(received, k, got);
        } else {
          const doc = f.transferId ? tr.get(f.transferId) : undefined;
          add(ordered, k, doc?.status === 'cancelled' ? 0 : q);
          if (doc?.status === 'received') add(received, k, q);
        }
      }
    }
    return m.lines.map((l) => {
      const k = l.productId;
      const want = l.qtyMilli;
      const o = Math.min(want, ordered.get(k) ?? 0);
      const r = Math.min(want, received.get(k) ?? 0);
      ordered.set(k, (ordered.get(k) ?? 0) - o);
      received.set(k, (received.get(k) ?? 0) - r);
      return { orderedMilli: o, receivedMilli: r, outstandingMilli: want - o };
    });
  });
}

/** A request in the API shape, each line with its ordered / received / outstanding quantities. */
async function mrWithProgress(mrs: MrRow[]) {
  const progress = await requestProgress(mrs);
  return mrs.map((m, i) => {
    const out = mrOut(m);
    return { ...out, lines: out.lines.map((l, j) => ({ ...l, ...progress[i]![j]! })) };
  });
}

const loadMr = findMr;

constructionRouter.get('/construction/material-requests', requirePermission('construction.material.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const where: Prisma.MaterialRequestWhereInput = { ...projectFilter(req, projects) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',') as Prisma.EnumMaterialRequestStatusFilter['in'] & string[] };
  const items = await db().materialRequest.findMany({ where, include: MR_INCLUDE, orderBy: { createdAt: 'desc' }, take: 300 });
  const names = namesOf(projects);
  const out = await mrWithProgress(items);
  res.json({ items: out.map((m) => ({ ...m, project: names.get(m.projectId) })) });
});

constructionRouter.post('/construction/material-requests', requirePermission('construction.material.create'), async (req, res) => {
  const input = parse(z.object({ projectId: uuid, requiredBy: dateStr.optional(), note: optStr(300), lines: z.array(mrLine).min(1, 'Add the materials needed').max(100) }), req.body);
  const p = await siteProject(req, input.projectId);
  assertOpen(p);
  if (new Set(input.lines.map((l) => l.productId)).size !== input.lines.length) throw new AppError('VALIDATION_FAILED', 'Each material appears once per request; add the quantities together', { fields: { lines: 'Repeated item' } });
  const products = new Map((await db().product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } })).map((x) => [x.id, x]));
  const lines = input.lines.map((l, i) => {
    const x = products.get(l.productId);
    if (!x || x.kind === 'service' || x.trackInventory === false) throw new AppError('VALIDATION_FAILED', `Line ${i + 1} is not a stocked material`, { fields: { [`lines.${i}.productId`]: 'Not a stocked item' } });
    return { lineNo: i + 1, productId: x.id, name: x.name, sku: x.sku, unit: x.unit, qtyMilli: l.qtyMilli, note: l.note };
  });
  const scope = await branchCode(p.branchId);
  const ctx = await ctxFrom(req);
  const mr = await inTransaction(async () => {
    const number = await nextNumber('MR', { scope, fyStartMonth: ctx.settings.fyStartMonth });
    return db().materialRequest.create({
      data: {
        number, projectId: p.id, branchId: p.branchId, warehouseId: p.siteWarehouseId, requiredBy: input.requiredBy ? day(input.requiredBy) : undefined, note: input.note,
        requestedById: req.auth!.userId, requestedByName: req.auth!.userName, lines: { create: lines },
      },
      include: MR_INCLUDE,
    });
  });
  await audit(req, { action: 'material_request.created', entity: 'materialRequest', entityId: mr.id, summary: `${mr.number} for ${p.code}: ${lines.length} item(s)` });
  res.status(201).json(mrOut(mr));
});

async function loadRequest(req: Request) {
  const mr = await loadMr(idParam(req, 'id', 'Material request'));
  if (!mr) throw notFound('Material request');
  const p = await loadProject(req, mr.projectId);
  return { mr, p };
}

for (const action of ['approve', 'reject'] as const) {
  constructionRouter.post(`/construction/material-requests/:id/${action}`, requirePermission('construction.material.approve'), async (req, res) => {
    const { mr, p } = await loadRequest(req);
    const { note } = parse(z.object({ note: optStr(300) }), req.body);
    const r = await db().materialRequest.updateMany({
      where: { id: mr.id, status: 'submitted' },
      data: { status: action === 'approve' ? 'approved' : 'rejected', decisionNote: note ?? null, approvedById: req.auth!.userId, approvedByName: req.auth!.userName, approvedAt: new Date() },
    });
    if (r.count !== 1) throw new AppError('INVALID_STATE', `Only submitted requests can be ${action === 'approve' ? 'approved' : 'rejected'}`);
    await audit(req, { action: `material_request.${action}d`, entity: 'materialRequest', entityId: mr.id, summary: `${mr.number} (${p.code}) ${action}d` });
    res.json(mrOut((await loadMr(mr.id))!));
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
    z.object({ via: z.literal('purchase_order'), supplierId: uuid, expectedDate: dateStr.optional(), lines: z.array(z.object({ productId: uuid, qtyMilli, unitPriceMinor: minor, taxRate: rate.optional() })).min(1).max(100) }),
    z.object({ via: z.literal('transfer'), fromWarehouseId: uuid, lines: z.array(z.object({ productId: uuid, qtyMilli })).min(1).max(100) }),
  ]), req.body);
  const allowed = new Set(mr.lines.map((l) => l.productId));
  for (const l of input.lines) if (!allowed.has(l.productId)) throw new AppError('VALIDATION_FAILED', 'Only items on the request can be supplied against it');
  const ctx = await ctxFrom(req);
  if (input.via === 'purchase_order' && !ctx.can('purchasing.order.create')) throw new AppError('FORBIDDEN', 'You cannot raise purchase orders', { permission: 'purchasing.order.create' });
  if (input.via === 'transfer' && !ctx.can('inventory.transfer.create')) throw new AppError('FORBIDDEN', 'You cannot transfer stock', { permission: 'inventory.transfer.create' });
  const site = p.siteWarehouseId!;
  const result = await inTransaction(async () => {
    // Lock and re-read: the outstanding check and the status change must see the same request.
    await lockRow('material_requests', mr.id);
    const cur = await loadMr(mr.id);
    if (!cur || !FULFILLABLE.includes(cur.status)) throw new AppError('CONFLICT', 'The request changed; reload');
    const before = (await requestProgress([cur]))[0]!;
    const outstanding = new Map<string, number>();
    cur.lines.forEach((l, i) => outstanding.set(l.productId, (outstanding.get(l.productId) ?? 0) + before[i]!.outstandingMilli));
    const asked = new Map<string, number>();
    for (const l of input.lines) asked.set(l.productId, (asked.get(l.productId) ?? 0) + l.qtyMilli);
    for (const [k, q] of asked) {
      const left = outstanding.get(k) ?? 0;
      if (q > left) {
        const name = cur.lines.find((l) => l.productId === k)?.name ?? 'an item';
        throw new AppError('VALIDATION_FAILED', `Only ${left / 1000} of ${name} is still outstanding on ${cur.number}`, { fields: { lines: `More than outstanding for ${name}` }, productId: k, outstandingMilli: left });
      }
    }
    let doc: { kind: 'purchase_order' | 'transfer'; id: string; number: string; doc: unknown };
    if (input.via === 'purchase_order') {
      const supplier = await db().supplier.findUnique({ where: { id: input.supplierId } });
      if (!supplier) throw notFound('Supplier');
      const sellerState = await branchState(p.branchId);
      const interState = Boolean(supplier.stateCode && sellerState && supplier.stateCode !== sellerState);
      const products = new Map((await db().product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } })).map((x) => [x.id, x]));
      const calc = calculateDocument(input.lines.map((l) => ({ qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, taxRate: l.taxRate ?? products.get(l.productId)?.taxRate ?? 0, priceIncludesTax: false })), { interState });
      const number = await nextNumber('PO', { scope: await branchCode(p.branchId), fyStartMonth: ctx.settings.fyStartMonth });
      const approve = ctx.can('purchasing.order.approve');
      const po = await db().purchaseOrder.create({
        data: {
          number, supplierId: supplier.id, supplierName: supplier.name, supplierPhone: supplier.phone, supplierGstin: supplier.gstin, supplierStateCode: supplier.stateCode,
          branchId: p.branchId, warehouseId: site, interState, expectedDate: input.expectedDate ? day(input.expectedDate) : undefined, note: `${cur.number} · ${p.code} site`,
          lines: {
            create: input.lines.map((l, i) => {
              const x = products.get(l.productId)!;
              return { lineNo: i + 1, productId: x.id, name: x.name, sku: x.sku, hsn: x.hsn, unit: x.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, priceIncludesTax: false, ...calc.lines[i]! };
            }),
          },
          subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, cessMinor: calc.cessMinor, taxMinor: calc.taxMinor, roundOffMinor: calc.roundOffMinor, totalMinor: calc.totalMinor,
          status: approve ? 'approved' : 'pending_approval', approvedBy: approve ? ctx.userId : undefined, approvedAt: approve ? new Date() : undefined, createdBy: ctx.userId,
        },
        include: { lines: { orderBy: { lineNo: 'asc' } } },
      });
      doc = { kind: 'purchase_order', id: po.id, number: po.number, doc: po };
    } else {
      const from = await db().warehouse.findFirst({ where: { id: input.fromWarehouseId, ...branchScope(req) }, select: { id: true } });
      if (!from) throw notFound('Source location');
      const t = await dispatchTransfer(ctx, { fromWarehouseId: input.fromWarehouseId, toWarehouseId: site, note: `${cur.number} · ${p.code} site`, lines: input.lines });
      doc = { kind: 'transfer', id: t.id, number: t.number, doc: t };
    }
    await db().materialRequestFulfilment.create({
      data: {
        requestId: cur.id, seq: cur.fulfilments.length + 1, kind: doc.kind, number: doc.number,
        ...(doc.kind === 'purchase_order' ? { purchaseOrderId: doc.id } : { transferId: doc.id }),
        lines: { create: input.lines.map((l, i) => ({ lineNo: i + 1, productId: l.productId, qtyMilli: l.qtyMilli })) },
      },
    });
    const full = [...outstanding].every(([k, left]) => left - (asked.get(k) ?? 0) <= 0);
    await db().materialRequest.update({ where: { id: cur.id }, data: { status: full ? 'ordered' : 'partly_ordered' } });
    return { ...doc, request: (await loadMr(cur.id))! };
  });
  await audit(req, { action: 'material_request.fulfilled', entity: 'materialRequest', entityId: mr.id, summary: `${mr.number}: ${result.kind === 'transfer' ? 'transfer' : 'purchase order'} ${result.number}` });
  const [request] = await mrWithProgress([result.request]);
  res.status(201).json({ request, document: result.doc });
});

constructionRouter.post('/construction/material-requests/:id/close', requirePermission('construction.material.approve'), async (req, res) => {
  const { mr } = await loadRequest(req);
  const status = mr.status === 'submitted' ? 'cancelled' : 'closed';
  const r = await db().materialRequest.updateMany({ where: { id: mr.id, status: { in: ['approved', 'partly_ordered', 'ordered', 'submitted'] } }, data: { status } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'This request is already closed');
  await audit(req, { action: 'material_request.closed', entity: 'materialRequest', entityId: mr.id, summary: `${mr.number} ${status}` });
  res.json(mrOut((await loadMr(mr.id))!));
});

// ---------------------------------------------------------------- material issues (consumption at site)

constructionRouter.get('/construction/issues', requirePermission('construction.material.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const items = await db().siteIssue.findMany({ where: { ...projectFilter(req, projects), ...dateRange(req) }, include: LINES, orderBy: { date: 'desc' }, take: 300 });
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const names = namesOf(projects);
  res.json({
    items: items.map((raw) => {
      const x = siteIssueOut(raw);
      return { ...x, project: names.get(x.projectId), valueMinor: canCost ? x.valueMinor : undefined, lines: x.lines.map((l) => ({ ...l, unitCostMinor: canCost ? l.unitCostMinor : undefined, valueMinor: canCost ? l.valueMinor : undefined })) };
    }),
  });
});

const loadIssue = findSiteIssue;

/** Material consumed at site: a real stock issue from the site store, charged to the project at average cost. */
constructionRouter.post('/construction/issues', requirePermission('construction.material.create'), async (req, res) => {
  const input = parse(z.object({ projectId: uuid, date: dateStr.optional(), activity: optStr(120), note: optStr(300), lines: z.array(z.object({ productId: uuid, qtyMilli })).min(1, 'Add the materials used').max(100) }), req.body);
  const p = await siteProject(req, input.projectId);
  assertOpen(p);
  const key = idemKey(req);
  const prior = () => (key ? loadIssue({ idempotencyKey: key }) : null);
  const done = await prior();
  if (done) return void res.status(201).json(siteIssueOut(done));
  const scope = await branchCode(p.branchId);
  const date = input.date ? day(input.date) : new Date();
  if (+date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Consumption cannot be dated in the future', { fields: { date: 'In the future' } });
  const ctx = await ctxFrom(req);
  const issue = await inTransaction(async () => {
    const number = await nextNumber('ISS', { scope, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'site_issue', id, number };
    const r = await issueStock(ctx, { warehouseId: p.siteWarehouseId, lines: input.lines, ref, reason: `${p.code}${input.activity ? ` — ${input.activity}` : ''}`, debitAccount: PACK_ACCOUNTS.projectMaterials.code, memo: `Material used at ${p.code} site (${number})`, date });
    const x = await db().siteIssue.create({
      data: {
        id, number, projectId: p.id, branchId: p.branchId, warehouseId: p.siteWarehouseId, date, activity: input.activity, valueMinor: r.valueMinor, note: input.note, idempotencyKey: key, createdBy: ctx.userId,
        lines: { create: r.lines.map((l, i) => ({ lineNo: i + 1, productId: l.productId, name: l.name, sku: l.sku, unit: l.unit, qtyMilli: l.qtyMilli, unitCostMinor: l.unitCostMinor, valueMinor: l.valueMinor })) },
      },
      include: LINES,
    });
    await db().projectCost.create({
      data: {
        projectId: p.id, kind: 'material', category: input.activity, date, amountMinor: r.valueMinor, ...sourceColumns(ref), createdBy: ctx.userId,
        description: r.lines.map((l) => `${l.name} ${l.qtyMilli / 1000} ${l.unit ?? ''}`.trim()).join(', ').slice(0, 300),
      },
    });
    return x;
  }).catch(async (e: unknown) => {
    // The same request raced itself: return what the first one posted.
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'site.material_issued', entity: 'project', entityId: p.id, summary: `${issue.number}: ${issue.lines.length} item(s) used at ${p.code}` });
  res.status(201).json(siteIssueOut(issue));
});

/** Voids the project cost rows a reversed document had posted. */
async function voidCosts(sourceId: string) {
  await db().projectCost.updateMany({ where: { sourceId, status: 'posted' }, data: { status: 'void' } });
}

/** Reverses a site issue: the material goes back into the site store at the cost it left with, the journal is reversed and the project cost dropped. */
constructionRouter.post('/construction/issues/:id/reverse', requirePermission('construction.material.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await loadIssue({ id: idParam(req, 'id', 'Site issue') });
  if (!x) throw notFound('Site issue');
  const p = await loadProject(req, x.projectId);
  assertOpen(p);
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().siteIssue.updateMany({ where: { id: x.id, status: 'posted' }, data: { status: 'reversed', ...reversalColumns(actor(ctx), reason) } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    await returnIssuedStock(ctx, { warehouseId: x.warehouseId, lines: x.lines, ref: { kind: 'site_issue_reversal', id: x.id, number: x.number }, reason: `Reversal of ${x.number}: ${reason}` });
    await reverseSource(ctx, x.id, `Reversal of site issue ${x.number}: ${reason}`);
    await voidCosts(x.id);
    return (await loadIssue({ id: x.id }))!;
  });
  await audit(req, { action: 'site.material_issue_reversed', entity: 'project', entityId: p.id, summary: `${x.number} reversed (${p.code}): ${reason}` });
  res.json(siteIssueOut(out));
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
const typeFromGstin = (g?: string | null) => (g && g.length >= 6 ? (['P', 'H'].includes(g.charAt(5).toUpperCase()) ? 'individual_huf' as const : 'other' as const) : undefined);

constructionRouter.get('/construction/contracts', requirePermission('construction.contract.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const where = projectFilter(req, projects);
  const [items, bills] = await Promise.all([
    db().contract.findMany({ where, include: CONTRACT_INCLUDE, orderBy: { createdAt: 'desc' }, take: 300 }),
    db().raBill.findMany({ where, orderBy: { date: 'desc' }, take: 1000 }),
  ]);
  const names = namesOf(projects);
  res.json({
    items: items.map((c) => {
      const mine = bills.filter((b) => b.contractId === c.id);
      const claimed = mine.filter((b) => b.status === 'submitted' || b.status === 'approved').reduce((a, b) => a + b.workDoneMinor, 0);
      return {
        ...contractOut(c), project: names.get(c.projectId), outstandingMinor: c.payableMinor - c.paidMinor, retentionBalanceMinor: c.retentionHeldMinor - c.retentionReleasedMinor,
        claimedMinor: claimed, balanceToBillMinor: c.valueMinor - claimed, bills: mine.map(raBillOut),
      };
    }),
  });
});

const loadContractRow = findContract;

constructionRouter.post('/construction/contracts', requirePermission('construction.contract.create'), async (req, res) => {
  const input = parse(z.object({
    projectId: uuid, supplierId: uuid, scope: z.string().trim().min(3, 'Describe the scope of work').max(300), valueMinor: minor.refine((v) => v > 0, 'Enter the contract value'), taxRate: rate.default(() => gstRule('usual').rate),
    retentionRate: z.number().int().min(0).max(2000, 'Retention above 20% is not allowed').default(500), contractorType: z.enum(['individual_huf', 'other', 'none']).optional(),
  }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const s = await db().supplier.findFirst({ where: { id: input.supplierId, archivedAt: null } });
  if (!s) throw notFound('Contractor');
  const contractorType = input.contractorType ?? typeFromGstin(s.gstin) ?? 'other';
  const scope = await branchCode(p.branchId);
  const ctx = await ctxFrom(req);
  const c = await inTransaction(async () => {
    const number = await nextNumber('WO', { scope, fyStartMonth: ctx.settings.fyStartMonth });
    return db().contract.create({
      data: {
        number, projectId: p.id, branchId: p.branchId, supplierId: s.id, supplierName: s.name, supplierGstin: s.gstin, supplierStateCode: s.stateCode ?? stateCodeOf(s.gstin) ?? null,
        scope: input.scope, valueMinor: input.valueMinor, taxRate: input.taxRate, retentionRate: input.retentionRate, contractorType, createdBy: ctx.userId,
      },
      include: CONTRACT_INCLUDE,
    });
  });
  await audit(req, { action: 'contract.created', entity: 'contract', entityId: c.id, summary: `Work order ${c.number}: ${s.name} — ${input.scope} (${rupees(input.valueMinor)})` });
  res.status(201).json(contractOut(c));
});

async function loadContract(req: Request, id = idParam(req, 'id', 'Work order')) {
  const c = await loadContractRow(id);
  if (!c) throw notFound('Work order');
  const p = await loadProject(req, c.projectId);
  return { c, p };
}

/** Value of bills that count against the work order: submitted and approved (not rejected or reversed). */
async function claimedOn(contractId: string) {
  const r = await db().raBill.aggregate({ where: { contractId, status: { in: ['submitted', 'approved'] } }, _sum: { workDoneMinor: true } });
  return Number(r._sum.workDoneMinor ?? 0);
}

/** Amends a work order's value or scope with a reason; the history is kept. The value cannot go below what has been billed. */
constructionRouter.post('/construction/contracts/:id/revise', requirePermission('construction.contract.approve'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const input = parse(z.object({ valueMinor: minor.refine((v) => v > 0, 'Enter the revised value').optional(), scope: z.string().trim().min(3).max(300).optional(), reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  if (c.status !== 'active') throw new AppError('INVALID_STATE', 'A closed work order cannot be revised');
  if (input.valueMinor === undefined && input.scope === undefined) throw new AppError('VALIDATION_FAILED', 'Change the value or the scope', { fields: { valueMinor: 'Nothing to revise' } });
  const value = input.valueMinor ?? c.valueMinor;
  const out = await inTransaction(async () => {
    await lockRow('contracts', c.id);
    const claimed = await claimedOn(c.id);
    if (value < claimed) throw new AppError('VALIDATION_FAILED', `${rupees(claimed)} is already billed on ${c.number}; the value cannot be lower`, { fields: { valueMinor: 'Below the amount billed' }, claimedMinor: claimed });
    const r = await db().contract.updateMany({ where: { id: c.id, status: 'active', valueMinor: c.valueMinor, scope: c.scope }, data: { valueMinor: value, scope: input.scope ?? c.scope } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    await db().contractRevision.create({ data: { contractId: c.id, ...byColumns(req), fromValueMinor: c.valueMinor, toValueMinor: value, fromScope: c.scope, toScope: input.scope ?? c.scope, reason: input.reason } });
    return (await loadContractRow(c.id))!;
  });
  await audit(req, { action: 'contract.revised', entity: 'contract', entityId: c.id, summary: `${c.number} (${p.code}) revised ${rupees(c.valueMinor)} → ${rupees(value)}: ${input.reason}` });
  res.json(contractOut(out));
});

/** Closes a work order: no more RA bills. Payments of what is due and retention release continue. */
constructionRouter.post('/construction/contracts/:id/close', requirePermission('construction.contract.approve'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const { reason } = parse(reasonSchema, req.body);
  if (await db().raBill.findFirst({ where: { contractId: c.id, status: 'submitted' }, select: { id: true } })) throw new AppError('INVALID_STATE', 'Approve or reject the bills waiting on this work order first');
  const r = await db().contract.updateMany({ where: { id: c.id, status: 'active' }, data: { status: 'closed', closedAt: new Date(), closedById: req.auth!.userId, closedByName: req.auth!.userName, closedReason: reason } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'This work order is already closed');
  await audit(req, { action: 'contract.closed', entity: 'contract', entityId: c.id, summary: `${c.number} (${p.code}) closed: ${reason}` });
  res.json(contractOut((await loadContractRow(c.id))!));
});

/**
 * GST credit and TDS on a bill. Input GST is claimed only when the contractor has a valid GSTIN and the branch has one too. TDS u/s
 * 194C is worked out on the work done (GST excluded) at the rate for the contractor type, once the
 * single-bill or yearly limit is crossed; crossing the yearly limit catches up earlier bills of the year.
 */
async function billTaxes(ctx: Ctx, c: { supplierId: string; contractorType: string; branchId: string }, bill: { id?: string; date: Date; workDoneMinor: number }) {
  const supplier = await db().supplier.findUnique({ where: { id: c.supplierId }, select: { gstin: true } });
  const registered = validGstin(supplier?.gstin);
  const itc = registered && (await separatesInputGst(c.branchId, bill.date));
  const cfg = (await loadPackSettings()).tds194c;
  const none = { itc, gstin: registered ? supplier!.gstin!.toUpperCase() : null, tdsRate: 0, tdsBaseMinor: 0, tdsMinor: 0, covered: [] as string[] };
  if (!cfg.enabled || c.contractorType === 'none') return none;
  const r = c.contractorType === 'individual_huf' ? cfg.individualRate : cfg.otherRate;
  const from = fyStart(bill.date, ctx.settings.fyStartMonth);
  const to = new Date(from.getFullYear() + 1, from.getMonth(), 1);
  const prior = await db().raBill.findMany({
    where: { supplierId: c.supplierId, status: 'approved', date: { gte: from, lt: to }, ...(bill.id ? { id: { not: bill.id } } : {}) },
    select: { id: true, workDoneMinor: true, tdsMinor: true, tdsCoveredById: true },
  });
  const untaxed = prior.filter((b) => !b.tdsMinor && !b.tdsCoveredById);
  const t = tdsOn({ amountMinor: bill.workDoneMinor, rate: r, singleThresholdMinor: cfg.singleThresholdMinor, annualThresholdMinor: cfg.annualThresholdMinor, priorTotalMinor: prior.reduce((a, b) => a + b.workDoneMinor, 0), priorUntaxedMinor: untaxed.reduce((a, b) => a + b.workDoneMinor, 0) });
  return { ...none, tdsRate: t.tdsMinor ? r : 0, tdsBaseMinor: t.baseMinor, tdsMinor: t.tdsMinor, covered: t.baseMinor > bill.workDoneMinor ? untaxed.map((b) => b.id) : [] };
}

/** Running-account bill against a work order: work done this period, GST on it, retention held back, TDS deducted. */
constructionRouter.post('/construction/contracts/:id/bills', requirePermission('construction.contract.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  if (c.status !== 'active') throw new AppError('INVALID_STATE', 'This work order is closed');
  const input = parse(z.object({ date: dateStr.optional(), periodFrom: dateStr.optional(), periodTo: dateStr.optional(), description: optStr(300), workDoneMinor: minor.refine((v) => v > 0, 'Enter the value of work done') }), req.body);
  const key = idemKey(req);
  const prior = () => (key ? db().raBill.findFirst({ where: { idempotencyKey: key } }) : null);
  const done = await prior();
  if (done) return void res.status(201).json(raBillOut(done));
  const date = input.date ? day(input.date) : new Date();
  const ctx = await ctxFrom(req);
  const bill = await inTransaction(async () => {
    // The sequence bump locks the work order: concurrent bills are numbered and checked against its value in turn.
    const { raSeq, valueMinor } = await db().contract.update({ where: { id: c.id }, data: { raSeq: { increment: 1 } }, select: { raSeq: true, valueMinor: true } });
    const claimed = await claimedOn(c.id);
    if (claimed + input.workDoneMinor > valueMinor) throw new AppError('VALIDATION_FAILED', `Bills would exceed the work order value (${rupees(valueMinor - claimed)} left)`, { fields: { workDoneMinor: 'More than the balance of the work order' } });
    const sellerState = await branchState(p.branchId);
    const interState = Boolean(c.supplierStateCode && sellerState && c.supplierStateCode !== sellerState);
    const calc = calculateDocument([{ qtyMilli: 1000, unitPriceMinor: input.workDoneMinor, taxRate: c.taxRate, priceIncludesTax: false }], { interState, roundToRupee: false });
    const retention = Math.round((input.workDoneMinor * c.retentionRate) / 10_000);
    // TDS shown here is an estimate; it is worked out again when the bill is approved (the credit date).
    const tax = await billTaxes(ctx, { ...c, branchId: p.branchId }, { date, workDoneMinor: input.workDoneMinor });
    return db().raBill.create({
      data: {
        number: `${c.number}/RA-${raSeq}`, raNo: raSeq, contractId: c.id, projectId: p.id, supplierId: c.supplierId, date,
        periodFrom: input.periodFrom ? day(input.periodFrom) : undefined, periodTo: input.periodTo ? day(input.periodTo) : undefined, description: input.description,
        workDoneMinor: input.workDoneMinor, interState, cgstMinor: calc.cgstMinor, sgstMinor: calc.sgstMinor, igstMinor: calc.igstMinor, taxMinor: calc.taxMinor,
        itc: tax.itc, contractorGstin: tax.gstin, tdsSection: tax.tdsMinor ? '194C' : null, tdsRate: tax.tdsRate, tdsBaseMinor: tax.tdsBaseMinor, tdsMinor: tax.tdsMinor,
        retentionMinor: retention, netPayableMinor: input.workDoneMinor + calc.taxMinor - retention - tax.tdsMinor, idempotencyKey: key, createdBy: ctx.userId,
      },
    });
  }).catch(async (e: unknown) => {
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'ra_bill.submitted', entity: 'contract', entityId: c.id, summary: `${bill.number} for ${rupees(input.workDoneMinor)} work done` });
  res.status(201).json(raBillOut(bill));
});

async function loadBill(req: Request) {
  const b = await db().raBill.findUnique({ where: { id: idParam(req, 'id', 'RA bill') } });
  if (!b) throw notFound('RA bill');
  return b;
}

/**
 * Approving an RA bill books it: subcontract cost and (for a GST-registered contractor) GST as waiting credit against
 * the contractor's payable, with retention held separately and TDS u/s 194C credited to TDS payable.
 * For an unregistered contractor GST is part of the cost and no credit is taken.
 */
constructionRouter.post('/construction/ra-bills/:id/approve', requirePermission('construction.contract.approve'), async (req, res) => {
  const b = await loadBill(req);
  const { c, p } = await loadContract(req, b.contractId);
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    await lockRow('contracts', c.id);
    const tax = await billTaxes(ctx, { ...c, branchId: p.branchId }, { id: b.id, date: b.date, workDoneMinor: b.workDoneMinor });
    const net = b.workDoneMinor + b.taxMinor - b.retentionMinor - tax.tdsMinor;
    const r = await db().raBill.updateMany({
      where: { id: b.id, status: 'submitted' },
      data: {
        status: 'approved', approvedById: req.auth!.userId, approvedByName: req.auth!.userName, approvedAt: new Date(), itc: tax.itc, contractorGstin: tax.gstin,
        tdsSection: tax.tdsMinor ? '194C' : null, tdsRate: tax.tdsRate, tdsBaseMinor: tax.tdsBaseMinor, tdsMinor: tax.tdsMinor, netPayableMinor: net,
      },
    });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only submitted bills can be approved');
    if (tax.covered.length) await db().raBill.updateMany({ where: { id: { in: tax.covered } }, data: { tdsCoveredById: b.id } });
    await ensurePackAccounts(ctx);
    const party = { type: 'supplier' as const, id: c.supplierId };
    const ref = { kind: 'ra_bill', id: b.id, number: b.number };
    const cost = b.workDoneMinor + (tax.itc ? 0 : b.taxMinor);
    const waiting = tax.itc ? await startCredit({ raBillId: b.id }, { branchId: p.branchId, billDate: b.date }, { cgst: b.cgstMinor, sgst: b.sgstMinor, igst: b.igstMinor, cess: 0 }) : [];
    await postJournal(ctx, {
      date: b.date, memo: `RA bill ${b.number} — ${c.supplierName ?? ''} (${p.code})${tax.tdsMinor ? ` · TDS 194C ${rupees(tax.tdsMinor)}` : ''}`, source: ref, postingKey: `ra-bill:${b.id}`, branchId: p.branchId,
      lines: [
        { account: PACK_ACCOUNTS.subcontract.code, debit: cost },
        ...waiting,
        { account: '2000', credit: net, party }, { account: PACK_ACCOUNTS.retention.code, credit: b.retentionMinor }, { account: PACK_ACCOUNTS.tds194c.code, credit: tax.tdsMinor },
      ],
    });
    await db().contract.update({ where: { id: c.id }, data: { billedMinor: { increment: b.workDoneMinor }, retentionHeldMinor: { increment: b.retentionMinor }, payableMinor: { increment: net }, tdsMinor: { increment: tax.tdsMinor } } });
    await db().projectCost.create({ data: { projectId: p.id, kind: 'subcontract', category: c.scope, date: b.date, amountMinor: cost, description: `${c.supplierName ?? ''} — ${c.scope}`.slice(0, 300), ...sourceColumns(ref), createdBy: ctx.userId } });
    return (await db().raBill.findUnique({ where: { id: b.id } }))!;
  });
  await audit(req, { action: 'ra_bill.approved', entity: 'contract', entityId: c.id, summary: `${b.number} approved: net ${rupees(out.netPayableMinor)}, retention ${rupees(b.retentionMinor)}, TDS ${rupees(out.tdsMinor)}${out.itc ? '' : `, GST to cost (${out.contractorGstin ? 'we have' : 'contractor has'} no GSTIN)`}` });
  res.json(raBillOut(out));
});

constructionRouter.post('/construction/ra-bills/:id/reject', requirePermission('construction.contract.approve'), async (req, res) => {
  const b = await loadBill(req);
  await loadContract(req, b.contractId);
  const r = await db().raBill.updateMany({ where: { id: b.id, status: 'submitted' }, data: { status: 'rejected' } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'Only submitted bills can be rejected');
  await audit(req, { action: 'ra_bill.rejected', entity: 'contract', entityId: b.contractId, summary: `${b.number} rejected` });
  res.json(raBillOut((await db().raBill.findUnique({ where: { id: b.id } }))!));
});

/**
 * Reverses an approved bill that has not been paid: its journal is reversed, the work order's billed,
 * payable, retention and TDS figures come down, and the project cost is dropped. Refused once the
 * contractor has been paid (or retention released) out of it.
 */
constructionRouter.post('/construction/ra-bills/:id/reverse', requirePermission('construction.contract.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const b = await loadBill(req);
  const { c, p } = await loadContract(req, b.contractId);
  if (b.status !== 'approved') throw new AppError('INVALID_STATE', b.status === 'submitted' ? 'Reject a bill that has not been approved' : `This bill is ${b.status}`);
  if (c.payableMinor - c.paidMinor < b.netPayableMinor) throw new AppError('INVALID_STATE', `${c.number} has been paid out of this bill (${rupees(c.payableMinor - c.paidMinor)} unpaid, bill ${rupees(b.netPayableMinor)}). Recover the payment first.`);
  if (c.retentionHeldMinor - c.retentionReleasedMinor < b.retentionMinor) throw new AppError('INVALID_STATE', 'Retention from this bill has already been released');
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().raBill.updateMany({ where: { id: b.id, status: 'approved' }, data: { status: 'reversed', ...reversalColumns(actor(ctx), reason) } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The bill changed; reload');
    // Conditional: refused when a payment or retention release landed since the checks above.
    const n = await rawExecute(Prisma.sql`
      UPDATE contracts SET "billedMinor" = "billedMinor" - ${b.workDoneMinor}, "retentionHeldMinor" = "retentionHeldMinor" - ${b.retentionMinor},
        "payableMinor" = "payableMinor" - ${b.netPayableMinor}, "tdsMinor" = "tdsMinor" - ${b.tdsMinor}, "updatedAt" = now()
      WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${c.id}::uuid
        AND "payableMinor" - "paidMinor" >= ${b.netPayableMinor} AND "retentionHeldMinor" - "retentionReleasedMinor" >= ${b.retentionMinor}`);
    if (n !== 1) throw new AppError('CONFLICT', 'The work order was paid just now; reload');
    await db().raBill.updateMany({ where: { tdsCoveredById: b.id }, data: { tdsCoveredById: null } });
    await cancelCredit(ctx, { raBillId: b.id }, reason);
    await reverseSource(ctx, b.id, `Reversal of RA bill ${b.number}: ${reason}`);
    await voidCosts(b.id);
    return (await db().raBill.findUnique({ where: { id: b.id } }))!;
  });
  await audit(req, { action: 'ra_bill.reversed', entity: 'contract', entityId: c.id, summary: `${b.number} (${p.code}) reversed: ${reason}` });
  res.json(raBillOut(out));
});

/** A retry with the same idempotency key on a work order returns the work order as it stands. */
const hasPayment = (contractId: string, key: string) => db().contractPayment.findFirst({ where: { contractId, idempotencyKey: key }, select: { id: true } });

constructionRouter.post('/construction/contracts/:id/release-retention', requirePermission('construction.payment.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const { amountMinor, note } = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount'), note: optStr(200) }), req.body);
  const key = idemKey(req);
  if (key && c.payments.some((x) => x.idempotencyKey === key)) return void res.json(contractOut(c));
  const held = c.retentionHeldMinor - c.retentionReleasedMinor;
  if (amountMinor > held) throw new AppError('VALIDATION_FAILED', `Only ${rupees(held)} of retention is held`, { fields: { amountMinor: 'More than retention held' } });
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().contract.updateMany({ where: { id: c.id, retentionReleasedMinor: c.retentionReleasedMinor }, data: { retentionReleasedMinor: { increment: amountMinor }, payableMinor: { increment: amountMinor } } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    await db().contractPayment.create({ data: { contractId: c.id, kind: 'retention_release', amountMinor, reference: note, idempotencyKey: key } });
    await ensurePackAccounts(ctx);
    const id = newId();
    await postJournal(ctx, {
      memo: `Retention released — ${c.number} ${c.supplierName ?? ''}${note ? ` (${note})` : ''}`, source: { kind: 'retention_release', id, number: c.number }, postingKey: `retention:${id}`, branchId: p.branchId,
      lines: [{ account: PACK_ACCOUNTS.retention.code, debit: amountMinor }, { account: '2000', credit: amountMinor, party: { type: 'supplier', id: c.supplierId } }],
    });
    return (await loadContractRow(c.id))!;
  }).catch(async (e: unknown) => {
    if (key && isDuplicateKey(e) && (await hasPayment(c.id, key))) return (await loadContractRow(c.id))!;
    throw e;
  });
  await audit(req, { action: 'contract.retention_released', entity: 'contract', entityId: c.id, summary: `${c.number}: retention ${rupees(amountMinor)} released` });
  res.json(contractOut(out));
});

/** Pays the contractor what is due. TDS was deducted when bills were approved; the payment advice shows TDS deducted to date. */
constructionRouter.post('/construction/contracts/:id/payments', requirePermission('construction.payment.create'), async (req, res) => {
  const { c, p } = await loadContract(req);
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Enter the amount'), method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), ...drawerChoice }), req.body);
  const key = idemKey(req);
  if (key && c.payments.some((x) => x.idempotencyKey === key)) return void res.status(201).json(contractOut(c));
  const due = c.payableMinor - c.paidMinor;
  if (input.amountMinor > due) throw new AppError('VALIDATION_FAILED', `Only ${rupees(due)} is payable on this work order`, { fields: { amountMinor: 'More than the amount payable' } });
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().contract.updateMany({ where: { id: c.id, paidMinor: c.paidMinor }, data: { paidMinor: { increment: input.amountMinor } } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The work order changed; reload');
    const tds = c.tdsMinor;
    const pay = await paySupplierDirect(ctx, { ...input, supplierId: c.supplierId, branchId: p.branchId, note: `Work order ${c.number}${tds ? ` (net of TDS u/s 194C ${rupees(tds)} deducted to date)` : ''}` });
    await db().contractPayment.create({ data: { contractId: c.id, kind: 'payment', paymentId: pay.id, number: pay.number, amountMinor: input.amountMinor, method: input.method, reference: input.reference, idempotencyKey: key, tdsToDateMinor: tds } });
    return (await loadContractRow(c.id))!;
  }).catch(async (e: unknown) => {
    if (key && isDuplicateKey(e) && (await hasPayment(c.id, key))) return (await loadContractRow(c.id))!;
    throw e;
  });
  await audit(req, { action: 'contract.paid', entity: 'contract', entityId: c.id, summary: `${c.number}: paid ${rupees(input.amountMinor)} to ${c.supplierName ?? ''}` });
  res.status(201).json(contractOut(out));
});

// ---------------------------------------------------------------- labour register

constructionRouter.get('/construction/labour', requirePermission('construction.labour.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const where: Prisma.LabourSheetWhereInput = { ...projectFilter(req, projects), ...dateRange(req) };
  const canCost = (await ctxFrom(req)).can('projects.cost.view');
  const [items, byTrade] = await Promise.all([
    db().labourSheet.findMany({ where, include: LINES, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 400 }),
    db().labourSheetLine.groupBy({ by: ['trade'], where: { sheet: { ...where, status: 'posted' } }, _sum: { headcount: true, amountMinor: true }, orderBy: { _sum: { headcount: 'desc' } } }),
  ]);
  const names = namesOf(projects);
  res.json({
    items: items.map((raw) => {
      const x = labourSheetOut(raw);
      return { ...x, project: names.get(x.projectId), totalMinor: canCost ? x.totalMinor : undefined };
    }),
    byTrade: byTrade.map((t) => ({ trade: t.trade, manDays: t._sum.headcount ?? 0, amountMinor: canCost ? Number(t._sum.amountMinor ?? 0) : undefined })), trades: LABOUR_TRADES, canSeeCosts: canCost,
  });
});

const loadSheet = findLabourSheet;

/** A day's labour at site by trade (headcount × daily wage), paid on the day or booked to the labour contractor; charged to the project. */
constructionRouter.post('/construction/labour', requirePermission('construction.labour.create'), async (req, res) => {
  const input = parse(z.object({
    projectId: uuid, date: dateStr, method: z.enum(['cash', 'bank', 'upi', 'payable']).default('cash'), supplierId: uuid.optional(), note: optStr(300),
    lines: z.array(z.object({ trade: z.enum(LABOUR_TRADES), headcount: z.number().int().min(1, 'At least one').max(2000), wageMinor: minor.refine((v) => v > 0, 'Enter the wage') })).min(1, 'Add at least one trade').max(20),
  }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  if (new Set(input.lines.map((l) => l.trade)).size !== input.lines.length) throw new AppError('VALIDATION_FAILED', 'Each trade appears once per sheet');
  if (input.method === 'payable' && !input.supplierId) throw new AppError('VALIDATION_FAILED', 'Choose the labour contractor to book wages to', { fields: { supplierId: 'Required when wages are payable' } });
  const supplier = input.supplierId ? await db().supplier.findUnique({ where: { id: input.supplierId }, select: { id: true, name: true } }) : null;
  if (input.supplierId && !supplier) throw notFound('Labour contractor');
  const date = day(input.date);
  if (+date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'Labour cannot be recorded for a future day', { fields: { date: 'In the future' } });
  const key = idemKey(req);
  const prior = () => (key ? loadSheet({ idempotencyKey: key }) : null);
  const done = await prior();
  if (done) return void res.status(201).json(labourSheetOut(done));
  const lines = input.lines.map((l, i) => ({ lineNo: i + 1, ...l, amountMinor: l.headcount * l.wageMinor }));
  const total = lines.reduce((a, l) => a + l.amountMinor, 0);
  const scope = await branchCode(p.branchId);
  const ctx = await ctxFrom(req);
  const sheet = await inTransaction(async () => {
    const number = await nextNumber('LAB', { scope, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'labour_sheet', id, number };
    const x = await db().labourSheet.create({
      data: { id, number, projectId: p.id, branchId: p.branchId, date, totalMinor: total, method: input.method, supplierId: supplier?.id, supplierName: supplier?.name, note: input.note, idempotencyKey: key, createdBy: ctx.userId, lines: { create: lines } },
      include: LINES,
    });
    await ensurePackAccounts(ctx);
    await postJournal(ctx, {
      date, memo: `Site labour ${number} — ${p.code}${supplier ? ` (${supplier.name})` : ''}`, source: ref, postingKey: `labour:${id}`, branchId: p.branchId,
      lines: [{ account: PACK_ACCOUNTS.projectLabour.code, debit: total }, input.method === 'payable' ? { account: '2000', credit: total, party: { type: 'supplier', id: supplier!.id } } : { account: METHOD_ACCOUNT[input.method]!, credit: total }],
    });
    await db().projectCost.create({ data: { projectId: p.id, kind: 'labour', category: 'site labour', date, amountMinor: total, description: lines.map((l) => `${l.headcount} ${l.trade.replace('_', ' ')}`).join(', '), ...sourceColumns(ref), createdBy: ctx.userId } });
    return x;
  }).catch(async (e: unknown) => {
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'site.labour_recorded', entity: 'project', entityId: p.id, summary: `${sheet.number}: ${lines.reduce((a, l) => a + l.headcount, 0)} workers at ${p.code}` });
  res.status(201).json(labourSheetOut(sheet));
});

/**
 * Reverses a labour sheet: the wage journal is reversed (cash/bank back, or the contractor's payable
 * reduced) and the project cost dropped. A sheet booked to a contractor is refused once the contractor's
 * balance is below it (it has been paid).
 */
constructionRouter.post('/construction/labour/:id/reverse', requirePermission('construction.labour.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await loadSheet({ id: idParam(req, 'id', 'Labour sheet') });
  if (!x) throw notFound('Labour sheet');
  const p = await loadProject(req, x.projectId);
  assertOpen(p);
  if (x.method === 'payable' && x.supplierId) {
    const s = await db().supplier.findUnique({ where: { id: x.supplierId }, select: { balanceMinor: true, name: true } });
    if ((s?.balanceMinor ?? 0) < x.totalMinor) throw new AppError('INVALID_STATE', `${s?.name ?? 'The contractor'} has been paid out of these wages; recover the payment first`);
  }
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().labourSheet.updateMany({ where: { id: x.id, status: 'posted' }, data: { status: 'reversed', ...reversalColumns(actor(ctx), reason) } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    await reverseSource(ctx, x.id, `Reversal of labour sheet ${x.number}: ${reason}`);
    await voidCosts(x.id);
    return (await loadSheet({ id: x.id }))!;
  });
  await audit(req, { action: 'site.labour_reversed', entity: 'project', entityId: p.id, summary: `${x.number} reversed (${p.code}): ${reason}` });
  res.json(labourSheetOut(out));
});

// ---------------------------------------------------------------- daily progress reports

constructionRouter.get('/construction/dpr', requirePermission('construction.dpr.view'), async (req, res) => {
  const projects = await visibleProjects(req);
  const items = await db().dailyProgress.findMany({ where: { ...projectFilter(req, projects), ...dateRange(req) }, include: DPR_INCLUDE, orderBy: { date: 'desc' }, take: 120 });
  const sheets = await db().labourSheet.findMany({
    where: { projectId: { in: [...new Set(items.map((i) => i.projectId))] }, date: { in: items.map((i) => i.date) }, status: 'posted' },
    select: { projectId: true, date: true, lines: { select: { headcount: true } } },
  });
  const heads = new Map<string, number>();
  for (const s of sheets) {
    const k = `${s.projectId}|${+s.date}`;
    heads.set(k, (heads.get(k) ?? 0) + s.lines.reduce((a, l) => a + l.headcount, 0));
  }
  const names = namesOf(projects);
  res.json({ items: items.map((x) => ({ ...dprOut(x), project: names.get(x.projectId), manpower: heads.get(`${x.projectId}|${+x.date}`) ?? 0 })) });
});

const dprSchema = z.object({
  weather: z.enum(['sunny', 'cloudy', 'light_rain', 'heavy_rain', 'hot']).default('sunny'),
  activities: z.array(z.object({ name: z.string().trim().min(2).max(80), percent: z.number().int().min(0).max(100), note: optStr(200) })).min(1, 'Report at least one activity').max(40),
  notes: optStr(1000), hindrances: optStr(500),
});
const activityRows = (a: z.infer<typeof dprSchema>['activities']) => a.map((x, i) => ({ lineNo: i + 1, name: x.name, percent: x.percent, note: x.note }));

constructionRouter.post('/construction/dpr', requirePermission('construction.dpr.create'), async (req, res) => {
  const input = parse(dprSchema.extend({ projectId: uuid, date: dateStr }), req.body);
  const p = await loadProject(req, input.projectId);
  assertOpen(p);
  const date = day(input.date);
  if (+date > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'A progress report cannot be for a future day', { fields: { date: 'In the future' } });
  try {
    const d = await db().dailyProgress.create({
      data: { projectId: p.id, date, weather: input.weather, notes: input.notes, hindrances: input.hindrances, ...byColumns(req), activities: { create: activityRows(input.activities) } },
      include: DPR_INCLUDE,
    });
    res.status(201).json(dprOut(d));
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `A progress report for ${input.date} already exists; edit it instead`, { fields: { date: 'Already reported' } });
    throw e;
  }
});

constructionRouter.patch('/construction/dpr/:id', requirePermission('construction.dpr.create'), async (req, res) => {
  const d = await db().dailyProgress.findUnique({ where: { id: idParam(req, 'id', 'Progress report') } });
  if (!d) throw notFound('Progress report');
  const p = await loadProject(req, d.projectId);
  assertOpen(p);
  if (Date.now() - +d.date > 3 * 86_400_000) throw new AppError('INVALID_STATE', 'Reports older than three days are locked');
  const input = parse(dprSchema, req.body);
  const out = await inTransaction(async () => {
    await db().dailyProgressActivity.deleteMany({ where: { reportId: d.id } });
    return db().dailyProgress.update({
      where: { id: d.id },
      data: { weather: input.weather, notes: input.notes ?? null, hindrances: input.hindrances ?? null, ...byColumns(req), activities: { create: activityRows(input.activities) } },
      include: DPR_INCLUDE,
    });
  });
  res.json(dprOut(out));
});
