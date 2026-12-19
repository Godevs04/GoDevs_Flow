import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { ContractorsPage } from './ContractorsPage';
import { LabourPage } from './LabourPage';
import { MaterialsPage } from './MaterialsPage';
import { ProgressPage } from './ProgressPage';
import { SiteDashboardPage } from './SiteDashboardPage';

/** Construction pack routes, mounted under /app. */
export const constructionRoutes: RouteObject[] = [
  { path: 'construction/sites', element: <Gate permission="construction.site.view"><SiteDashboardPage /></Gate> },
  { path: 'construction/materials', element: <Gate permission="construction.material.view"><MaterialsPage /></Gate> },
  { path: 'construction/progress', element: <Gate permission="construction.dpr.view"><ProgressPage /></Gate> },
  { path: 'construction/contractors', element: <Gate permission="construction.contract.view"><ContractorsPage /></Gate> },
  { path: 'construction/labour', element: <Gate permission="construction.labour.view"><LabourPage /></Gate> },
];
