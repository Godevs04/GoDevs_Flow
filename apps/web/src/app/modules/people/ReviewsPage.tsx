import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Lock, Plus, Star, Trash2, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date } from '../../../lib/format';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { todayISO } from './shared';

interface Item { key: string; title: string; kind: 'goal' | 'competency'; description?: string; weight?: number }
interface Cycle { _id: string; name: string; periodFrom: string; periodTo: string; selfDue?: string; managerDue?: string; items: Item[]; status: 'draft' | 'active' | 'closed'; counts?: Record<string, number> }
interface Rating { key: string; rating?: number; comment?: string }
interface Part { ratings: Rating[]; summary?: string; submittedAt?: string; savedAt?: string; overallRating?: number }
type RStatus = 'self_review' | 'manager_review' | 'hr_review' | 'completed';
interface Review {
  _id: string; cycleId: string; cycleName: string; employeeId: string; employeeName: string; employeeCode?: string; designation?: string; department?: string;
  reviewerName: string; status: RStatus; self?: Part; manager?: Part; finalRating?: number; finalComment?: string; finalizedByName?: string; finalizedAt?: string;
  viewer: { hr: boolean; employee: boolean; reviewer: boolean }; updatedAt: string;
}

const STATUS: Record<RStatus, { label: string; tone: 'warning' | 'info' | 'violet' | 'positive' }> = {
  self_review: { label: 'Self review', tone: 'warning' }, manager_review: { label: 'With reviewer', tone: 'info' }, hr_review: { label: 'HR to finalise', tone: 'violet' }, completed: { label: 'Completed', tone: 'positive' },
};
const RATING_LABEL = ['', 'Needs improvement', 'Below expectations', 'Meets expectations', 'Exceeds expectations', 'Outstanding'];

type TabKey = 'mine' | 'team' | 'all' | 'cycles';

export function ReviewsPage() {
  const [tabState, setTab] = useState<TabKey | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const mine = useQuery({ queryKey: ['reviews', 'mine'], queryFn: () => tenantApi.get<{ items: Review[]; counts: { mine: number; teamPending: number }; canManage: boolean }>('/reviews', { scope: 'mine' }) });
  const canManage = mine.data?.canManage ?? false;
  const tab: TabKey = tabState ?? (mine.data?.counts.teamPending ? 'team' : canManage && !mine.data?.counts.mine ? 'all' : 'mine');
  const list = useQuery({ queryKey: ['reviews', tab], enabled: tab !== 'cycles' && tab !== 'mine' && mine.isSuccess, queryFn: () => tenantApi.get<{ items: Review[] }>('/reviews', { scope: tab }) });
  const rows = tab === 'mine' ? mine : list;

  return (
    <>
      <PageHeader title="Performance reviews" description="Each person rates themselves, their reviewer adds ratings and a recommendation, and HR records the final rating. Only those three can see a review." />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} items={[
          { value: 'mine', label: 'My reviews', count: mine.data?.counts.mine || undefined },
          { value: 'team', label: 'To review', count: mine.data?.counts.teamPending || undefined },
          ...(canManage ? [{ value: 'all' as const, label: 'All reviews' }, { value: 'cycles' as const, label: 'Cycles' }] : []),
        ]} />
      </div>
      {tab === 'cycles' ? <Cycles /> : (
        <Panel flush>
          {rows.isLoading ? <TableSkeleton cols={5} /> : rows.isError ? <ErrorState error={rows.error} onRetry={() => rows.refetch()} /> : !rows.data?.items.length ? (
            <EmptyState icon={<ClipboardCheck className="size-6" />} title={tab === 'mine' ? 'No reviews for you yet' : tab === 'team' ? 'Nobody to review' : 'No reviews yet'}
              body={tab === 'all' ? 'Create a cycle and assign reviewers under Cycles.' : 'Reviews appear here when HR starts a review cycle.'} />
          ) : (
            <Table>
              <thead><tr><Th>Employee</Th><Th>Cycle</Th><Th>Reviewer</Th><Th>Status</Th><Th align="right">Final rating</Th></tr></thead>
              <tbody>
                {rows.data.items.map((r) => (
                  <Tr key={r._id} onClick={() => setOpen(r._id)}>
                    <Td className="font-medium"><button type="button" className="text-left hover:text-brand focus-visible:underline focus-visible:outline-none" onClick={(e) => { e.stopPropagation(); setOpen(r._id); }}>{r.employeeName}</button><span className="block text-2xs font-normal text-ink-3">{[r.designation, r.department].filter(Boolean).join(' · ')}</span></Td>
                    <Td>{r.cycleName}</Td>
                    <Td className="text-ink-2">{r.reviewerName}</Td>
                    <Td><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></Td>
                    <Td align="right">{r.finalRating ? <Stars value={r.finalRating} /> : <span className="text-ink-3">—</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
      )}
      {open && <ReviewDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Stars({ value }: { value: number }) {
  return <span className="inline-flex items-center gap-0.5" aria-label={`${value} of 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className={cn('size-3.5', n <= value ? 'fill-warning text-warning' : 'text-line-strong')} />)}</span>;
}

/** 1–5 as a radio group: arrow keys move, the label says what each score means. */
function RatingInput({ value, onChange, label, disabled }: { value?: number; onChange: (v: number) => void; label: string; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} — ${RATING_LABEL[n]}`} title={RATING_LABEL[n]} disabled={disabled}
          tabIndex={(value ?? 1) === n ? 0 : -1}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.min(5, (value ?? 0) + 1)); (e.currentTarget.parentElement?.children[Math.min(4, value ?? 0)] as HTMLElement | undefined)?.focus(); }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.max(1, (value ?? 2) - 1)); (e.currentTarget.parentElement?.children[Math.max(0, (value ?? 2) - 2)] as HTMLElement | undefined)?.focus(); }
          }}
          onClick={() => onChange(n)}
          className={cn('flex size-8 items-center justify-center rounded-[8px] border text-[13px] font-semibold transition focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none disabled:cursor-not-allowed',
            value === n ? 'border-brand bg-brand text-white' : 'border-line-strong bg-solid/80 text-ink-2 hover:border-brand/50')}>{n}</button>
      ))}
    </div>
  );
}

