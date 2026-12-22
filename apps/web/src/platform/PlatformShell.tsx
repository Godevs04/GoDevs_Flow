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
    <div className="flex h-screen overflow-hidden bg-canvas">
      <div className="aurora" aria-hidden />
      <aside className="w-[252px] shrink-0 p-2 pr-0">
        <div className="flex h-full flex-col rounded-[18px] border border-line/70 bg-rail p-3">
          <div className="flex items-center gap-2.5 px-1">
            <img src="/brand/icon-128.png" alt="" width={32} height={32} className="size-8" draggable={false} />
            <div>
              <p className="text-[14px] leading-4 font-extrabold tracking-[-0.02em] text-night">GoDevs<span className="text-brand-bright">Flow</span></p>
              {/* Amber marks the TeamGoDevs console, so it is never mistaken for a business's own workspace. */}
              <p className="mt-1 inline-flex rounded-[5px] border border-warning/25 bg-warning-soft px-1.5 text-[10px] font-semibold tracking-[0.06em] text-warning uppercase">Platform console</p>
            </div>
          </div>
          <nav aria-label="Platform" className="mt-5 flex-1 space-y-0.5">
            {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  clsx('relative flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] transition-colors', isActive ? 'font-medium text-white' : 'text-ink-2 hover:bg-solid/80 hover:text-ink')
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && <motion.span layoutId="pnav" className="absolute inset-0 rounded-[10px] bg-ink shadow-[0_1px_2px_rgb(16_24_40/0.12)]" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
                    <n.icon className={clsx('relative size-[18px]', isActive ? 'text-white' : 'text-ink-3')} strokeWidth={1.75} />
                    <span className="relative">{n.label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2.5 rounded-[12px] border border-line bg-solid p-2">
            <span className="flex size-8 items-center justify-center rounded-[9px] bg-warning-soft text-[11px] font-bold text-warning">{initials(user.name)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] leading-4 font-medium">{user.name}</p>
              <p className="mt-0.5 text-2xs text-ink-3">{ROLE_LABEL[user.role]}</p>
            </div>
            <button onClick={signOut} aria-label="Sign out" className="rounded-[8px] p-1.5 text-ink-3 hover:bg-sunken hover:text-ink">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1400px] px-6 py-6 lg:px-8">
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
    <div className="relative flex min-h-screen items-center justify-center bg-rail px-4">
      <form onSubmit={submit} noValidate className="anim-pop relative w-full max-w-[380px] rounded-[18px] border border-line bg-solid p-7 shadow-[var(--shadow-lift)]">
        <img src="/brand/icon-128.png" alt="" width={40} height={40} className="mb-4 size-10" draggable={false} />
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
