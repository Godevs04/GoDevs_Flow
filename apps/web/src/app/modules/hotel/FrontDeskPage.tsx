import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { BedDouble, CalendarPlus, ConciergeBell, DoorOpen, LogIn, LogOut, MoonStar, Sparkles, UserPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Input, PageHeader, Pager, Panel, SearchInput, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, pct, toast, useDebounced } from '../../../ui';
import { BookingDrawer, fmtDay, StayBadge, STAY_STATUS, type BookingPreset, type Stay, type StayStatus } from './shared';

interface Desk { today: string; arrivals: Stay[]; departures: Stay[]; inHouse: Stay[]; departedToday: Stay[]; rooms: Record<string, number> & { total: number }; occupancyRate: number }

export function FrontDeskPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [tab, setTab] = useState<'today' | 'search'>('today');
  const [booking, setBooking] = useState<BookingPreset | null>(null);
  const [audit, setAudit] = useState(false);
  const desk = useQuery({ queryKey: ['hotel', 'front-desk', branchId], queryFn: () => tenantApi.get<Desk>('/hotel/front-desk', { branchId: branchId ?? undefined }), refetchInterval: 60_000 });
  const d = desk.data;
  return (
    <>
      <PageHeader title="Front desk" description="Today's arrivals, in-house guests and departures. Open a guest to check in, post charges or settle the folio."
        meta={d && <><Badge tone="brand">Business date {fmtDay(d.today, { weekday: 'short', day: 'numeric', month: 'short' })}</Badge><Badge tone="accent">Occupancy {pct(d.occupancyRate)}</Badge></>}
        actions={<div className="flex flex-wrap items-center justify-end gap-2">
          {can('hotel.folio.create') && <Button icon={<MoonStar className="size-4" />} onClick={() => setAudit(true)}>Night audit</Button>}
          {can('hotel.reservation.create') && <Button icon={<UserPlus className="size-4" />} onClick={() => setBooking({ walkIn: true })}>Walk-in</Button>}
          {can('hotel.reservation.create') && <Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setBooking({})}>New reservation</Button>}
        </div>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} items={[{ value: 'today', label: 'Today' }, { value: 'search', label: 'All reservations' }]} />
      {tab === 'search' ? <Search /> : desk.isLoading ? (
        <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-panel" />)}</div><Skeleton className="h-80 rounded-panel" /></div>
      ) : desk.isError ? <Panel><ErrorState error={desk.error} onRetry={() => desk.refetch()} /></Panel> : !d!.rooms.total ? (
        <Panel><EmptyState icon={<BedDouble className="size-6" />} title="No rooms yet" body="Add room types and rooms under Rooms & rates to start taking reservations." /></Panel>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile label="In house" value={d!.inHouse.length} sub={`${d!.rooms.occupied ?? 0} of ${d!.rooms.total} rooms`} icon={<ConciergeBell className="size-4" />} tone="brand" />
            <StatTile label="Arrivals due" value={d!.arrivals.length} sub={d!.arrivals.some((a) => a.overdue) ? `${d!.arrivals.filter((a) => a.overdue).length} overdue` : 'today'} icon={<LogIn className="size-4" />} tone="accent" />
            <StatTile label="Departures due" value={d!.departures.length} sub={`${d!.departedToday.length} already left`} icon={<LogOut className="size-4" />} tone="neutral" />
            <StatTile label="Vacant · clean" value={d!.rooms.vacant_clean ?? 0} sub="ready to sell" icon={<DoorOpen className="size-4" />} tone="accent" />
            <StatTile label="Vacant · dirty" value={d!.rooms.vacant_dirty ?? 0} sub="with housekeeping" icon={<Sparkles className="size-4" />} tone="warning" />
            <StatTile label="Out of order" value={d!.rooms.out_of_order ?? 0} sub="not sellable" icon={<BedDouble className="size-4" />} tone="danger" />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Lane title="Arrivals" icon={<LogIn className="size-4 text-sky-600" />} empty="No more arrivals today" rows={d!.arrivals} action={(s) => can('hotel.reservation.edit') && <QuickLink to={`/app/stays/${s._id}?checkin=1`} label="Check in" />} />
            <Lane title="Departures" icon={<LogOut className="size-4 text-violet-600" />} empty="No departures pending" rows={d!.departures} action={(s) => can('pos.sale.create') && <QuickLink to={`/app/stays/${s._id}?checkout=1`} label="Check out" />} />
            <Lane title="In house" icon={<BedDouble className="size-4 text-indigo-600" />} empty="Nobody is staying tonight" rows={d!.inHouse} />
          </div>
        </>
      )}
      <BookingDrawer preset={booking} onClose={() => setBooking(null)} />
      <NightAudit open={audit} onClose={() => setAudit(false)} />
    </>
  );
}

