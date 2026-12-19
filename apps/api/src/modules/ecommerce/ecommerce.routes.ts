/** E-commerce back office: storefront settings, online catalogue, coupons and online order fulfilment. */
import { Router, type Request } from 'express';
import { type ClientSession, type Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, page, search } from '../../lib/list';
import { withoutTenant } from '../../lib/tenant-context';
import { minor, objectId, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Warehouse } from '../../models';
import { Category, CustomerReceipt, Product, SalesInvoice, Serial } from '../../models/business';
import { Coupon, CouponUse, OnlineListing, OnlineOrder, StockReservation, Storefront } from '../../models/ecommerce';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { createReturn, createSale, receivePayment } from '../sales/sales.service';
import { SLUG_RE, availability, endReservations, fulfilmentCtx, keepHolds, loadStore, randomToken, reserveStock, shippingService, sweepHoldsLazily, variantLabel } from './ecommerce.service';

export const ecommerceRouter = Router();

// ------------------------------------------------------------------ storefront settings

const RESERVED_SLUGS = new Set(['admin', 'api', 'app', 'login', 'platform', 'shop', 'store', 'www', 'help', 'support']);
const httpsUrl = z.string().trim().max(500).regex(/^https?:\/\/[^\s"'<>]+$/i, 'Use a full http(s) image link');

ecommerceRouter.get('/storefront', requirePermission('ecommerce.listing.view'), async (_req, res) => {
  res.json({ storefront: await loadStore() });
});

ecommerceRouter.put('/storefront', requirePermission('ecommerce.listing.manage'), async (req, res) => {
  const input = parse(z.object({
    slug: z.string().trim().toLowerCase().regex(SLUG_RE, 'Use 3–40 lowercase letters, digits or hyphens'),
    enabled: z.boolean(), displayName: z.string().trim().min(2).max(80), tagline: optStr(160),
    branchId: objectId, warehouseId: objectId,
    codEnabled: z.boolean(), codMaxMinor: minor.default(0), onlinePayEnabled: z.boolean().default(false),
    shippingFeeMinor: minor.max(1_000_000).default(0), freeShippingAboveMinor: minor.default(0),
    supportPhone: optStr(20), supportEmail: z.string().trim().email().max(120).optional().or(z.literal('').transform(() => undefined)), returnPolicy: optStr(1500),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).default('#7c3aed'),
  }).strict(), req.body);
  if (RESERVED_SLUGS.has(input.slug)) throw new AppError('VALIDATION_FAILED', 'That address is reserved', { fields: { slug: 'Reserved' } });
  const wh = await Warehouse.findOne({ _id: input.warehouseId, branchId: input.branchId, archivedAt: null }).lean();
  if (!wh) throw new AppError('VALIDATION_FAILED', 'Choose a stock location of the selected branch', { fields: { warehouseId: 'Not in this branch' } });
  if (!input.codEnabled && !input.onlinePayEnabled && input.enabled) throw new AppError('VALIDATION_FAILED', 'Enable cash on delivery or online payment before opening the store', { fields: { codEnabled: 'Choose at least one' } });
  const mine = await loadStore();
  // The slug is the only thing that identifies a store publicly, so it is checked across every organisation.
  const taken = await withoutTenant('storefront: slug uniqueness across organisations', () => Storefront.exists({ slug: input.slug, ...(mine ? { _id: { $ne: mine._id } } : {}) }));
  if (taken) throw new AppError('VALIDATION_FAILED', 'That store address is already taken', { fields: { slug: 'Taken' } });
  try {
    const out = await Storefront.findOneAndUpdate({}, { $set: input }, { upsert: true, returnDocument: 'after' }).lean();
    await audit(req, { action: 'storefront.updated', entity: 'storefront', entityId: out!._id, summary: `Storefront /shop/${input.slug} ${input.enabled ? 'open' : 'closed'}` });
    res.json({ storefront: out });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'That store address is already taken', { fields: { slug: 'Taken' } });
    throw e;
  }
});

// ------------------------------------------------------------------ online catalogue

const SELLABLE = ['standard', 'finished_good', 'medicine'];

