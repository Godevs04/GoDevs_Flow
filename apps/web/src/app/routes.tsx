import { Navigate, type RouteObject } from 'react-router';
import { AppShell } from './AppShell';
import { Gate } from './Gate';
import { RouteError } from './RouteError';
import { Splash, Unreachable, useRestoreSession } from './restore-session';
import { useTenant } from '../lib/session';
import { buyRoutes } from './modules/buy/routes';
import { customizeRoutes } from './modules/customize/routes';
import { moneyRoutes } from './modules/money/routes';
import { opsRoutes } from './modules/ops/routes';
import { projectRoutes } from './modules/projects/routes';
import { educationRoutes } from './modules/education/routes';
import { realEstateRoutes } from './modules/realestate/routes';
import { peopleRoutes } from './modules/people/routes';
import { restaurantRoutes } from './modules/restaurant/routes';
import { posRoutes } from './modules/sell/pos/routes';
import { sellRoutes } from './modules/sell/routes';
import { stockRoutes } from './modules/stock/routes';
import { hotelRoutes } from './modules/hotel/routes';
import { clinicRoutes } from './modules/clinic/routes';
import { salonRoutes } from './modules/salon/routes';
import { workshopRoutes } from './modules/workshop/routes';
import { logisticsRoutes } from './modules/logistics/routes';
import { documentsRoutes } from './modules/documents/routes';
import { onlineRoutes, storefrontRoutes } from './modules/online/routes';
import { NotFoundPage } from './NotFoundPage';
import { AuditPage } from './pages/AuditPage';
import { BranchesPage } from './pages/BranchesPage';
import { HomePage } from './pages/HomePage';
import { ModulesPage } from './pages/ModulesPage';
import { RolesPage } from './pages/RolesPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { IndustryPage } from './pages/IndustryPage';
import { MovingInPage } from './pages/moving-in/MovingInPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';
// ---- SaaS billing & support access (platform work package) ----
import { SubscriptionPage, TenantInvoicePage } from './pages/SubscriptionPage';
import { SupportAccessPage } from './pages/SupportAccessPage';
import { HelpConversationPage, HelpPage } from './pages/HelpPage';

function RequireTenant() {
  const status = useRestoreSession();
  if (status === 'unknown') return <Splash />;
  if (status === 'unreachable') return <Unreachable onRetry={() => useTenant.setState({ status: 'unknown' })} />;
  if (status === 'signed-out') return <Navigate to="/login" replace />;
  return <AppShell />;
}

export const tenantRoutes: RouteObject[] = [
  ...storefrontRoutes,
  {
    path: '/app',
    element: <RequireTenant />,
    errorElement: <RouteError />,
    children: [
     {
      errorElement: <RouteError />,
      children: [
      { index: true, element: <HomePage /> },
      { path: 'branches', element: <Gate permission="core.branch.view"><BranchesPage /></Gate> },
      { path: 'users', element: <Gate permission="core.user.view"><UsersPage /></Gate> },
      { path: 'roles', element: <Gate permission="core.role.view"><RolesPage /></Gate> },
      { path: 'modules', element: <Gate permission="core.module.view"><ModulesPage /></Gate> },
      { path: 'settings', element: <Gate permission="core.organization.view"><SettingsPage /></Gate> },
      { path: 'settings/industry', element: <Gate permission="core.organization.configure"><IndustryPage /></Gate> },
      { path: 'settings/moving-in', element: <Gate permission="accounting.opening.manage"><MovingInPage /></Gate> },
      { path: 'settings/integrations', element: <Gate permission="core.organization.configure"><IntegrationsPage /></Gate> },
      { path: 'audit', element: <Gate permission="core.audit.view"><AuditPage /></Gate> },
      // ---- SaaS billing & support access (platform work package) ----
      { path: 'subscription', element: <Gate permission="core.subscription.view"><SubscriptionPage /></Gate> },
      { path: 'subscription/invoices/:id', element: <Gate permission="core.subscription.view"><TenantInvoicePage /></Gate> },
      { path: 'support-access', element: <Gate permission="core.support.view"><SupportAccessPage /></Gate> },
      // For everyone, also after the subscription has ended: no gate.
      { path: 'help', element: <HelpPage /> },
      { path: 'help/:id', element: <HelpConversationPage /> },
      ...posRoutes,
      ...sellRoutes,
      ...stockRoutes,
      ...buyRoutes,
      ...moneyRoutes,
      ...peopleRoutes,
      ...restaurantRoutes,
      ...opsRoutes,
      ...hotelRoutes,
      ...clinicRoutes, ...salonRoutes,
      ...projectRoutes,
      ...customizeRoutes,
      ...workshopRoutes,
      ...logisticsRoutes,
      ...educationRoutes,
      ...realEstateRoutes,
      ...onlineRoutes,
      ...documentsRoutes,
      { path: '*', element: <div className="py-16 text-center text-ink-3">This page does not exist or its module is not active.</div> },
      ],
     },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];
