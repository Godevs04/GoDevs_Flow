import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { config } from '../../config';
import { db, inTransaction } from '../../db/client';
import { Prisma } from '../../generated/prisma/client';
import { audit } from '../../lib/audit';
import { hashPassword, revokeAllForSubject } from '../../lib/auth-tokens';
import { AppError } from '../../lib/errors';
import { requireTenant, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { passwordChangedMail, resetPasswordMail, verifyEmailMail, welcomeMail } from '../platform/mail-templates';
import { mailConfigured, sendSystemMail } from '../platform/system-mail';

/**
 * Links sent to a person's own address: to confirm it, or to choose a new password. A link works once and for a limited
 * time, only for the address it was sent to, and only its hash is stored. It is carried after the # of the page's
 * address, which browsers send to no server, so it does not end up in access logs.
 */
type Kind = 'verify_email' | 'reset_password';
const LIFE_MS: Record<Kind, number> = { verify_email: 3 * 86_400_000, reset_password: 60 * 60_000 };
const PAGE: Record<Kind, string> = { verify_email: '/verify-email', reset_password: '/reset-password' };
/** Mails of one kind to one person in an hour, so nobody can fill another person's mailbox. */
const PER_HOUR = 3;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** A link needs a mail account to send from and the address of the website to lead to. */
export const linksReady = () => mailConfigured() && Boolean(config.APP_PUBLIC_URL);

interface Person { id: string; email: string; name: string }

/** Creates a link for a person of the current tenant. Null when this hour's mails are used up. */
async function newLink(kind: Kind, user: Person): Promise<string | null> {
  return inTransaction(async (tx) => {
    // Counted under a lock on the person, so requests that arrive together cannot all pass the limit.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${user.id}::uuid FOR UPDATE`);
    const recent = await tx.accountToken.count({ where: { userId: user.id, kind, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
    if (recent >= PER_HOUR) return null;
    const token = randomBytes(32).toString('base64url');
    await tx.accountToken.create({ data: { userId: user.id, kind, tokenHash: hashOf(token), email: user.email, expiresAt: new Date(Date.now() + LIFE_MS[kind]) } });
    return `${PAGE[kind]}#token=${token}`;
  });
}

/** Sends the link that confirms an address. Runs as the tenant. */
export async function sendVerification(user: Person): Promise<'sent' | 'too_many' | 'unavailable'> {
  if (!linksReady()) return 'unavailable';
  const link = await newLink('verify_email', user);
  if (!link) return 'too_many';
  sendSystemMail(user.email, { ...verifyEmailMail(link), userId: user.id });
  return 'sent';
}

/**
 * Sends a link for a new password to every active account with this address: one person can belong to several businesses,
 * each with its own password. Tells the caller nothing, because the answer must not show whether an address is known.
 */
export async function requestPasswordReset(email: string) {
  const accounts = await withoutTenant('password reset: find accounts by email across organisations', () =>
    db().user.findMany({
      where: { email, status: 'active', organization: { status: 'active' } },
      select: { id: true, email: true, name: true, emailVerifiedAt: true, organizationId: true, organization: { select: { name: true } } },
      // Confirmed ones first: registrations a stranger made with this address must not push out the real account.
      orderBy: [{ emailVerifiedAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }], take: 10,
    }));
  for (const u of accounts) {
    await runWithTenant({ organizationId: u.organizationId }, async () => {
      const link = await newLink('reset_password', u);
      if (!link) return;
      // Anybody can register a business under somebody else's address. Its name could carry a message to that person.
      const known = Boolean(u.emailVerifiedAt);
      sendSystemMail(u.email, { ...resetPasswordMail(link, known ? oneLine(u.organization.name) : null), unconfirmed: !known, userId: u.id });
    });
  }
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);
const dead = () => new AppError('INVALID_STATE', 'This link has expired or was already used. Ask for a new one.');

/** The link's row, whether or not it can still be used. */
async function linkOf(kind: Kind, token: string) {
  const row = await withoutTenant('account link: the token names the account', () => db().accountToken.findUnique({ where: { tokenHash: hashOf(token) }, include: { user: true } }));
  if (!row || row.kind !== kind || row.email !== row.user.email || row.user.status !== 'active') throw dead();
  return row;
}

export async function verifyEmail(req: Request, token: string) {
  const row = await linkOf('verify_email', token);
  await runWithTenant({ organizationId: row.organizationId }, () => inTransaction(async (tx) => {
    // Mail scanners and double clicks open a link more than once, also at the same moment: the person should still see
    // that it worked.
    const r = await tx.accountToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (r.count !== 1) {
      const link = await tx.accountToken.findUnique({ where: { id: row.id }, select: { usedAt: true, user: { select: { emailVerifiedAt: true } } } });
      if (link?.usedAt && link.user.emailVerifiedAt) return;
      throw dead();
    }
    await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
    await audit(req, { action: 'auth.email_verified', entity: 'user', entityId: row.userId, summary: 'Email address confirmed' });
    // Only now is it known that the address is theirs, so the welcome does not go to strangers.
    const org = await tx.organization.findUnique({ where: { id: row.organizationId }, select: { ownerUserId: true, subscription: { select: { status: true, trialEndsAt: true, plan: { select: { name: true } } } } } });
    if (row.user.emailVerifiedAt || org?.ownerUserId !== row.userId) return;
    const sub = org.subscription;
    sendSystemMail(row.email, { ...welcomeMail(row.userId, sub?.status === 'trialing' && sub.trialEndsAt && sub.trialEndsAt > new Date() ? { plan: sub.plan.name, ends: sub.trialEndsAt } : null), userId: row.userId });
  }));
}

export async function resetPassword(req: Request, token: string, password: string) {
  const row = await linkOf('reset_password', token);
  if (row.usedAt || row.expiresAt <= new Date()) throw dead();
  const passwordHash = await hashPassword(password);
  await runWithTenant({ organizationId: row.organizationId }, () => inTransaction(async (tx) => {
    // Of two requests with one link, one gets through.
    const r = await tx.accountToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (r.count !== 1) throw dead();
    // Other links for a new password die with this one. The link reached the person, which also confirms the address.
    await tx.accountToken.updateMany({ where: { userId: row.userId, kind: 'reset_password', usedAt: null }, data: { usedAt: new Date() } });
    await tx.user.update({ where: { id: row.userId }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null, emailVerifiedAt: row.user.emailVerifiedAt ?? new Date() } });
    // Whoever was signed in with the old password is signed out, on every device.
    await revokeAllForSubject(row.userId, 'password_reset');
    await audit(req, { action: 'auth.password_reset', entity: 'user', entityId: row.userId, summary: 'New password chosen through a link sent by email' });
    sendSystemMail(row.email, { ...passwordChangedMail(), userId: row.userId });
  }));
  return { email: row.email };
}
