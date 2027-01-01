/**
 * Permission evaluation. Authoritative use is on the server; the client uses it only
 * to decide what to render.
 */
export interface PermissionSubject {
  /** Union of grants across the user's roles: concrete keys, `module.*` or `*`. */
  grants: readonly string[];
  /** Modules currently activated for the organisation. `core` is always active. */
  activeModules: readonly string[];
  branchAccess: { all: boolean; branchIds: readonly string[] };
  /** Beginnings of permissions that the organisation's plan leaves out, whatever a role grants. */
  heldBack?: readonly string[];
}

export type Denial =
  | { allowed: false; reason: 'MODULE_INACTIVE'; moduleId: string }
  | { allowed: false; reason: 'NOT_IN_PLAN'; permission: string }
  | { allowed: false; reason: 'MISSING_PERMISSION'; permission: string }
  | { allowed: false; reason: 'BRANCH_DENIED'; branchId: string };

export type Decision = { allowed: true } | Denial;

export function moduleOf(permission: string): string {
  const dot = permission.indexOf('.');
  return dot === -1 ? permission : permission.slice(0, dot);
}

export function hasGrant(grants: readonly string[], permission: string): boolean {
  if (grants.includes('*') || grants.includes(permission)) return true;
  return grants.includes(`${moduleOf(permission)}.*`);
}

/** The owner of the business: the locked Owner role is the only one that holds `*`, and only an owner can give it. */
export const isOwner = (subject: Pick<PermissionSubject, 'grants'>) => subject.grants.includes('*');

/** Everyday money screens, GST credit, and moving in. They come with billing or purchasing, which post to the same books, not only with accounting. */
const EVERYDAY_MONEY = ['accounting.expense.', 'accounting.summary.', 'accounting.opening.', 'accounting.gst.'];
const BRINGS_MONEY = ['accounting', 'pos', 'purchasing'];

/** Whether the organisation's active modules include what a permission is about. */
export function isPermissionActive(activeModules: readonly string[], permission: string): boolean {
  const moduleId = moduleOf(permission);
  if (moduleId === 'core' || activeModules.includes(moduleId)) return true;
  return EVERYDAY_MONEY.some((p) => permission.startsWith(p)) && BRINGS_MONEY.some((m) => activeModules.includes(m));
}

export function evaluate(
  subject: PermissionSubject,
  permission: string,
  opts: { branchId?: string } = {},
): Decision {
  const moduleId = moduleOf(permission);
  if (!isPermissionActive(subject.activeModules, permission)) {
    return { allowed: false, reason: 'MODULE_INACTIVE', moduleId };
  }
  if (subject.heldBack?.some((p) => permission.startsWith(p))) return { allowed: false, reason: 'NOT_IN_PLAN', permission };
  if (!hasGrant(subject.grants, permission)) {
    return { allowed: false, reason: 'MISSING_PERMISSION', permission };
  }
  if (opts.branchId && !subject.branchAccess.all && !subject.branchAccess.branchIds.includes(opts.branchId)) {
    return { allowed: false, reason: 'BRANCH_DENIED', branchId: opts.branchId };
  }
  return { allowed: true };
}

export function can(subject: PermissionSubject, permission: string, opts?: { branchId?: string }): boolean {
  return evaluate(subject, permission, opts).allowed;
}
