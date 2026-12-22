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
import { Button, Kbd } from '../ui';
import { CalendarDays, CalendarPlus, ChartColumn, HeartPulse, Hospital, Percent, Stethoscope, Ticket, UserRound } from 'lucide-react';
import { NotificationBell } from './modules/customize/NotificationBell';
import { CreditCard, LifeBuoy, ChevronsUpDown, ChevronRight as Crumb, Keyboard, Settings } from 'lucide-react';
import { Wordmark } from '../ui/brand';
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
      <div className="anim-fade absolute inset-0 bg-[#0f172a]/30" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Go to screen" className="anim-pop relative w-full max-w-lg overflow-hidden rounded-[16px] border border-line bg-solid shadow-[var(--shadow-lift)]">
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
                className={clsx('flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left', i === active && 'bg-sunken text-ink')}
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

  // Where am I: the navigation entry with the longest matching path, and its sidebar group.
  const here = useMemo(() => {
    const p = location.pathname;
    const hit = [...session.navigation].sort((x, y) => y.path.length - x.path.length).find((n) => p === n.path || p.startsWith(`${n.path}/`));
    return hit ? { group: MODULE_GROUP[hit.moduleId] ?? hit.moduleId, label: hit.label, path: hit.path, sub: p !== hit.path } : null;
  }, [location.pathname, session.navigation]);
  const has = (path: string) => session.navigation.some((n) => n.path === path);
  const branch = session.branches.find((b) => b.id === branchId) ?? session.branches[0];

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col rounded-[18px] border border-line/70 bg-rail p-3">
      <div className="flex h-9 items-center justify-between px-1">
        <NavLink to="/app" aria-label="GoDevsFlow home"><Wordmark className="[&_img]:size-7 [&>span>span]:text-[15.5px]" /></NavLink>
      </div>

      {/* Business and branch: the workspace switcher. */}
      <div className="mt-3 flex items-center gap-2.5 rounded-[12px] border border-line bg-solid p-2 shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-brand-soft text-[12px] font-bold text-brand">{initials(session.organization.name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] leading-4 font-semibold">{session.organization.name}</p>
          {session.branches.length > 1 ? (
            <label className="relative mt-0.5 flex items-center">
              <span className="sr-only">Branch</span>
              <select value={branchId ?? ''} onChange={(e) => setBranch(e.target.value)} className="w-full cursor-pointer truncate bg-transparent bg-none !pr-4 text-[11.5px] leading-4 text-ink-3 outline-none hover:text-ink focus-visible:text-ink">
                {session.branches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.code}</option>)}
              </select>
              <ChevronsUpDown className="pointer-events-none absolute right-0 size-3 text-ink-3" aria-hidden />
            </label>
          ) : (
            <p className="mt-0.5 truncate text-[11.5px] leading-4 text-ink-3">{branch ? `${branch.name} · ${branch.code}` : <span className="capitalize">{session.subscription?.planCode ?? 'No'} plan</span>}</p>
          )}
        </div>
      </div>

      <button onClick={() => setPaletteOpen(true)} className="mt-2 flex h-9 items-center gap-2 rounded-[10px] border border-line bg-solid px-2.5 text-[13px] text-ink-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition hover:text-ink-2">
        <Search className="size-4" /> Quick search
        <span className="ml-auto rounded-[5px] bg-sunken px-1.5 font-mono text-2xs text-ink-3">⌘K</span>
      </button>

      <div className="-mx-1 mt-3 flex-1 overflow-y-auto px-1 pb-3">
        <SideLink to="/app" end icon="Home" label="Home" />
        {groups.map(([group, items]) => (
          <div key={group} className="mt-4">
            <p className="px-2.5 pb-1 text-[11.5px] font-medium text-ink-3">{group}</p>
            {items.map((n) => <SideLink key={n.path} to={n.path} icon={n.icon} label={n.label} end={groups.some(([, list]) => list.some((o) => o.path.startsWith(`${n.path}/`)))} />)}
          </div>
        ))}
      </div>

      <SidebarCard />
      <div className="mt-2 space-y-0.5 border-t border-line pt-2">
        {has('/app/support-access') && <FooterLink to="/app/support-access" icon={<LifeBuoy className="size-[18px]" strokeWidth={1.75} />} label="Support" />}
        {has('/app/settings') && <FooterLink to="/app/settings" icon={<Settings className="size-[18px]" strokeWidth={1.75} />} label="Settings" />}
      </div>
    </nav>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <div className="aurora" aria-hidden />
      <aside className="hidden w-[264px] shrink-0 p-2 pr-0 md:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="anim-fade absolute inset-0 bg-[#0f172a]/30" onClick={() => setMobileNav(false)} />
          <aside className="anim-drawer relative h-full w-[280px] p-2">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print relative z-20 flex h-14 shrink-0 items-center gap-3 px-4 lg:px-8">
          <button className="flex size-9 items-center justify-center rounded-[10px] border border-line text-ink-2 hover:bg-sunken md:hidden" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
            {mobileNav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <ol aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink-3">
            <li className="flex min-w-0 items-center gap-1.5">
              <span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-brand-soft text-[9px] font-bold text-brand">{initials(session.organization.name).slice(0, 1)}</span>
              <span className="truncate">{session.organization.name}</span>
            </li>
            {here && (
              <>
                <li aria-hidden><Crumb className="size-3.5" /></li>
                <li className="hidden truncate sm:block">{here.group}</li>
                <li aria-hidden className="hidden sm:block"><Crumb className="size-3.5" /></li>
                <li className="truncate">{here.sub ? <NavLink to={here.path} className="hover:text-ink">{here.label}</NavLink> : <span className="font-medium text-ink-2" aria-current="page">{here.label}</span>}</li>
              </>
            )}
          </ol>
          <div className="ml-auto flex items-center gap-2"><NotificationBell /></div>
          <div className="relative">
            <button onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} className="flex items-center gap-2 rounded-[10px] border border-line px-1.5 py-1 hover:bg-sunken">
              <span className="flex size-7 items-center justify-center rounded-[8px] bg-ink text-[11px] font-semibold text-white">{initials(session.user.name)}</span>
              <span className="hidden text-left sm:block">
                <span className="block text-[12.5px] leading-4 font-medium">{session.user.name}</span>
                <span className="block text-2xs leading-4 text-ink-3">{session.user.email}</span>
              </span>
              <ChevronDown className="size-3.5 text-ink-3" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} aria-hidden />
                <div role="menu" className="anim-pop absolute right-0 z-40 mt-1 w-56 rounded-[12px] border border-line bg-solid p-1 shadow-[var(--shadow-lift)]">
                  <button role="menuitem" onClick={signOut} className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[13px] hover:bg-sunken">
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
              className={fullBleed ? 'h-full' : 'mx-auto max-w-[1400px] px-4 pt-2 pb-8 lg:px-8'}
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

