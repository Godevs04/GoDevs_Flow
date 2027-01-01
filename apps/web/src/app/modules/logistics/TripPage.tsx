import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ArrowRight, CircleCheck, Fuel, Plus, Route, Signature, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, indiaDay, money } from '../../../lib/format';
import { useCan, useGstCredit, useWhyNoCredit } from '../../../lib/session';
import { Badge, Button, Dialog, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, Select, Skeleton, StatTile, Table, Td, Th, Tr, toast } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { DispatchDialog } from './DispatchPage';
import { kg, PodDialog, SHIP_LABEL, SHIP_TONE, TERMS_LABEL, TRIP_TONE, type Driver, type FleetVehicle, type Shipment, type Trip } from './shared';

interface TripView { trip: Trip & { dispatchOverride?: { by: string; at: string; reason: string; issues: string[] }; bata?: { days: number; ratePerDayMinor: number; amountMinor: number } }; checks?: string[]; shipments: Shipment[]; vehicle: FleetVehicle | null; driver: Driver | null; totals: { freightMinor: number; expenseMinor: number; profitMinor: number; weightGrams: number; km: number | null; loadPct: number | null } }
const EXP_LABEL: Record<string, string> = { fuel: 'Fuel', toll: 'Toll & permit', bata: 'Driver bata', loading: 'Loading / unloading', repair: 'Repair on road', other: 'Other' };

