import { useRoutes } from 'react-router';
import { platformRoutes } from './routes';

export function PlatformApp() {
  return useRoutes(platformRoutes);
}
