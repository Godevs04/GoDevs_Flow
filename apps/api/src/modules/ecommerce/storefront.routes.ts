/**
 * Public storefront API: /api/v1/store/:slug/...  (no session; mounted before `authenticate`).
 *
 * Security model
 *  - The tenant is resolved ONLY from the storefront slug (unique across organisations), and only
 *    when the store is enabled, the organisation is active, its subscription is in good standing and
 *    the e-commerce module is activated. Every other failure returns the same 404.
 *  - All handlers then run inside that tenant context, so tenant-scoped models cannot reach another
 *    organisation's data even by mistake.
 *  - Responses are built field by field: no internal ids, costs, exact stock beyond a small cap,
 *    customer records or staff data. Products are addressed by random public keys; orders by a
 *    random 24-character token. Unknown keys and tokens look identical to missing ones.
 *  - Bodies are validated with strict schemas (unknown fields such as prices or payment status are
 *    rejected). The server prices everything; the client never sends an amount.
 *  - Separate rate limits for browsing, quoting and placing orders.
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { type Types } from 'mongoose';
import { z } from 'zod';
import { INDIAN_STATES } from '@godevsflow/shared/billing';
import { config } from '../../config';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { nextNumber } from '../../lib/sequence';
import { subscriptionStanding } from '../../lib/subscription';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { ModuleEntitlement, Organization, Subscription } from '../../models';
import { Category, Customer, Product } from '../../models/business';
import { Coupon, CouponUse, OnlineListing, OnlineOrder, Storefront } from '../../models/ecommerce';
import { SLUG_RE, availability, loadStore, MAX_LINE_UNITS, ONLINE_HOLD_MINUTES, priceCart, PUBLIC_STOCK_CAP, randomToken, reserveStock, shippingService, sweepHoldsLazily, variantLabel } from './ecommerce.service';
import { paymentGateway } from './payment-gateway';

export const storefrontRouter = Router();

const limited = (windowMs: number, limit: number) => rateLimit({
  windowMs, limit: config.isTest ? 100_000 : limit, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: () => { throw new AppError('RATE_LIMITED', 'Too many requests. Please wait a moment and try again.'); },
});
const browseLimiter = limited(60_000, 240);
const quoteLimiter = limited(60_000, 60);
const orderLimiter = limited(10 * 60_000, 12);

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      store?: NonNullable<Awaited<ReturnType<typeof loadStore>>>;
    }
  }
}

const storeMissing = () => new AppError('NOT_FOUND', 'This store does not exist or is closed');

/** Resolves the tenant from the slug and runs the rest of the request inside its context. */
async function resolveStore(req: Request, _res: Response, next: NextFunction) {
  const slug = String(req.params.slug ?? '').toLowerCase();
  if (!SLUG_RE.test(slug)) throw storeMissing();
  const store = await withoutTenant('storefront: resolve public slug to its organisation', () => Storefront.findOne({ slug, enabled: true }, { organizationId: 1 }).lean());
  if (!store) throw storeMissing();
  const organizationId = store.organizationId as Types.ObjectId;
  const org = await Organization.findById(organizationId, { status: 1 }).lean();
  if (!org || org.status !== 'active') throw storeMissing();
  await runWithTenant({ organizationId }, async () => {
    const [sub, ent, full] = await Promise.all([Subscription.findOne({}).lean(), ModuleEntitlement.exists({ moduleId: 'ecommerce', status: 'activated' }), loadStore()]);
    if (subscriptionStanding(sub) === 'lapsed' || !ent || !full?.enabled) throw storeMissing();
    req.store = full;
    // Lapsed checkout holds go back on sale before anything is shown or sold (throttled per tenant).
    await sweepHoldsLazily(organizationId).catch(() => undefined);
    next();
  });
}

const pub = Router({ mergeParams: true });
storefrontRouter.use('/store/:slug', browseLimiter, resolveStore, pub);

