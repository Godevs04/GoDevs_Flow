import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, Field, Input, MoneyInput, PartyPicker, Select, toast, type PartyLite, type Tone } from '../../../ui';
import { newKey } from '../restaurant/payments';

export type RoomStatus = 'vacant_clean' | 'vacant_dirty' | 'occupied' | 'out_of_order';
export type StayStatus = 'booked' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show';

export interface RoomType { id: string; name: string; code: string; rateMinor: number; extraBedRateMinor: number; maxOccupancy: number; maxExtraBeds: number; taxRate: number; sac?: string; rooms: number; description?: string; productId: string }
export interface Room { id: string; number: string; floor: string; roomTypeId: string; status: RoomStatus; hk?: { assigneeId?: string; assigneeName?: string; assignedAt?: string; note?: string; since?: string } }
export interface Charge { id: string; kind: string; night?: string; date: string; productId: string; name: string; qtyMilli: number; unitPriceMinor: number; amountMinor: number; note?: string; ref?: { kind: string; id: string; number: string }; postedBy?: string; voidedAt?: string; voidedBy?: string; voidReason?: string }
export interface Stay {
  id: string; number: string; branchId: string; customerId: string; guest: { name: string; phone?: string }; roomTypeId: string; roomTypeName: string; roomId?: string; roomNumber?: string;
  checkIn: string; checkOut: string; nights: number; adults: number; children: number; extraBeds?: number; rateMinor: number; extraBedRateMinor?: number; source: string; note?: string; status: StayStatus;
  idProof?: { type: string; number: string }; guestsCount?: number; checkedInAt?: string; checkedOutAt?: string;
  deposits?: { number: string; amountMinor: number; method: string; reference?: string; at: string; by?: string }[]; refunds?: { amountMinor: number; method: string; at: string; note?: string }[];
  depositMinor: number; depositAppliedMinor: number; refundedMinor: number; charges?: Charge[]; folioMinor?: number; invoiceId?: string; invoiceNumber?: string; overdue?: boolean;
  history?: { status: string; at: string; by?: string; note?: string }[];
}

export const ROOM_STATUS: Record<RoomStatus, { label: string; tone: Tone; tile: string; dot: string }> = {
  vacant_clean: { label: 'Vacant · clean', tone: 'positive', tile: 'from-emerald-400/20 to-teal-300/5 border-emerald-400/50', dot: 'bg-emerald-500' },
  vacant_dirty: { label: 'Vacant · dirty', tone: 'warning', tile: 'from-amber-400/25 to-orange-300/5 border-amber-400/60', dot: 'bg-amber-500' },
  occupied: { label: 'Occupied', tone: 'brand', tile: 'from-indigo-400/20 to-violet-300/5 border-indigo-400/50', dot: 'bg-indigo-500' },
  out_of_order: { label: 'Out of order', tone: 'danger', tile: 'from-rose-400/20 to-rose-300/5 border-rose-400/50', dot: 'bg-rose-500' },
};

export const STAY_STATUS: Record<StayStatus, { label: string; tone: Tone; bar: string }> = {
  booked: { label: 'Booked', tone: 'info', bar: 'bg-[#eaf2ff] text-[#1d4ed8] border-[#a9c4f6]' },
  checked_in: { label: 'In house', tone: 'brand', bar: 'bg-[#f0ebff] text-[#5b34c7] border-[#c3b2f5]' },
  checked_out: { label: 'Checked out', tone: 'neutral', bar: 'bg-[#f1f2f4] text-[#4a5059] border-[#d5d8de]' },
  cancelled: { label: 'Cancelled', tone: 'neutral', bar: 'bg-[#f5f6f7] text-[#6b727c] border-[#e0e3e7]' },
  no_show: { label: 'No-show', tone: 'danger', bar: 'bg-[#fef0ec] text-[#c4320a] border-[#f5bfae]' },
};

export const SOURCES = [['walk_in', 'Walk-in'], ['phone', 'Phone'], ['website', 'Website'], ['ota', 'Online travel agent'], ['corporate', 'Corporate'], ['travel_agent', 'Travel agent']] as const;
export const ID_TYPES = [['aadhaar', 'Aadhaar'], ['passport', 'Passport'], ['driving_licence', 'Driving licence'], ['voter_id', 'Voter ID'], ['pan', 'PAN card'], ['other', 'Other']] as const;

/** Hotel business date in India (the server uses the same). */
export const hotelToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const nightsBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000));
export const fmtDay = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { ...o, timeZone: 'UTC' });
export const weekday = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });

