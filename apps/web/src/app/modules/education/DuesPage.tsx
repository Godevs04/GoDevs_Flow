import { useQuery } from '@tanstack/react-query';
import { AlarmClock, IndianRupee, Phone, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, BarChart, Checkbox, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, ShareBar, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr } from '../../../ui';
import { localDay, pctText, useBatches } from './shared';

type Tab = 'dues' | 'collections' | 'batches';

export function DuesPage() {
  const can = useCan();
  const [tab, setTab] = useState<Tab>('dues');
  const items: { value: Tab; label: string }[] = [{ value: 'dues', label: 'Dues & ageing' }, ...(can('education.report.view') ? [{ value: 'collections' as const, label: 'Collections' }, { value: 'batches' as const, label: 'Batch strength & attendance' }] : [])];
  return (
    <>
      <PageHeader title="Dues & reports" description="What is owed and since when, what was collected, and how full and regular each batch is." actions={<Tabs value={tab} onChange={setTab} items={items} />} />
      {tab === 'dues' && <Dues />}
      {tab === 'collections' && <Collections />}
      {tab === 'batches' && <BatchStrength />}
    </>
  );
}

interface DuesData {
  buckets: { key: string; label: string }[]; totals: Record<string, number>;
  rows: { enrolmentId: string; studentId: string; studentName: string; admissionNo: string; batchName: string; courseName: string; phone?: string; guardianName?: string; buckets: Record<string, number>; overdueMinor: number; balanceMinor: number; oldestDueDate?: string; daysOverdue: number | null }[];
}

