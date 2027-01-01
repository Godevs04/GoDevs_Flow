import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { emailSchema, loginSchema, ordersInPlan, passwordSchema, registerSchema } from '@godevsflow/shared';
import {
  clearRefreshCookie, createSession, dummyVerify, REFRESH_COOKIE, revokeByRawToken, rotateSession,
  setRefreshCookie, signAccessToken, verifyPassword,
} from '../../lib/auth-tokens';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { mayCharge, mayClaim, registration } from '../../lib/gst';
import { gstRulesForClients } from '../../lib/gst-rules';
import { isDuplicateKey, parse } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { authenticate, loadTenantAuth, type TenantAuth } from '../../middleware/auth';
import { isMobileClient, requireClientHeader } from '../../middleware/security';
import { db } from '../../db/client';
import { accountLockedMail } from '../platform/mail-templates';
import { sendSystemMail } from '../platform/system-mail';
import { UNCONFIRMED } from '../customization/notify.service';
import { linksReady, requestPasswordReset, resetPassword, sendVerification, verifyEmail } from './account-links.service';
import { navigationFor } from './navigation';
import { acceptInvitation, registerOrganization } from './onboarding.service';
import { applyNavigation, type NavigationConfig } from '@godevsflow/shared/customization';
import { getConfig } from '../customization/config.service';

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

/** Hands the refresh token to the client: a cookie for browsers, the response body for the native app. */
function deliverRefresh(req: Request, res: Response, raw: string): { refreshToken?: string } {
  res.setHeader('cache-control', 'no-store');
  if (isMobileClient(req)) return { refreshToken: raw };
  setRefreshCookie(res, 'tenant', raw);
  return {};
}

const mobileRefreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

/** The refresh token the client presented. Native app: body only; browser: cookie only. */
function presentedRefresh(req: Request): string | undefined {
  if (!isMobileClient(req)) return req.cookies?.[REFRESH_COOKIE.tenant.name] as string | undefined;
  const r = mobileRefreshSchema.safeParse(req.body);
  return r.success ? r.data.refreshToken : undefined;
}

async function issueTokens(req: Request, res: Response, userId: string, orgId: string) {
  const { raw, session } = await createSession({ subjectType: 'user', subjectId: userId, organizationId: orgId, req });
  return { accessToken: signAccessToken('tenant', { sub: userId, org: orgId, sid: session.id }), ...deliverRefresh(req, res, raw) };
}

