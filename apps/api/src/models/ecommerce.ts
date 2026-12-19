/**
 * E-commerce pack: storefront settings, online catalogue listings, coupons, online orders and
 * stock reservations. Same conventions as business.ts (integer paise, milli-units, tenant plugin).
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

/** One per organisation. `slug` is the public storefront address and is unique across all tenants. */
export const Storefront = tenantModel('Storefront', 'storefronts', {
  slug: { type: String, required: true, lowercase: true, trim: true },
  enabled: { type: Boolean, default: false },
  displayName: { type: String, required: true },
  tagline: String,
  /** Branch that issues the GST invoice and warehouse whose stock is sold online. */
  branchId: { type: ObjectId, ref: 'Branch', required: true },
  warehouseId: { type: ObjectId, ref: 'Warehouse', required: true },
  codEnabled: { type: Boolean, default: true },
  codMaxMinor: { type: Number, default: 0 },
  onlinePayEnabled: { type: Boolean, default: false },
  shippingFeeMinor: { type: Number, default: 0 },
  freeShippingAboveMinor: { type: Number, default: 0 },
  supportPhone: String,
  supportEmail: String,
  returnPolicy: String,
  accent: { type: String, default: '#7c3aed' },
}, [[{}, { unique: true }]]);
// Tenant resolution is by slug alone, so the slug must be unique platform-wide (not just per tenant).
Storefront.schema.index({ slug: 1 }, { unique: true, name: 'storefront_slug_global' });

/**
 * A catalogue item offered online. `productId` is the variant-group parent (or a standalone item);
 * `variants` lists the sellable items with their own publish flag and public key.
 */
export const OnlineListing = tenantModel('OnlineListing', 'onlineListings', {
  productId: { type: ObjectId, ref: 'Product', required: true },
  /** Random public identifier used by the storefront instead of internal ids. */
  publicId: { type: String, required: true },
  published: { type: Boolean, default: false },
  title: { type: String, required: true, trim: true },
  description: String,
  images: [{ type: String }],
  sort: { type: Number, default: 0 },
  variants: [{ _id: false, productId: { type: ObjectId, required: true }, key: { type: String, required: true }, label: String, published: { type: Boolean, default: true } }],
  publishedAt: Date,
}, [[{ productId: 1 }, { unique: true }], [{ publicId: 1 }, { unique: true }], [{ published: 1, sort: 1 }]]);

export const Coupon = tenantModel('Coupon', 'coupons', {
  code: { type: String, required: true, uppercase: true, trim: true },
  description: String,
  kind: { type: String, enum: ['percent', 'flat'], required: true },
  /** RATE_SCALE (1000 = 10%) for percent coupons. */
  rate: { type: Number, default: 0 },
  flatMinor: { type: Number, default: 0 },
  maxDiscountMinor: { type: Number, default: 0 },
  minOrderMinor: { type: Number, default: 0 },
  validFrom: Date,
  validTo: Date,
  /** 0 = unlimited. */
  usageLimit: { type: Number, default: 0 },
  perCustomerLimit: { type: Number, default: 0 },
  usedCount: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  createdBy: userRef,
}, [[{ code: 1 }, { unique: true }]]);

