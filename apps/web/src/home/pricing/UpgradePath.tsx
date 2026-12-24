import clsx from 'clsx';
import { PATH, PLAN_IDS, PLANS, TEXT } from './content';
import { PLAN_ICON } from './parts';

/** Each step stands a little higher than the one before it (wide screens only). */
const RISE = ['lg:mt-[84px]', 'lg:mt-[56px]', 'lg:mt-[28px]', 'lg:mt-0'];

export function UpgradePath() {
  return (
    <div>
      <h3 className="text-[24px] leading-tight font-semibold tracking-[-0.015em] sm:text-[28px]">{TEXT.pathTitle}</h3>
      <p className="mt-2 text-[15.5px] text-ink-2">{TEXT.pathIntro}</p>
      <ol className="mt-8 grid grid-cols-1 sm:grid-cols-2 sm:gap-x-5 lg:mt-2 lg:grid-cols-4 lg:gap-x-0">
        {PLAN_IDS.map((p, i) => {
          const Icon = PLAN_ICON[p];
          const soon = PLANS[p].sale === 'soon';
          return (
            <li key={p} className={clsx('relative flex gap-4 pb-8 sm:block lg:border-t-[3px] lg:pt-[36px] sm:pr-4 lg:pr-6 lg:pb-0', RISE[i], soon ? 'border-dashed border-line-strong' : p === 'enterprise' ? 'border-night' : 'border-brand')}>
              {i > 0 && <span aria-hidden className={clsx('absolute -top-[3px] left-0 hidden h-[31px] border-l-[3px] lg:block', soon ? 'border-dashed border-line-strong' : p === 'enterprise' ? 'border-night' : 'border-brand')} />}
              {i < 3 && <span aria-hidden className={clsx('absolute top-[44px] bottom-[4px] left-[19px] border-l-2 sm:hidden', soon || PLANS[PLAN_IDS[i + 1]!].sale === 'soon' ? 'border-dashed border-line-strong' : 'border-brand')} />}
              <span aria-hidden className={clsx('flex size-[40px] shrink-0 items-center justify-center rounded-[10px]', soon ? 'border border-dashed border-ink-3 text-ink-2' : p === 'enterprise' ? 'bg-night text-white' : 'bg-brand text-white')}><Icon className="size-[20px]" /></span>
              <div className="sm:mt-4">
                <p className="text-[13.5px] font-semibold text-brand">{PLANS[p].name}{soon && <span className="font-normal text-ink-3"> · {PLANS[p].tag}</span>}</p>
                <h4 className="mt-0.5 text-[18px] leading-snug font-semibold tracking-[-0.01em]">{PATH[p].value}</h4>
                <p className="mt-1.5 max-w-[420px] text-[14.5px] leading-[21px] text-ink-2">{PATH[p].text}</p>
                <p className="mt-2.5 text-[13px] leading-[18px] text-ink-3"><span className="font-semibold text-ink-2">{PATH[p].label}:</span> {PATH[p].when}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