function QuickLink({ to, label }: { to: string; label: string }) {
  const navigate = useNavigate();
  return <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); void navigate(to); }}>{label}</Button>;
}

function Lane({ title, icon, rows, empty, action }: { title: string; icon: ReactNode; rows: Stay[]; empty: string; action?: (s: Stay) => ReactNode }) {
  const navigate = useNavigate();
  return (
    <Panel flush title={<span className="flex items-center gap-2">{icon}{title}<Badge>{rows.length}</Badge></span>}>
      {!rows.length ? <p className="px-4 py-8 text-center text-[13px] text-ink-3">{empty}</p> : (
        <ul className="divide-y divide-line">
          {rows.map((s, i) => (
            <motion.li key={s._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }}>
              <div role="button" tabIndex={0} onClick={() => navigate(`/app/stays/${s._id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/stays/${s._id}`)}
                className="flex cursor-pointer items-center gap-3 px-4 py-2.5 outline-none hover:bg-brand-soft/40 focus-visible:bg-brand-soft/50">
                <span className={cn('flex h-10 w-12 shrink-0 flex-col items-center justify-center rounded-[10px] text-white bg-gradient-to-br', STAY_STATUS[s.status].bar)}>
                  <span className="text-[14px] font-bold leading-4">{s.roomNumber ?? '—'}</span>
                  <span className="text-[9.5px] font-medium uppercase tracking-wide text-white/85">{s.roomNumber ? 'room' : 'no room'}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-[13px] font-medium">{s.guest.name}{s.overdue && <Badge tone="danger">Overdue</Badge>}</span>
                  <span className="block truncate text-2xs text-ink-3">{s.roomTypeName} · {fmtDay(s.checkIn)} → {fmtDay(s.checkOut)} · {s.adults + s.children} guest{s.adults + s.children === 1 ? '' : 's'}{s.depositMinor ? ` · adv. ${money(s.depositMinor - s.depositAppliedMinor - s.refundedMinor)}` : ''}</span>
                </span>
                {action?.(s)}
              </div>
            </motion.li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Search() {
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [p, setP] = useState(1);
  const dq = useDebounced(q);
  const list = useQuery({ queryKey: ['hotel', 'reservations', branchId, dq, status, p], queryFn: () => tenantApi.get<{ items: Stay[]; total: number; limit: number }>('/hotel/reservations', { branchId: branchId ?? undefined, q: dq || undefined, status: status || undefined, page: p, limit: 25 }), placeholderData: (x) => x });
  return (
    <Panel flush>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <SearchInput className="w-72" value={q} onChange={(v) => { setQ(v); setP(1); }} placeholder="Guest, phone, reservation, room or invoice" />
        <Select aria-label="Status" className="h-9 w-44" value={status} onChange={(e) => { setStatus(e.target.value); setP(1); }}>
          <option value="">All statuses</option>
          {(Object.keys(STAY_STATUS) as StayStatus[]).map((k) => <option key={k} value={k}>{STAY_STATUS[k].label}</option>)}
        </Select>
      </div>
      {list.isLoading ? <TableSkeleton cols={7} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? <EmptyState title="No reservations match" /> : (
        <>
          <Table>
            <thead><tr><Th>Reservation</Th><Th>Guest</Th><Th>Room</Th><Th>Stay</Th><Th align="right">Tariff</Th><Th align="right">Folio</Th><Th>Status</Th></tr></thead>
            <tbody>{list.data!.items.map((s) => (
              <Tr key={s._id} onClick={() => navigate(`/app/stays/${s._id}`)}>
                <Td className="font-mono text-[12px]">{s.number}</Td>
                <Td><span className="font-medium">{s.guest.name}</span>{s.guest.phone && <span className="block text-2xs text-ink-3">{s.guest.phone}</span>}</Td>
                <Td>{s.roomNumber ?? <span className="text-ink-3">—</span>} <span className="text-2xs text-ink-3">{s.roomTypeName}</span></Td>
                <Td className="whitespace-nowrap">{fmtDay(s.checkIn)} → {fmtDay(s.checkOut)} <span className="text-2xs text-ink-3">({s.nights} n)</span></Td>
                <Td align="right">{money(s.rateMinor)}</Td>
                <Td align="right">{money(s.folioMinor ?? 0)}</Td>
                <Td><StayBadge status={s.status} />{s.invoiceNumber && <span className="ml-1 font-mono text-2xs text-ink-3">{s.invoiceNumber}</span>}</Td>
              </Tr>
            ))}</tbody>
          </Table>
          <Pager page={p} total={list.data!.total} limit={list.data!.limit} onPage={setP} />
        </>
      )}
    </Panel>
  );
}

function NightAudit({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const run = useMutation({
    mutationFn: () => tenantApi.post<{ night: string; inHouse: number; posted: number }>('/hotel/night-audit', { branchId }),
    onSuccess: (r) => { toast.success(r.posted ? `${r.posted} room night${r.posted === 1 ? '' : 's'} posted for ${fmtDay(r.night)}` : `Tonight is already posted for all ${r.inHouse} in-house guests`); void qc.invalidateQueries({ queryKey: ['hotel'] }); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open={open} onClose={onClose} title="Run the night audit"
      footer={<><Button onClick={onClose}>Not now</Button><Button variant="primary" loading={run.isPending} onClick={() => run.mutate()}>Post tonight's room charges</Button></>}>
      <p className="text-[13px]">Posts tonight's room tariff (and any extra beds) to every in-house guest's folio. Each night is posted once, so running it again is harmless. Nights not posted are added automatically at check-out.</p>
      {open && branchId && <AutoAudit branchId={branchId} />}
    </Dialog>
  );
}

interface AuditSchedule {
  timeZone: string;
  items: { branchId: string; branchName: string; enabled: boolean; localTime: string; updatedByName: string | null }[];
  runs: { _id: string; branchId: string; night: string; trigger: 'schedule' | 'manual'; status: 'running' | 'done' | 'failed'; posted: number; inHouse: number; byName?: string; error: string | null }[];
}

/** Automatic night audit for the current branch: on/off, local time, and the last few runs. */
function AutoAudit({ branchId }: { branchId: string }) {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('hotel.room.manage');
  const q = useQuery({ queryKey: ['hotel', 'night-audit-schedule', branchId], queryFn: () => tenantApi.get<AuditSchedule>('/hotel/night-audit/schedule', { branchId }) });
  const item = q.data?.items.find((i) => i.branchId === branchId);
  const [draft, setDraft] = useState<{ enabled: boolean; localTime: string } | null>(null);
  const value = draft ?? (item ? { enabled: item.enabled, localTime: item.localTime } : null);
  const save = useMutation({
    mutationFn: (v: { enabled: boolean; localTime: string }) => tenantApi.put('/hotel/night-audit/schedule', { branchId, ...v }),
    onSuccess: (_r, v) => { toast.success(v.enabled ? `Night audit will run by itself at ${v.localTime} every day` : 'Automatic night audit turned off'); setDraft(null); void qc.invalidateQueries({ queryKey: ['hotel', 'night-audit-schedule'] }); },
    onError: toast.error,
  });
  const runs = (q.data?.runs ?? []).filter((r) => r.branchId === branchId).slice(0, 4);
  return (
    <section aria-label="Automatic night audit" className="mt-4 rounded-[12px] border border-line bg-sunken/40 p-3.5">
      <h3 className="mb-2 text-[13px] font-semibold">Automatic night audit</h3>
      {q.isLoading ? <Skeleton className="h-16 w-full" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : value && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Checkbox label="Run it for me every day" description="Before 12:00 it posts the previous night; from 12:00 it posts that night." checked={value.enabled} disabled={!editable} onChange={(e) => setDraft({ ...value, enabled: e.target.checked })} />
            <label className="flex flex-col gap-1 text-[12px] text-ink-3">
              Time ({q.data!.timeZone === 'Asia/Kolkata' ? 'IST' : q.data!.timeZone})
              <Input type="time" aria-label="Night audit time" className="w-32" value={value.localTime} disabled={!editable} onChange={(e) => setDraft({ ...value, localTime: e.target.value })} />
            </label>
            {editable && <Button size="sm" variant="primary" disabled={!draft} loading={save.isPending} onClick={() => save.mutate(value)}>Save</Button>}
          </div>
          {!editable && <p className="mt-2 text-[12px] text-ink-3">Only managers who can change rooms and rates can change this.</p>}
          {runs.length > 0 && (
            <ul className="mt-3 space-y-1 text-[12.5px]" aria-label="Recent night audits">
              {runs.map((r) => (
                <li key={r._id} className="flex items-center gap-2">
                  <Badge tone={r.status === 'done' ? 'positive' : r.status === 'failed' ? 'danger' : 'info'}>{r.status}</Badge>
                  <span>{fmtDay(r.night)}</span>
                  <span className="text-ink-3">{r.posted} posted · {r.inHouse} in house · {r.trigger === 'schedule' ? 'automatic' : `by ${r.byName ?? 'staff'}`}</span>
                  {r.error && <span className="text-danger">{r.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
