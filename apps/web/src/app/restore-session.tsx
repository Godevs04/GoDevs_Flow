import { useEffect } from 'react';
import { refreshOutcome } from '../lib/api';
import { useTenant } from '../lib/session';
import { Button } from '../ui/controls';

/** Finds out whether somebody is signed in here. Without an answer nobody is signed out. */
export function useRestoreSession() {
  const status = useTenant((s) => s.status);
  useEffect(() => {
    if (status !== 'unknown') return;
    void refreshOutcome('tenant').then((r) => {
      if (r === 'refused') useTenant.getState().setSession(null, null);
      else if (r === 'unreachable' && useTenant.getState().status === 'unknown') useTenant.setState({ status: 'unreachable' });
    });
  }, [status]);
  return status;
}

export function Splash() {
  return <div className="flex h-screen items-center justify-center text-[13px] text-ink-3" role="status">Loading your workspace…</div>;
}

export function Unreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-2 px-6 text-center">
      <h1 className="text-lg font-semibold text-ink">Cannot reach the server</h1>
      <p className="max-w-sm text-[13px] text-ink-3">You have not been signed out. Check your connection and try again.</p>
      <Button className="mt-2" onClick={onRetry}>Try again</Button>
    </main>
  );
}
