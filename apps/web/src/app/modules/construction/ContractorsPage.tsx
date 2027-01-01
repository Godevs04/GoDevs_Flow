import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FilePenLine, Lock, Pencil, Plus, Settings2, Undo2, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { gstRule } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useGstCredit, useWhyNoCredit } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, RateInput, Select, Skeleton, Table, Td, Th, Tr, pct, toast, type PartyLite } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { Figure, ProjectSelect, ReasonDialog, isoDay, rupees } from '../projects/shared';

interface Bill {
  id: string; number: string; raNo: number; date: string; description?: string; workDoneMinor: number; taxMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; retentionMinor: number; netPayableMinor: number;
  status: 'submitted' | 'approved' | 'rejected' | 'reversed'; approvedBy?: { name: string }; itc?: boolean; tdsSection?: string; tdsRate?: number; tdsBaseMinor?: number; tdsMinor?: number; reversal?: { reason: string; at: string; by?: { name: string } };
}
type ContractorType = 'individual_huf' | 'other' | 'none';
const CONTRACTOR_TYPE: Record<ContractorType, string> = { individual_huf: 'Individual / HUF', other: 'Firm / company', none: 'No TDS' };
interface Contract {
  id: string; number: string; projectId: string; project?: { code: string; name: string }; supplier: { name: string; gstin?: string }; scope: string; valueMinor: number; taxRate: number; retentionRate: number; status: string;
  billedMinor: number; retentionHeldMinor: number; retentionReleasedMinor: number; payableMinor: number; paidMinor: number; outstandingMinor: number; retentionBalanceMinor: number; tdsMinor?: number; claimedMinor?: number; balanceToBillMinor?: number;
  contractorType?: ContractorType; closed?: { at: string; reason: string; by?: { name: string } }; revisions?: { at: string; fromValueMinor: number; toValueMinor: number; fromScope?: string; toScope?: string; reason: string; by?: { name: string } }[];
  payments: { number?: string; date: string; amountMinor: number; method?: string; reference?: string; kind: 'payment' | 'retention_release'; tdsToDateMinor?: number }[]; bills: Bill[];
}

