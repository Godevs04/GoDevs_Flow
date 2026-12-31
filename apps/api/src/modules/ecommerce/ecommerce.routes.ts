/** E-commerce back office: storefront settings, online catalogue, coupons and online order fulfilment. */
import { compareVariants } from '@godevsflow/shared/industry';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, page, search } from '../../lib/list';
import { withoutTenant } from '../../lib/tenant-context';
import { minor, uuid, optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import type { OnlineOrderStatus, OnlinePaymentStatus } from '../../generated/prisma/client';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { attrsOf } from '../catalog/grid.routes';
import { registerDocumentParent } from '../documents/documents.routes';
import { createReturn, createSale, receivePayment } from '../sales/sales.service';
import { ORDER_INCLUDE, SLUG_RE, availability, endReservations, fulfilmentCtx, keepHolds, loadStore, orderById, orderView, randomToken, reserveStock, shippingService, sweepHoldsLazily, variantLabel } from './ecommerce.service';

export const ecommerceRouter = Router();

// Documents attached to an online order: visible to whoever may view the order (ecommerce.order.view, checked
// by the documents module) and confined to the user's branches through the order's branch.
registerDocumentParent('online_order', async (id) => {
  const x = await db().onlineOrder.findUnique({ where: { id }, select: { number: true, branchId: true } });
  return x && { label: x.number, branchId: x.branchId };
});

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
    branchId: uuid, warehouseId: uuid,
    codEnabled: z.boolean(), codMaxMinor: minor.default(0), onlinePayEnabled: z.boolean().default(false),
    shippingFeeMinor: minor.max(1_000_000).default(0), freeShippingAboveMinor: minor.default(0),
    supportPhone: optStr(20), supportEmail: z.string().trim().email().max(120).optional().or(z.literal('').transform(() => undefined)), returnPolicy: optStr(1500),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i).default('#7c3aed'),
  }).strict(), req.body);
  if (RESERVED_SLUGS.has(input.slug)) throw new AppError('VALIDATION_FAILED', 'That address is reserved', { fields: { slug: 'Reserved' } });
  const wh = await db().warehouse.findFirst({ where: { id: input.warehouseId, branchId: input.branchId, archivedAt: null } });
  if (!wh) throw new AppError('VALIDATION_FAILED', 'Choose a stock location of the selected branch', { fields: { warehouseId: 'Not in this branch' } });
  if (!input.codEnabled && !input.onlinePayEnabled && input.enabled) throw new AppError('VALIDATION_FAILED', 'Enable cash on delivery or online payment before opening the store', { fields: { codEnabled: 'Choose at least one' } });
  const mine = await loadStore();
  // The slug is the only thing that identifies a store publicly, so it is checked across every organisation.
  const taken = await withoutTenant('storefront: slug uniqueness across organisations', () =>
    db().storefront.findFirst({ where: { slug: input.slug, ...(mine ? { id: { not: mine.id } } : {}) }, select: { id: true } }),
  );
  if (taken) throw new AppError('VALIDATION_FAILED', 'That store address is already taken', { fields: { slug: 'Taken' } });
  const data = { ...input, tagline: input.tagline ?? null, supportPhone: input.supportPhone ?? null, supportEmail: input.supportEmail ?? null, returnPolicy: input.returnPolicy ?? null };
  try {
    const out = await db().storefront.upsert({ where: { organizationId: req.auth!.organizationId }, create: data, update: data });
    await audit(req, { action: 'storefront.updated', entity: 'storefront', entityId: out.id, summary: `Storefront /shop/${input.slug} ${input.enabled ? 'open' : 'closed'}` });
    res.json({ storefront: out });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'That store address is already taken', { fields: { slug: 'Taken' } });
    throw e;
  }
});

// ------------------------------------------------------------------ online catalogue

const SELLABLE = ['standard', 'finished_good', 'medicine'] as const;
const LISTING_INCLUDE = { variants: { orderBy: { lineNo: 'asc' } } } satisfies Prisma.OnlineListingInclude;

function listingView(l: Prisma.OnlineListingGetPayload<{ include: { variants: true } }>) {
  return { ...l, variants: l.variants.map((v) => ({ productId: v.productId, key: v.key, label: v.label, published: v.published })) };
}

