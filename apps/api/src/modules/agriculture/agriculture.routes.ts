import { Router, type Request } from 'express';
import { Types, type ClientSession } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, dateRange, oid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, PAY_METHOD, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Warehouse } from '../../models';
import { Account, Customer, Product, PurchaseReceipt, SalesInvoice, Supplier } from '../../models/business';
import { CropCycle, CropSale, Equipment, Harvest, InputApplication, Plot, ProjectCost } from '../../models/projects';
import { createReceipt } from '../purchasing/purchase.service';
import { createSale, quoteSale } from '../sales/sales.service';
import { reverseSource } from '../accounting/ledger.service';
import { actor, issueStock, PACK_ACCOUNTS, receiveProduce, recordExpense, returnIssuedStock, takeBackReceivedStock, voidedExpenseIds, voidProjectExpense } from '../projects/costing';

export const agricultureRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;
const day = (s: string) => new Date(`${s}T12:00:00`);
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });
/** Posted (not reversed) records; older records carry no status. */
const LIVE = { $ne: 'reversed' };
const notFuture = (d: Date, field = 'date') => {
  if (isNaN(+d)) throw new AppError('VALIDATION_FAILED', 'Choose a valid date', { fields: { [field]: 'Invalid' } });
  if (+d > Date.now() + 86_400_000) throw new AppError('VALIDATION_FAILED', 'This cannot be dated in the future', { fields: { [field]: 'In the future' } });
};

/** Farm expense heads and the ledger account each books to by default. */
export const FARM_EXPENSE: Record<string, { label: string; account: string; kind: 'labour' | 'expense' }> = {
  labour: { label: 'Labour (daily wages)', account: PACK_ACCOUNTS.farmLabour.code, kind: 'labour' },
  irrigation: { label: 'Irrigation & power', account: '6200', kind: 'expense' },
  rent: { label: 'Land lease rent', account: '6100', kind: 'expense' },
  machinery: { label: 'Machinery hire & fuel', account: PACK_ACCOUNTS.machinery.code, kind: 'expense' },
  repairs: { label: 'Equipment repairs', account: '6700', kind: 'expense' },
  transport: { label: 'Transport to market', account: '6300', kind: 'expense' },
  other: { label: 'Other farm expenses', account: '6500', kind: 'expense' },
};

async function loadCycle(req: Request, id: Types.ObjectId | string) {
  const c = await CropCycle.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!c) throw notFound('Crop cycle');
  return c;
}
function assertActive(c: { status: string; number: string }) {
  if (['closed', 'failed'].includes(c.status)) throw new AppError('INVALID_STATE', `Crop cycle ${c.number} is ${c.status}`);
}
async function visibleCycleIds(req: Request) {
  return (await CropCycle.find({ ...branchScope(req) }, { _id: 1 }).lean()).map((c) => c._id);
}
function cycleFilter(req: Request, ids: Types.ObjectId[], field = 'cycleId') {
  const want = oid(req.query.cycleId);
  return { [field]: want ? (ids.some((i) => String(i) === String(want)) ? want : { $in: [] }) : { $in: ids } };
}

// ---------------------------------------------------------------- plots and crop cycles

agricultureRouter.get('/agriculture/overview', requirePermission('agriculture.cycle.view'), async (req, res) => {
  const [plots, cycles, warehouses] = await Promise.all([
    Plot.find({ ...branchScope(req), archivedAt: null }).sort({ code: 1 }).lean(),
    CropCycle.find({ ...branchScope(req) }).sort({ sowingDate: -1 }).limit(500).lean(),
    Warehouse.find({ ...branchScope(req), archivedAt: null }, { name: 1, code: 1, branchId: 1 }).sort({ name: 1 }).lean(),
  ]);
  const ids = cycles.map((c) => c._id);
  const harvested = await Harvest.aggregate<{ _id: Types.ObjectId; q: number; last: Date }>([{ $match: { cycleId: { $in: ids }, status: LIVE } }, { $group: { _id: '$cycleId', q: { $sum: '$qtyMilli' }, last: { $max: '$date' } } }]);
  const products = new Map((await Product.find({ _id: { $in: cycles.map((c) => c.produceProductId).filter(Boolean) } }, { name: 1, unit: 1 }).lean()).map((p) => [String(p._id), p]));
  res.json({
    plots, warehouses,
    cycles: cycles.map((c) => {
      const h = harvested.find((x) => String(x._id) === String(c._id));
      return { ...c, produce: c.produceProductId ? products.get(String(c.produceProductId)) ?? null : null, harvestedMilli: h?.q ?? 0, lastHarvest: h?.last ?? null };
    }),
    expenseHeads: Object.entries(FARM_EXPENSE).map(([key, v]) => ({ key, label: v.label })),
  });
});

const plotSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, 'Letters, digits and dashes'), name: z.string().trim().min(2).max(80), branchId: objectId,
  village: optStr(80), surveyNo: optStr(40), areaMilliAcres: z.number().int().positive('Enter the area').max(100_000_000), soil: optStr(40),
  irrigation: z.enum(['borewell', 'canal', 'drip', 'sprinkler', 'rainfed', 'open_well']).default('borewell'), tenure: z.enum(['owned', 'leased']).default('owned'),
});