export function ContractorsPage() {
  const can = useCan();
  const [projectId, setProjectId] = useState('');
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState(false);
  const list = useQuery({ queryKey: ['construction', 'contracts', projectId], queryFn: () => tenantApi.get<{ items: Contract[] }>('/construction/contracts', { projectId: projectId || undefined }) });
  const items = list.data?.items ?? [];
  const totals = items.reduce((a, c) => ({ value: a.value + c.valueMinor, billed: a.billed + c.billedMinor, out: a.out + c.outstandingMinor, ret: a.ret + c.retentionBalanceMinor }), { value: 0, billed: 0, out: 0, ret: 0 });
  const pending = items.reduce((a, c) => a + c.bills.filter((b) => b.status === 'submitted').length, 0);
  return (
    <>
      <PageHeader title="Contractor bills" description="Work orders with subcontractors, running-account (RA) bills against them with retention held back, and payments. Approved bills post to the contractor's account and the project's subcontract cost."
        meta={!!pending && <Badge tone="warning">{pending} bill{pending > 1 ? 's' : ''} to approve</Badge>}
        actions={<>
          {can('construction.site.manage') && <Button icon={<Settings2 className="size-4" />} onClick={() => setSettings(true)}>TDS settings</Button>}
          {can('construction.contract.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New work order</Button>}
        </>} />
      <div className="mb-3 w-72"><ProjectSelect kind="construction" value={projectId} onChange={(id) => setProjectId(id)} all="All construction projects" /></div>
      {!!items.length && (
        <div className="glass mb-4 grid grid-cols-2 gap-4 rounded-panel p-4 md:grid-cols-4">
          <Figure label="Work orders" value={rupees(totals.value)} sub={`${items.length} contract${items.length === 1 ? '' : 's'}`} />
          <Figure label="Work billed" value={rupees(totals.billed)} sub={totals.value ? `${Math.round((totals.billed / totals.value) * 100)}% of order value` : undefined} />
          <Figure label="Payable now" value={rupees(totals.out)} tone={totals.out ? 'warning' : undefined} />
          <Figure label="Retention held" value={rupees(totals.ret)} />
        </div>
      )}
      {list.isLoading ? <Skeleton className="h-64 rounded-panel" /> : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel>
        : !items.length ? <Panel><EmptyState icon={<FilePenLine className="size-6" />} title="No work orders" body="Issue a work order to a contractor (shuttering, plumbing, electrical…) and bill their work against it." /></Panel>
        : <div className="space-y-4">{items.map((c) => <ContractCard key={c.id} c={c} />)}</div>}
      {creating && <NewContract initialProject={projectId} onClose={() => setCreating(false)} />}
      {settings && <TdsSettings onClose={() => setSettings(false)} />}
    </>
  );
}

function ContractCard({ c }: { c: Contract }) {
  const gstCredit = useGstCredit();
  const can = useCan();
  const qc = useQueryClient();
  const [billing, setBilling] = useState(false);
  const [paying, setPaying] = useState<'payment' | 'retention' | null>(null);
  const [revising, setRevising] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reversing, setReversing] = useState<Bill | null>(null);
  const open = c.status === 'active' && !c.closed;
  // Same rule as the server: the bill's net is still unpaid and its retention still held.
  const canReverse = (b: Bill) => b.status === 'approved' && can('construction.contract.void') && c.outstandingMinor >= b.netPayableMinor && c.retentionBalanceMinor >= b.retentionMinor;
  const act = useMutation({
    mutationFn: ({ id, a }: { id: string; a: 'approve' | 'reject' }) => tenantApi.post(`/construction/ra-bills/${id}/${a}`),
    onSuccess: (_d, v) => (toast.success(v.a === 'approve' ? 'Bill approved and posted' : 'Bill rejected'), qc.invalidateQueries({ queryKey: ['construction'] })),
    onError: toast.error,
  });
  const billedPct = c.valueMinor ? Math.min(100, (c.billedMinor / c.valueMinor) * 100) : 0;
  return (
    <article className="glass rounded-panel">
      <header className="flex flex-wrap items-start gap-3 p-4 pb-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">{c.supplier.name} <span className="font-mono text-[12px] font-normal text-ink-3">{c.number}</span>{c.closed && <Badge tone="neutral" className="ml-2">Closed</Badge>}</p>
          <p className="text-[12.5px] text-ink-2">{c.scope} · <span className="text-ink-3">{c.project?.code}</span></p>
          <p className="mt-0.5 text-2xs text-ink-3">GST {pct(c.taxRate)}{c.supplier.gstin ? ` · ${c.supplier.gstin} (${gstCredit ? 'input credit taken' : 'GST is part of the cost'})` : ' · unregistered: GST is part of the cost'} · retention {pct(c.retentionRate)} · TDS 194C: {CONTRACTOR_TYPE[c.contractorType ?? 'other']}</p>
          {c.closed && <p className="mt-0.5 text-2xs text-ink-3">Closed {date(c.closed.at)}{c.closed.by ? ` by ${c.closed.by.name}` : ''}: {c.closed.reason}. No more bills; retention can still be released.</p>}
          {!!c.revisions?.length && <p className="mt-0.5 text-2xs text-ink-3">Revised {c.revisions.length}×: {c.revisions.map((r) => `${date(r.at)} ${money(r.fromValueMinor)} → ${money(r.toValueMinor)} (${r.reason})`).join(' · ')}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {can('construction.contract.approve') && open && <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setRevising(true)}>Revise</Button>}
          {can('construction.contract.approve') && open && <Button size="sm" variant="ghost" icon={<Lock className="size-3.5" />} onClick={() => setClosing(true)}>Close</Button>}
          {can('construction.contract.create') && open && (c.balanceToBillMinor ?? c.valueMinor - c.billedMinor) > 0 && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setBilling(true)}>RA bill</Button>}
          {can('construction.payment.create') && c.retentionBalanceMinor > 0 && <Button size="sm" onClick={() => setPaying('retention')}>Release retention</Button>}
          {can('construction.payment.create') && c.outstandingMinor > 0 && <Button size="sm" variant="primary" icon={<Wallet className="size-3.5" />} onClick={() => setPaying('payment')}>Pay {money(c.outstandingMinor)}</Button>}
        </div>
      </header>
      <div className="grid grid-cols-1 gap-3 px-4 pb-3 sm:grid-cols-5">
        <Figure label="Order value" value={rupees(c.valueMinor)} />
        <Figure label="Work billed" value={rupees(c.billedMinor)} sub={`${Math.round(billedPct)}%`} />
        <Figure label="Paid" value={rupees(c.paidMinor)} sub={c.tdsMinor ? `TDS deducted ${money(c.tdsMinor)}` : undefined} />
        <Figure label="Payable" value={rupees(c.outstandingMinor)} tone={c.outstandingMinor ? 'warning' : undefined} />
        <Figure label="Retention held" value={rupees(c.retentionBalanceMinor)} sub={c.retentionReleasedMinor ? `${money(c.retentionReleasedMinor)} released` : undefined} />
      </div>
      <div className="mx-4 mb-3 h-1.5 overflow-hidden rounded-full bg-sunken" role="meter" aria-label="Work billed against the order" aria-valuenow={Math.round(billedPct)} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-[#f59e0b] " style={{ width: `${billedPct}%` }} /></div>
      {!!c.bills.length && (
        <div className="border-t border-line">
          <Table>
            <thead><tr><Th>RA bill</Th><Th>Date</Th><Th>Work</Th><Th align="right">Work done</Th><Th align="right">GST</Th><Th align="right">Retention</Th><Th align="right">TDS</Th><Th align="right">Net payable</Th><Th /></tr></thead>
            <tbody>{c.bills.map((b) => (
              <Tr key={b.id}>
                <Td className="font-mono text-[12px] whitespace-nowrap">{b.number}</Td>
                <Td className="text-[12.5px]">{date(b.date)}</Td>
                <Td className="max-w-[220px] truncate text-[12.5px]" title={b.description}>{b.description ?? '—'}</Td>
                <Td align="right">{money(b.workDoneMinor)}</Td>
                <Td align="right" className="text-[12.5px]">{money(b.taxMinor)}{b.itc === false && !!b.taxMinor && <span className="block text-2xs text-ink-3">no credit — cost</span>}</Td>
                <Td align="right" className="text-[12.5px] text-ink-2">−{money(b.retentionMinor)}</Td>
                <Td align="right" className="text-[12.5px] text-ink-2" title={b.tdsMinor ? `${b.tdsSection ?? '194C'} at ${pct(b.tdsRate)} on ${money(b.tdsBaseMinor)}` : undefined}>{b.tdsMinor ? `−${money(b.tdsMinor)}` : '—'}{!!b.tdsMinor && <span className="block text-2xs text-ink-3">{b.tdsSection ?? '194C'} {pct(b.tdsRate)}</span>}</Td>
                <Td align="right" className={b.status === 'reversed' ? 'font-medium text-ink-3 line-through' : 'font-medium'}>{money(b.netPayableMinor)}</Td>
                <Td align="right">
                  {b.status === 'submitted' && can('construction.contract.approve') ? (
                    <span className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" aria-label={`Reject ${b.number}`} icon={<X className="size-3.5" />} onClick={() => act.mutate({ id: b.id, a: 'reject' })} />
                      <Button size="sm" variant="primary" icon={<Check className="size-3.5" />} loading={act.isPending && act.variables?.id === b.id} onClick={() => act.mutate({ id: b.id, a: 'approve' })}>Approve</Button>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Badge tone={b.status === 'approved' ? 'positive' : b.status === 'submitted' ? 'warning' : 'danger'}>{b.status === 'submitted' ? 'Awaiting approval' : b.status === 'approved' ? 'Approved' : b.status === 'reversed' ? 'Reversed' : 'Rejected'}</Badge>
                      {canReverse(b) && <Button size="sm" variant="ghost" aria-label={`Reverse ${b.number}`} title="Reverse this approved, unpaid bill" icon={<Undo2 className="size-3.5" />} onClick={() => setReversing(b)} />}
                    </span>
                  )}
                  {b.reversal && <span className="mt-0.5 block text-2xs text-ink-3">{b.reversal.reason}</span>}
                </Td>
              </Tr>
            ))}</tbody>
          </Table>
        </div>
      )}
      {!!c.payments.length && (
        <p className="border-t border-line px-4 py-2 text-[12px] text-ink-3">
          {c.payments.map((p, i) => <span key={i} className="mr-3 inline-block">{p.kind === 'retention_release' ? 'Retention released' : `Paid ${p.method ?? ''}`} {money(p.amountMinor)} · {date(p.date)}{p.number ? ` · ${p.number}` : ''}{p.tdsToDateMinor ? ` · TDS to date ${money(p.tdsToDateMinor)}` : ''}</span>)}
        </p>
      )}
      {billing && <RaBillDialog c={c} onClose={() => setBilling(false)} />}
      {paying && <PayDialog c={c} kind={paying} onClose={() => setPaying(null)} />}
      {revising && <ReviseDialog c={c} onClose={() => setRevising(false)} />}
      {closing && <ReasonDialog title={`Close ${c.number}`} confirm="Close work order" path={`/construction/contracts/${c.id}/close`} invalidate={['construction']} onClose={() => setClosing(false)}
        body={<p>No more RA bills can be raised on this work order. Payments of what is owed and release of retention ({money(c.retentionBalanceMinor)} held) stay open.</p>} />}
      {reversing && <ReasonDialog title={`Reverse ${reversing.number}`} path={`/construction/ra-bills/${reversing.id}/reverse`} invalidate={['construction', 'projects']} onClose={() => setReversing(null)}
        body={<p>The bill's journal is reversed — contractor payable, GST credit, retention and TDS — and the subcontract cost comes off the project. Only a bill nothing has been paid against can be reversed.</p>} />}
    </article>
  );
}

function RaBillDialog({ c, onClose }: { c: Contract; onClose: () => void }) {
  const gstCredit = useGstCredit();
  const why = useWhyNoCredit();
  const qc = useQueryClient();
  const [f, setF] = useState({ date: isoDay(), work: null as number | null, description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newKey);
  const work = f.work ?? 0;
  const left = c.valueMinor - c.bills.filter((b) => b.status !== 'rejected').reduce((a, b) => a + b.workDoneMinor, 0);
  const retention = Math.round((work * c.retentionRate) / 10_000);
  const settings = useQuery({ queryKey: ['construction', 'settings'], queryFn: () => tenantApi.get<TdsConfig>('/construction/settings') });
  const tds = settings.data?.tds194c;
  const tdsRate = !tds?.enabled || c.contractorType === 'none' ? 0 : c.contractorType === 'individual_huf' ? tds.individualRate : tds.otherRate;
  const save = useMutation({
    mutationFn: () => tenantApi.post<Bill>(`/construction/contracts/${c.id}/bills`, { date: f.date, workDoneMinor: work, description: f.description || undefined }, { 'idempotency-key': key }),
    onSuccess: (b) => (toast.success(`${b.number} submitted for approval`), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title={`RA bill ${c.bills.length + 1} · ${c.supplier.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!work} onClick={() => save.mutate()}>Submit bill</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Bill date">{(p) => <Input {...p} type="date" max={isoDay()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Value of work done" error={errors.workDoneMinor} hint={`${money(left)} left on the order`}>{(p) => <MoneyInput {...p} value={f.work} onChange={(v) => setF({ ...f, work: v })} />}</Field>
        <Field label="Work covered" optional className="col-span-2">{(p) => <Input {...p} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ground floor slab shuttering, 1,850 sq ft" />}</Field>
      </div>
      <div className="mt-3 space-y-1 rounded-control bg-sunken/70 p-3 text-[13px]">
        <div className="flex justify-between"><span className="text-ink-3">Work done</span><span className="tabular">{money(work)}</span></div>
        <div className="flex justify-between"><span className="text-ink-3">GST {pct(c.taxRate)} (worked out on submission)</span><span className="text-ink-3">—</span></div>
        <div className="flex justify-between"><span className="text-ink-3">Retention {pct(c.retentionRate)} held back</span><span className="tabular">−{money(retention)}</span></div>
        <div className="flex justify-between"><span className="text-ink-3">TDS 194C {tdsRate ? pct(tdsRate) : ''}</span><span className="text-ink-3">{tdsRate ? 'worked out on approval, once the limits are crossed' : 'not deducted'}</span></div>
        {(!c.supplier.gstin || !gstCredit) && <p className="pt-1 text-2xs text-ink-3">{c.supplier.gstin ? why : 'The contractor has no GSTIN'}: any GST charged is booked as project cost, with no input credit.</p>}
      </div>
    </Dialog>
  );
}

function PayDialog({ c, kind, onClose }: { c: Contract; kind: 'payment' | 'retention'; onClose: () => void }) {
  const qc = useQueryClient();
  const max = kind === 'payment' ? c.outstandingMinor : c.retentionBalanceMinor;
  const [amount, setAmount] = useState<number | null>(max);
  const [method, setMethod] = useState('bank');
  const [reference, setReference] = useState('');
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => kind === 'payment'
      ? tenantApi.post(`/construction/contracts/${c.id}/payments`, { amountMinor: amount ?? 0, method, reference: reference || undefined }, { 'idempotency-key': key })
      : tenantApi.post(`/construction/contracts/${c.id}/release-retention`, { amountMinor: amount ?? 0, note: reference || undefined }, { 'idempotency-key': key }),
    onSuccess: () => (toast.success(kind === 'payment' ? 'Payment recorded' : 'Retention released — now payable'), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={kind === 'payment' ? `Pay ${c.supplier.name}` : `Release retention · ${c.supplier.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!amount || amount > max} onClick={() => save.mutate()}>{kind === 'payment' ? 'Record payment' : 'Release'}</Button></>}>
      <div className="grid gap-3">
        <Field label="Amount" hint={`Up to ${money(max)}`}>{(p) => <MoneyInput {...p} invalid={(amount ?? 0) > max} value={amount} onChange={setAmount} />}</Field>
        {kind === 'payment' && <Field label="Paid by">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>{['bank', 'upi', 'cash', 'card', 'other'].map((m) => <option key={m}>{m}</option>)}</Select>}</Field>}
        <Field label={kind === 'payment' ? 'Reference' : 'Note'} optional>{(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} placeholder={kind === 'payment' ? 'UTR / cheque no.' : 'Defect liability period over'} />}</Field>
        {kind === 'retention' && <p className="text-[12px] text-ink-3">Released retention moves to the contractor's payable; pay it like any other amount.</p>}
      </div>
    </Dialog>
  );
}

function NewContract({ initialProject, onClose }: { initialProject: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [projectId, setProjectId] = useState(initialProject);
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [f, setF] = useState({ scope: '', value: null as number | null, taxRate: gstRule('usual').rate, retentionRate: 500, contractorType: '' as ContractorType | '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>('/construction/contracts', { projectId, supplierId: supplier?.id, scope: f.scope, valueMinor: f.value ?? 0, taxRate: f.taxRate, retentionRate: f.retentionRate, contractorType: f.contractorType || undefined }),
    onSuccess: (c) => (toast.success(`Work order ${c.number} issued`), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} title="New work order" subtitle="Contractors are suppliers; their bills and payments show in their supplier account too."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!projectId || !supplier} onClick={() => save.mutate()}>Issue work order</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project" className="col-span-2" error={errors.projectId}>{(p) => <ProjectSelect id={p.id} kind="construction" value={projectId} onChange={setProjectId} />}</Field>
        <Field label="Contractor" className="col-span-2" error={errors.supplierId}>{(p) => <PartyPicker kind="suppliers" id={p.id} value={supplier} onChange={setSupplier} placeholder="Contractor (supplier)" />}</Field>
        <Field label="Scope of work" className="col-span-2" error={errors.scope}>{(p) => <Input {...p} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })} placeholder="Plumbing & sanitary, G+2" />}</Field>
        <Field label="Order value (before GST)" error={errors.valueMinor}>{(p) => <MoneyInput {...p} value={f.value} onChange={(v) => setF({ ...f, value: v })} />}</Field>
        <Field label="GST on bills">{(p) => <RateInput id={p.id} value={f.taxRate} onChange={(v) => setF({ ...f, taxRate: v })} />}</Field>
        <Field label="Retention" error={errors.retentionRate} hint="Held from each bill until handover">{(p) => <RateInput id={p.id} value={f.retentionRate} onChange={(v) => setF({ ...f, retentionRate: v })} />}</Field>
        <Field label="TDS 194C as" error={errors.contractorType} hint="Blank: read from the PAN inside the GSTIN">{(p) => (
          <Select {...p} value={f.contractorType} onChange={(e) => setF({ ...f, contractorType: e.target.value as ContractorType | '' })}>
            <option value="">Work it out</option>{(Object.keys(CONTRACTOR_TYPE) as ContractorType[]).map((k) => <option key={k} value={k}>{CONTRACTOR_TYPE[k]}</option>)}
          </Select>
        )}</Field>
      </div>
    </Drawer>
  );
}

interface TdsConfig { tds194c: { enabled: boolean; individualRate: number; otherRate: number; singleThresholdMinor: number; annualThresholdMinor: number } }

function ReviseDialog({ c, onClose }: { c: Contract; onClose: () => void }) {
  const qc = useQueryClient();
  const [value, setValue] = useState<number | null>(c.valueMinor);
  const [scope, setScope] = useState(c.scope);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const floor = c.claimedMinor ?? c.billedMinor;
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/construction/contracts/${c.id}/revise`, { valueMinor: value !== c.valueMinor ? value ?? 0 : undefined, scope: scope !== c.scope ? scope : undefined, reason }),
    onSuccess: () => (toast.success('Work order revised'), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  const changed = value !== c.valueMinor || scope.trim() !== c.scope;
  return (
    <Dialog open onClose={onClose} title={`Revise ${c.number}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!changed || reason.trim().length < 3 || (value ?? 0) < floor} onClick={() => save.mutate()}>Save amendment</Button></>}>
      <div className="grid gap-3">
        <Field label="Order value (before GST)" error={errors.valueMinor} hint={`Not below ${money(floor)} already billed or awaiting approval`}>{(p) => <MoneyInput {...p} invalid={(value ?? 0) < floor} value={value} onChange={setValue} />}</Field>
        <Field label="Scope of work" error={errors.scope}>{(p) => <Input {...p} value={scope} onChange={(e) => setScope(e.target.value)} />}</Field>
        <Field label="Reason for the amendment" error={errors.reason}>{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Extra grills on the first floor" />}</Field>
        <p className="text-[12px] text-ink-3">Every amendment is kept on the work order with the old and new value.</p>
      </div>
    </Dialog>
  );
}

function TdsSettings({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['construction', 'settings'], queryFn: () => tenantApi.get<TdsConfig>('/construction/settings') });
  const [f, setF] = useState<TdsConfig['tds194c'] | null>(null);
  const v = f ?? q.data?.tds194c ?? null;
  const save = useMutation({
    mutationFn: () => tenantApi.patch('/construction/settings', { tds194c: v }),
    onSuccess: () => (toast.success('TDS settings saved'), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title="TDS on contractor bills (section 194C)"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f} onClick={() => save.mutate()}>Save</Button></>}>
      {q.isLoading ? <Skeleton className="h-40" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : v && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Deduct TDS" className="col-span-2">{(p) => <Select {...p} value={v.enabled ? 'yes' : 'no'} onChange={(e) => setF({ ...v, enabled: e.target.value === 'yes' })}><option value="yes">Yes, on approval of RA bills</option><option value="no">No</option></Select>}</Field>
          <Field label="Rate — individual / HUF">{(p) => <RateInput id={p.id} value={v.individualRate} onChange={(x) => setF({ ...v, individualRate: x })} />}</Field>
          <Field label="Rate — others">{(p) => <RateInput id={p.id} value={v.otherRate} onChange={(x) => setF({ ...v, otherRate: x })} />}</Field>
          <Field label="Single bill above">{(p) => <MoneyInput {...p} value={v.singleThresholdMinor} onChange={(x) => setF({ ...v, singleThresholdMinor: x ?? 0 })} />}</Field>
          <Field label="Or year's total above">{(p) => <MoneyInput {...p} value={v.annualThresholdMinor} onChange={(x) => setF({ ...v, annualThresholdMinor: x ?? 0 })} />}</Field>
          <p className="col-span-2 text-[12px] text-ink-3">These are your organisation's settings, not built-in law. Check the current rates and limits with your tax adviser. TDS is credited to “TDS payable — contractors (194C)” and comes off what the contractor is paid.</p>
        </div>
      )}
    </Dialog>
  );
}
