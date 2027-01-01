import { featureDef, featureProblems, isFeature } from '../entitlements';
import { z } from 'zod';
import { GST_SCHEMES } from '../billing/gst';
import { tradeSetupSchema } from '../industry/config';
import { INDUSTRIES } from '../modules/catalog';
import { isValidGrant } from '../permissions/catalog';

/** GSTIN: 2-digit state, 10-char PAN, entity code, 'Z', checksum. Format check only. */
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal('').transform(() => undefined));

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ error: 'Enter a valid email address' })).pipe(z.string().max(254));
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Include at least one letter and one number');
export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(GSTIN_RE, 'GSTIN format is invalid')
  .optional()
  .or(z.literal('').transform(() => undefined));
export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,15}$/, 'Use 1–16 letters, digits or dashes');
/** Record ids are UUIDs (v7). */
export const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const idSchema = z.string().regex(ID_PATTERN, 'Invalid id').transform((v) => v.toLowerCase());
/** @deprecated MongoDB-era name; same as idSchema. */
export const objectIdSchema = idSchema;

export const addressSchema = z.object({
  line1: optionalText(200),
  line2: optionalText(200),
  city: optionalText(100),
  state: optionalText(100),
  postalCode: optionalText(12),
  country: z.string().trim().length(2).default('IN'),
});
export type Address = z.infer<typeof addressSchema>;

export const registerSchema = z.object({
  /** Plan to start the trial on (from the public homepage); the default plan when absent. */
  planCode: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, 'Unknown plan').optional(),
  organization: z.object({
    name: z.string().trim().min(2, 'Enter your business name').max(120, 'Use at most 120 characters'),
    industry: z.enum(INDUSTRIES),
    gstin: gstinSchema,
    phone: optionalText(20),
    city: optionalText(100),
    state: optionalText(100),
  }),
  owner: z.object({
    name: trimmed(2, 100),
    email: emailSchema,
    password: passwordSchema,
  }),
  /** Answers of a trade that asks at sign-up. Others ignore them. */
  setup: tradeSetupSchema.optional(),
  /** From TeamGoDevs, for one business to try a trade that is not open yet. */
  invitation: z.string().trim().max(500).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
  organizationSlug: z.string().trim().max(80).optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const organizationUpdateSchema = z.object({
  name: trimmed(2, 120).optional(),
  legalName: optionalText(200),
  gstin: gstinSchema,
  gstScheme: z.enum(GST_SCHEMES).optional(),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'PAN format is invalid').optional().or(z.literal('').transform(() => undefined)),
  phone: optionalText(20),
  email: z.union([emailSchema, z.literal('').transform(() => undefined)]).optional(),
  timezone: z.string().trim().max(64).optional(),
  address: addressSchema.partial().optional(),
});
export type OrganizationUpdateInput = z.infer<typeof organizationUpdateSchema>;

export const branchSchema = z.object({
  name: trimmed(2, 120),
  code: codeSchema,
  gstin: gstinSchema,
  phone: optionalText(20),
  address: addressSchema.partial().optional(),
});
export type BranchInput = z.infer<typeof branchSchema>;

export const WAREHOUSE_TYPES = ['store', 'warehouse', 'kitchen', 'transit', 'production'] as const;
export const warehouseSchema = z.object({
  name: trimmed(2, 120),
  code: codeSchema,
  branchId: objectIdSchema,
  type: z.enum(WAREHOUSE_TYPES).default('store'),
});
export type WarehouseInput = z.infer<typeof warehouseSchema>;

export const branchAccessSchema = z.object({
  all: z.boolean(),
  branchIds: z.array(objectIdSchema).max(500).default([]),
});

export const userCreateSchema = z.object({
  name: trimmed(2, 100),
  email: emailSchema,
  phone: optionalText(20),
  password: passwordSchema,
  roleIds: z.array(objectIdSchema).min(1, 'Assign at least one role').max(20),
  branchAccess: branchAccessSchema,
});
export type UserCreateInput = z.infer<typeof userCreateSchema>;

export const userUpdateSchema = z.object({
  name: trimmed(2, 100).optional(),
  phone: optionalText(20),
  roleIds: z.array(objectIdSchema).min(1).max(20).optional(),
  branchAccess: branchAccessSchema.optional(),
  status: z.enum(['active', 'disabled']).optional(),
});
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

export const roleSchema = z.object({
  name: trimmed(2, 60),
  description: optionalText(240),
  permissions: z
    .array(z.string())
    .max(500)
    .refine((list) => list.every(isValidGrant), 'Contains an unknown permission')
    .refine((list) => !list.includes('*'), 'Only the Owner role may hold full access'),
});
export type RoleInput = z.infer<typeof roleSchema>;

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(100).optional(),
});

// ---- Platform ----------------------------------------------------------------

export const platformLoginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });

const minorAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const featureValuesSchema = z.record(z.string(), z.union([z.boolean(), z.number(), z.null()])).superRefine((v, ctx) => {
  for (const [id, message] of Object.entries(featureProblems(v))) ctx.addIssue({ code: 'custom', path: [id], message });
});

/** What one unit of an add-on brings: features switched on, or amounts added. */
export const addonGrantsSchema = z.record(z.string(), z.union([z.literal(true), z.number().int().min(1).max(1_000_000_000)])).superRefine((v, ctx) => {
  if (!Object.keys(v).length) ctx.addIssue({ code: 'custom', message: 'Choose what the add-on brings' });
  for (const [id, x] of Object.entries(v)) {
    const f = isFeature(id) ? featureDef(id) : null;
    const problem = !f ? 'There is no such feature' : f.state === 'planned' ? `${f.name} is not built yet and cannot be sold` : (f.kind === 'switch') !== (x === true) ? (f.kind === 'switch' ? 'This is on or off' : 'Enter an amount') : null;
    if (problem) ctx.addIssue({ code: 'custom', path: [id], message: problem });
  }
});

export const planSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,31}$/),
  name: trimmed(2, 60),
  description: optionalText(300),
  priceMonthlyMinor: minorAmount,
  priceAnnualMinor: minorAmount,
  setupFeeMinor: minorAmount.default(0),
  trialDays: z.number().int().min(0).max(90),
  includedModules: z.array(z.string()).max(100),
  limits: z.object({
    users: z.number().int().min(1).max(100_000),
    branches: z.number().int().min(1).max(10_000),
    warehouses: z.number().int().min(1).max(10_000),
  }),
  /** Values by feature; see entitlements. Checked against the catalogue: nothing unknown and nothing that is not built. */
  features: featureValuesSchema.default({}),
  /** False: arranged with the team, never bought alone. */
  selfService: z.boolean().default(true),
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
});
export type PlanInput = z.infer<typeof planSchema>;

export const moduleDefinitionUpdateSchema = z.object({
  lifecycle: z.enum(['draft', 'published', 'retired']).optional(),
  priceMonthlyMinor: minorAmount.optional(),
  priceAnnualMinor: minorAmount.optional(),
});

export const subscriptionAssignSchema = z.object({
  planId: objectIdSchema,
  status: z.enum(['trialing', 'active', 'past_due', 'suspended', 'cancelled']),
  interval: z.enum(['monthly', 'annual']),
  currentPeriodEnd: z.coerce.date(),
  /** Why it is set by hand, such as the number of a contract. Kept in the audit logs. */
  reason: z.string().trim().min(3, 'Say why, such as the contract number').max(200),
});
export type SubscriptionAssignInput = z.infer<typeof subscriptionAssignSchema>;