export const ONLINE_ORDER_STATUS = ['new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'rto', 'returned'] as const;
export const ONLINE_PAYMENT_STATUS = ['cod_pending', 'cod_collected', 'pending', 'paid', 'refund_pending', 'refunded', 'not_applicable'] as const;

const addr = { _id: false, line1: String, line2: String, landmark: String, city: String, state: String, stateCode: String, postalCode: String };

export const OnlineOrder = tenantModel('OnlineOrder', 'onlineOrders', {
  number: { type: String, required: true },
  /** Unguessable token the shopper uses to look the order up; never an internal id. */
  publicToken: { type: String, required: true },
  checkoutKey: String,
  status: { type: String, enum: ONLINE_ORDER_STATUS, default: 'new' },
  branchId: { type: ObjectId, ref: 'Branch', required: true },
  warehouseId: { type: ObjectId, ref: 'Warehouse', required: true },
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  customer: { _id: false, name: String, phone: String, email: String },
  shipTo: addr,
  lines: [{
    _id: false,
    productId: { type: ObjectId, required: true },
    listingId: ObjectId,
    name: String,
    variantLabel: String,
    sku: String,
    image: String,
    qtyMilli: Number,
    unitPriceMinor: Number,
    mrpMinor: Number,
    discountMinor: { type: Number, default: 0 },
    totalMinor: Number,
    /** Serial numbers chosen at packing for serial-tracked items; billed on the invoice at dispatch. */
    serialNos: { type: [String], default: undefined },
  }],
  couponId: ObjectId,
  couponCode: String,
  subtotalMinor: Number,
  discountMinor: { type: Number, default: 0 },
  shippingMinor: { type: Number, default: 0 },
  taxMinor: Number,
  roundOffMinor: Number,
  totalMinor: Number,
  interState: Boolean,
  paymentMethod: { type: String, enum: ['cod', 'online'], required: true },
  paymentStatus: { type: String, enum: ONLINE_PAYMENT_STATUS, required: true },
  /** `receiptId`: the customer receipt (advance) posted when an online payment was confirmed. */
  payment: { _id: false, gateway: String, gatewayRef: String, method: String, reference: String, amountMinor: Number, at: Date, by: String, receiptId: ObjectId, receiptNumber: String },
  /** Refund of a prepaid order cancelled before dispatch; `journalId` is its ledger posting. */
  refund: { _id: false, method: String, reference: String, amountMinor: Number, at: Date, by: String, journalId: ObjectId },
  reserved: { type: Boolean, default: false },
  invoiceId: ObjectId,
  invoiceNumber: String,
  creditNotes: [{ _id: false, id: ObjectId, number: String, totalMinor: Number, kind: String, at: Date }],
  courier: { _id: false, name: String, awb: String, trackingUrl: String },
  cancelReason: String,
  note: String,
  history: [{ _id: false, status: String, at: Date, by: String, note: String }],
  placedAt: { type: Date, required: true },
  confirmedBy: userRef,
}, [
  [{ number: 1 }, { unique: true }],
  [{ publicToken: 1 }, { unique: true }],
  [{ checkoutKey: 1 }, { unique: true, partialFilterExpression: { checkoutKey: { $type: 'string' } } }],
  [{ status: 1, placedAt: -1 }],
  [{ customerId: 1 }],
  [{ couponId: 1, 'customer.phone': 1 }],
]);

/**
 * Hold on stock: an online order (taken at checkout) or parts issued to an open workshop job. `orderId`
 * is the holding record's id (online order or job card); `kind` says which. For an online order,
 * `expiresAt` is set while an online payment is unconfirmed (the hold lapses and is swept to `expired`);
 * a COD or paid/confirmed order holds without expiry. Consumed when the invoice deducts stock,
 * released on cancel or return.
 */
export const StockReservation = tenantModel('StockReservation', 'stockReservations', {
  productId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  orderId: { type: ObjectId, required: true },
  kind: { type: String, enum: ['online_order', 'job_card'], default: 'online_order' },
  /** Human label of the holder (order or job number), shown when a sale is refused. */
  label: String,
  qtyMilli: { type: Number, required: true },
  status: { type: String, enum: ['active', 'consumed', 'released', 'expired'], default: 'active' },
  expiresAt: Date,
}, [[{ orderId: 1 }], [{ productId: 1, warehouseId: 1, status: 1 }], [{ status: 1, expiresAt: 1 }]]);

/**
 * Per-customer coupon redemptions (customer = checkout phone). Incremented with a conditional upsert
 * inside the order transaction, so two simultaneous checkouts cannot both pass a per-customer limit.
 */
export const CouponUse = tenantModel('CouponUse', 'couponUses', {
  couponId: { type: ObjectId, required: true },
  phone: { type: String, required: true },
  count: { type: Number, default: 0 },
}, [[{ couponId: 1, phone: 1 }, { unique: true }]]);

/**
 * Running total of active reservations per item and warehouse. Every reserve/release increments it
 * inside the order's transaction, so two confirmations racing for the last unit conflict on this
 * document and one of them retries against the new total.
 */
export const ReservedStock = tenantModel('ReservedStock', 'reservedStock', {
  productId: { type: ObjectId, required: true },
  warehouseId: { type: ObjectId, required: true },
  qtyMilli: { type: Number, default: 0 },
  /** Written by every guarded stock decrement so a sale and a new reservation racing for the same units conflict. */
  touchedAt: Date,
}, [[{ productId: 1, warehouseId: 1 }, { unique: true }]]);
