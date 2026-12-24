import { useEffect } from 'react';
import { refresh } from '../lib/api';
import { useTenant } from '../lib/session';

/** Finds out whether somebody is signed in here. */
export function useRestoreSession() {
  const status = useTenant((s) => s.status);
  useEffect(() => {
    if (status === 'unknown') void refresh('tenant').then((ok) => !ok && useTenant.getState().setSession(null, null));
  }, [status]);
  return status;
}

export function Splash() {
  return <div className="flex h-screen items-center justify-center text-[13px] text-ink-3" role="status">Loading your workspace…</div>;
}
