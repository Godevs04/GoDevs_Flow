import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { constructionRoutes } from '../construction/routes';
import { farmRoutes } from '../agriculture/routes';
import { ProjectDetailPage } from './ProjectDetailPage';
import { ProjectsPage } from './ProjectsPage';
import { TimesheetsPage } from './TimesheetsPage';

/** Projects, construction and agriculture routes, mounted under /app. */
export const projectRoutes: RouteObject[] = [
  { path: 'projects', element: <Gate permission="projects.project.view"><ProjectsPage /></Gate> },
  { path: 'projects/:id', element: <Gate permission="projects.project.view"><ProjectDetailPage /></Gate> },
  { path: 'timesheets', element: <Gate permission="projects.timesheet.view"><TimesheetsPage /></Gate> },
  ...constructionRoutes,
  ...farmRoutes,
];
