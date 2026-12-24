import { useRoutes } from 'react-router';
import { ServerNotice } from '../app/ServerNotice';
import { platformRoutes } from './routes';

export function PlatformApp() {
  return <>{useRoutes(platformRoutes)}<ServerNotice /></>;
}
