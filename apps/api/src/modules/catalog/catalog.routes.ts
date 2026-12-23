import { Router } from 'express';
import { z } from 'zod';
import { ean13, MAX_WASTAGE_RATE } from '@godevsflow/shared/billing';
import { audit, diff } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { db, inTransaction, Prisma } from '../../db/client';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { bumpCounter, withoutNulls } from '../../lib/json';
import { uid, page, search } from '../../lib/list';
import { optStr, minor, uuid, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { evaluate } from '@godevsflow/shared/permissions';
import { ctxFrom } from '../../lib/context';
import { branchScope } from '../../lib/list';
import { readProductSheet, saveProductSheet } from './product-import';
import { ProductKind } from '../../generated/prisma/enums';
import { customFromBody } from '../customization/custom-fields';
import { assertItemMrp, itemsAboveMrp, packMrpProblem } from './mrp';
import { assertFreeBarcode } from './packs.routes';
import { duplicateProductField, productIn, productOut, RECIPE_INCLUDE, recipeOut } from './product-view';

export const catalogRouter = Router();

// ---- categories --------------------------------------------------------------

const categorySchema = z.object({ name: z.string().trim().min(2, 'At least 2 characters').max(80), parentId: uuid.optional(), nonReturnable: z.boolean().optional() });

catalogRouter.get('/categories', requirePermission('catalog.product.view'), async (_req, res) => {
  const items = await db().category.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' } });
  const counts = await db().product.groupBy({ by: ['categoryId'], where: { status: 'active', categoryId: { not: null } }, _count: { _all: true } });
  const by = new Map(counts.map((c) => [c.categoryId, c._count._all]));
  res.json({ items: items.map((c) => ({ ...c, productCount: by.get(c.id) ?? 0 })) });
});

catalogRouter.post('/categories', requirePermission('catalog.category.manage'), async (req, res) => {
  const input = parse(categorySchema, req.body);
  try {
    const c = await db().category.create({ data: input });
    await audit(req, { action: 'category.created', entity: 'category', entityId: c.id, summary: `Category ${input.name} created` });
    res.status(201).json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A category with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

catalogRouter.patch('/categories/:id', requirePermission('catalog.category.manage'), async (req, res) => {
  const input = parsePatch(categorySchema.partial(), req.body);
  const id = idParam(req, 'id', 'Category');
  if (input.parentId === id) throw new AppError('VALIDATION_FAILED', 'A category cannot be its own parent', { fields: { parentId: 'Choose another category' } });
  try {
    const r = await db().category.updateMany({ where: { id }, data: input });
    if (!r.count) throw notFound('Category');
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A category with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
  res.json(await db().category.findUnique({ where: { id } }));
});

catalogRouter.delete('/categories/:id', requirePermission('catalog.category.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Category');
  if (await db().product.findFirst({ where: { categoryId: id, status: 'active' }, select: { id: true } })) throw conflict('Move or archive the products in this category first');
  await db().category.updateMany({ where: { id }, data: { archivedAt: new Date() } });
  res.status(204).end();
});

// ---- products ----------------------------------------------------------------

export const productSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(160),
  sku: z.string().trim().max(40).optional(),
  barcode: optStr(32),
  kind: z.enum(ProductKind).default('standard'),
  categoryId: uuid.optional().nullable(),
  brand: optStr(80),
  unit: z.string().trim().min(1).max(12).default('pcs'),
  hsn: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, 'HSN/SAC is 4, 6 or 8 digits').optional(),
  taxRate: rate.default(0),
  cessRate: rate.default(0),
  priceIncludesTax: z.boolean().default(true),
  salePriceMinor: minor.default(0),
  mrpMinor: minor.optional().nullable(),
  /** Goods the law does not require an MRP on (loose produce, industrial packs). Their price is not limited. */
  mrpExempt: z.boolean().optional(),
  wholesalePriceMinor: minor.optional().nullable(),
  purchasePriceMinor: minor.default(0),
  trackInventory: z.boolean().default(true),
  tracking: z.enum(['none', 'batch', 'serial']).default('none'),
  reorderLevelMilli: z.number().int().min(0).default(0),
  reorderQtyMilli: z.number().int().min(0).default(0),
  isWeighed: z.boolean().default(false),
  pluCode: z.string().regex(/^\d{6}$/, 'PLU code is 6 digits').optional().nullable(),
  attributes: z.record(z.string().max(40), z.string().max(60)).optional(),
  offer: z.object({ priceMinor: minor, from: z.string().optional().nullable(), to: z.string().optional().nullable() }).optional().nullable(),
  warrantyMonths: z.number().int().min(0).max(240).optional().nullable(),
  drug: z.object({ genericName: optStr(120), manufacturer: optStr(120), schedule: z.enum(['OTC', 'H', 'H1', 'X', 'G']).optional(), composition: optStr(200), packSize: optStr(40) }).optional().nullable(),
  menu: z.object({ station: optStr(40), foodType: z.enum(['veg', 'non_veg', 'egg']).optional(), modifiers: z.array(z.object({ name: z.string().trim().min(1).max(60), priceMinor: minor })).max(30).default([]) }).optional().nullable(),
  description: optStr(1000),
  /** Returns refuse this item; it is named in the invoice terms. */
  nonReturnable: z.boolean().optional(),
});

/** Packs in use, smallest first. */
const PACKS = { where: { archivedAt: null }, orderBy: { sizeMilli: 'asc' } } as const;

const skuOf = (n: number, prefix = 'SKU') => `${prefix}-${String(n).padStart(5, '0')}`;
async function nextSku(orgId: string, prefix = 'SKU') {
  return skuOf(await bumpCounter(orgId, `sku:${prefix}`), prefix);
}

/** Internal EAN-13 in the GS1 "in-store" range (prefix 2), unique per tenant. */
const barcodeOf = (n: number) => ean13(`29${String(n).padStart(10, '0')}`);
async function nextBarcode(orgId: string) {
  return barcodeOf(await bumpCounter(orgId, 'barcode'));
}
/** Codes for many new items in one step. */
export async function takeCodes(orgId: string, kind: 'sku' | 'barcode', count: number): Promise<string[]> {
  if (!count) return [];
  const last = await bumpCounter(orgId, kind === 'sku' ? 'sku:SKU' : 'barcode', count);
  return Array.from({ length: count }, (_, i) => (kind === 'sku' ? skuOf : barcodeOf)(last - count + 1 + i));
}

type ProductInput = z.infer<typeof productSchema>;

/** Cross-field rules on the merged product (the database CHECKs enforce the same). */
function checkProduct(merged: Pick<ProductInput, 'tracking' | 'isWeighed'>) {
  if (merged.tracking === 'serial' && merged.isWeighed) throw new AppError('VALIDATION_FAILED', 'Serialised items cannot be weighed', { fields: { isWeighed: 'Not with serial tracking' } });
}

function dupError(e: unknown): never {
  if (isDuplicateKey(e)) {
    const key = duplicateProductField(e) ?? 'sku';
    throw new AppError('VALIDATION_FAILED', `Another item already uses this ${key === 'pluCode' ? 'PLU code' : key}`, { fields: { [key]: 'Already in use' } });
  }
  throw e;
}

async function stockByProduct(productIds: string[], warehouseId?: string) {
  if (!productIds.length) return new Map<string, number>();
  const rows = await db().stockBalance.groupBy({ by: ['productId'], where: { productId: { in: productIds }, ...(warehouseId ? { warehouseId } : {}) }, _sum: { qtyMilli: true } });
  return new Map(rows.map((r) => [r.productId, Number(r._sum.qtyMilli ?? 0)]));
}

catalogRouter.get('/products', requirePermission('catalog.product.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const where: Prisma.ProductWhereInput = { status: req.query.status === 'archived' ? 'archived' : 'active', ...search(req, ['name', 'sku', 'barcode', 'brand', 'drugGenericName']) };
  if (uid(req.query.categoryId)) where.categoryId = uid(req.query.categoryId);
  const kinds = (Object.values(ProductKind) as string[]);
  if (typeof req.query.kind === 'string' && req.query.kind) where.kind = { in: req.query.kind.split(',').filter((k) => kinds.includes(k)) as ProductInput['kind'][] };
  if (req.query.aboveMrp === 'true') where.id = { in: await itemsAboveMrp() };
  if (req.query.sellable === 'true') where.kind = { notIn: ['raw_material', 'ingredient'] };
  const [items, total] = await Promise.all([db().product.findMany({ where, include: { packs: PACKS }, orderBy: { name: 'asc' }, skip, take: limit }), db().product.count({ where })]);
  // stock per product (optionally at a warehouse)
  const by = await stockByProduct(items.map((i) => i.id), uid(req.query.warehouseId));
  res.json({ items: items.map((i) => ({ ...productOut(i), stockMilli: by.get(i.id) ?? 0 })), total, page: p, limit });
});

/** Exact lookup for the billing scanner: barcode, SKU, serial number, or weighed-item barcode. */
catalogRouter.get('/products/lookup', requirePermission('catalog.product.view'), async (req, res) => {
  const code = String(req.query.code ?? '').trim();
  if (!code) throw new AppError('VALIDATION_FAILED', 'Scan or type a code');
  let product = await db().product.findFirst({ where: { status: 'active', OR: [{ barcode: code }, { sku: code.toUpperCase() }, { sku: code }] } });
  let qtyMilli: number | undefined;
  let unitId: string | undefined;
  if (!product) {
    const pack = await db().productUnit.findFirst({ where: { barcode: code, archivedAt: null, product: { status: 'active' } }, include: { product: true } });
    if (pack) { product = pack.product; unitId = pack.id; }
  }
  let serialNo: string | undefined;
  if (!product && /^2\d{12}$/.test(code)) {
    const plu = code.slice(1, 7);
    product = await db().product.findFirst({ where: { status: 'active', pluCode: plu, isWeighed: true } });
    if (product) qtyMilli = Number(code.slice(7, 12));
  }
  if (!product) {
    const serial = await db().serial.findFirst({ where: { serialNo: code.toUpperCase(), status: 'in_stock' } });
    if (serial) {
      product = await db().product.findFirst({ where: { id: serial.productId, status: 'active' } });
      serialNo = serial.serialNo;
    }
  }
  if (!product) throw notFound(`Nothing matches “${code}”. Item`);
  const packs = await db().productUnit.findMany({ where: { productId: product.id, ...PACKS.where }, orderBy: PACKS.orderBy });
  res.json({ product: { ...productOut(product), packs }, qtyMilli, serialNo, unitId });
});

catalogRouter.get('/products/:id', requirePermission('catalog.product.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const product = await db().product.findUnique({ where: { id }, include: { packs: PACKS } });
  if (!product) throw notFound('Product');
  const [stock, batches, variants, recipe] = await Promise.all([
    db().stockBalance.findMany({ where: { productId: id, qtyMilli: { not: 0 } } }),
    product.tracking === 'batch' ? db().batch.findMany({ where: { productId: id }, orderBy: { expiryDate: { sort: 'asc', nulls: 'last' } } }) : [],
    db().product.findMany({ where: { variantGroupId: product.variantGroupId ?? id, id: { not: id }, status: 'active' }, select: { id: true, name: true, sku: true, attributes: true, salePriceMinor: true } }),
    product.kind === 'menu_item' ? db().recipe.findFirst({ where: { productId: id }, include: RECIPE_INCLUDE }) : null,
  ]);
  const serials = product.tracking === 'serial' ? await db().serial.findMany({ where: { productId: id, status: 'in_stock' }, select: { id: true, serialNo: true, warehouseId: true }, take: 500 }) : [];
  // Units held for open workshop jobs / confirmed online orders, per stock location.
  const reserved = await db().reservedStock.findMany({ where: { productId: id, qtyMilli: { gt: 0 } }, select: { id: true, warehouseId: true, qtyMilli: true } });
  res.json({ product: productOut(product), stock, reserved, batches, serials, variants, recipe: recipe ? recipeOut(recipe) : null });
});

catalogRouter.post('/products', requirePermission('catalog.product.create'), async (req, res) => {
  const input = parse(productSchema, req.body);
  checkProduct(input);
  await assertFreeBarcode(input.barcode);
  const orgId = req.auth!.organizationId;
  const custom = await customFromBody(req, 'product');
  const { menu, attributes, ...rest } = input;
  const data = {
    ...productIn({ ...rest, menu: menu ?? undefined }),
    ...(input.kind === 'service' ? { trackInventory: false, tracking: 'none' as const } : {}),
    ...(attributes ? { attributes } : {}),
    ...(custom ? { custom: custom as Prisma.InputJsonValue } : {}),
    sku: input.sku?.toUpperCase() || (await nextSku(orgId, input.kind === 'service' ? 'SRV' : 'SKU')),
    barcode: input.barcode ?? (input.kind !== 'service' && !input.isWeighed ? await nextBarcode(orgId) : undefined),
  } as Prisma.ProductUncheckedCreateInput;
  assertItemMrp({ ...input, offerPriceMinor: input.offer?.priceMinor });
  try {
    const p = await db().product.create({ data });
    await audit(req, { action: 'product.created', entity: 'product', entityId: p.id, summary: `Item ${p.name} created` });
    res.status(201).json(productOut(p));
  } catch (e) {
    dupError(e);
  }
});

/** Creates one item per combination of attribute values (e.g. size × colour) sharing a variant group. */
catalogRouter.post('/products/:id/variants', requirePermission('catalog.product.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const input = parse(z.object({ attributes: z.record(z.string().trim().min(1).max(30), z.array(z.string().trim().min(1).max(30)).min(1).max(30)), priceDeltaMinor: z.record(z.string(), z.number().int()).optional() }), req.body);
  const base = await db().product.findUnique({ where: { id } });
  if (!base) throw notFound('Product');
  const orgId = req.auth!.organizationId;
  const keys = Object.keys(input.attributes);
  if (!keys.length || keys.length > 4) throw new AppError('VALIDATION_FAILED', 'Choose one to four attributes');
  let combos: Record<string, string>[] = [{}];
  for (const k of keys) combos = combos.flatMap((c) => input.attributes[k]!.map((v) => ({ ...c, [k]: v })));
  if (combos.length > 200) throw new AppError('VALIDATION_FAILED', 'That would create more than 200 variants');
  const priceOf = (c: Record<string, string>) => Math.max(0, base.salePriceMinor + Object.values(c).reduce((a, v) => a + (input.priceDeltaMinor?.[v] ?? 0), 0));
  for (const c of combos) assertItemMrp({ ...base, name: `${base.name} — ${Object.values(c).join(' / ')}`, salePriceMinor: priceOf(c) }, 'priceDeltaMinor');
  const created = [];
  const { id: _id, organizationId: _org, createdAt: _c, updatedAt: _u, sku, barcode: _b, attributes: _a, variantGroupId: _v, ...copied } = base;
  const rest = withoutNulls(copied, ['menuModifiers', 'custom']) as Omit<typeof copied, 'menuModifiers' | 'custom'> & { menuModifiers?: Prisma.InputJsonValue; custom?: Prisma.InputJsonValue };
  await db().product.update({ where: { id }, data: { variantGroupId: id } });
  for (const c of combos) {
    const suffix = Object.values(c).map((v) => v.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()).join('-');
    try {
      // Each variant in its own transaction so an existing combination (unique SKU) is skipped cleanly.
      const p = await inTransaction((tx) =>
        tx.product.create({ data: { ...rest, name: `${base.name} — ${Object.values(c).join(' / ')}`, sku: `${sku}-${suffix}`, barcode: undefined, attributes: c, variantGroupId: id, salePriceMinor: priceOf(c) } }),
      );
      created.push(productOut(p));
    } catch (e) {
      if (!isDuplicateKey(e)) throw e; // existing combination: skip
    }
  }
  // Barcodes only for variants actually created, so a skipped combination does not burn a number.
  for (const p of created) {
    const code = await nextBarcode(orgId);
    await db().product.update({ where: { id: p.id }, data: { barcode: code } });
    (p as { barcode: string | null }).barcode = code;
  }
  await audit(req, { action: 'product.variants_created', entity: 'product', entityId: id, summary: `${created.length} variants of ${base.name} created` });
  res.status(201).json({ created: created.length, items: created });
});

/** Many items at once from a spreadsheet saved as CSV. `commit: false` only checks it; the same file can be sent again safely. */
catalogRouter.post('/products/import', requirePermission('catalog.product.create'), async (req, res) => {
  const input = parse(z.object({ csv: z.string().min(1, 'The file is empty').max(900_000, 'The file is too large. Split it into smaller files.'), commit: z.boolean().default(false), warehouseId: uuid.optional() }), req.body);
  const allowed = { stock: evaluate(req.auth!, 'inventory.adjustment.create').allowed, categories: evaluate(req.auth!, 'catalog.category.manage').allowed };
  if (input.warehouseId && !(await db().warehouse.findFirst({ where: { id: input.warehouseId, archivedAt: null, ...branchScope({ auth: req.auth, query: {} }) }, select: { id: true } }))) throw notFound('Stock location');
  const sheet = await readProductSheet(input.csv, { ...allowed, warehouse: Boolean(input.warehouseId) });
  if (!input.commit) return void res.json({ ...sheet.report, created: 0 });
  const created = await saveProductSheet(await ctxFrom(req), req.auth!.organizationId, sheet, input.warehouseId).catch((e: unknown) => { throw isDuplicateKey(e) ? conflict('An item with one of these codes was added meanwhile. Check the file again.') : e; });
  await audit(req, { action: 'product.imported', entity: 'product', summary: `${created} items added from a file${sheet.report.problems.length ? `, ${sheet.report.problems.length} rows left out` : ''}` });
  res.status(201).json({ ...sheet.report, created });
});

catalogRouter.patch('/products/:id', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const input = parsePatch(productSchema.partial(), req.body);
  const before = await db().product.findUnique({ where: { id } });
  if (!before) throw notFound('Product');
  if (input.tracking && input.tracking !== before.tracking && (await db().stockBalance.findFirst({ where: { productId: id, qtyMilli: { not: 0 } }, select: { id: true } }))) {
    throw new AppError('VALIDATION_FAILED', 'Tracking cannot change while the item has stock', { fields: { tracking: 'Clear stock first' } });
  }
  const priceFields = ['salePriceMinor', 'mrpMinor', 'wholesalePriceMinor', 'purchasePriceMinor', 'mrpExempt'] as const;
  if (priceFields.some((f) => f in input && input[f] !== before[f]) && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'catalog.price.edit').allowed && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'catalog.product.create').allowed) {
    throw new AppError('FORBIDDEN', 'You cannot change prices', { permission: 'catalog.price.edit' });
  }
  const merged = { ...before, ...input };
  checkProduct({ tracking: merged.tracking, isWeighed: merged.isWeighed });
  // An item already above its MRP can still be renamed or moved; changing a price has to put it right.
  const offerPriceMinor = input.offer === undefined ? before.offerPriceMinor : input.offer?.priceMinor ?? null;
  const touched = (['salePriceMinor', 'mrpMinor', 'wholesalePriceMinor', 'mrpExempt', 'taxRate', 'cessRate', 'priceIncludesTax', 'kind'] as const).some((f) => input[f] !== undefined && input[f] !== before[f]);
  if (touched || offerPriceMinor !== before.offerPriceMinor) {
    const now = { ...before, ...input, offerPriceMinor } as typeof before;
    assertItemMrp(now);
    for (const u of await db().productUnit.findMany({ where: { productId: id, archivedAt: null, forSale: true } })) {
      const e = packMrpProblem(now, u);
      if (e) throw new AppError('VALIDATION_FAILED', `${e} Change the pack first.`, { fields: { mrpMinor: 'Below a pack price' }, mrp: true });
    }
  }
  if (input.barcode && input.barcode !== before.barcode) await assertFreeBarcode(input.barcode, { productId: id });
  const custom = await customFromBody(req, 'product', before);
  const { menu, attributes, ...rest } = input;
  const data = {
    ...productIn({ ...rest, ...(menu !== undefined ? { menu } : {}) }),
    // A service never holds stock; the CHECK on products enforces it too.
    ...(merged.kind === 'service' ? { trackInventory: false, tracking: 'none' as const } : {}),
    ...(attributes !== undefined ? { attributes: attributes ?? Prisma.DbNull } : {}),
    ...(custom ? { custom: custom as Prisma.InputJsonValue } : {}),
    ...(input.sku !== undefined ? { sku: input.sku.toUpperCase() } : {}),
  } as Prisma.ProductUncheckedUpdateInput;
  try {
    const p = await db().product.update({ where: { id }, data });
    const changes = diff(before as unknown as Record<string, unknown>, p as unknown as Record<string, unknown>, ['name', 'salePriceMinor', 'mrpMinor', 'mrpExempt', 'taxRate', 'hsn', 'tracking', 'reorderLevelMilli']);
    if (Object.keys(changes).length) await audit(req, { action: 'product.updated', entity: 'product', entityId: id, changes, summary: `Item ${p.name} updated` });
    res.json(productOut(p));
  } catch (e) {
    dupError(e);
  }
});

