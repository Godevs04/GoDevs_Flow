import type { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config';
import { AppError } from '../lib/errors';

/**
 * CSRF defence for cookie-authenticated endpoints (refresh/logout). Cookies are SameSite=Strict;
 * additionally require a custom header, which a cross-site form or image cannot send and which
 * forces a CORS preflight for cross-origin scripts.
 */
export function requireClientHeader(req: Request, _res: Response, next: NextFunction) {
  if (req.get('x-gdf-client') !== 'web') throw new AppError('FORBIDDEN', 'Missing client header');
  next();
}

const limiterHandler = () => {
  throw new AppError('RATE_LIMITED', 'Too many requests. Slow down and try again shortly.');
};

/** Strict limiter for credential endpoints. In-memory store; switch to Redis store for multi-instance. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.isTest ? 10_000 : config.AUTH_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limiterHandler,
});

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: config.isTest ? 100_000 : config.API_RATE_LIMIT,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limiterHandler,
});
