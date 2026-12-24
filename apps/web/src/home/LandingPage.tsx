import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  ArrowRight, Boxes, Check, FileSpreadsheet, IndianRupee,
  KeyRound, Landmark, Layers, LayoutGrid, Printer, Receipt, ScrollText, ShieldCheck, Shirt, ShoppingBasket,
  Smartphone, Sparkles, Users, type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { LAUNCH_INDUSTRIES } from '@godevsflow/shared/billing';
import { INDUSTRY_LABEL } from '../lib/format';
import { API_ORIGIN } from '../lib/api';
import { BrandLogo, Wordmark } from '../ui/brand';
import { Canonical } from './Canonical';
import { LegalLinks } from './legal';
import { rupees, trialDaysOf, type Catalog, type CatalogModule as Mod } from './pricing/catalog';
import { PRICES_APPROVED } from './pricing/content';
import { FinalCta } from './pricing/FinalCta';
import { SectionHead } from './pricing/parts';
import { PlanFAQ } from './pricing/PlanFAQ';
import { PricingSection } from './pricing/PricingSection';

// ---- data ----------------------------------------------------------------------------------------------------

function useCatalog() {
  return useQuery({
    queryKey: ['public-catalog'],
    queryFn: async () => {
      const r = await fetch(`${API_ORIGIN}/api/v1/public/catalog`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5_000) });
      if (!r.ok) throw new Error(`catalogue ${r.status}`);
      return (await r.json()) as Catalog;
    },
    staleTime: 5 * 60_000,
    // A visitor should not look at an empty place for long: after about ten seconds the plans offer an email instead.
    retry: 1,
  });
}

const CATEGORY: Record<string, { label: string; blurb: string; icon: LucideIcon }> = {
  foundation: { label: 'Foundation', blurb: 'Products, customers and the records everything else builds on.', icon: Layers },
  operations: { label: 'Operations', blurb: 'The counter, the godown and the purchase desk.', icon: Boxes },
  finance: { label: 'Finance', blurb: 'Books that keep themselves as you bill and buy.', icon: Landmark },
  people: { label: 'People', blurb: 'Attendance, leave and payroll for the whole team.', icon: Users },
  industry: { label: 'Industry packs', blurb: 'The workflows that make your trade different.', icon: LayoutGrid },
  platform: { label: 'Platform', blurb: 'Documents, customisation and the tools around your data.', icon: Sparkles },
};
const CATEGORY_ORDER = ['operations', 'finance', 'people', 'industry', 'foundation', 'platform'];

const glide = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: glide(), block: 'start' });

// ---- page ----------------------------------------------------------------------------------------------------

