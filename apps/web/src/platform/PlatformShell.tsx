import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Blocks, Building2, CreditCard, Gauge, LifeBuoy, LogOut, Menu, ReceiptIndianRupee, ScrollText, Server } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { type z } from 'zod';
import { platformLoginSchema } from '@godevsflow/shared/schemas';
import { ApiError, platformApi } from '../lib/api';
import { initials } from '../lib/format';
import { usePlatform, type PlatformUser } from '../lib/session';
import { Button, Field, Input, SkipLink } from '../ui';

const NAV = [
  { to: '/platform-admin', label: 'Overview', icon: Gauge, end: true },
  { to: '/platform-admin/tenants', label: 'Tenants', icon: Building2 },
  { to: '/platform-admin/plans', label: 'Plans & pricing', icon: CreditCard },
  { to: '/platform-admin/modules', label: 'Module catalogue', icon: Blocks },
  { to: '/platform-admin/billing', label: 'Billing', icon: ReceiptIndianRupee },
  { to: '/platform-admin/support', label: 'Support access', icon: LifeBuoy },
  { to: '/platform-admin/deployments', label: 'Deployments', icon: Server },
  { to: '/platform-admin/audit', label: 'Platform audit', icon: ScrollText, roles: ['super_admin'] },
];

export const ROLE_LABEL: Record<PlatformUser['role'], string> = { super_admin: 'Super admin', operator: 'Operator', support: 'Support' };

export function PlatformShell() {
  const user = usePlatform((s) => s.user)!;
  const setUser = usePlatform((s) => s.setUser);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const signOut = async () => {
    await platformApi.post('/auth/logout').catch(() => undefined);
    qc.clear();
    setUser(null, null);
    void navigate('/platform-admin/login', { replace: true });
  };
  const [mobileNav, setMobileNav] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMobileNav(false), [pathname]);

  const sidebar = (
    <div className="on-rail flex h-full flex-col bg-rail text-rail-ink">
      <div className="flex items-center gap-2.5 px-4 pt-4">
        <img src="/brand/icon-128.png" alt="" width={32} height={32} className="size-8" draggable={false} />
        <div>
          <p className="text-[16px] leading-5 font-bold">GoDevs<span className="text-brand-mint">Flow</span></p>
          {/* Amber marks the TeamGoDevs console, so it is never mistaken for a business's own workspace. */}
          <p className="mt-1 inline-flex rounded-[4px] bg-[#fbbf24] px-1.5 text-2xs leading-[18px] font-semibold text-night">Platform console</p>
        </div>
      </div>
      <nav aria-label="Platform" className="rail-scroll mt-5 flex-1 space-y-0.5 overflow-y-auto px-3">
        {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              clsx('flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[14px] transition-colors duration-150 pointer-coarse:h-11', isActive ? 'bg-[#fbbf24] font-semibold text-night' : 'text-rail-ink-2 hover:bg-rail-2 hover:text-white')
            }
          >
            <n.icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
            {n.label}
          </NavLink>
        ))}
      </nav>
      <div className="flex items-center gap-2.5 border-t border-rail-line p-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rail-2 text-[12px] font-bold" aria-hidden>{initials(user.name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] leading-4 font-medium">{user.name}</p>
          <p className="mt-0.5 text-2xs text-rail-ink-2">{ROLE_LABEL[user.role]}</p>
        </div>
        <button onClick={signOut} aria-label="Sign out" className="flex size-9 items-center justify-center rounded-control text-rail-ink-2 transition-colors hover:bg-rail-2 hover:text-white pointer-coarse:size-11">
          <LogOut className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <SkipLink />
      <aside className="no-print hidden w-[248px] shrink-0 md:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden" onKeyDown={(e) => e.key === 'Escape' && setMobileNav(false)}>
          <div className="anim-fade absolute inset-0 bg-ink/45" onClick={() => setMobileNav(false)} aria-hidden />
          <aside className="anim-drawer-left relative h-full w-[280px] max-w-[85vw]">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-3 border-b border-line bg-solid px-4 md:hidden">
          <button onClick={() => setMobileNav(true)} aria-label="Open navigation" className="flex size-11 items-center justify-center rounded-control border border-line text-ink-2 hover:bg-sunken"><Menu className="size-5" aria-hidden /></button>
          <span className="font-semibold">Platform console</span>
        </header>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto outline-none">
          <div className="mx-auto max-w-[1440px] px-4 py-5 lg:px-6 lg:py-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

type LoginValues = z.input<typeof platformLoginSchema>;

export function PlatformLoginPage() {
  const setUser = usePlatform((s) => s.setUser);
  const navigate = useNavigate();
  const { register, handleSubmit, formState, setError } = useForm<LoginValues>({ resolver: zodResolver(platformLoginSchema), defaultValues: { email: '', password: '' } });
  const submit = handleSubmit(async (v) => {
    try {
      const res = await platformApi.post<{ accessToken: string; user: PlatformUser }>('/auth/login', v);
      setUser(res.accessToken, res.user);
      void navigate('/platform-admin', { replace: true });
    } catch (e) {
      setError('root', { message: e instanceof ApiError ? e.message : 'Sign-in failed' });
    }
  });
  return (
    <main className="relative flex min-h-screen items-center justify-center bg-rail px-4">
      <form onSubmit={submit} noValidate className="anim-pop relative w-full max-w-[380px] rounded-[12px] bg-solid p-7">
        <img src="/brand/icon-128.png" alt="" width={40} height={40} className="mb-4 size-10" draggable={false} />
        <p className="text-[13px] font-medium text-ink-3">TeamGoDevs · internal</p>
        <h1 className="mt-1 text-[24px] font-semibold">Platform console</h1>
        <p className="mt-1 text-[13px] text-ink-3">Authorised operators only. All actions are audited.</p>
        <div className="mt-6 flex flex-col gap-4">
          <Field label="Email" error={formState.errors.email?.message}>{(p) => <Input {...p} {...register('email')} type="email" autoComplete="username" autoFocus />}</Field>
          <Field label="Password" error={formState.errors.password?.message}>{(p) => <Input {...p} {...register('password')} type="password" autoComplete="current-password" />}</Field>
          {formState.errors.root && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{formState.errors.root.message}</p>}
          <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>Sign in</Button>
        </div>
      </form>
    </main>
  );
}
