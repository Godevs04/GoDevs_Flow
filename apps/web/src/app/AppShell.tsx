import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight, BadgeCheck, BadgeIndianRupee, BarChart3, Blocks, BookOpen, Boxes, Building2, CalendarCheck, CalendarClock, CalendarOff, ChefHat, ChevronDown, Circle, ClipboardPen, Inbox, Wand2,
  ClipboardCheck, ClipboardList, Contact, CookingPot, Factory, Handshake, Home, IdCard, Landmark, LayoutGrid, LineChart, LogOut, Menu, Network, Package, PackageCheck,
  Armchair, Banknote, LockKeyhole, Pill, Printer, Receipt, ReceiptIndianRupee, ScanBarcode, Scissors, ScrollText, Search, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, Tags, Truck, Users, Wallet, Wrench, X, type LucideIcon,
  FileText,
  ConciergeBell, CalendarRange, SprayCan, BedDouble, Gauge,
  ShoppingBag, Globe, TicketPercent, FolderOpen,
} from 'lucide-react';
import { FilePenLine, FolderKanban, Hammer, HardHat, NotebookPen, PackageOpen, Scale, Sprout, Timer, Tractor, Wheat } from 'lucide-react';
import { BellRing, Car, ChartNoAxesColumn, Container, PackagePlus, ReceiptText, Route, SquareKanban } from 'lucide-react';
import { AlarmClock, Building, FilePen, GraduationCap, HandCoins, IndianRupee } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { tenantApi } from '../lib/api';
import { daysUntil, initials } from '../lib/format';
import { useTenant, type NavEntry } from '../lib/session';
import { Kbd } from '../ui';
import { CalendarDays, CalendarPlus, ChartColumn, HeartPulse, Hospital, Percent, Stethoscope, Ticket, UserRound } from 'lucide-react';
import { NotificationBell } from './modules/customize/NotificationBell';
import { CreditCard, LifeBuoy } from 'lucide-react';
import { DoorOpen, Star } from 'lucide-react';

/** Explicit map keeps the bundle to the icons modules actually declare. Extend when modules add nav icons. */
const NAV_ICONS: Record<string, LucideIcon> = {
  FileText, Home, Building2, Users, ShieldCheck, Blocks, ScrollText, Settings2, Package, Tags, Contact, Boxes, ArrowLeftRight, SlidersHorizontal, Truck, ClipboardCheck,
  Landmark, BookOpen, ReceiptIndianRupee, LineChart, ScanBarcode, Receipt, Wallet, BarChart3, Printer, Handshake, ClipboardList, PackageCheck, IdCard,
  CalendarCheck, CalendarOff, BadgeIndianRupee, LayoutGrid, ChefHat, CookingPot, Scissors, Pill, BadgeCheck, Network, Factory, Wrench, CalendarClock,
  Banknote, Armchair, LockKeyhole,
  ConciergeBell, CalendarRange, SprayCan, BedDouble, Gauge,
  Inbox, ClipboardPen, Wand2,
  SquareKanban, Car, BellRing, PackagePlus, Route, ReceiptText, Container, ChartNoAxesColumn,
  GraduationCap, CalendarDays, IndianRupee, AlarmClock, Building, FilePen, HandCoins,
  ShoppingBag, Globe, TicketPercent, FolderOpen,
};
Object.assign(NAV_ICONS, { CalendarPlus, Stethoscope, HeartPulse, Hospital, ChartColumn, CalendarDays, Ticket, UserRound, Percent });
// ---- SaaS billing & support access (platform work package) ----
Object.assign(NAV_ICONS, { CreditCard, LifeBuoy });

export function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = NAV_ICONS[name] ?? Circle;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}

