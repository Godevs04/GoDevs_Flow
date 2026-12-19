import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { ApprovalsPage } from './ApprovalsPage';
import { CustomizationPage } from './CustomizationPage';
import { FormPage, FormsPage } from './FormsPage';

/** No-code customisation: builder (settings), approvals inbox and org forms. Mounted under /app. */
export const customizeRoutes: RouteObject[] = [
  { path: 'customization', element: <Gate permission="core.customization.view"><CustomizationPage /></Gate> },
  { path: 'approvals', element: <Gate permission="core.approval.view"><ApprovalsPage /></Gate> },
  { path: 'forms', element: <Gate permission="core.form.view"><FormsPage /></Gate> },
  { path: 'forms/:key', element: <Gate permission="core.form.view"><FormPage /></Gate> },
];
