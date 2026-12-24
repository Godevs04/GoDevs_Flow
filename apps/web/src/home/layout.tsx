import clsx from 'clsx';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';
import { Wordmark } from '../ui/brand';

export const LINK = 'font-medium text-brand underline underline-offset-2 hover:text-brand-strong';
export const Mail = () => <a className={LINK} href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;

const LINKS = [
  ['Company', [['/about', 'About'], ['/faq', 'Questions'], ['/support', 'Support'], ['/contact', 'Contact']]],
  ['Legal', [['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/refunds', 'Refunds and cancellation'], ['/delete-account', 'Delete account']]],
] as const;

/** The same links at the end of every public page. */
export function SiteLinks({ className }: { className?: string }) {
  return (
    <div className={clsx('flex flex-col gap-y-1', className)}>
      {LINKS.map(([name, links]) => (
        <nav key={name} aria-label={name} className="flex flex-wrap gap-x-5">
          {links.map(([to, label]) => <Link key={to} to={to} className="py-1.5 hover:text-ink hover:underline pointer-coarse:py-[13px]">{label}</Link>)}
        </nav>
      ))}
    </div>
  );
}

/**
 * A public page of text. Its header offers no trial and no plans: the phone app opens some of these pages, and the
 * stores do not allow an app to lead to buying or signing up elsewhere.
 */
export function TextPage({ title, intro, updated, children }: { title: string; intro?: ReactNode; updated?: string; children: ReactNode }) {
  useEffect(() => { window.scrollTo(0, 0); }, [title]);
  return (
    <div className="flex min-h-screen flex-col bg-solid">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-[760px] items-center justify-between px-6">
          <Link to="/" aria-label="GoDevsFlow home" className="flex min-h-[44px] items-center"><Wordmark /></Link>
          <Link to="/login" className="rounded-control px-3 py-2 text-[14px] font-medium text-ink-2 hover:bg-sunken pointer-coarse:py-[12px]">Sign in</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[760px] flex-1 px-6 py-12">
        <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        {updated && <p className="mt-2 text-[13px] text-ink-3">Last updated {updated}</p>}
        {intro && <p className="mt-4 text-[16px] leading-relaxed text-ink-2">{intro}</p>}
        <div className="mt-8 flex flex-col gap-8">{children}</div>
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center justify-between gap-3 px-6 py-6 text-[13px] text-ink-3">
          <SiteLinks />
          <p>GoDevsFlow is a product of TeamGoDevs</p>
        </div>
      </footer>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-[19px] font-semibold">{title}</h2>
      <div className="mt-2 flex flex-col gap-3 text-[15px] leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

export const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="flex list-disc flex-col gap-1.5 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
);
