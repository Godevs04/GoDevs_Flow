import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CalendarDays, ChevronLeft, ChevronRight, Crown, ExternalLink, Plus, Receipt, ShoppingBag, Ticket, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, PartyPicker, ProductPicker, QtyInput, Select, Skeleton, pct, toast, useNow, type PartyLite } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type BillQuote, type PayRow } from '../restaurant/payments';
import { hhmm, isoDay, useSalonServices, type Appt, type Membership, type Pkg, type Stylist } from './shared';

const DAY_START = 9;
const DAY_END = 21;
const HOUR_W = 132;
const STATUS: Record<Appt['status'], { label: string; cls: string }> = {
  booked: { label: 'Booked', cls: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#a9c4f6]' },
  confirmed: { label: 'Confirmed', cls: 'bg-[#f0ebff] text-[#5b34c7] border-[#c3b2f5]' },
  arrived: { label: 'In chair', cls: 'bg-[#fdebf3] text-[#be185d] border-[#f3b0cd]' },
  completed: { label: 'Billed', cls: 'bg-[#e7f6ee] text-[#05663f] border-[#9ad9b8]' },
  cancelled: { label: 'Cancelled', cls: 'bg-[#f5f6f7] text-[#6b727c] border-[#e0e3e7]' },
  no_show: { label: 'No-show', cls: 'bg-[#fef0ec] text-[#c4320a] border-[#f5bfae]' },
};

/** One lane per stylist across the day. Overlapping bookings for a stylist are refused by the server. */
export function SalonCalendarPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [day, setDay] = useState(isoDay(new Date()));
  const [booking, setBooking] = useState<{ staffId?: string; time?: string } | null>(null);
  const [open, setOpen] = useState<Appt | null>(null);
  const [checkout, setCheckout] = useState<{ appt?: Appt } | null>(null);
  const now = useNow(60_000);
  const scroller = useRef<HTMLDivElement>(null);
  const r = useQuery({ queryKey: ['salon-calendar', branchId, day], queryFn: () => tenantApi.get<{ items: Appt[]; staff: Stylist[] }>('/salon/calendar', { branchId: branchId ?? undefined, date: day }), refetchInterval: 60_000 });
  const shift = (n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); setDay(isoDay(d)); };
  const isToday = day === isoDay(new Date());
  const nowX = ((new Date(now).getHours() + new Date(now).getMinutes() / 60) - DAY_START) * HOUR_W;
  useEffect(() => { if (isToday && scroller.current) scroller.current.scrollLeft = Math.max(0, nowX - 260); }, [isToday, r.data, nowX]);
  const items = useMemo(() => r.data?.items ?? [], [r.data]);
  const active = items.filter((a) => !['cancelled', 'no_show'].includes(a.status));
  const lanes = useMemo(() => (r.data?.staff ?? []).map((s) => ({ ...s, items: items.filter((a) => a.staffId === s.id) })), [r.data, items]);
  const unassigned = items.filter((a) => !a.staffId || !(r.data?.staff ?? []).some((s) => s.id === a.staffId));
  const busyMin = (s: { items: Appt[] }) => s.items.filter((a) => !['cancelled', 'no_show'].includes(a.status)).reduce((x, a) => x + (+new Date(a.end) - +new Date(a.start)) / 60_000, 0);

  return (
    <>
      <PageHeader title="Stylist calendar" description="Book a stylist by clicking their lane. A stylist cannot be double-booked. Check clients out from their booking, or bill a walk-in."
        meta={<><Badge tone="brand">{active.length} bookings</Badge><Badge tone="accent">{items.filter((a) => a.status === 'completed').length} billed</Badge><Badge tone="violet">{items.filter((a) => a.status === 'arrived').length} in chair</Badge></>}
        actions={<>
          {can('pos.sale.create') && <Button icon={<Receipt className="size-4" />} onClick={() => setCheckout({})}>Walk-in bill</Button>}
          {can('services.appointment.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setBooking({})}>Book</Button>}
        </>} />
      <div className="mb-3 flex items-center gap-1">
        <Button size="sm" variant="ghost" aria-label="Previous day" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
        <Input aria-label="Day" type="date" className="h-8 w-40" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button size="sm" variant="ghost" aria-label="Next day" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
        {!isToday && <Button size="sm" onClick={() => setDay(isoDay(new Date()))}>Today</Button>}
      </div>
      {r.isLoading ? <Skeleton className="h-96 rounded-panel" /> : r.isError ? <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel> : !lanes.length ? (
        <Panel><EmptyState icon={<CalendarDays className="size-6" />} title="No stylists yet" body="Stylists are employees marked as commission earners (People → Employees)." /></Panel>
      ) : (
        <Panel flush>
          <div className="flex">
            <div className="w-44 shrink-0 border-r border-line">
              <div className="h-9 border-b border-line" />
              {lanes.map((s) => (
                <div key={s.id} className="flex h-[76px] flex-col justify-center border-b border-line px-3">
                  <p className="truncate text-[13px] font-medium">{s.name}</p>
                  <p className="truncate text-2xs text-ink-3">{s.designation ?? 'Stylist'} · {Math.round(busyMin(s) / 6) / 10} h booked</p>
                </div>
              ))}
            </div>
            <div ref={scroller} className="relative overflow-x-auto">
              <div style={{ width: (DAY_END - DAY_START) * HOUR_W }} className="relative">
                <div className="flex h-9 border-b border-line">
                  {Array.from({ length: DAY_END - DAY_START }).map((_, h) => <div key={h} style={{ width: HOUR_W }} className="border-l border-line px-2 pt-2 text-2xs font-semibold text-ink-3">{String(DAY_START + h).padStart(2, '0')}:00</div>)}
                </div>
                {lanes.map((s) => (
                  <div key={s.id} className="relative h-[76px] border-b border-line">
                    {Array.from({ length: (DAY_END - DAY_START) * 4 }).map((_, k) => (
                      <button key={k} aria-label={`Book ${s.name} at ${DAY_START + Math.floor(k / 4)}:${String((k % 4) * 15).padStart(2, '0')}`} disabled={!can('services.appointment.create')}
                        onClick={() => setBooking({ staffId: s.id, time: `${String(DAY_START + Math.floor(k / 4)).padStart(2, '0')}:${String((k % 4) * 15).padStart(2, '0')}` })}
                        style={{ left: k * (HOUR_W / 4), width: HOUR_W / 4 }} className={cn('absolute inset-y-0 hover:bg-brand-soft/50', k % 4 === 0 && 'border-l border-line')} />
                    ))}
                    {s.items.map((a) => {
                      const st = new Date(a.start), en = new Date(a.end);
                      const left = ((st.getHours() + st.getMinutes() / 60) - DAY_START) * HOUR_W;
                      const width = Math.max(44, ((+en - +st) / 3_600_000) * HOUR_W - 4);
                      return (
                        <motion.button key={a.id} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} onClick={() => setOpen(a)} style={{ left: left + 2, width }}
                          className={cn('absolute top-2 bottom-2 z-[1] overflow-hidden rounded-[10px] border border-l-[3px] px-2 py-1 text-left transition hover:shadow-[0_4px_12px_-4px_rgb(16_24_40/0.18)]', STATUS[a.status].cls, ['cancelled', 'no_show'].includes(a.status) && 'opacity-60')}>
                          <p className="truncate text-[12.5px] font-semibold">{a.customer.name}</p>
                          <p className="truncate text-2xs opacity-80">{hhmm(a.start)} · {a.services.map((x) => x.name).join(', ')}</p>
                        </motion.button>
                      );
                    })}
                  </div>
                ))}
                {isToday && nowX > 0 && nowX < (DAY_END - DAY_START) * HOUR_W && <div className="pointer-events-none absolute top-0 bottom-0 z-[2] w-0.5 bg-danger" style={{ left: nowX }}><span className="absolute -top-0.5 -left-1 size-2.5 rounded-full bg-danger" /></div>}
              </div>
            </div>
          </div>
          {!!unassigned.length && <p className="border-t border-line px-4 py-2 text-2xs text-ink-3">{unassigned.length} booking(s) without a stylist are on the general Appointments page.</p>}
          {!active.length && <EmptyState icon={<CalendarDays className="size-6" />} title="Nothing booked for this day" body="Click a time in a stylist's lane to book." />}
        </Panel>
      )}
      <BookDrawer state={booking} onClose={() => setBooking(null)} day={day} staff={r.data?.staff ?? []} branchId={branchId} />
      {open && <ApptDialog appt={open} onClose={() => setOpen(null)} onCheckout={() => { setCheckout({ appt: open }); setOpen(null); }} />}
      <CheckoutDrawer state={checkout} onClose={() => setCheckout(null)} staff={r.data?.staff ?? []} branchId={branchId} />
    </>
  );
}