export function LandingPage() {
  const catalog = useCatalog();
  const trialDays = trialDaysOf(catalog.data);
  useEffect(() => {
    document.title = 'GoDevsFlow — Run · Manage · Grow';
  }, []);
  return (
    <div className="relative min-h-screen overflow-x-clip">
      <Canonical />
      <div className="aurora" aria-hidden />
      <Header />
      <main className="under-header">
        <Hero trialDays={trialDays} />
        <Suite catalog={catalog.data} loading={catalog.isLoading} />
        <Industries />
        <HowBuyingWorks />
        <PricingSection catalog={catalog.data} loading={catalog.isLoading} failed={catalog.isError} />
        <Foundations />
        <PlanFAQ trialDays={trialDays} />
        <FinalCta trialDays={trialDays} />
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
    <header className={clsx('sticky top-0 z-30 transition-all duration-300', scrolled ? 'border-b border-line bg-white' : 'border-b border-transparent')}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-4 px-4 sm:gap-8 sm:px-6">
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: glide() })} aria-label="GoDevsFlow, back to top">
          <Wordmark />
        </button>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Sections">
          {nav.map(([id, label]) => (
            <button key={id} type="button" onClick={() => scrollTo(id)} className="rounded-control px-3 py-1.5 text-[13.5px] text-ink-2 transition-colors hover:bg-sunken hover:text-ink">
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link to="/login" className="rounded-control px-3 py-2 text-[13.5px] font-medium whitespace-nowrap text-ink-2 transition-colors hover:bg-sunken hover:text-ink sm:px-4">Sign in</Link>
          <Link to="/register" className="brand-gradient inline-flex items-center gap-1.5 rounded-control px-3.5 py-2 text-[13.5px] font-semibold whitespace-nowrap text-white transition-colors hover:bg-brand-strong sm:px-4">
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
    <section className="mx-auto grid grid-cols-1 max-w-[1200px] items-center gap-14 px-6 pt-14 pb-24 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
      <div>
        <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="inline-flex items-center gap-2 rounded-control border border-line-strong bg-white px-3 py-1 text-[12.5px] font-medium text-ink-2">
          <span className="size-1.5 rounded-full bg-brand-bright" /> <span className="font-semibold text-night">Run · Manage · Grow</span> <span className="hidden sm:inline"><span className="text-ink-3">—</span> business software made in India</span>
        </motion.p>
        <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="mt-5 text-[40px] leading-[1.05] font-semibold tracking-[-0.025em] text-ink sm:text-[60px]">
          Your counter, godown and books - <span className="text-gradient">kept in one place.</span>
        </motion.h1>
        <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="mt-5 max-w-[540px] text-[17px] leading-relaxed text-ink-2">
          Every bill you ring up takes the item out of stock and posts to your accounts the moment it is saved. Start with
          billing, and switch on stock, purchases, accounts and staff records when you need them — no spreadsheets in between.
        </motion.p>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="mt-8 flex flex-wrap items-center gap-3">
          <Link to="/register" className="brand-gradient inline-flex items-center gap-2 rounded-control px-6 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-brand-strong">
            Start your free trial <ArrowRight className="size-4" />
          </Link>
          <button type="button" onClick={() => scrollTo('pricing')} className="inline-flex items-center gap-2 rounded-control border border-line-strong bg-white px-6 py-3 text-[15px] font-medium text-ink transition-colors hover:bg-white">
            Compare the plans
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

      {/* The bill */}
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="glass relative rounded-[12px] p-5">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-2"><Receipt className="size-4 text-brand" /> Counter 1 · new bill</p>
          <p className="font-mono text-2xs text-ink-3">INV/MAIN/26-27/00418</p>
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
                  <motion.span initial={{ opacity: 0, scale: 0.85, rotate: -8 }} animate={{ opacity: 1, scale: 1, rotate: -4 }} exit={{ opacity: 0 }} className="rounded-[7px] border-2 border-positive/70 px-2 py-px text-2xs font-bold tracking-[0.12em] text-positive uppercase">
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
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className={clsx('glass rounded-[12px] p-4 transition-shadow duration-500', moved && 'shadow-[0_0_0_2px_rgb(14_165_160/0.45),var(--shadow-glass)]')}>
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
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }} className={clsx('glass rounded-[12px] p-4 transition-shadow duration-500', posted && 'shadow-[0_0_0_2px_rgb(0_127_76/0.4),var(--shadow-glass)]')}>
          <p className="flex items-center gap-2 text-[12px] font-semibold text-ink-2"><Landmark className="size-4 text-brand" /> Books · journal</p>
          <div className="mt-2 space-y-1 font-mono text-2xs">
            {[['Dr', 'UPI settlements', '462.00'], ['Cr', 'Sales', '440.00'], ['Cr', 'Output CGST', '11.00'], ['Cr', 'Output SGST', '11.00']].map(([side, acc, amt], i) => (
              <motion.div key={acc} initial={false} animate={{ opacity: posted ? 1 : 0.18, x: posted ? 0 : -4 }} transition={{ delay: posted ? i * 0.08 : 0 }} className="flex justify-between gap-2">
                <span className={clsx('truncate', side === 'Cr' && 'pl-3')}><span className="text-ink-3">{side}</span> {acc}</span>
                <span className="tabular">{amt}</span>
              </motion.div>
            ))}
          </div>
          <motion.p initial={false} animate={{ opacity: beat >= 4 ? 1 : 0 }} className="mt-2 flex items-center gap-1 text-2xs font-semibold text-positive">
            <Check className="size-3.5" /> Balanced
          </motion.p>
        </motion.div>
      </div>
      <p className="mt-3 text-center text-2xs text-ink-3">Illustration with example figures</p>
    </div>
  );
}

