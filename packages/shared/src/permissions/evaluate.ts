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
}

export type Denial =
  | { allowed: false; reason: 'MODULE_INACTIVE'; moduleId: string }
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

export function evaluate(
  subject: PermissionSubject,
  permission: string,
  opts: { branchId?: string } = {},
): Decision {
  const moduleId = moduleOf(permission);
  if (moduleId !== 'core' && !subject.activeModules.includes(moduleId)) {
    return { allowed: false, reason: 'MODULE_INACTIVE', moduleId };
  }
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