function BookDrawer({ state, onClose, day, staff, branchId }: { state: { staffId?: string; time?: string } | null; onClose: () => void; day: string; staff: Stylist[]; branchId: string | null }) {
  const qc = useQueryClient();
  const can = useCan();
  const services = useSalonServices();
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [staffId, setStaffId] = useState('');
  const [when, setWhen] = useState({ day, time: '10:00' });
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (state) { setStaffId(state.staffId ?? staff[0]?.id ?? ''); setWhen({ day, time: state.time ?? '10:00' }); setErrors({}); } }, [state, day, staff]);
  const chosen = picked.map((id) => services.data?.items.find((s) => s.id === id)).filter(Boolean) as NonNullable<typeof services.data>['items'];
  const minutes = chosen.reduce((a, s) => a + s.minutes, 0);
  const book = useMutation({
    mutationFn: () => tenantApi.post('/salon/appointments', { branchId, customerId: customer?.id, customer: customer ? undefined : { name: name || undefined, phone: phone || undefined }, serviceIds: picked, staffId, start: new Date(`${when.day}T${when.time}:00`).toISOString(), note: note || undefined }),
    onSuccess: () => { toast.success('Booked'); void qc.invalidateQueries({ queryKey: ['salon-calendar'] }); setCustomer(null); setName(''); setPhone(''); setPicked([]); setNote(''); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); if (e instanceof ApiError && e.code === 'CONFLICT') setErrors({ staffId: e.message }); toast.error(e); },
  });
  return (
    <Drawer open={Boolean(state)} onClose={onClose} title="Book a stylist" subtitle="The booking length is the sum of the services' durations."
      footer={<><span className="mr-auto self-center text-[13px]">{minutes} min · <b className="tabular">{money(chosen.reduce((a, s) => a + s.salePriceMinor, 0))}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!picked.length || !staffId} loading={book.isPending} onClick={() => book.mutate()}>Book</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        {can('crm.customer.view') && <Field label="Client" optional className="col-span-2" hint="Or enter a new client below">{(p) => <PartyPicker kind="customers" id={p.id} value={customer} onChange={setCustomer} />}</Field>}
        {!customer && <>
          <Field label="Name" error={errors['customer.name'] ?? errors.customer}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Phone" optional>{(p) => <Input {...p} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
        </>}
        <Field label="Services" className="col-span-2" error={errors.serviceIds}>{(p) => (
          <div className="space-y-2">
            <Select {...p} value="" onChange={(e) => e.target.value && setPicked([...picked, e.target.value])}>
              <option value="">Add a service…</option>
              {(services.data?.items ?? []).filter((s) => !picked.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name} · {s.minutes} min · {money(s.salePriceMinor)}</option>)}
            </Select>
            <div className="flex flex-wrap gap-1.5">{chosen.map((s) => <Badge key={s.id} tone="brand">{s.name} · {s.minutes}m<button aria-label={`Remove ${s.name}`} onClick={() => setPicked(picked.filter((x) => x !== s.id))}><X className="size-3" /></button></Badge>)}</div>
          </div>
        )}</Field>
        <Field label="Stylist" error={errors.staffId} className="col-span-2">{(p) => <Select {...p} value={staffId} onChange={(e) => setStaffId(e.target.value)}>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</Field>
        <Field label="Date" error={errors.start}>{(p) => <Input {...p} type="date" value={when.day} onChange={(e) => setWhen({ ...when, day: e.target.value })} />}</Field>
        <Field label="Time">{(p) => <Input {...p} type="time" step={900} value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} />}</Field>
        <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Drawer>
  );
}

