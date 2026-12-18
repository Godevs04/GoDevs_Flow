import { useRoutes } from 'react-router';
import { tenantRoutes } from './routes';

export function TenantApp() {
  return useRoutes(tenantRoutes);
}
