import { Router } from 'express';
import { type Types } from 'mongoose';
import { z } from 'zod';
import { ean13, MAX_WASTAGE_RATE } from '@godevsflow/shared/billing';
import { audit, diff } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { oid, page, search } from '../../lib/list';
import { optStr, minor, objectId, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Batch, Category, PRODUCT_KINDS, Product, Recipe, Serial, StockBalance } from '../../models/business';
import { Sequence } from '../../models';
import { ReservedStock } from '../../models/ecommerce';
import { customFromBody } from '../customization/custom-fields';

export const catalogRouter = Router();

// ---- categories --------------------------------------------------------------

const categorySchema = z.object({ name: z.string().trim().min(2, 'At least 2 characters').max(80), parentId: objectId.optional(), nonReturnable: z.boolean().optional() });

catalogRouter.get('/categories', requirePermission('catalog.product.view'), async (_req, res) => {
  const items = await Category.find({ archivedAt: null }).sort({ name: 1 }).lean();
  const counts = await Product.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { status: 'active' } }, { $group: { _id: '$categoryId', n: { $sum: 1 } } }]);
  const by = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: items.map((c) => ({ ...c, productCount: by.get(String(c._id)) ?? 0 })) });
});

catalogRouter.post('/categories', requirePermission('catalog.category.manage'), async (req, res) => {
  const input = parse(categorySchema, req.body);
  try {
    const [c] = await Category.create([input]);
    await audit(req, { action: 'category.created', entity: 'category', entityId: c!._id, summary: `Category ${input.name} created` });
    res.status(201).json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A category with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  }
});

catalogRouter.patch('/categories/:id', requirePermission('catalog.category.manage'), async (req, res) => {
  const input = parsePatch(categorySchema.partial(), req.body);
  const c = await Category.findOneAndUpdate({ _id: idParam(req, 'id', 'Category') }, { $set: input }, { returnDocument: 'after' }).lean();
  if (!c) throw notFound('Category');
  res.json(c);
});

catalogRouter.delete('/categories/:id', requirePermission('catalog.category.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Category');
  if (await Product.exists({ categoryId: id, status: 'active' })) throw conflict('Move or archive the products in this category first');
  await Category.updateOne({ _id: id }, { $set: { archivedAt: new Date() } });
  res.status(204).end();
});

// ---- products ----------------------------------------------------------------

const productSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(160),
  sku: z.string().trim().max(40).optional(),
  barcode: optStr(32),
  kind: z.enum(PRODUCT_KINDS).default('standard'),
  categoryId: objectId.optional().nullable(),
  brand: optStr(80),
  unit: z.string().trim().min(1).max(12).default('pcs'),
  hsn: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, 'HSN/SAC is 4, 6 or 8 digits').optional(),
  taxRate: rate.default(0),
  cessRate: rate.default(0),
  priceIncludesTax: z.boolean().default(true),
  salePriceMinor: minor.default(0),
  mrpMinor: minor.optional().nullable(),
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

