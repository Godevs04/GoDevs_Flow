import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CalendarClock, ChevronLeft, ChevronRight, ExternalLink, Plus, Receipt, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, PartyPicker, ProductPicker, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, Tr, pct, toast, useNow, type PartyLite } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type PayRow } from '../restaurant/payments';

interface Appt { id: string; customer: { name: string; phone?: string }; services: { productId: string; name: string; minutes: number; priceMinor: number }[]; staffId?: string; staffName?: string; start: string; end: string; status: 'booked' | 'confirmed' | 'arrived' | 'completed' | 'cancelled' | 'no_show'; note?: string; invoiceId?: string }
interface Staff { id: string; name: string; designation?: string }

const DAY_START = 8;
const DAY_END = 21;
const HOUR_W = 120;
const STATUS: Record<Appt['status'], { label: string; cls: string }> = {
  booked: { label: 'Booked', cls: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#a9c4f6]' },
  confirmed: { label: 'Confirmed', cls: 'bg-[#f0ebff] text-[#5b34c7] border-[#c3b2f5]' },
  arrived: { label: 'In chair', cls: 'bg-[#fff2e6] text-[#b54708] border-[#f6c18f]' },
  completed: { label: 'Done', cls: 'bg-[#e7f6ee] text-[#05663f] border-[#9ad9b8]' },
  cancelled: { label: 'Cancelled', cls: 'bg-[#f5f6f7] text-[#6b727c] border-[#e0e3e7]' },
  no_show: { label: 'No-show', cls: 'bg-[#fef0ec] text-[#c4320a] border-[#f5bfae]' },
};
const isoDay = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const time = (v: string) => new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

export function AppointmentsPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [day, setDay] = useState(isoDay(new Date()));
  const [tab, setTab] = useState<'calendar' | 'commission'>('calendar');
  const [creating, setCreating] = useState<{ staffId?: string; time?: string } | null>(null);
  const [open, setOpen] = useState<Appt | null>(null);
  const now = useNow(60_000);
  const scroller = useRef<HTMLDivElement>(null);
  const list = useQuery({ queryKey: ['appointments', branchId, day], queryFn: () => tenantApi.get<{ items: Appt[]; staff: Staff[] }>('/appointments', { branchId: branchId ?? undefined, date: day }), refetchInterval: 60_000 });
  const shift = (n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); setDay(isoDay(d)); };
  const rows = useMemo(() => {
    const staff = list.data?.staff ?? [];
    const out = staff.map((s) => ({ id: s.id, name: s.name, sub: s.designation, items: (list.data?.items ?? []).filter((a) => a.staffId === s.id) }));
    const un = (list.data?.items ?? []).filter((a) => !a.staffId || !staff.some((s) => s.id === a.staffId));
    if (un.length || !staff.length) out.push({ id: '', name: 'Any staff', sub: 'Not assigned', items: un });
    return out;
  }, [list.data]);
  const isToday = day === isoDay(new Date());
  const nowX = ((new Date(now).getHours() + new Date(now).getMinutes() / 60) - DAY_START) * HOUR_W;
  useEffect(() => { if (isToday && scroller.current) scroller.current.scrollLeft = Math.max(0, nowX - 240); }, [isToday, list.data, nowX]);
  const active = (list.data?.items ?? []).filter((a) => !['cancelled', 'no_show'].includes(a.status));
  const booked = active.reduce((a, x) => a + x.services.reduce((b, s) => b + s.priceMinor, 0), 0);

  return (
    <>
      <PageHeader title="Appointments" description="The day at a glance, one lane per staff member. Click an empty slot to book; double-bookings are refused."
        meta={<><Badge tone="brand">{active.length} appointments</Badge><Badge tone="accent">Services booked {money(booked)}</Badge></>}
        actions={can('services.appointment.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating({})}>Book</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {can('pos.report.view') && <Tabs value={tab} onChange={setTab} items={[{ value: 'calendar', label: 'Calendar' }, { value: 'commission', label: 'Staff commission' }]} />}
        {tab === 'calendar' && (
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" aria-label="Previous day" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
            <Input aria-label="Day" type="date" className="h-8 w-40" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
            <Button size="sm" variant="ghost" aria-label="Next day" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
            {!isToday && <Button size="sm" onClick={() => setDay(isoDay(new Date()))}>Today</Button>}
          </div>
        )}
      </div>
      {tab === 'commission' ? <Commission /> : list.isLoading ? <Skeleton className="h-96 rounded-panel" /> : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel> : (
        <Panel flush>
          {!list.data!.staff.length && <p className="border-b border-line bg-warning-soft/60 px-4 py-2 text-[12.5px] text-warning">Add your stylists or doctors as employees to get a lane for each of them.</p>}
          <div className="flex">
            <div className="w-40 shrink-0 border-r border-line">
              <div className="h-9 border-b border-line" />
              {rows.map((r) => <div key={r.id || 'any'} className="flex h-[72px] flex-col justify-center border-b border-line px-3"><p className="truncate text-[13px] font-medium">{r.name}</p><p className="truncate text-2xs text-ink-3">{r.sub ?? `${r.items.length} booked`}</p></div>)}
            </div>
            <div ref={scroller} className="relative overflow-x-auto">
              <div style={{ width: (DAY_END - DAY_START) * HOUR_W }} className="relative">
                <div className="flex h-9 border-b border-line">
                  {Array.from({ length: DAY_END - DAY_START }).map((_, h) => <div key={h} style={{ width: HOUR_W }} className="border-l border-line px-2 pt-2 text-2xs font-semibold text-ink-3">{String(DAY_START + h).padStart(2, '0')}:00</div>)}
                </div>
                {rows.map((r) => (
                  <div key={r.id || 'any'} className="relative h-[72px] border-b border-line">
                    {Array.from({ length: (DAY_END - DAY_START) * 2 }).map((_, k) => (
                      <button key={k} aria-label={`Book ${r.name} at ${DAY_START + Math.floor(k / 2)}:${k % 2 ? '30' : '00'}`} disabled={!can('services.appointment.create')}
                        onClick={() => setCreating({ staffId: r.id || undefined, time: `${String(DAY_START + Math.floor(k / 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}` })}
                        style={{ left: k * (HOUR_W / 2), width: HOUR_W / 2 }} className={cn('absolute inset-y-0 hover:bg-brand-soft/50', k % 2 === 0 && 'border-l border-line')} />
                    ))}
                    {r.items.map((a) => {
                      const s = new Date(a.start), e = new Date(a.end);
                      const left = ((s.getHours() + s.getMinutes() / 60) - DAY_START) * HOUR_W;
                      const width = Math.max(40, ((e.getTime() - s.getTime()) / 3600_000) * HOUR_W - 4);
                      return (
                        <motion.button key={a.id} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} onClick={() => setOpen(a)} style={{ left: left + 2, width }}
                          className={cn('absolute top-2 bottom-2 z-[1] overflow-hidden rounded-[10px] border border-l-[3px] px-2 py-1 text-left transition hover:shadow-[0_4px_12px_-4px_rgb(16_24_40/0.18)]', STATUS[a.status].cls, ['cancelled', 'no_show'].includes(a.status) && 'opacity-60')}>
                          <p className="truncate text-[12.5px] font-semibold">{a.customer.name}</p>
                          <p className="truncate text-2xs opacity-80">{time(a.start)} · {a.services.map((x) => x.name).join(', ')}</p>
                        </motion.button>
                      );
                    })}
                  </div>
                ))}
                {isToday && nowX > 0 && nowX < (DAY_END - DAY_START) * HOUR_W && <div className="pointer-events-none absolute top-0 bottom-0 z-[2] w-0.5 bg-danger" style={{ left: nowX }}><span className="absolute -top-0.5 -left-1 size-2.5 rounded-full bg-danger" /></div>}
              </div>
            </div>
          </div>
          {!active.length && <EmptyState icon={<CalendarClock className="size-6" />} title="Nothing booked for this day" body="Click a slot in a staff lane to book." />}
        </Panel>
      )}
      <BookDrawer state={creating} onClose={() => setCreating(null)} day={day} staff={list.data?.staff ?? []} branchId={branchId} />
      {open && <ApptDialog appt={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function BookDrawer({ state, onClose, day, staff, branchId }: { state: { staffId?: string; time?: string } | null; onClose: () => void; day: string; staff: Staff[]; branchId: string | null }) {
  const qc = useQueryClient();
  const can = useCan();
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [services, setServices] = useState<{ id: string; name: string; salePriceMinor: number; minutes: number }[]>([]);
  const [staffId, setStaffId] = useState('');
  const [when, setWhen] = useState({ day, time: '10:00' });
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (state) { setStaffId(state.staffId ?? ''); setWhen({ day, time: state.time ?? '10:00' }); setErrors({}); } }, [state, day]);
  const minutes = services.reduce((a, s) => a + s.minutes, 0);
  const book = useMutation({
    mutationFn: () => tenantApi.post('/appointments', {
      branchId, customerId: customer?.id, customer: customer ? undefined : { name: name || undefined, phone: phone || undefined },
      serviceIds: services.map((s) => s.id), staffId: staffId || undefined, start: new Date(`${when.day}T${when.time}:00`).toISOString(), note: note || undefined,
    }),
    onSuccess: () => {
      toast.success('Appointment booked');
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      setCustomer(null); setName(''); setPhone(''); setServices([]); setNote('');
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields);
      if (e instanceof ApiError && e.code === 'CONFLICT') setErrors({ staffId: e.message });
      toast.error(e);
    },
  });
  return (
    <Drawer open={Boolean(state)} onClose={onClose} title="Book an appointment" subtitle="Duration comes from each service's ‘minutes’ attribute (30 min if not set)."
      footer={<><span className="mr-auto self-center text-[13px]">{minutes} min · <b className="tabular">{money(services.reduce((a, s) => a + s.salePriceMinor, 0))}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!services.length} loading={book.isPending} onClick={() => book.mutate()}>Book</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        {can('crm.customer.view') && <Field label="Customer" optional className="col-span-2" hint="Or enter a new client below">{(p) => <PartyPicker kind="customers" id={p.id} value={customer} onChange={setCustomer} />}</Field>}
        {!customer && <>
          <Field label="Name" error={errors['customer.name'] ?? errors.customer}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Phone" optional>{(p) => <Input {...p} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
        </>}
        <Field label="Services" className="col-span-2" error={errors.serviceIds}>{(p) => (
          <div className="space-y-2">
            <ProductPicker id={p.id} kinds="service" value={null} placeholder="Add a service" onChange={(x) => x && !services.some((s) => s.id === x.id) && setServices([...services, { id: x.id, name: x.name, salePriceMinor: x.salePriceMinor, minutes: Number(x.attributes?.minutes) || 30 }])} />
            <div className="flex flex-wrap gap-1.5">{services.map((s) => <Badge key={s.id} tone="brand">{s.name} · {s.minutes}m<button aria-label={`Remove ${s.name}`} onClick={() => setServices(services.filter((x) => x.id !== s.id))}><X className="size-3" /></button></Badge>)}</div>
          </div>
        )}</Field>
        <Field label="Staff" optional error={errors.staffId} className="col-span-2">{(p) => (
          <Select {...p} value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">Any available</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        )}</Field>
        <Field label="Date" error={errors.start}>{(p) => <Input {...p} type="date" value={when.day} onChange={(e) => setWhen({ ...when, day: e.target.value })} />}</Field>
        <Field label="Time">{(p) => <Input {...p} type="time" step={900} value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} />}</Field>
        <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Drawer>
  );
}

function ApptDialog({ appt, onClose }: { appt: Appt; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const total = appt.services.reduce((a, s) => a + s.priceMinor, 0);
  const [billing, setBilling] = useState(false);
  const quote = useBillQuote(`/appointments/${appt.id}/bill`, {}, billing && !appt.invoiceId);
  const due = quote.data?.totalMinor ?? total;
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: total }]);
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const [key] = useState(newKey);
  const [inv, setInv] = useState<{ id: string; number: string; totalMinor: number } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['appointments'] });
  const status = useMutation({
    mutationFn: (s: string) => tenantApi.post(`/appointments/${appt.id}/status`, { status: s }),
    onSuccess: () => (refresh(), toast.success('Updated'), onClose()),
    onError: toast.error,
  });
  const bill = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string; totalMinor: number }>(`/appointments/${appt.id}/bill`, { payments: toPayments(rows).payments }, { 'idempotency-key': key }),
    onSuccess: (r) => (setInv(r), refresh(), toast.success(`Invoice ${r.number}`)),
    onError: toast.error,
  });
  const closed = ['completed', 'cancelled', 'no_show'].includes(appt.status);
  const next: { s: string; label: string }[] = appt.status === 'booked' ? [{ s: 'confirmed', label: 'Confirm' }, { s: 'arrived', label: 'Arrived' }] : appt.status === 'confirmed' ? [{ s: 'arrived', label: 'Arrived' }] : [];
  return (
    <Dialog open onClose={onClose} wide={billing} title={`${appt.customer.name} · ${time(appt.start)}–${time(appt.end)}`}
      footer={inv ? <><Link to={`/app/sales/${inv.id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>
        : billing ? <><Button onClick={() => setBilling(false)}>Back</Button><Button variant="primary" loading={bill.isPending} onClick={() => bill.mutate()}>Create invoice</Button></>
        : <>
          {!closed && can('services.appointment.edit') && <>
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => status.mutate('cancelled')}>Cancel</Button>
            <Button variant="ghost" onClick={() => status.mutate('no_show')}>No-show</Button>
            {next.map((n) => <Button key={n.s} loading={status.isPending} onClick={() => status.mutate(n.s)}>{n.label}</Button>)}
          </>}
          {!appt.invoiceId && !['cancelled', 'no_show'].includes(appt.status) && can('pos.sale.create') && <Button variant="primary" icon={<Receipt className="size-4" />} onClick={() => setBilling(true)}>Bill</Button>}
          {appt.invoiceId && <Link to={`/app/sales/${appt.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Invoice</Button></Link>}
        </>}>
      {inv ? <div className="text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor)}</p></div> : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5"><Badge tone="brand">{STATUS[appt.status].label}</Badge>{appt.staffName && <Badge>{appt.staffName}</Badge>}{appt.customer.phone && <Badge>{appt.customer.phone}</Badge>}</div>
          <ul className="divide-y divide-line rounded-[12px] bg-sunken/50 text-[13px]">
            {appt.services.map((s) => <li key={String(s.productId)} className="flex justify-between px-3 py-2"><span>{s.name} <span className="text-ink-3">· {s.minutes} min</span></span><span className="tabular">{money(s.priceMinor)}</span></li>)}
          </ul>
          {appt.note && <p className="text-[12.5px] text-ink-3">{appt.note}</p>}
          {billing && <>
            <div className="rounded-[12px] bg-sunken/70 p-3"><QuoteBreakup q={quote.data} /></div>
            {appt.staffName && <p className="text-[12.5px] text-ink-3">Sales are credited to {appt.staffName} for commission.</p>}
            <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
          </>}
        </div>
      )}
    </Dialog>
  );
}

