import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { Blocks, Building2, CreditCard, Gauge, LifeBuoy, LogOut, ReceiptIndianRupee, ScrollText, Server } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { type z } from 'zod';
import { platformLoginSchema } from '@godevsflow/shared/schemas';
import { ApiError, platformApi } from '../lib/api';
import { initials } from '../lib/format';
import { usePlatform, type PlatformUser } from '../lib/session';
import { Button, Field, Input } from '../ui';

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
  return (
    <div className="flex h-screen overflow-hidden">
      <div className="aurora" aria-hidden />
      <aside className="glass-dark flex w-[240px] shrink-0 flex-col text-white/80">
        <div className="flex h-16 items-center gap-2.5 border-b border-white/10 px-4">
          <span className="flex size-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#f59e0b] to-[#ec4899] shadow-[0_8px_20px_-6px_rgb(236_72_153/0.8)]">
            <svg viewBox="0 0 32 32" className="size-5" aria-hidden><path d="M9 11h14M9 16h9M9 21h14" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></svg>
          </span>
          <div>
            <p className="text-[13px] font-semibold text-white">GoDevsFlow</p>
            <p className="text-2xs tracking-[0.06em] text-white/50 uppercase">Platform console</p>
          </div>
        </div>
        <nav aria-label="Platform" className="flex-1 px-2 py-3">
          {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                clsx('relative flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] transition-colors', isActive ? 'font-medium text-white' : 'text-white/60 hover:bg-white/5 hover:text-white')
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="pnav" className="absolute inset-0 rounded-[10px] bg-gradient-to-r from-[#f59e0b]/90 to-[#ec4899]/90" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
                  <n.icon className="relative size-4" strokeWidth={1.75} />
                  <span className="relative">{n.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2.5 border-t border-white/10 px-3 py-3">
          <span className="flex size-7 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-white">{initials(user.name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] text-white">{user.name}</p>
            <p className="text-2xs text-white/50">{ROLE_LABEL[user.role]}</p>
          </div>
          <button onClick={signOut} aria-label="Sign out" className="rounded p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1360px] px-6 py-6 lg:px-8">
          <Outlet />
        </div>
      </main>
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
    <div className="glass-dark relative flex min-h-screen items-center justify-center overflow-hidden px-4">
      <div className="pointer-events-none absolute -top-40 left-1/4 size-[520px] rounded-full bg-[#ec4899]/25 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-40 right-1/4 size-[520px] rounded-full bg-[#f59e0b]/20 blur-3xl" aria-hidden />
      <form onSubmit={submit} noValidate className="anim-pop relative w-full max-w-[380px] rounded-[20px] border border-white/60 bg-solid/95 p-7 shadow-[var(--shadow-lift)] backdrop-blur-xl">
        <p className="text-2xs font-medium tracking-[0.08em] text-ink-3 uppercase">TeamGoDevs · internal</p>
        <h1 className="mt-1 text-[20px] font-semibold">Platform console</h1>
        <p className="mt-1 text-[13px] text-ink-3">Authorised operators only. All actions are audited.</p>
        <div className="mt-6 flex flex-col gap-4">
          <Field label="Email" error={formState.errors.email?.message}>{(p) => <Input {...p} {...register('email')} type="email" autoComplete="username" autoFocus />}</Field>
          <Field label="Password" error={formState.errors.password?.message}>{(p) => <Input {...p} {...register('password')} type="password" autoComplete="current-password" />}</Field>
          {formState.errors.root && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{formState.errors.root.message}</p>}
          <Button type="submit" variant="primary" size="lg" loading={formState.isSubmitting}>Sign in</Button>
        </div>
      </form>
    </div>
  );
}
