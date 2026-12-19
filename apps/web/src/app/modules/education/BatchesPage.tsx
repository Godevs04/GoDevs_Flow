import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCheck, ChevronLeft, ChevronRight, Layers, Lock, Plus, Save, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Kbd, MoneyInput, PageHeader, Panel, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { type Batch, type Course, MARK_TONE, WEEKDAYS, localDay, pctText, timing, useBatches, useCourses } from './shared';

type Mark = 'present' | 'absent' | 'late' | 'excused';
const KEYS: Record<string, Mark> = { p: 'present', a: 'absent', l: 'late', e: 'excused' };

export function BatchesPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [status, setStatus] = useState<'upcoming,running' | 'completed,cancelled'>('upcoming,running');
  const batches = useBatches({ branchId: branchId ?? undefined, status });
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [courses, setCourses] = useState(false);
  const [lockSettings, setLockSettings] = useState(false);
  const items = batches.data?.items ?? [];
  const current = items.find((b) => b._id === selected) ?? items[0];
  return (
    <>
      <PageHeader title="Batches & attendance" description="Who is in each batch, today's attendance and the month register."
        actions={<>
          {can('education.batch.manage') && <Button icon={<Lock className="size-4" />} onClick={() => setLockSettings(true)}>Attendance lock</Button>}
          {can('education.batch.manage') && <Button icon={<Layers className="size-4" />} onClick={() => setCourses(true)}>Courses & fees</Button>}
          {can('education.batch.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New batch</Button>}
        </>} />
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Panel flush title={<Tabs value={status} onChange={setStatus} items={[{ value: 'upcoming,running', label: 'Running' }, { value: 'completed,cancelled', label: 'Past' }]} />}>
          {batches.isLoading ? <TableSkeleton rows={6} cols={1} />
            : batches.isError ? <ErrorState error={batches.error} onRetry={() => batches.refetch()} />
            : !items.length ? <EmptyState icon={<Users className="size-6" />} title="No batches" body={status === 'upcoming,running' ? 'Create a course, then a batch with its timing, faculty and seats.' : 'Completed batches appear here.'} />
            : (
              <ul className="divide-y divide-line" aria-label="Batches">
                {items.map((b) => {
                  const fill = Math.round((b.enrolledCount / b.capacity) * 100);
                  return (
                    <li key={b._id}>
                      <button onClick={() => setSelected(b._id)} aria-current={current?._id === b._id || undefined}
                        className={cn('w-full px-4 py-3 text-left transition hover:bg-brand-soft/40', current?._id === b._id && 'bg-brand-soft/70')}>
                        <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{b.name}</span><span className="text-2xs text-ink-3 tabular">{b.enrolledCount}/{b.capacity}</span></div>
                        <p className="truncate text-2xs text-ink-3">{timing(b)}{b.facultyNames.length ? ` · ${b.facultyNames.join(', ')}` : ''}</p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken"><div className={cn('h-full rounded-full', fill >= 100 ? 'bg-danger' : fill >= 85 ? 'bg-warning' : 'bg-brand')} style={{ width: `${Math.min(100, fill)}%` }} /></div>
                          <span className="w-20 text-right text-2xs text-ink-3">{b.attendanceRate30d == null ? 'no sessions' : `${pctText(b.attendanceRate30d)} att.`}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
        </Panel>
        {current ? <BatchDetail key={current._id} batch={current} /> : <Panel><EmptyState title="Choose a batch" /></Panel>}
      </div>
      <BatchDrawer open={creating} onClose={() => setCreating(false)} />
      <CoursesDrawer open={courses} onClose={() => setCourses(false)} />
      {lockSettings && <AttendanceLockDialog onClose={() => setLockSettings(false)} />}
    </>
  );
}

function BatchDetail({ batch }: { batch: Batch }) {
  const can = useCan();
  const [tab, setTab] = useState<'mark' | 'register' | 'roster'>(can('education.attendance.view') ? 'mark' : 'roster');
  return (
    <Panel flush title={<span>{batch.name} <span className="font-normal text-ink-3">· {batch.courseName} · {timing(batch)}{batch.room ? ` · ${batch.room}` : ''}</span></span>}
      actions={<Tabs value={tab} onChange={setTab} items={[...(can('education.attendance.view') ? [{ value: 'mark' as const, label: 'Mark attendance' }, { value: 'register' as const, label: 'Register' }] : []), { value: 'roster' as const, label: `Students (${batch.enrolledCount})` }]} />}>
      {tab === 'mark' && <MarkAttendance batch={batch} />}
      {tab === 'register' && <Register batch={batch} />}
      {tab === 'roster' && <Roster batch={batch} />}
    </Panel>
  );
}

interface AttendanceSheet { date: string; locked?: boolean; editWindowDays?: number; session: { topic?: string; takenByName?: string; takenAt?: string } | null; students: { studentId: string; name: string; admissionNo: string; status: Mark | null }[] }

/** Bulk marking: everyone starts present; P/A/L/E mark the focused row and move down, Ctrl+S saves. */
function MarkAttendance({ batch }: { batch: Batch }) {
  const qc = useQueryClient();
  const can = useCan();
  const [day, setDay] = useState(localDay());
  const q = useQuery({ queryKey: ['edu-attendance', batch._id, day], queryFn: () => tenantApi.get<AttendanceSheet>(`/education/batches/${batch._id}/attendance`, { date: day }) });
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [topic, setTopic] = useState('');
  const [focus, setFocus] = useState(0);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const students = q.data?.students ?? [];
  useEffect(() => {
    if (!q.data) return;
    setMarks(Object.fromEntries(q.data.students.map((s) => [s.studentId, s.status ?? 'present'])));
    setTopic(q.data.session?.topic ?? '');
    setFocus(0);
  }, [q.data]);
  const isClassDay = batch.days.includes(new Date(`${day}T12:00:00`).getDay());
  const save = useMutation({
    mutationFn: () => tenantApi.put(`/education/batches/${batch._id}/attendance`, { date: day, topic: topic || undefined, marks: students.map((s) => ({ studentId: s.studentId, status: marks[s.studentId] ?? 'present' })) }),
    onSuccess: () => {
      toast.success(`Attendance saved for ${date(day)}`);
      void qc.invalidateQueries({ queryKey: ['edu-attendance', batch._id] });
      void qc.invalidateQueries({ queryKey: ['edu-register', batch._id] });
      void qc.invalidateQueries({ queryKey: ['edu-batches'] });
    },
    onError: (e) => toast.error(e),
  });
  const locked = !!q.data?.locked;
  const canSave = can('education.attendance.create') && students.length > 0 && day <= localDay() && !locked;
  const move = useCallback((i: number) => {
    const n = Math.max(0, Math.min(students.length - 1, i));
    setFocus(n);
    rows.current[n]?.focus();
  }, [students.length]);
  const onKey = (e: React.KeyboardEvent, i: number, id: string) => {
    const k = e.key.toLowerCase();
    if (KEYS[k] && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setMarks((m) => ({ ...m, [id]: KEYS[k]! })); move(i + 1); }
    else if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); move(i + 1); }
    else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); move(i - 1); }
    else if (e.key === ' ') { e.preventDefault(); setMarks((m) => ({ ...m, [id]: m[id] === 'present' ? 'absent' : 'present' })); }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (canSave && !save.isPending) save.mutate(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [canSave, save]);
  const counts = students.reduce((a, s) => ((a[marks[s.studentId] ?? 'present'] += 1), a), { present: 0, absent: 0, late: 0, excused: 0 } as Record<Mark, number>);
  const shift = (n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); setDay(localDay(d)); };
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
        <div className="flex items-end gap-1">
          <Button size="md" variant="ghost" aria-label="Previous day" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
          <Field label="Class date">{(p) => <Input {...p} type="date" max={localDay()} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-40" />}</Field>
          <Button size="md" variant="ghost" aria-label="Next day" disabled={day >= localDay()} onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
        </div>
        <Field label="Topic covered" optional className="min-w-[220px] flex-1">{(p) => <Input {...p} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Organic chemistry — isomerism" />}</Field>
        <Button icon={<CheckCheck className="size-4" />} onClick={() => setMarks(Object.fromEntries(students.map((s) => [s.studentId, 'present'])))} disabled={!students.length}>All present</Button>
        <Button variant="primary" icon={<Save className="size-4" />} disabled={!canSave} loading={save.isPending} onClick={() => save.mutate()}>{q.data?.session ? 'Update' : 'Save'} <Kbd>Ctrl S</Kbd></Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-[12.5px] text-ink-3">
        {(Object.keys(MARK_TONE) as Mark[]).map((m) => <span key={m} className="inline-flex items-center gap-1.5"><span className={cn('inline-flex size-5 items-center justify-center rounded-[5px] text-[10.5px] font-semibold', MARK_TONE[m]!.cls)}>{MARK_TONE[m]!.short}</span>{MARK_TONE[m]!.label} <b className="text-ink tabular">{counts[m]}</b></span>)}
        <span className="ml-auto">{q.data?.session ? `Marked by ${q.data.session.takenByName} · ${dateTime(q.data.session.takenAt)}` : 'Not marked yet'}{!isClassDay && ' · not a scheduled class day'}</span>
      </div>
      {locked && <p role="status" className="mx-4 mb-2 rounded-[10px] bg-warning-soft/70 px-3 py-2 text-[12.5px]">Attendance older than {q.data?.editWindowDays} day{q.data?.editWindowDays === 1 ? '' : 's'} is locked. Someone who can manage attendance (a branch manager) can still correct it.</p>}
      <p className="px-4 pb-2 text-2xs text-ink-3">Keys: <Kbd>P</Kbd> present · <Kbd>A</Kbd> absent · <Kbd>L</Kbd> late · <Kbd>E</Kbd> excused (moves to next) · <Kbd>↑</Kbd><Kbd>↓</Kbd> move · <Kbd>Space</Kbd> toggle</p>
      {q.isLoading ? <TableSkeleton rows={8} cols={3} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !students.length ? (
        <EmptyState title="No students on this date" body="Students enrolled after this date are not on its roll." />
      ) : (
        <ol className="divide-y divide-line border-t border-line" aria-label={`Attendance for ${date(day)}`}>
          {students.map((s, i) => {
            const m = marks[s.studentId] ?? 'present';
            return (
              <li key={s.studentId} ref={(el) => { rows.current[i] = el; }} tabIndex={i === focus ? 0 : -1} onFocus={() => setFocus(i)} onKeyDown={(e) => onKey(e, i, s.studentId)}
                aria-label={`${s.name}: ${MARK_TONE[m]!.label}`}
                className={cn('flex items-center gap-3 px-4 py-1.5 outline-none focus:bg-brand-soft/60', m === 'absent' && 'bg-danger-soft/30')}>
                <span className="w-6 text-right text-2xs text-ink-3 tabular">{i + 1}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="font-mono text-2xs text-ink-3">{s.admissionNo}</span></span>
                <div role="radiogroup" aria-label={`Mark ${s.name}`} className="flex gap-1">
                  {(Object.keys(MARK_TONE) as Mark[]).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={m === k} tabIndex={-1} title={MARK_TONE[k]!.label}
                      onClick={() => setMarks((x) => ({ ...x, [s.studentId]: k }))}
                      className={cn('size-8 rounded-[8px] text-[12px] font-semibold transition', m === k ? MARK_TONE[k]!.cls : 'bg-sunken text-ink-3 hover:text-ink')}>
                      {MARK_TONE[k]!.short}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function Register({ batch }: { batch: Batch }) {
  const [month, setMonth] = useState(localDay().slice(0, 7));
  const q = useQuery({ queryKey: ['edu-register', batch._id, month], queryFn: () => tenantApi.get<{ dates: string[]; topics: (string | null)[]; rows: { studentId: string; name: string; admissionNo: string; marks: (Mark | null)[]; rate: number | null }[] }>(`/education/batches/${batch._id}/register`, { month }) });
  const shift = (n: number) => { const [y, m] = month.split('-').map(Number); const d = new Date(y!, m! - 1 + n, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  const label = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  return (
    <div>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <Button size="sm" variant="ghost" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
        <span className="w-36 text-center font-medium">{label}</span>
        <Button size="sm" variant="ghost" aria-label="Next month" disabled={month >= localDay().slice(0, 7)} onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
        <span className="ml-auto text-2xs text-ink-3">{q.data ? `${q.data.dates.length} sessions` : ''}</span>
      </div>
      {q.isLoading ? <TableSkeleton rows={8} cols={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.dates.length ? (
        <EmptyState icon={<CalendarDays className="size-6" />} title="No sessions this month" />
      ) : (
        <div className="max-h-[560px] overflow-auto">
          <table className="border-collapse text-[12px]">
            <thead>
              <tr>
                <th scope="col" className="sticky top-0 left-0 z-[2] min-w-[190px] border-b border-line bg-[#f5f6fc] px-3 py-2 text-left font-semibold text-ink-3">Student</th>
                {q.data.dates.map((d, i) => <th key={d} scope="col" title={q.data!.topics[i] ?? undefined} className="sticky top-0 z-[1] border-b border-line bg-[#f5f6fc] px-0.5 py-2 text-center font-medium text-ink-3"><span className="block text-[10px]">{WEEKDAYS[new Date(`${d}T12:00:00`).getDay()]![0]}</span>{Number(d.slice(8))}</th>)}
                <th scope="col" className="sticky top-0 z-[1] border-b border-line bg-[#f5f6fc] px-3 py-2 text-right font-semibold text-ink-3">%</th>
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((r) => (
                <tr key={r.studentId} className="hover:bg-brand-soft/30">
                  <th scope="row" className="sticky left-0 z-[1] border-b border-line bg-white/95 px-3 py-1 text-left font-medium"><Link to={`/app/students/${r.studentId}`} className="hover:text-brand">{r.name}</Link></th>
                  {r.marks.map((m, i) => (
                    <td key={i} className="border-b border-line px-0.5 py-1 text-center">
                      {m ? <span className={cn('inline-flex size-5 items-center justify-center rounded-[4px] text-[10px] font-semibold', MARK_TONE[m]!.cls)} title={MARK_TONE[m]!.label}>{MARK_TONE[m]!.short}</span> : <span className="text-ink-3">·</span>}
                    </td>
                  ))}
                  <td className={cn('border-b border-line px-3 py-1 text-right font-semibold tabular', r.rate != null && r.rate < 7500 && 'text-danger')}>{pctText(r.rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Roster({ batch }: { batch: Batch }) {
  const q = useQuery({ queryKey: ['edu-batch', batch._id], queryFn: () => tenantApi.get<{ roster: { _id: string; studentId: string; studentName: string; admissionNo: string; netFeeMinor: number; paidMinor: number }[] }>(`/education/batches/${batch._id}`) });
  if (q.isLoading) return <TableSkeleton rows={6} cols={4} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const roster = q.data?.roster ?? [];
  if (!roster.length) return <EmptyState title="No students yet" body="Admit students into this batch from the Students screen." />;
  return (
    <Table>
      <thead><tr><Th>Adm. no</Th><Th>Student</Th><Th align="right">Net fee</Th><Th align="right">Paid</Th><Th align="right">Balance</Th></tr></thead>
      <tbody>
        {roster.map((r) => (
          <Tr key={r._id}>
            <Td className="font-mono text-2xs text-ink-3">{r.admissionNo}</Td>
            <Td><Link to={`/app/students/${r.studentId}`} className="font-medium hover:text-brand">{r.studentName}</Link></Td>
            <Td align="right">{money(r.netFeeMinor)}</Td><Td align="right">{money(r.paidMinor)}</Td>
            <Td align="right">{r.netFeeMinor - r.paidMinor > 0 ? money(r.netFeeMinor - r.paidMinor) : <span className="text-positive">Paid up</span>}</Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

function BatchDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const courses = useCourses();
  const staff = useQuery({ queryKey: ['employees', 'faculty-pick'], queryFn: () => tenantApi.get<{ items: { _id: string; name: string; designation?: string }[] }>('/employees', { limit: 100, status: 'active' }), enabled: open && can('hrm.employee.view') });
  const blank = { courseId: '', code: '', name: '', startTime: '16:00', endTime: '18:00', room: '', capacity: '30', startDate: localDay() };
  const [f, setF] = useState(blank);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [faculty, setFaculty] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => tenantApi.post('/education/batches', { branchId, courseId: f.courseId, code: f.code, name: f.name, startTime: f.startTime || undefined, endTime: f.endTime || undefined, room: f.room || undefined, capacity: Number(f.capacity), startDate: f.startDate || undefined, days, facultyIds: faculty }),
    onSuccess: () => { toast.success('Batch created'); void qc.invalidateQueries({ queryKey: ['edu-batches'] }); setF(blank); setFaculty([]); setErrors({}); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer open={open} onClose={onClose} title="New batch" subtitle="Seats set the admission limit; enrolment refuses students beyond it."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.courseId || !f.code || !f.name || !branchId} loading={m.isPending} onClick={() => m.mutate()}>Create batch</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Course" className="col-span-2" error={errors.courseId}>{(p) => <Select {...p} value={f.courseId} onChange={set('courseId')}><option value="">Choose a course</option>{courses.data?.items.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</Select>}</Field>
        <Field label="Code" error={errors.code}>{(p) => <Input {...p} value={f.code} onChange={set('code')} placeholder="NEET-M26" />}</Field>
        <Field label="Seats" error={errors.capacity}>{(p) => <Input {...p} type="number" min={1} value={f.capacity} onChange={set('capacity')} />}</Field>
        <Field label="Batch name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={set('name')} placeholder="NEET 2027 — Morning" />}</Field>
        <Field label="Starts at" error={errors.startTime}>{(p) => <Input {...p} type="time" value={f.startTime} onChange={set('startTime')} />}</Field>
        <Field label="Ends at" error={errors.endTime}>{(p) => <Input {...p} type="time" value={f.endTime} onChange={set('endTime')} />}</Field>
        <fieldset className="col-span-2">
          <legend className="mb-1 text-[13px] font-medium text-ink-2">Class days</legend>
          <div className="flex gap-1">
            {WEEKDAYS.map((d, i) => <button key={d} type="button" aria-pressed={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())} className={cn('h-8 w-11 rounded-[8px] text-[12.5px] font-medium', days.includes(i) ? 'bg-brand text-white' : 'bg-sunken text-ink-3')}>{d}</button>)}
          </div>
          {errors.days && <p role="alert" className="mt-1 text-[12px] text-danger">{errors.days}</p>}
        </fieldset>
        <Field label="Room" optional>{(p) => <Input {...p} value={f.room} onChange={set('room')} />}</Field>
        <Field label="Start date" optional>{(p) => <Input {...p} type="date" value={f.startDate} onChange={set('startDate')} />}</Field>
        <fieldset className="col-span-2">
          <legend className="mb-1 text-[13px] font-medium text-ink-2">Faculty</legend>
          {!can('hrm.employee.view') ? <p className="text-[12.5px] text-ink-3">Your role cannot view the employee list; faculty can be added later by a manager.</p>
            : staff.isLoading ? <Skeleton className="h-16" />
            : (
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {staff.data?.items.map((e) => <button key={e._id} type="button" aria-pressed={faculty.includes(e._id)} onClick={() => setFaculty(faculty.includes(e._id) ? faculty.filter((x) => x !== e._id) : [...faculty, e._id])} className={cn('rounded-full border px-2.5 py-1 text-[12.5px]', faculty.includes(e._id) ? 'border-brand bg-brand-soft text-brand-strong' : 'border-line-strong text-ink-2')}>{e.name}{e.designation ? <span className="text-ink-3"> · {e.designation}</span> : null}</button>)}
              </div>
            )}
        </fieldset>
      </div>
    </Drawer>
  );
}

interface PlanRow { label: string; dueAfterDays: string; amountMinor: number | null }

function CoursesDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const courses = useCourses(true);
  const [edit, setEdit] = useState<Course | 'new' | null>(null);
  const blank = { code: '', name: '', durationMonths: '12', feeMinor: null as number | null, mode: 'taxable' as 'exempt' | 'taxable', rate: '18', sac: '999293' };
  const [f, setF] = useState(blank);
  const [plan, setPlan] = useState<PlanRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (edit === 'new') { setF(blank); setPlan([]); }
    else if (edit) {
      setF({ code: edit.code, name: edit.name, durationMonths: String(edit.durationMonths ?? ''), feeMinor: edit.feeMinor, mode: edit.gst.mode, rate: String(edit.gst.rate / 100), sac: edit.gst.sac ?? '' });
      setPlan(edit.plan.map((p) => ({ label: p.label, dueAfterDays: String(p.dueAfterDays), amountMinor: p.amountMinor })));
    }
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);
  const planTotal = plan.reduce((a, p) => a + (p.amountMinor ?? 0), 0);
  const rateBp = Math.round(Number(f.rate || 0) * 100);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, durationMonths: f.durationMonths ? Number(f.durationMonths) : undefined, feeMinor: f.feeMinor, gst: { mode: f.mode, rate: f.mode === 'taxable' ? rateBp : 0, sac: f.sac || undefined }, plan: plan.map((p) => ({ label: p.label, dueAfterDays: Number(p.dueAfterDays || 0), amountMinor: p.amountMinor ?? 0 })) };
      return edit === 'new' ? tenantApi.post('/education/courses', { ...body, code: f.code }) : tenantApi.patch(`/education/courses/${(edit as Course)._id}`, body);
    },
    onSuccess: () => { toast.success('Course saved'); void qc.invalidateQueries({ queryKey: ['edu-courses'] }); setEdit(null); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const archive = useMutation({
    mutationFn: (c: Course) => tenantApi.patch(`/education/courses/${c._id}`, { status: c.status === 'active' ? 'archived' : 'active' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['edu-courses'] }),
    onError: (e) => toast.error(e),
  });
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const valid = f.name && (edit !== 'new' || f.code) && f.feeMinor && (!plan.length || planTotal === f.feeMinor) && (f.mode === 'exempt' || rateBp > 0);
  return (
    <Drawer open={open} onClose={() => (setEdit(null), onClose())} width={640} title={edit ? (edit === 'new' ? 'New course' : `Edit ${edit.name}`) : 'Courses & fee structure'}
      subtitle={edit ? undefined : 'GST on fees is set per course by the institute (exempt or taxable at the rate you enter). Confirm the position with your tax adviser.'}
      footer={edit ? <><Button onClick={() => setEdit(null)}>Back</Button><Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>Save course</Button></> : <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>New course</Button>}>
      {!edit ? (
        courses.isLoading ? <Skeleton className="h-40" /> : courses.isError ? <ErrorState error={courses.error} onRetry={() => courses.refetch()} /> : !courses.data?.items.length ? <EmptyState title="No courses yet" body="Add a course with its fee and instalment plan." /> : (
          <ul className="space-y-2">
            {courses.data.items.map((c) => (
              <li key={c._id} className={cn('rounded-[14px] border border-line bg-white/70 p-3', c.status !== 'active' && 'opacity-60')}>
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-medium">{c.name} <span className="font-mono text-2xs text-ink-3">{c.code}</span></p><p className="text-2xs text-ink-3">{c.durationMonths ? `${c.durationMonths} months · ` : ''}{c.activeStudents ?? 0} studying · {c.gst.mode === 'exempt' ? 'GST exempt' : `GST ${c.gst.rate / 100}% inclusive`}{c.gst.sac ? ` · SAC ${c.gst.sac}` : ''}</p></div>
                  <span className="font-semibold tabular">{money(c.feeMinor)}</span>
                </div>
                {c.plan.length > 0 && <p className="mt-1.5 text-[12px] text-ink-2">{c.plan.map((p) => `${p.label} ${money(p.amountMinor)}${p.dueAfterDays ? ` (+${p.dueAfterDays}d)` : ''}`).join(' · ')}</p>}
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => setEdit(c)}>Edit</Button>
                  <Button size="sm" variant="ghost" loading={archive.isPending && archive.variables?._id === c._id} onClick={() => archive.mutate(c)}>{c.status === 'active' ? 'Archive' : 'Restore'}</Button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Code" error={errors.code}>{(p) => <Input {...p} disabled={edit !== 'new'} value={f.code} onChange={set('code')} placeholder="NEET-LT" />}</Field>
          <Field label="Duration (months)" optional>{(p) => <Input {...p} type="number" min={1} value={f.durationMonths} onChange={set('durationMonths')} />}</Field>
          <Field label="Course name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={set('name')} />}</Field>
          <Field label="Total fee" hint={f.mode === 'taxable' ? 'What the family pays, GST included' : undefined} error={errors.feeMinor}>{(p) => <MoneyInput {...p} value={f.feeMinor} onChange={(v) => setF({ ...f, feeMinor: v })} />}</Field>
          <Field label="GST on this course" hint="Your institute's decision; the app does not decide it">{(p) => <Select {...p} value={f.mode} onChange={set('mode')}><option value="taxable">Taxable</option><option value="exempt">Exempt</option></Select>}</Field>
          {f.mode === 'taxable' && <>
            <Field label="GST rate %" error={errors['gst.rate']}>{(p) => <Input {...p} inputMode="decimal" value={f.rate} onChange={set('rate')} />}</Field>
            <Field label="SAC" optional>{(p) => <Input {...p} value={f.sac} onChange={set('sac')} />}</Field>
          </>}
          <fieldset className="col-span-2 space-y-2">
            <legend className="mb-1 text-[13px] font-medium text-ink-2">Instalment plan <span className="font-normal text-ink-3">(optional; due days count from admission)</span></legend>
            {plan.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_110px_140px_auto] items-center gap-2">
                <Input aria-label="Instalment name" value={p.label} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <Input aria-label="Due after days" type="number" min={0} value={p.dueAfterDays} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, dueAfterDays: e.target.value } : x)))} />
                <MoneyInput aria-label="Instalment amount" value={p.amountMinor} onChange={(v) => setPlan(plan.map((x, j) => (j === i ? { ...x, amountMinor: v } : x)))} />
                <Button size="sm" variant="ghost" onClick={() => setPlan(plan.filter((_, j) => j !== i))}>Remove</Button>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setPlan([...plan, { label: plan.length ? `Instalment ${plan.length + 1}` : 'At admission', dueAfterDays: plan.length ? String(plan.length * 60) : '0', amountMinor: null }])}>Add instalment</Button>
              {plan.length > 0 && <span className={cn('text-[12.5px]', planTotal === f.feeMinor ? 'text-positive' : 'text-warning')}>{money(planTotal)} of {money(f.feeMinor ?? 0)}</span>}
            </div>
            {errors.plan && <p role="alert" className="text-[12px] text-danger">{errors.plan}</p>}
          </fieldset>
          <p className="col-span-2 text-2xs text-ink-3">Fee changes apply to new admissions; existing students keep their plan.</p>
        </div>
      )}
    </Drawer>
  );
}


function AttendanceLockDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['edu-settings'], queryFn: () => tenantApi.get<{ attendanceEditDays: number }>('/education/settings') });
  const [days, setDays] = useState<number | null>(null);
  const value = days ?? q.data?.attendanceEditDays ?? 3;
  const m = useMutation({
    mutationFn: () => tenantApi.patch('/education/settings', { attendanceEditDays: value }),
    onSuccess: () => { toast.success('Saved'); void qc.invalidateQueries({ queryKey: ['edu-settings'] }); void qc.invalidateQueries({ queryKey: ['edu-attendance'] }); onClose(); },
    onError: (e) => toast.error(e),
  });
  return (
    <Dialog open onClose={onClose} title="Attendance lock"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={days == null} loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      {q.isLoading ? <Skeleton className="h-16" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-3 text-[13px]">
          <Field label="Faculty can mark or change attendance for the last" hint="days, counting back from today">{(p) => <Input {...p} type="number" min={0} max={60} value={value} onChange={(e) => setDays(Math.max(0, Math.min(60, Number(e.target.value) || 0)))} className="w-28" />}</Field>
          <p className="text-ink-3">Older days are locked. People allowed to manage attendance (branch managers by default) can still correct them; every change is kept in the audit log.</p>
        </div>
      )}
    </Dialog>
  );
}