async function nextSku(prefix = 'SKU') {
  const s = await Sequence.findOneAndUpdate({ key: `sku:${prefix}` }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
  return `${prefix}-${String(s!.value).padStart(5, '0')}`;
}

/** Internal EAN-13 in the GS1 "in-store" range (prefix 2), unique per tenant. */
async function nextBarcode() {
  const s = await Sequence.findOneAndUpdate({ key: 'barcode' }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
  return ean13(`29${String(s!.value).padStart(10, '0')}`);
}

function normaliseProduct(input: z.infer<typeof productSchema>) {
  const out: Record<string, unknown> = { ...input };
  if (input.kind === 'service') Object.assign(out, { trackInventory: false, tracking: 'none' });
  if (input.offer) out.offer = { priceMinor: input.offer.priceMinor, from: input.offer.from ? new Date(input.offer.from) : undefined, to: input.offer.to ? new Date(input.offer.to) : undefined };
  if (input.tracking === 'serial' && input.isWeighed) throw new AppError('VALIDATION_FAILED', 'Serialised items cannot be weighed', { fields: { isWeighed: 'Not with serial tracking' } });
  return out;
}

function dupError(e: unknown): never {
  if (isDuplicateKey(e)) {
    const key = Object.keys((e as { keyPattern?: Record<string, number> }).keyPattern ?? {}).find((k) => k !== 'organizationId') ?? 'sku';
    throw new AppError('VALIDATION_FAILED', `Another item already uses this ${key === 'pluCode' ? 'PLU code' : key}`, { fields: { [key]: 'Already in use' } });
  }
  throw e;
}

catalogRouter.get('/products', requirePermission('catalog.product.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 500);
  const filter: Record<string, unknown> = { status: req.query.status === 'archived' ? 'archived' : 'active', ...search(req, ['name', 'sku', 'barcode', 'brand', 'drug.genericName']) };
  if (oid(req.query.categoryId)) filter.categoryId = oid(req.query.categoryId);
  if (typeof req.query.kind === 'string' && req.query.kind) filter.kind = { $in: req.query.kind.split(',') };
  if (req.query.sellable === 'true') filter.kind = { $nin: ['raw_material', 'ingredient'] };
  const [items, total] = await Promise.all([Product.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(), Product.countDocuments(filter)]);
  // stock per product (optionally at a warehouse)
  const wh = oid(req.query.warehouseId);
  const stock = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([
    { $match: { productId: { $in: items.map((i) => i._id) }, ...(wh ? { warehouseId: wh } : {}) } },
    { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } },
  ]);
  const by = new Map(stock.map((s) => [String(s._id), s.q]));
  res.json({ items: items.map((i) => ({ ...i, stockMilli: by.get(String(i._id)) ?? 0 })), total, page: p, limit });
});

/** Exact lookup for the billing scanner: barcode, SKU, serial number, or weighed-item barcode. */
catalogRouter.get('/products/lookup', requirePermission('catalog.product.view'), async (req, res) => {
  const code = String(req.query.code ?? '').trim();
  if (!code) throw new AppError('VALIDATION_FAILED', 'Scan or type a code');
  let product = await Product.findOne({ status: 'active', $or: [{ barcode: code }, { sku: code.toUpperCase() }, { sku: code }] }).lean();
  let qtyMilli: number | undefined;
  let serialNo: string | undefined;
  if (!product && /^2\d{12}$/.test(code)) {
    const plu = code.slice(1, 7);
    product = await Product.findOne({ status: 'active', pluCode: plu, isWeighed: true }).lean();
    if (product) qtyMilli = Number(code.slice(7, 12));
  }
  if (!product) {
    const serial = await Serial.findOne({ serialNo: code.toUpperCase(), status: 'in_stock' }).lean();
    if (serial) {
      product = await Product.findOne({ _id: serial.productId, status: 'active' }).lean();
      serialNo = serial.serialNo;
    }
  }
  if (!product) throw notFound(`Nothing matches “${code}”. Item`);
  res.json({ product, qtyMilli, serialNo });
});

catalogRouter.get('/products/:id', requirePermission('catalog.product.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const product = await Product.findById(id).lean();
  if (!product) throw notFound('Product');
  const [stock, batches, variants, recipe] = await Promise.all([
    StockBalance.find({ productId: id, qtyMilli: { $ne: 0 } }).lean(),
    product.tracking === 'batch' ? Batch.find({ productId: id }).sort({ expiryDate: 1 }).lean() : [],
    Product.find({ variantGroupId: product.variantGroupId ?? id, _id: { $ne: id }, status: 'active' }, { name: 1, sku: 1, attributes: 1, salePriceMinor: 1 }).lean(),
    product.kind === 'menu_item' ? Recipe.findOne({ productId: id }).lean() : null,
  ]);
  const serials = product.tracking === 'serial' ? await Serial.find({ productId: id, status: 'in_stock' }, { serialNo: 1, warehouseId: 1 }).limit(500).lean() : [];
  // Units held for open workshop jobs / confirmed online orders, per stock location.
  const reserved = await ReservedStock.find({ productId: id, qtyMilli: { $gt: 0 } }, { warehouseId: 1, qtyMilli: 1 }).lean();
  res.json({ product, stock, reserved, batches, serials, variants, recipe });
});

catalogRouter.post('/products', requirePermission('catalog.product.create'), async (req, res) => {
  const input = parse(productSchema, req.body);
  const doc = normaliseProduct(input);
  const custom = await customFromBody(req, 'product');
  if (custom) (doc as Record<string, unknown>).custom = custom;
  doc.sku = input.sku?.toUpperCase() || (await nextSku(input.kind === 'service' ? 'SRV' : 'SKU'));
  if (!input.barcode && input.kind !== 'service' && !input.isWeighed) doc.barcode = await nextBarcode();
  try {
    const [p] = await Product.create([doc]);
    await audit(req, { action: 'product.created', entity: 'product', entityId: p!._id, summary: `Item ${p!.name} created` });
    res.status(201).json(p);
  } catch (e) {
    dupError(e);
  }
});

/** Creates one item per combination of attribute values (e.g. size × colour) sharing a variant group. */
catalogRouter.post('/products/:id/variants', requirePermission('catalog.product.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const input = parse(z.object({ attributes: z.record(z.string().trim().min(1).max(30), z.array(z.string().trim().min(1).max(30)).min(1).max(30)), priceDeltaMinor: z.record(z.string(), z.number().int()).optional() }), req.body);
  const base = await Product.findById(id).lean();
  if (!base) throw notFound('Product');
  const keys = Object.keys(input.attributes);
  if (!keys.length || keys.length > 4) throw new AppError('VALIDATION_FAILED', 'Choose one to four attributes');
  let combos: Record<string, string>[] = [{}];
  for (const k of keys) combos = combos.flatMap((c) => input.attributes[k]!.map((v) => ({ ...c, [k]: v })));
  if (combos.length > 200) throw new AppError('VALIDATION_FAILED', 'That would create more than 200 variants');
  const created = [];
  const { _id, createdAt, updatedAt, sku, barcode, attributes, variantGroupId, ...rest } = base as typeof base & { createdAt?: Date; updatedAt?: Date };
  void _id; void createdAt; void updatedAt; void barcode; void attributes; void variantGroupId;
  await Product.updateOne({ _id: id }, { $set: { variantGroupId: id } });
  for (const c of combos) {
    const suffix = Object.values(c).map((v) => v.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()).join('-');
    const delta = Object.values(c).reduce((a, v) => a + (input.priceDeltaMinor?.[v] ?? 0), 0);
    try {
      const [p] = await Product.create([{ ...rest, name: `${base.name} — ${Object.values(c).join(' / ')}`, sku: `${sku}-${suffix}`, barcode: await nextBarcode(), attributes: c, variantGroupId: id, salePriceMinor: Math.max(0, (base.salePriceMinor ?? 0) + delta) }]);
      created.push(p);
    } catch (e) {
      if (!isDuplicateKey(e)) throw e; // existing combination: skip
    }
  }
  await audit(req, { action: 'product.variants_created', entity: 'product', entityId: id, summary: `${created.length} variants of ${base.name} created` });
  res.status(201).json({ created: created.length, items: created });
});

catalogRouter.patch('/products/:id', requirePermission('catalog.product.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const input = parsePatch(productSchema.partial(), req.body);
  const before = await Product.findById(id).lean();
  if (!before) throw notFound('Product');
  if (input.tracking && input.tracking !== before.tracking && (await StockBalance.exists({ productId: id, qtyMilli: { $ne: 0 } }))) {
    throw new AppError('VALIDATION_FAILED', 'Tracking cannot change while the item has stock', { fields: { tracking: 'Clear stock first' } });
  }
  const priceFields = ['salePriceMinor', 'mrpMinor', 'wholesalePriceMinor', 'purchasePriceMinor'] as const;
  if (priceFields.some((f) => f in input && input[f] !== before[f]) && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'catalog.price.edit').allowed && !(await import('@godevsflow/shared/permissions')).evaluate(req.auth!, 'catalog.product.create').allowed) {
    throw new AppError('FORBIDDEN', 'You cannot change prices', { permission: 'catalog.price.edit' });
  }
  const doc = normaliseProduct({ ...(before as unknown as z.infer<typeof productSchema>), ...input });
  const custom = await customFromBody(req, 'product', before);
  try {
    const p = await Product.findOneAndUpdate({ _id: id }, { $set: { ...Object.fromEntries(Object.keys(input).map((k) => [k, doc[k]])), ...(custom && { custom }) } }, { returnDocument: 'after' }).lean();
    const changes = diff(before as unknown as Record<string, unknown>, p as unknown as Record<string, unknown>, ['name', 'salePriceMinor', 'mrpMinor', 'taxRate', 'hsn', 'tracking', 'reorderLevelMilli']);
    if (Object.keys(changes).length) await audit(req, { action: 'product.updated', entity: 'product', entityId: id, changes, summary: `Item ${p!.name} updated` });
    res.json(p);
  } catch (e) {
    dupError(e);
  }
});

