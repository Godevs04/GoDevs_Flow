import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { WorkshopBoardPage } from './BoardPage';
import { WorkshopJobPage } from './JobPage';
import { RemindersPage } from './RemindersPage';
import { VehiclesPage } from './VehiclesPage';

/** Automobile workshop routes, mounted under /app. */
export const workshopRoutes: RouteObject[] = [
  { path: 'workshop', element: <Gate permission="automobile.job.view"><WorkshopBoardPage /></Gate> },
  { path: 'workshop/jobs/:id', element: <Gate permission="automobile.job.view"><WorkshopJobPage /></Gate> },
  { path: 'workshop/vehicles', element: <Gate permission="automobile.vehicle.view"><VehiclesPage /></Gate> },
  { path: 'workshop/reminders', element: <Gate permission="automobile.reminder.view"><RemindersPage /></Gate> },
];