pub.get('/', async (req, res) => {
  const s = req.store!;
  const org = await Organization.findById(s.organizationId, { name: 1, legalName: 1, gstin: 1, address: 1 }).lean();
  const cats = await Category.find({ archivedAt: null }, { name: 1 }).lean();
  const used = new Set((await Product.distinct('categoryId', { _id: { $in: (await OnlineListing.find({ published: true }, { productId: 1 }).lean()).map((l) => l.productId) } })).map(String));
  res.json({
    name: s.displayName, tagline: s.tagline, accent: s.accent,
    seller: { legalName: org?.legalName || org?.name, gstin: org?.gstin, city: org?.address?.city, state: org?.address?.state },
    payments: { cod: s.codEnabled, codMaxMinor: s.codMaxMinor || null, online: s.onlinePayEnabled, onlineLive: paymentGateway().live },
    shipping: { feeMinor: s.shippingFeeMinor ?? 0, freeAboveMinor: s.freeShippingAboveMinor || null },
    support: { phone: s.supportPhone, email: s.supportEmail }, returnPolicy: s.returnPolicy,
    categories: cats.filter((c) => used.has(String(c._id))).map((c) => c.name).sort(),
    states: INDIAN_STATES,
  });
});

async function publicListings(req: Request, filter: Record<string, unknown>) {
  const s = req.store!;
  const listings = await OnlineListing.find({ published: true, ...filter }).sort({ sort: 1, title: 1 }).limit(300).lean();
  const unitIds = listings.flatMap((l) => l.variants.filter((v) => v.published).map((v) => v.productId));
  const parentIds = listings.map((l) => l.productId);
  const [products, parents, cats] = await Promise.all([
    Product.find({ _id: { $in: unitIds }, status: 'active' }).lean(),
    Product.find({ _id: { $in: parentIds } }, { categoryId: 1 }).lean(),
    Category.find({}, { name: 1 }).lean(),
  ]);
  const pBy = new Map(products.map((p) => [String(p._id), p]));
  const catOf = new Map(parents.map((p) => [String(p._id), p.categoryId ? cats.find((c) => String(c._id) === String(p.categoryId))?.name : undefined]));
  const stock = await availability({}, s.warehouseId as Types.ObjectId, products.map((p) => p._id));
  const { priceFor } = await import('../sales/sales.service');
  return listings.flatMap((l) => {
    const variants = l.variants.filter((v) => v.published && pBy.has(String(v.productId))).map((v) => {
      const p = pBy.get(String(v.productId))!;
      const tracked = p.kind !== 'service' && p.trackInventory !== false;
      const units = tracked ? Math.floor((stock.get(String(p._id))?.available ?? 0) / 1000) : PUBLIC_STOCK_CAP;
      return { key: v.key, label: v.label || variantLabel(p.attributes as never), priceMinor: priceFor(p, 'retail'), mrpMinor: p.mrpMinor && p.mrpMinor > priceFor(p, 'retail') ? p.mrpMinor : null, available: Math.min(units, PUBLIC_STOCK_CAP) };
    });
    if (!variants.length) return [];
    const prices = variants.map((v) => v.priceMinor);
    return [{
      id: l.publicId, title: l.title, description: l.description ?? '', images: l.images ?? [], category: catOf.get(String(l.productId)) ?? null,
      priceMinor: Math.min(...prices), priceMaxMinor: Math.max(...prices), inStock: variants.some((v) => v.available > 0), variants,
    }];
  });
}

pub.get('/products', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const filter: Record<string, unknown> = {};
  if (q) filter.title = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  let items = await publicListings(req, filter);
  const cat = typeof req.query.category === 'string' ? req.query.category.slice(0, 80) : '';
  if (cat) items = items.filter((i) => i.category === cat);
  res.json({ items });
});

pub.get('/products/:publicId', async (req, res) => {
  const id = String(req.params.publicId);
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) throw notFound('Product');
  const [item] = await publicListings(req, { publicId: id });
  if (!item) throw notFound('Product');
  res.json(item);
});