ecommerceRouter.get('/online-listings', requirePermission('ecommerce.listing.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 200);
  const store = await loadStore();
  // catalogue rows are variant-group parents and standalone items
  const filter: Record<string, unknown> = { status: 'active', kind: { $in: SELLABLE }, $and: [{ $or: [{ variantGroupId: null }, { $expr: { $eq: ['$variantGroupId', '$_id'] } }] }, search(req, ['name', 'sku'])] };
  if (req.query.published === 'true' || req.query.published === 'false') {
    const ids = (await OnlineListing.find({ published: true }, { productId: 1 }).lean()).map((l) => l.productId);
    filter._id = req.query.published === 'true' ? { $in: ids } : { $nin: ids };
  }
  const [items, total, publishedCount] = await Promise.all([Product.find(filter, { name: 1, sku: 1, salePriceMinor: 1, mrpMinor: 1, offer: 1, categoryId: 1, variantGroupId: 1, tracking: 1, taxRate: 1, attributes: 1 }).sort({ name: 1 }).skip(skip).limit(limit).lean(), Product.countDocuments(filter), OnlineListing.countDocuments({ published: true })]);
  const ids = items.map((i) => i._id);
  const [listings, variants, cats] = await Promise.all([
    OnlineListing.find({ productId: { $in: ids } }).lean(),
    Product.find({ variantGroupId: { $in: ids }, status: 'active' }, { name: 1, sku: 1, attributes: 1, variantGroupId: 1, salePriceMinor: 1 }).lean(),
    Category.find({}, { name: 1 }).lean(),
  ]);
  const childrenOf = new Map<string, typeof variants>();
  for (const v of variants) if (String(v._id) !== String(v.variantGroupId)) childrenOf.set(String(v.variantGroupId), [...(childrenOf.get(String(v.variantGroupId)) ?? []), v]);
  const sellableIds = items.flatMap((i) => (childrenOf.get(String(i._id))?.map((c) => c._id) ?? [i._id]));
  const stock = store ? await availability({}, store.warehouseId as Types.ObjectId, sellableIds) : new Map();
  const lBy = new Map(listings.map((l) => [String(l.productId), l]));
  const catBy = new Map(cats.map((c) => [String(c._id), c.name]));
  res.json({
    items: items.map((i) => {
      const kids = childrenOf.get(String(i._id)) ?? [];
      const units = kids.length ? kids : [i];
      const listing = lBy.get(String(i._id));
      return {
        product: { _id: i._id, name: i.name, sku: i.sku, salePriceMinor: i.salePriceMinor, mrpMinor: i.mrpMinor, category: i.categoryId ? catBy.get(String(i.categoryId)) : undefined, serial: i.tracking === 'serial' },
        listing: listing ?? null,
        variants: units.map((u) => {
          const s = stock.get(String(u._id));
          const lv = listing?.variants.find((v) => String(v.productId) === String(u._id));
          return { productId: u._id, label: kids.length ? variantLabel(u.attributes as never) : '', sku: u.sku, published: lv ? lv.published : true, onHandMilli: s?.onHand ?? 0, reservedMilli: s?.reserved ?? 0, availableMilli: s?.available ?? 0 };
        }),
      };
    }),
    total, page: p, limit, publishedCount, storefront: store ? { slug: store.slug, enabled: store.enabled, warehouseId: store.warehouseId } : null,
  });
});

ecommerceRouter.put('/online-listings/:productId', requirePermission('ecommerce.listing.manage'), async (req, res) => {
  const productId = idParam(req, 'productId', 'Product');
  const input = parse(z.object({
    published: z.boolean(), title: z.string().trim().min(2).max(140), description: optStr(4000),
    images: z.array(httpsUrl).max(8).default([]), sort: z.number().int().min(0).max(100_000).default(0),
    variants: z.array(z.object({ productId: objectId, published: z.boolean() })).max(200).default([]),
  }).strict(), req.body);
  const product = await Product.findOne({ _id: productId, status: 'active' }).lean();
  if (!product) throw notFound('Product');
  if (product.variantGroupId && String(product.variantGroupId) !== String(product._id)) throw new AppError('VALIDATION_FAILED', 'Publish the parent item; variants are listed under it');
  if (!SELLABLE.includes(product.kind ?? 'standard')) throw new AppError('VALIDATION_FAILED', 'Only stocked goods can be sold online');
  const kids = await Product.find({ variantGroupId: productId, _id: { $ne: productId }, status: 'active' }, { attributes: 1, tracking: 1 }).lean();
  const units = kids.length ? kids : [product];
  const existing = await OnlineListing.findOne({ productId }).lean();
  const flag = new Map(input.variants.map((v) => [v.productId, v.published]));
  const variants = units.map((u) => {
    const prev = existing?.variants.find((v) => String(v.productId) === String(u._id));
    return { productId: u._id, key: prev?.key ?? randomToken(6), label: kids.length ? variantLabel(u.attributes as never) : '', published: flag.get(String(u._id)) ?? prev?.published ?? true };
  });
  if (input.published && !variants.some((v) => v.published)) throw new AppError('VALIDATION_FAILED', 'Publish at least one variant', { fields: { variants: 'None published' } });
  const out = await OnlineListing.findOneAndUpdate({ productId }, {
    $set: { published: input.published, title: input.title, description: input.description, images: input.images, sort: input.sort, variants, ...(input.published && !existing?.published ? { publishedAt: new Date() } : {}) },
    $setOnInsert: { publicId: randomToken(9) },
  }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: input.published ? 'listing.published' : 'listing.updated', entity: 'onlineListing', entityId: out!._id, summary: `${input.title} ${input.published ? 'published' : 'hidden'} online` });
  res.json(out);
});

