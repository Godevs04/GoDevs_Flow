import clsx from 'clsx';
import { ArrowDown, ChevronDown, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { offerFor, pointsOf, rupees, shownPlans, trialDaysOf, type Catalog, type CatalogState } from './catalog';
import { PRICES_APPROVED, TEXT } from './content';
import { SectionHead } from './parts';
import { PlanCard } from './PlanCard';
import { COMPARISON_ID, PlanComparison } from './PlanComparison';
import { UpgradePath } from './UpgradePath';

function showComparison() {
  const title = document.getElementById(COMPARISON_ID);
  title?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  title?.focus({ preventScroll: true });
}

/** Plans, their comparison and the way from one to the next. `showPrices` is there for tests; leave it out on the page. */
export function PricingSection({ catalog, loading, failed, showPrices = PRICES_APPROVED }: CatalogState & { showPrices?: boolean }) {
  const [annual, setAnnual] = useState(false);
  const state = { catalog, loading, failed };
  const priced = showPrices && !!catalog;
  const ids = shownPlans(catalog);
  return (
    <section className="mx-auto max-w-[1200px] px-6 py-20">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <SectionHead id="pricing" eyebrow={TEXT.eyebrow} title={TEXT.title} body={TEXT.intro} />
          <p className="mt-4 flex items-start gap-2 text-[15px] leading-[22px] font-medium text-ink"><ShieldCheck className="mt-[2px] size-[18px] shrink-0 text-brand" aria-hidden /> {TEXT.reassurance(trialDaysOf(catalog))}</p>
        </div>
        {priced && (
          <div>
            <div className="glass inline-flex rounded-control p-1" role="group" aria-label="Billing period">
              {[false, true].map((a) => (
                <button key={String(a)} type="button" onClick={() => setAnnual(a)} aria-pressed={annual === a}
                  className={clsx('min-h-[44px] rounded-control px-5 text-[14px] font-medium transition-colors', annual === a ? 'bg-night text-white' : 'text-ink-2 hover:text-ink')}>
                  {a ? 'Yearly' : 'Monthly'}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[13px] text-ink-3">{TEXT.priceTerms(catalog.gstRate)}</p>
          </div>
        )}
      </div>

      <ul aria-label="Plans" aria-busy={loading} className={clsx('mt-10 grid grid-cols-1 gap-x-5 md:grid-cols-2', ids.length > 3 ? 'xl:grid-cols-4' : 'lg:grid-cols-3')}>
        {ids.map((p, i) => <PlanCard key={p} id={p} points={pointsOf(p, catalog)} wide={ids.length === 3} offer={offerFor(p, state)} annual={annual} showPrices={showPrices} delay={i * 0.05} />)}
      </ul>

      <div className="mt-3 flex justify-center">
        <button type="button" onClick={showComparison} className="inline-flex min-h-[44px] items-center gap-2 rounded-control px-4 text-[15px] font-semibold text-brand transition-colors hover:bg-brand-soft">
          {TEXT.compareButton} <ArrowDown className="size-4" aria-hidden />
        </button>
      </div>

      {priced && <AddOns catalog={catalog} annual={annual} />}

      <div className="mt-16"><PlanComparison {...state} /></div>
      <div className="mt-20"><UpgradePath ids={ids} /></div>
    </section>
  );
}

/** Modules that are sold on their own, with their published prices. */
function AddOns({ catalog, annual }: { catalog: Catalog; annual: boolean }) {
  const { plans, modules } = catalog;
  const addons = modules.filter((m) => m.priceMonthlyMinor > 0 && !(plans.length > 0 && plans.every((p) => p.includedModules.includes(m.moduleId))));
  if (!addons.length) return null;
  return (
    <details className="glass group mt-6 rounded-[12px]">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-6 py-3 font-medium [&::-webkit-details-marker]:hidden">
        <span>Add-on modules <span className="ml-1 text-[13px] font-normal text-ink-3">({addons.length})</span></span>
        <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <p className="border-t border-line px-6 pt-4 text-[13.5px] text-ink-2">{TEXT.addonsNote}</p>
      <ul className="grid grid-cols-1 gap-x-8 px-6 pt-2 pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {addons.map((m) => (
          <li key={m.moduleId} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 text-[13.5px]">
            <span>{m.name}</span>
            <span className="tabular shrink-0 font-medium">{rupees(annual ? m.priceAnnualMinor : m.priceMonthlyMinor)}<span className="text-[12px] font-normal text-ink-3"> / {annual ? 'yr' : 'mo'}</span></span>
          </li>
        ))}
      </ul>
    </details>
  );
}
