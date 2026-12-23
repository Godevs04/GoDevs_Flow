import type { NextFunction, Request, Response } from 'express';
import { evaluate, isOwner, isPermissionActive, type PermissionSubject } from '@godevsflow/shared/permissions';
import { isSessionLive, liveSession, verifyAccessToken, type PlatformClaims, type TenantClaims } from '../lib/auth-tokens';
import { featureOfPermission, heldBackPermissions, type Entitlements } from '@godevsflow/shared/entitlements';
import { AppError } from '../lib/errors';
import { runWithTenant } from '../lib/tenant-context';
import { subscriptionStanding, type Standing } from '../lib/subscription';
import { db } from '../db/client';
import { isUuid } from '../lib/list';
import { loadEntitlements, noteSignal, openOnPhone, planRequired } from '../lib/entitlements';
import { isMobileClient } from './security';

export interface TenantAuth extends PermissionSubject {
  userId: string;
  userName: string;
  email: string;
  organizationId: string;
  organizationName: string;
  roleIds: string[];
  standing: Standing;
  entitledModules: string[];
  /** What the plan, its add-ons and agreed exceptions allow. */
  entitlements: Entitlements;
}

export interface PlatformAuth {
  userId: string;
  name: string;
  email: string;
  role: 'super_admin' | 'operator' | 'support';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: TenantAuth;
      platform?: PlatformAuth;
    }
  }
}

function bearer(req: Request): string {
  const h = req.get('authorization');
  if (!h?.startsWith('Bearer ')) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return h.slice(7);
}

/** Loads everything needed to authorise a tenant user. Must run inside the tenant context. */
export async function loadTenantAuth(userId: string, organizationId: string): Promise<TenantAuth> {
  const [org, user, sub, entitlements] = await Promise.all([
    db().organization.findUnique({ where: { id: organizationId } }),
    db().user.findUnique({
      where: { id: userId },
      include: { roles: { where: { role: { archivedAt: null } }, include: { role: { include: { permissions: true } } } }, branches: true },
    }),
    db().subscription.findFirst(),
    db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } }),
  ]);
  if (!org || !user || user.status !== 'active') throw new AppError('UNAUTHENTICATED', 'Your account is not active');
  if (org.status === 'suspended') {
    throw new AppError('TENANT_SUSPENDED', 'This organisation is suspended. Contact TeamGoDevs support.', { reason: org.suspendedReason });
  }
  const grants = [...new Set(user.roles.flatMap((ur) => ur.role.permissions.map((p) => p.permission)))];
  const standing = subscriptionStanding(sub);
  const entitledModules = entitlements.map((e) => e.moduleId);
  const allowed = await loadEntitlements(sub);
  return {
    userId: user.id,
    userName: user.name,
    email: user.email,
    organizationId: org.id,
    organizationName: org.name,
    roleIds: user.roles.map((r) => r.roleId),
    grants,
    standing,
    entitledModules,
    // A lapsed subscription disables every paid module; core stays usable so the owner can fix billing.
    activeModules: standing === 'lapsed' ? ['core'] : ['core', ...entitledModules],
    entitlements: allowed,
    heldBack: heldBackPermissions(allowed),
    branchAccess: { all: user.allBranches, branchIds: user.branches.map((b) => b.branchId) },
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const claims = verifyAccessToken<TenantClaims>('tenant', bearer(req));
  if (!isUuid(claims.org) || !isUuid(claims.sub)) throw new AppError('UNAUTHENTICATED', 'Invalid session');
  const session = await liveSession(claims.sid);
  if (!session) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
  // The session says which app it was opened in; a request cannot talk itself out of that. A request that is let in is
  // finished, even if the plan changes meanwhile.
  const onPhone = session.client === 'mobile' || isMobileClient(req);
  // Tenant comes only from the verified token, never from request input.
  await runWithTenant({ organizationId: claims.org }, async () => {
    req.auth = await loadTenantAuth(claims.sub, claims.org);
    if (onPhone && !req.auth.entitlements.switches.includes('mobile.access') && !openOnPhone(req.baseUrl + req.path)) {
      noteSignal(req.auth.userId, 'mobile.access', 'refused');
      throw planRequired('mobile.access', 'Your plan does not include the phone app. Your data is safe, and the web version works as before.');
    }
    next();
  });
}

