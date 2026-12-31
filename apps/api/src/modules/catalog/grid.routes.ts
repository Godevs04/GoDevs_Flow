/** A design with its sizes and colours in one table: stock in every place, prices and codes in bulk, copying a design, and the usual size mixes. */
import { compareSizes, compareVariants, isColourAxis, isSizeAxis, variantCodes } from '@godevsflow/shared/industry';
import { evaluate } from '@godevsflow/shared/permissions';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { jsonValue, withoutNulls } from '../../lib/json';
import { branchScope } from '../../lib/list';
import { minor, optStr, uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { assertAdvertised, dupError, nextSku, takeCodes } from './catalog.routes';
import { assertItemMrp, packMrpProblem } from './mrp';
import { assertFreeBarcode } from './packs.routes';
import { productOut, type ProductRow } from './product-view';

export const gridRouter = Router();

/** The design an item belongs to, and everything in it. Any item of the design leads here. */
export async function familyOf(id: string, status: 'active' | 'any' = 'active') {
  const found = await db().product.findUnique({ where: { id }, select: { id: true, variantGroupId: true } });
  if (!found) throw notFound('Product');
  const mainId = found.variantGroupId ?? found.id;
  const all = await db().product.findMany({ where: { OR: [{ id: mainId }, { variantGroupId: mainId }], ...(status === 'active' ? { status: 'active' as const } : {}) } });
  const main = all.find((p) => p.id === mainId) ?? (await db().product.findUnique({ where: { id: mainId } }));
  if (!main) throw notFound('Product');
  // The database gives rows in any order, and order and receipt lines are made in the order of this list.
  return { main, variants: all.filter((p) => p.id !== mainId).sort((a, b) => compareVariants(attrsOf(a), attrsOf(b)) || a.name.localeCompare(b.name)) };
}
type Attrs = Record<string, string>;
export const attrsOf = (p: { attributes: unknown }): Attrs => (p.attributes && typeof p.attributes === 'object' ? (p.attributes as Attrs) : {});

gridRouter.get('/products/:id/grid', requirePermission('catalog.product.view'), async (req, res) => {
  const { main, variants } = await familyOf(idParam(req, 'id', 'Product'));
  const places = await db().warehouse.findMany({ where: { archivedAt: null, ...branchScope(req) }, select: { id: true, name: true, branchId: true, branch: { select: { name: true } } }, orderBy: { name: 'asc' } });
  const at = { in: places.map((p) => p.id) };
  const ids = [main.id, ...variants.map((v) => v.id)];
  const [stock, reserved, holds, coming] = await Promise.all([
    db().stockBalance.groupBy({ by: ['productId', 'warehouseId'], where: { productId: { in: ids }, warehouseId: at }, _sum: { qtyMilli: true } }),
    db().reservedStock.findMany({ where: { productId: { in: ids }, warehouseId: at, qtyMilli: { gt: 0 } }, select: { productId: true, warehouseId: true, qtyMilli: true } }),
    db().stockHold.groupBy({ by: ['productId', 'warehouseId'], where: { productId: { in: ids }, warehouseId: at, status: 'open' }, _sum: { qtyMilli: true } }),
    db().stockTransferLine.findMany({ where: { productId: { in: ids }, transfer: { status: 'in_transit', toWarehouseId: at } }, select: { productId: true, qtyMilli: true, transfer: { select: { toWarehouseId: true } } } }),
  ]);
  const table = new Map<string, Map<string, { onHand: number; reserved: number; quarantined: number; inTransit: number }>>();
  const cell = (p: string, w: string) => {
    const row = table.get(p) ?? new Map<string, { onHand: number; reserved: number; quarantined: number; inTransit: number }>();
    table.set(p, row);
    const c = row.get(w) ?? { onHand: 0, reserved: 0, quarantined: 0, inTransit: 0 };
    row.set(w, c);
    return c;
  };
  for (const s of stock) cell(s.productId, s.warehouseId).onHand += Number(s._sum.qtyMilli ?? 0);
  for (const h of holds) cell(h.productId, h.warehouseId).quarantined += Number(h._sum.qtyMilli ?? 0);
  // Quarantined units are reserved as well; here they are shown on their own.
  for (const r of reserved) { const c = cell(r.productId, r.warehouseId); c.reserved = Math.max(0, Number(r.qtyMilli) - c.quarantined); }
  for (const t of coming) cell(t.productId, t.transfer.toWarehouseId).inTransit += t.qtyMilli;
  const view = (p: ProductRow) => {
    const byPlace = [...(table.get(p.id) ?? new Map())].map(([warehouseId, c]) => ({ warehouseId, ...c, free: c.onHand - c.reserved - c.quarantined }));
    const sum = (k: 'onHand' | 'reserved' | 'quarantined' | 'inTransit' | 'free') => byPlace.reduce((a, x) => a + x[k], 0);
    return { ...productOut(p), attributes: attrsOf(p), stock: { onHand: sum('onHand'), reserved: sum('reserved'), quarantined: sum('quarantined'), inTransit: sum('inTransit'), free: sum('free'), byPlace } };
  };
  const names = [...new Set(variants.flatMap((v) => Object.keys(attrsOf(v))))].sort((a, b) => Number(isSizeAxis(a)) - Number(isSizeAxis(b)) || Number(isColourAxis(b)) - Number(isColourAxis(a)));
  res.json({
    main: view(main), places,
    axes: names.map((name) => ({ name, values: [...new Set(variants.map((v) => attrsOf(v)[name]).filter((x): x is string => Boolean(x)))].sort(isSizeAxis(name) ? compareSizes : (a, b) => a.localeCompare(b)) })),
    variants: variants.map(view),
  });
});

const PRICES = ['salePriceMinor', 'mrpMinor', 'wholesalePriceMinor', 'purchasePriceMinor'] as const;
const rowSchema = z.object({
  id: uuid, salePriceMinor: minor.optional(), mrpMinor: minor.nullable().optional(), wholesalePriceMinor: minor.nullable().optional(), purchasePriceMinor: minor.optional(),
  sku: z.string().trim().min(1, 'Enter a code').max(40).optional(), barcode: z.string().trim().max(32).optional(), reorderLevelMilli: z.number().int().min(0).optional(),
});

/** Prices and codes of several sizes at once: all of them, or none. */
gridRouter.patch('/products/:id/grid', requirePermission('catalog.product.edit'), async (req, res) => {
  const { items } = parse(z.object({ items: z.array(rowSchema).min(1).max(300) }), req.body);
  const { main, variants } = await familyOf(idParam(req, 'id', 'Product'));
  const byId = new Map([main, ...variants].map((p) => [p.id, p]));
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const updates: { id: string; name: string; data: Record<string, unknown> }[] = [];
  for (const [i, { id, ...input }] of items.entries()) {
    const before = byId.get(id);
    if (!before) throw new AppError('VALIDATION_FAILED', 'One of the items does not belong to this design', { fields: { [`items.${i}.id`]: 'Another design' } });
    const next: Record<string, unknown> = { ...input };
    if (input.sku !== undefined) next.sku = input.sku.toUpperCase();
    if (input.barcode !== undefined) next.barcode = input.barcode || null;
    const data = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== undefined && v !== (before as unknown as Record<string, unknown>)[k]));
    if (!Object.keys(data).length) continue;
    const now = { ...before, ...data } as ProductRow;
    if (PRICES.some((k) => k in data)) {
      if (!evaluate(req.auth!, 'catalog.price.edit').allowed && !evaluate(req.auth!, 'catalog.product.create').allowed) throw new AppError('FORBIDDEN', 'You cannot change prices', { permission: 'catalog.price.edit' });
      assertItemMrp(now, `items.${i}.salePriceMinor`);
      assertAdvertised(now, `items.${i}.salePriceMinor`);
      for (const u of await db().productUnit.findMany({ where: { productId: id, archivedAt: null, forSale: true } })) {
        const e = packMrpProblem(now, u);
        if (e) throw new AppError('VALIDATION_FAILED', `${e} Change the pack first.`, { fields: { [`items.${i}.mrpMinor`]: 'Below a pack price' }, mrp: true });
      }
    }
    if (typeof data.barcode === 'string') await assertFreeBarcode(data.barcode, { productId: id });
    updates.push({ id, name: before.name, data });
    for (const [k, v] of Object.entries(data)) changes[`${before.sku} ${k}`] = { from: (before as unknown as Record<string, unknown>)[k] ?? null, to: v };
  }
  if (updates.length) {
    await inTransaction(async (tx) => { for (const u of updates) await tx.product.update({ where: { id: u.id }, data: u.data }); }).catch(dupError);
    await audit(req, { action: 'product.grid_updated', entity: 'product', entityId: main.id, changes, summary: `${updates.length} ${updates.length === 1 ? 'size' : 'sizes'} of ${main.name} changed` });
  }
  res.json({ updated: updates.length });
});

