import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Bell, CircleCheck, Clock, GitBranch, Plus, Trash2, UserCheck, Zap } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { COMPARE_OPS, TRIGGERS, type Condition, type Recipient, type TriggerField, type TriggerKey, type WorkflowAction, type WorkflowConfig } from '@godevsflow/shared/customization';
import { tenantApi } from '../../../lib/api';
import { cn as clsx } from '../../../lib/cn';
import { dateTime, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, Field, Input, MoneyInput, Select, toast } from '../../../ui';
import { useCatalog, useConfigList, useSaveConfig, type Catalog, type ConfigDoc } from './api';
import { HistoryDrawer, ListItem, ListPane, SaveBar, Section, errorAt, fieldErrors, slug } from './kit';

const OP_LABEL: Record<string, string> = { eq: 'is', neq: 'is not', gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most', in: 'is one of' };
const ACTION_META = {
  require_approval: { label: 'Require approval', icon: UserCheck, hint: 'Holds the record until approved' },
  notify: { label: 'Send notification', icon: Bell, hint: 'In-app, and email when configured' },
  assign: { label: 'Assign a task', icon: CircleCheck, hint: 'Shows in the person’s Tasks inbox' },
  escalate: { label: 'Escalate if not decided', icon: Clock, hint: 'Hands the approval to someone else after N hours' },
} as const;

export function WorkflowsBuilder() {
  const can = useCan();
  const catalog = useCatalog();
  const list = useConfigList<WorkflowConfig>('workflows');
  const [key, setKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draftNew, setDraftNew] = useState<{ key: string; data: WorkflowConfig } | null>(null);
  const items = list.data?.items ?? [];
  const current = draftNew && key === draftNew.key ? undefined : items.find((c) => c.key === key) ?? (key === null ? items[0] : undefined);
  const activeKey = draftNew && key === draftNew.key ? draftNew.key : current?.key;
  return (
    <div className="grid min-h-[600px] grid-cols-[250px_1fr]">
      <ListPane title="Workflows" action={can('core.customization.configure') && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>New</Button>}>
        {draftNew && <ListItem active={activeKey === draftNew.key} onClick={() => setKey(draftNew.key)} title={draftNew.data.name} meta="Not saved yet" badge={<Badge tone="warning">Draft</Badge>} />}
        {items.map((c) => (
          <ListItem key={c.key} active={activeKey === c.key} onClick={() => setKey(c.key)} title={c.data.name} meta={TRIGGERS[c.data.trigger]?.label}
            badge={c.status === 'archived' ? <Badge>Archived</Badge> : c.data.enabled === false ? <Badge tone="warning">Off</Badge> : <Badge tone="positive">On</Badge>} />
        ))}
        {!items.length && !draftNew && <li className="px-2.5 py-3 text-[12.5px] text-ink-3">No workflows yet.</li>}
      </ListPane>
      {catalog.data && (activeKey ? (
        <WorkflowEditor key={`${activeKey}-${current?.version ?? 0}`} wfKey={activeKey} saved={current} initialData={draftNew?.key === activeKey ? draftNew.data : undefined} catalog={catalog.data} onSaved={() => setDraftNew(null)} />
      ) : (
        <EmptyState title="Automate approvals and alerts" body="When something happens (a purchase order is submitted, a big sale, stock runs low), check conditions and then require approval, notify, assign or escalate." action={can('core.customization.configure') ? <Button variant="primary" size="sm" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>New workflow</Button> : undefined} />
      ))}
      <NewWorkflowDialog open={creating} onClose={() => setCreating(false)} catalog={catalog.data} taken={new Set(items.map((i) => i.key))} onCreate={(k, data) => (setDraftNew({ key: k, data }), setKey(k), setCreating(false))} />
    </div>
  );
}

function NewWorkflowDialog({ open, onClose, onCreate, taken, catalog }: { open: boolean; onClose: () => void; onCreate: (key: string, d: WorkflowConfig) => void; taken: Set<string>; catalog?: Catalog }) {
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<TriggerKey>('purchase_order.submitted');
  const key = slug(name, '-').replace(/^f(\d)/, 'wf-$1');
  const clash = taken.has(key);
  const t = catalog?.triggers.find((x) => x.key === trigger);
  return (
    <Dialog open={open} onClose={onClose} title="New workflow" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim() || clash || key.length < 2}
      onClick={() => (onCreate(key, { name: name.trim(), enabled: true, trigger, condition: null, actions: [t?.blockable ? { type: 'require_approval', approver: { kind: 'role', id: '' } } : { type: 'notify', to: [], message: '', channels: ['in_app'] }] as WorkflowAction[] }), setName(''))}>Create</Button></>}>
      <div className="space-y-3">
        <Field label="Name" error={clash ? 'A workflow with this name already exists' : undefined}>{(f) => <Input {...f} autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Large purchase orders need approval" />}</Field>
        <Field label="When" hint={t && !t.active ? 'That module is not active — the workflow will wait until it is.' : undefined}>{(f) => (
          <Select {...f} value={trigger} onChange={(e) => setTrigger(e.target.value as TriggerKey)}>
            {catalog?.triggers.map((x) => <option key={x.key} value={x.key}>{x.label}{x.active ? '' : ' (module off)'}</option>)}
          </Select>
        )}</Field>
      </div>
    </Dialog>
  );
}

