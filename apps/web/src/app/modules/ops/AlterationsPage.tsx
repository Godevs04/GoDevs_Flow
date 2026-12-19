import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarClock, ExternalLink, Plus, ReceiptIndianRupee, Ruler, Scissors, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type BillQuote, type PayRow } from '../restaurant/payments';
import { ADVANCE_METHODS, AdvanceChoiceField, advanceLeft, CancelJobDialog, TakeAdvanceDialog, type AdvanceChoice, type AdvanceFields, type AdvanceMethod } from './advances';
import { Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, SearchInput, Select, Skeleton, Tabs, toast, useDebounced, type PartyLite } from '../../../ui';

interface AltItem { garment: string; work: string; measurements?: Record<string, string>; chargeMinor: number }
interface Alteration extends AdvanceFields { _id: string; number: string; customer: { name: string; phone?: string }; kind: 'alteration' | 'stitching'; items: AltItem[]; tailor?: string; dueDate: string; status: string; chargeMinor: number; note?: string; overdue: boolean; invoiceNumber?: string; history: { status: string; at: string; by: string }[] }

const COLS = [
  { id: 'received', label: 'Received', tone: 'from-sky-400/15', next: [{ s: 'in_progress', label: 'Start work' }] },
  { id: 'in_progress', label: 'With tailor', tone: 'from-violet-400/15', next: [{ s: 'ready', label: 'Mark ready' }] },
  { id: 'ready', label: 'Ready for pickup', tone: 'from-emerald-400/15', next: [{ s: 'delivered', label: 'Deliver & bill' }, { s: 'in_progress', label: 'Rework' }] },
] as const;

