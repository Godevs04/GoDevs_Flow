import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, dateRange, uid } from '../../lib/list';
import { once } from '../../lib/once';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, uuid, optStr, PAY_METHOD, qtyMilli } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { productOut } from '../catalog/product-view';
import { createReceipt, findReceiptByKey } from '../purchasing/purchase.service';
import { auditSeparate, separateFrom } from '../purchasing/purchasing.routes';
import { createSale, quoteSale } from '../sales/sales.service';
import { reverseSource } from '../accounting/ledger.service';
import { actor, issueStock, PACK_ACCOUNTS, receiveProduce, recordExpense, returnIssuedStock, takeBackReceivedStock, voidedExpenseIds, voidProjectExpense } from '../projects/costing';
import { costOut, reversalColumns, sourceColumns } from '../projects/views';
import { findHarvest, findInput, HARVEST_INCLUDE, harvestOut, INPUT_INCLUDE, inputOut } from './views';

export const agricultureRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const idemKey = (req: Request) => req.get('idempotency-key')?.slice(0, 80) || undefined;
const day = (s: string) => new Date(`${s}T12:00:00`);
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });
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

const CYCLE_STATUS = ['planned', 'growing', 'harvesting', 'closed', 'failed'] as const;

async function loadCycle(req: Request, id: string) {
  const c = await db().cropCycle.findFirst({ where: { id, ...branchScope(req) } });
  if (!c) throw notFound('Crop cycle');
  return c;
}
function assertActive(c: { status: string; number: string }) {
  if (['closed', 'failed'].includes(c.status)) throw new AppError('INVALID_STATE', `Crop cycle ${c.number} is ${c.status}`);
}
async function visibleCycleIds(req: Request) {
  return (await db().cropCycle.findMany({ where: branchScope(req), select: { id: true } })).map((c) => c.id);
}
function wantedCycles(req: Request, ids: string[]) {
  const want = uid(req.query.cycleId);
  return want ? (ids.includes(want) ? want : { in: [] as string[] }) : { in: ids };
}

// ---------------------------------------------------------------- plots and crop cycles

agricultureRouter.get('/agriculture/overview', requirePermission('agriculture.cycle.view'), async (req, res) => {
  const [plots, cycles, warehouses] = await Promise.all([
    db().plot.findMany({ where: { ...branchScope(req), archivedAt: null }, orderBy: { code: 'asc' } }),
    db().cropCycle.findMany({ where: branchScope(req), orderBy: { sowingDate: 'desc' }, take: 500 }),
    db().warehouse.findMany({ where: { ...branchScope(req), archivedAt: null }, select: { id: true, name: true, code: true, branchId: true }, orderBy: { name: 'asc' } }),
  ]);
  const ids = cycles.map((c) => c.id);
  const [harvested, products] = await Promise.all([
    db().harvest.groupBy({ by: ['cycleId'], where: { cycleId: { in: ids }, status: 'posted' }, _sum: { qtyMilli: true }, _max: { date: true } }),
    db().product.findMany({ where: { id: { in: cycles.map((c) => c.produceProductId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, unit: true } }),
  ]);
  const prodBy = new Map(products.map((p) => [p.id, p]));
  res.json({
    plots, warehouses,
    cycles: cycles.map((c) => {
      const h = harvested.find((x) => x.cycleId === c.id);
      return { ...c, produce: c.produceProductId ? prodBy.get(c.produceProductId) ?? null : null, harvestedMilli: Number(h?._sum.qtyMilli ?? 0), lastHarvest: h?._max.date ?? null };
    }),
    expenseHeads: Object.entries(FARM_EXPENSE).map(([key, v]) => ({ key, label: v.label })),
  });
});

const plotSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, 'Letters, digits and dashes'), name: z.string().trim().min(2).max(80), branchId: uuid,
  village: optStr(80), surveyNo: optStr(40), areaMilliAcres: z.number().int().positive('Enter the area').max(100_000_000), soil: optStr(40),
  irrigation: z.enum(['borewell', 'canal', 'drip', 'sprinkler', 'rainfed', 'open_well']).default('borewell'), tenure: z.enum(['owned', 'leased']).default('owned'),
});

