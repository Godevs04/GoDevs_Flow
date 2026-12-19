import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calculator, CheckCircle2, DoorOpen, Plus, Printer, Settings2, Trash2, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { amountInWords } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { days, newKey, todayISO } from './shared';

type XStatus = 'notice' | 'computed' | 'approved' | 'paid' | 'cancelled';
interface Line { code: string; name: string; amountMinor: number }
interface Exit {
  _id: string; number: string; employeeId: string; type: 'resignation' | 'termination' | 'retirement'; reason?: string; noticeDate: string; lastWorkingDay: string;
  noticePeriodDays: number; noticeServedDays: number; shortfallDays: number; waiveNoticeRecovery?: boolean; noticePayInLieu?: boolean; status: XStatus;
  employee: { code: string; name: string; designation?: string; department?: string; joinDate: string; pan?: string; uan?: string; bankAccount?: string; employmentType?: string };
  salaryPeriods?: { period: string; from: string; to: string; daysInMonth: number; paidDaysMilli: number; grossMinor: number }[];
  earnings: Line[]; deductions: Line[]; employer: Line[]; reimbursements: Line[]; adjustments?: { name: string; kind: 'earning' | 'deduction'; amountMinor: number }[];
  leaveEncashment?: { daysMilli: number; amountMinor: number }; gratuity?: { eligible: boolean; serviceYears: number; countedYears: number; amountMinor: number; capped: boolean; reason?: string };
  service?: { years: number; months: number; days: number }; grossMinor?: number; totalDeductionsMinor?: number; netMinor?: number;
  computedAt?: string; computedBy?: string; approvedBy?: string; approvedAt?: string; paidAt?: string; paidVia?: string; paymentReference?: string; cancelReason?: string; createdAt: string;
}
type Basis = 'basic' | 'gross';
interface Policy {
  leaveEncashment: { enabled: boolean; leaveTypes: string[]; maxDaysMilli: number | null; basis: Basis; dayDivisor: number };
  noticePay: { defaultNoticeDays: number; basis: Basis; dayDivisor: number; recoverShortfall: boolean; payInLieuOnTermination: boolean };
  gratuity: { enabled: boolean; eligibilityYears: number; fixedTermEligibilityYears: number | null; daysPerYear: number; dayDivisor: number; basis: Basis; roundUpAfterMonths: number; capMinor: number | null };
}

const TONE = { notice: 'warning', computed: 'info', approved: 'violet', paid: 'positive', cancelled: 'neutral' } as const;
const STATUS_LABEL: Record<XStatus, string> = { notice: 'Serving notice', computed: 'Settlement computed', approved: 'Approved', paid: 'Settled', cancelled: 'Withdrawn' };
const TYPE_LABEL = { resignation: 'Resignation', termination: 'Termination', retirement: 'Retirement' };

