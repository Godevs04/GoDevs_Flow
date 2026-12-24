import { z } from 'zod';

/**
 * Business dates ("today", a day's sales, month-to-date, attendance days, due dates) are worked out in one
 * business time zone, not the server's. Cloud servers and CI runners run on UTC, where a sale at 1 am IST
 * would otherwise land on the previous day. Set before anything reads the clock; Node applies a TZ change
 * immediately. Override with BUSINESS_TIMEZONE (an IANA name).
 */
process.env.TZ = process.env.BUSINESS_TIMEZONE || 'Asia/Kolkata';

/** An address written exactly as a browser sends it. Anything else would silently never match. */
const isOrigin = (s: string) => { try { return /^https?:$/.test(new URL(s).protocol) && new URL(s).origin === s && !s.includes('*'); } catch { return false; } };

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  /** The app's connection (restricted role, row-level security applies). Migrations use DATABASE_MIGRATE_URL. */
  DATABASE_URL: z.string().default('postgresql://gdf_app@localhost:5432/godevsflow'),
  JWT_SECRET: z.string().min(32).optional(),
  PLATFORM_JWT_SECRET: z.string().min(32).optional(),
  /** Encrypts staff authenticator keys. Losing or changing it means every staff member sets up two-step sign-in again. */
  MFA_ENCRYPTION_KEY: z.string().min(32).optional(),
  /** The websites that may call the API with a person's sign-in, separated by commas: scheme and host only, never `*`. */
  CORS_ORIGINS: z.string().default('http://localhost:5173').transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)).refine((l) => l.length > 0 && l.every(isOrigin), 'List full addresses such as https://godevsflow.com, without a path, a final slash or *'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(14),
  DEPLOYMENT_MODE: z.enum(['shared', 'dedicated']).default('shared'),
  LOG_LEVEL: z.string().default('info'),
  TRUST_PROXY: z.coerce.number().int().default(0),
  /** Credential attempts per IP per 15 minutes. Raise only for local E2E runs. */
  AUTH_RATE_LIMIT: z.coerce.number().int().min(1).default(30),
  /** Requests per minute per client IP across the API (raise for many tills behind one office NAT). */
  API_RATE_LIMIT: z.coerce.number().int().min(60).default(600),
  /** Requests per minute for each key of the public API. */
  PUBLIC_API_RATE_LIMIT: z.coerce.number().int().min(1).default(120),

  // ---- background jobs, delivery adapters, storage (jobs & multi-instance package) ----
  /** Redis for BullMQ queues and shared rate limits. Unset = jobs run in-process (single instance). */
  REDIS_URL: z.string().url().optional(),
  /** Set to 0 on API-only replicas that should enqueue but not process jobs or schedules. */
  JOBS_WORKER: z.enum(['0', '1']).default('1'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  /** 1 = implicit TLS (port 465); otherwise STARTTLS is used when the server offers it. */
  SMTP_SECURE: z.enum(['0', '1']).default('0'),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_TEMPLATE: z.string().default('gdf_notification'),
  WHATSAPP_TEMPLATE_LANG: z.string().default('en'),
  WHATSAPP_API_BASE: z.string().url().default('https://graph.facebook.com/v21.0'),
  /** Public web address used in links inside emails and WhatsApp messages. */
  APP_PUBLIC_URL: z.string().url().optional(),
  DOCUMENT_STORAGE: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** 1 for MinIO and most S3-compatible stores that need path-style URLs. */
  S3_FORCE_PATH_STYLE: z.enum(['0', '1']).default('0'),
  /** Pictures of supplier bills: how many on one goods receipt, how large each, and how much room for each organisation without the Documents module. */
  RECEIPT_PHOTOS_PER_RECEIPT: z.coerce.number().int().min(1).max(50).default(6),
  RECEIPT_PHOTO_MAX_MB: z.coerce.number().int().min(1).max(10).default(5),
  RECEIPT_PHOTOS_TOTAL_MB: z.coerce.number().int().min(1).default(2048),

  // ---- SaaS billing (platform work package) ----
  /** Minutes between in-process subscription renewal runs; 0 turns the timer off (always off in tests). */
  SAAS_RENEWAL_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
  /** Razorpay, for subscription payments. Until all three are set, paying is refused clearly (see payment-adapters.ts). */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /** 1 lets a production build work with a test key. For a staging server only: plans would start without real money. */
  RAZORPAY_ALLOW_TEST_KEY: z.enum(['0', '1']).default('0'),
  /** Changed only by automatic tests, which use a stand-in for Razorpay. */
  RAZORPAY_API_BASE: z.url().default('https://api.razorpay.com'),

  /** Swagger UI at /api/docs. On by default outside production; in production only when set to true. */
  API_DOCS: z.enum(['true', 'false']).optional(),
});

// Empty values in .env (e.g. `JWT_SECRET=`) mean "not set".
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = envSchema.parse(rawEnv);

function secret(name: string, value: string | undefined): string {
  if (value) return value;
  if (parsed.NODE_ENV === 'production') throw new Error(`${name} must be set in production`);
  // Deterministic dev/test-only secrets; production refuses to start without real ones.
  return `dev-only-${name}-not-for-production-use-000000`;
}

export const config = {
  ...parsed,
  isProd: parsed.NODE_ENV === 'production',
  isTest: parsed.NODE_ENV === 'test',
  apiDocs: parsed.API_DOCS ? parsed.API_DOCS === 'true' : parsed.NODE_ENV !== 'production',
  jwtSecret: secret('JWT_SECRET', parsed.JWT_SECRET),
  platformJwtSecret: secret('PLATFORM_JWT_SECRET', parsed.PLATFORM_JWT_SECRET),
  mfaEncryptionKey: secret('MFA_ENCRYPTION_KEY', parsed.MFA_ENCRYPTION_KEY),
  receiptPhotos: { perReceipt: parsed.RECEIPT_PHOTOS_PER_RECEIPT, maxBytes: parsed.RECEIPT_PHOTO_MAX_MB * 1024 * 1024, totalBytes: parsed.RECEIPT_PHOTOS_TOTAL_MB * 1024 * 1024 },
  corsOrigins: parsed.CORS_ORIGINS,
};
export type Config = typeof config;