catalogRouter.post('/products/:id/archive', requirePermission('catalog.product.delete'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const p = await Product.findOneAndUpdate({ _id: id }, { $set: { status: req.body?.restore ? 'active' : 'archived' } }, { returnDocument: 'after' }).lean();
  if (!p) throw notFound('Product');
  await audit(req, { action: req.body?.restore ? 'product.restored' : 'product.archived', entity: 'product', entityId: id, summary: `Item ${p.name} ${req.body?.restore ? 'restored' : 'archived'}` });
  res.json(p);
});

// ---- recipes (restaurant) — live here because they are part of the item definition

catalogRouter.put('/products/:id/recipe', requirePermission('restaurant.recipe.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Product');
  const input = parse(z.object({ ingredients: z.array(z.object({ productId: objectId, qtyMilli: z.number().int().positive(), wastageRate: z.number().int().min(0).max(MAX_WASTAGE_RATE, 'Expected wastage can be at most 90%').default(0) })).max(60), note: optStr(500) }), req.body);
  const p = await Product.findById(id).lean();
  if (!p || p.kind !== 'menu_item') throw new AppError('VALIDATION_FAILED', 'Recipes belong to menu items');
  if (input.ingredients.some((i) => i.productId === String(id))) throw new AppError('VALIDATION_FAILED', 'An item cannot be its own ingredient');
  const r = await Recipe.findOneAndUpdate({ productId: id }, { $set: { ingredients: input.ingredients, note: input.note } }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: 'recipe.saved', entity: 'product', entityId: id, summary: `Recipe for ${p.name} saved` });
  res.json(r);
});
