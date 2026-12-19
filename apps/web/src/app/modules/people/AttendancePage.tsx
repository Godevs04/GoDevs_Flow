import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CalendarCheck, CheckCheck, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, Input, PageHeader, Panel, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { ATT, ATT_CYCLE, AttChip, DOW, LEAVE_LABEL, monthLabel, shiftMonth, thisMonth, todayISO, type AttStatus } from './shared';

export function AttendancePage() {
  const [view, setView] = useState<'day' | 'month'>('day');
  return (
    <>
      <PageHeader title="Attendance" description="Mark the day in one pass; payroll reads absences and unpaid leave from here. Unmarked days count as present."
        actions={<Tabs value={view} onChange={setView} items={[{ value: 'day', label: 'Daily register' }, { value: 'month', label: 'Month grid' }]} />} />
      <div className="mb-3 flex flex-wrap gap-3 text-[12px] text-ink-3">
        {(Object.keys(ATT) as AttStatus[]).map((s) => <span key={s} className="inline-flex items-center gap-1.5"><AttChip status={s} className="size-5 text-[9.5px]" />{ATT[s].label}</span>)}
      </div>
      {view === 'day' ? <DayView /> : <MonthGrid />}
    </>
  );
}

// ---------------------------------------------------------------- day

interface DayRow { employee: { _id: string; name: string; code: string; designation?: string; department?: string }; mark: { status: AttStatus; checkIn?: string; checkOut?: string; overtimeMinutes?: number; note?: string; markedBy?: string } | null; suggested: AttStatus | null; leaveType?: string }
type Entry = { status: AttStatus | null; checkIn: string; checkOut: string };

