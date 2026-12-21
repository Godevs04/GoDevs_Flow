import { z } from 'zod';

/**
 * Business dates ("today", a day's sales, month-to-date, attendance days, due dates) are worked out in one
 * business time zone, not the server's. Cloud servers and CI runners run on UTC, where a sale at 1 am IST
 * would otherwise land on the previous day. Set before anything reads the clock; Node applies a TZ change
 * immediately. Override with BUSINESS_TIMEZONE (an IANA name).
 */
process.env.TZ = process.env.BUSINESS_TIMEZONE || 'Asia/Kolkata';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27027/godevsflow?replicaSet=rs0'),
  /** Database name, when the connection string does not name one (common with Atlas `mongodb+srv://` strings). */
  MONGO_DB_NAME: z.string().regex(/^[A-Za-z0-9_-]{1,63}$/, 'MONGO_DB_NAME may use letters, digits, _ and - only').optional(),
  JWT_SECRET: z.string().min(32).optional(),
  PLATFORM_JWT_SECRET: z.string().min(32).optional(),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(14),
  DEPLOYMENT_MODE: z.enum(['shared', 'dedicated']).default('shared'),
  LOG_LEVEL: z.string().default('info'),
  TRUST_PROXY: z.coerce.number().int().default(0),
  /** Credential attempts per IP per 15 minutes. Raise only for local E2E runs. */
  AUTH_RATE_LIMIT: z.coerce.number().int().min(1).default(30),
  /** Requests per minute per client IP across the API (raise for many tills behind one office NAT). */
  API_RATE_LIMIT: z.coerce.number().int().min(60).default(600),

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

  // ---- SaaS billing (platform work package) ----
  /** Minutes between in-process subscription renewal runs; 0 turns the timer off (always off in tests). */
  SAAS_RENEWAL_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
  /** Razorpay keys for tenant self-checkout. Until both are set the Razorpay adapter refuses clearly. */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),

  /** Swagger UI at /api/docs. On by default outside production; in production only when set to true. */
  API_DOCS: z.enum(['true', 'false']).optional(),
});

// Empty values in .env (e.g. `JWT_SECRET=`) mean "not set".
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
// MONGO_URL is accepted as another name for MONGODB_URI.
if (!rawEnv.MONGODB_URI && rawEnv.MONGO_URL) rawEnv.MONGODB_URI = rawEnv.MONGO_URL;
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
  corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
};
export type Config = typeof config;
