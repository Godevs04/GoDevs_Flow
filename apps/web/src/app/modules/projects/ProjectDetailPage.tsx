import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, CheckCircle2, Clock, ExternalLink, Flag, GripVertical, Plus, Receipt, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useGstCredit, useWhyNoCredit } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, QtyInput, Select, Skeleton, Table, Tabs, Td, Th, Tr, qty, toast } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type PayRow } from '../restaurant/payments';
import { BudgetBar, Figure, PersonSelect, PROJECT_STATUS, isoDay, personKey, rupees, toPerson, type Actuals, type ProjectLite } from './shared';

interface Milestone { id: string; name: string; dueDate?: string; amountMinor: number; status: 'pending' | 'completed' | 'billed'; invoiceId?: string; invoiceNumber?: string; completedAt?: string }
interface Task { id: string; number: string; title: string; description?: string; status: Col; assignee?: { kind: string; id: string; name: string } | null; dueDate?: string; priority: 'low' | 'normal' | 'high' | 'urgent'; rank: number; milestoneId?: string; estimateHoursMilli?: number; loggedHoursMilli: number; overdue: boolean }
type Col = 'todo' | 'in_progress' | 'review' | 'done';
interface Detail { project: ProjectLite; milestones: Milestone[]; taskCounts: Record<string, number>; actuals: Actuals | null }

const COLS: { id: Col; label: string; tone: string }[] = [
  { id: 'todo', label: 'To do', tone: 'bg-sky-400/10' },
  { id: 'in_progress', label: 'In progress', tone: 'bg-violet-400/10' },
  { id: 'review', label: 'Review', tone: 'bg-amber-400/10' },
  { id: 'done', label: 'Done', tone: 'bg-emerald-400/10' },
];
const PRIORITY: Record<Task['priority'], 'neutral' | 'info' | 'warning' | 'danger'> = { low: 'neutral', normal: 'info', high: 'warning', urgent: 'danger' };
const NEXT_STATUS: Record<string, string[]> = { planning: ['active', 'on_hold', 'cancelled'], active: ['on_hold', 'completed', 'cancelled'], on_hold: ['active', 'cancelled'], completed: ['active'], cancelled: [] };

