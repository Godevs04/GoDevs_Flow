import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Car, Clock, ExternalLink, Plus, Printer, ReceiptIndianRupee, ShieldCheck, Smartphone, Trash2, Truck, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, ProductPicker, QtyInput, SearchInput, Select, Skeleton, Tabs, qty, toast, useDebounced,
  type PartyLite, type ProductLite,
} from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type BillQuote, type PayRow } from '../restaurant/payments';
import { ADVANCE_METHODS, AdvanceChoiceField, AdvanceSummary, CancelJobDialog, TakeAdvanceDialog, type AdvanceChoice, type AdvanceFields, type AdvanceMethod } from './advances';

interface Part { productId: string; name: string; qtyMilli: number; unitPriceMinor: number }
interface Labour { productId?: string; name: string; hoursMilli: number; unitPriceMinor: number }
interface Job extends AdvanceFields {
  id: string; number: string; branchId: string; customerId?: string; customer: { name: string; phone?: string }; asset: { kind?: string; brand?: string; model?: string; serialNo?: string; registrationNo?: string; notes?: string };
  complaint: string; diagnosis?: string; technician?: string; priority: 'low' | 'normal' | 'high' | 'urgent'; status: string; promisedAt?: string; parts: Part[]; labour: Labour[]; estimateMinor: number;
  warranty: boolean; invoiceId?: string; invoiceNumber?: string; history: { status: string; at: string; by: string; note?: string }[]; overdue?: boolean; createdAt: string;
}

