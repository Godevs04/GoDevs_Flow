import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { tenantRef, tenantScopedPlugin } from '../lib/tenant-plugin';

const opts = { timestamps: true, versionKey: false as const };
const addressDef = { line1: String, line2: String, city: String, state: String, postalCode: String, country: { type: String, default: 'IN' } };

// ---------------------------------------------------------------- platform scope

const platformUserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true },
    role: { type: String, enum: ['super_admin', 'operator', 'support'], required: true },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    lastLoginAt: Date,
  },
  opts,
);
export const PlatformUser = mongoose.model('PlatformUser', platformUserSchema, 'platformUsers');
export type PlatformUserDoc = HydratedDocument<InferSchemaType<typeof platformUserSchema>>;

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    legalName: String,
    gstin: String,
    pan: String,
    phone: String,
    email: String,
    industry: { type: String, required: true },
    country: { type: String, default: 'IN' },
    currency: { type: String, default: 'INR' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    address: addressDef,
    status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
    suspendedReason: String,
    /** Small logo as a data URL (PNG/JPEG/SVG, max ~150 KB), printed on invoices. */
    logoUrl: String,
    ownerUserId: { type: Schema.Types.ObjectId },
  },
  opts,
);
export const Organization = mongoose.model('Organization', organizationSchema, 'organizations');
export type OrganizationDoc = HydratedDocument<InferSchemaType<typeof organizationSchema>>;

const moduleDefinitionSchema = new Schema(
  {
    moduleId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: String,
    category: String,
    version: String,
    dependencies: [String],
    industries: [String],
    implemented: { type: Boolean, default: false },
    lifecycle: { type: String, enum: ['draft', 'published', 'retired'], default: 'draft' },
    priceMonthlyMinor: { type: Number, default: 0 },
    priceAnnualMinor: { type: Number, default: 0 },
  },
  opts,
);
export const ModuleDefinition = mongoose.model('ModuleDefinition', moduleDefinitionSchema, 'moduleDefinitions');

const subscriptionPlanSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: String,
    priceMonthlyMinor: { type: Number, required: true },
    priceAnnualMinor: { type: Number, required: true },
    setupFeeMinor: { type: Number, default: 0 },
    trialDays: { type: Number, default: 14 },
    includedModules: [String],
    limits: { users: Number, branches: Number, warehouses: Number },
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
  },
  opts,
);
export const SubscriptionPlan = mongoose.model('SubscriptionPlan', subscriptionPlanSchema, 'subscriptionPlans');
export type PlanDoc = HydratedDocument<InferSchemaType<typeof subscriptionPlanSchema>>;

/** Sessions are looked up by refresh-token hash before the tenant is known, so they are not tenant-scoped. */
const sessionSchema = new Schema(
  {
    subjectType: { type: String, enum: ['user', 'platform'], required: true },
    subjectId: { type: Schema.Types.ObjectId, required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId },
    familyId: { type: String, required: true, index: true },
    refreshHash: { type: String, required: true, unique: true },
    rotatedAt: Date,
    revokedAt: Date,
    revokedReason: String,
    expiresAt: { type: Date, required: true, expires: 0 },
    ip: String,
    userAgent: String,
  },
  opts,
);
export const Session = mongoose.model('Session', sessionSchema, 'sessions');

const platformAuditSchema = new Schema(
  {
    actorId: Schema.Types.ObjectId,
    actorName: String,
    action: { type: String, required: true, index: true },
    entity: String,
    entityId: String,
    organizationId: { type: Schema.Types.ObjectId, index: true },
    summary: String,
    changes: Schema.Types.Mixed,
    ip: String,
    requestId: String,
    at: { type: Date, default: () => new Date(), index: -1 },
  },
  { versionKey: false },
);
export const PlatformAuditLog = mongoose.model('PlatformAuditLog', platformAuditSchema, 'platformAuditLogs');

// ---------------------------------------------------------------- tenant scope

const branchSchema = new Schema(
  {
    ...tenantRef,
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true },
    gstin: String,
    phone: String,
    address: addressDef,
    isDefault: { type: Boolean, default: false },
    archivedAt: Date,
  },
  opts,
);
branchSchema.plugin(tenantScopedPlugin);
branchSchema.index({ organizationId: 1, code: 1 }, { unique: true });
export const Branch = mongoose.model('Branch', branchSchema, 'branches');

const warehouseSchema = new Schema(
  {
    ...tenantRef,
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
    type: { type: String, enum: ['store', 'warehouse', 'kitchen', 'transit', 'production'], default: 'store' },
    archivedAt: Date,
  },
  opts,
);
warehouseSchema.plugin(tenantScopedPlugin);
warehouseSchema.index({ organizationId: 1, code: 1 }, { unique: true });
export const Warehouse = mongoose.model('Warehouse', warehouseSchema, 'warehouses');