export function ProjectDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'board' | 'list' | 'milestones' | 'costs'>('board');
  const res = useQuery({ queryKey: ['project', id], queryFn: () => tenantApi.get<Detail>(`/projects/${id}`) });
  const status = useMutation({
    mutationFn: (s: string) => tenantApi.patch(`/projects/${id}`, { status: s }),
    onSuccess: () => (toast.success('Project updated'), qc.invalidateQueries({ queryKey: ['project', id] }), qc.invalidateQueries({ queryKey: ['projects'] })),
    onError: toast.error,
  });
  if (res.isLoading) return <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-96 rounded-panel" /></div>;
  if (res.isError) return <Panel><ErrorState error={res.error} onRetry={() => res.refetch()} /></Panel>;
  const { project: p, milestones, actuals } = res.data!;
  const closed = ['completed', 'cancelled'].includes(p.status);
  return (
    <>
      <Link to="/app/projects" className="mb-2 inline-flex items-center gap-1 text-[12.5px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" />All projects</Link>
      <PageHeader title={p.name} description={[p.code, p.customer?.name && `Client: ${p.customer.name}`, p.manager?.name && `Manager: ${p.manager.name}`, p.site?.name].filter(Boolean).join(' · ')}
        meta={<><Badge tone={PROJECT_STATUS[p.status]?.tone}>{PROJECT_STATUS[p.status]?.label}</Badge><Badge>{date(p.startDate)} → {date(p.endDate)}</Badge>{p.kind === 'construction' && <Link to="/app/construction/sites"><Badge tone="accent">Construction site</Badge></Link>}</>}
        actions={can('projects.project.edit') && !!NEXT_STATUS[p.status]?.length && (
          <Select aria-label="Change project status" className="w-44" value="" onChange={(e) => e.target.value && status.mutate(e.target.value)} disabled={status.isPending}>
            <option value="">Change status…</option>
            {NEXT_STATUS[p.status]!.map((s) => <option key={s} value={s}>{s === 'active' && p.status === 'completed' ? 'Reopen' : PROJECT_STATUS[s]?.label}</option>)}
          </Select>
        )} />
      {actuals && (
        <div className="glass mb-4 grid grid-cols-2 gap-4 rounded-panel p-4 sm:grid-cols-3 lg:grid-cols-6">
          <Figure label="Budget" value={rupees(p.budgetMinor)} />
          <Figure label="Cost to date" value={rupees(actuals.costMinor)} tone={p.budgetMinor && actuals.costMinor > p.budgetMinor ? 'danger' : undefined} sub={p.budgetMinor ? `${Math.round((actuals.costMinor / p.budgetMinor) * 100)}% of budget` : undefined} />
          <Figure label="Hours booked" value={qty(actuals.hoursMilli, 'h')} />
          <Figure label="Contract value" value={rupees(p.contractValueMinor)} />
          <Figure label="Billed" value={rupees(actuals.billedMinor)} sub={actuals.unbilledMinor ? `${money(actuals.unbilledMinor)} ready to bill` : undefined} tone={actuals.unbilledMinor ? 'warning' : undefined} />
          <Figure label="Billed less cost" value={rupees(actuals.billedMinor - actuals.costMinor)} tone={actuals.billedMinor - actuals.costMinor >= 0 ? 'positive' : 'danger'} />
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} items={[
          { value: 'board', label: 'Board' }, { value: 'list', label: 'Task list' }, { value: 'milestones', label: 'Milestones', count: milestones.length },
          ...(can('projects.cost.view') ? [{ value: 'costs' as const, label: 'Budget vs actual' }] : []),
        ]} />
      </div>
      {tab === 'board' && <Board project={p} closed={closed} milestones={milestones} />}
      {tab === 'list' && <TaskList project={p} closed={closed} milestones={milestones} />}
      {tab === 'milestones' && <Milestones project={p} milestones={milestones} closed={closed} />}
      {tab === 'costs' && <Costs project={p} closed={closed} />}
    </>
  );
}

function useTasks(projectId: string) {
  return useQuery({ queryKey: ['tasks', projectId], queryFn: () => tenantApi.get<{ items: Task[] }>(`/projects/${projectId}/tasks`) });
}

// ---------------------------------------------------------------- kanban board

