import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { AlterationsPage } from './AlterationsPage';
import { AppointmentsPage } from './AppointmentsPage';
import { JobsPage } from './JobsPage';
import { BomsPage, WorkOrdersPage } from './ManufacturingPages';
import { JobCardPrintPage } from './print/JobCardPrintPage';

/** Routes for the "ops" (industry pack) area, mounted under /app. Each entry wraps its page in <Gate permission>. */
export const opsRoutes: RouteObject[] = [
  { path: 'alterations', element: <Gate permission="retail.alteration.view"><AlterationsPage /></Gate> },
  { path: 'boms', element: <Gate permission="manufacturing.bom.view"><BomsPage /></Gate> },
  { path: 'work-orders', element: <Gate permission="manufacturing.workorder.view"><WorkOrdersPage /></Gate> },
  { path: 'jobs', element: <Gate permission="services.job.view"><JobsPage /></Gate> },
  { path: 'jobs/:id/print', element: <Gate permission="services.job.view"><JobCardPrintPage /></Gate> },
  { path: 'appointments', element: <Gate permission="services.appointment.view"><AppointmentsPage /></Gate> },
];