// ------------------------------------------------------------------ coupons

const couponSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,23}$/, 'Use 3–24 letters, digits, - or _'),
  description: optStr(200), kind: z.enum(['percent', 'flat']),
  rate: z.number().int().min(0).max(9000).default(0), flatMinor: minor.default(0), maxDiscountMinor: minor.default(0), minOrderMinor: minor.default(0),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  usageLimit: z.number().int().min(0).max(1_000_000).default(0), perCustomerLimit: z.number().int().min(0).max(100).default(0), active: z.boolean().default(true),
}).strict();

function couponDoc(c: z.infer<typeof couponSchema>) {
  if (c.kind === 'percent' && !c.rate) throw new AppError('VALIDATION_FAILED', 'Enter the discount percentage', { fields: { rate: 'Required' } });
  if (c.kind === 'flat' && !c.flatMinor) throw new AppError('VALIDATION_FAILED', 'Enter the discount amount', { fields: { flatMinor: 'Required' } });
  const from = c.validFrom ? new Date(`${c.validFrom}T00:00:00`) : undefined;
  const to = c.validTo ? new Date(`${c.validTo}T23:59:59.999`) : undefined;
  if (from && to && to < from) throw new AppError('VALIDATION_FAILED', 'The end date is before the start date', { fields: { validTo: 'Before start' } });
  return { ...c, validFrom: from ?? null, validTo: to ?? null, rate: c.kind === 'percent' ? c.rate : 0, flatMinor: c.kind === 'flat' ? c.flatMinor : 0 };
}

ecommerceRouter.get('/coupons', requirePermission('ecommerce.coupon.view'), async (req, res) => {
  const items = await Coupon.find(search(req, ['code', 'description'])).sort({ active: -1, createdAt: -1 }).limit(500).lean();
  const now = new Date();
  res.json({ items: items.map((c) => ({ ...c, state: !c.active ? 'inactive' : c.validTo && c.validTo < now ? 'expired' : c.validFrom && c.validFrom > now ? 'scheduled' : c.usageLimit && c.usedCount >= c.usageLimit ? 'exhausted' : 'live' })) });
});

ecommerceRouter.post('/coupons', requirePermission('ecommerce.coupon.manage'), async (req, res) => {
  const doc = couponDoc(parse(couponSchema, req.body));
  try {
    const [c] = await Coupon.create([{ ...doc, createdBy: req.auth!.userId }]);
    await audit(req, { action: 'coupon.created', entity: 'coupon', entityId: c!._id, summary: `Coupon ${c!.code} created` });
    res.status(201).json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A coupon with this code exists', { fields: { code: 'Already used' } });
    throw e;
  }
});

ecommerceRouter.patch('/coupons/:id', requirePermission('ecommerce.coupon.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Coupon');
  const before = await Coupon.findById(id).lean();
  if (!before) throw notFound('Coupon');
  const doc = couponDoc(parse(couponSchema, req.body));
  if (doc.code !== before.code && before.usedCount > 0) throw new AppError('VALIDATION_FAILED', 'A redeemed coupon keeps its code; create a new coupon instead', { fields: { code: 'Already redeemed' } });
  try {
    const out = await Coupon.findOneAndUpdate({ _id: id }, { $set: doc }, { returnDocument: 'after' }).lean();
    await audit(req, { action: 'coupon.updated', entity: 'coupon', entityId: id, summary: `Coupon ${doc.code} ${doc.active ? 'updated' : 'deactivated'}` });
    res.json(out);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A coupon with this code exists', { fields: { code: 'Already used' } });
    throw e;
  }
});

// ------------------------------------------------------------------ online orders

