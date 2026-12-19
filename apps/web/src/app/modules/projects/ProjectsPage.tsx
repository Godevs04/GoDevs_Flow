import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, FolderKanban, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, SearchInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced, type PartyLite } from '../../../ui';
import { BudgetBar, PersonSelect, PROJECT_STATUS, toPerson, type Actuals, type ProjectLite } from './shared';

interface Row extends ProjectLite { tasks: { open: number; done: number; overdue: number }; nextMilestone: { name: string; dueDate?: string; amountMinor: number } | null; actuals: Actuals | null }

const VIEWS = { open: 'planning,active,on_hold', closed: 'completed,cancelled' } as const;

export function ProjectsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const [view, setView] = useState<keyof typeof VIEWS>('open');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['projects', 'list', view, dq], queryFn: () => tenantApi.get<{ items: Row[]; total: number; canSeeCosts: boolean }>('/projects', { status: VIEWS[view], q: dq, limit: 200 }) });
  const items = list.data?.items ?? [];
  const overdue = items.reduce((a, p) => a + p.tasks.overdue, 0);
  return (
    <>
      <PageHeader title="Projects" description="Every project with its client, budget, tasks and milestones. Cost to date comes from timesheets, stock issued, contractor bills and expenses."
        meta={<>{!!overdue && <Badge tone="danger"><AlertTriangle className="size-3" />{overdue} overdue task{overdue > 1 ? 's' : ''}</Badge>}<Badge tone="brand">{items.filter((p) => p.status === 'active').length} active</Badge></>}
        actions={can('projects.project.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New project</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={view} onChange={setView} items={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Completed & cancelled' }]} />
        <SearchInput value={q} onChange={setQ} placeholder="Code, name or client" />
      </div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton rows={6} cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <EmptyState icon={<FolderKanban className="size-6" />} title={q ? 'No project matches' : view === 'open' ? 'No open projects' : 'Nothing closed yet'} body="Create a project to plan tasks, book time, track costs against budget and bill milestones."
            action={can('projects.project.create') && view === 'open' && <Button variant="primary" onClick={() => setCreating(true)}>New project</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Project</Th><Th>Status</Th><Th>Tasks</Th><Th>Next milestone</Th>{list.data?.canSeeCosts && <Th className="w-[26%]">Budget used</Th>}<Th>Schedule</Th></tr></thead>
            <tbody>
              {items.map((p) => (
                <Tr key={p._id} onClick={() => navigate(`/app/projects/${p._id}`)}>
                  <Td><p className="font-medium">{p.name}</p><p className="text-2xs text-ink-3"><span className="font-mono">{p.code}</span>{p.customer?.name ? ` · ${p.customer.name}` : ''}{p.kind === 'construction' ? ' · construction' : ''}</p></Td>
                  <Td><Badge tone={PROJECT_STATUS[p.status]?.tone}>{PROJECT_STATUS[p.status]?.label ?? p.status}</Badge></Td>
                  <Td className="text-[12.5px] tabular whitespace-nowrap">{p.tasks.open} open · {p.tasks.done} done{!!p.tasks.overdue && <span className="ml-1 font-semibold text-danger">· {p.tasks.overdue} late</span>}</Td>
                  <Td className="text-[12.5px]">{p.nextMilestone ? <><span className="font-medium">{p.nextMilestone.name}</span><span className="block text-2xs text-ink-3">{date(p.nextMilestone.dueDate)} · {money(p.nextMilestone.amountMinor)}</span></> : <span className="text-ink-3">—</span>}</Td>
                  {list.data?.canSeeCosts && <Td>{p.actuals && <BudgetBar compact budgetMinor={p.budgetMinor} actualMinor={p.actuals.costMinor} label={undefined} />}{p.actuals && <p className="mt-1 text-2xs text-ink-3 tabular">{money(p.actuals.costMinor)} of {p.budgetMinor ? money(p.budgetMinor) : 'no budget'}</p>}</Td>}
                  <Td className="text-[12.5px] whitespace-nowrap text-ink-2"><CalendarDays className="mr-1 inline size-3.5 text-ink-3" />{date(p.startDate)} → {date(p.endDate)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      <NewProject open={creating} onClose={() => setCreating(false)} branchId={branchId} onCreated={(id) => navigate(`/app/projects/${id}`)} />
    </>
  );
}

export function NewProject({ open, onClose, branchId, onCreated, construction }: { open: boolean; onClose: () => void; branchId: string | null; onCreated: (id: string) => void; construction?: boolean }) {
  const qc = useQueryClient();
  const can = useCan();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const blank = { name: '', code: '', kind: construction ? 'construction' : 'general', branchId: branchId ?? '', manager: '', startDate: '', endDate: '', status: 'active', description: '', labour: null as number | null, material: null as number | null, subcontract: null as number | null, expense: null as number | null, contract: null as number | null, clientName: '', clientPhone: '' };
  const [f, setF] = useState(blank);
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const create = useMutation({
    mutationFn: () => tenantApi.post<ProjectLite>('/projects', {
      name: f.name, code: f.code || undefined, kind: f.kind, branchId: f.branchId || branchId, manager: toPerson(f.manager) ?? undefined, status: f.status,
      startDate: f.startDate || undefined, endDate: f.endDate || undefined, description: f.description || undefined, customerId: customer?._id,
      customer: !customer && f.clientName ? { name: f.clientName, phone: f.clientPhone || undefined } : undefined,
      budget: { labourMinor: f.labour ?? 0, materialMinor: f.material ?? 0, subcontractMinor: f.subcontract ?? 0, expenseMinor: f.expense ?? 0 }, contractValueMinor: f.contract ?? 0,
    }),
    onSuccess: (p) => {
      toast.success(`${p.code} created`);
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: ['construction'] });
      setF(blank); setCustomer(null); setErrors({});
      onClose();
      onCreated(p._id);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  const total = (f.labour ?? 0) + (f.material ?? 0) + (f.subcontract ?? 0) + (f.expense ?? 0);
  return (
    <Drawer open={open} onClose={onClose} width={620} title={construction ? 'New construction project' : 'New project'} subtitle="Budget heads drive the budget-vs-actual view. The client is billed per milestone."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!f.name.trim()} onClick={() => create.mutate()}>Create project</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={construction ? 'G+2 residence for Mr. Senthil, Thindal' : 'Website revamp for client'} />}</Field>
        <Field label="Code" optional hint="Auto-numbered when blank" error={errors.code}>{(p) => <Input {...p} className="font-mono uppercase" value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder="PRJ-0007" />}</Field>
        <Field label="Branch" error={errors.branchId}>{(p) => <Select {...p} value={f.branchId || branchId || ''} onChange={(e) => set({ branchId: e.target.value })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
        {!construction && <Field label="Type">{(p) => <Select {...p} value={f.kind} onChange={(e) => set({ kind: e.target.value })}><option value="general">General project</option><option value="construction">Construction (with a site store)</option></Select>}</Field>}
        <Field label="Start as">{(p) => <Select {...p} value={f.status} onChange={(e) => set({ status: e.target.value })}><option value="active">Active</option><option value="planning">Planning</option></Select>}</Field>
        {can('crm.customer.view') && <Field label="Client" optional className="col-span-2" hint="Milestones are billed to this customer">{(p) => <PartyPicker kind="customers" id={p.id} value={customer} onChange={setCustomer} />}</Field>}
        {!customer && <>
          <Field label="New client name" optional>{(p) => <Input {...p} value={f.clientName} onChange={(e) => set({ clientName: e.target.value })} />}</Field>
          <Field label="Client phone" optional>{(p) => <Input {...p} inputMode="tel" value={f.clientPhone} onChange={(e) => set({ clientPhone: e.target.value })} />}</Field>
        </>}
        <Field label="Project manager" optional>{(p) => <PersonSelect id={p.id} value={f.manager} onChange={(k) => set({ manager: k })} placeholder="Choose" />}</Field>
        <div />
        <Field label="Start date" optional>{(p) => <Input {...p} type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />}</Field>
        <Field label="Target end date" optional error={errors.endDate}>{(p) => <Input {...p} type="date" value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} />}</Field>
        <fieldset className="col-span-2 grid grid-cols-2 gap-3 rounded-[12px] border border-line p-3">
          <legend className="px-1 text-[12px] font-semibold text-ink-2">Budget (before GST)</legend>
          <Field label="Labour">{(p) => <MoneyInput {...p} value={f.labour} onChange={(v) => set({ labour: v })} />}</Field>
          <Field label="Materials">{(p) => <MoneyInput {...p} value={f.material} onChange={(v) => set({ material: v })} />}</Field>
          <Field label="Subcontract">{(p) => <MoneyInput {...p} value={f.subcontract} onChange={(v) => set({ subcontract: v })} />}</Field>
          <Field label="Other expenses">{(p) => <MoneyInput {...p} value={f.expense} onChange={(v) => set({ expense: v })} />}</Field>
          <p className="col-span-2 text-right text-[13px]">Total budget <b className="tabular">{money(total)}</b></p>
        </fieldset>
        <Field label="Contract value with the client" optional hint="Before GST; used for profitability">{(p) => <MoneyInput {...p} value={f.contract} onChange={(v) => set({ contract: v })} />}</Field>
        <Field label="Notes" optional className="col-span-2">{(p) => <Input {...p} value={f.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
      </div>
    </Drawer>
  );
}
