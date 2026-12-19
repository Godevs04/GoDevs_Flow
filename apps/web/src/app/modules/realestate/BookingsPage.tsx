import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BadgePercent, CheckCircle2, FilePen, FileText, HandCoins, Printer, Wallet, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, SearchInput, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced, type Tone } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { COMMISSION_STAGE, pct, useProjects } from './shared';

interface ScheduleRow { _id: string; key: string; kind?: 'milestone' | 'interest'; interestFor?: { demandNumber: string; days: number; interestMinor: number }[]; label: string; shareRate: number; amountMinor: number; demandInvoiceId?: string; demandNumber?: string; demandedAt?: string; dueDate?: string; demand?: { _id: string; number: string; totalMinor: number; taxMinor: number; paidMinor: number; balanceMinor: number; status: string } | null }
interface Booking {
  _id: string; number: string; branchId: string; projectId: string; projectName: string; unitId: string; unitLabel: string; customerId: string; customer: { name: string; phone?: string };
  salesPersonName?: string; channelPartnerName?: string; basePriceMinor: number; discountMinor: number; agreementValueMinor: number; bookingAmountMinor: number; status: 'active' | 'sold' | 'cancelled';
  bookedAt: string; agreementDate?: string; schedule: ScheduleRow[]; documents: { key: string; label: string; status: 'pending' | 'received' | 'verified' | 'not_applicable'; note?: string; at?: string; by?: string }[];
  commissions: Commission[]; cancel?: { at: string; reason: string; by: string; refundMethod: string }; notes?: string;
  demandedMinor: number; paidMinor: number; outstandingMinor: number; overdueMinor: number; notDemandedMinor: number;
}
/** A commission line with its state: earned (accrued) as the buyer pays, approved for payment (payable), paid. */
interface Commission {
  _id: string; party: string; name: string; rate: number; amountMinor: number; status: string;
  accruedMinor?: number; approvedMinor?: number; paidMinor?: number; payableMinor?: number; tdsMinor?: number; stage?: string;
  payouts?: { at: string; grossMinor: number; tdsMinor: number; netMinor: number; method: string; reference?: string }[];
}
const STATUS: Record<Booking['status'], { label: string; tone: Tone }> = { active: { label: 'Booked', tone: 'info' }, sold: { label: 'Agreement registered', tone: 'violet' }, cancelled: { label: 'Cancelled', tone: 'neutral' } };