function DayView() {
  const can = useCan();
  const qc = useQueryClient();
  const [day, setDay] = useState(todayISO());
  const [edits, setEdits] = useState<Record<string, Entry>>({});
  const q = useQuery({ queryKey: ['attendance', 'day', day], queryFn: () => tenantApi.get<{ date: string; holiday: { name: string } | null; rows: DayRow[] }>('/attendance', { date: day }) });
  const rows = q.data?.rows ?? [];
  const current = (r: DayRow): Entry => edits[r.employee._id] ?? { status: r.mark?.status ?? null, checkIn: r.mark?.checkIn ?? '', checkOut: r.mark?.checkOut ?? '' };
  const dirty = Object.keys(edits).filter((id) => edits[id]!.status);
  const anyMarked = rows.some((r) => r.mark);
  const canWrite = anyMarked ? can('hrm.attendance.edit') || can('hrm.attendance.create') : can('hrm.attendance.create');
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ saved: number }>('/attendance', {
      date: day,
      entries: dirty.map((id) => ({ employeeId: id, status: edits[id]!.status, checkIn: edits[id]!.checkIn || undefined, checkOut: edits[id]!.checkOut || undefined })),
    }),
    onSuccess: (r) => { toast.success(`Saved ${r.saved} for ${date(day)}`); setEdits({}); void qc.invalidateQueries({ queryKey: ['attendance'] }); },
    onError: toast.error,
  });
  const markAll = () => {
    const next: Record<string, Entry> = { ...edits };
    for (const r of rows) {
      const cur = current(r);
      if (!cur.status) next[r.employee._id] = { ...cur, status: r.suggested ?? 'present' };
    }
    setEdits(next);
  };
  const setEntry = (id: string, p: Partial<Entry>, r: DayRow) => setEdits((e) => ({ ...e, [id]: { ...current(r), ...p } }));
  const future = day > todayISO();
  const counts = rows.reduce<Record<string, number>>((a, r) => { const s = current(r).status; if (s) a[s] = (a[s] ?? 0) + 1; return a; }, {});

  return (
    <Panel flush>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <Button size="sm" variant="ghost" aria-label="Previous day" icon={<ChevronLeft className="size-4" />} onClick={() => { setEdits({}); setDay(shiftDay(day, -1)); }} />
        <Input type="date" aria-label="Date" className="w-40" max={todayISO()} value={day} onChange={(e) => { if (e.target.value) { setEdits({}); setDay(e.target.value); } }} />
        <Button size="sm" variant="ghost" aria-label="Next day" disabled={day >= todayISO()} icon={<ChevronRight className="size-4" />} onClick={() => { setEdits({}); setDay(shiftDay(day, 1)); }} />
        <span className="text-[13px] font-medium text-ink-2">{DOW[new Date(`${day}T12:00:00`).getDay()]}</span>
        {q.data?.holiday && <Badge tone="violet">Holiday · {q.data.holiday.name}</Badge>}
        <span className="ml-2 flex gap-2 text-[12px] text-ink-3">{(Object.keys(counts) as AttStatus[]).map((s) => <span key={s}>{ATT[s].short} <b className="text-ink tabular">{counts[s]}</b></span>)}</span>
        {canWrite && !future && (
          <div className="ml-auto flex gap-2">
            <Button size="sm" icon={<CheckCheck className="size-3.5" />} onClick={markAll} disabled={!rows.length}>Fill unmarked</Button>
            <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} disabled={!dirty.length} loading={save.isPending} onClick={() => save.mutate()}>Save {dirty.length || ''}</Button>
          </div>
        )}
      </div>
      {q.isLoading ? <TableSkeleton cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !rows.length ? (
        <EmptyState icon={<CalendarCheck className="size-6" />} title="No one on the roll for this day" body="Employees appear here from their joining date." action={<Link to="/app/employees"><Button>Go to employees</Button></Link>} />
      ) : (
        <Table>
          <thead><tr><Th>Employee</Th><Th>Status</Th><Th>In</Th><Th>Out</Th><Th>Note</Th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const cur = current(r);
              const changed = Boolean(edits[r.employee._id]);
              return (
                <Tr key={r.employee._id} className={changed ? 'bg-brand-soft/25' : undefined}>
                  <Td><span className="font-medium">{r.employee.name}</span><span className="block text-2xs text-ink-3">{r.employee.code}{r.employee.designation ? ` · ${r.employee.designation}` : ''}</span></Td>
                  <Td>
                    <div role="radiogroup" aria-label={`Status for ${r.employee.name}`} className="flex gap-1">
                      {(['present', 'absent', 'half_day', 'leave', 'week_off', 'holiday'] as AttStatus[]).map((s) => {
                        const on = cur.status === s;
                        return (
                          <button key={s} role="radio" aria-checked={on} disabled={!canWrite || future} title={ATT[s].label} onClick={() => setEntry(r.employee._id, { status: s }, r)}
                            className={cn('h-7 min-w-8 rounded-[7px] border px-1.5 text-[11px] font-bold transition', on ? `${ATT[s].cls} shadow-sm ring-2 ring-current/20` : 'border-line bg-solid/70 text-ink-3 hover:border-line-strong disabled:opacity-50', !on && r.suggested === s && 'border-dashed border-brand/50 text-brand')}>
                            {ATT[s].short}
                          </button>
                        );
                      })}
                    </div>
                  </Td>
                  <Td><input type="time" aria-label="Check in" disabled={!canWrite || future} value={cur.checkIn} onChange={(e) => setEntry(r.employee._id, { checkIn: e.target.value }, r)} className="h-8 rounded-[8px] border border-line-strong bg-solid/80 px-2 text-[12.5px] tabular disabled:opacity-50" /></Td>
                  <Td><input type="time" aria-label="Check out" disabled={!canWrite || future} value={cur.checkOut} onChange={(e) => setEntry(r.employee._id, { checkOut: e.target.value }, r)} className="h-8 rounded-[8px] border border-line-strong bg-solid/80 px-2 text-[12.5px] tabular disabled:opacity-50" /></Td>
                  <Td className="text-[12.5px] text-ink-3">
                    {r.leaveType && <Badge tone="info">{LEAVE_LABEL[r.leaveType] ?? r.leaveType} leave approved</Badge>}
                    {r.mark?.note && <span className="ml-1">{r.mark.note}</span>}
                    {r.mark?.markedBy && <span className="block text-2xs">by {r.mark.markedBy}</span>}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

function shiftDay(d: string, by: number) {
  const x = new Date(`${d}T12:00:00`);
  x.setDate(x.getDate() + by);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- month

interface MonthData { month: string; employees: { _id: string; name: string; code: string; designation?: string }[]; grid: Record<string, Record<string, AttStatus>>; holidays: { date: string; name: string }[] }

function MonthGrid() {
  const can = useCan();
  const qc = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const q = useQuery({ queryKey: ['attendance', 'month', month], queryFn: () => tenantApi.get<MonthData>('/attendance/month', { month }), placeholderData: (p) => p });
  const [y, m] = month.split('-').map(Number) as [number, number];
  const dim = new Date(y, m, 0).getDate();
  const dates = useMemo(() => Array.from({ length: dim }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`), [month, dim]);
  const holidays = new Map((q.data?.holidays ?? []).map((h) => [h.date, h.name]));
  const today = todayISO();
  const mark = useMutation({
    mutationFn: (v: { employeeId: string; date: string; status: AttStatus }) => tenantApi.post('/attendance', { date: v.date, entries: [{ employeeId: v.employeeId, status: v.status }] }),
    onMutate: async (v) => {
      // optimistic: paint the chip immediately
      const key = ['attendance', 'month', month];
      const prev = qc.getQueryData<MonthData>(key);
      if (prev) qc.setQueryData<MonthData>(key, { ...prev, grid: { ...prev.grid, [v.employeeId]: { ...prev.grid[v.employeeId], [v.date]: v.status } } });
      return { prev };
    },
    onError: (e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(['attendance', 'month', month], ctx.prev); toast.error(e); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['attendance', 'day'] }),
  });
  const canCreate = can('hrm.attendance.create');
  const canEdit = can('hrm.attendance.edit');
  const cycle = (empId: string, d: string, cur?: AttStatus) => {
    if (d > today) return;
    if (cur ? !canEdit : !canCreate) return toast.error(cur ? 'Changing marked attendance needs the attendance edit permission' : 'You cannot mark attendance');
    const next = ATT_CYCLE[(cur ? ATT_CYCLE.indexOf(cur) + 1 : 0) % ATT_CYCLE.length]!;
    mark.mutate({ employeeId: empId, date: d, status: next });
  };

  return (
    <Panel flush>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Button size="sm" variant="ghost" aria-label="Previous month" icon={<ChevronLeft className="size-4" />} onClick={() => setMonth(shiftMonth(month, -1))} />
        <motion.h2 key={month} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="min-w-40 text-center text-[15px] font-semibold">{monthLabel(month)}</motion.h2>
        <Button size="sm" variant="ghost" aria-label="Next month" disabled={month >= thisMonth()} icon={<ChevronRight className="size-4" />} onClick={() => setMonth(shiftMonth(month, 1))} />
        <span className="ml-auto text-[12px] text-ink-3">Click a day to cycle P → A → ½ → L → WO</span>
      </div>
      {q.isLoading ? <TableSkeleton cols={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.employees.length ? (
        <EmptyState icon={<CalendarCheck className="size-6" />} title="No active employees" />
      ) : (
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-0 text-[12px]">
            <thead>
              <tr>
                <th className="sticky left-0 z-[2] min-w-[190px] border-b border-line bg-[#f5f6fc] px-4 py-2 text-left text-[11.5px] font-semibold text-ink-3 uppercase">Employee</th>
                {dates.map((d) => {
                  const dow = new Date(`${d}T12:00:00`).getDay();
                  return (
                    <th key={d} title={holidays.get(d)} className={cn('border-b border-line px-0.5 py-1.5 text-center font-medium', dow === 0 ? 'bg-sunken/80 text-ink-3' : 'bg-[#f5f6fc] text-ink-2', holidays.has(d) && 'bg-[#efe9ff] text-violet', d === today && 'text-brand')}>
                      <span className="block text-2xs">{DOW[dow]![0]}</span>
                      <span className={cn('tabular', d === today && 'rounded-full bg-brand px-1 text-white')}>{Number(d.slice(8))}</span>
                    </th>
                  );
                })}
                <th className="border-b border-line bg-[#f5f6fc] px-3 text-right text-[11.5px] font-semibold text-ink-3 uppercase">P / A</th>
              </tr>
            </thead>
            <tbody>
              {q.data.employees.map((e) => {
                const row = q.data!.grid[e._id] ?? {};
                const p = Object.values(row).filter((s) => s === 'present').length + Object.values(row).filter((s) => s === 'half_day').length / 2;
                const a = Object.values(row).filter((s) => s === 'absent').length;
                return (
                  <tr key={e._id} className="group">
                    <td className="sticky left-0 z-[1] border-b border-line bg-solid/95 px-4 py-1.5 group-hover:bg-brand-soft/60">
                      <span className="block font-medium">{e.name}</span><span className="block text-2xs text-ink-3">{e.code}</span>
                    </td>
                    {dates.map((d) => {
                      const s = row[d];
                      return (
                        <td key={d} className={cn('border-b border-line px-0.5 py-1 text-center', holidays.has(d) && 'bg-[#efe9ff]/40')}>
                          <button aria-label={`${e.name} ${d}: ${s ? ATT[s].label : 'not marked'}`} disabled={d > today} onClick={() => cycle(e._id, d, s)}
                            className="rounded-[7px] transition hover:scale-110 focus-visible:outline-2 disabled:cursor-default disabled:opacity-30">
                            <AttChip status={s} className="size-6 text-[10px]" />
                          </button>
                        </td>
                      );
                    })}
                    <td className="border-b border-line px-3 text-right font-medium tabular whitespace-nowrap"><span className="text-positive">{p}</span> / <span className={a ? 'text-danger' : 'text-ink-3'}>{a}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