ecommerceRouter.get('/online-orders', requirePermission('ecommerce.order.view'), async (req, res) => {
  await sweepHoldsLazily(req.auth!.organizationId as Types.ObjectId);
  const { limit, skip, page: p } = page(req, 300);
  const scope = branchScope(req);
  const filter: Record<string, unknown> = { ...scope, ...search(req, ['number', 'customer.name', 'customer.phone', 'invoiceNumber', 'courier.awb']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',').slice(0, 10) };
  if (typeof req.query.payment === 'string' && /^[a-z_]{3,20}$/.test(req.query.payment)) filter.paymentStatus = req.query.payment;
  const [items, total, counts] = await Promise.all([
    OnlineOrder.find(filter, { history: 0 }).sort({ placedAt: -1 }).skip(skip).limit(limit).lean(),
    OnlineOrder.countDocuments(filter),
    OnlineOrder.aggregate([{ $match: scope }, { $group: { _id: '$status', n: { $sum: 1 }, value: { $sum: '$totalMinor' } } }]),
  ]);
  res.json({ items, total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c._id, { n: c.n, valueMinor: c.value }])) });
});

async function loadOrder(req: Request) {
  const o = await OnlineOrder.findOne({ _id: idParam(req, 'id', 'Order'), ...branchScope(req) }).lean();
  if (!o) throw notFound('Order');
  return o;
}

ecommerceRouter.get('/online-orders/:id', requirePermission('ecommerce.order.view'), async (req, res) => {
  const o = await loadOrder(req);
  const [reservations, invoice, creditNotes] = await Promise.all([
    StockReservation.find({ orderId: o._id }).lean(),
    o.invoiceId ? SalesInvoice.findById(o.invoiceId, { number: 1, totalMinor: 1, balanceMinor: 1, paidMinor: 1, status: 1, date: 1, lines: 1 }).lean() : null,
    SalesInvoice.find({ originalInvoiceId: o.invoiceId ?? null, kind: 'credit_note' }, { number: 1, totalMinor: 1, date: 1, status: 1 }).lean(),
  ]);
  const branch = await Branch.findById(o.branchId, { name: 1 }).lean();
  // Serial-tracked lines: the serials in stock at the online warehouse, to choose from when packing.
  const serialProducts = o.status === 'confirmed' ? await Product.find({ _id: { $in: o.lines.map((l) => l.productId) }, tracking: 'serial' }, { _id: 1 }).lean() : [];
  const serialChoices: Record<number, string[]> = {};
  for (const [i, l] of o.lines.entries()) {
    if (!serialProducts.some((p) => String(p._id) === String(l.productId))) continue;
    serialChoices[i] = (await Serial.find({ productId: l.productId, warehouseId: o.warehouseId, status: 'in_stock' }, { serialNo: 1 }).sort({ serialNo: 1 }).limit(200).lean()).map((x) => x.serialNo);
  }
  res.json({ order: o, reservations, invoice, creditNotes: o.invoiceId ? creditNotes : [], branchName: branch?.name, serialChoices });
});

/** Moves an order from one status to another inside the caller's transaction; a concurrent change aborts with CONFLICT. */
async function transition(ctx: { session?: ClientSession }, req: Request, id: Types.ObjectId, from: string[], to: string, set: Record<string, unknown> = {}, note?: string) {
  const r = await OnlineOrder.updateOne({ _id: id, status: { $in: from } }, { $set: { status: to, ...set }, $push: { history: { status: to, at: new Date(), by: req.auth!.userName, note } } }, { session: ctx.session });
  if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
}

const STATUS_WORD: Record<string, string> = { new: 'new', confirmed: 'confirmed', packed: 'packed', shipped: 'shipped', delivered: 'delivered', cancelled: 'cancelled', rto: 'returned to origin', returned: 'returned' };
function expect(o: { status: string }, allowed: string[], action: string) {
  if (!allowed.includes(o.status)) throw new AppError('INVALID_STATE', `A ${STATUS_WORD[o.status] ?? o.status} order cannot be ${action}`);
}

ecommerceRouter.post('/online-orders/:id/confirm', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const o = await loadOrder(req);
  expect(o, ['new'], 'confirmed');
  await sweepHoldsLazily(req.auth!.organizationId as Types.ObjectId);
  await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    // The checkout hold becomes lasting; an order whose hold lapsed (or a legacy order) takes a new one.
    if (!(await keepHolds(ctx, o._id))) await reserveStock(ctx, { _id: o._id, warehouseId: o.warehouseId as Types.ObjectId, lines: o.lines as never });
    await transition(ctx, req, o._id, ['new'], 'confirmed', { reserved: true, confirmedBy: req.auth!.userId });
  });
  await audit(req, { action: 'online_order.confirmed', entity: 'onlineOrder', entityId: o._id, branchId: o.branchId as Types.ObjectId, summary: `${o.number} confirmed; stock reserved` });
  res.json(await OnlineOrder.findById(o._id).lean());
});

