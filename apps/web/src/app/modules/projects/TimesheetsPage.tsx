import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pencil, Timer, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, QtyInput, Select, Table, TableSkeleton, Td, Th, Tr, qty, toast } from '../../../ui';
import { PersonSelect, ProjectSelect, isoDay, personKey, toPerson, usePeople } from './shared';

interface Entry { _id: string; projectId: string; project?: { code: string; name: string }; taskId?: string; taskTitle?: string; date: string; person: { kind: string; id: string; name: string }; hoursMilli: number; costRateMinor?: number; costMinor?: number; note?: string }

const monday = (d: Date) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dayLabel = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

export function TimesheetsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const me = useTenant((s) => s.session?.user);
  const [params] = useSearchParams();
  const [week, setWeek] = useState(() => monday(new Date()));
  const [who, setWho] = useState('');
  const [editing, setEditing] = useState<Entry | null>(null);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const from = isoDay(days[0]!);
  const to = isoDay(days[6]!);
  const people = usePeople();
  const list = useQuery({
    queryKey: ['timesheets', from, who],
    queryFn: () => tenantApi.get<{ items: Entry[]; byPerson: { personId: string; name: string; hoursMilli: number; costMinor?: number }[]; canSeeCosts: boolean }>('/timesheets', { from, to, personId: toPerson(who)?.id, limit: 500 }),
  });
  const items = list.data?.items ?? [];
  const perDay = days.map((d) => items.filter((e) => isoDay(new Date(e.date)) === isoDay(d)).reduce((a, e) => a + e.hoursMilli, 0));
  const total = perDay.reduce((a, b) => a + b, 0);
  const remove = useMutation({
    mutationFn: (id: string) => tenantApi.del(`/timesheets/${id}`),
    onSuccess: () => (toast.success('Entry removed'), qc.invalidateQueries({ queryKey: ['timesheets'] })),
    onError: toast.error,
  });
  const defaultPerson = people.data ? personKey([...people.data.employees, ...people.data.users].find((p) => p.kind === 'user' && p.id === me?.id) ?? null) : '';
  const isThisWeek = isoDay(week) === isoDay(monday(new Date()));
  // Owners edit their own entries; project editors edit anyone's (the server also needs the project to be open).
  const mayEdit = (e: Entry) => can('projects.timesheet.create') && ((e.person.kind === 'user' && e.person.id === me?.id) || can('projects.project.edit'));
  return (
    <>
      <PageHeader title="Timesheets" description="Hours per task, per person, per day. Each entry is costed at the person's rate (from their CTC unless set) and counts as labour in the project's budget vs actual."
        meta={<><Badge tone="brand">{qty(total, 'h')} this week</Badge>{list.data?.canSeeCosts && <Badge tone="accent">{money(items.reduce((a, e) => a + (e.costMinor ?? 0), 0))} labour cost</Badge>}</>} />
      {can('projects.timesheet.create') && <Entry defaultPerson={defaultPerson} initialProject={params.get('project') ?? ''} canCost={!!list.data?.canSeeCosts} />}
      <div className="mt-4 mb-3 flex flex-wrap items-center gap-2">
        <div className="glass flex items-center gap-1 rounded-full p-1">
          <button className="rounded-full p-1.5 hover:bg-white" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft className="size-4" /></button>
          <span className="min-w-[200px] text-center text-[13px] font-medium tabular">{dayLabel(days[0]!)} – {dayLabel(days[6]!)}</span>
          <button className="rounded-full p-1.5 hover:bg-white disabled:opacity-40" aria-label="Next week" disabled={isThisWeek} onClick={() => setWeek(addDays(week, 7))}><ChevronRight className="size-4" /></button>
        </div>
        {!isThisWeek && <Button size="sm" variant="ghost" onClick={() => setWeek(monday(new Date()))}>This week</Button>}
        <div className="w-56"><PersonSelect value={who} onChange={(k) => setWho(k)} placeholder="Everyone" /></div>
      </div>
      <div className="mb-4 grid grid-cols-7 gap-2">
        {days.map((d, i) => (
          <div key={i} className={cn('glass rounded-[14px] p-2.5 text-center', isoDay(d) === isoDay() && 'ring-2 ring-brand/40')}>
            <p className="text-2xs text-ink-3">{dayLabel(d)}</p>
            <p className={cn('text-[17px] font-semibold tabular', !perDay[i] && 'text-ink-3')}>{qty(perDay[i], 'h')}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Panel flush title="Entries">
          {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
            <EmptyState icon={<Timer className="size-6" />} title="No time booked this week" body={can('projects.timesheet.create') ? 'Book hours above; they show up here and in each project’s labour cost.' : 'Nothing booked for this week.'} />
          ) : (
            <Table>
              <thead><tr><Th>Day</Th><Th>Person</Th><Th>Project · task</Th><Th align="right">Hours</Th>{list.data?.canSeeCosts && <Th align="right">Cost</Th>}<Th /></tr></thead>
              <tbody>{items.map((e) => (
                <Tr key={e._id}>
                  <Td className="text-[12.5px] whitespace-nowrap">{dayLabel(new Date(e.date))}</Td>
                  <Td className="text-[12.5px]">{e.person.name}</Td>
                  <Td className="text-[12.5px]"><span className="font-mono text-2xs text-ink-3">{e.project?.code}</span> {e.taskTitle ?? <span className="text-ink-3">General</span>}{e.note && <span className="block text-2xs text-ink-3">{e.note}</span>}</Td>
                  <Td align="right">{qty(e.hoursMilli)}</Td>
                  {list.data?.canSeeCosts && <Td align="right" className="text-[12.5px]">{money(e.costMinor ?? 0)}<span className="block text-2xs text-ink-3">@ {money(e.costRateMinor ?? 0)}/h</span></Td>}
                  <Td align="right">{mayEdit(e) && (
                    <span className="inline-flex gap-2">
                      <button aria-label="Edit entry" className="text-ink-3 hover:text-brand" onClick={() => setEditing(e)}><Pencil className="size-4" /></button>
                      <button aria-label="Remove entry" className="text-ink-3 hover:text-danger" onClick={() => remove.mutate(e._id)}><Trash2 className="size-4" /></button>
                    </span>
                  )}</Td>
                </Tr>
              ))}</tbody>
            </Table>
          )}
        </Panel>
        <Panel title="By person">
          {!list.data?.byPerson.length ? <p className="text-[13px] text-ink-3">Nothing booked.</p> : (
            <ul className="space-y-2.5">{list.data.byPerson.map((b) => (
              <li key={b.personId} className="text-[13px]">
                <div className="flex justify-between"><span className="font-medium">{b.name}</span><span className="tabular">{qty(b.hoursMilli, 'h')}</span></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-gradient-to-r from-[#5146e5] to-[#0ea5a0]" style={{ width: `${Math.min(100, (b.hoursMilli / 48_000) * 100)}%` }} /></div>
                {b.costMinor !== undefined && <p className="mt-0.5 text-2xs text-ink-3">{money(b.costMinor)}</p>}
              </li>
            ))}</ul>
          )}
          <p className="mt-3 text-2xs text-ink-3">Bar is against a 48-hour week.</p>
        </Panel>
      </div>
      {editing && <EditEntry entry={editing} canCost={!!list.data?.canSeeCosts} onClose={() => setEditing(null)} />}
    </>
  );
}

function EditEntry({ entry, canCost, onClose }: { entry: Entry; canCost: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ date: isoDay(new Date(entry.date)), taskId: entry.taskId ?? '', hours: entry.hoursMilli as number | null, rate: entry.costRateMinor ?? null, note: entry.note ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const tasks = useQuery({ queryKey: ['tasks', entry.projectId], queryFn: () => tenantApi.get<{ items: { _id: string; number: string; title: string; status: string }[] }>(`/projects/${entry.projectId}/tasks`) });
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      if (f.date !== isoDay(new Date(entry.date))) body.date = f.date;
      if (f.taskId !== (entry.taskId ?? '')) body.taskId = f.taskId || null;
      if (f.hours !== entry.hoursMilli) body.hoursMilli = f.hours ?? 0;
      if (canCost && f.rate != null && f.rate !== entry.costRateMinor) body.costRateMinor = f.rate;
      if (f.note !== (entry.note ?? '')) body.note = f.note;
      return tenantApi.patch(`/timesheets/${entry._id}`, body);
    },
    onSuccess: () => { toast.success('Entry updated'); void qc.invalidateQueries({ queryKey: ['timesheets'] }); void qc.invalidateQueries({ queryKey: ['tasks'] }); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title={`Edit time · ${entry.person.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.hours} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" error={errors.date}>{(p) => <Input {...p} type="date" max={isoDay()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Hours" error={errors.hoursMilli}>{(p) => <QtyInput {...p} unit="h" value={f.hours} onChange={(v) => setF({ ...f, hours: v })} />}</Field>
        <Field label="Task" optional className="col-span-2">{(p) => <Select {...p} value={f.taskId} onChange={(e) => setF({ ...f, taskId: e.target.value })}><option value="">General project work</option>{tasks.data?.items.filter((t) => t.status !== 'done' || t._id === f.taskId).map((t) => <option key={t._id} value={t._id}>{t.number} · {t.title}</option>)}</Select>}</Field>
        {canCost && <Field label="Rate per hour" error={errors.costRateMinor}>{(p) => <MoneyInput {...p} value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />}</Field>}
        <Field label="Note" optional className={canCost ? '' : 'col-span-2'}>{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
      </div>
      <p className="mt-2 text-[12px] text-ink-3">Entries can be changed while the project is open; the cost is worked out again.</p>
    </Dialog>
  );
}

function Entry({ defaultPerson, initialProject, canCost }: { defaultPerson: string; initialProject: string; canCost: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ projectId: initialProject, taskId: '', person: '', date: isoDay(), hours: null as number | null, rate: null as number | null, note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const person = f.person || defaultPerson;
  const tasks = useQuery({ queryKey: ['tasks', f.projectId], queryFn: () => tenantApi.get<{ items: { _id: string; number: string; title: string; status: string }[] }>(`/projects/${f.projectId}/tasks`), enabled: Boolean(f.projectId) });
  const save = useMutation({
    mutationFn: () => tenantApi.post('/timesheets', { projectId: f.projectId, taskId: f.taskId || undefined, person: toPerson(person), date: f.date, hoursMilli: f.hours ?? 0, costRateMinor: canCost && f.rate != null ? f.rate : undefined, note: f.note || undefined }),
    onSuccess: () => { toast.success('Time booked'); setF({ ...f, hours: null, note: '' }); setErrors({}); void qc.invalidateQueries({ queryKey: ['timesheets'] }); void qc.invalidateQueries({ queryKey: ['tasks'] }); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Panel title="Book time">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Project" error={errors.projectId}>{(p) => <ProjectSelect id={p.id} value={f.projectId} onChange={(id) => setF({ ...f, projectId: id, taskId: '' })} />}</Field>
          <Field label="Task" optional>{(p) => <Select {...p} value={f.taskId} disabled={!f.projectId} onChange={(e) => setF({ ...f, taskId: e.target.value })}><option value="">General project work</option>{tasks.data?.items.filter((t) => t.status !== 'done' || t._id === f.taskId).map((t) => <option key={t._id} value={t._id}>{t.number} · {t.title}</option>)}</Select>}</Field>
          <Field label="Person" error={errors.person}>{(p) => <PersonSelect id={p.id} value={person} allowEmpty={!person} placeholder="Choose" onChange={(k) => setF({ ...f, person: k })} />}</Field>
        </div>
        <div className={canCost ? 'grid items-start gap-3 md:grid-cols-[160px_120px_160px_1fr_auto]' : 'grid items-start gap-3 md:grid-cols-[160px_120px_1fr_auto]'}>
          <Field label="Date" error={errors.date}>{(p) => <Input {...p} type="date" max={isoDay()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
          <Field label="Hours" error={errors.hoursMilli}>{(p) => <QtyInput {...p} unit="h" value={f.hours} onChange={(v) => setF({ ...f, hours: v })} />}</Field>
          {canCost && <Field label="Rate per hour" optional>{(p) => <MoneyInput {...p} placeholder="From CTC" value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />}</Field>}
          <Field label="Note" optional>{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="What was done" />}</Field>
          <Button type="submit" variant="primary" className="md:mt-[22px]" loading={save.isPending} disabled={!f.projectId || !person || !f.hours}>Book</Button>
        </div>
      </form>
    </Panel>
  );
}
