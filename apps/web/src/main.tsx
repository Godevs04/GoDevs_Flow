import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { ApiError } from './lib/api';
import { Toaster } from './ui';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Do not retry client errors (403/404/422); retry transient failures twice.
      retry: (count, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 2,
    },
  },
});

// Each experience is a separate chunk: tenant users never download platform-console code and vice versa.
const router = createBrowserRouter([
  // Public homepage: brand, products, industries and live pricing; its own chunk, no session needed.
  { path: '/', lazy: async () => ({ Component: (await import('./home/LandingPage')).LandingPage }) },
  { path: '/platform-admin/*', lazy: async () => ({ Component: (await import('./platform/PlatformApp')).PlatformApp }) },
  { path: '*', lazy: async () => ({ Component: (await import('./app/TenantApp')).TenantApp }) },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <RouterProvider router={router} />
        <Toaster />
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
