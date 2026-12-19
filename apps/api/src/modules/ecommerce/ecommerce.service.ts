/**
 * Online orders: server-side pricing, coupons, stock reservation and fulfilment.
 *
 * Stock policy (one place, applied consistently):
 *  - Placing an order HOLDS the quantity in the storefront's online warehouse (ReservedStock counter)
 *    at checkout, so two shoppers cannot buy the last unit twice.
 *      · Online payment not yet confirmed: the hold expires after ONLINE_HOLD_MINUTES. Expired holds are
 *        released by `releaseExpiredHolds` (a periodic job; also run lazily on storefront and order-list
 *        requests). The order stays open; confirming it later takes a new hold if stock is still free.
 *      · Cash on delivery: the hold has no expiry; it lasts until the order is confirmed and shipped,
 *        or cancelled.
 *    Confirming the payment or the order turns an expiring hold into a lasting one.
 *  - Shipping issues the GST invoice through createSale, which deducts the stock; in the same
 *    transaction the reservation is CONSUMED (counter decremented). Stock is therefore deducted once.
 *  - Cancelling before shipping RELEASES the reservation. After shipping, stock only comes back
 *    through a credit note (RTO or customer return) via createReturn.
 */
import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { calculateDocument, type CalcLineInput } from '@godevsflow/shared/billing';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { inTransaction } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { Product, StockBalance } from '../../models/business';
import { Coupon, OnlineListing, OnlineOrder, ReservedStock, StockReservation, Storefront } from '../../models/ecommerce';
import { branchContext, priceFor } from '../sales/sales.service';

/** Public store address: 3–40 lowercase letters, digits and inner hyphens. */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const SHIPPING_SKU = 'SRV-SHIP';
const SHIPPING_DEFAULT = { taxRate: 1800, hsn: '996812' };
export const MAX_LINE_UNITS = 20;
/** Storefront shows "only N left" style counts; exact stock beyond this is not disclosed publicly. */
export const PUBLIC_STOCK_CAP = 10;

export const randomToken = (bytes: number) => randomBytes(bytes).toString('base64url');

type StoreDoc = NonNullable<Awaited<ReturnType<typeof loadStore>>>;
export async function loadStore(ctx?: Pick<Ctx, 'session'>) {
  return Storefront.findOne({}, null, { session: ctx?.session }).lean();
}

/** On hand, reserved and available (milli-units) per item at one warehouse. */
export async function availability(ctx: Pick<Ctx, 'session'>, warehouseId: Types.ObjectId, productIds: Types.ObjectId[]) {
  const [onHand, reserved] = await Promise.all([
    StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { warehouseId, productId: { $in: productIds } } }, { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]).session(ctx.session ?? null),
    ReservedStock.find({ warehouseId, productId: { $in: productIds } }, { productId: 1, qtyMilli: 1 }, { session: ctx.session }).lean(),
  ]);
  const out = new Map<string, { onHand: number; reserved: number; available: number }>();
  for (const id of productIds) out.set(String(id), { onHand: 0, reserved: 0, available: 0 });
  for (const r of onHand) out.get(String(r._id))!.onHand = r.q;
  for (const r of reserved) out.get(String(r.productId))!.reserved = r.qtyMilli ?? 0;
  for (const v of out.values()) v.available = Math.max(0, v.onHand - v.reserved);
  return out;
}

export const variantLabel = (attributes?: Map<string, string> | Record<string, string> | null) => {
  if (!attributes) return '';
  const entries = attributes instanceof Map ? [...attributes.entries()] : Object.entries(attributes);
  return entries.map(([, v]) => v).join(' / ');
};