export function AlterationsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'board' | 'done'>('board');
  const [creating, setCreating] = useState(false);
  const [delivering, setDelivering] = useState<Alteration | null>(null);
  const [acting, setActing] = useState<{ alt: Alteration; action: 'advance' | 'cancel' } | null>(null);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['alterations', branchId, dq, view],
    queryFn: () => tenantApi.get<{ items: Alteration[]; counts: Record<string, number> }>('/alterations', { branchId: branchId ?? undefined, q: dq, status: view === 'board' ? 'received,in_progress,ready' : 'delivered,cancelled', limit: 200 }),
  });
  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => tenantApi.post(`/alterations/${id}/status`, { status }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['alterations'] }), toast.success('Updated')),
    onError: toast.error,
  });
  const items = list.data?.items ?? [];
  const counts = list.data?.counts ?? {};

  return (
    <>
      <PageHeader title="Alterations & tailoring" description="Track every garment from counter to pickup. Measurements are saved on the customer for next time."
        actions={can('retail.alteration.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New job</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={view} onChange={setView} items={[{ value: 'board', label: 'Open', count: (counts.received ?? 0) + (counts.in_progress ?? 0) + (counts.ready ?? 0) }, { value: 'done', label: 'Delivered & cancelled', count: (counts.delivered ?? 0) + (counts.cancelled ?? 0) }]} />
        <SearchInput value={q} onChange={setQ} placeholder="Number, customer or phone" />
        {!!items.filter((a) => a.overdue).length && <Badge tone="danger">{items.filter((a) => a.overdue).length} overdue</Badge>}
      </div>
      {list.isLoading ? <div className="grid gap-3 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-panel" />)}</div>
        : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel>
        : view === 'done' ? (
          <Panel flush>
            {!items.length ? <EmptyState title="Nothing delivered yet" /> : <ul className="divide-y divide-line">{items.map((a) => <AltRow key={a._id} a={a} />)}</ul>}
          </Panel>
        ) : !items.length && !q ? (
          <Panel><EmptyState icon={<Scissors className="size-6" />} title="No garments in the workshop" body="Book an alteration or stitching job when a customer hands over a garment." action={can('retail.alteration.create') && <Button variant="primary" onClick={() => setCreating(true)}>New job</Button>} /></Panel>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {COLS.map((c) => {
              const col = items.filter((a) => a.status === c.id);
              return (
                <section key={c.id} className={cn('glass flex min-h-[300px] flex-col rounded-panel bg-gradient-to-b to-transparent', c.tone)}>
                  <h2 className="flex items-center justify-between px-4 py-3 text-[13px] font-semibold">{c.label}<Badge>{col.length}</Badge></h2>
                  <div className="flex-1 space-y-2 px-3 pb-3">
                    <AnimatePresence>
                      {col.map((a) => (
                        <motion.article key={a._id} layout layoutId={a._id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                          className={cn('rounded-[12px] border bg-white/85 p-3 shadow-sm', a.overdue ? 'border-danger/50' : 'border-white')}>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-[13.5px] font-semibold">{a.customer.name}</p>
                              <p className="text-2xs text-ink-3">{a.number}{a.customer.phone ? ` · ${a.customer.phone}` : ''}</p>
                            </div>
                            <Badge tone={a.kind === 'stitching' ? 'violet' : 'neutral'}>{a.kind}</Badge>
                          </div>
                          <ul className="mt-1.5 space-y-0.5 text-[12.5px]">
                            {a.items.map((i, k) => <li key={k}><b className="font-medium">{i.garment}</b> — <span className="text-ink-2">{i.work}</span></li>)}
                          </ul>
                          <div className="mt-2 flex items-center justify-between text-[12px]">
                            <span className={cn('flex items-center gap-1', a.overdue ? 'font-semibold text-danger' : 'text-ink-3')}><CalendarClock className="size-3.5" />{date(a.dueDate)}{a.tailor ? ` · ${a.tailor}` : ''}</span>
                            <span className="tabular">{money(a.chargeMinor)}{a.advanceMinor ? <span className="text-ink-3"> · adv {money(a.advanceMinor)}</span> : ''}</span>
                          </div>
                          {can('retail.alteration.edit') && (
                            <div className="mt-2 flex gap-1.5">
                              {c.next.map((n) => <Button key={n.s} size="sm" variant={n.s === 'in_progress' && c.id === 'ready' ? 'ghost' : 'secondary'} className="flex-1" loading={move.isPending && move.variables?.id === a._id} onClick={() => (n.s === 'delivered' ? setDelivering(a) : move.mutate({ id: a._id, status: n.s }))}>{n.label}</Button>)}
                              {can('pos.sale.create') && <Button size="sm" variant="ghost" aria-label={`Take advance for ${a.number}`} title="Take advance" icon={<ReceiptIndianRupee className="size-3.5" />} onClick={() => setActing({ alt: a, action: 'advance' })} />}
                              <Button size="sm" variant="ghost" aria-label={`Cancel ${a.number}`} title="Cancel" icon={<X className="size-3.5" />} onClick={() => setActing({ alt: a, action: 'cancel' })} />
                            </div>
                          )}
                        </motion.article>
                      ))}
                    </AnimatePresence>
                    {!col.length && <p className="py-6 text-center text-[12.5px] text-ink-3">Empty</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      <NewAlteration open={creating} onClose={() => setCreating(false)} branchId={branchId} />
      {delivering && <DeliverAlteration alt={delivering} onClose={() => setDelivering(null)} onDone={() => qc.invalidateQueries({ queryKey: ['alterations'] })} />}
      {acting?.action === 'advance' && <TakeAdvanceDialog path={`/alterations/${acting.alt._id}/advances`} title={`Advance for ${acting.alt.number}`} onClose={() => setActing(null)} onDone={() => void qc.invalidateQueries({ queryKey: ['alterations'] })} />}
      {acting?.action === 'cancel' && <CancelJobDialog path={`/alterations/${acting.alt._id}/status`} title={`Cancel ${acting.alt.number}`} item={acting.alt} onClose={() => setActing(null)} onDone={() => void qc.invalidateQueries({ queryKey: ['alterations'] })} />}
    </>
  );
}

function AltRow({ a }: { a: Alteration }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
      <span className="w-28 font-mono text-2xs text-ink-3">{a.number}</span>
      <span className="flex-1"><b className="font-medium">{a.customer.name}</b> · {a.items.map((i) => i.garment).join(', ')}</span>
      <span className="text-ink-3">{date(a.history[a.history.length - 1]?.at)}</span>
      {a.cancelReason && <span className="max-w-[220px] truncate text-[12px] text-ink-3" title={a.cancelReason}>{a.cancelReason}</span>}
      {!!a.advanceRefundedMinor && <Badge tone="warning">refunded {money(a.advanceRefundedMinor)}</Badge>}
      {!!a.advanceKeptMinor && <Badge tone="info">credit {money(a.advanceKeptMinor)}</Badge>}
      <Badge tone={a.status === 'delivered' ? 'positive' : 'neutral'}>{a.status}</Badge>
      <span className="w-24 text-right tabular">{money(a.chargeMinor)}</span>
    </li>
  );
}

const DEFAULT_KEYS = ['Length', 'Chest', 'Waist', 'Hip', 'Shoulder', 'Sleeve'];

function NewAlteration({ open, onClose, branchId }: { open: boolean; onClose: () => void; branchId: string | null }) {
  const qc = useQueryClient();
  const tomorrow = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [kind, setKind] = useState<'alteration' | 'stitching'>('alteration');
  const [items, setItems] = useState<{ garment: string; work: string; chargeMinor: number | null; m: Record<string, string> }[]>([{ garment: '', work: '', chargeMinor: null, m: {} }]);
  const [tailor, setTailor] = useState('');
  const [due, setDue] = useState(tomorrow);
  const [advance, setAdvance] = useState<number | null>(null);
  const [advMethod, setAdvMethod] = useState<AdvanceMethod>('cash');
  const can = useCan();
  const [save, setSave] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reset = () => (setCustomer(null), setItems([{ garment: '', work: '', chargeMinor: null, m: {} }]), setAdvance(null), setTailor(''), setErrors({}));
  const pickCustomer = (c: PartyLite | null) => {
    setCustomer(c);
    if (c?.measurements && Object.keys(c.measurements).length) setItems((it) => it.map((x) => ({ ...x, m: { ...c.measurements, ...x.m } })));
  };
  const create = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>('/alterations', {
      branchId, customerId: customer?._id, kind, tailor: tailor || undefined, dueDate: due, advanceMinor: advance ?? 0, advanceMethod: advMethod, saveMeasurements: save,
      items: items.map((i) => ({ garment: i.garment, work: i.work, chargeMinor: i.chargeMinor ?? 0, measurements: Object.fromEntries(Object.entries(i.m).filter(([k, v]) => k.trim() && v.trim())) })),
    }),
    onSuccess: (a) => (toast.success(`${a.number} booked`), qc.invalidateQueries({ queryKey: ['alterations'] }), reset(), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  const total = items.reduce((a, i) => a + (i.chargeMinor ?? 0), 0);
  const setItem = (i: number, patch: Partial<(typeof items)[number]>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Drawer open={open} onClose={onClose} width={640} title="New alteration / stitching" subtitle="The customer gets a job number to collect the garment."
      footer={<><span className="mr-auto self-center text-[13px]">Total <b className="tabular">{money(total)}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!customer || !branchId} loading={create.isPending} onClick={() => create.mutate()}>Book job</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Customer" error={errors.customerId} className="col-span-2">{(f) => <PartyPicker kind="customers" id={f.id} value={customer} onChange={pickCustomer} />}</Field>
          <Field label="Type">{(f) => <Select {...f} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="alteration">Alteration</option><option value="stitching">Stitching (new garment)</option></Select>}</Field>
          <Field label="Due date" error={errors.dueDate}>{(f) => <Input {...f} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
          <Field label="Tailor" optional>{(f) => <Input {...f} value={tailor} onChange={(e) => setTailor(e.target.value)} />}</Field>
          {can('pos.sale.create') && <Field label="Advance received" optional hint="Posted as a receipt" error={errors.advanceMinor}>{(f) => <MoneyInput {...f} value={advance} onChange={setAdvance} />}</Field>}
          {can('pos.sale.create') && !!advance && <Field label="Advance paid by">{(f) => <Select {...f} value={advMethod} onChange={(e) => setAdvMethod(e.target.value as AdvanceMethod)}>{ADVANCE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>}</Field>}
        </div>
        {items.map((it, i) => (
          <div key={i} className="rounded-[14px] border border-line bg-white/60 p-3">
            <div className="grid grid-cols-[minmax(0,1fr)_1.4fr_120px_28px] items-end gap-2">
              <Field label="Garment">{(f) => <Input {...f} value={it.garment} onChange={(e) => setItem(i, { garment: e.target.value })} placeholder="Blouse, kurta, trouser" />}</Field>
              <Field label="Work">{(f) => <Input {...f} value={it.work} onChange={(e) => setItem(i, { work: e.target.value })} placeholder="Shorten sleeves by 1 inch" />}</Field>
              <Field label="Charge">{(f) => <MoneyInput {...f} value={it.chargeMinor} onChange={(v) => setItem(i, { chargeMinor: v })} />}</Field>
              {items.length > 1 ? <button aria-label="Remove garment" className="mb-2 text-ink-3 hover:text-danger" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button> : <span />}
            </div>
            <p className="mt-3 mb-1.5 flex items-center gap-1 text-[12px] font-semibold text-ink-3"><Ruler className="size-3.5" /> Measurements (inches)</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {[...new Set([...DEFAULT_KEYS, ...Object.keys(it.m)])].map((k) => (
                <label key={k} className="text-2xs text-ink-3">{k}
                  <Input className="mt-0.5 h-8" value={it.m[k] ?? ''} onChange={(e) => setItem(i, { m: { ...it.m, [k]: e.target.value } })} />
                </label>
              ))}
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between">
          <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setItems([...items, { garment: '', work: '', chargeMinor: null, m: items[0]?.m ?? {} }])}>Add garment</Button>
          <Checkbox checked={save} onChange={(e) => setSave(e.target.checked)} label="Save measurements to customer" />
        </div>
      </div>
    </Drawer>
  );
}

/** Hands over the garment and bills the work; the amount comes from the server so GST and round-off are exact. */
function DeliverAlteration({ alt, onClose, onDone }: { alt: Alteration; onClose: () => void; onDone: () => void }) {
  const quote = useBillQuote(`/alterations/${alt._id}/deliver`, {});
  const q = quote.data as (BillQuote & { applyMinor?: number; dueMinor?: number; excessAdvanceMinor?: number }) | undefined;
  const due = Math.max(0, q?.dueMinor ?? q?.totalMinor ?? Math.max(0, alt.chargeMinor - advanceLeft(alt)));
  const billed = q?.totalMinor ?? alt.chargeMinor;
  const excess = q?.excessAdvanceMinor ?? 0;
  const [excessAdvance, setExcessAdvance] = useState<AdvanceChoice>('keep');
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: due }]);
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const [key] = useState(newKey);
  const [inv, setInv] = useState<{ _id?: string; number: string | null; totalMinor?: number; balanceMinor?: number } | null>(null);
  const deliver = useMutation({
    mutationFn: () => tenantApi.post<{ _id?: string; number: string | null; totalMinor?: number; balanceMinor?: number }>(`/alterations/${alt._id}/deliver`, { payments: due ? toPayments(rows, due).payments : [], excessAdvance }, { 'idempotency-key': key }),
    onSuccess: (r) => (setInv(r), toast.success(r.number ? `Invoice ${r.number} created` : `${alt.number} delivered`), onDone()),
    onError: toast.error,
  });
  if (inv) {
    return (
      <Dialog open onClose={onClose} title="Delivered" footer={<>{inv._id && <Link to={`/app/sales/${inv._id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link>}<Button variant="primary" onClick={onClose}>Done</Button></>}>
        <div className="text-center">
          {inv.number ? <><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor ?? 0)}</p>{!!inv.balanceMinor && <p className="text-warning">{money(inv.balanceMinor)} on the customer's account</p>}</> : <p className="text-[14px]">Handed over — no charge for this work.</p>}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} wide title={`Deliver ${alt.number} to ${alt.customer.name}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={deliver.isPending} disabled={quote.isLoading} onClick={() => deliver.mutate()}>{billed ? 'Deliver & create invoice' : 'Deliver'}</Button></>}>
      <div className="space-y-3">
        <div className="rounded-[12px] bg-sunken/70 p-3 text-[13px]">
          <ul className="mb-1 space-y-0.5">{alt.items.map((i, k) => <li key={k} className="flex justify-between gap-3"><span><b className="font-medium">{i.garment}</b> — <span className="text-ink-2">{i.work}</span></span><span className="tabular">{money(i.chargeMinor)}</span></li>)}</ul>
          {!!billed && <div className="mt-1 border-t border-line pt-1"><QuoteBreakup q={quote.data} /></div>}
          {!!q?.applyMinor && <p className="mt-1 flex justify-between text-accent"><span>Advance adjusted</span><span className="tabular">− {money(q.applyMinor)}</span></p>}
          {!!q?.applyMinor && <p className="flex justify-between font-semibold"><span>Balance to collect</span><span className="tabular">{money(due)}</span></p>}
          {!!due && <p className="mt-1 text-2xs text-ink-3">Anything not collected stays on the customer's account.</p>}
        </div>
        {!!due && <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />}
        {excess > 0 && <AdvanceChoiceField label="Advance left over after the bill" amountMinor={excess} value={excessAdvance} onChange={setExcessAdvance} />}
      </div>
    </Dialog>
  );
}
