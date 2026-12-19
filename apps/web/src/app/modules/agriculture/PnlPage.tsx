import { useQuery } from '@tanstack/react-query';
import { Scale } from 'lucide-react';
import { useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { Badge, EmptyState, ErrorState, PageHeader, Panel, Select, ShareBar, Skeleton, qty } from '../../../ui';
import { acres, Figure, rupees } from '../projects/shared';
import { CYCLE_STATUS, type Cycle } from './shared';

interface Row {
  _id: string; number: string; crop: string; variety?: string; season: string; status: Cycle['status']; sowingDate: string; expectedHarvestDate?: string; plot?: { code: string; name: string }; areaMilliAcres: number;
  produce?: { name: string; unit: string }; harvestedMilli: number; expectedYieldMilli?: number; soldMilli: number; revenueMinor: number; avgPriceMinor: number | null;
  inputsMinor: number; labourMinor: number; expensesMinor: number; expenseHeads: Record<string, number>; costMinor: number; profitMinor: number; yieldPerAcreMilli: number; costPerAcreMinor: number;
}

export function PnlPage() {
  const [status, setStatus] = useState('');
  const res = useQuery({ queryKey: ['farm', 'pnl', status], queryFn: () => tenantApi.get<{ items: Row[]; totals: { revenueMinor: number; costMinor: number; profitMinor: number }; heads: Record<string, string> }>('/agriculture/pnl', { status: status || undefined }) });
  const items = res.data?.items ?? [];
  const t = res.data?.totals;
  return (
    <>
      <PageHeader title="Crop P&L" description="Per crop cycle: sales of its produce against the inputs issued, wages and other expenses booked to it. Revenue is the taxable value of invoices linked to the cycle; unsold produce is shown separately, not counted as income." />
      <div className="mb-3 flex items-center gap-2">
        <Select aria-label="Cycles" className="w-48" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All crop cycles</option><option value="growing,harvesting,planned">Open cycles</option><option value="closed">Closed cycles</option></Select>
      </div>
      {res.isLoading ? <Skeleton className="h-80 rounded-panel" /> : res.isError ? <Panel><ErrorState error={res.error} onRetry={() => res.refetch()} /></Panel> : !items.length ? <Panel><EmptyState icon={<Scale className="size-6" />} title="No crop cycles" body="Start a crop cycle on a plot to see its profit and loss." /></Panel> : (
        <>
          {t && (
            <div className="glass mb-4 grid grid-cols-3 gap-4 rounded-panel p-4">
              <Figure label="Produce sales" value={rupees(t.revenueMinor)} />
              <Figure label="Crop costs" value={rupees(t.costMinor)} />
              <Figure label="Profit" value={rupees(t.profitMinor)} tone={t.profitMinor >= 0 ? 'positive' : 'danger'} />
            </div>
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            {items.map((r) => {
              const unsold = Math.max(0, r.harvestedMilli - r.soldMilli);
              const margin = r.revenueMinor ? Math.round((r.profitMinor / r.revenueMinor) * 100) : null;
              const parts = [{ label: 'Inputs', value: r.inputsMinor }, { label: 'Labour', value: r.labourMinor }, ...Object.entries(r.expenseHeads).map(([k, v]) => ({ label: res.data?.heads[k] ?? k, value: v }))];
              return (
                <article key={r._id} className="glass rounded-panel p-4">
                  <header className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-[15px] font-semibold">{r.crop}{r.variety && <span className="font-normal text-ink-2"> · {r.variety}</span>}</h2>
                      <p className="text-2xs text-ink-3">{r.number} · {r.plot?.code} {r.plot?.name} · {acres(r.areaMilliAcres)} · sown {date(r.sowingDate)}</p>
                    </div>
                    <Badge tone={CYCLE_STATUS[r.status].tone}>{CYCLE_STATUS[r.status].label}</Badge>
                  </header>
                  <div className="mt-3 grid grid-cols-3 gap-3">
                    <Figure label="Sales" value={rupees(r.revenueMinor)} sub={r.avgPriceMinor != null ? `avg ${money(r.avgPriceMinor)}/${r.produce?.unit ?? 'unit'}` : 'nothing sold yet'} />
                    <Figure label="Costs" value={rupees(r.costMinor)} sub={`${money(r.costPerAcreMinor)} per acre`} />
                    <Figure label="Profit" value={rupees(r.profitMinor)} tone={r.profitMinor >= 0 ? 'positive' : 'danger'} sub={margin != null ? `${margin}% of sales` : undefined} />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                    <div className="rounded-[10px] bg-white/60 p-2"><p className="text-ink-3">Harvested</p><p className="font-semibold tabular">{qty(r.harvestedMilli, r.produce?.unit)}</p>{!!r.expectedYieldMilli && <p className="text-2xs text-ink-3">of ~{qty(r.expectedYieldMilli, r.produce?.unit)} expected</p>}</div>
                    <div className="rounded-[10px] bg-white/60 p-2"><p className="text-ink-3">Yield per acre</p><p className="font-semibold tabular">{qty(r.yieldPerAcreMilli, r.produce?.unit)}</p></div>
                    <div className={cn('rounded-[10px] p-2', unsold ? 'bg-warning-soft/60' : 'bg-white/60')}><p className="text-ink-3">Not yet sold</p><p className="font-semibold tabular">{qty(unsold, r.produce?.unit)}</p>{!!unsold && r.avgPriceMinor != null && <p className="text-2xs text-ink-3">~{money(Math.round((unsold * r.avgPriceMinor) / 1000))} at avg price so far</p>}</div>
                  </div>
                  <div className="mt-3"><ShareBar parts={parts.filter((p) => p.value > 0)} /></div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