export function ExitsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'open' | 'paid' | 'cancelled' | 'policy'>('open');
  const [recording, setRecording] = useState(Boolean(params.get('employee')));
  const list = useQuery({ queryKey: ['exits', tab], enabled: tab !== 'policy', queryFn: () => tenantApi.get<{ items: Exit[] }>('/exits', { status: tab === 'open' ? 'notice,computed,approved' : tab }), placeholderData: (p) => p });
  return (
    <>
      <PageHeader title="Exits & final settlement" description="Record a resignation or termination, compute the full and final settlement from attendance, leave, advances and claims, approve it and pay it."
        actions={can('hrm.exit.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setRecording(true)}>Record exit</Button>} />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} items={[
          { value: 'open', label: 'In progress' }, { value: 'paid', label: 'Settled' }, { value: 'cancelled', label: 'Withdrawn' },
          { value: 'policy', label: 'Settlement rules' },
        ]} />
      </div>
      {tab === 'policy' ? <PolicyEditor /> : (
        <Panel flush>
          {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
            <EmptyState icon={<DoorOpen className="size-6" />} title={tab === 'open' ? 'No one is leaving' : 'Nothing here'} body={tab === 'open' ? 'When someone resigns or is let go, record it here to work out what they are owed.' : undefined}
              action={tab === 'open' && can('hrm.exit.create') && <Button icon={<Plus className="size-4" />} onClick={() => setRecording(true)}>Record exit</Button>} />
          ) : (
            <Table>
              <thead><tr><Th>Settlement</Th><Th>Employee</Th><Th>Type</Th><Th>Last working day</Th><Th>Status</Th><Th align="right">Net payable</Th></tr></thead>
              <tbody>
                {list.data.items.map((x) => (
                  <Tr key={x._id} onClick={() => navigate(`/app/exits/${x._id}`)}>
                    <Td className="font-medium"><Link to={`/app/exits/${x._id}`} onClick={(e) => e.stopPropagation()} className="hover:text-brand">{x.number}</Link></Td>
                    <Td>{x.employee.name}<span className="block text-2xs text-ink-3">{x.employee.code}{x.employee.designation ? ` · ${x.employee.designation}` : ''}</span></Td>
                    <Td>{TYPE_LABEL[x.type]}</Td>
                    <Td className="whitespace-nowrap">{date(x.lastWorkingDay)}{x.shortfallDays > 0 && <span className="block text-2xs text-warning">{x.shortfallDays} day(s) notice short</span>}</Td>
                    <Td><Badge tone={TONE[x.status]}>{STATUS_LABEL[x.status]}</Badge></Td>
                    <Td align="right" className="font-medium tabular">{x.netMinor != null ? money(x.netMinor) : '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
      )}
      <RecordExitDrawer open={recording} defaultEmployee={params.get('employee') ?? ''} onClose={() => setRecording(false)} onDone={(id) => navigate(`/app/exits/${id}`)} />
    </>
  );
}

function RecordExitDrawer({ open, defaultEmployee, onClose, onDone }: { open: boolean; defaultEmployee: string; onClose: () => void; onDone: (id: string) => void }) {
  const qc = useQueryClient();
  const blank = { employeeId: defaultEmployee, type: 'resignation' as Exit['type'], noticeDate: todayISO(), lastWorkingDay: '', noticePeriodDays: '', reason: '' };
  const [d, setD] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const emps = useQuery({ queryKey: ['employees', 'pick-active'], enabled: open, queryFn: () => tenantApi.get<{ items: { _id: string; name: string; code: string; noticePeriodDays?: number }[] }>('/employees', { status: 'active,on_notice', limit: 500 }) });
  const policy = useQuery({ queryKey: ['exit-policy'], enabled: open, queryFn: () => tenantApi.get<{ policy: Policy }>('/exits/policy') });
  const emp = emps.data?.items.find((e) => e._id === d.employeeId);
  const defaultNotice = emp?.noticePeriodDays ?? policy.data?.policy.noticePay.defaultNoticeDays;
  const save = useMutation({
    mutationFn: () => tenantApi.post<Exit>('/exits', { ...d, noticePeriodDays: d.noticePeriodDays ? Number(d.noticePeriodDays) : undefined }),
    onSuccess: (x) => { toast.success(`${x.employee.name}: exit recorded`); void qc.invalidateQueries({ queryKey: ['exits'] }); void qc.invalidateQueries({ queryKey: ['employees'] }); setD(blank); setErrors({}); onDone(x._id); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} title="Record an exit" subtitle="The employee is marked on notice until the settlement is paid." width={480}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d.employeeId || !d.lastWorkingDay || d.reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Record exit</Button></>}>
      <div className="space-y-3.5">
        <Field label="Employee" error={errors.employeeId}>{(f) => (
          <Select {...f} data-autofocus value={d.employeeId} onChange={(e) => setD({ ...d, employeeId: e.target.value })}>
            <option value="">Choose…</option>{(emps.data?.items ?? []).map((e) => <option key={e._id} value={e._id}>{e.name} · {e.code}</option>)}
          </Select>
        )}</Field>
        <Field label="Type">{(f) => <Select {...f} value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as Exit['type'] })}>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={d.type === 'termination' ? 'Notice given on' : 'Resignation date'} error={errors.noticeDate}>{(f) => <Input {...f} type="date" value={d.noticeDate} onChange={(e) => setD({ ...d, noticeDate: e.target.value })} />}</Field>
          <Field label="Last working day" error={errors.lastWorkingDay}>{(f) => <Input {...f} type="date" min={d.noticeDate} value={d.lastWorkingDay} onChange={(e) => setD({ ...d, lastWorkingDay: e.target.value })} />}</Field>
        </div>
        <Field label="Notice period (days)" optional hint={defaultNotice != null ? `Leave blank for ${defaultNotice} days (${emp?.noticePeriodDays != null ? 'from the employee record' : 'settlement rules'})` : undefined} error={errors.noticePeriodDays}>{(f) => (
          <Input {...f} inputMode="numeric" value={d.noticePeriodDays} onChange={(e) => setD({ ...d, noticePeriodDays: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        )}</Field>
        <Field label="Reason" error={errors.reason}>{(f) => <Input {...f} value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} placeholder="e.g. Moving to Chennai" />}</Field>
      </div>
    </Drawer>
  );
}

export function ExitDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['exit', id], queryFn: () => tenantApi.get<{ exit: Exit; company: Company }>(`/exits/${id}`) });
  const [dialog, setDialog] = useState<'approve' | 'pay' | 'cancel' | null>(null);
  const done = () => { void qc.invalidateQueries({ queryKey: ['exit', id] }); void qc.invalidateQueries({ queryKey: ['exits'] }); void qc.invalidateQueries({ queryKey: ['employees'] }); setDialog(null); };
  if (q.isLoading) return <Panel><TableSkeleton rows={8} /></Panel>;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const { exit: x, company } = q.data!;
  const computed = x.status !== 'notice' && x.status !== 'cancelled' && x.netMinor != null;
  return (
    <>
      <style>{`@media print { @page { size: A4; margin: 14mm; } aside, header.app-header, nav, .no-print { display: none !important; } main { overflow: visible !important; } .fnf { box-shadow: none !important; border: 1px solid #999 !important; background: #fff !important; } }`}</style>
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link to="/app/exits" className="inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Exits</Link>
        <div className="flex flex-wrap gap-2">
          {x.status === 'computed' && can('hrm.exit.approve') && <Button variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={() => setDialog('approve')}>Approve</Button>}
          {x.status === 'approved' && can('hrm.exit.approve') && <Button variant="primary" icon={<Wallet className="size-4" />} onClick={() => setDialog('pay')}>Pay settlement</Button>}
          {(x.status === 'notice' || x.status === 'computed') && can('hrm.exit.create') && <Button variant="ghost" icon={<X className="size-4" />} onClick={() => setDialog('cancel')}>Withdraw exit</Button>}
          {computed && <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>Print statement</Button>}
        </div>
      </div>
      {(x.status === 'notice' || x.status === 'computed') && can('hrm.exit.create') && <ComputePanel exit={x} onDone={done} />}
      {!computed ? (
        <Panel className="mt-4">
          <Meta items={[['Employee', `${x.employee.name} (${x.employee.code})`], ['Type', TYPE_LABEL[x.type]], ['Reason', x.reason ?? '—'], ['Notice given', date(x.noticeDate)], ['Last working day', date(x.lastWorkingDay)], ['Notice', `${x.noticePeriodDays} days required, ${x.noticeServedDays} served`], ['Status', STATUS_LABEL[x.status]], ...(x.cancelReason ? [['Withdrawn because', x.cancelReason] as [string, string]] : [])]} />
        </Panel>
      ) : <Statement exit={x} company={company} />}
      {dialog === 'approve' && <ConfirmDialog title={`Approve ${x.number}?`} body={`Books the settlement of ${money(x.netMinor ?? 0)} in the accounts, closes ${x.employee.name}'s advances and settles their open claims. The figures are checked again before approval.`} verb="Approve" path={`/exits/${x._id}/approve`} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'pay' && <PayDialog exit={x} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'cancel' && <CancelDialog exit={x} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
}

function ComputePanel({ exit: x, onDone }: { exit: Exit; onDone: () => void }) {
  const [waive, setWaive] = useState(x.waiveNoticeRecovery ?? false);
  const [inLieu, setInLieu] = useState(x.noticePayInLieu ?? false);
  const [adj, setAdj] = useState<{ name: string; kind: 'earning' | 'deduction'; amountMinor: number | null }[]>(x.adjustments ?? []);
  const m = useMutation({
    mutationFn: () => tenantApi.post<Exit>(`/exits/${x._id}/compute`, { waiveNoticeRecovery: waive, noticePayInLieu: inLieu, adjustments: adj.filter((a) => a.name.trim() && a.amountMinor).map((a) => ({ ...a, amountMinor: a.amountMinor ?? 0 })) }),
    onSuccess: (r) => { toast.success(`Net payable ${money(r.netMinor ?? 0)}`); onDone(); },
    onError: toast.error,
  });
  return (
    <Panel title={<span className="flex items-center gap-2"><Calculator className="size-4 text-ink-3" />Compute the settlement</span>} className="no-print">
      <p className="mb-3 text-[13px] text-ink-2">{x.employee.name} leaves on {date(x.lastWorkingDay)}. {x.shortfallDays > 0 ? `${x.shortfallDays} day(s) of the ${x.noticePeriodDays}-day notice were not served.` : 'The full notice period was served.'}</p>
      <div className="space-y-2">
        {x.type === 'resignation' && x.shortfallDays > 0 && <Checkbox checked={waive} onChange={(e) => setWaive(e.target.checked)} label="Waive notice-shortfall recovery" description="Otherwise pay for the unserved days is recovered." />}
        {x.type === 'termination' && x.shortfallDays > 0 && <Checkbox checked={inLieu} onChange={(e) => setInLieu(e.target.checked)} label="Pay notice pay in lieu" description="Pays salary for the unserved notice days." />}
      </div>
      <fieldset className="mt-3 space-y-2">
        <legend className="text-[13px] font-medium text-ink-2">Other earnings or recoveries</legend>
        {adj.map((a, i) => (
          <div key={i} className="grid grid-cols-[1fr_130px_140px_32px] items-center gap-2">
            <Input aria-label={`Adjustment ${i + 1} description`} value={a.name} onChange={(e) => setAdj((l) => l.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} placeholder="e.g. Uniform recovery" />
            <Select aria-label={`Adjustment ${i + 1} kind`} value={a.kind} onChange={(e) => setAdj((l) => l.map((y, j) => (j === i ? { ...y, kind: e.target.value as 'earning' | 'deduction' } : y)))}><option value="earning">Pay</option><option value="deduction">Recover</option></Select>
            <MoneyInput aria-label={`Adjustment ${i + 1} amount`} value={a.amountMinor} onChange={(v) => setAdj((l) => l.map((y, j) => (j === i ? { ...y, amountMinor: v } : y)))} />
            <button type="button" aria-label={`Remove adjustment ${i + 1}`} onClick={() => setAdj((l) => l.filter((_, j) => j !== i))} className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-4" /></button>
          </div>
        ))}
        <Button size="sm" icon={<Plus className="size-3.5" />} disabled={adj.length >= 10} onClick={() => setAdj((l) => [...l, { name: '', kind: 'deduction', amountMinor: null }])}>Add line</Button>
      </fieldset>
      <div className="mt-4 flex justify-end"><Button variant="primary" icon={<Calculator className="size-4" />} loading={m.isPending} onClick={() => m.mutate()}>{x.status === 'computed' ? 'Compute again' : 'Compute settlement'}</Button></div>
    </Panel>
  );
}

type CompanyAddress = { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string };
type Company = { name?: string; tradeName?: string; address?: string | CompanyAddress; branchName?: string };
/** The organisation's address arrives as a structured object; print it on one line. */
const addressText = (a?: string | CompanyAddress) => (typeof a === 'string' ? a : [a?.line1, a?.line2, a?.city, a?.state, a?.postalCode].filter(Boolean).join(', '));

function Statement({ exit: x, company }: { exit: Exit; company: Company }) {
  const earn = x.earnings, ded = x.deductions;
  const rows = Math.max(earn.length, ded.length);
  const svc = x.service;
  return (
    <article className="fnf mx-auto mt-4 max-w-[820px] rounded-[16px] border border-line bg-solid p-8 shadow-[var(--shadow-glass)] print:mt-0 print:p-0">
      <header className="flex items-start justify-between border-b-2 border-ink/80 pb-4">
        <div>
          <h1 className="text-[20px] font-bold">{company.name}</h1>
          {addressText(company.address) && <p className="text-[12px] text-ink-3">{addressText(company.address)}</p>}
          <p className="mt-1 text-[13px] text-ink-2">Full and final settlement statement · {x.number}</p>
        </div>
        <Badge tone={TONE[x.status]} className="no-print">{STATUS_LABEL[x.status]}</Badge>
      </header>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-1.5 border-b border-line py-4 text-[13px]">
        {[['Employee', `${x.employee.name} (${x.employee.code})`], ['Designation', x.employee.designation ?? '—'], ['Date of joining', date(x.employee.joinDate)], ['Last working day', date(x.lastWorkingDay)],
          ['Separation', `${TYPE_LABEL[x.type]}${x.reason ? ` — ${x.reason}` : ''}`], ['Length of service', svc ? `${svc.years} y ${svc.months} m ${svc.days} d` : '—'],
          ['Notice', `${x.noticePeriodDays} days required, ${x.noticeServedDays} served`], ['PAN / UAN', `${x.employee.pan ?? '—'} / ${x.employee.uan ?? '—'}`], ['Bank account', x.employee.bankAccount ?? '—'],
          ...(x.leaveEncashment?.daysMilli ? [['Leave encashed', `${days(x.leaveEncashment.daysMilli)} days`]] : []),
        ].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-ink-3">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
      </dl>
      <table className="mt-4 w-full border border-line text-[13px]">
        <thead className="bg-sunken/60 text-left"><tr><th className="px-3 py-2">Payable</th><th className="px-3 py-2 text-right">Amount</th><th className="border-l border-line px-3 py-2">Recovered</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
        <tbody>
          {Array.from({ length: rows }).map((_, i) => (
            <tr key={i} className="border-t border-line/60">
              <td className="px-3 py-1.5">{earn[i]?.name}</td><td className="px-3 py-1.5 text-right tabular">{earn[i] ? money(earn[i]!.amountMinor) : ''}</td>
              <td className="border-l border-line px-3 py-1.5">{ded[i]?.name}</td><td className="px-3 py-1.5 text-right tabular">{ded[i] ? money(ded[i]!.amountMinor) : ''}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-ink/40 font-semibold">
            <td className="px-3 py-2">Total payable</td><td className="px-3 py-2 text-right tabular">{money(x.grossMinor ?? 0)}</td>
            <td className="border-l border-line px-3 py-2">Total recovered</td><td className="px-3 py-2 text-right tabular">{money(x.totalDeductionsMinor ?? 0)}</td>
          </tr>
        </tbody>
      </table>
      {!!x.reimbursements.length && (
        <p className="mt-3 text-[13px]"><span className="font-medium">Expense claims settled: </span>{x.reimbursements.map((r) => `${r.name} ${money(r.amountMinor)}`).join(' · ')}</p>
      )}
      {x.gratuity && !x.gratuity.eligible && x.gratuity.reason && <p className="mt-2 text-[12px] text-ink-3">Gratuity: {x.gratuity.reason}</p>}
      <div className="mt-4 flex items-center justify-between rounded-[12px] bg-brand-soft/60 px-4 py-3 print:border print:border-ink/40 print:bg-transparent">
        <div><p className="text-[12px] font-semibold tracking-[0.06em] text-ink-3 uppercase">Net settlement</p><p className="text-[13px] text-ink-2">{amountInWords(x.netMinor ?? 0)}</p></div>
        <p className="text-[24px] font-bold tabular">{money(x.netMinor ?? 0)}</p>
      </div>
      {!!x.employer.length && <p className="mt-3 text-[12px] text-ink-3">Employer contributions (not deducted): {x.employer.map((e) => `${e.name} ${money(e.amountMinor)}`).join(' · ')}</p>}
      <p className="mt-3 text-[12px] text-ink-3">
        Computed {x.computedBy ? `by ${x.computedBy} ` : ''}on {date(x.computedAt)}{x.approvedBy ? ` · approved by ${x.approvedBy} on ${date(x.approvedAt)}` : ''}{x.paidAt ? ` · paid by ${x.paidVia}${x.paymentReference ? ` (${x.paymentReference})` : ''} on ${date(x.paidAt)}` : ''}.
      </p>
      <div className="mt-14 grid grid-cols-2 gap-10 text-center text-[12px] text-ink-3">
        <div className="border-t border-ink/40 pt-1">For {company.tradeName ?? company.name}</div>
        <div className="border-t border-ink/40 pt-1">Received in full and final settlement — {x.employee.name}</div>
      </div>
    </article>
  );
}

function ConfirmDialog({ title, body, verb, path, onClose, onDone }: { title: string; body: string; verb: string; path: string; onClose: () => void; onDone: () => void }) {
  const m = useMutation({ mutationFn: () => tenantApi.post<Exit>(path), onSuccess: () => { toast.success('Done'); onDone(); }, onError: toast.error });
  return (
    <Dialog open onClose={onClose} title={title} footer={<><Button onClick={onClose}>Back</Button><Button variant="primary" data-autofocus loading={m.isPending} onClick={() => m.mutate()}>{verb}</Button></>}>
      <p>{body}</p>
    </Dialog>
  );
}

function PayDialog({ exit: x, onClose, onDone }: { exit: Exit; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<'bank' | 'cash' | 'upi'>('bank');
  const [reference, setReference] = useState('');
  const [key] = useState(newKey);
  const m = useMutation({
    mutationFn: () => tenantApi.post<Exit>(`/exits/${x._id}/pay`, { method, reference: reference || undefined }, { 'idempotency-key': key }),
    onSuccess: () => { toast.success(`${x.employee.name} settled and marked as exited`); onDone(); },
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Pay ${money(x.netMinor ?? 0)} to ${x.employee.name}`}
      footer={<><Button onClick={onClose}>Back</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Record payment</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px] text-ink-2">After payment {x.employee.name} is marked as exited and is left out of every later payroll run.</p>
        <Field label="Paid by">{(f) => <Select {...f} data-autofocus value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></Select>}</Field>
        <Field label="Reference" optional>{(f) => <Input {...f} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." />}</Field>
      </div>
    </Dialog>
  );
}

function CancelDialog({ exit: x, onClose, onDone }: { exit: Exit; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => tenantApi.post<Exit>(`/exits/${x._id}/cancel`, { reason }), onSuccess: () => { toast.success(`${x.employee.name} is active again`); onDone(); }, onError: toast.error });
  return (
    <Dialog open onClose={onClose} title={`Withdraw ${x.employee.name}'s exit?`} tone="danger"
      footer={<><Button onClick={onClose}>Back</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>Withdraw</Button></>}>
      <p className="mb-3">The employee goes back to active and the settlement is discarded.</p>
      <Field label="Reason">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Resignation withdrawn" />}</Field>
    </Dialog>
  );
}

function PolicyEditor() {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['exit-policy'], queryFn: () => tenantApi.get<{ policy: Policy; version: number; saved: boolean }>('/exits/policy') });
  const [draft, setDraft] = useState<Policy | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const p = draft ?? q.data?.policy ?? null;
  const editable = can('payroll.structure.manage');
  const save = useMutation({
    mutationFn: () => tenantApi.put<{ version: number }>('/exits/policy', p),
    onSuccess: (r) => { toast.success(`Settlement rules saved (version ${r.version})`); setDraft(null); setErrors({}); void qc.invalidateQueries({ queryKey: ['exit-policy'] }); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  if (q.isLoading) return <Panel><TableSkeleton rows={6} cols={2} /></Panel>;
  if (q.isError || !p) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const up = <S extends keyof Policy>(sec: S, patch: Partial<Policy[S]>) => setDraft({ ...p, [sec]: { ...p[sec], ...patch } });
  const num = (v: string) => Number(v.replace(/\D/g, '').slice(0, 4) || 0);
  const basisSel = (sec: keyof Policy, label: string) => (
    <Field label={label}>{(f) => <Select {...f} disabled={!editable} value={p[sec].basis} onChange={(e) => up(sec, { basis: e.target.value as Basis })}><option value="basic">Basic (+DA)</option><option value="gross">Gross salary</option></Select>}</Field>
  );
  return (
    <div className="space-y-4">
      <Panel>
        <p className="flex items-start gap-2 text-[13px] text-ink-2"><Settings2 className="mt-0.5 size-4 shrink-0 text-ink-3" />
          These rules drive every settlement. The starting values follow common Indian practice (Payment of Gratuity Act: 15 days per year on a 26-day month after 5 years, ₹20 lakh cap; earned leave encashed on basic). Check them against your appointment letters, standing orders and current law before relying on them.
          {!q.data?.saved && ' Not saved yet: these are the defaults.'}</p>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Leave encashment">
          <div className="space-y-3">
            <Checkbox disabled={!editable} checked={p.leaveEncashment.enabled} onChange={(e) => up('leaveEncashment', { enabled: e.target.checked })} label="Encash leave balance at exit" />
            <fieldset className="space-y-1"><legend className="text-[13px] font-medium text-ink-2">Leave types encashed</legend>
              {['earned', 'casual', 'sick', 'comp_off'].map((t) => <Checkbox key={t} disabled={!editable} checked={p.leaveEncashment.leaveTypes.includes(t)} label={t.replace('_', '-')} onChange={(e) => up('leaveEncashment', { leaveTypes: e.target.checked ? [...p.leaveEncashment.leaveTypes, t] : p.leaveEncashment.leaveTypes.filter((x) => x !== t) })} />)}
            </fieldset>
            <Field label="Most days encashed" optional hint="Blank = no limit">{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={p.leaveEncashment.maxDaysMilli == null ? '' : String(p.leaveEncashment.maxDaysMilli / 1000)} onChange={(e) => up('leaveEncashment', { maxDaysMilli: e.target.value ? num(e.target.value) * 1000 : null })} />}</Field>
            {basisSel('leaveEncashment', 'Per-day pay from')}
            <Field label="Days in a month for the per-day rate" error={errors['leaveEncashment.dayDivisor']}>{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.leaveEncashment.dayDivisor)} onChange={(e) => up('leaveEncashment', { dayDivisor: num(e.target.value) })} />}</Field>
          </div>
        </Panel>
        <Panel title="Notice pay">
          <div className="space-y-3">
            <Field label="Default notice period (days)" hint="Used when the employee record has none">{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.noticePay.defaultNoticeDays)} onChange={(e) => up('noticePay', { defaultNoticeDays: num(e.target.value) })} />}</Field>
            {basisSel('noticePay', 'Per-day pay from')}
            <Field label="Days in a month for the per-day rate">{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.noticePay.dayDivisor)} onChange={(e) => up('noticePay', { dayDivisor: num(e.target.value) })} />}</Field>
            <Checkbox disabled={!editable} checked={p.noticePay.recoverShortfall} onChange={(e) => up('noticePay', { recoverShortfall: e.target.checked })} label="Recover unserved notice on resignation" />
            <Checkbox disabled={!editable} checked={p.noticePay.payInLieuOnTermination} onChange={(e) => up('noticePay', { payInLieuOnTermination: e.target.checked })} label="Pay notice in lieu on termination" />
          </div>
        </Panel>
        <Panel title="Gratuity">
          <div className="space-y-3">
            <Checkbox disabled={!editable} checked={p.gratuity.enabled} onChange={(e) => up('gratuity', { enabled: e.target.checked })} label="Pay gratuity" />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Eligible after (years)">{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.gratuity.eligibilityYears)} onChange={(e) => up('gratuity', { eligibilityYears: num(e.target.value) })} />}</Field>
              <Field label="Fixed-term (years)" optional>{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={p.gratuity.fixedTermEligibilityYears == null ? '' : String(p.gratuity.fixedTermEligibilityYears)} onChange={(e) => up('gratuity', { fixedTermEligibilityYears: e.target.value ? num(e.target.value) : null })} />}</Field>
              <Field label="Days' pay per year" error={errors['gratuity.daysPerYear']}>{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.gratuity.daysPerYear)} onChange={(e) => up('gratuity', { daysPerYear: num(e.target.value) })} />}</Field>
              <Field label="Month divisor">{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.gratuity.dayDivisor)} onChange={(e) => up('gratuity', { dayDivisor: num(e.target.value) })} />}</Field>
              <Field label="Round up after (months)">{(f) => <Input {...f} disabled={!editable} inputMode="numeric" value={String(p.gratuity.roundUpAfterMonths)} onChange={(e) => up('gratuity', { roundUpAfterMonths: num(e.target.value) })} />}</Field>
              {basisSel('gratuity', 'Last pay from')}
            </div>
            <Field label="Cap" optional hint="Blank = no cap">{(f) => <MoneyInput id={f.id} disabled={!editable} value={p.gratuity.capMinor} onChange={(v) => up('gratuity', { capMinor: v })} />}</Field>
          </div>
        </Panel>
      </div>
      {editable && <div className="flex justify-end gap-2">{draft && <Button onClick={() => setDraft(null)}>Discard changes</Button>}<Button variant="primary" disabled={!draft} loading={save.isPending} onClick={() => save.mutate()}>Save rules</Button></div>}
    </div>
  );
}
