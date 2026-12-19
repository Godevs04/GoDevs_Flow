import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { FreightBillingPage } from './BillingPage';
import { DispatchPage } from './DispatchPage';
import { FleetPage } from './FleetPage';
import { LogisticsReportsPage } from './ReportsPage';
import { LorryReceiptPrintPage } from './LorryReceiptPrintPage';
import { ShipmentsPage } from './ShipmentsPage';
import { TripPage } from './TripPage';

/** Logistics routes, mounted under /app. */
export const logisticsRoutes: RouteObject[] = [
  { path: 'logistics/shipments', element: <Gate permission="logistics.shipment.view"><ShipmentsPage /></Gate> },
  { path: 'logistics/shipments/:id/print', element: <Gate permission="logistics.shipment.view"><LorryReceiptPrintPage /></Gate> },
  { path: 'logistics/dispatch', element: <Gate permission="logistics.trip.view"><DispatchPage /></Gate> },
  { path: 'logistics/trips/:id', element: <Gate permission="logistics.trip.view"><TripPage /></Gate> },
  { path: 'logistics/billing', element: <Gate permission="logistics.freight.create"><FreightBillingPage /></Gate> },
  { path: 'logistics/fleet', element: <Gate permission="logistics.fleet.view"><FleetPage /></Gate> },
  { path: 'logistics/reports', element: <Gate permission="logistics.report.view"><LogisticsReportsPage /></Gate> },
];