export function BookingsPage() {
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const projects = useProjects();
  const [status, setStatus] = useState<'active,sold' | 'cancelled'>('active,sold');
  const [projectId, setProjectId] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const list = useQuery({ queryKey: ['re-bookings', branchId, status, projectId, dq], queryFn: () => tenantApi.get<{ items: Booking[] }>('/re/bookings', { branchId: branchId ?? undefined, status, projectId: projectId || undefined, q: dq }), placeholderData: (p) => p });
  const items = list.data?.items ?? [];
  const sum = (k: 'agreementValueMinor' | 'paidMinor' | 'outstandingMinor' | 'overdueMinor') => items.reduce((a, b) => a + b[k], 0);
  return (
    <>
      <PageHeader title="Bookings" description="Every booked unit with what has been demanded, received and is overdue." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Agreement value" value={money(sum('agreementValueMinor'))} sub={`${items.length} bookings`} />
        <StatTile label="Received" value={money(sum('paidMinor'))} tone="accent" sub="against demand notes" />
        <StatTile label="Outstanding on demands" value={money(sum('outstandingMinor'))} tone="warning" />
        <StatTile label="Overdue" value={money(sum('overdueMinor'))} tone="danger" sub="past the demand due date" />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={status} onChange={setStatus} items={[{ value: 'active,sold', label: 'Live' }, { value: 'cancelled', label: 'Cancelled' }]} />
        <SearchInput value={q} onChange={setQ} placeholder="Booking no., buyer or unit" />
        <Select aria-label="Project" className="w-48" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">All projects</option>{projects.data?.items.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select>
      </div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton rows={8} cols={7} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <EmptyState icon={<FilePen className="size-6" />} title="No bookings" body="Book a unit from the inventory grid or from a lead." />
        ) : (
          <Table>
            <thead><tr><Th>Booking</Th><Th>Unit</Th><Th>Buyer</Th><Th>Status</Th><Th align="right">Value</Th><Th align="right">Received</Th><Th align="right">Outstanding</Th><Th align="right">Overdue</Th></tr></thead>
            <tbody>
              {items.map((b) => (
                <Tr key={b._id} onClick={() => navigate(`/app/re-bookings/${b._id}`)}>
                  <Td><span className="font-mono text-2xs">{b.number}</span><span className="block text-2xs text-ink-3">{date(b.bookedAt)}</span></Td>
                  <Td><span className="font-medium">{b.unitLabel}</span><span className="block text-2xs text-ink-3">{b.projectName}</span></Td>
                  <Td className="text-[13px]">{b.customer.name}<span className="block text-2xs text-ink-3">{b.customer.phone}</span></Td>
                  <Td><Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge></Td>
                  <Td align="right">{money(b.agreementValueMinor)}</Td>
                  <Td align="right">{money(b.paidMinor)}</Td>
                  <Td align="right">{b.outstandingMinor ? money(b.outstandingMinor) : '—'}</Td>
                  <Td align="right">{b.overdueMinor ? <Badge tone="danger">{money(b.overdueMinor)}</Badge> : <span className="text-ink-3">—</span>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}

interface Detail {
  booking: Booking; schedule: ScheduleRow[];
  collections: { kind: 'with_demand' | 'receipt'; date: string; number: string; method: string; reference?: string; amountMinor: number; demandNumber: string }[];
  creditNotes: { _id: string; number: string; date: string; totalMinor: number }[];
  unit: { carpetSqft: number; superSqft: number; type: string; facing?: string; floor: number } | null;
  project: { name: string; gst: { mode: string; rate: number } } | null;
  payer: { _id: string; name: string; phone?: string; balanceMinor?: number } | null;
}
const DOC_TONE: Record<string, Tone> = { pending: 'warning', received: 'info', verified: 'positive', not_applicable: 'neutral' };

export function BookingDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['re-booking', id], queryFn: () => tenantApi.get<Detail>(`/re/bookings/${id}`) });
  const [receiptFor, setReceiptFor] = useState<ScheduleRow | null>(null);
  const [demandFor, setDemandFor] = useState<ScheduleRow | null>(null);
  const [agreement, setAgreement] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [interest, setInterest] = useState(false);
  const [paying, setPaying] = useState<Commission | null>(null);
  const approve = useMutation({
    mutationFn: (cid: string) => tenantApi.post(`/re/bookings/${id}/commissions/${cid}/approve`),
    onSuccess: () => { toast.success('Commission approved for payment'); refresh(); void qc.invalidateQueries({ queryKey: ['re-commissions'] }); },
    onError: (e) => toast.error(e),
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['re-booking', id] }); void qc.invalidateQueries({ queryKey: ['re-bookings'] }); void qc.invalidateQueries({ queryKey: ['re-units'] }); };
  const doc = useMutation({ mutationFn: (v: { key: string; status: string }) => tenantApi.post(`/re/bookings/${id}/documents`, v), onSuccess: refresh, onError: (e) => toast.error(e) });
  if (q.isLoading) return <div className="space-y-3"><Skeleton className="h-10 w-72" /><Skeleton className="h-32" /><Skeleton className="h-80" /></div>;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { booking: b, schedule, collections, creditNotes, unit, project, payer } = q.data;
  const live = b.status !== 'cancelled';
  const now = new Date();
  const nextToDemand = schedule.find((s) => !s.demandInvoiceId);
  const overdueDemand = schedule.some((s) => s.kind !== 'interest' && s.demand && s.demand.balanceMinor > 0 && s.dueDate && new Date(s.dueDate) < now);
  const first = schedule[0];
  const canAgreement = b.status === 'active' && !!first?.demand && first.demand.balanceMinor === 0;
  return (
    <>
      <Link to="/app/re-bookings" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Bookings</Link>
      <PageHeader title={`${b.unitLabel} · ${b.projectName}`} description={`Booking ${b.number} · ${date(b.bookedAt)} · ${b.customer.name}`}
        meta={<><Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge>{b.agreementDate && <Badge tone="violet">Agreement {date(b.agreementDate)}</Badge>}</>}
        actions={<>
          {b.status === 'active' && can('real-estate.booking.edit') && <Button icon={<CheckCircle2 className="size-4" />} disabled={!canAgreement} title={canAgreement ? undefined : 'Collect the booking amount in full first'} onClick={() => setAgreement(true)}>Agreement registered</Button>}
          {live && can('real-estate.booking.edit') && overdueDemand && <Button icon={<BadgePercent className="size-4" />} onClick={() => setInterest(true)}>Late-payment interest</Button>}
          {b.status === 'active' && can('real-estate.booking.void') && <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setCancelling(true)}>Cancel booking</Button>}
        </>} />
      {b.status === 'cancelled' && b.cancel && <div role="status" className="mb-4 rounded-panel border border-line bg-sunken p-3 text-[13px]">Cancelled {dateTime(b.cancel.at)} by {b.cancel.by}: {b.cancel.reason}. Refund by {b.cancel.refundMethod.replace('_', ' ')}.</div>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Agreement value" value={money(b.agreementValueMinor)} sub={b.discountMinor ? `after ${money(b.discountMinor)} discount` : `base ${money(b.basePriceMinor)}`} />
        <StatTile label="Demanded" value={money(b.demandedMinor)} tone="neutral" sub={project?.gst.mode === 'taxable' ? `incl. GST at ${pct(project.gst.rate)}` : 'GST-exempt project'} />
        <StatTile label="Received" value={money(b.paidMinor)} tone="accent" />
        <StatTile label="Outstanding" value={money(b.outstandingMinor)} tone={b.overdueMinor ? 'danger' : 'warning'} sub={b.overdueMinor ? `${money(b.overdueMinor)} overdue` : 'nothing overdue'} />
        <StatTile label="Yet to demand" value={money(b.notDemandedMinor)} tone="brand" sub="before GST" />
      </div>
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <Panel flush title="Payment schedule & demand notes">
            <Table>
              <thead><tr><Th>Milestone</Th><Th align="right">Amount</Th><Th>Demand</Th><Th>Due</Th><Th align="right">Demand total</Th><Th align="right">Received</Th><Th align="right">Balance</Th><Th /></tr></thead>
              <tbody>
                {schedule.map((s) => {
                  const d = s.demand;
                  const overdue = d && d.balanceMinor > 0 && s.dueDate && new Date(s.dueDate) < now;
                  return (
                    <Tr key={s._id}>
                      <Td className="min-w-[190px]"><span className="font-medium">{s.label}</span>{s.kind === 'interest' && <Badge tone="warning" className="ml-1">interest</Badge>}{s.shareRate ? <span className="block text-2xs text-ink-3">{pct(s.shareRate)} of balance</span> : null}{s.interestFor && <span className="block text-2xs text-ink-3">{s.interestFor.map((x) => `${x.demandNumber}: ${x.days} days`).join(' · ')}</span>}</Td>
                      <Td align="right">{money(s.amountMinor)}</Td>
                      <Td className="whitespace-nowrap">{d ? <Link to={`/app/sales/${d._id}`} className={cn('font-mono text-2xs text-brand hover:underline', d.status === 'void' && 'line-through')}>{d.number}</Link> : <span className="text-2xs text-ink-3">not raised</span>}</Td>
                      <Td className="text-[13px] whitespace-nowrap">{s.dueDate ? <>{date(s.dueDate)}{overdue && <Badge tone="danger" className="ml-1">overdue</Badge>}</> : '—'}</Td>
                      <Td align="right">{d ? money(d.totalMinor) : '—'}</Td>
                      <Td align="right">{d ? money(d.paidMinor) : '—'}</Td>
                      <Td align="right">{d ? (d.status === 'void' ? <Badge>void</Badge> : d.balanceMinor ? money(d.balanceMinor) : <span className="text-positive">Paid</span>) : '—'}</Td>
                      <Td align="right" className="whitespace-nowrap">
                        {live && !d && can('real-estate.booking.edit') && s._id === nextToDemand?._id && <Button size="sm" icon={<FileText className="size-3.5" />} onClick={() => setDemandFor(s)}>Raise demand</Button>}
                        {live && !d && can('real-estate.booking.edit') && s._id !== nextToDemand?._id && <Button size="sm" variant="ghost" onClick={() => setDemandFor(s)}>Raise</Button>}
                        {live && d && d.status !== 'void' && d.balanceMinor > 0 && can('real-estate.receipt.create') && <Button size="sm" variant="primary" icon={<HandCoins className="size-3.5" />} onClick={() => setReceiptFor(s)}>Receive</Button>}
                        {d && <Link to={`/app/print/sale/${d._id}`} target="_blank" aria-label={`Print ${d.number}`} className="ml-1 inline-flex rounded p-1 align-middle text-ink-3 hover:text-brand"><Printer className="size-3.5" /></Link>}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
            <p className="px-4 py-2 text-2xs text-ink-3">Each demand note is a tax invoice to the buyer, posted to receivables. Receipts are recorded on the buyer's account and settle the chosen demand.</p>
          </Panel>
          <Panel flush title="Money received">
            {!collections.length && !creditNotes.length ? <p className="p-4 text-[13px] text-ink-3">Nothing received yet.</p> : (
              <Table>
                <thead><tr><Th>Date</Th><Th>Document</Th><Th>Against</Th><Th>Method</Th><Th>Reference</Th><Th align="right">Amount</Th></tr></thead>
                <tbody>
                  {collections.map((c, i) => (
                    <Tr key={i}>
                      <Td className="text-[13px]">{date(c.date)}</Td>
                      <Td className="font-mono text-2xs">{c.number}<span className="block font-sans text-ink-3">{c.kind === 'receipt' ? 'receipt' : 'paid with demand'}</span></Td>
                      <Td className="font-mono text-2xs">{c.demandNumber}</Td>
                      <Td className="text-[13px] capitalize">{c.method}</Td>
                      <Td className="text-[13px] text-ink-3">{c.reference ?? '—'}</Td>
                      <Td align="right">{money(c.amountMinor)}</Td>
                    </Tr>
                  ))}
                  {creditNotes.map((c) => (
                    <Tr key={c._id}>
                      <Td className="text-[13px]">{date(c.date)}</Td>
                      <Td><Link to={`/app/sales/${c._id}`} className="font-mono text-2xs text-brand hover:underline">{c.number}</Link><span className="block text-2xs text-ink-3">credit note (refund)</span></Td>
                      <Td /><Td /><Td />
                      <Td align="right" className="text-danger">−{money(c.totalMinor)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>
        <div className="grid content-start gap-4 lg:grid-cols-3 2xl:grid-cols-1">
          <Panel title="Buyer & unit">
            <Meta items={[
              ['Buyer', payer ? <Link key="c" to={`/app/customers/${payer._id}`} className="text-brand hover:underline">{payer.name}</Link> : b.customer.name],
              ['Phone', b.customer.phone ?? '—'],
              ['Account balance', money(payer?.balanceMinor ?? 0)],
              ['Unit', unit ? `${unit.type}${unit.facing ? `, ${unit.facing}` : ''} · floor ${unit.floor}` : '—'],
              ['Area', unit ? `${unit.carpetSqft.toLocaleString('en-IN')} carpet / ${unit.superSqft.toLocaleString('en-IN')} super sq ft` : '—'],
              ['Salesperson', b.salesPersonName ?? '—'],
              ['Channel partner', b.channelPartnerName ?? '—'],
              ...(b.notes ? [['Notes', b.notes] as [string, string]] : []),
            ]} />
          </Panel>
          {can('real-estate.commission.view') && (
            <Panel title="Commission">
              {!b.commissions.length ? <p className="text-[13px] text-ink-3">No commission on this booking.</p> : (
                <ul className="space-y-1.5 text-[13px]">
                  {b.commissions.map((c) => {
                    const stage = COMMISSION_STAGE[c.stage ?? (c.status === 'reversed' ? 'reversed' : 'pending')];
                    const toApprove = (c.accruedMinor ?? 0) - (c.approvedMinor ?? 0);
                    return (
                      <li key={c._id} className="space-y-1 border-b border-line pb-2 last:border-0">
                        <div className="flex justify-between gap-2"><span>{c.name}<span className="block text-2xs text-ink-3">{c.party.replace('_', ' ')} · {pct(c.rate)} of value</span></span><span className={cn('tabular', c.status === 'reversed' && 'text-ink-3 line-through')}>{money(c.amountMinor)}</span></div>
                        <div className="flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
                          {stage && <Badge tone={stage.tone}>{stage.label}</Badge>}
                          <span>earned {money(c.accruedMinor ?? 0)} · paid {money(c.paidMinor ?? 0)}{c.tdsMinor ? ` (TDS ${money(c.tdsMinor)})` : ''}</span>
                        </div>
                        {live && c.status !== 'reversed' && (
                          <div className="flex gap-1.5">
                            {toApprove > 0 && can('real-estate.commission.approve') && <Button size="sm" loading={approve.isPending && approve.variables === c._id} onClick={() => approve.mutate(c._id)}>Approve {money(toApprove)}</Button>}
                            {(c.payableMinor ?? 0) > 0 && can('real-estate.commission.create') && <Button size="sm" variant="primary" icon={<Wallet className="size-3.5" />} onClick={() => setPaying(c)}>Pay {money(c.payableMinor ?? 0)}</Button>}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-2 text-2xs text-ink-3">Earned in proportion to what the buyer has paid against the agreement value (GST and interest excluded). Approve what is earned, then pay it — the payment posts to commission expense, less TDS u/s 194H for channel partners.</p>
            </Panel>
          )}
          <Panel title="Document checklist">
            <ul className="space-y-2 text-[13px]">
              {b.documents.map((d) => (
                <li key={d.key} className="flex items-center justify-between gap-2">
                  <span className="min-w-0"><span className="block truncate">{d.label}</span>{d.at && <span className="block text-2xs text-ink-3">{d.by} · {date(d.at)}{d.note ? ` · ${d.note}` : ''}</span>}</span>
                  {can('real-estate.booking.edit') && live ? (
                    <Select aria-label={`${d.label} status`} className={cn('h-7 w-36 text-[12px]')} value={d.status} disabled={doc.isPending} onChange={(e) => doc.mutate({ key: d.key, status: e.target.value })}>
                      <option value="pending">Pending</option><option value="received">Received</option><option value="verified">Verified</option><option value="not_applicable">Not applicable</option>
                    </Select>
                  ) : <Badge tone={DOC_TONE[d.status]}>{d.status.replace('_', ' ')}</Badge>}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
      <DemandDialog booking={b} row={demandFor} onClose={() => setDemandFor(null)} onDone={refresh} />
      <ReceiptDialog booking={b} row={receiptFor} onClose={() => setReceiptFor(null)} onDone={refresh} />
      <AgreementDialog booking={b} open={agreement} onClose={() => setAgreement(false)} onDone={refresh} />
      <CancelDialog booking={b} open={cancelling} onClose={() => setCancelling(false)} onDone={refresh} />
      {interest && <InterestDialog booking={b} onClose={() => setInterest(false)} onDone={refresh} />}
      {paying && <PayCommissionDialog booking={b} commission={paying} onClose={() => setPaying(null)} onDone={() => { refresh(); void qc.invalidateQueries({ queryKey: ['re-commissions'] }); }} />}
    </>
  );
}

function InterestDialog({ booking, onClose, onDone }: { booking: Booking; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState('15');
  const [key] = useState(newKey);
  const q = useQuery({ queryKey: ['re-interest', booking._id], queryFn: () => tenantApi.get<{ annualRate: number; graceDays: number; lines: { demandNumber: string; label: string; from: string; to: string; days: number; interestMinor: number }[]; totalMinor: number }>(`/re/bookings/${booking._id}/interest`) });
  const m = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>(`/re/bookings/${booking._id}/interest`, { dueDays: Number(days) }, { 'Idempotency-Key': key }),
    onSuccess: (inv) => { toast.success(`Interest demand ${inv.number} raised`); onDone(); onClose(); },
    onError: (e) => toast.error(e),
  });
  const d = q.data;
  return (
    <Dialog open onClose={onClose} wide title="Late-payment interest"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d?.totalMinor || !d.annualRate} loading={m.isPending} onClick={() => m.mutate()}>Raise interest demand</Button></>}>
      <div className="space-y-3 text-[13px]">
        {q.isLoading ? <Skeleton className="h-24" /> : q.isError || !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d.annualRate ? (
          <p>No late-payment interest rate is set. Set it under Collections → Settings (as agreed in your sale agreement) before charging interest.</p>
        ) : !d.lines.length ? <p>Nothing is overdue beyond the {d.graceDays}-day grace period, or interest has already been charged up to today.</p> : (
          <>
            <Table>
              <thead><tr><Th>Demand</Th><Th>Period</Th><Th align="right">Days</Th><Th align="right">Interest</Th></tr></thead>
              <tbody>{d.lines.map((l) => <Tr key={l.demandNumber}><Td className="font-mono text-2xs">{l.demandNumber}<span className="block font-sans text-ink-3">{l.label}</span></Td><Td className="text-[12.5px]">{date(l.from)} – {date(l.to)}</Td><Td align="right">{l.days}</Td><Td align="right">{money(l.interestMinor)}</Td></Tr>)}</tbody>
            </Table>
            <div className="flex justify-between text-[15px] font-semibold"><span>Interest (before GST)</span><span className="tabular">{money(d.totalMinor)}</span></div>
            <p className="text-2xs text-ink-3">At {pct(d.annualRate)} a year on the unpaid balance of each overdue demand, day by day, after {d.graceDays} grace day{d.graceDays === 1 ? '' : 's'}. Raised as a separate demand note with GST as on the unit; it is not added to the agreement value or to commission.</p>
            <Field label="Payable within">{(p) => <Select {...p} value={days} onChange={(e) => setDays(e.target.value)}>{['7', '15', '30'].map((x) => <option key={x} value={x}>{x} days</option>)}</Select>}</Field>
          </>
        )}
      </div>
    </Dialog>
  );
}

function PayCommissionDialog({ booking, commission: c, onClose, onDone }: { booking: Booking; commission: Commission; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<'bank' | 'upi' | 'cash'>('bank');
  const [reference, setReference] = useState('');
  const [key] = useState(newKey);
  const m = useMutation({
    mutationFn: () => tenantApi.post<{ grossMinor: number; tdsMinor: number; netMinor: number }>(`/re/bookings/${booking._id}/commissions/${c._id}/pay`, { method, reference: reference || undefined }, { 'Idempotency-Key': key }),
    onSuccess: (r) => { toast.success(`Paid ${money(r.netMinor)}${r.tdsMinor ? ` after ${money(r.tdsMinor)} TDS` : ''}`); onDone(); onClose(); },
    onError: (e) => toast.error(e),
  });
  return (
    <Dialog open onClose={onClose} title={`Pay commission · ${c.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Pay {money(c.payableMinor ?? 0)}</Button></>}>
      <div className="space-y-3 text-[13px]">
        <p>{money(c.payableMinor ?? 0)} approved and unpaid on {booking.number}.{c.party === 'channel_partner' ? ' TDS u/s 194H is deducted at your configured rate once the year\'s commission to this partner crosses the limit; the net amount is paid.' : ''}</p>
        <Field label="Paid by">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as 'bank' | 'upi' | 'cash')}><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option></Select>}</Field>
        <Field label="Reference" optional>{(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." />}</Field>
      </div>
    </Dialog>
  );
}

function DemandDialog({ booking, row, onClose, onDone }: { booking: Booking; row: ScheduleRow | null; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState('15');
  const [key] = useState(newKey);
  const preview = useQuery({ queryKey: ['re-demand-preview', booking._id, row?._id], queryFn: () => tenantApi.post<{ taxableMinor: number; taxMinor: number; totalMinor: number }>(`/re/bookings/${booking._id}/demands`, { scheduleId: row!._id, preview: true }), enabled: !!row });
  const m = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>(`/re/bookings/${booking._id}/demands`, { scheduleId: row!._id, dueDays: Number(days) }, { 'Idempotency-Key': `${key}-${row!._id}` }),
    onSuccess: (inv) => { toast.success(`Demand ${inv.number} raised`); onDone(); onClose(); },
    onError: (e) => toast.error(e),
  });
  return (
    <Dialog open={!!row} onClose={onClose} title={`Raise demand · ${row?.label ?? ''}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!preview.data} loading={m.isPending} onClick={() => m.mutate()}>Raise demand note</Button></>}>
      <div className="space-y-3 text-[13px]">
        {preview.isError ? <ErrorState error={preview.error} /> : !preview.data ? <Skeleton className="h-16" /> : (
          <div className="space-y-0.5">
            <div className="flex justify-between"><span className="text-ink-3">Milestone amount</span><span className="tabular">{money(preview.data.taxableMinor)}</span></div>
            <div className="flex justify-between"><span className="text-ink-3">GST</span><span className="tabular">{money(preview.data.taxMinor)}</span></div>
            <div className="flex justify-between text-[15px] font-semibold"><span>Demand total</span><span className="tabular">{money(preview.data.totalMinor)}</span></div>
          </div>
        )}
        <Field label="Payable within">{(p) => <Select {...p} value={days} onChange={(e) => setDays(e.target.value)}>{['7', '15', '21', '30', '45'].map((d) => <option key={d} value={d}>{d} days</option>)}</Select>}</Field>
        <p className="text-2xs text-ink-3">Raised as a tax invoice to {booking.customer.name}; the amount is added to their account until received.</p>
      </div>
    </Dialog>
  );
}

function ReceiptDialog({ booking, row, onClose, onDone }: { booking: Booking; row: ScheduleRow | null; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<'bank' | 'upi' | 'cash' | 'card' | 'other'>('bank');
  const [reference, setReference] = useState('');
  const [key, setKey] = useState(newKey);
  const due = row?.demand?.balanceMinor ?? 0;
  const m = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>(`/re/bookings/${booking._id}/receipts`, { scheduleId: row!._id, amountMinor: amount ?? due, method, reference: reference || undefined }, { 'Idempotency-Key': key }),
    onSuccess: (r) => { toast.success(`Receipt ${r.number} recorded`); setKey(newKey()); setAmount(null); setReference(''); onDone(); onClose(); },
    onError: (e) => toast.error(e),
  });
  const value = amount ?? due;
  return (
    <Dialog open={!!row} onClose={onClose} title={`Receive against ${row?.demand?.number ?? ''}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!value || value > due} loading={m.isPending} onClick={() => m.mutate()}>Record {money(value)}</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px] text-ink-3">{row?.label}: {money(due)} due.</p>
        <Field label="Amount" error={value > due ? 'More than the demand balance' : undefined}>{(p) => <MoneyInput {...p} autoFocus value={value} onChange={setAmount} />}</Field>
        <Field label="Method">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option value="bank">Bank transfer / cheque</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option></Select>}</Field>
        <Field label="Reference" optional hint="Cheque no., UTR, loan disbursal ref">{(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function AgreementDialog({ booking, open, onClose, onDone }: { booking: Booking; open: boolean; onClose: () => void; onDone: () => void }) {
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const m = useMutation({ mutationFn: () => tenantApi.post(`/re/bookings/${booking._id}/agreement`, { date: day, note: note || undefined }), onSuccess: () => { toast.success('Unit marked sold'); onDone(); onClose(); }, onError: (e) => toast.error(e) });
  return (
    <Dialog open={open} onClose={onClose} title="Agreement for sale registered"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Mark unit sold</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px] text-ink-3">{booking.unitLabel} moves from booked to sold and the agreement is ticked on the checklist. Later milestones are still demanded as construction progresses.</p>
        <Field label="Agreement date">{(p) => <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
        <Field label="Note" optional>{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Registered at SRO Gandhipuram" />}</Field>
      </div>
    </Dialog>
  );
}

function CancelDialog({ booking, open, onClose, onDone }: { booking: Booking; open: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [refundMethod, setRefund] = useState<'bank' | 'cash' | 'upi' | 'store_credit'>('bank');
  const m = useMutation({
    mutationFn: () => tenantApi.post<{ demands: { demand: string; action: string; number?: string }[] }>(`/re/bookings/${booking._id}/cancel`, { reason, refundMethod }),
    onSuccess: (r) => { toast.success(`Booking cancelled; ${r.demands.length} demand note${r.demands.length === 1 ? '' : 's'} reversed`); onDone(); onClose(); },
    onError: (e) => toast.error(e),
  });
  return (
    <Dialog open={open} onClose={onClose} tone="danger" title={`Cancel booking ${booking.number}`}
      footer={<><Button onClick={onClose}>Keep booking</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>Cancel booking</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px]">The unit returns to available. Unpaid demand notes are voided; fully paid ones are reversed with a credit note and refunded by the method below. Commissions on this booking are reversed. {money(booking.paidMinor)} has been received so far.</p>
        <Field label="Reason">{(p) => <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <Field label="Refund by">{(p) => <Select {...p} value={refundMethod} onChange={(e) => setRefund(e.target.value as typeof refundMethod)}><option value="bank">Bank transfer</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="store_credit">Keep as credit on account</option></Select>}</Field>
      </div>
    </Dialog>
  );
}
