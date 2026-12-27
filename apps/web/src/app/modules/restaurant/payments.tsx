import { useQuery } from '@tanstack/react-query';
import { tenantApi } from '../../../lib/api';
import { Banknote, CreditCard, Landmark, Plus, Smartphone, Trash2 } from 'lucide-react';
import { money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useChargesGst } from '../../../lib/session';
import { Button, Input, MoneyInput } from '../../../ui';

export type PayMethod = 'cash' | 'upi' | 'card' | 'bank' | 'other';
export interface PayRow { method: PayMethod; amountMinor: number | null; reference?: string }

const METHODS: { id: PayMethod; label: string; icon: typeof Banknote }[] = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'bank', label: 'Bank', icon: Landmark },
];

/** Split-payment editor shared by restaurant bills, job deliveries and appointment billing. */
export function PaymentsEditor({ rows, onChange, dueMinor }: { rows: PayRow[]; onChange: (r: PayRow[]) => void; dueMinor: number }) {
  const paid = rows.reduce((a, r) => a + (r.amountMinor ?? 0), 0);
  const left = dueMinor - paid;
  const set = (i: number, patch: Partial<PayRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className="flex rounded-control bg-sunken p-0.5">
            {METHODS.map((m) => (
              <button key={m.id} type="button" onClick={() => set(i, { method: m.id })} aria-pressed={r.method === m.id}
                className={cn('flex h-8 items-center gap-1 rounded-[8px] px-2 text-[12.5px] font-medium transition', r.method === m.id ? 'bg-solid text-brand' : 'text-ink-3 hover:text-ink')}>
                <m.icon className="size-3.5" />{m.label}
              </button>
            ))}
          </div>
          <MoneyInput aria-label="Amount" className="w-32" value={r.amountMinor} onChange={(v) => set(i, { amountMinor: v })} />
          {r.method !== 'cash' && <Input aria-label="Reference" className="w-28" placeholder="Ref / UTR" value={r.reference ?? ''} onChange={(e) => set(i, { reference: e.target.value })} />}
          {rows.length > 1 && <button type="button" aria-label="Remove payment" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="rounded p-1 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button>}
        </div>
      ))}
      <div className="flex items-center justify-between">
        <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...rows, { method: 'upi', amountMinor: left > 0 ? left : null }])}>Split payment</Button>
        <span className={cn('text-[12.5px] font-medium tabular', left > 0 ? 'text-warning' : left < 0 ? 'text-accent' : 'text-positive')}>
          {left > 0 ? `${money(left)} short — goes on credit` : left < 0 ? `About ${money(-left)} change` : 'Covers the amount'}
        </span>
      </div>
    </div>
  );
}

/**
 * Converts editor rows to API payments. Cash is sent as handed over: the server turns any cash
 * above the invoice total into change, so a GST-exclusive estimate never under-collects.
 */
export function toPayments(rows: PayRow[], _dueMinor?: number) {
  const valid = rows.filter((r) => (r.amountMinor ?? 0) > 0);
  const cashGiven = valid.filter((r) => r.method === 'cash').reduce((a, r) => a + r.amountMinor!, 0);
  return {
    payments: valid.map((r) => ({ method: r.method, amountMinor: r.amountMinor!, reference: r.method === 'cash' ? undefined : r.reference || undefined })),
    tenderedMinor: cashGiven || undefined,
  };
}

export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export interface BillQuote { subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; taxMinor: number; roundOffMinor: number; totalMinor: number; interState: boolean; advanceMinor?: number }

/** Asks the bill endpoint for its exact amount (`preview: true` creates no invoice), so cashiers collect the GST-inclusive total. */
export function useBillQuote(path: string, body: Record<string, unknown>, enabled = true) {
  return useQuery({
    queryKey: ['bill-quote', path, body],
    queryFn: () => tenantApi.post<BillQuote>(path, { ...body, preview: true }),
    enabled,
    placeholderData: (p) => p,
    staleTime: 0,
  });
}

export function QuoteBreakup({ q, label = 'To collect' }: { q: BillQuote | undefined; label?: string }) {
  const gst = useChargesGst() || Boolean(q?.taxMinor);
  if (!q) return <p className="text-[12px] text-ink-3">Working out the total…</p>;
  return (
    <div className="space-y-0.5 text-[13px]">
      {gst && <div className="flex justify-between"><span className="text-ink-3">Taxable value</span><span className="tabular">{money(q.taxableMinor)}</span></div>}
      {!gst ? null : q.interState ? (
        <div className="flex justify-between"><span className="text-ink-3">IGST</span><span className="tabular">{money(q.igstMinor)}</span></div>
      ) : (
        <div className="flex justify-between"><span className="text-ink-3">CGST + SGST</span><span className="tabular">{money(q.cgstMinor + q.sgstMinor)}</span></div>
      )}
      {!!q.cessMinor && <div className="flex justify-between"><span className="text-ink-3">Cess</span><span className="tabular">{money(q.cessMinor)}</span></div>}
      {!!q.roundOffMinor && <div className="flex justify-between"><span className="text-ink-3">Round off</span><span className="tabular">{money(q.roundOffMinor)}</span></div>}
      <div className="mt-1 flex justify-between text-[15px] font-semibold"><span>{label}</span><span className="tabular">{money(q.totalMinor)}</span></div>
    </div>
  );
}