/** Marks a guard with what it requires, so the OpenAPI generator can document it. No effect on behaviour. */
export type GuardInfo = { permissions?: string[]; anyOf?: boolean; platformRoles?: string[]; ownerOnly?: boolean };
const guard = <T extends object>(fn: T, info: GuardInfo) => Object.assign(fn, { guardInfo: info });

/**
 * Declares the permission a route needs. Optionally checks branch scope using a
 * branch id from params/body/query.
 */
export function requirePermission(permission: string, opts: { branchFrom?: (req: Request) => string | undefined } = {}) {
  return guard((req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    const branchId = opts.branchFrom?.(req);
    const d = evaluate(req.auth, permission, { branchId });
    if (!d.allowed) {
      if (d.reason === 'MODULE_INACTIVE') {
        const lapsed = req.auth.standing === 'lapsed' && isPermissionActive(req.auth.entitledModules, permission);
        throw lapsed
          ? new AppError('SUBSCRIPTION_INACTIVE', 'Your subscription has lapsed. Renew to use this module.', { moduleId: d.moduleId })
          : new AppError('MODULE_INACTIVE', `The ${d.moduleId} module is not active for this organisation`, { moduleId: d.moduleId });
      }
      if (d.reason === 'NOT_IN_PLAN') {
        const feature = featureOfPermission(d.permission)!;
        noteSignal(req.auth.userId, feature, 'refused');
        throw planRequired(feature);
      }
      if (d.reason === 'BRANCH_DENIED') throw new AppError('FORBIDDEN', 'You do not have access to this branch', { branchId: d.branchId });
      throw new AppError('FORBIDDEN', 'You do not have permission to do this', { permission: d.permission });
    }
    next();
  }, { permissions: [permission] });
}

/**
 * Only the owner: holders of the Owner role, which cannot be edited and which only an owner can give.
 * No other role reaches this, whatever it was granted. `permission` keeps the module and subscription checks.
 */
export function requireOwner(permission: string) {
  const allowed = requirePermission(permission);
  return guard((req: Request, res: Response, next: NextFunction) =>
    allowed(req, res, () => {
      if (!isOwner(req.auth!)) throw new AppError('FORBIDDEN', 'Only the owner of the business can do this', { ownerOnly: true });
      next();
    }), { permissions: [permission], ownerOnly: true });
}

/** For what covers the whole business (closing the year, bank accounts, a payroll run). Use after `requirePermission`. */
export function requireAllBranches(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth?.branchAccess.all) throw new AppError('FORBIDDEN', 'This covers the whole business, so it needs access to all branches', { allBranches: true });
  next();
}

/** Passes when the caller holds at least one of the permissions (e.g. a pharmacist's batch view or general stock view). */
export function requireAnyPermission(permissions: string[]) {
  return guard((req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    const ok = permissions.find((p) => evaluate(req.auth!, p).allowed);
    return requirePermission(ok ?? permissions[0]!)(req, res, next);
  }, { permissions, anyOf: true });
}

export async function authenticatePlatform(req: Request, _res: Response, next: NextFunction) {
  const claims = verifyAccessToken<PlatformClaims>('platform', bearer(req));
  if (!(await isSessionLive(claims.sid))) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
  const u = isUuid(claims.sub) ? await db().platformUser.findUnique({ where: { id: claims.sub } }) : null;
  if (!u || u.status !== 'active') throw new AppError('UNAUTHENTICATED', 'Your account is not active');
  // A session from before two-step sign-in, or from before a reset.
  if (!u.mfaEnabledAt) throw new AppError('UNAUTHENTICATED', 'Sign in again to set up two-step sign-in');
  req.platform = { userId: u.id, name: u.name, email: u.email, role: u.role };
  next();
}

export function requirePlatformRole(...roles: PlatformAuth['role'][]) {
  return guard((req: Request, _res: Response, next: NextFunction) => {
    if (!req.platform) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (!roles.includes(req.platform.role)) throw new AppError('FORBIDDEN', 'Your platform role cannot perform this action');
    next();
  }, { platformRoles: roles });
}
