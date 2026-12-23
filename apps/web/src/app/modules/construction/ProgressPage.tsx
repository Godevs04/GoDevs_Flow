import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NotebookPen, Plus, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, toast } from '../../../ui';
import { ProjectSelect, Progress, isoDay } from '../projects/shared';
import { WEATHER, useSites } from './SiteDashboardPage';

interface Dpr { id: string; projectId: string; project?: { code: string; name: string }; date: string; weather: string; activities: { name: string; percent: number; note?: string }[]; notes?: string; hindrances?: string; by?: { name: string }; manpower: number }

export function ProgressPage() {
  const can = useCan();
  const [projectId, setProjectId] = useState('');
  const [editing, setEditing] = useState<Dpr | 'new' | null>(null);
  const list = useQuery({ queryKey: ['construction', 'dpr', projectId], queryFn: () => tenantApi.get<{ items: Dpr[] }>('/construction/dpr', { projectId: projectId || undefined }) });
  const items = list.data?.items ?? [];
  return (
    <>
      <PageHeader title="Daily progress reports" description="One report per site per day: weather, % complete for each activity, what was done and what held the work up. Manpower comes from the labour register."
        actions={can('construction.dpr.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Today's report</Button>} />
      <div className="mb-3 w-72"><ProjectSelect kind="construction" value={projectId} onChange={(id) => setProjectId(id)} all="All construction projects" /></div>
      {list.isLoading ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-panel" />)}</div>
        : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel>
        : !items.length ? <Panel><EmptyState icon={<NotebookPen className="size-6" />} title="No progress reports" body="The site engineer files a short report at the end of each working day." /></Panel>
        : (
          <ol className="relative space-y-3 border-l-2 border-brand/15 pl-5">
            {items.map((d) => {
              const editable = can('construction.dpr.create') && Date.now() - +new Date(d.date) <= 3 * 86_400_000;
              return (
                <li key={d.id} className="relative">
                  <span className="absolute top-4 -left-[27px] size-3 rounded-full border-2 border-white bg-brand shadow" />
                  <article className="glass rounded-panel p-4">
                    <header className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[14px] font-semibold">{date(d.date)}</h2>
                      <Badge>{d.project?.code}</Badge>
                      <Badge tone="info">{WEATHER[d.weather]?.icon}{WEATHER[d.weather]?.label}</Badge>
                      {!!d.manpower && <Badge tone="violet"><Users className="size-3" />{d.manpower} on site</Badge>}
                      <span className="ml-auto text-2xs text-ink-3">by {d.by?.name}</span>
                      {editable && <Button size="sm" variant="ghost" onClick={() => setEditing(d)}>Edit</Button>}
                    </header>
                    <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-[1fr_1fr]">
                      <ul className="space-y-2">{d.activities.map((a) => (
                        <li key={a.name} className="text-[12.5px]"><div className="flex justify-between gap-2"><span>{a.name}{a.note && <span className="text-ink-3"> · {a.note}</span>}</span><span className={cn('tabular', a.percent === 100 && 'font-semibold text-positive')}>{a.percent}%</span></div><Progress value={a.percent} label={a.name} /></li>
                      ))}</ul>
                      <div className="space-y-2 text-[13px]">
                        {d.notes && <p className="whitespace-pre-line">{d.notes}</p>}
                        {d.hindrances && <p className="rounded-control bg-warning-soft px-2.5 py-1.5 text-warning">Hindrance: {d.hindrances}</p>}
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      {editing && <DprEditor dpr={editing === 'new' ? null : editing} initialProject={projectId} onClose={() => setEditing(null)} />}
    </>
  );
}

function DprEditor({ dpr, initialProject, onClose }: { dpr: Dpr | null; initialProject: string; onClose: () => void }) {
  const qc = useQueryClient();
  const sites = useSites();
  const [projectId, setProjectId] = useState(dpr?.projectId ?? initialProject);
  const [f, setF] = useState({ date: dpr ? isoDay(new Date(dpr.date)) : isoDay(), weather: dpr?.weather ?? 'sunny', notes: dpr?.notes ?? '', hindrances: dpr?.hindrances ?? '' });
  const [acts, setActs] = useState<{ name: string; percent: number; note?: string }[]>(dpr?.activities ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Carry forward the activities already being tracked on this project, at their last reported %.
  const known = sites.data?.items.find((s) => s.id === projectId)?.activities ?? [];
  const pickProject = (id: string) => {
    setProjectId(id);
    if (!dpr) setActs((sites.data?.items.find((s) => s.id === id)?.activities ?? []).filter((a) => a.percent < 100).map((a) => ({ ...a })));
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { weather: f.weather, notes: f.notes || undefined, hindrances: f.hindrances || undefined, activities: acts.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), percent: a.percent, note: a.note || undefined })) };
      return dpr ? tenantApi.patch(`/construction/dpr/${dpr.id}`, body) : tenantApi.post('/construction/dpr', { ...body, projectId, date: f.date });
    },
    onSuccess: () => (toast.success('Progress report saved'), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={640} title={dpr ? `Edit report · ${date(dpr.date)}` : 'Daily progress report'} subtitle="Reports can be corrected for three days, then they lock."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!projectId || !acts.some((a) => a.name.trim())} onClick={() => save.mutate()}>Save report</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project" className="col-span-2">{(p) => (dpr ? <Input {...p} disabled value={`${dpr.project?.code} · ${dpr.project?.name}`} /> : <ProjectSelect id={p.id} kind="construction" value={projectId} onChange={pickProject} />)}</Field>
        <Field label="Date" error={errors.date}>{(p) => <Input {...p} type="date" disabled={Boolean(dpr)} max={isoDay()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Weather">{(p) => <Select {...p} value={f.weather} onChange={(e) => setF({ ...f, weather: e.target.value })}>{Object.entries(WEATHER).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}</Field>
      </div>
      <h3 className="mt-4 mb-2 text-[13px] font-semibold">Activities · % complete</h3>
      <ul className="space-y-2">{acts.map((a, i) => (
        <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_56px_28px] items-center gap-2">
          <Input aria-label="Activity" list="dpr-acts" value={a.name} onChange={(e) => setActs(acts.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} placeholder="Brickwork – first floor" />
          <input type="range" min={0} max={100} step={5} aria-label={`${a.name || 'Activity'} percent complete`} value={a.percent} onChange={(e) => setActs(acts.map((x, k) => (k === i ? { ...x, percent: Number(e.target.value) } : x)))} className="accent-[#007f4c]" />
          <span className="text-right text-[13px] font-medium tabular">{a.percent}%</span>
          <button aria-label="Remove activity" className="text-ink-3 hover:text-danger" onClick={() => setActs(acts.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
        </li>
      ))}</ul>
      <datalist id="dpr-acts">{known.map((a) => <option key={a.name} value={a.name} />)}</datalist>
      <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setActs([...acts, { name: '', percent: 0 }])}>Add activity</Button>
      <div className="mt-4 grid gap-3">
        <Field label="Work done today" optional>{(p) => <textarea id={p.id} rows={4} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className="w-full rounded-control border border-line-strong bg-solid/90 p-3 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}</Field>
        <Field label="Hindrances" optional hint="Material shortage, rain, drawings awaited…">{(p) => <Input {...p} value={f.hindrances} onChange={(e) => setF({ ...f, hindrances: e.target.value })} />}</Field>
      </div>
    </Drawer>
  );
}
