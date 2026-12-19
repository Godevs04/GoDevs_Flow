import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { FarmPage } from './FarmPage';
import { HarvestPage } from './HarvestPage';
import { InputsPage } from './InputsPage';
import { PnlPage } from './PnlPage';

/** Agriculture pack routes, mounted under /app. */
export const farmRoutes: RouteObject[] = [
  { path: 'farm/crops', element: <Gate permission="agriculture.cycle.view"><FarmPage /></Gate> },
  { path: 'farm/inputs', element: <Gate permission="agriculture.input.view"><InputsPage /></Gate> },
  { path: 'farm/harvests', element: <Gate permission="agriculture.harvest.view"><HarvestPage /></Gate> },
  { path: 'farm/pnl', element: <Gate permission="agriculture.report.view"><PnlPage /></Gate> },
];