function Dues() {
  const navigate = useNavigate();
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const batches = useBatches({ branchId: branchId ?? undefined, status: 'upcoming,running' });
  const [batchId, setBatchId] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(true);
  const q = useQuery({ queryKey: ['edu-dues', branchId, batchId, overdueOnly], queryFn: () => tenantApi.get<DuesData>('/education/dues', { branchId: branchId ?? undefined, batchId: batchId || undefined, overdueOnly: overdueOnly ? 'true' : undefined }) });
  const d = q.data;
  const overdue = d ? d.totals.d0_30! + d.totals.d31_60! + d.totals.d61_90! + d.totals.d90p! : 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {(d?.buckets ?? [{ key: 'notDue', label: 'Not yet due' }, { key: 'd0_30', label: '0–30 days' }, { key: 'd31_60', label: '31–60 days' }, { key: 'd61_90', label: '61–90 days' }, { key: 'd90p', label: 'Over 90 days' }]).map((b) => (
          <StatTile key={b.key} label={b.key === 'notDue' ? 'Not yet due' : `Overdue ${b.label.toLowerCase()}`} value={d ? money(d.totals[b.key]) : '—'} tone={b.key === 'notDue' ? 'neutral' : b.key === 'd0_30' ? 'warning' : 'danger'}
            sub={b.key === 'notDue' ? 'instalments due later' : undefined} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label="Batch" className="w-60" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
          <option value="">All batches</option>
          {batches.data?.items.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Checkbox label="Overdue only" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
        {d && <span className="ml-auto text-[13px] text-ink-3">{d.rows.length} students · {money(overdue)} overdue</span>}
      </div>
      <Panel flush>
        {q.isLoading ? <TableSkeleton rows={8} cols={7} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d?.rows.length ? (
          <EmptyState icon={<AlarmClock className="size-6" />} title={overdueOnly ? 'Nothing overdue' : 'No dues'} body="Every instalment due so far has been collected." />
        ) : (
          <Table>
            <thead><tr><Th>Student</Th><Th>Contact</Th><Th>Oldest due</Th><Th align="right">0–30</Th><Th align="right">31–60</Th><Th align="right">61–90</Th><Th align="right">90+</Th><Th align="right">Not due</Th><Th align="right">Balance</Th>{can('education.fee.create') && <Th />}</tr></thead>
            <tbody>
              {d.rows.map((r) => (
                <Tr key={r.enrolmentId} onClick={() => navigate(`/app/students/${r.studentId}`)}>
                  <Td className="whitespace-nowrap"><span className="font-medium">{r.studentName}</span><span className="block text-2xs text-ink-3">{r.batchName} · <span className="font-mono">{r.admissionNo}</span></span></Td>
                  <Td className="text-[13px]">{r.guardianName ?? '—'}{r.phone && <a href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-2xs text-brand"><Phone className="size-3" />{r.phone}</a>}</Td>
                  <Td className="text-[13px] whitespace-nowrap">{r.oldestDueDate ? <>{date(r.oldestDueDate)} <Badge tone={(r.daysOverdue ?? 0) > 30 ? 'danger' : 'warning'}>{r.daysOverdue}d</Badge></> : <span className="text-ink-3">—</span>}</Td>
                  {(['d0_30', 'd31_60', 'd61_90', 'd90p', 'notDue'] as const).map((k) => <Td key={k} align="right" className={cn(!r.buckets[k] && 'text-ink-3')}>{r.buckets[k] ? money(r.buckets[k]) : '—'}</Td>)}
                  <Td align="right" className="font-semibold">{money(r.balanceMinor)}</Td>
                  {can('education.fee.create') && <Td align="right"><Link to={`/app/fee-counter?student=${r.studentId}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand hover:underline"><IndianRupee className="size-3" />Collect</Link></Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}

function monthStart() { const d = new Date(); return localDay(new Date(d.getFullYear(), d.getMonth(), 1)); }

function Collections() {
  const branchId = useTenant((s) => s.branchId);
  const [from, setFrom] = useState(() => localDay(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(localDay());
  const q = useQuery({
    queryKey: ['edu-collections', branchId, from, to],
    queryFn: () => tenantApi.get<{ count: number; totalMinor: number; taxMinor: number; byDay: { day: string; amountMinor: number }[]; byCourse: { name: string; amountMinor: number }[]; byMethod: { method: string; amountMinor: number }[]; items: { id: string; number: string; date: string; payer?: string; studentName?: string; admissionNo?: string; batchName?: string; totalMinor: number; methods: string[] }[] }>('/education/reports/collections', { branchId: branchId ?? undefined, from, to }),
  });
  const d = q.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40" />}</Field>
        <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from} max={localDay()} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40" />}</Field>
        <button className="h-9 text-[13px] text-brand hover:underline" onClick={() => (setFrom(monthStart()), setTo(localDay()))}>This month</button>
      </div>
      {q.isLoading ? <TableSkeleton rows={6} cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : d && (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <StatTile label="Collected" value={money(d.totalMinor)} sub={`${d.count} receipts`} tone="accent" />
            <StatTile label="GST in collections" value={money(d.taxMinor)} sub="output tax on taxable courses" tone="neutral" />
            <StatTile label="Average receipt" value={money(d.count ? Math.round(d.totalMinor / d.count) : 0)} tone="brand" />
          </div>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_380px]">
            <Panel title="Collections by day">{d.byDay.length ? <BarChart label="Fee collections by day" data={d.byDay.map((x) => ({ key: x.day, label: date(x.day), value: x.amountMinor }))} /> : <p className="text-[13px] text-ink-3">No collections in this period.</p>}</Panel>
            <div className="space-y-4">
              <Panel title="By course">
                {!d.byCourse.length ? <p className="text-[13px] text-ink-3">Nothing yet.</p> : (
                  <ul className="space-y-2 text-[13px]">
                    {d.byCourse.map((c) => (
                      <li key={c.name}>
                        <div className="flex justify-between gap-3"><span className="text-ink-2">{c.name}</span><span className="font-medium tabular">{money(c.amountMinor)}</span></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-brand" style={{ width: `${(c.amountMinor / Math.max(1, d.totalMinor)) * 100}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel title="By payment method"><ShareBar parts={d.byMethod.map((c) => ({ label: c.method, value: c.amountMinor }))} /></Panel>
            </div>
          </div>
          <Panel flush title="Receipts">
            {!d.items.length ? <EmptyState title="No receipts in this period" /> : (
              <Table>
                <thead><tr><Th>Receipt</Th><Th>Date</Th><Th>Student</Th><Th>Batch</Th><Th>Payer</Th><Th>Method</Th><Th align="right">Amount</Th></tr></thead>
                <tbody>
                  {d.items.map((i) => (
                    <Tr key={i.id}>
                      <Td><Link to={`/app/sales/${i.id}`} className="font-mono text-2xs text-brand hover:underline">{i.number}</Link></Td>
                      <Td className="text-[13px]">{date(i.date)}</Td>
                      <Td className="text-[13px]">{i.studentName ?? '—'}<span className="block font-mono text-2xs text-ink-3">{i.admissionNo}</span></Td>
                      <Td className="text-[13px]">{i.batchName ?? '—'}</Td>
                      <Td className="text-[13px]">{i.payer ?? '—'}</Td>
                      <Td className="text-[13px] capitalize">{i.methods.join(' + ')}</Td>
                      <Td align="right">{money(i.totalMinor)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

function BatchStrength() {
  const branchId = useTenant((s) => s.branchId);
  const [from, setFrom] = useState(() => localDay(new Date(Date.now() - 29 * 86_400_000)));
  const [to, setTo] = useState(localDay());
  const q = useQuery({
    queryKey: ['edu-batch-report', branchId, from, to],
    queryFn: () => tenantApi.get<{ items: { id: string; name: string; courseName: string; facultyNames: string[]; timing: string; capacity: number; enrolled: number; sessions: number; attendanceRate: number | null; absentMarks: number; feeNetMinor: number; feePaidMinor: number }[] }>('/education/reports/batches', { branchId: branchId ?? undefined, from, to }),
  });
  const items = q.data?.items ?? [];
  const cap = items.reduce((a, b) => a + b.capacity, 0);
  const enrolled = items.reduce((a, b) => a + b.enrolled, 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Attendance from">{(p) => <Input {...p} type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40" />}</Field>
        <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from} max={localDay()} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40" />}</Field>
        {items.length > 0 && <span className="ml-auto text-[13px] text-ink-3"><Users className="mr-1 inline size-3.5" />{enrolled} of {cap} seats filled ({Math.round((enrolled / Math.max(cap, 1)) * 100)}%)</span>}
      </div>
      <Panel flush>
        {q.isLoading ? <TableSkeleton rows={6} cols={7} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !items.length ? <EmptyState title="No running batches" /> : (
          <Table>
            <thead><tr><Th>Batch</Th><Th>Faculty</Th><Th align="right">Strength</Th><Th>Fill</Th><Th align="right">Sessions</Th><Th align="right">Attendance</Th><Th align="right">Absences</Th><Th align="right">Fee collected</Th></tr></thead>
            <tbody>
              {items.map((b) => {
                const fill = Math.round((b.enrolled / b.capacity) * 100);
                return (
                  <Tr key={b.id}>
                    <Td className="min-w-[230px]"><span className="font-medium">{b.name}</span><span className="block text-2xs text-ink-3">{b.courseName}{b.timing ? ` · ${b.timing}` : ''}</span></Td>
                    <Td className="text-[13px]">{b.facultyNames.join(', ') || '—'}</Td>
                    <Td align="right">{b.enrolled}/{b.capacity}</Td>
                    <Td><div className="flex items-center gap-2"><div className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken"><div className={cn('h-full rounded-full', fill >= 100 ? 'bg-danger' : fill >= 85 ? 'bg-warning' : 'bg-brand')} style={{ width: `${Math.min(fill, 100)}%` }} /></div><span className="text-2xs text-ink-3 tabular">{fill}%</span></div></Td>
                    <Td align="right">{b.sessions}</Td>
                    <Td align="right" className={cn('font-semibold', b.attendanceRate != null && b.attendanceRate < 7500 && 'text-danger')}>{pctText(b.attendanceRate)}</Td>
                    <Td align="right">{b.absentMarks}</Td>
                    <Td align="right">{money(b.feePaidMinor)}<span className="block text-2xs text-ink-3">of {money(b.feeNetMinor)}</span></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
