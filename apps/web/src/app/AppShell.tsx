import clsx from 'clsx';
import {
  ArrowLeftRight, BadgeCheck, BadgeIndianRupee, BarChart3, Blocks, BookOpen, Boxes, Building2, CalendarCheck, CalendarClock, CalendarOff, ChefHat, ChevronDown, Circle, ClipboardPen, Inbox, Wand2,
  ClipboardCheck, ClipboardList, Contact, CookingPot, Factory, Handshake, Home, IdCard, Landmark, LayoutGrid, LineChart, LogOut, Menu, Network, Package, PackageCheck,
  Armchair, Banknote, LockKeyhole, Pill, Printer, Receipt, ReceiptIndianRupee, ScanBarcode, Scissors, ScrollText, Search, Settings2, ShieldCheck, SlidersHorizontal, Tags, Truck, Users, Wallet, Wrench, X, type LucideIcon,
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
import { daysUntil, indiaDay, initials } from '../lib/format';
import { useCan, useTenant, type NavEntry } from '../lib/session';
import { Button, Kbd, SkipLink } from '../ui';
import { CalendarDays, CalendarPlus, ChartColumn, HeartPulse, Hospital, Percent, Stethoscope, Ticket, UserRound } from 'lucide-react';
import { NotificationBell } from './modules/customize/NotificationBell';
import { CreditCard, Headset, LifeBuoy, Undo2, ShoppingCart, ChevronsUpDown, ChevronRight as Crumb, Settings } from 'lucide-react';
import { Wordmark } from '../ui/brand';
import { ConfirmEmailBar } from './account-links-pages';
import { BadgePercent, DoorOpen, PackageSearch, ShieldAlert, Star } from 'lucide-react';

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
Object.assign(NAV_ICONS, { CreditCard, Headset, LifeBuoy, Undo2, ShoppingCart, BadgePercent, ShieldAlert });

export function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = NAV_ICONS[name] ?? Circle;
  return <Icon className={className} strokeWidth={1.75} aria-hidden />;
}

