import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Car, Clock, Gauge, Plus, ShieldCheck, SquareKanban, Trash2, UserCog } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Drawer, EmptyState, EntityPicker, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, SearchInput, Select, Skeleton, toast, useDebounced } from '../../../ui';
import { ADVANCE_METHODS, type AdvanceMethod } from '../ops/advances';
import { ESTIMATE, km, Plate, useTechnicians, useWorkshopSettings, type Vehicle, type WorkshopJob } from './shared';

interface Card {
  _id: string; number: string; status: string; customer: { name: string; phone?: string }; asset: WorkshopJob['asset']; odometerKm: number; complaints: { text: string }[];
  technicians: { name: string }[]; priority: string; promisedAt?: string; estimateMinor: number; estimate: { status: string; approvedMinor?: number }; insurance: boolean;
  partsPending: number; partsIssued: number; labourHoursMilli: number; overdue: boolean;
}

const COLUMNS: { key: string; label: string; hint: string; tone: string }[] = [
  { key: 'open', label: 'Received', hint: 'Inspect & estimate', tone: 'from-sky-400/15' },
  { key: 'diagnosed', label: 'Estimate', hint: 'With the customer', tone: 'from-amber-400/20' },
  { key: 'awaiting_parts', label: 'Awaiting parts', hint: 'Ordered', tone: 'from-rose-400/15' },
  { key: 'in_progress', label: 'In repair', hint: 'On the bay', tone: 'from-violet-400/15' },
  { key: 'ready', label: 'Ready', hint: 'Call for pickup', tone: 'from-emerald-400/20' },
];
const PRIORITY_TONE: Record<string, 'neutral' | 'info' | 'warning' | 'danger'> = { low: 'neutral', normal: 'info', high: 'warning', urgent: 'danger' };

