import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useRouteError } from 'react-router';
import { Button } from '../ui';

/** Shown instead of a blank screen if a page crashes; the rest of the app keeps working. */
export function RouteError() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-20 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger"><AlertTriangle className="size-6" /></span>
      <p className="text-[16px] font-semibold">This screen ran into a problem</p>
      <p className="max-w-md text-[13px] text-ink-3">Nothing you saved is affected. Reload to try again; if it keeps happening, tell your administrator what you were doing.</p>
      <Button icon={<RefreshCw className="size-4" />} onClick={() => window.location.reload()}>Reload</Button>
    </div>
  );
}