function WorkflowEditor({ wfKey, saved, initialData, catalog, onSaved }: { wfKey: string; saved?: ConfigDoc<WorkflowConfig>; initialData?: WorkflowConfig; catalog: Catalog; onSaved: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('core.customization.configure') && saved?.status !== 'archived';
  const initial = useMemo(() => (saved?.data ?? initialData)!, [saved, initialData]);
  const [wf, setWf] = useState<WorkflowConfig>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [history, setHistory] = useState(false);
  const [tab, setTab] = useState<'design' | 'runs'>('design');
  const save = useSaveConfig<WorkflowConfig>('workflows');
  const dirty = JSON.stringify(wf) !== JSON.stringify(initial) || !saved;
  const trig = catalog.triggers.find((t) => t.key === wf.trigger)!;
  const archive = useMutation({
    mutationFn: (op: 'archive' | 'restore') => tenantApi.post(`/customization/workflows/${wfKey}/${op}`),
    onSuccess: (_r, op) => (toast.success(op === 'archive' ? 'Workflow archived — it no longer runs' : 'Workflow restored'), qc.invalidateQueries({ queryKey: ['customization', 'workflows'] })),
    onError: (e) => toast.error(e),
  });
  const onSave = (note: string) =>
    save.mutate({ key: wfKey, data: wf, expectedVersion: saved?.version ?? 0, note }, {
      onSuccess: (r) => (toast.success(`“${wf.name}” saved as v${r.version}`), setErrors({}), onSaved()),
      onError: (e) => (setErrors(fieldErrors(e)), toast.error(e)),
    });
  const setAction = (i: number, a: WorkflowAction) => setWf({ ...wf, actions: wf.actions.map((x, j) => (j === i ? a : x)) });

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex h-11 items-center gap-3 border-b border-line px-4">
        <div role="tablist" className="flex gap-3 text-[13px]">
          {(['design', 'runs'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={clsx('h-11 border-b-2 font-medium', tab === t ? 'border-brand text-ink' : 'border-transparent text-ink-3 hover:text-ink-2')}>{t === 'design' ? 'Design' : 'Recent runs'}</button>)}
        </div>
        {!trig.active && <Badge tone="warning">{trig.module} module is off — this workflow is idle</Badge>}
      </div>
      {tab === 'runs' ? <Runs wfKey={wfKey} saved={Boolean(saved)} /> : (
        <fieldset disabled={!editable} className="flex-1 overflow-y-auto">
          <Section title="Workflow">
            <div className="grid grid-cols-[1fr_auto] items-end gap-3">
              <Field label="Name" error={errors.name}>{(f) => <Input {...f} value={wf.name} maxLength={80} onChange={(e) => setWf({ ...wf, name: e.target.value })} />}</Field>
              <Checkbox label="Enabled" checked={wf.enabled !== false} onChange={(e) => setWf({ ...wf, enabled: e.target.checked })} />
            </div>
          </Section>
          <ol className="relative space-y-0 px-4 py-3">
            <Step icon={<Zap className="size-3.5" />} title="When" tone="brand">
              <Select aria-label="Trigger" value={wf.trigger} onChange={(e) => setWf({ ...wf, trigger: e.target.value as TriggerKey, condition: null })} className="max-w-sm">
                {catalog.triggers.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </Select>
              {errors.trigger && <p className="mt-1 text-[12px] text-danger">{errors.trigger}</p>}
            </Step>
            <Step icon={<GitBranch className="size-3.5" />} title="Only if" tone="violet">
              {wf.condition ? (
                <ConditionGroup cond={wf.condition} fields={trig.fields} path="condition" errors={errors} depth={1} onChange={(c) => setWf({ ...wf, condition: c })} onRemove={() => setWf({ ...wf, condition: null })} />
              ) : (
                <div className="flex items-center gap-2 text-[13px] text-ink-3">
                  Always runs.
                  <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setWf({ ...wf, condition: { op: 'and', conditions: [blankRule(trig.fields)] } })}>Add condition</Button>
                </div>
              )}
              {errors.condition && <p className="mt-1 text-[12px] text-danger">{errors.condition}</p>}
            </Step>
            <Step icon={<CircleCheck className="size-3.5" />} title="Then" tone="accent" last>
              <div className="space-y-2">
                {wf.actions.map((a, i) => (
                  <ActionCard key={i} action={a} index={i} catalog={catalog} errors={errors} blockable={trig.blockable} fields={trig.fields}
                    onChange={(x) => setAction(i, x)} onRemove={() => setWf({ ...wf, actions: wf.actions.filter((_, j) => j !== i) })} />
                ))}
                {errors.actions && <p className="text-[12px] text-danger">{errors.actions}</p>}
                <AddAction blockable={trig.blockable} hasApproval={wf.actions.some((a) => a.type === 'require_approval')} hasEscalate={wf.actions.some((a) => a.type === 'escalate')} disabled={wf.actions.length >= 8}
                  onAdd={(t) => setWf({ ...wf, actions: [...wf.actions, blankAction(t)] })} />
              </div>
            </Step>
          </ol>
          {trig.blockable && wf.actions.some((a) => a.type === 'require_approval') && (
            <p className="mx-4 mb-4 rounded-[10px] border border-info/25 bg-info-soft/60 px-3 py-2 text-[12.5px] text-info">
              Records that match are held: the {trig.entity === 'purchaseOrder' ? 'purchase order cannot be approved, sent or received' : 'leave cannot be approved'} until every approver in this workflow says yes. A rejection sends it back with the reason.
            </p>
          )}
        </fieldset>
      )}
      <SaveBar version={saved?.version} updatedAt={saved?.updatedAt} updatedByName={saved?.updatedByName} dirty={dirty} saving={save.isPending} onSave={onSave} onDiscard={() => (setWf(initial), setErrors({}))} onHistory={() => setHistory(true)}
        extra={saved && can('core.customization.configure') && (saved.status === 'archived'
          ? <Button size="sm" variant="ghost" icon={<ArchiveRestore className="size-3.5" />} loading={archive.isPending} onClick={() => archive.mutate('restore')}>Restore</Button>
          : <Button size="sm" variant="ghost" icon={<Archive className="size-3.5" />} loading={archive.isPending} onClick={() => archive.mutate('archive')}>Archive</Button>)} />
      <HistoryDrawer<WorkflowConfig> kind="workflows" configKey={wfKey} title={wf.name} open={history} onClose={() => setHistory(false)} describe={(d) => <WorkflowSummary wf={d} catalog={catalog} />} />
    </div>
  );
}

function Step({ icon, title, tone, children, last }: { icon: ReactNode; title: string; tone: 'brand' | 'violet' | 'accent'; children: ReactNode; last?: boolean }) {
  const c = { brand: 'bg-brand text-white', violet: 'bg-violet text-white', accent: 'bg-accent text-white' }[tone];
  return (
    <li className="relative grid grid-cols-[28px_1fr] gap-3 pb-5">
      {!last && <span className="absolute top-7 bottom-0 left-[13px] w-px bg-line-strong" aria-hidden />}
      <span className={clsx('relative z-[1] flex size-7 items-center justify-center rounded-full', c)}>{icon}</span>
      <div className="min-w-0 pt-0.5">
        <p className="mb-2 text-[11.5px] font-semibold tracking-[0.06em] text-ink-3 uppercase">{title}</p>
        {children}
      </div>
    </li>
  );
}

const blankRule = (fields: readonly TriggerField[]): Condition => {
  const f = fields[0]!;
  return { op: f.type === 'money' || f.type === 'number' ? 'gt' : 'eq', field: f.path, value: f.type === 'money' || f.type === 'number' ? 0 : f.options?.[0] ?? '' };
};

function ConditionGroup({ cond, fields, path, errors, depth, onChange, onRemove }: { cond: Condition; fields: readonly TriggerField[]; path: string; errors: Record<string, string>; depth: number; onChange: (c: Condition) => void; onRemove: () => void }) {
  if (!('conditions' in cond)) return <Rule rule={cond} fields={fields} error={errorAt(errors, path)} onChange={onChange} onRemove={onRemove} />;
  const set = (i: number, c: Condition) => onChange({ ...cond, conditions: cond.conditions.map((x, j) => (j === i ? c : x)) });
  const remove = (i: number) => (cond.conditions.length === 1 ? onRemove() : onChange({ ...cond, conditions: cond.conditions.filter((_, j) => j !== i) }));
  return (
    <div className={clsx('rounded-[12px] border p-2', depth === 1 ? 'border-violet/25 bg-[#f6f3ff]/60' : 'border-line-strong bg-solid/70')}>
      <div className="mb-1.5 flex items-center gap-2 text-[12.5px]">
        <Select aria-label="Match" value={cond.op} onChange={(e) => onChange({ ...cond, op: e.target.value as 'and' | 'or' })} className="h-7 w-auto py-0 text-[12.5px]">
          <option value="and">All of these are true</option>
          <option value="or">Any of these is true</option>
        </Select>
        {depth > 1 && <button type="button" onClick={onRemove} aria-label="Remove group" className="ml-auto rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-3.5" /></button>}
      </div>
      <div className="space-y-1.5">
        {cond.conditions.map((c, i) => <ConditionGroup key={i} cond={c} fields={fields} path={`${path}.conditions.${i}`} errors={errors} depth={depth + 1} onChange={(x) => set(i, x)} onRemove={() => remove(i)} />)}
      </div>
      <div className="mt-1.5 flex gap-1">
        <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange({ ...cond, conditions: [...cond.conditions, blankRule(fields)] })}>Rule</Button>
        {depth < 3 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange({ ...cond, conditions: [...cond.conditions, { op: cond.op === 'and' ? 'or' : 'and', conditions: [blankRule(fields)] }] })}>Group</Button>}
      </div>
    </div>
  );
}

