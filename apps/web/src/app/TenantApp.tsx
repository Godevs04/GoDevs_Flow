import { useRoutes } from 'react-router';
import { ServerNotice } from './ServerNotice';
import { tenantRoutes } from './routes';

export function TenantApp() {
  return <>{useRoutes(tenantRoutes)}<ServerNotice /></>;
}
