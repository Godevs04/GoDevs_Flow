import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CalendarPlus, ChevronLeft, ChevronRight, CalendarRange } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, Input, PageHeader, Panel, Skeleton } from '../../../ui';
import { addDays, BookingDrawer, fmtDay, hotelToday, ROOM_STATUS, STAY_STATUS, weekday, type BookingPreset, type Room, type StayStatus } from './shared';

interface ChartStay { _id: string; number: string; guest: { name: string }; roomId?: string; roomNumber?: string; roomTypeId: string; checkIn: string; checkOut: string; status: StayStatus; adults: number; children: number; depositMinor?: number; source: string }
interface ChartType { _id: string; name: string; code: string; rateMinor: number; rooms: number; outOfOrder: number; free: Record<string, number> }
interface Chart { from: string; to: string; today: string; rooms: Room[]; types: ChartType[]; stays: ChartStay[] }

const COL = 68;
const ROW = 46;
const DAYS = 14;

/** Tape chart: rooms down, nights across. Bars are stays; click a free cell to book that room from that night. */
export function RoomChartPage() {
  const can = useCan();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const [from, setFrom] = useState(() => addDays(hotelToday(), -2));
  const [booking, setBooking] = useState<BookingPreset | null>(null);
  const chart = useQuery({ queryKey: ['hotel', 'chart', branchId, from], queryFn: () => tenantApi.get<Chart>('/hotel/chart', { branchId: branchId ?? undefined, from, days: DAYS }), placeholderData: (p) => p, refetchInterval: 60_000 });
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(from, i)), [from]);
  const c = chart.data;
  const groups = useMemo(() => (c ? c.types.map((t) => ({ type: t, rooms: c.rooms.filter((r) => r.roomTypeId === t._id), unassigned: c.stays.filter((s) => s.roomTypeId === t._id && !s.roomId && s.status === 'booked') })) : []), [c]);
  const today = c?.today ?? hotelToday();
  const bar = (s: ChartStay, lane = 0) => {
    const start = Math.max(0, days.indexOf(s.checkIn) === -1 ? (s.checkIn < from ? 0 : DAYS) : days.indexOf(s.checkIn));
    const endIdx = days.indexOf(s.checkOut) === -1 ? (s.checkOut > days.at(-1)! ? DAYS : 0) : days.indexOf(s.checkOut);
    const clippedLeft = s.checkIn < from;
    const left = start * COL + (clippedLeft ? 0 : COL / 2);
    const right = endIdx * COL + (s.checkOut > days.at(-1)! ? 0 : COL / 2);
    const width = Math.max(18, right - left - 3);
    return (
      <motion.button key={s._id} initial={{ opacity: 0, scaleX: 0.9 }} animate={{ opacity: 1, scaleX: 1 }} style={{ left: left + 1, width, top: 5 + lane * 0, originX: 0 }} onClick={() => navigate(`/app/stays/${s._id}`)}
        aria-label={`${s.guest.name}, ${STAY_STATUS[s.status].label}, ${fmtDay(s.checkIn)} to ${fmtDay(s.checkOut)}`}
        className={cn('absolute z-[1] flex h-[36px] items-center overflow-hidden rounded-[10px] bg-gradient-to-r px-2 text-left text-white shadow-md transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none', STAY_STATUS[s.status].bar, clippedLeft && 'rounded-l-none', s.checkOut > days.at(-1)! && 'rounded-r-none')}>
        <span className="min-w-0"><span className="block truncate text-[12px] font-semibold leading-4">{s.guest.name}</span><span className="block truncate text-[10.5px] text-white/85">{s.adults + s.children} pax · {s.number.split('/').pop()}</span></span>
      </motion.button>
    );
  };
  return (
    <>
      <PageHeader title="Room chart" description="Rooms by night. Bars run from arrival afternoon to departure morning. Click an empty night to book that room."
        meta={c && <>{(Object.keys(STAY_STATUS) as StayStatus[]).filter((k) => ['booked', 'checked_in', 'checked_out'].includes(k)).map((k) => <Badge key={k}><span className={cn('size-2 rounded-full bg-gradient-to-r', STAY_STATUS[k].bar)} />{STAY_STATUS[k].label}</Badge>)}</>}
        actions={can('hotel.reservation.create') && <Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setBooking({})}>New reservation</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" aria-label="Previous week" onClick={() => setFrom(addDays(from, -7))}><ChevronLeft className="size-4" /></Button>
        <Input aria-label="First night shown" type="date" className="h-8 w-40" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <Button size="sm" variant="ghost" aria-label="Next week" onClick={() => setFrom(addDays(from, 7))}><ChevronRight className="size-4" /></Button>
        <Button size="sm" onClick={() => setFrom(addDays(hotelToday(), -2))}>Today</Button>
        <span className="ml-2 text-[12.5px] text-ink-3">{fmtDay(from)} – {fmtDay(addDays(from, DAYS - 1))}</span>
      </div>
      {chart.isLoading ? <Skeleton className="h-[480px] rounded-panel" /> : chart.isError ? <Panel><ErrorState error={chart.error} onRetry={() => chart.refetch()} /></Panel> : !c!.rooms.length ? (
        <Panel><EmptyState icon={<CalendarRange className="size-6" />} title="No rooms to show" body="Add room types and rooms under Rooms & rates." /></Panel>
      ) : (
        <Panel flush className={cn(chart.isFetching && 'opacity-90')}>
          <div className="flex">
            <div className="w-52 shrink-0 border-r border-line">
              <div className="flex h-12 items-end border-b border-line px-3 pb-1.5 text-2xs font-semibold tracking-wide text-ink-3 uppercase">Room</div>
              {groups.map((g) => (
                <Fragment key={g.type._id}>
                  <div className="flex h-8 items-center justify-between border-b border-line bg-sunken/70 px-3 text-[12px] font-semibold"><span className="truncate">{g.type.name}</span><span className="text-2xs font-normal text-ink-3">{money(g.type.rateMinor)}</span></div>
                  {g.rooms.map((r) => (
                    <div key={r._id} style={{ height: ROW }} className="flex items-center gap-2 border-b border-line px-3">
                      <span className={cn('size-2 shrink-0 rounded-full', ROOM_STATUS[r.status].dot)} title={ROOM_STATUS[r.status].label} />
                      <span className="text-[13px] font-semibold">{r.number}</span>
                      <span className="truncate text-2xs text-ink-3">{r.floor} · {ROOM_STATUS[r.status].label}</span>
                    </div>
                  ))}
                  {g.unassigned.length > 0 && <div style={{ height: ROW * Math.max(1, g.unassigned.length) }} className="flex items-center border-b border-line bg-warning-soft/40 px-3 text-[12px] font-medium text-warning">Unassigned ({g.unassigned.length})</div>}
                </Fragment>
              ))}
            </div>
            <div className="overflow-x-auto">
              <div style={{ width: DAYS * COL }} className="relative">
                <div className="flex h-12 border-b border-line">
                  {days.map((d) => (
                    <div key={d} style={{ width: COL }} className={cn('flex flex-col items-center justify-end border-l border-line pb-1.5', d === today && 'bg-brand-soft/70')}>
                      <span className={cn('text-2xs font-medium', ['Sat', 'Sun'].includes(weekday(d)) ? 'text-accent' : 'text-ink-3')}>{weekday(d)}</span>
                      <span className={cn('text-[13px] font-semibold tabular', d === today && 'text-brand')}>{fmtDay(d, { day: 'numeric' })}<span className="ml-0.5 text-2xs font-normal text-ink-3">{d.endsWith('-01') || d === from ? fmtDay(d, { month: 'short' }) : ''}</span></span>
                    </div>
                  ))}
                </div>
                {groups.map((g) => (
                  <Fragment key={g.type._id}>
                    <div className="flex h-8 border-b border-line bg-sunken/70">
                      {days.map((d) => {
                        const free = g.type.free[d] ?? 0;
                        return <div key={d} style={{ width: COL }} className={cn('flex items-center justify-center border-l border-line text-[11.5px] font-semibold tabular', free <= 0 ? 'text-danger' : free <= 1 ? 'text-warning' : 'text-positive')} title={`${free} ${g.type.name} free on ${fmtDay(d)}`}>{free <= 0 ? 'Full' : `${free} free`}</div>;
                      })}
                    </div>
                    {g.rooms.map((r) => {
                      const stays = c!.stays.filter((s) => s.roomId === r._id);
                      return (
                        <div key={r._id} style={{ height: ROW }} className="relative flex border-b border-line">
                          {days.map((d) => {
                            const taken = stays.some((s) => s.checkIn <= d && s.checkOut > d && s.status !== 'checked_out') || stays.some((s) => s.status === 'checked_out' && s.checkIn <= d && s.checkOut > d);
                            const bookable = can('hotel.reservation.create') && d >= today && !taken && r.status !== 'out_of_order';
                            return (
                              <button key={d} style={{ width: COL }} disabled={!bookable} aria-label={bookable ? `Book room ${r.number} from ${fmtDay(d)}` : `Room ${r.number}, ${fmtDay(d)}`}
                                onClick={() => setBooking({ roomTypeId: g.type._id, roomId: r._id, checkIn: d, checkOut: addDays(d, 1) })}
                                className={cn('h-full shrink-0 border-l border-line', d === today && 'bg-brand-soft/35', r.status === 'out_of_order' && 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(225_29_72/0.08)_6px_12px)]', bookable && 'hover:bg-brand-soft/60')} />
                            );
                          })}
                          {stays.map((s) => bar(s))}
                        </div>
                      );
                    })}
                    {g.unassigned.map((s) => (
                      <div key={s._id} style={{ height: ROW }} className="relative flex border-b border-line bg-warning-soft/20">
                        {days.map((d) => <div key={d} style={{ width: COL }} className={cn('h-full shrink-0 border-l border-line', d === today && 'bg-brand-soft/35')} />)}
                        {bar(s)}
                      </div>
                    ))}
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      )}
      <BookingDrawer preset={booking} onClose={() => setBooking(null)} />
    </>
  );
}
