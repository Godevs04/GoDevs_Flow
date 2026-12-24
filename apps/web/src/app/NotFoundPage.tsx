import { Link } from 'react-router';
import { BrandLogo } from '../ui/brand';
import { usePageTitle } from './auth-pages';

/** For an address that leads nowhere, for example an old or mistyped link. */
export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <div className="flex min-h-screen flex-col bg-solid px-6 py-6 sm:px-12 sm:py-8">
      <Link to="/" className="self-start" aria-label="GoDevsFlow home"><BrandLogo className="h-[54px] w-auto" /></Link>
      <main className="flex flex-1 flex-col items-center justify-center py-10 text-center">
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.015em]">There is no page at this address</h1>
        <p className="mt-2 max-w-md text-ink-2">The link may be old or mistyped.</p>
        <p className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 font-medium">
          <Link to="/" className="py-2 text-brand hover:underline">Go to the homepage</Link>
          <Link to="/login" className="py-2 text-brand hover:underline">Sign in</Link>
          <Link to="/contact" className="py-2 text-brand hover:underline">Contact us</Link>
        </p>
      </main>
    </div>
  );
}
