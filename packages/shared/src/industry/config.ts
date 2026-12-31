import { z } from 'zod';
import { SIZE_SYSTEMS } from './sizes';

/**
 * Settings a business makes for its trade. Every value has a safe start, so a business that never opens the page works as before:
 * no return limit, no return at another branch. Kept as one checked object; each change is written to the audit log.
 */
export const REFUND_METHODS = ['cash', 'upi', 'card', 'bank', 'store_credit'] as const;

export const tradeConfigSchema = z.strictObject({
  sizeSystem: z.enum(SIZE_SYSTEMS).default('UK'),
  returns: z.strictObject({
    /** Days after the bill in which goods are taken back. Empty: no limit. Later needs the right to approve. */
    days: z.number().int().min(0).max(3650).nullable().default(null),
    /** Reasons to choose from. Another may still be typed. */
    reasons: z.array(z.string().trim().min(2).max(60)).max(20).default(['Different size', 'Different colour', 'Defect', 'Changed mind']),
    /** Ways money may be given back without approval. */
    methods: z.array(z.enum(REFUND_METHODS)).min(1, 'Choose at least one way to give money back').default([...REFUND_METHODS]),
    /** The person must say what state the goods are in. */
    inspect: z.boolean().default(false),
    /** Goods bought at one branch may come back at another one under the same GST registration. */
    otherBranch: z.boolean().default(false),
  }).prefault({}),
  /** From how many days before its date a batch counts as "expires soon". */
  nearExpiryDays: z.number().int().min(1).max(365).default(30),
  /** Notices about batches that expire. Off until somebody switches them on. */
  expiryNotices: z.strictObject({
    enabled: z.boolean().default(false),
    /** So many days before the date a notice goes out, once for each. */
    days: z.array(z.number().int().min(1).max(365)).max(6).default([30, 15, 7]).transform((a) => [...new Set(a)].sort((x, y) => y - x)),
    /** And once more when the last day is over and stock is left. */
    onExpiry: z.boolean().default(true),
  }).prefault({}),
  wholesale: z.strictObject({
    /** Changes to a price list wait for somebody who may approve them. */
    approvePrices: z.boolean().default(false),
  }).prefault({}),
  /** Fewest days a batch must still have when it is received. Empty: no check; 0: expired goods are refused. */
  minDaysOnReceipt: z.number().int().min(0).max(3650).nullable().default(null),
});
export type TradeConfig = z.infer<typeof tradeConfigSchema>;

const answers = {
  /** Only with dealers are the dealer functions switched on. What they include depends on the plan. */
  sells: z.enum(['retail_only', 'retail_wholesale']),
  shops: z.enum(['one', 'several']),
  /** Goods lie in the shop, or also in a store of their own. */
  stock: z.enum(['shop', 'stock_room']),
  sizeSystem: z.enum(SIZE_SYSTEMS),
  /** Alterations and stitching, with their own list of work. */
  alterations: z.enum(['yes', 'no']),
  /** So many days before its date a batch counts as "expires soon". */
  expiryDays: z.enum(['7', '15', '30', '60', '90']),
};
/**
 * What a trade may ask at sign-up. Each answer sets up something the product already has; nothing here is a plan or a price.
 * Every question has a start value, so nobody has to answer. Which trade asks what is in `setupQuestions`.
 */
export const tradeSetupSchema = z.strictObject({
  sells: answers.sells.default('retail_only'),
  shops: answers.shops.default('one'),
  stock: answers.stock.default('shop'),
  sizeSystem: answers.sizeSystem.default('UK'),
  alterations: answers.alterations.default('yes'),
  expiryDays: answers.expiryDays.default('30'),
});
export type TradeSetup = z.infer<typeof tradeSetupSchema>;
/** Answers changed later: only those that are sent. */
export const setupChangeSchema = z.strictObject(answers).partial().refine((v) => Object.values(v).some((x) => x !== undefined), 'Choose what to change');

/** What is stored may be older than the software: unknown or broken parts fall back to the safe start. */
export function readTradeConfig(stored: unknown): TradeConfig {
  const start = tradeConfigSchema.parse({});
  if (!stored || typeof stored !== 'object') return start;
  const whole = tradeConfigSchema.safeParse(stored);
  if (whole.success) return whole.data;
  const s = stored as Record<string, unknown>;
  const shape = tradeConfigSchema.shape;
  const out: Record<string, unknown> = { ...start };
  for (const k of Object.keys(shape) as (keyof typeof shape)[]) {
    const r = shape[k].safeParse(s[k]);
    if (s[k] !== undefined && r.success) out[k] = r.data;
  }
  return out as TradeConfig;
}
