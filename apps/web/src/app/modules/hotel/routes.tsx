import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { FolioPage } from './FolioPage';
import { FrontDeskPage } from './FrontDeskPage';
import { HotelReportsPage } from './HotelReportsPage';
import { HousekeepingPage } from './HousekeepingPage';
import { RegistrationCardPrintPage } from './RegistrationCardPrintPage';
import { RoomChartPage } from './RoomChartPage';
import { RoomsPage } from './RoomsPage';

/** Routes for the hotel pack, mounted under /app. Each entry wraps its page in <Gate permission>. */
export const hotelRoutes: RouteObject[] = [
  { path: 'front-desk', element: <Gate permission="hotel.reservation.view"><FrontDeskPage /></Gate> },
  { path: 'room-chart', element: <Gate permission="hotel.reservation.view"><RoomChartPage /></Gate> },
  { path: 'stays/:id', element: <Gate permission="hotel.reservation.view"><FolioPage /></Gate> },
  { path: 'stays/:id/registration-card', element: <Gate permission="hotel.reservation.view"><RegistrationCardPrintPage /></Gate> },
  { path: 'housekeeping', element: <Gate permission="hotel.housekeeping.view"><HousekeepingPage /></Gate> },
  { path: 'rooms', element: <Gate permission="hotel.room.view"><RoomsPage /></Gate> },
  { path: 'hotel-reports', element: <Gate permission="hotel.report.view"><HotelReportsPage /></Gate> },
];
