import type { RouteObject } from 'react-router';
import { Gate } from '../../Gate';
import { DocumentsPage } from './DocumentsPage';

/** Documents library, mounted under /app. Record attachments use <Attachments> on each record page. */
export const documentsRoutes: RouteObject[] = [
  { path: 'documents', element: <Gate permission="documents.document.view"><DocumentsPage /></Gate> },
];