/** Packing. Serial-tracked items need their serial numbers chosen here (from stock in the online warehouse). */
ecommerceRouter.post('/online-orders/:id/pack', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const input = parse(z.object({ serials: z.array(z.object({ index: z.number().int().min(0).max(200), serialNos: z.array(z.string().trim().min(1).max(40)).min(1).max(MAX_SERIAL_UNITS) }).strict()).max(50).default([]) }).strict(), req.body ?? {});
  const o = await loadOrder(req);
  expect(o, ['confirmed'], 'packed');
  const products = new Map((await Product.find({ _id: { $in: o.lines.map((l) => l.productId) } }, { tracking: 1, name: 1 }).lean()).map((p) => [String(p._id), p]));
  const chosen = new Map(input.serials.map((x) => [x.index, [...new Set(x.serialNos.map((n) => n.toUpperCase()))]]));
  const set: Record<string, unknown> = {};
  for (const [i, l] of o.lines.entries()) {
    const p = products.get(String(l.productId));
    if (p?.tracking !== 'serial') { if (chosen.has(i)) throw new AppError('VALIDATION_FAILED', `${l.name} is not serial-tracked`, { fields: { [`serials.${i}`]: 'Not serial-tracked' } }); continue; }
    const units = (l.qtyMilli ?? 0) / 1000;
    const sns = chosen.get(i) ?? [];
    if (sns.length !== units) throw new AppError('VALIDATION_FAILED', `Choose ${units} serial number${units === 1 ? '' : 's'} for ${l.name}`, { fields: { [`serials.${i}`]: `${units} serial number(s) needed` } });
    const found = await Serial.find({ productId: l.productId, serialNo: { $in: sns }, status: 'in_stock', warehouseId: o.warehouseId }, { serialNo: 1 }).lean();
    const missing = sns.filter((n) => !found.some((f) => f.serialNo === n));
    if (missing.length) throw new AppError('VALIDATION_FAILED', `Not in stock in the online warehouse: ${missing.join(', ')}`, { fields: { [`serials.${i}`]: 'Serial not in stock' } });
    set[`lines.${i}.serialNos`] = sns;
  }
  const all = [...chosen.values()].flat();
  if (new Set(all).size !== all.length) throw new AppError('VALIDATION_FAILED', 'A serial number is chosen twice');
  await transition({}, req, o._id, ['confirmed'], 'packed', set);
  await audit(req, { action: 'online_order.packed', entity: 'onlineOrder', entityId: o._id, summary: `${o.number} packed` });
  res.json(await OnlineOrder.findById(o._id).lean());
});

/**
 * Hands the parcel to the courier and issues the GST invoice (invoice at dispatch, as goods leave the
 * warehouse). The sale deducts stock and the reservation is consumed in the same transaction.
 */
