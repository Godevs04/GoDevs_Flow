import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, PackageCheck, PackageOpen, Printer, Store, Truck, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, QtyInput, SearchInput, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th,
  toast, useDebounced, qty, type Tone,
} from '../../../ui';

type CStatus = 'prepared' | 'dispatched' | 'delivered' | 'cancelled';
interface PendingInv { id: string; number: string; date: string; customer?: { name?: string; phone?: string }; totalMinor: number; balanceMinor: number; state: 'pending' | 'partial'; items: number; ageDays: number }
interface DLine { lineIndex: number; name: string; sku?: string; unit?: string; invoicedMilli: number; dispatchedMilli: number; remainingMilli: number }
interface Challan {
  id: string; number: string; date: string; invoiceId: string; invoiceNumber: string; customer?: { name?: string; phone?: string; gstin?: string }; shipTo?: string;
  lines?: { lineIndex: number; name: string; unit?: string; qtyMilli: number; valueMinor: number }[]; valueMinor: number; packages?: number; weightKg?: number;
  transporter?: string; vehicleNo?: string; driverName?: string; driverPhone?: string; lrNumber?: string; ewayBillNo?: string; ewayExemptReason?: string; note?: string;
  status: CStatus; dispatchedAt?: string; deliveredAt?: string; receivedBy?: string; deliveryNote?: string; cancelReason?: string; createdByName?: string;
}
interface Transport { packages?: number; weightKg?: number; transporter?: string; vehicleNo?: string; driverName?: string; driverPhone?: string; lrNumber?: string; ewayBillNo?: string; ewayExemptReason?: string }

const STATUS: Record<CStatus, { label: string; tone: Tone }> = {
  prepared: { label: 'Ready to load', tone: 'warning' }, dispatched: { label: 'On the road', tone: 'info' }, delivered: { label: 'Delivered', tone: 'positive' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};
const refresh = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ['dispatch'] });
const fieldErrors = (e: unknown) => (e instanceof ApiError && e.details?.fields ? (e.details.fields as Record<string, string>) : null);

