import { Router, type Request } from 'express';
import { z } from 'zod';
import { barcodeForms, barcodeProblem, ean13, followsPrice, gstRule, MAX_WASTAGE_RATE } from '@godevsflow/shared/billing';
import { experienceFor, isSizeAxis, productDetails, readTradeConfig, type SizeSystem, variantCodes } from '@godevsflow/shared/industry';
import { rupees } from '../../lib/csv';
import { audit, diff } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { db, inTransaction, Prisma, rawExecute, rawQuery } from '../../db/client';
import { anyGstCredit, anyRegistration, noCreditReason } from '../../lib/gst';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { bumpCounter, jsonValue, withoutNulls } from '../../lib/json';
import { uid, page, searchText, searchWords } from '../../lib/list';
import { once } from '../../lib/once';
import { optStr, minor, uuid, rate } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { evaluate } from '@godevsflow/shared/permissions';
import { ctxFrom } from '../../lib/context';
import { branchScope } from '../../lib/list';
import { readProductSheet, saveProductSheet, type SheetTrade, writeProductSheet } from './product-import';
import { ProductKind } from '../../generated/prisma/enums';
import { customFromBody } from '../customization/custom-fields';
import { assertItemMrp, itemsAboveMrp, packMrpProblem } from './mrp';
import { assertFreeBarcode, barcodeOwner } from './packs.routes';
import { lookUpBarcode } from './barcode-provider';
import { designIds } from './designs';
import { duplicateProductField, productIn, productOut, RECIPE_INCLUDE, recipeOut } from './product-view';
import { photoList } from './photo';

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
  /** Facts of the trade. They never hold a price or a quantity. */
  details: productDetails.optional().nullable(),
  /** The list price and an offer may not go below this. */
  minAdvertisedMinor: minor.optional().nullable(),
});

/** What a brand asked not to advertise below. A discount given at the counter is a separate right. */
export function assertAdvertised(p: { minAdvertisedMinor?: number | null; salePriceMinor?: number | null; offerPriceMinor?: number | null }, field = 'salePriceMinor') {
  if (!p.minAdvertisedMinor) return;
  if ((p.salePriceMinor ?? 0) < p.minAdvertisedMinor) throw new AppError('VALIDATION_FAILED', `The price is below the lowest advertised price of ₹${rupees(p.minAdvertisedMinor)}`, { fields: { [field]: 'Below the lowest advertised price' } });
  if (p.offerPriceMinor != null && p.offerPriceMinor < p.minAdvertisedMinor) throw new AppError('VALIDATION_FAILED', `The offer is below the lowest advertised price of ₹${rupees(p.minAdvertisedMinor)}`, { fields: { offer: 'Below the lowest advertised price' } });
}

/** Packs in use, smallest first. */
const PACKS = { where: { archivedAt: null }, orderBy: { sizeMilli: 'asc' } } as const;

