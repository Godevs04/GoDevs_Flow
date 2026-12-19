import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BedDouble, CalendarRange, ExternalLink, HandCoins, IdCard, LogIn, LogOut, Plus, Printer, Repeat, UtensilsCrossed, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, ProductPicker, QtyInput, Select, Skeleton, Table, Td, Th, Tr, qty, toast, type ProductLite } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type BillQuote, type PayRow } from '../restaurant/payments';
import { addDays, fmtDay, hotelToday, ID_TYPES, nightsBetween, StayBadge, type Charge, type RoomStatus, type Stay } from './shared';

interface Detail {
  reservation: Stay; today: string;
  roomType: { _id: string; name: string; rateMinor: number; maxOccupancy: number; maxExtraBeds: number; extraBedRateMinor: number } | null;
  room: { _id: string; number: string; floor: string; status: RoomStatus } | null;
  customer: { _id: string; name: string; phone?: string; email?: string; gstin?: string; balanceMinor?: number } | null;
  invoices: { _id: string; number: string; totalMinor: number; balanceMinor: number; status: string; date: string }[];
  folio: { postedMinor: number; pending: Omit<Charge, '_id' | 'date'>[]; pendingMinor: number; depositLeftMinor: number };
}
type DialogKind = 'checkin' | 'checkout' | 'charge' | 'restaurant' | 'deposit' | 'dates' | 'room' | 'cancel' | null;

const KIND_LABEL: Record<string, string> = { room: 'Room', extra_bed: 'Extra bed', laundry: 'Laundry', minibar: 'Minibar', fnb: 'Food & beverage', other: 'Other', cancellation: 'Cancellation' };

