import clsx from 'clsx';
import { PATH, PLANS, TEXT, type PlanId } from './content';
import { PLAN_ICON } from './parts';

/** Each step stands a little higher than the one before it (not on phones). */
const RISE = ['md:mt-0', 'md:mt-[28px]', 'md:mt-[56px]', 'md:mt-[84px]'];

export function UpgradePath({ ids }: { ids: readonly PlanId[] }) {
  return (
    <div>
      <h3 className="text-[24px] leading-tight font-semibold tracking-[-0.015em] sm:text-[28px]">{TEXT.pathTitle}</h3>
      <p className="mt-2 text-[15.5px] text-ink-2">{TEXT.pathIntro}</p>
      <ol className={clsx('mt-8 grid grid-cols-1 md:mt-4', ids.length > 3 ? 'md:grid-cols-4' : 'md:grid-cols-3')}>
        {ids.map((p, i) => {
          const Icon = PLAN_ICON[p];
          const line = p === 'enterprise' ? 'border-night' : 'border-brand';
          return (
            <li key={p} className={clsx('relative flex gap-4 pb-8 md:block md:border-t-[3px] md:pt-[36px] md:pr-6 md:pb-0', RISE[ids.length - 1 - i], line)}>
              {i > 0 && <span aria-hidden className={clsx('absolute -top-[3px] left-0 hidden h-[31px] border-l-[3px] md:block', line)} />}
              {i < ids.length - 1 && <span aria-hidden className="absolute top-[44px] bottom-[4px] left-[19px] border-l-2 border-brand md:hidden" />}
              <span aria-hidden className={clsx('flex size-[40px] shrink-0 items-center justify-center rounded-[10px] text-white', p === 'enterprise' ? 'bg-night' : 'bg-brand')}><Icon className="size-[20px]" /></span>
              <div className="md:mt-4">
                <p className="text-[13.5px] font-semibold text-brand">{PLANS[p].name}</p>
                <h4 className="mt-0.5 text-[18px] leading-snug font-semibold tracking-[-0.01em]">{PATH[p].value}</h4>
                <p className="mt-1.5 max-w-[420px] text-[14.5px] leading-[21px] text-ink-2">{PATH[p].text}</p>
                <p className="mt-2.5 text-[13px] leading-[18px] text-ink-3"><span className="font-semibold text-ink-2">Fits when:</span> {PATH[p].when}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
