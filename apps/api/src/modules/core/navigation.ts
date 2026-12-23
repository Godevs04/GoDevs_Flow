import { can, isPermissionActive, MODULE_CATALOG, moduleOf } from '@godevsflow/shared';
import { wordsFor } from '@godevsflow/shared/industry';
import type { TenantAuth } from '../../middleware/auth';

/** Billing and purchasing bring a few everyday money screens of the accounting module with them. */
export const navActive = (active: readonly string[], moduleId: string, permission: string) => active.includes(moduleId) || (moduleOf(permission) === moduleId && isPermissionActive(active, permission));

/** A trade's own word for a screen, such as Departments for Categories. */
export function navigationFor(auth: TenantAuth, industry?: string | null) {
  const w = wordsFor(industry);
  const label: Record<string, string> = { '/app/products': w.items, '/app/categories': w.categories };
  return MODULE_CATALOG.flatMap((m) =>
    m.nav.filter((n) => navActive(auth.activeModules, m.id, n.permission) && can(auth, n.permission)).map((n) => ({ ...n, label: label[n.path] ?? n.label, moduleId: m.id })),
  );
}