export function TripPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const res = useQuery({ queryKey: ['logistics', 'trip', id], queryFn: () => tenantApi.get<TripView>(`/logistics/trips/${id}`) });
  const [pod, setPod] = useState<Shipment | null>(null);
  const [expense, setExpense] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['logistics'] });
  const remove = useMutation({ mutationFn: (sid: string) => tenantApi.post(`/logistics/trips/${id}/shipments`, { remove: [sid] }), onSuccess: () => (toast.success('Removed from trip'), refresh()), onError: toast.error });
  const cancel = useMutation({ mutationFn: () => tenantApi.post(`/logistics/trips/${id}/cancel`, { reason: 'Trip called off' }), onSuccess: () => (toast.success('Trip cancelled'), refresh()), onError: toast.error });
  if (res.isLoading) return <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-24" /><Skeleton className="h-80" /></div>;
  if (res.isError) return <Panel><ErrorState error={res.error} onRetry={() => res.refetch()} /></Panel>;
  const { trip: t, shipments, vehicle, driver, totals, checks = [] } = res.data!;
  const edit = can('logistics.trip.edit');
  return (
    <>
      <Link to="/app/logistics/dispatch" className="mb-2 inline-flex items-center gap-1 text-[12.5px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" />Dispatch board</Link>
      <PageHeader title={`${t.origin} → ${t.destination}`} description={`Trip ${t.number} · ${t.vehicleNo} · ${t.driverName}${driver?.phone ? ` (${driver.phone})` : ''}`}
        meta={<><Badge tone={TRIP_TONE[t.status]}>{t.status}</Badge>{t.startedAt && <Badge>Left {dateTime(t.startedAt)}</Badge>}{t.completedAt && <Badge tone="positive">Closed {dateTime(t.completedAt)}</Badge>}</>}
        actions={<>
          {t.status === 'planned' && edit && <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel trip</Button>}
          {t.status === 'planned' && edit && <Button variant="primary" icon={<Route className="size-4" />} disabled={!shipments.length} onClick={() => setDispatching(true)}>Dispatch</Button>}
          {t.status !== 'cancelled' && can('logistics.expense.create') && <Button icon={<Fuel className="size-4" />} onClick={() => setExpense(true)}>Add expense</Button>}
          {t.status === 'dispatched' && edit && <Button variant="primary" icon={<CircleCheck className="size-4" />} onClick={() => setClosing(true)}>Close trip</Button>}
        </>} />
      {checks.length > 0 && (
        <div className="mb-3 rounded-control border border-danger/30 bg-danger-soft/60 px-4 py-2.5 text-[12.5px] text-danger" role="alert">
          <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="size-4" />Dispatch will be refused</p>
          <ul className="list-disc pl-5">{checks.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
      {t.dispatchOverride && <p className="mb-3 rounded-control bg-warning-soft px-4 py-2 text-[12.5px] text-warning">Dispatched by {t.dispatchOverride.by} despite: {t.dispatchOverride.issues.join('; ')}. Reason: {t.dispatchOverride.reason}</p>}
      {t.bata && <p className="mb-3 rounded-control bg-accent-soft/60 px-4 py-2 text-[12.5px]">Driver bata posted at close: {t.bata.days} day(s) × {money(t.bata.ratePerDayMinor)} = <b>{money(t.bata.amountMinor)}</b></p>}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Freight on this trip" value={money(totals.freightMinor)} sub={`${shipments.length} consignments · before GST`} tone="brand" />
        <StatTile label="Trip expenses" value={money(totals.expenseMinor)} sub={`${t.expenses.filter((e) => e.status === 'posted').length} posted to the ledger`} tone="warning" />
        <StatTile label="Trip profit" value={money(totals.profitMinor)} sub={totals.freightMinor ? `${Math.round((totals.profitMinor / totals.freightMinor) * 100)}% of freight` : '—'} tone={totals.profitMinor >= 0 ? 'accent' : 'danger'} />
        <StatTile label="Load & distance" value={kg(totals.weightGrams)} sub={[totals.loadPct != null ? `${totals.loadPct}% of capacity` : '', totals.km != null ? `${totals.km.toLocaleString('en-IN')} km run` : ''].filter(Boolean).join(' · ') || 'not dispatched'} tone="neutral" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Consignments" flush>
          {!shipments.length ? <p className="p-6 text-center text-[13px] text-ink-3">No shipments on this trip. Load them from the dispatch board.</p> : (
            <Table>
              <thead><tr><Th>LR</Th><Th>Consignee</Th><Th align="right">Pkgs / kg</Th><Th align="right">Freight</Th><Th>Status</Th><Th align="right"><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {shipments.map((s) => (
                  <Tr key={s.id}>
                    <Td><Link to={`/app/logistics/shipments?id=${s.id}`} className="font-mono text-[12px] whitespace-nowrap hover:text-brand">{s.number}</Link></Td>
                    <Td className="max-w-[220px]"><span className="block truncate">{s.consignee.name}</span><span className="block truncate text-2xs text-ink-3">{s.destination}{s.pod ? ` · POD ${dateTime(s.pod.at)}` : s.failReason ? ` · ${s.failReason}` : ''}</span></Td>
                    <Td align="right" className="whitespace-nowrap">{s.packages}<span className="block text-2xs text-ink-3">{kg(s.chargedWeightGrams)}</span></Td>
                    <Td align="right" className="whitespace-nowrap">{money(s.freightMinor + s.otherChargesMinor)}<span className="block text-2xs text-ink-3">{TERMS_LABEL[s.freightTerms]}</span></Td>
                    <Td><Badge tone={SHIP_TONE[s.status]}>{SHIP_LABEL[s.status]}</Badge></Td>
                    <Td align="right" className="whitespace-nowrap">
                      {s.status === 'in_transit' && edit && <Button size="sm" variant="primary" icon={<Signature className="size-3.5" />} onClick={() => setPod(s)}>POD</Button>}
                      {t.status === 'planned' && edit && <button aria-label={`Remove LR ${s.number} from trip`} className="rounded p-1 text-ink-3 hover:text-danger" onClick={() => remove.mutate(s.id)}><X className="size-4" /></button>}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
        <div className="space-y-4">
          <Panel title="Trip expenses" actions={t.status !== 'cancelled' && can('logistics.expense.create') && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setExpense(true)}>Add</Button>}>
            {!t.expenses.length ? <p className="text-[12.5px] text-ink-3">No expenses yet. Fuel, tolls and driver bata are posted to the books as expenses.</p> : (
              <ul className="divide-y divide-line text-[13px]">
                {t.expenses.map((e) => (
                  <li key={e.expenseId} className={cn('flex items-center justify-between gap-2 py-1.5', e.status === 'void' && 'text-ink-3 line-through')}>
                    <span><b className="font-medium">{EXP_LABEL[e.type] ?? e.type}</b><span className="block text-2xs text-ink-3">{e.number} · {date(e.date)} · {e.method}{e.note ? ` · ${e.note}` : ''}{e.status === 'void' ? ' · void' : ''}</span></span>
                    <span className="tabular">{money(e.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            )}
            {!!t.expenses.length && can('accounting.expense.view') && <Link to="/app/expenses" className="mt-2 inline-block text-[12px] text-brand hover:underline">Open in Expenses (void a wrong entry there)</Link>}
          </Panel>
          <Panel title="Vehicle & driver">
            <Meta items={[
              ['Vehicle', vehicle ? `${vehicle.registrationNo} · ${vehicle.type}${vehicle.capacityKg ? `, ${vehicle.capacityKg.toLocaleString('en-IN')} kg` : ''}` : t.vehicleNo],
              ['Odometer', t.startOdometerKm != null ? `${t.startOdometerKm.toLocaleString('en-IN')}${t.endOdometerKm ? ` → ${t.endOdometerKm.toLocaleString('en-IN')}` : ''} km` : '—'],
              ['Driver', `${t.driverName}${driver?.licenseNo ? ` · DL ${driver.licenseNo}` : ''}`],
              ['Planned', dateTime(t.plannedStart)],
            ]} />
          </Panel>
          <Panel title="Log">
            <ol className="space-y-1.5">{[...t.history].reverse().map((h, i) => <li key={i} className="text-[12.5px]"><b className="font-medium capitalize">{h.status}</b> <span className="text-ink-3">· {h.by} · {dateTime(h.at)}{h.note ? ` · ${h.note}` : ''}</span></li>)}</ol>
          </Panel>
        </div>
      </div>
      {pod && <PodDialog shipment={pod} onClose={() => setPod(null)} />}
      {expense && <ExpenseDialog trip={t} onClose={() => setExpense(false)} />}
      {closing && <CloseTrip trip={t} onClose={() => setClosing(false)} />}
      {dispatching && <DispatchDialog trip={{ ...t, load: { n: shipments.length, delivered: 0, weight: totals.weightGrams, freight: totals.freightMinor } }} onClose={() => setDispatching(false)} />}
    </>
  );
}

function ExpenseDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const gstCredit = useGstCredit();
  const why = useWhyNoCredit();
  const qc = useQueryClient();
  const [f, setF] = useState({ type: 'fuel', amount: null as number | null, tax: null as number | null, method: 'cash', payee: '', reference: '', note: '', date: indiaDay() });
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/logistics/trips/${trip.id}/expenses`, { type: f.type, amountMinor: f.amount ?? 0, taxMinor: f.tax ?? 0, method: f.method, payee: f.payee || undefined, reference: f.reference || undefined, note: f.note || undefined, date: f.date }, { 'idempotency-key': key }),
    onSuccess: () => (toast.success('Expense posted'), qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()), onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Expense · ${trip.vehicleNo}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.amount} loading={save.isPending} onClick={() => save.mutate()}>Post expense</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">{(p) => <Select {...p} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(EXP_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Date">{(p) => <Input {...p} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Amount paid">{(p) => <MoneyInput {...p} value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />}</Field>
        <Field label="GST in it" optional hint={gstCredit ? 'Kept separately, not claimed' : `Part of the cost. ${why}.`}>{(p) => <MoneyInput {...p} value={f.tax} onChange={(v) => setF({ ...f, tax: v })} />}</Field>
        <Field label="Paid by">{(p) => <Select {...p} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['cash', 'upi', 'card', 'bank', 'other'].map((m) => <option key={m}>{m}</option>)}</Select>}</Field>
        <Field label="Payee" optional>{(p) => <Input {...p} value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} placeholder={f.type === 'bata' ? trip.driverName : 'Fuel station, toll plaza'} />}</Field>
        <Field label="Bill / receipt no." optional>{(p) => <Input {...p} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />}</Field>
        <Field label="Note" optional>{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. 120 L diesel at Omalur" />}</Field>
      </div>
    </Dialog>
  );
}

function CloseTrip({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const qc = useQueryClient();
  const [odo, setOdo] = useState('');
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/logistics/trips/${trip.id}/complete`, { endOdometerKm: Number(odo) }),
    onSuccess: () => (toast.success(`Trip ${trip.number} closed`), qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()), onError: toast.error,
  });
  const run = Number(odo) - (trip.startOdometerKm ?? 0);
  return (
    <Dialog open onClose={onClose} title="Close trip" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!odo} loading={save.isPending} onClick={() => save.mutate()}>Close trip</Button></>}>
      <p className="mb-3 text-[13px]">Every consignment must be delivered, failed or returned. The vehicle and driver become available again. The driver's bata for the days on the road is posted as a trip expense (less any bata already recorded).</p>
      <Field label="Odometer on return (km)" hint={`Departed at ${(trip.startOdometerKm ?? 0).toLocaleString('en-IN')} km${odo && run > 0 ? ` · ${run.toLocaleString('en-IN')} km run` : ''}`}>{(p) => <Input {...p} inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value.replace(/\D/g, ''))} />}</Field>
      <p className="mt-2 flex items-center gap-1 text-2xs text-ink-3">{trip.origin}<ArrowRight className="size-3" />{trip.destination}</p>
    </Dialog>
  );
}