/** A new design like this one, with the same sizes, colours and prices. Stock, photo, codes and bills stay with the old one. */
gridRouter.post('/products/:id/copy', requirePermission('catalog.product.create'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2, 'At least 2 characters').max(160), sku: optStr(40), articleNo: optStr(40), withVariants: z.boolean().default(true) }), req.body);
  const { main, variants } = await familyOf(idParam(req, 'id', 'Product'));
  const orgId = req.auth!.organizationId;
  const copyOf = (p: ProductRow) => {
    const { id: _i, organizationId: _o, createdAt: _c, updatedAt: _u, sku: _s, barcode: _b, pluCode: _p, variantGroupId: _v, imageKey: _k, imageMime: _m, imageBytes: _y, idempotencyKey: _d, name: _n, avgCostMinor: _a, ...rest } = p;
    const details = p.details && input.articleNo ? { ...(p.details as object), footwear: { ...(p.details as { footwear?: object }).footwear, articleNo: input.articleNo } } : p.details;
    return withoutNulls({ ...rest, details }, ['menuModifiers', 'custom', 'attributes', 'details']) as unknown as Omit<Prisma.ProductUncheckedCreateInput, 'name' | 'sku'>;
  };
  const wanted = input.withVariants ? variants : [];
  const created = await inTransaction(async (tx) => {
    const sku = input.sku?.toUpperCase() ?? (await nextSku(orgId));
    const taken = new Set((await tx.product.findMany({ where: { sku: { startsWith: `${sku}-` } }, select: { sku: true } })).map((p) => p.sku));
    const codes = variantCodes(wanted.map(attrsOf), sku, taken);
    const bars = await takeCodes(orgId, 'barcode', wanted.length + 1);
    const p = await tx.product.create({ data: { ...copyOf(main), name: input.name, sku, barcode: main.kind === 'service' || main.isWeighed ? undefined : bars[0] } });
    if (wanted.length) await tx.product.update({ where: { id: p.id }, data: { variantGroupId: p.id } });
    for (const [i, v] of wanted.entries()) await tx.product.create({ data: { ...copyOf(v), name: `${input.name} — ${Object.values(attrsOf(v)).join(' / ')}`, sku: codes[i]!, barcode: bars[i + 1], variantGroupId: p.id } });
    return p;
  }).catch(dupError);
  await audit(req, { action: 'product.copied', entity: 'product', entityId: created.id, summary: `${created.name} made from ${main.name}, with ${wanted.length} sizes and colours` });
  res.status(201).json({ ...productOut(created), variants: wanted.length });
});