/** Sidebar groups follow how a business works, not how the code is split. */
export const MODULE_GROUP: Record<string, string> = {
  pos: 'Sell', crm: 'Sell', restaurant: 'Restaurant', retail: 'Boutique', pharmacy: 'Pharmacy', electronics: 'Electronics', services: 'Service desk',
  catalog: 'Stock', inventory: 'Stock', purchasing: 'Buy', manufacturing: 'Production', accounting: 'Money', hrm: 'People', payroll: 'People', core: 'Administration',
  hotel: 'Hotel',
  ecommerce: 'Online store', documents: 'Administration',
  education: 'Education', 'real-estate': 'Real estate',
  automobile: 'Workshop', logistics: 'Transport',
};
export const GROUP_ORDER = ['Sell', 'Restaurant', 'Hotel', 'Service desk', 'Boutique', 'Pharmacy', 'Electronics', 'Stock', 'Buy', 'Production', 'Money', 'People', 'Administration'];
Object.assign(MODULE_GROUP, { healthcare: 'Clinic', salon: 'Salon' });
GROUP_ORDER.splice(GROUP_ORDER.indexOf('Service desk') + 1, 0, 'Clinic', 'Salon');
// Projects, construction and agriculture packs.
Object.assign(NAV_ICONS, { FolderKanban, Timer, HardHat, PackageOpen, NotebookPen, FilePenLine, Hammer, Sprout, Tractor, Wheat, Scale });
Object.assign(MODULE_GROUP, { projects: 'Projects', construction: 'Site', agriculture: 'Farm' });
GROUP_ORDER.splice(GROUP_ORDER.indexOf('Stock'), 0, 'Projects', 'Site', 'Farm');
GROUP_ORDER.splice(GROUP_ORDER.indexOf('Service desk'), 0, 'Workshop', 'Transport');
GROUP_ORDER.splice(GROUP_ORDER.indexOf('Administration'), 0, 'Education', 'Real estate');
GROUP_ORDER.splice(GROUP_ORDER.indexOf('Sell') + 1, 0, 'Online store');
// HR completeness: reviews and exits nav icons.
Object.assign(NAV_ICONS, { Star, DoorOpen });
/** Screens that need the whole canvas (counter, kitchen, order taking). */
const FULL_BLEED = [/^\/app\/pos/, /^\/app\/kitchen/, /^\/app\/restaurant\/order/];