const roleSchema = new Schema(
  {
    ...tenantRef,
    name: { type: String, required: true, trim: true },
    key: { type: String, required: true },
    description: String,
    permissions: { type: [String], default: [] },
    system: { type: Boolean, default: false },
    locked: { type: Boolean, default: false },
    archivedAt: Date,
  },
  opts,
);
roleSchema.plugin(tenantScopedPlugin);
roleSchema.index({ organizationId: 1, key: 1 }, { unique: true });
export const Role = mongoose.model('Role', roleSchema, 'roles');
export type RoleDoc = HydratedDocument<InferSchemaType<typeof roleSchema>>;

const userSchema = new Schema(
  {
    ...tenantRef,
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true },
    phone: String,
    roleIds: [{ type: Schema.Types.ObjectId, ref: 'Role' }],
    branchAccess: {
      all: { type: Boolean, default: false },
      branchIds: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
    },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: Date,
    lastLoginAt: Date,
  },
  opts,
);
userSchema.plugin(tenantScopedPlugin);
userSchema.index({ organizationId: 1, email: 1 }, { unique: true });
export const User = mongoose.model('User', userSchema, 'users');
export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;

const entitlementSchema = new Schema(
  {
    ...tenantRef,
    moduleId: { type: String, required: true },
    status: { type: String, enum: ['available', 'activated', 'suspended', 'deactivated'], required: true },
    source: { type: String, enum: ['plan', 'addon', 'trial', 'manual'], required: true },
    activatedAt: Date,
    activatedBy: Schema.Types.ObjectId,
    deactivatedAt: Date,
  },
  opts,
);
entitlementSchema.plugin(tenantScopedPlugin);
entitlementSchema.index({ organizationId: 1, moduleId: 1 }, { unique: true });
export const ModuleEntitlement = mongoose.model('ModuleEntitlement', entitlementSchema, 'moduleEntitlements');

const subscriptionSchema = new Schema(
  {
    // One current subscription per organisation: unique index replaces the plain tenant index.
    organizationId: { ...tenantRef.organizationId, index: false },
    planId: { type: Schema.Types.ObjectId, ref: 'SubscriptionPlan', required: true },
    planCode: { type: String, required: true },
    status: { type: String, enum: ['trialing', 'active', 'past_due', 'suspended', 'cancelled'], required: true },
    interval: { type: String, enum: ['monthly', 'annual'], default: 'monthly' },
    currentPeriodStart: { type: Date, required: true },
    currentPeriodEnd: { type: Date, required: true },
    trialEndsAt: Date,
    graceEndsAt: Date,
    limits: { users: Number, branches: Number, warehouses: Number },
  },
  opts,
);
subscriptionSchema.plugin(tenantScopedPlugin);
subscriptionSchema.index({ organizationId: 1 }, { unique: true });
export const Subscription = mongoose.model('Subscription', subscriptionSchema, 'subscriptions');
export type SubscriptionDoc = HydratedDocument<InferSchemaType<typeof subscriptionSchema>>;

const auditSchema = new Schema(
  {
    ...tenantRef,
    actorType: { type: String, enum: ['user', 'platform', 'system'], required: true },
    actorId: Schema.Types.ObjectId,
    actorName: String,
    action: { type: String, required: true },
    entity: String,
    entityId: String,
    branchId: Schema.Types.ObjectId,
    summary: String,
    changes: Schema.Types.Mixed,
    ip: String,
    requestId: String,
    at: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);
auditSchema.plugin(tenantScopedPlugin);
auditSchema.index({ organizationId: 1, at: -1 });
auditSchema.index({ organizationId: 1, action: 1, at: -1 });
// Append-only: block updates and deletes at the model layer.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne'] as const) {
  auditSchema.pre(op, function () {
    throw new Error('Audit log is append-only');
  });
}
export const AuditLog = mongoose.model('AuditLog', auditSchema, 'auditLogs');

const sequenceSchema = new Schema({ ...tenantRef, key: { type: String, required: true }, value: { type: Number, default: 0 } }, { versionKey: false });
sequenceSchema.plugin(tenantScopedPlugin);
sequenceSchema.index({ organizationId: 1, key: 1 }, { unique: true });
export const Sequence = mongoose.model('Sequence', sequenceSchema, 'sequences');

export const ALL_MODELS = [
  PlatformUser, Organization, ModuleDefinition, SubscriptionPlan, Session, PlatformAuditLog,
  Branch, Warehouse, Role, User, ModuleEntitlement, Subscription, AuditLog, Sequence,
];