/** Coupon checks shared by the storefront quote and order placement. Returns the discount on goods. */
export async function evaluateCoupon(ctx: Pick<Ctx, 'session'>, code: string | undefined, goodsMinor: number, phone?: string) {
  if (!code) return { coupon: null, discountMinor: 0 };
  const c = await Coupon.findOne({ code: code.trim().toUpperCase() }, null, { session: ctx.session }).lean();
  const now = new Date();
  const fail = (message: string) => ({ coupon: null, discountMinor: 0, error: message });
  if (!c || !c.active) return fail('This coupon code is not valid');
  if (c.validFrom && c.validFrom > now) return fail('This coupon is not active yet');
  if (c.validTo && c.validTo < now) return fail('This coupon has expired');
  if (c.usageLimit && (c.usedCount ?? 0) >= c.usageLimit) return fail('This coupon has been fully redeemed');
  if (c.minOrderMinor && goodsMinor < c.minOrderMinor) return fail(`Add items worth ₹${(c.minOrderMinor / 100).toLocaleString('en-IN')} or more to use this coupon`);
  if (phone && c.perCustomerLimit) {
    const { OnlineOrder } = await import('../../models/ecommerce');
    const used = await OnlineOrder.countDocuments({ couponId: c._id, 'customer.phone': phone, status: { $ne: 'cancelled' } }).session(ctx.session ?? null);
    if (used >= c.perCustomerLimit) return fail('You have already used this coupon');
  }
  let discount = c.kind === 'percent' ? Math.floor((goodsMinor * (c.rate ?? 0)) / 10_000) : Math.min(c.flatMinor ?? 0, goodsMinor);
  if (c.kind === 'percent' && c.maxDiscountMinor) discount = Math.min(discount, c.maxDiscountMinor);
  return { coupon: c, discountMinor: Math.max(0, Math.min(discount, goodsMinor)) };
}

/** Splits `total` across `weights` in proportion, exactly (largest remainder). */
export function allocate(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum || !total) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left--;
  }
  return out;
}

export interface CartItem { key: string; qty: number }

/**
 * Prices a cart entirely on the server: published listings only, current online price, coupon,
 * shipping and GST for the delivery state. Never trusts a price or a total from the client.
 */
export async function priceCart(ctx: Ctx, store: StoreDoc, items: CartItem[], opts: { couponCode?: string; stateCode?: string; phone?: string }) {
  const keys = [...new Set(items.map((i) => i.key))];
  const listings = await OnlineListing.find({ published: true, 'variants.key': { $in: keys } }, null, { session: ctx.session }).lean();
  const byKey = new Map<string, { listing: (typeof listings)[number]; v: (typeof listings)[number]['variants'][number] }>();
  for (const l of listings) for (const v of l.variants) if (keys.includes(v.key) && v.published) byKey.set(v.key, { listing: l, v });
  const products = await Product.find({ _id: { $in: [...byKey.values()].map((x) => x.v.productId) }, status: 'active' }, null, { session: ctx.session }).lean();
  const pById = new Map(products.map((p) => [String(p._id), p]));
  const stock = await availability(ctx, store.warehouseId as Types.ObjectId, products.map((p) => p._id));

  const issues: string[] = [];
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.key, (merged.get(i.key) ?? 0) + i.qty);
  const lines = [];
  for (const [key, qty] of merged) {
    const hit = byKey.get(key);
    const p = hit ? pById.get(String(hit.v.productId)) : undefined;
    if (!hit || !p) {
      issues.push('An item in your cart is no longer available and was removed');
      continue;
    }
    const units = Math.min(qty, MAX_LINE_UNITS);
    const tracked = p.kind !== 'service' && p.trackInventory !== false;
    const avail = tracked ? Math.floor((stock.get(String(p._id))?.available ?? 0) / 1000) : MAX_LINE_UNITS;
    const label = variantLabel(p.attributes as never);
    if (avail < units) issues.push(avail <= 0 ? `${hit.listing.title}${label ? ` (${label})` : ''} is out of stock` : `Only ${avail} of ${hit.listing.title}${label ? ` (${label})` : ''} available`);
    lines.push({
      key, listingId: hit.listing._id, publicId: hit.listing.publicId, productId: p._id, title: hit.listing.title, name: p.name, variantLabel: label, sku: p.sku,
      image: hit.listing.images?.[0], qtyMilli: units * 1000, unitPriceMinor: priceFor(p, 'retail'), mrpMinor: p.mrpMinor ?? undefined,
      taxRate: p.taxRate ?? 0, cessRate: p.cessRate ?? 0, priceIncludesTax: p.priceIncludesTax ?? true, availableUnits: Math.min(avail, PUBLIC_STOCK_CAP), ok: avail >= units,
    });
  }

  const gross = lines.map((l) => Math.round((l.unitPriceMinor * l.qtyMilli) / 1000));
  const goods = gross.reduce((a, b) => a + b, 0);
  const cp = await evaluateCoupon(ctx, opts.couponCode, goods, opts.phone);
  const discounts = allocate(cp.discountMinor, gross);
  const goodsNet = goods - cp.discountMinor;
  const shippingMinor = lines.length && store.shippingFeeMinor && !(store.freeShippingAboveMinor && goodsNet >= store.freeShippingAboveMinor) ? store.shippingFeeMinor : 0;
  const ship = shippingMinor ? await Product.findOne({ sku: SHIPPING_SKU }, { taxRate: 1, cessRate: 1, priceIncludesTax: 1 }, { session: ctx.session }).lean() : null;

  const { sellerState } = await branchContext(ctx, String(store.branchId), String(store.warehouseId));
  const interState = Boolean(opts.stateCode && sellerState && opts.stateCode !== sellerState);
  const calcInput: CalcLineInput[] = lines.map((l, i) => ({ qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: discounts[i], taxRate: l.taxRate, cessRate: l.cessRate, priceIncludesTax: l.priceIncludesTax }));
  if (shippingMinor) calcInput.push({ qtyMilli: 1000, unitPriceMinor: shippingMinor, taxRate: ship?.taxRate ?? SHIPPING_DEFAULT.taxRate, cessRate: ship?.cessRate ?? 0, priceIncludesTax: ship?.priceIncludesTax ?? true });
  const calc = lines.length ? calculateDocument(calcInput, { interState, roundToRupee: ctx.settings.roundToRupee }) : null;
  return {
    lines: lines.map((l, i) => ({ ...l, discountMinor: discounts[i]!, totalMinor: calc!.lines[i]!.totalMinor })),
    coupon: cp.coupon, couponError: (cp as { error?: string }).error, discountMinor: cp.discountMinor,
    goodsMinor: goods, shippingMinor, interState,
    subtotalMinor: calc?.subtotalMinor ?? 0, taxMinor: calc?.taxMinor ?? 0, roundOffMinor: calc?.roundOffMinor ?? 0, totalMinor: calc?.totalMinor ?? 0,
    issues: [...new Set(issues)],
  };
}