agricultureRouter.post('/agriculture/plots', requirePermission('agriculture.plot.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(plotSchema, req.body);
  if (!(await db().branch.findFirst({ where: { id: input.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Farm');
  try {
    const p = await db().plot.create({ data: input });
    await audit(req, { action: 'plot.created', entity: 'plot', entityId: p.id, summary: `Plot ${p.code} — ${p.name} (${(input.areaMilliAcres / 1000).toFixed(2)} acres)` });
    res.status(201).json(p);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Plot code ${input.code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  }
});

agricultureRouter.patch('/agriculture/plots/:id', requirePermission('agriculture.plot.manage'), async (req, res) => {
  const input = parsePatch(plotSchema.omit({ code: true, branchId: true }).partial().extend({ archived: z.boolean().optional() }), req.body);
  const { archived, ...rest } = input;
  const data: Prisma.PlotUpdateManyMutationInput = { ...rest };
  if (archived !== undefined) data.archivedAt = archived ? new Date() : null;
  const id = idParam(req, 'id', 'Plot');
  const r = await db().plot.updateMany({ where: { id, ...branchScope(req) }, data });
  if (r.count !== 1) throw notFound('Plot');
  res.json(await db().plot.findUnique({ where: { id } }));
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
  const p = await db().product.create({ data: { name: input.name, sku, kind: 'finished_good', unit: input.unit, hsn: input.hsn, taxRate: input.taxRate, priceIncludesTax: false, salePriceMinor: input.salePriceMinor, trackInventory: true, tracking: 'none' } });
  await audit(req, { action: 'produce.created', entity: 'product', entityId: p.id, summary: `Produce item ${p.name} (GST ${(input.taxRate / 100).toFixed(2)}%)` });
  res.status(201).json(productOut(p));
});

const cycleSchema = z.object({
  plotId: uuid, warehouseId: uuid.optional(), crop: z.string().trim().min(2).max(60), variety: optStr(60),
  season: z.enum(['kharif', 'rabi', 'summer', 'annual', 'perennial']).default('kharif'), areaMilliAcres: z.number().int().positive('Enter the area').max(100_000_000),
  sowingDate: dateStr, expectedHarvestDate: dateStr.optional(), expectedYieldMilli: z.number().int().min(0).max(1e12).optional(), produceProductId: uuid.optional(), note: optStr(300),
  status: z.enum(['planned', 'growing']).default('growing'),
});

const isProduce = (id: string) => db().product.findFirst({ where: { id, trackInventory: true, kind: { not: 'service' } }, select: { id: true } });

agricultureRouter.post('/agriculture/cycles', requirePermission('agriculture.cycle.create'), async (req, res) => {
  const input = parse(cycleSchema, req.body);
  const plot = await db().plot.findFirst({ where: { id: input.plotId, ...branchScope(req), archivedAt: null } });
  if (!plot) throw notFound('Plot');
  if (input.expectedHarvestDate && input.expectedHarvestDate < input.sowingDate) throw new AppError('VALIDATION_FAILED', 'Harvest is expected before sowing', { fields: { expectedHarvestDate: 'Before sowing date' } });
  const used = (await db().cropCycle.aggregate({ where: { plotId: plot.id, status: { in: ['planned', 'growing', 'harvesting'] } }, _sum: { areaMilliAcres: true } }))._sum.areaMilliAcres ?? 0;
  if (used + input.areaMilliAcres > plot.areaMilliAcres) throw new AppError('VALIDATION_FAILED', `Only ${((plot.areaMilliAcres - used) / 1000).toFixed(2)} acres of ${plot.code} are free`, { fields: { areaMilliAcres: 'More than the free area of the plot' } });
  const wh = input.warehouseId
    ? await db().warehouse.findFirst({ where: { id: input.warehouseId, branchId: plot.branchId, archivedAt: null } })
    : await db().warehouse.findFirst({ where: { branchId: plot.branchId, archivedAt: null }, orderBy: { createdAt: 'asc' } });
  if (!wh) throw new AppError('VALIDATION_FAILED', 'Choose the farm store for inputs and produce', { fields: { warehouseId: 'Required' } });
  if (input.produceProductId && !(await isProduce(input.produceProductId))) throw notFound('Produce item');
  const branch = await db().branch.findUnique({ where: { id: plot.branchId }, select: { code: true } });
  const ctx = await ctxFrom(req);
  const c = await inTransaction(async () => {
    const number = await nextNumber('CROP', { scope: branch?.code, date: day(input.sowingDate), fyStartMonth: ctx.settings.fyStartMonth });
    return db().cropCycle.create({
      data: {
        number, plotId: plot.id, branchId: plot.branchId, warehouseId: wh.id, crop: input.crop, variety: input.variety, season: input.season, areaMilliAcres: input.areaMilliAcres,
        sowingDate: day(input.sowingDate), expectedHarvestDate: input.expectedHarvestDate ? day(input.expectedHarvestDate) : undefined, expectedYieldMilli: input.expectedYieldMilli,
        produceProductId: input.produceProductId, status: input.status, note: input.note,
      },
    });
  });
  await audit(req, { action: 'crop_cycle.created', entity: 'cropCycle', entityId: c.id, summary: `${c.number}: ${c.crop} on ${plot.code} (${(input.areaMilliAcres / 1000).toFixed(2)} acres)` });
  res.status(201).json(c);
});

const CYCLE_FLOW: Record<string, string[]> = { planned: ['growing', 'failed'], growing: ['harvesting', 'failed'], harvesting: ['growing', 'closed'], closed: [], failed: [] };

agricultureRouter.post('/agriculture/cycles/:id/status', requirePermission('agriculture.cycle.edit'), async (req, res) => {
  const c = await loadCycle(req, idParam(req, 'id', 'Crop cycle'));
  const { status, note } = parse(z.object({ status: z.enum(['growing', 'harvesting', 'closed', 'failed']), note: optStr(300) }), req.body);
  if (!CYCLE_FLOW[c.status]?.includes(status)) throw new AppError('INVALID_STATE', `A ${c.status} crop cannot move to ${status}`);
  const r = await db().cropCycle.updateMany({ where: { id: c.id, status: c.status }, data: { status, ...(status === 'closed' || status === 'failed' ? { closedAt: new Date() } : {}), ...(note ? { note } : {}) } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'The crop cycle changed; reload');
  await audit(req, { action: 'crop_cycle.status', entity: 'cropCycle', entityId: c.id, summary: `${c.number} → ${status}` });
  res.json(await db().cropCycle.findUnique({ where: { id: c.id } }));
});

agricultureRouter.patch('/agriculture/cycles/:id', requirePermission('agriculture.cycle.edit'), async (req, res) => {
  const c = await loadCycle(req, idParam(req, 'id', 'Crop cycle'));
  assertActive(c);
  const input = parse(z.object({ variety: optStr(60), expectedHarvestDate: dateStr.optional(), expectedYieldMilli: z.number().int().min(0).max(1e12).optional(), produceProductId: uuid.optional(), note: optStr(300) }), req.body);
  if (input.produceProductId && !(await isProduce(input.produceProductId))) throw notFound('Produce item');
  const out = await db().cropCycle.update({
    where: { id: c.id },
    data: { variety: input.variety, expectedYieldMilli: input.expectedYieldMilli, produceProductId: input.produceProductId, note: input.note, ...(input.expectedHarvestDate ? { expectedHarvestDate: day(input.expectedHarvestDate) } : {}) },
  });
  res.json(out);
});

// ---------------------------------------------------------------- inputs applied (stock issue costed to the cycle)

agricultureRouter.get('/agriculture/inputs', requirePermission('agriculture.input.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const items = await db().inputApplication.findMany({ where: { cycleId: wantedCycles(req, ids), ...dateRange(req) }, include: INPUT_INCLUDE, orderBy: { date: 'desc' }, take: 300 });
  const cycles = new Map((await db().cropCycle.findMany({ where: { id: { in: items.map((i) => i.cycleId) } }, select: { id: true, number: true, crop: true } })).map((c) => [c.id, c]));
  res.json({ items: items.map((i) => ({ ...inputOut(i), cycle: cycles.get(i.cycleId) })) });
});

agricultureRouter.post('/agriculture/inputs', requirePermission('agriculture.input.create'), async (req, res) => {
  const input = parse(z.object({
    cycleId: uuid, date: dateStr.optional(), warehouseId: uuid.optional(), note: optStr(300),
    method: z.enum(['basal', 'top_dressing', 'spray', 'drip', 'seed_treatment', 'sowing', 'other']).default('other'),
    lines: z.array(z.object({ productId: uuid, qtyMilli })).min(1, 'Add the inputs applied').max(50),
  }), req.body);
  const c = await loadCycle(req, input.cycleId);
  assertActive(c);
  const key = idemKey(req);
  // The cost row carries the idempotency key; it points at the application it was booked for.
  const prior = async () => {
    const cost = key ? await db().projectCost.findFirst({ where: { idempotencyKey: key }, select: { sourceId: true } }) : null;
    return cost?.sourceId ? findInput({ id: cost.sourceId }) : null;
  };
  const done = await prior();
  if (done) return void res.status(201).json(inputOut(done));
  const warehouseId = input.warehouseId ?? c.warehouseId;
  if (!(await db().warehouse.findFirst({ where: { id: warehouseId, branchId: c.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Farm store');
  const date = input.date ? day(input.date) : new Date();
  notFuture(date);
  if (+date < +c.sowingDate - 60 * 86_400_000) throw new AppError('VALIDATION_FAILED', 'This date is long before the crop was sown', { fields: { date: 'Before sowing' } });
  const branch = await db().branch.findUnique({ where: { id: c.branchId }, select: { code: true } });
  const ctx = await ctxFrom(req);
  const app = await inTransaction(async () => {
    const number = await nextNumber('INP', { scope: branch?.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'input_application', id, number };
    const r = await issueStock(ctx, { warehouseId, lines: input.lines, ref, reason: `${c.number} ${c.crop} — ${input.method.replace('_', ' ')}`, debitAccount: PACK_ACCOUNTS.farmInputs.code, memo: `Farm inputs applied to ${c.number} ${c.crop} (${number})`, date });
    const x = await db().inputApplication.create({
      data: {
        id, number, cycleId: c.id, plotId: c.plotId, branchId: c.branchId, warehouseId, date, method: input.method, valueMinor: r.valueMinor, note: input.note, createdBy: ctx.userId,
        lines: { create: r.lines.map((l, i) => ({ lineNo: i + 1, productId: l.productId, name: l.name, sku: l.sku, unit: l.unit, qtyMilli: l.qtyMilli, unitCostMinor: l.unitCostMinor, valueMinor: l.valueMinor })) },
      },
      include: INPUT_INCLUDE,
    });
    await db().projectCost.create({
      data: {
        cropCycleId: c.id, kind: 'material', category: 'inputs', date, amountMinor: r.valueMinor, ...sourceColumns(ref), idempotencyKey: key, createdBy: ctx.userId,
        description: r.lines.map((l) => `${l.name} ${l.qtyMilli / 1000} ${l.unit ?? ''}`.trim()).join(', ').slice(0, 300),
      },
    });
    return x;
  }).catch(async (e: unknown) => {
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'farm.input_applied', entity: 'cropCycle', entityId: c.id, summary: `${app.number}: ${app.lines.length} input(s) on ${c.number}` });
  res.status(201).json(inputOut(app));
});

/** Reverses an input application: the inputs go back into the store at the cost they left with, the journal is reversed and the crop cost dropped. */
agricultureRouter.post('/agriculture/inputs/:id/reverse', requirePermission('agriculture.input.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await findInput({ id: idParam(req, 'id', 'Input application') });
  if (!x) throw notFound('Input application');
  const c = await loadCycle(req, x.cycleId);
  assertActive(c);
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().inputApplication.updateMany({ where: { id: x.id, status: 'posted' }, data: { status: 'reversed', ...reversalColumns(actor(ctx), reason) } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    await returnIssuedStock(ctx, { warehouseId: x.warehouseId, lines: x.lines, ref: { kind: 'input_application_reversal', id: x.id, number: x.number }, reason: `Reversal of ${x.number}: ${reason}` });
    await reverseSource(ctx, x.id, `Reversal of input application ${x.number}: ${reason}`);
    await db().projectCost.updateMany({ where: { sourceId: x.id, status: 'posted' }, data: { status: 'void' } });
    return (await findInput({ id: x.id }))!;
  });
  await audit(req, { action: 'farm.input_reversed', entity: 'cropCycle', entityId: c.id, summary: `${x.number} reversed (${c.number}): ${reason}` });
  res.json(inputOut(out));
});

// ---------------------------------------------------------------- farm expenses (accounting expenses costed to the cycle)

agricultureRouter.get('/agriculture/expenses', requirePermission('agriculture.input.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const rows = await db().projectCost.findMany({ where: { cropCycleId: wantedCycles(req, ids), kind: { in: ['expense', 'labour'] }, ...dateRange(req) }, orderBy: { date: 'desc' }, take: 400 });
  const voided = await voidedExpenseIds(rows.map((r) => r.expenseId));
  const [cycles, equipment, accounts] = await Promise.all([
    db().cropCycle.findMany({ where: { id: { in: rows.map((r) => r.cropCycleId).filter((x): x is string => Boolean(x)) } }, select: { id: true, number: true, crop: true } }),
    db().equipment.findMany({ where: { id: { in: rows.map((r) => r.equipmentId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, code: true } }),
    db().account.findMany({ where: { type: 'expense', archivedAt: null, OR: [{ subtype: null }, { subtype: { not: 'payroll' } }] }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
  ]);
  const cy = new Map(cycles.map((c) => [c.id, c]));
  const eq = new Map(equipment.map((e) => [e.id, e]));
  res.json({
    items: rows.map((r) => ({
      ...costOut(r), status: r.expenseId && voided.has(r.expenseId) ? 'void' : r.status,
      cycle: r.cropCycleId ? cy.get(r.cropCycleId) : undefined, equipment: r.equipmentId ? eq.get(r.equipmentId) : undefined,
    })),
    heads: Object.entries(FARM_EXPENSE).map(([key, v]) => ({ key, label: v.label, account: v.account })), accounts,
  });
});

agricultureRouter.post('/agriculture/expenses', requirePermission('agriculture.input.create'), async (req, res) => {
  const input = parse(z.object({
    cycleId: uuid, date: dateStr, head: z.enum(Object.keys(FARM_EXPENSE) as [string, ...string[]]), accountId: uuid.optional(), equipmentId: uuid.optional(),
    payee: optStr(120), amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), taxMinor: minor.default(0), method: z.enum(['cash', 'bank', 'upi', 'card', 'other']), reference: optStr(80), note: optStr(300),
  }), req.body);
  const c = await loadCycle(req, input.cycleId);
  assertActive(c);
  notFuture(day(input.date));
  const key = idemKey(req);
  const prior = () => (key ? db().projectCost.findFirst({ where: { idempotencyKey: key } }) : null);
  const done = await prior();
  if (done) return void res.status(201).json(costOut(done));
  const head = FARM_EXPENSE[input.head]!;
  const eq = input.equipmentId ? await db().equipment.findFirst({ where: { id: input.equipmentId, branchId: c.branchId }, select: { id: true, name: true } }) : null;
  if (input.equipmentId && !eq) throw notFound('Equipment');
  const ctx = await ctxFrom(req);
  const cost = await inTransaction(async () => {
    const { expense } = await recordExpense(ctx, {
      date: input.date, accountId: input.accountId, accountCode: input.accountId ? undefined : head.account, payee: input.payee, amountMinor: input.amountMinor, taxMinor: input.taxMinor,
      method: input.method, reference: input.reference, branchId: c.branchId, note: `${c.number} ${c.crop} — ${head.label}${eq ? ` (${eq.name})` : ''}${input.note ? ` — ${input.note}` : ''}`,
    });
    return db().projectCost.create({
      data: {
        cropCycleId: c.id, kind: head.kind, category: input.head, date: expense.date, amountMinor: input.amountMinor - input.taxMinor, description: [input.payee, input.note].filter(Boolean).join(' — ') || head.label,
        ...sourceColumns({ kind: 'expense', id: expense.id, number: expense.number }), expenseId: expense.id, equipmentId: eq?.id, idempotencyKey: key, createdBy: ctx.userId,
      },
    });
  }).catch(async (e: unknown) => {
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'farm.expense', entity: 'cropCycle', entityId: c.id, summary: `${c.number}: ${head.label} ₹${(input.amountMinor / 100).toFixed(2)} (${cost.sourceNumber ?? ''})` });
  res.status(201).json(costOut(cost));
});

agricultureRouter.post('/agriculture/expenses/:id/void', requirePermission('accounting.expense.void'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const ctx = await ctxFrom(req);
  const c = await inTransaction(() => voidProjectExpense(ctx, idParam(req, 'id', 'Expense'), { cropCycleId: { in: ids } }));
  await audit(req, { action: 'farm.expense_voided', entity: 'cropCycle', entityId: c.cropCycleId ?? undefined, summary: `Farm expense ${c.source?.number ?? ''} voided` });
  res.json(c);
});

// ---------------------------------------------------------------- equipment

/** Machines belong to a farm (branch); people see the machines of the farms they can access. */
agricultureRouter.get('/agriculture/equipment', requirePermission('agriculture.plot.view'), async (req, res) => {
  const items = await db().equipment.findMany({ where: branchScope(req), orderBy: { code: 'asc' } });
  const costs = await db().projectCost.groupBy({ by: ['equipmentId'], where: { equipmentId: { in: items.map((i) => i.id) }, status: 'posted' }, _sum: { amountMinor: true }, _count: { _all: true } });
  res.json({
    items: items.map((e) => {
      const c = costs.find((x) => x.equipmentId === e.id);
      return { ...e, runningCostMinor: Number(c?._sum.amountMinor ?? 0), entries: c?._count._all ?? 0 };
    }),
  });
});

const equipmentSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, 'Letters, digits and dashes'), name: z.string().trim().min(2).max(80),
  kind: z.enum(['tractor', 'power_tiller', 'sprayer', 'pump', 'harvester', 'boiler', 'polisher', 'vehicle', 'other']).default('other'), branchId: uuid,
  ownership: z.enum(['owned', 'hired']).default('owned'), purchaseDate: dateStr.optional(), costMinor: minor.optional(), note: optStr(200),
});

agricultureRouter.post('/agriculture/equipment', requirePermission('agriculture.plot.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(equipmentSchema, req.body);
  if (!(await db().branch.findFirst({ where: { id: input.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Farm');
  try {
    const e = await db().equipment.create({ data: { ...input, purchaseDate: input.purchaseDate ? day(input.purchaseDate) : undefined } });
    res.status(201).json(e);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Equipment code ${input.code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  }
});

agricultureRouter.patch('/agriculture/equipment/:id', requirePermission('agriculture.plot.manage'), async (req, res) => {
  const input = parse(z.object({ status: z.enum(['in_use', 'idle', 'under_repair', 'disposed']).optional(), note: optStr(200), name: z.string().trim().min(2).max(80).optional() }), req.body);
  const id = idParam(req, 'id', 'Equipment');
  const r = await db().equipment.updateMany({ where: { id, ...branchScope(req) }, data: input });
  if (r.count !== 1) throw notFound('Equipment');
  res.json(await db().equipment.findUnique({ where: { id } }));
});

// ---------------------------------------------------------------- harvests (produce into stock)

agricultureRouter.get('/agriculture/harvests', requirePermission('agriculture.harvest.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const items = await db().harvest.findMany({ where: { cycleId: wantedCycles(req, ids), ...dateRange(req) }, include: HARVEST_INCLUDE, orderBy: { date: 'desc' }, take: 300 });
  const cycles = new Map((await db().cropCycle.findMany({ where: { id: { in: items.map((i) => i.cycleId) } }, select: { id: true, number: true, crop: true, plotId: true } })).map((c) => [c.id, c]));
  res.json({ items: items.map((i) => ({ ...harvestOut(i), cycle: cycles.get(i.cycleId) })) });
});

agricultureRouter.post('/agriculture/harvests', requirePermission('agriculture.harvest.create'), async (req, res) => {
  const input = parse(z.object({
    cycleId: uuid, date: dateStr.optional(), note: optStr(300),
    lines: z.array(z.object({ productId: uuid, grade: optStr(20), qtyMilli, unitCostMinor: minor.optional() })).min(1, 'Enter the quantity harvested').max(20),
  }), req.body);
  const c = await loadCycle(req, input.cycleId);
  assertActive(c);
  if (c.status === 'planned') throw new AppError('INVALID_STATE', 'This crop has not been sown yet');
  const date = input.date ? day(input.date) : new Date();
  notFuture(date);
  if (+date < +c.sowingDate) throw new AppError('VALIDATION_FAILED', 'Harvest cannot be before sowing', { fields: { date: 'Before sowing' } });
  const key = idemKey(req);
  const prior = () => (key ? findHarvest({ idempotencyKey: key }) : null);
  const done = await prior();
  if (done) return void res.status(201).json(harvestOut(done));
  const ctx = await ctxFrom(req);
  if (input.lines.some((l) => l.unitCostMinor) && !ctx.can('agriculture.report.view')) throw new AppError('FORBIDDEN', 'You cannot set stock values', { permission: 'agriculture.report.view' });
  const branch = await db().branch.findUnique({ where: { id: c.branchId }, select: { code: true } });
  const h = await inTransaction(async () => {
    const number = await nextNumber('HRV', { scope: branch?.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const id = newId();
    const ref = { kind: 'harvest', id, number };
    const r = await receiveProduce(ctx, { warehouseId: c.warehouseId, lines: input.lines, ref, memo: `Harvest ${number} — ${c.number} ${c.crop}`, date });
    const qty = r.lines.reduce((a, l) => a + l.qtyMilli, 0);
    const x = await db().harvest.create({
      data: {
        id, number, cycleId: c.id, plotId: c.plotId, branchId: c.branchId, warehouseId: c.warehouseId, date, qtyMilli: qty, valueMinor: r.valueMinor, note: input.note, idempotencyKey: key, createdBy: ctx.userId,
        lines: { create: r.lines.map((l, i) => ({ lineNo: i + 1, productId: l.productId, name: l.name, unit: l.unit, grade: l.grade, qtyMilli: l.qtyMilli, unitCostMinor: l.unitCostMinor, valueMinor: l.valueMinor })) },
      },
      include: HARVEST_INCLUDE,
    });
    if (c.status === 'growing') await db().cropCycle.updateMany({ where: { id: c.id, status: 'growing' }, data: { status: 'harvesting' } });
    return x;
  }).catch(async (e: unknown) => {
    const first = isDuplicateKey(e) ? await prior() : null;
    if (first) return first;
    throw e;
  });
  await audit(req, { action: 'farm.harvested', entity: 'cropCycle', entityId: c.id, summary: `${h.number}: ${(Number(h.qtyMilli) / 1000).toLocaleString('en-IN')} harvested from ${c.number} ${c.crop}` });
  res.status(201).json(harvestOut(h));
});

/**
 * Reverses a harvest entered in error. Only while the harvested stock is still in the farm store: the
 * quantity is taken back out, any book value moved into stock is reversed. Sold or moved produce must be
 * handled through its own documents first.
 */
agricultureRouter.post('/agriculture/harvests/:id/reverse', requirePermission('agriculture.harvest.void'), async (req, res) => {
  const { reason } = parse(reasonSchema, req.body);
  const x = await findHarvest({ id: idParam(req, 'id', 'Harvest') });
  if (!x) throw notFound('Harvest');
  const c = await loadCycle(req, x.cycleId);
  assertActive(c);
  const ctx = await ctxFrom(req);
  const out = await inTransaction(async () => {
    const r = await db().harvest.updateMany({ where: { id: x.id, status: 'posted' }, data: { status: 'reversed', ...reversalColumns(actor(ctx), reason) } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', `${x.number} is already reversed`);
    try {
      await takeBackReceivedStock(ctx, { warehouseId: x.warehouseId, lines: x.lines, ref: { kind: 'harvest_reversal', id: x.id, number: x.number }, reason: `Reversal of ${x.number}: ${reason}` });
    } catch (e) {
      if (e instanceof AppError && e.code === 'INSUFFICIENT_STOCK') throw new AppError('INVALID_STATE', `The produce from ${x.number} is no longer all in the store (sold or moved); it cannot be reversed`, e.details);
      throw e;
    }
    await reverseSource(ctx, x.id, `Reversal of harvest ${x.number}: ${reason}`);
    // A cycle with no harvest left goes back to growing.
    if (c.status === 'harvesting' && !(await db().harvest.findFirst({ where: { cycleId: c.id, status: 'posted' }, select: { id: true } }))) {
      await db().cropCycle.updateMany({ where: { id: c.id, status: 'harvesting' }, data: { status: 'growing' } });
    }
    return (await findHarvest({ id: x.id }))!;
  });
  await audit(req, { action: 'farm.harvest_reversed', entity: 'cropCycle', entityId: c.id, summary: `${x.number} reversed (${c.number}): ${reason}` });
  res.json(harvestOut(out));
});

// ---------------------------------------------------------------- produce sales (GST invoice) and farmer procurement (goods receipt)

/** The produce items of each crop cycle: its produce item plus anything harvested from it. */
async function cropProducts(cycles: { id: string; produceProductId: string | null }[]) {
  const lines = await db().harvestLine.findMany({ where: { harvest: { cycleId: { in: cycles.map((c) => c.id) }, status: 'posted' } }, select: { productId: true, harvest: { select: { cycleId: true } } } });
  return new Map(cycles.map((c) => [c.id, new Set([
    ...(c.produceProductId ? [c.produceProductId] : []),
    ...lines.filter((l) => l.harvest.cycleId === c.id).map((l) => l.productId),
  ])]));
}

agricultureRouter.get('/agriculture/sales', requirePermission('agriculture.harvest.view'), async (req, res) => {
  const ids = await visibleCycleIds(req);
  const want = uid(req.query.cycleId);
  const where: Prisma.CropSaleWhereInput = want ? { cycleId: ids.includes(want) ? want : { in: [] } } : { OR: [{ cycleId: { in: ids } }, { cycleId: null }] };
  const items = await db().cropSale.findMany({ where: { ...where, ...dateRange(req) }, orderBy: { date: 'desc' }, take: 300 });
  const [invoices, cycles] = await Promise.all([
    db().salesInvoice.findMany({ where: { id: { in: items.map((i) => i.invoiceId) } }, select: { id: true, status: true, balanceMinor: true, branchId: true } }),
    db().cropCycle.findMany({ where: { id: { in: items.map((i) => i.cycleId).filter((x): x is string => Boolean(x)) } }, select: { id: true, number: true, crop: true } }),
  ]);
  const invBy = new Map(invoices.map((i) => [i.id, i]));
  const cyBy = new Map(cycles.map((c) => [c.id, c]));
  res.json({ items: items.map((s) => ({ ...s, invoice: invBy.get(s.invoiceId), cycle: s.cycleId ? cyBy.get(s.cycleId) : undefined })) });
});

const saleSchema = z.object({
  branchId: uuid, warehouseId: uuid, customerId: uuid.optional(), newCustomer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20), gstin: optStr(15) }).optional(),
  cycleId: uuid.optional(), lines: z.array(z.object({ productId: uuid, qtyMilli, unitPriceMinor: minor })).min(1, 'Add the produce sold').max(30),
  payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), notes: optStr(300), preview: z.boolean().optional(),
});

/** Sells produce from the farm store with a GST invoice through the standard billing service; the sale is attributed to a crop cycle for its P&L. */
agricultureRouter.post('/agriculture/sales', requirePermission('agriculture.sale.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(saleSchema, req.body);
  if (!(await db().warehouse.findFirst({ where: { id: input.warehouseId, branchId: input.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Farm store');
  const cycle = input.cycleId ? await loadCycle(req, input.cycleId) : null;
  const lines = input.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor }));
  const ctx = await ctxFrom(req);
  if (input.preview) return void res.json(await quoteSale(ctx, { branchId: input.branchId, customerId: input.customerId, lines }));
  if (!input.customerId && !input.newCustomer) throw new AppError('VALIDATION_FAILED', 'Choose the buyer', { fields: { customerId: 'Required' } });
  const key = idemKey(req);
  const { sale, inv } = await inTransaction(async () => {
    const sale = await createSale(ctx, {
      branchId: input.branchId, warehouseId: input.warehouseId, customerId: input.customerId, newCustomer: input.newCustomer, lines, payments: input.payments, trustedPrices: true, idempotencyKey: key,
      notes: [cycle ? `${cycle.crop} — ${cycle.number}` : 'Farm produce', input.notes].filter(Boolean).join(' · '), source: { kind: 'produce_sale', id: cycle?.id, number: cycle?.number },
    });
    // Read the invoice back as stored (columns, not the API shape) for the crop attribution.
    const inv = (await db().salesInvoice.findUnique({ where: { id: sale.id }, include: { lines: { select: { productId: true, qtyMilli: true, taxableMinor: true } } } }))!;
    if (!(await db().cropSale.findFirst({ where: { invoiceId: inv.id }, select: { id: true } }))) {
      const crop = cycle ? (await cropProducts([cycle])).get(cycle.id)! : null;
      const mine = crop ? inv.lines.filter((l) => l.productId && crop.has(l.productId)) : inv.lines;
      await db().cropSale.create({
        data: {
          cycleId: cycle?.id, invoiceId: inv.id, invoiceNumber: inv.number, date: inv.date, customerName: inv.customerName,
          qtyMilli: mine.reduce((a, l) => a + l.qtyMilli, 0), taxableMinor: mine.reduce((a, l) => a + l.taxableMinor, 0), totalMinor: inv.totalMinor,
        },
      });
    }
    return { sale, inv };
  });
  await audit(req, { action: 'farm.produce_sold', entity: 'salesInvoice', entityId: inv.id, summary: `Produce sale ${inv.number} ₹${(inv.totalMinor / 100).toFixed(2)}${cycle ? ` (${cycle.number})` : ''}` });
  res.status(201).json(sale);
});

agricultureRouter.get('/agriculture/procurements', requirePermission('agriculture.harvest.view'), async (req, res) => {
  const rows = await db().purchaseReceipt.findMany({
    where: { ...branchScope(req), kind: 'receipt', supplierInvoiceNo: { startsWith: 'FP/' }, ...dateRange(req) },
    include: { lines: { orderBy: { lineNo: 'asc' } } }, orderBy: { date: 'desc' }, take: 300,
  });
  res.json({
    items: rows.map((r) => ({
      id: r.id, number: r.number, date: r.date, supplier: { name: r.supplierName ?? undefined, phone: r.supplierPhone ?? undefined, gstin: r.supplierGstin ?? undefined, stateCode: r.supplierStateCode ?? undefined },
      supplierInvoiceNo: r.supplierInvoiceNo, lines: r.lines, totalMinor: r.totalMinor, paidMinor: r.paidMinor, balanceMinor: r.balanceMinor, note: r.note,
    })),
  });
});

/**
 * Buys produce from a farmer through the purchasing flow (goods receipt and supplier ledger). The farmer is
 * created as a supplier on the fly; the procurement slip number is the bill reference.
 */
agricultureRouter.post('/agriculture/procurements', requirePermission('agriculture.procurement.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: uuid, warehouseId: uuid, supplierId: uuid.optional(), farmer: z.object({ name: z.string().trim().min(2).max(120), phone: optStr(20), village: optStr(60) }).optional(),
    lines: z.array(z.object({ productId: uuid, qtyMilli, unitPriceMinor: minor, grade: optStr(20) })).min(1, 'Add the produce bought').max(30),
    paid: z.object({ method: z.enum(['cash', 'bank', 'upi']), amountMinor: minor }).optional(), note: optStr(300), separateFrom,
  }), req.body);
  if (!input.supplierId && !input.farmer) throw new AppError('VALIDATION_FAILED', 'Choose or enter the farmer', { fields: { supplierId: 'Required' } });
  if (!(await db().warehouse.findFirst({ where: { id: input.warehouseId, branchId: input.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Store');
  const ctx = await ctxFrom(req);
  const { row: rc, replayed } = await once(req, findReceiptByKey, async (idempotencyKey) => {
    let supplierId = input.supplierId;
    let alikeSupplierIds: string[] = [];
    if (!supplierId) {
      // One new farmer at a time: two people typing the same farmer meet here, and the second finds what the first saved.
      await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`farmers:${req.auth!.organizationId}`}, 0))::text`);
      const existing = input.farmer!.phone ? await db().supplier.findFirst({ where: { phone: input.farmer!.phone }, select: { id: true } }) : null;
      if (existing) supplierId = existing.id;
      else {
        // Without a phone number a namesake cannot be told from the same farmer, so what they brought is compared.
        const namesakes = await db().supplier.findMany({ where: { name: { equals: input.farmer!.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true, phone: true } });
        alikeSupplierIds = namesakes.filter((s) => !s.phone || !input.farmer!.phone).map((s) => s.id);
        const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { address: true } });
        const state = (branch?.address as { state?: string } | null)?.state;
        const s = await db().supplier.create({ data: { name: input.farmer!.name, phone: input.farmer!.phone, address: { city: input.farmer!.village, state }, notes: 'Farmer (produce supplier)' } });
        supplierId = s.id;
      }
    }
    const number = await nextNumber('FP', { fyStartMonth: ctx.settings.fyStartMonth });
    const grades = input.lines.filter((l) => l.grade).map((l) => l.grade).join(', ');
    return createReceipt(ctx, {
      supplierId, branchId: input.branchId, warehouseId: input.warehouseId, supplierInvoiceNo: number, supplierInvoiceDate: new Date().toISOString().slice(0, 10),
      lines: input.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor })),
      paid: input.paid && input.paid.amountMinor > 0 ? input.paid : undefined, note: ['Farmer procurement', grades ? `grade ${grades}` : '', input.note].filter(Boolean).join(' · '), idempotencyKey, separateFrom: input.separateFrom, farmGate: true, alikeSupplierIds,
    });
  });
  const stored = await db().purchaseReceipt.findUnique({ where: { id: rc.id }, select: { id: true, number: true, supplierInvoiceNo: true, supplierName: true } });
  if (!replayed) {
    await audit(req, { action: 'farm.procured', entity: 'purchaseReceipt', entityId: rc.id, summary: `Farmer procurement ${stored?.supplierInvoiceNo ?? ''} (${stored?.number ?? ''}) from ${stored?.supplierName ?? ''}` });
    await auditSeparate(req, rc, input.separateFrom);
  }
  res.status(201).json(rc);
});

// ---------------------------------------------------------------- crop-cycle P&L

type InvLines = { lines: { productId: string | null; qtyMilli: number; taxableMinor: number }[] };

/**
 * Crop-cycle P&L. Revenue counts only the crop's own produce lines on its sale invoices, less credit
 * notes (returns) against them. Unsold harvested stock is shown at cost (the crop's cost per unit
 * harvested), separately from the realised profit.
 */
agricultureRouter.get('/agriculture/pnl', requirePermission('agriculture.report.view'), async (req, res) => {
  const where: Prisma.CropCycleWhereInput = { ...branchScope(req) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((s): s is (typeof CYCLE_STATUS)[number] => (CYCLE_STATUS as readonly string[]).includes(s)) };
  const cycles = await db().cropCycle.findMany({ where, orderBy: { sowingDate: 'desc' }, take: 300 });
  const ids = cycles.map((c) => c.id);
  const lineSelect = { select: { productId: true, qtyMilli: true, taxableMinor: true } } as const;
  const [costs, harvests, sales, plots, products, crop] = await Promise.all([
    db().projectCost.findMany({ where: { cropCycleId: { in: ids }, status: 'posted' }, select: { cropCycleId: true, kind: true, category: true, amountMinor: true, expenseId: true } }),
    db().harvest.groupBy({ by: ['cycleId'], where: { cycleId: { in: ids }, status: 'posted' }, _sum: { qtyMilli: true, valueMinor: true } }),
    db().cropSale.findMany({ where: { cycleId: { in: ids } } }),
    db().plot.findMany({ select: { id: true, code: true, name: true } }),
    db().product.findMany({ where: { id: { in: cycles.map((c) => c.produceProductId).filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, unit: true } }),
    cropProducts(cycles),
  ]);
  const voided = await voidedExpenseIds(costs.map((c) => c.expenseId));
  const invoiceIds = sales.map((s) => s.invoiceId);
  const [invoices, credits] = await Promise.all([
    db().salesInvoice.findMany({ where: { id: { in: invoiceIds }, status: { not: 'void' } }, select: { id: true, lines: lineSelect } }),
    db().salesInvoice.findMany({ where: { kind: 'credit_note', originalInvoiceId: { in: invoiceIds }, status: { not: 'void' } }, select: { originalInvoiceId: true, lines: lineSelect } }),
  ]);
  const invBy = new Map<string, InvLines>(invoices.map((i) => [i.id, i]));
  const plotBy = new Map(plots.map((p) => [p.id, p]));
  const prodBy = new Map(products.map((p) => [p.id, p]));
  const items = cycles.map((c) => {
    const mine = costs.filter((x) => x.cropCycleId === c.id && !(x.expenseId && voided.has(x.expenseId)));
    const inputs = mine.filter((x) => x.kind === 'material').reduce((a, x) => a + x.amountMinor, 0);
    const labour = mine.filter((x) => x.kind === 'labour').reduce((a, x) => a + x.amountMinor, 0);
    const byHead: Record<string, number> = {};
    for (const x of mine.filter((y) => y.kind === 'expense')) byHead[x.category ?? 'other'] = (byHead[x.category ?? 'other'] ?? 0) + x.amountMinor;
    const other = Object.values(byHead).reduce((a, b) => a + b, 0);
    const own = crop.get(c.id)!;
    const isOwn = (l: { productId: string | null }) => Boolean(l.productId && own.has(l.productId));
    let gross = 0, grossQty = 0, returned = 0, returnedQty = 0;
    for (const s of sales.filter((x) => x.cycleId === c.id)) {
      const inv = invBy.get(s.invoiceId);
      if (!inv) continue;
      for (const l of inv.lines.filter(isOwn)) { gross += l.taxableMinor; grossQty += l.qtyMilli; }
      for (const cn of credits.filter((x) => x.originalInvoiceId === s.invoiceId)) for (const l of cn.lines.filter(isOwn)) { returned += l.taxableMinor; returnedQty += l.qtyMilli; }
    }
    const revenue = gross - returned;
    const soldQty = grossQty - returnedQty;
    const h = harvests.find((x) => x.cycleId === c.id);
    const harvestedQty = Number(h?._sum.qtyMilli ?? 0);
    const cost = inputs + labour + other;
    const unsoldQty = Math.max(0, harvestedQty - soldQty);
    const unsoldValue = harvestedQty > 0 ? Math.round((cost * unsoldQty) / harvestedQty) : 0;
    const acres = c.areaMilliAcres / 1000;
    return {
      id: c.id, number: c.number, crop: c.crop, variety: c.variety, season: c.season, status: c.status, sowingDate: c.sowingDate, expectedHarvestDate: c.expectedHarvestDate,
      plot: plotBy.get(c.plotId), areaMilliAcres: c.areaMilliAcres, produce: c.produceProductId ? prodBy.get(c.produceProductId) : undefined,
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
