/**
 * Two-step sign-in for TeamGoDevs staff. A password earns only a short-lived challenge; a session needs a code from
 * the person's authenticator (or a one-time recovery code) as well. There is no way to skip or turn it off: a lost
 * phone without recovery codes is reset by the server command, and the next sign-in sets it up again.
 *
 * Every check locks the person's row, so guesses run one after another and a code cannot be used twice at once.
 */
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../../config';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { PlatformUser } from '../../generated/prisma/client';
import { dummyVerify, revokeAllForSubject, verifyPassword } from '../../lib/auth-tokens';
import { AppError } from '../../lib/errors';
import { keyedHash, open, seal } from '../../lib/secret-box';
import { base32Encode, matchTotp, newTotpSecret, otpauthUrl } from '../../lib/totp';

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const RECOVERY_CODES = 10;
const CHALLENGE = { audience: 'platform-mfa', issuer: 'godevsflow' } as const;

type Failure = 'wrong' | 'locked';
type Checked<T> = { ok: true; user: PlatformUser; value: T } | { ok: false; why: Failure; user?: PlatformUser };

/**
 * Runs one credential check under the row lock and keeps the count of failures. `check` returns null for "wrong".
 * Failures are returned, not thrown: throwing would roll the count back.
 */
async function attempt<T>(userId: string, check: (u: PlatformUser) => Promise<T | null>): Promise<Checked<T>> {
  return inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM platform_users WHERE id = ${userId}::uuid FOR UPDATE`);
    const u = await tx.platformUser.findUnique({ where: { id: userId } });
    if (!u || u.status !== 'active') return { ok: false, why: 'wrong' } as const;
    if (u.lockedUntil && u.lockedUntil > new Date()) return { ok: false, why: 'locked', user: u } as const;
    const value = await check(u);
    if (value !== null) return { ok: true, user: u, value } as const;
    const count = (u.lockedUntil ? 0 : u.failedLoginCount) + 1;
    const locked = count >= MAX_FAILURES;
    await tx.platformUser.update({ where: { id: u.id }, data: locked ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLoginCount: count, lockedUntil: null } });
if (locked) await tx.platformAuditLog.create({ data: { actorId: u.id, actorName: u.name, action: 'platform.locked', entity: 'platformUser', entityId: u.id, summary: `Locked for ${LOCK_MINUTES} minutes after ${MAX_FAILURES} wrong attempts` } });
    return { ok: false, why: 'wrong', user: u } as const;
  });
}

function refuse(why: Failure, message: string): never {
  if (why === 'locked') throw new AppError('RATE_LIMITED', `Too many wrong attempts. Try again in ${LOCK_MINUTES} minutes.`);
  throw new AppError('UNAUTHENTICATED', message);
}

/** Ties a challenge to the password it was earned with: a password change ends it. */
const passwordMark = (u: PlatformUser) => keyedHash(u.passwordHash, u.id).slice(0, 22);

/** Step one. Never says whether the email exists. */
export async function checkPassword(email: string, password: string) {
  const known = await db().platformUser.findUnique({ where: { email }, select: { id: true, status: true } });
  if (!known || known.status !== 'active') {
    await dummyVerify(password);
    return refuse('wrong', 'Email or password is incorrect');
  }
  // A right password does not clear the count: only a finished sign-in does.
  const r = await attempt(known.id, async (u) => ((await verifyPassword(u.passwordHash, password)) ? true : null));
  if (!r.ok) return refuse(r.why, 'Email or password is incorrect');
  const challenge = jwt.sign({ sub: r.user.id, pwd: passwordMark(r.user) }, config.platformJwtSecret, { algorithm: 'HS256', expiresIn: '10m', ...CHALLENGE });
  return { mfa: r.user.mfaEnabledAt ? ('code' as const) : ('setup' as const), challenge };
}

const expired = () => new AppError('UNAUTHENTICATED', 'This sign-in has expired. Start again.', { restart: true });
async function userOf(challenge: string) {
  let claims: { sub: string; pwd: string };
  try {
    claims = jwt.verify(challenge, config.platformJwtSecret, { algorithms: ['HS256'], ...CHALLENGE }) as typeof claims;
  } catch {
    throw expired();
  }
  const u = await db().platformUser.findUnique({ where: { id: claims.sub } });
  if (!u || u.status !== 'active' || passwordMark(u) !== claims.pwd) throw expired();
  return u;
}

/** A new authenticator key. Only while none is set up: a stolen password must not replace the real one. */
export async function beginSetup(challenge: string) {
  const u = await userOf(challenge);
  const secret = newTotpSecret();
  const r = await db().platformUser.updateMany({ where: { id: u.id, mfaEnabledAt: null }, data: { mfaSecret: seal(secret, u.id), mfaLastStep: 0 } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'Two-step sign-in is already set up for this account');
  return { secret, otpauthUrl: otpauthUrl(secret, u.email) };
}

const newRecoveryCodes = () => Array.from({ length: RECOVERY_CODES }, () => base32Encode(randomBytes(7)).slice(0, 10)).map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
const recoveryHash = (code: string, userId: string) => keyedHash(code.toUpperCase().replace(/[^A-Z2-7]/g, ''), userId);
const signedIn = { failedLoginCount: 0, lockedUntil: null };

export async function finishSetup(challenge: string, code: string) {
  const { id } = await userOf(challenge);
  const codes = newRecoveryCodes();
  const r = await attempt(id, async (u) => {
    if (u.mfaEnabledAt || !u.mfaSecret) throw new AppError('INVALID_STATE', 'Start the set-up again');
    const step = matchTotp(open(u.mfaSecret, u.id), code, u.mfaLastStep);
    if (step === null) return null;
    await db().platformUser.update({ where: { id: u.id }, data: { mfaEnabledAt: new Date(), mfaLastStep: step, mfaRecoveryHashes: codes.map((c) => recoveryHash(c, u.id)), lastLoginAt: new Date(), ...signedIn } });
    // Whoever was signed in with the password alone is signed out.
    await revokeAllForSubject(u.id, 'mfa_enabled');
    return codes;
  });
  if (!r.ok) return refuse(r.why, 'That code is not right. Check the time on your phone and use the newest code.');
  return { user: r.user, recoveryCodes: r.value };
}

/** Step two: an authenticator code, or a recovery code that is used up by it. */
export async function checkCode(challenge: string, code: string) {
  const { id } = await userOf(challenge);
  const r = await attempt(id, async (u) => {
    if (!u.mfaEnabledAt || !u.mfaSecret) throw new AppError('INVALID_STATE', 'Set up two-step sign-in first');
    const step = matchTotp(open(u.mfaSecret, u.id), code.replace(/\s/g, ''), u.mfaLastStep);
    const hash = recoveryHash(code, u.id);
    const recovery = step === null && u.mfaRecoveryHashes.includes(hash);
    if (step === null && !recovery) return null;
    const left = recovery ? u.mfaRecoveryHashes.filter((h) => h !== hash) : u.mfaRecoveryHashes;
    await db().platformUser.update({ where: { id: u.id }, data: { ...(step === null ? { mfaRecoveryHashes: left } : { mfaLastStep: step }), lastLoginAt: new Date(), ...signedIn } });
    return { usedRecoveryCode: recovery, recoveryCodesLeft: left.length };
  });
  if (!r.ok) return refuse(r.why, 'That code is not right, or it was already used');
  return { user: r.user, ...r.value };
}

/** Replaces the recovery codes. Needs a fresh authenticator code, so an unattended screen is not enough. */
export async function renewRecoveryCodes(userId: string, code: string) {
  const codes = newRecoveryCodes();
  const r = await attempt(userId, async (u) => {
    const step = u.mfaSecret ? matchTotp(open(u.mfaSecret, u.id), code, u.mfaLastStep) : null;
    if (step === null) return null;
    await db().platformUser.update({ where: { id: u.id }, data: { mfaLastStep: step, mfaRecoveryHashes: codes.map((c) => recoveryHash(c, u.id)), ...signedIn } });
    return codes;
  });
  // Not "unauthenticated": the person is signed in, and must not be signed out by a mistyped code.
  if (!r.ok && r.why === 'wrong') throw new AppError('VALIDATION_FAILED', 'That code is not right, or it was already used', { fields: { code: 'Wrong or used' } });
  if (!r.ok) return refuse(r.why, '');
  return r.value;
}

/** For the server command only: someone lost their phone and their recovery codes. */
export async function resetStaffMfa(email: string) {
  return inTransaction(async (tx) => {
    const u = await tx.platformUser.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!u) throw new Error(`There is no platform account for ${email}`);
    await tx.platformUser.update({ where: { id: u.id }, data: { mfaSecret: null, mfaEnabledAt: null, mfaLastStep: 0, mfaRecoveryHashes: [], ...signedIn } });
    await revokeAllForSubject(u.id, 'mfa_reset');
    await tx.platformAuditLog.create({ data: { actorName: 'Server command', action: 'platform.mfa_reset', entity: 'platformUser', entityId: u.id, summary: `Two-step sign-in reset for ${u.name}; signed out everywhere` } });
    return { name: u.name };
  });
}