const FLOW: Record<string, string[]> = {
  open: ['diagnosed', 'in_progress', 'cancelled'], diagnosed: ['awaiting_parts', 'in_progress', 'cancelled'], awaiting_parts: ['in_progress', 'cancelled'],
  in_progress: ['awaiting_parts', 'ready', 'cancelled'], ready: ['in_progress', 'cancelled'], delivered: [], cancelled: [],
};
const LABEL: Record<string, string> = { open: 'Received', diagnosed: 'Diagnosed', awaiting_parts: 'Awaiting parts', in_progress: 'In repair', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' };
const COL_TONE: Record<string, string> = { open: 'bg-sky-400/10', diagnosed: 'bg-indigo-400/10', awaiting_parts: 'bg-amber-400/10', in_progress: 'bg-violet-400/10', ready: 'bg-emerald-400/10' };
const PRIORITY: Record<string, 'neutral' | 'info' | 'warning' | 'danger'> = { low: 'neutral', normal: 'info', high: 'warning', urgent: 'danger' };
const BOARD = ['open', 'diagnosed', 'awaiting_parts', 'in_progress', 'ready'];

const assetLine = (a: Job['asset']) => [a.brand, a.model, a.registrationNo ?? a.serialNo].filter(Boolean).join(' · ') || a.kind || '—';

export function JobsPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const industry = useTenant((s) => s.session?.organization.industry);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'board' | 'closed'>('board');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['jobs', branchId, dq, view],
    queryFn: () => tenantApi.get<{ items: Job[]; counts: Record<string, number> }>('/jobs', { branchId: branchId ?? undefined, q: dq, status: view === 'board' ? BOARD.join(',') : 'delivered,cancelled', limit: 200 }),
    refetchInterval: 60_000,
  });
  const items = list.data?.items ?? [];
  const counts = list.data?.counts ?? {};
  const AssetIcon = industry === 'automobile' ? Car : Smartphone;
  return (
    <>
      <PageHeader title="Job cards" description="Every device or vehicle that comes in: diagnosis, parts, labour, promised time and delivery with a GST invoice. Warranty is detected from the serial number we sold."
        meta={<>{!!items.filter((j) => j.overdue).length && <Badge tone="danger"><AlertTriangle className="size-3" />{items.filter((j) => j.overdue).length} past promised time</Badge>}<Badge tone="accent">{counts.ready ?? 0} ready for pickup</Badge></>}
        actions={can('services.job.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New job card</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={view} onChange={setView} items={[{ value: 'board', label: 'Workshop', count: BOARD.reduce((a, s) => a + (counts[s] ?? 0), 0) }, { value: 'closed', label: 'Delivered & cancelled', count: (counts.delivered ?? 0) + (counts.cancelled ?? 0) }]} />
        <SearchInput value={q} onChange={setQ} placeholder="Job, customer, phone, serial, reg. no." />
      </div>
      {list.isLoading ? <div className="grid grid-cols-1 gap-3 lg:grid-cols-5">{BOARD.map((s) => <Skeleton key={s} className="h-80 rounded-panel" />)}</div>
        : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel>
        : view === 'closed' ? (
          <Panel flush>
            {!items.length ? <EmptyState title="No closed jobs" /> : (
              <ul className="divide-y divide-line">{items.map((j) => (
                <li key={j.id}><button onClick={() => setOpenId(j.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] hover:bg-brand-soft/40">
                  <span className="w-32 font-mono text-2xs text-ink-3">{j.number}</span><span className="flex-1"><b className="font-medium">{j.customer.name}</b> · {assetLine(j.asset)}</span>
                  <span className="text-ink-3">{j.invoiceNumber ?? ''}</span><Badge tone={j.status === 'delivered' ? 'positive' : 'neutral'}>{LABEL[j.status]}</Badge>
                </button></li>
              ))}</ul>
            )}
          </Panel>
        ) : !items.length && !q ? (
          <Panel><EmptyState icon={<Wrench className="size-6" />} title="Workshop is clear" body="Open a job card when a customer drops off a device or vehicle." action={can('services.job.create') && <Button variant="primary" onClick={() => setCreating(true)}>New job card</Button>} /></Panel>
        ) : (
          <div className="grid grid-cols-1 gap-3 overflow-x-auto pb-2 lg:grid-cols-5">
            {BOARD.map((s) => {
              const col = items.filter((j) => j.status === s);
              return (
                <section key={s} className={cn('glass flex min-h-[340px] min-w-[220px] flex-col rounded-panel', COL_TONE[s])}>
                  <h2 className="flex items-center justify-between px-3 py-2.5 text-[12.5px] font-semibold">{LABEL[s]}<Badge>{col.length}</Badge></h2>
                  <div className="flex-1 space-y-2 px-2 pb-2">
                    <AnimatePresence>
                      {col.map((j) => (
                        <motion.button key={j.id} layout layoutId={j.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} onClick={() => setOpenId(j.id)}
                          className={cn('w-full rounded-control border bg-solid p-2.5 text-left transition hover:border-ink-3/60', j.overdue ? 'border-danger/50' : 'border-white')}>
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-mono text-2xs text-ink-3">{j.number}</span>
                            <span className="flex gap-1">{j.warranty && <Badge tone="positive"><ShieldCheck className="size-3" />warranty</Badge>}{j.priority !== 'normal' && <Badge tone={PRIORITY[j.priority]}>{j.priority}</Badge>}</span>
                          </div>
                          <p className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold"><AssetIcon className="size-3.5 shrink-0 text-ink-3" /><span className="truncate">{assetLine(j.asset)}</span></p>
                          <p className="truncate text-[12px] text-ink-2">{j.customer.name}</p>
                          <p className="mt-1 line-clamp-2 text-[12px] text-ink-3">{j.complaint}</p>
                          <div className="mt-1.5 flex items-center justify-between text-2xs">
                            <span className={cn('flex items-center gap-0.5', j.overdue ? 'font-semibold text-danger' : 'text-ink-3')}><Clock className="size-3" />{j.promisedAt ? dateTime(j.promisedAt) : 'no promise'}</span>
                            <span className="font-semibold tabular">{money(j.estimateMinor)}</span>
                          </div>
                          {j.technician && <p className="mt-0.5 text-2xs text-violet">{j.technician}</p>}
                        </motion.button>
                      ))}
                    </AnimatePresence>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      <NewJob open={creating} onClose={() => setCreating(false)} branchId={branchId} onCreated={setOpenId} />
      <JobDrawer id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function useTechnicians() {
  const can = useCan();
  return useQuery({ queryKey: ['employees', 'names'], queryFn: () => tenantApi.get<{ items: { id: string; name: string }[] }>('/employees', { limit: 200 }), enabled: can('hrm.employee.view'), staleTime: 300_000 });
}

function NewJob({ open, onClose, branchId, onCreated }: { open: boolean; onClose: () => void; branchId: string | null; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const industry = useTenant((s) => s.session?.organization.industry);
  const techs = useTechnicians();
  const vehicle = industry === 'automobile';
  const blank = { name: '', phone: '', kind: vehicle ? 'Car' : '', brand: '', model: '', serialNo: '', registrationNo: '', notes: '', complaint: '', technician: '', priority: 'normal', promisedAt: '', advance: null as number | null, advanceMethod: 'cash' as AdvanceMethod };
  const [f, setF] = useState(blank);
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: () => tenantApi.post<Job>('/jobs', {
      branchId, customerId: customer?.id, customer: customer ? undefined : { name: f.name || undefined, phone: f.phone || undefined },
      asset: { kind: f.kind || undefined, brand: f.brand || undefined, model: f.model || undefined, serialNo: f.serialNo || undefined, registrationNo: f.registrationNo || undefined, notes: f.notes || undefined },
      complaint: f.complaint, technician: f.technician || undefined, priority: f.priority, promisedAt: f.promisedAt ? new Date(f.promisedAt).toISOString() : undefined, advanceMinor: f.advance ?? 0, advanceMethod: f.advanceMethod,
    }),
    onSuccess: (j) => {
      toast.success(`${j.number} opened${j.warranty ? ' — under warranty' : ''}`);
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      setF(blank); setCustomer(null); setErrors({});
      onClose();
      onCreated(j.id);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  return (
    <Drawer open={open} onClose={onClose} width={600} title="New job card" subtitle="Print or share the job number as the customer's receipt."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!branchId} loading={create.isPending} onClick={() => create.mutate()}>Open job</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        {can('crm.customer.view') && <Field label="Existing customer" optional className="col-span-2" hint="Or type a new name and phone below">{(p) => <PartyPicker kind="customers" id={p.id} value={customer} onChange={setCustomer} />}</Field>}
        {!customer && <>
          <Field label="Customer name" error={errors['customer.name'] ?? errors.customer}>{(p) => <Input {...p} value={f.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
          <Field label="Phone" optional hint="Saves the customer">{(p) => <Input {...p} inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        </>}
        <Field label={vehicle ? 'Vehicle type' : 'Device type'} optional>{(p) => <Input {...p} value={f.kind} onChange={(e) => set({ kind: e.target.value })} placeholder={vehicle ? 'Car, bike' : 'Phone, laptop, AC'} />}</Field>
        <Field label="Brand" optional>{(p) => <Input {...p} value={f.brand} onChange={(e) => set({ brand: e.target.value })} />}</Field>
        <Field label="Model" optional>{(p) => <Input {...p} value={f.model} onChange={(e) => set({ model: e.target.value })} />}</Field>
        {vehicle
          ? <Field label="Registration no." optional>{(p) => <Input {...p} className="uppercase" value={f.registrationNo} onChange={(e) => set({ registrationNo: e.target.value })} placeholder="TN 37 AB 1234" />}</Field>
          : <Field label="Serial / IMEI" optional hint="Warranty is checked automatically">{(p) => <Input {...p} className="font-mono uppercase" value={f.serialNo} onChange={(e) => set({ serialNo: e.target.value })} />}</Field>}
        <Field label="Complaint" className="col-span-2" error={errors.complaint}>{(p) => <Input {...p} value={f.complaint} onChange={(e) => set({ complaint: e.target.value })} placeholder="What the customer reports" />}</Field>
        <Field label="Condition / accessories" optional className="col-span-2">{(p) => <Input {...p} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Scratches on back, charger included…" />}</Field>
        <Field label="Technician" optional>{(p) => <><Input {...p} list="techs" value={f.technician} onChange={(e) => set({ technician: e.target.value })} /><datalist id="techs">{techs.data?.items.map((t) => <option key={t.id} value={t.name} />)}</datalist></>}</Field>
        <Field label="Priority">{(p) => <Select {...p} value={f.priority} onChange={(e) => set({ priority: e.target.value })}>{Object.keys(PRIORITY).map((x) => <option key={x} value={x}>{x}</option>)}</Select>}</Field>
        <Field label="Promised by" optional>{(p) => <Input {...p} type="datetime-local" value={f.promisedAt} onChange={(e) => set({ promisedAt: e.target.value })} />}</Field>
        {can('pos.sale.create') && <Field label="Advance received" optional hint="Posted as a receipt; adjusted on the invoice">{(p) => <MoneyInput {...p} value={f.advance} onChange={(v) => set({ advance: v })} />}</Field>}
        {can('pos.sale.create') && !!f.advance && <Field label="Advance paid by">{(p) => <Select {...p} value={f.advanceMethod} onChange={(e) => set({ advanceMethod: e.target.value as AdvanceMethod })}>{ADVANCE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>}</Field>}
      </div>
    </Drawer>
  );
}

function JobDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const techs = useTechnicians();
  const res = useQuery({ queryKey: ['job', id], queryFn: () => tenantApi.get<{ job: Job; history: { id: string; number: string; createdAt: string; complaint: string; status: string; invoiceNumber?: string }[] }>(`/jobs/${id}`), enabled: Boolean(id) });
  const j = res.data?.job;
  const [parts, setParts] = useState<(Part & { product?: ProductLite | null })[]>([]);
  const [labour, setLabour] = useState<(Omit<Labour, 'unitPriceMinor'> & { unitPriceMinor: number | null })[]>([]);
  const [diagnosis, setDiagnosis] = useState('');
  const [technician, setTechnician] = useState('');
  const [dirty, setDirty] = useState(false);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [dialog, setDialog] = useState<'advance' | 'cancel' | null>(null);
  useEffect(() => {
    if (!j) return;
    setParts(j.parts.map((p) => ({ ...p, productId: String(p.productId) })));
    setLabour(j.labour.map((l) => ({ ...l })));
    setDiagnosis(j.diagnosis ?? '');
    setTechnician(j.technician ?? '');
    setDirty(false);
  }, [j]);
  const refresh = () => (qc.invalidateQueries({ queryKey: ['job', id] }), qc.invalidateQueries({ queryKey: ['jobs'] }));
  const save = useMutation({
    mutationFn: () => tenantApi.patch(`/jobs/${id}`, {
      diagnosis: diagnosis || undefined, technician: technician || undefined,
      parts: parts.filter((p) => p.productId && p.qtyMilli).map((p) => ({ productId: p.productId, qtyMilli: p.qtyMilli, unitPriceMinor: p.unitPriceMinor })),
      labour: labour.filter((l) => l.name.trim().length >= 2).map((l) => ({ productId: l.productId, name: l.name, hoursMilli: l.hoursMilli, unitPriceMinor: l.unitPriceMinor ?? 0 })),
    }),
    onSuccess: () => (toast.success('Job updated'), refresh()),
    onError: toast.error,
  });
  const move = useMutation({
    mutationFn: (status: string) => tenantApi.post(`/jobs/${id}/status`, { status }),
    onSuccess: (_d, s) => (toast.success(`Moved to ${LABEL[s]}`), refresh()),
    onError: toast.error,
  });
  const editable = j && !['delivered', 'cancelled'].includes(j.status) && can('services.job.edit');
  const total = parts.reduce((a, p) => a + Math.round((p.unitPriceMinor * p.qtyMilli) / 1000), 0) + labour.reduce((a, l) => a + Math.round(((l.unitPriceMinor ?? 0) * l.hoursMilli) / 1000), 0);
  return (
    <Drawer open={Boolean(id)} onClose={onClose} width={760} title={j ? `${j.number} · ${j.customer.name}` : 'Job card'} subtitle={j ? `${assetLine(j.asset)} · opened ${dateTime(j.createdAt)}` : undefined}
      footer={j && <>
        {editable && FLOW[j.status]!.includes('cancelled') && <Button variant="danger" className="mr-auto" onClick={() => setDialog('cancel')}>Cancel job</Button>}
        <Link to={`/app/jobs/${j.id}/print`}><Button icon={<Printer className="size-4" />}>Print</Button></Link>
        {!['delivered', 'cancelled'].includes(j.status) && can('pos.sale.create') && <Button icon={<ReceiptIndianRupee className="size-4" />} onClick={() => setDialog('advance')}>Take advance</Button>}
        {can('electronics.claim.create') && j.asset.serialNo && j.status !== 'cancelled' && <Link to={`/app/claims?new=1&serial=${encodeURIComponent(j.asset.serialNo)}&job=${j.id}`}><Button>Claim from supplier</Button></Link>}
        {editable && FLOW[j.status]!.filter((s) => s !== 'cancelled').map((s) => <Button key={s} disabled={dirty} onClick={() => move.mutate(s)}>{LABEL[s]}</Button>)}
        {j.status === 'ready' && can('pos.sale.create') && <Button variant="primary" icon={<Truck className="size-4" />} disabled={dirty} onClick={() => setDeliverOpen(true)}>Deliver & bill</Button>}
        {dirty && <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button>}
        {j.invoiceId && <Link to={`/app/sales/${j.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Invoice {j.invoiceNumber}</Button></Link>}
      </>}>
      {res.isLoading ? <Skeleton className="h-72" /> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : j && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="brand">{LABEL[j.status]}</Badge><Badge tone={PRIORITY[j.priority]}>{j.priority}</Badge>
            {j.warranty && <Badge tone="positive"><ShieldCheck className="size-3" />Under warranty — parts billed at zero</Badge>}
            {j.promisedAt && <Badge tone={j.overdue ? 'danger' : 'neutral'}><Clock className="size-3" />Promised {dateTime(j.promisedAt)}</Badge>}
            {!!j.advanceMinor && <Badge tone="accent">Advance {money(j.advanceMinor)}</Badge>}
            {j.cancelReason && <Badge tone="danger">Cancelled: {j.cancelReason}</Badge>}
          </div>
          <AdvanceSummary item={j} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-control bg-sunken/60 p-3 text-[13px]"><p className="text-2xs font-semibold text-ink-3 uppercase">Complaint</p><p>{j.complaint}</p>{j.asset.notes && <p className="mt-1 text-[12px] text-ink-3">Condition: {j.asset.notes}</p>}</div>
            <div className="grid gap-2">
              <Field label="Diagnosis">{(p) => <Input {...p} disabled={!editable} value={diagnosis} onChange={(e) => (setDiagnosis(e.target.value), setDirty(true))} placeholder="What's wrong" />}</Field>
              <Field label="Technician">{(p) => <><Input {...p} disabled={!editable} list="techs-d" value={technician} onChange={(e) => (setTechnician(e.target.value), setDirty(true))} /><datalist id="techs-d">{techs.data?.items.map((t) => <option key={t.id} value={t.name} />)}</datalist></>}</Field>
            </div>
          </div>
          <section>
            <h3 className="mb-2 text-[13px] font-semibold">Parts</h3>
            {!parts.length && <p className="text-[12.5px] text-ink-3">No parts yet. Parts leave stock when the job is delivered.</p>}
            <ul className="space-y-2">
              {parts.map((p, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_90px_120px_90px_28px] items-center gap-2">
                  {p.name && !p.product ? <div className="truncate rounded-control border border-line bg-sunken/60 px-3 py-2 text-[13px]">{p.name}</div>
                    : <ProductPicker value={p.product ?? null} placeholder="Spare part" onChange={(x) => (setParts(parts.map((y, k) => (k === i ? { ...y, product: x, productId: x?.id ?? '', name: '', unitPriceMinor: x?.salePriceMinor ?? 0 } : y))), setDirty(true))} />}
                  <QtyInput aria-label="Quantity" value={p.qtyMilli} onChange={(v) => (setParts(parts.map((y, k) => (k === i ? { ...y, qtyMilli: v ?? 0 } : y))), setDirty(true))} />
                  <MoneyInput aria-label="Price" disabled={!editable || !can('catalog.price.edit')} value={p.unitPriceMinor} onChange={(v) => (setParts(parts.map((y, k) => (k === i ? { ...y, unitPriceMinor: v ?? 0 } : y))), setDirty(true))} />
                  <span className="text-right text-[12.5px] tabular">{money(Math.round((p.unitPriceMinor * p.qtyMilli) / 1000))}</span>
                  {editable ? <button aria-label="Remove part" className="text-ink-3 hover:text-danger" onClick={() => (setParts(parts.filter((_, k) => k !== i)), setDirty(true))}><Trash2 className="size-4" /></button> : <span />}
                </li>
              ))}
            </ul>
            {editable && <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setParts([...parts, { productId: '', name: '', qtyMilli: 1000, unitPriceMinor: 0, product: null }])}>Add part</Button>}
          </section>
          <section>
            <h3 className="mb-2 text-[13px] font-semibold">Labour</h3>
            <ul className="space-y-2">
              {labour.map((l, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_90px_120px_90px_28px] items-center gap-2">
                  <Input aria-label="Labour description" disabled={!editable} value={l.name} placeholder="General service, wiring…" onChange={(e) => (setLabour(labour.map((y, k) => (k === i ? { ...y, name: e.target.value } : y))), setDirty(true))} />
                  <QtyInput aria-label="Hours" unit="h" value={l.hoursMilli} onChange={(v) => (setLabour(labour.map((y, k) => (k === i ? { ...y, hoursMilli: v ?? 0 } : y))), setDirty(true))} />
                  <MoneyInput aria-label="Rate" disabled={!editable} value={l.unitPriceMinor} onChange={(v) => (setLabour(labour.map((y, k) => (k === i ? { ...y, unitPriceMinor: v } : y))), setDirty(true))} />
                  <span className="text-right text-[12.5px] tabular">{money(Math.round(((l.unitPriceMinor ?? 0) * l.hoursMilli) / 1000))}</span>
                  {editable ? <button aria-label="Remove labour" className="text-ink-3 hover:text-danger" onClick={() => (setLabour(labour.filter((_, k) => k !== i)), setDirty(true))}><Trash2 className="size-4" /></button> : <span />}
                </li>
              ))}
            </ul>
            {editable && <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setLabour([...labour, { name: '', hoursMilli: 1000, unitPriceMinor: null }])}>Add labour</Button>}
            <p className="mt-3 flex justify-end gap-3 text-[14px]">Estimate (before GST) <b className="tabular">{money(total)}</b></p>
          </section>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Panel title="Timeline">
              <ol className="space-y-2">{j.history.map((h, i) => <li key={i} className="flex gap-2 text-[12.5px]"><span className="mt-1 size-2 shrink-0 rounded-full bg-brand" /><span><b className="font-medium">{LABEL[h.status] ?? h.status}</b> <span className="text-ink-3">· {h.by} · {dateTime(h.at)}</span>{h.note && <span className="block text-ink-3">{h.note}</span>}</span></li>)}</ol>
            </Panel>
            <Panel title="Earlier visits">
              {!res.data!.history.length ? <p className="text-[12.5px] text-ink-3">First visit for this {j.asset.registrationNo ? 'vehicle' : 'device'}.</p> : (
                <ul className="space-y-1.5 text-[12.5px]">{res.data!.history.map((h) => <li key={h.id}><b className="font-mono text-2xs">{h.number}</b> · {date(h.createdAt)} · <span className="text-ink-2">{h.complaint}</span></li>)}</ul>
              )}
            </Panel>
          </div>
        </div>
      )}
      {j && deliverOpen && <DeliverDialog job={j} totalMinor={total} onClose={() => setDeliverOpen(false)} onDone={refresh} />}
      {j && dialog === 'advance' && <TakeAdvanceDialog path={`/jobs/${j.id}/advances`} title={`Advance for ${j.number}`} onClose={() => setDialog(null)} onDone={refresh} />}
      {j && dialog === 'cancel' && <CancelJobDialog path={`/jobs/${j.id}/status`} title={`Cancel ${j.number}`} item={j} consequence="No parts or labour are billed." onClose={() => setDialog(null)} onDone={refresh} />}
    </Drawer>
  );
}

function DeliverDialog({ job, totalMinor, onClose, onDone }: { job: Job; totalMinor: number; onClose: () => void; onDone: () => void }) {
  const partsValue = job.parts.reduce((a, p) => a + Math.round((p.unitPriceMinor * p.qtyMilli) / 1000), 0);
  const estimate = job.warranty ? totalMinor - partsValue : totalMinor;
  const quote = useBillQuote(`/jobs/${job.id}/deliver`, {});
  const q = quote.data as (BillQuote & { applyMinor?: number; dueMinor?: number; excessAdvanceMinor?: number }) | undefined;
  const due = Math.max(0, q?.dueMinor ?? q?.totalMinor ?? estimate);
  const excess = q?.excessAdvanceMinor ?? 0;
  const [excessAdvance, setExcessAdvance] = useState<AdvanceChoice>('keep');
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: due }]);
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const [key] = useState(newKey);
  const [inv, setInv] = useState<{ id: string; number: string; totalMinor: number; balanceMinor?: number } | null>(null);
  const deliver = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string; totalMinor: number; balanceMinor?: number }>(`/jobs/${job.id}/deliver`, { payments: due ? toPayments(rows, due).payments : [], excessAdvance }, { 'idempotency-key': key }),
    onSuccess: (r) => (setInv(r), toast.success(`Invoice ${r.number} created`), onDone()),
    onError: toast.error,
  });
  if (inv) {
    return (
      <Dialog open onClose={onClose} title="Delivered" footer={<><Link to={`/app/sales/${inv.id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>}>
        <div className="text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor)}</p>{!!inv.balanceMinor && <p className="text-warning">{money(inv.balanceMinor)} on the customer's account</p>}</div>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} wide title={`Deliver ${job.number}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={deliver.isPending} onClick={() => deliver.mutate()}>Deliver & create invoice</Button></>}>
      <div className="space-y-3">
        <div className="rounded-control bg-sunken/70 p-3 text-[13px]">
          <div className="flex justify-between"><span className="text-ink-3">Parts{job.warranty ? ' (warranty — zero)' : ''}</span><span className="tabular">{money(job.warranty ? 0 : partsValue)}</span></div>
          <div className="flex justify-between"><span className="text-ink-3">Labour</span><span className="tabular">{money(totalMinor - partsValue)}</span></div>
          <div className="mt-1 border-t border-line pt-1"><QuoteBreakup q={quote.data} /></div>
          {!!q?.applyMinor && <p className="mt-1 flex justify-between text-accent"><span>Advance adjusted</span><span className="tabular">− {money(q.applyMinor)}</span></p>}
          {!!q?.applyMinor && <p className="flex justify-between font-semibold"><span>Balance to collect</span><span className="tabular">{money(due)}</span></p>}
          <p className="mt-1 text-2xs text-ink-3">Anything not collected stays on the customer's account.</p>
        </div>
        {due > 0 ? <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} /> : <p className="text-[13px] text-positive">The advance covers the whole bill.</p>}
        {excess > 0 && <AdvanceChoiceField label="Advance left over after the bill" amountMinor={excess} value={excessAdvance} onChange={setExcessAdvance} />}
        <p className="text-[12px] text-ink-3">{qty(job.parts.reduce((a, p) => a + p.qtyMilli, 0))} part unit(s) will leave stock.</p>
      </div>
    </Dialog>
  );
}
