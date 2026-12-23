import { QtyInput, qty } from '../../../ui';
import type { Invoice } from './shared';

export const toReturn = (qtys: Record<number, number | null>) => Object.entries(qtys).filter(([, v]) => v && v > 0).map(([k, v]) => ({ index: Number(k), qtyMilli: v! }));

/** How much of each billed item is coming back. */
export function ReturnLines({ inv, qtys, onChange }: { inv: Invoice; qtys: Record<number, number | null>; onChange: (q: Record<number, number | null>) => void }) {
  return (
    <div className="max-h-64 overflow-y-auto rounded-control border border-line">
      <table className="w-full text-[13px]">
        <thead><tr className="bg-sunken/70 text-left text-2xs text-ink-3 uppercase"><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Sold</th><th className="px-3 py-2 text-right">Can return</th><th className="w-32 px-3 py-2">Return</th></tr></thead>
        <tbody>
          {inv.lines.map((l, i) => {
            const left = l.qtyMilli - (l.returnedQtyMilli ?? 0);
            return (
              <tr key={i} className="border-t border-line">
                <td className="px-3 py-1.5">{l.name}</td>
                <td className="px-3 py-1.5 text-right tabular">{qty(l.qtyMilli)}</td>
                <td className="px-3 py-1.5 text-right tabular">{qty(left)}</td>
                <td className="px-3 py-1.5">{l.nonReturnable ? <span className="text-2xs text-ink-3">Non-returnable</span> : left > 0 ? <QtyInput aria-label={`Return quantity for ${l.name}`} value={qtys[i] ?? null} invalid={(qtys[i] ?? 0) > left} onChange={(v) => onChange({ ...qtys, [i]: v })} /> : <span className="text-2xs text-ink-3">Fully returned</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
