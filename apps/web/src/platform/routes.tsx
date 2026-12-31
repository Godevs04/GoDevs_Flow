import { useEffect } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { Unreachable } from '../app/restore-session';
import { refreshOutcome } from '../lib/api';
import { usePlatform } from '../lib/session';
import { PlatformLoginPage } from './PlatformLogin';
import { PlatformShell } from './PlatformShell';
import { ModuleCatalogPage, PlansPage, PlatformAuditPage } from './pages/CatalogPages';
import { AddonsPage, InsightsPage } from './pages/EntitlementPages';
import { EmailPage } from './pages/EmailPage';
import { GstRulesPage } from './pages/GstRulesPage';
import { OverviewPage } from './pages/OverviewPage';
import { TenantDetailPage, TenantsPage } from './pages/TenantsPage';
import { BillingPage, InvoiceDetailPage } from './pages/BillingPages';
import { DeploymentsPage, SupportGrantsPage, SupportViewPage } from './pages/OpsPages';
import { HelpdeskCallsPage, HelpdeskConversationPage, HelpdeskEnquiriesPage, HelpdeskInboxPage } from './pages/HelpdeskPages';
import { HelpdeskReportPage, HelpdeskSettingsPage } from './pages/HelpdeskSettings';

function useRestore() {
  const status = usePlatform((s) => s.status);
  useEffect(() => {
    if (status !== 'unknown') return;
    void refreshOutcome('platform').then((r) => {
      if (r === 'refused') usePlatform.getState().setUser(null, null);
      else if (r === 'unreachable' && usePlatform.getState().status === 'unknown') usePlatform.setState({ status: 'unreachable' });
    });
  }, [status]);
  return status;
}

function RequirePlatform() {
  const status = useRestore();
  if (status === 'unknown') return <div className="flex h-screen items-center justify-center bg-canvas text-[13px] text-ink-3">Loading…</div>;
  if (status === 'unreachable') return <Unreachable onRetry={() => usePlatform.setState({ status: 'unknown' })} />;
  if (status === 'signed-out') return <Navigate to="/platform-admin/login" replace />;
  return <PlatformShell />;
}

function LoginRoute() {
  const status = useRestore();
  if (status === 'signed-in') return <Navigate to="/platform-admin" replace />;
  return <PlatformLoginPage />;
}

/** Relative paths: these render inside the `/platform-admin/*` route. */
export const platformRoutes: RouteObject[] = [
  { path: 'login', element: <LoginRoute /> },
  {
    element: <RequirePlatform />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'tenants', element: <TenantsPage /> },
      { path: 'tenants/:id', element: <TenantDetailPage /> },
      { path: 'plans', element: <PlansPage /> },
      { path: 'addons', element: <AddonsPage /> },
      { path: 'insights', element: <InsightsPage /> },
      { path: 'modules', element: <ModuleCatalogPage /> },
      { path: 'audit', element: <PlatformAuditPage /> },
      { path: 'billing', element: <BillingPage /> },
      { path: 'billing/invoices/:id', element: <InvoiceDetailPage /> },
      { path: 'support', element: <SupportGrantsPage /> },
      { path: 'tenants/:id/support', element: <SupportViewPage /> },
      { path: 'helpdesk', element: <HelpdeskInboxPage /> },
      { path: 'helpdesk/calls', element: <HelpdeskCallsPage /> },
      { path: 'helpdesk/enquiries', element: <HelpdeskEnquiriesPage /> },
      { path: 'helpdesk/report', element: <HelpdeskReportPage /> },
      { path: 'helpdesk/settings', element: <HelpdeskSettingsPage /> },
      { path: 'helpdesk/:id', element: <HelpdeskConversationPage /> },
      { path: 'email', element: <EmailPage /> },
      { path: 'gst-rules', element: <GstRulesPage /> },
      { path: 'deployments', element: <DeploymentsPage /> },
    ],
  },
];