/** The service item shipping is billed on; created once, its GST rate and SAC are editable in Products. */
export async function shippingService(ctx: Pick<Ctx, 'session'>) {
  const found = await Product.findOne({ sku: SHIPPING_SKU }, { _id: 1 }, { session: ctx.session }).lean();
  if (found) return found._id;
  const [p] = await Product.create([{ name: 'Shipping & handling', sku: SHIPPING_SKU, kind: 'service', unit: 'pcs', taxRate: SHIPPING_DEFAULT.taxRate, priceIncludesTax: true, trackInventory: false, tracking: 'none', hsn: SHIPPING_DEFAULT.hsn }], { session: ctx.session });
  return p!._id;
}

/** How long an unpaid online-payment order holds its stock. */
export const ONLINE_HOLD_MINUTES = 30;

/** Holds stock for an order. Fails (and the transaction aborts) if any item would go short. `expiresAt` = a lapsing hold. */
export async function reserveStock(ctx: Pick<Ctx, 'session'>, order: { _id: Types.ObjectId; warehouseId: Types.ObjectId; lines: { productId: Types.ObjectId; qtyMilli?: number | null; name?: string | null }[] }, opts: { expiresAt?: Date } = {}) {
  const { session } = ctx;
  const products = new Map((await Product.find({ _id: { $in: order.lines.map((l) => l.productId) } }, { kind: 1, trackInventory: 1, name: 1 }, { session }).lean()).map((p) => [String(p._id), p]));
  const need = new Map<string, number>();
  for (const l of order.lines) {
    const p = products.get(String(l.productId));
    if (!p || p.kind === 'service' || p.trackInventory === false) continue;
    need.set(String(l.productId), (need.get(String(l.productId)) ?? 0) + (l.qtyMilli ?? 0));
  }
  for (const [pid, qty] of need) {
    const productId = new Types.ObjectId(pid);
    const counter = await ReservedStock.findOneAndUpdate({ productId, warehouseId: order.warehouseId }, { $inc: { qtyMilli: qty } }, { upsert: true, returnDocument: 'after', session }).lean();
    const [bal] = await StockBalance.aggregate<{ q: number }>([{ $match: { productId, warehouseId: order.warehouseId } }, { $group: { _id: null, q: { $sum: '$qtyMilli' } } }]).session(session ?? null);
    const onHand = bal?.q ?? 0;
    if (onHand < (counter?.qtyMilli ?? qty)) {
      const free = Math.max(0, onHand - ((counter?.qtyMilli ?? qty) - qty));
      throw new AppError('INSUFFICIENT_STOCK', `Only ${free / 1000} of ${products.get(pid)?.name ?? 'an item'} is free in the online warehouse`, { productId: pid, availableMilli: free });
    }
    await StockReservation.create([{ productId, warehouseId: order.warehouseId, orderId: order._id, qtyMilli: qty, expiresAt: opts.expiresAt }], { session });
  }
}

