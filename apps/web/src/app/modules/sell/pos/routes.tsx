import type { RouteObject } from 'react-router';
import { Gate } from '../../../Gate';
import { PosPage } from './PosPage';

export const posRoutes: RouteObject[] = [{ path: 'pos', element: <Gate permission="pos.sale.create"><PosPage /></Gate> }];