const skuOf = (n: number, prefix = 'SKU') => `${prefix}-${String(n).padStart(5, '0')}`;
export async function nextSku(orgId: string, prefix = 'SKU') {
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

export function dupError(e: unknown): never {
  if (isDuplicateKey(e)) {
    const key = duplicateProductField(e) ?? 'sku';
    throw new AppError('VALIDATION_FAILED', `Another item already uses this ${key === 'pluCode' ? 'PLU code' : key}`, { fields: { [key]: 'Already in use' } });
  }
  throw e;
}

/** Stock places of the person's branches; undefined for the whole business. */
async function placesOf(req: Request): Promise<string[] | undefined> {
  const scope = branchScope(req);
  return Object.keys(scope).length ? (await db().warehouse.findMany({ where: scope, select: { id: true } })).map((w) => w.id) : undefined;
}
const inPlaces = (places?: string[], one?: string) => (one ? { warehouseId: places && !places.includes(one) ? { in: [] as string[] } : one } : places ? { warehouseId: { in: places } } : {});

async function stockByProduct(productIds: string[], where: ReturnType<typeof inPlaces>) {
  if (!productIds.length) return new Map<string, number>();
  // PostgreSQL takes at most 65,535 values in one query. For a long list the whole stock is totalled instead.
  const rows = await db().stockBalance.groupBy({ by: ['productId'], where: { ...(productIds.length > 1_000 ? {} : { productId: { in: productIds } }), ...where }, _sum: { qtyMilli: true } });
  return new Map(rows.map((r) => [r.productId, Number(r._sum.qtyMilli ?? 0)]));
}

const SORTS: Record<string, Prisma.ProductOrderByWithRelationInput> = { name: { name: 'asc' }, newest: { createdAt: 'desc' }, price: { salePriceMinor: 'asc' }, '-price': { salePriceMinor: 'desc' } };

catalogRouter.get('/products', requirePermission('catalog.product.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const words: Prisma.ProductWhereInput = searchWords(req, ['name', 'sku', 'barcode', 'brand', 'drugGenericName']);
  const where: Prisma.ProductWhereInput = { status: req.query.status === 'archived' ? 'archived' : 'active' };
  const category = uid(req.query.categoryId);
  // A main category includes what is filed under its subcategories.
  if (category) where.categoryId = { in: [category, ...(await db().category.findMany({ where: { parentId: category }, select: { id: true } })).map((c) => c.id)] };
  if (typeof req.query.brand === 'string' && req.query.brand) where.brand = { equals: req.query.brand, mode: 'insensitive' };
  const at = inPlaces(await placesOf(req), uid(req.query.warehouseId));
  const kinds = (Object.values(ProductKind) as string[]);
  if (typeof req.query.kind === 'string' && req.query.kind) where.kind = { in: req.query.kind.split(',').filter((k) => kinds.includes(k)) as ProductInput['kind'][] };
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : undefined);
  const [size, colour, article] = [text(req.query.size), text(req.query.colour), searchText(req)];
  const isOneOf = (names: string[], v: string) => ({ OR: names.map((n) => ({ attributes: { path: [n], equals: v } })) });
  const also: Prisma.ProductWhereInput[] = [];
  if (size) also.push(isOneOf(['Size', 'size', 'UK', 'EU', 'US'], size));
  if (colour) also.push({ OR: ['Colour', 'colour', 'Color', 'color'].map((n) => ({ attributes: { path: [n], string_contains: colour, mode: 'insensitive' as const } })) });
  // Designs only: the sizes and colours are left out and counted with their design.
  const designs = req.query.designs === 'true';
  if (designs) also.push({ OR: [{ variantGroupId: null }, { attributes: { equals: Prisma.DbNull } }] });
  if (article) also.push({ OR: [words, { details: { path: ['footwear', 'articleNo'], string_contains: article, mode: 'insensitive' } }] });
  if (also.length) where.AND = also;
  if (req.query.sellable === 'true') where.kind = { notIn: ['raw_material', 'ingredient'] };
  const orderBy = [SORTS[String(req.query.sort)] ?? SORTS.name!, { id: 'asc' as const }];
  const low = req.query.low === 'true';
  const inStock = req.query.available === 'true';
  const above = req.query.aboveMrp === 'true' ? await itemsAboveMrp() : null;
  if (above && above.length <= 1_000) where.id = { in: above };
  let items, total;
  if (low || inStock || (above && above.length > 1_000)) {
    // Worked out from stock or from several prices, so the items are picked first and only the page asked for is loaded.
    let picked = await db().product.findMany({ where: { ...where, ...(low ? { trackInventory: true, reorderLevelMilli: { gt: 0 } } : {}) }, select: { id: true, reorderLevelMilli: true }, orderBy });
    if (low) {
      const held = await stockByProduct(picked.map((x) => x.id), at);
      const designs = await designIds(req.auth!.organizationId);
      picked = picked.filter((x) => (held.get(x.id) ?? 0) <= x.reorderLevelMilli && !(designs.has(x.id) && !held.get(x.id)));
    }
    if (inStock) {
      const held = await stockByProduct(picked.map((x) => x.id), at);
      picked = picked.filter((x) => (held.get(x.id) ?? 0) > 0);
    }
    if (above) {
      const ids = new Set(above);
      picked = picked.filter((x) => ids.has(x.id));
    }
    total = picked.length;
    items = await db().product.findMany({ where: { id: { in: picked.slice(skip, skip + limit).map((x) => x.id) } }, include: { packs: PACKS }, orderBy });
  } else [items, total] = await Promise.all([db().product.findMany({ where, include: { packs: PACKS }, orderBy, skip, take: limit }), db().product.count({ where })]);
  const by = await stockByProduct(items.map((i) => i.id), at);
  if (!designs) return void res.json({ items: items.map((i) => ({ ...productOut(i), stockMilli: by.get(i.id) ?? 0 })), total, page: p, limit });
  const sizes = await db().product.findMany({ where: { variantGroupId: { in: items.map((i) => i.id) }, status: 'active' }, select: { id: true, variantGroupId: true } });
  const held = await stockByProduct(sizes.map((v) => v.id), at);
  const family = new Map<string, { count: number; stock: number }>();
  for (const v of sizes) if (v.id !== v.variantGroupId) { const f = family.get(v.variantGroupId!) ?? { count: 0, stock: 0 }; f.count++; f.stock += held.get(v.id) ?? 0; family.set(v.variantGroupId!, f); }
  res.json({ items: items.map((i) => ({ ...productOut(i), stockMilli: (by.get(i.id) ?? 0) + (family.get(i.id)?.stock ?? 0), variantCount: family.get(i.id)?.count ?? 0 })), total, page: p, limit });
});

