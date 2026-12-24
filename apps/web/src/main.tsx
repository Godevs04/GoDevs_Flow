import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { RouteError } from './app/RouteError';
import { ApiError, forgetOnceKeys } from './lib/api';
import { onPersonChange } from './lib/session';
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

onPersonChange(() => {
  queryClient.clear();
  forgetOnceKeys();
});

// Each experience is a separate chunk: tenant users never download platform-console code and vice versa.
const router = createBrowserRouter([{ errorElement: <RouteError page />, children: [
  // Public homepage: brand, products, industries and live pricing; its own chunk, no session needed.
  { path: '/', lazy: async () => ({ Component: (await import('./home/LandingPage')).LandingPage }) },
  // Public pages the app stores link to; no session needed.
  { path: '/privacy', lazy: async () => ({ Component: (await import('./home/legal')).PrivacyPage }) },
  { path: '/terms', lazy: async () => ({ Component: (await import('./home/legal')).TermsPage }) },
  { path: '/contact', lazy: async () => ({ Component: (await import('./home/legal')).ContactPage }) },
  { path: '/delete-account', lazy: async () => ({ Component: (await import('./home/DeleteAccountPage')).DeleteAccountPage }) },
  { path: '/platform-admin/*', lazy: async () => ({ Component: (await import('./platform/PlatformApp')).PlatformApp }) },
  // Must list the paths of GuestApp.
  ...['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'].map((path) => ({ path, lazy: async () => ({ Component: (await import('./app/GuestApp')).GuestApp }) })),
  { path: '*', lazy: async () => ({ Component: (await import('./app/TenantApp')).TenantApp }) },
] }]);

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
