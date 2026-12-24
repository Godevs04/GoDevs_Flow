import { isPermissionActive } from '@godevsflow/shared/permissions';
import { Blocks } from 'lucide-react';
import { Link } from 'react-router';
import { useCan, useTenant } from '../lib/session';
import { featureOfPermission } from '@godevsflow/shared/entitlements';
import { Denied, UpgradeNotice } from '../ui';

/** Route-level gate: module must be active and the role must hold the permission. The API enforces both again. */
export function Gate({ permission, children }: { permission: string; children: React.ReactNode }) {
  const can = useCan();
  const active = useTenant((s) => s.session?.activeModules ?? []);
  const held = useTenant((s) => s.session?.heldBack) ?? [];
  if (!isPermissionActive(active, permission)) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
        <Blocks className="size-6 text-ink-3" />
        <p className="font-medium">This module is not active for your organisation</p>
        <p className="max-w-sm text-[13px] text-ink-3">Your data is kept even when a module is switched off. An organisation admin can activate it from <Link to="/app/modules" className="font-medium text-brand hover:underline">Modules</Link>.</p>
      </div>
    );
  }
  // Left out by the plan, not by the person's role.
  const feature = held.some((p) => permission.startsWith(p)) ? featureOfPermission(permission) : undefined;
  if (feature) return <UpgradeNotice feature={feature} />;
  return can(permission) ? <>{children}</> : <Denied permission={permission} />;
}
