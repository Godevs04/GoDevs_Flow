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
import { z } from 'zod';
import { INDIAN_STATES, mrpError } from '@godevsflow/shared/billing';
import { config } from '../../config';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { mayCharge, registration, sellerGstin } from '../../lib/gst';
import { inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { subscriptionStanding } from '../../lib/subscription';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { availability, loadStore, MAX_LINE_UNITS, ONLINE_HOLD_MINUTES, priceCart, PUBLIC_STOCK_CAP, randomToken, reserveStock, retailPrice, shippingService, SLUG_RE, sweepHoldsLazily, variantLabel, type StoreRow } from './ecommerce.service';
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
      store?: StoreRow;
    }
  }
}

const storeMissing = () => new AppError('NOT_FOUND', 'This store does not exist or is closed');

/**
 * Resolves the tenant from the slug and runs the rest of the request inside its context. The only query
 * made without a tenant is the slug lookup, and it returns nothing but the organisation id.
 */
async function resolveStore(req: Request, _res: Response, next: NextFunction) {
  const slug = String(req.params.slug ?? '').toLowerCase();
  if (!SLUG_RE.test(slug)) throw storeMissing();
  const store = await withoutTenant('storefront: resolve public slug to its organisation', () => db().storefront.findFirst({ where: { slug, enabled: true }, select: { organizationId: true } }));
  if (!store) throw storeMissing();
  const { organizationId } = store;
  await runWithTenant({ organizationId }, async () => {
    const [org, sub, ent, full] = await Promise.all([
      db().organization.findUnique({ where: { id: organizationId }, select: { status: true } }),
      db().subscription.findFirst(),
      db().moduleEntitlement.findFirst({ where: { moduleId: 'ecommerce', status: 'activated' }, select: { id: true } }),
      loadStore(),
    ]);
    if (!org || org.status !== 'active' || subscriptionStanding(sub) === 'lapsed' || !ent || !full?.enabled || full.organizationId !== organizationId) throw storeMissing();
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
  const [org, branch] = await Promise.all([
    db().organization.findUnique({ where: { id: s.organizationId }, select: { name: true, legalName: true, gstin: true, gstScheme: true, address: true } }),
    db().branch.findUnique({ where: { id: s.branchId }, select: { gstin: true } }),
  ]);
  const address = (org?.address ?? {}) as { city?: string; state?: string };
  const cats = await db().category.findMany({ where: { archivedAt: null }, select: { id: true, name: true } });
  const listed = (await db().onlineListing.findMany({ where: { published: true }, select: { productId: true } })).map((l) => l.productId);
  const used = new Set((await db().product.findMany({ where: { id: { in: listed }, categoryId: { not: null } }, select: { categoryId: true }, distinct: ['categoryId'] })).map((p) => p.categoryId));
  res.json({
    name: s.displayName, tagline: s.tagline, accent: s.accent,
    seller: { legalName: org?.legalName || org?.name, gstin: sellerGstin(branch, org), chargesGst: mayCharge(registration(branch, org)), city: address.city, state: address.state },
    payments: { cod: s.codEnabled, codMaxMinor: s.codMaxMinor || null, online: s.onlinePayEnabled, onlineLive: paymentGateway().live },
    shipping: { feeMinor: s.shippingFeeMinor, freeAboveMinor: s.freeShippingAboveMinor || null },
    support: { phone: s.supportPhone, email: s.supportEmail }, returnPolicy: s.returnPolicy,
    categories: cats.filter((c) => used.has(c.id)).map((c) => c.name).sort(),
    states: INDIAN_STATES,
  });
});

async function publicListings(req: Request, filter: Prisma.OnlineListingWhereInput) {
  const s = req.store!;
  const listings = await db().onlineListing.findMany({ where: { published: true, ...filter }, include: { variants: { orderBy: { lineNo: 'asc' } } }, orderBy: [{ sort: 'asc' }, { title: 'asc' }], take: 300 });
  const unitIds = listings.flatMap((l) => l.variants.filter((v) => v.published).map((v) => v.productId));
  const parentIds = listings.map((l) => l.productId);
  const [products, parents, cats] = await Promise.all([
    db().product.findMany({ where: { id: { in: unitIds }, status: 'active' } }),
    db().product.findMany({ where: { id: { in: parentIds } }, select: { id: true, categoryId: true } }),
    db().category.findMany({ select: { id: true, name: true } }),
  ]);
  const pBy = new Map(products.map((p) => [p.id, p]));
  const catOf = new Map(parents.map((p) => [p.id, p.categoryId ? cats.find((c) => c.id === p.categoryId)?.name : undefined]));
  const stock = await availability(s.warehouseId, products.map((p) => p.id));
  return listings.flatMap((l) => {
    const variants = l.variants.filter((v) => v.published && pBy.has(v.productId) && !mrpError(pBy.get(v.productId)!, retailPrice(pBy.get(v.productId)!))).map((v) => {
      const p = pBy.get(v.productId)!;
      const tracked = p.kind !== 'service' && p.trackInventory;
      const units = tracked ? Math.floor((stock.get(p.id)?.available ?? 0) / 1000) : PUBLIC_STOCK_CAP;
      const price = retailPrice(p);
      return { key: v.key, label: v.label || variantLabel(p.attributes), priceMinor: price, mrpMinor: p.mrpMinor && p.mrpMinor > price ? p.mrpMinor : null, available: Math.min(units, PUBLIC_STOCK_CAP) };
    });
    if (!variants.length) return [];
    const prices = variants.map((v) => v.priceMinor);
    return [{
      id: l.publicId, title: l.title, description: l.description ?? '', images: l.images, category: catOf.get(l.productId) ?? null,
      priceMinor: Math.min(...prices), priceMaxMinor: Math.max(...prices), inStock: variants.some((v) => v.available > 0), variants,
    }];
  });
}

pub.get('/products', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  let items = await publicListings(req, q ? { title: { contains: q, mode: 'insensitive' } } : {});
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

const replayOf = (o: { number: string; publicToken: string; totalMinor: number; paymentMethod: string; paymentStatus: string }) =>
  ({ number: o.number, token: o.publicToken, totalMinor: o.totalMinor, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, replay: true });
const findByCheckoutKey = (checkoutKey: string) =>
  db().onlineOrder.findFirst({ where: { checkoutKey }, select: { number: true, publicToken: true, totalMinor: true, paymentStatus: true, paymentMethod: true } });

/**
 * Per-customer coupon limit, atomically: insert-or-increment the (coupon, phone) counter only while it is
 * below the limit. The conflicting row stays locked until the order commits, so simultaneous checkouts by
 * one customer serialise and only `limit` of them get a row back.
 */
async function claimCouponUse(organizationId: string, couponId: string, phone: string, limit: number) {
  const rows = await rawQuery<{ count: number }>(Prisma.sql`
    INSERT INTO coupon_uses (id, "organizationId", "couponId", phone, count, "updatedAt")
    VALUES (${newId()}::uuid, ${organizationId}::uuid, ${couponId}::uuid, ${phone}, 1, now())
    ON CONFLICT ("organizationId", "couponId", phone) DO UPDATE SET count = coupon_uses.count + 1, "updatedAt" = now()
      WHERE coupon_uses.count < ${limit}
    RETURNING count`);
  return rows.length === 1;
}

pub.post('/orders', orderLimiter, async (req, res) => {
  const input = parse(checkoutSchema, req.body);
  const s = req.store!;
  if (input.paymentMethod === 'cod' && !s.codEnabled) throw new AppError('VALIDATION_FAILED', 'Cash on delivery is not available', { fields: { paymentMethod: 'Not available' } });
  if (input.paymentMethod === 'online' && !s.onlinePayEnabled) throw new AppError('VALIDATION_FAILED', 'Online payment is not available', { fields: { paymentMethod: 'Not available' } });
  const stateName = INDIAN_STATES.find((x) => x.code === input.address.stateCode)!.name;

  const existing = await findByCheckoutKey(input.checkoutKey);
  if (existing) {
    res.status(200).json(replayOf(existing));
    return;
  }

  const gateway = paymentGateway();
  const ctx = await ctxFrom(req);
  let order;
  try {
    order = await inTransaction(async () => {
      const q = await priceCart(ctx, s, input.items, { couponCode: input.couponCode, stateCode: input.address.stateCode, phone: input.customer.phone });
      if (!q.lines.length) throw new AppError('VALIDATION_FAILED', 'Your cart is empty');
      if (q.issues.length) throw new AppError('INSUFFICIENT_STOCK', q.issues[0]!, { issues: q.issues });
      if (input.couponCode && !q.coupon) throw new AppError('VALIDATION_FAILED', q.couponError ?? 'This coupon code is not valid', { fields: { couponCode: q.couponError ?? 'Invalid' } });
      if (input.paymentMethod === 'cod' && s.codMaxMinor && q.totalMinor > s.codMaxMinor) throw new AppError('VALIDATION_FAILED', `Cash on delivery is available up to ₹${(s.codMaxMinor / 100).toLocaleString('en-IN')}`, { fields: { paymentMethod: 'Over COD limit' } });
      if (q.coupon) {
        const [hit] = await rawQuery<{ id: string }>(Prisma.sql`
          UPDATE coupons SET "usedCount" = "usedCount" + 1, "updatedAt" = now()
          WHERE "organizationId" = ${s.organizationId}::uuid AND id = ${q.coupon.id}::uuid AND active AND ("usageLimit" = 0 OR "usedCount" < "usageLimit")
          RETURNING id`);
        if (!hit) throw new AppError('VALIDATION_FAILED', 'This coupon has been fully redeemed', { fields: { couponCode: 'Exhausted' } });
        if (q.coupon.perCustomerLimit && !(await claimCouponUse(s.organizationId, q.coupon.id, input.customer.phone, q.coupon.perCustomerLimit))) {
          throw new AppError('VALIDATION_FAILED', 'You have already used this coupon', { fields: { couponCode: 'Already used' } });
        }
      }
      // The shopper's phone identifies the customer record. Existing details are not overwritten from the
      // public form; the delivery address is kept on the order. Insert-if-absent, so two first checkouts
      // with one phone cannot collide.
      const address = { line1: input.address.line1, line2: input.address.line2, city: input.address.city, state: stateName, postalCode: input.address.postalCode };
      await rawQuery(Prisma.sql`
        INSERT INTO customers (id, "organizationId", name, phone, email, "stateCode", "group", address, "updatedAt")
        VALUES (${newId()}::uuid, ${s.organizationId}::uuid, ${input.customer.name}, ${input.customer.phone}, ${input.customer.email ?? null}, ${input.address.stateCode}, 'Online', ${JSON.stringify(address)}::jsonb, now())
        ON CONFLICT ("organizationId", phone) DO NOTHING
        RETURNING id`);
      const customer = await db().customer.findFirstOrThrow({ where: { phone: input.customer.phone }, select: { id: true, archivedAt: true, stateCode: true } });
      if (customer.archivedAt || !customer.stateCode) {
        await db().customer.update({ where: { id: customer.id }, data: { archivedAt: null, ...(customer.stateCode ? {} : { stateCode: input.address.stateCode }) } });
      }
      if (q.shippingMinor) await shippingService();
      const number = await nextNumber('WEB', { fyStartMonth: ctx.settings.fyStartMonth });
      const intent = input.paymentMethod === 'online' ? await gateway.createIntent({ number, totalMinor: q.totalMinor }) : null;
      const now = new Date();
      const o = await db().onlineOrder.create({
        data: {
          number, publicToken: randomToken(18), checkoutKey: input.checkoutKey, status: 'new', branchId: s.branchId, warehouseId: s.warehouseId,
          customerId: customer.id, customerName: input.customer.name, customerPhone: input.customer.phone, customerEmail: input.customer.email,
          shipTo: { line1: input.address.line1, line2: input.address.line2, landmark: input.address.landmark, city: input.address.city, state: stateName, stateCode: input.address.stateCode, postalCode: input.address.postalCode },
          couponId: q.coupon?.id, couponCode: q.coupon?.code, subtotalMinor: q.goodsMinor, discountMinor: q.discountMinor, shippingMinor: q.shippingMinor, taxMinor: q.taxMinor, roundOffMinor: q.roundOffMinor, totalMinor: q.totalMinor, interState: q.interState,
          paymentMethod: input.paymentMethod, paymentStatus: input.paymentMethod === 'cod' ? 'cod_pending' : 'pending',
          ...(intent ? { payGateway: intent.gateway, payGatewayRef: intent.gatewayRef, payAmountMinor: 0 } : {}),
          note: input.note, placedAt: now, reserved: true,
          lines: { create: q.lines.map((l, lineNo) => ({ lineNo, productId: l.productId, listingId: l.listingId, name: l.name, variantLabel: l.variantLabel, sku: l.sku, image: l.image, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, mrpMinor: l.mrpMinor, discountMinor: l.discountMinor, totalMinor: l.totalMinor })) },
          history: { create: [{ status: 'new', at: now, by: 'Storefront', note: input.paymentMethod === 'online' ? `Stock held for ${ONLINE_HOLD_MINUTES} minutes awaiting payment` : 'Stock held until the order is confirmed' }] },
        },
      });
      // Hold the stock at checkout: lapsing for an unconfirmed online payment, lasting for cash on delivery.
      await reserveStock({ id: o.id, number: o.number, warehouseId: s.warehouseId, lines: q.lines }, { expiresAt: input.paymentMethod === 'online' ? new Date(now.getTime() + ONLINE_HOLD_MINUTES * 60_000) : undefined })
        .catch((e: unknown) => { throw e instanceof AppError && e.code === 'INSUFFICIENT_STOCK' ? new AppError('INSUFFICIENT_STOCK', 'Some items in your cart just sold out. Please review your cart.') : e; });
      return { o, intent };
    });
  } catch (e) {
    // The same checkout submitted twice at once: the second insert hits the checkout-key index.
    const again = isDuplicateKey(e) ? await findByCheckoutKey(input.checkoutKey) : null;
    if (again) {
      res.status(200).json(replayOf(again));
      return;
    }
    throw e;
  }
  await audit(req, { action: 'online_order.placed', entity: 'onlineOrder', entityId: order.o.id, branchId: s.branchId, summary: `${order.o.number} placed on the storefront: ₹${(order.o.totalMinor / 100).toFixed(2)} ${input.paymentMethod === 'cod' ? 'cash on delivery' : 'online (payment pending)'}` });
  res.status(201).json({ number: order.o.number, token: order.o.publicToken, totalMinor: order.o.totalMinor, paymentMethod: order.o.paymentMethod, paymentStatus: order.o.paymentStatus, paymentInstructions: order.intent?.instructions ?? null });
});

pub.get('/orders/:token', async (req, res) => {
  const token = String(req.params.token);
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) throw notFound('Order');
  const o = await db().onlineOrder.findFirst({ where: { publicToken: token }, include: { lines: { orderBy: { lineNo: 'asc' } }, history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } });
  if (!o) throw notFound('Order');
  const shipTo = o.shipTo as { city?: string; state?: string; postalCode?: string };
  res.json({
    number: o.number, status: o.status, placedAt: o.placedAt, customerName: o.customerName, shipTo: { city: shipTo.city, state: shipTo.state, postalCode: shipTo.postalCode },
    items: o.lines.map((l) => ({ title: l.name, variantLabel: l.variantLabel, image: l.image ?? null, qty: l.qtyMilli / 1000, unitPriceMinor: l.unitPriceMinor, amountMinor: Math.round((l.unitPriceMinor * l.qtyMilli) / 1000) })),
    goodsMinor: o.subtotalMinor, discountMinor: o.discountMinor, couponCode: o.couponCode ?? null, shippingMinor: o.shippingMinor, taxMinor: o.taxMinor, totalMinor: o.totalMinor,
    paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, invoiceNumber: o.invoiceNumber ?? null,
    courier: o.courierAwb ? { name: o.courierName, awb: o.courierAwb, trackingUrl: o.courierTrackingUrl ?? null } : null,
    timeline: o.history.filter((h, i, a) => i === 0 || h.status !== a[i - 1]!.status).map((h) => ({ status: h.status, at: h.at })),
  });
});
