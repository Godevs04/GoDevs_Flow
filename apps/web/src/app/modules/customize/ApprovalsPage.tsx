import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, Check, ExternalLink, Inbox, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { TRIGGERS } from '@godevsflow/shared/customization';
import { tenantApi } from '../../../lib/api';
import { cn as clsx } from '../../../lib/cn';
import { dateTime, money, relative } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, Field, Meta, PageHeader, Pager, Skeleton, Tabs, toast, type Tone } from '../../../ui';
import type { WorkflowTask } from './api';

type Box = 'mine' | 'tasks' | 'requested' | 'decided' | 'all';
/** Permission needed to open the record behind a task (the link is hidden otherwise). */
const ENTITY_VIEW: Record<string, string> = { purchaseOrder: 'purchasing.order.view', salesInvoice: 'pos.sale.view', leaveRequest: 'hrm.leave.view', product: 'catalog.product.view', expense: 'accounting.expense.view' };
const STATUS: Record<WorkflowTask['status'], [string, Tone]> = { pending: ['Waiting', 'warning'], approved: ['Approved', 'positive'], rejected: ['Rejected', 'danger'], done: ['Done', 'positive'], superseded: ['Superseded', 'neutral'] };

export function ApprovalsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const box = (params.get('box') as Box) || 'mine';
  const [page, setPage] = useState(1);
  const [selId, setSelId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['approvals', box, page],
    queryFn: () => tenantApi.get<{ items: WorkflowTask[]; total: number; page: number; limit: number; counts: { mine: number; tasks: number } }>('/approvals', { box, page, limit: 25 }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const items = q.data?.items ?? [];
  const sel = items.find((t) => t._id === selId) ?? items[0];
  const boxes: { value: Box; label: string; count?: number }[] = [
    { value: 'mine', label: 'Waiting for me', count: q.data?.counts.mine },
    { value: 'tasks', label: 'My tasks', count: q.data?.counts.tasks },
    { value: 'requested', label: 'Requested by me' },
    { value: 'decided', label: 'Decided' },
    ...(can('core.customization.view') ? [{ value: 'all' as Box, label: 'All' }] : []),
  ];
  return (
    <div>
      <PageHeader title="Approvals" description="Records held by your workflows wait here until the right person approves. Every decision is recorded in the audit log." />
      <Tabs value={box} onChange={(b) => (setParams({ box: b }, { replace: true }), setPage(1), setSelId(null))} items={boxes} className="mb-4" />
      <div className="glass grid min-h-[480px] grid-cols-1 overflow-hidden rounded-panel lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 border-r border-line">
          {q.isLoading ? <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>
            : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : !items.length ? <EmptyState icon={<Inbox className="size-5" />} title={box === 'mine' ? 'Nothing waiting for you' : box === 'tasks' ? 'No open tasks' : 'Nothing here yet'} body={box === 'mine' ? 'When a workflow holds a record for your approval, it appears here and under the bell.' : undefined} />
            : (
              <ul className="divide-y divide-line">
                {items.map((t) => (
                  <li key={t._id}>
                    <button onClick={() => setSelId(t._id)} aria-current={sel?._id === t._id || undefined} className={clsx('flex w-full items-start gap-3 px-4 py-3 text-left transition-colors', sel?._id === t._id ? 'bg-brand-soft/60' : 'hover:bg-sunken/70')}>
                      <span className={clsx('mt-1 size-2 shrink-0 rounded-full', t.status === 'pending' ? (t.escalatedAt ? 'bg-danger' : 'bg-warning') : t.status === 'rejected' ? 'bg-danger' : 'bg-positive')} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13.5px] font-medium">{t.entityLabel}</span>
                          {t.kind === 'task' && <Badge tone="info">Task</Badge>}
                          {t.escalatedAt && t.status === 'pending' && <Badge tone="danger"><AlarmClock className="size-3" /> Escalated</Badge>}
                        </span>
                        <span className="block truncate text-[12px] text-ink-3">{t.workflowName} · {t.requestedByName ?? 'System'} · {relative(t.createdAt)}</span>
                      </span>
                      <Badge tone={STATUS[t.status][1]}>{STATUS[t.status][0]}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          {q.data && q.data.total > q.data.limit && <div className="border-t border-line p-2"><Pager page={page} total={q.data.total} limit={q.data.limit} onPage={setPage} /></div>}
        </div>
        <div className="min-w-0 bg-solid/40">{sel ? <Detail key={sel._id} task={sel} onDone={() => (qc.invalidateQueries({ queryKey: ['approvals'] }), qc.invalidateQueries({ queryKey: ['notifications'] }), qc.invalidateQueries({ queryKey: ['widget', 'pending_approvals'] }))} /> : <p className="p-6 text-[13px] text-ink-3">Select an item to see the details.</p>}</div>
      </div>
    </div>
  );
}

function Detail({ task, onDone }: { task: WorkflowTask & { payload?: Record<string, unknown> }; onDone: () => void }) {
  const can = useCan();
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | undefined>();
  const decide = useMutation({
    mutationFn: (d: 'approve' | 'reject' | 'done') => tenantApi.post<{ outcome?: string }>(`/approvals/${task._id}/${d}`, { comment: comment.trim() || undefined }),
    onSuccess: (r, d) => (toast.success(r.outcome ?? (d === 'approve' ? 'Approved' : d === 'reject' ? 'Rejected' : 'Marked done')), setComment(''), onDone()),
    onError: (e) => (setError(e instanceof Error ? e.message : String(e)), toast.error(e)),
  });
  const trig = task.trigger ? TRIGGERS[task.trigger as keyof typeof TRIGGERS] : undefined;
  const facts: [string, React.ReactNode][] = (trig?.fields ?? []).filter((f) => task.payload?.[f.path] !== undefined && task.payload?.[f.path] !== '').map((f) => [f.label, f.type === 'money' ? money(Number(task.payload![f.path])) : String(task.payload![f.path])]);
  const decidable = task.status === 'pending' && task.canDecide;
  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-line p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11.5px] font-semibold tracking-[0.06em] text-ink-3 uppercase">{task.kind === 'approval' ? 'Approval' : 'Task'} · {trig?.label ?? task.trigger}</p>
            <h2 className="text-[16px] font-semibold">{task.entityLabel}</h2>
          </div>
          <Badge tone={STATUS[task.status][1]}>{STATUS[task.status][0]}</Badge>
        </div>
        {task.link && can(ENTITY_VIEW[task.entity] ?? 'core.approval.view') && <Link to={task.link} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline">Open record <ExternalLink className="size-3.5" /></Link>}
        {task.note && <p className="rounded-[10px] bg-info-soft/70 px-3 py-2 text-[13px] text-info">{task.note}</p>}
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {facts.length > 0 && <Meta items={facts} />}
        <Meta items={[
          ['Workflow', task.workflowName ?? task.workflowKey],
          ['Requested by', `${task.requestedByName ?? 'System'} · ${dateTime(task.createdAt)}`],
          [task.kind === 'approval' ? 'Approver' : 'Assigned to', `${task.assignee?.name ?? '—'}${task.assignee?.kind === 'role' ? ' (anyone with this role)' : ''}`],
          ...(task.escalation?.to ? [['Escalation', task.escalatedAt ? `Escalated to ${task.escalation.to.name} ${relative(task.escalatedAt)}` : `To ${task.escalation.to.name} if not decided by ${dateTime(task.escalateAt)}`] as [string, string]] : []),
          ...(task.decidedAt ? [['Decided', `${task.decidedByName} · ${dateTime(task.decidedAt)}`] as [string, string]] : []),
          ...(task.comment ? [['Comment', task.comment] as [string, string]] : []),
        ]} />
      </div>
      {task.status === 'pending' && (
        <div className="space-y-2 border-t border-line bg-sunken/50 p-4">
          {decidable ? (
            <>
              <Field label="Comment" optional={task.kind === 'task'} hint={task.kind === 'approval' ? 'Required when rejecting; shown to the requester.' : undefined} error={error}>
                {(f) => <textarea id={f.id} aria-describedby={f["aria-describedby"]} aria-invalid={f.invalid || undefined} rows={2} maxLength={500} value={comment} onChange={(e) => (setComment(e.target.value), setError(undefined))} className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}
              </Field>
              <div className="flex justify-end gap-2">
                {task.kind === 'approval' ? (
                  <>
                    <Button variant="danger" icon={<X className="size-4" />} loading={decide.isPending && decide.variables === 'reject'} disabled={decide.isPending || !can('core.approval.approve')} onClick={() => (comment.trim() ? decide.mutate('reject') : setError('Give a reason so the requester can fix it'))}>Reject</Button>
                    <Button variant="primary" icon={<Check className="size-4" />} loading={decide.isPending && decide.variables === 'approve'} disabled={decide.isPending || !can('core.approval.approve')} onClick={() => decide.mutate('approve')}>Approve</Button>
                  </>
                ) : <Button variant="primary" icon={<Check className="size-4" />} loading={decide.isPending} onClick={() => decide.mutate('done')}>Mark done</Button>}
              </div>
            </>
          ) : (
            <p className="text-[13px] text-ink-3">{task.kind === 'approval' ? `Waiting for ${task.assignee?.name ?? 'the approver'}. You requested this or are not an approver, so you cannot decide it.` : `Assigned to ${task.assignee?.name}.`}</p>
          )}
        </div>
      )}
    </div>
  );
}
