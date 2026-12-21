import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { evaluate, type PermissionSubject } from '@godevsflow/shared/permissions';
import { isSessionLive, verifyAccessToken, type PlatformClaims, type TenantClaims } from '../lib/auth-tokens';
import { AppError } from '../lib/errors';
import { runWithTenant } from '../lib/tenant-context';
import { subscriptionStanding, type Standing } from '../lib/subscription';
import { ModuleEntitlement, Organization, PlatformUser, Role, Subscription, User } from '../models';

export interface TenantAuth extends PermissionSubject {
  userId: Types.ObjectId;
  userName: string;
  email: string;
  organizationId: Types.ObjectId;
  organizationName: string;
  roleIds: Types.ObjectId[];
  standing: Standing;
  entitledModules: string[];
}

export interface PlatformAuth {
  userId: Types.ObjectId;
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
export async function loadTenantAuth(userId: Types.ObjectId, organizationId: Types.ObjectId): Promise<TenantAuth> {
  const [org, user, sub, entitlements] = await Promise.all([
    Organization.findById(organizationId).lean(),
    User.findById(userId).lean(),
    Subscription.findOne({}).lean(),
    ModuleEntitlement.find({ status: 'activated' }, { moduleId: 1 }).lean(),
  ]);
  if (!org || !user || user.status !== 'active') throw new AppError('UNAUTHENTICATED', 'Your account is not active');
  if (org.status === 'suspended') {
    throw new AppError('TENANT_SUSPENDED', 'This organisation is suspended. Contact TeamGoDevs support.', { reason: org.suspendedReason });
  }
  const roles = await Role.find({ _id: { $in: user.roleIds }, archivedAt: null }, { permissions: 1 }).lean();
  const grants = [...new Set(roles.flatMap((r) => r.permissions))];
  const standing = subscriptionStanding(sub);
  const entitledModules = entitlements.map((e) => e.moduleId);
  return {
    userId: user._id,
    userName: user.name,
    email: user.email,
    organizationId: org._id,
    organizationName: org.name,
    roleIds: user.roleIds,
    grants,
    standing,
    entitledModules,
    // A lapsed subscription disables every paid module; core stays usable so the owner can fix billing.
    activeModules: standing === 'lapsed' ? ['core'] : ['core', ...entitledModules],
    branchAccess: { all: user.branchAccess?.all ?? false, branchIds: (user.branchAccess?.branchIds ?? []).map(String) },
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const claims = verifyAccessToken<TenantClaims>('tenant', bearer(req));
  if (!Types.ObjectId.isValid(claims.org) || !Types.ObjectId.isValid(claims.sub)) throw new AppError('UNAUTHENTICATED', 'Invalid session');
  if (!(await isSessionLive(claims.sid))) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
  const organizationId = new Types.ObjectId(claims.org);
  // Tenant comes only from the verified token, never from request input.
  await runWithTenant({ organizationId }, async () => {
    req.auth = await loadTenantAuth(new Types.ObjectId(claims.sub), organizationId);
    next();
  });
}

/** Marks a guard with what it requires, so the OpenAPI generator can document it. No effect on behaviour. */
export type GuardInfo = { permissions?: string[]; anyOf?: boolean; platformRoles?: string[] };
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
        const lapsed = req.auth.standing === 'lapsed' && req.auth.entitledModules.includes(d.moduleId);
        throw lapsed
          ? new AppError('SUBSCRIPTION_INACTIVE', 'Your subscription has lapsed. Renew to use this module.', { moduleId: d.moduleId })
          : new AppError('MODULE_INACTIVE', `The ${d.moduleId} module is not active for this organisation`, { moduleId: d.moduleId });
      }
      if (d.reason === 'BRANCH_DENIED') throw new AppError('FORBIDDEN', 'You do not have access to this branch', { branchId: d.branchId });
      throw new AppError('FORBIDDEN', 'You do not have permission to do this', { permission: d.permission });
    }
    next();
  }, { permissions: [permission] });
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
  const u = await PlatformUser.findById(claims.sub).lean();
  if (!u || u.status !== 'active') throw new AppError('UNAUTHENTICATED', 'Your account is not active');
  req.platform = { userId: u._id, name: u.name, email: u.email, role: u.role };
  next();
}

export function requirePlatformRole(...roles: PlatformAuth['role'][]) {
  return guard((req: Request, _res: Response, next: NextFunction) => {
    if (!req.platform) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (!roles.includes(req.platform.role)) throw new AppError('FORBIDDEN', 'Your platform role cannot perform this action');
    next();
  }, { platformRoles: roles });
}