function SubscriptionBar() {
  const sub = useTenant((s) => s.session?.subscription);
  if (!sub) return null;
  if (sub.status === 'suspended') {
    return (
      <div role="alert" className="border-b border-danger/20 bg-danger-soft px-5 py-1.5 text-[13px] text-danger">
        Your subscription is suspended for non-payment. Paid modules are paused; your data is safe.{' '}
        <NavLink to="/app/subscription" className="font-semibold underline">Pay the overdue invoice</NavLink> to restore access.
      </div>
    );
  }
  if (sub.standing === 'lapsed') {
    return (
      <div role="status" className="border-b border-danger/20 bg-danger-soft px-5 py-1.5 text-[13px] text-danger">
        Your {sub.status === 'trialing' ? 'trial has ended' : 'subscription has lapsed'}. Paid modules are paused; your data is safe. Contact TeamGoDevs to renew.
      </div>
    );
  }
  if (sub.standing === 'grace') {
    return <div role="status" className="border-b border-warning/20 bg-warning-soft px-5 py-1.5 text-[13px] text-warning">Payment is overdue. <NavLink to="/app/subscription" className="font-semibold underline">Pay now</NavLink> within the grace period to avoid suspension.</div>;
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
    void navigate(path);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="anim-fade absolute inset-0 bg-night/35 backdrop-blur-[3px]" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Go to screen" className="anim-pop relative w-full max-w-lg overflow-hidden rounded-[16px] border border-white/70 bg-solid shadow-[var(--shadow-lift)]">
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
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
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
    return [...m.entries()].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]));
  }, [session.navigation]);
  const fullBleed = FULL_BLEED.some((r) => r.test(location.pathname));

  const signOut = async () => {
    await tenantApi.post('/auth/logout').catch(() => undefined);
    qc.clear();
    setSession(null, null);
    void navigate('/login', { replace: true });
  };

  const sidebar = (
    <nav aria-label="Main" className="glass-dark flex h-full flex-col text-white/80">
      <div className="flex h-16 items-center gap-3 px-4">
        <div className="brand-gradient relative flex size-9 items-center justify-center rounded-[11px] text-[13px] font-bold text-white shadow-[0_8px_20px_-6px_rgb(124_77_255/0.8)]">
          {initials(session.organization.name)}
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[#14163a] bg-emerald-400" aria-hidden />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-semibold text-white">{session.organization.name}</p>
          <p className="truncate text-2xs text-white/45 capitalize">{session.subscription?.planCode ?? 'No'} plan · GoDevsFlow</p>
        </div>
      </div>
      <button onClick={() => setPaletteOpen(true)} className="mx-3 mb-2 flex items-center gap-2 rounded-[10px] border border-white/10 bg-white/[0.06] px-2.5 py-2 text-[13px] text-white/50 transition hover:bg-white/10 hover:text-white/80">
        <Search className="size-3.5" /> Jump to…
        <span className="ml-auto flex gap-0.5 font-mono text-2xs text-white/40">⌘K</span>
      </button>
      <div className="flex-1 overflow-y-auto px-2.5 pt-1 pb-4 [scrollbar-color:rgb(255_255_255/0.15)_transparent]">
        <SideLink to="/app" end icon="Home" label="Home" />
        {groups.map(([group, items]) => (
          <div key={group} className="mt-4">
            <p className="px-2.5 pb-1.5 text-[10.5px] font-semibold tracking-[0.12em] text-white/35 uppercase">{group}</p>
            {items.map((n) => <SideLink key={n.path} to={n.path} icon={n.icon} label={n.label} end={groups.some(([, list]) => list.some((o) => o.path.startsWith(`${n.path}/`)))} />)}
          </div>
        ))}
      </div>
      {session.activeModules.includes('pos') && <div className="m-3 rounded-[12px] border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-3">
        <p className="flex items-center gap-1.5 text-[12px] font-medium text-white/85"><Sparkles className="size-3.5 text-violet-300" /> Tip</p>
        <p className="mt-1 text-[11.5px] leading-4 text-white/50">Press <span className="font-mono text-white/75">F2</span> on the billing screen to jump to item search, <span className="font-mono text-white/75">F9</span> to take payment.</p>
      </div>}
    </nav>
  );

  return (
    <div className="flex h-screen overflow-hidden">
      <div className="aurora" aria-hidden />
      <aside className="hidden w-[252px] shrink-0 md:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="anim-fade absolute inset-0 bg-night/40 backdrop-blur-sm" onClick={() => setMobileNav(false)} />
          <aside className="anim-drawer relative h-full w-[270px]">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print relative z-20 flex h-14 shrink-0 items-center gap-3 border-b border-white/60 bg-white/55 px-4 backdrop-blur-xl">
          <button className="rounded p-1.5 text-ink-2 hover:bg-sunken md:hidden" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
            {mobileNav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          {session.branches.length > 0 && (
            <label className="flex items-center gap-2 text-[13px]">
              <span className="text-ink-3">Branch</span>
              <select
                value={branchId ?? ''}
                onChange={(e) => setBranch(e.target.value)}
                className="h-8 rounded-control border border-line-strong/70 bg-solid/80 px-2 font-medium hover:border-brand/40 focus:border-brand focus:outline-none"
              >
                {session.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} · {b.code}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="ml-auto"><NotificationBell /></div>
          <div className="relative">
            <button onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} className="flex items-center gap-2 rounded-control px-1.5 py-1 hover:bg-sunken">
              <span className="money-gradient flex size-8 items-center justify-center rounded-full text-[12px] font-semibold text-white shadow-sm">{initials(session.user.name)}</span>
              <span className="hidden text-left sm:block">
                <span className="block text-[13px] leading-4 font-medium">{session.user.name}</span>
                <span className="block text-2xs leading-4 text-ink-3">{session.user.email}</span>
              </span>
              <ChevronDown className="size-3.5 text-ink-3" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} aria-hidden />
                <div role="menu" className="anim-pop absolute right-0 z-40 mt-1 w-56 rounded-[12px] border border-white/70 bg-solid p-1 shadow-[var(--shadow-lift)]">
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
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
              className={fullBleed ? 'h-full' : 'mx-auto max-w-[1360px] px-5 py-6 lg:px-8'}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={session.navigation} />
    </div>
  );
}

function SideLink({ to, icon, label, end }: { to: string; icon: string; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => clsx('group relative flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] transition-colors duration-150', isActive ? 'font-medium text-white' : 'text-white/60 hover:bg-white/[0.06] hover:text-white')}>
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span layoutId="nav-active" className="absolute inset-0 rounded-[10px] bg-gradient-to-r from-[#5146e5] to-[#7c4dff] shadow-[0_8px_18px_-8px_rgb(124_77_255/0.9)]" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />
          )}
          <NavIcon name={icon} className="relative size-4 shrink-0" />
          <span className="relative truncate">{label}</span>
        </>
      )}
    </NavLink>
  );
}
