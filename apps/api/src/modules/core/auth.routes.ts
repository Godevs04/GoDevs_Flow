import { Router, type Request, type Response } from 'express';
import { type Types } from 'mongoose';
import { can, loginSchema, MODULE_CATALOG, registerSchema } from '@godevsflow/shared';
import {
  clearRefreshCookie, createSession, dummyVerify, REFRESH_COOKIE, revokeByRawToken, rotateSession,
  setRefreshCookie, signAccessToken, verifyPassword,
} from '../../lib/auth-tokens';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { isDuplicateKey, parse } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { authenticate, loadTenantAuth, type TenantAuth } from '../../middleware/auth';
import { requireClientHeader } from '../../middleware/security';
import { Branch, Organization, Subscription, User } from '../../models';
import { registerOrganization } from './onboarding.service';
import { applyNavigation, type NavigationConfig } from '@godevsflow/shared/customization';
import { getConfig } from '../customization/config.service';

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

async function issueTokens(req: Request, res: Response, userId: Types.ObjectId, orgId: Types.ObjectId) {
  const { raw, session } = await createSession({ subjectType: 'user', subjectId: userId, organizationId: orgId, req });
  setRefreshCookie(res, 'tenant', raw);
  return signAccessToken('tenant', { sub: String(userId), org: String(orgId), sid: String(session._id) });
}

export function navigationFor(auth: TenantAuth) {
  return MODULE_CATALOG.filter((m) => auth.activeModules.includes(m.id)).flatMap((m) =>
    m.nav.filter((n) => can(auth, n.permission)).map((n) => ({ ...n, moduleId: m.id })),
  );
}

export async function sessionPayload(auth: TenantAuth) {
  const [org, sub, branches] = await Promise.all([
    Organization.findById(auth.organizationId).lean(),
    Subscription.findOne({}).lean(),
    Branch.find(auth.branchAccess.all ? { archivedAt: null } : { _id: { $in: auth.branchAccess.branchIds }, archivedAt: null }, { name: 1, code: 1, isDefault: 1 })
      .sort({ isDefault: -1, name: 1 })
      .lean(),
  ]);
  return {
    user: { id: auth.userId, name: auth.userName, email: auth.email },
    organization: { id: org!._id, name: org!.name, slug: org!.slug, industry: org!.industry, currency: org!.currency, status: org!.status },
    subscription: sub ? { planCode: sub.planCode, status: sub.status, trialEndsAt: sub.trialEndsAt, currentPeriodEnd: sub.currentPeriodEnd, standing: auth.standing } : null,
    grants: auth.grants,
    activeModules: auth.activeModules,
    branchAccess: auth.branchAccess,
    branches: branches.map((b) => ({ id: b._id, name: b.name, code: b.code, isDefault: b.isDefault })),
    // Org navigation customisation only hides/reorders what the user may already open.
    navigation: applyNavigation(navigationFor(auth), (await getConfig<NavigationConfig>('navigation', 'default'))?.data),
  };
}

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  const input = parse(registerSchema, req.body);
  // One owner email may own several organisations, but we keep registration explicit.
  let result;
  try {
    result = await registerOrganization(input);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'Could not create the organisation. Try again.');
    throw e;
  }
  const { organization, owner } = result;
  await runWithTenant({ organizationId: organization._id }, async () => {
    req.auth = await loadTenantAuth(owner._id, organization._id);
    await audit(req, { action: 'organization.registered', entity: 'organization', entityId: organization._id, summary: `${organization.name} registered` });
    const accessToken = await issueTokens(req, res, owner._id, organization._id);
    res.status(201).json({ accessToken, session: await sessionPayload(req.auth) });
  });
});

authRouter.post('/login', async (req, res) => {
  const input = parse(loginSchema, req.body);
  const candidates = await withoutTenant('login: resolve account by email across organisations', async () => {
    const users = await User.find({ email: input.email }).select('+passwordHash').lean();
    if (!input.organizationSlug) return users;
    const org = await Organization.findOne({ slug: input.organizationSlug }, { _id: 1 }).lean();
    return users.filter((u) => org && u.organizationId.equals(org._id));
  });

  const invalid = new AppError('UNAUTHENTICATED', 'Email or password is incorrect');
  if (!candidates.length) {
    await dummyVerify(input.password);
    throw invalid;
  }

  const matches = [];
  for (const u of candidates) {
    if (u.lockedUntil && u.lockedUntil > new Date()) continue;
    if (await verifyPassword(u.passwordHash, input.password)) matches.push(u);
    else {
      await runWithTenant({ organizationId: u.organizationId }, async () => {
        const failed = (u.failedLoginCount ?? 0) + 1;
        await User.updateOne(
          { _id: u._id },
          { $set: { failedLoginCount: failed >= MAX_FAILED ? 0 : failed, ...(failed >= MAX_FAILED ? { lockedUntil: new Date(Date.now() + LOCK_MS) } : {}) } },
        );
        await audit(req, { action: 'auth.login_failed', entity: 'user', entityId: u._id, summary: failed >= MAX_FAILED ? 'Account locked for 15 minutes' : 'Wrong password' });
      });
    }
  }
  if (!matches.length) {
    if (candidates.every((u) => u.lockedUntil && u.lockedUntil > new Date())) {
      throw new AppError('RATE_LIMITED', 'Too many failed attempts. Try again in 15 minutes.');
    }
    throw invalid;
  }
  if (matches.length > 1) {
    // Password already verified, so listing the user's own organisations is safe.
    const orgs = await Organization.find({ _id: { $in: matches.map((m) => m.organizationId) } }, { name: 1, slug: 1 }).lean();
    throw new AppError('CONFLICT', 'Choose an organisation', { organizations: orgs.map((o) => ({ name: o.name, slug: o.slug })) });
  }

  const user = matches[0]!;
  await runWithTenant({ organizationId: user.organizationId }, async () => {
    req.auth = await loadTenantAuth(user._id, user.organizationId);
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date(), failedLoginCount: 0 }, $unset: { lockedUntil: 1 } });
    await audit(req, { action: 'auth.login', entity: 'user', entityId: user._id, summary: "signed in" });
    const accessToken = await issueTokens(req, res, user._id, user.organizationId);
    res.json({ accessToken, session: await sessionPayload(req.auth) });
  });
});

authRouter.post('/refresh', requireClientHeader, async (req, res) => {
  const raw = req.cookies?.[REFRESH_COOKIE.tenant.name] as string | undefined;
  if (!raw) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  let rotated;
  try {
    rotated = await rotateSession(raw, 'user', req);
  } catch (e) {
    clearRefreshCookie(res, 'tenant');
    throw e;
  }
  const orgId = rotated.previous.organizationId!;
  await runWithTenant({ organizationId: orgId }, async () => {
    const auth = await loadTenantAuth(rotated.previous.subjectId, orgId);
    setRefreshCookie(res, 'tenant', rotated.raw);
    const accessToken = signAccessToken('tenant', { sub: String(auth.userId), org: String(orgId), sid: String(rotated.session._id) });
    res.json({ accessToken, session: await sessionPayload(auth) });
  });
});

authRouter.post('/logout', requireClientHeader, async (req, res) => {
  await revokeByRawToken(req.cookies?.[REFRESH_COOKIE.tenant.name]);
  clearRefreshCookie(res, 'tenant');
  res.status(204).end();
});

authRouter.get('/me', authenticate, async (req, res) => {
  res.json(await sessionPayload(req.auth!));
});
