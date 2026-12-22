import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, BadgeIndianRupee, Banknote, CheckCircle2, FileText, HandCoins, Play, Plus, Printer, Settings2, Trash2, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { amountInWords } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, RateInput, Select, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, toast,
} from '../../../ui';
import { days, monthLabel, shiftMonth, thisMonth, type Employee } from './shared';

interface Run { id: string; period: string; status: 'draft' | 'approved' | 'paid' | 'cancelled'; employeeCount?: number; grossMinor?: number; deductionsMinor?: number; netMinor?: number; employerMinor?: number; settingsVersion?: number; approvedBy?: string; approvedAt?: string; paidAt?: string; paidVia?: string }
type Line = { code: string; name: string; amountMinor: number };
interface Payslip { id: string; runId: string; period: string; employeeId: string; employee: { code: string; name: string; designation?: string; department?: string; pan?: string; uan?: string; bankAccount?: string }; daysInMonth: number; paidDaysMilli: number; lopDaysMilli: number; earnings: Line[]; deductions: Line[]; employer: Line[]; reimbursements?: Line[]; reimbursementMinor?: number; grossMinor: number; totalDeductionsMinor: number; netMinor: number }
interface Component { code: string; name: string; kind: 'earning' | 'deduction'; calc: 'fixed' | 'percent_of_basic' | 'percent_of_ctc' | 'balance'; amountMinor?: number; rate?: number; pfWage?: boolean; prorate?: boolean }
interface Statutory { pf: { enabled: boolean; employeeRate: number; employerRate: number; wageCeilingMinor: number | null; capAtCeiling: boolean }; esi: { enabled: boolean; employeeRate: number; employerRate: number; grossThresholdMinor: number }; pt: { enabled: boolean; slabs: { upToMinor: number | null; amountMinor: number }[] } }
interface Settings { components: Component[]; statutory: Statutory; daysBasis: 'calendar' | '30' | '26'; version: number; saved: boolean }
interface Advance { id: string; employeeId: string; employeeName: string; date: string; amountMinor: number; monthlyRecoveryMinor: number; recoveredMinor: number; method: string; status: 'open' | 'closed'; note?: string }

const RUN_TONE = { draft: 'warning', approved: 'info', paid: 'positive', cancelled: 'neutral' } as const;

export function PayrollPage() {
  const can = useCan();
  const [tab, setTab] = useState<'runs' | 'advances' | 'rules'>('runs');
  return (
    <>
      <PageHeader title="Payroll" description="Monthly salary from CTC, attendance and your statutory rules — approved runs post to the ledger automatically." />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} items={[
          { value: 'runs', label: 'Pay runs' },
          { value: 'advances', label: 'Salary advances' },
          ...(can('payroll.structure.view') ? [{ value: 'rules' as const, label: 'Salary rules' }] : []),
        ]} />
      </div>
      {tab === 'runs' && <Runs />}
      {tab === 'advances' && <Advances />}
      {tab === 'rules' && <Rules />}
    </>
  );
}

// ---------------------------------------------------------------- runs

