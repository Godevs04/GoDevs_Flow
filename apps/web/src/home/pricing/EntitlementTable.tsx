import clsx from 'clsx';
import { cellOf, offerFor, shownPlans, type CatalogState } from './catalog';
import { COMPARISON, PLANS, TEXT } from './content';
import { CapabilityName, CellValue } from './parts';
import { PlanAction } from './PlanAction';

/** A quiet line down both sides of the plan most businesses compare against. */
const GROWTH = 'border-x border-x-brand/25';

/**
 * The comparison for tablets and wider. The plan names stay under the page header while the table scrolls, so no
 * parent may clip or scroll it (`overflow-x: clip` on the page is fine).
 */
export function EntitlementTable(state: CatalogState) {
  const ids = shownPlans(state.catalog);
  return (
    <div className="rounded-[12px] border border-line bg-white">
      <table className="w-full table-fixed border-separate border-spacing-0 text-left">
        <caption className="sr-only">{TEXT.compareCaption}</caption>
        <colgroup><col className="w-[28%] lg:w-[30%]" /><col span={ids.length} /></colgroup>
        <thead>
          <tr>
            <th scope="col" className="sticky top-16 z-10 rounded-tl-[11px] border-b border-line-strong bg-white px-4 py-4 align-bottom text-[13px] font-medium text-ink-3 lg:px-6">Feature</th>
            {ids.map((p, i) => (
              <th key={p} scope="col" className={clsx('sticky top-16 z-10 border-b border-line-strong px-2 py-4 align-bottom [overflow-wrap:anywhere] lg:px-5', p === 'growth' ? ['bg-brand-soft shadow-[inset_0_2px_0_var(--color-brand)]', GROWTH] : 'bg-white', i === ids.length - 1 && 'rounded-tr-[11px]')}>
                <span className="block text-[15.5px] leading-[20px] font-semibold">{PLANS[p].name}</span>
                <span className="block text-[12.5px] leading-[17px] font-normal text-ink-2">{PLANS[p].tag}</span>
              </th>
            ))}
          </tr>
        </thead>
        {COMPARISON.map(({ group, rows }) => (
          <tbody key={group}>
            <tr><th scope="rowgroup" colSpan={ids.length + 1} className="border-b border-line bg-sunken px-4 py-2.5 text-[13px] font-semibold text-ink-2 lg:px-6">{group}</th></tr>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="border-b border-line px-4 py-3.5 align-top font-normal lg:px-6">
                  <CapabilityName row={r} />
                </th>
                {ids.map((p) => (
                  <td key={p} className={clsx('border-b border-line px-2 py-3.5 align-top [overflow-wrap:anywhere] lg:px-5', p === 'growth' && ['bg-brand-soft/50', GROWTH])}><CellValue cell={cellOf(r, p, state.catalog)} note={r.detail} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
        <tfoot>
          <tr>
            <td className="px-4 py-5 align-middle text-[13px] leading-[18px] text-ink-3 lg:px-6">{TEXT.compareFootnote}</td>
            {ids.map((p) => (
              <td key={p} className={clsx('px-2 py-5 align-middle lg:px-4', p === 'growth' && ['bg-brand-soft/50', GROWTH])}>
                <PlanAction id={p} offer={offerFor(p, state)} tone={p === 'growth' ? 'solid' : 'outline'} small />
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
