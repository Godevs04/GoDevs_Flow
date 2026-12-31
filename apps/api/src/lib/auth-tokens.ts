import { clientIp } from './audit';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { hash, verify } from '@node-rs/argon2';
import type { Request, Response } from 'express';
import { config } from '../config';
import { db } from '../db/client';
import { isUuid } from './list';
import { AppError } from './errors';

export type Audience = 'tenant' | 'platform';

export interface TenantClaims {
  sub: string;
  org: string;
  sid: string;
}
export interface PlatformClaims {
  sub: string;
  role: string;
  sid: string;
}

const ISSUER = 'godevsflow';
const secretFor = (aud: Audience) => (aud === 'tenant' ? config.jwtSecret : config.platformJwtSecret);

// Argon2id, OWASP-recommended parameters (19 MiB, t=2, p=1).
const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (pw: string) => hash(pw, ARGON);
export const verifyPassword = (hashStr: string, pw: string) => verify(hashStr, pw).catch(() => false);
/** Used to keep login timing constant when the account does not exist. */
let dummyHash: Promise<string> | undefined;
export const dummyVerify = async (pw: string) => {
  dummyHash ??= hashPassword('timing-equaliser-not-a-real-password');
  await verifyPassword(await dummyHash, pw);
  return false;
};

export function signAccessToken(aud: Audience, claims: TenantClaims | PlatformClaims): string {
  return jwt.sign(claims, secretFor(aud), {
    algorithm: 'HS256',
    audience: aud,
    issuer: ISSUER,
    expiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken<T extends TenantClaims | PlatformClaims>(aud: Audience, token: string): T {
  try {
    return jwt.verify(token, secretFor(aud), { algorithms: ['HS256'], audience: aud, issuer: ISSUER }) as T;
  } catch {
    throw new AppError('UNAUTHENTICATED', 'Your session has expired. Sign in again.');
  }
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export const REFRESH_COOKIE: Record<Audience, { name: string; path: string }> = {
  tenant: { name: 'gdf_rt', path: '/api/v1/auth' },
  platform: { name: 'gdf_prt', path: '/api/v1/platform/auth' },
};

/**
 * Says only that a new refresh cookie has arrived. The refresh cookie itself cannot be read by a page, on purpose. But a page that was
 * opened while the page before was still renewing has to know when that is done, or it would send the used cookie and end the session.
 *
 * It is a random word without any right: the server never reads it.
 */
export const RENEWED_COOKIE: Record<Audience, string> = { tenant: 'gdf_rn', platform: 'gdf_prn' };

/** The part of the address that the website and the API have in common (godevsflow.com), so the website can read the cookie above. */
export function sharedDomain(api: string, site: string): string | undefined {
  const [a, b] = [api.split('.').reverse(), site.split('.').reverse()];
  const same = a.findIndex((label, i) => label !== b[i]);
  const common = a.slice(0, same < 0 ? a.length : same);
  return common.length >= 2 && !/^\d+$/.test(common[0]!) ? common.reverse().join('.') : undefined;
}

function renewedOptions(res: Response) {
  const origin = res.req.get('origin');
  const site = origin && URL.canParse(origin) ? new URL(origin).hostname : res.req.hostname;
  return { secure: config.isProd, sameSite: 'strict', path: '/', domain: site === res.req.hostname ? undefined : sharedDomain(res.req.hostname, site) } as const;
}

export function setRefreshCookie(res: Response, aud: Audience, token: string) {
  const c = REFRESH_COOKIE[aud];
  res.cookie(c.name, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'strict',
    path: c.path,
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
  });
  res.cookie(RENEWED_COOKIE[aud], randomBytes(9).toString('base64url'), { ...renewedOptions(res), maxAge: config.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
}

export function clearRefreshCookie(res: Response, aud: Audience) {
  const c = REFRESH_COOKIE[aud];
  res.clearCookie(c.name, { path: c.path, httpOnly: true, sameSite: 'strict', secure: config.isProd });
  res.clearCookie(RENEWED_COOKIE[aud], renewedOptions(res));
}

/** Creates a new session (new token family) and returns the raw refresh token. */
export async function createSession(params: {
  subjectType: 'user' | 'platform';
  subjectId: string;
  organizationId?: string | null;
  req: Request;
  familyId?: string;
  /** Which app the session belongs to. Fixed at sign-in, so a phone session cannot turn into another kind. */
  client?: string | null;
}) {
  const raw = randomBytes(32).toString('base64url');
  const session = await db().session.create({
    data: {
      subjectType: params.subjectType,
      subjectId: params.subjectId,
      organizationId: params.organizationId ?? null,
      familyId: params.familyId ?? randomUUID(),
      refreshHash: sha256(raw),
      expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
      ip: clientIp(params.req),
      userAgent: params.req.get('user-agent')?.slice(0, 300),
      client: params.client ?? (params.req.get('x-gdf-client') === 'mobile' ? 'mobile' : 'web'),
    },
  });
  return { raw, session };
}

/**
 * Rotates a refresh token. Presenting an already-rotated token is treated as theft:
 * the whole token family is revoked.
 */
export async function rotateSession(raw: string, subjectType: 'user' | 'platform', req: Request) {
  const now = new Date();
  // Atomically claim the token so two concurrent refreshes cannot both succeed.
  const claim = await db().session.updateManyAndReturn({
    where: { refreshHash: sha256(raw), subjectType, rotatedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { rotatedAt: now },
  });
  const claimed = claim[0];
  if (!claimed) {
    const existing = await db().session.findUnique({ where: { refreshHash: sha256(raw) } });
    if (existing && existing.subjectType === subjectType && existing.rotatedAt && !existing.revokedAt) {
      await db().session.updateMany({ where: { familyId: existing.familyId, revokedAt: null }, data: { revokedAt: now, revokedReason: 'reuse_detected' } });
    }
    throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
  }
  const next = await createSession({ subjectType, subjectId: claimed.subjectId, organizationId: claimed.organizationId, familyId: claimed.familyId, req, client: claimed.client });
  return { previous: claimed, ...next };
}

export async function revokeByRawToken(raw: string | undefined) {
  if (!raw) return;
  const s = await db().session.findUnique({ where: { refreshHash: sha256(raw) } });
  if (s) await db().session.updateMany({ where: { familyId: s.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'logout' } });
}

export async function revokeAllForSubject(subjectId: string, reason: string) {
  await db().session.updateMany({ where: { subjectId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}

/** The session if it has not been ended, else null. */
export async function liveSession(sessionId: string) {
  if (!isUuid(sessionId)) return null;
  // A rotated session's family lives on through its successor; only revocation ends access.
  const s = await db().session.findUnique({ where: { id: sessionId }, select: { revokedAt: true, client: true } });
  return s && !s.revokedAt ? s : null;
}
export const isSessionLive = async (sessionId: string) => Boolean(await liveSession(sessionId));