export function WorkshopBoardPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const newFor = params.get('new');
  const board = useQuery({
    queryKey: ['workshop', 'board', branchId, dq],
    queryFn: () => tenantApi.get<{ items: Card[]; deliveredLast30: number }>('/workshop/board', { branchId: branchId ?? undefined, q: dq }),
    refetchInterval: 60_000,
  });
  const items = board.data?.items ?? [];
  const awaiting = items.filter((j) => j.estimate.status === 'sent').length;
  const overdue = items.filter((j) => j.overdue).length;
  const load = new Map<string, number>();
  for (const j of items) for (const t of j.technicians) load.set(t.name, (load.get(t.name) ?? 0) + 1);
  return (
    <>
      <PageHeader title="Workshop bays" description="Every vehicle in the workshop by stage. Work starts only after the customer approves the estimate; parts leave stock when the job is invoiced."
        meta={<>
          <Badge tone="brand">{items.length} in workshop</Badge>
          {!!awaiting && <Badge tone="warning">{awaiting} estimate{awaiting === 1 ? '' : 's'} awaiting approval</Badge>}
          {!!overdue && <Badge tone="danger"><AlertTriangle className="size-3" />{overdue} past promised time</Badge>}
          {board.data && <Badge tone="positive">{board.data.deliveredLast30} delivered in 30 days</Badge>}
        </>}
        actions={can('automobile.job.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ new: '1' })}>New job card</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Reg. no., job, customer, phone" className="w-72" />
        {!!load.size && (
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-3" aria-label="Technician load">
            <UserCog className="size-3.5" />
            {[...load.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => <span key={n} className="rounded-full bg-violet/10 px-2 py-0.5 font-medium text-violet">{n} · {c}</span>)}
          </div>
        )}
      </div>
      {board.isLoading ? <div className="grid gap-3 lg:grid-cols-5">{COLUMNS.map((c) => <Skeleton key={c.key} className="h-96 rounded-panel" />)}</div>
        : board.isError ? <Panel><ErrorState error={board.error} onRetry={() => board.refetch()} /></Panel>
        : !items.length && !dq ? (
          <Panel><EmptyState icon={<SquareKanban className="size-6" />} title="No vehicles in the workshop" body="Open a job card when a vehicle comes in. Pick it from the vehicle register or add it there first."
            action={can('automobile.job.create') && <Button variant="primary" onClick={() => setParams({ new: '1' })}>New job card</Button>} /></Panel>
        ) : (
          <div className="grid gap-3 overflow-x-auto pb-2 lg:grid-cols-[repeat(5,minmax(200px,1fr))]">
            {COLUMNS.map((c) => {
              const col = items.filter((j) => j.status === c.key);
              return (
                <section key={c.key} aria-label={c.label} className={cn('glass flex min-h-[420px] min-w-[200px] flex-col rounded-panel bg-gradient-to-b to-transparent', c.tone)}>
                  <header className="flex items-center justify-between px-3 pt-2.5 pb-2">
                    <div><h2 className="text-[12.5px] font-semibold">{c.label}</h2><p className="text-2xs text-ink-3">{c.hint}</p></div>
                    <Badge>{col.length}</Badge>
                  </header>
                  <div className="flex-1 space-y-2 px-2 pb-2">
                    <AnimatePresence>
                      {col.map((j) => (
                        <motion.div key={j._id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                          <Link to={`/app/workshop/jobs/${j._id}`} className={cn('block rounded-[12px] border bg-white/90 p-2.5 shadow-sm transition hover:shadow-md focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none', j.overdue ? 'border-danger/50' : 'border-white')}>
                            <div className="flex items-center justify-between gap-1">
                              <Plate reg={j.asset.registrationNo} />
                              <span className="font-mono text-2xs text-ink-3">{j.number.split('/').pop()}</span>
                            </div>
                            <p className="mt-1.5 truncate text-[13px] font-semibold">{j.asset.brand} {j.asset.model}</p>
                            <p className="truncate text-[12px] text-ink-2">{j.customer.name} · <span className="text-ink-3">{km(j.odometerKm)}</span></p>
                            <p className="mt-1 line-clamp-2 text-[12px] text-ink-3">{j.complaints.map((x) => x.text).join(' · ')}</p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <Badge tone={ESTIMATE[j.estimate.status]?.tone ?? 'neutral'}>{ESTIMATE[j.estimate.status]?.label ?? j.estimate.status}</Badge>
                              {j.priority !== 'normal' && <Badge tone={PRIORITY_TONE[j.priority]}>{j.priority}</Badge>}
                              {j.insurance && <Badge tone="info"><ShieldCheck className="size-3" />claim</Badge>}
                              {!!j.partsPending && ['in_progress', 'awaiting_parts'].includes(j.status) && <Badge tone="warning">{j.partsPending} part{j.partsPending === 1 ? '' : 's'} to issue</Badge>}
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-2xs">
                              <span className={cn('flex items-center gap-0.5', j.overdue ? 'font-semibold text-danger' : 'text-ink-3')}><Clock className="size-3" />{j.promisedAt ? dateTime(j.promisedAt) : 'no promise'}</span>
                              <span className="font-semibold tabular">{money(j.estimateMinor)}</span>
                            </div>
                            {!!j.technicians.length && <p className="mt-0.5 truncate text-2xs text-violet">{j.technicians.map((t) => t.name).join(', ')}{j.labourHoursMilli ? ` · ${j.labourHoursMilli / 1000} h` : ''}</p>}
                          </Link>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                    {!col.length && <p className="px-2 py-6 text-center text-[12px] text-ink-3">Nothing here</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      <NewWorkshopJob open={Boolean(newFor)} vehicleId={newFor && newFor !== '1' ? newFor : undefined} onClose={() => setParams({})} />
    </>
  );
}

type Result = 'ok' | 'attention' | 'replace' | 'na';
const RESULTS: { v: Result; label: string; cls: string }[] = [
  { v: 'ok', label: 'OK', cls: 'bg-positive text-white' }, { v: 'attention', label: 'Watch', cls: 'bg-warning text-white' }, { v: 'replace', label: 'Replace', cls: 'bg-danger text-white' }, { v: 'na', label: 'N/A', cls: 'bg-ink-3 text-white' },
];

export function InspectionRow({ item, result, note, onChange, disabled }: { item: string; result: Result; note?: string; onChange: (r: Result, note?: string) => void; disabled?: boolean }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1">
      <div className="min-w-0">
        <p className="truncate text-[12.5px]">{item}</p>
        {(result === 'attention' || result === 'replace') && <Input aria-label={`${item} note`} disabled={disabled} className="mt-1 h-7 text-[12px]" placeholder="Note" value={note ?? ''} onChange={(e) => onChange(result, e.target.value)} />}
      </div>
      <div role="radiogroup" aria-label={item} className="flex rounded-[8px] bg-sunken p-0.5">
        {RESULTS.map((r) => (
          <button key={r.v} type="button" role="radio" aria-checked={result === r.v} disabled={disabled} onClick={() => onChange(r.v, note)}
            className={cn('h-6 rounded-[6px] px-1.5 text-[11px] font-semibold transition', result === r.v ? r.cls : 'text-ink-3 hover:text-ink')}>{r.label}</button>
        ))}
      </div>
    </li>
  );
}

function NewWorkshopJob({ open, vehicleId, onClose }: { open: boolean; vehicleId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const settings = useWorkshopSettings();
  const techs = useTechnicians(branchId);
  const can = useCan();
  const [advMethod, setAdvMethod] = useState<AdvanceMethod>('cash');
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [odo, setOdo] = useState('');
  const [fuel, setFuel] = useState('half');
  const [complaints, setComplaints] = useState<string[]>(['']);
  const [inspection, setInspection] = useState<{ item: string; result: Result; note?: string }[]>([]);
  const [techIds, setTechIds] = useState<string[]>([]);
  const [promised, setPromised] = useState('');
  const [priority, setPriority] = useState('normal');
  const [advance, setAdvance] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pre = useQuery({ queryKey: ['workshop', 'vehicle', vehicleId], queryFn: () => tenantApi.get<{ vehicle: Vehicle }>(`/workshop/vehicles/${vehicleId}`), enabled: Boolean(open && vehicleId) });
  useEffect(() => { if (pre.data) setVehicle(pre.data.vehicle); }, [pre.data]);
  useEffect(() => { if (open && settings.data && !inspection.length) setInspection(settings.data.inspectionItems.map((item) => ({ item, result: 'ok' as Result }))); }, [open, settings.data, inspection.length]);
  const reset = () => (setVehicle(null), setOdo(''), setComplaints(['']), setInspection([]), setTechIds([]), setPromised(''), setPriority('normal'), setAdvance(null), setErrors({}));
  const create = useMutation({
    mutationFn: () => tenantApi.post<WorkshopJob>('/workshop/jobs', {
      branchId, vehicleId: vehicle?._id, odometerKm: Number(odo.replace(/\D/g, '')) || 0, fuelLevel: fuel, complaints: complaints.map((c) => c.trim()).filter(Boolean),
      inspection, technicianIds: techIds, priority, promisedAt: promised ? new Date(promised).toISOString() : undefined, advanceMinor: advance ?? 0, advanceMethod: advMethod,
    }),
    onSuccess: (j) => {
      toast.success(`${j.number} opened`);
      void qc.invalidateQueries({ queryKey: ['workshop'] });
      reset();
      onClose();
      void navigate(`/app/workshop/jobs/${j._id}`);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : setErrors({}), toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} width={680} title="New workshop job" subtitle="Intake: odometer, what the customer reports, and a walk-around inspection."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!branchId || !vehicle} loading={create.isPending} onClick={() => create.mutate()}>Open job card</Button></>}>
      <div className="space-y-4">
        <Field label="Vehicle" error={errors.vehicleId} hint="Not in the register yet? Add it from Vehicles first.">
          {(p) => <EntityPicker<Vehicle> {...p} path="/workshop/vehicles" value={vehicle} onChange={setVehicle} placeholder="Search registration no., owner or phone"
            label={(v) => `${v.registrationNo} · ${v.make} ${v.model} · ${v.customer.name}`}
            render={(v) => <span className="flex w-full items-center gap-2"><Plate reg={v.registrationNo} /><span className="truncate">{v.make} {v.model}</span><span className="ml-auto truncate text-ink-3">{v.customer.name}</span></span>} />}
        </Field>
        {vehicle && (
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] bg-sunken/70 px-3 py-2 text-[12.5px]">
            <Car className="size-4 text-ink-3" /><b>{vehicle.make} {vehicle.model} {vehicle.variant}</b><span className="text-ink-3">{vehicle.fuel} · {vehicle.year}</span>
            <span className="ml-auto text-ink-3">Last reading {km(vehicle.odometerKm)}</span>
            {vehicle.openJob && <Badge tone="danger">Open job {vehicle.openJob.number}</Badge>}
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Field label="Odometer (km)" error={errors.odometerKm}>{(p) => <Input {...p} inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} placeholder={vehicle ? String(vehicle.odometerKm) : ''} />}</Field>
          <Field label="Fuel level">{(p) => <Select {...p} value={fuel} onChange={(e) => setFuel(e.target.value)}>{['empty', 'quarter', 'half', 'three_quarter', 'full'].map((f) => <option key={f} value={f}>{f.replace('_', ' ')}</option>)}</Select>}</Field>
          <Field label="Priority">{(p) => <Select {...p} value={priority} onChange={(e) => setPriority(e.target.value)}>{['low', 'normal', 'high', 'urgent'].map((x) => <option key={x}>{x}</option>)}</Select>}</Field>
        </div>
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold">Customer complaints</h3>
          {errors.complaints && <p className="mb-1 text-[12px] text-danger" role="alert">{errors.complaints}</p>}
          <ul className="space-y-1.5">
            {complaints.map((c, i) => (
              <li key={i} className="flex gap-2">
                <Input aria-label={`Complaint ${i + 1}`} value={c} onChange={(e) => setComplaints(complaints.map((x, k) => (k === i ? e.target.value : x)))} placeholder="e.g. Noise from front left wheel while braking"
                  onKeyDown={(e) => e.key === 'Enter' && c.trim() && (e.preventDefault(), setComplaints([...complaints, '']))} />
                {complaints.length > 1 && <button type="button" aria-label="Remove complaint" className="text-ink-3 hover:text-danger" onClick={() => setComplaints(complaints.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>}
              </li>
            ))}
          </ul>
          <Button size="sm" variant="ghost" className="mt-1" icon={<Plus className="size-3.5" />} onClick={() => setComplaints([...complaints, ''])}>Add complaint</Button>
        </section>
        <section>
          <h3 className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold"><Gauge className="size-4 text-ink-3" />Inspection checklist</h3>
          <ul className="grid gap-x-5 sm:grid-cols-2">
            {inspection.map((r, i) => <InspectionRow key={r.item} item={r.item} result={r.result} note={r.note} onChange={(result, note) => setInspection(inspection.map((x, k) => (k === i ? { ...x, result, note } : x)))} />)}
          </ul>
        </section>
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold">Technicians</h3>
          {techs.isError ? <p className="text-[12px] text-ink-3">Technician list unavailable.</p> : (
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {techs.data?.items.map((t) => <Checkbox key={t._id} label={t.name} description={t.designation} checked={techIds.includes(t._id)} onChange={(e) => setTechIds(e.target.checked ? [...techIds, t._id] : techIds.filter((x) => x !== t._id))} />)}
              {techs.data && !techs.data.items.length && <p className="text-[12px] text-ink-3">Add technicians as employees in People.</p>}
            </div>
          )}
        </section>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Promised by" optional>{(p) => <Input {...p} type="datetime-local" value={promised} onChange={(e) => setPromised(e.target.value)} />}</Field>
          {can('pos.sale.create') && <>
            <Field label="Advance received" optional hint="Posted as a receipt; adjusted on the invoice">{(p) => <MoneyInput {...p} value={advance} onChange={setAdvance} />}</Field>
            {!!advance && <Field label="Advance paid by">{(p) => <Select {...p} value={advMethod} onChange={(e) => setAdvMethod(e.target.value as AdvanceMethod)}>{ADVANCE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>}</Field>}
          </>}
        </div>
      </div>
    </Drawer>
  );
}
