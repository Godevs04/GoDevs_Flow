import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Hammer, Minus, Plus, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, Select, Table, TableSkeleton, Td, Th, Tr, toast, type PartyLite } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { ProjectSelect, ReasonDialog, daysAgo, isoDay } from '../projects/shared';

interface Sheet { _id: string; number: string; projectId: string; project?: { code: string; name: string }; date: string; lines: { trade: string; headcount: number; wageMinor: number; amountMinor: number }[]; totalMinor?: number; method: string; supplierName?: string; note?: string; status?: 'posted' | 'reversed'; reversal?: { reason: string; at: string } }
const trade = (t: string) => t.replace('_', ' ');
/** Typical daily wages used only to pre-fill a new line; always editable. */
const DEFAULT_WAGE: Record<string, number> = { mason: 90_000, helper: 60_000, carpenter: 95_000, bar_bender: 90_000, electrician: 95_000, plumber: 95_000, painter: 80_000, welder: 95_000, operator: 100_000, other: 70_000 };

export function LabourPage() {
  const can = useCan();
  const [projectId, setProjectId] = useState('');
  const [range, setRange] = useState(30);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<Sheet | null>(null);
  const list = useQuery({ queryKey: ['construction', 'labour', projectId, range], queryFn: () => tenantApi.get<{ items: Sheet[]; byTrade: { trade: string; manDays: number; amountMinor?: number }[]; trades: string[]; canSeeCosts: boolean }>('/construction/labour', { projectId: projectId || undefined, from: daysAgo(range), to: isoDay() }) });
  const all = list.data?.items ?? [];
  const items = all.filter((s) => s.status !== 'reversed');
  const manDays = items.reduce((a, s) => a + s.lines.reduce((b, l) => b + l.headcount, 0), 0);
  const maxTrade = Math.max(1, ...(list.data?.byTrade ?? []).map((t) => t.manDays));
  return (
    <>
      <PageHeader title="Labour register" description="Daily headcount by trade at each site, at the day's wage. Each sheet is posted to the project's labour cost and paid in cash/bank or booked to the labour contractor."
        meta={<><Badge tone="violet">{manDays.toLocaleString('en-IN')} man-days</Badge>{list.data?.canSeeCosts && <Badge tone="accent">{money(items.reduce((a, s) => a + (s.totalMinor ?? 0), 0))}</Badge>}</>}
        actions={can('construction.labour.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Record today's labour</Button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="w-72"><ProjectSelect kind="construction" value={projectId} onChange={(id) => setProjectId(id)} all="All construction projects" /></div>
        <Select aria-label="Period" className="w-40" value={range} onChange={(e) => setRange(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></Select>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Panel flush title="Sheets">
          {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !all.length ? <EmptyState icon={<Hammer className="size-6" />} title="No labour recorded" body="Record each day's masons, helpers and other trades at site." /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Sheet</Th><Th>Project</Th><Th>Crew</Th><Th>Paid</Th>{list.data?.canSeeCosts && <Th align="right">Amount</Th>}<Th /></tr></thead>
              <tbody>{all.map((s) => (
                <Tr key={s._id}>
                  <Td className="text-[12.5px] whitespace-nowrap">{date(s.date)}</Td>
                  <Td className="font-mono text-[12px] whitespace-nowrap">{s.number}</Td>
                  <Td className="text-[12.5px]">{s.project?.code}</Td>
                  <Td className="text-[12.5px] capitalize">{s.lines.map((l) => `${l.headcount} ${trade(l.trade)}`).join(' · ')}</Td>
                  <Td className="text-[12.5px]">{s.method === 'payable' ? <span>To {s.supplierName}</span> : <span className="uppercase">{s.method}</span>}</Td>
                  {list.data?.canSeeCosts && <Td align="right" className={s.status === 'reversed' ? 'text-ink-3 line-through' : ''}>{money(s.totalMinor ?? 0)}</Td>}
                  <Td align="right">{s.status === 'reversed' ? <span title={s.reversal?.reason}><Badge>Reversed</Badge></span> : can('construction.labour.void') && <Button size="sm" variant="ghost" aria-label={`Reverse ${s.number}`} title="Reverse this sheet" icon={<Undo2 className="size-3.5" />} onClick={() => setReversing(s)} />}</Td>
                </Tr>
              ))}</tbody>
            </Table>
          )}
        </Panel>
        <Panel title="Man-days by trade">
          {!list.data?.byTrade.length ? <p className="text-[13px] text-ink-3">Nothing in this period.</p> : (
            <ul className="space-y-2.5">{list.data.byTrade.map((t) => (
              <li key={t.trade} className="text-[13px]">
                <div className="flex justify-between capitalize"><span>{trade(t.trade)}</span><span className="tabular">{t.manDays}{t.amountMinor !== undefined && <span className="ml-2 text-ink-3">{money(t.amountMinor)}</span>}</span></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-gradient-to-r from-[#8b5cf6] to-[#5146e5]" style={{ width: `${(t.manDays / maxTrade) * 100}%` }} /></div>
              </li>
            ))}</ul>
          )}
        </Panel>
      </div>
      {reversing && <ReasonDialog title={`Reverse ${reversing.number}`} path={`/construction/labour/${reversing._id}/reverse`} invalidate={['construction', 'project', 'projects']} onClose={() => setReversing(null)}
        body={<p>The wages come off {reversing.project?.code ?? 'the project'}'s labour cost and the payment entry is reversed{reversing.method === 'payable' ? `; ${reversing.supplierName ?? 'the labour contractor'}'s balance comes down` : ''}.</p>} />}
      {adding && <NewSheet trades={list.data?.trades ?? Object.keys(DEFAULT_WAGE)} initialProject={projectId} onClose={() => setAdding(false)} />}
    </>
  );
}

function NewSheet({ trades, initialProject, onClose }: { trades: string[]; initialProject: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [projectId, setProjectId] = useState(initialProject);
  const [day, setDay] = useState(isoDay());
  const [method, setMethod] = useState('cash');
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([{ trade: 'mason', headcount: 2, wageMinor: DEFAULT_WAGE.mason! as number | null }, { trade: 'helper', headcount: 4, wageMinor: DEFAULT_WAGE.helper! as number | null }]);
  const [key] = useState(newKey);
  const total = lines.reduce((a, l) => a + l.headcount * (l.wageMinor ?? 0), 0);
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>('/construction/labour', { projectId, date: day, method, supplierId: method === 'payable' ? supplier?._id : undefined, note: note || undefined, lines: lines.filter((l) => l.headcount > 0).map((l) => ({ trade: l.trade, headcount: l.headcount, wageMinor: l.wageMinor ?? 0 })) }, { 'idempotency-key': key }),
    onSuccess: (s) => (toast.success(`${s.number} recorded`), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: (e) => toast.error(e instanceof ApiError ? e : (e as Error)),
  });
  const unused = trades.filter((t) => !lines.some((l) => l.trade === t));
  return (
    <Drawer open onClose={onClose} width={560} title="Labour sheet" subtitle="Headcount × daily wage, posted to the project's labour cost."
      footer={<><span className="mr-auto text-[14px]">Total <b className="tabular">{money(total)}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!projectId || !total || (method === 'payable' && !supplier)} onClick={() => save.mutate()}>Post sheet</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project" className="col-span-2">{(p) => <ProjectSelect id={p.id} kind="construction" value={projectId} onChange={setProjectId} />}</Field>
        <Field label="Date">{(p) => <Input {...p} type="date" max={isoDay()} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
        <Field label="Wages">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Paid in cash</option><option value="upi">Paid by UPI</option><option value="bank">Paid by bank</option><option value="payable">Payable to labour contractor</option></Select>}</Field>
        {method === 'payable' && <Field label="Labour contractor" className="col-span-2">{(p) => <PartyPicker kind="suppliers" id={p.id} value={supplier} onChange={setSupplier} />}</Field>}
      </div>
      <h3 className="mt-4 mb-2 text-[13px] font-semibold">Crew</h3>
      <ul className="space-y-2">{lines.map((l, i) => (
        <li key={l.trade} className="grid grid-cols-[minmax(0,1fr)_120px_130px_28px] items-center gap-2">
          <span className="text-[13px] font-medium capitalize">{trade(l.trade)}</span>
          <div className="flex items-center rounded-control border border-line-strong bg-solid/90">
            <button aria-label={`Fewer ${trade(l.trade)}`} className="p-2 text-ink-3 hover:text-ink" onClick={() => setLines(lines.map((x, k) => (k === i ? { ...x, headcount: Math.max(0, x.headcount - 1) } : x)))}><Minus className="size-3.5" /></button>
            <input aria-label={`${trade(l.trade)} headcount`} inputMode="numeric" className="w-full bg-transparent text-center text-[13px] tabular outline-none" value={l.headcount} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, headcount: Math.min(2000, Number(e.target.value.replace(/\D/g, '') || 0)) } : x)))} />
            <button aria-label={`More ${trade(l.trade)}`} className="p-2 text-ink-3 hover:text-ink" onClick={() => setLines(lines.map((x, k) => (k === i ? { ...x, headcount: x.headcount + 1 } : x)))}><Plus className="size-3.5" /></button>
          </div>
          <MoneyInput aria-label={`${trade(l.trade)} daily wage`} value={l.wageMinor} onChange={(v) => setLines(lines.map((x, k) => (k === i ? { ...x, wageMinor: v } : x)))} />
          <button aria-label={`Remove ${trade(l.trade)}`} className="text-ink-3 hover:text-danger" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
        </li>
      ))}</ul>
      {!!unused.length && <div className="mt-2 flex flex-wrap gap-1.5">{unused.map((t) => <button key={t} className="rounded-full border border-dashed border-line-strong px-2.5 py-1 text-[12px] capitalize text-ink-2 hover:border-brand hover:text-brand" onClick={() => setLines([...lines, { trade: t, headcount: 1, wageMinor: DEFAULT_WAGE[t] ?? null }])}>+ {trade(t)}</button>)}</div>}
      <p className="mt-2 text-2xs text-ink-3">Wages are pre-filled with typical day rates; change them to what was actually paid.</p>
      <Field label="Note" optional className="mt-3">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </Drawer>
  );
}
