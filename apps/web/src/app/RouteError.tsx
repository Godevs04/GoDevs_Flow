import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useRouteError } from 'react-router';
import { Button } from '../ui';

/** Shown instead of a blank screen if a page crashes; the rest of the app keeps working. `page`: outside the app, for any visitor. */
export function RouteError({ page = false }: { page?: boolean }) {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 px-6 text-center ${page ? 'min-h-screen justify-center bg-solid' : 'py-20'}`}>
      <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger"><AlertTriangle className="size-6" /></span>
      <h1 className="text-[16px] font-semibold">{page ? 'This page could not be opened' : 'This screen ran into a problem'}</h1>
      <p className="max-w-md text-[13px] text-ink-3">{page ? 'We may have just updated the website, or the connection was interrupted. Reload the page to try again.' : 'Nothing you saved is affected. Reload to try again.'} If it keeps happening, <a href="/contact" className="font-medium text-brand hover:underline">tell us</a> what you were doing.</p>
      <Button icon={<RefreshCw className="size-4" />} onClick={() => window.location.reload()}>Reload</Button>
    </div>
  );
}