export function DispatchPage() {
  const can = useCan();
  const [tab, setTab] = useState<CStatus | 'all'>('dispatched');
  const [q, setQ] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  // A bill that cannot be voided links to its challan.
  const [params, setParams] = useSearchParams();
  const challanId = params.get('challan');
  const setChallanId = (id: string | null) => setParams((p) => { if (id) p.set('challan', id); else p.delete('challan'); return p; }, { replace: true });
  const dq = useDebounced(q);
  const pending = useQuery({ queryKey: ['dispatch', 'pending'], queryFn: () => tenantApi.get<{ items: PendingInv[] }>('/dispatch/pending') });
  const list = useQuery({
    queryKey: ['dispatch', 'list', tab, dq, pageNo],
    queryFn: () => tenantApi.get<{ items: Challan[]; total: number; limit: number; counts: Partial<Record<CStatus, number>> }>('/dispatch', { status: tab === 'all' ? undefined : tab, q: dq, page: pageNo, limit: 25 }),
    placeholderData: (p) => p,
  });
  const counts = list.data?.counts ?? {};
  const waiting = pending.data?.items ?? [];
  const overdue = waiting.filter((i) => i.ageDays >= 3).length;
  return (
    <>
      <PageHeader title="Dispatch" description="Load invoiced goods onto vehicles, carry the e-way bill, and close each load with the receiver's name." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Invoices waiting" icon={<PackageOpen className="size-4" />} value={pending.data ? String(waiting.length) : '…'} sub={overdue ? `${overdue} older than 3 days` : 'none overdue'} tone={overdue ? 'warning' : 'brand'} />
        <StatTile label="Ready to load" tone="neutral" value={String(counts.prepared ?? 0)} sub="challans prepared" />
        <StatTile label="On the road" tone="accent" icon={<Truck className="size-4" />} value={String(counts.dispatched ?? 0)} sub="awaiting proof of delivery" />
        <StatTile label="Delivered" tone="neutral" icon={<PackageCheck className="size-4" />} value={String(counts.delivered ?? 0)} sub="signed for" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 2xl:grid-cols-[380px_minmax(0,1fr)]">
        <Panel title="Waiting to load" flush className="self-start">
          {pending.isLoading ? <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div> : pending.isError ? <ErrorState error={pending.error} onRetry={() => pending.refetch()} /> : !waiting.length ? (
            <EmptyState icon={<CheckCircle2 className="size-6" />} title="Nothing waiting to load" body="Invoices from the last 45 days that name a customer and include stock items show up here until all their goods are on a challan or they are marked collected. Walk-in bills and service-only invoices never appear." />
          ) : (
            <ul className="max-h-[560px] divide-y divide-line/70 overflow-y-auto">
              {waiting.map((i, k) => (
                <motion.li key={i.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(k, 10) * 0.02 }}>
                  <button type="button" onClick={() => setInvoiceId(i.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-brand-soft/30">
                    <span className={cn('grid size-9 shrink-0 place-items-center rounded-control text-[12px] font-semibold tabular', i.ageDays >= 3 ? 'bg-warning/15 text-warning' : 'bg-sunken text-ink-2')} title="Days since invoice">{i.ageDays}d</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{i.customer?.name}</span>
                      <span className="block font-mono text-2xs text-ink-3">{i.number} · {i.items} item(s)</span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[13px] font-medium tabular">{money(i.totalMinor)}</span>
                      {i.state === 'partial' && <Badge tone="info">part sent</Badge>}
                    </span>
                  </button>
                </motion.li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel flush>
          <div className="flex flex-wrap items-center gap-2 overflow-x-auto border-b border-line px-4 py-3">
            <Tabs value={tab} onChange={(v) => (setTab(v), setPageNo(1))} items={[
              { value: 'prepared', label: 'Ready to load', count: counts.prepared }, { value: 'dispatched', label: 'On the road', count: counts.dispatched },
              { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' },
            ]} />
            <SearchInput className="w-full sm:ml-auto sm:w-64" value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Challan, invoice, vehicle, EWB" />
          </div>
          {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
            <EmptyState icon={<Truck className="size-6" />} title="No challans here" body="Pick an invoice on the left to prepare a load." />
          ) : (
            <Table>
              <thead><tr><Th>Challan</Th><Th>Customer</Th><Th>Vehicle</Th><Th>E-way bill</Th><Th align="right">Value</Th><Th>Status</Th></tr></thead>
              <tbody>
                {list.data.items.map((c) => (
                  <tr key={c.id} onClick={() => setChallanId(c.id)} className="cursor-pointer border-b border-line/70 hover:bg-brand-soft/30">
                    <Td className="whitespace-nowrap"><span className="font-mono text-[12.5px]">{c.number}</span><span className="block text-2xs text-ink-3">{date(c.date)} · {c.invoiceNumber}</span></Td>
                    <Td className="font-medium">{c.customer?.name}</Td>
                    <Td className="whitespace-nowrap">{c.vehicleNo ? <span className="rounded-[6px] border border-line-strong bg-solid px-1.5 py-0.5 font-mono text-[12px] tracking-wide">{c.vehicleNo}</span> : <span className="text-ink-3">{c.transporter ?? '—'}</span>}</Td>
                    <Td className="font-mono text-[12px] text-ink-2">{c.ewayBillNo ?? (c.ewayExemptReason ? <span className="font-sans text-ink-3">exempt</span> : '—')}</Td>
                    <Td align="right" className="whitespace-nowrap tabular">{money(c.valueMinor)}</Td>
                    <Td className="whitespace-nowrap"><Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>{c.receivedBy && <span className="block text-2xs text-ink-3">by {c.receivedBy}</span>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
        </Panel>
      </div>
      {invoiceId && can('wholesale.dispatch.create') && <LoadDrawer invoiceId={invoiceId} onClose={() => setInvoiceId(null)} onCreated={(id) => { setInvoiceId(null); setChallanId(id); }} />}
      {invoiceId && !can('wholesale.dispatch.create') && <Dialog open onClose={() => setInvoiceId(null)} title="View only">Your role can see the dispatch queue but not prepare loads.</Dialog>}
      <ChallanDrawer id={challanId} onClose={() => setChallanId(null)} />
    </>
  );
}

function TransportFields({ t, set, errors, showLoad = true }: { t: Transport; set: (p: Partial<Transport>) => void; errors: Record<string, string>; showLoad?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Vehicle number" error={errors.vehicleNo} optional>{(f) => <Input {...f} className="font-mono uppercase" value={t.vehicleNo ?? ''} onChange={(e) => set({ vehicleNo: e.target.value || undefined })} placeholder="TN 59 AB 1234" />}</Field>
      <Field label="Transporter" optional>{(f) => <Input {...f} value={t.transporter ?? ''} onChange={(e) => set({ transporter: e.target.value || undefined })} placeholder="Own vehicle or lorry service" />}</Field>
      <Field label="Driver" optional>{(f) => <Input {...f} value={t.driverName ?? ''} onChange={(e) => set({ driverName: e.target.value || undefined })} />}</Field>
      <Field label="Driver phone" optional>{(f) => <Input {...f} inputMode="tel" value={t.driverPhone ?? ''} onChange={(e) => set({ driverPhone: e.target.value || undefined })} />}</Field>
      <Field label="E-way bill no." error={errors.ewayBillNo} optional hint="12 digits from the e-way bill portal">{(f) => <Input {...f} className="font-mono" inputMode="numeric" value={t.ewayBillNo ?? ''} onChange={(e) => set({ ewayBillNo: e.target.value.replace(/\D/g, '').slice(0, 12) || undefined })} />}</Field>
      <Field label="LR / docket no." optional>{(f) => <Input {...f} value={t.lrNumber ?? ''} onChange={(e) => set({ lrNumber: e.target.value || undefined })} />}</Field>
      {showLoad && <>
        <Field label="Packages" optional>{(f) => <Input {...f} type="number" min={1} value={t.packages ?? ''} onChange={(e) => set({ packages: Number(e.target.value) || undefined })} />}</Field>
        <Field label="Weight (kg)" optional>{(f) => <Input {...f} type="number" min={0} value={t.weightKg ?? ''} onChange={(e) => set({ weightKg: Number(e.target.value) || undefined })} />}</Field>
      </>}
      <Field label="No e-way bill because" optional className="col-span-2" hint="Only if the load is exempt, e.g. goods exempt from GST or within the city limit notified by the state">{(f) => <Input {...f} value={t.ewayExemptReason ?? ''} onChange={(e) => set({ ewayExemptReason: e.target.value || undefined })} />}</Field>
    </div>
  );
}

function LoadDrawer({ invoiceId, onClose, onCreated }: { invoiceId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const v = useQuery({ queryKey: ['dispatch', 'invoice', invoiceId], queryFn: () => tenantApi.get<{ invoice: { number: string; date: string; totalMinor: number; customer?: { name?: string; phone?: string } }; lines: DLine[]; challans: Challan[]; shipTo: string }>(`/dispatch/invoices/${invoiceId}`) });
  const [qtys, setQtys] = useState<Record<number, number | null>>({});
  const [t, setT] = useState<Transport>({});
  const [shipTo, setShipTo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!v.data) return;
    setQtys(Object.fromEntries(v.data.lines.map((l) => [l.lineIndex, l.remainingMilli])));
    setShipTo(v.data.shipTo);
  }, [v.data]);
  const lines = Object.entries(qtys).filter(([, q]) => (q ?? 0) > 0).map(([i, q]) => ({ lineIndex: Number(i), qtyMilli: q! }));
  const create = useMutation({
    mutationFn: async (thenDispatch: boolean) => {
      const ch = await tenantApi.post<Challan>('/dispatch', { invoiceId, lines, shipTo: shipTo || undefined, ...t });
      if (thenDispatch) {
        try { await tenantApi.post(`/dispatch/${ch.id}/dispatch`, t); } catch (e) { toast.error(e); }
      }
      return ch;
    },
    onSuccess: (ch) => { toast.success(`Challan ${ch.number} prepared`); void refresh(qc); onCreated(ch.id); },
    onError: (e) => { const f = fieldErrors(e); if (f) setErrors(f); toast.error(e); },
  });
  const collected = useMutation({
    mutationFn: () => tenantApi.post(`/dispatch/invoices/${invoiceId}/collected`),
    onSuccess: () => { toast.success('Marked as collected at the counter'); void refresh(qc); onClose(); },
    onError: toast.error,
  });
  const nothingLeft = v.data && v.data.lines.every((l) => l.remainingMilli === 0);
  return (
    <Drawer open onClose={onClose} width={760} title={v.data ? `Load ${v.data.invoice.number}` : 'Prepare a load'} subtitle={v.data?.invoice.customer?.name}
      footer={<>
        {!v.data?.challans.some((c) => c.status !== 'cancelled') && <Button icon={<Store className="size-4" />} loading={collected.isPending} onClick={() => collected.mutate()} className="mr-auto">Collected at counter</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button disabled={!lines.length} loading={create.isPending && create.variables === false} onClick={() => create.mutate(false)}>Prepare challan</Button>
        <Button variant="primary" icon={<Truck className="size-4" />} disabled={!lines.length} loading={create.isPending && create.variables === true} onClick={() => create.mutate(true)}>Prepare and send</Button>
      </>}>
      {v.isLoading ? <Skeleton className="h-64" /> : v.isError ? <ErrorState error={v.error} /> : v.data && (
        <div className="grid gap-5">
          {nothingLeft && <p className="rounded-control bg-positive/10 p-3 text-[13px] text-positive">Everything on this invoice is already on a challan.</p>}
          <Table>
            <thead><tr><Th>Item</Th><Th align="right">Invoiced</Th><Th align="right">Sent</Th><Th align="right" className="w-40">This load</Th></tr></thead>
            <tbody>{v.data.lines.map((l) => (
              <tr key={l.lineIndex} className="border-b border-line/70">
                <Td><span className="font-medium">{l.name}</span><span className="block text-2xs text-ink-3">{l.sku}</span></Td>
                <Td align="right" className="tabular">{qty(l.invoicedMilli, l.unit)}</Td>
                <Td align="right" className="tabular text-ink-2">{l.dispatchedMilli ? qty(l.dispatchedMilli, l.unit) : '—'}</Td>
                <Td align="right">{l.remainingMilli ? <QtyInput aria-label={`Load ${l.name}`} className="ml-auto w-28" value={qtys[l.lineIndex] ?? null} onChange={(q) => setQtys((x) => ({ ...x, [l.lineIndex]: q != null ? Math.min(q, l.remainingMilli) : null }))} /> : <Badge tone="positive">sent</Badge>}</Td>
              </tr>
            ))}</tbody>
          </Table>
          <Field label="Deliver to" optional>{(f) => <Input {...f} value={shipTo} onChange={(e) => setShipTo(e.target.value)} placeholder="Shop or site address" />}</Field>
          <TransportFields t={t} set={(p) => setT((x) => ({ ...x, ...p }))} errors={errors} />
          {!!v.data.challans.length && (
            <div>
              <p className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Earlier loads</p>
              <ul className="space-y-1 text-[13px]">{v.data.challans.map((c) => <li key={c.id} className="flex items-center gap-2"><span className="font-mono text-[12px]">{c.number}</span><Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge><span className="text-ink-3">{date(c.date)}</span></li>)}</ul>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}

function ChallanDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const c = useQuery({ queryKey: ['dispatch', 'one', id], queryFn: () => tenantApi.get<Challan>(`/dispatch/${id}`), enabled: Boolean(id) });
  const [mode, setMode] = useState<'send' | 'deliver' | 'cancel' | null>(null);
  const [t, setT] = useState<Transport>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [who, setWho] = useState('');
  const [note, setNote] = useState('');
  const x = c.data;
  useEffect(() => { if (x) setT({ vehicleNo: x.vehicleNo, transporter: x.transporter, driverName: x.driverName, driverPhone: x.driverPhone, ewayBillNo: x.ewayBillNo, lrNumber: x.lrNumber, ewayExemptReason: x.ewayExemptReason }); }, [x]);
  const act = useMutation({
    mutationFn: () => mode === 'send' ? tenantApi.post<Challan>(`/dispatch/${id}/dispatch`, t) : mode === 'deliver' ? tenantApi.post<Challan>(`/dispatch/${id}/deliver`, { receivedBy: who, note: note || undefined }) : tenantApi.post<Challan>(`/dispatch/${id}/cancel`, { reason: note }),
    onSuccess: (r) => { toast.success(`${r.number}: ${STATUS[r.status].label.toLowerCase()}`); void refresh(qc); setMode(null); setWho(''); setNote(''); setErrors({}); },
    onError: (e) => { const f = fieldErrors(e); if (f) setErrors(f); toast.error(e); },
  });
  const steps: { key: CStatus; label: string; at?: string }[] = x ? [
    { key: 'prepared', label: 'Prepared', at: x.date }, { key: 'dispatched', label: 'Left the godown', at: x.dispatchedAt }, { key: 'delivered', label: 'Delivered', at: x.deliveredAt },
  ] : [];
  return (
    <Drawer open={id !== null} onClose={onClose} width={620} title={x?.number ?? 'Challan'} subtitle={x ? `${x.customer?.name ?? ''} · against ${x.invoiceNumber}` : undefined}
      footer={x && (
        <div className="flex w-full flex-wrap items-center gap-2">
          <Link to={`/app/print/challan/${x.id}`}><Button icon={<Printer className="size-4" />}>Print challan</Button></Link>
          <span className="flex-1" />
          {can('wholesale.dispatch.manage') && ['prepared', 'dispatched'].includes(x.status) && <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setMode('cancel')}>Cancel</Button>}
          {can('wholesale.dispatch.create') && x.status === 'prepared' && <Button variant="primary" icon={<Truck className="size-4" />} onClick={() => setMode('send')}>Send out</Button>}
          {can('wholesale.dispatch.create') && x.status === 'dispatched' && <Button variant="primary" icon={<PackageCheck className="size-4" />} onClick={() => setMode('deliver')}>Delivered</Button>}
        </div>
      )}>
      {c.isLoading ? <Skeleton className="h-64" /> : c.isError ? <ErrorState error={c.error} /> : x && (
        <div className="grid gap-5">
          {x.status === 'cancelled' ? <p className="rounded-control bg-danger/10 p-3 text-[13px] text-danger">Cancelled: {x.cancelReason}</p> : (
            <ol className="grid grid-cols-3 gap-2">
              {steps.map((s, i) => {
                const done = Boolean(s.at) && (i === 0 || (i === 1 && x.status !== 'prepared') || (i === 2 && x.status === 'delivered'));
                return (
                  <li key={s.key} className={cn('rounded-control border p-2.5 text-[12.5px] transition', done ? 'border-positive/30 bg-positive/8' : 'border-line bg-sunken/40 text-ink-3')}>
                    <span className="flex items-center gap-1.5 font-medium">{done ? <CheckCircle2 className="size-3.5 text-positive" /> : <Clock className="size-3.5" />}{s.label}</span>
                    <span className="mt-0.5 block text-2xs text-ink-3">{done && s.at ? dateTime(s.at) : 'pending'}</span>
                  </li>
                );
              })}
            </ol>
          )}
          <Meta items={[
            ['Deliver to', x.shipTo || '—'], ['Vehicle', x.vehicleNo ?? '—'], ['Transporter', x.transporter ?? '—'], ['Driver', [x.driverName, x.driverPhone].filter(Boolean).join(' · ') || '—'],
            ['E-way bill', x.ewayBillNo ?? (x.ewayExemptReason ? `Not needed: ${x.ewayExemptReason}` : '—')], ['LR no.', x.lrNumber ?? '—'], ['Packages', x.packages ? `${x.packages}${x.weightKg ? ` · ${x.weightKg} kg` : ''}` : '—'],
            ...(x.receivedBy ? [['Received by', `${x.receivedBy}${x.deliveryNote ? ` — ${x.deliveryNote}` : ''}`] as [string, string]] : []),
          ]} />
          <Table>
            <thead><tr><Th>Item</Th><Th align="right">Qty</Th><Th align="right">Value</Th></tr></thead>
            <tbody>{(x.lines ?? []).map((l) => <tr key={l.lineIndex} className="border-b border-line/70"><Td className="font-medium">{l.name}</Td><Td align="right" className="tabular">{qty(l.qtyMilli, l.unit)}</Td><Td align="right" className="tabular">{money(l.valueMinor)}</Td></tr>)}</tbody>
            <tfoot><tr><Td className="font-semibold">Consignment value</Td><Td /><Td align="right" className="font-semibold tabular">{money(x.valueMinor)}</Td></tr></tfoot>
          </Table>
        </div>
      )}
      <Dialog open={mode === 'send'} onClose={() => setMode(null)} wide title="Send the load out"
        footer={<><Button onClick={() => setMode(null)}>Back</Button><Button variant="primary" loading={act.isPending} onClick={() => act.mutate()}>Mark as left</Button></>}>
        <TransportFields t={t} set={(p) => setT((y) => ({ ...y, ...p }))} errors={errors} showLoad={false} />
      </Dialog>
      <Dialog open={mode === 'deliver'} onClose={() => setMode(null)} title="Proof of delivery"
        footer={<><Button onClick={() => setMode(null)}>Back</Button><Button variant="primary" disabled={who.trim().length < 2} loading={act.isPending} onClick={() => act.mutate()}>Mark delivered</Button></>}>
        <div className="grid gap-3">
          <Field label="Received by" error={errors.receivedBy}>{(f) => <Input {...f} data-autofocus value={who} onChange={(e) => setWho(e.target.value)} placeholder="Name of the person who signed" />}</Field>
          <Field label="Note" optional>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 bags short, noted on the challan" />}</Field>
        </div>
      </Dialog>
      <Dialog open={mode === 'cancel'} onClose={() => setMode(null)} tone="danger" title="Cancel this challan?"
        footer={<><Button onClick={() => setMode(null)}>Back</Button><Button variant="danger" disabled={note.trim().length < 3} loading={act.isPending} onClick={() => act.mutate()}>Cancel challan</Button></>}>
        <p className="mb-3 text-[13px] text-ink-2">The quantities go back to the invoice&apos;s dispatch queue. Stock is not affected: it left with the invoice.</p>
        <Field label="Reason">{(f) => <Input {...f} data-autofocus value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </Dialog>
    </Drawer>
  );
}
