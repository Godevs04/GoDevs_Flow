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
  /** New businesses per IP per hour. Each sends a mail to an address nobody has confirmed. Raise only for local E2E runs. */
  REGISTER_RATE_LIMIT: z.coerce.number().int().min(1).default(10),
  /** Requests per minute per client IP across the API (raise for many tills behind one office NAT). */
  API_RATE_LIMIT: z.coerce.number().int().min(60).default(600),
  /** Requests per minute for each key of the public API. */
  PUBLIC_API_RATE_LIMIT: z.coerce.number().int().min(1).default(120),

  // ---- background jobs, delivery adapters, storage (jobs & multi-instance package) ----
  /** Redis for BullMQ queues and shared rate limits. Unset = jobs run in-process (single instance). */
  REDIS_URL: z.string().url().optional(),
  /** Set to 0 on API-only replicas that should enqueue but not process jobs or schedules. */
  JOBS_WORKER: z.enum(['0', '1']).default('1'),
  /** Email through Brevo's API. Comes before SMTP_HOST when both are set. */
  BREVO_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** The sender of every email, for Brevo too: `GoDevsFlow <hi@godevsflow.com>` or only the address. */
  SMTP_FROM: z.string().optional(),
  /** Where answers go, if not to the sender. */
  SMTP_REPLY_TO: z.email().optional(),
  /** Emails the mail service sends in 24 hours. Set: alerts of businesses stop at two thirds of it, so that sign-in and payment mails still go out. */
  MAIL_DAILY_LIMIT: z.coerce.number().int().min(1).optional(),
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
  /** Folder for `local` storage. Unset: `<repo>/.data/documents`, for development only. */
  DOCUMENT_STORAGE_DIR: z.string().optional(),
  /** Our bucket is Sevalla's (Cloudflare R2). `S3_` is the name of the language it speaks, not of Amazon's service. */
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  /** The address of the bucket. Without it nothing is stored: the client would otherwise go to Amazon by itself. */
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
  /** Without Redis: minutes without a request after which the timed jobs rest, so that the database can sleep. 0: they never rest. See lib/jobs/idle.ts. */
  JOBS_REST_AFTER_MINUTES: z.coerce.number().int().min(0).default(10),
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

const isHttps = (v: string | undefined) => Boolean(v && /^https:\/\//i.test(v));

/**
 * What a production server is missing. Each of these has a development default, or none, with which the API would start
 * and then fail quietly: nobody can sign in, everybody shares one rate limit, links and uploads break.
 */
export function productionProblems(raw: Record<string, string | undefined>): string[] {
  const out: string[] = [];
  for (const name of ['JWT_SECRET', 'PLATFORM_JWT_SECRET', 'MFA_ENCRYPTION_KEY', 'DATABASE_URL']) if (!raw[name]) out.push(`${name} must be set in production`);
  const origins = (raw.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origins.length || !origins.every(isHttps)) out.push('CORS_ORIGINS must name the website, with https, for example https://godevsflow.com');
  if (!isHttps(raw.APP_PUBLIC_URL)) out.push('APP_PUBLIC_URL must be the https address of the website; links in emails start with it');
  if (!raw.TRUST_PROXY) out.push('TRUST_PROXY must be set: the number of proxies in front of the API, 1 behind Nginx, 0 for none');
  if (raw.BREVO_API_KEY?.startsWith('xsmtpsib-')) out.push('BREVO_API_KEY holds an SMTP key. Create an API key in Brevo (SMTP & API → API keys)');
  if ((raw.BREVO_API_KEY || raw.SMTP_HOST) && !/^[^@]*[^@\s<]+@[^@\s>]+\.[^@\s>]+>?$/.test(raw.SMTP_FROM?.trim() ?? '')) out.push('SMTP_FROM must be the address emails are sent from, for example hi@godevsflow.com');
  if (raw.DOCUMENT_STORAGE === 's3') {
    if (!raw.S3_BUCKET) out.push('S3_BUCKET must be set when DOCUMENT_STORAGE=s3');
    // A missing address does not keep the server from starting: only uploads stop, and the log says why (documents/storage.ts).
    if (raw.S3_ENDPOINT) {
      if (!isHttps(raw.S3_ENDPOINT)) out.push('S3_ENDPOINT must be an https address');
      // On AWS the server's own role gives access, without keys.
      if (!/\.amazonaws\.com\/?$/.test(raw.S3_ENDPOINT) && (!raw.S3_ACCESS_KEY_ID || !raw.S3_SECRET_ACCESS_KEY)) out.push('S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together with S3_ENDPOINT');
      if (raw.S3_ENDPOINT.includes('.r2.cloudflarestorage.com') && (raw.S3_REGION || 'auto') !== 'auto') out.push('S3_REGION must be auto for this bucket');
    }
  } else if (!raw.DOCUMENT_STORAGE_DIR) out.push('DOCUMENT_STORAGE_DIR must name a folder that is kept and backed up, or set DOCUMENT_STORAGE=s3');
  return out;
}

if (parsed.NODE_ENV === 'production') {
  const problems = productionProblems(rawEnv);
  if (problems.length) throw new Error(`The API cannot start in production:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
}

function secret(name: string, value: string | undefined): string {
  if (value) return value;
  // Deterministic dev/test-only secrets; production has stopped above without real ones.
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