export async function sessionPayload(auth: TenantAuth) {
  const [me, org, sub, branches, settings] = await Promise.all([
    db().user.findUnique({ where: { id: auth.userId }, select: { emailVerifiedAt: true } }),
    db().organization.findUnique({ where: { id: auth.organizationId } }),
    db().subscription.findFirst(),
    db().branch.findMany({
      where: { archivedAt: null, ...(auth.branchAccess.all ? {} : { id: { in: [...auth.branchAccess.branchIds] } }) },
      select: { id: true, name: true, code: true, isDefault: true, gstin: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    }),
    db().businessSettings.findFirst({ select: { requirePurchaseOrder: true } }),
  ]);
  const unconfirmed = !me?.emailVerifiedAt && linksReady();
  return {
    user: { id: auth.userId, name: auth.userName, email: auth.email },
    /**
     * Asked of those who run the business, because we write to them about it, and of staff once an alert was held back for
     * want of it. Other staff may sign in with an address that gets no mail.
     */
    confirmEmail: unconfirmed && (auth.grants.includes('*') || Boolean(await db().notificationDelivery.findFirst({ where: { channel: 'email', detail: UNCONFIRMED, notification: { userId: auth.userId } }, select: { id: true } }))),
    organization: { id: org!.id, name: org!.name, slug: org!.slug, industry: org!.industry, currency: org!.currency, status: org!.status, gstScheme: org!.gstScheme },
    subscription: sub ? { planCode: sub.planCode, status: sub.status, trialEndsAt: sub.trialEndsAt, currentPeriodEnd: sub.currentPeriodEnd, standing: auth.standing } : null,
    grants: auth.grants,
    activeModules: auth.activeModules,
    branchAccess: auth.branchAccess,
    heldBack: auth.heldBack,
    entitlements: auth.entitlements,
    /** Goods come in against an order only. The server refuses anything else; the screens use this to say so first. */
    requirePurchaseOrder: Boolean(settings?.requirePurchaseOrder) && ordersInPlan(auth.heldBack),
    /** What the law says today, and what is approved for later. */
    gstRules: gstRulesForClients(),
    /** What is shown where the person sells and buys: whether bills carry GST, and whether GST paid is kept apart. The server decides what is billed and booked. */
    branches: branches.map(({ gstin, ...b }) => { const r = registration({ gstin }, org); return { ...b, chargesGst: mayCharge(r), gstCredit: mayClaim(r) }; }),
    // Org navigation customisation only hides/reorders what the user may already open.
    navigation: applyNavigation(navigationFor(auth, org!.industry).filter((n) => n.path !== '/app/gst-credit' || branches.some((b) => registration(b, org).gstin)), (await getConfig<NavigationConfig>('navigation', 'default'))?.data),
  };
}

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  const input = parse(registerSchema, req.body);
  // One owner email may own several organisations, but we keep registration explicit.
  let result;
  try {
    result = await registerOrganization(input, { planCode: input.planCode, invited: input.invitation ? await acceptInvitation(input.invitation, input.owner.email) : undefined });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'Could not create the organisation. Try again.');
    throw e;
  }
  const { organization, owner } = result;
  await runWithTenant({ organizationId: organization.id }, async () => {
    req.auth = await loadTenantAuth(owner.id, organization.id);
    await audit(req, { action: 'organization.registered', entity: 'organization', entityId: organization.id, summary: `${organization.name} registered` });
    // The business exists by now: a message that cannot be sent must not look like a failed registration.
    await sendVerification(owner).catch((err: unknown) => req.log.error({ err }, 'verification mail not queued'));
    const tokens = await issueTokens(req, res, owner.id, organization.id);
    res.status(201).json({ ...tokens, session: await sessionPayload(req.auth) });
  });
});

authRouter.post('/login', async (req, res) => {
  const input = parse(loginSchema, req.body);
  const candidates = await withoutTenant('login: resolve account by email across organisations', async () => {
    const users = await db().user.findMany({ where: { email: input.email } });
    if (!input.organizationSlug) return users;
    const org = await db().organization.findUnique({ where: { slug: input.organizationSlug }, select: { id: true } });
    return users.filter((u) => org && u.organizationId === org.id);
  });

  const invalid = new AppError('UNAUTHENTICATED', 'Email or password is incorrect');
  if (!candidates.length) {
    await dummyVerify(input.password);
    throw invalid;
  }

  const matches: typeof candidates = [];
  const wrong: typeof candidates = [];
  for (const u of candidates) {
    if (u.lockedUntil && u.lockedUntil > new Date()) continue;
    (await verifyPassword(u.passwordHash, input.password) ? matches : wrong).push(u);
  }
  // Somebody with two businesses and two passwords has made no mistake when one of them fits.
  for (const u of matches.length ? [] : wrong) {
    await runWithTenant({ organizationId: u.organizationId }, async () => {
      const failed = (u.failedLoginCount ?? 0) + 1;
      await db().user.update({
        where: { id: u.id },
        data: { failedLoginCount: failed >= MAX_FAILED ? 0 : failed, ...(failed >= MAX_FAILED ? { lockedUntil: new Date(Date.now() + LOCK_MS) } : {}) },
      });
      await audit(req, { action: 'auth.login_failed', entity: 'user', entityId: u.id, summary: failed >= MAX_FAILED ? 'Account locked for 15 minutes' : 'Wrong password' });
      // Once a day at most, and only to a confirmed address: guessing must not become a way to fill a mailbox.
      if (failed >= MAX_FAILED && u.emailVerifiedAt) sendSystemMail(u.email, { ...accountLockedMail(u.id), userId: u.id });
    });
  }
  if (!matches.length) {
    if (candidates.every((u) => u.lockedUntil && u.lockedUntil > new Date())) {
      throw new AppError('RATE_LIMITED', 'Too many failed attempts. Try again in 15 minutes.');
    }
    throw invalid;
  }
  if (matches.length > 1) {
    // Password already verified, so listing the user's own organisations is safe.
    const orgs = await withoutTenant('login: list the organisations the verified user belongs to', () =>
      db().organization.findMany({ where: { id: { in: matches.map((m) => m.organizationId) } }, select: { name: true, slug: true } }),
    );
    throw new AppError('CONFLICT', 'Choose an organisation', { organizations: orgs.map((o) => ({ name: o.name, slug: o.slug })) });
  }

  const user = matches[0]!;
  await runWithTenant({ organizationId: user.organizationId }, async () => {
    req.auth = await loadTenantAuth(user.id, user.organizationId);
    await db().user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
    await audit(req, { action: 'auth.login', entity: 'user', entityId: user.id, summary: 'signed in' });
    const tokens = await issueTokens(req, res, user.id, user.organizationId);
    res.json({ ...tokens, session: await sessionPayload(req.auth) });
  });
});

