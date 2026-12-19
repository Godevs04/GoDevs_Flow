import { useQuery } from '@tanstack/react-query';
import { BedDouble, Gauge, IndianRupee, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useTenant } from '../../../lib/session';
import { BarChart, EmptyState, ErrorState, Input, PageHeader, Panel, Skeleton, StatTile, Table, Td, Th, Tr, pct } from '../../../ui';
import { addDays, fmtDay, hotelToday, weekday } from './shared';

interface Report {
  from: string; to: string; rooms: number;
  totals: { available: number; sold: number; revenueMinor: number; occupancyRate: number; adrMinor: number; revparMinor: number };
  days: { night: string; available: number; sold: number; revenueMinor: number; occupancyRate: number; adrMinor: number; onBooks?: number }[];
  byType: { roomTypeId: string; name: string; sold: number; revenueMinor: number; adrMinor: number }[];
}

export function HotelReportsPage() {
  const branchId = useTenant((s) => s.branchId);
  const today = hotelToday();
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const rep = useQuery({ queryKey: ['hotel', 'report', branchId, from, to], queryFn: () => tenantApi.get<Report>('/hotel/reports/occupancy', { branchId: branchId ?? undefined, from, to }), placeholderData: (p) => p });
  const ahead = useQuery({ queryKey: ['hotel', 'report-ahead', branchId, today], queryFn: () => tenantApi.get<Report>('/hotel/reports/occupancy', { branchId: branchId ?? undefined, from: today, to: addDays(today, 13) }) });
  const r = rep.data;
  return (
    <>
      <PageHeader title="Occupancy & ADR" description="From room nights actually posted to folios. ADR and RevPAR use the tariff before GST; extras and F&B are not room revenue." />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
        From <Input aria-label="From" type="date" className="h-8 w-40" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        to <Input aria-label="To" type="date" className="h-8 w-40" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
      </div>
      {rep.isLoading ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-panel" />)}</div>
        : rep.isError ? <Panel><ErrorState error={rep.error} onRetry={() => rep.refetch()} /></Panel>
        : !r!.rooms ? <Panel><EmptyState icon={<BedDouble className="size-6" />} title="No rooms yet" /></Panel>
        : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="Occupancy" value={pct(r!.totals.occupancyRate)} sub={`${r!.totals.sold} of ${r!.totals.available} room nights`} icon={<Gauge className="size-4" />} tone="brand" />
              <StatTile label="ADR (average daily rate)" value={money(r!.totals.adrMinor)} sub="room revenue ÷ nights sold" icon={<TrendingUp className="size-4" />} tone="neutral" />
              <StatTile label="RevPAR" value={money(r!.totals.revparMinor)} sub="room revenue ÷ nights available" icon={<IndianRupee className="size-4" />} tone="accent" />
              <StatTile label="Room revenue" value={money(r!.totals.revenueMinor)} sub={`${fmtDay(r!.from)} – ${fmtDay(r!.to)}, before GST`} icon={<BedDouble className="size-4" />} tone="warning" />
            </div>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <Panel title="Occupancy by night">
                {!r!.totals.sold ? <EmptyState title="No room nights posted in this period" /> : (
                  <BarChart label="Occupancy by night" format={(n) => pct(n)} data={r!.days.map((d) => ({ key: d.night, label: fmtDay(d.night), value: d.occupancyRate, sub: `${d.sold}/${d.available} · ADR ${money(d.adrMinor)}` }))} height={170} />
                )}
              </Panel>
              <Panel title="By room type" flush>
                <Table>
                  <thead><tr><Th>Type</Th><Th align="right">Nights</Th><Th align="right">Revenue</Th><Th align="right">ADR</Th></tr></thead>
                  <tbody>{r!.byType.map((t) => <Tr key={t.roomTypeId}><Td className="font-medium">{t.name}</Td><Td align="right">{t.sold}</Td><Td align="right">{money(t.revenueMinor)}</Td><Td align="right">{t.sold ? money(t.adrMinor) : '—'}</Td></Tr>)}</tbody>
                </Table>
              </Panel>
            </div>
            <Panel title="On the books — next 14 nights" flush>
              {ahead.isLoading ? <Skeleton className="m-4 h-16" /> : ahead.isError ? <ErrorState error={ahead.error} /> : (
                <div className="grid grid-cols-7 gap-px bg-line lg:grid-cols-14">
                  {ahead.data!.days.map((d) => {
                    const share = d.available ? Math.round(((d.onBooks ?? 0) * 100) / d.available) : 0;
                    return (
                      <div key={d.night} className="bg-solid px-2 py-2 text-center">
                        <p className="text-2xs text-ink-3">{weekday(d.night)} {fmtDay(d.night, { day: 'numeric' })}</p>
                        <p className="text-[15px] font-semibold tabular">{d.onBooks ?? 0}<span className="text-2xs font-normal text-ink-3">/{d.available}</span></p>
                        <div className="mx-auto mt-1 h-1.5 w-full overflow-hidden rounded-full bg-sunken" aria-hidden><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${share}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="border-t border-line px-4 py-2 text-2xs text-ink-3">Rooms held by open reservations (booked or in house) for each night.</p>
            </Panel>
          </div>
        )}
    </>
  );
}