ecommerceRouter.post('/online-orders/:id/ship', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const input = parse(z.object({ courierName: z.string().trim().min(2).max(60), awb: z.string().trim().min(4).max(40).regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and hyphens only'), trackingUrl: httpsUrl.optional() }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['packed'], 'shipped');
  if (o.paymentMethod === 'online' && o.paymentStatus !== 'paid') throw new AppError('INVALID_STATE', 'Online payment is not confirmed yet. Record the payment before dispatch.');
  const key = `online-order:${o._id}:invoice`;
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    await endReservations(ctx, o._id, 'consumed');
    const lines: { productId: string; qtyMilli: number; unitPriceMinor: number; discountMinor?: number; name: string; serialNos?: string[] }[] = o.lines.map((l) => ({ productId: String(l.productId), qtyMilli: l.qtyMilli!, unitPriceMinor: l.unitPriceMinor!, discountMinor: l.discountMinor || undefined, name: `${l.name}`.slice(0, 160), serialNos: l.serialNos?.length ? l.serialNos : undefined }));
    if (o.shippingMinor) lines.push({ productId: String(await shippingService(ctx)), qtyMilli: 1000, unitPriceMinor: o.shippingMinor, discountMinor: undefined, name: 'Shipping & handling' });
    // A payment confirmed with a receipt (advance) settles the invoice from that receipt; older orders
    // confirmed before receipts existed carry the payment on the invoice itself.
    const advance = o.paymentStatus === 'paid' && o.payment?.receiptId ? await CustomerReceipt.findById(o.payment.receiptId, null, { session }).lean() : null;
    const payments = o.paymentStatus === 'paid' && o.payment?.amountMinor && !advance ? [{ method: o.payment.method ?? 'upi', amountMinor: o.payment.amountMinor, reference: o.payment.reference ?? undefined }] : [];
    let sale = await createSale(fulfilmentCtx(ctx), {
      branchId: String(o.branchId), warehouseId: String(o.warehouseId), customerId: String(o.customerId), lines, payments,
      notes: `Online order ${o.number} · ${input.courierName} AWB ${input.awb}`, idempotencyKey: key, source: { kind: 'online_order', id: o._id, number: o.number }, trustedPrices: true,
    });
    if (advance) {
      const used = (advance.allocations ?? []).reduce((a, x) => a + (x.amountMinor ?? 0), 0);
      const apply = Math.min((advance.amountMinor ?? 0) - used, sale.balanceMinor ?? 0);
      if (apply > 0) {
        const after = (sale.balanceMinor ?? 0) - apply;
        await SalesInvoice.updateOne({ _id: sale._id }, { $inc: { balanceMinor: -apply, paidMinor: apply }, $set: { status: after === 0 ? 'paid' : 'partial' } }, { session });
        await CustomerReceipt.updateOne({ _id: advance._id }, { $push: { allocations: { invoiceId: sale._id, number: sale.number, amountMinor: apply } } }, { session });
        sale = (await SalesInvoice.findById(sale._id, null, { session }).lean())!;
      }
    }
    await transition(ctx, req, o._id, ['packed'], 'shipped', { reserved: false, invoiceId: sale._id, invoiceNumber: sale.number, courier: { name: input.courierName, awb: input.awb.toUpperCase(), trackingUrl: input.trackingUrl } }, `${input.courierName} ${input.awb.toUpperCase()}`);
    return sale;
  });
  await audit(req, { action: 'online_order.shipped', entity: 'onlineOrder', entityId: o._id, branchId: o.branchId as Types.ObjectId, summary: `${o.number} shipped via ${input.courierName} (${input.awb}); invoice ${inv.number}` });
  res.status(201).json({ order: await OnlineOrder.findById(o._id).lean(), invoice: { _id: inv._id, number: inv.number, totalMinor: inv.totalMinor, balanceMinor: inv.balanceMinor } });
});

/** Delivery confirmed by the courier. For cash on delivery, the collected amount is receipted against the invoice. */
ecommerceRouter.post('/online-orders/:id/deliver', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const input = parse(z.object({ codMethod: z.enum(['cash', 'bank', 'upi']).default('bank'), reference: optStr(80) }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['shipped'], 'marked delivered');
  const receipt = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const inv = o.invoiceId ? await SalesInvoice.findById(o.invoiceId, null, { session }).lean() : null;
    let rc = null;
    if (o.paymentMethod === 'cod' && inv && (inv.balanceMinor ?? 0) > 0) {
      rc = await receivePayment(ctx, { customerId: String(o.customerId), amountMinor: inv.balanceMinor!, method: input.codMethod, reference: input.reference ?? `COD ${o.courier?.name ?? ''} ${o.courier?.awb ?? ''}`.trim(), note: `Cash on delivery for ${o.number}`, branchId: String(o.branchId), invoiceId: String(inv._id) });
    }
    await transition(ctx, req, o._id, ['shipped'], 'delivered', o.paymentMethod === 'cod' ? { paymentStatus: 'cod_collected', payment: { gateway: 'cod', method: input.codMethod, reference: rc?.number, amountMinor: rc?.amountMinor ?? 0, at: new Date(), by: req.auth!.userName } } : {});
    return rc;
  });
  await audit(req, { action: 'online_order.delivered', entity: 'onlineOrder', entityId: o._id, summary: `${o.number} delivered${receipt ? `; COD receipt ${receipt.number}` : ''}` });
  res.json({ order: await OnlineOrder.findById(o._id).lean(), receipt: receipt ? { number: receipt.number, amountMinor: receipt.amountMinor } : null });
});

ecommerceRouter.post('/online-orders/:id/cancel', requirePermission('ecommerce.order.void'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['new', 'confirmed', 'packed'], 'cancelled');
  await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    await endReservations(ctx, o._id, 'released');
    if (o.couponId) {
      await Coupon.updateOne({ _id: o.couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session });
      if (o.customer?.phone) await CouponUse.updateOne({ couponId: o.couponId, phone: o.customer.phone, count: { $gt: 0 } }, { $inc: { count: -1 } }, { session });
    }
    const pay = o.paymentStatus === 'paid' ? 'refund_pending' : o.paymentMethod === 'cod' || o.paymentStatus === 'pending' ? 'not_applicable' : o.paymentStatus;
    await transition(ctx, req, o._id, ['new', 'confirmed', 'packed'], 'cancelled', { reserved: false, cancelReason: reason, paymentStatus: pay }, reason);
  });
  await audit(req, { action: 'online_order.cancelled', entity: 'onlineOrder', entityId: o._id, summary: `${o.number} cancelled: ${reason}` });
  res.json(await OnlineOrder.findById(o._id).lean());
});

