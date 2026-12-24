import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { GUEST_PATHS } from './app/guest-paths';
import { RouteError } from './app/RouteError';
import { applyHead } from './home/head';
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
  // Public pages; no session needed. The app stores link to privacy, terms, contact and delete-account.
  { path: '/about', lazy: async () => ({ Component: (await import('./home/AboutPage')).AboutPage }) },
  { path: '/faq', lazy: async () => ({ Component: (await import('./home/FaqPage')).FaqPage }) },
  { path: '/support', lazy: async () => ({ Component: (await import('./home/SupportPage')).SupportPage }) },
  { path: '/privacy', lazy: async () => ({ Component: (await import('./home/legal')).PrivacyPage }) },
  { path: '/terms', lazy: async () => ({ Component: (await import('./home/legal')).TermsPage }) },
  { path: '/refunds', lazy: async () => ({ Component: (await import('./home/legal')).RefundsPage }) },
  { path: '/contact', lazy: async () => ({ Component: (await import('./home/ContactPage')).ContactPage }) },
  { path: '/delete-account', lazy: async () => ({ Component: (await import('./home/DeleteAccountPage')).DeleteAccountPage }) },
  { path: '/platform-admin/*', lazy: async () => ({ Component: (await import('./platform/PlatformApp')).PlatformApp }) },
  ...GUEST_PATHS.map((path) => ({ path, lazy: async () => ({ Component: (await import('./app/GuestApp')).GuestApp }) })),
  { path: '*', lazy: async () => ({ Component: (await import('./app/TenantApp')).TenantApp }) },
] }]);

// Every page brings its own head in the HTML. While a visitor moves around, it follows the address.
let shown = '';
const headFollows = ({ location: { pathname } }: { location: { pathname: string } }) => {
  if (pathname === shown) return;
  shown = pathname;
  applyHead(pathname);
};
headFollows(router.state);
router.subscribe(headFollows);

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