export function useRoomTypes() {
  const branchId = useTenant((s) => s.branchId);
  return useQuery({ queryKey: ['hotel', 'room-types', branchId], queryFn: () => tenantApi.get<{ items: RoomType[] }>('/hotel/room-types', { branchId: branchId ?? undefined }) });
}

export function StayBadge({ status }: { status: StayStatus }) {
  return <Badge tone={STAY_STATUS[status].tone}>{STAY_STATUS[status].label}</Badge>;
}

export interface BookingPreset { roomTypeId?: string; roomId?: string; checkIn?: string; checkOut?: string; walkIn?: boolean }

/** New reservation (or walk-in): guest, dates, room type, optional room and an advance recorded as a receipt. */
export function BookingDrawer({ preset, onClose }: { preset: BookingPreset | null; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const types = useRoomTypes();
  const today = hotelToday();
  const [guest, setGuest] = useState<PartyLite | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [f, setF] = useState({ roomTypeId: '', roomId: '', checkIn: today, checkOut: addDays(today, 1), adults: 2, children: 0, source: 'phone', note: '' });
  const [rate, setRate] = useState<number | null>(null);
  const [deposit, setDeposit] = useState<number | null>(null);
  const [depMethod, setDepMethod] = useState('upi');
  const [depRef, setDepRef] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key, setKey] = useState(newKey);
  useEffect(() => {
    if (!preset) return;
    const t = types.data?.items.find((x) => x.id === preset.roomTypeId) ?? types.data?.items[0];
    const ci = preset.checkIn && preset.checkIn >= today ? preset.checkIn : today;
    setF((x) => ({ ...x, roomTypeId: t?.id ?? '', roomId: preset.roomId ?? '', checkIn: ci, checkOut: preset.checkOut && preset.checkOut > ci ? preset.checkOut : addDays(ci, 1), source: preset.walkIn ? 'walk_in' : 'phone' }));
    setRate(t?.rateMinor ?? null);
    setErrors({});
    setKey(newKey());
  }, [preset, types.data, today]);
  const type = types.data?.items.find((t) => t.id === f.roomTypeId);
  const nights = nightsBetween(f.checkIn, f.checkOut);
  const avail = useQuery({
    queryKey: ['hotel', 'availability', branchId, f.checkIn, f.checkOut],
    queryFn: () => tenantApi.get<{ types: { id: string; minFree: number }[]; rooms: { id: string; number: string; floor: string; roomTypeId: string; status: RoomStatus; free: boolean }[] }>('/hotel/availability', { branchId: branchId ?? undefined, from: f.checkIn, to: f.checkOut }),
    enabled: Boolean(preset && nights > 0),
  });
  const freeRooms = useMemo(() => (avail.data?.rooms ?? []).filter((r) => r.roomTypeId === f.roomTypeId && r.free), [avail.data, f.roomTypeId]);
  const typeFree = avail.data?.types.find((t) => t.id === f.roomTypeId)?.minFree;
  const save = useMutation({
    mutationFn: async () => {
      const s = await tenantApi.post<Stay>('/hotel/reservations', {
        branchId, customerId: guest?.id, customer: guest ? undefined : { name: name || undefined, phone: phone || undefined, gstin: gstin || undefined },
        roomTypeId: f.roomTypeId, roomId: f.roomId || undefined, checkIn: f.checkIn, checkOut: f.checkOut, adults: f.adults, children: f.children,
        rateMinor: rate != null && rate !== type?.rateMinor ? rate : undefined, source: f.source, note: f.note || undefined,
        deposit: deposit ? { amountMinor: deposit, method: depMethod, reference: depRef || undefined } : undefined,
      }, { 'idempotency-key': key });
      return s;
    },
    onSuccess: (s) => {
      toast.success(`Reservation ${s.number} saved`);
      void qc.invalidateQueries({ queryKey: ['hotel'] });
      setGuest(null); setName(''); setPhone(''); setGstin(''); setDeposit(null); setDepRef('');
      onClose();
      if (preset?.walkIn) void navigate(`/app/stays/${s.id}?checkin=1`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields as Record<string, string>);
      else if (e instanceof ApiError && e.code === 'CONFLICT') setErrors({ roomId: e.message });
      toast.error(e);
    },
  });
  const estimate = (rate ?? 0) * nights;
  return (
    <Drawer open={Boolean(preset)} onClose={onClose} width={520} title={preset?.walkIn ? 'Walk-in guest' : 'New reservation'} subtitle="Rooms are held night by night; a room can never be sold twice for the same night."
      footer={<>
        <span className="mr-auto self-center text-[13px] text-ink-3">{nights} night{nights === 1 ? '' : 's'} · <b className="tabular text-ink">{money(estimate)}</b> + GST</span>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={save.isPending} disabled={!f.roomTypeId || nights < 1} onClick={() => save.mutate()}>{preset?.walkIn ? 'Save & check in' : 'Book'}</Button>
      </>}>
      {!types.isLoading && !types.data?.items.length ? <p className="text-[13px] text-ink-3">Add a room type and rooms under Rooms &amp; rates first.</p> : (
        <div className="grid grid-cols-2 gap-3">
          {can('crm.customer.view') && <Field label="Guest" optional className="col-span-2" hint="Search an existing guest, or enter a new one below">{(p) => <PartyPicker kind="customers" id={p.id} value={guest} onChange={setGuest} />}</Field>}
          {!guest && <>
            <Field label="Guest name" error={errors['customer.name']}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}</Field>
            <Field label="Phone" optional error={errors['customer.phone']}>{(p) => <Input {...p} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
            <Field label="Company GSTIN" optional className="col-span-2" hint="For a business guest who needs a B2B invoice" error={errors['customer.gstin']}>{(p) => <Input {...p} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} />}</Field>
          </>}
          <Field label="Arrival" error={errors.checkIn}>{(p) => <Input {...p} type="date" min={today} value={f.checkIn} onChange={(e) => e.target.value && setF({ ...f, checkIn: e.target.value, checkOut: f.checkOut > e.target.value ? f.checkOut : addDays(e.target.value, 1), roomId: '' })} />}</Field>
          <Field label="Departure" error={errors.checkOut}>{(p) => <Input {...p} type="date" min={addDays(f.checkIn, 1)} value={f.checkOut} onChange={(e) => e.target.value && setF({ ...f, checkOut: e.target.value, roomId: '' })} />}</Field>
          <Field label="Room type" error={errors.roomTypeId} hint={typeFree != null ? `${typeFree} free for every night of this stay` : undefined}>{(p) => (
            <Select {...p} value={f.roomTypeId} onChange={(e) => { const t = types.data?.items.find((x) => x.id === e.target.value); setF({ ...f, roomTypeId: e.target.value, roomId: '' }); setRate(t?.rateMinor ?? null); }}>
              {types.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name} — {money(t.rateMinor)}</option>)}
            </Select>
          )}</Field>
          <Field label="Room" optional error={errors.roomId} hint="Leave open to allocate at check-in">{(p) => (
            <Select {...p} value={f.roomId} onChange={(e) => setF({ ...f, roomId: e.target.value })}>
              <option value="">Allocate later</option>
              {freeRooms.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.floor}{r.status === 'vacant_dirty' ? ' (being cleaned)' : ''}</option>)}
            </Select>
          )}</Field>
          <Field label="Adults" error={errors.adults}>{(p) => <Input {...p} type="number" min={1} max={12} value={f.adults} onChange={(e) => setF({ ...f, adults: Math.max(1, Number(e.target.value) || 1) })} />}</Field>
          <Field label="Children">{(p) => <Input {...p} type="number" min={0} max={8} value={f.children} onChange={(e) => setF({ ...f, children: Math.max(0, Number(e.target.value) || 0) })} />}</Field>
          <Field label="Tariff per night (before GST)" hint={can('hotel.room.manage') ? 'Negotiated rates need rate-manager access' : 'Rack rate'} error={errors.rateMinor}>{(p) => <MoneyInput {...p} value={rate} onChange={setRate} disabled={!can('hotel.room.manage')} />}</Field>
          <Field label="Source">{(p) => <Select {...p} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>{SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
          <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Late arrival, extra pillow, airport pickup…" />}</Field>
          {can('hotel.folio.create') && (
            <div className="col-span-2 grid grid-cols-[1fr_auto_1fr] items-end gap-2 rounded-[12px] bg-sunken/60 p-3">
              <Field label="Advance received" optional hint="Recorded as a customer receipt">{(p) => <MoneyInput {...p} value={deposit} onChange={setDeposit} />}</Field>
              <Field label="Mode">{(p) => <Select {...p} value={depMethod} onChange={(e) => setDepMethod(e.target.value)}><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="bank">Bank</option></Select>}</Field>
              <Field label="Reference" optional>{(p) => <Input {...p} value={depRef} onChange={(e) => setDepRef(e.target.value)} placeholder="UTR / auth code" />}</Field>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
