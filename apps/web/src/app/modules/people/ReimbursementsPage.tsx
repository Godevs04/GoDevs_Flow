import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, HandCoins, Plus, ReceiptText, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useGstCredit, useTenant, useWhyNoCredit } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, Select, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { Attachments } from '../documents/Attachments';
import { CLAIM_CATEGORY, newKey, todayISO } from './shared';

/** Bills are attached through Documents; without that module the approver confirms the paper bill in a note. */
const useDocsOn = () => useTenant((s) => (s.session?.activeModules ?? []).includes('documents'));

type Status = 'submitted' | 'approved' | 'rejected' | 'paid' | 'cancelled';
export interface Claim {
  id: string; number: string; employeeId: string; employeeName: string; employeeCode?: string; category: string; expenseDate: string; description: string;
  amountMinor: number; gstMinor?: number; vendorName?: string; vendorGstin?: string; claimInputCredit?: boolean; status: Status; approvedMinor?: number;
  payout?: 'payroll' | 'direct'; submittedByName?: string; decidedByName?: string; decidedAt?: string; decisionNote?: string; payrollPeriod?: string; payrollRunId?: string;
  exitId?: string; paidAt?: string; paidVia?: string; paymentReference?: string; bills?: number; createdAt: string;
}
interface Me { employee: { id: string; name: string; code: string } | null; can: { submitOwn: boolean; manage: boolean; approve: boolean; reject: boolean; seeAll: boolean }; payrollActive: boolean }

