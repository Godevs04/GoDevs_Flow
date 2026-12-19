import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Bike, CalendarPlus, Clock, LayoutGrid, Plus, Radio, ShoppingBag, Users, UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, Tabs, minutesSince, toast, useNow } from '../../../ui';
import { useRealtime } from './realtime';

interface OrderSummary { _id: string; number: string; covers?: number; openedAt: string; waiterName?: string; amountMinor: number; itemCount: number; unsent: number; cooking: number; ready: number }
export interface TableRow { _id: string; name: string; seats: number; floorId: string; shape: string; status: 'free' | 'occupied' | 'billing' | 'reserved'; order: OrderSummary | null; reservation: Reservation | null }
interface Reservation { _id: string; name: string; phone?: string; at: string; covers: number; tableId?: string; note?: string; status: string }
interface Takeaway extends OrderSummary { token?: number; type: 'takeaway' | 'delivery'; customer?: { name?: string; phone?: string } }
export interface FloorData { floors: { _id: string; name: string }[]; tables: TableRow[]; takeaway: Takeaway[]; reservations: Reservation[] }

const STATUS_STYLE: Record<string, { ring: string; bg: string; label: string; dot: string }> = {
  free: { ring: 'border-emerald-300/70', bg: 'from-emerald-50/90 to-white/70', label: 'Free', dot: 'bg-emerald-500' },
  occupied: { ring: 'border-brand/40', bg: 'from-[#ebeafe] to-white/70', label: 'Occupied', dot: 'bg-brand' },
  billing: { ring: 'border-amber-300', bg: 'from-amber-50 to-white/70', label: 'Billing', dot: 'bg-amber-500' },
  reserved: { ring: 'border-sky-300', bg: 'from-sky-50 to-white/70', label: 'Reserved', dot: 'bg-sky-500' },
};

export function useFloor(branchId: string | null) {
  return useQuery({
    queryKey: ['restaurant-floor', branchId],
    queryFn: () => tenantApi.get<FloorData>('/restaurant/floor', { branchId: branchId! }),
    enabled: Boolean(branchId),
    refetchInterval: 20_000,
  });
}