function Board({ project, closed, milestones }: { project: ProjectLite; closed: boolean; milestones: Milestone[] }) {
  const can = useCan();
  const qc = useQueryClient();
  const tasks = useTasks(project.id);
  const [items, setItems] = useState<Task[]>([]);
  useEffect(() => setItems(tasks.data?.items ?? []), [tasks.data]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<Col | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [title, setTitle] = useState('');
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const editable = !closed && can('projects.task.edit');
  const byCol = (c: Col) => items.filter((t) => t.status === c).sort((a, b) => a.rank - b.rank);
  const move = useMutation({
    mutationFn: ({ id, status, index }: { id: string; status: Col; index: number }) => tenantApi.post<Task>(`/tasks/${id}/move`, { status, index }),
    onError: (e) => (toast.error(e), qc.invalidateQueries({ queryKey: ['tasks', project.id] })),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['tasks', project.id] }), qc.invalidateQueries({ queryKey: ['project', project.id] })),
  });
  const create = useMutation({
    mutationFn: () => tenantApi.post<Task>(`/projects/${project.id}/tasks`, { title }),
    onSuccess: () => (setTitle(''), qc.invalidateQueries({ queryKey: ['tasks', project.id] })),
    onError: toast.error,
  });
  /** Optimistic local move, then the server renumbers ranks. */
  const moveTo = (id: string, status: Col, index: number) => {
    const t = items.find((x) => x.id === id);
    if (!t) return;
    const dest = byCol(status).filter((x) => x.id !== id);
    const at = Math.max(0, Math.min(index, dest.length));
    dest.splice(at, 0, { ...t, status });
    const ranks = new Map(dest.map((x, i) => [x.id, (i + 1) * 1000]));
    setItems(items.map((x) => (ranks.has(x.id) ? { ...x, status: x.id === id ? status : x.status, rank: ranks.get(x.id)! } : x)));
    setAnnounce(`${t.title} moved to ${COLS.find((c) => c.id === status)!.label}, position ${at + 1}`);
    move.mutate({ id, status, index: at });
    requestAnimationFrame(() => cardRefs.current.get(id)?.focus());
  };
  const onKey = (e: KeyboardEvent, t: Task) => {
    if (!editable || !e.shiftKey) return;
    const ci = COLS.findIndex((c) => c.id === t.status);
    const col = byCol(t.status);
    const pos = col.findIndex((x) => x.id === t.id);
    if (e.key === 'ArrowRight' && ci < COLS.length - 1) { e.preventDefault(); moveTo(t.id, COLS[ci + 1]!.id, byCol(COLS[ci + 1]!.id).length); }
    if (e.key === 'ArrowLeft' && ci > 0) { e.preventDefault(); moveTo(t.id, COLS[ci - 1]!.id, byCol(COLS[ci - 1]!.id).length); }
    if (e.key === 'ArrowUp' && pos > 0) { e.preventDefault(); moveTo(t.id, t.status, pos - 1); }
    if (e.key === 'ArrowDown' && pos < col.length - 1) { e.preventDefault(); moveTo(t.id, t.status, pos + 1); }
  };
  const dropIndex = (e: DragEvent, c: Col) => {
    const cards = byCol(c).filter((x) => x.id !== dragId);
    const y = e.clientY;
    const i = cards.findIndex((x) => {
      const r = cardRefs.current.get(x.id)?.getBoundingClientRect();
      return r ? y < r.top + r.height / 2 : false;
    });
    return i === -1 ? cards.length : i;
  };
  if (tasks.isLoading) return <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">{COLS.map((c) => <Skeleton key={c.id} className="h-80 rounded-panel" />)}</div>;
  if (tasks.isError) return <Panel><ErrorState error={tasks.error} onRetry={() => tasks.refetch()} /></Panel>;
  return (
    <>
      <p className="sr-only" aria-live="polite">{announce}</p>
      {editable && <p className="mb-2 text-[12px] text-ink-3">Drag cards between columns, or focus a card and press <kbd className="font-mono">Shift</kbd> + arrow keys to move it.</p>}
      <div className="grid grid-cols-1 gap-3 overflow-x-auto pb-2 lg:grid-cols-4">
        {COLS.map((c) => {
          const col = byCol(c.id);
          return (
            <section key={c.id} aria-label={c.label}
              onDragOver={(e) => { if (dragId && editable) { e.preventDefault(); setOverCol(c.id); } }}
              onDragLeave={() => setOverCol((x) => (x === c.id ? null : x))}
              onDrop={(e) => { e.preventDefault(); if (dragId) moveTo(dragId, c.id, dropIndex(e, c.id)); setDragId(null); setOverCol(null); }}
              className={cn('glass flex min-h-[360px] min-w-[240px] flex-col rounded-panel transition-shadow', c.tone, overCol === c.id && 'ring-2 ring-brand/40')}>
              <h2 className="flex items-center justify-between px-3 py-2.5 text-[12.5px] font-semibold">{c.label}<Badge>{col.length}</Badge></h2>
              {c.id === 'todo' && can('projects.task.create') && !closed && (
                <form className="px-2 pb-2" onSubmit={(e) => { e.preventDefault(); if (title.trim().length >= 2) create.mutate(); }}>
                  <Input aria-label="New task title" placeholder="+ Add a task and press Enter" value={title} onChange={(e) => setTitle(e.target.value)} disabled={create.isPending} className="h-8 bg-solid text-[13px]" />
                </form>
              )}
              <div className="flex-1 space-y-2 px-2 pb-2">
                <AnimatePresence>
                  {col.map((t) => (
                    <motion.button key={t.id} layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      ref={(el: HTMLButtonElement | null) => { if (el) cardRefs.current.set(t.id, el); else cardRefs.current.delete(t.id); }}
                      draggable={editable} onDragStart={(e) => { const ev = e as unknown as DragEvent; ev.dataTransfer?.setData('text/plain', t.id); setDragId(t.id); }} onDragEnd={() => setDragId(null)}
                      onKeyDown={(e) => onKey(e, t)} onClick={() => setOpenId(t.id)}
                      aria-roledescription="Task card" aria-describedby="board-help"
                      className={cn('group w-full rounded-control border bg-solid p-2.5 text-left transition hover:border-ink-3/60 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none', t.overdue ? 'border-danger/50' : 'border-white', dragId === t.id && 'opacity-50')}>
                      <div className="flex items-center justify-between gap-1">
                        <span className="flex items-center gap-1 font-mono text-2xs text-ink-3">{editable && <GripVertical className="size-3 opacity-40 group-hover:opacity-100" aria-hidden />}{t.number}</span>
                        {t.priority !== 'normal' && <Badge tone={PRIORITY[t.priority]}>{t.priority}</Badge>}
                      </div>
                      <p className={cn('mt-1 text-[13px] font-medium', t.status === 'done' && 'text-ink-3 line-through')}>{t.title}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-2xs text-ink-3">
                        <span className="truncate">{t.assignee?.name ?? 'Unassigned'}</span>
                        <span className={cn('flex shrink-0 items-center gap-0.5', t.overdue && 'font-semibold text-danger')}>{t.dueDate && <><Clock className="size-3" />{date(t.dueDate)}</>}</span>
                      </div>
                      {!!t.loggedHoursMilli && <p className="mt-0.5 text-2xs text-violet">{qty(t.loggedHoursMilli, 'h')} logged{t.estimateHoursMilli ? ` of ${qty(t.estimateHoursMilli, 'h')}` : ''}</p>}
                    </motion.button>
                  ))}
                </AnimatePresence>
                {!col.length && <p className="px-2 py-6 text-center text-[12px] text-ink-3">{editable ? 'Drop tasks here' : 'Nothing here'}</p>}
              </div>
            </section>
          );
        })}
      </div>
      <p id="board-help" className="sr-only">Press Enter to open. Shift plus left or right arrow moves the task to the previous or next column; Shift plus up or down reorders it.</p>
      <TaskDrawer id={openId} tasks={items} project={project} milestones={milestones} closed={closed} onClose={() => setOpenId(null)} />
    </>
  );
}