function ApptDialog({ appt, onClose, onCheckout }: { appt: Appt; onClose: () => void; onCheckout: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const status = useMutation({ mutationFn: (s: string) => tenantApi.post(`/appointments/${appt.id}/status`, { status: s }), onSuccess: () => (qc.invalidateQueries({ queryKey: ['salon-calendar'] }), toast.success('Updated'), onClose()), onError: toast.error });
  const closed = ['completed', 'cancelled', 'no_show'].includes(appt.status);
  return (
    <Dialog open onClose={onClose} title={`${appt.customer.name} · ${hhmm(appt.start)}–${hhmm(appt.end)}`}
      footer={<>
        {!closed && can('services.appointment.edit') && <>
          <Button variant="ghost" className="mr-auto text-danger" onClick={() => status.mutate('cancelled')}>Cancel</Button>
          <Button variant="ghost" onClick={() => status.mutate('no_show')}>No-show</Button>
          {appt.status !== 'arrived' && <Button loading={status.isPending} onClick={() => status.mutate('arrived')}>In chair</Button>}
        </>}
        {!appt.invoiceId && !['cancelled', 'no_show'].includes(appt.status) && can('pos.sale.create') && <Button variant="primary" icon={<Receipt className="size-4" />} onClick={onCheckout}>Check out</Button>}
        {appt.invoiceId && <Link to={`/app/sales/${appt.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Invoice</Button></Link>}
      </>}>
      <div className="space-y-3 text-[13px]">
        <div className="flex flex-wrap gap-1.5"><Badge tone="brand">{STATUS[appt.status].label}</Badge>{appt.staffName && <Badge>{appt.staffName}</Badge>}{appt.customer.phone && <Badge>{appt.customer.phone}</Badge>}</div>
        <ul className="divide-y divide-line rounded-[12px] bg-sunken/50">
          {appt.services.map((s) => <li key={s.productId} className="flex justify-between px-3 py-2"><span>{s.name} <span className="text-ink-3">· {s.minutes} min</span></span><span className="tabular">{money(s.priceMinor)}</span></li>)}
        </ul>
        {appt.note && <p className="text-ink-3">{appt.note}</p>}
        {appt.customerId && can('salon.client.view') && <Link to={`/app/salon/clients?c=${appt.customerId}`} className="inline-flex items-center gap-1 text-brand hover:underline">Client history & preferences<ExternalLink className="size-3" /></Link>}
      </div>
    </Dialog>
  );
}

interface ClientSummary { customer: PartyLite; packages: Pkg[]; activeMembership: Membership | null; profile?: { preferences?: string; sensitivities?: string; preferredStaffName?: string } | null }
type SvcRow = { key: string; productId: string; staffId: string; packageId: string };
type ProdRow = { key: string; productId: string; name: string; qtyMilli: number; staffId: string };
type CheckoutQuote = BillQuote & { membership: { name: string; discountRate: number; appliesTo: string } | null };

/** Visit billing: services (from a package or paid, membership discount applied), retail products, payments. */
export function CheckoutDrawer({ state, onClose, staff, branchId }: { state: { appt?: Appt } | null; onClose: () => void; staff: Stylist[]; branchId: string | null }) {
  const qc = useQueryClient();
  const services = useSalonServices();
  const appt = state?.appt;
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [svc, setSvc] = useState<SvcRow[]>([]);
  const [prods, setProds] = useState<ProdRow[]>([]);
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: 0 }]);
  const [key, setKey] = useState(newKey);
  const [inv, setInv] = useState<{ id: string; number: string; totalMinor: number } | null>(null);
  useEffect(() => {
    if (!state) return;
    setInv(null); setKey(newKey()); setProds([]); setRows([{ method: 'cash', amountMinor: 0 }]);
    setCustomer(appt?.customerId ? { id: appt.customerId, name: appt.customer.name, phone: appt.customer.phone } : null);
    setSvc((appt?.services ?? []).map((s, i) => ({ key: `${i}`, productId: s.productId, staffId: appt?.staffId ?? '', packageId: '' })));
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const client = useQuery({ queryKey: ['salon-client', customer?.id], queryFn: () => tenantApi.get<ClientSummary>(`/salon/clients/${customer!.id}`), enabled: Boolean(state && customer?.id) });
  // a package session is offered automatically when the client has one for the service
  useEffect(() => {
    const pk = client.data?.packages.filter((p) => p.status === 'active' && !p.expired) ?? [];
    if (!pk.length) return;
    setSvc((rs) => {
      const drawn = new Map<string, number>();
      return rs.map((r) => {
        if (r.packageId) return r;
        const p = pk.find((x) => x.items.some((i) => i.serviceId === r.productId && i.used + (drawn.get(`${x.id}:${r.productId}`) ?? 0) < i.sessions));
        if (!p) return r;
        drawn.set(`${p.id}:${r.productId}`, (drawn.get(`${p.id}:${r.productId}`) ?? 0) + 1);
        return { ...r, packageId: p.id };
      });
    });
  }, [client.data]);
  const body = useMemo(() => ({
    branchId, appointmentId: appt?.id, customerId: appt ? undefined : customer?.id,
    services: svc.map((s) => ({ productId: s.productId, staffId: s.staffId || undefined, packageId: s.packageId || undefined })),
    products: prods.map((p) => ({ productId: p.productId, qtyMilli: p.qtyMilli, staffId: p.staffId || undefined })),
  }), [branchId, appt, customer, svc, prods]);
  const quote = useBillQuote('/salon/checkout', body, Boolean(state) && (svc.length > 0 || prods.length > 0) && !inv);
  const q = quote.data as CheckoutQuote | undefined;
  const due = q?.totalMinor ?? 0;
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const bill = useMutation({
    mutationFn: () => { const p = toPayments(rows); return tenantApi.post<{ id: string; number: string; totalMinor: number }>('/salon/checkout', { ...body, payments: p.payments, tenderedMinor: p.tenderedMinor }, { 'idempotency-key': key }); },
    onSuccess: (r) => { setInv(r); toast.success(`Invoice ${r.number}`); void qc.invalidateQueries({ queryKey: ['salon-calendar'] }); void qc.invalidateQueries({ queryKey: ['salon-client'] }); void qc.invalidateQueries({ queryKey: ['salon-packages'] }); },
    onError: toast.error,
  });
  const pkgsFor = (productId: string) => (client.data?.packages ?? []).filter((p) => p.status === 'active' && !p.expired && p.items.some((i) => i.serviceId === productId && i.used < i.sessions));
  const name = (id: string) => services.data?.items.find((s) => s.id === id)?.name ?? appt?.services.find((s) => s.productId === id)?.name ?? '';
  const m = client.data?.activeMembership;
  return (
    <Drawer open={Boolean(state)} onClose={onClose} width={620} title={appt ? `Check out ${appt.customer.name}` : 'Walk-in bill'} subtitle="Services from a prepaid package are billed at zero; members get their discount automatically."
      footer={inv ? <><Link to={`/app/sales/${inv.id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>
        : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!q || (!svc.length && !prods.length) || quote.isFetching} loading={bill.isPending} onClick={() => bill.mutate()}>Create invoice · {money(due)}</Button></>}>
      {inv ? <div className="py-10 text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[34px] font-semibold tabular">{money(inv.totalMinor)}</p></div> : (
        <div className="space-y-4 text-[13px]">
          {!appt && <Field label="Client" optional hint="Needed to use a package or membership">{(p) => <PartyPicker kind="customers" id={p.id} value={customer} onChange={setCustomer} />}</Field>}
          {customer && (
            <div className="flex flex-wrap items-center gap-1.5">
              {m ? <Badge tone="violet"><Crown className="size-3" />{m.name} · {pct(m.discountRate)} off {m.appliesTo === 'all' ? 'everything' : 'services'}</Badge> : client.data && <Badge>No membership</Badge>}
              {(client.data?.packages ?? []).filter((p) => p.status === 'active' && !p.expired).map((p) => <Badge key={p.id} tone="accent"><Ticket className="size-3" />{p.name}: {p.items.map((i) => `${i.sessions - i.used} left`).join(', ')}</Badge>)}
              {client.data?.profile?.sensitivities && <Badge tone="danger">Sensitive: {client.data.profile.sensitivities}</Badge>}
            </div>
          )}
          <section>
            <div className="mb-1.5 flex items-center justify-between"><h3 className="font-semibold">Services</h3>
              <Select aria-label="Add a service" className="h-8 w-64" value="" onChange={(e) => e.target.value && setSvc([...svc, { key: newKey(), productId: e.target.value, staffId: appt?.staffId ?? staff[0]?.id ?? '', packageId: '' }])}>
                <option value="">Add a service…</option>{(services.data?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} · {money(s.salePriceMinor)}</option>)}
              </Select>
            </div>
            {!svc.length ? <p className="text-ink-3">No services.</p> : (
              <ul className="space-y-1.5">{svc.map((s) => {
                const options = pkgsFor(s.productId);
                return (
                  <li key={s.key} className="grid grid-cols-[1fr_140px_190px_24px] items-center gap-2 rounded-[10px] bg-sunken/50 px-2.5 py-1.5">
                    <span className="truncate font-medium">{name(s.productId)}</span>
                    <Select aria-label="Stylist" className="h-8" value={s.staffId} onChange={(e) => setSvc(svc.map((x) => (x.key === s.key ? { ...x, staffId: e.target.value } : x)))}><option value="">No stylist</option>{staff.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}</Select>
                    <Select aria-label="Pay with" className="h-8" value={s.packageId} onChange={(e) => setSvc(svc.map((x) => (x.key === s.key ? { ...x, packageId: e.target.value } : x)))}>
                      <option value="">{m ? `Pay · ${pct(m.discountRate)} member off` : 'Pay'}</option>{options.map((p) => { const it = p.items.find((i) => i.serviceId === s.productId); return <option key={p.id} value={p.id}>Use package · {it ? it.sessions - it.used : 0} left</option>; })}
                    </Select>
                    <button aria-label="Remove service" onClick={() => setSvc(svc.filter((x) => x.key !== s.key))}><Trash2 className="size-4 text-ink-3 hover:text-danger" /></button>
                  </li>
                );
              })}</ul>
            )}
          </section>
          <section>
            <div className="mb-1.5 flex items-center justify-between"><h3 className="flex items-center gap-1.5 font-semibold"><ShoppingBag className="size-4" />Retail products</h3>
              <ProductPicker kinds="standard" value={null} className="w-64" placeholder="Add a product" onChange={(p) => p && setProds([...prods, { key: newKey(), productId: p.id, name: p.name, qtyMilli: 1000, staffId: appt?.staffId ?? '' }])} />
            </div>
            {!prods.length ? <p className="text-ink-3">None. Products sold here come out of stock.</p> : (
              <ul className="space-y-1.5">{prods.map((p) => (
                <li key={p.key} className="grid grid-cols-[1fr_100px_150px_24px] items-center gap-2 rounded-[10px] bg-sunken/50 px-2.5 py-1.5">
                  <span className="truncate font-medium">{p.name}</span>
                  <QtyInput aria-label="Quantity" value={p.qtyMilli} onChange={(v) => setProds(prods.map((x) => (x.key === p.key ? { ...x, qtyMilli: v ?? 1000 } : x)))} />
                  <Select aria-label="Sold by" className="h-8" value={p.staffId} onChange={(e) => setProds(prods.map((x) => (x.key === p.key ? { ...x, staffId: e.target.value } : x)))}><option value="">No stylist</option>{staff.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}</Select>
                  <button aria-label="Remove product" onClick={() => setProds(prods.filter((x) => x.key !== p.key))}><Trash2 className="size-4 text-ink-3 hover:text-danger" /></button>
                </li>
              ))}</ul>
            )}
          </section>
          <div className="rounded-[12px] bg-sunken/70 p-3">{quote.isError ? <ErrorState error={quote.error} /> : <QuoteBreakup q={q} />}{q?.discountMinor ? <p className="mt-1 text-2xs text-ink-3">Includes discount of {money(q.discountMinor)}{q.membership ? ` (${q.membership.name} membership)` : ''}.</p> : null}</div>
          <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
        </div>
      )}
    </Drawer>
  );
}