catalogRouter.post('/products/:id/archive', requirePermission('catalog.product.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const restore = Boolean((req.body as { restore?: unknown } | undefined)?.restore);
  const r = await db().product.updateMany({ where: { id }, data: { status: restore ? 'active' : 'archived' } });
  if (!r.count) throw notFound('Product');
  const p = productOut((await db().product.findUnique({ where: { id } }))!);
  await audit(req, { action: req.body?.restore ? 'product.restored' : 'product.archived', entity: 'product', entityId: id, summary: `Item ${p.name} ${req.body?.restore ? 'restored' : 'archived'}` });
  res.json(p);
});

// ---- recipes (restaurant) — live here because they are part of the item definition

catalogRouter.put('/products/:id/recipe', requirePermission('restaurant.recipe.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const input = parse(z.object({ ingredients: z.array(z.object({ productId: uuid, qtyMilli: z.number().int().positive(), wastageRate: z.number().int().min(0).max(MAX_WASTAGE_RATE, 'Expected wastage can be at most 90%').default(0) })).max(60), note: optStr(500) }), req.body);
  const p = await db().product.findUnique({ where: { id } });
  if (!p || p.kind !== 'menu_item') throw new AppError('VALIDATION_FAILED', 'Recipes belong to menu items');
  if (input.ingredients.some((i) => i.productId === id)) throw new AppError('VALIDATION_FAILED', 'An item cannot be its own ingredient');
  const ids = [...new Set(input.ingredients.map((i) => i.productId))];
  if (ids.length && (await db().product.count({ where: { id: { in: ids } } })) !== ids.length) throw new AppError('VALIDATION_FAILED', 'An ingredient is not in the item list', { fields: { ingredients: 'Unknown item' } });
  const r = await inTransaction(async (tx) => {
    const recipe = await tx.recipe.upsert({ where: { organizationId_productId: { organizationId: req.auth!.organizationId, productId: id } }, update: { note: input.note ?? null }, create: { productId: id, note: input.note ?? null } });
    await tx.recipeIngredient.deleteMany({ where: { recipeId: recipe.id } });
    if (input.ingredients.length) await tx.recipeIngredient.createMany({ data: input.ingredients.map((i, n) => ({ recipeId: recipe.id, lineNo: n + 1, productId: i.productId, qtyMilli: i.qtyMilli, wastageRate: i.wastageRate })) });
    return recipeOut((await tx.recipe.findUnique({ where: { id: recipe.id }, include: RECIPE_INCLUDE }))!);
  });
  await audit(req, { action: 'recipe.saved', entity: 'product', entityId: id, summary: `Recipe for ${p.name} saved` });
  res.json(r);
});