const REFUND = z.enum(['cash', 'upi', 'card', 'bank', 'store_credit']);
const MAX_SERIAL_UNITS = 20;

/** Parcel came back undelivered: everything (goods and shipping) is credited and the goods go back on the shelf. */
ecommerceRouter.post('/online-orders/:id/rto', requirePermission('ecommerce.order.refund'), async (req, res) => {
  const input = parse(z.object({ reason: z.string().trim().min(3).max(300), refundMethod: REFUND.optional() }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['shipped'], 'marked returned to origin');
  const key = req.get('idempotency-key')?.slice(0, 80);
  const cn = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const inv = await SalesInvoice.findById(o.invoiceId, null, { session }).lean();
    if (!inv) throw notFound('Invoice');
    const lines = inv.lines.map((l, index) => ({ index, qtyMilli: (l.qtyMilli ?? 0) - (l.returnedQtyMilli ?? 0) })).filter((l) => l.qtyMilli > 0);
    const unpaid = (inv.balanceMinor ?? 0) >= inv.totalMinor;
    if (!unpaid && !input.refundMethod) throw new AppError('VALIDATION_FAILED', 'This order was paid. Choose how the refund is given.', { fields: { refundMethod: 'Required' } });
    const c = await createReturn(ctx, inv._id, { lines, refundMethod: unpaid ? 'adjust_balance' : input.refundMethod!, reason: `RTO ${o.number}: ${input.reason}`, restock: true, idempotencyKey: key, allowNonReturnable: true });
    await transition(ctx, req, o._id, ['shipped'], 'rto', { paymentStatus: unpaid ? 'not_applicable' : 'refunded' }, input.reason);
    await OnlineOrder.updateOne({ _id: o._id }, { $push: { creditNotes: { id: c._id, number: c.number, totalMinor: c.totalMinor, kind: 'rto', at: new Date() } } }, { session });
    return c;
  });
  await audit(req, { action: 'online_order.rto', entity: 'onlineOrder', entityId: o._id, summary: `${o.number} returned to origin; credit note ${cn.number}` });
  res.status(201).json({ order: await OnlineOrder.findById(o._id).lean(), creditNote: { _id: cn._id, number: cn.number, totalMinor: cn.totalMinor } });
});

/** Customer return after delivery: chosen items are credited (shipping is not refunded) and restocked. */
ecommerceRouter.post('/online-orders/:id/return', requirePermission('ecommerce.order.refund'), async (req, res) => {
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0).max(200), qtyMilli: z.number().int().positive() }).strict()).min(1).max(50), refundMethod: REFUND, reason: z.string().trim().min(3).max(300), restock: z.boolean().default(true) }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['delivered'], 'returned');
  for (const l of input.lines) if (l.index >= o.lines.length) throw new AppError('VALIDATION_FAILED', 'Choose items from this order', { fields: { lines: 'Unknown item' } });
  const key = req.get('idempotency-key')?.slice(0, 80);
  const cn = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const c = await createReturn(ctx, o.invoiceId as Types.ObjectId, { lines: input.lines, refundMethod: input.refundMethod, reason: `Return ${o.number}: ${input.reason}`, restock: input.restock, idempotencyKey: key });
    const inv = await SalesInvoice.findById(o.invoiceId, { lines: 1 }, { session }).lean();
    const allBack = inv!.lines.slice(0, o.lines.length).every((l) => (l.returnedQtyMilli ?? 0) >= (l.qtyMilli ?? 0));
    const r = await OnlineOrder.updateOne({ _id: o._id, status: 'delivered' }, {
      $set: allBack ? { status: 'returned' } : {},
      $push: { creditNotes: { id: c._id, number: c.number, totalMinor: c.totalMinor, kind: 'return', at: new Date() }, history: { status: allBack ? 'returned' : 'delivered', at: new Date(), by: req.auth!.userName, note: `Return ${c.number}: ${input.reason}` } },
    }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
    return c;
  });
  await audit(req, { action: 'online_order.returned', entity: 'onlineOrder', entityId: o._id, summary: `${o.number}: credit note ${cn.number} for ₹${(cn.totalMinor / 100).toFixed(2)}` });
  res.status(201).json({ order: await OnlineOrder.findById(o._id).lean(), creditNote: { _id: cn._id, number: cn.number, totalMinor: cn.totalMinor } });
});

/**
 * Staff confirm an online payment after checking the bank / UPI statement. This is the only way
 * an order becomes paid until a gateway webhook exists; the storefront can never set it.
 */