const textareaCls = 'w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none disabled:bg-sunken';

function ReviewDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['reviews', 'one', id], queryFn: () => tenantApi.get<{ review: Review; cycle: Cycle | null }>(`/reviews/${id}`) });
  const r = q.data?.review;
  const cycle = q.data?.cycle;
  return (
    <Drawer open onClose={onClose} title={r ? r.employeeName : 'Review'} subtitle={r ? `${r.cycleName} · reviewer ${r.reviewerName}` : undefined} width={640}>
      {q.isLoading ? <TableSkeleton rows={5} cols={2} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && cycle && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge><span className="text-2xs text-ink-3">Period {date(cycle.periodFrom)} – {date(cycle.periodTo)}{cycle.status === 'closed' ? ' · cycle closed' : ''}</span></div>
          {r.status === 'completed' && r.finalRating && (
            <Panel title="Final rating"><div className="flex items-center gap-3"><Stars value={r.finalRating} /><span className="font-medium">{RATING_LABEL[r.finalRating]}</span></div>{r.finalComment && <p className="mt-2 text-[13px] text-ink-2">{r.finalComment}</p>}<p className="mt-1 text-2xs text-ink-3">By {r.finalizedByName}, {date(r.finalizedAt)}</p></Panel>
          )}
          <PartEditor review={r} cycle={cycle} which="self" />
          {r.status !== 'self_review' && (r.viewer.hr || r.viewer.reviewer || r.status === 'completed') && <PartEditor review={r} cycle={cycle} which="manager" />}
          {r.viewer.hr && r.status === 'hr_review' && !r.viewer.employee && <Finalize review={r} />}
        </div>
      )}
    </Drawer>
  );
}