export function FolioPage() {
  const { id } = useParams();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<DialogKind>(null);
  const q = useQuery({ queryKey: ['hotel', 'stay', id], queryFn: () => tenantApi.get<Detail>(`/hotel/reservations/${id}`) });
  const s = q.data?.reservation;
  useEffect(() => {
    if (!s) return;
    if (params.get('checkin') && s.status === 'booked') setOpen('checkin');
    if (params.get('checkout') && s.status === 'checked_in') setOpen('checkout');
    if (params.get('checkin') || params.get('checkout')) setParams({}, { replace: true });
  }, [s, params, setParams]);
  if (q.isLoading) return <div className="space-y-4"><Skeleton className="h-16 rounded-panel" /><div className="grid gap-4 lg:grid-cols-[1fr_340px]"><Skeleton className="h-96 rounded-panel" /><Skeleton className="h-96 rounded-panel" /></div></div>;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const d = q.data!;
  const r = d.reservation;
  const open_ = ['booked', 'checked_in'].includes(r.status);
  const charges = (r.charges ?? []).slice().sort((a, b) => (a.night ?? a.date.slice(0, 10)).localeCompare(b.night ?? b.date.slice(0, 10)) || a.date.localeCompare(b.date));
  const restaurantOn = can('restaurant.order.view');
  return (
    <>
      <div className="mb-2"><Link to="/app/front-desk" className="inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" />Front desk</Link></div>
      <PageHeader title={`${r.guest.name}${r.roomNumber ? ` · Room ${r.roomNumber}` : ''}`} description={`${r.number} · ${r.roomTypeName} · ${fmtDay(r.checkIn, { weekday: 'short', day: 'numeric', month: 'short' })} → ${fmtDay(r.checkOut, { weekday: 'short', day: 'numeric', month: 'short' })} (${r.nights} night${r.nights === 1 ? '' : 's'})`}
        meta={<><StayBadge status={r.status} />{r.invoiceNumber && <Badge tone="positive">Invoice {r.invoiceNumber}</Badge>}</>}
        actions={<div className="flex flex-wrap items-center justify-end gap-2">
          {r.status === 'booked' && can('hotel.reservation.void') && <Button variant="ghost" className="text-danger" onClick={() => setOpen('cancel')}>Cancel / no-show</Button>}
          {open_ && can('hotel.reservation.edit') && <Button icon={<CalendarRange className="size-4" />} onClick={() => setOpen('dates')}>{r.status === 'checked_in' ? 'Extend / shorten' : 'Change dates'}</Button>}
          {open_ && can('hotel.reservation.edit') && <Button icon={<Repeat className="size-4" />} onClick={() => setOpen('room')}>{r.roomId ? 'Move room' : 'Allocate room'}</Button>}
          {open_ && can('hotel.folio.create') && <Button icon={<HandCoins className="size-4" />} onClick={() => setOpen('deposit')}>Advance</Button>}
          {r.status === 'booked' && can('hotel.reservation.edit') && <Button variant="primary" icon={<LogIn className="size-4" />} disabled={d.today < r.checkIn} title={d.today < r.checkIn ? `Arrives ${fmtDay(r.checkIn)}` : undefined} onClick={() => setOpen('checkin')}>Check in</Button>}
          {r.status === 'checked_in' && can('pos.sale.create') && <Button variant="primary" icon={<LogOut className="size-4" />} onClick={() => setOpen('checkout')}>Check out & bill</Button>}
          {r.status !== 'cancelled' && <Link to={`/app/stays/${r._id}/registration-card`}><Button icon={<Printer className="size-4" />}>Registration card</Button></Link>}
          {r.invoiceId && can('pos.sale.view') && <Link to={`/app/sales/${r.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Invoice</Button></Link>}
        </div>} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel flush title="Guest folio" actions={r.status === 'checked_in' && can('hotel.folio.create') && <div className="flex gap-2">
          {restaurantOn && <Button size="sm" icon={<UtensilsCrossed className="size-3.5" />} onClick={() => setOpen('restaurant')}>Restaurant order</Button>}
          <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setOpen('charge')}>Post charge</Button>
        </div>}>
          {!charges.length && !d.folio.pending.length ? (
            <EmptyState icon={<BedDouble className="size-6" />} title={r.status === 'booked' ? 'The folio opens at check-in' : 'Nothing posted'} body={r.status === 'booked' ? 'Room nights are posted by the night audit; extras are posted as the guest uses them.' : undefined} />
          ) : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Description</Th><Th align="right">Qty</Th><Th align="right">Rate</Th><Th align="right">Amount</Th><Th className="w-10"><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {charges.map((c) => <ChargeRow key={c._id} c={c} stayId={r._id} canVoid={r.status === 'checked_in' && can('hotel.folio.void')} />)}
                {d.folio.pending.map((c, i) => (
                  <tr key={`p${i}`} className="border-t border-dashed border-line text-ink-3 italic">
                    <Td className="whitespace-nowrap">{c.night ? fmtDay(c.night) : ''}</Td><Td>{c.name} <Badge tone="warning" className="not-italic">to post</Badge></Td>
                    <Td align="right">{qty(c.qtyMilli)}</Td><Td align="right">{money(c.unitPriceMinor)}</Td><Td align="right">{money(c.amountMinor)}</Td><Td />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line-strong"><Td colSpan={4} className="text-right font-medium">Posted{d.folio.pendingMinor ? ' + to post' : ''}</Td><Td align="right" className="font-semibold">{money(d.folio.postedMinor + d.folio.pendingMinor)}</Td><Td /></tr>
                <tr><Td colSpan={6} className="text-2xs text-ink-3">Room tariffs are before GST; item prices follow each product's setting. GST is worked out on the invoice at check-out.</Td></tr>
              </tfoot>
            </Table>
          )}
        </Panel>
        <div className="space-y-4">
          <Panel title="Guest">
            <Meta items={[
              ['Name', d.customer ? <Link className="text-brand hover:underline" to={`/app/customers/${d.customer._id}`}>{d.customer.name}</Link> : r.guest.name],
              ['Phone', r.guest.phone ?? '—'],
              ...(d.customer?.gstin ? [['GSTIN', d.customer.gstin] as [string, string]] : []),
              ['Guests', `${r.adults} adult${r.adults === 1 ? '' : 's'}${r.children ? `, ${r.children} child${r.children === 1 ? '' : 'ren'}` : ''}${r.extraBeds ? ` · ${r.extraBeds} extra bed` : ''}`],
              ['ID proof', r.idProof ? <span className="inline-flex items-center gap-1"><IdCard className="size-3.5 text-ink-3" />{ID_TYPES.find(([k]) => k === r.idProof!.type)?.[1]} {r.idProof.number}</span> : '—'],
              ['Source', r.source.replace('_', ' ')],
            ]} />
            {r.note && <p className="mt-2 rounded-[10px] bg-sunken/70 px-3 py-2 text-[12.5px] text-ink-2">{r.note}</p>}
          </Panel>
          <Panel title="Stay">
            <Meta items={[
              ['Room', r.roomNumber ? `${r.roomNumber}${d.room ? ` · ${d.room.floor}` : ''}` : 'Not allocated'],
              ['Tariff', `${money(r.rateMinor)} / night + GST`],
              ['Checked in', r.checkedInAt ? dateTime(r.checkedInAt) : '—'],
              ['Checked out', r.checkedOutAt ? dateTime(r.checkedOutAt) : '—'],
            ]} />
          </Panel>
          <Panel title="Advance" actions={<span className="text-[13px] font-semibold tabular">{money(d.folio.depositLeftMinor)} left</span>}>
            {!r.deposits?.length ? <p className="text-[13px] text-ink-3">No advance taken.</p> : (
              <ul className="space-y-1.5 text-[13px]">
                {r.deposits.map((x) => <li key={x.number} className="flex justify-between gap-2"><span><span className="font-mono text-2xs">{x.number}</span> <span className="text-ink-3">· {x.method.toUpperCase()} · {fmtDay(x.at.slice(0, 10))}</span></span><span className="tabular">{money(x.amountMinor)}</span></li>)}
                {r.depositAppliedMinor > 0 && <li className="flex justify-between text-ink-3"><span>Adjusted on invoice</span><span className="tabular">−{money(r.depositAppliedMinor)}</span></li>}
                {r.refunds?.map((x, i) => <li key={i} className="flex justify-between text-ink-3"><span>Refunded · {x.method.toUpperCase()}</span><span className="tabular">−{money(x.amountMinor)}</span></li>)}
              </ul>
            )}
          </Panel>
          {!!d.invoices.length && (
            <Panel title="Invoices" flush>
              <ul className="divide-y divide-line text-[13px]">{d.invoices.map((i) => <li key={i._id}><Link to={`/app/sales/${i._id}`} className="flex justify-between px-4 py-2 hover:bg-brand-soft/40"><span className="font-mono text-[12px]">{i.number}</span><span className="tabular">{money(i.totalMinor)} <Badge tone={i.status === 'paid' ? 'positive' : 'warning'}>{i.status}</Badge></span></Link></li>)}</ul>
            </Panel>
          )}
          <Panel title="History">
            <ol className="space-y-2 text-[12.5px]">
              {(r.history ?? []).slice().reverse().map((h, i) => <li key={i} className="flex gap-2"><span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand" /><span><span className="font-medium capitalize">{h.status.replace('_', ' ')}</span>{h.note ? ` — ${h.note}` : ''}<span className="block text-2xs text-ink-3">{dateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</span></span></li>)}
            </ol>
          </Panel>
        </div>
      </div>
      {open === 'checkin' && <CheckInDialog d={d} onClose={() => setOpen(null)} />}
      {open === 'checkout' && <CheckOutDialog d={d} onClose={() => setOpen(null)} />}
      {open === 'charge' && <ChargeDialog stay={r} onClose={() => setOpen(null)} />}
      {open === 'restaurant' && <RestaurantDialog stay={r} onClose={() => setOpen(null)} />}
      {open === 'deposit' && <DepositDialog stay={r} onClose={() => setOpen(null)} />}
      {open === 'dates' && <DatesDialog d={d} onClose={() => setOpen(null)} />}
      {open === 'room' && <RoomDialog d={d} onClose={() => setOpen(null)} />}
      {open === 'cancel' && <CancelDialog d={d} onClose={() => setOpen(null)} />}
    </>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['hotel'] });
}

function ChargeRow({ c, stayId, canVoid }: { c: Charge; stayId: string; canVoid: boolean }) {
  const refresh = useRefresh();
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const v = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${stayId}/charges/${c._id}/void`, { reason }),
    onSuccess: () => (toast.success('Charge voided'), setVoiding(false), refresh()),
    onError: toast.error,
  });
  const voided = Boolean(c.voidedAt);
  return (
    <Tr className={cn(voided && 'text-ink-3 line-through decoration-ink-3/50')}>
      <Td className="whitespace-nowrap">{fmtDay(c.night ?? c.date.slice(0, 10))}</Td>
      <Td>
        <span className="font-medium">{c.name}</span> <Badge tone={c.kind === 'room' ? 'brand' : c.kind === 'fnb' ? 'accent' : 'neutral'} className="no-underline">{KIND_LABEL[c.kind] ?? c.kind}</Badge>
        {(c.note || c.voidReason) && <span className="block text-2xs text-ink-3 no-underline">{voided ? `Void: ${c.voidReason} (${c.voidedBy})` : c.note}</span>}
      </Td>
      <Td align="right">{qty(c.qtyMilli)}</Td><Td align="right">{money(c.unitPriceMinor)}</Td><Td align="right" className="font-medium">{money(c.amountMinor)}</Td>
      <Td>{canVoid && !voided && <button aria-label={`Void ${c.name}`} title="Void" onClick={() => setVoiding(true)} className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><X className="size-3.5" /></button>}
        <Dialog open={voiding} onClose={() => setVoiding(false)} title={`Void ${c.name}?`} tone="danger"
          footer={<><Button onClick={() => setVoiding(false)}>Keep</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={v.isPending} onClick={() => v.mutate()}>Void charge</Button></>}>
          <Field label="Reason">{(p) => <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Posted to the wrong room, complimentary…" />}</Field>
        </Dialog>
      </Td>
    </Tr>
  );
}

function CheckInDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const r = d.reservation;
  const refresh = useRefresh();
  const branchId = useTenant((s) => s.branchId);
  const [roomId, setRoomId] = useState(r.roomId ?? '');
  const [idType, setIdType] = useState('aadhaar');
  const [idNo, setIdNo] = useState('');
  const [adults, setAdults] = useState(r.adults);
  const [children, setChildren] = useState(r.children);
  const [extraBeds, setExtraBeds] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const avail = useQuery({ queryKey: ['hotel', 'availability', branchId, d.today, r.checkOut], queryFn: () => tenantApi.get<{ rooms: { _id: string; number: string; floor: string; roomTypeId: string; status: RoomStatus; free: boolean }[] }>('/hotel/availability', { branchId: branchId ?? undefined, from: d.today, to: r.checkOut }) });
  const rooms = (avail.data?.rooms ?? []).filter((x) => x.roomTypeId === r.roomTypeId && (x.free || x._id === r.roomId));
  const chosen = rooms.find((x) => x._id === roomId);
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${r._id}/check-in`, { roomId: roomId || undefined, idProof: { type: idType, number: idNo }, adults, children, extraBeds }),
    onSuccess: () => (toast.success(`${r.guest.name} checked in`), refresh(), onClose()),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields as Record<string, string>); toast.error(e); },
  });
  const cap = (d.roomType?.maxOccupancy ?? 2) + extraBeds;
  return (
    <Dialog open onClose={onClose} title={`Check in ${r.guest.name}`} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<LogIn className="size-4" />} loading={go.isPending} disabled={!roomId || idNo.trim().length < 4} onClick={() => go.mutate()}>Check in</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Room" className="col-span-2" error={errors.roomId} hint={chosen && chosen.status !== 'vacant_clean' ? `Room ${chosen.number} is ${chosen.status.replace(/_/g, ' ')} — housekeeping must mark it clean first` : `${r.roomTypeName} rooms free until ${fmtDay(r.checkOut)}`}>{(p) => (
          <Select {...p} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">Choose a room</option>
            {rooms.map((x) => <option key={x._id} value={x._id}>{x.number} · {x.floor} · {x.status === 'vacant_clean' ? 'ready' : x.status.replace(/_/g, ' ')}</option>)}
          </Select>
        )}</Field>
        <Field label="ID proof">{(p) => <Select {...p} value={idType} onChange={(e) => setIdType(e.target.value)}>{ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="ID number" error={errors['idProof.number']} hint="Shown masked to staff without check-in access">{(p) => <Input {...p} autoFocus value={idNo} onChange={(e) => setIdNo(e.target.value)} autoComplete="off" />}</Field>
        <Field label="Adults">{(p) => <Input {...p} type="number" min={1} value={adults} onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))} />}</Field>
        <Field label="Children">{(p) => <Input {...p} type="number" min={0} value={children} onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))} />}</Field>
        <Field label="Extra beds" error={errors.extraBeds} hint={d.roomType?.extraBedRateMinor ? `${money(d.roomType.extraBedRateMinor)} per bed per night` : undefined}>{(p) => (
          <Select {...p} value={extraBeds} onChange={(e) => setExtraBeds(Number(e.target.value))}>{Array.from({ length: (d.roomType?.maxExtraBeds ?? 0) + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}</Select>
        )}</Field>
        <div className={cn('self-end rounded-[10px] px-3 py-2 text-[12.5px]', adults + children > cap ? 'bg-danger-soft text-danger' : 'bg-sunken/70 text-ink-3')}>{adults + children} of {cap} beds</div>
      </div>
    </Dialog>
  );
}

function CheckOutDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const r = d.reservation;
  const refresh = useRefresh();
  const can = useCan();
  // A bill discount follows the counter's discount rules (above the cashier limit needs discount approval) and needs a reason.
  const [discount, setDiscount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const quote = useBillQuote(`/hotel/reservations/${r._id}/check-out`, discount ? { billDiscountMinor: discount } : {});
  const q = quote.data as (BillQuote & { applyMinor: number; dueMinor: number; depositLeftMinor: number; excessDepositMinor: number }) | undefined;
  const due = q?.dueMinor ?? 0;
  const [rows, setRows] = useState<PayRow[]>([{ method: 'upi', amountMinor: null }]);
  useEffect(() => setRows((x) => (x.length === 1 ? [{ ...x[0]!, amountMinor: due }] : x)), [due]);
  const [excess, setExcess] = useState<'keep' | 'cash' | 'upi' | 'bank' | 'card'>(can('hotel.folio.refund') ? 'cash' : 'keep');
  const [key] = useState(newKey);
  const [done, setDone] = useState<{ invoice: { _id: string; number: string; totalMinor: number }; change: number; refunded: number } | null>(null);
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ invoice: { _id: string; number: string; totalMinor: number }; change: number; refunded: number }>(`/hotel/reservations/${r._id}/check-out`, { payments: toPayments(rows).payments, excessDeposit: excess, ...(discount ? { billDiscountMinor: discount, discountReason: reason } : {}) }, { 'idempotency-key': key }),
    onSuccess: (x) => (setDone(x), refresh(), toast.success(`Invoice ${x.invoice.number}`)),
    onError: toast.error,
  });
  const early = d.today < r.checkOut;
  return (
    <Dialog open onClose={onClose} wide title={done ? 'Checked out' : `Check out ${r.guest.name}`}
      footer={done ? <><Link to={`/app/sales/${done.invoice._id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>
        : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<LogOut className="size-4" />} loading={go.isPending} disabled={!q || (Boolean(discount) && reason.trim().length < 2)} onClick={() => go.mutate()}>Create invoice & check out</Button></>}>
      {done ? (
        <div className="space-y-2 text-center">
          <p className="font-mono text-[13px] text-ink-3">{done.invoice.number}</p>
          <p className="text-[30px] font-semibold tabular">{money(done.invoice.totalMinor)}</p>
          {done.change > 0 && <p className="text-[13px]">Give back <b>{money(done.change)}</b> change.</p>}
          {done.refunded > 0 && <p className="text-[13px]">Unused advance of <b>{money(done.refunded)}</b> refunded.</p>}
          <p className="text-[12.5px] text-ink-3">Room {r.roomNumber} is now with housekeeping.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {early && <p className="rounded-[10px] bg-warning-soft px-3 py-2 text-[12.5px] text-warning">Leaving {nightsBetween(d.today, r.checkOut)} night(s) early: only nights stayed are billed and the rest are released for sale.</p>}
          {quote.isError ? <ErrorState error={quote.error} onRetry={() => quote.refetch()} /> : (
            <div className="rounded-[12px] bg-sunken/70 p-3">
              <QuoteBreakup q={q} label="Invoice total" />
              {q && q.applyMinor > 0 && <div className="mt-1 flex justify-between text-[13px]"><span className="text-ink-3">Advance adjusted</span><span className="tabular">−{money(q.applyMinor)}</span></div>}
              {q && <div className="mt-1 flex justify-between border-t border-line pt-1 text-[15px] font-semibold"><span>To collect</span><span className="tabular">{money(due)}</span></div>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bill discount" optional hint="Before GST; large discounts need a manager">{(p) => <MoneyInput {...p} value={discount} onChange={setDiscount} />}</Field>
            {!!discount && <Field label="Reason for discount">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Corporate rate, service recovery…" />}</Field>}
          </div>
          {due > 0 && <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />}
          {q && q.excessDepositMinor > 0 && (
            <Field label={`Unused advance ${money(q.excessDepositMinor)}`} hint="Refund it now, or keep it on the guest's account for a later stay">{(p) => (
              <Select {...p} value={excess} onChange={(e) => setExcess(e.target.value as typeof excess)}>
                <option value="keep">Keep on account</option>
                {can('hotel.folio.refund') && <><option value="cash">Refund in cash</option><option value="upi">Refund by UPI</option><option value="bank">Refund by bank transfer</option></>}
              </Select>
            )}</Field>
          )}
        </div>
      )}
    </Dialog>
  );
}

const CHARGE_KINDS = [['minibar', 'Minibar', 'standard'], ['laundry', 'Laundry', 'service'], ['fnb', 'Food & beverage', 'menu_item,service,standard'], ['other', 'Other', 'service,standard'], ['extra_bed', 'Extra bed', 'service']] as const;

function ChargeDialog({ stay, onClose }: { stay: Stay; onClose: () => void }) {
  const refresh = useRefresh();
  const [kind, setKind] = useState<(typeof CHARGE_KINDS)[number][0]>('minibar');
  const [item, setItem] = useState<ProductLite | null>(null);
  const [q, setQ] = useState<number | null>(1000);
  const [note, setNote] = useState('');
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${stay._id}/charges`, { kind, productId: item!._id, qtyMilli: q ?? 1000, note: note || undefined }),
    onSuccess: () => (toast.success(`${item!.name} posted to room ${stay.roomNumber}`), refresh(), onClose()),
    onError: toast.error,
  });
  const kinds = CHARGE_KINDS.find(([k]) => k === kind)![2];
  return (
    <Dialog open onClose={onClose} title={`Post to room ${stay.roomNumber}`}
      footer={<><span className="mr-auto self-center text-[13px] tabular">{item ? money(Math.round((item.salePriceMinor * (q ?? 0)) / 1000)) : ''}</span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} disabled={!item || !q} onClick={() => go.mutate()}>Post charge</Button></>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Charge type">
          {CHARGE_KINDS.map(([k, l]) => <button key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setItem(null); }} className={cn('rounded-full border px-3 py-1 text-[12.5px] font-medium transition', kind === k ? 'border-brand bg-brand-soft text-brand' : 'border-line-strong text-ink-2 hover:border-brand/40')}>{l}</button>)}
        </div>
        <Field label="Item" hint={kind === 'minibar' ? 'Stocked items leave the store when the folio is invoiced' : 'Add service items such as laundry rates under Products'}>{(p) => <ProductPicker id={p.id} kinds={kinds} value={item} onChange={setItem} />}</Field>
        <Field label="Quantity">{(p) => <QtyInput id={p.id} value={q} onChange={setQ} unit={item?.unit} />}</Field>
        <Field label="Note" optional>{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Docket no., pieces, time…" />}</Field>
      </div>
    </Dialog>
  );
}

function RestaurantDialog({ stay, onClose }: { stay: Stay; onClose: () => void }) {
  const refresh = useRefresh();
  const branchId = useTenant((s) => s.branchId);
  const orders = useQuery({ queryKey: ['hotel', 'restaurant-open', branchId], queryFn: () => tenantApi.get<{ items: { _id: string; number: string; type: string; tableName?: string; customer?: { name?: string }; amountMinor: number; itemCount: number; unsent: number; openedAt: string }[] }>('/restaurant/orders', { branchId: branchId ?? undefined, status: 'open' }) });
  const go = useMutation({
    mutationFn: (orderId: string) => tenantApi.post(`/hotel/reservations/${stay._id}/restaurant-orders`, { orderId }),
    onSuccess: () => (toast.success(`Order posted to room ${stay.roomNumber}`), refresh(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Restaurant order → room ${stay.roomNumber}`} wide footer={<Button onClick={onClose}>Close</Button>}>
      <p className="mb-2 text-[12.5px] text-ink-3">The order closes on the restaurant side and is invoiced with the stay at check-out.</p>
      {orders.isLoading ? <Skeleton className="h-32" /> : orders.isError ? <ErrorState error={orders.error} /> : !orders.data!.items.length ? <EmptyState title="No open restaurant orders" /> : (
        <ul className="divide-y divide-line rounded-[12px] border border-line">
          {orders.data!.items.map((o) => (
            <li key={o._id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1"><span className="font-medium">{o.tableName ? `Table ${o.tableName}` : o.customer?.name || o.type}</span> <span className="font-mono text-2xs text-ink-3">{o.number}</span><span className="block text-2xs text-ink-3">{o.itemCount} items{o.unsent ? ` · ${o.unsent} not sent to kitchen` : ''}</span></span>
              <span className="tabular font-medium">{money(o.amountMinor)}</span>
              <Button size="sm" disabled={o.unsent > 0 || !o.itemCount} loading={go.isPending && go.variables === o._id} onClick={() => go.mutate(o._id)}>Post to room</Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function DepositDialog({ stay, onClose }: { stay: Stay; onClose: () => void }) {
  const refresh = useRefresh();
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState('upi');
  const [ref, setRef] = useState('');
  const [key] = useState(newKey);
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${stay._id}/deposits`, { amountMinor: amount, method, reference: ref || undefined }, { 'idempotency-key': key }),
    onSuccess: () => (toast.success('Advance received'), refresh(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title="Receive an advance"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} disabled={!amount} onClick={() => go.mutate()}>Record receipt</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount" className="col-span-2" hint="Issued as a customer receipt and adjusted on the invoice at check-out">{(p) => <MoneyInput {...p} autoFocus value={amount} onChange={setAmount} />}</Field>
        <Field label="Mode">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="bank">Bank transfer</option></Select>}</Field>
        <Field label="Reference" optional>{(p) => <Input {...p} value={ref} onChange={(e) => setRef(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function DatesDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const r = d.reservation;
  const refresh = useRefresh();
  const inHouse = r.status === 'checked_in';
  const [checkIn, setCheckIn] = useState(r.checkIn);
  const [checkOut, setCheckOut] = useState(r.checkOut);
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${r._id}/dates`, { checkIn: inHouse ? undefined : checkIn, checkOut }),
    onSuccess: () => (toast.success('Dates changed'), refresh(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={inHouse ? 'Extend or shorten the stay' : 'Change dates'}
      footer={<><span className="mr-auto self-center text-[13px]">{nightsBetween(checkIn, checkOut)} night(s)</span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} disabled={checkOut <= checkIn} onClick={() => go.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Arrival">{(p) => <Input {...p} type="date" disabled={inHouse} min={hotelToday()} value={checkIn} onChange={(e) => e.target.value && setCheckIn(e.target.value)} />}</Field>
        <Field label="Departure">{(p) => <Input {...p} type="date" min={addDays(inHouse ? (d.today > checkIn ? d.today : checkIn) : checkIn, 1)} value={checkOut} onChange={(e) => e.target.value && setCheckOut(e.target.value)} />}</Field>
      </div>
      <p className="mt-2 text-[12.5px] text-ink-3">New nights are held only if {r.roomNumber ? `room ${r.roomNumber}` : 'a room of this type'} is free; otherwise nothing changes.</p>
    </Dialog>
  );
}

function RoomDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const r = d.reservation;
  const refresh = useRefresh();
  const branchId = useTenant((s) => s.branchId);
  const from = r.status === 'checked_in' ? (d.today > r.checkIn ? d.today : r.checkIn) : r.checkIn;
  const avail = useQuery({ queryKey: ['hotel', 'availability', branchId, from, r.checkOut], queryFn: () => tenantApi.get<{ rooms: { _id: string; number: string; floor: string; roomTypeId: string; status: RoomStatus; free: boolean }[]; types: { _id: string; name: string }[] }>('/hotel/availability', { branchId: branchId ?? undefined, from, to: r.checkOut }) });
  const [roomId, setRoomId] = useState('');
  const rooms = useMemo(() => (avail.data?.rooms ?? []).filter((x) => x.free && x._id !== r.roomId && (r.status !== 'checked_in' || x.status === 'vacant_clean')), [avail.data, r]);
  const tname = new Map((avail.data?.types ?? []).map((t) => [t._id, t.name]));
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${r._id}/room`, { roomId }),
    onSuccess: () => (toast.success('Room updated'), refresh(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={r.roomId ? `Move from room ${r.roomNumber}` : 'Allocate a room'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} disabled={!roomId} onClick={() => go.mutate()}>{r.roomId ? 'Move' : 'Allocate'}</Button></>}>
      {avail.isLoading ? <Skeleton className="h-10" /> : !rooms.length ? <p className="text-[13px] text-ink-3">No other room is free for {fmtDay(from)} – {fmtDay(r.checkOut)}{r.status === 'checked_in' ? ' and ready now' : ''}.</p> : (
        <Field label="Room" hint={r.status === 'checked_in' ? `From tonight; room ${r.roomNumber} goes to housekeeping` : 'Another room type changes what is held for this booking; the agreed tariff stays'}>{(p) => (
          <Select {...p} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">Choose…</option>
            {rooms.map((x) => <option key={x._id} value={x._id}>{x.number} · {tname.get(x.roomTypeId)} · {x.floor}</option>)}
          </Select>
        )}</Field>
      )}
    </Dialog>
  );
}

function CancelDialog({ d, onClose }: { d: Detail; onClose: () => void }) {
  const r = d.reservation;
  const refresh = useRefresh();
  const can = useCan();
  const navigate = useNavigate();
  const [outcome, setOutcome] = useState<'cancelled' | 'no_show'>(d.today >= r.checkIn ? 'no_show' : 'cancelled');
  const [reason, setReason] = useState('');
  const [charge, setCharge] = useState<number | null>(null);
  const [excess, setExcess] = useState<'keep' | 'cash' | 'upi' | 'bank'>(can('hotel.folio.refund') ? 'upi' : 'keep');
  const [rows, setRows] = useState<PayRow[]>([{ method: 'upi', amountMinor: null }]);
  const [key] = useState(newKey);
  const preview = useBillQuote(`/hotel/reservations/${r._id}/cancel`, { outcome, reason: reason || 'preview', chargeMinor: charge ?? 0 });
  const q = preview.data as (BillQuote & { applyMinor: number; dueMinor: number; excessDepositMinor: number }) | undefined;
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/reservations/${r._id}/cancel`, { outcome, reason, chargeMinor: charge ?? 0, excessDeposit: excess, payments: toPayments(rows).payments }, { 'idempotency-key': key }),
    onSuccess: () => { toast.success(outcome === 'no_show' ? 'Marked as no-show' : 'Reservation cancelled'); void refresh(); onClose(); void navigate('/app/front-desk'); },
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} tone="danger" wide title={`Close ${r.number}`}
      footer={<><Button onClick={onClose}>Keep booking</Button><Button variant="danger" loading={go.isPending} disabled={reason.trim().length < 3} onClick={() => go.mutate()}>{outcome === 'no_show' ? 'Mark no-show' : 'Cancel reservation'}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Outcome">{(p) => <Select {...p} value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}><option value="cancelled">Cancelled by guest</option><option value="no_show" disabled={d.today < r.checkIn}>No-show</option></Select>}</Field>
        <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Plans changed, did not arrive…" />}</Field>
        {can('pos.sale.create') && <Field label="Retention charge (before GST)" optional hint="Billed as a GST invoice and settled from the advance">{(p) => <MoneyInput {...p} value={charge} onChange={setCharge} />}</Field>}
        <div className="rounded-[12px] bg-sunken/70 p-3 text-[13px]">
          <div className="flex justify-between"><span className="text-ink-3">Advance held</span><span className="tabular">{money(d.folio.depositLeftMinor)}</span></div>
          {!!charge && q && <><div className="flex justify-between"><span className="text-ink-3">Charge incl. GST</span><span className="tabular">{money(q.totalMinor)}</span></div><div className="flex justify-between"><span className="text-ink-3">From advance</span><span className="tabular">−{money(q.applyMinor)}</span></div></>}
          <div className="flex justify-between font-semibold"><span>Advance left</span><span className="tabular">{money(q?.excessDepositMinor ?? d.folio.depositLeftMinor)}</span></div>
        </div>
        {!!charge && q && q.dueMinor > 0 && <div className="col-span-2"><p className="mb-1 text-[12.5px] text-ink-3">The advance does not cover the charge; collect {money(q.dueMinor)}.</p><PaymentsEditor rows={rows} onChange={setRows} dueMinor={q.dueMinor} /></div>}
        {(q?.excessDepositMinor ?? d.folio.depositLeftMinor) > 0 && (
          <Field label="Advance left" className="col-span-2">{(p) => (
            <Select {...p} value={excess} onChange={(e) => setExcess(e.target.value as typeof excess)}>
              <option value="keep">Keep on the guest's account</option>
              {can('hotel.folio.refund') && <><option value="upi">Refund by UPI</option><option value="cash">Refund in cash</option><option value="bank">Refund by bank transfer</option></>}
            </Select>
          )}</Field>
        )}
      </div>
    </Dialog>
  );
}
