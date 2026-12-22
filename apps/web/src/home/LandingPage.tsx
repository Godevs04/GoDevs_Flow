import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  ArrowRight, BedDouble, Boxes, Building, Car, Check, ChefHat, ChevronDown, Factory, FileSpreadsheet, GraduationCap, HardHat, IndianRupee,
  KeyRound, Landmark, Layers, LayoutGrid, Pill, Printer, Receipt, Route, ScrollText, Scissors, ShieldCheck, Shirt, ShoppingBasket,
  Smartphone, Sparkles, Sprout, Stethoscope, Store, Truck, Users, Wrench, type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { INDUSTRIES } from '@godevsflow/shared/modules';
import { INDUSTRY_LABEL } from '../lib/format';
import { BrandLogo, Wordmark } from '../ui/brand';

// ---- data ----------------------------------------------------------------------------------------------------

interface Plan {
  code: string; name: string; description: string | null;
  priceMonthlyMinor: number; priceAnnualMinor: number; setupFeeMinor: number; trialDays: number;
  usersLimit: number | null; branchesLimit: number | null; warehousesLimit: number | null; includedModules: string[];
}
interface Mod {
  moduleId: string; name: string; description: string | null; category: string | null; industries: string[];
  dependencies: string[]; priceMonthlyMinor: number; priceAnnualMinor: number;
}
interface Catalog { defaultPlan: string; plans: Plan[]; modules: Mod[] }