authRouter.post('/refresh', requireClientHeader, async (req, res) => {
  const raw = presentedRefresh(req);
  if (!raw) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  let rotated;
  try {
    rotated = await rotateSession(raw, 'user', req);
  } catch (e) {
    if (!isMobileClient(req)) clearRefreshCookie(res, 'tenant');
    throw e;
  }
  const orgId = rotated.previous.organizationId!;
  await runWithTenant({ organizationId: orgId }, async () => {
    const auth = await loadTenantAuth(rotated.previous.subjectId, orgId);
    const accessToken = signAccessToken('tenant', { sub: auth.userId, org: orgId, sid: rotated.session.id });
    res.json({ accessToken, ...deliverRefresh(req, res, rotated.raw), session: await sessionPayload(auth) });
  });
});

authRouter.post('/logout', requireClientHeader, async (req, res) => {
  await revokeByRawToken(presentedRefresh(req));
  if (!isMobileClient(req)) clearRefreshCookie(res, 'tenant');
  res.status(204).end();
});

authRouter.get('/me', authenticate, async (req, res) => {
  res.json(await sessionPayload(req.auth!));
});

// ---- links by email ---------------------------------------------------------

const token = z.string().trim().min(20, 'This link is not complete').max(200);
const noMail = () => new AppError('INVALID_STATE', 'Email is not set up here yet, so no link can be sent. Contact support.');

/** The same answer, just as fast, whether or not the address is known. */
authRouter.post('/forgot-password', async (req, res) => {
  const { email } = parse(z.object({ email: emailSchema }), req.body);
  if (!linksReady()) throw noMail();
  res.status(202).json({ status: 'accepted' });
  await requestPasswordReset(email).catch((err: unknown) => req.log.error({ err }, 'password reset request failed'));
});

authRouter.post('/reset-password', async (req, res) => {
  const input = parse(z.object({ token, password: passwordSchema }), req.body);
  res.json(await resetPassword(req, input.token, input.password));
});

authRouter.post('/verify-email', async (req, res) => {
  await verifyEmail(req, parse(z.object({ token }), req.body).token);
  res.json({ status: 'confirmed' });
});

authRouter.post('/verify-email/send', authenticate, async (req, res) => {
  const user = await db().user.findUniqueOrThrow({ where: { id: req.auth!.userId } });
  if (user.emailVerifiedAt) return void res.json({ status: 'confirmed' });
  const result = await sendVerification(user);
  if (result === 'unavailable') throw noMail();
  if (result === 'too_many') throw new AppError('RATE_LIMITED', 'We have already sent you several messages. Look in your spam folder, or try again in an hour.');
  res.status(202).json({ status: 'sent' });
});