export function FloorPage() {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const floor = useFloor(branchId);
  const [floorId, setFloorId] = useState<string | null>(null);
  const [newOrder, setNewOrder] = useState<{ type: 'dine_in' | 'takeaway' | 'delivery'; table?: TableRow } | null>(null);
  const [resOpen, setResOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const now = useNow(30_000);
  const live = useRealtime(branchId, 'floor', () => qc.invalidateQueries({ queryKey: ['restaurant-floor'] }));

  const data = floor.data;
  const activeFloor = floorId ?? data?.floors[0]?._id ?? null;
  const tables = (data?.tables ?? []).filter((t) => t.floorId === activeFloor);
  const counts = (data?.tables ?? []).reduce<Record<string, number>>((a, t) => ((a[t.status] = (a[t.status] ?? 0) + 1), a), {});
  const openAmount = (data?.tables ?? []).reduce((a, t) => a + (t.order?.amountMinor ?? 0), 0) + (data?.takeaway ?? []).reduce((a, t) => a + t.amountMinor, 0);

  const openTable = (t: TableRow) => {
    if (t.order) void navigate(`/app/restaurant/order/${t.order._id}`);
    else if (can('restaurant.order.create')) setNewOrder({ type: 'dine_in', table: t });
  };

  return (
    <>
      <PageHeader
        title="Floor & orders"
        description="Tap a free table to seat guests; tap an occupied one to add items, send KOTs or bill."
        meta={data && <>
          {Object.entries(STATUS_STYLE).map(([k, s]) => <Badge key={k} tone="neutral"><span className={cn('size-1.5 rounded-full', s.dot)} />{s.label} {counts[k] ?? 0}</Badge>)}
          <Badge tone="brand">Running {money(openAmount)}</Badge>
          <Badge tone={live ? 'positive' : 'neutral'}><Radio className="size-3" />{live ? 'Live' : 'Refreshing every 20 s'}</Badge>
        </>}
        actions={<>
          {can('restaurant.table.manage') && <Button icon={<LayoutGrid className="size-4" />} onClick={() => setLayoutOpen(true)}>Floors & tables</Button>}
          {can('restaurant.order.create') && <Button icon={<CalendarPlus className="size-4" />} onClick={() => setResOpen(true)}>Reservation</Button>}
          {can('restaurant.order.create') && <Button icon={<Bike className="size-4" />} onClick={() => setNewOrder({ type: 'delivery' })}>Delivery</Button>}
          {can('restaurant.order.create') && <Button variant="primary" icon={<ShoppingBag className="size-4" />} onClick={() => setNewOrder({ type: 'takeaway' })}>Takeaway</Button>}
        </>}
      />
      {!branchId ? <Panel><EmptyState title="Choose a branch" body="Pick the outlet in the header to see its floor." /></Panel>
        : floor.isLoading ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-panel" />)}</div>
        : floor.isError ? <Panel><ErrorState error={floor.error} onRetry={() => floor.refetch()} /></Panel>
        : !data!.floors.length ? (
          <Panel><EmptyState icon={<UtensilsCrossed className="size-6" />} title="Set up your dining room" body="Add a floor (e.g. Ground, Rooftop) and its tables. Takeaway and delivery work without tables."
            action={can('restaurant.table.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setLayoutOpen(true)}>Add floor & tables</Button>} /></Panel>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-4">
              {data!.floors.length > 1 && <Tabs value={activeFloor ?? ''} onChange={setFloorId} items={data!.floors.map((f) => ({ value: f._id, label: f.name, count: data!.tables.filter((t) => t.floorId === f._id && t.status !== 'free').length }))} />}
              {!tables.length ? <Panel><EmptyState title="No tables on this floor" action={can('restaurant.table.manage') && <Button onClick={() => setLayoutOpen(true)}>Add tables</Button>} /></Panel> : (
                <motion.div layout className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-6">
                  {tables.map((t, i) => {
                    const s = STATUS_STYLE[t.status] ?? STATUS_STYLE.free!;
                    const mins = t.order ? minutesSince(t.order.openedAt, now) : null;
                    return (
                      <motion.button key={t._id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.02 }} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }}
                        onClick={() => openTable(t)} aria-label={`Table ${t.name}, ${s.label}`}
                        className={cn('glass relative flex min-h-[132px] flex-col rounded-[16px] border-2 bg-gradient-to-br p-3 text-left', s.ring, s.bg, t.shape === 'round' && 'rounded-[28px]')}>
                        <div className="flex items-center justify-between">
                          <span className="text-[20px] font-semibold tracking-tight">{t.name}</span>
                          <span className="flex items-center gap-1 text-[11.5px] text-ink-3"><Users className="size-3" />{t.order?.covers ?? t.seats}</span>
                        </div>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-medium text-ink-2"><span className={cn('size-1.5 rounded-full', s.dot)} />{s.label}</span>
                        {t.order ? (
                          <div className="mt-auto space-y-1">
                            <p className="text-[16px] font-semibold tabular">{money(t.order.amountMinor)}</p>
                            <div className="flex flex-wrap items-center gap-1 text-[11px]">
                              <span className={cn('flex items-center gap-0.5 tabular', (mins ?? 0) > 90 ? 'text-danger' : 'text-ink-3')}><Clock className="size-3" />{mins} m</span>
                              {t.order.unsent > 0 && <span className="rounded-full bg-danger-soft px-1.5 font-semibold text-danger">{t.order.unsent} unsent</span>}
                              {t.order.ready > 0 && <span className="rounded-full bg-positive-soft px-1.5 font-semibold text-positive">{t.order.ready} ready</span>}
                            </div>
                          </div>
                        ) : t.reservation ? (
                          <p className="mt-auto text-[11.5px] text-sky-700">{t.reservation.name} · {new Date(t.reservation.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</p>
                        ) : <p className="mt-auto text-[11.5px] text-ink-3">{t.seats} seats</p>}
                      </motion.button>
                    );
                  })}
                </motion.div>
              )}
            </div>
            <aside className="space-y-4">
              <Panel title={`Takeaway & delivery (${data!.takeaway.length})`} flush>
                {!data!.takeaway.length ? <p className="px-4 py-5 text-[13px] text-ink-3">No open parcels.</p> : (
                  <ul className="divide-y divide-line">
                    <AnimatePresence initial={false}>
                      {data!.takeaway.map((o) => (
                        <motion.li key={o._id} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }}>
                          <button onClick={() => navigate(`/app/restaurant/order/${o._id}`)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-soft/40">
                            <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-[12px] text-[15px] font-bold text-white', o.type === 'delivery' ? 'money-gradient' : 'brand-gradient')}>{o.token ?? '—'}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium">{o.customer?.name || (o.type === 'delivery' ? 'Delivery' : 'Takeaway')}</span>
                              <span className="block text-2xs text-ink-3">{o.type === 'delivery' ? 'Delivery' : 'Takeaway'} · {minutesSince(o.openedAt, now)} m · {o.itemCount} items</span>
                            </span>
                            <span className="text-[13px] font-semibold tabular">{money(o.amountMinor)}</span>
                          </button>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}
              </Panel>
              <ReservationsPanel reservations={data!.reservations} tables={data!.tables} />
            </aside>
          </div>
        )}
      <NewOrderDialog state={newOrder} onClose={() => setNewOrder(null)} branchId={branchId} />
      <ReservationDrawer open={resOpen} onClose={() => setResOpen(false)} branchId={branchId} tables={data?.tables ?? []} />
      <LayoutDrawer open={layoutOpen} onClose={() => setLayoutOpen(false)} branchId={branchId} floors={data?.floors ?? []} />
    </>
  );
}

function ReservationsPanel({ reservations, tables }: { reservations: Reservation[]; tables: TableRow[] }) {
  const qc = useQueryClient();
  const can = useCan();
  const act = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => tenantApi.post(`/restaurant/reservations/${id}/${status}`),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['restaurant-floor'] }), toast.success('Reservation updated')),
    onError: toast.error,
  });
  const tname = new Map(tables.map((t) => [t._id, t.name]));
  return (
    <Panel title="Coming up (next 12 h)" flush>
      {!reservations.length ? <p className="px-4 py-5 text-[13px] text-ink-3">No reservations booked.</p> : (
        <ul className="divide-y divide-line">
          {reservations.map((r) => (
            <li key={r._id} className="px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-medium">{r.name} <span className="font-normal text-ink-3">· {r.covers} pax{r.tableId ? ` · ${tname.get(r.tableId) ?? ''}` : ''}</span></p>
                <span className="text-[12.5px] font-semibold text-sky-700 tabular">{new Date(r.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              {r.note && <p className="text-2xs text-ink-3">{r.note}</p>}
              {can('restaurant.order.create') && (
                <div className="mt-1.5 flex gap-1">
                  <Button size="sm" onClick={() => act.mutate({ id: r._id, status: 'seated' })}>Seated</Button>
                  <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: r._id, status: 'no_show' })}>No-show</Button>
                  <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: r._id, status: 'cancelled' })}>Cancel</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function NewOrderDialog({ state, onClose, branchId }: { state: { type: 'dine_in' | 'takeaway' | 'delivery'; table?: TableRow } | null; onClose: () => void; branchId: string | null }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [covers, setCovers] = useState('2');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: () => tenantApi.post<{ _id: string; token?: number }>('/restaurant/orders', {
      branchId, type: state!.type, tableId: state!.table?._id, covers: state!.type === 'dine_in' ? Number(covers) || undefined : undefined,
      customer: name || phone || address ? { name: name || undefined, phone: phone || undefined, address: address || undefined } : undefined,
    }),
    onSuccess: (o) => {
      void qc.invalidateQueries({ queryKey: ['restaurant-floor'] });
      if (o.token) toast.success(`Token ${o.token}`);
      onClose();
      setName(''); setPhone(''); setAddress(''); setErrors({});
      void navigate(`/app/restaurant/order/${o._id}`);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  if (!state) return null;
  const title = state.type === 'dine_in' ? `Seat table ${state.table?.name}` : state.type === 'delivery' ? 'New delivery order' : 'New takeaway order';
  return (
    <Dialog open onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={() => create.mutate()}>Open order</Button></>}>
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
        {state.type === 'dine_in' ? (
          <Field label="Guests">{(f) => (
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                <button key={n} type="button" onClick={() => setCovers(String(n))} className={cn('size-10 rounded-[10px] border text-[14px] font-semibold transition', covers === String(n) ? 'brand-gradient border-transparent text-white' : 'border-line-strong bg-solid hover:border-brand/50')}>{n}</button>
              ))}
              <Input {...f} className="w-20" type="number" min={1} max={60} value={covers} onChange={(e) => setCovers(e.target.value)} />
            </div>
          )}</Field>
        ) : (
          <>
            <Field label="Customer name" optional>{(f) => <Input {...f} data-autofocus value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label="Phone" optional={state.type !== 'delivery'} error={errors['customer.phone']}>{(f) => <Input {...f} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
            {state.type === 'delivery' && <Field label="Address" optional>{(f) => <Input {...f} value={address} onChange={(e) => setAddress(e.target.value)} />}</Field>}
          </>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function ReservationDrawer({ open, onClose, branchId, tables }: { open: boolean; onClose: () => void; branchId: string | null; tables: TableRow[] }) {
  const qc = useQueryClient();
  const today = new Date();
  const local = new Date(today.getTime() - today.getTimezoneOffset() * 60_000 + 3600_000).toISOString().slice(0, 16);
  const [f, setF] = useState({ name: '', phone: '', at: local, covers: '2', tableId: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.post('/restaurant/reservations', { branchId, name: f.name, phone: f.phone || undefined, at: new Date(f.at).toISOString(), covers: Number(f.covers), tableId: f.tableId || undefined, note: f.note || undefined }),
    onSuccess: () => (toast.success('Reservation booked'), qc.invalidateQueries({ queryKey: ['restaurant-floor'] }), onClose(), setF({ ...f, name: '', phone: '', note: '' })),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} title="Book a table" subtitle="Reserved tables show on the floor an hour before."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Book</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Guest name" error={errors.name} className="col-span-2">{(p) => <Input {...p} data-autofocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        <Field label="Phone" optional error={errors.phone}>{(p) => <Input {...p} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
        <Field label="Guests" error={errors.covers}>{(p) => <Input {...p} type="number" min={1} value={f.covers} onChange={(e) => setF({ ...f, covers: e.target.value })} />}</Field>
        <Field label="Date & time" error={errors.at}>{(p) => <Input {...p} type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} />}</Field>
        <Field label="Table" optional>{(p) => (
          <Select {...p} value={f.tableId} onChange={(e) => setF({ ...f, tableId: e.target.value })}>
            <option value="">Any</option>{tables.map((t) => <option key={t._id} value={t._id}>{t.name} · {t.seats} seats</option>)}
          </Select>
        )}</Field>
        <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Birthday, window seat…" />}</Field>
      </div>
    </Drawer>
  );
}

function LayoutDrawer({ open, onClose, branchId, floors }: { open: boolean; onClose: () => void; branchId: string | null; floors: { _id: string; name: string }[] }) {
  const qc = useQueryClient();
  const [floorName, setFloorName] = useState('');
  const [t, setT] = useState({ floorId: '', prefix: 'T', from: '1', count: '4', seats: '4', shape: 'square' });
  const done = () => qc.invalidateQueries({ queryKey: ['restaurant-floor'] });
  const addFloor = useMutation({
    mutationFn: () => tenantApi.post<{ _id: string }>('/restaurant/floors', { branchId, name: floorName, sort: floors.length }),
    onSuccess: (f) => (toast.success(`Floor ${floorName} added`), setFloorName(''), setT((x) => ({ ...x, floorId: f._id })), done()),
    onError: toast.error,
  });
  const addTables = useMutation({
    mutationFn: async () => {
      const n = Math.min(40, Number(t.count) || 0);
      const start = Number(t.from) || 1;
      for (let i = 0; i < n; i++) await tenantApi.post('/restaurant/tables', { branchId, floorId: t.floorId || floors[0]?._id, name: `${t.prefix}${start + i}`, seats: Number(t.seats) || 4, shape: t.shape });
      return n;
    },
    onSuccess: (n) => (toast.success(`${n} tables added`), done()),
    onError: (e) => (toast.error(e), done()),
  });
  return (
    <Drawer open={open} onClose={onClose} title="Floors & tables" subtitle="Changes appear instantly on every waiter's screen." footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-6">
        <section>
          <h3 className="mb-2 text-[13px] font-semibold">Floors</h3>
          <div className="mb-2 flex flex-wrap gap-1.5">{floors.map((f) => <Badge key={f._id}>{f.name}</Badge>)}{!floors.length && <span className="text-[13px] text-ink-3">None yet</span>}</div>
          <div className="flex gap-2"><Input aria-label="Floor name" placeholder="Ground floor" value={floorName} onChange={(e) => setFloorName(e.target.value)} /><Button disabled={!floorName.trim()} loading={addFloor.isPending} onClick={() => addFloor.mutate()}>Add floor</Button></div>
        </section>
        <section>
          <h3 className="mb-2 text-[13px] font-semibold">Add tables in bulk</h3>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Floor" className="col-span-3">{(p) => (
              <Select {...p} value={t.floorId || floors[0]?._id || ''} onChange={(e) => setT({ ...t, floorId: e.target.value })}>
                {floors.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Name prefix">{(p) => <Input {...p} value={t.prefix} onChange={(e) => setT({ ...t, prefix: e.target.value })} />}</Field>
            <Field label="Start at">{(p) => <Input {...p} type="number" min={1} value={t.from} onChange={(e) => setT({ ...t, from: e.target.value })} />}</Field>
            <Field label="How many">{(p) => <Input {...p} type="number" min={1} max={40} value={t.count} onChange={(e) => setT({ ...t, count: e.target.value })} />}</Field>
            <Field label="Seats">{(p) => <Input {...p} type="number" min={1} value={t.seats} onChange={(e) => setT({ ...t, seats: e.target.value })} />}</Field>
            <Field label="Shape" className="col-span-2">{(p) => (
              <Select {...p} value={t.shape} onChange={(e) => setT({ ...t, shape: e.target.value })}><option value="square">Square</option><option value="round">Round</option><option value="long">Long</option></Select>
            )}</Field>
          </div>
          <p className="mt-2 text-[12.5px] text-ink-3">Creates {t.prefix}{t.from} … {t.prefix}{(Number(t.from) || 1) + (Number(t.count) || 1) - 1}</p>
          <Button className="mt-2" variant="primary" disabled={!floors.length} loading={addTables.isPending} onClick={() => addTables.mutate()}>Add tables</Button>
        </section>
      </div>
    </Drawer>
  );
}
