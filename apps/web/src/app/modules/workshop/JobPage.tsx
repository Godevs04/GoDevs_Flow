import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CircleSlash, ExternalLink, MessageCircle, PackageCheck, PackageMinus, Plus, Printer, ReceiptIndianRupee, Send, ShieldCheck, Trash2, Truck, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, ProductPicker, QtyInput, Select, Skeleton, qty, toast, type ProductLite,
} from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type BillQuote, type PayRow } from '../restaurant/payments';
import { AdvanceChoiceField, AdvanceSummary, CancelJobDialog, TakeAdvanceDialog, type AdvanceChoice } from '../ops/advances';
import { InspectionRow } from './BoardPage';
import { ESTIMATE, FLOW, km, Plate, STATUS_LABEL, useTechnicians, waLink, type LabourLine, type Vehicle, type Warranty, type WorkshopJob, type WorkshopSettings } from './shared';

interface JobView { job: WorkshopJob; vehicle: Vehicle; settings: WorkshopSettings; stock: Record<string, number>; products: { id: string; trackInventory?: boolean; kind: string }[]; warranties: Warranty[] }
type LabourRow = Omit<LabourLine, 'unitPriceMinor'> & { unitPriceMinor: number | null };

export function WorkshopJobPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const res = useQuery({ queryKey: ['workshop', 'job', id], queryFn: () => tenantApi.get<JobView>(`/workshop/jobs/${id}`) });
  const quote = useQuery({ queryKey: ['workshop', 'job', id, 'quote', res.data?.job.estimateMinor, res.data?.job.parts.length], queryFn: () => tenantApi.get<BillQuote>(`/workshop/jobs/${id}/quote`), enabled: Boolean(res.data && can('automobile.estimate.view')) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['workshop'] });
  const move = useMutation({ mutationFn: (status: string) => tenantApi.post(`/jobs/${id}/status`, { status }), onSuccess: (_d, s) => (toast.success(`Moved to ${STATUS_LABEL[s]}`), refresh()), onError: toast.error });
  const [deliver, setDeliver] = useState(false);
  const [dialog, setDialog] = useState<'advance' | 'cancel' | null>(null);
  if (res.isLoading) return <div className="space-y-3"><Skeleton className="h-16" /><div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]"><Skeleton className="h-[520px]" /><Skeleton className="h-[520px]" /></div></div>;
  if (res.isError) return <Panel><ErrorState error={res.error} onRetry={() => res.refetch()} /></Panel>;
  const { job: j, vehicle: v, settings, stock, warranties } = res.data!;
  const closed = ['delivered', 'cancelled'].includes(j.status);
  const editable = !closed && can('automobile.job.edit');
  // Work stages need the customer's approval, and "ready" needs every part issued (the API enforces both).
  const approved = j.estimate?.status === 'approved';
  const moves = (FLOW[j.status] ?? []).filter((s) => s !== 'cancelled' && (approved || !['awaiting_parts', 'in_progress', 'ready'].includes(s)) && (s !== 'ready' || j.parts.every((p) => p.issuedAt)));
  const est = ESTIMATE[j.estimate?.status ?? 'draft']!;
  return (
    <>
      <Link to="/app/workshop" className="mb-2 inline-flex items-center gap-1 text-[12.5px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" />Workshop bays</Link>
      <PageHeader title={`${j.number}`} description={`${v.make} ${v.model}${v.variant ? ` ${v.variant}` : ''} · ${j.customer.name}${j.customer.phone ? ` · ${j.customer.phone}` : ''} · in at ${km(j.odometerKm)}, ${dateTime(j.createdAt)}`}
        meta={<><Plate reg={v.registrationNo} /><Badge tone="brand">{STATUS_LABEL[j.status]}</Badge><Badge tone={est.tone}>{est.label}{j.estimate?.revision && j.estimate.revision > 1 ? ` · rev ${j.estimate.revision}` : ''}</Badge>{j.promisedAt && <Badge>Promised {dateTime(j.promisedAt)}</Badge>}{!!j.advanceMinor && <Badge tone="accent">Advance {money(j.advanceMinor)}</Badge>}{j.cancelReason && <Badge tone="danger">Cancelled: {j.cancelReason}</Badge>}</>}
        actions={<>
          <Link to={`/app/workshop/jobs/${j.id}/print`}><Button icon={<Printer className="size-4" />}>Print</Button></Link>
          {!closed && can('pos.sale.create') && <Button icon={<ReceiptIndianRupee className="size-4" />} onClick={() => setDialog('advance')}>Take advance</Button>}
          {editable && can('services.job.edit') && FLOW[j.status]?.includes('cancelled') && <Button variant="danger" onClick={() => setDialog('cancel')}>Cancel job</Button>}
          {editable && can('services.job.edit') && moves.map((s) => <Button key={s} loading={move.isPending && move.variables === s} onClick={() => move.mutate(s)}>{STATUS_LABEL[s]}</Button>)}
          {j.status === 'ready' && can('pos.sale.create') && <Button variant="primary" icon={<Truck className="size-4" />} onClick={() => setDeliver(true)}>Deliver & bill</Button>}
          {j.invoiceId && <Link to={`/app/sales/${j.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Invoice {j.invoiceNumber}</Button></Link>}
        </>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <EstimatePanel job={j} stock={stock} editable={editable} quote={quote.data} settings={settings} onChange={refresh} />
          <ApprovalPanel job={j} vehicle={v} quote={quote.data} onChange={refresh} />
        </div>
        <div className="space-y-4">
          <AdvanceSummary item={j} />
          <IntakePanel job={j} editable={editable} onChange={refresh} />
          {!!warranties.length && (
            <Panel title={<span className="flex items-center gap-1.5"><ShieldCheck className="size-4 text-positive" />Warranty running on this vehicle</span>}>
              <ul className="space-y-1.5 text-[12.5px]">
                {warranties.map((w, i) => <li key={i} className="flex justify-between gap-2"><span className="truncate">{w.item} <span className="text-ink-3">· {w.jobNumber}</span></span><span className="shrink-0 text-ink-3">{[w.until ? `to ${date(w.until)}` : '', w.untilKm ? km(w.untilKm) : ''].filter(Boolean).join(' / ')}</span></li>)}
              </ul>
              <p className="mt-2 text-2xs text-ink-3">Tick “warranty claim” on a part or labour line to bill it at zero.</p>
            </Panel>
          )}
          <Panel title="Timeline">
            <ol className="space-y-2">{[...j.history].reverse().map((h, i) => <li key={i} className="flex gap-2 text-[12.5px]"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" /><span><b className="font-medium">{STATUS_LABEL[h.status] ?? h.status}</b> <span className="text-ink-3">· {h.by} · {dateTime(h.at)}</span>{h.note && <span className="block text-ink-3">{h.note}</span>}</span></li>)}</ol>
          </Panel>
        </div>
      </div>
      {deliver && <DeliverDialog job={j} onClose={() => setDeliver(false)} onDone={refresh} />}
      {dialog === 'advance' && <TakeAdvanceDialog path={`/jobs/${j.id}/advances`} title={`Advance for ${j.number}`} onClose={() => setDialog(null)} onDone={refresh} />}
      {dialog === 'cancel' && <CancelJobDialog path={`/jobs/${j.id}/status`} title={`Cancel ${j.number}`} item={j} onClose={() => setDialog(null)} onDone={refresh}
        consequence={j.parts.some((p) => p.issuedAt) ? 'Issued parts go back to the stores; no labour or parts are billed.' : 'No labour or parts are billed.'} />}
    </>
  );
}

function EstimatePanel({ job: j, stock, editable, quote, settings, onChange }: { job: WorkshopJob; stock: Record<string, number>; editable: boolean; quote?: BillQuote; settings: WorkshopSettings; onChange: () => void }) {
  const techs = useTechnicians(j.branchId);
  const [adding, setAdding] = useState<{ product: ProductLite | null; qty: number | null; claim: boolean }>({ product: null, qty: 1000, claim: false });
  const [labour, setLabour] = useState<LabourRow[]>([]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setLabour(j.labour.map((l) => ({ ...l }))); setDirty(false); }, [j]);
  const addPart = useMutation({
    mutationFn: () => tenantApi.post(`/workshop/jobs/${j.id}/parts`, { productId: adding.product!.id, qtyMilli: adding.qty, warrantyCovered: adding.claim }),
    onSuccess: () => (setAdding({ product: null, qty: 1000, claim: false }), onChange()), onError: toast.error,
  });
  const partAction = useMutation({
    mutationFn: ({ i, action }: { i: number; action: 'issue' | 'return' | 'remove' }) => (action === 'remove' ? tenantApi.del(`/workshop/jobs/${j.id}/parts/${i}`) : tenantApi.post(`/workshop/jobs/${j.id}/parts/${i}/${action}`)),
    onSuccess: (_d, v) => (toast.success(v.action === 'issue' ? 'Issued from stores' : v.action === 'return' ? 'Returned to stores' : 'Removed'), onChange()), onError: toast.error,
  });
  const saveLabour = useMutation({
    mutationFn: () => tenantApi.patch(`/workshop/jobs/${j.id}`, { labour: labour.filter((l) => l.name.trim().length >= 2).map((l) => ({ productId: l.productId, name: l.name, hoursMilli: l.hoursMilli, unitPriceMinor: l.unitPriceMinor ?? 0, technicianId: l.technicianId || undefined, warrantyCovered: Boolean(l.warrantyCovered), warrantyMonths: l.warrantyMonths || undefined, warrantyKm: l.warrantyKm || undefined })) }),
    onSuccess: () => (toast.success('Labour saved'), onChange()), onError: toast.error,
  });
  const set = (i: number, p: Partial<LabourRow>) => (setLabour(labour.map((x, k) => (k === i ? { ...x, ...p } : x))), setDirty(true));
  const canIssue = ['in_progress', 'awaiting_parts'].includes(j.status) && j.estimate?.status === 'approved';
  const line = (q: number, p: number) => Math.round((q * p) / 1000);
  return (
    <Panel title="Estimate" actions={<span className="text-[12px] text-ink-3">Parts move out of stock when the job is invoiced</span>}>
      <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Spare parts</h3>
      {!j.parts.length ? <p className="py-2 text-[12.5px] text-ink-3">No parts on the estimate.</p> : (
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-2xs text-ink-3 uppercase"><th className="py-1 font-semibold">Part</th><th className="w-20 text-right font-semibold">Qty</th><th className="w-24 text-right font-semibold">Rate</th><th className="w-24 text-right font-semibold">Amount</th><th className="w-40 text-right font-semibold">Stores</th></tr></thead>
          <tbody>
            {j.parts.map((p, i) => {
              const free = stock[String(p.productId)];
              return (
                <tr key={i} className="border-t border-line">
                  <td className="py-1.5"><span className="font-medium">{p.name}</span>
                    <span className="block text-2xs text-ink-3">{p.warrantyCovered ? <span className="font-semibold text-positive">Warranty claim — billed at zero</span> : p.warrantyMonths || p.warrantyKm ? `Warranty ${[p.warrantyMonths ? `${p.warrantyMonths} mo` : '', p.warrantyKm ? km(p.warrantyKm) : ''].filter(Boolean).join(' / ')}` : ''}</span></td>
                  <td className="text-right tabular">{qty(p.qtyMilli)}</td>
                  <td className="text-right tabular">{money(p.unitPriceMinor)}</td>
                  <td className={cn('text-right tabular', p.warrantyCovered && 'text-ink-3 line-through')}>{money(line(p.qtyMilli, p.unitPriceMinor))}</td>
                  <td className="text-right">
                    {p.issuedAt ? (
                      <span className="inline-flex items-center gap-1"><Badge tone="positive"><PackageCheck className="size-3" />Issued</Badge>
                        {editable && <button aria-label={`Return ${p.name} to stores`} title="Return to stores" className="rounded p-1 text-ink-3 hover:text-warning" onClick={() => partAction.mutate({ i, action: 'return' })}><Undo2 className="size-3.5" /></button>}</span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        {free != null && <span className={cn('text-2xs', free < p.qtyMilli ? 'font-semibold text-danger' : 'text-ink-3')}>{qty(Math.max(0, free))} free</span>}
                        {editable && canIssue && <Button size="sm" icon={<PackageMinus className="size-3.5" />} onClick={() => partAction.mutate({ i, action: 'issue' })}>Issue</Button>}
                        {editable && <button aria-label={`Remove ${p.name}`} className="rounded p-1 text-ink-3 hover:text-danger" onClick={() => partAction.mutate({ i, action: 'remove' })}><Trash2 className="size-3.5" /></button>}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {editable && j.status !== 'ready' && (
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_90px_auto_auto] items-center gap-2">
          <ProductPicker value={adding.product} onChange={(p) => setAdding({ ...adding, product: p })} placeholder="Add a spare part (name, SKU, barcode)" />
          <QtyInput aria-label="Quantity" value={adding.qty} onChange={(q) => setAdding({ ...adding, qty: q })} />
          <Checkbox label="Warranty claim" checked={adding.claim} onChange={(e) => setAdding({ ...adding, claim: e.target.checked })} />
          <Button icon={<Plus className="size-4" />} disabled={!adding.product || !adding.qty} loading={addPart.isPending} onClick={() => addPart.mutate()}>Add</Button>
        </div>
      )}
      <h3 className="mt-5 mb-1.5 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Labour</h3>
      {!labour.length && <p className="py-1 text-[12.5px] text-ink-3">No labour on the estimate.</p>}
      <ul className="space-y-2">
        {labour.map((l, i) => (
          <li key={i} className="rounded-control border border-line bg-solid p-2">
            <div className="grid grid-cols-[minmax(0,1fr)_150px_80px_110px_90px_24px] items-center gap-2">
              <Input aria-label="Labour description" disabled={!editable} value={l.name} placeholder="Brake overhaul, wheel alignment…" onChange={(e) => set(i, { name: e.target.value })} />
              <Select aria-label="Technician" disabled={!editable} value={l.technicianId ?? ''} onChange={(e) => set(i, { technicianId: e.target.value || undefined })}>
                <option value="">Technician…</option>{techs.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
              <QtyInput aria-label="Hours" unit="h" value={l.hoursMilli} onChange={(h) => set(i, { hoursMilli: h ?? 0 })} />
              <MoneyInput aria-label="Rate per hour" value={l.unitPriceMinor} onChange={(m) => set(i, { unitPriceMinor: m })} />
              <span className={cn('text-right text-[12.5px] tabular', l.warrantyCovered && 'text-ink-3 line-through')}>{money(line(l.hoursMilli, l.unitPriceMinor ?? 0))}</span>
              {editable ? <button aria-label="Remove labour" className="text-ink-3 hover:text-danger" onClick={() => (setLabour(labour.filter((_, k) => k !== i)), setDirty(true))}><Trash2 className="size-4" /></button> : <span />}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[12px] text-ink-3">
              <Checkbox label="Warranty claim (no charge)" disabled={!editable} checked={Boolean(l.warrantyCovered)} onChange={(e) => set(i, { warrantyCovered: e.target.checked })} />
              <label className="flex items-center gap-1">Warranty given <Input aria-label="Warranty months" disabled={!editable} className="h-7 w-14" inputMode="numeric" value={l.warrantyMonths ?? ''} onChange={(e) => set(i, { warrantyMonths: Number(e.target.value.replace(/\D/g, '')) || undefined })} /> months</label>
              <label className="flex items-center gap-1"><Input aria-label="Warranty km" disabled={!editable} className="h-7 w-20" inputMode="numeric" value={l.warrantyKm ?? ''} onChange={(e) => set(i, { warrantyKm: Number(e.target.value.replace(/\D/g, '')) || undefined })} /> km</label>
            </div>
          </li>
        ))}
      </ul>
      {editable && (
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => (setLabour([...labour, { name: '', hoursMilli: 1000, unitPriceMinor: settings.labourRateMinor, warrantyMonths: settings.labourWarrantyMonths, warrantyKm: settings.labourWarrantyKm }]), setDirty(true))}>Add labour</Button>
          {dirty && <Button size="sm" variant="primary" loading={saveLabour.isPending} onClick={() => saveLabour.mutate()}>Save labour</Button>}
        </div>
      )}
      <div className="mt-4 grid grid-cols-1 gap-4 border-t border-line pt-3 sm:grid-cols-2">
        <div className="text-[12.5px] text-ink-3">
          <p>Labour hours: <b className="text-ink">{qty(j.labour.reduce((a, l) => a + l.hoursMilli, 0))} h</b></p>
          <p>Parts issued: <b className="text-ink">{j.parts.filter((p) => p.issuedAt).length} of {j.parts.length}</b></p>
          {j.estimate?.approvedMinor != null && <p>Approved amount (before GST): <b className="text-ink">{money(j.estimate.approvedMinor)}</b></p>}
        </div>
        <div><div className="mb-1 flex justify-between text-[13px]"><span className="text-ink-3">Estimate before GST</span><b className="tabular">{money(j.estimateMinor)}</b></div><QuoteBreakup q={quote} label="Estimate with GST" /></div>
      </div>
    </Panel>
  );
}

function ApprovalPanel({ job: j, vehicle: v, quote, onChange }: { job: WorkshopJob; vehicle: Vehicle; quote?: BillQuote; onChange: () => void }) {
  const can = useCan();
  const [decide, setDecide] = useState<'approve' | 'reject' | null>(null);
  const [by, setBy] = useState(j.customer.name);
  const [via, setVia] = useState('phone');
  const [note, setNote] = useState('');
  const act = useMutation({
    mutationFn: (action: string) => tenantApi.post(`/workshop/jobs/${j.id}/estimate`, { action, decidedBy: action === 'approve' || action === 'reject' ? by : undefined, via: action === 'approve' || action === 'reject' ? via : undefined, note: note || undefined }),
    onSuccess: (_d, a) => (toast.success({ send: 'Estimate sent', approve: 'Approval recorded', reject: 'Rejection recorded', revise: 'Estimate reopened for revision' }[a] ?? 'Saved'), setDecide(null), setNote(''), onChange()),
    onError: toast.error,
  });
  const st = j.estimate?.status ?? 'draft';
  const closed = ['delivered', 'cancelled'].includes(j.status);
  const lines = [...j.parts.map((p) => `• ${p.name} × ${p.qtyMilli / 1000}: ${p.warrantyCovered ? 'warranty' : money(Math.round((p.qtyMilli * p.unitPriceMinor) / 1000))}`), ...j.labour.map((l) => `• ${l.name}: ${l.warrantyCovered ? 'warranty' : money(Math.round((l.hoursMilli * l.unitPriceMinor) / 1000))}`)];
  const wa = waLink(j.customer.phone, `Estimate for ${v.registrationNo} (${v.make} ${v.model}), job ${j.number}:\n${lines.join('\n')}\nTotal ${quote ? `${money(quote.totalMinor)} incl. GST` : `${money(j.estimateMinor)} + GST`}.\nPlease reply to approve.`);
  return (
    <Panel title="Customer approval" actions={<Badge tone={ESTIMATE[st]!.tone}>{ESTIMATE[st]!.label}</Badge>}>
      <div className="flex flex-wrap items-center gap-2">
        {!closed && st === 'draft' && can('automobile.job.edit') && <Button variant="primary" icon={<Send className="size-4" />} loading={act.isPending} onClick={() => act.mutate('send')}>Send estimate to customer</Button>}
        {!closed && st === 'sent' && can('automobile.estimate.approve') && <>
          <Button variant="primary" icon={<Check className="size-4" />} onClick={() => setDecide('approve')}>Record approval</Button>
          <Button variant="danger" icon={<X className="size-4" />} onClick={() => setDecide('reject')}>Record rejection</Button>
        </>}
        {!closed && ['sent', 'rejected', 'approved'].includes(st) && can('automobile.job.edit') && <Button icon={<CircleSlash className="size-4" />} onClick={() => act.mutate('revise')}>Revise estimate</Button>}
        {wa && st !== 'approved' && <a href={wa} target="_blank" rel="noreferrer"><Button icon={<MessageCircle className="size-4" />}>Share on WhatsApp</Button></a>}
      </div>
      {st === 'draft' && <p className="mt-2 text-[12.5px] text-ink-3">Add parts and labour, then send the estimate. Work can start only after the customer approves it.</p>}
      {st === 'approved' && <p className="mt-2 text-[12.5px] text-positive">Approved by {j.estimate.decidedBy} via {j.estimate.via?.replace('_', ' ')} on {dateTime(j.estimate.decidedAt)} for {money(j.estimate.approvedMinor)} before GST. Adding work above this amount needs approval again.</p>}
      {st === 'rejected' && <p className="mt-2 text-[12.5px] text-danger">Declined by {j.estimate.decidedBy}: {j.estimate.note}</p>}
      {!!j.estimate?.log?.length && (
        <ol className="mt-3 space-y-1 border-t border-line pt-2 text-[12px]">
          {[...j.estimate.log].reverse().map((l, i) => <li key={i} className="flex justify-between gap-2"><span><b className="font-medium capitalize">{l.action.replace('_', ' ')}</b> <span className="text-ink-3">· {l.by}{l.note ? ` · ${l.note}` : ''}</span></span><span className="shrink-0 text-ink-3 tabular">{l.amountMinor != null ? money(l.amountMinor) : ''} · {dateTime(l.at)}</span></li>)}
        </ol>
      )}
      <Dialog open={Boolean(decide)} onClose={() => setDecide(null)} title={decide === 'approve' ? 'Record customer approval' : 'Record rejection'}
        footer={<><Button onClick={() => setDecide(null)}>Cancel</Button><Button variant={decide === 'approve' ? 'primary' : 'danger'} loading={act.isPending} onClick={() => act.mutate(decide!)}>{decide === 'approve' ? `Approve ${money(j.estimateMinor)}` : 'Record rejection'}</Button></>}>
        <div className="grid gap-3">
          <Field label="Decided by">{(p) => <Input {...p} value={by} onChange={(e) => setBy(e.target.value)} />}</Field>
          <Field label="How">{(p) => <Select {...p} value={via} onChange={(e) => setVia(e.target.value)}>{['in_person', 'phone', 'whatsapp', 'sms', 'email'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</Select>}</Field>
          <Field label="Note" optional={decide === 'approve'}>{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder={decide === 'approve' ? 'e.g. Approved except wheel alignment' : 'Why the customer declined'} />}</Field>
        </div>
      </Dialog>
    </Panel>
  );
}

function IntakePanel({ job: j, editable, onChange }: { job: WorkshopJob; editable: boolean; onChange: () => void }) {
  const techs = useTechnicians(j.branchId);
  const [f, setF] = useState(() => init(j));
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setF(init(j)); setDirty(false); }, [j]);
  const up = (p: Partial<typeof f>) => (setF({ ...f, ...p }), setDirty(true));
  const save = useMutation({
    mutationFn: () => tenantApi.patch(`/workshop/jobs/${j.id}`, {
      complaints: f.complaints.filter((c) => c.text.trim().length >= 2), inspection: f.inspection, diagnosis: f.diagnosis || undefined, technicianIds: f.techIds,
      insurance: f.insurance.claimNo || f.insurance.insurer ? { ...f.insurance, approvedMinor: f.insurance.approvedMinor ?? undefined, status: f.insurance.status || undefined } : undefined,
      nextService: f.nextDate || f.nextKm ? { dueDate: f.nextDate || undefined, dueKm: Number(f.nextKm) || undefined } : undefined,
    }),
    onSuccess: () => (toast.success('Job updated'), onChange()), onError: toast.error,
  });
  return (
    <Panel title="Intake & inspection" actions={dirty && editable && <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
      <Meta items={[['Odometer in', km(j.odometerKm)], ['Fuel', j.fuelLevel?.replace('_', ' ') ?? '—']]} />
      <h3 className="mt-3 mb-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Complaints</h3>
      <ul className="space-y-1">
        {f.complaints.map((c, i) => <li key={i}><Checkbox disabled={!editable} label={<span className={cn(c.resolved && 'text-ink-3 line-through')}>{c.text}</span>} checked={c.resolved} onChange={(e) => up({ complaints: f.complaints.map((x, k) => (k === i ? { ...x, resolved: e.target.checked } : x)) })} /></li>)}
      </ul>
      {editable && <Input aria-label="Add complaint" className="mt-1.5 h-8" placeholder="Add a complaint and press Enter" onKeyDown={(e) => { const t = e.currentTarget.value.trim(); if (e.key === 'Enter' && t.length >= 2) { up({ complaints: [...f.complaints, { text: t, resolved: false }] }); e.currentTarget.value = ''; } }} />}
      <Field label="Diagnosis" className="mt-3">{(p) => <Input {...p} disabled={!editable} value={f.diagnosis} onChange={(e) => up({ diagnosis: e.target.value })} placeholder="Findings after inspection" />}</Field>
      <h3 className="mt-3 mb-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Inspection</h3>
      {!f.inspection.length ? <p className="text-[12px] text-ink-3">No inspection recorded.</p> : <ul className="divide-y divide-line">{f.inspection.map((r, i) => <InspectionRow key={r.item} disabled={!editable} item={r.item} result={r.result} note={r.note} onChange={(result, note) => up({ inspection: f.inspection.map((x, k) => (k === i ? { ...x, result, note } : x)) })} />)}</ul>}
      <h3 className="mt-3 mb-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Technicians</h3>
      <div className="flex flex-wrap gap-x-3 gap-y-1">{techs.data?.items.map((t) => <Checkbox key={t.id} disabled={!editable} label={t.name} checked={f.techIds.includes(t.id)} onChange={(e) => up({ techIds: e.target.checked ? [...f.techIds, t.id] : f.techIds.filter((x) => x !== t.id) })} />)}</div>
      <h3 className="mt-3 mb-1 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Next service due</h3>
      <div className="grid grid-cols-2 gap-2">
        <Input aria-label="Next service date" type="date" disabled={!editable} value={f.nextDate} onChange={(e) => up({ nextDate: e.target.value })} />
        <Input aria-label="Next service km" inputMode="numeric" disabled={!editable} placeholder="km (optional)" value={f.nextKm} onChange={(e) => up({ nextKm: e.target.value.replace(/\D/g, '') })} />
      </div>
      <p className="mt-1 text-2xs text-ink-3">Left blank, it is set from the workshop's service interval when the vehicle is delivered.</p>
      <details className="mt-3" open={Boolean(j.insurance?.claimNo)}>
        <summary className="cursor-pointer text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Insurance claim</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Input aria-label="Insurer" disabled={!editable} placeholder="Insurer" value={f.insurance.insurer} onChange={(e) => up({ insurance: { ...f.insurance, insurer: e.target.value } })} />
          <Input aria-label="Policy no." disabled={!editable} placeholder="Policy no." value={f.insurance.policyNo} onChange={(e) => up({ insurance: { ...f.insurance, policyNo: e.target.value } })} />
          <Input aria-label="Claim no." disabled={!editable} placeholder="Claim no." value={f.insurance.claimNo} onChange={(e) => up({ insurance: { ...f.insurance, claimNo: e.target.value } })} />
          <Input aria-label="Surveyor" disabled={!editable} placeholder="Surveyor" value={f.insurance.surveyor} onChange={(e) => up({ insurance: { ...f.insurance, surveyor: e.target.value } })} />
          <MoneyInput aria-label="Amount approved by insurer" value={f.insurance.approvedMinor} onChange={(m) => up({ insurance: { ...f.insurance, approvedMinor: m } })} placeholder="Approved by insurer" />
          <Select aria-label="Claim status" disabled={!editable} value={f.insurance.status} onChange={(e) => up({ insurance: { ...f.insurance, status: e.target.value } })}>
            <option value="">Claim status…</option>{['intimated', 'surveyed', 'approved', 'settled', 'rejected'].map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
        <p className="mt-1 text-2xs text-ink-3">The claim number is printed on the invoice. The invoice is raised to the vehicle owner.</p>
      </details>
    </Panel>
  );
}

function init(j: WorkshopJob) {
  return {
    complaints: j.complaints.map((c) => ({ ...c })), inspection: j.inspection.map((r) => ({ ...r })), diagnosis: j.diagnosis ?? '', techIds: j.technicians.map((t) => String(t.employeeId)),
    nextDate: j.nextService?.dueDate?.slice(0, 10) ?? '', nextKm: j.nextService?.dueKm ? String(j.nextService.dueKm) : '',
    insurance: { insurer: j.insurance?.insurer ?? '', policyNo: j.insurance?.policyNo ?? '', claimNo: j.insurance?.claimNo ?? '', surveyor: j.insurance?.surveyor ?? '', approvedMinor: j.insurance?.approvedMinor ?? null as number | null, status: j.insurance?.status ?? '' },
  };
}

function DeliverDialog({ job, onClose, onDone }: { job: WorkshopJob; onClose: () => void; onDone: () => void }) {
  const quote = useBillQuote(`/jobs/${job.id}/deliver`, {});
  const q = quote.data as (BillQuote & { applyMinor?: number; dueMinor?: number; excessAdvanceMinor?: number }) | undefined;
  const due = Math.max(0, q?.dueMinor ?? q?.totalMinor ?? 0);
  const excess = q?.excessAdvanceMinor ?? 0;
  const [excessAdvance, setExcessAdvance] = useState<AdvanceChoice>('keep');
  const [rows, setRows] = useState<PayRow[]>([{ method: 'upi', amountMinor: due }]);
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
      <Dialog open onClose={onClose} title="Vehicle delivered" footer={<><Link to={`/app/sales/${inv.id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>}>
        <div className="text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor)}</p>{!!inv.balanceMinor && <p className="text-warning">{money(inv.balanceMinor)} on the customer's account</p>}<p className="mt-2 text-[12.5px] text-ink-3">Next service reminder is scheduled on the vehicle.</p></div>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} wide title={`Deliver ${job.asset.registrationNo} · ${job.number}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!quote.data} loading={deliver.isPending} onClick={() => deliver.mutate()}>Deliver & create GST invoice</Button></>}>
      <div className="space-y-3">
        <div className="rounded-control bg-sunken/70 p-3">
          <QuoteBreakup q={quote.data} />
          {!!q?.applyMinor && <p className="mt-1 flex justify-between text-[13px] text-accent"><span>Advance adjusted ({(job.advances ?? []).map((a) => a.number).join(', ')})</span><span className="tabular">− {money(q.applyMinor)}</span></p>}
          {!!q?.applyMinor && <p className="flex justify-between text-[14px] font-semibold"><span>Balance to collect</span><span className="tabular">{money(due)}</span></p>}
          <p className="mt-1 text-2xs text-ink-3">Warranty-claim lines are billed at zero; warranty given on parts and labour is printed on the invoice. Anything not collected stays on the customer's account.</p>
        </div>
        {due > 0 ? <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} /> : <p className="text-[13px] text-positive">The advance covers the whole bill.</p>}
        {excess > 0 && <AdvanceChoiceField label="Advance left over after the bill" amountMinor={excess} value={excessAdvance} onChange={setExcessAdvance} />}
        <p className="text-[12px] text-ink-3">{qty(job.parts.reduce((a, p) => a + p.qtyMilli, 0))} part unit(s) leave stock with this invoice.</p>
      </div>
    </Dialog>
  );
}
