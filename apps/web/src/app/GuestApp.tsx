import { useEffect, useState, type ComponentType } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './account-links-pages';
import { LoginPage, RegisterPage } from './auth-pages';
import { Splash, useRestoreSession } from './restore-session';

/** Shows the form without waiting for a slow server. Should a session turn up after all, the person goes on to the app. */
function GuestOnly({ page: Page }: { page: ComponentType }) {
  const status = useRestoreSession();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 5_000);
    return () => clearTimeout(t);
  }, []);
  if (status === 'unknown' && !waited) return <Splash />;
  if (status === 'signed-in') return <Navigate to="/app" replace />;
  return <Page />;
}

const FOR_GUESTS: Record<string, ComponentType> = { '/login': LoginPage, '/register': RegisterPage, '/forgot-password': ForgotPasswordPage };

/**
 * Sign-in, registration and the pages behind links in our mail. Apart from the app, so that they open fast on a slow
 * phone. A new page needs its address in guest-paths.ts and a rewrite in vercel.json.
 */
export function GuestApp() {
  const path = useLocation().pathname.toLowerCase().replace(/\/+$/, '');
  // Links from our messages must open whether or not somebody is signed in here.
  if (path === '/reset-password') return <ResetPasswordPage />;
  if (path === '/verify-email') return <VerifyEmailPage />;
  return <GuestOnly key={path} page={FOR_GUESTS[path] ?? LoginPage} />;
}
