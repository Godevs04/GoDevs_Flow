import clsx from 'clsx';
import { useRef, useState, useSyncExternalStore } from 'react';
import { offerFor, type CatalogState } from './catalog';
import { COMPARISON, KIND, PLAN_IDS, PLANS, TEXT, type CellKind, type PlanId } from './content';
import { EntitlementTable } from './EntitlementTable';
import { CapabilityName, CellValue, KindMark } from './parts';
import { PlanAction } from './PlanAction';

const WIDE = '(min-width: 768px)';
const watch = (changed: () => void) => {
  const m = window.matchMedia?.(WIDE);
  m?.addEventListener('change', changed);
  return () => m?.removeEventListener('change', changed);
};
/** Only one of the two layouts is in the page, so nothing is there twice. */
const useWide = () => useSyncExternalStore(watch, () => window.matchMedia?.(WIDE).matches ?? true);

const USED = new Set(COMPARISON.flatMap((g) => g.rows.flatMap((r) => PLAN_IDS.map((p) => r.cells[p].kind))));

export const COMPARISON_ID = 'compare-plans';

/** All capabilities of all plans: a table when there is room, one plan at a time on a phone. */
export function PlanComparison(state: CatalogState) {
  const wide = useWide();
  return (
    <div>
      <h3 id={COMPARISON_ID} tabIndex={-1} className="scroll-mt-24 text-[24px] leading-tight font-semibold tracking-[-0.015em] outline-none sm:text-[28px]">{TEXT.compareTitle}</h3>
      <p className="mt-2 text-[15.5px] text-ink-2">{TEXT.compareIntro}</p>
      {/* On a phone every sign but "Limited" stands next to its own word. */}
      <ul aria-label="What the signs mean" className="mt-4 mb-4 flex flex-wrap gap-x-6 gap-y-2.5 text-[13px] leading-[20px] text-ink-2 md:mt-5 md:mb-6">
        {(Object.keys(KIND) as CellKind[]).filter((k) => USED.has(k)).map((k) => (
          <li key={k} className={clsx('items-center gap-2', k === 'limited' ? 'flex' : 'hidden md:flex')}><KindMark kind={k} /><span><span className="font-medium text-ink">{KIND[k].label}</span>: {KIND[k].meaning}</span></li>
        ))}
      </ul>
      {wide ? <EntitlementTable {...state} /> : <OnePlan {...state} />}
    </div>
  );
}

function OnePlan(state: CatalogState) {
  const [picked, setPicked] = useState<PlanId>('growth');
  const tabs = useRef<Partial<Record<PlanId, HTMLButtonElement | null>>>({});
  const onKey = (e: React.KeyboardEvent) => {
    const i = PLAN_IDS.indexOf(picked);
    const last = PLAN_IDS.length - 1;
    const to = e.key === 'ArrowRight' ? (i === last ? 0 : i + 1) : e.key === 'ArrowLeft' ? (i === 0 ? last : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (to === null) return;
    e.preventDefault();
    const next = PLAN_IDS[to]!;
    setPicked(next);
    tabs.current[next]?.focus();
  };
  return (
    <div className="mt-4">
      <div className="sticky top-16 z-10 -mx-6 border-b border-line bg-canvas px-4 py-2 [@media(max-height:480px)]:static">
        <div role="tablist" aria-label="Plan to look at" onKeyDown={onKey} className="grid grid-cols-4 gap-1 rounded-[10px] bg-sunken p-1">
          {PLAN_IDS.map((p) => (
            <button
              key={p} ref={(el) => { tabs.current[p] = el; }} type="button" role="tab" id={`tab-${p}`} aria-controls={`panel-${p}`}
              aria-selected={p === picked} tabIndex={p === picked ? 0 : -1} onClick={() => setPicked(p)}
              className={clsx('min-h-[44px] rounded-control text-[12px] font-medium tracking-[-0.01em] [overflow-wrap:anywhere] min-[360px]:text-[13px] transition-colors', p === picked ? 'bg-night text-white forced-colors:border-2' : 'text-ink-2')}
            >
              {PLANS[p].name}
            </button>
          ))}
        </div>
      </div>
      {PLAN_IDS.map((p) => (
        <div key={p} role="tabpanel" id={`panel-${p}`} aria-labelledby={`tab-${p}`} tabIndex={0} hidden={p !== picked} className="mt-4 scroll-mt-[136px] rounded-[12px] border border-line bg-white">
          <div className="px-5 py-4">
            <p className="text-[17px] font-semibold">{PLANS[p].name} <span className="font-normal text-ink-3">· {PLANS[p].tag}</span></p>
            <p className="mt-1 text-[14.5px] leading-[21px] text-ink-2">{PLANS[p].audience}</p>
          </div>
          {COMPARISON.map(({ group, rows }) => (
            <section key={group} aria-label={group}>
              <p className="border-y border-line bg-sunken px-5 py-2 text-[13px] font-semibold text-ink-2">{group}</p>
              <dl className="divide-y divide-line">
                {rows.map((r) => (
                  <div key={r.id} className="grid grid-cols-[1fr_minmax(0,46%)] gap-3 px-5 py-3.5">
                    <dt><CapabilityName row={r} /></dt>
                    <dd className="[overflow-wrap:anywhere]"><CellValue cell={r.cells[p]} note={r.detail} soon={PLANS[p].sale === 'soon'} /></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <div className="border-t border-line px-5 py-5"><PlanAction id={p} offer={offerFor(p, state)} tone={p === 'growth' ? 'solid' : 'outline'} /></div>
        </div>
      ))}
      <p className="mt-3 text-[13px] text-ink-3">{TEXT.compareFootnote}</p>
    </div>
  );
}