const itemsSchema = z.array(z.object({ key: z.string().regex(/^[A-Za-z0-9_-]{4,20}$/, 'Invalid item'), qty: z.number().int().min(1).max(MAX_LINE_UNITS) }).strict()).min(1, 'Your cart is empty').max(30);
const stateCode = z.string().refine((v) => INDIAN_STATES.some((s) => s.code === v), 'Choose a state');
const couponCode = z.string().trim().toUpperCase().max(24).regex(/^[A-Z0-9_-]*$/, 'Invalid coupon').optional().transform((v) => v || undefined);

function publicQuote(q: Awaited<ReturnType<typeof priceCart>>) {
  return {
    lines: q.lines.map((l) => ({ key: l.key, productId: l.publicId, title: l.title, variantLabel: l.variantLabel, image: l.image ?? null, qty: l.qtyMilli / 1000, unitPriceMinor: l.unitPriceMinor, mrpMinor: l.mrpMinor && l.mrpMinor > l.unitPriceMinor ? l.mrpMinor : null, discountMinor: l.discountMinor, totalMinor: l.totalMinor, available: l.availableUnits, ok: l.ok })),
    goodsMinor: q.goodsMinor, discountMinor: q.discountMinor, shippingMinor: q.shippingMinor, taxMinor: q.taxMinor, roundOffMinor: q.roundOffMinor, totalMinor: q.totalMinor,
    coupon: q.coupon ? { code: q.coupon.code, description: q.coupon.description ?? null } : null, couponError: q.couponError ?? null, issues: q.issues,
  };
}

pub.post('/cart/quote', quoteLimiter, async (req, res) => {
  const input = parse(z.object({ items: itemsSchema, couponCode, stateCode: stateCode.optional() }).strict(), req.body);
  const q = await priceCart(await ctxFrom(req), req.store!, input.items, { couponCode: input.couponCode, stateCode: input.stateCode });
  res.json(publicQuote(q));
});

const checkoutSchema = z.object({
  checkoutKey: z.string().regex(/^[A-Za-z0-9-]{16,64}$/, 'Invalid checkout key'),
  items: itemsSchema,
  couponCode,
  customer: z.object({
    name: z.string().trim().min(2, 'Enter your name').max(80).regex(/^[^<>{}$]+$/, 'Use letters only'),
    phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'),
    email: z.string().trim().email('Enter a valid email').max(120).optional().or(z.literal('').transform(() => undefined)),
  }).strict(),
  address: z.object({
    line1: z.string().trim().min(5, 'Enter house and street').max(160), line2: z.string().trim().max(160).optional(), landmark: z.string().trim().max(80).optional(),
    city: z.string().trim().min(2, 'Enter the city').max(60), stateCode, postalCode: z.string().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
  }).strict(),
  paymentMethod: z.enum(['cod', 'online']),
  note: z.string().trim().max(300).optional(),
}).strict();

