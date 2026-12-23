import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HandCoins, Phone, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, RateInput, Select, ShareBar, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { COMMISSION_STAGE, pct } from './shared';

interface Report {
  collectedMinor: number; refundedMinor: number;
  items: { date: string; number: string; kind: string; method: string; reference?: string; amountMinor: number; bookingNumber: string; projectName?: string; unitLabel?: string; customerName?: string; milestone: string }[];
  refunds: { id: string; number: string; date: string; totalMinor: number }[];
  byProject: { name: string; collectedMinor: number; demandedMinor: number; outstandingMinor: number; overdueMinor: number }[];
  ageing: Record<'notDue' | 'd0_30' | 'd31_60' | 'd61_90' | 'd90p', number>;
  overdue: { invoiceId: string; number: string; bookingId: string; bookingNumber: string; projectName?: string; unitLabel?: string; customerName?: string; customerPhone?: string; milestone: string; dueDate: string; daysOverdue: number; balanceMinor: number }[];
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function CollectionsPage() {
  const can = useCan();
  const [tab, setTab] = useState<'collections' | 'overdue' | 'commissions'>('collections');
  const [settings, setSettings] = useState(false);
  return (
    <>
      <PageHeader title="Collections" description="Money received against demand notes, what is overdue, and commissions earned on bookings."
        actions={<>{can('real-estate.project.manage') && <Button icon={<Settings2 className="size-4" />} onClick={() => setSettings(true)}>Settings</Button>}<Tabs value={tab} onChange={setTab} items={[{ value: 'collections', label: 'Collections' }, { value: 'overdue', label: 'Overdue demands' }, ...(can('real-estate.commission.view') ? [{ value: 'commissions' as const, label: 'Commissions' }] : [])]} /></>} />
      {tab === 'commissions' ? <Commissions /> : <CollectionsReport tab={tab} />}
      {settings && <ReSettings onClose={() => setSettings(false)} />}
    </>
  );
}

function CollectionsReport({ tab }: { tab: 'collections' | 'overdue' }) {
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const [from, setFrom] = useState(() => localDay(new Date(Date.now() - 59 * 86_400_000)));
  const [to, setTo] = useState(localDay());
  const q = useQuery({ queryKey: ['re-collections', branchId, from, to], queryFn: () => tenantApi.get<Report>('/re/reports/collections', { branchId: branchId ?? undefined, from, to }) });
  const d = q.data;
  if (q.isLoading) return <TableSkeleton rows={8} cols={6} />;
  if (q.isError || !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const overdueTotal = d.ageing.d0_30 + d.ageing.d31_60 + d.ageing.d61_90 + d.ageing.d90p;
  return (
    <div className="space-y-4">
      {tab === 'collections' && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From">{(p) => <Input {...p} type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40" />}</Field>
          <Field label="To">{(p) => <Input {...p} type="date" value={to} min={from} max={localDay()} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40" />}</Field>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Collected in period" value={money(d.collectedMinor)} tone="accent" sub={`${d.items.length} payments`} />
        <StatTile label="Refunded (credit notes)" value={money(d.refundedMinor)} tone="neutral" sub={`${d.refunds.length} cancellation${d.refunds.length === 1 ? "" : "s"}`} />
        <StatTile label="Outstanding on demands" value={money(overdueTotal + d.ageing.notDue)} tone="warning" sub={`${money(d.ageing.notDue)} not yet due`} />
        <StatTile label="Overdue" value={money(overdueTotal)} tone="danger" sub={`${d.overdue.length} demand notes`} />
      </div>
      {tab === 'collections' ? (
        <>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel title="By project" flush>
              <Table>
                <thead><tr><Th>Project</Th><Th align="right">Collected</Th><Th align="right">Demanded (all time)</Th><Th align="right">Outstanding</Th><Th align="right">Overdue</Th></tr></thead>
                <tbody>{d.byProject.map((p) => <Tr key={p.name}><Td className="font-medium whitespace-nowrap">{p.name}</Td><Td align="right">{money(p.collectedMinor)}</Td><Td align="right">{money(p.demandedMinor)}</Td><Td align="right">{money(p.outstandingMinor)}</Td><Td align="right" className={cn(p.overdueMinor && 'text-danger')}>{money(p.overdueMinor)}</Td></Tr>)}</tbody>
              </Table>
            </Panel>
            <Panel title="Payment methods in period">
              <ShareBar parts={Object.entries(d.items.reduce((a, i) => ((a[i.method] = (a[i.method] ?? 0) + i.amountMinor), a), {} as Record<string, number>)).map(([label, value]) => ({ label, value }))} />
            </Panel>
          </div>
          <Panel flush title="Payments received">
            {!d.items.length ? <EmptyState icon={<HandCoins className="size-6" />} title="Nothing received in this period" /> : (
              <Table>
                <thead><tr><Th>Date</Th><Th>Document</Th><Th>Booking</Th><Th>Buyer</Th><Th>Milestone</Th><Th>Method</Th><Th align="right">Amount</Th></tr></thead>
                <tbody>
                  {d.items.map((i, k) => (
                    <Tr key={k}>
                      <Td className="text-[13px]">{date(i.date)}</Td>
                      <Td className="font-mono text-2xs whitespace-nowrap">{i.number}<span className="block font-sans text-ink-3">{i.kind === 'receipt' ? 'receipt' : 'with demand'}</span></Td>
                      <Td className="text-[13px]">{i.unitLabel}<span className="block text-2xs text-ink-3">{i.projectName} · {i.bookingNumber}</span></Td>
                      <Td className="text-[13px]">{i.customerName}</Td>
                      <Td className="text-[13px]">{i.milestone}</Td>
                      <Td className="text-[13px] capitalize">{i.method}{i.reference ? <span className="block text-2xs text-ink-3 normal-case">{i.reference}</span> : null}</Td>
                      <Td align="right">{money(i.amountMinor)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {([['notDue', 'Not yet due'], ['d0_30', '0–30 days'], ['d31_60', '31–60 days'], ['d61_90', '61–90 days'], ['d90p', 'Over 90 days']] as const).map(([k, l]) => (
              <div key={k} className="glass rounded-panel p-3"><p className="text-[12px] text-ink-3">{l}</p><p className={cn('text-[18px] font-semibold tabular', k !== 'notDue' && d.ageing[k] > 0 && 'text-danger')}>{money(d.ageing[k])}</p></div>
            ))}
          </div>
          <Panel flush title="Overdue demand notes">
            {!d.overdue.length ? <EmptyState title="Nothing overdue" body="Every demand past its due date has been received." /> : (
              <Table>
                <thead><tr><Th>Demand</Th><Th>Unit</Th><Th>Buyer</Th><Th>Milestone</Th><Th>Due</Th><Th align="right">Balance</Th></tr></thead>
                <tbody>
                  {d.overdue.map((o) => (
                    <Tr key={o.invoiceId} onClick={() => navigate(`/app/re-bookings/${o.bookingId}`)}>
                      <Td className="font-mono text-2xs">{o.number}</Td>
                      <Td className="text-[13px]">{o.unitLabel}<span className="block text-2xs text-ink-3">{o.projectName} · {o.bookingNumber}</span></Td>
                      <Td className="text-[13px]">{o.customerName}{o.customerPhone && <a href={`tel:${o.customerPhone}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-2xs text-brand"><Phone className="size-3" />{o.customerPhone}</a>}</Td>
                      <Td className="text-[13px]">{o.milestone}</Td>
                      <Td className="text-[13px]">{date(o.dueDate)} <Badge tone={o.daysOverdue > 30 ? 'danger' : 'warning'}>{o.daysOverdue}d</Badge></Td>
                      <Td align="right" className="font-semibold">{money(o.balanceMinor)}</Td>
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

function Commissions() {
  const branchId = useTenant((s) => s.branchId);
  const q = useQuery({
    queryKey: ['re-commissions', branchId],
    queryFn: () => tenantApi.get<{ items: { bookingId: string; number: string; bookedAt: string; unitLabel: string; projectName: string; customerName?: string; agreementValueMinor: number; bookingStatus: string; party: string; name: string; rate: number; amountMinor: number; status: string; accruedMinor: number; paidMinor: number; payableMinor: number; tdsMinor?: number; stage: string }[]; byParty: { name: string; party: string; bookings: number; amountMinor: number; accruedMinor: number; paidMinor: number; payableMinor: number }[] }>('/re/commissions', { branchId: branchId ?? undefined }),
  });
  if (q.isLoading) return <TableSkeleton rows={8} cols={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { items, byParty } = q.data;
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-3">Commission is fixed on the agreement value at the rate set on the employee or channel partner when the booking is made, and is earned as the buyer pays (in proportion to what has been received against the agreement value). Approve and pay it from the booking; channel partners have TDS u/s 194H deducted at your configured rate. Cancelled bookings reverse what is unpaid.</p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_1fr]">
        <Panel flush title="Earned and unpaid, by person">
          {!byParty.length ? <p className="p-4 text-[13px] text-ink-3">No commission payable.</p> : (
            <ul className="divide-y divide-line text-[13px]">{byParty.map((p) => <li key={p.party + p.name} className="flex items-center justify-between px-4 py-2"><span><span className="font-medium">{p.name}</span><span className="block text-2xs text-ink-3">{p.party.replace('_', ' ')} · {p.bookings} booking{p.bookings === 1 ? '' : 's'}</span></span><span className="text-right"><span className="block font-semibold tabular">{money(p.accruedMinor - p.paidMinor)}</span><span className="block text-2xs text-ink-3">earned {money(p.accruedMinor)} of {money(p.amountMinor)} · paid {money(p.paidMinor)}</span></span></li>)}</ul>
          )}
        </Panel>
        <Panel flush title="By booking">
          {!items.length ? <EmptyState title="No commissions yet" /> : (
            <Table>
              <thead><tr><Th>Booking</Th><Th>Unit</Th><Th>Earned by</Th><Th align="right">Value</Th><Th align="right">Rate</Th><Th align="right">Commission</Th><Th align="right">Earned</Th><Th align="right">Paid</Th><Th>Stage</Th></tr></thead>
              <tbody>
                {items.map((c, i) => (
                  <Tr key={i}>
                    <Td className="whitespace-nowrap"><Link to={`/app/re-bookings/${c.bookingId}`} className="font-mono text-2xs text-brand hover:underline">{c.number}</Link><span className="block text-2xs text-ink-3">{date(c.bookedAt)}</span></Td>
                    <Td className="text-[13px]">{c.unitLabel}<span className="block text-2xs text-ink-3">{c.projectName} · {c.customerName}</span></Td>
                    <Td className="text-[13px]">{c.name}<span className="block text-2xs text-ink-3">{c.party.replace('_', ' ')}</span></Td>
                    <Td align="right">{money(c.agreementValueMinor)}</Td>
                    <Td align="right">{pct(c.rate)}</Td>
                    <Td align="right" className={cn(c.status === 'reversed' && 'text-ink-3 line-through')}>{money(c.amountMinor)}</Td>
                    <Td align="right">{money(c.accruedMinor)}</Td>
                    <Td align="right">{money(c.paidMinor)}{c.tdsMinor ? <span className="block text-2xs text-ink-3">TDS {money(c.tdsMinor)}</span> : null}</Td>
                    <Td>{COMMISSION_STAGE[c.stage] && <Badge tone={COMMISSION_STAGE[c.stage]!.tone}>{COMMISSION_STAGE[c.stage]!.label}</Badge>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
      </div>
    </div>
  );
}

interface ReSettingsData { tds194h: { enabled: boolean; rate: number; annualThresholdMinor: number }; lateInterest: { annualRate: number; graceDays: number } }

function ReSettings({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['re-settings'], queryFn: () => tenantApi.get<ReSettingsData>('/re/settings') });
  const [f, setF] = useState<ReSettingsData | null>(null);
  const v = f ?? q.data ?? null;
  const save = useMutation({
    mutationFn: () => tenantApi.patch('/re/settings', v),
    onSuccess: () => { toast.success('Settings saved'); void qc.invalidateQueries({ queryKey: ['re-settings'] }); void qc.invalidateQueries({ queryKey: ['re-interest'] }); onClose(); },
    onError: (e) => toast.error(e),
  });
  return (
    <Dialog open onClose={onClose} title="Real-estate settings"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      {q.isLoading ? <Skeleton className="h-48" /> : q.isError || !v ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-4 text-[13px]">
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-1 font-semibold">Late-payment interest</legend>
            <Field label="Rate a year" hint="0 = no interest">{(p) => <RateInput id={p.id} value={v.lateInterest.annualRate} onChange={(x) => setF({ ...v, lateInterest: { ...v.lateInterest, annualRate: x } })} />}</Field>
            <Field label="Grace days after due date">{(p) => <Input {...p} type="number" min={0} max={90} value={v.lateInterest.graceDays} onChange={(e) => setF({ ...v, lateInterest: { ...v.lateInterest, graceDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)) } })} />}</Field>
            <p className="col-span-2 text-2xs text-ink-3">Use the rate in your sale agreement. Interest is never added on its own: you review it on the booking and raise it as a separate demand.</p>
          </fieldset>
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-1 font-semibold">TDS on commission (section 194H)</legend>
            <Field label="Deduct TDS">{(p) => <Select {...p} value={v.tds194h.enabled ? 'yes' : 'no'} onChange={(e) => setF({ ...v, tds194h: { ...v.tds194h, enabled: e.target.value === 'yes' } })}><option value="yes">Yes</option><option value="no">No</option></Select>}</Field>
            <Field label="Rate">{(p) => <RateInput id={p.id} value={v.tds194h.rate} onChange={(x) => setF({ ...v, tds194h: { ...v.tds194h, rate: x } })} />}</Field>
            <Field label="Once a partner's year total is above" className="col-span-2">{(p) => <MoneyInput {...p} value={v.tds194h.annualThresholdMinor} onChange={(x) => setF({ ...v, tds194h: { ...v.tds194h, annualThresholdMinor: x ?? 0 } })} />}</Field>
            <p className="col-span-2 text-2xs text-ink-3">These are your organisation's settings, not built-in law — check the current rate and limit with your tax adviser.</p>
          </fieldset>
        </div>
      )}
    </Dialog>
  );
}