agricultureRouter.post('/agriculture/plots', requirePermission('agriculture.plot.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(plotSchema, req.body);
  if (!(await Branch.exists({ _id: input.branchId, archivedAt: null }))) throw notFound('Farm');
  try {
    const [p] = await Plot.create([input]);
    await audit(req, { action: 'plot.created', entity: 'plot', entityId: p!._id, summary: `Plot ${p!.code} — ${p!.name} (${(input.areaMilliAcres / 1000).toFixed(2)} acres)` });
    res.status(201).json(p);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Plot code ${input.code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  }
});

agricultureRouter.patch('/agriculture/plots/:id', requirePermission('agriculture.plot.manage'), async (req, res) => {
  const input = parsePatch(plotSchema.omit({ code: true, branchId: true }).partial().extend({ archived: z.boolean().optional() }), req.body);
  const { archived, ...rest } = input;
  const set: Record<string, unknown> = { ...rest };
  if (archived !== undefined) set.archivedAt = archived ? new Date() : null;
  const p = await Plot.findOneAndUpdate({ _id: idParam(req, 'id', 'Plot'), ...branchScope(req) }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!p) throw notFound('Plot');
  res.json(p);
});

/**
 * Creates a produce item (harvested crop) for the catalogue. The HSN code and GST rate must be chosen:
 * fresh produce is often exempt but dried, processed or branded forms may not be, so nothing is assumed.
 */
agricultureRouter.post('/agriculture/produce', requirePermission('agriculture.cycle.create'), async (req, res) => {
  const input = parse(z.object({
    name: z.string().trim().min(2).max(120), unit: z.string().trim().min(1).max(10).default('kg'),
    hsn: z.string({ error: 'Enter the HSN code' }).trim().regex(/^\d{4}(\d{2}){0,2}$/, 'HSN is 4, 6 or 8 digits'),
    taxRate: z.number({ error: 'Choose the GST rate (0 if exempt)' }).int().min(0).max(10_000),
    salePriceMinor: minor.default(0),
  }), req.body);
  const ctx = await ctxFrom(req);
  if (!ctx.can('catalog.product.create')) throw new AppError('FORBIDDEN', 'You cannot add catalogue items', { permission: 'catalog.product.create' });
  const sku = `PRD-${input.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase()}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  const [p] = await Product.create([{ name: input.name, sku, kind: 'finished_good', unit: input.unit, hsn: input.hsn, taxRate: input.taxRate, priceIncludesTax: false, salePriceMinor: input.salePriceMinor, trackInventory: true, tracking: 'none' }]);
  await audit(req, { action: 'produce.created', entity: 'product', entityId: p!._id, summary: `Produce item ${p!.name} (GST ${(input.taxRate / 100).toFixed(2)}%)` });
  res.status(201).json(p);
});

const cycleSchema = z.object({
  plotId: objectId, warehouseId: objectId.optional(), crop: z.string().trim().min(2).max(60), variety: optStr(60),
  season: z.enum(['kharif', 'rabi', 'summer', 'annual', 'perennial']).default('kharif'), areaMilliAcres: z.number().int().positive('Enter the area').max(100_000_000),
  sowingDate: dateStr, expectedHarvestDate: dateStr.optional(), expectedYieldMilli: z.number().int().min(0).max(1e12).optional(), produceProductId: objectId.optional(), note: optStr(300),
  status: z.enum(['planned', 'growing']).default('growing'),
});

agricultureRouter.post('/agriculture/cycles', requirePermission('agriculture.cycle.create'), async (req, res) => {
  const input = parse(cycleSchema, req.body);
  const plot = await Plot.findOne({ _id: input.plotId, ...branchScope(req), archivedAt: null }).lean();
  if (!plot) throw notFound('Plot');
  if (input.expectedHarvestDate && input.expectedHarvestDate < input.sowingDate) throw new AppError('VALIDATION_FAILED', 'Harvest is expected before sowing', { fields: { expectedHarvestDate: 'Before sowing date' } });
  const [used] = await CropCycle.aggregate<{ a: number }>([{ $match: { plotId: plot._id, status: { $in: ['planned', 'growing', 'harvesting'] } } }, { $group: { _id: null, a: { $sum: '$areaMilliAcres' } } }]);
  if ((used?.a ?? 0) + input.areaMilliAcres > plot.areaMilliAcres) throw new AppError('VALIDATION_FAILED', `Only ${((plot.areaMilliAcres - (used?.a ?? 0)) / 1000).toFixed(2)} acres of ${plot.code} are free`, { fields: { areaMilliAcres: 'More than the free area of the plot' } });
  const wh = input.warehouseId
    ? await Warehouse.findOne({ _id: input.warehouseId, branchId: plot.branchId, archivedAt: null }).lean()
    : await Warehouse.findOne({ branchId: plot.branchId, archivedAt: null }).sort({ createdAt: 1 }).lean();
  if (!wh) throw new AppError('VALIDATION_FAILED', 'Choose the farm store for inputs and produce', { fields: { warehouseId: 'Required' } });
  if (input.produceProductId && !(await Product.exists({ _id: input.produceProductId, trackInventory: true, kind: { $ne: 'service' } }))) throw notFound('Produce item');
  const branch = await Branch.findById(plot.branchId, { code: 1 }).lean();
  const c = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'CROP', { scope: branch?.code, date: day(input.sowingDate), fyStartMonth: ctx.settings.fyStartMonth });
    const [x] = await CropCycle.create([{
      number, plotId: plot._id, branchId: plot.branchId, warehouseId: wh._id, crop: input.crop, variety: input.variety, season: input.season, areaMilliAcres: input.areaMilliAcres,
      sowingDate: day(input.sowingDate), expectedHarvestDate: input.expectedHarvestDate ? day(input.expectedHarvestDate) : undefined, expectedYieldMilli: input.expectedYieldMilli,
      produceProductId: input.produceProductId, status: input.status, note: input.note,
    }], { session });
    return x!;
  });
  await audit(req, { action: 'crop_cycle.created', entity: 'cropCycle', entityId: c._id, summary: `${c.number}: ${c.crop} on ${plot.code} (${(input.areaMilliAcres / 1000).toFixed(2)} acres)` });
  res.status(201).json(c);
});

const CYCLE_FLOW: Record<string, string[]> = { planned: ['growing', 'failed'], growing: ['harvesting', 'failed'], harvesting: ['growing', 'closed'], closed: [], failed: [] };

agricultureRouter.post('/agriculture/cycles/:id/status', requirePermission('agriculture.cycle.edit'), async (req, res) => {
  const c = await loadCycle(req, idParam(req, 'id', 'Crop cycle'));
  const { status, note } = parse(z.object({ status: z.enum(['growing', 'harvesting', 'closed', 'failed']), note: optStr(300) }), req.body);
  if (!CYCLE_FLOW[c.status]?.includes(status)) throw new AppError('INVALID_STATE', `A ${c.status} crop cannot move to ${status}`);
  const out = await CropCycle.findOneAndUpdate({ _id: c._id, status: c.status }, { $set: { status, ...(status === 'closed' || status === 'failed' ? { closedAt: new Date() } : {}), ...(note ? { note } : {}) } }, { returnDocument: 'after' }).lean();
  if (!out) throw new AppError('CONFLICT', 'The crop cycle changed; reload');
  await audit(req, { action: 'crop_cycle.status', entity: 'cropCycle', entityId: c._id, summary: `${c.number} → ${status}` });
  res.json(out);
});

agricultureRouter.patch('/agriculture/cycles/:id', requirePermission('agriculture.cycle.edit'), async (req, res) => {
  const c = await loadCycle(req, idParam(req, 'id', 'Crop cycle'));
  assertActive(c);
  const input = parse(z.object({ variety: optStr(60), expectedHarvestDate: dateStr.optional(), expectedYieldMilli: z.number().int().min(0).max(1e12).optional(), produceProductId: objectId.optional(), note: optStr(300) }), req.body);
  const set: Record<string, unknown> = { ...input };
  if (input.expectedHarvestDate) set.expectedHarvestDate = day(input.expectedHarvestDate);
  const out = await CropCycle.findOneAndUpdate({ _id: c._id }, { $set: set }, { returnDocument: 'after' }).lean();
  res.json(out);
});

// ---------------------------------------------------------------- inputs applied (stock issue costed to the cycle)

agricultureRouter.get('/agriculture/inputs', requirePermission('agriculture.input.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const items = await InputApplication.find({ ...cycleFilter(req, ids), ...dateRange(req) }).sort({ date: -1 }).limit(300).lean();
  const cycles = new Map((await CropCycle.find({ _id: { $in: items.map((i) => i.cycleId) } }, { number: 1, crop: 1 }).lean()).map((c) => [String(c._id), c]));
  res.json({ items: items.map((i) => ({ ...i, cycle: cycles.get(String(i.cycleId)) })) });
});

agricultureRouter.post('/agriculture/inputs', requirePermission('agriculture.input.create'), async (req, res) => {
  const input = parse(z.object({
    cycleId: objectId, date: dateStr.optional(), warehouseId: objectId.optional(), note: optStr(300),
    method: z.enum(['basal', 'top_dressing', 'spray', 'drip', 'seed_treatment', 'sowing', 'other']).default('other'),
    lines: z.array(z.object({ productId: objectId, qtyMilli })).min(1, 'Add the inputs applied').max(50),
  }), req.body);
  const c = await loadCycle(req, input.cycleId);
  assertActive(c);
  const key = idemKey(req);
  if (key) {
    const prior = await ProjectCost.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(await InputApplication.findById(prior.source?.id).lean());
  }
  const warehouseId = input.warehouseId ?? String(c.warehouseId);
  if (!(await Warehouse.exists({ _id: warehouseId, branchId: c.branchId, archivedAt: null }))) throw notFound('Farm store');
  const date = input.date ? day(input.date) : new Date();
  notFuture(date);
  if (+date < +c.sowingDate - 60 * 86_400_000) throw new AppError('VALIDATION_FAILED', 'This date is long before the crop was sown', { fields: { date: 'Before sowing' } });
  const branch = await Branch.findById(c.branchId, { code: 1 }).lean();
  const app = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'INP', { scope: branch?.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = new Types.ObjectId();
    const ref = { kind: 'input_application', id, number };
    const r = await issueStock(ctx, { warehouseId, lines: input.lines, ref, reason: `${c.number} ${c.crop} — ${input.method.replace('_', ' ')}`, debitAccount: PACK_ACCOUNTS.farmInputs.code, memo: `Farm inputs applied to ${c.number} ${c.crop} (${number})`, date });
    const [x] = await InputApplication.create([{ _id: id, number, cycleId: c._id, plotId: c.plotId, branchId: c.branchId, warehouseId, date, method: input.method, lines: r.lines, valueMinor: r.valueMinor, note: input.note, createdBy: ctx.userId }], { session });
    await ProjectCost.create([{ cropCycleId: c._id, kind: 'material', category: 'inputs', date, amountMinor: r.valueMinor, description: r.lines.map((l) => `${l.name} ${l.qtyMilli / 1000} ${l.unit ?? ''}`.trim()).join(', ').slice(0, 300), source: ref, idempotencyKey: key, createdBy: ctx.userId }], { session });
    return x!;
  });
  await audit(req, { action: 'farm.input_applied', entity: 'cropCycle', entityId: c._id, summary: `${app.number}: ${app.lines.length} input(s) on ${c.number}` });
  res.status(201).json(app);
});

/** Reverses an input application: the inputs go back into the store at the cost they left with, the journal is reversed and the crop cost dropped. */
agricultureRouter.post('/agriculture/inputs/:id/reverse', requirePermission('agriculture.input.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await InputApplication.findById(idParam(req, 'id', 'Input application')).lean();
  if (!x) throw notFound('Input application');
  const c = await loadCycle(req, x.cycleId as Types.ObjectId);
  assertActive(c);
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const done = await InputApplication.findOneAndUpdate({ _id: x._id, status: LIVE }, { $set: { status: 'reversed', reversal: { at: new Date(), by: actor(ctx), reason } } }, { returnDocument: 'after', session }).lean();
    if (!done) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    await returnIssuedStock(ctx, { warehouseId: x.warehouseId as Types.ObjectId, lines: x.lines, ref: { kind: 'input_application_reversal', id: x._id, number: x.number }, reason: `Reversal of ${x.number}: ${reason}` });
    await reverseSource(ctx, x._id, `Reversal of input application ${x.number}: ${reason}`);
    await ProjectCost.updateMany({ 'source.id': x._id, status: 'posted' }, { $set: { status: 'void' } }, { session });
    return done;
  });
  await audit(req, { action: 'farm.input_reversed', entity: 'cropCycle', entityId: c._id, summary: `${x.number} reversed (${c.number}): ${reason}` });
  res.json(out);
});

// ---------------------------------------------------------------- farm expenses (accounting expenses costed to the cycle)

agricultureRouter.get('/agriculture/expenses', requirePermission('agriculture.input.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const rows = await ProjectCost.find({ ...cycleFilter(req, ids, 'cropCycleId'), kind: { $in: ['expense', 'labour'] }, ...dateRange(req) }).sort({ date: -1 }).limit(400).lean();
  const voided = await voidedExpenseIds(rows.map((r) => r.expenseId));
  const [cycles, equipment] = await Promise.all([
    CropCycle.find({ _id: { $in: rows.map((r) => r.cropCycleId) } }, { number: 1, crop: 1 }).lean(),
    Equipment.find({ _id: { $in: rows.map((r) => r.equipmentId).filter(Boolean) } }, { name: 1, code: 1 }).lean(),
  ]);
  const cy = new Map(cycles.map((c) => [String(c._id), c]));
  const eq = new Map(equipment.map((e) => [String(e._id), e]));
  const accounts = await Account.find({ type: 'expense', archivedAt: null, subtype: { $ne: 'payroll' } }, { code: 1, name: 1 }).sort({ code: 1 }).lean();
  res.json({
    items: rows.map((r) => ({ ...r, status: r.expenseId && voided.has(String(r.expenseId)) ? 'void' : r.status, cycle: cy.get(String(r.cropCycleId)), equipment: r.equipmentId ? eq.get(String(r.equipmentId)) : undefined })),
    heads: Object.entries(FARM_EXPENSE).map(([key, v]) => ({ key, label: v.label, account: v.account })), accounts,
  });
});

agricultureRouter.post('/agriculture/expenses', requirePermission('agriculture.input.create'), async (req, res) => {
  const input = parse(z.object({
    cycleId: objectId, date: dateStr, head: z.enum(Object.keys(FARM_EXPENSE) as [string, ...string[]]), accountId: objectId.optional(), equipmentId: objectId.optional(),
    payee: optStr(120), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0), method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300),
  }), req.body);
  const c = await loadCycle(req, input.cycleId);
  assertActive(c);
  notFuture(day(input.date));
  const key = idemKey(req);
  if (key) {
    const prior = await ProjectCost.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  const head = FARM_EXPENSE[input.head]!;
  const eq = input.equipmentId ? await Equipment.findOne({ _id: input.equipmentId, branchId: c.branchId }, { name: 1 }).lean() : null;
  if (input.equipmentId && !eq) throw notFound('Equipment');
  const cost = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const { expense } = await recordExpense(ctx, {
      date: input.date, accountId: input.accountId, accountCode: input.accountId ? undefined : head.account, payee: input.payee, amountMinor: input.amountMinor, taxMinor: input.taxMinor,
      method: input.method, reference: input.reference, branchId: String(c.branchId), note: `${c.number} ${c.crop} — ${head.label}${eq ? ` (${eq.name})` : ''}${input.note ? ` — ${input.note}` : ''}`,
    });
    const [x] = await ProjectCost.create([{
      cropCycleId: c._id, kind: head.kind, category: input.head, date: expense.date, amountMinor: input.amountMinor - input.taxMinor, description: [input.payee, input.note].filter(Boolean).join(' — ') || head.label,
      source: { kind: 'expense', id: expense._id, number: expense.number }, expenseId: expense._id, equipmentId: eq?._id, idempotencyKey: key, createdBy: ctx.userId,
    }], { session });
    return x!;
  });
  await audit(req, { action: 'farm.expense', entity: 'cropCycle', entityId: c._id, summary: `${c.number}: ${head.label} ₹${(input.amountMinor / 100).toFixed(2)} (${(cost.source as { number?: string } | undefined)?.number ?? ''})` });
  res.status(201).json(cost);
});

agricultureRouter.post('/agriculture/expenses/:id/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const c = await inTransaction(async (session) => voidProjectExpense(await ctxFrom(req, session), idParam(req, 'id', 'Expense'), { cropCycleId: { $in: ids } }));
  await audit(req, { action: 'farm.expense_voided', entity: 'cropCycle', entityId: c.cropCycleId ?? undefined, summary: `Farm expense ${c.source?.number ?? ''} voided` });
  res.json(c);
});

// ---------------------------------------------------------------- equipment

/** Machines belong to a farm (branch); people see the machines of the farms they can access. */
agricultureRouter.get('/agriculture/equipment', requirePermission('agriculture.plot.view'), async (req, res) => {
  const items = await Equipment.find({ ...branchScope(req) }).sort({ code: 1 }).lean();
  const costs = await ProjectCost.aggregate<{ _id: Types.ObjectId; a: number; n: number }>([{ $match: { equipmentId: { $in: items.map((i) => i._id) }, status: 'posted' } }, { $group: { _id: '$equipmentId', a: { $sum: '$amountMinor' }, n: { $sum: 1 } } }]);
  res.json({ items: items.map((e) => ({ ...e, runningCostMinor: costs.find((c) => String(c._id) === String(e._id))?.a ?? 0, entries: costs.find((c) => String(c._id) === String(e._id))?.n ?? 0 })) });
});

const equipmentSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, 'Letters, digits and dashes'), name: z.string().trim().min(2).max(80),
  kind: z.enum(['tractor', 'power_tiller', 'sprayer', 'pump', 'harvester', 'boiler', 'polisher', 'vehicle', 'other']).default('other'), branchId: objectId,
  ownership: z.enum(['owned', 'hired']).default('owned'), purchaseDate: dateStr.optional(), costMinor: minor.optional(), note: optStr(200),
});

agricultureRouter.post('/agriculture/equipment', requirePermission('agriculture.plot.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(equipmentSchema, req.body);
  if (!(await Branch.exists({ _id: input.branchId, archivedAt: null }))) throw notFound('Farm');
  try {
    const [e] = await Equipment.create([{ ...input, purchaseDate: input.purchaseDate ? day(input.purchaseDate) : undefined }]);
    res.status(201).json(e);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Equipment code ${input.code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  }
});

agricultureRouter.patch('/agriculture/equipment/:id', requirePermission('agriculture.plot.manage'), async (req, res) => {
  const input = parse(z.object({ status: z.enum(['in_use', 'idle', 'under_repair', 'disposed']).optional(), note: optStr(200), name: z.string().trim().min(2).max(80).optional() }), req.body);
  const e = await Equipment.findOneAndUpdate({ _id: idParam(req, 'id', 'Equipment'), ...branchScope(req) }, { $set: input }, { returnDocument: 'after' }).lean();
  if (!e) throw notFound('Equipment');
  res.json(e);
});

// ---------------------------------------------------------------- harvests (produce into stock)

agricultureRouter.get('/agriculture/harvests', requirePermission('agriculture.harvest.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const items = await Harvest.find({ ...cycleFilter(req, ids), ...dateRange(req) }).sort({ date: -1 }).limit(300).lean();
  const cycles = new Map((await CropCycle.find({ _id: { $in: items.map((i) => i.cycleId) } }, { number: 1, crop: 1, plotId: 1 }).lean()).map((c) => [String(c._id), c]));
  res.json({ items: items.map((i) => ({ ...i, cycle: cycles.get(String(i.cycleId)) })) });
});

agricultureRouter.post('/agriculture/harvests', requirePermission('agriculture.harvest.create'), async (req, res) => {
  const input = parse(z.object({
    cycleId: objectId, date: dateStr.optional(), note: optStr(300),
    lines: z.array(z.object({ productId: objectId, grade: optStr(20), qtyMilli, unitCostMinor: minor.optional() })).min(1, 'Enter the quantity harvested').max(20),
  }), req.body);
  const c = await loadCycle(req, input.cycleId);
  assertActive(c);
  if (c.status === 'planned') throw new AppError('INVALID_STATE', 'This crop has not been sown yet');
  const date = input.date ? day(input.date) : new Date();
  notFuture(date);
  if (+date < +c.sowingDate) throw new AppError('VALIDATION_FAILED', 'Harvest cannot be before sowing', { fields: { date: 'Before sowing' } });
  const key = idemKey(req);
  if (key) {
    const prior = await Harvest.findOne({ idempotencyKey: key }).lean();
    if (prior) return void res.status(201).json(prior);
  }
  if (input.lines.some((l) => l.unitCostMinor) && !(await ctxFrom(req)).can('agriculture.report.view')) throw new AppError('FORBIDDEN', 'You cannot set stock values', { permission: 'agriculture.report.view' });
  const branch = await Branch.findById(c.branchId, { code: 1 }).lean();
  const h = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const number = await nextNumber(session, 'HRV', { scope: branch?.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = new Types.ObjectId();
    const ref = { kind: 'harvest', id, number };
    const r = await receiveProduce(ctx, { warehouseId: c.warehouseId as Types.ObjectId, lines: input.lines, ref, memo: `Harvest ${number} — ${c.number} ${c.crop}`, date });
    const qty = r.lines.reduce((a, l) => a + l.qtyMilli, 0);
    const [x] = await Harvest.create([{ _id: id, number, cycleId: c._id, plotId: c.plotId, branchId: c.branchId, warehouseId: c.warehouseId, date, lines: r.lines, qtyMilli: qty, valueMinor: r.valueMinor, note: input.note, idempotencyKey: key, createdBy: ctx.userId }], { session });
    if (c.status === 'growing') await CropCycle.updateOne({ _id: c._id, status: 'growing' }, { $set: { status: 'harvesting' } }, { session });
    return x!;
  });
  await audit(req, { action: 'farm.harvested', entity: 'cropCycle', entityId: c._id, summary: `${h.number}: ${(Number(h.qtyMilli) / 1000).toLocaleString('en-IN')} harvested from ${c.number} ${c.crop}` });
  res.status(201).json(h);
});

/**
 * Reverses a harvest entered in error. Only while the harvested stock is still in the farm store: the
 * quantity is taken back out, any book value moved into stock is reversed. Sold or moved produce must be
 * handled through its own documents first.
 */
agricultureRouter.post('/agriculture/harvests/:id/reverse', requirePermission('agriculture.harvest.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await Harvest.findById(idParam(req, 'id', 'Harvest')).lean();
  if (!x) throw notFound('Harvest');
  const c = await loadCycle(req, x.cycleId as Types.ObjectId);
  assertActive(c);
  const out = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const done = await Harvest.findOneAndUpdate({ _id: x._id, status: LIVE }, { $set: { status: 'reversed', reversal: { at: new Date(), by: actor(ctx), reason } } }, { returnDocument: 'after', session }).lean();
    if (!done) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    try {
      await takeBackReceivedStock(ctx, { warehouseId: x.warehouseId as Types.ObjectId, lines: x.lines, ref: { kind: 'harvest_reversal', id: x._id, number: x.number }, reason: `Reversal of ${x.number}: ${reason}` });
    } catch (e) {
      if (e instanceof AppError && e.code === 'INSUFFICIENT_STOCK') throw new AppError('INVALID_STATE', `The produce from ${x.number} is no longer all in the store (sold or moved); it cannot be reversed`, e.details);
      throw e;
    }
    await reverseSource(ctx, x._id, `Reversal of harvest ${x.number}: ${reason}`);
    // A cycle with no harvest left goes back to growing.
    if (c.status === 'harvesting' && !(await Harvest.exists({ cycleId: c._id, status: LIVE }).session(session))) await CropCycle.updateOne({ _id: c._id, status: 'harvesting' }, { $set: { status: 'growing' } }, { session });
    return done;
  });
  await audit(req, { action: 'farm.harvest_reversed', entity: 'cropCycle', entityId: c._id, summary: `${x.number} reversed (${c.number}): ${reason}` });
  res.json(out);
});

// ---------------------------------------------------------------- produce sales (GST invoice) and farmer procurement (goods receipt)

/** The produce items of each crop cycle: its produce item plus anything harvested from it. */
async function cropProducts(cycles: { _id: Types.ObjectId; produceProductId?: Types.ObjectId | null }[], session?: ClientSession) {
  const harvests = await Harvest.find({ cycleId: { $in: cycles.map((c) => c._id) }, status: LIVE }, { cycleId: 1, 'lines.productId': 1 }, { session }).lean();
  return new Map(cycles.map((c) => [String(c._id), new Set([
    ...(c.produceProductId ? [String(c.produceProductId)] : []),
    ...harvests.filter((h) => String(h.cycleId) === String(c._id)).flatMap((h) => h.lines.map((l) => String(l.productId))),
  ])]));
}

agricultureRouter.get('/agriculture/sales', requirePermission('agriculture.harvest.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const want = oid(req.query.cycleId);
  const filter = want ? { cycleId: ids.some((i) => String(i) === String(want)) ? want : { $in: [] } } : { $or: [{ cycleId: { $in: ids } }, { cycleId: null }] };
  const items = await CropSale.find({ ...filter, ...dateRange(req) }).sort({ date: -1 }).limit(300).lean();
  const invoices = new Map((await SalesInvoice.find({ _id: { $in: items.map((i) => i.invoiceId) } }, { status: 1, balanceMinor: 1, branchId: 1 }).lean()).map((i) => [String(i._id), i]));
  const cycles = new Map((await CropCycle.find({ _id: { $in: items.map((i) => i.cycleId).filter(Boolean) } }, { number: 1, crop: 1 }).lean()).map((c) => [String(c._id), c]));
  res.json({ items: items.map((s) => ({ ...s, invoice: invoices.get(String(s.invoiceId)), cycle: s.cycleId ? cycles.get(String(s.cycleId)) : undefined })) });
});

const saleSchema = z.object({
  branchId: objectId, warehouseId: objectId, customerId: objectId.optional(), newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20), gstin: optStr(15) }).optional(),
  cycleId: objectId.optional(), lines: z.array(z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor })).min(1, 'Add the produce sold').max(30),
  payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), notes: optStr(300), preview: z.boolean().optional(),
});

/** Sells produce from the farm store with a GST invoice through the standard billing service; the sale is attributed to a crop cycle for its P&L. */
agricultureRouter.post('/agriculture/sales', requirePermission('agriculture.sale.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(saleSchema, req.body);
  const wh = await Warehouse.findOne({ _id: input.warehouseId, branchId: input.branchId, archivedAt: null }).lean();
  if (!wh) throw notFound('Farm store');
  const cycle = input.cycleId ? await loadCycle(req, input.cycleId) : null;
  const lines = input.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor }));
  if (input.preview) return void res.json(await quoteSale(await ctxFrom(req), { branchId: input.branchId, customerId: input.customerId, lines }));
  if (!input.customerId && !input.newCustomer) throw new AppError('VALIDATION_FAILED', 'Choose the buyer', { fields: { customerId: 'Required' } });
  const key = idemKey(req);
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const sale = await createSale(ctx, {
      branchId: input.branchId, warehouseId: input.warehouseId, customerId: input.customerId, newCustomer: input.newCustomer, lines, payments: input.payments, trustedPrices: true, idempotencyKey: key,
      notes: [cycle ? `${cycle.crop} — ${cycle.number}` : 'Farm produce', input.notes].filter(Boolean).join(' · '), source: { kind: 'produce_sale', id: cycle?._id, number: cycle?.number },
    });
    const exists = await CropSale.findOne({ invoiceId: sale._id }, null, { session }).lean();
    if (!exists) {
      const crop = cycle ? await cropProducts([cycle], session) : null;
      const mine = crop ? sale.lines.filter((l) => crop.get(String(cycle!._id))!.has(String(l.productId))) : sale.lines;
      await CropSale.create([{ cycleId: cycle?._id, invoiceId: sale._id, invoiceNumber: sale.number, date: sale.date, customerName: sale.customer?.name, qtyMilli: mine.reduce((a, l) => a + (l.qtyMilli ?? 0), 0), taxableMinor: mine.reduce((a, l) => a + (l.taxableMinor ?? 0), 0), totalMinor: sale.totalMinor }], { session });
    }
    return sale;
  });
  await audit(req, { action: 'farm.produce_sold', entity: 'salesInvoice', entityId: inv._id, summary: `Produce sale ${inv.number} ₹${((inv.totalMinor ?? 0) / 100).toFixed(2)}${cycle ? ` (${cycle.number})` : ''}` });
  res.status(201).json(inv);
});

agricultureRouter.get('/agriculture/procurements', requirePermission('agriculture.harvest.view'), async (req, res) => {
  const items = await PurchaseReceipt.find({ ...branchScope(req), kind: 'receipt', supplierInvoiceNo: /^FP\//, ...dateRange(req) }, { number: 1, date: 1, supplier: 1, supplierInvoiceNo: 1, lines: 1, totalMinor: 1, paidMinor: 1, balanceMinor: 1, note: 1 }).sort({ date: -1 }).limit(300).lean();
  res.json({ items });
});

/**
 * Buys produce from a farmer through the purchasing flow (goods receipt and supplier ledger). The farmer is
 * created as a supplier on the fly; the procurement slip number is the bill reference.
 */
agricultureRouter.post('/agriculture/procurements', requirePermission('agriculture.procurement.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, warehouseId: objectId, supplierId: objectId.optional(), farmer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20), village: optStr(60) }).optional(),
    lines: z.array(z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor, grade: optStr(20) })).min(1, 'Add the produce bought').max(30),
    paid: z.object({ method: z.enum(['cash', 'bank', 'upi']), amountMinor: minor }).optional(), note: optStr(300),
  }), req.body);
  if (!input.supplierId && !input.farmer) throw new AppError('VALIDATION_FAILED', 'Choose or enter the farmer', { fields: { supplierId: 'Required' } });
  if (!(await Warehouse.exists({ _id: input.warehouseId, branchId: input.branchId, archivedAt: null }))) throw notFound('Store');
  const key = idemKey(req);
  const rc = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    let supplierId = input.supplierId;
    if (!supplierId) {
      const existing = input.farmer!.phone ? await Supplier.findOne({ phone: input.farmer!.phone }, null, { session }).lean() : null;
      if (existing) supplierId = String(existing._id);
      else {
        const branch = await Branch.findById(input.branchId, { address: 1 }, { session }).lean();
        const [s] = await Supplier.create([{ name: input.farmer!.name, phone: input.farmer!.phone, address: { city: input.farmer!.village, state: branch?.address?.state }, notes: 'Farmer (produce supplier)' }], { session });
        supplierId = String(s!._id);
      }
    }
    const number = await nextNumber(session, 'FP', { fyStartMonth: ctx.settings.fyStartMonth });
    const grades = input.lines.filter((l) => l.grade).map((l) => l.grade).join(', ');
    return createReceipt(ctx, {
      supplierId, branchId: input.branchId, warehouseId: input.warehouseId, supplierInvoiceNo: number, supplierInvoiceDate: new Date().toISOString().slice(0, 10),
      lines: input.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor })),
      paid: input.paid && input.paid.amountMinor > 0 ? input.paid : undefined, note: ['Farmer procurement', grades ? `grade ${grades}` : '', input.note].filter(Boolean).join(' · '), idempotencyKey: key,
    });
  });
  await audit(req, { action: 'farm.procured', entity: 'purchaseReceipt', entityId: rc._id, summary: `Farmer procurement ${rc.supplierInvoiceNo} (${rc.number}) from ${rc.supplier?.name ?? ''}` });
  res.status(201).json(rc);
});

// ---------------------------------------------------------------- crop-cycle P&L

/**
 * Crop-cycle P&L. Revenue counts only the crop's own produce lines on its sale invoices, less credit
 * notes (returns) against them. Unsold harvested stock is shown at cost (the crop's cost per unit
 * harvested), separately from the realised profit.
 */
agricultureRouter.get('/agriculture/pnl', requirePermission('agriculture.report.view'), async (req, res) => {
  const filter: Record<string, unknown> = { ...branchScope(req) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  const cycles = await CropCycle.find(filter).sort({ sowingDate: -1 }).limit(300).lean();
  const ids = cycles.map((c) => c._id);
  const [costs, harvests, sales, plots, products, crop] = await Promise.all([
    ProjectCost.find({ cropCycleId: { $in: ids }, status: 'posted' }, { cropCycleId: 1, kind: 1, category: 1, amountMinor: 1, expenseId: 1 }).lean(),
    Harvest.aggregate<{ _id: Types.ObjectId; q: number; v: number }>([{ $match: { cycleId: { $in: ids }, status: LIVE } }, { $group: { _id: '$cycleId', q: { $sum: '$qtyMilli' }, v: { $sum: '$valueMinor' } } }]),
    CropSale.find({ cycleId: { $in: ids } }).lean(),
    Plot.find({}, { code: 1, name: 1 }).lean(),
    Product.find({ _id: { $in: cycles.map((c) => c.produceProductId).filter(Boolean) } }, { name: 1, unit: 1 }).lean(),
    cropProducts(cycles),
  ]);
  const voided = await voidedExpenseIds(costs.map((c) => c.expenseId));
  const invoiceIds = sales.map((s) => s.invoiceId);
  const [invoices, credits] = await Promise.all([
    SalesInvoice.find({ _id: { $in: invoiceIds }, status: { $ne: 'void' } }, { 'lines.productId': 1, 'lines.qtyMilli': 1, 'lines.taxableMinor': 1 }).lean(),
    SalesInvoice.find({ kind: 'credit_note', originalInvoiceId: { $in: invoiceIds }, status: { $ne: 'void' } }, { originalInvoiceId: 1, 'lines.productId': 1, 'lines.qtyMilli': 1, 'lines.taxableMinor': 1 }).lean(),
  ]);
  const invBy = new Map(invoices.map((i) => [String(i._id), i]));
  const plotBy = new Map(plots.map((p) => [String(p._id), p]));
  const prodBy = new Map(products.map((p) => [String(p._id), p]));
  const items = cycles.map((c) => {
    const id = String(c._id);
    const mine = costs.filter((x) => String(x.cropCycleId) === id && !(x.expenseId && voided.has(String(x.expenseId))));
    const inputs = mine.filter((x) => x.kind === 'material').reduce((a, x) => a + x.amountMinor, 0);
    const labour = mine.filter((x) => x.kind === 'labour').reduce((a, x) => a + x.amountMinor, 0);
    const byHead: Record<string, number> = {};
    for (const x of mine.filter((y) => y.kind === 'expense')) byHead[x.category ?? 'other'] = (byHead[x.category ?? 'other'] ?? 0) + x.amountMinor;
    const other = Object.values(byHead).reduce((a, b) => a + b, 0);
    const own = crop.get(id)!;
    const isOwn = (l: { productId?: unknown }) => own.has(String(l.productId));
    let gross = 0, grossQty = 0, returned = 0, returnedQty = 0;
    for (const s of sales.filter((x) => String(x.cycleId) === id)) {
      const inv = invBy.get(String(s.invoiceId));
      if (!inv) continue;
      for (const l of inv.lines.filter(isOwn)) { gross += l.taxableMinor ?? 0; grossQty += l.qtyMilli ?? 0; }
      for (const cn of credits.filter((x) => String(x.originalInvoiceId) === String(s.invoiceId))) for (const l of cn.lines.filter(isOwn)) { returned += l.taxableMinor ?? 0; returnedQty += l.qtyMilli ?? 0; }
    }
    const revenue = gross - returned;
    const soldQty = grossQty - returnedQty;
    const h = harvests.find((x) => String(x._id) === id);
    const harvestedQty = h?.q ?? 0;
    const cost = inputs + labour + other;
    const unsoldQty = Math.max(0, harvestedQty - soldQty);
    const unsoldValue = harvestedQty > 0 ? Math.round((cost * unsoldQty) / harvestedQty) : 0;
    const acres = c.areaMilliAcres / 1000;
    return {
      _id: c._id, number: c.number, crop: c.crop, variety: c.variety, season: c.season, status: c.status, sowingDate: c.sowingDate, expectedHarvestDate: c.expectedHarvestDate,
      plot: plotBy.get(String(c.plotId)), areaMilliAcres: c.areaMilliAcres, produce: c.produceProductId ? prodBy.get(String(c.produceProductId)) : undefined,
      harvestedMilli: harvestedQty, expectedYieldMilli: c.expectedYieldMilli, soldMilli: soldQty, grossSalesMinor: gross, returnsMinor: returned, revenueMinor: revenue,
      avgPriceMinor: soldQty > 0 ? Math.round((revenue * 1000) / soldQty) : null,
      inputsMinor: inputs, labourMinor: labour, expensesMinor: other, expenseHeads: byHead, costMinor: cost, profitMinor: revenue - cost,
      unsoldMilli: unsoldQty, unsoldValueMinor: unsoldValue,
      yieldPerAcreMilli: acres ? Math.round(harvestedQty / acres) : 0, costPerAcreMinor: acres ? Math.round(cost / acres) : 0,
    };
  });
  const totals = items.reduce((t, x) => ({ revenueMinor: t.revenueMinor + x.revenueMinor, returnsMinor: t.returnsMinor + x.returnsMinor, costMinor: t.costMinor + x.costMinor, profitMinor: t.profitMinor + x.profitMinor, unsoldValueMinor: t.unsoldValueMinor + x.unsoldValueMinor }), { revenueMinor: 0, returnsMinor: 0, costMinor: 0, profitMinor: 0, unsoldValueMinor: 0 });
  res.json({ items, totals, heads: Object.fromEntries(Object.entries(FARM_EXPENSE).map(([k, v]) => [k, v.label])) });
});

void Customer;