/** What the trade adds to the item sheet. Other trades keep the columns they always had. */
async function sheetTrade(): Promise<SheetTrade> {
  const item = experienceFor((await db().organization.findFirst({ select: { industry: true } }))?.industry)?.newItem;
  const footwear = item?.details === 'footwear';
  return { sizes: Boolean(item?.variants.length) && item?.details !== 'food', footwear, ...(footwear ? { unit: item.unit, sizeSystem: await usualSizeSystem() } : {}) };
}
const usualSizeSystem = async (): Promise<SizeSystem> => readTradeConfig((await db().businessSettings.findFirst({ select: { tradeConfig: true } }))?.tradeConfig).sizeSystem;
const systemOf = (details: unknown) => (details as { footwear?: { sizeSystem?: SizeSystem } } | null)?.footwear?.sizeSystem;
/** A style and all its sizes are written in one system. The numbers are never changed. */
const setSizeSystem = (orgId: string, styleId: string, system: SizeSystem) => rawExecute(Prisma.sql`UPDATE products SET details = COALESCE(details, '{}'::jsonb) || jsonb_build_object('footwear', COALESCE(details->'footwear', '{}'::jsonb) || jsonb_build_object('sizeSystem', ${system}::text)) WHERE "organizationId" = ${orgId}::uuid AND ("variantGroupId" = ${styleId}::uuid OR id = ${styleId}::uuid)`);
/** On its own, so that the other facts of each size stay as they are. */
const setGstByPrice = (orgId: string, id: string, on: boolean, family: boolean) => rawExecute(Prisma.sql`UPDATE products SET details = CASE WHEN ${on} THEN COALESCE(details, '{}'::jsonb) || '{"gstByPrice": true}'::jsonb ELSE NULLIF(details - 'gstByPrice', '{}'::jsonb) END WHERE "organizationId" = ${orgId}::uuid AND (id = ${id}::uuid ${family ? Prisma.sql`OR "variantGroupId" = ${id}::uuid` : Prisma.empty})`);

catalogRouter.get('/products/export', requirePermission('catalog.product.view'), async (req, res) => {
  const csv = await writeProductSheet({ trade: await sheetTrade(), cost: evaluate(req.auth!, 'catalog.price.view').allowed, archived: req.query.status === 'archived' });
  await audit(req, { action: 'product.exported', entity: 'product', summary: 'Item list downloaded' });
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', 'attachment; filename="godevsflow-items.csv"');
  res.send(csv);
});

/** Brands in use, for filters and for typing the same name again. */
catalogRouter.get('/products/brands', requirePermission('catalog.product.view'), async (req, res) => {
  const rows = await rawQuery<{ brand: string }>(Prisma.sql`SELECT DISTINCT brand FROM products WHERE "organizationId" = ${req.auth!.organizationId}::uuid AND status = 'active' AND brand IS NOT NULL ORDER BY brand LIMIT 500`);
  res.json({ items: rows.map((r) => r.brand) });
});