// ---------------------------------------------------------------- list view

function TaskList({ project, closed, milestones }: { project: ProjectLite; closed: boolean; milestones: Milestone[] }) {
  const tasks = useTasks(project.id);
  const [sort, setSort] = useState<'due' | 'status' | 'priority'>('due');
  const [who, setWho] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const rank = { urgent: 0, high: 1, normal: 2, low: 3 };
  const rows = useMemo(() => {
    const list = (tasks.data?.items ?? []).filter((t) => !who || personKey(t.assignee) === who);
    return [...list].sort((a, b) => sort === 'due' ? (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') : sort === 'priority' ? rank[a.priority] - rank[b.priority] : COLS.findIndex((c) => c.id === a.status) - COLS.findIndex((c) => c.id === b.status));
  }, [tasks.data, sort, who]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Panel flush title="Tasks" actions={<div className="flex items-center gap-2"><div className="w-48"><PersonSelect value={who} onChange={(k) => setWho(k)} placeholder="Everyone" /></div><Select aria-label="Sort by" className="w-36" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="due">Sort: due date</option><option value="status">Sort: status</option><option value="priority">Sort: priority</option></Select></div>}>
      {tasks.isLoading ? <Skeleton className="m-4 h-40" /> : tasks.isError ? <ErrorState error={tasks.error} onRetry={() => tasks.refetch()} /> : !rows.length ? <EmptyState title="No tasks" body="Add tasks from the board." /> : (
        <Table>
          <thead><tr><Th>Task</Th><Th>Status</Th><Th>Assignee</Th><Th>Due</Th><Th>Priority</Th><Th align="right">Logged</Th></tr></thead>
          <tbody>{rows.map((t) => (
            <Tr key={t.id} onClick={() => setOpenId(t.id)}>
              <Td><span className="mr-2 font-mono text-2xs text-ink-3">{t.number}</span>{t.title}</Td>
              <Td><Badge tone={t.status === 'done' ? 'positive' : t.status === 'review' ? 'warning' : t.status === 'in_progress' ? 'violet' : 'neutral'}>{COLS.find((c) => c.id === t.status)?.label}</Badge></Td>
              <Td className="text-[12.5px]">{t.assignee?.name ?? <span className="text-ink-3">—</span>}</Td>
              <Td className={cn('text-[12.5px]', t.overdue && 'font-semibold text-danger')}>{date(t.dueDate)}</Td>
              <Td><Badge tone={PRIORITY[t.priority]}>{t.priority}</Badge></Td>
              <Td align="right" className="text-[12.5px]">{qty(t.loggedHoursMilli, 'h')}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      <TaskDrawer id={openId} tasks={tasks.data?.items ?? []} project={project} milestones={milestones} closed={closed} onClose={() => setOpenId(null)} />
    </Panel>
  );
}

function TaskDrawer({ id, tasks, project, milestones, closed, onClose }: { id: string | null; tasks: Task[]; project: ProjectLite; milestones: Milestone[]; closed: boolean; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const t = tasks.find((x) => x.id === id);
  const [f, setF] = useState({ title: '', description: '', assignee: '', dueDate: '', priority: 'normal', milestoneId: '', estimate: null as number | null, status: 'todo' as Col });
  useEffect(() => { if (t) setF({ title: t.title, description: t.description ?? '', assignee: personKey(t.assignee), dueDate: t.dueDate?.slice(0, 10) ?? '', priority: t.priority, milestoneId: t.milestoneId ?? '', estimate: t.estimateHoursMilli ?? null, status: t.status }); }, [t]);
  const editable = !closed && can('projects.task.edit');
  const save = useMutation({
    mutationFn: async () => {
      await tenantApi.patch(`/tasks/${id}`, { title: f.title, description: f.description || undefined, assignee: toPerson(f.assignee), dueDate: f.dueDate || undefined, priority: f.priority, milestoneId: f.milestoneId || undefined, estimateHoursMilli: f.estimate ?? undefined });
      if (t && f.status !== t.status) await tenantApi.post(`/tasks/${id}/move`, { status: f.status });
    },
    onSuccess: () => (toast.success('Task saved'), qc.invalidateQueries({ queryKey: ['tasks', project.id] }), onClose()),
    onError: toast.error,
  });
  return (
    <Drawer open={Boolean(t)} onClose={onClose} width={520} title={t ? `${t.number}` : 'Task'} subtitle={project.name}
      footer={editable ? <><Button onClick={onClose}>Close</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
      {t && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Title" className="col-span-2">{(p) => <Input {...p} disabled={!editable} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
          <Field label="Status">{(p) => <Select {...p} disabled={!editable} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Col })}>{COLS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>}</Field>
          <Field label="Priority">{(p) => <Select {...p} disabled={!editable} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{Object.keys(PRIORITY).map((x) => <option key={x}>{x}</option>)}</Select>}</Field>
          <Field label="Assignee">{(p) => <PersonSelect id={p.id} value={f.assignee} onChange={(k) => setF({ ...f, assignee: k })} />}</Field>
          <Field label="Due date" optional>{(p) => <Input {...p} type="date" disabled={!editable} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />}</Field>
          <Field label="Milestone" optional>{(p) => <Select {...p} disabled={!editable} value={f.milestoneId} onChange={(e) => setF({ ...f, milestoneId: e.target.value })}><option value="">None</option>{milestones.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}</Field>
          <Field label="Estimate" optional>{(p) => <QtyInput {...p} unit="h" value={f.estimate} onChange={(v) => setF({ ...f, estimate: v })} />}</Field>
          <Field label="Description" optional className="col-span-2">{(p) => <textarea id={p.id} disabled={!editable} rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="w-full rounded-control border border-line-strong bg-solid/90 p-3 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}</Field>
          <div className="col-span-2 text-[12.5px] text-ink-3">{qty(t.loggedHoursMilli, 'h')} logged on this task. <Link className="text-brand hover:underline" to={`/app/timesheets?project=${project.id}`}>Book time</Link></div>
        </div>
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------- milestones and billing

function Milestones({ project, milestones, closed }: { project: ProjectLite; milestones: Milestone[]; closed: boolean }) {
  const can = useCan();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', dueDate: '', amount: null as number | null });
  const [billing, setBilling] = useState<Milestone | null>(null);
  const refresh = () => (qc.invalidateQueries({ queryKey: ['project', project.id] }), qc.invalidateQueries({ queryKey: ['projects'] }));
  const add = useMutation({
    mutationFn: () => tenantApi.post(`/projects/${project.id}/milestones`, { name: f.name, dueDate: f.dueDate || undefined, amountMinor: f.amount ?? 0 }),
    onSuccess: () => (setF({ name: '', dueDate: '', amount: null }), refresh()),
    onError: toast.error,
  });
  const complete = useMutation({ mutationFn: (mid: string) => tenantApi.post(`/projects/${project.id}/milestones/${mid}/complete`), onSuccess: () => (toast.success('Milestone completed — ready to bill'), refresh()), onError: toast.error });
  const total = milestones.reduce((a, m) => a + m.amountMinor, 0);
  return (
    <Panel flush title={`Milestones · ${money(total)} billable in all`}>
      {!milestones.length ? <EmptyState icon={<Flag className="size-6" />} title="No milestones" body="Split the contract into stages (advance, foundation, roof, handover…) and bill each one as it is reached." /> : (
        <Table>
          <thead><tr><Th>Milestone</Th><Th>Due</Th><Th align="right">Amount (before GST)</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>{milestones.map((m) => (
            <Tr key={m.id}>
              <Td className="font-medium">{m.name}</Td>
              <Td className="text-[12.5px]">{date(m.dueDate)}</Td>
              <Td align="right">{money(m.amountMinor)}</Td>
              <Td>{m.status === 'billed' ? <Badge tone="positive"><CheckCircle2 className="size-3" />Billed</Badge> : m.status === 'completed' ? <Badge tone="warning">Reached — to bill</Badge> : <Badge>Pending</Badge>}</Td>
              <Td align="right">
                {m.status === 'pending' && can('projects.project.edit') && !closed && <Button size="sm" loading={complete.isPending && complete.variables === m.id} onClick={() => complete.mutate(m.id)}>Mark reached</Button>}
                {m.status === 'completed' && can('projects.billing.create') && m.amountMinor > 0 && <Button size="sm" variant="primary" icon={<Receipt className="size-3.5" />} onClick={() => setBilling(m)}>Bill client</Button>}
                {m.status === 'billed' && m.invoiceId && can('pos.sale.view') && <Link to={`/app/sales/${m.invoiceId}`}><Button size="sm" icon={<ExternalLink className="size-3.5" />}>{m.invoiceNumber}</Button></Link>}
                {m.status === 'billed' && !can('pos.sale.view') && <span className="font-mono text-2xs text-ink-3">{m.invoiceNumber}</span>}
              </Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {closed && !!milestones.length && <p className="border-t border-line px-4 py-2 text-[12px] text-ink-3">This project is {project.status}: its milestones are locked. Reached milestones can still be billed.</p>}
      {can('projects.project.edit') && !closed && (
        <form className="flex flex-wrap items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="New milestone" className="min-w-56 flex-1">{(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Roof slab completion" />}</Field>
          <Field label="Due">{(p) => <Input {...p} type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />}</Field>
          <Field label="Amount">{(p) => <MoneyInput {...p} className="w-40" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />}</Field>
          <Button type="submit" icon={<Plus className="size-4" />} loading={add.isPending} disabled={f.name.trim().length < 2}>Add</Button>
        </form>
      )}
      {billing && <BillDialog project={project} milestone={billing} onClose={() => setBilling(null)} onDone={refresh} />}
    </Panel>
  );
}

function BillDialog({ project, milestone, onClose, onDone }: { project: ProjectLite; milestone: Milestone; onClose: () => void; onDone: () => void }) {
  const can = useCan();
  const quote = useBillQuote(`/projects/${project.id}/milestones/${milestone.id}/bill`, {});
  const due = quote.data?.totalMinor ?? 0;
  const [rows, setRows] = useState<PayRow[]>([{ method: 'bank', amountMinor: null }]);
  const [key] = useState(newKey);
  const [inv, setInv] = useState<{ id: string; number: string; totalMinor: number; balanceMinor?: number } | null>(null);
  const bill = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string; totalMinor: number; balanceMinor?: number }>(`/projects/${project.id}/milestones/${milestone.id}/bill`, { payments: toPayments(rows, due).payments }, { 'idempotency-key': key }),
    onSuccess: (r) => (setInv(r), toast.success(`Invoice ${r.number} created`), onDone()),
    onError: toast.error,
  });
  if (inv) {
    return (
      <Dialog open onClose={onClose} title="Milestone billed" footer={<>{can('pos.sale.view') && <Link to={`/app/sales/${inv.id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link>}<Button variant="primary" onClick={onClose}>Done</Button></>}>
        <div className="text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor)}</p>{!!inv.balanceMinor && <p className="text-warning">{money(inv.balanceMinor)} receivable from {project.customer?.name}</p>}</div>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} wide title={`Bill “${milestone.name}” to ${project.customer?.name ?? 'the client'}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={bill.isPending} disabled={!quote.data} onClick={() => bill.mutate()}>Create GST invoice</Button></>}>
      <div className="space-y-3">
        {!project.customerId && <p role="alert" className="rounded-control bg-danger-soft p-2 text-[13px] text-danger">Set a client on the project before billing.</p>}
        {quote.isError && <p role="alert" className="text-[13px] text-danger">{(quote.error as Error).message}</p>}
        <div className="rounded-control bg-sunken/70 p-3"><QuoteBreakup q={quote.data} label="Invoice total" /></div>
        <p className="text-[12.5px] text-ink-3">Record what the client paid now, if anything. The rest goes to their account (it needs a credit limit in Customers).</p>
        <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- costs

interface CostRow { id: string; kind: string; category?: string; date: string; amountMinor: number; description?: string; source?: { kind: string; number?: string }; status: string; expenseId?: string }

function Costs({ project, closed }: { project: ProjectLite; closed: boolean }) {
  const can = useCan();
  const qc = useQueryClient();
  const res = useQuery({ queryKey: ['project-costs', project.id], queryFn: () => tenantApi.get<{ items: CostRow[]; heads: { key: string; label: string; budgetMinor: number; actualMinor: number; detail: string }[]; actuals: Actuals; accounts: { id: string; code: string; name: string }[] }>(`/projects/${project.id}/costs`) });
  const [adding, setAdding] = useState(false);
  const voidIt = useMutation({
    mutationFn: (cid: string) => tenantApi.post(`/projects/${project.id}/costs/${cid}/void`),
    onSuccess: () => (toast.success('Expense voided and reversed in the ledger'), qc.invalidateQueries({ queryKey: ['project-costs', project.id] }), qc.invalidateQueries({ queryKey: ['project', project.id] })),
    onError: toast.error,
  });
  if (res.isLoading) return <Skeleton className="h-80 rounded-panel" />;
  if (res.isError) return <Panel><ErrorState error={res.error} onRetry={() => res.refetch()} /></Panel>;
  const d = res.data!;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[380px_1fr]">
      <Panel title="Budget vs actual">
        <div className="space-y-4">
          {d.heads.map((h) => <BudgetBar key={h.key} label={h.label} detail={h.detail} budgetMinor={h.budgetMinor} actualMinor={h.actualMinor} />)}
          <div className="border-t border-line pt-3"><BudgetBar label="Total" budgetMinor={project.budgetMinor} actualMinor={d.actuals.costMinor} /></div>
          <p className="text-[12px] text-ink-3">Labour includes {qty(d.actuals.hoursMilli, 'h')} of booked time at each person's cost rate (not posted to the ledger; salaries are), plus site labour sheets.</p>
        </div>
      </Panel>
      <Panel flush title="Cost register" actions={can('projects.cost.create') && !closed && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Book expense</Button>}>
        {!d.items.length ? <EmptyState title="No costs posted yet" body="Material issues, labour sheets, approved contractor bills and project expenses appear here." /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Head</Th><Th>Details</Th><Th>Document</Th><Th align="right">Amount</Th><Th /></tr></thead>
            <tbody>{d.items.map((c) => (
              <Tr key={c.id} className={c.status === 'void' ? 'opacity-50' : ''}>
                <Td className="text-[12.5px] whitespace-nowrap">{date(c.date)}</Td>
                <Td><Badge tone={c.kind === 'material' ? 'accent' : c.kind === 'labour' ? 'violet' : c.kind === 'subcontract' ? 'warning' : 'neutral'}>{c.kind}</Badge></Td>
                <Td className="max-w-[320px] truncate text-[12.5px]" title={c.description}>{c.description}</Td>
                <Td className="font-mono text-2xs text-ink-3">{c.source?.number}{c.status === 'void' && ' · void'}</Td>
                <Td align="right" className={c.status === 'void' ? 'line-through' : ''}>{money(c.amountMinor)}</Td>
                <Td align="right">{c.kind === 'expense' && c.status === 'posted' && can('accounting.expense.void') && <button aria-label={`Void ${c.source?.number}`} className="text-ink-3 hover:text-danger" onClick={() => window.confirm(`Void ${c.source?.number}? The ledger entry is reversed.`) && voidIt.mutate(c.id)}><Trash2 className="size-4" /></button>}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
      {adding && <ExpenseDrawer project={project} accounts={d.accounts} onClose={() => setAdding(false)} />}
    </div>
  );
}

function ExpenseDrawer({ project, accounts, onClose }: { project: ProjectLite; accounts: { id: string; code: string; name: string }[]; onClose: () => void }) {
  const gstCredit = useGstCredit();
  const why = useWhyNoCredit();
  const qc = useQueryClient();
  const [f, setF] = useState({ date: isoDay(), accountId: accounts.find((a) => a.code === '6500')?.id ?? accounts[0]?.id ?? '', payee: '', amount: null as number | null, tax: null as number | null, method: 'upi', reference: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/projects/${project.id}/expenses`, { date: f.date, accountId: f.accountId, payee: f.payee || undefined, amountMinor: f.amount ?? 0, taxMinor: f.tax ?? 0, method: f.method, reference: f.reference || undefined, note: f.note || undefined }, { 'idempotency-key': key }),
    onSuccess: () => (toast.success('Expense booked to the project and the ledger'), qc.invalidateQueries({ queryKey: ['project-costs', project.id] }), qc.invalidateQueries({ queryKey: ['project', project.id] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} title="Book a project expense" subtitle={`Recorded in Money → Expenses and charged to ${project.code}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Book expense</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" error={errors.date}>{(p) => <Input {...p} type="date" value={f.date} max={isoDay()} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Expense account" error={errors.accountId}>{(p) => <Select {...p} value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select>}</Field>
        <Field label="Paid to" optional className="col-span-2">{(p) => <Input {...p} value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} />}</Field>
        <Field label="Amount (incl. GST)" error={errors.amountMinor}>{(p) => <MoneyInput {...p} value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />}</Field>
        <Field label="GST on the bill" optional hint={gstCredit ? 'Kept separate, not claimed as credit' : `Part of the cost. ${why}.`} error={errors.taxMinor}>{(p) => <MoneyInput {...p} value={f.tax} onChange={(v) => setF({ ...f, tax: v })} />}</Field>
        <Field label="Paid by">{(p) => <Select {...p} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['cash', 'upi', 'bank', 'card', 'other'].map((m) => <option key={m}>{m}</option>)}</Select>}</Field>
        <Field label="Reference" optional>{(p) => <Input {...p} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />}</Field>
        <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
      </div>
      <div className="mt-4"><Meta items={[['Project', `${project.code} · ${project.name}`]]} /></div>
    </Drawer>
  );
}