pub.post('/orders', orderLimiter, async (req, res) => {
  const input = parse(checkoutSchema, req.body);
  const s = req.store!;
  if (input.paymentMethod === 'cod' && !s.codEnabled) throw new AppError('VALIDATION_FAILED', 'Cash on delivery is not available', { fields: { paymentMethod: 'Not available' } });
  if (input.paymentMethod === 'online' && !s.onlinePayEnabled) throw new AppError('VALIDATION_FAILED', 'Online payment is not available', { fields: { paymentMethod: 'Not available' } });
  const stateName = INDIAN_STATES.find((x) => x.code === input.address.stateCode)!.name;

  const existing = await OnlineOrder.findOne({ checkoutKey: input.checkoutKey }, { number: 1, publicToken: 1, totalMinor: 1, paymentStatus: 1, paymentMethod: 1 }).lean();
  if (existing) {
    res.status(200).json({ number: existing.number, token: existing.publicToken, totalMinor: existing.totalMinor, paymentMethod: existing.paymentMethod, paymentStatus: existing.paymentStatus, replay: true });
    return;
  }

  const gateway = paymentGateway();
  const order = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const q = await priceCart(ctx, s, input.items, { couponCode: input.couponCode, stateCode: input.address.stateCode, phone: input.customer.phone });
    if (!q.lines.length) throw new AppError('VALIDATION_FAILED', 'Your cart is empty');
    if (q.issues.length) throw new AppError('INSUFFICIENT_STOCK', q.issues[0]!, { issues: q.issues });
    if (input.couponCode && !q.coupon) throw new AppError('VALIDATION_FAILED', q.couponError ?? 'This coupon code is not valid', { fields: { couponCode: q.couponError ?? 'Invalid' } });
    if (input.paymentMethod === 'cod' && s.codMaxMinor && q.totalMinor > s.codMaxMinor) throw new AppError('VALIDATION_FAILED', `Cash on delivery is available up to ₹${(s.codMaxMinor / 100).toLocaleString('en-IN')}`, { fields: { paymentMethod: 'Over COD limit' } });
    if (q.coupon) {
      const r = await Coupon.updateOne({ _id: q.coupon._id, active: true, $or: [{ usageLimit: 0 }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }] }, { $inc: { usedCount: 1 } }, { session });
      if (r.modifiedCount !== 1) throw new AppError('VALIDATION_FAILED', 'This coupon has been fully redeemed', { fields: { couponCode: 'Exhausted' } });
      if (q.coupon.perCustomerLimit) {
        // Atomic per-customer limit: a conditional upsert on (coupon, phone). Once the count reaches the
        // limit the filter no longer matches and the upsert's insert hits the unique index.
        const used = await CouponUse.findOneAndUpdate({ couponId: q.coupon._id, phone: input.customer.phone, count: { $lt: q.coupon.perCustomerLimit } }, { $inc: { count: 1 } }, { upsert: true, returnDocument: 'after', session })
          .catch((e: unknown) => { if (isDuplicateKey(e)) return null; throw e; });
        if (!used) throw new AppError('VALIDATION_FAILED', 'You have already used this coupon', { fields: { couponCode: 'Already used' } });
      }
    }
    // The shopper's phone identifies the customer record. Existing details are not overwritten from the
    // public form; the delivery address is kept on the order.
    let customer: { _id: Types.ObjectId; archivedAt?: Date | null; stateCode?: string | null } | null = await Customer.findOne({ phone: input.customer.phone }, { archivedAt: 1, stateCode: 1 }, { session }).lean();
    if (!customer) {
      const [c] = await Customer.create([{ name: input.customer.name, phone: input.customer.phone, email: input.customer.email, stateCode: input.address.stateCode, group: 'Online', address: { line1: input.address.line1, line2: input.address.line2, city: input.address.city, state: stateName, postalCode: input.address.postalCode } }], { session });
      customer = { _id: c!._id };
    } else if (customer.archivedAt || !customer.stateCode) {
      await Customer.updateOne({ _id: customer._id }, { $set: { archivedAt: null, ...(customer.stateCode ? {} : { stateCode: input.address.stateCode }) } }, { session });
    }
    if (q.shippingMinor) await shippingService(ctx);
    const number = await nextNumber(session, 'WEB', { fyStartMonth: ctx.settings.fyStartMonth });
    const intent = input.paymentMethod === 'online' ? await gateway.createIntent({ number, totalMinor: q.totalMinor }) : null;
    const now = new Date();
    const [o] = await OnlineOrder.create([{
      number, publicToken: randomToken(18), checkoutKey: input.checkoutKey, status: 'new', branchId: s.branchId, warehouseId: s.warehouseId,
      customerId: customer!._id, customer: { name: input.customer.name, phone: input.customer.phone, email: input.customer.email },
      shipTo: { line1: input.address.line1, line2: input.address.line2, landmark: input.address.landmark, city: input.address.city, state: stateName, stateCode: input.address.stateCode, postalCode: input.address.postalCode },
      lines: q.lines.map((l) => ({ productId: l.productId, listingId: l.listingId, name: l.name, variantLabel: l.variantLabel, sku: l.sku, image: l.image, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, mrpMinor: l.mrpMinor, discountMinor: l.discountMinor, totalMinor: l.totalMinor })),
      couponId: q.coupon?._id, couponCode: q.coupon?.code, subtotalMinor: q.goodsMinor, discountMinor: q.discountMinor, shippingMinor: q.shippingMinor, taxMinor: q.taxMinor, roundOffMinor: q.roundOffMinor, totalMinor: q.totalMinor, interState: q.interState,
      paymentMethod: input.paymentMethod, paymentStatus: input.paymentMethod === 'cod' ? 'cod_pending' : 'pending',
      payment: intent ? { gateway: intent.gateway, gatewayRef: intent.gatewayRef, amountMinor: 0 } : undefined,
      note: input.note, placedAt: now, history: [{ status: 'new', at: now, by: 'Storefront', note: input.paymentMethod === 'online' ? `Stock held for ${ONLINE_HOLD_MINUTES} minutes awaiting payment` : 'Stock held until the order is confirmed' }],
      reserved: true,
    }], { session });
    // Hold the stock at checkout: lapsing for an unconfirmed online payment, lasting for cash on delivery.
    await reserveStock(ctx, { _id: o!._id, warehouseId: s.warehouseId as Types.ObjectId, lines: o!.lines as never }, { expiresAt: input.paymentMethod === 'online' ? new Date(now.getTime() + ONLINE_HOLD_MINUTES * 60_000) : undefined })
      .catch((e: unknown) => { throw e instanceof AppError && e.code === 'INSUFFICIENT_STOCK' ? new AppError('INSUFFICIENT_STOCK', 'Some items in your cart just sold out. Please review your cart.') : e; });
    return { o: o!, intent };
  });
  await audit(req, { action: 'online_order.placed', entity: 'onlineOrder', entityId: order.o._id, branchId: s.branchId as Types.ObjectId, summary: `${order.o.number} placed on the storefront: ₹${(Number(order.o.totalMinor) / 100).toFixed(2)} ${input.paymentMethod === 'cod' ? 'cash on delivery' : 'online (payment pending)'}` });
  res.status(201).json({ number: order.o.number, token: order.o.publicToken, totalMinor: order.o.totalMinor, paymentMethod: order.o.paymentMethod, paymentStatus: order.o.paymentStatus, paymentInstructions: order.intent?.instructions ?? null });
});

