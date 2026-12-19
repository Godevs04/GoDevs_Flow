import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRightLeft, BadgePercent, IndianRupee, LogOut, Phone, Plus, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, Select, Skeleton, StatTile, Table, Td, Th, Tr, toast } from '../../../ui';
import { type Enrolment, type Student, MARK_TONE, instalmentState, outstanding, pctText, timing, useBatches } from './shared';

interface Profile {
  student: Student;
  payer: { _id: string; name: string; phone?: string; balanceMinor?: number } | null;
  enrolments: Enrolment[];
  attendance: { batchId: string; batchName: string; sessions: number; present: number; rate: number | null; recent: { date: string; status: string; topic?: string }[] }[];
  invoices: { _id: string; number: string; date: string; totalMinor: number; taxMinor: number; status: string; payments: { method: string; amountMinor: number }[] }[];
}

export function StudentProfilePage() {
  const { id } = useParams();
  const can = useCan();
  const q = useQuery({ queryKey: ['edu-student', id], queryFn: () => tenantApi.get<Profile>(`/education/students/${id}`) });
  const [concession, setConcession] = useState<Enrolment | null>(null);
  const [dropping, setDropping] = useState<Enrolment | null>(null);
  const [refunding, setRefunding] = useState<Enrolment | null>(null);
  const [moving, setMoving] = useState<Enrolment | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  if (q.isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-72" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { student: s, payer, enrolments, attendance, invoices } = q.data;
  const active = enrolments.filter((e) => e.status !== 'dropped' && e.status !== 'transferred');
  const net = enrolments.reduce((a, e) => a + e.netFeeMinor, 0);
  const paid = enrolments.reduce((a, e) => a + e.paidMinor, 0);
  const now = new Date();
  const overdue = active.flatMap((e) => e.instalments).filter((i) => new Date(i.dueDate) <= now).reduce((a, i) => a + outstanding(i), 0);
  const sessions = attendance.reduce((a, x) => a + x.sessions, 0);
  const present = attendance.reduce((a, x) => a + x.present, 0);
  return (
    <>
      <Link to="/app/students" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Students</Link>
      <PageHeader title={s.name} description={`Admission ${s.admissionNo} · admitted ${date(s.admittedAt)}`}
        meta={<><Badge tone={s.status === 'active' ? 'positive' : 'neutral'}>{s.status === 'active' ? 'Studying' : s.status}</Badge>{active.filter((e) => e.status === 'active').map((e) => <Badge key={e._id} tone="brand">{e.batchName}</Badge>)}</>}
        actions={<>
          {can('education.student.create') && s.status === 'active' && <Button icon={<Plus className="size-4" />} onClick={() => setEnrolling(true)}>Enrol in batch</Button>}
          {can('education.fee.create') && net - paid > 0 && <Link to={`/app/fee-counter?student=${s._id}`}><Button variant="primary" icon={<IndianRupee className="size-4" />}>Collect fee</Button></Link>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Net fee" value={money(net)} sub={enrolments.some((e) => e.concessionMinor) ? `after ${money(enrolments.reduce((a, e) => a + e.concessionMinor, 0))} concession` : 'no concession'} />
        <StatTile label="Paid" value={money(paid)} tone="accent" sub={`${invoices.length} receipt${invoices.length === 1 ? '' : 's'}`} />
        <StatTile label="Balance" value={money(net - paid)} tone={overdue > 0 ? 'danger' : 'neutral'} sub={overdue > 0 ? `${money(overdue)} overdue` : 'nothing overdue'} />
        <StatTile label="Attendance" value={pctText(sessions ? Math.round((present * 10_000) / sessions) : null)} tone="warning" sub={`${present} of ${sessions} sessions`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {enrolments.length === 0 && <Panel><EmptyState title="Not enrolled in a batch" body="Enrol the student to set up the fee plan." /></Panel>}
          {enrolments.map((e) => (
            <Panel key={e._id} flush title={<span>{e.batchName} <span className="font-normal text-ink-3">· {e.courseName}</span></span>}
              actions={<div className="flex items-center gap-2">
                {e.status === 'dropped' ? <Badge tone="neutral">Left {date(e.droppedAt)}</Badge> : e.status === 'transferred' ? <Badge tone="info">Moved to {e.transfer?.toBatchName}</Badge> : <Badge tone="positive">Active</Badge>}
                {e.status === 'dropped' && e.paidMinor > 0 && can('education.fee.refund') && <Button size="sm" icon={<Undo2 className="size-3.5" />} onClick={() => setRefunding(e)}>Refund fees</Button>}
                {e.status === 'active' && can('education.student.edit') && <Button size="sm" variant="ghost" icon={<ArrowRightLeft className="size-3.5" />} onClick={() => setMoving(e)}>Change batch</Button>}
                {e.status === 'active' && can('education.fee.approve') && outstanding({ amountMinor: e.netFeeMinor, paidMinor: e.paidMinor }) > 0 && <Button size="sm" icon={<BadgePercent className="size-3.5" />} onClick={() => setConcession(e)}>Concession</Button>}
                {e.status === 'active' && can('education.student.edit') && <Button size="sm" variant="ghost" icon={<LogOut className="size-3.5" />} onClick={() => setDropping(e)}>Leaves batch</Button>}
              </div>}>
              <Table>
                <thead><tr><Th>Instalment</Th><Th>Due</Th><Th align="right">Amount</Th><Th align="right">Paid</Th><Th align="right">Balance</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {e.instalments.map((i) => {
                    const st = instalmentState(i, now);
                    return (
                      <Tr key={i._id}>
                        <Td className="font-medium">{i.label}</Td><Td>{date(i.dueDate)}</Td>
                        <Td align="right">{money(i.amountMinor)}</Td><Td align="right">{money(i.paidMinor)}</Td><Td align="right">{money(outstanding(i))}</Td>
                        <Td><Badge tone={st.tone}>{st.label}</Badge></Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
              <div className="grid gap-4 p-4 text-[13px] md:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">Receipts</p>
                  {e.receipts.length ? (
                    <ul className="space-y-1">{e.receipts.map((r) => <li key={r.invoiceId} className="flex justify-between gap-2"><Link className="font-mono text-2xs text-brand hover:underline" to={`/app/sales/${r.invoiceId}`}>{r.number}</Link><span className="text-ink-3">{date(r.date)} · {r.allocations.map((a) => a.label).join(', ')}</span><span className="tabular">{money(r.amountMinor)}</span></li>)}</ul>
                  ) : <p className="text-ink-3">No fee collected yet.</p>}
                </div>
                <div>
                  <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">Concessions & scholarships</p>
                  {e.concessions.length ? (
                    <ul className="space-y-1">{e.concessions.map((c, k) => <li key={k} className="flex justify-between gap-2"><span><Badge tone={c.kind === 'scholarship' ? 'violet' : 'info'}>{c.kind}</Badge> <span className="text-ink-2">{c.reason}</span></span><span className="tabular">−{money(c.amountMinor)}</span></li>)}</ul>
                  ) : <p className="text-ink-3">None.</p>}
                  {e.dropReason && <p className="mt-2 text-ink-3">Left: {e.dropReason}</p>}
                  {e.transfer?.fromBatchName && <p className="mt-2 text-ink-3">Moved from {e.transfer.fromBatchName} on {date(e.transfer.at)}{e.transfer.carriedPaidMinor ? `; ${money(e.transfer.carriedPaidMinor)} paid there carried over` : ''}.</p>}
                  {e.transfer?.toBatchName && <p className="mt-2 text-ink-3">Moved to {e.transfer.toBatchName} on {date(e.transfer.at)}: {e.transfer.reason}. Fees paid here count towards the new batch.</p>}
                  {!!e.refunds?.length && (
                    <div className="mt-2">
                      <p className="mb-1 text-[12px] font-semibold text-ink-3 uppercase">Refunds</p>
                      <ul className="space-y-1">{e.refunds.map((r) => <li key={r.creditNoteId} className="flex justify-between gap-2"><Link className="font-mono text-2xs text-brand hover:underline" to={`/app/sales/${r.creditNoteId}`}>{r.number}</Link><span className="text-ink-3">{date(r.date)} · {r.method} · on {r.invoiceNumber}</span><span className="tabular">−{money(r.amountMinor)}</span></li>)}</ul>
                    </div>
                  )}
                </div>
              </div>
            </Panel>
          ))}
          <Panel title="Attendance">
            {!attendance.some((a) => a.sessions) ? <p className="text-[13px] text-ink-3">No sessions marked yet.</p> : (
              <div className="space-y-4">
                {attendance.filter((a) => a.sessions).map((a) => (
                  <div key={a.batchId}>
                    <div className="mb-1.5 flex items-center justify-between text-[13px]"><span className="font-medium">{a.batchName}</span><span className="text-ink-3">{a.present}/{a.sessions} present · <b className="text-ink">{pctText(a.rate)}</b></span></div>
                    <ol className="flex flex-wrap gap-1" aria-label={`Recent attendance in ${a.batchName}`}>
                      {[...a.recent].reverse().map((r) => (
                        <li key={r.date} title={`${date(r.date)} · ${MARK_TONE[r.status]?.label ?? r.status}${r.topic ? ` · ${r.topic}` : ''}`}
                          className={cn('flex size-6 items-center justify-center rounded-[6px] text-[10.5px] font-semibold', MARK_TONE[r.status]?.cls ?? 'bg-sunken')}>
                          {MARK_TONE[r.status]?.short ?? '?'}
                          <span className="sr-only">{date(r.date)} {MARK_TONE[r.status]?.label}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
        <div className="space-y-4">
          <Panel title="Details">
            <Meta items={[
              ['Phone', s.phone ?? '—'], ['School', s.school ?? '—'], ['Date of birth', date(s.dob)], ['Gender', s.gender ?? '—'],
              ['Guardian', s.guardian?.name ? `${s.guardian.name}${s.guardian.relation ? ` (${s.guardian.relation})` : ''}` : '—'],
              ['Guardian phone', s.guardian?.phone ? <a className="inline-flex items-center gap-1 text-brand" href={`tel:${s.guardian.phone}`}><Phone className="size-3" />{s.guardian.phone}</a> : '—'],
              ['Address', s.address ?? '—'],
            ]} />
          </Panel>
          <Panel title="Fee payer account">
            {payer ? (
              <Meta items={[
                ['Payer', <Link key="p" to={`/app/customers/${payer._id}`} className="text-brand hover:underline">{payer.name}</Link>],
                ['Phone', payer.phone ?? '—'],
                ['Account balance', money(payer.balanceMinor ?? 0)],
              ]} />
            ) : <p className="text-[13px] text-ink-3">No payer linked.</p>}
            <p className="mt-3 text-2xs text-ink-3">Fee receipts are tax invoices in the payer's name and appear on the customer account. Siblings share one payer.</p>
          </Panel>
          <Panel title="Fee invoices" flush>
            {invoices.length ? (
              <ul className="divide-y divide-line text-[13px]">
                {[...invoices].sort((a, b) => b.date.localeCompare(a.date)).map((i) => (
                  <li key={i._id} className="flex items-center justify-between px-4 py-2">
                    <span><Link to={`/app/sales/${i._id}`} className="font-mono text-2xs text-brand hover:underline">{i.number}</Link><span className="block text-2xs text-ink-3">{date(i.date)} · {i.payments.map((p) => p.method).join(' + ')}{i.taxMinor ? ` · GST ${money(i.taxMinor)}` : ''}</span></span>
                    <span className="tabular">{money(i.totalMinor)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="p-4 text-[13px] text-ink-3">No invoices yet.</p>}
          </Panel>
        </div>
      </div>
      <ConcessionDialog enrolment={concession} onClose={() => setConcession(null)} studentId={s._id} />
      <DropDialog enrolment={dropping} onClose={() => setDropping(null)} studentId={s._id} />
      {refunding && <RefundDialog enrolment={refunding} onClose={() => setRefunding(null)} studentId={s._id} />}
      {moving && <TransferDialog enrolment={moving} student={s} onClose={() => setMoving(null)} />}
      <EnrolDialog open={enrolling} onClose={() => setEnrolling(false)} student={s} exclude={enrolments.filter((e) => e.status === 'active').map((e) => e.batchId)} />
    </>
  );
}

function ConcessionDialog({ enrolment: e, onClose, studentId }: { enrolment: Enrolment | null; onClose: () => void; studentId: string }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<'concession' | 'scholarship'>('concession');
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const unpaid = e ? e.netFeeMinor - e.paidMinor : 0;
  const m = useMutation({
    mutationFn: () => tenantApi.post(`/education/enrolments/${e!._id}/concession`, { kind, amountMinor: amount, reason }),
    onSuccess: () => {
      toast.success(`${kind === 'scholarship' ? 'Scholarship' : 'Concession'} applied`);
      void qc.invalidateQueries({ queryKey: ['edu-student', studentId] });
      setAmount(null); setReason(''); onClose();
    },
    onError: (err) => toast.error(err),
  });
  return (
    <Dialog open={!!e} onClose={onClose} title="Concession or scholarship"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!amount || amount > unpaid || reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>Apply</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px] text-ink-3">Lowers the unpaid instalments of {e?.batchName}, latest first. {money(unpaid)} is still unpaid. Fees already collected are not changed.</p>
        <Field label="Type">{(p) => <Select {...p} value={kind} onChange={(x) => setKind(x.target.value as typeof kind)}><option value="concession">Concession</option><option value="scholarship">Scholarship</option></Select>}</Field>
        <Field label="Amount" error={amount && amount > unpaid ? 'More than the unpaid fee' : undefined}>{(p) => <MoneyInput {...p} value={amount} onChange={setAmount} />}</Field>
        <Field label="Reason" hint="Recorded on the student's fee ledger and the audit log">{(p) => <Input {...p} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="e.g. Merit scholarship — 92% in Class XI" />}</Field>
      </div>
    </Dialog>
  );
}

function DropDialog({ enrolment: e, onClose, studentId }: { enrolment: Enrolment | null; onClose: () => void; studentId: string }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => tenantApi.post(`/education/enrolments/${e!._id}/drop`, { reason }),
    onSuccess: () => {
      toast.success('Marked as left; the seat is free again');
      void qc.invalidateQueries({ queryKey: ['edu-student', studentId] });
      void qc.invalidateQueries({ queryKey: ['edu-batches'] });
      setReason(''); onClose();
    },
    onError: (err) => toast.error(err),
  });
  return (
    <Dialog open={!!e} onClose={onClose} title={`Leaves ${e?.batchName ?? 'batch'}`} tone="danger"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>Mark as left</Button></>}>
      <p className="mb-3 text-[13px]">Unpaid instalments ({money(e ? e.netFeeMinor - e.paidMinor : 0)}) are written off and the seat is released. Fees already collected stay as they are; refund them afterwards with “Refund fees”.</p>
      <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="e.g. Shifted to Chennai" />}</Field>
    </Dialog>
  );
}

function EnrolDialog({ open, onClose, student, exclude }: { open: boolean; onClose: () => void; student: Student; exclude: string[] }) {
  const qc = useQueryClient();
  const batches = useBatches({ status: 'upcoming,running' });
  const [batchId, setBatchId] = useState('');
  const [plan, setPlan] = useState<'course' | 'one_time'>('course');
  const m = useMutation({
    mutationFn: () => tenantApi.post('/education/enrolments', { studentId: student._id, batchId, plan: { kind: plan } }),
    onSuccess: () => {
      toast.success('Enrolled');
      void qc.invalidateQueries({ queryKey: ['edu-student', student._id] });
      void qc.invalidateQueries({ queryKey: ['edu-batches'] });
      setBatchId(''); onClose();
    },
    onError: (err) => toast.error(err),
  });
  const list = (batches.data?.items ?? []).filter((b) => b.branchId === student.branchId && !exclude.includes(b._id));
  return (
    <Dialog open={open} onClose={onClose} title={`Enrol ${student.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!batchId} loading={m.isPending} onClick={() => m.mutate()}>Enrol</Button></>}>
      <div className="space-y-3">
        <Field label="Batch">{(p) => (
          <Select {...p} value={batchId} onChange={(x) => setBatchId(x.target.value)}>
            <option value="">Choose a batch</option>
            {list.map((b) => <option key={b._id} value={b._id} disabled={b.enrolledCount >= b.capacity}>{b.name} · {timing(b)} · {b.enrolledCount >= b.capacity ? 'full' : `${b.capacity - b.enrolledCount} seats`}</option>)}
          </Select>
        )}</Field>
        <Field label="Fee plan">{(p) => <Select {...p} value={plan} onChange={(x) => setPlan(x.target.value as typeof plan)}><option value="course">Course instalments</option><option value="one_time">One-time, due today</option></Select>}</Field>
      </div>
    </Dialog>
  );
}

function RefundDialog({ enrolment: e, onClose, studentId }: { enrolment: Enrolment; onClose: () => void; studentId: string }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState<number | null>(e.paidMinor);
  const [method, setMethod] = useState<'cash' | 'bank' | 'upi'>('bank');
  const [reason, setReason] = useState('');
  const [key] = useState(() => crypto.randomUUID());
  const m = useMutation({
    mutationFn: () => tenantApi.post<Enrolment>(`/education/enrolments/${e._id}/refund`, { amountMinor: amount ?? 0, method, reason }, { 'Idempotency-Key': key }),
    onSuccess: () => { toast.success('Refund issued as a credit note'); void qc.invalidateQueries({ queryKey: ['edu-student', studentId] }); void qc.invalidateQueries({ queryKey: ['edu-dues'] }); onClose(); },
    onError: (err) => toast.error(err),
  });
  const over = (amount ?? 0) > e.paidMinor;
  return (
    <Dialog open onClose={onClose} title={`Refund fees · ${e.batchName}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!amount || over || reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>Refund</Button></>}>
      <div className="space-y-3 text-[13px]">
        <p>{money(e.paidMinor)} was collected on this enrolment. The refund is issued as a credit note against the fee receipts (latest first) and paid out; the instalments and the fee come down by the same amount.</p>
        <Field label="Amount to refund" hint={`Up to ${money(e.paidMinor)}`}>{(p) => <MoneyInput {...p} invalid={over} value={amount} onChange={setAmount} />}</Field>
        <Field label="Paid back by">{(p) => <Select {...p} value={method} onChange={(x) => setMethod(x.target.value as typeof method)}><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></Select>}</Field>
        <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="Left in the second week — as per refund policy" />}</Field>
      </div>
    </Dialog>
  );
}

interface TransferQuote { fromBatch: string; toBatch: string; newFeeMinor: number; concessionCarriedMinor: number; newNetFeeMinor: number; paidMinor: number; excessMinor: number; dueAfterMinor: number }

function TransferDialog({ enrolment: e, student, onClose }: { enrolment: Enrolment; student: Student; onClose: () => void }) {
  const qc = useQueryClient();
  const batches = useBatches({ status: 'upcoming,running' });
  const [batchId, setBatchId] = useState('');
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<'bank' | 'upi' | 'cash'>('bank');
  const list = (batches.data?.items ?? []).filter((b) => b.branchId === student.branchId && b._id !== e.batchId);
  const quote = useQuery({
    queryKey: ['edu-transfer-quote', e._id, batchId],
    queryFn: () => tenantApi.post<TransferQuote>(`/education/enrolments/${e._id}/transfer`, { toBatchId: batchId, reason: 'preview', preview: true }),
    enabled: !!batchId,
  });
  const q = quote.data;
  const m = useMutation({
    mutationFn: () => tenantApi.post(`/education/enrolments/${e._id}/transfer`, { toBatchId: batchId, reason, refundMethod: q?.excessMinor ? refundMethod : undefined }),
    onSuccess: () => { toast.success('Moved to the new batch'); void qc.invalidateQueries({ queryKey: ['edu-student', student._id] }); void qc.invalidateQueries({ queryKey: ['edu-batches'] }); onClose(); },
    onError: (err) => toast.error(err instanceof ApiError ? err : (err as Error)),
  });
  return (
    <Dialog open onClose={onClose} wide title={`Change batch · ${student.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!q || reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>Move student</Button></>}>
      <div className="space-y-3 text-[13px]">
        <Field label="Move to">{(p) => (
          <Select {...p} value={batchId} onChange={(x) => setBatchId(x.target.value)}>
            <option value="">Choose a batch</option>
            {list.map((b) => <option key={b._id} value={b._id} disabled={b.enrolledCount >= b.capacity}>{b.name} · {b.courseName} · {timing(b)}{b.enrolledCount >= b.capacity ? ' · full' : ''}</option>)}
          </Select>
        )}</Field>
        {batchId && (quote.isLoading ? <Skeleton className="h-20" /> : quote.isError ? <ErrorState error={quote.error} /> : q && (
          <div className="space-y-0.5 rounded-[12px] bg-sunken/70 p-3">
            <div className="flex justify-between"><span className="text-ink-3">Fee for {q.toBatch}</span><span className="tabular">{money(q.newFeeMinor)}</span></div>
            {!!q.concessionCarriedMinor && <div className="flex justify-between"><span className="text-ink-3">Concession carried over</span><span className="tabular">−{money(q.concessionCarriedMinor)}</span></div>}
            <div className="flex justify-between"><span className="text-ink-3">Already paid in {q.fromBatch}</span><span className="tabular">−{money(Math.min(q.paidMinor, q.newNetFeeMinor))}</span></div>
            <div className="flex justify-between font-semibold"><span>{q.excessMinor ? 'To refund' : 'Still to pay on the new plan'}</span><span className="tabular">{money(q.excessMinor || q.dueAfterMinor)}</span></div>
          </div>
        ))}
        {!!q?.excessMinor && <Field label="Refund the difference by">{(p) => <Select {...p} value={refundMethod} onChange={(x) => setRefundMethod(x.target.value as typeof refundMethod)}><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></Select>}</Field>}
        <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(x) => setReason(x.target.value)} placeholder="Prefers the evening batch" />}</Field>
        <p className="text-2xs text-ink-3">The old enrolment closes as moved; the new one starts on the new batch's fee plan with the fees already paid applied to its earliest instalments.</p>
      </div>
    </Dialog>
  );
}
