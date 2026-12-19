import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { BookingDetailPage, BookingsPage } from './BookingsPage';
import { CollectionsPage } from './CollectionsPage';
import { LeadsPage } from './LeadsPage';
import { UnitsPage } from './UnitsPage';

/** Real-estate (developer / agency) screens, mounted under /app. */
export const realEstateRoutes: RouteObject[] = [
  { path: 're-units', element: <Gate permission="real-estate.unit.view"><UnitsPage /></Gate> },
  { path: 're-leads', element: <Gate permission="real-estate.lead.view"><LeadsPage /></Gate> },
  { path: 're-bookings', element: <Gate permission="real-estate.booking.view"><BookingsPage /></Gate> },
  { path: 're-bookings/:id', element: <Gate permission="real-estate.booking.view"><BookingDetailPage /></Gate> },
  { path: 're-collections', element: <Gate permission="real-estate.report.view"><CollectionsPage /></Gate> },
];
