import { useQuery } from '@tanstack/react-query';
import { ChartNoAxesColumn } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useTenant } from '../../../lib/session';
import { Badge, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Skeleton, StatTile, Table, Td, Th, Tr } from '../../../ui';
import { SHIP_LABEL, SHIP_TONE, tonnes } from './shared';

interface Report {
  from: string; to: string; days: number;
  byStatus: { status: string; shipments: number; weightGrams: number; freightMinor: number; packages: number }[];
  trips: { id: string; number: string; vehicleNo: string; driverName: string; route: string; status: string; startedAt: string; shipments: number; weightGrams: number; freightMinor: number; expenseMinor: number; expenseByType: Record<string, number>; profitMinor: number; km: number | null }[];
  totals: { freightMinor: number; expenseMinor: number; profitMinor: number; km: number };
  vehicles: { id: string; registrationNo: string; type: string; capacityKg: number; status: string; trips: number; km: number; daysOnTrip: number; utilisationPct: number; freightMinor: number; expenseMinor: number; avgLoadPct: number | null }[];
}
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const ORDER = ['booked', 'picked_up', 'in_transit', 'delivered', 'failed', 'returned', 'cancelled'];

export function LogisticsReportsPage() {
  const branchId = useTenant((s) => s.branchId);
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(() => iso(new Date()));
  const r = useQuery({ queryKey: ['logistics', 'reports', branchId, from, to], queryFn: () => tenantApi.get<Report>('/logistics/reports', { from, to, branchId: branchId ?? undefined }), placeholderData: (p) => p });
  const d = r.data;
  const shipTotal = d?.byStatus.reduce((a, s) => a + s.shipments, 0) ?? 0;
  return (
    <>
      <PageHeader title="Transport reports" description="Shipments by status, profit per trip (freight before GST minus trip expenses posted), and how hard each vehicle worked."
        actions={<div className="flex items-end gap-2">
          <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-8" />}</Field>
          <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-8" />}</Field>
        </div>} />
      {r.isError ? <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel> : r.isLoading || !d ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}<Skeleton className="col-span-full h-64" /></div> : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Shipments booked" value={shipTotal.toLocaleString('en-IN')} sub={tonnes(d.byStatus.reduce((a, s) => a + s.weightGrams, 0))} tone="brand" />
            <StatTile label="Freight on trips" value={money(d.totals.freightMinor)} sub={`${d.trips.length} trips · before GST`} tone="accent" />
            <StatTile label="Trip expenses" value={money(d.totals.expenseMinor)} sub={d.totals.km ? `${money(Math.round(d.totals.expenseMinor / d.totals.km))} per km` : 'fuel, tolls, bata…'} tone="warning" />
            <StatTile label="Trip profit" value={money(d.totals.profitMinor)} sub={d.totals.freightMinor ? `${Math.round((d.totals.profitMinor / d.totals.freightMinor) * 100)}% margin · ${d.totals.km.toLocaleString('en-IN')} km` : '—'} tone={d.totals.profitMinor >= 0 ? 'accent' : 'danger'} />
          </div>
          <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_380px]">
            <Panel title="Vehicle utilisation" flush actions={<span className="text-[12px] text-ink-3">{d.days} days</span>}>
              {!d.vehicles.length ? <EmptyState icon={<ChartNoAxesColumn className="size-6" />} title="No vehicles" body="Add vehicles under Fleet." /> : (
                <Table>
                  <thead><tr><Th>Vehicle</Th><Th align="right">Trips</Th><Th align="right">km</Th><Th>Days on trip</Th><Th align="right">Avg load</Th><Th align="right">Freight</Th><Th align="right">Expenses</Th><Th align="right">Contribution</Th></tr></thead>
                  <tbody>
                    {d.vehicles.map((v) => (
                      <Tr key={v.id}>
                        <Td><span className="font-mono font-semibold">{v.registrationNo}</span><span className="block text-2xs text-ink-3">{v.type} · {v.capacityKg.toLocaleString('en-IN')} kg</span></Td>
                        <Td align="right">{v.trips}</Td>
                        <Td align="right">{v.km.toLocaleString('en-IN')}</Td>
                        <Td>
                          <div className="flex items-center gap-2" aria-label={`${v.utilisationPct}% utilised`}>
                            <div className="h-1.5 w-24 rounded-full bg-sunken"><div className={cn('h-1.5 rounded-full', v.utilisationPct >= 60 ? 'bg-positive' : v.utilisationPct >= 30 ? 'bg-brand' : 'bg-warning')} style={{ width: `${v.utilisationPct}%` }} /></div>
                            <span className="text-[12px] whitespace-nowrap tabular">{v.daysOnTrip} d · {v.utilisationPct}%</span>
                          </div>
                        </Td>
                        <Td align="right">{v.avgLoadPct != null ? `${v.avgLoadPct}%` : '—'}</Td>
                        <Td align="right">{money(v.freightMinor)}</Td>
                        <Td align="right">{money(v.expenseMinor)}</Td>
                        <Td align="right" className={cn('font-semibold', v.freightMinor - v.expenseMinor < 0 && 'text-danger')}>{money(v.freightMinor - v.expenseMinor)}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Panel>
            <Panel title="Shipments by status">
              {!d.byStatus.length ? <p className="text-[12.5px] text-ink-3">No shipments booked in this period.</p> : (
                <ul className="space-y-2">
                  {[...d.byStatus].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)).map((s) => (
                    <li key={s.status}>
                      <div className="flex items-center justify-between text-[13px]"><Badge tone={SHIP_TONE[s.status]}>{SHIP_LABEL[s.status] ?? s.status}</Badge><span className="tabular"><b>{s.shipments}</b> <span className="text-ink-3">· {tonnes(s.weightGrams)} · {money(s.freightMinor)}</span></span></div>
                      <div className="mt-1 h-1.5 rounded-full bg-sunken"><div className="h-1.5 rounded-full bg-brand/70" style={{ width: `${(s.shipments / Math.max(1, shipTotal)) * 100}%` }} /></div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-2xs text-ink-3">By booking date. <Link to="/app/logistics/shipments" className="text-brand hover:underline">Open shipments</Link></p>
            </Panel>
          </div>
          <Panel title="Trip profitability" flush>
            {!d.trips.length ? <EmptyState icon={<ChartNoAxesColumn className="size-6" />} title="No trips in this period" body="Trips count from the day they are dispatched." /> : (
              <Table>
                <thead><tr><Th>Trip</Th><Th>Route</Th><Th>Vehicle · driver</Th><Th align="right">LR</Th><Th align="right">km</Th><Th align="right">Freight</Th><Th>Expenses</Th><Th align="right">Profit</Th></tr></thead>
                <tbody>
                  {d.trips.map((t) => (
                    <Tr key={t.id}>
                      <Td><Link to={`/app/logistics/trips/${t.id}`} className="font-mono text-[12px] whitespace-nowrap hover:text-brand">{t.number}</Link><span className="block text-2xs text-ink-3">{date(t.startedAt)}{t.status === 'dispatched' ? ' · on road' : ''}</span></Td>
                      <Td>{t.route}</Td>
                      <Td>{t.vehicleNo}<span className="block text-2xs text-ink-3">{t.driverName}</span></Td>
                      <Td align="right">{t.shipments}</Td>
                      <Td align="right">{t.km?.toLocaleString('en-IN') ?? '—'}</Td>
                      <Td align="right">{money(t.freightMinor)}</Td>
                      <Td><span className="tabular">{money(t.expenseMinor)}</span><span className="block text-2xs text-ink-3">{Object.entries(t.expenseByType).map(([k, v]) => `${k} ${money(v)}`).join(' · ')}</span></Td>
                      <Td align="right" className={cn('font-semibold', t.profitMinor < 0 ? 'text-danger' : 'text-positive')}>{money(t.profitMinor)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