function Commission() {
  const now = new Date();
  const [from, setFrom] = useState(isoDay(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(now));
  const branchId = useTenant((s) => s.branchId);
  const r = useQuery({ queryKey: ['commissions', branchId, from, to], queryFn: () => tenantApi.get<{ items: { staffId: string; name: string; services: number; salesMinor: number; rate: number; commissionMinor: number }[] }>('/commissions', { branchId: branchId ?? undefined, from, to }) });
  return (
    <Panel flush>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 text-[13px]">
        From <Input aria-label="From" type="date" className="h-8 w-40" value={from} onChange={(e) => setFrom(e.target.value)} /> to <Input aria-label="To" type="date" className="h-8 w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        <span className="text-2xs text-ink-3">Taxable value of invoice lines credited to each staff member; returns are deducted. Rates are set on the employee.</span>
      </div>
      {r.isLoading ? <TableSkeleton cols={5} /> : r.isError ? <ErrorState error={r.error} onRetry={() => r.refetch()} /> : !r.data!.items.length ? <EmptyState title="No staff-attributed sales in this period" /> : (
        <Table>
          <thead><tr><Th>Staff</Th><Th align="right">Services</Th><Th align="right">Sales (taxable)</Th><Th align="right">Rate</Th><Th align="right">Commission</Th></tr></thead>
          <tbody>{r.data!.items.map((x) => <Tr key={x.staffId}><Td className="font-medium">{x.name}</Td><Td align="right">{x.services}</Td><Td align="right">{money(x.salesMinor)}</Td><Td align="right">{pct(x.rate)}</Td><Td align="right" className="font-semibold">{money(x.commissionMinor)}</Td></Tr>)}</tbody>
        </Table>
      )}
    </Panel>
  );
}