function Runs() {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [period, setPeriod] = useState(shiftMonth(thisMonth(), -1));
  const q = useQuery({ queryKey: ['payroll-runs'], queryFn: () => tenantApi.get<{ items: Run[]; settings: Settings }>('/payroll/runs') });
  const create = useMutation({
    mutationFn: () => tenantApi.post<Run>('/payroll/runs', { period }),
    onSuccess: (r) => { toast.success(`Draft payroll for ${monthLabel(r.period)} ready to review`); void qc.invalidateQueries({ queryKey: ['payroll-runs'] }); void navigate(`/app/payroll/runs/${r.id}`); },
    onError: toast.error,
  });
  const runs = (q.data?.items ?? []).filter((r) => r.status !== 'cancelled');
  const last = runs.find((r) => r.status === 'paid' || r.status === 'approved');
  return (
    <div className="space-y-4">
      {can('payroll.run.create') && (
        <div className="glass relative overflow-hidden rounded-panel p-5">
          <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-[#8b5cf6]/15 blur-3xl" aria-hidden />
          <div className="relative flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">Prepare a pay run</p>
              <p className="text-[13px] text-ink-3">Paid days come from attendance (absences and unpaid leave reduce pay), joins and exits are prorated, open advances are recovered. Rules version {q.data?.settings.version || 'default'}{q.data && !q.data.settings.saved && ' — review the salary rules before your first run'}.</p>
            </div>
            <label className="flex flex-col gap-1 text-[13px] font-medium text-ink-2">Month
              <input type="month" aria-label="Pay month" max={thisMonth()} value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="h-9 rounded-control border border-line-strong bg-solid/90 px-2.5 tabular focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
            </label>
            <Button variant="primary" size="lg" icon={<Play className="size-4" />} loading={create.isPending} onClick={() => create.mutate()}>Run payroll for {monthLabel(period)}</Button>
          </div>
        </div>
      )}
      {last && (
        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile label={`Net pay · ${monthLabel(last.period)}`} value={money(last.netMinor)} tone="brand" icon={<BadgeIndianRupee className="size-4" />} sub={`${last.employeeCount} employees`} />
          <StatTile label="Gross earnings" value={money(last.grossMinor)} tone="accent" sub={`${money(last.deductionsMinor)} deducted`} />
          <StatTile label="Employer contributions" value={money(last.employerMinor)} tone="warning" sub="PF and ESI on top of gross" />
        </div>
      )}
      <Panel flush title="Pay runs">
        {q.isLoading ? <TableSkeleton cols={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !runs.length ? (
          <EmptyState icon={<Wallet className="size-6" />} title="No payroll yet" body="Set monthly CTC on employee profiles, then run payroll for last month." action={<Link to="/app/employees"><Button>Open employees</Button></Link>} />
        ) : (
          <Table>
            <thead><tr><Th>Month</Th><Th>Status</Th><Th align="right">Employees</Th><Th align="right">Gross</Th><Th align="right">Deductions</Th><Th align="right">Net pay</Th></tr></thead>
            <tbody>{runs.map((r) => (
              <Tr key={r.id} onClick={() => navigate(`/app/payroll/runs/${r.id}`)}>
                <Td className="font-medium">{monthLabel(r.period)}</Td>
                <Td><Badge tone={RUN_TONE[r.status]}>{r.status}</Badge>{r.paidAt && <span className="ml-1.5 text-2xs text-ink-3">{date(r.paidAt)} via {r.paidVia}</span>}</Td>
                <Td align="right">{r.employeeCount}</Td>
                <Td align="right">{money(r.grossMinor)}</Td>
                <Td align="right" className="text-ink-2">{money(r.deductionsMinor)}</Td>
                <Td align="right" className="font-semibold">{money(r.netMinor)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}

const find = (lines: Line[], code: string) => lines.find((l) => l.code === code)?.amountMinor ?? 0;

export function PayrollRunPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<'approve' | 'pay' | 'discard' | null>(null);
  const [method, setMethod] = useState<'bank' | 'cash' | 'upi'>('bank');
  const q = useQuery({ queryKey: ['payroll-run', id], queryFn: () => tenantApi.get<{ run: Run; payslips: Payslip[] }>(`/payroll/runs/${id}`) });
  const act = useMutation({
    mutationFn: (a: 'approve' | 'pay' | 'discard') => a === 'discard' ? tenantApi.del(`/payroll/runs/${id}`) : tenantApi.post<Run>(`/payroll/runs/${id}/${a}`, a === 'pay' ? { method } : {}),
    onSuccess: (_r, a) => {
      toast.success(a === 'approve' ? 'Payroll approved and booked to accounts' : a === 'pay' ? 'Salaries marked paid' : 'Draft discarded');
      ['payroll-runs', 'payroll-run', 'payroll-advances', 'accounts', 'journals', 'financials'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setConfirm(null);
      if (a === 'discard') void navigate('/app/payroll');
    },
    onError: (e) => { toast.error(e); setConfirm(null); },
  });
  if (q.isLoading) return <Panel><TableSkeleton rows={6} cols={7} /></Panel>;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const { run, payslips } = q.data!;
  const steps = ['draft', 'approved', 'paid'] as const;
  const at = steps.indexOf(run.status as (typeof steps)[number]);
  const sum = (f: (p: Payslip) => number) => payslips.reduce((a, p) => a + f(p), 0);
  const hasRmb = payslips.some((p) => (p.reimbursementMinor ?? 0) > 0);
  return (
    <>
      <Link to="/app/payroll" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Payroll</Link>
      <PageHeader title={`Payroll · ${monthLabel(run.period)}`} description={`${run.employeeCount} employees · ${run.settingsVersion ? `statutory rules v${run.settingsVersion}` : 'default statutory rules'}${run.approvedBy ? ` · approved by ${run.approvedBy} ${dateTime(run.approvedAt)}` : ''}`}
        actions={<>
          {run.status === 'draft' && can('payroll.run.create') && <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirm('discard')}>Discard draft</Button>}
          {run.status === 'draft' && can('payroll.run.approve') && <Button variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={() => setConfirm('approve')}>Approve</Button>}
          {run.status === 'approved' && can('payroll.run.approve') && <Button variant="primary" icon={<Banknote className="size-4" />} onClick={() => setConfirm('pay')}>Mark salaries paid</Button>}
        </>} />
      <ol className="mb-4 flex items-center gap-2 text-[12.5px]">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span className={cn('flex h-7 items-center gap-1.5 rounded-full px-3 font-semibold capitalize', i <= at ? 'brand-gradient text-white shadow-sm' : 'bg-sunken text-ink-3')}>{i < at && <CheckCircle2 className="size-3.5" />}{s === 'draft' ? 'Review' : s}</span>
            {i < steps.length - 1 && <span className={cn('h-0.5 w-10 rounded-full', i < at ? 'bg-brand' : 'bg-line-strong')} />}
          </li>
        ))}
      </ol>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <StatTile label="Gross" value={money(run.grossMinor)} tone="accent" />
        <StatTile label="Deductions" value={money(run.deductionsMinor)} tone="danger" />
        <StatTile label="Net pay" value={money(run.netMinor)} tone="brand" icon={<BadgeIndianRupee className="size-4" />} sub={hasRmb ? `includes ${money(sum((p) => p.reimbursementMinor ?? 0))} reimbursed (not taxed)` : undefined} />
        <StatTile label="Employer PF + ESI" value={money(run.employerMinor)} tone="warning" />
      </div>
      <Panel flush>
        <Table>
          <thead><tr><Th>Employee</Th><Th align="right">Paid days</Th><Th align="right">Gross</Th><Th align="right">PF</Th><Th align="right">ESI</Th><Th align="right">PT</Th><Th align="right">TDS</Th><Th align="right">Advance</Th>{hasRmb && <Th align="right">Reimbursed</Th>}<Th align="right">Net pay</Th><Th className="w-10" /></tr></thead>
          <tbody>
            {payslips.map((p, i) => (
              <motion.tr key={p.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.015 }} className="transition-colors hover:bg-brand-soft/30">
                <Td><span className="font-medium">{p.employee.name}</span><span className="block text-2xs text-ink-3">{p.employee.code}{p.employee.designation ? ` · ${p.employee.designation}` : ''}</span></Td>
                <Td align="right">{days(p.paidDaysMilli)}<span className="text-ink-3">/{p.daysInMonth}</span>{p.lopDaysMilli > 0 && <span className="block text-2xs text-danger">{days(p.lopDaysMilli)} LOP</span>}</Td>
                <Td align="right">{money(p.grossMinor)}</Td>
                {['PF', 'ESI', 'PT', 'TDS', 'ADV'].map((c) => <Td key={c} align="right" className="text-ink-2">{find(p.deductions, c) ? money(find(p.deductions, c)) : <span className="text-ink-3">—</span>}</Td>)}
                {hasRmb && <Td align="right" className="text-success">{p.reimbursementMinor ? `+${money(p.reimbursementMinor)}` : <span className="text-ink-3">—</span>}</Td>}
                <Td align="right" className="font-semibold">{money(p.netMinor)}</Td>
                <Td>{can('payroll.payslip.view') && <Link to={`/app/payroll/payslips/${p.id}`} aria-label={`Payslip for ${p.employee.name}`} className="inline-flex rounded p-1 text-ink-3 hover:bg-brand-soft hover:text-brand"><FileText className="size-4" /></Link>}</Td>
              </motion.tr>
            ))}
            <tr className="bg-brand-soft/40 font-semibold">
              <td className="h-11 border-t border-ink/20 px-4" colSpan={2}>Total</td>
              <td className="border-t border-ink/20 px-4 text-right tabular">{money(sum((p) => p.grossMinor))}</td>
              {['PF', 'ESI', 'PT', 'TDS', 'ADV'].map((c) => <td key={c} className="border-t border-ink/20 px-4 text-right tabular">{money(sum((p) => find(p.deductions, c)))}</td>)}
              {hasRmb && <td className="border-t border-ink/20 px-4 text-right tabular">+{money(sum((p) => p.reimbursementMinor ?? 0))}</td>}
              <td className="border-t border-ink/20 px-4 text-right tabular">{money(sum((p) => p.netMinor))}</td>
              <td className="border-t border-ink/20" />
            </tr>
          </tbody>
        </Table>
      </Panel>
      <Dialog open={confirm !== null} onClose={() => setConfirm(null)} tone={confirm === 'discard' ? 'danger' : undefined}
        title={confirm === 'approve' ? `Approve ${monthLabel(run.period)} payroll?` : confirm === 'pay' ? 'Mark salaries as paid?' : 'Discard this draft?'}
        footer={<><Button onClick={() => setConfirm(null)}>Back</Button><Button variant={confirm === 'discard' ? 'danger' : 'primary'} loading={act.isPending} onClick={() => confirm && act.mutate(confirm)}>{confirm === 'approve' ? 'Approve & book' : confirm === 'pay' ? 'Mark paid' : 'Discard'}</Button></>}>
        {confirm === 'approve' && <p>Salary expense, PF, ESI, PT and TDS liabilities and net salaries payable of {money(run.netMinor)} are posted to the ledger. Advances are recovered. Approved payroll can no longer be edited.</p>}
        {confirm === 'pay' && (
          <div className="space-y-3">
            <p>Records the {money(run.netMinor)} salary payout against salaries payable.</p>
            <Field label="Paid from">{(f) => (
              <Select {...f} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                <option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option>
              </Select>
            )}</Field>
          </div>
        )}
        {confirm === 'discard' && <p>The payslips in this draft are deleted. You can run payroll for this month again.</p>}
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- payslip (printable A4)

export function PayslipPage() {
  const { id } = useParams();
  const can = useCan();
  const org = useTenant((s) => s.session?.organization.name);
  const q = useQuery({ queryKey: ['payslip', id], queryFn: () => tenantApi.get<{ payslip: Payslip; run: { status: string; period: string } }>(`/payroll/payslips/${id}`) });
  if (q.isLoading) return <Panel><TableSkeleton rows={6} /></Panel>;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const { payslip: p, run } = q.data!;
  const rows = Math.max(p.earnings.length, p.deductions.length);
  return (
    <>
      <style>{`@media print { @page { size: A4; margin: 14mm; } aside, header, nav { display: none !important; } main { overflow: visible !important; } .payslip { box-shadow: none !important; border: 1px solid #999 !important; background: #fff !important; } }`}</style>
      <div className="no-print mb-3 flex items-center justify-between">
        <Link to={`/app/payroll/runs/${p.runId}`} className="inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> {monthLabel(p.period)} payroll</Link>
        {can('payroll.payslip.print') && <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / save PDF</Button>}
      </div>
      <article className="payslip mx-auto max-w-[800px] rounded-[16px] border border-line bg-solid p-8 shadow-[var(--shadow-glass)] print:p-0">
        <header className="flex items-start justify-between border-b-2 border-ink/80 pb-4">
          <div>
            <h1 className="text-[20px] font-bold">{org}</h1>
            <p className="text-[13px] text-ink-2">Payslip for {monthLabel(p.period)}</p>
          </div>
          {run?.status !== 'paid' && <Badge tone={run?.status === 'approved' ? 'info' : 'warning'} className="no-print">{run?.status === 'draft' ? 'Draft — not approved' : run?.status}</Badge>}
        </header>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-1.5 border-b border-line py-4 text-[13px]">
          {[['Employee', `${p.employee.name} (${p.employee.code})`], ['Designation', p.employee.designation ?? '—'], ['Department', p.employee.department ?? '—'], ['PAN', p.employee.pan ?? '—'], ['UAN', p.employee.uan ?? '—'], ['Bank account', p.employee.bankAccount ?? '—'],
            ['Days in month', String(p.daysInMonth)], ['Paid days', days(p.paidDaysMilli)], ['Loss of pay days', days(p.lopDaysMilli)]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><dt className="text-ink-3">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
        <table className="mt-4 w-full border border-line text-[13px]">
          <thead className="bg-sunken/60 text-left"><tr><th className="px-3 py-2">Earnings</th><th className="px-3 py-2 text-right">Amount</th><th className="border-l border-line px-3 py-2">Deductions</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
          <tbody>
            {Array.from({ length: rows }).map((_, i) => (
              <tr key={i} className="border-t border-line/60">
                <td className="px-3 py-1.5">{p.earnings[i]?.name}</td><td className="px-3 py-1.5 text-right tabular">{p.earnings[i] ? money(p.earnings[i]!.amountMinor) : ''}</td>
                <td className="border-l border-line px-3 py-1.5">{p.deductions[i]?.name}</td><td className="px-3 py-1.5 text-right tabular">{p.deductions[i] ? money(p.deductions[i]!.amountMinor) : ''}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-ink/40 font-semibold">
              <td className="px-3 py-2">Gross earnings</td><td className="px-3 py-2 text-right tabular">{money(p.grossMinor)}</td>
              <td className="border-l border-line px-3 py-2">Total deductions</td><td className="px-3 py-2 text-right tabular">{money(p.totalDeductionsMinor)}</td>
            </tr>
          </tbody>
        </table>
        {!!p.reimbursements?.length && (
          <table className="mt-3 w-full border border-line text-[13px]">
            <thead className="bg-sunken/60 text-left"><tr><th className="px-3 py-2">Expense reimbursements (not taxable, not part of gross)</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
            <tbody>
              {p.reimbursements.map((r, i) => <tr key={i} className="border-t border-line/60"><td className="px-3 py-1.5">{r.name}</td><td className="px-3 py-1.5 text-right tabular">{money(r.amountMinor)}</td></tr>)}
              <tr className="border-t-2 border-ink/40 font-semibold"><td className="px-3 py-2">Total reimbursements</td><td className="px-3 py-2 text-right tabular">{money(p.reimbursementMinor ?? 0)}</td></tr>
            </tbody>
          </table>
        )}
        <div className="mt-4 flex items-center justify-between rounded-[12px] bg-brand-soft/60 px-4 py-3 print:bg-transparent print:border print:border-ink/40">
          <div><p className="text-[12px] font-semibold tracking-[0.06em] text-ink-3 uppercase">Net pay</p><p className="text-[13px] text-ink-2">{amountInWords(p.netMinor)}</p></div>
          <p className="text-[24px] font-bold tabular">{money(p.netMinor)}</p>
        </div>
        {!!p.employer.length && (
          <p className="mt-3 text-[12px] text-ink-3">Employer contributions (not deducted): {p.employer.map((e) => `${e.name} ${money(e.amountMinor)}`).join(' · ')}</p>
        )}
        <p className="mt-8 text-center text-2xs text-ink-3">This is a computer-generated payslip and does not need a signature.</p>
      </article>
    </>
  );
}

// ---------------------------------------------------------------- advances

function Advances() {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['payroll-advances'], queryFn: () => tenantApi.get<{ items: Advance[] }>('/payroll/advances') });
  return (
    <Panel flush title="Salary advances" actions={can('payroll.run.create') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setOpen(true)}>Give advance</Button>}>
      {q.isLoading ? <TableSkeleton cols={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
        <EmptyState icon={<HandCoins className="size-6" />} title="No advances given" body="Advances are recovered automatically from each month's pay run." />
      ) : (
        <Table>
          <thead><tr><Th>Employee</Th><Th>Given</Th><Th align="right">Amount</Th><Th align="right">Per month</Th><Th>Recovered</Th><Th>Status</Th></tr></thead>
          <tbody>{q.data.items.map((a) => {
            const pctDone = a.amountMinor ? Math.min(100, Math.round((a.recoveredMinor / a.amountMinor) * 100)) : 0;
            return (
              <Tr key={a.id}>
                <Td className="font-medium">{a.employeeName}{a.note && <span className="block text-2xs font-normal text-ink-3">{a.note}</span>}</Td>
                <Td className="text-ink-2">{date(a.date)} · {a.method}</Td>
                <Td align="right">{money(a.amountMinor)}</Td>
                <Td align="right" className="text-ink-2">{money(a.monthlyRecoveryMinor)}</Td>
                <Td className="min-w-40">
                  <div className="h-1.5 overflow-hidden rounded-full bg-sunken"><motion.div className="money-gradient h-full" initial={{ width: 0 }} animate={{ width: `${pctDone}%` }} transition={{ duration: 0.6 }} /></div>
                  <span className="text-2xs text-ink-3 tabular">{money(a.recoveredMinor)} of {money(a.amountMinor)}</span>
                </Td>
                <Td><Badge tone={a.status === 'open' ? 'warning' : 'positive'}>{a.status === 'open' ? 'Recovering' : 'Closed'}</Badge></Td>
              </Tr>
            );
          })}</tbody>
        </Table>
      )}
      <AdvanceDrawer open={open} onClose={() => setOpen(false)} />
    </Panel>
  );
}

function AdvanceDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const emps = useQuery({ queryKey: ['employees', 'picker-all'], queryFn: () => tenantApi.get<{ items: Employee[] }>('/employees', { limit: 500 }), enabled: open });
  const blank = { employeeId: '', amountMinor: null as number | null, monthlyRecoveryMinor: null as number | null, method: 'cash', note: '' };
  const [d, setD] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => tenantApi.post<Advance>('/payroll/advances', { ...d, amountMinor: d.amountMinor ?? 0, monthlyRecoveryMinor: d.monthlyRecoveryMinor ?? 0, note: d.note || undefined }),
    onSuccess: (a) => { toast.success(`Advance of ${money(a.amountMinor)} recorded for ${a.employeeName}`); ['payroll-advances', 'accounts', 'journals'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); setD(blank); setErrors({}); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const months = d.amountMinor && d.monthlyRecoveryMinor ? Math.ceil(d.amountMinor / d.monthlyRecoveryMinor) : null;
  return (
    <Drawer open={open} onClose={onClose} width={460} title="Give salary advance" subtitle="Paid out now, recovered from upcoming pay runs."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d.employeeId} loading={m.isPending} onClick={() => m.mutate()}>Record advance</Button></>}>
      <div className="space-y-3.5">
        <Field label="Employee" error={errors.employeeId}>{(f) => (
          <Select {...f} data-autofocus value={d.employeeId} onChange={(e) => setD({ ...d, employeeId: e.target.value })}>
            <option value="">{emps.isLoading ? 'Loading…' : 'Choose…'}</option>{emps.data?.items.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.code}</option>)}
          </Select>
        )}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" error={errors.amountMinor}>{(f) => <MoneyInput {...f} value={d.amountMinor} onChange={(v) => setD({ ...d, amountMinor: v })} />}</Field>
          <Field label="Recover per month" error={errors.monthlyRecoveryMinor} hint={months ? `About ${months} month${months === 1 ? '' : 's'}` : undefined}>{(f) => <MoneyInput {...f} value={d.monthlyRecoveryMinor} onChange={(v) => setD({ ...d, monthlyRecoveryMinor: v })} />}</Field>
        </div>
        <Field label="Paid by">{(f) => (
          <Select {...f} value={d.method} onChange={(e) => setD({ ...d, method: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="upi">UPI</option></Select>
        )}</Field>
        <Field label="Note" optional>{(f) => <Input {...f} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />}</Field>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------- rules

const CALC_LABEL: Record<Component['calc'], string> = { fixed: 'Fixed amount', percent_of_basic: '% of basic', percent_of_ctc: '% of CTC', balance: 'Balance of CTC' };

function Rules() {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('payroll.structure.manage');
  const q = useQuery({ queryKey: ['payroll-settings'], queryFn: () => tenantApi.get<Settings>('/payroll/settings') });
  const [draft, setDraft] = useState<Settings | null>(null);
  const s = draft ?? q.data ?? null;
  const save = useMutation({
    mutationFn: () => tenantApi.put<Settings>('/payroll/settings', { components: s!.components, statutory: s!.statutory, daysBasis: s!.daysBasis }),
    onSuccess: (r) => { toast.success(`Salary rules saved as version ${r.version}`); setDraft(null); void qc.invalidateQueries({ queryKey: ['payroll-settings'] }); void qc.invalidateQueries({ queryKey: ['payroll-runs'] }); },
    onError: toast.error,
  });
  if (q.isLoading) return <Panel><TableSkeleton rows={6} /></Panel>;
  if (q.isError || !s) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const upd = (p: Partial<Settings>) => setDraft({ ...s, ...p });
  const setComp = (i: number, p: Partial<Component>) => upd({ components: s.components.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const st = s.statutory;
  const setSt = (p: Partial<Statutory>) => upd({ statutory: { ...st, ...p } });
  const dis = !editable;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-panel border border-warning/25 bg-warning-soft/50 px-4 py-3 text-[13px] text-warning">
        <Settings2 className="size-4 shrink-0" />
        <span className="flex-1">Statutory rates, ceilings and professional-tax slabs are your configuration, pre-filled with commonly used values. Verify them for your state and the current year before running payroll.</span>
        <Badge tone="neutral">{s.saved ? `Version ${s.version}` : 'Defaults — not saved yet'}</Badge>
      </div>
      <Panel flush title="Salary components" actions={editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => upd({ components: [...s.components, { code: '', name: '', kind: 'earning', calc: 'fixed', amountMinor: 0, prorate: true }] })}>Add component</Button>}>
        <Table>
          <thead><tr><Th>Code</Th><Th>Name</Th><Th>Type</Th><Th>Calculation</Th><Th align="right">Value</Th><Th>PF wage</Th><Th>Prorate</Th><Th className="w-8" /></tr></thead>
          <tbody>{s.components.map((c, i) => (
            <Tr key={i}>
              <Td><Input aria-label="Code" disabled={dis || c.code === 'BASIC'} className="h-8 w-24 font-mono uppercase" value={c.code} onChange={(e) => setComp(i, { code: e.target.value.toUpperCase() })} /></Td>
              <Td><Input aria-label="Name" disabled={dis} className="h-8" value={c.name} onChange={(e) => setComp(i, { name: e.target.value })} /></Td>
              <Td><Select aria-label="Type" disabled={dis} className="h-8 w-28" value={c.kind} onChange={(e) => setComp(i, { kind: e.target.value as Component['kind'] })}><option value="earning">Earning</option><option value="deduction">Deduction</option></Select></Td>
              <Td><Select aria-label="Calculation" disabled={dis} className="h-8 w-36" value={c.calc} onChange={(e) => setComp(i, { calc: e.target.value as Component['calc'] })}>{Object.entries(CALC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Td>
              <Td align="right" className="w-36">
                {c.calc === 'fixed' ? <MoneyInput aria-label="Amount" disabled={dis} value={c.amountMinor ?? 0} onChange={(v) => setComp(i, { amountMinor: v ?? 0 })} />
                  : c.calc === 'balance' ? <span className="text-ink-3">remainder</span>
                  : dis ? <span>{((c.rate ?? 0) / 100).toFixed(2)}%</span> : <RateInput value={c.rate ?? 0} onChange={(v) => setComp(i, { rate: v })} />}
              </Td>
              <Td><Checkbox label="" aria-label="Counts for PF" disabled={dis} checked={c.pfWage ?? false} onChange={(e) => setComp(i, { pfWage: e.target.checked })} /></Td>
              <Td><Checkbox label="" aria-label="Reduce for loss of pay" disabled={dis} checked={c.prorate ?? true} onChange={(e) => setComp(i, { prorate: e.target.checked })} /></Td>
              <Td>{editable && c.code !== 'BASIC' && <button aria-label="Remove component" onClick={() => upd({ components: s.components.filter((_, j) => j !== i) })} className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-4" /></button>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title={<Checkbox disabled={dis} checked={st.pf.enabled} onChange={(e) => setSt({ pf: { ...st.pf, enabled: e.target.checked } })} label="Provident fund" />}>
          <div className={cn('grid grid-cols-2 gap-3', !st.pf.enabled && 'opacity-50')}>
            <Field label="Employee %">{(f) => dis ? <p id={f.id}>{st.pf.employeeRate / 100}%</p> : <RateInput id={f.id} value={st.pf.employeeRate} onChange={(v) => setSt({ pf: { ...st.pf, employeeRate: v } })} />}</Field>
            <Field label="Employer %">{(f) => dis ? <p id={f.id}>{st.pf.employerRate / 100}%</p> : <RateInput id={f.id} value={st.pf.employerRate} onChange={(v) => setSt({ pf: { ...st.pf, employerRate: v } })} />}</Field>
            <Field label="Wage ceiling" className="col-span-2">{(f) => <MoneyInput {...f} disabled={dis} value={st.pf.wageCeilingMinor} onChange={(v) => setSt({ pf: { ...st.pf, wageCeilingMinor: v } })} />}</Field>
            <Checkbox className="col-span-2" disabled={dis} checked={st.pf.capAtCeiling} onChange={(e) => setSt({ pf: { ...st.pf, capAtCeiling: e.target.checked } })} label="Cap PF wage at the ceiling" />
          </div>
        </Panel>
        <Panel title={<Checkbox disabled={dis} checked={st.esi.enabled} onChange={(e) => setSt({ esi: { ...st.esi, enabled: e.target.checked } })} label="ESI" />}>
          <div className={cn('grid grid-cols-2 gap-3', !st.esi.enabled && 'opacity-50')}>
            <Field label="Employee %">{(f) => dis ? <p id={f.id}>{st.esi.employeeRate / 100}%</p> : <RateInput id={f.id} value={st.esi.employeeRate} onChange={(v) => setSt({ esi: { ...st.esi, employeeRate: v } })} />}</Field>
            <Field label="Employer %">{(f) => dis ? <p id={f.id}>{st.esi.employerRate / 100}%</p> : <RateInput id={f.id} value={st.esi.employerRate} onChange={(v) => setSt({ esi: { ...st.esi, employerRate: v } })} />}</Field>
            <Field label="Applies when gross up to" className="col-span-2">{(f) => <MoneyInput {...f} disabled={dis} value={st.esi.grossThresholdMinor} onChange={(v) => setSt({ esi: { ...st.esi, grossThresholdMinor: v ?? 0 } })} />}</Field>
          </div>
        </Panel>
        <Panel title={<Checkbox disabled={dis} checked={st.pt.enabled} onChange={(e) => setSt({ pt: { ...st.pt, enabled: e.target.checked } })} label="Professional tax (monthly)" />}>
          <div className={cn('space-y-2', !st.pt.enabled && 'opacity-50')}>
            {st.pt.slabs.map((sl, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_1fr_auto] items-center gap-2">
                <MoneyInput aria-label="Gross up to" disabled={dis} placeholder="and above" value={sl.upToMinor} onChange={(v) => setSt({ pt: { ...st.pt, slabs: st.pt.slabs.map((x, j) => (j === i ? { ...x, upToMinor: v } : x)) } })} />
                <MoneyInput aria-label="Tax" disabled={dis} value={sl.amountMinor} onChange={(v) => setSt({ pt: { ...st.pt, slabs: st.pt.slabs.map((x, j) => (j === i ? { ...x, amountMinor: v ?? 0 } : x)) } })} />
                {editable ? <button aria-label="Remove slab" onClick={() => setSt({ pt: { ...st.pt, slabs: st.pt.slabs.filter((_, j) => j !== i) } })} className="rounded p-1 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button> : <span />}
              </div>
            ))}
            <p className="text-2xs text-ink-3">Gross up to (blank = no limit) → monthly tax. First matching slab applies.</p>
            {editable && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setSt({ pt: { ...st.pt, slabs: [...st.pt.slabs, { upToMinor: null, amountMinor: 0 }] } })}>Add slab</Button>}
          </div>
        </Panel>
      </div>
      <Panel>
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Paid-days basis" className="w-60">{(f) => (
            <Select {...f} disabled={dis} value={s.daysBasis} onChange={(e) => upd({ daysBasis: e.target.value as Settings['daysBasis'] })}>
              <option value="calendar">Calendar days in month</option><option value="30">Fixed 30 days</option><option value="26">Fixed 26 days</option>
            </Select>
          )}</Field>
          {editable && (
            <div className="ml-auto flex gap-2">
              {draft && <Button onClick={() => setDraft(null)}>Discard changes</Button>}
              <Button variant="primary" disabled={!draft && s.saved} loading={save.isPending} onClick={() => save.mutate()}>{s.saved ? 'Save as new version' : 'Save rules'}</Button>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