ecommerceRouter.post('/online-orders/:id/payment', requirePermission('ecommerce.payment.create'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['upi', 'card', 'bank']), reference: z.string().trim().min(4).max(80) }).strict(), req.body);
  const o = await loadOrder(req);
  if (o.paymentMethod !== 'online' || o.paymentStatus !== 'pending') throw new AppError('INVALID_STATE', 'This order has no pending online payment');
  if (['cancelled', 'rto', 'returned'].includes(o.status)) throw new AppError('INVALID_STATE', 'This order is closed');
  // The money is in the bank now: a customer receipt (an advance against the coming invoice) is posted,
  // so a refund after cancellation has a ledger entry to reverse. The stock hold stops lapsing.
  const rc = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const receipt = await receivePayment(ctx, { customerId: String(o.customerId), amountMinor: o.totalMinor ?? 0, method: input.method, reference: input.reference, note: `Advance for online order ${o.number}`, branchId: String(o.branchId), invoiceIds: [] });
    const r = await OnlineOrder.updateOne({ _id: o._id, paymentStatus: 'pending' }, { $set: { paymentStatus: 'paid', payment: { gateway: 'manual', method: input.method, reference: input.reference, amountMinor: o.totalMinor, at: new Date(), by: req.auth!.userName, receiptId: receipt._id, receiptNumber: receipt.number } }, $push: { history: { status: o.status, at: new Date(), by: req.auth!.userName, note: `Payment confirmed: ${input.method.toUpperCase()} ${input.reference} (receipt ${receipt.number})` } } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
    await keepHolds(ctx, o._id);
    return receipt;
  });
  await audit(req, { action: 'online_order.payment_confirmed', entity: 'onlineOrder', entityId: o._id, summary: `${o.number}: ₹${((o.totalMinor ?? 0) / 100).toFixed(2)} by ${input.method} ${input.reference}; receipt ${rc.number}` });
  res.json(await OnlineOrder.findById(o._id).lean());
});

/**
 * Refund of a prepaid order cancelled before dispatch. When the payment was receipted, the refund is
 * posted against it (Dr receivable for the customer, Cr the bank/UPI account), which clears the advance
 * and keeps the books balanced. Orders paid before receipts were posted record the refund only.
 */
ecommerceRouter.post('/online-orders/:id/refund-payment', requirePermission('ecommerce.order.refund'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['upi', 'card', 'bank']), reference: z.string().trim().min(4).max(80) }).strict(), req.body);
  const o = await loadOrder(req);
  if (o.status !== 'cancelled' || o.paymentStatus !== 'refund_pending') throw new AppError('INVALID_STATE', 'No refund is due on this order');
  const amount = o.payment?.amountMinor ?? o.totalMinor ?? 0;
  await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const je = o.payment?.receiptId ? await postJournal(ctx, {
      memo: `Refund for cancelled online order ${o.number}`, source: { kind: 'online_order_refund', id: o._id, number: o.number }, postingKey: `online-refund:${o._id}`, branchId: o.branchId as Types.ObjectId,
      lines: [{ account: '1100', debit: amount, party: { type: 'customer', id: o.customerId as Types.ObjectId } }, { account: METHOD_ACCOUNT[input.method]!, credit: amount, note: `${input.method} ${input.reference}` }],
    }) : null;
    const r = await OnlineOrder.updateOne({ _id: o._id, paymentStatus: 'refund_pending' }, { $set: { paymentStatus: 'refunded', refund: { method: input.method, reference: input.reference, amountMinor: amount, at: new Date(), by: req.auth!.userName, journalId: je?._id } }, $push: { history: { status: 'cancelled', at: new Date(), by: req.auth!.userName, note: `Refunded: ${input.method.toUpperCase()} ${input.reference}${je ? ` (journal ${je.number})` : ''}` } } }, { session });
    if (r.modifiedCount !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
  });
  await audit(req, { action: 'online_order.refunded', entity: 'onlineOrder', entityId: o._id, summary: `${o.number}: refunded ₹${(amount / 100).toFixed(2)} by ${input.method} ${input.reference}` });
  res.json(await OnlineOrder.findById(o._id).lean());
});

/** Internal note on an order (packing instructions, customer calls). */
ecommerceRouter.post('/online-orders/:id/note', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(1).max(500) }).strict(), req.body);
  const o = await loadOrder(req);
  await OnlineOrder.updateOne({ _id: o._id }, { $push: { history: { status: o.status, at: new Date(), by: req.auth!.userName, note } } });
  res.json(await OnlineOrder.findById(o._id).lean());
});