/** Sidebar groups follow how a business works, not how the code is split. */
export const MODULE_GROUP: Record<string, string> = {
  pos: 'Sell', crm: 'Sell', wholesale: 'Sell', restaurant: 'Restaurant', retail: 'Boutique', pharmacy: 'Pharmacy', electronics: 'Electronics', services: 'Service desk',
  catalog: 'Stock', inventory: 'Stock', supermarket: 'Stock', purchasing: 'Buy', manufacturing: 'Production', accounting: 'Money', hrm: 'People', payroll: 'People', core: 'Administration',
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
Object.assign(NAV_ICONS, { Star, DoorOpen, PackageSearch });
/** Screens that need the whole canvas (counter, kitchen, order taking). */
const FULL_BLEED = [/^\/app\/pos/, /^\/app\/kitchen/, /^\/app\/restaurant\/order/];

function SubscriptionBar() {
  const sub = useTenant((s) => s.session?.subscription);
  const canPay = useCan()('core.subscription.manage');
  if (!sub) return null;
  const choose = (what: string) => (canPay ? <NavLink to="/app/subscription" className="font-semibold underline">{what}</NavLink> : 'The owner can choose a plan.');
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
        Your {sub.status === 'trialing' ? 'trial has ended' : 'subscription has lapsed'}. Paid modules are paused; your data is safe. {choose('Choose a plan to go on')}
      </div>
    );
  }
  if (sub.standing === 'grace') {
    return <div role="status" className="border-b border-warning/20 bg-warning-soft px-5 py-1.5 text-[13px] text-warning">Payment is overdue. <NavLink to="/app/subscription" className="font-semibold underline">Pay now</NavLink> within the grace period to avoid suspension.</div>;
  }
  if (sub.status === 'trialing') {
    const d = daysUntil(sub.trialEndsAt);
    if (d !== null && d <= 7) return <div className="border-b border-line bg-sunken px-5 py-1.5 text-[13px] text-ink-2">{d <= 0 ? 'The trial ends today.' : `Trial ends in ${d} day${d === 1 ? '' : 's'}.`} {choose('Choose a plan')}</div>;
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
    const all = [{ path: '/app', label: 'Home', icon: 'Home', permission: '', moduleId: 'core' }, ...items, { path: '/app/help', label: 'Help & support', icon: 'Headset', permission: '', moduleId: 'core' }];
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
      <div className="anim-fade absolute inset-0 bg-ink/45" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Go to screen" className="anim-pop relative w-full max-w-lg overflow-hidden mx-4 rounded-[12px] border border-line bg-solid shadow-[var(--shadow-lift)]">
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
                className={clsx('flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left', i === active && 'bg-brand-soft text-brand-strong')}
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
    <nav aria-label="Main" className="on-rail flex h-full flex-col bg-rail text-rail-ink">
      <div className="flex h-14 shrink-0 items-center px-4">
        <NavLink to="/app" aria-label="GoDevsFlow home"><Wordmark inverted className="[&_img]:size-7 [&>span>span]:text-[16px]" /></NavLink>
      </div>

      {/* Business and branch: the workspace switcher. */}
      <div className="mx-3 flex items-center gap-2.5 rounded-control bg-rail-2 p-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[6px] bg-brand-mint text-[12px] font-bold text-night" aria-hidden>{initials(session.organization.name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] leading-4 font-semibold">{session.organization.name}</p>
          {session.branches.length > 1 ? (
            <label className="relative mt-1 flex items-center">
              <span className="sr-only">Branch</span>
              <select value={branchId ?? ''} onChange={(e) => setBranch(e.target.value)} className="w-full truncate rounded-[4px] bg-transparent bg-none !pr-4 text-[12.5px] leading-4 text-rail-ink-2 hover:text-white focus-visible:text-white">
                {session.branches.map((b) => <option key={b.id} value={b.id} className="bg-solid text-ink">{b.name} · {b.code}</option>)}
              </select>
              <ChevronsUpDown className="pointer-events-none absolute right-0 size-3 text-rail-ink-2" aria-hidden />
            </label>
          ) : (
            <p className="mt-1 truncate text-[12.5px] leading-4 text-rail-ink-2">{branch ? `${branch.name} · ${branch.code}` : <span className="capitalize">{session.subscription?.planCode ?? 'No'} plan</span>}</p>
          )}
        </div>
      </div>

      <div className="rail-scroll mt-3 flex-1 overflow-y-auto px-3 pb-3">
        <SideLink to="/app" end icon="Home" label="Home" />
        {groups.map(([group, items]) => (
          <div key={group} className="mt-4">
            <p className="px-2.5 pb-1 text-[12px] font-medium text-rail-ink-2">{group}</p>
            {items.map((n) => <SideLink key={n.path} to={n.path} icon={n.icon} label={n.label} end={groups.some(([, list]) => list.some((o) => o.path.startsWith(`${n.path}/`)))} />)}
          </div>
        ))}
      </div>

      <SidebarCard />
      <div className="shrink-0 space-y-0.5 border-t border-rail-line p-3">
        <FooterLink to="/app/help" icon={<Headset className="size-[18px]" strokeWidth={1.75} aria-hidden />} label="Help & support" />
        {has('/app/support-access') && <FooterLink to="/app/support-access" icon={<LifeBuoy className="size-[18px]" strokeWidth={1.75} aria-hidden />} label="Support access" />}
        {has('/app/settings') && <FooterLink to="/app/settings" icon={<Settings className="size-[18px]" strokeWidth={1.75} aria-hidden />} label="Settings" />}
      </div>
    </nav>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <SkipLink />
      <aside className="no-print hidden w-[248px] shrink-0 md:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="anim-fade absolute inset-0 bg-ink/45" onClick={() => setMobileNav(false)} />
          <aside className="anim-drawer-left relative h-full w-[280px] max-w-[85vw]">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print relative z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-solid px-4 sm:gap-3 lg:px-6">
          <button className="flex size-9 shrink-0 items-center justify-center rounded-control border border-line text-ink-2 hover:bg-sunken pointer-coarse:size-11 md:hidden" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
            {mobileNav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <ol aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-3">
            <li className="hidden min-w-0 truncate lg:block">{session.organization.name}</li>
            {here && (
              <>
                <li aria-hidden className="hidden lg:block"><Crumb className="size-3.5" /></li>
                <li className="hidden truncate sm:block">{here.group}</li>
                <li aria-hidden className="hidden sm:block"><Crumb className="size-3.5" /></li>
                <li className="truncate">{here.sub ? <NavLink to={here.path} className="hover:text-ink">{here.label}</NavLink> : <span className="font-semibold text-ink" aria-current="page">{here.label}</span>}</li>
              </>
            )}
          </ol>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button onClick={() => setPaletteOpen(true)} aria-label="Quick search" className="flex size-9 items-center justify-center gap-2 rounded-control border border-line bg-canvas text-[13.5px] text-ink-3 transition-colors hover:border-line-strong hover:text-ink pointer-coarse:h-11 pointer-coarse:max-md:w-11 md:w-[220px] md:justify-start md:px-3 lg:w-[280px]">
              <Search className="size-4 shrink-0" aria-hidden />
              <span className="hidden md:inline">Go to any screen</span>
              <span className="ml-auto hidden rounded-[4px] border border-line-strong bg-solid px-1.5 font-mono text-2xs text-ink-3 md:inline">⌘K</span>
            </button>
            <NotificationBell />
          </div>
          <div className="relative">
            <button onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} className="flex items-center gap-2 rounded-control px-1 py-1 transition-colors hover:bg-sunken pointer-coarse:min-h-11">
              <span className="flex size-7 items-center justify-center rounded-full bg-brand text-[12px] font-semibold text-white">{initials(session.user.name)}</span>
              <span className="sr-only">{session.user.name}</span>
              <span className="hidden text-left xl:block" aria-hidden>
                <span className="block text-[13px] leading-4 font-medium">{session.user.name}</span>
                <span className="block text-2xs leading-4 text-ink-3">{session.user.email}</span>
              </span>
              <ChevronDown className="size-3.5 text-ink-3" aria-hidden />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} aria-hidden />
                <div role="menu" className="anim-pop absolute right-0 z-40 mt-1 w-60 rounded-control border border-line bg-solid p-1 shadow-[var(--shadow-lift)]">
                  <p className="mb-1 border-b border-line px-2.5 py-2 text-[13px] leading-5"><span className="block truncate font-medium">{session.user.name}</span><span className="block truncate text-ink-3">{session.user.email}</span></p>
                  <button role="menuitem" onClick={signOut} className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[13px] hover:bg-sunken">
                    <LogOut className="size-4 text-ink-3" /> Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
        <SubscriptionBar />
        <ConfirmEmailBar />
        <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto outline-none">
          {/* Only an entrance. Waiting for the old page to leave could wait for ever: the outlet already shows the new page then. */}
          <div key={location.pathname} className={clsx('anim-page', fullBleed ? 'h-full' : 'mx-auto max-w-[1440px] px-4 py-5 lg:px-6 lg:py-6')}>
            <Outlet />
          </div>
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
  const today = indiaDay();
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
      <div className="mx-3 mb-3 shrink-0 rounded-control bg-rail-2 p-3">
        <p className="flex items-center justify-between gap-2 text-[13.5px] font-semibold">
          Free trial
          <span className="rounded-[4px] bg-brand-mint px-1.5 text-[12px] text-night">{days} day{days === 1 ? '' : 's'} left</span>
        </p>
        <p className="mt-1.5 text-[12.5px] leading-[1.45] text-rail-ink-2">You&rsquo;re on the <span className="capitalize">{sub?.planCode}</span> trial. Choose a plan to keep paid modules running after it ends.</p>
        <div className="mt-2.5 flex gap-2">
          {canBill && <Button size="sm" variant="primary" className="flex-1" onClick={() => void navigate('/app/subscription')}>View plans</Button>}
          <Button size="sm" variant="ghost" className="flex-1 text-rail-ink hover:bg-rail-line hover:text-white" onClick={later}>Later</Button>
        </div>
      </div>
    );
  }
  if (!session.activeModules.includes('pos')) return null;
  return (
    <div className="mx-3 mb-3 hidden shrink-0 rounded-control bg-rail-2 px-3 py-2.5 md:block">
      <p className="flex items-center justify-between text-[12.5px] font-medium">
        Counter shortcuts
        <button onClick={later} aria-label="Hide counter shortcuts for today" className="-m-1 rounded p-1 text-rail-ink-2 hover:text-white"><X className="size-3.5" aria-hidden /></button>
      </p>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-rail-ink-2">
        {[['F2', 'Search'], ['F9', 'Pay'], ['F4', 'Hold']].map(([k, what]) => (
          <span key={k} className="flex items-center gap-1"><kbd className="rounded-[4px] border border-rail-line px-1 font-mono text-2xs text-rail-ink">{k}</kbd>{what}</span>
        ))}
      </p>
    </div>
  );
}

const railLink = (isActive: boolean) =>
  clsx('group relative flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[14px] transition-colors duration-150 pointer-coarse:h-11', isActive ? 'bg-brand font-medium text-white' : 'text-rail-ink-2 hover:bg-rail-2 hover:text-white');

function FooterLink({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <NavLink to={to} className={({ isActive }) => railLink(isActive)}>
      {icon}
      {label}
    </NavLink>
  );
}

function SideLink({ to, icon, label, end }: { to: string; icon: string; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => railLink(isActive)}>
      <NavIcon name={icon} className="size-[18px] shrink-0" />
      <span className="truncate">{label}</span>
    </NavLink>
  );
}