pub.get('/orders/:token', async (req, res) => {
  const token = String(req.params.token);
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) throw notFound('Order');
  const o = await OnlineOrder.findOne({ publicToken: token }).lean();
  if (!o) throw notFound('Order');
  res.json({
    number: o.number, status: o.status, placedAt: o.placedAt, customerName: o.customer?.name, shipTo: { city: o.shipTo?.city, state: o.shipTo?.state, postalCode: o.shipTo?.postalCode },
    items: o.lines.map((l) => ({ title: l.name, variantLabel: l.variantLabel, image: l.image ?? null, qty: (l.qtyMilli ?? 0) / 1000, unitPriceMinor: l.unitPriceMinor, amountMinor: Math.round(((l.unitPriceMinor ?? 0) * (l.qtyMilli ?? 0)) / 1000) })),
    goodsMinor: o.subtotalMinor, discountMinor: o.discountMinor, couponCode: o.couponCode ?? null, shippingMinor: o.shippingMinor, taxMinor: o.taxMinor, totalMinor: o.totalMinor,
    paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, invoiceNumber: o.invoiceNumber ?? null,
    courier: o.courier?.awb ? { name: o.courier.name, awb: o.courier.awb, trackingUrl: o.courier.trackingUrl ?? null } : null,
    timeline: o.history.filter((h, i, a) => i === 0 || h.status !== a[i - 1]!.status).map((h) => ({ status: h.status, at: h.at })),
  });
});
