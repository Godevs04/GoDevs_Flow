import mongoose, { Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * TeamGoDevs' own SaaS billing and platform operations records.
 *
 * These are platform-scope collections (no tenant plugin): they are TeamGoDevs' books, not the
 * tenant's. Each record that concerns a tenant carries `organizationId`, and every tenant-facing
 * route filters on the caller's organisation explicitly. Nothing here is ever posted into a
 * tenant's ledger.
 */

const opts = { timestamps: true, versionKey: false as const };
const addressDef = { line1: String, line2: String, city: String, state: String, postalCode: String, country: { type: String, default: 'IN' } };

// ---------------------------------------------------------------- seller settings (singleton)

const billingSettingsSchema = new Schema(
  {
    key: { type: String, default: 'default', unique: true },
    legalName: { type: String, default: 'TeamGoDevs Technologies Private Limited' },
    gstin: String,
    pan: String,
    /** TeamGoDevs' registered state: decides CGST+SGST (same state) vs IGST (other states). */
    state: { type: String, default: 'Tamil Nadu' },
    address: addressDef,
    email: String,
    phone: String,
    /** SAC for "information technology (IT) design and development services" style SaaS supply. */
    sac: { type: String, default: '998315' },
    gstRate: { type: Number, default: 1800 },
    invoicePrefix: { type: String, default: 'TGD' },
    paymentTermsDays: { type: Number, default: 7 },
    graceDays: { type: Number, default: 7 },
    bank: { accountName: String, bankName: String, accountNumber: String, ifsc: String, upiId: String },
  },
  opts,
);
export const PlatformBillingSettings = mongoose.model('PlatformBillingSettings', billingSettingsSchema, 'platformBillingSettings');

/** Gap-free numbering for TeamGoDevs' own documents (separate from every tenant's series). */
const platformSequenceSchema = new Schema({ key: { type: String, required: true, unique: true }, value: { type: Number, default: 0 } }, { versionKey: false });
export const PlatformSequence = mongoose.model('PlatformSequence', platformSequenceSchema, 'platformSequences');

// ---------------------------------------------------------------- billing account (per tenant)

const billingAccountSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true, unique: true },
    /** Unused value from downgrades, applied as a discount on the next invoices. */
    creditMinor: { type: Number, default: 0 },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    cancelRequestedAt: Date,
    cancelReason: String,
    /** Modules bought from the marketplace, billed every period on top of the plan. */
    addons: [
      {
        _id: false,
        moduleId: { type: String, required: true },
        since: Date,
        removeAtPeriodEnd: { type: Boolean, default: false },
      },
    ],
    /** Set when the subscription was suspended for non-payment (cleared on reactivation). */
    suspendedForNonPaymentAt: Date,
  },
  opts,
);
export const SaasBillingAccount = mongoose.model('SaasBillingAccount', billingAccountSchema, 'saasBillingAccounts');
export type SaasBillingAccountDoc = HydratedDocument<InferSchemaType<typeof billingAccountSchema>>;

// ---------------------------------------------------------------- invoices

const saasLineSchema = new Schema(
  {
    kind: { type: String, enum: ['plan', 'module', 'setup_fee', 'proration'], required: true },
    code: String,
    description: { type: String, required: true },
    periodStart: Date,
    periodEnd: Date,
    sac: String,
    amountMinor: { type: Number, required: true },
    discountMinor: { type: Number, default: 0 },
    taxableMinor: Number,
    taxRate: Number,
    cgstMinor: Number,
    sgstMinor: Number,
    igstMinor: Number,
    totalMinor: Number,
  },
  { _id: false },
);

const saasPaymentSchema = new Schema(
  {
    method: { type: String, enum: ['bank_transfer', 'upi', 'razorpay', 'other'], required: true },
    reference: { type: String, required: true },
    amountMinor: { type: Number, required: true },
    paidOn: Date,
    submittedBy: { kind: { type: String, enum: ['tenant', 'platform'] }, id: Schema.Types.ObjectId, name: String },
    submittedAt: Date,
    status: { type: String, enum: ['submitted', 'confirmed', 'rejected'], required: true },
    confirmedBy: { id: Schema.Types.ObjectId, name: String },
    confirmedAt: Date,
    rejectReason: String,
  },
  { _id: true },
);

const saasInvoiceSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true },
    number: { type: String, required: true, unique: true },
    reason: { type: String, enum: ['conversion', 'renewal', 'plan_change', 'module_purchase', 'manual'], required: true },
    /** Subscription invoices drive grace/suspension; marketplace invoices only gate their order. */
    affectsStanding: { type: Boolean, default: true },
    status: { type: String, enum: ['due', 'paid', 'void'], default: 'due' },
    issueDate: { type: Date, required: true },
    dueDate: { type: Date, required: true },
    periodStart: Date,
    periodEnd: Date,
    planCode: String,
    interval: { type: String, enum: ['monthly', 'annual'] },
    seller: { legalName: String, gstin: String, pan: String, state: String, stateCode: String, address: addressDef, email: String, phone: String },
    billTo: { name: String, legalName: String, gstin: String, state: String, stateCode: String, address: addressDef, email: String },
    placeOfSupply: String,
    interState: Boolean,
    lines: [saasLineSchema],
    creditAppliedMinor: { type: Number, default: 0 },
    subtotalMinor: Number,
    taxableMinor: Number,
    cgstMinor: Number,
    sgstMinor: Number,
    igstMinor: Number,
    taxMinor: Number,
    roundOffMinor: Number,
    totalMinor: { type: Number, required: true },
    amountPaidMinor: { type: Number, default: 0 },
    paidAt: Date,
    payments: [saasPaymentSchema],
    orderId: Schema.Types.ObjectId,
    voidReason: String,
    /** Unique key that makes renewal / proration generation idempotent. */
    dedupeKey: String,
    bank: { accountName: String, bankName: String, accountNumber: String, ifsc: String, upiId: String },
  },
  opts,
);
saasInvoiceSchema.index({ organizationId: 1, issueDate: -1 });
saasInvoiceSchema.index({ status: 1, dueDate: 1 });
saasInvoiceSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
export const SaasInvoice = mongoose.model('SaasInvoice', saasInvoiceSchema, 'saasInvoices');
export type SaasInvoiceDoc = InstanceType<typeof SaasInvoice>;

// ---------------------------------------------------------------- marketplace orders

const marketplaceOrderSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true, index: true },
    number: { type: String, required: true, unique: true },
    /** The module asked for plus any dependencies the tenant was not yet entitled to, in activation order. */
    moduleIds: [String],
    requestedModuleId: { type: String, required: true },
    status: { type: String, enum: ['awaiting_payment', 'payment_submitted', 'paid', 'cancelled'], default: 'awaiting_payment' },
    invoiceId: Schema.Types.ObjectId,
    requestedBy: { id: Schema.Types.ObjectId, name: String },
    paymentProvider: { type: String, enum: ['manual', 'razorpay'], default: 'manual' },
    activatedAt: Date,
    cancelledAt: Date,
    cancelReason: String,
    idempotencyKey: String,
  },
  opts,
);
marketplaceOrderSchema.index({ organizationId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
export const MarketplaceOrder = mongoose.model('MarketplaceOrder', marketplaceOrderSchema, 'marketplaceOrders');

// ---------------------------------------------------------------- support access

const supportGrantSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, required: true, index: true },
    reason: { type: String, required: true },
    hours: { type: Number, required: true },
    grantedBy: { id: Schema.Types.ObjectId, name: String },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    revokedBy: { id: Schema.Types.ObjectId, name: String },
    accessCount: { type: Number, default: 0 },
    lastAccessAt: Date,
  },
  opts,
);
supportGrantSchema.index({ organizationId: 1, expiresAt: -1 });
export const SupportGrant = mongoose.model('SupportGrant', supportGrantSchema, 'supportGrants');

// ---------------------------------------------------------------- dedicated deployments

const releaseSchema = new Schema(
  {
    version: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    notes: String,
    releasedAt: { type: Date, required: true },
  },
  opts,
);
export const PlatformRelease = mongoose.model('PlatformRelease', releaseSchema, 'platformReleases');

const deploymentSchema = new Schema(
  {
    customerName: { type: String, required: true },
    organizationId: Schema.Types.ObjectId,
    environment: { type: String, enum: ['production', 'staging', 'uat'], default: 'production' },
    url: { type: String, required: true },
    region: { type: String, required: true },
    appVersion: { type: String, required: true },
    /** A label only (e.g. "mongo-prod-blr-1"). Credentials are never stored here. */
    dbHostLabel: { type: String, required: true },
    status: { type: String, enum: ['active', 'decommissioned'], default: 'active' },
    notes: String,
    lastDeployedAt: Date,
    history: [{ _id: false, version: String, at: Date, by: String }],
  },
  opts,
);
export const DedicatedDeployment = mongoose.model('DedicatedDeployment', deploymentSchema, 'dedicatedDeployments');
