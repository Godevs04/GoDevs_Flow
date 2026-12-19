import { Navigate, type RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { SalonCalendarPage } from './CalendarPage';
import { SalonClientsPage, SalonCommissionsPage } from './ClientsPage';
import { SalonPackagesPage } from './PackagesPage';
import { SalonServicesPage } from './ServicesPage';

/** Salon & spa routes under /app. The calendar sits on the shared appointment book (services module). */
export const salonRoutes: RouteObject[] = [
  { path: 'salon', element: <Navigate to="/app/salon/calendar" replace /> },
  { path: 'salon/calendar', element: <Gate permission="services.appointment.view"><SalonCalendarPage /></Gate> },
  { path: 'salon/services', element: <Gate permission="salon.service.view"><SalonServicesPage /></Gate> },
  { path: 'salon/packages', element: <Gate permission="salon.package.view"><SalonPackagesPage /></Gate> },
  { path: 'salon/clients', element: <Gate permission="salon.client.view"><SalonClientsPage /></Gate> },
  { path: 'salon/commissions', element: <Gate permission="salon.commission.view"><SalonCommissionsPage /></Gate> },
];