// ---- the usual mix of sizes in a carton

const sizesSchema = z.array(z.object({ size: z.string().trim().min(1).max(20), qty: z.number().int().positive('At least 1').max(999) })).min(1, 'Add at least one size').max(30)
  .refine((a) => new Set(a.map((x) => x.size.toLowerCase())).size === a.length, 'A size is there twice');
const runSchema = z.object({ name: z.string().trim().min(2, 'At least 2 characters').max(60), sizes: sizesSchema });
const runOut = (r: { sizes: unknown }) => ({ ...r, total: (r.sizes as { qty: number }[]).reduce((a, s) => a + s.qty, 0) });
const sameName = (e: unknown): never => { throw isDuplicateKey(e) ? new AppError('VALIDATION_FAILED', 'A size mix with this name exists', { fields: { name: 'Already exists' } }) : e; };

gridRouter.get('/size-runs', requirePermission('catalog.product.view'), async (_req, res) => {
  res.json({ items: (await db().sizeRun.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' } })).map(runOut) });
});
const assertRoom = async () => { if ((await db().sizeRun.count({ where: { archivedAt: null } })) >= 100) throw conflict('There are 100 size mixes already. Remove one first.'); };
gridRouter.post('/size-runs', requirePermission('catalog.product.create'), async (req: Request, res) => {
  const input = parse(runSchema, req.body);
  await assertRoom();
  const r = await inTransaction(async (tx) => {
    const old = await tx.sizeRun.findFirst({ where: { name: input.name, archivedAt: { not: null } }, select: { id: true } });
    return old ? tx.sizeRun.update({ where: { id: old.id }, data: { sizes: input.sizes, archivedAt: null } }) : tx.sizeRun.create({ data: input });
  }).catch(sameName);
  await audit(req, { action: 'size_run.created', entity: 'sizeRun', entityId: r.id, summary: `Size mix ${r.name} saved` });
  res.status(201).json(runOut(r));
});
gridRouter.patch('/size-runs/:id', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Size mix');
  const input = parsePatch(runSchema.partial(), req.body);
  const n = await db().sizeRun.updateMany({ where: { id, archivedAt: null }, data: { ...input, ...(input.sizes ? { sizes: jsonValue(input.sizes) as Prisma.InputJsonValue } : {}) } }).catch(sameName);
  if (!n.count) throw notFound('Size mix');
  const r = (await db().sizeRun.findUnique({ where: { id } }))!;
  await audit(req, { action: 'size_run.updated', entity: 'sizeRun', entityId: id, summary: `Size mix ${r.name} changed` });
  res.json(runOut(r));
});
gridRouter.delete('/size-runs/:id', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Size mix');
  const n = await db().sizeRun.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: new Date() } });
  if (!n.count) throw notFound('Size mix');
  await audit(req, { action: 'size_run.removed', entity: 'sizeRun', entityId: id, summary: 'Size mix removed' });
  res.status(204).end();
});
