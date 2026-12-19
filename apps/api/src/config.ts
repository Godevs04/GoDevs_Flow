import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27027/godevsflow?replicaSet=rs0'),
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
  // ---- SaaS billing (platform work package) ----
  /** Minutes between in-process subscription renewal runs; 0 turns the timer off (always off in tests). */
  SAAS_RENEWAL_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
  /** Razorpay keys for tenant self-checkout. Until both are set the Razorpay adapter refuses clearly. */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
});

// Empty values in .env (e.g. `JWT_SECRET=`) mean "not set".
const parsed = envSchema.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')));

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
  jwtSecret: secret('JWT_SECRET', parsed.JWT_SECRET),
  platformJwtSecret: secret('PLATFORM_JWT_SECRET', parsed.PLATFORM_JWT_SECRET),
  corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
};
export type Config = typeof config;