// ---- product suite (master–detail) ---------------------------------------------------------------------------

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
              className={clsx('flex items-center gap-2 rounded-control border px-4 py-2 text-[13.5px] font-medium transition-colors', c === activeCat ? 'border-night bg-night text-white' : 'border-line bg-white text-ink-2 hover:bg-white')}
            >
              <meta.icon className="size-4" /> {meta.label} <span className={clsx('text-[12px]', c === activeCat ? 'text-white/70' : 'text-ink-3')}>{list.length}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="glass mt-6 h-[360px] animate-pulse rounded-[12px]" />
      ) : !mod ? null : (
        <div className="glass mt-6 grid grid-cols-1 overflow-hidden rounded-[12px] lg:grid-cols-[340px_1fr]">
          <ul className="max-h-[440px] overflow-y-auto border-b border-line p-2 lg:border-r lg:border-b-0" role="listbox" aria-label="Modules">
            {items.map((m) => (
              <li key={m.moduleId}>
                <button
                  type="button" role="option" aria-selected={m.moduleId === mod.moduleId} onClick={() => setPicked(m.moduleId)}
                  className={clsx('flex w-full items-center justify-between gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors', m.moduleId === mod.moduleId ? 'bg-brand-soft text-brand-strong' : 'hover:bg-sunken')}
                >
                  <span className="font-medium">{m.name}</span>
                  <ArrowRight className={clsx('size-4 shrink-0 transition-colors', m.moduleId === mod.moduleId ? 'opacity-100' : 'opacity-0')} />
                </button>
              </li>
            ))}
          </ul>
          <AnimatePresence mode="wait">
            <motion.div key={mod.moduleId} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.18 }} className="flex flex-col p-7 lg:p-9">
              <span className="flex size-12 items-center justify-center rounded-[10px] bg-brand text-white">
                {(() => { const I = (CATEGORY[activeCat ?? ''] ?? CATEGORY.platform!).icon; return <I className="size-5" />; })()}
              </span>
              <h3 className="mt-5 text-[26px] font-semibold tracking-[-0.02em]">{mod.name}</h3>
              <p className="mt-2 max-w-[560px] text-[15.5px] leading-relaxed text-ink-2">{mod.description}</p>
              {mod.moduleId === 'purchasing' && <p className="mt-2 max-w-[560px] text-[14.5px] text-ink-2">Purchase orders come with Growth. Starter records what you receive and what you owe.</p>}
              <dl className="mt-7 grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <dt className="text-[13px] font-semibold text-ink-3">Included in</dt>
                  <dd className="mt-1.5 flex flex-wrap gap-1.5">
                    {plans.filter((p) => p.includedModules.includes(mod.moduleId)).map((p) => (
                      <span key={p.code} className="rounded-full bg-white border border-line-strong px-2.5 py-0.5 text-[13px] font-medium">{p.name}</span>
                    ))}
                    {!plans.some((p) => p.includedModules.includes(mod.moduleId)) && <span className="text-[13.5px] text-ink-2">Any plan, as an add-on</span>}
                  </dd>
                </div>
                {PRICES_APPROVED && <div>
                  <dt className="text-[13px] font-semibold text-ink-3">On its own</dt>
                  <dd className="mt-1.5 text-[13.5px] text-ink-2">
                    {mod.priceMonthlyMinor > 0 ? <><span className="text-[17px] font-semibold text-ink">{rupees(mod.priceMonthlyMinor)}</span> a month</> : 'Free with every plan'}
                  </dd>
                </div>}
                {mod.industries.length > 0 && !mod.industries.includes('*') && (
                  <div className="sm:col-span-2">
                    <dt className="text-[13px] font-semibold text-ink-3">Made for</dt>
                    <dd className="mt-1.5 text-[13.5px] text-ink-2">{mod.industries.map((i) => INDUSTRY_LABEL[i] ?? i).join(', ')}</dd>
                  </div>
                )}
              </dl>
              {/* A trial holds what its plan includes, so only those modules can be tried. */}
              {plans.some((p) => p.includedModules.includes(mod.moduleId)) && (
                <div className="mt-auto pt-8">
                  <Link to={`/register?plan=${plans.find((p) => p.includedModules.includes(mod.moduleId))!.code}`} className="inline-flex items-center gap-2 text-[14px] font-semibold text-brand hover:underline">
                    Try {mod.name} free <ArrowRight className="size-4" />
                  </Link>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}

// ---- industries ----------------------------------------------------------------------------------------------

const LAUNCH_ICON: LucideIcon[] = [Shirt, ShoppingBasket, Smartphone];

/** What works for any trade today, and which trades are being prepared. No pack is described before it can be bought. */
function Industries() {
  const today = ['GST billing at the counter, with returns and quotations', 'Stock by location, with batches, expiry dates and serial numbers', 'Customers, credit and dues', 'Staff logins with a role and branches for each person'];
  return (
    <section className="glass-dark py-20">
      <div className="mx-auto max-w-[1200px] px-6 text-white">
        <div id="industries" className="scroll-mt-24">
          <p className="text-[15px] font-semibold text-brand-mint">Industries</p>
          <h2 className="mt-2 max-w-[720px] text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] sm:text-[38px]">One system for shops of every kind.</h2>
          <p className="mt-3 max-w-[640px] text-[16px] leading-relaxed text-white/75">Billing, stock and customers work the same way for any trade, and you can start with them now. Packs made for particular trades are on the way.</p>
        </div>
        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.2fr]">
          <div className="flex flex-col rounded-[12px] border border-white/10 bg-white/[0.05] p-7">
            <h3 className="text-[20px] font-semibold">For any business, today</h3>
            <ul className="mt-4 space-y-2.5">
              {today.map((e) => <li key={e} className="flex items-start gap-2 text-[14.5px] text-white/80"><Check className="mt-0.5 size-4 shrink-0 text-brand-mint" /> {e}</li>)}
            </ul>
            <Link to="/register" className="mt-7 inline-flex items-center justify-center gap-2 self-start rounded-control bg-white px-5 py-2.5 text-[14px] font-semibold text-night transition-colors hover:bg-white/90">
              Start free trial <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="rounded-[12px] border border-white/10 bg-white/[0.05] p-7">
            <h3 className="text-[20px] font-semibold">In preparation</h3>
            <p className="mt-1 text-[14.5px] text-white/75">Industry packs we are working on first. They are not on sale yet.</p>
            <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {LAUNCH_INDUSTRIES.map((name, i) => {
                const I = LAUNCH_ICON[i] ?? LayoutGrid;
                return (
                  <li key={name} className="rounded-[12px] border border-white/10 bg-white/[0.04] p-4">
                    <span className="flex size-10 items-center justify-center rounded-[10px] bg-white/10"><I className="size-5" aria-hidden /></span>
                    <p className="mt-3 text-[14.5px] leading-snug font-semibold">{name}</p>
                    <p className="mt-1 text-[13px] text-white/70">Coming later</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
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
      <SectionHead id="how" eyebrow="How it works" title="From sign-up to billing in three steps." />
      <ol className="relative mt-12 grid grid-cols-1 gap-8 md:grid-cols-3">
        <div className="absolute top-6 right-[16%] left-[16%] hidden h-px bg-line-strong md:block" aria-hidden />
        {steps.map(([t, b, I], i) => (
          <motion.li key={t} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ delay: i * 0.08 }} className="relative">
            <span className="relative flex size-12 items-center justify-center rounded-full border border-line-strong bg-white text-brand"><I className="size-5" /><span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-night text-2xs font-semibold text-white">{i + 1}</span></span>
            <h3 className="mt-5 text-[19px] font-semibold tracking-[-0.01em]">{t}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">{b}</p>
          </motion.li>
        ))}
      </ol>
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
    [Receipt, 'GST done properly', 'CGST, SGST and IGST by place of supply, HSN codes and a continuous invoice series.'],
    [Printer, 'Prints like your old bills', 'Thermal and A4 layouts you design yourself, with your logo and your terms.'],
    [Users, 'Right access for each person', 'Roles and permissions for every screen, and the branches each person bills and buys at.'],
    [FileSpreadsheet, 'Take your data with you', 'Download your reports as CSV files and open them in Excel.'],
  ];
  return (
    <section className="mx-auto max-w-[1200px] px-6 py-20">
      <SectionHead id="why" eyebrow="Why GoDevsFlow" title="The parts you never see are the parts we were most careful about." />
      <dl className="mt-12 grid grid-cols-1 gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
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

function Footer() {
  return (
    <footer className="border-t border-line/70">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 py-8 text-[13px] text-ink-3">
        <BrandLogo className="h-[58px] w-auto" />
        <LegalLinks />
        <p>GoDevsFlow is a product of TeamGoDevs · © {new Date().getFullYear()}</p>
      </div>
    </footer>
  );
}