/** Before a code is put on an item: does it look right, does something have it already, and is anything known about it? */
catalogRouter.get('/products/barcode-check', requireAnyPermission(['catalog.product.create', 'catalog.product.edit']), async (req, res) => {
  const { code, productId } = parse(z.object({ code: z.string().trim().min(1, 'Scan or type a code').max(32, 'A barcode has at most 32 characters'), productId: uuid.optional() }), req.query);
  const usedBy = await barcodeOwner(code, { productId });
  res.json({ code, problem: barcodeProblem(code), usedBy, ...(usedBy ? { available: false, suggestion: null } : await lookUpBarcode(code)) });
});

/** Exact lookup for the billing scanner: barcode, SKU, serial number, or weighed-item barcode. */
catalogRouter.get('/products/lookup', requirePermission('catalog.product.view'), async (req, res) => {
  const code = String(req.query.code ?? '').trim();
  if (!code) throw new AppError('VALIDATION_FAILED', 'Scan or type a code');
  let product = await db().product.findFirst({ where: { status: 'active', OR: [{ barcode: { in: barcodeForms(code) } }, { sku: code.toUpperCase() }, { sku: code }] } });
  let qtyMilli: number | undefined;
  let unitId: string | undefined;
  if (!product) {
    const pack = await db().productUnit.findFirst({ where: { barcode: { in: barcodeForms(code) }, archivedAt: null, product: { status: 'active' } }, include: { product: true } });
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
  const at = inPlaces(await placesOf(req));
  const [stock, batches, family, recipe] = await Promise.all([
    db().stockBalance.findMany({ where: { productId: id, qtyMilli: { not: 0 }, ...at } }),
    product.tracking === 'batch' ? db().batch.findMany({ where: { productId: id }, orderBy: { expiryDate: { sort: 'asc', nulls: 'last' } } }) : [],
    db().product.findMany({ where: { variantGroupId: product.variantGroupId ?? id, id: { not: id }, status: 'active' }, orderBy: { name: 'asc' }, select: { id: true, organizationId: true, name: true, sku: true, barcode: true, unit: true, attributes: true, salePriceMinor: true, mrpMinor: true, trackInventory: true, imageKey: true } }),
    product.kind === 'menu_item' ? db().recipe.findFirst({ where: { productId: id }, include: RECIPE_INCLUDE }) : null,
  ]);
  const serials = product.tracking === 'serial' ? await db().serial.findMany({ where: { productId: id, status: 'in_stock', ...at }, select: { id: true, serialNo: true, warehouseId: true }, take: 500 }) : [];
  // Units held for open workshop jobs / confirmed online orders, per stock location.
  const reserved = await db().reservedStock.findMany({ where: { productId: id, qtyMilli: { gt: 0 }, ...at }, select: { id: true, warehouseId: true, qtyMilli: true } });
  const held = await stockByProduct(family.map((v) => v.id), at);
  const variants = family.map((v) => ({ ...productOut(v), stockMilli: held.get(v.id) ?? 0 }));
  res.json({ product: { ...productOut(product), photos: await photoList(req.auth!.organizationId, id) }, stock, reserved, batches, serials, variants, recipe: recipe ? recipeOut(recipe) : null });
});

catalogRouter.post('/products', requirePermission('catalog.product.create'), async (req, res) => {
  const input = parse(productSchema, req.body);
  checkProduct(input);
  assertItemMrp({ ...input, offerPriceMinor: input.offer?.priceMinor });
  assertAdvertised({ ...input, offerPriceMinor: input.offer?.priceMinor });
  const orgId = req.auth!.organizationId;
  const custom = await customFromBody(req, 'product');
  const { menu, attributes, details, ...rest } = input;
  if (followsPrice(input)) rest.taxRate = gstRule('by_price').rate;
  const add = async (idempotencyKey?: string) => db().product.create({ data: {
    ...productIn({ ...rest, menu: menu ?? undefined }),
    ...(input.kind === 'service' ? { trackInventory: false, tracking: 'none' as const } : {}),
    ...(attributes ? { attributes } : {}),
    ...(details ? { details: jsonValue(details) } : {}),
    ...(custom ? { custom: custom as Prisma.InputJsonValue } : {}),
    sku: input.sku?.toUpperCase() || (await nextSku(orgId, input.kind === 'service' ? 'SRV' : 'SKU')),
    barcode: input.barcode ?? (input.kind !== 'service' && !input.isWeighed ? await nextBarcode(orgId) : undefined),
    idempotencyKey,
  } as Prisma.ProductUncheckedCreateInput });
  try {
    const { row: p, replayed } = await once(req, (idempotencyKey) => db().product.findFirst({ where: { idempotencyKey } }), async (key) => {
      await assertFreeBarcode(input.barcode);
      return add(key);
    });
    if (!replayed) await audit(req, { action: 'product.created', entity: 'product', entityId: p.id, summary: `Item ${p.name} created` });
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
  if (base.variantGroupId && base.variantGroupId !== id) throw new AppError('VALIDATION_FAILED', 'This is itself a variant. Add variants to the main item.', { fields: { attributes: 'Open the main item' }, mainItemId: base.variantGroupId });
  const orgId = req.auth!.organizationId;
  const keys = Object.keys(input.attributes);
  if (!keys.length || keys.length > 4) throw new AppError('VALIDATION_FAILED', 'Choose one to four attributes');
  let combos: Record<string, string>[] = [{}];
  for (const k of keys) combos = combos.flatMap((c) => input.attributes[k]!.map((v) => ({ ...c, [k]: v })));
  if (combos.length > 200) throw new AppError('VALIDATION_FAILED', 'That would create more than 200 variants');
  const priceOf = (c: Record<string, string>) => Math.max(0, base.salePriceMinor + Object.values(c).reduce((a, v) => a + (input.priceDeltaMinor?.[v] ?? 0), 0));
  for (const c of combos) assertItemMrp({ ...base, name: `${base.name} — ${Object.values(c).join(' / ')}`, salePriceMinor: priceOf(c) }, 'priceDeltaMinor');
  // From its first size on a style keeps its own system, so that a new usual one in the settings does not give old sizes another meaning.
  const settle = keys.some(isSizeAxis) && !systemOf(base.details) && ((base.details as { footwear?: unknown } | null)?.footwear || (await sheetTrade()).footwear) ? await usualSizeSystem() : undefined;
  if (settle) base.details = { ...(base.details as object | null), footwear: { ...(base.details as { footwear?: object } | null)?.footwear, sizeSystem: settle } };
  const { id: _id, organizationId: _org, createdAt: _c, updatedAt: _u, sku, barcode: _b, attributes: _a, variantGroupId: _v, imageKey: _i, imageMime: _m, imageBytes: _s, idempotencyKey: _k, ...copied } = base;
  const rest = withoutNulls(copied, ['menuModifiers', 'custom', 'details']) as Omit<typeof copied, 'menuModifiers' | 'custom' | 'details'> & { menuModifiers?: Prisma.InputJsonValue; custom?: Prisma.InputJsonValue; details?: Prisma.InputJsonValue };
  const keyOf = (a: unknown) => JSON.stringify(Object.entries((a ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]).sort());
  // All of them or none. A combination the design already has, also an archived one, is left as it is.
  const created = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM products WHERE id = ${id}::uuid AND "organizationId" = ${orgId}::uuid FOR UPDATE`);
    const have = new Set((await tx.product.findMany({ where: { variantGroupId: id, id: { not: id } }, select: { attributes: true } })).map((v) => keyOf(v.attributes)));
    const fresh = combos.filter((c) => !have.has(keyOf(c)));
    await tx.product.update({ where: { id }, data: { variantGroupId: id } });
    if (settle) await setSizeSystem(orgId, id, settle);
    if (!fresh.length) return [];
    const taken = new Set((await tx.product.findMany({ where: { sku: { startsWith: `${sku}-` } }, select: { sku: true } })).map((p) => p.sku));
    const codes = variantCodes(fresh, sku, taken);
    const bars = await takeCodes(orgId, 'barcode', fresh.length);
    const made = [];
    for (const [n, c] of fresh.entries()) made.push(productOut(await tx.product.create({ data: { ...rest, name: `${base.name} — ${Object.values(c).join(' / ')}`, sku: codes[n]!, barcode: bars[n], attributes: c, variantGroupId: id, salePriceMinor: priceOf(c) } })));
    return made;
  }).catch(dupError);
  await audit(req, { action: 'product.variants_created', entity: 'product', entityId: id, summary: `${created.length} variants of ${base.name} created` });
  res.status(201).json({ created: created.length, items: created });
});

/** Many items at once from a spreadsheet saved as CSV. `commit: false` only checks it; the same file can be sent again safely. */
catalogRouter.post('/products/import', requirePermission('catalog.product.create'), async (req, res) => {
  const input = parse(z.object({ csv: z.string().min(1, 'The file is empty').max(900_000, 'The file is too large. Split it into smaller files.'), commit: z.boolean().default(false), warehouseId: uuid.optional(), /** The column Cost contains GST that was claimed before. */ costsWithGst: z.boolean().optional() }), req.body);
  const allowed = { stock: evaluate(req.auth!, 'inventory.adjustment.create').allowed, categories: evaluate(req.auth!, 'catalog.category.manage').allowed };
  if (input.warehouseId && !(await db().warehouse.findFirst({ where: { id: input.warehouseId, archivedAt: null, ...branchScope({ auth: req.auth, query: {} }) }, select: { id: true } }))) throw notFound('Stock location');
  const sheet = await readProductSheet(input.csv, { ...allowed, warehouse: Boolean(input.warehouseId), trade: await sheetTrade() });
  if (input.costsWithGst && !(await anyGstCredit())) throw new AppError('VALIDATION_FAILED', `${noCreditReason(await anyRegistration())} What you paid is part of the cost. Leave the costs as they are.`, { fields: { costsWithGst: 'No GST credit' } });
  if (!input.commit) return void res.json({ ...sheet.report, created: 0 });
  const created = await saveProductSheet(await ctxFrom(req), req.auth!.organizationId, sheet, input.warehouseId, input.costsWithGst).catch((e: unknown) => { throw isDuplicateKey(e) ? conflict('An item with one of these codes was added meanwhile. Check the file again.') : e; });
  await audit(req, { action: 'product.imported', entity: 'product', summary: `${created} items added from a file${sheet.report.problems.length ? `, ${sheet.report.problems.length} rows left out` : ''}` });
  res.status(201).json({ ...sheet.report, created });
});

catalogRouter.patch('/products/:id', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  /** `toVariants`: facts of the design are written to its sizes and colours as well; their prices, codes and stock are not touched. */
  const input = parsePatch(productSchema.partial().extend({ toVariants: z.boolean().optional() }), req.body);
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
  // The rate follows the price until another rate is chosen. An app that does not know the choice yet sends neither, and must not lose it.
  const wasByPrice = followsPrice(before);
  const byPrice = input.details?.gstByPrice ?? (wasByPrice && (input.taxRate === undefined || input.taxRate === before.taxRate));
  if (byPrice) input.taxRate = gstRule('by_price').rate;
  const touched = byPrice !== wasByPrice || (['salePriceMinor', 'mrpMinor', 'wholesalePriceMinor', 'mrpExempt', 'taxRate', 'cessRate', 'priceIncludesTax', 'kind', 'minAdvertisedMinor'] as const).some((f) => input[f] !== undefined && input[f] !== before[f]);
  if (touched || offerPriceMinor !== before.offerPriceMinor) {
    const now = { ...before, ...input, details: { gstByPrice: byPrice }, offerPriceMinor } as typeof before;
    assertItemMrp(now);
    assertAdvertised(now);
    for (const u of await db().productUnit.findMany({ where: { productId: id, archivedAt: null, forSale: true } })) {
      const e = packMrpProblem(now, u);
      if (e) throw new AppError('VALIDATION_FAILED', `${e} Change the pack first.`, { fields: { mrpMinor: 'Below a pack price' }, mrp: true });
    }
  }
  if (input.barcode && input.barcode !== before.barcode) await assertFreeBarcode(input.barcode, { productId: id });
  const custom = await customFromBody(req, 'product', before);
  const { menu, attributes, details: sent, toVariants, ...rest } = input;
  // The size system belongs to the style. A size follows it, and it cannot get lost from a style that has sizes.
  let details = sent;
  let system: SizeSystem | undefined;
  if (sent !== undefined && before.variantGroupId) {
    const own = before.variantGroupId === id;
    const now = own ? systemOf(before.details) : systemOf((await db().product.findUnique({ where: { id: before.variantGroupId }, select: { details: true } }))?.details);
    const wanted = systemOf(sent);
    if (!own && now && wanted && wanted !== now) throw new AppError('VALIDATION_FAILED', `The sizes of this style are in ${now}. Change that on the style itself.`, { fields: { 'details.footwear.sizeSystem': 'Change it on the style' } });
    if (now && !wanted) details = { ...sent, footwear: { ...sent?.footwear, sizeSystem: now } } as typeof sent;
    if (own && wanted && wanted !== now) system = wanted;
  }
  if (details !== undefined) {
    const { gstByPrice: _g, ...facts } = details ?? {};
    details = byPrice ? { ...facts, gstByPrice: true } : Object.keys(facts).length ? facts : null;
  }
  const data = {
    ...productIn({ ...rest, ...(menu !== undefined ? { menu } : {}) }),
    // A service never holds stock; the CHECK on products enforces it too.
    ...(merged.kind === 'service' ? { trackInventory: false, tracking: 'none' as const } : {}),
    ...(attributes !== undefined ? { attributes: attributes ?? Prisma.DbNull } : {}),
    ...(details !== undefined ? { details: jsonValue(details) } : {}),
    ...(custom ? { custom: custom as Prisma.InputJsonValue } : {}),
    ...(input.sku !== undefined ? { sku: input.sku.toUpperCase() } : {}),
    // Sent but empty means cleared.
    ...Object.fromEntries((['brand', 'description', 'barcode', 'hsn'] as const).filter((f) => f in input && !input[f]).map((f) => [f, null])),
  } as Prisma.ProductUncheckedUpdateInput;
  try {
    const p = await inTransaction(async (tx) => {
      const saved = await tx.product.update({ where: { id }, data });
      if (toVariants && (saved.variantGroupId ?? id) === id) {
        const shared = Object.fromEntries((['brand', 'categoryId', 'hsn', 'taxRate', 'cessRate', 'priceIncludesTax', 'description', 'minAdvertisedMinor', 'nonReturnable', 'details'] as const).filter((f) => f in data).map((f) => [f, (data as Record<string, unknown>)[f]]));
        const family = await tx.product.findMany({ where: { variantGroupId: id, id: { not: id } } });
        for (const v of family) { const now = { ...v, ...shared, details: { gstByPrice: byPrice } } as typeof v; assertItemMrp(now); assertAdvertised(now); }
        if (family.length && Object.keys(shared).length) await tx.product.updateMany({ where: { id: { in: family.map((v) => v.id) } }, data: shared });
      }
      if (system) await setSizeSystem(req.auth!.organizationId, id, system);
      if (details === undefined && byPrice !== wasByPrice) await setGstByPrice(req.auth!.organizationId, id, byPrice, Boolean(toVariants));
      return saved;
    });
    const changes = diff({ ...before, gstByPrice: wasByPrice, sizeSystem: systemOf(before.details) } as unknown as Record<string, unknown>, { ...p, gstByPrice: byPrice, sizeSystem: systemOf(p.details) } as unknown as Record<string, unknown>, ['sizeSystem', 'gstByPrice', 'name', 'salePriceMinor', 'mrpMinor', 'mrpExempt', 'taxRate', 'hsn', 'tracking', 'reorderLevelMilli', 'minAdvertisedMinor']);
    if (Object.keys(changes).length) await audit(req, { action: 'product.updated', entity: 'product', entityId: id, changes, summary: `Item ${p.name} updated` });
    res.json(productOut(p));
  } catch (e) {
    dupError(e);
  }
});

catalogRouter.post('/products/:id/archive', requirePermission('catalog.product.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const body = (req.body ?? {}) as { restore?: unknown; variants?: unknown };
  const restore = Boolean(body.restore);
  const r = await db().product.updateMany({ where: body.variants === true ? { OR: [{ id }, { variantGroupId: id }] } : { id }, data: { status: restore ? 'active' : 'archived' } });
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