const TONE = { submitted: 'warning', approved: 'info', rejected: 'danger', paid: 'positive', cancelled: 'neutral' } as const;
const STATUS_LABEL: Record<Status, string> = { submitted: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected', paid: 'Paid', cancelled: 'Cancelled' };
type TabKey = 'submitted' | 'approved' | 'paid' | 'rejected,cancelled' | 'mine';

export function ReimbursementsPage() {
  const docsOn = useDocsOn();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const me = useQuery({ queryKey: ['reimbursements', 'me'], queryFn: () => tenantApi.get<Me>('/reimbursements/me') });
  const seeAll = me.data?.can.seeAll ?? false;
  const [tabState, setTab] = useState<TabKey | null>(null);
  const tab: TabKey = tabState ?? (seeAll ? 'submitted' : 'mine');
  const [creating, setCreating] = useState(false);
  const openId = params.get('claim');
  const list = useQuery({
    queryKey: ['reimbursements', tab],
    enabled: me.isSuccess,
    queryFn: () => tenantApi.get<{ items: Claim[]; summary: { awaitingMinor: number; approvedUnpaidMinor: number; paidMinor: number } }>('/reimbursements', tab === 'mine' ? { scope: 'mine' } : { status: tab }),
    placeholderData: (p) => p,
  });
  const canCreate = Boolean(me.data?.can.submitOwn || me.data?.can.manage);
  const open = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('claim', id); else n.delete('claim'); return n; }, { replace: true });

  if (me.isError) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  return (
    <>
      <PageHeader title="Expense claims" description="Staff claim what they spent for the business with the bill attached. Approved claims are paid with the next salary or straight away."
        actions={canCreate && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New claim</Button>} />
      {me.data && !me.data.employee && !me.data.can.manage && can('hrm.reimbursement.create') && (
        <Panel className="mb-4"><p className="text-[13px] text-ink-2">Your login is not linked to an employee record, so you cannot claim yet. Ask HR to link it on your employee profile.</p></Panel>
      )}
      {seeAll && list.data && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatTile label="Awaiting approval" value={money(list.data.summary.awaitingMinor)} tone="warning" icon={<ReceiptText className="size-4" />} />
          <StatTile label="Approved, not yet paid" value={money(list.data.summary.approvedUnpaidMinor)} tone="brand" icon={<HandCoins className="size-4" />} />
          <StatTile label="Paid" value={money(list.data.summary.paidMinor)} tone="accent" icon={<Wallet className="size-4" />} />
        </div>
      )}
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} items={[
          ...(seeAll ? [
            { value: 'submitted' as const, label: 'Awaiting approval' },
            { value: 'approved' as const, label: 'Approved' },
            { value: 'paid' as const, label: 'Paid' },
            { value: 'rejected,cancelled' as const, label: 'Rejected & cancelled' },
          ] : []),
          ...(me.data?.employee ? [{ value: 'mine' as const, label: 'My claims' }] : []),
        ]} />
      </div>
      <Panel flush>
        {me.isLoading || list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<ReceiptText className="size-6" />} title={tab === 'submitted' ? 'Nothing waiting for approval' : 'No claims here'}
            body={tab === 'mine' ? 'Spent money for work? Claim it with a photo or PDF of the bill.' : undefined}
            action={canCreate && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New claim</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Claim</Th><Th>Employee</Th><Th>For</Th><Th align="right">Amount</Th><Th>Status</Th><Th>Payment</Th></tr></thead>
            <tbody>
              {list.data.items.map((c) => (
                <Tr key={c.id} onClick={() => open(c.id)} selected={openId === c.id}>
                  <Td className="font-medium whitespace-nowrap"><button type="button" className="text-left hover:text-brand focus-visible:underline focus-visible:outline-none" onClick={(e) => { e.stopPropagation(); open(c.id); }}>{c.number}</button><span className="block text-2xs font-normal text-ink-3">{date(c.expenseDate)}</span></Td>
                  <Td>{c.employeeName}<span className="block text-2xs text-ink-3">{c.employeeCode}</span></Td>
                  <Td><Badge tone="violet">{CLAIM_CATEGORY[c.category] ?? c.category}</Badge><span className="block max-w-[260px] truncate text-2xs text-ink-3">{c.description}</span></Td>
                  <Td align="right" className="font-medium tabular">{money(c.approvedMinor ?? c.amountMinor)}{c.approvedMinor != null && c.approvedMinor !== c.amountMinor && <span className="block text-2xs font-normal text-ink-3 line-through">{money(c.amountMinor)}</span>}</Td>
                  <Td><Badge tone={TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>{docsOn && !c.bills && c.status === 'submitted' && <span className="block text-2xs text-warning">No bill yet</span>}</Td>
                  <Td className="text-ink-2">{c.status === 'paid' ? (c.paidVia ?? 'Paid') : c.payout === 'payroll' ? (c.payrollPeriod ? `In ${c.payrollPeriod} payroll` : 'With next salary') : c.payout === 'direct' ? 'Direct' : '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      {me.data && <ClaimDrawer me={me.data} creating={creating} onCreated={(id) => { setCreating(false); open(id); }} onCloseCreate={() => setCreating(false)} />}
      {openId && me.data && <ClaimDetail id={openId} me={me.data} onClose={() => open(null)} />}
    </>
  );
}

function ClaimDrawer({ me, creating, onCreated, onCloseCreate }: { me: Me; creating: boolean; onCreated: (id: string) => void; onCloseCreate: () => void }) {
  const gstCredit = useGstCredit();
  const why = useWhyNoCredit();
  const docsOn = useDocsOn();
  const can = useCan();
  const qc = useQueryClient();
  const blank = { employeeId: '', category: 'travel', expenseDate: todayISO(), description: '', amountMinor: null as number | null, gstMinor: null as number | null, vendorName: '', vendorGstin: '', claimInputCredit: false };
  const [d, setD] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const forOthers = me.can.manage && can('hrm.employee.view');
  const emps = useQuery({ queryKey: ['employees', 'pick'], enabled: creating && forOthers, queryFn: () => tenantApi.get<{ items: { id: string; name: string; code: string; status: string }[] }>('/employees', { status: 'active,on_notice', limit: 500 }) });
  const save = useMutation({
    mutationFn: () => tenantApi.post<Claim>('/reimbursements', {
      employeeId: d.employeeId || undefined, category: d.category, expenseDate: d.expenseDate, description: d.description, amountMinor: d.amountMinor ?? 0, gstMinor: d.gstMinor ?? 0,
      vendorName: d.vendorName || undefined, vendorGstin: d.vendorGstin || undefined, claimInputCredit: d.claimInputCredit,
    }),
    onSuccess: (c) => { toast.success(docsOn ? `${c.number} submitted. Attach the bill next.` : `${c.number} submitted. Hand the paper bill to your approver.`); void qc.invalidateQueries({ queryKey: ['reimbursements'] }); setD(blank); setErrors({}); onCreated(c.id); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  return (
    <Drawer open={creating} onClose={onCloseCreate} title="New expense claim" subtitle="You attach the bill on the next screen." width={480}
      footer={<><Button onClick={onCloseCreate}>Cancel</Button><Button variant="primary" disabled={!d.amountMinor || d.description.trim().length < 3 || (!me.employee && !d.employeeId)} loading={save.isPending} onClick={() => save.mutate()}>Submit claim</Button></>}>
      <div className="space-y-3.5">
        {forOthers && (
          <Field label="Claim for" error={errors.employeeId} hint={me.employee ? 'Leave as yourself, or choose a colleague to claim on their behalf.' : undefined}>{(f) => (
            <Select {...f} value={d.employeeId} onChange={(e) => set('employeeId', e.target.value)}>
              <option value="">{me.employee ? `Myself (${me.employee.name})` : 'Choose…'}</option>
              {(emps.data?.items ?? []).filter((e) => e.id !== me.employee?.id).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.code}</option>)}
            </Select>
          )}</Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category" error={errors.category}>{(f) => <Select {...f} data-autofocus value={d.category} onChange={(e) => set('category', e.target.value)}>{Object.entries(CLAIM_CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          <Field label="Bill date" error={errors.expenseDate}>{(f) => <Input {...f} type="date" max={todayISO()} value={d.expenseDate} onChange={(e) => set('expenseDate', e.target.value)} />}</Field>
        </div>
        <Field label="What was it for?" error={errors.description}>{(f) => <Input {...f} value={d.description} onChange={(e) => set('description', e.target.value)} placeholder="e.g. Bus fare to supplier visit, Tiruppur" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Bill amount (incl. GST)" error={errors.amountMinor}>{(f) => <MoneyInput id={f.id} aria-describedby={f['aria-describedby']} invalid={f.invalid} value={d.amountMinor} onChange={(v) => set('amountMinor', v)} />}</Field>
          <Field label="GST on the bill" optional error={errors.gstMinor}>{(f) => <MoneyInput id={f.id} aria-describedby={f['aria-describedby']} invalid={f.invalid} value={d.gstMinor} onChange={(v) => set('gstMinor', v)} />}</Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Shop / vendor" optional>{(f) => <Input {...f} value={d.vendorName} onChange={(e) => set('vendorName', e.target.value)} />}</Field>
          <Field label="Vendor GSTIN" optional error={errors.vendorGstin}>{(f) => <Input {...f} value={d.vendorGstin} onChange={(e) => set('vendorGstin', e.target.value.toUpperCase())} maxLength={15} />}</Field>
        </div>
        <Checkbox checked={d.claimInputCredit} onChange={(e) => set('claimInputCredit', e.target.checked)} label="Record the GST separately" description={gstCredit ? 'For a GST invoice in the name of the business; needs the GST amount and vendor GSTIN. It is kept apart for your accountant and not claimed as credit.' : `${why}: the whole bill is booked as the expense, whatever is chosen here.`} />
      </div>
    </Drawer>
  );
}

function ClaimDetail({ id, me, onClose }: { id: string; me: Me; onClose: () => void }) {
  const docsOn = useDocsOn();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reimbursements', 'one', id], queryFn: () => tenantApi.get<{ claim: Claim; mine: boolean }>(`/reimbursements/${id}`) });
  const [action, setAction] = useState<'approve' | 'reject' | 'pay' | 'cancel' | null>(null);
  const c = q.data?.claim;
  const done = () => { void qc.invalidateQueries({ queryKey: ['reimbursements'] }); setAction(null); };
  const own = q.data?.mine ?? false;
  return (
    <Drawer open onClose={onClose} title={c ? `Claim ${c.number}` : 'Claim'} subtitle={c ? `${c.employeeName} · ${CLAIM_CATEGORY[c.category] ?? c.category}` : undefined} width={540}
      footer={c && (
        <>
          {c.status === 'submitted' && me.can.approve && !own && <Button variant="primary" icon={<Check className="size-4" />} onClick={() => setAction('approve')}>Approve</Button>}
          {c.status === 'submitted' && me.can.reject && !own && <Button icon={<X className="size-4" />} onClick={() => setAction('reject')}>Reject</Button>}
          {c.status === 'approved' && me.can.manage && !c.payrollRunId && !c.exitId && <Button variant="primary" icon={<Wallet className="size-4" />} onClick={() => setAction('pay')}>Pay now</Button>}
          {((c.status === 'submitted' && (own || me.can.manage)) || (c.status === 'approved' && me.can.manage && !c.payrollRunId && !c.exitId)) && <Button variant="ghost" onClick={() => setAction('cancel')}>Cancel claim</Button>}
        </>
      )}>
      {q.isLoading ? <TableSkeleton rows={4} cols={2} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : c && (
        <div className="space-y-4">
          <div className="flex items-center gap-2"><Badge tone={TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>{own && c.status === 'submitted' && <span className="text-2xs text-ink-3">Someone else approves your own claims.</span>}</div>
          <Meta items={[
            ['Bill date', date(c.expenseDate)], ['For', c.description], ['Bill amount', money(c.amountMinor)], ['GST on bill', c.gstMinor ? money(c.gstMinor) : '—'],
            ['Vendor', [c.vendorName, c.vendorGstin].filter(Boolean).join(' · ') || '—'], ['GST recorded separately', c.claimInputCredit ? 'Yes' : 'No'],
            ['Submitted by', c.submittedByName ?? '—'],
            ...(c.decidedByName ? [[c.status === 'rejected' ? 'Rejected by' : 'Approved by', `${c.decidedByName}, ${date(c.decidedAt)}`] as [string, string]] : []),
            ...(c.approvedMinor != null ? [['Approved amount', money(c.approvedMinor)] as [string, string]] : []),
            ...(c.decisionNote ? [['Note', c.decisionNote] as [string, string]] : []),
            ...(c.payout ? [['Paid', c.status === 'paid' ? `${c.paidVia ?? ''} ${c.paidAt ? `on ${date(c.paidAt)}` : ''}`.trim() : c.payout === 'payroll' ? (c.payrollPeriod ? `With ${c.payrollPeriod} salary` : 'With the next salary') : 'Directly'] as [string, string]] : []),
          ]} />
          {docsOn ? <Attachments entityType="reimbursement" entityId={c.id} title="Bill" /> : <p className="text-[12.5px] text-ink-3">Keep the paper bill with the claim. Switch on the Documents module to attach scanned bills.</p>}
        </div>
      )}
      {c && action === 'approve' && <ApproveDialog claim={c} payrollActive={me.payrollActive} onClose={() => setAction(null)} onDone={done} />}
      {c && action === 'reject' && <NoteDialog title={`Reject ${c.number}?`} verb="Reject" path={`/reimbursements/${c.id}/reject`} required onClose={() => setAction(null)} onDone={done} />}
      {c && action === 'cancel' && <NoteDialog title={`Cancel ${c.number}?`} verb="Cancel claim" path={`/reimbursements/${c.id}/cancel`} onClose={() => setAction(null)} onDone={done} />}
      {c && action === 'pay' && <PayDialog claim={c} onClose={() => setAction(null)} onDone={done} />}
    </Drawer>
  );
}

function ApproveDialog({ claim, payrollActive, onClose, onDone }: { claim: Claim; payrollActive: boolean; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState<number | null>(claim.amountMinor);
  const [payout, setPayout] = useState<'payroll' | 'direct'>(payrollActive ? 'payroll' : 'direct');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => tenantApi.post<Claim>(`/reimbursements/${claim.id}/approve`, { approvedMinor: amount ?? undefined, payout, note: note || undefined }),
    onSuccess: (c) => { toast.success(`${c.number} approved`); onDone(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const docsOn = useDocsOn();
  const partial = amount != null && amount < claim.amountMinor;
  const noteNeeded = partial || !docsOn;
  return (
    <Dialog open onClose={onClose} title={`Approve ${claim.number}`}
      footer={<><Button onClick={onClose}>Back</Button><Button variant="primary" disabled={!amount || (noteNeeded && note.trim().length < 3)} loading={m.isPending} onClick={() => m.mutate()}>Approve</Button></>}>
      <div className="space-y-3">
        <Field label="Approved amount" error={errors.approvedMinor} hint={`Bill: ${money(claim.amountMinor)}`}>{(f) => <MoneyInput id={f.id} aria-describedby={f['aria-describedby']} autoFocus value={amount} onChange={setAmount} />}</Field>
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-[13px] font-medium text-ink-2">Pay it</legend>
          <label className={`flex items-center gap-2 text-[13px] ${payrollActive ? '' : 'opacity-50'}`}><input type="radio" name="payout" disabled={!payrollActive} checked={payout === 'payroll'} onChange={() => setPayout('payroll')} />With the next salary (added to net pay, not taxed)</label>
          <label className="flex items-center gap-2 text-[13px]"><input type="radio" name="payout" checked={payout === 'direct'} onChange={() => setPayout('direct')} />Directly from cash, bank or UPI</label>
        </fieldset>
        <Field label={partial ? 'Why less than the bill?' : docsOn ? 'Note' : 'Paper bill checked'} optional={!noteNeeded} error={errors.note} hint={!docsOn && !partial ? 'e.g. “Original bill seen and filed”' : undefined}>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function NoteDialog({ title, verb, path, required, onClose, onDone }: { title: string; verb: string; path: string; required?: boolean; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const m = useMutation({ mutationFn: () => tenantApi.post<Claim>(path, { note: note || undefined }), onSuccess: (c) => { toast.success(`${c.number} ${c.status}`); onDone(); }, onError: toast.error });
  return (
    <Dialog open onClose={onClose} title={title} tone="danger"
      footer={<><Button onClick={onClose}>Back</Button><Button variant="danger" disabled={required && note.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>{verb}</Button></>}>
      <Field label={required ? 'Reason' : 'Note'} optional={!required}>{(f) => <Input {...f} data-autofocus value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </Dialog>
  );
}

function PayDialog({ claim, onClose, onDone }: { claim: Claim; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<'cash' | 'bank' | 'upi'>('upi');
  const [reference, setReference] = useState('');
  const [key] = useState(newKey);
  const m = useMutation({
    mutationFn: () => tenantApi.post<Claim>(`/reimbursements/${claim.id}/pay`, { method, reference: reference || undefined }, { 'idempotency-key': key }),
    onSuccess: (c) => { toast.success(`${c.number} paid`); onDone(); },
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Pay ${money(claim.approvedMinor ?? claim.amountMinor)} to ${claim.employeeName}`}
      footer={<><Button onClick={onClose}>Back</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Record payment</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px] text-ink-2">Books the expense{claim.claimInputCredit ? ' and records its GST separately' : ''} against the account you pay from.</p>
        <Field label="Paid by">{(f) => <Select {...f} data-autofocus value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="cash">Cash</option></Select>}</Field>
        <Field label="Reference" optional>{(f) => <Input {...f} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / UPI ref" />}</Field>
      </div>
    </Dialog>
  );
}