function useCatalog() {
  return useQuery({
    queryKey: ['public-catalog'],
    queryFn: async () => {
      const r = await fetch('/api/v1/public/catalog', { headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`catalogue ${r.status}`);
      return (await r.json()) as Catalog;
    },
    staleTime: 5 * 60_000,
  });
}

/** List prices are whole rupees in practice; show paise only when there are any. */
const rupees = (minor: number) =>
  `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const CATEGORY: Record<string, { label: string; blurb: string; icon: LucideIcon; tone: string }> = {
  foundation: { label: 'Foundation', blurb: 'Products, customers and the records everything else builds on.', icon: Layers, tone: 'from-[#007f4c] to-[#16C784]' },
  operations: { label: 'Operations', blurb: 'The counter, the godown and the purchase desk.', icon: Boxes, tone: 'from-[#0ea5a0] to-[#2f6fdc]' },
  finance: { label: 'Finance', blurb: 'Books that keep themselves as you bill and buy.', icon: Landmark, tone: 'from-[#f59e0b] to-[#ef4444]' },
  people: { label: 'People', blurb: 'Attendance, leave and payroll for the whole team.', icon: Users, tone: 'from-[#ec4899] to-[#8b5cf6]' },
  industry: { label: 'Industry packs', blurb: 'The workflows that make your trade different.', icon: LayoutGrid, tone: 'from-[#22c55e] to-[#0ea5a0]' },
  platform: { label: 'Platform', blurb: 'Documents, customisation and the tools around your data.', icon: Sparkles, tone: 'from-[#2f6fdc] to-[#00B86B]' },
};
const CATEGORY_ORDER = ['operations', 'finance', 'people', 'industry', 'foundation', 'platform'];

const INDUSTRY_ICON: Record<string, LucideIcon> = {
  restaurant: ChefHat, retail: Shirt, boutique: Scissors, supermarket: ShoppingBasket, wholesale: Truck, pharmacy: Pill,
  electronics: Smartphone, manufacturing: Factory, hotel: BedDouble, healthcare: Stethoscope, salon: Sparkles, automobile: Car,
  construction: HardHat, education: GraduationCap, logistics: Route, 'real-estate': Building, services: Wrench, agriculture: Sprout, ecommerce: Store,
};

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

// ---- page ----------------------------------------------------------------------------------------------------

export function LandingPage() {
  const catalog = useCatalog();
  useEffect(() => {
    document.title = 'GoDevsFlow — Run · Manage · Grow';
  }, []);
  return (
    <div className="relative min-h-screen overflow-x-clip">
      <div className="aurora" aria-hidden />
      <Header />
      <main>
        <Hero trialDays={catalog.data?.plans.find((p) => p.code === catalog.data?.defaultPlan)?.trialDays} />
        <Suite catalog={catalog.data} loading={catalog.isLoading} />
        <Industries catalog={catalog.data} />
        <HowBuyingWorks />
        <Pricing catalog={catalog.data} loading={catalog.isLoading} failed={catalog.isError} />
        <Foundations />
        <Faq trialDays={catalog.data?.plans.find((p) => p.code === catalog.data?.defaultPlan)?.trialDays} />
        <Closing />
      </main>
      <Footer />
    </div>
  );
}

// ---- header --------------------------------------------------------------------------------------------------

function Header() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const nav: [string, string][] = [['products', 'Products'], ['industries', 'Industries'], ['pricing', 'Pricing'], ['why', 'Why GoDevsFlow']];
  return (
    <header className={clsx('sticky top-0 z-30 transition-all duration-300', scrolled ? 'glass border-x-0 border-t-0' : 'border-b border-transparent')}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-4 px-4 sm:gap-8 sm:px-6">
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="GoDevsFlow, back to top">
          <Wordmark />
        </button>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Sections">
          {nav.map(([id, label]) => (
            <button key={id} type="button" onClick={() => scrollTo(id)} className="rounded-full px-3 py-1.5 text-[13.5px] text-ink-2 transition hover:bg-white/70 hover:text-ink">
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link to="/login" className="rounded-full px-3 py-2 text-[13.5px] font-medium whitespace-nowrap text-ink-2 transition hover:bg-white/70 hover:text-ink sm:px-4">Sign in</Link>
          <Link to="/register" className="brand-gradient inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13.5px] font-semibold whitespace-nowrap text-white shadow-[0_8px_20px_-8px_rgb(0_127_76/0.7)] transition hover:brightness-110 sm:px-4">
            <span className="sm:hidden">Free trial</span><span className="hidden sm:inline">Start free trial</span> <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
    </header>
  );
}

// ---- hero ----------------------------------------------------------------------------------------------------

function Hero({ trialDays }: { trialDays?: number }) {
  return (
    <section className="mx-auto grid max-w-[1200px] items-center gap-14 px-6 pt-14 pb-24 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
      <div>
        <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/60 px-3 py-1 text-[12.5px] font-medium text-ink-2 backdrop-blur">
          <span className="size-1.5 rounded-full bg-brand-bright" /> <span className="font-semibold text-night">Run · Manage · Grow</span> <span className="text-ink-3">—</span> business software made in India
        </motion.p>
        <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="mt-5 text-[44px] leading-[1.05] font-semibold tracking-[-0.035em] text-ink sm:text-[56px]">
          Your counter, godown and books — <span className="text-gradient">kept in one place.</span>
        </motion.h1>
        <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="mt-5 max-w-[540px] text-[17px] leading-relaxed text-ink-2">
          Every bill you ring up takes the item out of stock and posts to your accounts the moment it is saved. Start with
          billing, switch on stock, purchases, payroll or your industry&rsquo;s pack when you need them — no spreadsheets in between.
        </motion.p>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="mt-8 flex flex-wrap items-center gap-3">
          <Link to="/register" className="brand-gradient inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-semibold text-white shadow-[0_14px_30px_-12px_rgb(0_127_76/0.8)] transition hover:brightness-110">
            Start your free trial <ArrowRight className="size-4" />
          </Link>
          <button type="button" onClick={() => scrollTo('pricing')} className="inline-flex items-center gap-2 rounded-full border border-line-strong bg-white/70 px-6 py-3 text-[15px] font-medium text-ink backdrop-blur transition hover:bg-white">
            See plans and prices
          </button>
        </motion.div>
        <motion.ul initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.25 }} className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] text-ink-2">
          {[trialDays ? `${trialDays}-day free trial` : 'Free trial', 'No card needed to start', 'Pay by UPI or bank transfer'].map((t) => (
            <li key={t} className="flex items-center gap-1.5"><Check className="size-4 text-positive" /> {t}</li>
          ))}
        </motion.ul>
      </div>
      <FlowIllustration />
    </section>
  );
}

/**
 * The product's core idea shown, not claimed: one sale moves stock and posts the journal. An illustration with
 * example figures (labelled as such), animated in four beats.
 */
function FlowIllustration() {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setBeat((b) => (b + 1) % 5), 1600);
    return () => window.clearInterval(t);
  }, []);
  const paid = beat >= 1;
  const moved = beat >= 2;
  const posted = beat >= 3;
  return (
    <div className="relative mx-auto w-full max-w-[520px]" aria-label="Illustration: a sale updates stock and accounts together">
      <div className="pointer-events-none absolute -top-10 -right-10 size-72 rounded-full bg-[#00B86B]/25 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -bottom-16 -left-10 size-72 rounded-full bg-[#0ea5a0]/25 blur-3xl" aria-hidden />

      {/* The bill */}
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="glass relative rounded-[20px] p-5">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-2"><Receipt className="size-4 text-brand" /> Counter 1 · new bill</p>
          <p className="font-mono text-[11px] text-ink-3">INV/MAIN/26-27/00418</p>
        </div>
        <div className="mt-4 space-y-2 text-[13.5px]">
          {[['Toor Dal 1 kg', '2 × ₹140', '₹280.00'], ['Sunflower Oil 1 L', '1 × ₹160', '₹160.00']].map(([n, q, v]) => (
            <div key={n} className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{n} <span className="text-[12px] font-normal text-ink-3">{q}</span></span>
              <span className="tabular font-mono">{v}</span>
            </div>
          ))}
          <div className="flex justify-between border-t border-dashed border-line-strong pt-2 text-[12.5px] text-ink-3"><span>CGST 2.5% + SGST 2.5%</span><span className="tabular font-mono">₹22.00</span></div>
          <div className="flex items-center justify-between pt-1">
            <span className="flex items-center gap-3 text-[15px] font-semibold">
              Total
              <AnimatePresence>
                {paid && (
                  <motion.span initial={{ opacity: 0, scale: 0.85, rotate: -8 }} animate={{ opacity: 1, scale: 1, rotate: -4 }} exit={{ opacity: 0 }} className="rounded-[7px] border-2 border-positive/70 px-2 py-px text-[11px] font-bold tracking-[0.12em] text-positive uppercase">
                    Paid · UPI
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
            <span className="tabular font-mono text-[18px] font-semibold">₹462.00</span>
          </div>
        </div>
      </motion.div>

      <div className="relative mt-4 grid grid-cols-2 gap-4">
        {/* Stock */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className={clsx('glass rounded-[18px] p-4 transition-shadow duration-500', moved && 'shadow-[0_0_0_2px_rgb(14_165_160/0.45),var(--shadow-glass)]')}>
          <p className="flex items-center gap-2 text-[12px] font-semibold text-ink-2"><Boxes className="size-4 text-accent" /> Stock · Main store</p>
          {[['Toor Dal 1 kg', 50, 48], ['Sunflower Oil 1 L', 40, 39]].map(([n, from, to]) => (
            <div key={n as string} className="mt-2.5 flex items-baseline justify-between text-[12.5px]">
              <span className="text-ink-2">{n}</span>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={moved ? 'to' : 'from'} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 8, opacity: 0 }} className={clsx('tabular font-mono font-semibold', moved && 'text-accent')}>
                  {moved ? to : from}
                </motion.span>
              </AnimatePresence>
            </div>
          ))}
        </motion.div>

        {/* Books */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }} className={clsx('glass rounded-[18px] p-4 transition-shadow duration-500', posted && 'shadow-[0_0_0_2px_rgb(0_127_76/0.4),var(--shadow-glass)]')}>
          <p className="flex items-center gap-2 text-[12px] font-semibold text-ink-2"><Landmark className="size-4 text-brand" /> Books · journal</p>
          <div className="mt-2 space-y-1 font-mono text-[11.5px]">
            {[['Dr', 'UPI settlements', '462.00'], ['Cr', 'Sales', '440.00'], ['Cr', 'Output CGST', '11.00'], ['Cr', 'Output SGST', '11.00']].map(([side, acc, amt], i) => (
              <motion.div key={acc} initial={false} animate={{ opacity: posted ? 1 : 0.18, x: posted ? 0 : -4 }} transition={{ delay: posted ? i * 0.08 : 0 }} className="flex justify-between gap-2">
                <span className={clsx('truncate', side === 'Cr' && 'pl-3')}><span className="text-ink-3">{side}</span> {acc}</span>
                <span className="tabular">{amt}</span>
              </motion.div>
            ))}
          </div>
          <motion.p initial={false} animate={{ opacity: beat >= 4 ? 1 : 0 }} className="mt-2 flex items-center gap-1 text-[11.5px] font-semibold text-positive">
            <Check className="size-3.5" /> Balanced
          </motion.p>
        </motion.div>
      </div>
      <p className="mt-3 text-center text-[11.5px] text-ink-3">Illustration with example figures</p>
    </div>
  );
}

// ---- product suite (master–detail) ---------------------------------------------------------------------------

function SectionHead({ id, eyebrow, title, body }: { id: string; eyebrow: string; title: React.ReactNode; body?: string }) {
  return (
    <div id={id} className="scroll-mt-24">
      <p className="text-[12px] font-semibold tracking-[0.14em] text-brand uppercase">{eyebrow}</p>
      <h2 className="mt-2 max-w-[720px] text-[34px] leading-[1.12] font-semibold tracking-[-0.03em]">{title}</h2>
      {body && <p className="mt-3 max-w-[640px] text-[16px] leading-relaxed text-ink-2">{body}</p>}
    </div>
  );
}

function Suite({ catalog, loading }: { catalog?: Catalog; loading: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<string, Mod[]>();
    for (const x of catalog?.modules ?? []) m.set(x.category ?? 'platform', [...(m.get(x.category ?? 'platform') ?? []), x]);
    return CATEGORY_ORDER.filter((c) => m.has(c)).map((c) => [c, m.get(c)!] as const);
  }, [catalog]);
  const [cat, setCat] = useState<string | null>(null);
  const activeCat = cat ?? groups[0]?.[0] ?? null;
  const items = groups.find(([c]) => c === activeCat)?.[1] ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const mod = items.find((m) => m.moduleId === picked) ?? items[0];
  const plans = catalog?.plans ?? [];

  return (
    <section className="mx-auto max-w-[1200px] px-6 py-20">
      <SectionHead
        id="products"
        eyebrow="Products"
        title={<>Pick the pieces your business runs on. <span className="text-ink-3">They already talk to each other.</span></>}
        body="Each module works on the same customers, items and accounts, so nothing is typed twice and no export has to be imported somewhere else."
      />
      <div className="mt-10 flex flex-wrap gap-2" role="tablist" aria-label="Product families">
        {groups.map(([c, list]) => {
          const meta = CATEGORY[c] ?? CATEGORY.platform!;
          return (
            <button
              key={c} type="button" role="tab" aria-selected={c === activeCat}
              onClick={() => { setCat(c); setPicked(null); }}
              className={clsx('flex items-center gap-2 rounded-full border px-4 py-2 text-[13.5px] font-medium transition', c === activeCat ? 'border-transparent bg-night text-white shadow-lg' : 'border-line bg-white/60 text-ink-2 hover:bg-white')}
            >
              <meta.icon className="size-4" /> {meta.label} <span className={clsx('text-[12px]', c === activeCat ? 'text-white/50' : 'text-ink-3')}>{list.length}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="glass mt-6 h-[360px] animate-pulse rounded-[22px]" />
      ) : !mod ? null : (
        <div className="glass mt-6 grid overflow-hidden rounded-[22px] lg:grid-cols-[340px_1fr]">
          <ul className="max-h-[440px] overflow-y-auto border-b border-line p-2 lg:border-r lg:border-b-0" role="listbox" aria-label="Modules">
            {items.map((m) => (
              <li key={m.moduleId}>
                <button
                  type="button" role="option" aria-selected={m.moduleId === mod.moduleId} onClick={() => setPicked(m.moduleId)}
                  className={clsx('flex w-full items-center justify-between gap-3 rounded-[12px] px-3 py-2.5 text-left transition', m.moduleId === mod.moduleId ? 'bg-brand-soft text-brand-strong' : 'hover:bg-white/70')}
                >
                  <span className="font-medium">{m.name}</span>
                  <ArrowRight className={clsx('size-4 shrink-0 transition', m.moduleId === mod.moduleId ? 'opacity-100' : 'opacity-0')} />
                </button>
              </li>
            ))}
          </ul>
          <AnimatePresence mode="wait">
            <motion.div key={mod.moduleId} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.18 }} className="flex flex-col p-7 lg:p-9">
              <span className={clsx('flex size-12 items-center justify-center rounded-[14px] bg-gradient-to-br text-white shadow-lg', (CATEGORY[activeCat ?? ''] ?? CATEGORY.platform!).tone)}>
                {(() => { const I = (CATEGORY[activeCat ?? ''] ?? CATEGORY.platform!).icon; return <I className="size-5" />; })()}
              </span>
              <h3 className="mt-5 text-[26px] font-semibold tracking-[-0.02em]">{mod.name}</h3>
              <p className="mt-2 max-w-[560px] text-[15.5px] leading-relaxed text-ink-2">{mod.description}</p>
              <dl className="mt-7 grid gap-5 sm:grid-cols-2">
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.1em] text-ink-3 uppercase">Included in</dt>
                  <dd className="mt-1.5 flex flex-wrap gap-1.5">
                    {plans.filter((p) => p.includedModules.includes(mod.moduleId)).map((p) => (
                      <span key={p.code} className="rounded-full bg-white px-2.5 py-0.5 text-[12.5px] font-medium shadow-sm">{p.name}</span>
                    ))}
                    {!plans.some((p) => p.includedModules.includes(mod.moduleId)) && <span className="text-[13.5px] text-ink-2">Any plan, as an add-on</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.1em] text-ink-3 uppercase">On its own</dt>
                  <dd className="mt-1.5 text-[13.5px] text-ink-2">
                    {mod.priceMonthlyMinor > 0 ? <><span className="text-[17px] font-semibold text-ink">{rupees(mod.priceMonthlyMinor)}</span> a month</> : 'Free with every plan'}
                  </dd>
                </div>
                {mod.industries.length > 0 && !mod.industries.includes('*') && (
                  <div className="sm:col-span-2">
                    <dt className="text-[12px] font-semibold tracking-[0.1em] text-ink-3 uppercase">Made for</dt>
                    <dd className="mt-1.5 text-[13.5px] text-ink-2">{mod.industries.map((i) => INDUSTRY_LABEL[i] ?? i).join(', ')}</dd>
                  </div>
                )}
              </dl>
              <div className="mt-auto pt-8">
                <Link to="/register" className="inline-flex items-center gap-2 text-[14px] font-semibold text-brand hover:underline">
                  Try {mod.name} free <ArrowRight className="size-4" />
                </Link>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

// ---- industries ----------------------------------------------------------------------------------------------

function Industries({ catalog }: { catalog?: Catalog }) {
  const list = INDUSTRIES.filter((i) => i !== 'other');
  const [ind, setInd] = useState<string>('restaurant');
  const packs = (catalog?.modules ?? []).filter((m) => m.category === 'industry' && m.industries.includes(ind));
  const plans = catalog?.plans ?? [];
  const fit = plans.find((p) => packs.length > 0 && packs.every((k) => p.includedModules.includes(k.moduleId)));
  const Icon = INDUSTRY_ICON[ind] ?? LayoutGrid;
  const essentials = ['Billing counter with GST invoices', 'Stock that moves with every sale and purchase', 'Accounts that post themselves', 'Staff logins with roles for each branch'];

  return (
    <section className="relative py-20">
      <div className="glass-dark absolute inset-x-0 inset-y-0 -z-10" aria-hidden />
      <div className="pointer-events-none absolute top-10 left-1/4 -z-10 size-96 rounded-full bg-[#00B86B]/25 blur-3xl" aria-hidden />
      <div className="mx-auto max-w-[1200px] px-6 text-white">
        <div id="industries" className="scroll-mt-24">
          <p className="text-[12px] font-semibold tracking-[0.14em] text-brand-mint uppercase">Industries</p>
          <h2 className="mt-2 max-w-[720px] text-[34px] leading-[1.12] font-semibold tracking-[-0.03em]">Built around how your trade actually works.</h2>
          <p className="mt-3 max-w-[640px] text-[16px] leading-relaxed text-white/60">Choose your business. GoDevsFlow sets up the screens and steps that trade needs on top of the same billing, stock and books.</p>
        </div>
        <div className="mt-10 flex flex-wrap gap-2">
          {list.map((i) => {
            const I = INDUSTRY_ICON[i] ?? LayoutGrid;
            return (
              <button key={i} type="button" onClick={() => setInd(i)} aria-pressed={i === ind}
                className={clsx('flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] transition', i === ind ? 'border-white bg-white font-semibold text-night' : 'border-white/15 bg-white/[0.04] text-white/75 hover:bg-white/[0.1]')}>
                <I className="size-3.5" /> {INDUSTRY_LABEL[i] ?? i}
              </button>
            );
          })}
        </div>
        <AnimatePresence mode="wait">
          <motion.div key={ind} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className="mt-8 grid gap-6 rounded-[24px] border border-white/10 bg-white/[0.05] p-7 backdrop-blur lg:grid-cols-[1.2fr_1fr] lg:p-9">
            <div>
              <span className="flex size-12 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#007f4c] to-[#0ea5a0] shadow-lg"><Icon className="size-5" /></span>
              <h3 className="mt-5 text-[26px] font-semibold tracking-[-0.02em]">GoDevsFlow for {(INDUSTRY_LABEL[ind] ?? ind).toLowerCase()}</h3>
              {packs.length > 0 ? (
                <ul className="mt-4 space-y-4">
                  {packs.map((p) => (
                    <li key={p.moduleId}>
                      <p className="font-semibold">{p.name}</p>
                      <p className="mt-0.5 text-[14.5px] leading-relaxed text-white/65">{p.description}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-[14.5px] leading-relaxed text-white/65">Runs on the core billing, stock, purchase and accounts modules — no special pack needed.</p>
              )}
            </div>
            <div className="flex flex-col rounded-[18px] bg-white/[0.06] p-6">
              <p className="text-[12px] font-semibold tracking-[0.1em] text-white/45 uppercase">Always included</p>
              <ul className="mt-3 space-y-2.5">
                {essentials.map((e) => <li key={e} className="flex items-start gap-2 text-[14px] text-white/80"><Check className="mt-0.5 size-4 shrink-0 text-[#5eead4]" /> {e}</li>)}
              </ul>
              <p className="mt-6 text-[13.5px] text-white/55">
                {packs.length === 0 ? 'Any plan works.' : fit ? <>Comes with the <span className="font-semibold text-white">{fit.name}</span> plan, or add it to any plan.</> : 'Add it to any plan from inside the app.'}
              </p>
              <Link to={`/register?industry=${ind}${fit ? `&plan=${fit.code}` : ''}`} className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-semibold text-night transition hover:bg-white/90">
                Start as a {(INDUSTRY_LABEL[ind] ?? ind).toLowerCase()} <ArrowRight className="size-4" />
              </Link>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}

// ---- how buying works ----------------------------------------------------------------------------------------

function HowBuyingWorks() {
  const steps: [string, string, LucideIcon][] = [
    ['Start a free trial', 'Create your business in two short steps. No card, no sales call. Your data carries on when you subscribe.', Sparkles],
    ['Set it up your way', 'Add branches, staff and your items. Switch modules on from inside the app as each part of the business moves over.', KeyRound],
    ['Buy only what you use', 'Choose a plan and add modules from the in-app store. You see the exact amount before ordering; pay the invoice by UPI or bank transfer.', IndianRupee],
  ];
  return (
    <section className="mx-auto max-w-[1200px] px-6 py-24">
      <SectionHead id="how" eyebrow="How it works" title="From sign-up to your first bill in one sitting." />
      <ol className="relative mt-12 grid gap-8 md:grid-cols-3">
        <div className="absolute top-6 right-[16%] left-[16%] hidden h-px bg-gradient-to-r from-brand/0 via-brand/40 to-accent/0 md:block" aria-hidden />
        {steps.map(([t, b, I], i) => (
          <motion.li key={t} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ delay: i * 0.08 }} className="relative">
            <span className="relative flex size-12 items-center justify-center rounded-full bg-white text-brand shadow-[var(--shadow-glass)]"><I className="size-5" /><span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-night text-[11px] font-semibold text-white">{i + 1}</span></span>
            <h3 className="mt-5 text-[19px] font-semibold tracking-[-0.01em]">{t}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">{b}</p>
          </motion.li>
        ))}
      </ol>
    </section>
  );
}

// ---- pricing -------------------------------------------------------------------------------------------------

function Pricing({ catalog, loading, failed }: { catalog?: Catalog; loading: boolean; failed: boolean }) {
  const [annual, setAnnual] = useState(false);
  const plans = catalog?.plans ?? [];
  const names = new Map((catalog?.modules ?? []).map((m) => [m.moduleId, m.name]));
  const inEvery = new Set(plans.length ? plans[0]!.includedModules.filter((m) => plans.every((p) => p.includedModules.includes(m))) : []);
  const addons = (catalog?.modules ?? []).filter((m) => !inEvery.has(m.moduleId) && m.priceMonthlyMinor > 0);
  const limit = (n: number | null, one: string, many: string) => (n == null ? `Unlimited ${many}` : `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`);

  return (
    <section className="mx-auto max-w-[1200px] px-6 py-20">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead id="pricing" eyebrow="Pricing" title="Simple plans. Clear prices." body="All prices are in rupees and exclude GST. Every plan starts with a free trial." />
        <div className="glass inline-flex rounded-full p-1" role="group" aria-label="Billing period">
          {[false, true].map((a) => (
            <button key={String(a)} type="button" onClick={() => setAnnual(a)} aria-pressed={annual === a}
              className={clsx('rounded-full px-4 py-1.5 text-[13.5px] font-medium transition', annual === a ? 'bg-night text-white shadow' : 'text-ink-2 hover:text-ink')}>
              {a ? 'Yearly' : 'Monthly'}
            </button>
          ))}
        </div>
      </div>

      {failed ? (
        <p className="mt-10 rounded-[18px] border border-dashed border-line-strong px-6 py-8 text-center text-ink-2">Prices could not be loaded just now. Please refresh the page in a moment.</p>
      ) : loading ? (
        <div className="mt-10 grid gap-5 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="glass h-[460px] animate-pulse rounded-[22px]" />)}</div>
      ) : (
        <div className={clsx('mt-10 grid gap-5', plans.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
          {plans.map((p, i) => {
            const featured = p.code === catalog?.defaultPlan;
            const price = annual ? p.priceAnnualMinor : p.priceMonthlyMinor;
            const saving = p.priceMonthlyMinor * 12 - p.priceAnnualMinor;
            return (
              <motion.div key={p.code} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }}
                className={clsx('relative flex flex-col rounded-[22px] p-7', featured ? 'glass-dark text-white shadow-[var(--shadow-lift)]' : 'glass')}>
                {featured && <span className="absolute -top-3 left-7 rounded-full bg-gradient-to-r from-[#007f4c] to-[#0ea5a0] px-3 py-1 text-[11.5px] font-semibold text-white shadow">Recommended</span>}
                <h3 className="text-[20px] font-semibold">{p.name}</h3>
                {p.description && <p className={clsx('mt-1 text-[14px]', featured ? 'text-white/60' : 'text-ink-2')}>{p.description}</p>}
                <p className="mt-6 flex items-baseline gap-1.5">
                  <span className="tabular text-[38px] font-semibold tracking-[-0.03em]">{rupees(price)}</span>
                  <span className={clsx('text-[14px]', featured ? 'text-white/55' : 'text-ink-3')}>/ {annual ? 'year' : 'month'}</span>
                </p>
                <p className={clsx('mt-1 h-5 text-[12.5px]', featured ? 'text-[#5eead4]' : 'text-positive')}>{annual && saving > 0 ? `${rupees(saving)} less than paying monthly` : ''}</p>
                <Link to={`/register?plan=${p.code}`}
                  className={clsx('mt-5 inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-semibold transition', featured ? 'bg-white text-night hover:bg-white/90' : 'brand-gradient text-white hover:brightness-110')}>
                  Start {p.trialDays}-day free trial
                </Link>
                <ul className={clsx('mt-7 space-y-2.5 border-t pt-6 text-[14px]', featured ? 'border-white/10 text-white/80' : 'border-line text-ink-2')}>
                  {[limit(p.usersLimit, 'user', 'users'), limit(p.branchesLimit, 'branch', 'branches'), limit(p.warehousesLimit, 'stock location', 'stock locations')].map((t) => (
                    <li key={t} className="flex gap-2"><Check className={clsx('mt-0.5 size-4 shrink-0', featured ? 'text-[#5eead4]' : 'text-positive')} /> {t}</li>
                  ))}
                  {p.includedModules.length > 0 && (
                    <li className="flex gap-2"><Check className={clsx('mt-0.5 size-4 shrink-0', featured ? 'text-[#5eead4]' : 'text-positive')} />
                      <span>{p.includedModules.length > 8 ? `${p.includedModules.length} modules, including every industry pack` : p.includedModules.map((m) => names.get(m) ?? m).join(', ')}</span>
                    </li>
                  )}
                  {p.setupFeeMinor > 0 && <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 opacity-50" /> One-time setup {rupees(p.setupFeeMinor)}</li>}
                </ul>
              </motion.div>
            );
          })}
        </div>
      )}

      {addons.length > 0 && (
        <details className="glass group mt-6 rounded-[18px]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4 font-medium">
            <span>Add-on modules <span className="ml-1 text-[13px] font-normal text-ink-3">({addons.length}) — add any of these to a plan from inside the app</span></span>
            <ChevronDown className="size-4 transition group-open:rotate-180" />
          </summary>
          <ul className="grid gap-x-8 border-t border-line px-6 py-4 sm:grid-cols-2 lg:grid-cols-3">
            {addons.map((m) => (
              <li key={m.moduleId} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 text-[13.5px] last:border-b-0">
                <span>{m.name}</span>
                <span className="tabular shrink-0 font-medium">{rupees(annual ? m.priceAnnualMinor : m.priceMonthlyMinor)}<span className="text-[12px] font-normal text-ink-3"> / {annual ? 'yr' : 'mo'}</span></span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// ---- why ----------------------------------------------------------------------------------------------------

function Foundations() {
  const facts: [LucideIcon, string, string][] = [
    [IndianRupee, 'Exact to the paisa', 'Every amount is stored as whole paise. Totals, GST and balances never drift by a rounding error.'],
    [Landmark, 'Books that must balance', 'A journal whose debits and credits differ is refused by the database itself, not just the screen.'],
    [ShieldCheck, 'Your data stays yours', 'Each business is walled off inside the database. Another account cannot read or change it, even by mistake.'],
    [ScrollText, 'A record of every change', 'The audit log shows who changed what and when. Posted entries are reversed, never quietly edited.'],
    [Receipt, 'GST done properly', 'CGST, SGST and IGST by place of supply, HSN summaries and a continuous invoice series.'],
    [Printer, 'Prints like your old bills', 'Thermal and A4 layouts you design yourself, with your logo and your terms.'],
    [Users, 'Right access for each person', 'Roles and permissions for every screen, limited to the branches each person works at.'],
    [FileSpreadsheet, 'Take your data with you', 'Export lists and reports to CSV whenever you want them.'],
  ];
  return (
    <section className="mx-auto max-w-[1200px] px-6 py-20">
      <SectionHead id="why" eyebrow="Why GoDevsFlow" title="The parts you never see are the parts we were most careful about." />
      <dl className="mt-12 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map(([I, t, b], i) => (
          <motion.div key={t} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: (i % 4) * 0.05 }}>
            <dt className="flex items-center gap-2.5 font-semibold"><span className="flex size-8 items-center justify-center rounded-[10px] bg-brand-soft text-brand"><I className="size-4" /></span>{t}</dt>
            <dd className="mt-2 text-[14px] leading-relaxed text-ink-2">{b}</dd>
          </motion.div>
        ))}
      </dl>
    </section>
  );
}

function Faq({ trialDays }: { trialDays?: number }) {
  const qa: [string, string][] = [
    ['How does the free trial work?', `You get ${trialDays ? `${trialDays} days` : 'a free trial period'} on the plan you choose, with no card. Everything you enter stays when you subscribe. If the trial ends before you subscribe, your records are kept and paid modules pause until you do.`],
    ['How do I pay?', 'Inside the app, under Subscription & billing. Each order becomes an invoice; pay it by UPI or bank transfer quoting the invoice number and enter the reference. TeamGoDevs confirms it, usually within one working day.'],
    ['Can I add or remove modules later?', 'Yes. The Modules screen shows each module’s price and exactly what adding it costs today before you order. Switching a module off hides it but never deletes its records.'],
    ['Can I cancel?', 'Yes, from Subscription & billing. The cancellation takes effect at the end of the period you have paid for, and you can change your mind until then.'],
    ['Do you support more than one branch?', 'Yes. Each branch has its own stock, invoice series and staff access, and the books come together for the whole business. Plans differ in how many branches they include.'],
    ['Can we run it on our own server?', 'The Enterprise plan includes the option of a dedicated deployment for your business alone.'],
  ];
  return (
    <section className="mx-auto max-w-[880px] px-6 py-20">
      <SectionHead id="faq" eyebrow="Questions" title="Before you start" />
      <div className="mt-8 divide-y divide-line rounded-[20px] border border-line bg-white/55 backdrop-blur">
        {qa.map(([q, a]) => (
          <details key={q} className="group px-6 py-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-medium">
              {q} <ChevronDown className="size-4 shrink-0 text-ink-3 transition group-open:rotate-180" />
            </summary>
            <p className="mt-3 text-[14.5px] leading-relaxed text-ink-2">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="mx-auto max-w-[1200px] px-6 pb-24">
      <div className="glass-dark relative overflow-hidden rounded-[28px] px-8 py-14 text-center text-white sm:px-16">
        <div className="pointer-events-none absolute -top-24 -left-10 size-80 rounded-full bg-[#00B86B]/40 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -right-10 -bottom-24 size-80 rounded-full bg-[#0ea5a0]/35 blur-3xl" aria-hidden />
        <h2 className="relative mx-auto max-w-[640px] text-[34px] leading-[1.12] font-semibold tracking-[-0.03em]">Close the spreadsheet. Open the counter.</h2>
        <p className="relative mx-auto mt-3 max-w-[520px] text-[16px] text-white/60">Set up your business today and ring up your first bill before the shutters come down.</p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/register" className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-[15px] font-semibold text-night transition hover:bg-white/90">Start free trial <ArrowRight className="size-4" /></Link>
          <Link to="/login" className="inline-flex items-center gap-2 rounded-full border border-white/25 px-6 py-3 text-[15px] font-medium text-white transition hover:bg-white/10">Sign in</Link>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line/70">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-8 text-[13px] text-ink-3">
        <BrandLogo className="h-[58px] w-auto" />
        <p>GoDevsFlow is a product of TeamGoDevs · © {new Date().getFullYear()}</p>
      </div>
    </footer>
  );
}
