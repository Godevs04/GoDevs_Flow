import clsx from 'clsx';
import { Check, Clock, Handshake } from 'lucide-react';
import { motion } from 'motion/react';
import { rupees, type CatalogPlan, type Offer } from './catalog';
import { PLANS, TEXT, type PlanId } from './content';
import { PLAN_ICON } from './parts';
import { PlanAction } from './PlanAction';

const count = (n: number | null, one: string, many: string) => (n == null ? `Unlimited ${many}` : `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`);
const limits = (p: CatalogPlan) => [count(p.usersLimit, 'user', 'users'), count(p.branchesLimit, 'branch', 'branches'), count(p.warehousesLimit, 'stock location', 'stock locations')].join(', ');

/** Its parts are rows of the parent's grid (subgrid), so that prices, buttons and lists line up across the cards. */
export function PlanCard({ id, offer, annual, showPrices, delay = 0 }: { id: PlanId; offer: Offer; annual: boolean; showPrices: boolean; delay?: number }) {
  const plan = PLANS[id];
  const Icon = PLAN_ICON[id];
  const dark = id === 'enterprise';
  const main = id === 'growth';
  const soon = plan.sale === 'soon';
  const published = showPrices && plan.sale === 'trial' && offer.state === 'open' ? offer.plan : undefined;
  const points = [...(published ? [{ text: limits(published), note: undefined, later: false }] : []), ...plan.points];

  return (
    <motion.li
      initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ delay, duration: 0.3 }}
      aria-labelledby={`plan-${id}`}
      className={clsx(
        'row-span-6 mb-5 grid grid-rows-subgrid gap-y-0 rounded-[12px] border p-6',
        dark && 'glass-dark on-rail border-night text-white',
        main && 'border-brand bg-white shadow-[0_0_0_1px_var(--color-brand),0_18px_40px_-24px_rgb(8_35_39/0.45)]',
        soon && 'border-dashed border-line-strong bg-sunken/60',
        !dark && !main && !soon && 'border-line bg-white',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className={clsx('flex size-[40px] items-center justify-center rounded-[10px]', dark ? 'bg-white/10 text-brand-mint' : main ? 'bg-brand text-white' : soon ? 'border border-line-strong bg-white text-ink-2' : 'bg-brand-soft text-brand')}>
          <Icon className="size-[20px]" aria-hidden />
        </span>
        <span className={clsx('inline-flex items-center gap-1.5 rounded-[5px] px-2 py-1 text-[12.5px] leading-[16px] font-medium', dark ? 'bg-white/10 text-white' : main ? 'bg-brand-soft text-brand-strong' : soon ? 'border border-line-strong bg-white text-ink-2' : 'bg-sunken text-ink-2')}>
          {soon && <Clock className="size-[13px]" aria-hidden />}{plan.tag}
        </span>
      </div>

      <div className="mt-5">
        <h3 id={`plan-${id}`} className="text-[22px] leading-tight font-semibold tracking-[-0.01em]">{plan.name}</h3>
        <p className={clsx('mt-1.5 text-[14.5px] leading-[21px]', dark ? 'text-white/75' : 'text-ink-2')}>{plan.audience}</p>
      </div>

      <div className={clsx('mt-5 border-t pt-4', dark ? 'border-white/15' : 'border-line')}>
        <Price id={id} offer={offer} published={published} annual={annual} showPrices={showPrices} />
      </div>

      <div className="mt-4"><PlanAction id={id} offer={offer} tone={dark ? 'onDark' : main ? 'solid' : 'outline'} /></div>

      <div className="mt-6">
        <p className="text-[13.5px] font-semibold">{plan.listTitle}</p>
        <ul className={clsx('mt-3 space-y-2.5 text-[14px] leading-[20px]', dark ? 'text-white/85' : 'text-ink-2')}>
          {points.map((p) => {
            const Mark = p.later ? Clock : dark ? Handshake : Check;
            return (
              <li key={p.text} className="flex gap-2">
                <Mark className={clsx('mt-[2px] size-[16px] shrink-0', dark ? 'text-brand-mint' : p.later ? 'text-ink-3' : 'text-positive')} aria-hidden />
                <span>
                  {p.text}
                  {p.note && <span className="block text-[12.5px] leading-[17px] text-ink-3">{p.note}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div>{plan.limit && <p className="mt-5 border-t border-line pt-3.5 text-[13px] leading-[18px] text-ink-3">{plan.limit}</p>}</div>
    </motion.li>
  );
}

function Price({ id, offer, published, annual, showPrices }: { id: PlanId; offer: Offer; published?: CatalogPlan; annual: boolean; showPrices: boolean }) {
  const { sale } = PLANS[id];
  const quiet = id === 'enterprise' ? 'text-white/75' : 'text-ink-3';
  if (published) {
    const saving = published.priceMonthlyMinor * 12 - published.priceAnnualMinor;
    return (
      <>
        <p className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="tabular text-[34px] leading-[40px] font-semibold tracking-[-0.03em]">{rupees(annual ? published.priceAnnualMinor : published.priceMonthlyMinor)}</span>
          <span className="text-[14px] text-ink-3">/ {annual ? 'year' : 'month'}</span>
        </p>
        <p className="min-h-[18px] text-[12.5px] leading-[18px] text-positive">{annual && saving > 0 ? `${rupees(saving)} less than paying monthly` : ''}</p>
        {published.setupFeeMinor > 0 && <p className="text-[12.5px] leading-[18px] text-ink-3">One-time setup {rupees(published.setupFeeMinor)}</p>}
      </>
    );
  }
  if (showPrices && sale === 'trial' && offer.state === 'loading') return <div className="skeleton h-[58px] w-[70%] rounded-control" aria-hidden />;
  const [line, note] = sale === 'contact' ? [TEXT.priceAgreed, TEXT.priceAgreedNote]
    : sale === 'soon' ? [TEXT.priceSoon, TEXT.priceSoonNote]
      : [TEXT.pricePending, TEXT.pricePendingNote];
  return (
    <>
      <p className="text-[16px] leading-[22px] font-semibold">{line}</p>
      <p className={clsx('mt-0.5 text-[13px] leading-[18px]', quiet)}>{note}</p>
    </>
  );
}