/** Makes an order's active holds lasting (payment or order confirmed). Returns how many holds are active. */
export async function keepHolds(ctx: Pick<Ctx, 'session'>, orderId: Types.ObjectId) {
  await StockReservation.updateMany({ orderId, status: 'active', expiresAt: { $ne: null } }, { $unset: { expiresAt: 1 } }, { session: ctx.session });
  return StockReservation.countDocuments({ orderId, status: 'active' }).session(ctx.session ?? null);
}

/** Releases the current tenant's lapsed holds (inside the tenant context). Returns the number of orders affected. */
export async function releaseExpiredHoldsForTenant(now = new Date()) {
  const due = await StockReservation.find({ status: 'active', expiresAt: { $lte: now } }, { orderId: 1 }).limit(500).lean();
  const orders = [...new Set(due.map((r) => String(r.orderId)))];
  let n = 0;
  for (const id of orders) {
    const orderId = new Types.ObjectId(id);
    const released = await inTransaction(async (session) => {
      const holds = await StockReservation.find({ orderId, status: 'active', expiresAt: { $lte: now } }, null, { session }).lean();
      let k = 0;
      for (const r of holds) {
        const done = await StockReservation.updateOne({ _id: r._id, status: 'active' }, { $set: { status: 'expired' } }, { session });
        if (done.modifiedCount !== 1) continue;
        await ReservedStock.updateOne({ productId: r.productId, warehouseId: r.warehouseId }, { $inc: { qtyMilli: -r.qtyMilli } }, { session });
        k++;
      }
      if (k && !(await StockReservation.exists({ orderId, status: 'active' }).session(session))) {
        await OnlineOrder.updateOne({ _id: orderId }, { $set: { reserved: false }, $push: { history: { status: 'new', at: now, by: 'System', note: `Stock hold released: online payment not confirmed within ${ONLINE_HOLD_MINUTES} minutes` } } }, { session });
      }
      return k;
    });
    if (released) n++;
  }
  return n;
}

const lazyAt = new Map<string, number>();
/**
 * Lazy sweep for the current tenant, at most once a minute per tenant and process. Called from
 * storefront and order screens so availability is right even if the periodic job is not running.
 */
export async function sweepHoldsLazily(organizationId: Types.ObjectId) {
  const key = String(organizationId);
  const at = lazyAt.get(key) ?? 0;
  if (Date.now() - at < 60_000) return;
  lazyAt.set(key, Date.now());
  await releaseExpiredHoldsForTenant();
}

/**
 * Periodic job: releases lapsed stock holds of every organisation (each in its own tenant context).
 * Exported for the jobs scheduler; safe to run concurrently with requests and with itself.
 */
export async function releaseExpiredHolds(now = new Date()) {
  const due = await withoutTenant('online stock-hold sweep (reads organisation ids only, then re-enters each tenant)', () =>
    StockReservation.distinct('organizationId', { status: 'active', expiresAt: { $lte: now } }),
  );
  let orders = 0;
  for (const org of due) orders += await runWithTenant({ organizationId: new Types.ObjectId(String(org)) }, () => releaseExpiredHoldsForTenant(now));
  return orders;
}

/** Ends an order's active reservations: `consumed` when invoiced (stock deducted by the sale), `released` on cancel. */
export async function endReservations(ctx: Ctx, orderId: Types.ObjectId, to: 'consumed' | 'released') {
  const { session } = ctx;
  const active = await StockReservation.find({ orderId, status: 'active' }, null, { session }).lean();
  for (const r of active) {
    const done = await StockReservation.updateOne({ _id: r._id, status: 'active' }, { $set: { status: to } }, { session });
    if (done.modifiedCount !== 1) throw new AppError('CONFLICT', 'This order changed; reload');
    await ReservedStock.updateOne({ productId: r.productId, warehouseId: r.warehouseId }, { $inc: { qtyMilli: -r.qtyMilli } }, { session });
  }
  return active.length;
}

/** Context for invoicing an online order: the coupon discount was validated at checkout and COD is a receivable by design. */
export function fulfilmentCtx(ctx: Ctx): Ctx {
  return { ...ctx, can: (p) => p === 'pos.discount.approve' || p === 'wholesale.credit.approve' || ctx.can(p) };
}

export function ensureFound<T>(v: T | null | undefined, what: string): T {
  if (!v) throw notFound(what);
  return v;
}