/**
 * The card above Support/Settings, like a workspace assistant panel: the trial countdown when the business is
 * on a trial (the one thing an owner must act on), otherwise the billing-counter shortcuts. "Later" hides it
 * for the day.
 */
function SidebarCard() {
  const session = useTenant((s) => s.session)!;
  const navigate = useNavigate();
  const today = new Date().toISOString().slice(0, 10);
  const [hidden, setHidden] = useState(() => localStorage.getItem('gdf.sidecard') === today);
  if (hidden) return null;
  const later = () => {
    localStorage.setItem('gdf.sidecard', today);
    setHidden(true);
  };
  const sub = session.subscription;
  const days = sub?.status === 'trialing' ? daysUntil(sub.trialEndsAt) : null;
  const canBill = session.navigation.some((n) => n.path === '/app/subscription');
  if (days !== null && days >= 0) {
    return (
      <div className="rounded-[14px] border border-line bg-solid p-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          <span className="flex size-6 items-center justify-center rounded-[7px] bg-brand text-white"><Sparkles className="size-3.5" /></span>
          Free trial
          <span className="ml-auto flex items-center gap-1 text-[11.5px] font-medium text-positive"><span className="size-1.5 rounded-full bg-positive" />{days} day{days === 1 ? '' : 's'} left</span>
        </p>
        <p className="mt-2 text-[12px] leading-[1.45] text-ink-2">You&rsquo;re on the <span className="capitalize">{sub?.planCode}</span> trial. Choose a plan to keep paid modules running after it ends.</p>
        <div className="mt-3 flex gap-2">
          {canBill && <Button size="sm" variant="primary" className="flex-1" onClick={() => void navigate('/app/subscription')}>View plans</Button>}
          <Button size="sm" className="flex-1" onClick={later}>Later</Button>
        </div>
      </div>
    );
  }
  if (!session.activeModules.includes('pos')) return null;
  return (
    <div className="rounded-[14px] border border-line bg-solid p-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <span className="flex size-6 items-center justify-center rounded-[7px] bg-ink text-white"><Keyboard className="size-3.5" /></span>
        Counter shortcuts
      </p>
      <p className="mt-2 text-[12px] leading-[1.5] text-ink-2"><Kbd>F2</Kbd> item search · <Kbd>F9</Kbd> take payment · <Kbd>F4</Kbd> hold the bill</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="primary" className="flex-1" onClick={() => void navigate('/app/pos')}>New bill</Button>
        <Button size="sm" className="flex-1" onClick={later}>Later</Button>
      </div>
    </div>
  );
}

function FooterLink({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <NavLink to={to} className={({ isActive }) => clsx('flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] transition-colors', isActive ? 'bg-solid font-medium text-ink shadow-[0_1px_2px_rgb(16_24_40/0.06)]' : 'text-ink-2 hover:bg-solid/70 hover:text-ink')}>
      <span className="text-ink-3">{icon}</span>
      {label}
    </NavLink>
  );
}

function SideLink({ to, icon, label, end }: { to: string; icon: string; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => clsx('group relative flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] transition-colors duration-150', isActive ? 'font-medium text-white' : 'text-ink-2 hover:bg-solid/80 hover:text-ink')}>
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span layoutId="nav-active" className="absolute inset-0 rounded-[10px] bg-brand shadow-[0_1px_2px_rgb(16_24_40/0.12),inset_0_1px_0_rgb(255_255_255/0.12)]" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />
          )}
          <NavIcon name={icon} className={clsx('relative size-[18px] shrink-0', isActive ? 'text-white' : 'text-ink-3 group-hover:text-ink-2')} />
          <span className="relative truncate">{label}</span>
        </>
      )}
    </NavLink>
  );
}
