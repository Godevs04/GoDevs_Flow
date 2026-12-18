import clsx from 'clsx';
import { Blocks, Building2, ChevronDown, Circle, Home, LogOut, Menu, ScrollText, Search, Settings2, ShieldCheck, Users, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { tenantApi } from '../lib/api';
import { daysUntil, initials } from '../lib/format';
import { useTenant, type NavEntry } from '../lib/session';
import { Kbd } from '../ui';

/** Explicit map keeps the bundle to the icons modules actually declare. Extend when modules add nav icons. */
const NAV_ICONS: Record<string, LucideIcon> = { Home, Building2, Users, ShieldCheck, Blocks, ScrollText, Settings2 };

function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = NAV_ICONS[name] ?? Circle;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}

const MODULE_GROUP: Record<string, string> = { core: 'Administration' };

function SubscriptionBar() {
  const sub = useTenant((s) => s.session?.subscription);
  if (!sub) return null;
  if (sub.standing === 'lapsed') {
    return (
      <div role="status" className="border-b border-danger/20 bg-danger-soft px-5 py-1.5 text-[13px] text-danger">
        Your {sub.status === 'trialing' ? 'trial has ended' : 'subscription has lapsed'}. Paid modules are paused; your data is safe. Contact TeamGoDevs to renew.
      </div>
    );
  }
  if (sub.standing === 'grace') {
    return <div role="status" className="border-b border-warning/20 bg-warning-soft px-5 py-1.5 text-[13px] text-warning">Payment is overdue. Renew within the grace period to avoid interruption.</div>;
  }
  if (sub.status === 'trialing') {
    const d = daysUntil(sub.trialEndsAt);
    if (d !== null && d <= 7) return <div className="border-b border-line bg-sunken px-5 py-1.5 text-[13px] text-ink-2">Trial ends in {d} day{d === 1 ? '' : 's'}.</div>;
  }
  return null;
}

/** Ctrl/⌘+K: jump to any screen the user can open. Searches real navigation only. */
function CommandPalette({ open, onClose, items }: { open: boolean; onClose: () => void; items: NavEntry[] }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => {
    const all = [{ path: '/app', label: 'Home', icon: 'Home', permission: '', moduleId: 'core' }, ...items];
    const s = q.trim().toLowerCase();
    return s ? all.filter((i) => i.label.toLowerCase().includes(s)) : all;
  }, [q, items]);
  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);
  if (!open) return null;
  const go = (path: string) => {
    navigate(path);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="anim-fade absolute inset-0 bg-ink/25" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Go to screen" className="anim-pop relative w-full max-w-lg overflow-hidden rounded-panel border border-line bg-panel shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="size-4 text-ink-3" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, results.length - 1)));
              if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
              if (e.key === 'Enter' && results[active]) go(results[active].path);
            }}
            placeholder="Go to…"
            aria-label="Search screens"
            className="h-11 flex-1 bg-transparent outline-none placeholder:text-ink-3"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul role="listbox" className="max-h-80 overflow-y-auto p-1">
          {results.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-ink-3">No screen matches “{q}”.</li>}
          {results.map((r, i) => (
            <li key={r.path} role="option" aria-selected={i === active}>
              <button
                onMouseEnter={() => setActive(i)}
                onClick={() => go(r.path)}
                className={clsx('flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left', i === active && 'bg-brand-soft text-brand')}
              >
                <NavIcon name={r.icon} className="size-4" />
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function AppShell() {
  const session = useTenant((s) => s.session)!;
  const { branchId, setBranch, setSession } = useTenant();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => setMobileNav(false), [location.pathname]);

  const groups = useMemo(() => {
    const m = new Map<string, NavEntry[]>();
    for (const n of session.navigation) {
      const g = MODULE_GROUP[n.moduleId] ?? n.moduleId;
      m.set(g, [...(m.get(g) ?? []), n]);
    }
    return [...m.entries()];
  }, [session.navigation]);

  const signOut = async () => {
    await tenantApi.post('/auth/logout').catch(() => undefined);
    qc.clear();
    setSession(null, null);
    navigate('/login', { replace: true });
  };

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
        <div className="flex size-7 items-center justify-center rounded-md bg-brand text-[12px] font-semibold text-white">{initials(session.organization.name)}</div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{session.organization.name}</p>
          <p className="truncate text-2xs text-ink-3 capitalize">{session.subscription?.planCode ?? 'No plan'} plan</p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        <NavLink to="/app" end className={({ isActive }) => navClass(isActive)}>
          <Home className="size-4" strokeWidth={1.75} /> Home
        </NavLink>
        {groups.map(([group, items]) => (
          <div key={group} className="mt-4">
            <p className="px-2.5 pb-1 text-2xs font-medium tracking-[0.06em] text-ink-3 uppercase">{group}</p>
            {items.map((n) => (
              <NavLink key={n.path} to={n.path} className={({ isActive }) => navClass(isActive)}>
                <NavIcon name={n.icon} className="size-4" />
                {n.label}
              </NavLink>
            ))}
          </div>
        ))}
      </div>
      <button onClick={() => setPaletteOpen(true)} className="mx-2 mb-3 flex items-center gap-2 rounded-control border border-line bg-panel px-2.5 py-1.5 text-[13px] text-ink-3 hover:border-line-strong">
        <Search className="size-3.5" /> Go to…
        <span className="ml-auto flex gap-0.5">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
    </nav>
  );

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="hidden w-[236px] shrink-0 border-r border-line bg-canvas md:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="anim-fade absolute inset-0 bg-ink/25" onClick={() => setMobileNav(false)} />
          <aside className="anim-drawer relative h-full w-[260px] border-r border-line bg-canvas">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-4">
          <button className="rounded p-1.5 text-ink-2 hover:bg-sunken md:hidden" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
            {mobileNav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          {session.branches.length > 0 && (
            <label className="flex items-center gap-2 text-[13px]">
              <span className="text-ink-3">Branch</span>
              <select
                value={branchId ?? ''}
                onChange={(e) => setBranch(e.target.value)}
                className="h-8 rounded-control border border-line bg-panel px-2 font-medium hover:border-line-strong focus:border-brand focus:outline-none"
              >
                {session.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} · {b.code}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="relative ml-auto">
            <button onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} className="flex items-center gap-2 rounded-control px-1.5 py-1 hover:bg-sunken">
              <span className="flex size-7 items-center justify-center rounded-full bg-brand-soft text-[12px] font-semibold text-brand">{initials(session.user.name)}</span>
              <span className="hidden text-left sm:block">
                <span className="block text-[13px] leading-4 font-medium">{session.user.name}</span>
                <span className="block text-2xs leading-4 text-ink-3">{session.user.email}</span>
              </span>
              <ChevronDown className="size-3.5 text-ink-3" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} aria-hidden />
                <div role="menu" className="anim-pop absolute right-0 z-40 mt-1 w-52 rounded-panel border border-line bg-panel p-1 shadow-lg">
                  <button role="menuitem" onClick={signOut} className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[13px] hover:bg-sunken">
                    <LogOut className="size-4 text-ink-3" /> Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
        <SubscriptionBar />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1280px] px-5 py-5 lg:px-7">
            <Outlet />
          </div>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={session.navigation} />
    </div>
  );
}

function navClass(active: boolean) {
  return clsx(
    'flex h-8 items-center gap-2.5 rounded-control px-2.5 text-[13px] transition-colors duration-100',
    active ? 'bg-panel font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-line)]' : 'text-ink-2 hover:bg-sunken hover:text-ink',
  );
}