ecommerceRouter.get('/online-listings', requirePermission('ecommerce.listing.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req, 200);
  const store = await loadStore();
  // catalogue rows are variant-group parents and standalone items
  const and: Prisma.ProductWhereInput[] = [
    { status: 'active', kind: { in: [...SELLABLE] } },
    { OR: [{ variantGroupId: null }, { variantGroupId: { equals: db().product.fields.id } }] },
    search(req, ['name', 'sku']),
  ];
  if (req.query.published === 'true' || req.query.published === 'false') {
    const ids = (await db().onlineListing.findMany({ where: { published: true }, select: { productId: true } })).map((l) => l.productId);
    and.push({ id: req.query.published === 'true' ? { in: ids } : { notIn: ids } });
  }
  const where: Prisma.ProductWhereInput = { AND: and };
  const [items, total, publishedCount] = await Promise.all([
    db().product.findMany({ where, select: { id: true, name: true, sku: true, salePriceMinor: true, mrpMinor: true, offerPriceMinor: true, offerFrom: true, offerTo: true, categoryId: true, variantGroupId: true, tracking: true, taxRate: true, attributes: true }, orderBy: { name: 'asc' }, skip, take: limit }),
    db().product.count({ where }),
    db().onlineListing.count({ where: { published: true } }),
  ]);
  const ids = items.map((i) => i.id);
  const [listings, variants, cats] = await Promise.all([
    db().onlineListing.findMany({ where: { productId: { in: ids } }, include: LISTING_INCLUDE }),
    db().product.findMany({ where: { variantGroupId: { in: ids }, status: 'active' }, select: { id: true, name: true, sku: true, attributes: true, variantGroupId: true, salePriceMinor: true } }),
    db().category.findMany({ select: { id: true, name: true } }),
  ]);
  variants.sort((a, b) => compareVariants(attrsOf(a), attrsOf(b)) || a.name.localeCompare(b.name));
  const childrenOf = new Map<string, typeof variants>();
  for (const v of variants) if (v.id !== v.variantGroupId) childrenOf.set(v.variantGroupId!, [...(childrenOf.get(v.variantGroupId!) ?? []), v]);
  const sellableIds = items.flatMap((i) => (childrenOf.get(i.id)?.map((c) => c.id) ?? [i.id]));
  const stock = store ? await availability(store.warehouseId, sellableIds) : new Map<string, { onHand: number; reserved: number; available: number }>();
  const lBy = new Map(listings.map((l) => [l.productId, l]));
  const catBy = new Map(cats.map((c) => [c.id, c.name]));
  res.json({
    items: items.map((i) => {
      const kids = childrenOf.get(i.id) ?? [];
      const units = kids.length ? kids : [i];
      const listing = lBy.get(i.id);
      return {
        product: { id: i.id, name: i.name, sku: i.sku, salePriceMinor: i.salePriceMinor, mrpMinor: i.mrpMinor, category: i.categoryId ? catBy.get(i.categoryId) : undefined, serial: i.tracking === 'serial' },
        listing: listing ? listingView(listing) : null,
        variants: units.map((u) => {
          const s = stock.get(u.id);
          const lv = listing?.variants.find((v) => v.productId === u.id);
          return { productId: u.id, label: kids.length ? variantLabel(u.attributes) : '', sku: u.sku, published: lv ? lv.published : true, onHandMilli: s?.onHand ?? 0, reservedMilli: s?.reserved ?? 0, availableMilli: s?.available ?? 0 };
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
    variants: z.array(z.object({ productId: uuid, published: z.boolean() })).max(200).default([]),
  }).strict(), req.body);
  const product = await db().product.findFirst({ where: { id: productId, status: 'active' } });
  if (!product) throw notFound('Product');
  if (product.variantGroupId && product.variantGroupId !== product.id) throw new AppError('VALIDATION_FAILED', 'Publish the parent item; variants are listed under it');
  if (!(SELLABLE as readonly string[]).includes(product.kind)) throw new AppError('VALIDATION_FAILED', 'Only stocked goods can be sold online');
  const kids = await db().product.findMany({ where: { variantGroupId: productId, id: { not: productId }, status: 'active' }, select: { id: true, attributes: true, tracking: true }, orderBy: { createdAt: 'asc' } });
  const units = kids.length ? kids : [product];
  const existing = await db().onlineListing.findFirst({ where: { productId }, include: LISTING_INCLUDE });
  const flag = new Map(input.variants.map((v) => [v.productId, v.published]));
  const variants = units.map((u, lineNo) => {
    const prev = existing?.variants.find((v) => v.productId === u.id);
    return { lineNo, productId: u.id, key: prev?.key ?? randomToken(6), label: kids.length ? variantLabel(u.attributes) : '', published: flag.get(u.id) ?? prev?.published ?? true };
  });
  if (input.published && !variants.some((v) => v.published)) throw new AppError('VALIDATION_FAILED', 'Publish at least one variant', { fields: { variants: 'None published' } });
  const fields = { published: input.published, title: input.title, description: input.description ?? null, images: input.images, sort: input.sort, ...(input.published && !existing?.published ? { publishedAt: new Date() } : {}) };
  const out = await inTransaction(async () => {
    const l = await db().onlineListing.upsert({
      where: { organizationId_productId: { organizationId: req.auth!.organizationId, productId } },
      create: { productId, publicId: randomToken(9), ...fields },
      update: fields,
    });
    await db().onlineListingVariant.deleteMany({ where: { listingId: l.id } });
    await db().onlineListingVariant.createMany({ data: variants.map((v) => ({ ...v, listingId: l.id })) });
    return db().onlineListing.findFirstOrThrow({ where: { id: l.id }, include: LISTING_INCLUDE });
  });
  await audit(req, { action: input.published ? 'listing.published' : 'listing.updated', entity: 'onlineListing', entityId: out.id, summary: `${input.title} ${input.published ? 'published' : 'hidden'} online` });
  res.json(listingView(out));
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
  return { ...c, description: c.description ?? null, validFrom: from ?? null, validTo: to ?? null, rate: c.kind === 'percent' ? c.rate : 0, flatMinor: c.kind === 'flat' ? c.flatMinor : 0 };
}

ecommerceRouter.get('/coupons', requirePermission('ecommerce.coupon.view'), async (req, res) => {
  const items = await db().coupon.findMany({ where: search(req, ['code', 'description']), orderBy: [{ active: 'desc' }, { createdAt: 'desc' }], take: 500 });
  const now = new Date();
  res.json({ items: items.map((c) => ({ ...c, state: !c.active ? 'inactive' : c.validTo && c.validTo < now ? 'expired' : c.validFrom && c.validFrom > now ? 'scheduled' : c.usageLimit && c.usedCount >= c.usageLimit ? 'exhausted' : 'live' })) });
});

ecommerceRouter.post('/coupons', requirePermission('ecommerce.coupon.manage'), async (req, res) => {
  const doc = couponDoc(parse(couponSchema, req.body));
  try {
    const c = await db().coupon.create({ data: { ...doc, createdBy: req.auth!.userId } });
    await audit(req, { action: 'coupon.created', entity: 'coupon', entityId: c.id, summary: `Coupon ${c.code} created` });
    res.status(201).json(c);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A coupon with this code exists', { fields: { code: 'Already used' } });
    throw e;
  }
});

ecommerceRouter.patch('/coupons/:id', requirePermission('ecommerce.coupon.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Coupon');
  const before = await db().coupon.findFirst({ where: { id } });
  if (!before) throw notFound('Coupon');
  const doc = couponDoc(parse(couponSchema, req.body));
  if (doc.code !== before.code && before.usedCount > 0) throw new AppError('VALIDATION_FAILED', 'A redeemed coupon keeps its code; create a new coupon instead', { fields: { code: 'Already redeemed' } });
  try {
    const out = await db().coupon.update({ where: { id }, data: doc });
    await audit(req, { action: 'coupon.updated', entity: 'coupon', entityId: id, summary: `Coupon ${doc.code} ${doc.active ? 'updated' : 'deactivated'}` });
    res.json(out);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A coupon with this code exists', { fields: { code: 'Already used' } });
    throw e;
  }
});

// ------------------------------------------------------------------ online orders

const ORDER_STATUSES: OnlineOrderStatus[] = ['new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'rto', 'returned'];
const PAYMENT_STATUSES: OnlinePaymentStatus[] = ['cod_pending', 'cod_collected', 'pending', 'paid', 'refund_pending', 'refunded', 'not_applicable'];

ecommerceRouter.get('/online-orders', requirePermission('ecommerce.order.view'), async (req, res) => {
  await sweepHoldsLazily(req.auth!.organizationId);
  const { limit, skip, page: p } = page(req, 300);
  const scope = branchScope(req) as Prisma.OnlineOrderWhereInput;
  const and: Prisma.OnlineOrderWhereInput[] = [scope, search(req, ['number', 'customerName', 'customerPhone', 'invoiceNumber', 'courierAwb'])];
  if (typeof req.query.status === 'string' && req.query.status) and.push({ status: { in: req.query.status.split(',').slice(0, 10).filter((s): s is OnlineOrderStatus => (ORDER_STATUSES as string[]).includes(s)) } });
  if (typeof req.query.payment === 'string' && (PAYMENT_STATUSES as string[]).includes(req.query.payment)) and.push({ paymentStatus: req.query.payment as OnlinePaymentStatus });
  const where: Prisma.OnlineOrderWhereInput = { AND: and };
  const [items, total, counts] = await Promise.all([
    db().onlineOrder.findMany({ where, include: { lines: { orderBy: { lineNo: 'asc' } }, creditNotes: { orderBy: { at: 'asc' } } }, orderBy: [{ placedAt: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().onlineOrder.count({ where }),
    db().onlineOrder.groupBy({ by: ['status'], where: scope, _count: { _all: true }, _sum: { totalMinor: true } }),
  ]);
  res.json({ items: items.map(orderView), total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c.status, { n: c._count._all, valueMinor: Number(c._sum.totalMinor ?? 0) }])) });
});

async function loadOrder(req: Request) {
  const o = await db().onlineOrder.findFirst({ where: { id: idParam(req, 'id', 'Order'), ...(branchScope(req) as Prisma.OnlineOrderWhereInput) }, include: ORDER_INCLUDE });
  if (!o) throw notFound('Order');
  return o;
}

ecommerceRouter.get('/online-orders/:id', requirePermission('ecommerce.order.view'), async (req, res) => {
  const o = await loadOrder(req);
  const [reservations, invoice, creditNotes, branch] = await Promise.all([
    db().stockReservation.findMany({ where: { orderId: o.id }, orderBy: { createdAt: 'asc' } }),
    o.invoiceId ? db().salesInvoice.findFirst({ where: { id: o.invoiceId }, select: { id: true, number: true, totalMinor: true, balanceMinor: true, paidMinor: true, status: true, date: true, lines: { orderBy: { lineNo: 'asc' } } } }) : null,
    o.invoiceId ? db().salesInvoice.findMany({ where: { originalInvoiceId: o.invoiceId, kind: 'credit_note' }, select: { id: true, number: true, totalMinor: true, date: true, status: true }, orderBy: { date: 'asc' } }) : [],
    db().branch.findFirst({ where: { id: o.branchId }, select: { name: true } }),
  ]);
  // Serial-tracked lines: the serials in stock at the online warehouse, to choose from when packing.
  const serialProducts = o.status === 'confirmed' ? await db().product.findMany({ where: { id: { in: o.lines.map((l) => l.productId) }, tracking: 'serial' }, select: { id: true } }) : [];
  const serialChoices: Record<number, string[]> = {};
  for (const [i, l] of o.lines.entries()) {
    if (!serialProducts.some((p) => p.id === l.productId)) continue;
    serialChoices[i] = (await db().serial.findMany({ where: { productId: l.productId, warehouseId: o.warehouseId, status: 'in_stock' }, select: { serialNo: true }, orderBy: { serialNo: 'asc' }, take: 200 })).map((x) => x.serialNo);
  }
  res.json({ order: orderView(o), reservations, invoice, creditNotes, branchName: branch?.name, serialChoices });
});

/** Moves an order from one status to another (inside the caller's transaction); a concurrent change aborts with CONFLICT. */
async function transition(req: Request, id: string, from: OnlineOrderStatus[], to: OnlineOrderStatus, data: Prisma.OnlineOrderUncheckedUpdateManyInput = {}, note?: string) {
  const r = await db().onlineOrder.updateMany({ where: { id, status: { in: from } }, data: { ...data, status: to } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
  await db().onlineOrderEvent.create({ data: { orderId: id, status: to, by: req.auth!.userName, note } });
}

const STATUS_WORD: Record<string, string> = { new: 'new', confirmed: 'confirmed', packed: 'packed', shipped: 'shipped', delivered: 'delivered', cancelled: 'cancelled', rto: 'returned to origin', returned: 'returned' };
function expect(o: { status: string }, allowed: string[], action: string) {
  if (!allowed.includes(o.status)) throw new AppError('INVALID_STATE', `A ${STATUS_WORD[o.status] ?? o.status} order cannot be ${action}`);
}

ecommerceRouter.post('/online-orders/:id/confirm', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const o = await loadOrder(req);
  expect(o, ['new'], 'confirmed');
  await sweepHoldsLazily(req.auth!.organizationId);
  await inTransaction(async () => {
    // The checkout hold becomes lasting; an order whose hold lapsed (or a legacy order) takes a new one.
    if (!(await keepHolds(o.id))) await reserveStock({ id: o.id, number: o.number, warehouseId: o.warehouseId, lines: o.lines });
    await transition(req, o.id, ['new'], 'confirmed', { reserved: true, confirmedBy: req.auth!.userId });
  });
  await audit(req, { action: 'online_order.confirmed', entity: 'onlineOrder', entityId: o.id, branchId: o.branchId, summary: `${o.number} confirmed; stock reserved` });
  res.json(await orderById(o.id));
});

const MAX_SERIAL_UNITS = 20;

/** Packing. Serial-tracked items need their serial numbers chosen here (from stock in the online warehouse). */
ecommerceRouter.post('/online-orders/:id/pack', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const input = parse(z.object({ serials: z.array(z.object({ index: z.number().int().min(0).max(200), serialNos: z.array(z.string().trim().min(1).max(40)).min(1).max(MAX_SERIAL_UNITS) }).strict()).max(50).default([]) }).strict(), req.body ?? {});
  const o = await loadOrder(req);
  expect(o, ['confirmed'], 'packed');
  const products = new Map((await db().product.findMany({ where: { id: { in: o.lines.map((l) => l.productId) } }, select: { id: true, tracking: true, name: true } })).map((p) => [p.id, p]));
  const chosen = new Map(input.serials.map((x) => [x.index, [...new Set(x.serialNos.map((n) => n.toUpperCase()))]]));
  const serialsByLine = new Map<number, string[]>();
  for (const [i, l] of o.lines.entries()) {
    const p = products.get(l.productId);
    if (p?.tracking !== 'serial') { if (chosen.has(i)) throw new AppError('VALIDATION_FAILED', `${l.name} is not serial-tracked`, { fields: { [`serials.${i}`]: 'Not serial-tracked' } }); continue; }
    const units = l.qtyMilli / 1000;
    const sns = chosen.get(i) ?? [];
    if (sns.length !== units) throw new AppError('VALIDATION_FAILED', `Choose ${units} serial number${units === 1 ? '' : 's'} for ${l.name}`, { fields: { [`serials.${i}`]: `${units} serial number(s) needed` } });
    const found = await db().serial.findMany({ where: { productId: l.productId, serialNo: { in: sns }, status: 'in_stock', warehouseId: o.warehouseId }, select: { serialNo: true } });
    const missing = sns.filter((n) => !found.some((f) => f.serialNo === n));
    if (missing.length) throw new AppError('VALIDATION_FAILED', `Not in stock in the online warehouse: ${missing.join(', ')}`, { fields: { [`serials.${i}`]: 'Serial not in stock' } });
    serialsByLine.set(l.lineNo, sns);
  }
  const all = [...chosen.values()].flat();
  if (new Set(all).size !== all.length) throw new AppError('VALIDATION_FAILED', 'A serial number is chosen twice');
  await inTransaction(async () => {
    await transition(req, o.id, ['confirmed'], 'packed');
    for (const [lineNo, serialNos] of serialsByLine) await db().onlineOrderLine.updateMany({ where: { orderId: o.id, lineNo }, data: { serialNos } });
  });
  await audit(req, { action: 'online_order.packed', entity: 'onlineOrder', entityId: o.id, summary: `${o.number} packed` });
  res.json(await orderById(o.id));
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
  const key = `online-order:${o.id}:invoice`;
  const ctx = await ctxFrom(req);
  const inv = await inTransaction(async () => {
    await endReservations(o.id, 'consumed');
    const lines: { productId: string; qtyMilli: number; unitPriceMinor: number; discountMinor?: number; name: string; serialNos?: string[] }[] = o.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor || undefined, name: l.name.slice(0, 160), serialNos: l.serialNos.length ? l.serialNos : undefined }));
    if (o.shippingMinor) lines.push({ productId: await shippingService(), qtyMilli: 1000, unitPriceMinor: o.shippingMinor, discountMinor: undefined, name: 'Shipping & handling' });
    // A payment confirmed with a receipt (advance) settles the invoice from that receipt; older orders
    // confirmed before receipts existed carry the payment on the invoice itself.
    const advance = o.paymentStatus === 'paid' && o.payReceiptId ? await db().customerReceipt.findFirst({ where: { id: o.payReceiptId } }) : null;
    const payments = o.paymentStatus === 'paid' && o.payAmountMinor && !advance ? [{ method: o.payMethod ?? 'upi', amountMinor: o.payAmountMinor, reference: o.payReference ?? undefined }] : [];
    const sale = await createSale(fulfilmentCtx(ctx), {
      branchId: o.branchId, warehouseId: o.warehouseId, customerId: o.customerId, lines, payments,
      notes: `Online order ${o.number} · ${input.courierName} AWB ${input.awb}`, idempotencyKey: key, source: { kind: 'online_order', id: o.id, number: o.number }, trustedPrices: true,
    });
    let out = { id: sale.id, number: sale.number, totalMinor: sale.totalMinor, balanceMinor: sale.balanceMinor };
    if (advance) {
      const used = Number((await db().customerReceiptAllocation.aggregate({ where: { receiptId: advance.id }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0);
      const apply = Math.min(advance.amountMinor - used, out.balanceMinor);
      if (apply > 0) {
        const after = out.balanceMinor - apply;
        const r = await db().salesInvoice.updateMany({ where: { id: out.id, balanceMinor: out.balanceMinor }, data: { balanceMinor: { decrement: apply }, paidMinor: { increment: apply }, status: after === 0 ? 'paid' : 'partial' } });
        if (r.count !== 1) throw new AppError('CONFLICT', 'This invoice changed; reload');
        await db().customerReceiptAllocation.create({ data: { receiptId: advance.id, invoiceId: out.id, number: out.number, amountMinor: apply } });
        out = { ...out, balanceMinor: after };
      }
    }
    await transition(req, o.id, ['packed'], 'shipped', { reserved: false, invoiceId: out.id, invoiceNumber: out.number, courierName: input.courierName, courierAwb: input.awb.toUpperCase(), courierTrackingUrl: input.trackingUrl ?? null }, `${input.courierName} ${input.awb.toUpperCase()}`);
    return out;
  });
  await audit(req, { action: 'online_order.shipped', entity: 'onlineOrder', entityId: o.id, branchId: o.branchId, summary: `${o.number} shipped via ${input.courierName} (${input.awb}); invoice ${inv.number}` });
  res.status(201).json({ order: await orderById(o.id), invoice: inv });
});

/** Delivery confirmed by the courier. For cash on delivery, the collected amount is receipted against the invoice. */
ecommerceRouter.post('/online-orders/:id/deliver', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const input = parse(z.object({ codMethod: z.enum(['cash', 'bank', 'upi']).default('bank'), reference: optStr(80) }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['shipped'], 'marked delivered');
  const ctx = await ctxFrom(req);
  const receipt = await inTransaction(async () => {
    const inv = o.invoiceId ? await db().salesInvoice.findFirst({ where: { id: o.invoiceId }, select: { id: true, balanceMinor: true } }) : null;
    let rc = null;
    if (o.paymentMethod === 'cod' && inv && inv.balanceMinor > 0) {
      rc = await receivePayment(ctx, { customerId: o.customerId, amountMinor: inv.balanceMinor, method: input.codMethod, reference: input.reference ?? `COD ${o.courierName ?? ''} ${o.courierAwb ?? ''}`.trim(), note: `Cash on delivery for ${o.number}`, branchId: o.branchId, invoiceId: inv.id });
    }
    await transition(req, o.id, ['shipped'], 'delivered', o.paymentMethod === 'cod'
      ? { paymentStatus: 'cod_collected', payGateway: 'cod', payGatewayRef: null, payMethod: input.codMethod, payReference: rc?.number ?? null, payAmountMinor: rc?.amountMinor ?? 0, payAt: new Date(), payBy: req.auth!.userName, payReceiptId: null, payReceiptNumber: null }
      : {});
    return rc;
  });
  await audit(req, { action: 'online_order.delivered', entity: 'onlineOrder', entityId: o.id, summary: `${o.number} delivered${receipt ? `; COD receipt ${receipt.number}` : ''}` });
  res.json({ order: await orderById(o.id), receipt: receipt ? { number: receipt.number, amountMinor: receipt.amountMinor } : null });
});

ecommerceRouter.post('/online-orders/:id/cancel', requirePermission('ecommerce.order.void'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['new', 'confirmed', 'packed'], 'cancelled');
  await inTransaction(async () => {
    await endReservations(o.id, 'released');
    if (o.couponId) {
      await db().coupon.updateMany({ where: { id: o.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      await db().couponUse.updateMany({ where: { couponId: o.couponId, phone: o.customerPhone, count: { gt: 0 } }, data: { count: { decrement: 1 } } });
    }
    const pay: OnlinePaymentStatus = o.paymentStatus === 'paid' ? 'refund_pending' : o.paymentMethod === 'cod' || o.paymentStatus === 'pending' ? 'not_applicable' : o.paymentStatus;
    await transition(req, o.id, ['new', 'confirmed', 'packed'], 'cancelled', { reserved: false, cancelReason: reason, paymentStatus: pay }, reason);
  });
  await audit(req, { action: 'online_order.cancelled', entity: 'onlineOrder', entityId: o.id, summary: `${o.number} cancelled: ${reason}` });
  res.json(await orderById(o.id));
});

const REFUND = z.enum(['cash', 'upi', 'card', 'bank', 'store_credit']);

/** Parcel came back undelivered: everything (goods and shipping) is credited and the goods go back on the shelf. */
ecommerceRouter.post('/online-orders/:id/rto', requirePermission('ecommerce.order.refund'), async (req, res) => {
  const input = parse(z.object({ reason: z.string().trim().min(3).max(300), refundMethod: REFUND.optional() }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['shipped'], 'marked returned to origin');
  const key = req.get('idempotency-key')?.slice(0, 80);
  const ctx = await ctxFrom(req);
  const cn = await inTransaction(async () => {
    const inv = o.invoiceId ? await db().salesInvoice.findFirst({ where: { id: o.invoiceId }, include: { lines: { orderBy: { lineNo: 'asc' } } } }) : null;
    if (!inv) throw notFound('Invoice');
    // `index` is the line's position on the invoice (lines ordered by lineNo), as createReturn expects.
    const lines = inv.lines.map((l, index) => ({ index, qtyMilli: l.qtyMilli - l.returnedQtyMilli })).filter((l) => l.qtyMilli > 0);
    const unpaid = inv.balanceMinor >= inv.totalMinor;
    if (!unpaid && !input.refundMethod) throw new AppError('VALIDATION_FAILED', 'This order was paid. Choose how the refund is given.', { fields: { refundMethod: 'Required' } });
    const c = await createReturn(ctx, inv.id, { lines, refundMethod: unpaid ? 'adjust_balance' : input.refundMethod!, reason: `RTO ${o.number}: ${input.reason}`, restock: true, idempotencyKey: key, allowNonReturnable: true });
    await transition(req, o.id, ['shipped'], 'rto', { paymentStatus: unpaid ? 'not_applicable' : 'refunded' }, input.reason);
    await db().onlineOrderCreditNote.create({ data: { orderId: o.id, creditNoteId: c.id, number: c.number, totalMinor: c.totalMinor, kind: 'rto' } });
    return c;
  });
  await audit(req, { action: 'online_order.rto', entity: 'onlineOrder', entityId: o.id, summary: `${o.number} returned to origin; credit note ${cn.number}` });
  res.status(201).json({ order: await orderById(o.id), creditNote: { id: cn.id, number: cn.number, totalMinor: cn.totalMinor } });
});

/** Customer return after delivery: chosen items are credited (shipping is not refunded) and restocked. */
ecommerceRouter.post('/online-orders/:id/return', requirePermission('ecommerce.order.refund'), async (req, res) => {
  const input = parse(z.object({ lines: z.array(z.object({ index: z.number().int().min(0).max(200), qtyMilli: z.number().int().positive() }).strict()).min(1).max(50), refundMethod: REFUND, reason: z.string().trim().min(3).max(300), restock: z.boolean().default(true) }).strict(), req.body);
  const o = await loadOrder(req);
  expect(o, ['delivered'], 'returned');
  for (const l of input.lines) if (l.index >= o.lines.length) throw new AppError('VALIDATION_FAILED', 'Choose items from this order', { fields: { lines: 'Unknown item' } });
  const key = req.get('idempotency-key')?.slice(0, 80);
  const ctx = await ctxFrom(req);
  const cn = await inTransaction(async () => {
    const c = await createReturn(ctx, o.invoiceId!, { lines: input.lines, refundMethod: input.refundMethod, reason: `Return ${o.number}: ${input.reason}`, restock: input.restock, idempotencyKey: key });
    // The order's goods are the invoice's first lines (shipping, if any, comes after them).
    const invLines = await db().salesInvoiceLine.findMany({ where: { invoiceId: o.invoiceId! }, select: { qtyMilli: true, returnedQtyMilli: true }, orderBy: { lineNo: 'asc' }, take: o.lines.length });
    const allBack = invLines.every((l) => l.returnedQtyMilli >= l.qtyMilli);
    const r = await db().onlineOrder.updateMany({ where: { id: o.id, status: 'delivered' }, data: allBack ? { status: 'returned' } : { updatedAt: new Date() } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
    await db().onlineOrderCreditNote.create({ data: { orderId: o.id, creditNoteId: c.id, number: c.number, totalMinor: c.totalMinor, kind: 'return' } });
    await db().onlineOrderEvent.create({ data: { orderId: o.id, status: allBack ? 'returned' : 'delivered', by: req.auth!.userName, note: `Return ${c.number}: ${input.reason}` } });
    return c;
  });
  await audit(req, { action: 'online_order.returned', entity: 'onlineOrder', entityId: o.id, summary: `${o.number}: credit note ${cn.number} for ₹${(cn.totalMinor / 100).toFixed(2)}` });
  res.status(201).json({ order: await orderById(o.id), creditNote: { id: cn.id, number: cn.number, totalMinor: cn.totalMinor } });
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
  const ctx = await ctxFrom(req);
  const rc = await inTransaction(async () => {
    const receipt = await receivePayment(ctx, { customerId: o.customerId, amountMinor: o.totalMinor, method: input.method, reference: input.reference, note: `Advance for online order ${o.number}`, branchId: o.branchId, invoiceIds: [] });
    const r = await db().onlineOrder.updateMany({
      where: { id: o.id, paymentStatus: 'pending' },
      data: { paymentStatus: 'paid', payGateway: 'manual', payGatewayRef: null, payMethod: input.method, payReference: input.reference, payAmountMinor: o.totalMinor, payAt: new Date(), payBy: req.auth!.userName, payReceiptId: receipt.id, payReceiptNumber: receipt.number },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
    await db().onlineOrderEvent.create({ data: { orderId: o.id, status: o.status, by: req.auth!.userName, note: `Payment confirmed: ${input.method.toUpperCase()} ${input.reference} (receipt ${receipt.number})` } });
    await keepHolds(o.id);
    return receipt;
  });
  await audit(req, { action: 'online_order.payment_confirmed', entity: 'onlineOrder', entityId: o.id, summary: `${o.number}: ₹${(o.totalMinor / 100).toFixed(2)} by ${input.method} ${input.reference}; receipt ${rc.number}` });
  res.json(await orderById(o.id));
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
  const amount = o.payAmountMinor ?? o.totalMinor;
  const ctx = await ctxFrom(req);
  await inTransaction(async () => {
    const je = o.payReceiptId ? await postJournal(ctx, {
      memo: `Refund for cancelled online order ${o.number}`, source: { kind: 'online_order_refund', id: o.id, number: o.number }, postingKey: `online-refund:${o.id}`, branchId: o.branchId,
      lines: [{ account: '1100', debit: amount, party: { type: 'customer', id: o.customerId } }, { account: METHOD_ACCOUNT[input.method]!, credit: amount, note: `${input.method} ${input.reference}` }],
    }) : null;
    const r = await db().onlineOrder.updateMany({
      where: { id: o.id, paymentStatus: 'refund_pending' },
      data: { paymentStatus: 'refunded', refundMethod: input.method, refundReference: input.reference, refundAmountMinor: amount, refundAt: new Date(), refundBy: req.auth!.userName, refundJournalId: je?.id ?? null },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
    await db().onlineOrderEvent.create({ data: { orderId: o.id, status: 'cancelled', by: req.auth!.userName, note: `Refunded: ${input.method.toUpperCase()} ${input.reference}${je ? ` (journal ${je.number})` : ''}` } });
  });
  await audit(req, { action: 'online_order.refunded', entity: 'onlineOrder', entityId: o.id, summary: `${o.number}: refunded ₹${(amount / 100).toFixed(2)} by ${input.method} ${input.reference}` });
  res.json(await orderById(o.id));
});

/** Internal note on an order (packing instructions, customer calls). */
ecommerceRouter.post('/online-orders/:id/note', requirePermission('ecommerce.order.edit'), async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(1).max(500) }).strict(), req.body);
  const o = await loadOrder(req);
  await db().onlineOrderEvent.create({ data: { orderId: o.id, status: o.status, by: req.auth!.userName, note } });
  res.json(await orderById(o.id));
});
