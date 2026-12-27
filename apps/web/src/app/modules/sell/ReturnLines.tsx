import { experienceFor } from '@godevsflow/shared/industry';
import { useCan, useTenant } from '../../../lib/session';
import { Field, Input, QtyInput, Select, qty } from '../../../ui';
import { useTradeRules } from '../stock/common';
import type { Invoice } from './shared';

export type Condition = 'saleable' | 'damaged' | 'quarantine';
export type Back = Record<number, { qtyMilli: number | null; condition?: Condition }>;
/** What of a bill can come back. A bill of another branch is known by these parts only. */
export type ReturnBill = Pick<Invoice, 'id' | 'number' | 'branchId' | 'customerId' | 'balanceMinor' | 'lines'> & { payments?: Invoice['payments'] };
export interface ForReturn extends ReturnBill { date: string; totalMinor: number; status: Invoice['status']; customer?: { name?: string } }

/** The rules of the business for goods that come back. The server checks them again. */
export function useReturnRules() {
  const { returns } = useTradeRules();
  const trade = experienceFor(useTenant((s) => s.session?.organization.industry));
  const above = useCan()('pos.return.approve');
  return { ...returns, /** Each item gets its own state. Otherwise one switch counts for all, as before. */ each: returns.inspect || Boolean(trade?.newItem.details), allows: (method: string) => above || method === 'adjust_balance' || (returns.methods as string[]).includes(method) };
}

export const toReturn = (back: Back) => Object.entries(back).filter(([, v]) => v.qtyMilli && v.qtyMilli > 0).map(([k, v]) => ({ index: Number(k), qtyMilli: v.qtyMilli!, ...(v.condition ? { condition: v.condition } : {}) }));

/** How much of each billed item is coming back, and in what state. */
export function ReturnLines({ inv, back, onChange, each, inspect, children }: { inv: ReturnBill; back: Back; onChange: (b: Back) => void; each: boolean; inspect: boolean; children?: (index: number) => React.ReactNode }) {
  const set = (i: number, patch: Partial<Back[number]>) => onChange({ ...back, [i]: { qtyMilli: null, ...(each && !inspect ? { condition: 'saleable' as const } : {}), ...back[i], ...patch } });
  return (
    <div className="max-h-64 overflow-auto rounded-control border border-line">
      <table className="w-full text-[13px]">
        <thead><tr className="bg-sunken/70 text-left text-2xs text-ink-3 uppercase"><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Sold</th><th className="px-3 py-2 text-right">Can return</th><th className="w-32 px-3 py-2">Return</th>{each && <th className="w-40 px-3 py-2">State</th>}</tr></thead>
        <tbody>
          {inv.lines.map((l, i) => {
            const left = l.qtyMilli - (l.returnedQtyMilli ?? 0);
            const b = back[i];
            return (
              <tr key={i} className="border-t border-line">
                <td className="px-3 py-1.5">{l.name}{Boolean(b?.qtyMilli) && children?.(i)}</td>
                <td className="px-3 py-1.5 text-right tabular">{qty(l.qtyMilli)}</td>
                <td className="px-3 py-1.5 text-right tabular">{qty(left)}</td>
                <td className="px-3 py-1.5">{l.nonReturnable ? <span className="text-2xs text-ink-3">Non-returnable</span> : left > 0 ? <QtyInput aria-label={`Return quantity for ${l.name}`} value={b?.qtyMilli ?? null} invalid={(b?.qtyMilli ?? 0) > left} onChange={(v) => set(i, { qtyMilli: v })} /> : <span className="text-2xs text-ink-3">Fully returned</span>}</td>
                {each && <td className="px-3 py-1.5">{Boolean(b?.qtyMilli) && (
                  <Select aria-label={`State of ${l.name}`} value={b?.condition ?? ''} onChange={(e) => set(i, { condition: e.target.value as Condition })}>
                    {!b?.condition && <option value="">Look at it first…</option>}<option value="saleable">Fit for sale</option><option value="quarantine">To be checked</option><option value="damaged">Damaged</option>
                  </Select>
                )}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Free text with the usual reasons of the business to pick from. */
export function ReasonField({ value, onChange, reasons, error }: { value: string; onChange: (v: string) => void; reasons: string[]; error?: string }) {
  return (
    <Field label="Reason" error={error}>{(f) => <><Input {...f} list="return-reasons" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Different size, damaged, wrong item…" /><datalist id="return-reasons">{reasons.map((r) => <option key={r} value={r} />)}</datalist></>}</Field>
  );
}