function PartEditor({ review: r, cycle, which }: { review: Review; cycle: Cycle; which: 'self' | 'manager' }) {
  const qc = useQueryClient();
  const part = r[which];
  const editable = cycle.status === 'active' && (which === 'self' ? r.viewer.employee && r.status === 'self_review' : r.viewer.reviewer && r.status === 'manager_review');
  const [ratings, setRatings] = useState<Record<string, Rating>>(() => Object.fromEntries((part?.ratings ?? []).map((x) => [x.key, x])));
  const [summary, setSummary] = useState(part?.summary ?? '');
  const [overall, setOverall] = useState<number | undefined>(part?.overallRating);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (submit: boolean) => tenantApi.put<Review>(`/reviews/${r._id}/${which}`, { ratings: Object.values(ratings), summary: summary || undefined, ...(which === 'manager' ? { overallRating: overall ?? null } : {}), submit }),
    onSuccess: (_x, submit) => { toast.success(submit ? 'Submitted' : 'Draft saved'); setErrors({}); void qc.invalidateQueries({ queryKey: ['reviews'] }); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  const heading = which === 'self' ? `Self review${r.viewer.employee ? '' : ` by ${r.employeeName}`}` : `Reviewer's assessment (${r.reviewerName})`;
  if (!part && !editable) {
    return <Panel title={heading}><p className="flex items-center gap-2 text-[13px] text-ink-3"><Lock className="size-4" aria-hidden />{which === 'self' ? 'Not submitted yet.' : 'Not written yet.'}</p></Panel>;
  }
  const set = (key: string, patch: Partial<Rating>) => setRatings((x) => ({ ...x, [key]: { ...(x[key] ?? { key }), ...patch, key } }));
  return (
    <Panel title={heading} actions={part?.submittedAt ? <span className="text-2xs text-ink-3">Submitted {date(part.submittedAt)}</span> : part?.savedAt ? <span className="text-2xs text-ink-3">Draft saved {date(part.savedAt)}</span> : undefined}>
      <ol className="space-y-4">
        {cycle.items.map((it) => (
          <li key={it.key} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><Badge tone={it.kind === 'goal' ? 'brand' : 'accent'}>{it.kind === 'goal' ? 'Goal' : 'Competency'}</Badge> <span className="font-medium">{it.title}</span>{it.weight ? <span className="text-2xs text-ink-3"> · weight {it.weight}%</span> : null}</span>
              {editable ? <RatingInput label={`Rating for ${it.title}`} value={ratings[it.key]?.rating} onChange={(v) => set(it.key, { rating: v })} /> : ratings[it.key]?.rating ? <Stars value={ratings[it.key]!.rating!} /> : <span className="text-2xs text-ink-3">Not rated</span>}
            </div>
            {it.description && <p className="text-2xs text-ink-3">{it.description}</p>}
            {errors[`ratings.${it.key}`] && <p role="alert" className="text-[12px] text-danger">{errors[`ratings.${it.key}`]}</p>}
            {editable ? <textarea aria-label={`Comment on ${it.title}`} rows={2} value={ratings[it.key]?.comment ?? ''} onChange={(e) => set(it.key, { comment: e.target.value })} className={textareaCls} placeholder="Examples, results, what to improve" />
              : ratings[it.key]?.comment ? <p className="text-[13px] text-ink-2">{ratings[it.key]!.comment}</p> : null}
          </li>
        ))}
      </ol>
      <div className="mt-4 space-y-3">
        {editable ? <Field label="Summary" optional>{(f) => <textarea id={f.id} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} className={textareaCls} />}</Field> : summary ? <p className="text-[13px] text-ink-2"><span className="font-medium">Summary: </span>{summary}</p> : null}
        {which === 'manager' && (editable ? (
          <Field label="Overall rating recommended" error={errors.overallRating}>{() => <RatingInput label="Overall rating" value={overall} onChange={setOverall} />}</Field>
        ) : overall ? <p className="flex items-center gap-2 text-[13px]"><span className="font-medium">Recommended overall:</span><Stars value={overall} /></p> : null)}
        {editable && (
          <div className="flex justify-end gap-2">
            <Button loading={save.isPending && !save.variables} onClick={() => save.mutate(false)}>Save draft</Button>
            <Button variant="primary" loading={save.isPending && save.variables} onClick={() => save.mutate(true)}>Submit</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

function Finalize({ review }: { review: Review }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState<number | undefined>(review.manager?.overallRating);
  const [comment, setComment] = useState('');
  const m = useMutation({
    mutationFn: () => tenantApi.post<Review>(`/reviews/${review._id}/finalize`, { finalRating: rating, finalComment: comment || undefined }),
    onSuccess: () => { toast.success('Final rating recorded'); void qc.invalidateQueries({ queryKey: ['reviews'] }); },
    onError: toast.error,
  });
  return (
    <Panel title="Final rating (HR)">
      <div className="space-y-3">
        <Field label="Final rating" hint={rating ? RATING_LABEL[rating] : 'The reviewer’s recommendation is pre-selected.'}>{() => <RatingInput label="Final rating" value={rating} onChange={setRating} />}</Field>
        <Field label="Comment" optional>{(f) => <textarea id={f.id} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} className={textareaCls} />}</Field>
        <div className="flex justify-end"><Button variant="primary" disabled={!rating} loading={m.isPending} onClick={() => m.mutate()}>Record final rating</Button></div>
      </div>
    </Panel>
  );
}

function Cycles() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reviews', 'cycles'], queryFn: () => tenantApi.get<{ items: Cycle[] }>('/reviews/cycles') });
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState<Cycle | null>(null);
  const [closing, setClosing] = useState<Cycle | null>(null);
  const close = useMutation({
    mutationFn: (c: Cycle) => tenantApi.post<Cycle>(`/reviews/cycles/${c._id}/close`),
    onSuccess: (c) => { toast.success(`${c.name} closed`); setClosing(null); void qc.invalidateQueries({ queryKey: ['reviews'] }); },
    onError: toast.error,
  });
  return (
    <Panel flush title="Review cycles" actions={<Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>New cycle</Button>}>
      {q.isLoading ? <TableSkeleton cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
        <EmptyState icon={<ClipboardCheck className="size-6" />} title="No review cycles" body="A cycle sets the period and the goals and competencies everyone is rated on." action={<Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New cycle</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Cycle</Th><Th>Period</Th><Th>Progress</Th><Th>Status</Th><Th align="right">Actions</Th></tr></thead>
          <tbody>
            {q.data.items.map((c) => {
              const total = Object.values(c.counts ?? {}).reduce((a, n) => a + n, 0);
              return (
                <Tr key={c._id}>
                  <Td className="font-medium">{c.name}<span className="block text-2xs font-normal text-ink-3">{c.items.length} item(s)</span></Td>
                  <Td className="whitespace-nowrap text-ink-2">{date(c.periodFrom)} – {date(c.periodTo)}</Td>
                  <Td className="text-ink-2">{total ? `${c.counts?.completed ?? 0} of ${total} completed` : 'No one assigned'}</Td>
                  <Td><Badge tone={c.status === 'active' ? 'positive' : c.status === 'draft' ? 'warning' : 'neutral'}>{c.status}</Badge></Td>
                  <Td align="right"><div className="flex justify-end gap-1">
                    {c.status !== 'closed' && <Button size="sm" icon={<UserCheck className="size-3.5" />} onClick={() => setAssigning(c)}>Assign reviewers</Button>}
                    {c.status === 'active' && <Button size="sm" variant="ghost" onClick={() => setClosing(c)}>Close</Button>}
                  </div></Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
      <CycleDrawer open={creating} onClose={() => setCreating(false)} />
      {assigning && <AssignDrawer cycle={assigning} onClose={() => setAssigning(null)} />}
      <Dialog open={Boolean(closing)} onClose={() => setClosing(null)} title={`Close ${closing?.name ?? ''}?`} tone="danger"
        footer={<><Button onClick={() => setClosing(null)}>Back</Button><Button variant="danger" loading={close.isPending} onClick={() => closing && close.mutate(closing)}>Close cycle</Button></>}>
        <p>No one can edit reviews in a closed cycle. Unfinished reviews stay as they are.</p>
      </Dialog>
    </Panel>
  );
}

function CycleDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const year = new Date().getFullYear();
  const blank = { name: '', periodFrom: `${year}-04-01`, periodTo: todayISO(), selfDue: '', managerDue: '', items: [{ title: '', kind: 'goal' as Item['kind'], description: '', weight: '' }] };
  const [d, setD] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.post<Cycle>('/reviews/cycles', {
      name: d.name, periodFrom: d.periodFrom, periodTo: d.periodTo, selfDue: d.selfDue || undefined, managerDue: d.managerDue || undefined,
      items: d.items.filter((i) => i.title.trim()).map((i) => ({ title: i.title, kind: i.kind, description: i.description || undefined, weight: i.weight ? Number(i.weight) : undefined })),
    }),
    onSuccess: (c) => { toast.success(`${c.name} created. Assign reviewers to start it.`); void qc.invalidateQueries({ queryKey: ['reviews', 'cycles'] }); setD(blank); setErrors({}); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const setItem = (i: number, patch: Partial<(typeof d.items)[number]>) => setD((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  return (
    <Drawer open={open} onClose={onClose} title="New review cycle" width={600}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={d.name.trim().length < 3 || !d.items.some((i) => i.title.trim())} loading={save.isPending} onClick={() => save.mutate()}>Create cycle</Button></>}>
      <div className="space-y-3.5">
        <Field label="Name" error={errors.name}>{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={`e.g. FY ${year}-${String(year + 1).slice(2)} annual`} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Period from" error={errors.periodFrom}>{(f) => <Input {...f} type="date" value={d.periodFrom} onChange={(e) => setD({ ...d, periodFrom: e.target.value })} />}</Field>
          <Field label="Period to" error={errors.periodTo}>{(f) => <Input {...f} type="date" value={d.periodTo} onChange={(e) => setD({ ...d, periodTo: e.target.value })} />}</Field>
          <Field label="Self review due" optional>{(f) => <Input {...f} type="date" value={d.selfDue} onChange={(e) => setD({ ...d, selfDue: e.target.value })} />}</Field>
          <Field label="Reviewer due" optional>{(f) => <Input {...f} type="date" value={d.managerDue} onChange={(e) => setD({ ...d, managerDue: e.target.value })} />}</Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-ink-2">Goals and competencies (each rated 1–5)</legend>
          {errors.items && <p role="alert" className="text-[12px] text-danger">{errors.items}</p>}
          {d.items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_130px_70px_32px] items-start gap-2">
              <Input aria-label={`Item ${i + 1} title`} value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} placeholder="e.g. Billing accuracy" />
              <Select aria-label={`Item ${i + 1} type`} value={it.kind} onChange={(e) => setItem(i, { kind: e.target.value as Item['kind'] })}><option value="goal">Goal</option><option value="competency">Competency</option></Select>
              <Input aria-label={`Item ${i + 1} weight percent`} inputMode="numeric" value={it.weight} onChange={(e) => setItem(i, { weight: e.target.value.replace(/\D/g, '').slice(0, 3) })} placeholder="Wt %" />
              <button type="button" aria-label={`Remove item ${i + 1}`} disabled={d.items.length === 1} onClick={() => setD((x) => ({ ...x, items: x.items.filter((_, j) => j !== i) }))} className="mt-1.5 rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger disabled:opacity-40"><Trash2 className="size-4" /></button>
            </div>
          ))}
          <Button size="sm" icon={<Plus className="size-3.5" />} disabled={d.items.length >= 30} onClick={() => setD((x) => ({ ...x, items: [...x.items, { title: '', kind: 'competency', description: '', weight: '' }] }))}>Add item</Button>
        </fieldset>
      </div>
    </Drawer>
  );
}

function AssignDrawer({ cycle, onClose }: { cycle: Cycle; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reviews', 'assignable', cycle._id], queryFn: () => tenantApi.get<{ employees: { _id: string; name: string; code: string; designation?: string; userId?: string }[]; users: { _id: string; name: string; email: string }[]; assigned: { employeeId: string; reviewerName: string }[] }>('/reviews/assignable', { cycleId: cycle._id }) });
  const [pick, setPick] = useState<Record<string, string>>({});
  const assigned = new Map((q.data?.assigned ?? []).map((a) => [a.employeeId, a.reviewerName]));
  const chosen = Object.entries(pick).filter(([, u]) => u);
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ created: number; skipped: number }>(`/reviews/cycles/${cycle._id}/assign`, { assignments: chosen.map(([employeeId, reviewerUserId]) => ({ employeeId, reviewerUserId })) }),
    onSuccess: (r) => { toast.success(`${r.created} review(s) opened`); void qc.invalidateQueries({ queryKey: ['reviews'] }); onClose(); },
    onError: toast.error,
  });
  return (
    <Drawer open onClose={onClose} title={`Assign reviewers · ${cycle.name}`} subtitle="Employees with a linked login start with their self review; others go straight to the reviewer." width={620}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!chosen.length} loading={save.isPending} onClick={() => save.mutate()}>Open {chosen.length || ''} review(s)</Button></>}>
      {q.isLoading ? <TableSkeleton cols={2} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.employees.length ? <EmptyState title="No employees" /> : (
        <Table>
          <thead><tr><Th>Employee</Th><Th>Reviewer</Th></tr></thead>
          <tbody>
            {q.data.employees.map((e) => (
              <Tr key={e._id}>
                <Td className="font-medium">{e.name}<span className="block text-2xs font-normal text-ink-3">{e.code}{e.designation ? ` · ${e.designation}` : ''}{!e.userId ? ' · no login' : ''}</span></Td>
                <Td>{assigned.has(e._id) ? <span className="text-ink-2">{assigned.get(e._id)}</span> : (
                  <Select aria-label={`Reviewer for ${e.name}`} value={pick[e._id] ?? ''} onChange={(ev) => setPick((p) => ({ ...p, [e._id]: ev.target.value }))}>
                    <option value="">Not in this cycle</option>
                    {q.data.users.filter((u) => u._id !== e.userId).map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                  </Select>
                )}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </Drawer>
  );
}
