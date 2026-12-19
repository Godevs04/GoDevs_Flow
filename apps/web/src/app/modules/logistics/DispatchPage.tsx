import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, MapPin, PackageOpen, Plus, Route, Truck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, toast } from '../../../ui';
import { kg, tonnes, type Driver, type FleetVehicle, type Shipment, type Trip } from './shared';

export function DispatchPage() {
  const can = useCan();
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [picked, setPicked] = useState<string[]>([]);
  const [planning, setPlanning] = useState(false);
  const [dispatching, setDispatching] = useState<Trip | null>(null);
  const waiting = useQuery({ queryKey: ['logistics', 'shipments', 'unassigned', branchId], queryFn: () => tenantApi.get<{ items: Shipment[] }>('/logistics/shipments', { branchId: branchId ?? undefined, status: 'booked', unassigned: '1', limit: 500 }), refetchInterval: 60_000 });
  const trips = useQuery({ queryKey: ['logistics', 'trips', 'active', branchId], queryFn: () => tenantApi.get<{ items: Trip[] }>('/logistics/trips', { branchId: branchId ?? undefined, status: 'planned,dispatched', limit: 100 }), refetchInterval: 60_000 });
  const vehicles = useQuery({ queryKey: ['logistics', 'vehicles'], queryFn: () => tenantApi.get<{ items: FleetVehicle[] }>('/logistics/vehicles') });
  const loadTrip = useMutation({
    mutationFn: ({ trip, add, remove }: { trip: string; add?: string[]; remove?: string[] }) => tenantApi.post(`/logistics/trips/${trip}/shipments`, { add: add ?? [], remove: remove ?? [] }),
    onSuccess: () => (setPicked([]), qc.invalidateQueries({ queryKey: ['logistics'] })), onError: toast.error,
  });
  const groups = useMemo(() => {
    const m = new Map<string, Shipment[]>();
    for (const s of waiting.data?.items ?? []) m.set(s.destination, [...(m.get(s.destination) ?? []), s]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [waiting.data]);
  const all = waiting.data?.items ?? [];
  const sel = all.filter((s) => picked.includes(s._id));
  const selWeight = sel.reduce((a, s) => a + s.chargedWeightGrams, 0);
  const planned = trips.data?.items.filter((t) => t.status === 'planned') ?? [];
  const onRoad = trips.data?.items.filter((t) => t.status === 'dispatched') ?? [];
  const cap = new Map((vehicles.data?.items ?? []).map((v) => [v._id, v.capacityKg]));
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const editable = can('logistics.trip.edit');
  return (
    <>
      <PageHeader title="Dispatch board" description="Load booked consignments onto trips, dispatch them, and follow each truck to delivery."
        meta={<><Badge tone="info">{all.length} waiting · {tonnes(all.reduce((a, s) => a + s.chargedWeightGrams, 0))}</Badge><Badge tone="brand">{planned.length} loading</Badge><Badge tone="positive">{onRoad.length} on the road</Badge></>}
        actions={can('logistics.trip.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setPlanning(true)}>{picked.length ? `Plan trip with ${picked.length}` : 'Plan trip'}</Button>} />
      {waiting.isError || trips.isError ? <Panel><ErrorState error={waiting.error ?? trips.error} onRetry={() => (waiting.refetch(), trips.refetch())} /></Panel> : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
          <section aria-label="Waiting for dispatch" className="glass rounded-panel bg-gradient-to-b from-sky-400/10 to-transparent">
            <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <h2 className="text-[13px] font-semibold">Waiting for dispatch</h2>
              {!!picked.length && <span className="text-[12px] text-ink-2">{picked.length} selected · {kg(selWeight)} <button className="ml-1 text-ink-3 hover:text-ink" onClick={() => setPicked([])} aria-label="Clear selection"><X className="inline size-3.5" /></button></span>}
            </header>
            {waiting.isLoading ? <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div> : !groups.length ? (
              <EmptyState icon={<PackageOpen className="size-6" />} title="Nothing waiting" body="Booked shipments appear here until they are loaded on a trip." />
            ) : (
              <div className="max-h-[70vh] space-y-3 overflow-y-auto p-3">
                {groups.map(([dest, list]) => (
                  <div key={dest}>
                    <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-ink-2">
                      <span className="flex items-center gap-1"><MapPin className="size-3.5 text-ink-3" />{dest}</span>
                      <button className="text-brand hover:underline" onClick={() => setPicked([...new Set([...picked, ...list.map((s) => s._id)])])}>select all · {kg(list.reduce((a, s) => a + s.chargedWeightGrams, 0))}</button>
                    </div>
                    <ul className="space-y-1.5">
                      {list.map((s) => (
                        <li key={s._id}>
                          <label className={cn('flex cursor-pointer items-start gap-2 rounded-[10px] border bg-white/85 p-2 text-[12.5px] transition', picked.includes(s._id) ? 'border-brand ring-2 ring-brand/15' : 'border-white hover:border-line-strong')}>
                            <input type="checkbox" className="mt-0.5 size-4 accent-brand" checked={picked.includes(s._id)} onChange={() => toggle(s._id)} aria-label={`Select LR ${s.number}`} />
                            <span className="min-w-0 flex-1">
                              <span className="flex justify-between gap-2"><b className="font-mono text-[11.5px]">{s.number}</b><span className="tabular text-ink-2">{s.packages} pkg · {kg(s.chargedWeightGrams)}</span></span>
                              <span className="block truncate text-ink-2">{s.consignor.name} → {s.consignee.name}</span>
                              <span className="text-2xs text-ink-3">{s.origin} · {money(s.freightMinor + s.otherChargesMinor)}</span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section aria-label="Trips loading" className="glass rounded-panel bg-gradient-to-b from-violet-400/10 to-transparent">
            <header className="border-b border-line px-4 py-2.5"><h2 className="text-[13px] font-semibold">Loading</h2></header>
            {trips.isLoading ? <div className="p-3"><Skeleton className="h-32" /></div> : !planned.length ? <p className="px-4 py-8 text-center text-[12.5px] text-ink-3">No trip being loaded. Select shipments and plan a trip.</p> : (
              <div className="space-y-3 p-3">
                {planned.map((t) => {
                  const capKg = cap.get(t.vehicleId) ?? 0;
                  const pct = capKg ? Math.round((t.load!.weight / 1000 / capKg) * 100) : null;
                  return (
                    <article key={t._id} className="rounded-[12px] border border-white bg-white/90 p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div><Link to={`/app/logistics/trips/${t._id}`} className="font-mono text-[12px] font-semibold hover:text-brand">{t.number}</Link><p className="flex items-center gap-1 text-[13px] font-semibold">{t.origin}<ArrowRight className="size-3" />{t.destination}</p><p className="text-[12px] text-ink-3"><Truck className="mr-1 inline size-3.5" />{t.vehicleNo} · {t.driverName}</p></div>
                        <Badge tone="info">{t.load!.n} LR</Badge>
                      </div>
                      {pct != null && (
                        <div className="mt-2" aria-label={`Load ${pct}% of capacity`}>
                          <div className="h-1.5 rounded-full bg-sunken"><div className={cn('h-1.5 rounded-full', pct > 100 ? 'bg-danger' : pct > 85 ? 'bg-warning' : 'bg-brand')} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                          <p className={cn('mt-0.5 text-2xs', pct > 100 ? 'font-semibold text-danger' : 'text-ink-3')}>{kg(t.load!.weight)} of {capKg.toLocaleString('en-IN')} kg ({pct}%) · freight {money(t.load!.freight)}</p>
                        </div>
                      )}
                      {editable && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {!!picked.length && <Button size="sm" icon={<Plus className="size-3.5" />} loading={loadTrip.isPending} onClick={() => loadTrip.mutate({ trip: t._id, add: picked })}>Load {picked.length} selected</Button>}
                          <Button size="sm" variant="primary" icon={<Route className="size-3.5" />} disabled={!t.load!.n} onClick={() => setDispatching(t)}>Dispatch</Button>
                          <Link to={`/app/logistics/trips/${t._id}`}><Button size="sm" variant="ghost">Open</Button></Link>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-label="On the road" className="glass rounded-panel bg-gradient-to-b from-emerald-400/10 to-transparent">
            <header className="border-b border-line px-4 py-2.5"><h2 className="text-[13px] font-semibold">On the road</h2></header>
            {trips.isLoading ? <div className="p-3"><Skeleton className="h-32" /></div> : !onRoad.length ? <p className="px-4 py-8 text-center text-[12.5px] text-ink-3">No truck on the road.</p> : (
              <ul className="space-y-2 p-3">
                {onRoad.map((t) => (
                  <li key={t._id}>
                    <Link to={`/app/logistics/trips/${t._id}`} className="block rounded-[12px] border border-white bg-white/90 p-3 shadow-sm transition hover:shadow-md">
                      <p className="flex items-center justify-between text-[13px] font-semibold"><span className="flex items-center gap-1">{t.origin}<ArrowRight className="size-3" />{t.destination}</span><span className="font-mono text-2xs text-ink-3">{t.number.split('/').pop()}</span></p>
                      <p className="text-[12px] text-ink-3">{t.vehicleNo} · {t.driverName} · left {dateTime(t.startedAt)}</p>
                      <div className="mt-1.5 h-1.5 rounded-full bg-sunken"><div className="h-1.5 rounded-full bg-positive" style={{ width: `${t.load!.n ? (t.load!.delivered / t.load!.n) * 100 : 0}%` }} /></div>
                      <p className="mt-0.5 text-2xs text-ink-3">{t.load!.delivered} of {t.load!.n} delivered · expenses {money(t.expenseMinor ?? 0)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {planning && <PlanTrip shipments={sel} onClose={() => setPlanning(false)} onDone={() => setPicked([])} />}
      {dispatching && <DispatchDialog trip={dispatching} onClose={() => setDispatching(null)} />}
    </>
  );
}

function PlanTrip({ shipments, onClose, onDone }: { shipments: Shipment[]; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const vehicles = useQuery({ queryKey: ['logistics', 'vehicles'], queryFn: () => tenantApi.get<{ items: FleetVehicle[] }>('/logistics/vehicles') });
  const drivers = useQuery({ queryKey: ['logistics', 'drivers'], queryFn: () => tenantApi.get<{ items: Driver[] }>('/logistics/drivers') });
  const dest = [...new Set(shipments.map((s) => s.destination))];
  const [f, setF] = useState({ vehicleId: '', driverId: '', origin: shipments[0]?.origin ?? '', destination: dest.join(' / '), plannedStart: '' });
  const weight = shipments.reduce((a, s) => a + s.chargedWeightGrams, 0);
  const v = vehicles.data?.items.find((x) => x._id === f.vehicleId);
  const save = useMutation({
    mutationFn: () => tenantApi.post<Trip>('/logistics/trips', { branchId, vehicleId: f.vehicleId, driverId: f.driverId, origin: f.origin, destination: f.destination, plannedStart: f.plannedStart ? new Date(f.plannedStart).toISOString() : undefined, shipmentIds: shipments.map((s) => s._id) }),
    onSuccess: (t) => (toast.success(`Trip ${t.number} planned`), qc.invalidateQueries({ queryKey: ['logistics'] }), onDone(), onClose()), onError: toast.error,
  });
  const free = (s: string) => s === 'available';
  return (
    <Dialog open onClose={onClose} wide title="Plan a trip" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.vehicleId || !f.driverId || f.origin.length < 2 || f.destination.length < 2} loading={save.isPending} onClick={() => save.mutate()}>Plan trip</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <p className="col-span-2 text-[13px] text-ink-2">{shipments.length ? `${shipments.length} shipment(s), ${kg(weight)}` : 'No shipments selected — you can load them later from the board.'}</p>
        <Field label="Vehicle">{(p) => <Select {...p} value={f.vehicleId} onChange={(e) => setF({ ...f, vehicleId: e.target.value })}><option value="">Choose…</option>{vehicles.data?.items.filter((x) => x.status !== 'inactive').map((x) => <option key={x._id} value={x._id} disabled={!free(x.status)}>{x.registrationNo} · {x.capacityKg.toLocaleString('en-IN')} kg{free(x.status) ? '' : ` (${x.status.replace('_', ' ')})`}</option>)}</Select>}</Field>
        <Field label="Driver">{(p) => <Select {...p} value={f.driverId} onChange={(e) => setF({ ...f, driverId: e.target.value })}><option value="">Choose…</option>{drivers.data?.items.filter((x) => x.status !== 'inactive').map((x) => <option key={x._id} value={x._id} disabled={!free(x.status)}>{x.name}{free(x.status) ? '' : ` (${x.status.replace('_', ' ')})`}</option>)}</Select>}</Field>
        <Field label="From">{(p) => <Input {...p} value={f.origin} onChange={(e) => setF({ ...f, origin: e.target.value })} />}</Field>
        <Field label="To">{(p) => <Input {...p} value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value })} />}</Field>
        <Field label="Planned departure" optional>{(p) => <Input {...p} type="datetime-local" value={f.plannedStart} onChange={(e) => setF({ ...f, plannedStart: e.target.value })} />}</Field>
        {v && v.capacityKg > 0 && <p className={cn('self-end pb-2 text-[12.5px]', weight / 1000 > v.capacityKg ? 'font-semibold text-danger' : 'text-ink-3')}>Load {Math.round((weight / 1000 / v.capacityKg) * 100)}% of {v.capacityKg.toLocaleString('en-IN')} kg</p>}
      </div>
    </Dialog>
  );
}

/**
 * Dispatches a planned trip. The API refuses when the vehicle's fitness, insurance or permit, or the
 * driver's licence, has expired (or expires before the trip date), or the load is above capacity; a
 * manager allowed to override can dispatch anyway with a reason, which is kept on the trip and audited.
 */
export function DispatchDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const vehicles = useQuery({ queryKey: ['logistics', 'vehicles'], queryFn: () => tenantApi.get<{ items: FleetVehicle[] }>('/logistics/vehicles') });
  const view = useQuery({ queryKey: ['logistics', 'trip', trip._id], queryFn: () => tenantApi.get<{ checks?: string[] }>(`/logistics/trips/${trip._id}`) });
  const last = vehicles.data?.items.find((v) => v._id === trip.vehicleId)?.odometerKm;
  const [odo, setOdo] = useState('');
  const [reason, setReason] = useState('');
  const [refused, setRefused] = useState<string[] | null>(null);
  const issues = refused ?? view.data?.checks ?? [];
  const mayOverride = can('logistics.override.approve');
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/logistics/trips/${trip._id}/dispatch`, { startOdometerKm: odo ? Number(odo) : undefined, ...(issues.length && reason.trim() ? { override: { reason: reason.trim() } } : {}) }),
    onSuccess: () => (toast.success(`Trip ${trip.number} dispatched`), void qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()),
    onError: (e) => {
      const list = e instanceof ApiError ? (e.details?.issues as string[] | undefined) : undefined;
      if (list?.length) setRefused(list);
      toast.error(e);
    },
  });
  const blocked = issues.length > 0 && (!mayOverride || reason.trim().length < 5);
  return (
    <Dialog open onClose={onClose} title={`Dispatch ${trip.vehicleNo}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={issues.length ? 'danger' : 'primary'} disabled={blocked || view.isLoading} loading={save.isPending} onClick={() => save.mutate()}>{issues.length ? 'Dispatch with override' : 'Dispatch now'}</Button></>}>
      <p className="mb-3 text-[13px]">{trip.load?.n ?? trip.shipmentIds.length} shipment(s) go in transit with {trip.driverName}.</p>
      {issues.length > 0 && (
        <div className="mb-3 rounded-[12px] border border-danger/30 bg-danger-soft/60 p-3 text-[12.5px] text-danger" role="alert">
          <p className="mb-1 flex items-center gap-1.5 font-semibold"><AlertTriangle className="size-4" />This trip should not leave</p>
          <ul className="list-disc space-y-0.5 pl-5">{issues.map((x) => <li key={x}>{x}</li>)}</ul>
          {!mayOverride && <p className="mt-1.5 text-ink-2">Renew the documents or reduce the load, or ask a manager who can override dispatch.</p>}
        </div>
      )}
      <Field label="Odometer at departure (km)" hint={last != null ? `Last recorded ${last.toLocaleString('en-IN')} km` : undefined}>{(p) => <Input {...p} inputMode="numeric" value={odo} placeholder={last != null ? String(last) : ''} onChange={(e) => setOdo(e.target.value.replace(/\D/g, ''))} />}</Field>
      {issues.length > 0 && mayOverride && <Field label="Reason for dispatching anyway" className="mt-3" hint="Kept on the trip and in the audit log">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Insurance renewed today, copy in cab…" />}</Field>}
    </Dialog>
  );
}
