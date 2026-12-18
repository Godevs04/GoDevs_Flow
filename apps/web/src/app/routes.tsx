import { useEffect } from 'react';
import { Navigate, Outlet, type RouteObject } from 'react-router';
import { refresh } from '../lib/api';
import { useCan, useTenant } from '../lib/session';
import { Denied } from '../ui';
import { AppShell } from './AppShell';
import { LoginPage, RegisterPage } from './auth-pages';
import { AuditPage } from './pages/AuditPage';
import { BranchesPage } from './pages/BranchesPage';
import { HomePage } from './pages/HomePage';
import { ModulesPage } from './pages/ModulesPage';
import { RolesPage } from './pages/RolesPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';

function useRestoreSession() {
  const status = useTenant((s) => s.status);
  useEffect(() => {
    if (status === 'unknown') void refresh('tenant').then((ok) => !ok && useTenant.getState().setSession(null, null));
  }, [status]);
  return status;
}

function Splash() {
  return <div className="flex h-screen items-center justify-center text-[13px] text-ink-3" role="status">Loading your workspace…</div>;
}

function RequireTenant() {
  const status = useRestoreSession();
  if (status === 'unknown') return <Splash />;
  if (status === 'signed-out') return <Navigate to="/login" replace />;
  return <AppShell />;
}

function GuestOnly() {
  const status = useRestoreSession();
  if (status === 'unknown') return <Splash />;
  if (status === 'signed-in') return <Navigate to="/app" replace />;
  return <Outlet />;
}

/** Route-level permission gate; the API enforces the same permission. */
function Gate({ permission, children }: { permission: string; children: React.ReactNode }) {
  const can = useCan();
  return can(permission) ? <>{children}</> : <Denied permission={permission} />;
}

export const tenantRoutes: RouteObject[] = [
  {
    element: <GuestOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    path: '/app',
    element: <RequireTenant />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'branches', element: <Gate permission="core.branch.view"><BranchesPage /></Gate> },
      { path: 'users', element: <Gate permission="core.user.view"><UsersPage /></Gate> },
      { path: 'roles', element: <Gate permission="core.role.view"><RolesPage /></Gate> },
      { path: 'modules', element: <Gate permission="core.module.view"><ModulesPage /></Gate> },
      { path: 'settings', element: <Gate permission="core.organization.view"><SettingsPage /></Gate> },
      { path: 'audit', element: <Gate permission="core.audit.view"><AuditPage /></Gate> },
      { path: '*', element: <div className="py-16 text-center text-ink-3">This page does not exist or its module is not active.</div> },
    ],
  },
];
