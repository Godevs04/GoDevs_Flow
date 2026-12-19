import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { useCan } from '../../../lib/session';
import { ApprovalsPage } from './ApprovalsPage';
import { CustomizationPage } from './CustomizationPage';
import { FormPage, FormsPage } from './FormsPage';

/**
 * Forms are open to anyone who may view answers or only fill forms in (core.form.create), matching the
 * API's GET /forms. FormPage already hides answers from fill-in-only roles.
 */
function FormsGate({ children }: { children: React.ReactNode }) {
  const can = useCan();
  return <Gate permission={can('core.form.view') ? 'core.form.view' : 'core.form.create'}>{children}</Gate>;
}

/** No-code customisation: builder (settings), approvals inbox and org forms. Mounted under /app. */
export const customizeRoutes: RouteObject[] = [
  { path: 'customization', element: <Gate permission="core.customization.view"><CustomizationPage /></Gate> },
  { path: 'approvals', element: <Gate permission="core.approval.view"><ApprovalsPage /></Gate> },
  { path: 'forms', element: <FormsGate><FormsPage /></FormsGate> },
  { path: 'forms/:key', element: <FormsGate><FormPage /></FormsGate> },
];
