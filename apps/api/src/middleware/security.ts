import type { NextFunction, Request, Response } from 'express';
import { rateLimit, type Store } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { config } from '../config';
import { AppError } from '../lib/errors';
import { redis } from '../lib/redis';

/**
 * CSRF defence for cookie-authenticated endpoints (refresh/logout). Cookies are SameSite=Strict;
 * additionally require a custom header, which a cross-site form or image cannot send and which
 * forces a CORS preflight for cross-origin scripts.
 */
export function requireClientHeader(req: Request, _res: Response, next: NextFunction) {
  if (req.get('x-gdf-client') !== 'web' && !isMobileClient(req)) throw new AppError('FORBIDDEN', 'Missing client header');
  next();
}

/**
 * The native app keeps its refresh token in the phone's secure storage, so it is sent and received in the
 * JSON body. For these requests the refresh cookie is never read or set: a script in a browser cannot use
 * this header to turn the httpOnly cookie into a readable token.
 */
export const isMobileClient = (req: Request) => req.get('x-gdf-client') === 'mobile';

export const limiterHandler = () => {
  throw new AppError('RATE_LIMITED', 'Too many requests. Slow down and try again shortly.');
};

/**
 * Counter store: Redis when REDIS_URL is set, so every API instance shares one count per client;
 * in-memory otherwise (single instance). If Redis is unreachable the request is allowed rather
 * than failing the whole API (`passOnStoreError`).
 */
export function limiterStore(prefix: string): Store | undefined {
  const r = redis();
  if (!r) return undefined;
  return new RedisStore({ prefix: `gdf:rl:${prefix}:`, sendCommand: (command: string, ...args: string[]) => r.call(command, ...args) as Promise<RedisReply> });
}

/** Strict limiter for credential endpoints. */
export const authLimiter = rateLimit({
  store: limiterStore('auth'),
  passOnStoreError: true,
  windowMs: 15 * 60_000,
  limit: config.isTest ? 10_000 : config.AUTH_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limiterHandler,
});

export const registerLimiter = rateLimit({
  store: limiterStore('register'),
  passOnStoreError: true,
  windowMs: 60 * 60_000,
  limit: config.isTest ? 10_000 : config.REGISTER_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  // A form that was filled in wrongly has registered nobody.
  skipFailedRequests: true,
  handler: limiterHandler,
});

export const apiLimiter = rateLimit({
  store: limiterStore('api'),
  passOnStoreError: true,
  windowMs: 60_000,
  limit: config.isTest ? 100_000 : config.API_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limiterHandler,
});