function Rule({ rule, fields, error, onChange, onRemove }: { rule: Extract<Condition, { field: string }>; fields: readonly TriggerField[]; error?: string; onChange: (c: Condition) => void; onRemove: () => void }) {
  const f = fields.find((x) => x.path === rule.field) ?? fields[0]!;
  const numeric = f.type === 'money' || f.type === 'number';
  const ops = COMPARE_OPS.filter((o) => (numeric ? o !== 'in' : ['eq', 'neq', 'in'].includes(o)));
  const values = Array.isArray(rule.value) ? rule.value : [rule.value];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Select aria-label="Field" value={rule.field} className="h-8 w-44 py-0 text-[13px]" onChange={(e) => {
          const nf = fields.find((x) => x.path === e.target.value)!;
          onChange(blankRule([nf]));
        }}>
          {fields.map((x) => <option key={x.path} value={x.path}>{x.label}</option>)}
        </Select>
        <Select aria-label="Comparison" value={rule.op} className="h-8 w-36 py-0 text-[13px]" onChange={(e) => {
          const op = e.target.value as Extract<Condition, { field: string }>['op'];
          onChange({ ...rule, op, value: op === 'in' ? values.map(String).filter(Boolean) : Array.isArray(rule.value) ? rule.value[0] ?? '' : rule.value });
        }}>
          {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
        </Select>
        {f.type === 'money' ? (
          <div className="w-40"><MoneyInput aria-label="Amount" value={typeof rule.value === 'number' ? rule.value : 0} onChange={(v) => onChange({ ...rule, value: v ?? 0 })} /></div>
        ) : f.type === 'number' ? (
          <Input aria-label="Value" type="number" className="h-8 w-28" value={String(rule.value)} onChange={(e) => onChange({ ...rule, value: Number(e.target.value) || 0 })} />
        ) : rule.op === 'in' ? (
          f.options ? (
            <span className="flex flex-wrap gap-1">{f.options.map((o) => {
              const on = values.includes(o);
              return <button key={o} type="button" aria-pressed={on} onClick={() => onChange({ ...rule, value: on ? values.filter((v) => v !== o) as string[] : [...values, o] as string[] })} className={clsx('h-7 rounded-full border px-2 text-[12px]', on ? 'border-brand/40 bg-brand-soft text-brand' : 'border-line-strong text-ink-2')}>{o}</button>;
            })}</span>
          ) : <Input aria-label="Values, comma separated" className="h-8 w-56" value={values.join(', ')} placeholder="A, B, C" onChange={(e) => onChange({ ...rule, value: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
        ) : f.options ? (
          <Select aria-label="Value" className="h-8 w-40 py-0 text-[13px]" value={String(rule.value)} onChange={(e) => onChange({ ...rule, value: e.target.value })}>{f.options.map((o) => <option key={o}>{o}</option>)}</Select>
        ) : (
          <Input aria-label="Value" className="h-8 w-48" value={String(rule.value)} maxLength={120} onChange={(e) => onChange({ ...rule, value: e.target.value })} />
        )}
        <button type="button" onClick={onRemove} aria-label="Remove rule" className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-3.5" /></button>
      </div>
      {error && <p className="mt-0.5 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

function blankAction(t: WorkflowAction['type']): WorkflowAction {
  if (t === 'require_approval') return { type: t, approver: { kind: 'role', id: '' } };
  if (t === 'notify') return { type: t, to: [], message: '', channels: ['in_app'] };
  if (t === 'assign') return { type: t, to: { kind: 'user', id: '' } };
  return { type: t, afterHours: 24, to: { kind: 'user', id: '' } };
}

function AddAction({ blockable, hasApproval, hasEscalate, disabled, onAdd }: { blockable: boolean; hasApproval: boolean; hasEscalate: boolean; disabled: boolean; onAdd: (t: WorkflowAction['type']) => void }) {
  const opts = (Object.keys(ACTION_META) as WorkflowAction['type'][]).filter((t) => (t === 'require_approval' ? blockable : t === 'escalate' ? hasApproval && !hasEscalate : true));
  return (
    <div className="flex flex-wrap gap-1.5">
      {opts.map((t) => {
        const M = ACTION_META[t];
        return <Button key={t} size="sm" variant="ghost" disabled={disabled} icon={<M.icon className="size-3.5" />} onClick={() => onAdd(t)}>{M.label}</Button>;
      })}
    </div>
  );
}

export function RecipientPicker({ value, onChange, catalog, usersOnly, label = 'Who', error }: { value: Recipient; onChange: (r: Recipient) => void; catalog: Catalog; usersOnly?: boolean; label?: string; error?: string }) {
  return (
    <Field label={label} error={error}>{(f) => (
      <Select {...f} value={value.id ? `${value.kind}:${value.id}` : ''} onChange={(e) => {
        const [kind, id] = e.target.value.split(':') as ['role' | 'user', string];
        onChange({ kind, id });
      }}>
        <option value="">Choose…</option>
        {!usersOnly && <optgroup label="Anyone with role">{catalog.roles.map((r) => <option key={r._id} value={`role:${r._id}`}>{r.name}</option>)}</optgroup>}
        <optgroup label="Person">{catalog.users.map((u) => <option key={u._id} value={`user:${u._id}`}>{u.name}</option>)}</optgroup>
      </Select>
    )}</Field>
  );
}

function ActionCard({ action, index, catalog, errors, blockable, fields, onChange, onRemove }: { action: WorkflowAction; index: number; catalog: Catalog; errors: Record<string, string>; blockable: boolean; fields: readonly TriggerField[]; onChange: (a: WorkflowAction) => void; onRemove: () => void }) {
  const M = ACTION_META[action.type];
  const e = (k: string) => errors[`actions.${index}.${k}`] ?? (k === 'to' || k === 'approver' ? errorAt(errors, `actions.${index}.${k}`) : undefined);
  const wrong = action.type === 'require_approval' && !blockable;
  return (
    <div className={clsx('rounded-[12px] border bg-solid/80 p-3', errorAt(errors, `actions.${index}`) || wrong ? 'border-danger/40' : 'border-line-strong')}>
      <div className="mb-2 flex items-center gap-2">
        <M.icon className="size-4 text-accent" />
        <p className="text-[13px] font-semibold">{M.label}</p>
        <span className="text-[12px] text-ink-3">{M.hint}</span>
        <button type="button" onClick={onRemove} aria-label={`Remove ${M.label}`} className="ml-auto rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-3.5" /></button>
      </div>
      {errors[`actions.${index}.type`] && <p className="mb-2 text-[12px] text-danger">{errors[`actions.${index}.type`]}</p>}
      {action.type === 'require_approval' && (
        <div className="grid grid-cols-2 gap-3">
          <RecipientPicker label="Approver" value={action.approver} catalog={catalog} error={e('approver')} onChange={(approver) => onChange({ ...action, approver })} />
          <Field label="Note to approver" optional error={e('note')}>{(f) => <Input {...f} value={action.note ?? ''} maxLength={200} onChange={(ev) => onChange({ ...action, note: ev.target.value || undefined })} />}</Field>
        </div>
      )}
      {action.type === 'assign' && (
        <div className="grid grid-cols-2 gap-3">
          <RecipientPicker label="Assign to" usersOnly value={action.to} catalog={catalog} error={e('to')} onChange={(to) => onChange({ ...action, to })} />
          <Field label="What to do" optional error={e('note')}>{(f) => <Input {...f} value={action.note ?? ''} maxLength={200} onChange={(ev) => onChange({ ...action, note: ev.target.value || undefined })} placeholder="Call the customer to confirm delivery" />}</Field>
        </div>
      )}
      {action.type === 'escalate' && (
        <div className="grid grid-cols-[140px_1fr] gap-3">
          <Field label="After (hours)" error={e('afterHours')}>{(f) => <Input {...f} type="number" min={1} max={720} value={action.afterHours} onChange={(ev) => onChange({ ...action, afterHours: Math.max(1, Number(ev.target.value) || 1) })} />}</Field>
          <RecipientPicker label="Escalate to" value={action.to} catalog={catalog} error={e('to')} onChange={(to) => onChange({ ...action, to })} />
        </div>
      )}
      {action.type === 'notify' && (
        <div className="space-y-2.5">
          <div>
            <p className="mb-1 text-[13px] font-medium text-ink-2">Send to</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {action.to.map((r, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-full bg-sunken py-0.5 pr-1 pl-2.5 text-[12.5px]">
                  {r.kind === 'role' ? catalog.roles.find((x) => x._id === r.id)?.name : catalog.users.find((x) => x._id === r.id)?.name}
                  <span className="text-2xs text-ink-3">{r.kind}</span>
                  <button type="button" aria-label="Remove recipient" onClick={() => onChange({ ...action, to: action.to.filter((_, j) => j !== i) })} className="rounded-full p-0.5 text-ink-3 hover:text-danger"><Trash2 className="size-3" /></button>
                </span>
              ))}
              <Select aria-label="Add recipient" value="" className="h-7 w-44 py-0 text-[12.5px]" onChange={(ev) => {
                if (!ev.target.value) return;
                const [kind, id] = ev.target.value.split(':') as ['role' | 'user', string];
                onChange({ ...action, to: [...action.to, { kind, id }] });
              }}>
                <option value="">+ Add recipient</option>
                <optgroup label="Role">{catalog.roles.map((r) => <option key={r._id} value={`role:${r._id}`}>{r.name}</option>)}</optgroup>
                <optgroup label="Person">{catalog.users.map((u) => <option key={u._id} value={`user:${u._id}`}>{u.name}</option>)}</optgroup>
              </Select>
            </div>
            {e('to') && <p className="mt-1 text-[12px] text-danger">{e('to')}</p>}
          </div>
          <Field label="Message" error={e('message')} hint={`Placeholders: ${fields.map((f) => `{{${f.path}}}`).join(' ')}`}>{(f) => <Input {...f} value={action.message} maxLength={300} onChange={(ev) => onChange({ ...action, message: ev.target.value })} placeholder="PO for {{supplierName}} is {{totalMinor}}" />}</Field>
          <div className="flex gap-5">
            {(['in_app', 'email'] as const).map((ch) => (
              <Checkbox key={ch} label={catalog.channels[ch]?.label ?? ch} checked={(action.channels ?? []).includes(ch)} onChange={(ev) => onChange({ ...action, channels: ev.target.checked ? [...(action.channels ?? []), ch] : (action.channels ?? []).filter((c) => c !== ch) })} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function describeCond(c: Condition, fields: readonly TriggerField[]): string {
  if ('conditions' in c) return c.conditions.map((x) => ('conditions' in x ? `(${describeCond(x, fields)})` : describeCond(x, fields))).join(c.op === 'and' ? ' and ' : ' or ');
  const f = fields.find((x) => x.path === c.field);
  const v = Array.isArray(c.value) ? c.value.join(', ') : f?.type === 'money' ? money(Number(c.value)) : String(c.value);
  return `${f?.label ?? c.field} ${OP_LABEL[c.op]} ${v}`;
}

function WorkflowSummary({ wf, catalog }: { wf: WorkflowConfig; catalog: Catalog }) {
  const t = TRIGGERS[wf.trigger];
  const who = (r: Recipient) => (r.kind === 'role' ? `${catalog.roles.find((x) => x._id === r.id)?.name ?? 'a role'} (role)` : catalog.users.find((x) => x._id === r.id)?.name ?? 'a person');
  return (
    <div className="space-y-1.5">
      <p className="font-medium">{wf.name} {wf.enabled === false && <Badge tone="warning">Off</Badge>}</p>
      <p><span className="text-ink-3">When</span> {t.label}</p>
      <p><span className="text-ink-3">Only if</span> {wf.condition ? describeCond(wf.condition, t.fields) : 'always'}</p>
      <ul className="list-disc pl-5">
        {wf.actions.map((a, i) => (
          <li key={i}>{a.type === 'require_approval' ? `Approval by ${who(a.approver)}` : a.type === 'notify' ? `Notify ${a.to.map(who).join(', ')}: “${a.message}”` : a.type === 'assign' ? `Assign to ${who(a.to)}` : `Escalate to ${who(a.to)} after ${a.afterHours} h`}</li>
        ))}
      </ul>
    </div>
  );
}

const RUN_LABEL: Record<string, string> = { approval: 'Approval requested', task: 'Task assigned', notify: 'Notification sent', skipped: 'Skipped (already pending)' };

interface Run { _id: string; trigger: string; entityLabel?: string; matched: boolean; actions?: string[]; createdAt: string; error?: string }

function Runs({ wfKey, saved }: { wfKey: string; saved: boolean }) {
  const q = useQuery({ queryKey: ['workflow-runs', wfKey], queryFn: () => tenantApi.get<{ items: Run[] }>(`/customization/workflows/${wfKey}/runs`), enabled: saved });
  if (!saved || !q.data?.items.length) return <EmptyState title="No runs yet" body="Each time the trigger fires, the result is recorded here — whether the conditions matched and what the actions did." />;
  return (
    <ul className="flex-1 divide-y divide-line overflow-y-auto">
      {q.data.items.map((r) => (
        <li key={r._id} className="flex items-start gap-3 px-4 py-2.5 text-[13px]">
          <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', r.error ? 'bg-danger' : r.matched ? 'bg-positive' : 'bg-ink-3/40')} />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{r.entityLabel ?? r.trigger}</span>
            <span className="block text-[12px] text-ink-3">{r.error ? `Failed: ${r.error}` : r.matched ? (r.actions ?? []).map((a) => RUN_LABEL[a.split(':')[0]!] ?? a).join(' · ') || 'Matched' : 'Conditions not met — skipped'}</span>
          </span>
          <span className="text-[12px] whitespace-nowrap text-ink-3">{dateTime(r.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}
