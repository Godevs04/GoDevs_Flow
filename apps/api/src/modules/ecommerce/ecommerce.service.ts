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
import { calculateDocument, mrpError, type CalcLineInput, gstRule } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { saleRates, saleTax, mayCharge, registration, underComposition } from '../../lib/gst';
import { newId } from '../../lib/ids';
import { currentTenant, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { branchContext, priceFor } from '../sales/sales.service';

/** Public store address: 3–40 lowercase letters, digits and inner hyphens. */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const SHIPPING_SKU = 'SRV-SHIP';
const shippingDefault = () => ({ taxRate: gstRule('usual').rate, hsn: '996812' });
export const MAX_LINE_UNITS = 20;
/** Storefront shows "only N left" style counts; exact stock beyond this is not disclosed publicly. */
export const PUBLIC_STOCK_CAP = 10;

export const randomToken = (bytes: number) => randomBytes(bytes).toString('base64url');

function orgId() {
  const id = currentTenant()?.organizationId;
  if (!id) throw new Error('e-commerce: tenant context required');
  return id;
}

export type StoreRow = NonNullable<Awaited<ReturnType<typeof loadStore>>>;
export async function loadStore() {
  return db().storefront.findFirst();
}

/** The retail price of a product row (offer price while it runs). */
export function retailPrice(p: { salePriceMinor: number; wholesalePriceMinor?: number | null; offerPriceMinor?: number | null; offerFrom?: Date | null; offerTo?: Date | null }) {
  return priceFor({ salePriceMinor: p.salePriceMinor, wholesalePriceMinor: p.wholesalePriceMinor, offer: p.offerPriceMinor != null ? { priceMinor: p.offerPriceMinor, from: p.offerFrom, to: p.offerTo } : null }, 'retail');
}

/** On hand, reserved and available (milli-units) per item at one warehouse. */
export async function availability(warehouseId: string, productIds: string[]) {
  const out = new Map<string, { onHand: number; reserved: number; available: number }>();
  for (const id of productIds) out.set(id, { onHand: 0, reserved: 0, available: 0 });
  if (!productIds.length) return out;
  const [onHand, reserved] = await Promise.all([
    db().stockBalance.groupBy({ by: ['productId'], where: { warehouseId, productId: { in: productIds } }, _sum: { qtyMilli: true } }),
    db().reservedStock.findMany({ where: { warehouseId, productId: { in: productIds } }, select: { productId: true, qtyMilli: true } }),
  ]);
  for (const r of onHand) {
    const e = out.get(r.productId);
    if (e) e.onHand = Number(r._sum.qtyMilli ?? 0);
  }
  for (const r of reserved) {
    const e = out.get(r.productId);
    if (e) e.reserved = r.qtyMilli;
  }
  for (const v of out.values()) v.available = Math.max(0, v.onHand - v.reserved);
  return out;
}

async function onHandAt(productId: string, warehouseId: string) {
  const r = await db().stockBalance.aggregate({ where: { productId, warehouseId }, _sum: { qtyMilli: true } });
  return Number(r._sum.qtyMilli ?? 0);
}

export const variantLabel = (attributes?: unknown) => {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return '';
  const entries = attributes instanceof Map ? [...attributes.entries()] : Object.entries(attributes as Record<string, unknown>);
  return entries.map(([, v]) => String(v)).join(' / ');
};

type CouponRow = NonNullable<Awaited<ReturnType<ReturnType<typeof db>['coupon']['findFirst']>>>;

/** Coupon checks shared by the storefront quote and order placement. Returns the discount on goods. */
export async function evaluateCoupon(code: string | undefined, goodsMinor: number, phone?: string): Promise<{ coupon: CouponRow | null; discountMinor: number; error?: string }> {
  if (!code) return { coupon: null, discountMinor: 0 };
  const c = await db().coupon.findFirst({ where: { code: code.trim().toUpperCase() } });
  const now = new Date();
  const fail = (message: string) => ({ coupon: null, discountMinor: 0, error: message });
  if (!c || !c.active) return fail('This coupon code is not valid');
  if (c.validFrom && c.validFrom > now) return fail('This coupon is not active yet');
  if (c.validTo && c.validTo < now) return fail('This coupon has expired');
  if (c.usageLimit && c.usedCount >= c.usageLimit) return fail('This coupon has been fully redeemed');
  if (c.minOrderMinor && goodsMinor < c.minOrderMinor) return fail(`Add items worth ₹${(c.minOrderMinor / 100).toLocaleString('en-IN')} or more to use this coupon`);
  if (phone && c.perCustomerLimit) {
    const used = await db().onlineOrder.count({ where: { couponId: c.id, customerPhone: phone, status: { not: 'cancelled' } } });
    if (used >= c.perCustomerLimit) return fail('You have already used this coupon');
  }
  let discount = c.kind === 'percent' ? Math.floor((goodsMinor * c.rate) / 10_000) : Math.min(c.flatMinor, goodsMinor);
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
export async function priceCart(ctx: Ctx, store: StoreRow, items: CartItem[], opts: { couponCode?: string; stateCode?: string; phone?: string }) {
  const keys = [...new Set(items.map((i) => i.key))];
  const listings = await db().onlineListing.findMany({ where: { published: true, variants: { some: { key: { in: keys } } } }, include: { variants: true } });
  const byKey = new Map<string, { listing: (typeof listings)[number]; v: (typeof listings)[number]['variants'][number] }>();
  for (const l of listings) for (const v of l.variants) if (keys.includes(v.key) && v.published) byKey.set(v.key, { listing: l, v });
  const products = await db().product.findMany({ where: { id: { in: [...byKey.values()].map((x) => x.v.productId) }, status: 'active' } });
  const pById = new Map(products.map((p) => [p.id, p]));
  const stock = await availability(store.warehouseId, products.map((p) => p.id));

  const issues: string[] = [];
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.key, (merged.get(i.key) ?? 0) + i.qty);
  const lines = [];
  for (const [key, qty] of merged) {
    const hit = byKey.get(key);
    const p = hit ? pById.get(hit.v.productId) : undefined;
    if (!hit || !p || mrpError(p, retailPrice(p))) {
      issues.push('An item in your cart is no longer available and was removed');
      continue;
    }
    const units = Math.min(qty, MAX_LINE_UNITS);
    const tracked = p.kind !== 'service' && p.trackInventory;
    const avail = tracked ? Math.floor((stock.get(p.id)?.available ?? 0) / 1000) : MAX_LINE_UNITS;
    const label = variantLabel(p.attributes);
    if (avail < units) issues.push(avail <= 0 ? `${hit.listing.title}${label ? ` (${label})` : ''} is out of stock` : `Only ${avail} of ${hit.listing.title}${label ? ` (${label})` : ''} available`);
    lines.push({
      key, listingId: hit.listing.id, publicId: hit.listing.publicId, productId: p.id, title: hit.listing.title, name: p.name, variantLabel: label, sku: p.sku,
      image: hit.listing.images[0], qtyMilli: units * 1000, unitPriceMinor: retailPrice(p), mrpMinor: p.mrpMinor ?? undefined,
      taxRate: p.taxRate, cessRate: p.cessRate, priceIncludesTax: p.priceIncludesTax, availableUnits: Math.min(avail, PUBLIC_STOCK_CAP), ok: avail >= units,
    });
  }

  const gross = lines.map((l) => Math.round((l.unitPriceMinor * l.qtyMilli) / 1000));
  const goods = gross.reduce((a, b) => a + b, 0);
  const cp = await evaluateCoupon(opts.couponCode, goods, opts.phone);
  const discounts = allocate(cp.discountMinor, gross);
  const goodsNet = goods - cp.discountMinor;
  const shippingMinor = lines.length && store.shippingFeeMinor && !(store.freeShippingAboveMinor && goodsNet >= store.freeShippingAboveMinor) ? store.shippingFeeMinor : 0;
  const ship = shippingMinor ? await db().product.findFirst({ where: { sku: SHIPPING_SKU }, select: { taxRate: true, cessRate: true, priceIncludesTax: true } }) : null;

  const { sellerState, branch, org } = await branchContext(ctx, store.branchId, store.warehouseId);
  const registered = mayCharge(registration(branch, org));
  const interState = Boolean(opts.stateCode && sellerState && opts.stateCode !== sellerState);
  if (interState && underComposition(registration(branch, org))) throw new AppError('VALIDATION_FAILED', 'This shop delivers only within its own state', { fields: { state: 'Not delivered there' } });
  const calcInput: CalcLineInput[] = lines.map((l, i) => ({ qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: discounts[i], ...saleTax(registered, pById.get(l.productId)), priceIncludesTax: l.priceIncludesTax }));
  if (shippingMinor) calcInput.push({ qtyMilli: 1000, unitPriceMinor: shippingMinor, ...saleRates(registered, ship?.taxRate ?? shippingDefault().taxRate, ship?.cessRate ?? 0), priceIncludesTax: ship?.priceIncludesTax ?? true });
  const calc = lines.length ? calculateDocument(calcInput, { interState, roundToRupee: ctx.settings.roundToRupee }) : null;
  return {
    lines: lines.map((l, i) => ({ ...l, discountMinor: discounts[i]!, totalMinor: calc!.lines[i]!.totalMinor })),
    coupon: cp.coupon, couponError: cp.error, discountMinor: cp.discountMinor,
    goodsMinor: goods, shippingMinor, interState,
    subtotalMinor: calc?.subtotalMinor ?? 0, taxMinor: calc?.taxMinor ?? 0, roundOffMinor: calc?.roundOffMinor ?? 0, totalMinor: calc?.totalMinor ?? 0,
    issues: [...new Set(issues)],
  };
}

/**
 * The service item shipping is billed on; created once (race-free: insert-if-absent on the SKU), its GST
 * rate and SAC are editable in Products.
 */
export async function shippingService() {
  const found = await db().product.findFirst({ where: { sku: SHIPPING_SKU }, select: { id: true } });
  if (found) return found.id;
  await rawQuery(Prisma.sql`
    INSERT INTO products (id, "organizationId", name, sku, kind, unit, "taxRate", "priceIncludesTax", "trackInventory", tracking, hsn, "updatedAt")
    VALUES (${newId()}::uuid, ${orgId()}::uuid, 'Shipping & handling', ${SHIPPING_SKU}, 'service'::"ProductKind", 'pcs', ${shippingDefault().taxRate}, true, false, 'none'::"ProductTracking", ${shippingDefault().hsn}, now())
    ON CONFLICT ("organizationId", sku) DO NOTHING
    RETURNING id`);
  return (await db().product.findFirstOrThrow({ where: { sku: SHIPPING_SKU }, select: { id: true } })).id;
}

/** How long an unpaid online-payment order holds its stock. */
export const ONLINE_HOLD_MINUTES = 30;

/**
 * Holds stock for an order. Fails (and the caller's transaction aborts) if any item would go short.
 * `expiresAt` = a lapsing hold. The running counter is incremented with INSERT … ON CONFLICT, which
 * row-locks it until the transaction ends: two checkouts racing for the last unit serialise there, and
 * the second sees the first one's hold.
 *
 * Lock order. This takes only reserved_stock counter locks (items in product-id order, so two checkouts
 * never wait on each other crosswise) and reads stock_balances without locking. inventory's reserve()
 * and moveStock lock balance rows first, then the counter; since this path never waits for a balance
 * lock there is no cycle with them, and it stays safe: a sale that has decremented the balance but not
 * yet touched the counter finds this hold when it does, and refuses (assertNotReserved). It is not
 * built on reserve() because online holds need an expiry and one counter lock per item for the order.
 */
export async function reserveStock(order: { id: string; number?: string; warehouseId: string; lines: { productId: string; qtyMilli: number; name?: string | null }[] }, opts: { expiresAt?: Date } = {}) {
  const products = new Map((await db().product.findMany({ where: { id: { in: order.lines.map((l) => l.productId) } }, select: { id: true, kind: true, trackInventory: true, name: true } })).map((p) => [p.id, p]));
  const need = new Map<string, number>();
  for (const l of order.lines) {
    const p = products.get(l.productId);
    if (!p || p.kind === 'service' || !p.trackInventory) continue;
    need.set(l.productId, (need.get(l.productId) ?? 0) + l.qtyMilli);
  }
  for (const [productId, qty] of [...need].sort(([a], [b]) => a.localeCompare(b))) {
    const [counter] = await rawQuery<{ qtyMilli: bigint }>(Prisma.sql`
      INSERT INTO reserved_stock (id, "organizationId", "productId", "warehouseId", "qtyMilli", "updatedAt")
      VALUES (${newId()}::uuid, ${orgId()}::uuid, ${productId}::uuid, ${order.warehouseId}::uuid, ${qty}, now())
      ON CONFLICT ("organizationId", "productId", "warehouseId") DO UPDATE SET "qtyMilli" = reserved_stock."qtyMilli" + EXCLUDED."qtyMilli", "updatedAt" = now()
      RETURNING "qtyMilli"`);
    const total = Number(counter!.qtyMilli);
    const onHand = await onHandAt(productId, order.warehouseId);
    if (onHand < total) {
      const free = Math.max(0, onHand - (total - qty));
      throw new AppError('INSUFFICIENT_STOCK', `Only ${free / 1000} of ${products.get(productId)?.name ?? 'an item'} is free in the online warehouse`, { productId, availableMilli: free });
    }
    await db().stockReservation.create({ data: { productId, warehouseId: order.warehouseId, orderId: order.id, kind: 'online_order', label: order.number, qtyMilli: qty, expiresAt: opts.expiresAt } });
  }
}

/** Makes an order's active holds lasting (payment or order confirmed). Returns how many holds are active. */
export async function keepHolds(orderId: string) {
  await db().stockReservation.updateMany({ where: { orderId, status: 'active', expiresAt: { not: null } }, data: { expiresAt: null } });
  return db().stockReservation.count({ where: { orderId, status: 'active' } });
}

/** Ends one hold exactly once and gives its quantity back to the running counter. */
async function endHold(r: { id: string; productId: string; warehouseId: string; qtyMilli: number }, to: 'consumed' | 'released' | 'expired') {
  const done = await db().stockReservation.updateMany({ where: { id: r.id, status: 'active' }, data: { status: to } });
  if (done.count !== 1) return false;
  await db().reservedStock.updateMany({ where: { productId: r.productId, warehouseId: r.warehouseId }, data: { qtyMilli: { decrement: r.qtyMilli } } });
  return true;
}

/** Releases the current tenant's lapsed holds (inside the tenant context). Returns the number of orders affected. */
export async function releaseExpiredHoldsForTenant(now = new Date()) {
  const due = await db().stockReservation.findMany({ where: { status: 'active', expiresAt: { lte: now } }, select: { orderId: true }, take: 500 });
  const orders = [...new Set(due.map((r) => r.orderId))];
  let n = 0;
  for (const orderId of orders) {
    const released = await inTransaction(async () => {
      const holds = await db().stockReservation.findMany({ where: { orderId, status: 'active', expiresAt: { lte: now } } });
      let k = 0;
      for (const r of holds) if (await endHold(r, 'expired')) k++;
      if (k && !(await db().stockReservation.count({ where: { orderId, status: 'active' } }))) {
        const r = await db().onlineOrder.updateMany({ where: { id: orderId }, data: { reserved: false } });
        if (r.count) await db().onlineOrderEvent.create({ data: { orderId, status: 'new', at: now, by: 'System', note: `Stock hold released: online payment not confirmed within ${ONLINE_HOLD_MINUTES} minutes` } });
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
export async function sweepHoldsLazily(organizationId: string) {
  const at = lazyAt.get(organizationId) ?? 0;
  if (Date.now() - at < 60_000) return;
  lazyAt.set(organizationId, Date.now());
  await releaseExpiredHoldsForTenant();
}

/**
 * Periodic job: releases lapsed stock holds of every organisation (each in its own tenant context).
 * Exported for the jobs scheduler; safe to run concurrently with requests and with itself.
 */
export async function releaseExpiredHolds(now = new Date()) {
  const due = await withoutTenant('online stock-hold sweep (reads organisation ids only, then re-enters each tenant)', () =>
    db().stockReservation.findMany({ where: { status: 'active', expiresAt: { lte: now } }, distinct: ['organizationId'], select: { organizationId: true } }),
  );
  let orders = 0;
  for (const { organizationId } of due) orders += await runWithTenant({ organizationId }, () => releaseExpiredHoldsForTenant(now));
  return orders;
}

/** Ends an order's active reservations: `consumed` when invoiced (stock deducted by the sale), `released` on cancel. */
export async function endReservations(orderId: string, to: 'consumed' | 'released') {
  const active = await db().stockReservation.findMany({ where: { orderId, status: 'active' } });
  for (const r of active) if (!(await endHold(r, to))) throw new AppError('CONFLICT', 'This order changed; reload');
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

// ------------------------------------------------------------------ order loading and API shape

export const ORDER_INCLUDE = {
  lines: { orderBy: { lineNo: 'asc' } },
  creditNotes: { orderBy: { at: 'asc' } },
  history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.OnlineOrderInclude;

const findOrderRow = (id: string) => db().onlineOrder.findFirst({ where: { id }, include: ORDER_INCLUDE });
type FullOrderRow = NonNullable<Awaited<ReturnType<typeof findOrderRow>>>;
type OrderRow = Omit<FullOrderRow, 'history'> & { history?: FullOrderRow['history'] };

/** The order as the web app reads it: nested customer / payment / refund / courier, child tables under their old names. */
export function orderView(o: OrderRow) {
  const {
    customerName, customerPhone, customerEmail, payGateway, payGatewayRef, payMethod, payReference, payAmountMinor, payAt, payBy, payReceiptId, payReceiptNumber,
    refundMethod, refundReference, refundAmountMinor, refundAt, refundBy, refundJournalId, courierName, courierAwb, courierTrackingUrl, lines, creditNotes, history, ...rest
  } = o;
  return {
    ...rest,
    customer: { name: customerName, phone: customerPhone, email: customerEmail },
    payment: payGateway || payMethod || payReference ? { gateway: payGateway, gatewayRef: payGatewayRef, method: payMethod, reference: payReference, amountMinor: payAmountMinor, at: payAt, by: payBy, receiptId: payReceiptId, receiptNumber: payReceiptNumber } : null,
    refund: refundMethod || refundReference ? { method: refundMethod, reference: refundReference, amountMinor: refundAmountMinor, at: refundAt, by: refundBy, journalId: refundJournalId } : null,
    courier: courierName || courierAwb ? { name: courierName, awb: courierAwb, trackingUrl: courierTrackingUrl } : null,
    lines: lines.map(({ productId, listingId, name, variantLabel: label, sku, image, qtyMilli, unitPriceMinor, mrpMinor, discountMinor, totalMinor, serialNos }) => ({ productId, listingId, name, variantLabel: label, sku, image, qtyMilli, unitPriceMinor, mrpMinor, discountMinor, totalMinor, serialNos })),
    creditNotes: creditNotes.map((c) => ({ id: c.creditNoteId, number: c.number, totalMinor: c.totalMinor, kind: c.kind, at: c.at })),
    ...(history ? { history: history.map((h) => ({ status: h.status, at: h.at, by: h.by, note: h.note })) } : {}),
  };
}

export async function orderById(id: string) {
  const o = await findOrderRow(id);
  return o ? orderView(o) : null;
}
